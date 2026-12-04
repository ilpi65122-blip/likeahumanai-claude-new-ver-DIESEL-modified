// Milestone 4 WORKER tests (two real processes): the platform listens on a real port; JARVIS runs as a separate program
// (`tsx jarvis/src/main.ts`) that reaches it only over HTTP with the service token.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "MVP build order and acceptance checks" step 4 ("Restart a worker after a committed
// update. Replay the event and verify one task and one notification"), "Two-server design" ("JARVIS has no direct database access",
// "Deduplicate retries"), "Relational model" ("Enforce uniqueness for ... event handling"); instruction.md "Working means"
// (second item: stop after the platform saved a task but before the ack, restart, deliver the event a second time on purpose:
// exactly one task, one draft and one notification, audit with no gaps or duplicates) and "Rules decided" (Simulated email).
// Contract: app/docs/api-contract.md "Milestone 4" > "Delivery and retries (JARVIS)" (JARVIS_CRASH_AFTER=task_saved),
// "Event queue", "Email intake". All data is fictional test data.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CASE_ID, EMAILS, b64, correctionDraft, count, files, killChildren, queue, runJarvis, specPdf, startLivePlatform, type LivePlatform,
} from './_m4.js';

let live: LivePlatform;
const q = (sql: string, params: unknown[] = []) => count(live.t.db, sql, params);
const tasks = () => q(`SELECT count(*)::int AS n FROM jarvis_tasks WHERE kind = 'attachment_check'`);
const drafts = () => q(`SELECT count(*)::int AS n FROM jarvis_drafts WHERE kind = 'correction_request'`);
const seededId = async () => (await live.t.db.query(`SELECT id FROM outbox_events WHERE type = 'case.seeded'`)).rows[0].id as string;

beforeAll(async () => { live = await startLivePlatform(); });
afterAll(async () => { killChildren(); await live?.close(); });

describe('Worker crash after a saved task, before the ack (MVP build order step 4; JARVIS_CRASH_AFTER=task_saved)', () => {
  it('JARVIS with JARVIS_CRASH_AFTER=task_saved exits with code 3 after saving the Attachment check', async () => {
    const r = await runJarvis(live, { JARVIS_CRASH_AFTER: 'task_saved' });
    expect(r.code, r.out).toBe(3);
    expect(await tasks()).toBe(1);
    expect(await drafts()).toBe(1);
  });
  it('the case.seeded event was not acknowledged (the crash came before the ack)', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM jarvis_event_acks WHERE event_id = $1`, [await seededId()])).toBe(0);
  });
  it('restart without the crash switch: exits 0 when idle; still one task and one draft; the event is now acknowledged', async () => {
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(await tasks()).toBe(1);
    expect(await drafts()).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM jarvis_event_acks WHERE event_id = $1`, [await seededId()])).toBe(1);
  });
  it('every committed event is acknowledged exactly once', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM outbox_events e WHERE NOT EXISTS (SELECT 1 FROM jarvis_event_acks a WHERE a.event_id = e.id)`)).toBe(0);
  });
  it('audit: exactly one task_created and one draft_created; exactly one event_handled per event (no gaps, no duplicates)', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'task_created'`)).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'draft_created'`)).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM (SELECT entity_id FROM audit_log WHERE action = 'event_handled' GROUP BY entity_id HAVING count(*) > 1) x`)).toBe(0);
    const events = await q(`SELECT count(*)::int AS n FROM outbox_events`);
    expect(await q(`SELECT count(DISTINCT entity_id)::int AS n FROM audit_log WHERE action = 'event_handled'`)).toBe(events);
  });
});

