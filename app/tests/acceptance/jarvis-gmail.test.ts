// JARVIS with a real Gmail mailbox (JARVIS_MAIL_MODE=gmail), tested against a FAKE Gmail: no test here connects to
// Google, reads a real inbox or sends a real email. The fake stands in for IMAP/SMTP behind the GmailTransport interface.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" (start with email; unknown senders go to manual review;
// humans approve drafts; recheck recipient access at send time; deduplicate retries; check provider receipts after
// ambiguous send failures) and CLAUDE.md section 5 (live email only after the owner's yes: given 2026-12-07; no secrets in
// the repo). The simulated mailbox stays the default. All people, companies and addresses are fictional test data.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readConfig, readGmail, type GmailSettings } from '../../jarvis/src/config.js';
import { GmailMailbox, PROCESSED_LABEL, SET_ASIDE_LABEL, type GmailTransport, type OutgoingMail } from '../../jarvis/src/gmail.js';
import { ProviderError, SimulatedMailbox } from '../../jarvis/src/provider.js';
import { createWorker } from '../../jarvis/src/worker.js';
import { CASE_ID, EMAILS, TOKEN, correctionDraft, specPdf, startLivePlatform, type LivePlatform } from './_m4.js';

const APP_PASSWORD = 'abcd efgh ijkl mnop'; // a fake app password: 16 letters, spaces allowed as Google shows them
const BASE = { JARVIS_MAIL_MODE: 'gmail', JARVIS_GMAIL_ADDRESS: 'jarvis.test@gmail.example', JARVIS_GMAIL_APP_PASSWORD: APP_PASSWORD };

/** A fake Gmail: an inbox of raw messages, labels, and the messages "sent". */
class FakeGmail implements GmailTransport {
  inbox = new Map<string, { source: Buffer; labels: Set<string> }>();
  sent: OutgoingMail[] = [];
  queries: string[] = [];
  failNextSend: null | { responseCode?: number; code?: string; acceptFirst?: boolean } = null;
  failSearch: string | null = null;
  private uid = 100;
  add(source: Buffer) { const id = String(++this.uid); this.inbox.set(id, { source, labels: new Set() }); return id; }
  async searchInbox(q: string) {
    if (this.failSearch) throw new Error(this.failSearch);
    this.queries.push(q);
    return [...this.inbox.entries()].filter(([, m]) => !m.labels.has(PROCESSED_LABEL)).map(([id]) => id);
  }
  async fetchRaw(uid: string) { const m = this.inbox.get(uid); return m ? { source: m.source, size: m.source.length } : null; }
  async addLabels(uid: string, labels: string[]) { for (const l of labels) this.inbox.get(uid)?.labels.add(l); }
  async findMessageId(id: string) { return this.sent.some((m) => m.messageId === id); }
  async send(m: OutgoingMail) {
    const f = this.failNextSend;
    this.failNextSend = null;
    if (f?.acceptFirst) this.sent.push(m); // accepted by Gmail, but the answer was lost
    if (f) throw Object.assign(new Error('fake failure'), { responseCode: f.responseCode, code: f.code, response: f.responseCode ? `${f.responseCode} fake` : undefined });
    this.sent.push(m);
  }
  async close() { /* nothing */ }
}

async function rawEmail(o: { from: string; subject: string; text?: string; pdf?: Buffer; headers?: Record<string, string> }): Promise<Buffer> {
  return new MailComposer({
    from: o.from, to: BASE.JARVIS_GMAIL_ADDRESS, subject: o.subject, text: o.text ?? 'Fictional test email.', headers: o.headers,
    messageId: `<fake-${Math.random().toString(36).slice(2)}@gmail.example>`, date: new Date('2026-12-10T09:00:00Z'),
    attachments: o.pdf ? [{ filename: 'DGT-2027-027-specification-sheet.pdf', content: o.pdf, contentType: 'application/pdf' }] : [],
  }).compile().build();
}

