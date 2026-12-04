// Milestone 2 acceptance tests: correction request on v1 and the revised offer v2.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" step 1 ("Mara clicks Request missing
// specification. Save the reason, retain v1 and assign Leon the correction." -> Correction requested) and step 2 ("Leon
// submits v2 with the sample specification PDF. Price and dates stay unchanged." -> Revised offer under review);
// "Never overwrite a returned offer"; "Relational model" (immutable revisions, documents with access scope);
// "MVP build order" step 2 ("v2 retains its evidence").
// Contract: app/docs/api-contract.md, "Milestone 2" > "Routes" (correction, revisions), "Revision fields",
// "Case status (buyer and operator)", "What each role sees". All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, DOC_IDS, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const TODAY = '2026-12-10';
const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const REASON = 'Please attach the complete agreed product specification sheet (fictional test data).';

let t: TestApp;
let mara: Client, leon: Client, ines: Client, omar: Client, iris: Client;
let v1Before: any;

function v2Body(overrides: Record<string, unknown> = {}) {
  return {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
    ...overrides,
  };
}

async function nqOffer(c: Client = mara) {
  const b = (await c.get(CASE)).json();
  return { view: b, offer: (b.offers as any[]).find((o) => o.id === NQ) };
}

/** The stored fields of a revision, without the computed ones (selectable, blockedReason, expired, correction). */
function stored(r: any) {
  const { selectable, blockedReason, expired, correction, ...rest } = r;
  return rest;
}

beforeAll(async () => {
  t = await startTestApp({ today: TODAY });
  [mara, leon, ines, omar, iris] = await Promise.all([
    signedIn(t.app, EMAILS.mara), signedIn(t.app, EMAILS.leon), signedIn(t.app, EMAILS.ines),
    signedIn(t.app, EMAILS.omar), signedIn(t.app, EMAILS.iris),
  ]);
  v1Before = (await nqOffer()).offer.revisions.find((r: any) => r.revision === 1);
});
afterAll(async () => { await t?.close(); });

describe('Step 1: Request missing specification (CLAUDE.md "Workflow and dashboard behavior" step 1)', () => {
  // Contract "Routes": reason 10-1000, no reason -> 422
  it('a correction request without a reason is refused (422)', async () => {
    expect((await mara.post(`${CASE}/offers/${NQ}/correction`, {})).statusCode).toBe(422);
  });

  it('a correction request with a too short reason is refused (422)', async () => {
    expect((await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'short' })).statusCode).toBe(422);
  });

  // Contract "Authorization model": offer.request_correction is the buyer's only
  it('Leon Hart (supplier) cannot request a correction (403)', async () => {
    expect((await leon.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON })).statusCode).toBe(403);
  });

  it('Iris Chen (operator) cannot request a correction (403)', async () => {
    expect((await iris.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON })).statusCode).toBe(403);
  });

  it('Omar Reed (seller finance) cannot request a correction (403)', async () => {
    expect((await omar.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON })).statusCode).toBe(403);
  });

  it('Ines Duarte (rival supplier) cannot request a correction on North Quay\'s offer (403)', async () => {
    expect((await ines.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON })).statusCode).toBe(403);
  });

  it('the refused attempts changed nothing: case still "Offer under review", offer under_review', async () => {
    const { view, offer } = await nqOffer();
    expect(view.status).toBe('Offer under review');
    expect(offer.status).toBe('under_review');
  });

  // Step 1: save the reason, retain v1, assign Leon -> Correction requested
  it('Mara requests the missing specification on v1: case "Correction requested", responsible Leon Hart', async () => {
    const res = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON, revision: 1 });
    expect(res.statusCode, res.body).toBe(200);
    const b = res.json();
    expect(b.status).toBe('correction_requested');
    expect(b.caseStatus).toBe('Correction requested');
    expect(b.revision).toBe(1);
    const { view, offer } = await nqOffer();
    expect(view.status).toBe('Correction requested');
    expect(String(view.responsible)).toContain('Leon Hart');
    expect(offer.status).toBe('correction_requested');
  });

  // "Never overwrite a returned offer": v1 is kept unchanged, with its reason
  it('v1 is kept unchanged and carries the correction reason', async () => {
    const { offer } = await nqOffer();
    expect(offer.revisions).toHaveLength(1);
    const v1 = offer.revisions[0];
    expect(stored(v1)).toEqual(stored(v1Before));
    expect(JSON.stringify(v1.correction ?? offer.statusReason)).toContain(REASON);
  });

  // Contract "What each role sees": the supplier is responsible, next action "Submit revised offer" with the reason
  it('Leon sees "Correction requested", himself responsible, next action "Submit revised offer" with the reason', async () => {
    const res = await leon.get(CASE);
    const b = res.json();
    expect(b.status).toBe('Correction requested');
    expect(String(b.responsible)).toContain('Leon Hart');
    expect(b.nextAction?.title ?? b.nextAction?.button).toMatch(/Submit revised offer/);
    expect(res.body).toContain(REASON);
  });

  // Contract "Routes": offer not under_review -> 409
  it('a second correction request on the returned v1 is refused (409)', async () => {
    expect((await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON })).statusCode).toBe(409);
  });

  // Rules decided "Two offers, one case status": the rival never sees North Quay's correction
  it('Ines (rival) does not see the correction, its reason or Leon as responsible', async () => {
    const res = await ines.get(CASE);
    expect(res.json().status).not.toBe('Correction requested');
    expect(res.body).not.toContain(REASON);
    expect(res.body).not.toContain('Leon Hart');
  });
});

