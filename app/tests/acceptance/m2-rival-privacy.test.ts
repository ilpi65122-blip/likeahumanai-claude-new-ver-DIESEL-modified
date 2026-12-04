// Milestone 2 acceptance tests: rival suppliers never see each other; cross-company writes are refused.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" (Leon "Cannot see rival bids"; Eva "Sees only the
// introduction"; "Require active membership, case access and action permission on every API request, export and document
// download"), "MVP build order and acceptance checks" ("test direct links, exports, revoked permissions and cross-company
// reads and writes"). instruction.md "Working means" (rival suppliers never see each other). PDF p.5 ("Each invited company
// sees the RFQ and its own submissions").
// Contract: app/docs/api-contract.md, "Rival bids stay private", "Milestone 2" > "What each role sees in GET /cases/:id".
// Accounts: Leon (North Quay), Ines (Saltmarsh Energy, fictional rival), Omar (North Quay seller finance), Eva (broker),
// Tom (revoked), Sofia (unrelated), Mara (buyer), Iris (operator). All fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, DOC_IDS, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const TODAY = '2026-12-10';
const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const SM = OFFER_IDS.saltmarsh;
const REASON = 'Please attach the complete agreed product specification sheet (fictional test data).';

let t: TestApp;
let mara: Client, leon: Client, ines: Client, omar: Client, eva: Client, tom: Client, sofia: Client, iris: Client;
let v2SpecDocId = '';

function v2Body() {
  return {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
  };
}

// Everything that would identify North Quay's offer to Saltmarsh, and the reverse.
const NORTH_QUAY_MARKERS = ['North Quay', 'Leon Hart', 'Omar Reed', 'northquay', NQ, DOC_IDS.offerV1];
const SALTMARSH_MARKERS = ['Saltmarsh', 'Ines Duarte', 'saltmarsh', SM, DOC_IDS.saltmarshOfferV1, DOC_IDS.saltmarshSpecV1];

function expectNone(body: string, markers: string[], price: RegExp) {
  for (const m of markers) expect(body, `must not contain ${m}`).not.toContain(m);
  expect(body).not.toMatch(price);
}

beforeAll(async () => {
  t = await startTestApp({ today: TODAY });
  [mara, leon, ines, omar, eva, tom, sofia, iris] = await Promise.all([
    signedIn(t.app, EMAILS.mara), signedIn(t.app, EMAILS.leon), signedIn(t.app, EMAILS.ines), signedIn(t.app, EMAILS.omar),
    signedIn(t.app, EMAILS.eva), signedIn(t.app, EMAILS.tom), signedIn(t.app, EMAILS.sofia), signedIn(t.app, EMAILS.iris),
  ]);
  // Bring the case to "Revised offer under review": correction on v1, Leon's v2 with the sample PDF.
  // This puts history entries, a correction and a second North Quay document on the case.
  const c = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON });
  if (c.statusCode !== 200) throw new Error(`correction failed: ${c.statusCode} ${c.body}`);
  const r = await leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body());
  if (r.statusCode !== 201) throw new Error(`v2 failed: ${r.statusCode} ${r.body}`);
  const view = (await mara.get(CASE)).json();
  const nq = (view.offers as any[]).find((o) => o.id === NQ);
  v2SpecDocId = nq.revisions.find((x: any) => x.revision === 2).specificationDocumentId;
  if (!v2SpecDocId) throw new Error('v2 has no specification document id');
});
afterAll(async () => { await t?.close(); });

