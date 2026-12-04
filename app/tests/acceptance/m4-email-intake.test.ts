// Milestone 4 acceptance tests: email intake (inbox agent), manual review link/dismiss, emailed attachments and v2.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "Two-server design" ("The inbox agent matches verified senders to cases",
// "Unknown senders or ambiguous attachments go to manual review", "Start with email", "Humans decide"); "People and permissions";
// instruction.md "Rules decided for this milestone" (Verified sender, Simulated email, Details: "Submit v2 with this attachment",
// emailed attachments access) and "Working means" ("Unknown senders, ambiguous cases and ambiguous attachments land in manual
// review, never on a case; nothing from an email changes an offer, revision, status ...").
// Contract: app/docs/api-contract.md "Milestone 4" > "Email intake (inbox agent)", "Human review" (attachments, offers with
// specification_document_id), "Tasks and drafts" (evidence_received). All people, emails and files are fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID } from '../helpers.js';
import { v2Body } from './_m3.js';
import {
  CASE, EMAILS, NQ, SM, USER_IDS, b64, count, email, errorCode, events, inbound, jv, queue, setup, specPdf,
  type People, type TestApp,
} from './_m4.js';

let t: TestApp;
let p: People;
let before: any;

beforeAll(async () => {
  ({ t, p } = await setup());
  before = (await p.mara.get(CASE)).json();
});
afterAll(async () => { await t?.close(); });

async function expectManual(body: unknown) {
  const r = await inbound(t.app, body);
  expect(r.statusCode, r.body).toBe(201);
  const j = r.json();
  expect(j.status).toBe('manual_review');
  expect(j.caseId ?? null).toBeNull();
  expect(typeof j.reason).toBe('string');
  expect(j.reason.length).toBeGreaterThan(5);
  return j;
}

describe('Verified sender -> matched (instruction.md "Verified sender"; contract "Email intake")', () => {
  it('Leon from his registered address, subject naming DGT-2027-027, readable PDF -> 201 matched to DGT-2027-027', async () => {
    const r = await inbound(t.app, email());
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().status).toBe('matched');
    expect(r.json().caseId).toBe(CASE_ID);
  });

  it('the attachment is stored unchanged with its SHA-256 (GET /jarvis/v1/inbound/:id)', async () => {
    const r = await inbound(t.app, email());
    const e = await jv(t.app, 'GET', `/jarvis/v1/inbound/${r.json().emailId}`);
    expect(e.statusCode, e.body).toBe(200);
    const a = e.json().attachments[0];
    expect(Buffer.from(a.contentBase64, 'base64').equals(specPdf())).toBe(true);
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a matched email writes an internal inbound.matched event for JARVIS', async () => {
    const r = await inbound(t.app, email());
    const ev = (await events(t.app)).find((x) => x.type === 'inbound.matched' && x.entityId === r.json().emailId);
    expect(ev).toBeTruthy();
    expect(ev.internal).toBe(true);
  });
});