describe('Step 2: Leon submits v2 with the sample specification PDF (CLAUDE.md step 2)', () => {
  // Contract "Revision fields": the file must be a PDF (starts with %PDF-), else 422
  it('a non-PDF specification file is refused (422) and no revision is added', async () => {
    const res = await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body({
      specification_file: { filename: 'spec.pdf', content_base64: Buffer.from('This is not a PDF (fictional).').toString('base64') },
    }));
    expect(res.statusCode).toBe(422);
    expect((await nqOffer()).offer.revisions).toHaveLength(1);
  });

  // Contract "Revision fields": price > 0
  it('a revision with price 0 is refused (422)', async () => {
    expect((await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body({ price: '0' }))).statusCode).toBe(422);
  });

  // Contract "Revision fields": valid_until not in the past
  it('a revision whose validity is already in the past is refused (422)', async () => {
    expect((await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body({ valid_until: '2026-12-01' }))).statusCode).toBe(422);
  });

  it('Leon submits v2 with the sample PDF, price and dates unchanged: 201, revision 2, under_review', async () => {
    const res = await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body());
    expect(res.statusCode, res.body).toBe(201);
    const b = res.json();
    expect(b.revision).toBe(2);
    expect(b.status).toBe('under_review');
  });

  it('the case is now "Revised offer under review" for Mara', async () => {
    const { view, offer } = await nqOffer();
    expect(view.status).toBe('Revised offer under review');
    expect(offer.status).toBe('under_review');
    expect(offer.currentRevision).toBe(2);
  });

  // "Never overwrite a returned offer": v1 still there, unchanged; v2 is a new row with the same price and dates
  it('v1 is still there unchanged and v2 is a separate revision with the same price, validity and delivery basis', async () => {
    const { offer } = await nqOffer();
    expect(offer.revisions.map((r: any) => r.revision)).toEqual([1, 2]);
    const [v1, v2] = offer.revisions;
    expect(stored(v1)).toEqual(stored(v1Before));
    expect(v1.specificationDocumentId ?? null).toBeNull();
    expect(v2.id).not.toBe(v1.id);
    expect(Number(v2.price)).toBe(710);
    expect(v2.validUntil).toBe(v1.validUntil);
    expect(v2.deliveryBasis).toBe(v1.deliveryBasis);
    expect(v2.freight).toBe(v1.freight);
  });

  // "v2 retains its evidence": v2 has its own specification document
  it('v2 keeps its own specification document, downloadable by Mara and Leon as a PDF', async () => {
    const { offer } = await nqOffer();
    const docId = offer.revisions[1].specificationDocumentId;
    expect(docId).toBeTruthy();
    expect(docId).not.toBe(DOC_IDS.offerV1);
    for (const c of [mara, leon]) {
      const res = await c.get(`${CASE}/documents/${docId}`);
      expect(res.statusCode).toBe(200);
      expect(res.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    }
  });

  // Rival bids stay private: the rival cannot download v2's sheet
  it("Ines (rival) cannot download v2's specification document (403)", async () => {
    const { offer } = await nqOffer();
    expect((await ines.get(`${CASE}/documents/${offer.revisions[1].specificationDocumentId}`)).statusCode).toBe(403);
  });

  // Contract "Routes": revisions only when the offer is correction_requested
  it('a further revision while v2 is under review is refused (409)', async () => {
    expect((await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body())).statusCode).toBe(409);
  });

  // Contract "What each role sees": the supplier waits for the buyer
  it('Leon now sees "Revised offer under review", waiting for the buyer', async () => {
    const b = (await leon.get(CASE)).json();
    expect(b.status).toBe('Revised offer under review');
    expect(b.nextAction?.title).toMatch(/Waiting for the buyer/);
  });
});