const dirs: string[] = [];
function tmpMailbox() { const d = mkdtempSync(path.join(os.tmpdir(), 'dgt-gmail-')); dirs.push(d); return new SimulatedMailbox(d, path.resolve('samples'), 'none'); }
function box(env: Record<string, string> = {}, now = () => Date.parse('2026-12-10T10:00:00Z')) {
  const s: GmailSettings = readGmail({ ...BASE, ...env });
  const fake = new FakeGmail();
  const sim = tmpMailbox();
  return { s, fake, sim, g: new GmailMailbox(s, fake, sim, now) };
}
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

describe('Settings: simulated stays the default; Gmail needs an explicit switch and an app password', () => {
  it('without JARVIS_MAIL_MODE JARVIS uses the simulated mailbox', () => {
    expect(readConfig({}).mailMode).toBe('simulated');
    expect(readConfig({}).gmail).toBeUndefined();
  });
  it('gmail mode without an app password refuses to start, and never prints the password', () => {
    expect(() => readConfig({ JARVIS_MAIL_MODE: 'gmail', JARVIS_GMAIL_ADDRESS: 'a@gmail.example' })).toThrow(/JARVIS_GMAIL_APP_PASSWORD/);
    try { readConfig({ ...BASE, JARVIS_GMAIL_APP_PASSWORD: 'wrong-length-secret' }); } catch (e) { expect(String(e)).not.toContain('wrong-length-secret'); }
  });
  it('the address falls back to JARVIS_LIVE_MAILBOX; spaces in the app password are removed', () => {
    const g = readGmail({ JARVIS_LIVE_MAILBOX: 'Owner@Gmail.example', JARVIS_GMAIL_APP_PASSWORD: APP_PASSWORD });
    expect(g.address).toBe('owner@gmail.example');
    expect(g.appPassword).toBe('abcdefghijklmnop');
  });
  it('sending is off by default; test mode goes to the mailbox itself; live needs an allowlist', () => {
    expect(readGmail(BASE).send).toBe('off');
    expect(readGmail({ ...BASE, JARVIS_GMAIL_SEND: 'test' }).testTo).toBe(BASE.JARVIS_GMAIL_ADDRESS);
    expect(() => readGmail({ ...BASE, JARVIS_GMAIL_SEND: 'live' })).toThrow(/JARVIS_SEND_ALLOWLIST/);
    expect(readGmail({ ...BASE, JARVIS_GMAIL_SEND: 'live', JARVIS_SEND_ALLOWLIST: 'a@b.example, @northquay.example' }).allowlist).toEqual(['a@b.example', '@northquay.example']);
    expect(() => readGmail({ ...BASE, JARVIS_GMAIL_SEND: 'maybe' })).toThrow(/off, test or live/);
  });
});

describe('Reading the Gmail inbox', () => {
  it('searches only unhandled inbox mail since the start day, not from itself, with "DGT" in the subject', async () => {
    const { g, fake } = box();
    await g.pending();
    expect(fake.queries[0]).toBe(`-label:${PROCESSED_LABEL} -from:me after:2026/12/10 subject:DGT`);
    const custom = box({ JARVIS_GMAIL_FILTER: '', JARVIS_GMAIL_SINCE: '2026-12-01' });
    await custom.g.pending();
    expect(custom.fake.queries[0]).toBe(`-label:${PROCESSED_LABEL} -from:me after:2026/12/01`);
  });
  it('checks Gmail at most once per JARVIS_GMAIL_POLL_MS', async () => {
    let t = 0;
    const { g, fake } = box({ JARVIS_GMAIL_POLL_MS: '30000' }, () => t);
    t = 100000; await g.pending(); await g.pending();
    expect(fake.queries).toHaveLength(1);
    t += 30000; await g.pending();
    expect(fake.queries).toHaveLength(2);
  });
  it('turns a real MIME email into the same shape as a simulated one, with its PDF attachment', async () => {
    const { g, fake } = box();
    const uid = fake.add(await rawEmail({ from: `Leon Hart <${EMAILS.leon}>`, subject: `${CASE_ID} specification sheet`, pdf: specPdf() }));
    const e = await g.read(uid);
    expect(e.from).toBe(EMAILS.leon);
    expect(e.subject).toBe(`${CASE_ID} specification sheet`);
    expect(e.messageId).toMatch(/^<fake-.*@gmail\.example>$/);
    expect(e.attachments).toHaveLength(1);
    expect(Buffer.from(e.attachments[0].contentBase64, 'base64').equals(specPdf())).toBe(true);
  });
  it('a message JARVIS sent itself is set aside, not read as new mail', async () => {
    const { g, fake } = box();
    const uid = fake.add(await rawEmail({ from: BASE.JARVIS_GMAIL_ADDRESS, subject: 'DGT test', headers: { 'X-DGT-Notification': 'jnt_x' } }));
    await expect(g.read(uid)).rejects.toThrow(/sent itself/);
    await g.reject(uid, 'own message');
    expect([...fake.inbox.get(uid)!.labels]).toEqual([PROCESSED_LABEL, SET_ASIDE_LABEL]);
  });
});

