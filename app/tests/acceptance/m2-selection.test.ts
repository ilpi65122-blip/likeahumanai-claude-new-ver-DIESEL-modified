// Milestone 2 acceptance tests: selection and the award.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" step 3 ("Mara checks the attachment and
// selects v2. Lock the award to that revision." -> Offer selected); "Block incomplete or expired revisions from selection";
// "Relational model" ("One award references exactly one eligible revision"; "Enforce uniqueness for awards");
// "MVP build order and acceptance checks" step 2 ("Verify v1 cannot win, v2 retains its evidence and simultaneous
// selections yield one award"); "One case across all screens" (25,000 x USD 710 = USD 17,750,000).
// instruction.md task item 5 (non-winners are told only that they were not selected).
// Contract: app/docs/api-contract.md, "Milestone 2" > "Routes" (POST /award), "Offer states and selection", "Clock".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const SM = OFFER_IDS.saltmarsh;
const REASON = 'Please attach the complete agreed product specification sheet (fictional test data).';

function v2Body(overrides: Record<string, unknown> = {}) {
  return {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
    ...overrides,
  };
}

async function correctAndReviseNorthQuay(app: TestApp['app'], body = v2Body()) {
  const mara = await signedIn(app, EMAILS.mara);
  const leon = await signedIn(app, EMAILS.leon);
  const c = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON });
  if (c.statusCode !== 200) throw new Error(`correction failed: ${c.statusCode} ${c.body}`);
  const r = await leon.post(`${CASE}/offers/${NQ}/revisions`, body);
  if (r.statusCode !== 201) throw new Error(`revision failed: ${r.statusCode} ${r.body}`);
  return { mara, leon };
}

async function awardRows(t: TestApp) {
  return Number((await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM awards')).rows[0].n);
}

function digits(x: unknown) {
  return JSON.stringify(x ?? '').replace(/[^0-9.]/g, '').replace(/\.0+$/, '');
}

describe('Selection on DGT-2027-027 (CLAUDE.md workflow step 3; MVP build order step 2)', () => {
  let t: TestApp;
  let mara: Client, leon: Client, ines: Client, iris: Client;
  beforeAll(async () => {
    t = await startTestApp({ today: '2026-12-10' });
    [mara, leon, ines, iris] = await Promise.all([
      signedIn(t.app, EMAILS.mara), signedIn(t.app, EMAILS.leon), signedIn(t.app, EMAILS.ines), signedIn(t.app, EMAILS.iris),
    ]);
  });
  afterAll(async () => { await t?.close(); });

  // "Block incomplete ... revisions from selection": seeded v1 has no specification sheet
  it('an incomplete revision (North Quay v1, no specification sheet) cannot be selected (409, "Specification sheet missing")', async () => {
    const view = (await mara.get(CASE)).json();
    const v1 = (view.offers as any[]).find((o) => o.id === NQ).revisions[0];
    expect(v1.selectable).toBe(false);
    expect(v1.blockedReason).toBe('Specification sheet missing');
    const res = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Specification sheet missing');
    expect(await awardRows(t)).toBe(0);
  });

  it('after the correction and v2, v1 cannot win (409, "Returned for correction")', async () => {
    await correctAndReviseNorthQuay(t.app);
    const view = (await mara.get(CASE)).json();
    const nq = (view.offers as any[]).find((o) => o.id === NQ);
    expect(nq.revisions[0].selectable).toBe(false);
    expect(nq.revisions[0].blockedReason).toBe('Returned for correction');
    const res = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Returned for correction');
    expect(await awardRows(t)).toBe(0);
  });

  // Contract "Authorization model": offer.select is the buyer's; operator and suppliers cannot select
  it('Leon (supplier) cannot select his own v2 (403)', async () => {
    expect((await leon.post(`${CASE}/award`, { offer_id: NQ, revision: 2 })).statusCode).toBe(403);
  });

  it('Iris (operator) cannot select (403)', async () => {
    expect((await iris.post(`${CASE}/award`, { offer_id: NQ, revision: 2 })).statusCode).toBe(403);
  });

  it('Ines (rival supplier) cannot select (403)', async () => {
    expect((await ines.post(`${CASE}/award`, { offer_id: SM, revision: 1 })).statusCode).toBe(403);
  });

  it('Mara selects v2: "Offer selected", award locked to v2, total 17,750,000', async () => {
    const view = (await mara.get(CASE)).json();
    const v2 = (view.offers as any[]).find((o) => o.id === NQ).revisions[1];
    expect(v2.selectable).toBe(true);
    const res = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
    expect(res.statusCode, res.body).toBe(200);
    const b = res.json();
    expect(b.awardedOfferId).toBe(NQ);
    expect(b.revision).toBe(2);
    expect(b.revisionId).toBe(v2.id);
    expect(b.caseStatus).toBe('Offer selected');
    expect(digits(b.total)).toMatch(/^17750000(\.0+)?$/);
    const after = (await mara.get(CASE)).json();
    expect(after.status).toBe('Offer selected');
    expect(after.award).toBeTruthy();
    expect(JSON.stringify(after.award)).toContain(v2.id);
    expect(after.rfq.status).not.toBe('open');
    expect(await awardRows(t)).toBe(1);
  });

  it('the winner (Leon) sees "Offer selected" and the award', async () => {
    const b = (await leon.get(CASE)).json();
    expect(b.status).toBe('Offer selected');
    expect(b.award).toBeTruthy();
  });

  // instruction.md task item 5: the others are told only that they were not selected
  it('the other supplier (Ines) sees only "Not selected": no award, no winner, no price', async () => {
    const res = await ines.get(CASE);
    const b = res.json();
    expect(b.status).toBe('Not selected');
    expect(b.award ?? null).toBeNull();
    expect(b.offers[0].status).toBe('not_selected');
    expect(res.body).not.toContain('North Quay');
    expect(res.body).not.toMatch(/\b710(\.0+)?\b/);
    expect(res.body).not.toMatch(/17[,.]?750[,.]?000/);
  });

  it('the not-selected message to Ines names no winner and no price (outbox)', async () => {
    const out = (await mara.get('/api/dev/outbox')).json().events as any[];
    const ns = out.filter((e) => e.type === 'offer.not_selected' && e.case_id === CASE_ID);
    expect(ns.length).toBeGreaterThanOrEqual(1);
    const toInes = ns.find((e) => e.recipient_email === EMAILS.ines);
    expect(toInes).toBeTruthy();
    expect(JSON.stringify(toInes)).not.toContain('North Quay');
    expect(JSON.stringify(toInes)).not.toMatch(/\b710\b/);
  });

  // Contract "Routes": a second selection -> 409; exactly one award exists
  it('a second selection (Saltmarsh v1) is refused (409) and there is still exactly one award', async () => {
    const res = await mara.post(`${CASE}/award`, { offer_id: SM, revision: 1 });
    expect(res.statusCode).toBe(409);
    expect(await awardRows(t)).toBe(1);
    expect((await mara.get(CASE)).json().award.revision).toBe(2);
  });

  it('selecting the same v2 again is refused (409)', async () => {
    expect((await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 })).statusCode).toBe(409);
    expect(await awardRows(t)).toBe(1);
  });

  // After the award the RFQ is closed: no correction any more
  it('no correction request after the award (409)', async () => {
    expect((await mara.post(`${CASE}/offers/${SM}/correction`, { reason: REASON })).statusCode).toBe(409);
  });
});

