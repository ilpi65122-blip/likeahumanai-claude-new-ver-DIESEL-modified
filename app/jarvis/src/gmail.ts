// The REAL email provider: one Gmail mailbox, reached with IMAP (reading) and SMTP (sending) and a Google app password.
// It is used only when the owner sets JARVIS_MAIL_MODE=gmail in app/.env; the simulated mailbox stays the default.
//
// Reading: JARVIS looks only at INBOX messages that match JARVIS_GMAIL_FILTER (default: "DGT" in the subject), that
// arrived on or after JARVIS_GMAIL_SINCE (default: the day JARVIS first ran in Gmail mode) and that it has not handled
// yet. It never deletes or moves mail and leaves the read/unread state alone; it only adds the Gmail label
// "JARVIS-processed" (and "JARVIS-set-aside" for mail it could not use). The platform then decides, as before:
// a verified sender with access to one case, or manual review.
//
// Sending: only notifications a named reviewer approved on the platform reach this file. JARVIS_GMAIL_SEND decides
// what happens to them:
//   off  (default) nothing leaves Gmail; the approved message is written to the simulated sent folder, as before.
//   test every approved message goes to JARVIS_GMAIL_TEST_TO only (default: the JARVIS mailbox itself), with the
//        intended recipient in the subject. Nobody else receives anything.
//   live the message goes to its real recipient, but only if that address is on JARVIS_SEND_ALLOWLIST.
// Each sent message has a fixed Message-ID made from the notification ID. Before any send JARVIS searches the
// mailbox for that Message-ID (Gmail keeps a copy of every sent message), so a retry never sends twice.
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { simpleParser } from 'mailparser';
import type { GmailSettings } from './config.js';
import { InboxFormatError, ProviderError, type InboxEmail, type MailProvider, type SimulatedMailbox } from './provider.js';

export const PROCESSED_LABEL = 'JARVIS-processed';
export const SET_ASIDE_LABEL = 'JARVIS-set-aside';
const MAX_MESSAGE_BYTES = 20 * 1024 * 1024;
const MAX_PER_PASS = 20;

export interface OutgoingMail { from: string; to: string; subject: string; text: string; messageId: string; headers: Record<string, string>; }

/** The few mailbox operations JARVIS uses. The real one talks to Gmail; tests use a fake. */
export interface GmailTransport {
  /** UIDs (as text) of INBOX messages matching a Gmail search query. */
  searchInbox(gmailQuery: string): Promise<string[]>;
  fetchRaw(uid: string): Promise<{ source: Buffer; size: number } | null>;
  addLabels(uid: string, labels: string[]): Promise<void>;
  /** Is a message with this Message-ID anywhere in the mailbox (Gmail's "All Mail", which includes Sent)? */
  findMessageId(messageId: string): Promise<boolean>;
  send(m: OutgoingMail): Promise<void>;
  close(): Promise<void>;
}

/** The real transport: imap.gmail.com:993 and smtp.gmail.com:465, both TLS, with the app password. */
export function createGmailTransport(s: GmailSettings): GmailTransport {
  let client: ImapFlow | null = null;
  let labelsReady = false;
  let allMail: string | null = null;
  const auth = { user: s.address, pass: s.appPassword };

  async function imap(): Promise<ImapFlow> {
    if (client?.usable) return client;
    client?.removeAllListeners();
    const c = new ImapFlow({ host: s.imapHost, port: 993, secure: true, auth, logger: false });
    c.on('error', () => { /* a dropped connection is reopened on the next call */ });
    await c.connect();
    client = c;
    return c;
  }
  async function inMailbox<T>(box: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    const c = await imap();
    const lock = await c.getMailboxLock(box);
    try { return await fn(c); } finally { lock.release(); }
  }
  const smtp = nodemailer.createTransport({ host: s.smtpHost, port: 465, secure: true, auth, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 });

  return {
    async searchInbox(q) {
      const uids = await inMailbox('INBOX', (c) => c.search({ gmraw: q }, { uid: true }));
      return (Array.isArray(uids) ? uids : []).sort((a, b) => a - b).map(String);
    },
    async fetchRaw(uid) {
      return inMailbox('INBOX', async (c) => {
        const m = await c.fetchOne(uid, { source: true, size: true }, { uid: true });
        return m && m.source ? { source: m.source, size: m.size ?? m.source.length } : null;
      });
    },
    async addLabels(uid, labels) {
      const c = await imap();
      if (!labelsReady) {
        // Gmail labels are folders over IMAP. Create them once; "already exists" is fine.
        for (const l of [PROCESSED_LABEL, SET_ASIDE_LABEL]) { try { await c.mailboxCreate(l); } catch { /* exists */ } }
        labelsReady = true;
      }
      await inMailbox('INBOX', (cc) => cc.messageFlagsAdd(uid, labels, { uid: true, useLabels: true }).then(() => undefined));
    },
    async findMessageId(messageId) {
      const c = await imap();
      if (!allMail) allMail = (await c.list()).find((b) => b.specialUse === '\\All')?.path ?? '[Gmail]/All Mail';
      const id = messageId.replace(/^<|>$/g, '');
      const uids = await inMailbox(allMail, (cc) => cc.search({ gmraw: `rfc822msgid:${id}` }, { uid: true }));
      return Array.isArray(uids) && uids.length > 0;
    },
    async send(m) {
      await smtp.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, messageId: m.messageId, headers: m.headers });
    },
    async close() {
      smtp.close();
      try { await client?.logout(); } catch { /* already closed */ }
      client = null;
    },
  };
}