describe('Rival suppliers never see each other: Ines Duarte (Saltmarsh) vs North Quay', () => {
  // Contract "What each role sees": supplier sees only its own offer; no rival company, price, parties, history, documents
  it('GET /cases/:id for Ines shows only Saltmarsh\'s offer and nothing of North Quay (no company, 710, offer, revisions, documents, history, parties)', async () => {
    const res = await ines.get(CASE);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.offers).toHaveLength(1);
    expect(b.offers[0].id).toBe(SM);
    expect(b.offers[0].revisions.every((r: any) => r.selectable === undefined)).toBe(true);
    expect(b.award ?? null).toBeNull();
    expectNone(res.body, NORTH_QUAY_MARKERS, /\b710(\.0+)?\b/);
    expect(res.body).not.toContain(v2SpecDocId);
    expect(res.body).not.toContain(REASON);
  });

  // Same rule, the other way round (CLAUDE.md: Leon "Cannot see rival bids")
  it('GET /cases/:id for Leon shows only North Quay\'s offer and nothing of Saltmarsh (no company, 724, offer, documents, history, parties)', async () => {
    const res = await leon.get(CASE);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.offers).toHaveLength(1);
    expect(b.offers[0].id).toBe(NQ);
    expect(b.offers[0].revisions.map((r: any) => r.revision)).toEqual([1, 2]);
    expectNone(res.body, SALTMARSH_MARKERS, /\b724(\.0+)?\b/);
  });

  // Contract "What each role sees": rfq.invitations only for buyer and operator
  it('a supplier does not get the RFQ invitation list (Ines sees no other invited company)', async () => {
    const b = (await ines.get(CASE)).json();
    expect(b.rfq?.invitedToQuote).toBe(true);
    expect(b.rfq?.invitations ?? []).toEqual([]);
  });

  // GET /cases (list) follows the same view
  it('GET /cases for Ines does not show North Quay or 710', async () => {
    const res = await ines.get('/api/cases');
    expect(res.statusCode).toBe(200);
    expectNone(res.body, NORTH_QUAY_MARKERS, /\b710(\.0+)?\b/);
  });

  it('GET /cases for Leon does not show Saltmarsh or 724', async () => {
    const res = await leon.get('/api/cases');
    expect(res.statusCode).toBe(200);
    expectNone(res.body, SALTMARSH_MARKERS, /\b724(\.0+)?\b/);
  });

  // Contract: "The export follows the same view"
  it('export.csv for Ines does not show North Quay or 710', async () => {
    const res = await ines.get(`${CASE}/export.csv`);
    expect(res.statusCode).toBe(200);
    expectNone(res.body, NORTH_QUAY_MARKERS, /\b710(\.0+)?\b/);
  });

  it('export.csv for Leon does not show Saltmarsh or 724', async () => {
    const res = await leon.get(`${CASE}/export.csv`);
    expect(res.statusCode).toBe(200);
    expectNone(res.body, SALTMARSH_MARKERS, /\b724(\.0+)?\b/);
  });

  // Contract "Routes": GET /cases/:id/offers/:offerId — another company's offer -> 403 (direct link)
  it("Ines opening North Quay's offer by direct link is refused (403)", async () => {
    const res = await ines.get(`${CASE}/offers/${NQ}`);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('710');
  });

  it("Leon opening Saltmarsh's offer by direct link is refused (403)", async () => {
    const res = await leon.get(`${CASE}/offers/${SM}`);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('724');
  });

  it('each supplier can open its own offer by direct link (200)', async () => {
    expect((await leon.get(`${CASE}/offers/${NQ}`)).statusCode).toBe(200);
    expect((await ines.get(`${CASE}/offers/${SM}`)).statusCode).toBe(200);
  });

  // Rival bids stay private: document direct links
  it("Ines downloading North Quay's offer v1 document is refused (403)", async () => {
    expect((await ines.get(`${CASE}/documents/${DOC_IDS.offerV1}`)).statusCode).toBe(403);
  });

  it("Ines downloading North Quay's v2 specification sheet is refused (403)", async () => {
    expect((await ines.get(`${CASE}/documents/${v2SpecDocId}`)).statusCode).toBe(403);
  });

  it("Leon downloading Saltmarsh's specification sheet is refused (403)", async () => {
    expect((await leon.get(`${CASE}/documents/${DOC_IDS.saltmarshSpecV1}`)).statusCode).toBe(403);
  });

  it("Leon downloading Saltmarsh's offer document is refused (403)", async () => {
    expect((await leon.get(`${CASE}/documents/${DOC_IDS.saltmarshOfferV1}`)).statusCode).toBe(403);
  });

  it('both invited suppliers may still download the RFQ document (200)', async () => {
    expect((await ines.get(`${CASE}/documents/${DOC_IDS.rfq}`)).statusCode).toBe(200);
    expect((await leon.get(`${CASE}/documents/${DOC_IDS.rfq}`)).statusCode).toBe(200);
  });
});