describe('An incomplete revision v2 (no sheet) cannot be selected (CLAUDE.md "Block incomplete ... revisions")', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startTestApp({ today: '2026-12-10' }); });
  afterAll(async () => { await t?.close(); });

  it('Leon submits v2 without a specification sheet; selecting it is refused (409, "Specification sheet missing")', async () => {
    const { specification_file, ...noFile } = v2Body();
    const { mara } = await correctAndReviseNorthQuay(t.app, noFile as any);
    const v2 = ((await mara.get(CASE)).json().offers as any[]).find((o) => o.id === NQ).revisions[1];
    expect(v2.revision).toBe(2);
    expect(v2.selectable).toBe(false);
    expect(v2.blockedReason).toBe('Specification sheet missing');
    const res = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
    expect(res.statusCode).toBe(409);
    expect(await awardRows(t)).toBe(0);
  });
});

describe('An expired revision cannot be selected (CLAUDE.md "Block ... expired revisions"; contract "Clock")', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startTestApp({ today: '2027-02-15' }); });
  afterAll(async () => { await t?.close(); });

  it('with today 2027-02-15, Saltmarsh v1 (valid until 2027-01-20) cannot be selected (409, validity ended)', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const sm = ((await mara.get(CASE)).json().offers as any[]).find((o) => o.id === SM);
    expect(sm.revisions[0].selectable).toBe(false);
    expect(sm.revisions[0].blockedReason).toMatch(/Offer validity ended/);
    const res = await mara.post(`${CASE}/award`, { offer_id: SM, revision: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatch(/validity/i);
    expect(await awardRows(t)).toBe(0);
    expect((await mara.get(CASE)).json().status).toBe('Offer under review');
  });
});

describe('Two simultaneous selections yield exactly one award (MVP build order step 2; Relational model uniqueness)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startTestApp({ today: '2026-12-10' }); });
  afterAll(async () => { await t?.close(); });

  it('two selections at the same moment (North Quay v2 and Saltmarsh v1): one 200, one 409, one row in awards', async () => {
    const { mara } = await correctAndReviseNorthQuay(t.app);
    const mara2 = await signedIn(t.app, EMAILS.mara); // a second browser session of the buyer
    const [a, b] = await Promise.all([
      mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 }),
      mara2.post(`${CASE}/award`, { offer_id: SM, revision: 1 }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await awardRows(t)).toBe(1);
    const winner = a.statusCode === 200 ? a.json() : b.json();
    expect((await mara.get(CASE)).json().award.revisionId).toBe(winner.revisionId);
  });
});

describe('Two simultaneous selections of the same revision yield exactly one award', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startTestApp({ today: '2026-12-10' }); });
  afterAll(async () => { await t?.close(); });

  it('two selections of Saltmarsh v1 at the same moment: one 200, one 409, one row in awards', async () => {
    const m1 = await signedIn(t.app, EMAILS.mara);
    const m2 = await signedIn(t.app, EMAILS.mara);
    const [a, b] = await Promise.all([
      m1.post(`${CASE}/award`, { offer_id: SM, revision: 1 }),
      m2.post(`${CASE}/award`, { offer_id: SM, revision: 1 }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await awardRows(t)).toBe(1);
  });
});