/** Gmail search wants dates as YYYY/MM/DD. */
const gmailDate = (iso: string) => iso.replaceAll('-', '/');

interface LocalRecord { at: string; from?: string; subject: string; attachments?: number; reason?: string; to?: string; intendedTo?: string; providerMessageId?: string; idempotencyKey?: string; mode?: string; }

export class GmailMailbox implements MailProvider {
  readonly kind = 'gmail' as const;
  private lastPoll = 0;
  private stateDir: string;

  constructor(private s: GmailSettings, private t: GmailTransport, private simulated: SimulatedMailbox, private now = () => Date.now()) {
    this.stateDir = path.join(simulated.dir, 'gmail');
    mkdirSync(this.stateDir, { recursive: true });
  }

  describe() {
    const send = this.s.send === 'off' ? 'sending simulated' : this.s.send === 'test' ? `test sends to ${this.s.testTo}` : 'live sending (allowlist)';
    return `Gmail ${this.s.address} · ${send}`.slice(0, 80);
  }
  mode() { return this.s.send === 'off' ? 'gmail-receive' : `gmail-${this.s.send}`; }
  acceptedBy() {
    if (this.s.send === 'off') return 'the simulated provider (Gmail sending is off)';
    return this.s.send === 'test' ? `Gmail ${this.s.address} (test copy to ${this.s.testTo})` : `Gmail ${this.s.address}`;
  }
  failureMode() { return this.s.send === 'off' ? this.simulated.failureMode() : 'none'; }
  settings() { return this.s; }

  /** The day reading starts: JARVIS_GMAIL_SINCE, else the day JARVIS first ran in Gmail mode (kept in a local file). */
  since(): string {
    if (this.s.since) return this.s.since;
    const f = path.join(this.stateDir, 'state.json');
    try { const st = JSON.parse(readFileSync(f, 'utf8')); if (/^\d{4}-\d{2}-\d{2}$/.test(st.since)) return st.since; } catch { /* first run */ }
    const since = new Date(this.now()).toISOString().slice(0, 10);
    writeFileSync(f, JSON.stringify({ since }, null, 2));
    return since;
  }

  query(): string {
    return [`-label:${PROCESSED_LABEL}`, '-from:me', `after:${gmailDate(this.since())}`, this.s.filter].filter(Boolean).join(' ');
  }

  /* ---- incoming ---- */

  async pending(): Promise<string[]> {
    if (this.now() - this.lastPoll < this.s.pollMs) return [];
    this.lastPoll = this.now();
    return (await this.t.searchInbox(this.query())).slice(0, MAX_PER_PASS);
  }

  async read(uid: string): Promise<InboxEmail> {
    const raw = await this.t.fetchRaw(uid);
    if (!raw) throw new InboxFormatError('The message is no longer in the inbox.');
    if (raw.size > MAX_MESSAGE_BYTES) throw new InboxFormatError(`The message is larger than ${MAX_MESSAGE_BYTES / 1024 / 1024} MB.`);
    const p = await simpleParser(raw.source);
    if (p.headers.has('x-dgt-notification')) throw new InboxFormatError('This is a message JARVIS sent itself.');
    const from = p.from?.value?.[0]?.address?.trim().toLowerCase();
    if (!from) throw new InboxFormatError('The email has no sender address.');
    const to = (Array.isArray(p.to) ? p.to[0] : p.to)?.value?.[0]?.address ?? this.s.address;
    const attachments = p.attachments
      .filter((a) => a.contentDisposition === 'attachment' || /pdf/i.test(a.contentType) || !!a.filename)
      .slice(0, 10)
      .map((a, i) => ({ filename: a.filename || `attachment-${i + 1}`, mimeType: a.contentType || 'application/octet-stream', contentBase64: a.content.toString('base64') }));
    return {
      messageId: (p.messageId || `<gmail-uid-${uid}@${this.s.address}>`).slice(0, 300),
      from, to, subject: (p.subject ?? '').slice(0, 500), body: (p.text ?? '').slice(0, 100_000),
      receivedAt: (p.date ?? new Date(this.now())).toISOString(), attachments,
    };
  }