describe('Sending approved notifications', () => {
  const msg = { idempotencyKey: 'jnt_test_1', to: EMAILS.leon, subject: `${CASE_ID}: please attach the sheet`, body: 'Dear Leon, ... (fictional)' };

  it('JARVIS_GMAIL_SEND=off (default): nothing goes to Gmail; the simulated sent folder gets it, labelled simulated', async () => {
    const { g, fake, sim } = box();
    await g.send(msg);
    expect(fake.sent).toHaveLength(0);
    const files = readdirSync(sim.sent);
    expect(files).toHaveLength(1);
    expect(sim.listSent()[0].body).toContain('(Simulated email: nothing is sent.)');
    expect(await g.lookup(msg.idempotencyKey)).not.toBeNull();
  });
  it('test: the message goes only to the test address, with the intended recipient named', async () => {
    const { g, fake } = box({ JARVIS_GMAIL_SEND: 'test', JARVIS_GMAIL_TEST_TO: 'owner-test@gmail.example' });
    const id = await g.send(msg);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].to).toBe('owner-test@gmail.example');
    expect(fake.sent[0].subject).toBe(`[DGT test, meant for ${EMAILS.leon}] ${msg.subject}`);
    expect(fake.sent[0].text).toMatch(/^TEST COPY/);
    expect(fake.sent[0].messageId).toBe(id);
    expect(fake.sent[0].headers['X-DGT-Notification']).toBe('jnt_test_1');
  });
  it('live: an allow-listed recipient gets it; anyone else is blocked and nothing is sent', async () => {
    const { g, fake } = box({ JARVIS_GMAIL_SEND: 'live', JARVIS_SEND_ALLOWLIST: '@northquay.example' });
    await g.send(msg);
    expect(fake.sent.map((m) => m.to)).toEqual([EMAILS.leon]);
    const err = await g.send({ ...msg, idempotencyKey: 'jnt_test_2', to: 'someone@elsewhere.example' }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.kind).toBe('blocked');
    expect(fake.sent).toHaveLength(1);
  });
  it('a Gmail "no" (4xx/5xx) is a refusal; a lost answer is a timeout, and the receipt check then finds the message', async () => {
    const { g, fake } = box({ JARVIS_GMAIL_SEND: 'test' });
    fake.failNextSend = { responseCode: 550 };
    expect((await g.send(msg).catch((e) => e)).kind).toBe('refused');
    expect(await g.lookup(msg.idempotencyKey)).toBeNull();
    fake.failNextSend = { code: 'ETIMEDOUT', acceptFirst: true };
    expect((await g.send(msg).catch((e) => e)).kind).toBe('timeout');
    expect(await g.lookup(msg.idempotencyKey)).toEqual({ providerMessageId: g.messageIdFor(msg.idempotencyKey) });
  });
});

