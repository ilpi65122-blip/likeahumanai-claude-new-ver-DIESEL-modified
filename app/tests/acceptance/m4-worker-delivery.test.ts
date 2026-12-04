// Milestone 4 WORKER tests (two real processes): receipt check after a provider timeout, refusals, failure and operator retry.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("Check provider receipts after ambiguous send failures",
// "Deduplicate retries"); instruction.md "Rules decided for this milestone" (Simulated email: SIMULATE_SEND_FAILURE; Retries:
// "After a timeout JARVIS first asks the provider ... if yes, it records that receipt and does not send again; ... up to 5 tries,
// then marks it failed in the delivery failures list, where the operator can retry it by hand") and "Working means" (third item).
// Contract: app/docs/api-contract.md "Milestone 4" > "Delivery and retries (JARVIS)", "Human review" (retry).
// All data is fictional test data.
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { correctionDraft, files, killChildren, queue, runJarvis, startLivePlatform, type LivePlatform } from './_m4.js';

async function approvedNotification(live: LivePlatform) {
  const first = await runJarvis(live); // creates the Attachment check and its correction draft
  expect(first.code, first.out).toBe(0);
  const d = await correctionDraft(live.p.mara);
  const a = await live.p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version });
  expect(a.statusCode, a.body).toBe(200);
  return a.json().notificationId as string;
}
const notif = async (live: LivePlatform, id: string) => (await live.t.db.query(`SELECT status FROM jarvis_notifications WHERE id = $1`, [id])).rows[0].status;
const results = async (live: LivePlatform, id: string) =>
  (await live.t.db.query(`SELECT result FROM jarvis_delivery_attempts WHERE notification_id = $1 ORDER BY id`, [id])).rows.map((r: any) => r.result);

afterAll(() => killChildren());

describe('Provider timeout after sending -> receipt check, not a second send (SIMULATE_SEND_FAILURE=timeout_after_send)', () => {
  let live: LivePlatform; let nid: string;
  beforeAll(async () => { live = await startLivePlatform(); nid = await approvedNotification(live); });
  afterAll(async () => { await live?.close(); });

  it('JARVIS delivers with timeout_after_send: exactly one file in MAILBOX/sent', async () => {
    const r = await runJarvis(live, { SIMULATE_SEND_FAILURE: 'timeout_after_send' });
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
  });
  it('the notification is delivered via receipt_found after the timeout', async () => {
    expect(await notif(live, nid)).toBe('delivered');
    const rs = await results(live, nid);
    expect(rs).toContain('timeout');
    expect(rs).toContain('receipt_found');
    expect(rs.indexOf('timeout')).toBeLessThan(rs.indexOf('receipt_found'));
    expect(rs.filter((x: string) => x === 'delivered')).toHaveLength(0);
  });
  it('running JARVIS again (also replaying every event) sends nothing more', async () => {
    await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`);
    const r = await runJarvis(live, { SIMULATE_SEND_FAILURE: 'timeout_after_send' });
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
  });
});

describe('Refusing provider -> retries, then a visible failure the operator retries (SIMULATE_SEND_FAILURE=refuse, JARVIS_MAX_TRIES=2)', () => {
  let live: LivePlatform; let nid: string;
  beforeAll(async () => { live = await startLivePlatform(); nid = await approvedNotification(live); });
  afterAll(async () => { await live?.close(); });

  it('JARVIS with refuse and 2 tries: the notification is failed, zero files in MAILBOX/sent', async () => {
    const r = await runJarvis(live, { SIMULATE_SEND_FAILURE: 'refuse', JARVIS_MAX_TRIES: '2' });
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(0);
    expect(await notif(live, nid)).toBe('failed');
    const rs = await results(live, nid);
    expect(rs.filter((x: string) => x === 'refused')).toHaveLength(2);
    expect(rs).toContain('gave_up');
  });
  it('the failure is in Iris\'s "Delivery failures and retries" list', async () => {
    expect((await queue(live.p.iris)).failures.some((n: any) => n.id === nid)).toBe(true);
  });
  it('Mara cannot retry it -> 403', async () => {
    expect((await live.p.mara.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(403);
  });
  it('Iris retries; JARVIS runs with the failure switched off: delivered, exactly one file in MAILBOX/sent', async () => {
    const n = (await queue(live.p.iris)).failures.find((x: any) => x.id === nid);
    const rt = await live.p.iris.post(`/api/jarvis/notifications/${nid}/retry`, { expected_version: n.version });
    expect(rt.statusCode, rt.body).toBe(200);
    expect(rt.json().status).toBe('queued');
    const r = await runJarvis(live, { SIMULATE_SEND_FAILURE: 'none' });
    expect(r.code, r.out).toBe(0);
    expect(await notif(live, nid)).toBe('delivered');
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
  });
  it('replaying every event afterwards sends nothing more', async () => {
    await live.t.db.query(`UPDATE jarvis_state SET cursor_seq = 0`);
    const r = await runJarvis(live);
    expect(r.code, r.out).toBe(0);
    expect(files(path.join(live.mailbox, 'sent'))).toHaveLength(1);
    expect(Number((await live.t.db.query(`SELECT count(*)::int AS n FROM jarvis_notifications`)).rows[0].n)).toBe(1);
  });
});
