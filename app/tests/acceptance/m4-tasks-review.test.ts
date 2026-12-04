// Milestone 4 acceptance tests: tasks and drafts (exactly once, visibility) and human review (approve, edit, reject, recheck).
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("JARVIS routes drafts to an authorized reviewer", "Humans decide",
// "Recheck recipient access at send time", "Deduplicate retries"), "Relational model" ("Link agent tasks, messages and approvals to
// the source event. Enforce uniqueness for ... event handling"), "People and permissions" (Leon "Cannot see rival bids"),
// "MVP build order" step 4 ("one task and one notification"); instruction.md "Rules decided for this milestone" (Exactly once,
// Drafts and who reviews them, Review and sending, Details: correction draft "No longer needed").
// Contract: app/docs/api-contract.md "Milestone 4" > "Tasks and drafts", "Human review" (incl. the update: a correction request on
// the case page supersedes pending correction drafts in the same transaction; approving afterwards is 409).
// On PGlite (one connection) "at the same moment" runs one after the other; PostgreSQL (TEST_DATABASE_URL) is the real proof.
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { membershipIdOf } from './_local.js';
import { ORG_IDS } from '../helpers.js';
import {
  CASE, EMAILS, NQ, USER_IDS, attachmentCheckBody, auditEntries, correctionDraft, count, createAttachmentCheck, devOutbox, errorCode, jv,
  queue, setup, type People, type TestApp,
} from './_m4.js';

const notifications = (t: TestApp) => count(t.db, `SELECT count(*)::int AS n FROM jarvis_notifications`);
const jarvisMessages = async (p: People) => (await devOutbox(p.iris)).filter((e) => e.type === 'jarvis.notification');

describe('Tasks: one task and one draft per source, whatever the replays (instruction.md "Exactly once")', () => {
  let t: TestApp; let p: People; let first: any;
  beforeAll(async () => { ({ t, p } = await setup()); });
  afterAll(async () => { await t?.close(); });

  it('POST /jarvis/v1/tasks attachment_check on North Quay v1 -> 201 with one correction_request draft (reviewer Mara, audience Leon)', async () => {
    const r = await jv(t.app, 'POST', '/jarvis/v1/tasks', await attachmentCheckBody(t.app));
    expect(r.statusCode, r.body).toBe(201);
    first = r.json();
    expect(first.duplicate).toBe(false);
    expect(first.drafts).toHaveLength(1);
    expect(first.drafts[0].kind).toBe('correction_request');
    expect(first.drafts[0].reviewerUserId).toBe(USER_IDS.mara);
    expect(first.drafts[0].audienceUserId).toBe(USER_IDS.leon);
  });

  it('the same task again (replay) -> 200 {duplicate:true}, same task ID, still one draft', async () => {
    const r = await jv(t.app, 'POST', '/jarvis/v1/tasks', await attachmentCheckBody(t.app));
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().duplicate).toBe(true);
    expect(r.json().taskId).toBe(first.taskId);
    expect(r.json().drafts.map((d: any) => d.id)).toEqual(first.drafts.map((d: any) => d.id));
  });

  it('two replays at the same moment (Promise.all) -> still one task and one draft in the database', async () => {
    const body = await attachmentCheckBody(t.app);
    const rs = await Promise.all([jv(t.app, 'POST', '/jarvis/v1/tasks', body), jv(t.app, 'POST', '/jarvis/v1/tasks', body)]);
    for (const r of rs) expect(r.json().taskId).toBe(first.taskId);
    expect(await count(t.db, `SELECT count(*)::int AS n FROM jarvis_tasks WHERE kind = 'attachment_check'`)).toBe(1);
    expect(await count(t.db, `SELECT count(*)::int AS n FROM jarvis_drafts`)).toBe(1);
  });

  it('the audit history has exactly one task_created and one draft_created entry', async () => {
    const a = await auditEntries(p.iris);
    expect(a.filter((x) => x.action === 'task_created')).toHaveLength(1);
    expect(a.filter((x) => x.action === 'draft_created')).toHaveLength(1);
  });

  it('the task carries its sources and findings (source-linked)', async () => {
    const task = (await queue(p.mara)).tasks.find((x: any) => x.id === first.taskId);
    expect(JSON.stringify(task.sources)).toContain('event');
    expect(JSON.stringify(task.findings)).toContain('not_found');
  });

  // Visibility: "Seen by: operator, buyer, that offer's company"; broker, revoked, unrelated and rival see nothing.
  for (const who of ['mara', 'iris', 'leon', 'omar'] as const) {
    it(`${who} sees the attachment_check task`, async () => {
      expect((await queue(p[who])).tasks.some((x: any) => x.id === first.taskId)).toBe(true);
    });
  }
  it('Ines (rival supplier) sees no JARVIS task, draft or email about North Quay', async () => {
    const q = await queue(p.ines);
    expect(q.tasks).toHaveLength(0);
    expect(q.drafts).toHaveLength(0);
    expect(JSON.stringify(q)).not.toContain(first.taskId);
  });
  it('Eva (broker) sees no JARVIS items', async () => {
    const q = await queue(p.eva);
    expect(q.tasks).toHaveLength(0);
    expect(q.drafts).toHaveLength(0);
    expect(q.emails).toHaveLength(0);
  });
  it('Sofia (unrelated company) sees no JARVIS items', async () => {
    const q = await queue(p.sofia);
    expect(q.tasks).toHaveLength(0);
    expect(q.drafts).toHaveLength(0);
    expect(q.emails).toHaveLength(0);
  });
  it('Tom (revoked) sees no JARVIS items (403, or an empty queue)', async () => {
    const r = await p.tom.get('/api/jarvis');
    if (r.statusCode === 200) {
      expect(r.json().tasks).toHaveLength(0);
      expect(r.json().drafts).toHaveLength(0);
    } else expect(r.statusCode).toBe(403);
  });
  it('signed out: GET /api/jarvis -> 401', async () => {
    expect((await p.anon.get('/api/jarvis')).statusCode).toBe(401);
  });

  // Drafts go to the assigned reviewer only.
  it('Mara (assigned reviewer) sees the correction draft', async () => {
    expect((await queue(p.mara)).drafts.some((d: any) => d.id === first.drafts[0].id)).toBe(true);
  });
  for (const who of ['leon', 'omar', 'ines', 'eva', 'sofia'] as const) {
    it(`${who} does not see the correction draft (not the reviewer)`, async () => {
      expect((await queue(p[who])).drafts.some((d: any) => d.id === first.drafts[0].id)).toBe(false);
    });
  }
});