  async markProcessed(uid: string) {
    await this.t.addLabels(uid, [PROCESSED_LABEL]);
  }

  async reject(uid: string, reason: string) {
    await this.t.addLabels(uid, [PROCESSED_LABEL, SET_ASIDE_LABEL]);
    this.record('set-aside', { at: new Date(this.now()).toISOString(), subject: `Gmail message ${uid}`, reason });
  }

  /** Called by the inbox agent after the platform stored the email; only for the local page. */
  noteHandled(e: InboxEmail) {
    this.record('received', { at: new Date(this.now()).toISOString(), from: e.from, subject: e.subject, attachments: e.attachments.length });
  }

  /* ---- outgoing ---- */

  messageIdFor(idempotencyKey: string) {
    return `<dgt-${idempotencyKey.replace(/[^A-Za-z0-9._-]/g, '-')}@jarvis.dgt>`;
  }

  allowed(address: string): boolean {
    const a = address.trim().toLowerCase();
    return this.s.allowlist.some((x) => (x.startsWith('@') ? a.endsWith(x) : a === x));
  }

  async send(m: { idempotencyKey: string; to: string; subject: string; body: string }): Promise<string> {
    if (this.s.send === 'off') return this.simulated.send(m);
    let to = m.to, subject = m.subject, text = m.body;
    if (this.s.send === 'test') {
      to = this.s.testTo;
      subject = `[DGT test, meant for ${m.to}] ${m.subject}`;
      text = `TEST COPY. JARVIS_GMAIL_SEND=test: this approved message was sent only to ${this.s.testTo}, not to ${m.to}.\n\n${m.body}`;
    } else if (!this.allowed(m.to)) {
      throw new ProviderError('blocked', `${m.to} is not on JARVIS_SEND_ALLOWLIST, so JARVIS did not send it.`);
    }
    const messageId = this.messageIdFor(m.idempotencyKey);
    try {
      await this.t.send({ from: `DGT JARVIS <${this.s.address}>`, to, subject, text, messageId,
        headers: { 'X-DGT-Notification': m.idempotencyKey, 'Auto-Submitted': 'auto-generated' } });
    } catch (e: any) {
      const code = Number(e?.responseCode);
      // A clear "no" from the server (4xx/5xx): not accepted. Anything else (lost connection, timeout): unknown, so a
      // timeout, and JARVIS searches the mailbox for the Message-ID before it tries again.
      if (code >= 400) throw new ProviderError('refused', `Gmail refused the message (${code}): ${String(e?.response ?? e?.message ?? '').slice(0, 200)}`);
      throw new ProviderError('timeout', `No clear answer from Gmail (${e?.code ?? e?.message ?? 'error'}).`);
    }
    this.record('sent', { at: new Date(this.now()).toISOString(), to, intendedTo: m.to, subject, providerMessageId: messageId, idempotencyKey: m.idempotencyKey, mode: this.s.send });
    return messageId;
  }

  async lookup(idempotencyKey: string): Promise<{ providerMessageId: string } | null> {
    if (this.s.send === 'off') return this.simulated.lookup(idempotencyKey);
    const providerMessageId = this.messageIdFor(idempotencyKey);
    if (this.list('sent', Infinity).some((r) => r.idempotencyKey === idempotencyKey)) return { providerMessageId };
    return (await this.t.findMessageId(providerMessageId)) ? { providerMessageId } : null;
  }

  /* ---- local record for the JARVIS page (this computer only; no passwords) ---- */

  private record(kind: 'received' | 'set-aside' | 'sent', r: LocalRecord) {
    appendFileSync(path.join(this.stateDir, `${kind}.jsonl`), `${JSON.stringify(r)}\n`);
  }

  list(kind: 'received' | 'set-aside' | 'sent', limit = 30): LocalRecord[] {
    const f = path.join(this.stateDir, `${kind}.jsonl`);
    if (!existsSync(f)) return [];
    return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as LocalRecord).reverse().slice(0, limit);
  }

  close() { return this.t.close(); }
}