describe('Every event delivered a second time on purpose (cursor reset to 0 in the database)', () => {
  it('UPDATE jarvis_state SET cursor_seq = 0, run JARVIS: still one task and one draft', async () => {
    await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`);
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(await tasks()).toBe(1);
    expect(await drafts()).toBe(1);
  });
  it('the replay wrote no second task_created and no second event_handled for any event', async () => {
    expect(await q(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'task_created'`)).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM (SELECT entity_id FROM audit_log WHERE action = 'event_handled' GROUP BY entity_id HAVING count(*) > 1) x`)).toBe(0);
  });
});

describe('Approved draft -> exactly one notification and one sent file, also after replays', () => {
  let nid: string;
  it('Mara approves the correction draft; JARVIS delivers it: one file in MAILBOX/sent; notification delivered', async () => {
    const d = await correctionDraft(live.p.mara);
    const a = await live.p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version });
    expect(a.statusCode, a.body).toBe(200);
    nid = a.json().notificationId;
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
    expect((await live.t.db.query(`SELECT status FROM jarvis_notifications WHERE id = $1`, [nid])).rows[0].status).toBe('delivered');
  });
  it('all events replayed again (cursor 0): still one sent file, one notification, one delivered audit entry', async () => {
    await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`);
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
    expect(await q(`SELECT count(*)::int AS n FROM jarvis_notifications`)).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'notification_delivered'`)).toBe(1);
    expect(await tasks()).toBe(1);
  });
});

describe('Email intake end to end through the simulated mailbox (instruction.md "Simulated email", "Verified sender")', () => {
  const file = 'm4-test-leon-specification.json';
  it('an email JSON file in MAILBOX/inbox is handed to the platform and moved to processed', async () => {
    writeFileSync(path.join(live.mailbox, 'inbox', file), JSON.stringify({
      messageId: '<m4-worker-leon-spec@mail.simulated>', from: EMAILS.leon, to: 'cases@dgt.example', subject: `${CASE_ID} specification sheet`,
      body: 'Please find attached the specification sheet. Price and dates unchanged. (fictional test data)', receivedAt: '2026-12-10T09:00:00Z',
      attachments: [{ filename: 'DGT-2027-027-specification-sheet.pdf', mimeType: 'application/pdf', contentBase64: b64(specPdf()) }],
    }));
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'inbox'))).toHaveLength(0);
    expect(files(path.join(live.mailbox, 'processed'))).toContain(file);
    const e = (await live.t.db.query(`SELECT status, case_id FROM inbound_emails WHERE provider_message_id = $1`, ['<m4-worker-leon-spec@mail.simulated>'])).rows;
    expect(e).toHaveLength(1);
    expect(e[0].status).toBe('matched');
    expect(e[0].case_id).toBe(CASE_ID);
  });
  it('an evidence_received task appears for Leon (and not for Ines)', async () => {
    expect((await queue(live.p.leon)).tasks.some((t: any) => t.kind === 'evidence_received')).toBe(true);
    expect((await queue(live.p.ines)).tasks.some((t: any) => t.kind === 'evidence_received')).toBe(false);
  });
  it('the same email dropped again (same message ID) is stored once', async () => {
    writeFileSync(path.join(live.mailbox, 'inbox', 'again-' + file), JSON.stringify({
      messageId: '<m4-worker-leon-spec@mail.simulated>', from: EMAILS.leon, to: 'cases@dgt.example', subject: `${CASE_ID} specification sheet`,
      body: 'Same message again (fictional).', receivedAt: '2026-12-10T09:05:00Z', attachments: [],
    }));
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(await q(`SELECT count(*)::int AS n FROM inbound_emails WHERE provider_message_id = $1`, ['<m4-worker-leon-spec@mail.simulated>'])).toBe(1);
    expect(await q(`SELECT count(*)::int AS n FROM jarvis_tasks WHERE kind = 'evidence_received'`)).toBe(1);
  });
  it('the email changed nothing on the case: still "Offer under review", North Quay offer still under review on v1', async () => {
    const v = (await live.p.mara.get(`/api/cases/${CASE_ID}`)).json();
    expect(v.status).toBe('Offer under review');
    const nq = v.offers.find((o: any) => o.id === 'off_027_northquay');
    expect(nq.status).toBe('under_review');
    expect(nq.revisions).toHaveLength(1);
  });
});
