// Milestone 2 acceptance tests: a supplier withdraws its own offer before the award; nobody withdraws after it.
// Rules: instruction.md "Rules decided for this milestone" > "Withdrawal" ("A supplier may withdraw its own offer before the
// award (kept in history, not deleted); it cannot withdraw another company's offer, and no one can withdraw after the award").
// Diesel-Global-Trading-2027/CLAUDE.md "Relational model" (immutable revisions, history kept).
// Contract: app/docs/api-contract.md, "Milestone 2" > "Routes" (POST /offers/:offerId/withdraw), "Offer states and selection",
// "Case status". All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const SM = OFFER_IDS.saltmarsh;
const W_REASON = 'Cargo no longer available (fictional test data).';

let t: TestApp;
let mara: Client, leon: Client, ines: Client;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  [mara, leon, ines] = await Promise.all([signedIn(t.app, EMAILS.mara), signedIn(t.app, EMAILS.leon), signedIn(t.app, EMAILS.ines)]);
});
afterAll(async () => { await t?.close(); });

describe('Withdrawal (instruction.md "Rules decided" > "Withdrawal")', () => {
  it("Leon cannot withdraw Saltmarsh's offer (403)", async () => {
    expect((await leon.post(`${CASE}/offers/${SM}/withdraw`, { reason: W_REASON })).statusCode).toBe(403);
  });

  it('Mara (buyer) cannot withdraw a supplier\'s offer (403)', async () => {
    expect((await mara.post(`${CASE}/offers/${SM}/withdraw`, { reason: W_REASON })).statusCode).toBe(403);
  });

  // Contract "Routes": reason 5-1000
  it('a withdrawal without a reason is refused (422)', async () => {
    expect((await ines.post(`${CASE}/offers/${SM}/withdraw`, {})).statusCode).toBe(422);
  });

  it('Ines withdraws Saltmarsh\'s own offer before the award: status withdrawn', async () => {
    const res = await ines.post(`${CASE}/offers/${SM}/withdraw`, { reason: W_REASON });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('withdrawn');
    expect((await ines.get(CASE)).json().status).toBe('Offer withdrawn');
  });

  it('the withdrawn offer is kept with its revision (not deleted) and cannot be selected', async () => {
    const view = (await mara.get(CASE)).json();
    const sm = (view.offers as any[]).find((o) => o.id === SM);
    expect(sm).toBeTruthy();
    expect(sm.status).toBe('withdrawn');
    expect(sm.revisions).toHaveLength(1);
    expect(Number(sm.revisions[0].price)).toBe(724);
    expect(sm.revisions[0].selectable).toBe(false);
    expect(sm.revisions[0].blockedReason).toBe('Withdrawn by the supplier');
    expect((await mara.post(`${CASE}/award`, { offer_id: SM, revision: 1 })).statusCode).toBe(409);
  });

  it('withdrawing the same offer twice is refused (409)', async () => {
    expect((await ines.post(`${CASE}/offers/${SM}/withdraw`, { reason: W_REASON })).statusCode).toBe(409);
  });

  it('after the award nobody can withdraw: Leon withdrawing the selected offer is refused (409)', async () => {
    const c = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete specification sheet (fictional).' });
    expect(c.statusCode, c.body).toBe(200);
    const r = await leon.post(`${CASE}/offers/${NQ}/revisions`, {
      price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
      payment_terms: 'Payment 30 days after delivery against invoice',
      specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
      specification_file: { filename: 'spec-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
    });
    expect(r.statusCode, r.body).toBe(201);
    const a = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
    expect(a.statusCode, a.body).toBe(200);
    expect((await leon.post(`${CASE}/offers/${NQ}/withdraw`, { reason: W_REASON })).statusCode).toBe(409);
    const nq = ((await mara.get(CASE)).json().offers as any[]).find((o) => o.id === NQ);
    expect(nq.status).toBe('selected');
  });
});

describe('No withdrawal after the award for any offer', () => {
  let t2: TestApp;
  beforeAll(async () => { t2 = await startTestApp({ today: '2026-12-10' }); });
  afterAll(async () => { await t2?.close(); });

  it('after Mara selects Saltmarsh v1, Leon cannot withdraw North Quay\'s (not selected) offer (409)', async () => {
    const m = await signedIn(t2.app, EMAILS.mara);
    const a = await m.post(`${CASE}/award`, { offer_id: SM, revision: 1 });
    expect(a.statusCode, a.body).toBe(200);
    const l = await signedIn(t2.app, EMAILS.leon);
    expect((await l.post(`${CASE}/offers/${NQ}/withdraw`, { reason: W_REASON })).statusCode).toBe(409);
  });

  it('after the award Ines cannot withdraw Saltmarsh\'s selected offer (409)', async () => {
    const i = await signedIn(t2.app, EMAILS.ines);
    expect((await i.post(`${CASE}/offers/${SM}/withdraw`, { reason: W_REASON })).statusCode).toBe(409);
  });
});