describe('End to end with the platform and a fake Gmail (one JARVIS pass at a time, in this process)', () => {
  let live: LivePlatform; let fake: FakeGmail; let worker: ReturnType<typeof createWorker>;
  const env = (extra: Record<string, string>) => ({ ...BASE, PLATFORM_URL: live.url, JARVIS_SERVICE_TOKEN: TOKEN, JARVIS_MAILBOX_DIR: live.mailbox, JARVIS_RETRY_BASE_MS: '1', JARVIS_MAX_TRIES: '2', ...extra });
  const start = (extra: Record<string, string>) => {
    fake = fake ?? new FakeGmail();
    worker = createWorker(readConfig(env(extra)), { gmailTransport: fake });
    return worker;
  };
  beforeAll(async () => { live = await startLivePlatform(); });
  afterAll(async () => { await live?.close(); });

  it('Leon emails the sheet to the Gmail mailbox: the platform matches it to the case once, and Gmail gets the label', async () => {
    start({ JARVIS_GMAIL_SEND: 'test' });
    const uid = fake.add(await rawEmail({ from: `Leon Hart <${EMAILS.leon}>`, subject: `${CASE_ID} specification sheet`, pdf: specPdf() }));
    expect(await worker.tick()).toBeGreaterThan(0);
    const rows = (await live.t.db.query(`SELECT status, case_id, from_address FROM inbound_emails WHERE provider_message_id LIKE '<fake-%'`)).rows;
    expect(rows).toEqual([{ status: 'matched', case_id: CASE_ID, from_address: EMAILS.leon }]);
    expect(fake.inbox.get(uid)!.labels.has(PROCESSED_LABEL)).toBe(true);
    const audit = (await live.t.db.query(`SELECT details FROM audit_log WHERE action = 'email_matched' ORDER BY id DESC LIMIT 1`)).rows;
    expect(audit[0].details.simulated).toBe(false); // the audit says this one came from the real mailbox
  });

  it('an unknown sender goes to manual review, as before', async () => {
    fake.add(await rawEmail({ from: 'stranger@unknown.example', subject: `${CASE_ID} offer`, pdf: specPdf() }));
    worker = createWorker(readConfig(env({ JARVIS_GMAIL_SEND: 'test' })), { gmailTransport: fake });
    await worker.tick();
    const r = (await live.t.db.query(`SELECT status FROM inbound_emails WHERE from_address = 'stranger@unknown.example'`)).rows;
    expect(r).toEqual([{ status: 'manual_review' }]);
  });

  it('nothing is sent before a person approves; after Mara approves, test mode sends one copy to the test address only', async () => {
    expect(fake.sent).toHaveLength(0);
    const d = await correctionDraft(live.p.mara);
    const a = await live.p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version });
    expect(a.statusCode, a.body).toBe(200);
    await worker.tick();
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].to).toBe(BASE.JARVIS_GMAIL_ADDRESS);
    expect(fake.sent[0].subject).toContain('meant for');
    expect(fake.sent[0].text).not.toContain('Simulated email');
    const n = (await live.t.db.query(`SELECT status FROM jarvis_notifications WHERE id = $1`, [a.json().notificationId])).rows[0];
    expect(n.status).toBe('delivered');
  });

  it('replaying every event sends nothing twice (the Message-ID is found in Gmail first)', async () => {
    await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`);
    await live.t.db.query(`UPDATE jarvis_notifications SET status = 'queued'`);
    worker = createWorker(readConfig(env({ JARVIS_GMAIL_SEND: 'test' })), { gmailTransport: fake });
    await worker.tick();
    expect(fake.sent).toHaveLength(1);
  });

  it('the platform shows that JARVIS uses live Gmail in test mode', async () => {
    const st = (await live.t.db.query(`SELECT worker_info FROM jarvis_state WHERE id = 'jarvis'`)).rows[0].worker_info;
    expect(st.mailMode).toBe('gmail-test');
    expect(st.provider).toContain(BASE.JARVIS_GMAIL_ADDRESS);
    const page = await live.p.mara.get('/jarvis');
    expect(page.body).toContain('Live email');
  });

  it('a Gmail outage is logged and case events still flow', async () => {
    fake.failSearch = 'Gmail unreachable (fake)';
    worker = createWorker(readConfig(env({ JARVIS_GMAIL_SEND: 'test' })), { gmailTransport: fake });
    const r = await worker.tick();
    expect(r).toBeGreaterThanOrEqual(0);
    expect(worker.state.mailboxError).toContain('Gmail unreachable');
    expect(worker.state.platformOnline).toBe(true);
    fake.failSearch = null;
  });
});
