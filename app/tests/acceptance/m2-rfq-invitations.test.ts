// Milestone 2 acceptance tests: a buyer creates a private RFQ and invites named suppliers.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" (Mara issues the RFQ), "Workflow and dashboard
// behavior" ("Mara invites North Quay to quote"), "Relational model" (one RFQ, multiple invitations and offers).
// instruction.md "Rules decided for this milestone": "A new RFQ opens a new case", "Inviting a supplier".
// Contract: app/docs/api-contract.md, "Milestone 2", "Routes" (POST /rfqs, directory, invitations, POST offers).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, EMAILS, ORG_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const TODAY = '2026-12-10';
let t: TestApp;
let mara: Client;
let newCaseId = '';

function rfqBody(overrides: Record<string, unknown> = {}) {
  return {
    product: 'Diesel, maximum sulfur 10 ppm (fictional test data)',
    quantity_t: 10000,
    destination: 'Antwerp',
    window_from: '2027-04-10',
    window_to: '2027-04-15',
    reply_deadline: '2027-01-20',
    title: 'Fictional test RFQ, Antwerp April 2027',
    ...overrides,
  };
}

function revisionBody(overrides: Record<string, unknown> = {}) {
  return {
    price: '702.50',
    currency: 'USD',
    delivery_basis: 'Delivered Antwerp',
    freight: 'included',
    valid_until: '2027-02-28',
    payment_terms: 'Payment 30 days after delivery',
    specification: 'Diesel, maximum sulfur 10 ppm (fictional test data).',
    ...overrides,
  };
}

async function directory(caseId: string) {
  const res = await mara.get(`/api/cases/${caseId}/rfq/directory`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().companies as any[];
}

async function memberId(caseId: string, orgId: string, name: string) {
  const companies = await directory(caseId);
  const co = companies.find((c) => c.id === orgId);
  expect(co, `company ${orgId} in directory`).toBeTruthy();
  const m = (co.members as any[]).find((x) => x.name === name);
  expect(m, `${name} in directory`).toBeTruthy();
  return m.userId as string;
}

beforeAll(async () => {
  t = await startTestApp({ today: TODAY });
  mara = await signedIn(t.app, EMAILS.mara);
});
afterAll(async () => { await t?.close(); });

describe('Creating a private RFQ opens a new case (instruction.md "A new RFQ opens a new case")', () => {
  // People and permissions: Mara (buyer) issues the RFQ; Rules decided: next case ID, creator is the buyer
  it('Mara creates an RFQ: new case DGT-2027-028, status "Request issued", version 1, Mara as buyer', async () => {
    const res = await mara.post('/api/rfqs', rfqBody());
    expect(res.statusCode, res.body).toBe(201);
    const b = res.json();
    expect(b.caseId).toBe('DGT-2027-028');
    expect(b.rfqId).toBeTruthy();
    expect(b.status).toBe('Request issued');
    expect(b.version).toBe(1);
    newCaseId = b.caseId;
    const view = await mara.get(`/api/cases/${newCaseId}`);
    expect(view.statusCode, view.body).toBe(200);
    expect(view.body).toContain('Mara Vale');
    expect(view.body).toContain('Delta Fuels');
    expect(view.json().rfq).toBeTruthy();
  });

  // Contract "Routes": POST /rfqs needs rfq.create (company admins); Omar is a member without it
  it('Omar Reed (member without rfq.create) cannot create an RFQ (403)', async () => {
    const omar = await signedIn(t.app, EMAILS.omar);
    expect((await omar.post('/api/rfqs', rfqBody())).statusCode).toBe(403);
  });

  // Authorization model: active membership; Tom is revoked
  it('Tom Ash (revoked member) cannot create an RFQ (403)', async () => {
    const tom = await signedIn(t.app, EMAILS.tom);
    expect((await tom.post('/api/rfqs', rfqBody())).statusCode).toBe(403);
  });

  // Contract: rfq.create is a company-admin permission, "not DGT"; the operator makes no buyer decision
  it('Iris Chen (operator) cannot create an RFQ (403)', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    expect((await iris.post('/api/rfqs', rfqBody())).statusCode).toBe(403);
  });

  // Conventions: signed out -> 401
  it('a signed-out request cannot create an RFQ (401)', async () => {
    expect((await new Client(t.app).post('/api/rfqs', rfqBody())).statusCode).toBe(401);
  });

  // Contract "Routes": quantity_t > 0, else 422
  it('an RFQ with quantity 0 is refused (422)', async () => {
    expect((await mara.post('/api/rfqs', rfqBody({ quantity_t: 0 }))).statusCode).toBe(422);
  });

  // Contract "Routes": product 5-300 characters
  it('an RFQ with a too short product is refused (422)', async () => {
    expect((await mara.post('/api/rfqs', rfqBody({ product: 'Dsl' }))).statusCode).toBe(422);
  });

  // Contract "Routes": the reply deadline may not be after window_from
  it('an RFQ whose reply deadline is after the delivery window start is refused (422)', async () => {
    expect((await mara.post('/api/rfqs', rfqBody({ reply_deadline: '2027-04-12' }))).statusCode).toBe(422);
  });

  // Contract "Routes": the reply deadline may not be in the past
  it('an RFQ whose reply deadline is in the past is refused (422)', async () => {
    expect((await mara.post('/api/rfqs', rfqBody({ reply_deadline: '2026-12-01' }))).statusCode).toBe(422);
  });

  // Contract "Routes": dates are YYYY-MM-DD
  it('an RFQ with a malformed date is refused (422)', async () => {
    expect((await mara.post('/api/rfqs', rfqBody({ window_from: '10/04/2027' }))).statusCode).toBe(422);
  });

  // A bad request opens no case: the next valid RFQ still gets the next number
  it('refused RFQs open no case: the next valid RFQ gets DGT-2027-029', async () => {
    const res = await mara.post('/api/rfqs', rfqBody({ destination: 'Rotterdam' }));
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().caseId).toBe('DGT-2027-029');
  });
});

