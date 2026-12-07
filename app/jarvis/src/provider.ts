// The SIMULATED email provider: local folders only. Nothing is received from or sent to a real mailbox.
//   inbox/      emails waiting for the inbox agent (dropped from the mailbox page or by the demo)
//   processed/  emails JARVIS handed to the platform
//   rejected/   files JARVIS could not read as an email (with a .reason.txt); they never block the other work
//   sent/       notifications the provider "accepted" (one file per accepted send; no real delivery)
// Like a plain mail server it does not deduplicate sends itself: JARVIS checks receipts (lookup) before any send.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FailureMode } from './config.js';

export class InboxFormatError extends Error {}

/** timeout: the provider may or may not have accepted it (JARVIS checks receipts). refused: not accepted, retry later.
 *  blocked: JARVIS's own safety rules forbid this send (for example a recipient outside the allowlist); never retried. */
export class ProviderError extends Error {
  constructor(public kind: 'timeout' | 'refused' | 'blocked', message: string) { super(message); }
}

type MaybePromise<T> = T | Promise<T>;

/** What the agents need from a mailbox: the simulated folders (default) or the real Gmail mailbox (gmail.ts). */
export interface MailProvider {
  readonly kind: 'simulated' | 'gmail';
  /** Short label for the platform's JARVIS page (max 80 characters). */
  describe(): string;
  /** simulated | gmail-receive (sending stays simulated) | gmail-test (sends only to the test address) | gmail-live */
  mode(): string;
  failureMode(): string;
  /** Who accepted a sent message, for the delivery record: "the simulated provider" or the real Gmail account. */
  acceptedBy(): string;
  pending(): MaybePromise<string[]>;
  read(ref: string): MaybePromise<InboxEmail>;
  reject(ref: string, reason: string): MaybePromise<void>;
  markProcessed(ref: string): MaybePromise<void>;
  /** Optional: remember a handed-over email for the local JARVIS page. */
  noteHandled?(e: InboxEmail): void;
  send(m: { idempotencyKey: string; to: string; subject: string; body: string }): MaybePromise<string>;
  lookup(idempotencyKey: string): MaybePromise<{ providerMessageId: string } | null>;
}

export interface InboxEmail {
  messageId: string; from: string; to: string; subject: string; body: string; receivedAt: string;
  attachments: { filename: string; mimeType: string; contentBase64: string }[];
}

export interface SentRecord { providerMessageId: string; idempotencyKey: string; to: string; subject: string; body: string; acceptedAt: string; simulated: true; }

export const SIMULATED_FOOTER = '(Simulated email: nothing is sent.)';

export class SimulatedMailbox implements MailProvider {
  readonly kind = 'simulated' as const;
  describe() { return 'simulated mailbox'; }
  mode() { return 'simulated'; }
  acceptedBy() { return 'the simulated provider'; }
  readonly inbox: string; readonly processed: string; readonly rejected: string; readonly sent: string; private settings: string;
  constructor(public dir: string, private samplesDir: string, private defaultMode: FailureMode) {
    this.inbox = path.join(dir, 'inbox');
    this.processed = path.join(dir, 'processed');
    this.rejected = path.join(dir, 'rejected');
    this.sent = path.join(dir, 'sent');
    this.settings = path.join(dir, 'settings.json');
    for (const d of [this.inbox, this.processed, this.rejected, this.sent]) mkdirSync(d, { recursive: true });
  }

  failureMode(): FailureMode {
    try {
      const s = JSON.parse(readFileSync(this.settings, 'utf8'));
      if (['none', 'timeout_after_send', 'refuse'].includes(s.failureMode)) return s.failureMode;
    } catch { /* no settings yet */ }
    return this.defaultMode;
  }

  setFailureMode(mode: FailureMode) {
    writeFileSync(this.settings, JSON.stringify({ failureMode: mode }, null, 2));
  }

  /* ---- incoming ---- */

  pending(): string[] {
    return readdirSync(this.inbox).filter((f) => f.endsWith('.json')).sort();
  }

  /** Reads and checks one inbox file. A sample file copied in by hand may name its attachment by `file` (a path in
   *  app/samples); that is read here. Anything else that is not a complete email throws InboxFormatError. */
  read(file: string): InboxEmail {
    let e: any;
    try { e = JSON.parse(readFileSync(path.join(this.inbox, file), 'utf8')); } catch { throw new InboxFormatError('The file is not valid JSON.'); }
    if (!e || typeof e !== 'object') throw new InboxFormatError('The file is not an email.');
    for (const k of ['messageId', 'from', 'subject']) if (typeof e[k] !== 'string' || !e[k].trim()) throw new InboxFormatError(`The email has no "${k}".`);
    if (e.attachments !== undefined && !Array.isArray(e.attachments)) throw new InboxFormatError('"attachments" is not a list.');
    const attachments = (e.attachments ?? []).map((a: any, i: number) => {
      if (!a || typeof a.filename !== 'string') throw new InboxFormatError(`Attachment ${i + 1} has no file name.`);
      if (typeof a.contentBase64 === 'string') return { filename: a.filename, mimeType: a.mimeType ?? 'application/octet-stream', contentBase64: a.contentBase64 };
      if (typeof a.file === 'string') {
        const p = path.resolve(path.join(this.samplesDir, 'emails'), a.file);
        if (!p.startsWith(this.samplesDir + path.sep) || !existsSync(p)) throw new InboxFormatError(`Attachment ${i + 1} names a file that is not in the samples folder.`);
        return { filename: a.filename, mimeType: a.mimeType ?? 'application/pdf', contentBase64: readFileSync(p).toString('base64') };
      }
      throw new InboxFormatError(`Attachment ${i + 1} has no content.`);
    });
    return { messageId: e.messageId, from: e.from, to: typeof e.to === 'string' ? e.to : 'cases@dgt.example', subject: e.subject,
      body: typeof e.body === 'string' ? e.body : '', receivedAt: typeof e.receivedAt === 'string' ? e.receivedAt : new Date().toISOString(), attachments };
  }