describe('Manual review instead of a case (Two-server design; instruction.md "Verified sender")', () => {
  it('unknown sender -> manual_review with a reason', async () => {
    await expectManual(email({ from: 'someone@unknown-sender.example' }));
  });
  it('verified sender, no case ID -> manual_review', async () => {
    await expectManual(email({ subject: 'Specification sheet', body: 'Attached, see file. (fictional)' }));
  });
  it('two case IDs (DGT-2027-027 and DGT-2027-028) -> manual_review (ambiguous case)', async () => {
    await expectManual(email({ subject: 'DGT-2027-027 and DGT-2027-028 sheets', body: 'Two cases (fictional).' }));
  });
  it('revoked member (Tom Ash) naming DGT-2027-027 -> manual_review', async () => {
    await expectManual(email({ from: EMAILS.tom }));
  });
  it('unrelated company (Sofia Park) naming DGT-2027-027 -> manual_review', async () => {
    await expectManual(email({ from: EMAILS.sofia }));
  });
  it('Sofia gets the same reason for a case that exists as for one that does not (a sender is never told whether a case exists)', async () => {
    const a = await expectManual(email({ from: EMAILS.sofia }));
    const b = await expectManual(email({ from: EMAILS.sofia, subject: 'DGT-2027-999 specification sheet', body: 'Sheet attached (fictional).' }));
    expect(a.reason).toBe(b.reason);
  });
  it('broker (Eva Noor, introduction only) naming DGT-2027-027 -> manual_review', async () => {
    await expectManual(email({ from: EMAILS.eva }));
  });
  it('rival supplier (Ines) is verified only for her own company; her email is matched, never shown to North Quay', async () => {
    const r = await inbound(t.app, email({ from: EMAILS.ines }));
    expect(r.statusCode).toBe(201);
    const id = r.json().emailId;
    const leonQ = await queue(p.leon);
    expect(JSON.stringify(leonQ)).not.toContain(id);
  });
  it('verified sender with an attachment that is not a PDF -> manual_review', async () => {
    await expectManual(email({ attachments: [{ filename: 'notes.txt', mimeType: 'text/plain', contentBase64: b64(Buffer.from('plain text, not a PDF (fictional)')) }] }));
  });
  it('verified sender with an unreadable PDF (check.readable false) -> manual_review', async () => {
    await expectManual(email({ attachments: [{ filename: 'broken.pdf', mimeType: 'application/pdf', contentBase64: b64(Buffer.from('%PDF-1.4 garbage')), check: { isPdf: true, readable: false } }] }));
  });
  it('verified sender with an attachment over 10 MB -> manual_review', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(10 * 1024 * 1024 + 10, 0x20)]);
    await expectManual(email({ attachments: [{ filename: 'huge.pdf', mimeType: 'application/pdf', contentBase64: b64(big), check: { isPdf: true, readable: true } }] }));
  });
  it('manual-review emails are visible to the operator only (Iris yes, Mara and Leon no)', async () => {
    const r = await expectManual(email({ from: 'another@unknown-sender.example' }));
    expect((await queue(p.iris)).manualReview.some((e: any) => e.id === r.emailId)).toBe(true);
    expect(JSON.stringify(await queue(p.mara))).not.toContain(r.emailId);
    expect(JSON.stringify(await queue(p.leon))).not.toContain(r.emailId);
  });
});

describe('Each email stored once per provider message ID (instruction.md "Exactly once")', () => {
  it('the same providerMessageId twice -> 201, then 200 {duplicate:true} with the same email ID; one row', async () => {
    const body = email();
    const a = await inbound(t.app, body);
    const b = await inbound(t.app, body);
    expect(a.statusCode).toBe(201);
    expect(b.statusCode, b.body).toBe(200);
    expect(b.json().duplicate).toBe(true);
    expect(b.json().emailId).toBe(a.json().emailId);
    expect(await count(t.db, `SELECT count(*)::int AS n FROM inbound_emails WHERE provider_message_id = $1`, [body.providerMessageId])).toBe(1);
  });
});

describe('Nothing from an email changes the case ("Working means": nothing from an email changes an offer, revision, status)', () => {
  it('after all the emails above: case status, version and every offer are unchanged', async () => {
    const after = (await p.mara.get(CASE)).json();
    expect(after.status).toBe(before.status);
    expect(after.version).toBe(before.version);
    expect(after.offers.map((o: any) => [o.id, o.status, o.revisions.length])).toEqual(before.offers.map((o: any) => [o.id, o.status, o.revisions.length]));
  });
});