describe('Only invited companies may quote (instruction.md "Inviting a supplier"; PDF p.5)', () => {
  // Private RFQ: a supplier not yet invited has no access to the new case
  it('before an invitation Leon Hart (North Quay) cannot open the new case (403)', async () => {
    const leon = await signedIn(t.app, EMAILS.leon);
    expect((await leon.get(`/api/cases/${newCaseId}`)).statusCode).toBe(403);
  });

  // Contract: the directory lists approved partner companies other than the buyer's, active members, no emails
  it("the invitation directory lists approved companies other than Delta Fuels, without emails", async () => {
    const companies = await directory(newCaseId);
    const ids = companies.map((c) => c.id);
    expect(ids).toContain(ORG_IDS.northQuay);
    expect(ids).toContain(ORG_IDS.saltmarsh);
    expect(ids).not.toContain(ORG_IDS.delta);
    expect(ids).not.toContain(ORG_IDS.dgt);
    const raw = JSON.stringify(companies);
    expect(raw).not.toContain('@');
    expect(raw).not.toContain('Tom Ash'); // revoked member is not listed
  });

  // Rules decided: the buyer invites a company by naming one of its active members
  it('Mara invites North Quay by naming Leon Hart (201); Leon then sees the RFQ', async () => {
    const userId = await memberId(newCaseId, ORG_IDS.northQuay, 'Leon Hart');
    const res = await mara.post(`/api/cases/${newCaseId}/rfq/invitations`, { organization_id: ORG_IDS.northQuay, user_id: userId });
    expect(res.statusCode, res.body).toBe(201);
    const leon = await signedIn(t.app, EMAILS.leon);
    const view = await leon.get(`/api/cases/${newCaseId}`);
    expect(view.statusCode, view.body).toBe(200);
    expect(view.json().rfq?.invitedToQuote).toBe(true);
  });

  // Contract "Routes": already invited -> 409
  it('inviting North Quay a second time is refused (409)', async () => {
    const userId = await memberId(newCaseId, ORG_IDS.northQuay, 'Leon Hart');
    const res = await mara.post(`/api/cases/${newCaseId}/rfq/invitations`, { organization_id: ORG_IDS.northQuay, user_id: userId });
    expect(res.statusCode).toBe(409);
  });

  // Contract "Routes": inviting the buyer's own company -> 422
  it("Mara cannot invite her own company Delta Fuels (422)", async () => {
    const me = (await mara.get('/api/me')).json();
    const res = await mara.post(`/api/cases/${newCaseId}/rfq/invitations`, { organization_id: ORG_IDS.delta, user_id: me.user.id });
    expect(res.statusCode).toBe(422);
  });

  // Contract "Routes": only rfq.invite (buyer) invites; Leon is a supplier on this case
  it('Leon Hart (supplier) cannot invite another company (403)', async () => {
    const leon = await signedIn(t.app, EMAILS.leon);
    const res = await leon.post(`/api/cases/${newCaseId}/rfq/invitations`, { organization_id: ORG_IDS.saltmarsh, user_id: 'any' });
    expect(res.statusCode).toBe(403);
  });

  // Contract "Routes": POST /cases/:id/offers needs the company to be invited; Saltmarsh was not invited here
  it('Ines Duarte (Saltmarsh Energy, not invited) cannot submit an offer on the new case (403)', async () => {
    const ines = await signedIn(t.app, EMAILS.ines);
    expect((await ines.post(`/api/cases/${newCaseId}/offers`, revisionBody())).statusCode).toBe(403);
  });

  // Relational model: each invited company submits its own offer as revision 1
  it('Leon Hart (invited) submits North Quay\'s offer: 201, revision 1, under_review', async () => {
    const leon = await signedIn(t.app, EMAILS.leon);
    const res = await leon.post(`/api/cases/${newCaseId}/offers`, revisionBody());
    expect(res.statusCode, res.body).toBe(201);
    const b = res.json();
    expect(b.revision).toBe(1);
    expect(b.status).toBe('under_review');
    expect(b.offerId).toBeTruthy();
  });

  // Contract "Routes": a company that already has an offer -> 409 (next revision only after a correction)
  it('North Quay cannot open a second offer on the same RFQ (409)', async () => {
    const leon = await signedIn(t.app, EMAILS.leon);
    expect((await leon.post(`/api/cases/${newCaseId}/offers`, revisionBody())).statusCode).toBe(409);
  });

  // Contract "Routes": Omar is seller finance (offer.view only), not supplier; he is not assigned on this case anyway
  it('Omar Reed (seller finance) cannot submit an offer on the new case (403)', async () => {
    const omar = await signedIn(t.app, EMAILS.omar);
    expect((await omar.post(`/api/cases/${newCaseId}/offers`, revisionBody())).statusCode).toBe(403);
  });
});
