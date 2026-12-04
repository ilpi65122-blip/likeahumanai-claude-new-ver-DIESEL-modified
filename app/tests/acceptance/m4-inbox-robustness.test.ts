// Milestone 4 WORKER test (two real processes), added after the first checker run: one unusable file in the simulated inbox
// must not stop JARVIS. Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("Unknown senders or ambiguous
// attachments go to manual review"; JARVIS keeps working), instruction.md "Rules decided" (simulated mailbox). A sample file
// copied by hand into the inbox (attachment named by path) is read like a dropped sample. Also: a revoked member gets 403 on
// the JARVIS page (contract: the page is for members with an active membership). All data is fictional test data.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_DIR, CASE_ID, count, killChildren, runJarvis, startLivePlatform, type LivePlatform } from './_m4.js';

let live: LivePlatform;
const q = (sql: string, params: unknown[] = []) => count(live.t.db, sql, params);
const inbox = () => path.join(live.mailbox, 'inbox');
const rejected = () => path.join(live.mailbox, 'rejected');

beforeAll(async () => {
  live = await startLivePlatform();
  await runJarvis(live); // creates the folders and handles the seed events
  writeFileSync(path.join(inbox(), '1-broken.json'), '{ this is not json');
  writeFileSync(path.join(inbox(), '2-bad-attachment.json'), JSON.stringify({ messageId: '<bad-att@mail.simulated>', from: 'leon.hart@northquay.example',
    subject: `${CASE_ID} sheet`, attachments: [{ filename: 'x.pdf', file: '../../../etc/passwd' }] }));
  copyFileSync(path.join(APP_DIR, 'samples', 'emails', 'a-leon-specification.json'), path.join(inbox(), '3-sample-a.json'));
  await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`); // and replay every event at the same time
});
afterAll(async () => { killChildren(); await live?.close(); });

describe('Unusable inbox files are set aside; the rest of the work goes on', () => {
  it('JARVIS finishes the pass and exits 0 when idle (it does not loop on the bad files)', async () => {
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toMatch(/rejected folder/);
  });
  it('both bad files are in rejected/ with a reason; the inbox is empty', async () => {
    for (const f of ['1-broken.json', '2-bad-attachment.json']) {
      expect(existsSync(path.join(rejected(), f))).toBe(true);
      expect(readFileSync(path.join(rejected(), `${f}.reason.txt`), 'utf8').trim().length).toBeGreaterThan(5);
      expect(existsSync(path.join(inbox(), f))).toBe(false);
    }
  });
  it('the bad attachment path did not read a file outside the samples folder (nothing stored for it)', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM inbound_emails WHERE provider_message_id = '<bad-att@mail.simulated>'`)).toBe(0);
  });
  it('the sample copied in by hand (attachment named by path) is matched to the case with its PDF', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM inbound_emails WHERE provider_message_id = '<sample-a-leon-specification@mail.simulated>' AND status = 'matched' AND case_id = $1`, [CASE_ID])).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM inbound_attachments a JOIN inbound_emails e ON e.id = a.email_id WHERE e.provider_message_id = '<sample-a-leon-specification@mail.simulated>'`)).toBe(1);
  });
  it('every committed event is still acknowledged (events were not blocked by the bad files)', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM outbox_events e WHERE NOT EXISTS (SELECT 1 FROM jarvis_event_acks a WHERE a.event_id = e.id)`)).toBe(0);
  });
});

describe('Revoked member and the JARVIS page', () => {
  it('Tom (revoked) gets 403 on /jarvis and /api/jarvis', async () => {
    expect((await live.p.tom.get('/jarvis')).statusCode).toBe(403);
    expect((await live.p.tom.get('/api/jarvis')).statusCode).toBe(403);
  });
});