describe('Cross-company writes are refused (CLAUDE.md "MVP build order": cross-company reads and writes)', () => {
  // Rules decided "Withdrawal": a supplier cannot withdraw another company's offer
  it("Ines cannot withdraw North Quay's offer (403)", async () => {
    expect((await ines.post(`${CASE}/offers/${NQ}/withdraw`, { reason: 'Cross-company test (fictional).' })).statusCode).toBe(403);
  });

  it("Leon cannot withdraw Saltmarsh's offer (403)", async () => {
    expect((await leon.post(`${CASE}/offers/${SM}/withdraw`, { reason: 'Cross-company test (fictional).' })).statusCode).toBe(403);
  });

  // Contract "Routes": revisions only for the own company's offer
  it("Ines cannot submit a revision of North Quay's offer (403)", async () => {
    expect((await ines.post(`${CASE}/offers/${NQ}/revisions`, v2Body())).statusCode).toBe(403);
  });

  it("Leon cannot submit a revision of Saltmarsh's offer (403)", async () => {
    expect((await leon.post(`${CASE}/offers/${SM}/revisions`, v2Body())).statusCode).toBe(403);
  });

  it('both offers are unchanged after the refused cross-company writes', async () => {
    const offers = (await mara.get(CASE)).json().offers as any[];
    const nq = offers.find((o) => o.id === NQ);
    const sm = offers.find((o) => o.id === SM);
    expect(nq.status).toBe('under_review');
    expect(nq.revisions).toHaveLength(2);
    expect(sm.status).toBe('under_review');
    expect(sm.revisions).toHaveLength(1);
  });
});

describe('Omar Reed (North Quay seller finance): views his company\'s offer only (instruction.md "Working means")', () => {
  it("Omar sees North Quay's offer by direct link (200) and in the case", async () => {
    expect((await omar.get(`${CASE}/offers/${NQ}`)).statusCode).toBe(200);
    const b = (await omar.get(CASE)).json();
    expect((b.offers as any[]).map((o) => o.id)).toEqual([NQ]);
  });

  it("Omar cannot see Saltmarsh's offer by direct link (403)", async () => {
    expect((await omar.get(`${CASE}/offers/${SM}`)).statusCode).toBe(403);
  });

  // Contract "Authorization model": seller_finance has no offer.submit
  it("Omar cannot submit a revision of North Quay's offer (403)", async () => {
    expect((await omar.post(`${CASE}/offers/${NQ}/revisions`, v2Body())).statusCode).toBe(403);
  });

  it('Omar cannot submit a new offer (403)', async () => {
    expect((await omar.post(`${CASE}/offers`, v2Body())).statusCode).toBe(403);
  });

  // Contract "Authorization model": seller_finance has no offer.withdraw
  it("Omar cannot withdraw North Quay's offer (403)", async () => {
    expect((await omar.post(`${CASE}/offers/${NQ}/withdraw`, { reason: 'Seller finance test (fictional).' })).statusCode).toBe(403);
  });

  // Contract "Authorization model": offer.select is the buyer's
  it('Omar cannot select an offer (403)', async () => {
    expect((await omar.post(`${CASE}/award`, { offer_id: NQ, revision: 2 })).statusCode).toBe(403);
  });
});