describe('Manual review: link and dismiss (operator only; contract "Email intake")', () => {
  let linkId: string;
  let dismissId: string;
  beforeAll(async () => {
    linkId = (await expectManual(email({ from: 'leon.private@unknown-sender.example' }))).emailId;
    dismissId = (await expectManual(email({ from: 'spam@unknown-sender.example' }))).emailId;
  });

  it('Mara (buyer) cannot link a manual-review email -> 403', async () => {
    const r = await p.mara.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.leon, note: 'Linking (test).' });
    expect(r.statusCode, r.body).toBe(403);
  });
  it('Leon (supplier) cannot link a manual-review email -> 403', async () => {
    const r = await p.leon.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.leon, note: 'Linking (test).' });
    expect(r.statusCode, r.body).toBe(403);
  });
  it('signed out: link -> 401', async () => {
    expect((await p.anon.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.leon })).statusCode).toBe(401);
  });
  it('Iris links to a person without an assignment on the case (Sofia) -> 422', async () => {
    const r = await p.iris.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.sofia, note: 'Wrong person (test).' });
    expect(r.statusCode, r.body).toBe(422);
  });
  it('Iris links to the broker (Eva, introduction only) -> 422', async () => {
    const r = await p.iris.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.eva, note: 'Broker (test).' });
    expect(r.statusCode, r.body).toBe(422);
  });
  it('Iris links it to DGT-2027-027 and Leon -> matched, and an inbound.matched event is written', async () => {
    const r = await p.iris.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.leon, note: 'Leon confirmed this private address (test).' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('matched');
    const ev = (await events(t.app)).find((x) => x.type === 'inbound.matched' && x.entityId === linkId);
    expect(ev).toBeTruthy();
  });
  it('linking it a second time -> 409 (no longer in manual review)', async () => {
    const r = await p.iris.post(`/api/jarvis/emails/${linkId}/link`, { case_id: CASE_ID, sender_user_id: USER_IDS.leon });
    expect(r.statusCode, r.body).toBe(409);
  });
  it('Mara cannot dismiss -> 403', async () => {
    expect((await p.mara.post(`/api/jarvis/emails/${dismissId}/dismiss`, { reason: 'Not for us (test).' })).statusCode).toBe(403);
  });
  it('Iris dismisses without a reason -> 422', async () => {
    expect((await p.iris.post(`/api/jarvis/emails/${dismissId}/dismiss`, {})).statusCode).toBe(422);
  });
  it('Iris dismisses with a stale expected_version -> 409', async () => {
    expect((await p.iris.post(`/api/jarvis/emails/${dismissId}/dismiss`, { reason: 'Spam (test).', expected_version: 999 })).statusCode).toBe(409);
  });
  it('Iris dismisses with a reason -> dismissed; it leaves the manual review list', async () => {
    const r = await p.iris.post(`/api/jarvis/emails/${dismissId}/dismiss`, { reason: 'Unsolicited message (test).' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('dismissed');
    expect((await queue(p.iris)).manualReview.some((e: any) => e.id === dismissId)).toBe(false);
  });
});

describe('Evidence received: a self draft for the sender is "noted", nothing sent (contract "Tasks and drafts", "Human review")', () => {
  it('evidence_received task for Leon\'s matched email: draft reviewer = audience = Leon; approve -> noted, no notification', async () => {
    const e = (await inbound(t.app, email())).json();
    const r = await jv(t.app, 'POST', '/jarvis/v1/tasks', {
      kind: 'evidence_received', sourceEmailId: e.emailId, title: 'Evidence received by email', detail: 'JARVIS matched the email and checked the attachment (test).',
      findings: [{ check: 'Specification sheet', outcome: 'ok', text: 'Found (test).' }], sources: [{ type: 'email', id: e.emailId, label: 'Email' }],
      draft: { subject: `${CASE_ID}: your emailed attachment was received`, body: 'Hello Leon,\n\nJARVIS received your attachment. Nothing changed on your offer. (test)' },
    });
    expect(r.statusCode, r.body).toBe(201);
    const d = r.json().drafts[0];
    expect(d.reviewerUserId).toBe(USER_IDS.leon);
    expect(d.audienceUserId).toBe(USER_IDS.leon);
    const lq = await queue(p.leon);
    expect(lq.tasks.some((x: any) => x.id === r.json().taskId)).toBe(true);
    const ines = await queue(p.ines);
    expect(ines.tasks.some((x: any) => x.id === r.json().taskId)).toBe(false);
    const before = await count(t.db, `SELECT count(*)::int AS n FROM jarvis_notifications`);
    const a = await p.leon.post(`/api/jarvis/drafts/${d.id}/approve`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json().status).toBe('noted');
    expect(await count(t.db, `SELECT count(*)::int AS n FROM jarvis_notifications`)).toBe(before);
  });
});

