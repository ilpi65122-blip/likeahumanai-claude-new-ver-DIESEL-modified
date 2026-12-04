// Milestone 4 acceptance tests: delivery attempts, failures and the operator's manual retry (API level).
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("Deduplicate retries", "Check provider receipts after ambiguous
// send failures"), "Screens and menus" (JARVIS: "delivery failures and retries"); instruction.md "Rules decided for this
// milestone" (Retries, Exactly once: "a notification per approved draft").
// Contract: app/docs/api-contract.md "Milestone 4" > "Scoped JARVIS API" (GET /notifications/:id, POST /notifications/:id/attempts),
// "Human review" (POST /api/jarvis/notifications/:id/retry), "Event queue" (internal jarvis.notification_retry).
// The two-process version of these checks is in m4-worker-delivery.test.ts. All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditEntries, correctionDraft, createAttachmentCheck, devOutbox, events, jv, queue, setup, type People, type TestApp } from './_m4.js';

let t: TestApp;
let p: People;
let nid: string;
const attempt = (body: Record<string, unknown>) => jv(t.app, 'POST', `/jarvis/v1/notifications/${nid}/attempts`, body);
const status = async () => (await jv(t.app, 'GET', `/jarvis/v1/notifications/${nid}`)).json().status;

beforeAll(async () => {
  ({ t, p } = await setup());
  await createAttachmentCheck(t.app);
  const d = await correctionDraft(p.mara);
  const r = await p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version });
  expect(r.statusCode, r.body).toBe(200);
  nid = r.json().notificationId;
});
afterAll(async () => { await t?.close(); });

describe('Delivery attempts (instruction.md "Retries"; contract POST /notifications/:id/attempts)', () => {
  it('the approved notification is queued and JARVIS can read it (recipient, subject, idempotency key)', async () => {
    const r = await jv(t.app, 'GET', `/jarvis/v1/notifications/${nid}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('queued');
    expect(r.json().idempotencyKey).toBeTruthy();
  });
  it('a people\'s session cannot read it on /jarvis/v1 -> 401', async () => {
    expect((await p.iris.get(`/jarvis/v1/notifications/${nid}`)).statusCode).toBe(401);
  });
  it('a timeout attempt is recorded; the same attemptKey again -> {duplicate:true}', async () => {
    const a = await attempt({ attemptKey: 'k-1', result: 'timeout', detail: 'Simulated timeout (test).' });
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json().duplicate).toBe(false);
    const b = await attempt({ attemptKey: 'k-1', result: 'timeout', detail: 'Simulated timeout (test).' });
    expect(b.json().duplicate).toBe(true);
    expect(Number((await t.db.query(`SELECT count(*)::int AS n FROM jarvis_delivery_attempts WHERE notification_id = $1 AND attempt_key = 'k-1'`, [nid])).rows[0].n)).toBe(1);
    expect(await status()).toBe('queued');
  });
  it('an unknown result -> 422', async () => {
    expect((await attempt({ attemptKey: 'k-x', result: 'sent_twice' })).statusCode).toBe(422);
  });
  it('gave_up -> failed, visible to the operator in "Delivery failures and retries"', async () => {
    const r = await attempt({ attemptKey: 'k-2', result: 'gave_up', detail: 'Not delivered after 5 attempts (test).' });
    expect(r.statusCode, r.body).toBe(200);
    expect(await status()).toBe('failed');
    expect((await queue(p.iris)).failures.some((n: any) => n.id === nid)).toBe(true);
  });
  it('Mara (not the operator) does not see the delivery failures', async () => {
    const q = await queue(p.mara);
    expect((q.failures ?? []).length).toBe(0);
  });
  it('Mara cannot retry the failed delivery -> 403', async () => {
    expect((await p.mara.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(403);
  });
  it('Leon cannot retry it -> 403', async () => {
    expect((await p.leon.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(403);
  });
  it('signed out: retry -> 401', async () => {
    expect((await p.anon.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(401);
  });
  it('the service token cannot use the people\'s retry route -> 403', async () => {
    expect((await jv(t.app, 'POST', `/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(403);
  });
  it('Iris retries with a stale expected_version -> 409', async () => {
    expect((await p.iris.post(`/api/jarvis/notifications/${nid}/retry`, { expected_version: 999 })).statusCode).toBe(409);
  });
  it('Iris retries -> queued, and an internal jarvis.notification_retry event is written (not in /dev/outbox)', async () => {
    const n = (await queue(p.iris)).failures.find((x: any) => x.id === nid);
    const r = await p.iris.post(`/api/jarvis/notifications/${nid}/retry`, { expected_version: n.version });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('queued');
    const ev = (await events(t.app)).find((e) => e.type === 'jarvis.notification_retry' && e.entityId === nid);
    expect(ev).toBeTruthy();
    expect(ev.internal).toBe(true);
    expect((await devOutbox(p.iris)).some((e) => e.type === 'jarvis.notification_retry')).toBe(false);
  });
  it('retrying a queued notification -> 409', async () => {
    expect((await p.iris.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(409);
  });
  it('delivered -> delivered; a second delivered (another key) keeps it delivered once (one notification_delivered audit entry)', async () => {
    const a = await attempt({ attemptKey: 'k-3', result: 'delivered', providerMessageId: '<p1@provider.simulated>' });
    expect(a.json().status).toBe('delivered');
    const b = await attempt({ attemptKey: 'k-4', result: 'receipt_found', providerMessageId: '<p1@provider.simulated>' });
    expect(b.statusCode).toBe(200);
    expect(await status()).toBe('delivered');
    expect((await auditEntries(p.iris)).filter((x) => x.action === 'notification_delivered' && x.entity_id === nid)).toHaveLength(1);
  });
  it('a gave_up after delivery does not turn it into failed', async () => {
    await attempt({ attemptKey: 'k-5', result: 'gave_up', detail: 'late (test)' });
    expect(await status()).toBe('delivered');
  });
  it('retrying a delivered notification -> 409', async () => {
    expect((await p.iris.post(`/api/jarvis/notifications/${nid}/retry`, {})).statusCode).toBe(409);
  });
  it('still exactly one notification and one jarvis.notification outbox message', async () => {
    expect(Number((await t.db.query(`SELECT count(*)::int AS n FROM jarvis_notifications`)).rows[0].n)).toBe(1);
    expect((await devOutbox(p.iris)).filter((e) => e.type === 'jarvis.notification')).toHaveLength(1);
  });
});
