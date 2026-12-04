// Milestone 2 acceptance tests: each state change writes status, audit entry (with case version) and outbox message
// together; a stale expected_version is refused with 409 and changes nothing.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Two-server design" ("Commit each status change, audit entry and outbound
// event in one database transaction. Include event ID, case ID, version and type. Deduplicate retries."), "Relational model"
// ("Record actor, timestamp, reason, prior status, new status and case version for each transition"), "Workflow and
// dashboard behavior" ("Update the status, owner, next action ... and audit history together").
// instruction.md "Working means" ("A retried or stale request (old case version) is refused with 409 and changes nothing").
// Contract: app/docs/api-contract.md, "Milestone 2" > "Routes" (expected_version), "Case status", "Messages";
// "Operator: partner CRM" (GET /admin/audit); "Local only" (GET /dev/outbox). All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const SM = OFFER_IDS.saltmarsh;
const REASON = 'Please attach the complete agreed product specification sheet (fictional test data).';

function v2Body() {
  return {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
  };
}

let t: TestApp;
let mara: Client, leon: Client, iris: Client;

async function caseVersion() { return (await mara.get(CASE)).json().version as number; }
async function audit() {
  const res = await iris.get('/api/admin/audit');
  expect(res.statusCode).toBe(200);
  return (res.json().entries as any[]).filter((e) => e.case_id === CASE_ID);
}
async function outbox() {
  return ((await mara.get('/api/dev/outbox')).json().events as any[]).filter((e) => e.case_id === CASE_ID);
}
async function snapshot() {
  const view = (await mara.get(CASE)).json();
  return {
    version: view.version, status: view.status, responsible: view.responsible,
    offers: (view.offers as any[]).map((o) => ({ id: o.id, status: o.status, n: o.revisions.length })),
    award: view.award ?? null,
    audit: (await audit()).length,
    outbox: (await outbox()).length,
    awards: Number((await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM awards')).rows[0].n),
  };
}

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  [mara, leon, iris] = await Promise.all([signedIn(t.app, EMAILS.mara), signedIn(t.app, EMAILS.leon), signedIn(t.app, EMAILS.iris)]);
});
afterAll(async () => { await t?.close(); });

describe('Stale requests change nothing (instruction.md "Working means")', () => {
  it('the seeded case starts at version 4 (contract "Seeded records")', async () => {
    expect(await caseVersion()).toBe(4);
  });

  it('a correction request with a stale expected_version (3) is refused (409) and changes nothing', async () => {
    const before = await snapshot();
    const res = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON, expected_version: 3 });
    expect(res.statusCode).toBe(409);
    expect(await snapshot()).toEqual(before);
  });

  it('a selection with a stale expected_version (3) is refused (409) and changes nothing (no award row)', async () => {
    const before = await snapshot();
    const res = await mara.post(`${CASE}/award`, { offer_id: SM, revision: 1, expected_version: 3 });
    expect(res.statusCode).toBe(409);
    expect(await snapshot()).toEqual(before);
    expect(before.awards).toBe(0);
  });

  it('a withdrawal with a stale expected_version (3) is refused (409) and changes nothing', async () => {
    const ines = await signedIn(t.app, EMAILS.ines);
    const before = await snapshot();
    const res = await ines.post(`${CASE}/offers/${SM}/withdraw`, { reason: 'Stale version test (fictional).', expected_version: 3 });
    expect(res.statusCode).toBe(409);
    expect(await snapshot()).toEqual(before);
  });
});

describe('Each state change writes status, audit entry with case version and outbox message (CLAUDE.md "Two-server design")', () => {
  let corrVersion = 0;

  it('correction (expected_version 4): case version 5, audit entry with reason, prior/new status and version 5, message to Leon', async () => {
    const auditBefore = (await audit()).length;
    const res = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON, expected_version: 4 });
    expect(res.statusCode, res.body).toBe(200);
    corrVersion = res.json().caseVersion;
    expect(corrVersion).toBe(5);
    expect(await caseVersion()).toBe(5);
    const entries = await audit();
    expect(entries.length).toBeGreaterThan(auditBefore);
    const e = entries.find((x) => x.case_version === 5 && x.reason === REASON);
    expect(e, JSON.stringify(entries.slice(0, 3))).toBeTruthy();
    expect(e.actor_label).toContain('Mara Vale');
    expect(e.prior_status).toBeTruthy();
    expect(e.new_status).toBeTruthy();
    expect(e.prior_status).not.toBe(e.new_status);
    expect(e.at).toBeTruthy();
    const msgs = (await outbox()).filter((m) => m.type === 'offer.correction_requested');
    expect(msgs).toHaveLength(1);
    expect(msgs[0].recipient_email).toBe(EMAILS.leon);
    expect(msgs[0].delivery).toBe('preview_only');
  });

  it('the same correction sent again with the now stale version 4 is refused (409) and changes nothing', async () => {
    const before = await snapshot();
    const res = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON, expected_version: 4 });
    expect(res.statusCode).toBe(409);
    expect(await snapshot()).toEqual(before);
  });

  it('a revision v2 with a stale expected_version (4) while the correction is open is refused (409) and changes nothing', async () => {
    const before = await snapshot();
    const res = await leon.post(`${CASE}/offers/${NQ}/revisions`, { ...v2Body(), expected_version: 4 });
    expect(res.statusCode).toBe(409);
    expect(await snapshot()).toEqual(before);
    expect(before.status).toBe('Correction requested');
  });

  it('revision v2: case version 6, status "Revised offer under review", audit entry with version 6, offer.revised message to Mara', async () => {
    const res = await leon.post(`${CASE}/offers/${NQ}/revisions`, { ...v2Body(), expected_version: corrVersion });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().caseVersion).toBe(6);
    const view = (await mara.get(CASE)).json();
    expect(view.version).toBe(6);
    expect(view.status).toBe('Revised offer under review');
    expect((await audit()).some((x) => x.case_version === 6)).toBe(true);
    const msgs = (await outbox()).filter((m) => m.type === 'offer.revised');
    expect(msgs).toHaveLength(1);
    expect(msgs[0].recipient_email).toBe(EMAILS.mara);
  });

  it('selection: case version 7, "Offer selected", next action "Record the buyer\'s signature" (milestone 3 wording), audit entry version 7, offer.selected and offer.not_selected messages', async () => {
    const res = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2, expected_version: 6 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().caseVersion).toBe(7);
    const view = (await mara.get(CASE)).json();
    expect(view.version).toBe(7);
    expect(view.status).toBe('Offer selected');
    // Changed in milestone 3 on purpose: the next action now uses the prototype's wording and the button works.
    expect(JSON.stringify(view.nextAction)).toContain("Record the buyer's signature");
    const e = (await audit()).find((x) => x.case_version === 7);
    expect(e).toBeTruthy();
    expect(e.new_status).toBeTruthy();
    const msgs = await outbox();
    const sel = msgs.filter((m) => m.type === 'offer.selected');
    expect(sel).toHaveLength(1);
    expect(sel[0].recipient_email).toBe(EMAILS.leon);
    expect(msgs.filter((m) => m.type === 'offer.not_selected').map((m) => m.recipient_email)).toContain(EMAILS.ines);
  });

  it('every message from these changes is preview only (contract "Messages")', async () => {
    const m2 = (await outbox()).filter((m) => String(m.type).startsWith('offer.'));
    expect(m2.length).toBeGreaterThanOrEqual(4);
    expect(m2.every((m) => m.delivery === 'preview_only')).toBe(true);
  });
});