describe('Emailed attachment: access and "Submit v2 with this attachment" (instruction.md "Details")', () => {
  let attId: string;
  beforeAll(async () => {
    const e = (await inbound(t.app, email({ subject: `${CASE_ID} specification sheet for v2` }))).json();
    attId = (await jv(t.app, 'GET', `/jarvis/v1/inbound/${e.emailId}`)).json().attachments[0].id;
  });

  it('before use: Leon (sender) can download the emailed attachment', async () => {
    expect((await p.leon.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(200);
  });
  it('before use: Iris (operator) can download it', async () => {
    expect((await p.iris.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(200);
  });
  it('before use: Ines (rival supplier) -> 403', async () => {
    expect((await p.ines.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(403);
  });
  it('before use: Mara (buyer) -> 403', async () => {
    expect((await p.mara.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(403);
  });
  it('before use: Eva (broker) -> 403', async () => {
    expect((await p.eva.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(403);
  });
  it('before use: Sofia (unrelated) -> 403', async () => {
    expect((await p.sofia.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(403);
  });
  it('before use: Tom (revoked) -> 403', async () => {
    expect((await p.tom.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(403);
  });
  it('signed out -> 401', async () => {
    expect((await p.anon.get(`/api/jarvis/attachments/${attId}`)).statusCode).toBe(401);
  });

  it('Ines cannot use Leon\'s emailed attachment for her own revision -> 422', async () => {
    const c = await p.mara.post(`${CASE}/offers/${SM}/correction`, { reason: 'Please confirm the specification sheet (fictional test).' });
    expect(c.statusCode, c.body).toBe(200);
    const { specification_file: _f, ...fields } = v2Body();
    const r = await p.ines.post(`${CASE}/offers/${SM}/revisions`, { ...fields, price: '724.00', specification_document_id: attId });
    expect(r.statusCode, r.body).toBe(422);
  });

  it('Leon submits v2 with specification_document_id = his emailed attachment (after Mara requested the correction) -> 201, v2 has the sheet', async () => {
    const c = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete agreed specification sheet (fictional).' });
    expect(c.statusCode, c.body).toBe(200);
    const { specification_file: _f, ...fields } = v2Body();
    const r = await p.leon.post(`${CASE}/offers/${NQ}/revisions`, { ...fields, specification_document_id: attId });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().revision).toBe(2);
    const v2 = (await p.mara.get(CASE)).json().offers.find((o: any) => o.id === NQ).revisions.find((x: any) => x.revision === 2);
    expect(v2.specificationDocumentId).toBeTruthy();
    expect(v2.selectable).toBe(true);
    const doc = await p.mara.get(`${CASE}/documents/${v2.specificationDocumentId}`);
    expect(doc.statusCode).toBe(200);
    expect(doc.rawPayload.equals(specPdf())).toBe(true);
  });

  it('the used attachment cannot be used again (v3 with the same attachment) -> 422', async () => {
    const c = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please re-check the sheet once more (fictional test).' });
    expect(c.statusCode, c.body).toBe(200);
    const { specification_file: _f, ...fields } = v2Body();
    const r = await p.leon.post(`${CASE}/offers/${NQ}/revisions`, { ...fields, specification_document_id: attId });
    expect(r.statusCode, r.body).toBe(422);
    expect(errorCode(r)).toBe('validation');
  });
});