describe('Review: only the reviewer decides; one notification per approval (instruction.md "Review and sending")', () => {
  let t: TestApp; let p: People; let draft: any;
  beforeAll(async () => {
    ({ t, p } = await setup());
    await createAttachmentCheck(t.app);
    draft = await correctionDraft(p.mara);
  });
  afterAll(async () => { await t?.close(); });

  it('Leon (the audience) cannot approve Mara\'s draft -> 403', async () => {
    expect((await p.leon.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version })).statusCode).toBe(403);
  });
  it('Ines (rival) cannot approve it -> 403 (or 404)', async () => {
    expect([403, 404]).toContain((await p.ines.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version })).statusCode);
  });
  it('Iris (operator, not the reviewer) cannot approve it -> 403', async () => {
    expect((await p.iris.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version })).statusCode).toBe(403);
  });
  it('Omar cannot reject it -> 403', async () => {
    expect((await p.omar.post(`/api/jarvis/drafts/${draft.id}/reject`, { reason: 'Not mine to decide (test).', expected_version: draft.version })).statusCode).toBe(403);
  });
  it('signed out: approve -> 401', async () => {
    expect((await p.anon.post(`/api/jarvis/drafts/${draft.id}/approve`, {})).statusCode).toBe(401);
  });
  it('approve without the CSRF token -> 403 csrf', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version }, { 'x-csrf-token': 'wrong' });
    expect(r.statusCode).toBe(403);
    expect(errorCode(r)).toBe('csrf');
  });
  it('Mara approves with a stale expected_version -> 409, nothing sent', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version + 5 });
    expect(r.statusCode, r.body).toBe(409);
    expect(await notifications(t)).toBe(0);
  });
  it('Mara edits and approves -> approved; exactly one notification and one jarvis.notification outbox message to Leon', async () => {
    const body = 'Dear Leon,\n\nPlease attach the agreed diesel specification sheet to DGT-2027-027 and submit v2. (edited by Mara, test)';
    const r = await p.mara.post(`/api/jarvis/drafts/${draft.id}/approve`, { expected_version: draft.version, body });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('approved');
    expect(r.json().notificationId).toBeTruthy();
    expect(await notifications(t)).toBe(1);
    const msgs = await jarvisMessages(p);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].recipient_email).toBe(EMAILS.leon);
    expect(msgs[0].delivery).toBe('preview_only');
    expect(msgs[0].body).toContain('(edited by Mara, test)');
  });
  it('the edited text is stored on the draft', async () => {
    const d = (await queue(p.mara)).drafts.find((x: any) => x.id === draft.id);
    expect(d.status).toBe('approved');
    expect(d.body).toContain('(edited by Mara, test)');
  });
  it('approving the decided draft again -> 409; still one notification', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${draft.id}/approve`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect(await notifications(t)).toBe(1);
    expect(await jarvisMessages(p)).toHaveLength(1);
  });
  it('approving a draft never changes the case status (still Offer under review)', async () => {
    expect((await p.mara.get(CASE)).json().status).toBe('Offer under review');
  });
  it('the audit history has one draft_approved entry', async () => {
    expect((await auditEntries(p.iris)).filter((x) => x.action === 'draft_approved')).toHaveLength(1);
  });
});

describe('Two approvals at the same moment give one notification ("Working means")', () => {
  let t: TestApp; let p: People;
  beforeAll(async () => { ({ t, p } = await setup()); await createAttachmentCheck(t.app); });
  afterAll(async () => { await t?.close(); });

  it('two approvals by Mara with Promise.all -> one 200 approved and one 409; exactly one notification and one outbox message', async () => {
    const d = await correctionDraft(p.mara);
    const [a, b] = await Promise.all([
      p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version }),
      p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version }),
    ]);
    expect([a.statusCode, b.statusCode].sort(), `${a.body} | ${b.body}`).toEqual([200, 409]);
    expect(await notifications(t)).toBe(1);
    expect(await jarvisMessages(p)).toHaveLength(1);
  });
});

describe('Reject needs a reason (contract "Human review")', () => {
  let t: TestApp; let p: People; let d: any;
  beforeAll(async () => { ({ t, p } = await setup()); await createAttachmentCheck(t.app); d = await correctionDraft(p.mara); });
  afterAll(async () => { await t?.close(); });

  it('reject without a reason -> 422', async () => {
    expect((await p.mara.post(`/api/jarvis/drafts/${d.id}/reject`, { expected_version: d.version })).statusCode).toBe(422);
  });
  it('reject with a 4-character reason -> 422', async () => {
    expect((await p.mara.post(`/api/jarvis/drafts/${d.id}/reject`, { reason: 'nope', expected_version: d.version })).statusCode).toBe(422);
  });
  it('reject with a stale expected_version -> 409', async () => {
    expect((await p.mara.post(`/api/jarvis/drafts/${d.id}/reject`, { reason: 'I will write to Leon myself (test).', expected_version: d.version + 3 })).statusCode).toBe(409);
  });
  it('reject with a reason -> rejected, no notification', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${d.id}/reject`, { reason: 'I will write to Leon myself (test).', expected_version: d.version });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('rejected');
    expect(await notifications(t)).toBe(0);
  });
  it('approving the rejected draft -> 409, nothing sent', async () => {
    expect((await p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, {})).statusCode).toBe(409);
    expect(await notifications(t)).toBe(0);
  });
});