describe('Eva Noor (broker, introduction only) sees no offers', () => {
  // CLAUDE.md "People and permissions": Eva "Sees only the introduction and acknowledgement"
  it('GET /cases/:id for Eva contains no offer, price or revision', async () => {
    const res = await eva.get(CASE);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.scope).toBe('introduction');
    expect(b.offers ?? []).toEqual([]);
    expect(res.body).not.toContain(NQ);
    expect(res.body).not.toContain(SM);
    expect(res.body).not.toMatch(/\b724(\.0+)?\b/);
    expect(res.body).not.toContain(v2SpecDocId);
  });

  it("Eva opening North Quay's offer by direct link is refused (403)", async () => {
    expect((await eva.get(`${CASE}/offers/${NQ}`)).statusCode).toBe(403);
  });

  it("Eva downloading North Quay's v2 specification sheet is refused (403)", async () => {
    expect((await eva.get(`${CASE}/documents/${v2SpecDocId}`)).statusCode).toBe(403);
  });

  it('Eva cannot select an offer (403)', async () => {
    expect((await eva.post(`${CASE}/award`, { offer_id: SM, revision: 1 })).statusCode).toBe(403);
  });
});

describe('Revoked and unrelated accounts are refused everything of the case (CLAUDE.md "People and permissions")', () => {
  const who = () => ({ 'Tom Ash (revoked)': tom, 'Sofia Park (unrelated)': sofia });
  const reads: Array<[string, () => string]> = [
    ['the case', () => CASE],
    ["North Quay's offer", () => `${CASE}/offers/${NQ}`],
    ["Saltmarsh's offer", () => `${CASE}/offers/${SM}`],
    ['the v2 specification sheet', () => `${CASE}/documents/${v2SpecDocId}`],
    ['the export', () => `${CASE}/export.csv`],
    ['the RFQ directory', () => `${CASE}/rfq/directory`],
  ];
  for (const name of ['Tom Ash (revoked)', 'Sofia Park (unrelated)'] as const) {
    for (const [label, path] of reads) {
      it(`${name} reading ${label} is refused (403)`, async () => {
        expect((await (who()[name]).get(path())).statusCode).toBe(403);
      });
    }
    it(`${name} requesting a correction is refused (403)`, async () => {
      expect((await who()[name].post(`${CASE}/offers/${SM}/correction`, { reason: REASON })).statusCode).toBe(403);
    });
    it(`${name} selecting an offer is refused (403)`, async () => {
      expect((await who()[name].post(`${CASE}/award`, { offer_id: SM, revision: 1 })).statusCode).toBe(403);
    });
    it(`${name} submitting an offer is refused (403)`, async () => {
      expect((await who()[name].post(`${CASE}/offers`, v2Body())).statusCode).toBe(403);
    });
    it(`${name} withdrawing an offer is refused (403)`, async () => {
      expect((await who()[name].post(`${CASE}/offers/${SM}/withdraw`, { reason: 'Access test (fictional).' })).statusCode).toBe(403);
    });
  }
});

describe('Signed out requests get 401 (contract "Conventions")', () => {
  const anon = () => new Client(t.app);
  it('signed out: GET an offer -> 401', async () => {
    expect((await anon().get(`${CASE}/offers/${NQ}`)).statusCode).toBe(401);
  });
  it('signed out: GET the case -> 401', async () => {
    expect((await anon().get(CASE)).statusCode).toBe(401);
  });
  it('signed out: GET the v2 specification sheet -> 401', async () => {
    expect((await anon().get(`${CASE}/documents/${v2SpecDocId}`)).statusCode).toBe(401);
  });
  it('signed out: POST an award -> 401', async () => {
    expect((await anon().post(`${CASE}/award`, { offer_id: SM, revision: 1 })).statusCode).toBe(401);
  });
  it('signed out: POST a correction -> 401', async () => {
    expect((await anon().post(`${CASE}/offers/${SM}/correction`, { reason: REASON })).statusCode).toBe(401);
  });
  it('signed out: POST a withdrawal -> 401', async () => {
    expect((await anon().post(`${CASE}/offers/${SM}/withdraw`, { reason: 'Access test (fictional).' })).statusCode).toBe(401);
  });
});

describe('Operator view (contract "What each role sees")', () => {
  it('Iris (operator) sees both offers', async () => {
    const b = (await iris.get(CASE)).json();
    expect((b.offers as any[]).map((o) => o.id).sort()).toEqual([NQ, SM].sort());
  });
});
