// Acceptance tests: rival bids stay private.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" (Leon Hart, supplier: "Cannot see rival bids");
// "Relational model" (documents store access scope). Contract: app/docs/api-contract.md, "Authorization model",
// "Rival bids stay private".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, DOC_IDS, EMAILS, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { approvedCompany, tokenFromPath } from './_local.js';

const CASE = `/api/cases/${CASE_ID}`;
let t: TestApp;
let rival: Client; // a supplier at another newly approved company (fictional test data)
let leon: Client;

beforeAll(async () => {
  t = await startTestApp();
  const { organizationId, iris } = await approvedCompany(t.app);
  const inv = await iris.post('/api/admin/invitations', {
    organization_id: organizationId, full_name: 'Rival Supplier Person', email: 'rival.supplier@fictional-test.example',
    case_id: CASE_ID, case_role: 'supplier',
  });
  if (inv.statusCode !== 201) throw new Error(`invite failed: ${inv.statusCode} ${inv.body}`);
  rival = new Client(t.app);
  const pw = 'Rival-Supplier-2027';
  const acc = await rival.post(`/api/invitations/${tokenFromPath(inv.json().invitePath)}/accept`, { password: pw, password_confirm: pw });
  if (acc.statusCode !== 200) throw new Error(`accept failed: ${acc.statusCode} ${acc.body}`);
  await rival.refreshCsrf();
  leon = await signedIn(t.app, EMAILS.leon);
});
afterAll(async () => { await t?.close(); });

describe('Rival bids stay private', () => {
  // People and permissions: supplier "Cannot see rival bids" — the rival's offer document is refused
  it("another company's supplier cannot download North Quay's offer v1 (403)", async () => {
    expect((await rival.get(`${CASE}/documents/${DOC_IDS.offerV1}`)).statusCode).toBe(403);
  });

  // Each invited company sees the RFQ
  it('another company\'s supplier may download the RFQ', async () => {
    expect((await rival.get(`${CASE}/documents/${DOC_IDS.rfq}`)).statusCode).toBe(200);
  });

  // People and permissions: rival supplier sees no quoted price and no North Quay party
  it("another company's supplier sees no quoted price and no North Quay party in the case", async () => {
    const res = await rival.get(CASE);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.terms.quotedPrice).toBeNull();
    expect(b.terms.pricingBasis ?? null).toBeNull();
    expect(b.terms.offerRevision ?? null).toBeNull();
    expect(b.terms.attachment ?? null).toBeNull();
    // Contract: no other supplier-side parties, no offer document, no history entries made by the offering company.
    // (The `introduction` block may still name North Quay; see the report.)
    const scoped = JSON.stringify({ terms: b.terms, parties: b.parties, documents: b.documents, history: b.history, nextAction: b.nextAction });
    expect(scoped).not.toContain('North Quay');
    expect(scoped).not.toContain('Leon Hart');
    expect(scoped).not.toContain('Omar Reed');
    expect(scoped).not.toContain(DOC_IDS.offerV1);
    expect(b.nextAction?.title).toBe('Waiting for the buyer');
  });

  // Rival bids stay private in the case list and the export too
  it("another company's supplier sees no North Quay offer in the case list or the export", async () => {
    const list = await rival.get('/api/cases');
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain('North Quay');
    const csv = await rival.get(`${CASE}/export.csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).not.toContain('North Quay');
    expect(csv.body).not.toMatch(/\b710\b/);
  });

  // The offering supplier still sees his own offer
  it('Leon Hart (North Quay) still sees quoted price 710 and can download offer v1', async () => {
    const res = await leon.get(CASE);
    expect(res.statusCode).toBe(200);
    expect(String(res.json().terms.quotedPrice)).toMatch(/^710(\.0+)?$/);
    expect((await leon.get(`${CASE}/documents/${DOC_IDS.offerV1}`)).statusCode).toBe(200);
  });

  // People and permissions: Leon "Cannot see rival bids" — the introduction names North Quay, so a rival
  // supplier-side user gets introduction null; the introduced parties (Leon, Mara) still get it.
  it('another company\'s supplier gets introduction null; Leon Hart and Mara Vale still get the introduction', async () => {
    const r = await rival.get(CASE);
    expect(r.statusCode).toBe(200);
    expect(r.json().introduction).toBeNull();
    const l = (await leon.get(CASE)).json();
    expect(l.introduction).toBeTruthy();
    expect(JSON.stringify(l.introduction)).toContain('North Quay');
    const mara = await signedIn(t.app, EMAILS.mara);
    const m = (await mara.get(CASE)).json();
    expect(m.introduction).toBeTruthy();
    expect(JSON.stringify(m.introduction)).toContain('Delta Fuels');
  });

  // The buyer sees all offers
  it('Mara Vale (buyer) sees the North Quay quoted price', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await mara.get(CASE);
    expect(String(res.json().terms.quotedPrice)).toMatch(/^710(\.0+)?$/);
  });
});