describe('Recipient access is rechecked at approval (Two-server design: "Recheck recipient access at send time")', () => {
  let t: TestApp; let p: People; let d: any;
  beforeAll(async () => { ({ t, p } = await setup()); await createAttachmentCheck(t.app); d = await correctionDraft(p.mara); });
  afterAll(async () => { await t?.close(); });

  it('Iris revokes Leon\'s membership through the operator API -> 200', async () => {
    const mid = await membershipIdOf(t.app, EMAILS.leon, ORG_IDS.northQuay);
    const r = await p.iris.post(`/api/admin/memberships/${mid}/revoke`, { reason: 'Left the company (fictional test).' });
    expect(r.statusCode, r.body).toBe(200);
  });
  it('Mara approves the draft to Leon -> 409 recipient_no_access; nothing sent', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, { expected_version: d.version });
    expect(r.statusCode, r.body).toBe(409);
    expect(errorCode(r)).toBe('recipient_no_access');
    expect(await notifications(t)).toBe(0);
    expect(await jarvisMessages(p)).toHaveLength(0);
  });
  it('the draft is marked blocked ("Recipient no longer has access")', async () => {
    const x = (await queue(p.mara)).drafts.find((y: any) => y.id === d.id);
    expect(x.status).toBe('blocked');
    expect(String(x.status_reason ?? x.statusReason ?? '')).toMatch(/no longer has access/i);
  });
});

describe('Correction already requested: the draft is superseded, nothing sent (instruction.md "Details"; contract update)', () => {
  let t: TestApp; let p: People; let d: any;
  beforeAll(async () => { ({ t, p } = await setup()); await createAttachmentCheck(t.app); d = await correctionDraft(p.mara); });
  afterAll(async () => { await t?.close(); });

  it('Mara clicks "Request missing specification" herself -> 200', async () => {
    const r = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete agreed specification sheet (fictional).' });
    expect(r.statusCode, r.body).toBe(200);
  });
  it('the pending correction draft is now superseded (same transaction as the correction)', async () => {
    const x = (await queue(p.mara)).drafts.find((y: any) => y.id === d.id);
    expect(x.status).toBe('superseded');
  });
  it('approving it afterwards -> 409 (already decided); no notification, no jarvis.notification message', async () => {
    const r = await p.mara.post(`/api/jarvis/drafts/${d.id}/approve`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect(await notifications(t)).toBe(0);
    expect(await jarvisMessages(p)).toHaveLength(0);
  });
});