  /** Moves a file JARVIS could not use out of the inbox, with the reason next to it, so it never blocks other work. */
  reject(file: string, reason: string) {
    const from = path.join(this.inbox, file);
    if (!existsSync(from)) return;
    renameSync(from, path.join(this.rejected, file));
    writeFileSync(path.join(this.rejected, `${file}.reason.txt`), `${reason}\n`);
  }

  listRejected(): { file: string; reason: string }[] {
    return readdirSync(this.rejected).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 30).map((f) => {
      let reason = '';
      try { reason = readFileSync(path.join(this.rejected, `${f}.reason.txt`), 'utf8').trim(); } catch { /* none */ }
      return { file: f, reason };
    });
  }

  markProcessed(file: string) {
    const from = path.join(this.inbox, file);
    if (existsSync(from)) renameSync(from, path.join(this.processed, file));
  }

  listProcessed(): InboxEmail[] {
    return readdirSync(this.processed).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 30)
      .map((f) => JSON.parse(readFileSync(path.join(this.processed, f), 'utf8')));
  }

  /** Puts a fictional sample email (app/samples/emails/NAME.json) into the inbox. Its message ID is fixed, so dropping it twice gives one email. */
  dropSample(name: string): InboxEmail {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('Unknown sample.');
    const file = path.join(this.samplesDir, 'emails', `${name}.json`);
    if (!existsSync(file)) throw new Error('Unknown sample.');
    const s = JSON.parse(readFileSync(file, 'utf8'));
    const attachments = (s.attachments ?? []).map((a: any) => {
      const p = path.resolve(path.join(this.samplesDir, 'emails'), a.file);
      if (!p.startsWith(this.samplesDir)) throw new Error('Sample attachment outside the samples folder.');
      return { filename: a.filename, mimeType: a.mimeType ?? 'application/pdf', contentBase64: readFileSync(p).toString('base64') };
    });
    return this.deliverToInbox({ messageId: s.messageId, from: s.from, to: s.to, subject: s.subject, body: s.body, receivedAt: new Date().toISOString(), attachments }, name);
  }

  /** A hand-written email from the mailbox page. */
  compose(e: { from: string; subject: string; body: string; attachSample?: string }) {
    const attachments = [];
    if (e.attachSample) {
      const p = path.join(this.samplesDir, path.basename(e.attachSample));
      if (existsSync(p)) attachments.push({ filename: path.basename(p), mimeType: p.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream', contentBase64: readFileSync(p).toString('base64') });
    }
    return this.deliverToInbox({ messageId: `<${randomUUID()}@mail.simulated>`, from: e.from, to: 'cases@dgt.example', subject: e.subject, body: e.body,
      receivedAt: new Date().toISOString(), attachments }, 'composed');
  }

  deliverToInbox(e: InboxEmail, label: string): InboxEmail {
    const name = `${Date.now()}-${label}-${randomUUID().slice(0, 8)}.json`;
    writeFileSync(path.join(this.inbox, name), JSON.stringify(e, null, 2));
    return e;
  }

  /* ---- outgoing ---- */

  /** Accepts one message (writes it to sent/). Failure modes for the retry tests: refuse (nothing written) or a timeout AFTER writing. */
  send(m: { idempotencyKey: string; to: string; subject: string; body: string }): string {
    const mode = this.failureMode();
    if (mode === 'refuse') throw new ProviderError('refused', 'Simulated provider refused the message (SIMULATE_SEND_FAILURE=refuse).');
    const providerMessageId = `<${randomUUID()}@provider.simulated>`;
    const rec: SentRecord = { providerMessageId, idempotencyKey: m.idempotencyKey, to: m.to, subject: m.subject, body: `${m.body}\n\n${SIMULATED_FOOTER}`, acceptedAt: new Date().toISOString(), simulated: true };
    writeFileSync(path.join(this.sent, `${Date.now()}-${randomUUID().slice(0, 8)}.json`), JSON.stringify(rec, null, 2));
    if (mode === 'timeout_after_send') throw new ProviderError('timeout', 'Simulated provider timed out after accepting the message (SIMULATE_SEND_FAILURE=timeout_after_send).');
    return providerMessageId;
  }

  /** The receipt check: did the provider already accept a message with this idempotency key? */
  lookup(idempotencyKey: string): SentRecord | null {
    for (const f of readdirSync(this.sent).filter((x) => x.endsWith('.json'))) {
      const r = JSON.parse(readFileSync(path.join(this.sent, f), 'utf8')) as SentRecord;
      if (r.idempotencyKey === idempotencyKey) return r;
    }
    return null;
  }

  listSent(): SentRecord[] {
    return readdirSync(this.sent).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => JSON.parse(readFileSync(path.join(this.sent, f), 'utf8')));
  }
}
