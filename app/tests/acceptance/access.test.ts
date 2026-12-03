// Acceptance tests: server-side access rules with distinct accounts.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" ("Require active membership, case access
// and action permission on every API request, export and document download"; Eva "sees only the introduction and
// acknowledgement"), "MVP build order and acceptance checks" step 1 and "Before pilot access, test direct links,
// exports, revoked permissions and cross-company reads and writes".
// Contract: app/docs/api-contract.md, "Conventions", "Authorization model", "Partner: company and cases", "Session".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, DOC_IDS, EMAILS, ORG_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { errorCode, membershipIdOf } from './_local.js';

const CASE = `/api/cases/${CASE_ID}`;
const EXPORT = `${CASE}/export.csv`;
const DOC_RFQ = `${CASE}/documents/${DOC_IDS.rfq}`;
const DOC_OFFER = `${CASE}/documents/${DOC_IDS.offerV1}`;

let t: TestApp;
const c: Record<string, Client> = {};
beforeAll(async () => {
  t = await startTestApp();
  for (const [k, email] of Object.entries(EMAILS)) c[k] = await signedIn(t.app, email);
});
afterAll(async () => { await t?.close(); });

// ---------- Buyer: Mara Vale, Delta Fuels ----------
describe('Buyer Mara Vale (Delta Fuels)', () => {
  // People and permissions: buyer reviews quotes on the case
  it('sees DGT-2027-027 in her case list with status, responsible person and next action', async () => {
    const res = await c.mara.get('/api/cases');
    expect(res.statusCode).toBe(200);
    const kase = (res.json().cases as any[]).find((x) => JSON.stringify(x).includes(CASE_ID));
    expect(kase).toBeTruthy();
    expect(kase.scope).toBe('case');
    expect(JSON.stringify(kase)).toContain('Offer under review');
    expect(JSON.stringify(kase)).toContain('Mara Vale');
  });
  // People and permissions: buyer reviews quotes -> full case view with terms
  it('opens the full case with terms', async () => {
    const res = await c.mara.get(CASE);
    expect(res.statusCode).toBe(200);
    expect(res.json().scope).not.toBe('introduction');
    expect(res.body).toContain('710');
  });
  // Every export is permission-checked; buyer has case.export
  it('can download the case export', async () => {
    const res = await c.mara.get(EXPORT);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['content-type'])).toContain('csv');
    expect(res.body).toContain(CASE_ID);
  });
  // Every document download is permission-checked; buyer is in the document scope
  it('can download the RFQ document', async () => {
    expect((await c.mara.get(DOC_RFQ)).statusCode).toBe(200);
  });
  // Company roles separate from individual permissions: company admin may edit own company
  it('as Delta Fuels company admin, can edit her own company', async () => {
    const res = await c.mara.patch(`/api/organizations/${ORG_IDS.delta}`, { phone: '+31 10 000 0001 (fictional)' });
    expect(res.statusCode, res.body).toBe(200);
  });
  // Cross-company reads are refused
  it('cannot read another company (North Quay) profile (403)', async () => {
    expect((await c.mara.get(`/api/organizations/${ORG_IDS.northQuay}`)).statusCode).toBe(403);
  });
  // Cross-company writes are refused
  it('cannot edit another company (North Quay) profile (403)', async () => {
    expect((await c.mara.patch(`/api/organizations/${ORG_IDS.northQuay}`, { phone: '+00 hacked' })).statusCode).toBe(403);
  });
  // People and permissions: operator-only actions (audit) are refused to partners
  it('cannot read the operator audit log (403)', async () => {
    expect((await c.mara.get('/api/admin/audit')).statusCode).toBe(403);
  });
});

// ---------- Supplier: Leon Hart, North Quay ----------
describe('Supplier Leon Hart (North Quay)', () => {
  // People and permissions: supplier works on his own offer in the case
  it('opens the full case', async () => {
    const res = await c.leon.get(CASE);
    expect(res.statusCode).toBe(200);
    expect(res.json().scope).not.toBe('introduction');
  });
  // Document download permission for supplier
  it('can download his own offer v1 document', async () => {
    expect((await c.leon.get(DOC_OFFER)).statusCode).toBe(200);
  });
  // Export permission for supplier
  it('can download the case export', async () => {
    expect((await c.leon.get(EXPORT)).statusCode).toBe(200);
  });
  // Cross-company reads are refused
  it('cannot read another company (Delta Fuels) profile (403)', async () => {
    expect((await c.leon.get(`/api/organizations/${ORG_IDS.delta}`)).statusCode).toBe(403);
  });
});

// ---------- Seller finance: Omar Reed, North Quay ----------
describe('Seller finance Omar Reed (North Quay)', () => {
  // People and permissions: seller finance participates in the case
  it('opens the full case', async () => {
    const res = await c.omar.get(CASE);
    expect(res.statusCode).toBe(200);
    expect(res.json().scope).not.toBe('introduction');
  });
  // Export permission for seller finance
  it('can download the case export', async () => {
    expect((await c.omar.get(EXPORT)).statusCode).toBe(200);
  });
  // Active membership gives company.view on his own company
  it('can view his own company (North Quay)', async () => {
    expect((await c.omar.get(`/api/organizations/${ORG_IDS.northQuay}`)).statusCode).toBe(200);
  });
  // Company roles separate from individual permissions: plain member has no company.edit
  it('as a plain member, cannot edit his own company (403)', async () => {
    expect((await c.omar.patch(`/api/organizations/${ORG_IDS.northQuay}`, { phone: '+00 not allowed' })).statusCode).toBe(403);
  });
});

// ---------- Broker: Eva Noor, Tide Agency ----------
describe('Broker Eva Noor (Tide Agency) sees only the introduction and acknowledgement', () => {
  // People and permissions: "Eva Noor ... Sees only the introduction and acknowledgement"
  it('her case list shows DGT-2027-027 as introduction only, without status or terms', async () => {
    const res = await c.eva.get('/api/cases');
    expect(res.statusCode).toBe(200);
    const kase = (res.json().cases as any[]).find((x) => JSON.stringify(x).includes(CASE_ID));
    expect(kase?.scope).toBe('introduction');
    const s = JSON.stringify(kase);
    expect(s).not.toContain('Offer under review');
    expect(s).not.toContain('710');
  });
  // People and permissions: broker view is limited to the introduction
  it('opening the case returns only the introduction (no terms, documents, parties' + "'" + ' offer)', async () => {
    const res = await c.eva.get(CASE);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.scope).toBe('introduction');
    expect(b.introduction).toBeTruthy();
    expect(b.terms).toBeUndefined();
    expect(b.documents).toBeUndefined();
    expect(res.body).not.toContain('710');
    expect(res.body).not.toContain('25,000');
    expect(res.body).not.toContain(DOC_IDS.offerV1);
  });
  // People and permissions: broker has no export
  it('cannot download the case export (403)', async () => {
    expect((await c.eva.get(EXPORT)).statusCode).toBe(403);
  });
  // People and permissions: broker cannot download documents (direct link)
  it('cannot download the RFQ document by direct link (403)', async () => {
    expect((await c.eva.get(DOC_RFQ)).statusCode).toBe(403);
  });
  // People and permissions: broker cannot download the offer (direct link)
  it('cannot download the offer v1 document by direct link (403)', async () => {
    expect((await c.eva.get(DOC_OFFER)).statusCode).toBe(403);
  });
});

// ---------- Operator: Iris Chen, DGT ----------
describe('Operator Iris Chen (DGT)', () => {
  // People and permissions: operator handles exceptions and closes the case -> full view
  it('opens the full case, export and documents', async () => {
    expect((await c.iris.get(CASE)).statusCode).toBe(200);
    expect((await c.iris.get(EXPORT)).statusCode).toBe(200);
    expect((await c.iris.get(DOC_OFFER)).statusCode).toBe(200);
  });
  // Administration: audit history visible to the operator
  it('reads the audit log', async () => {
    const res = await c.iris.get('/api/admin/audit');
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().entries)).toBe(true);
  });
});

// ---------- Revoked member: Tom Ash, Delta Fuels ----------
describe('Revoked member Tom Ash (Delta Fuels)', () => {
  // Revoked state is visible on the membership
  it('signs in but sees his membership as revoked and no cases', async () => {
    const me = await c.tom.get('/api/me');
    expect(me.statusCode).toBe(200);
    const statuses = (me.json().memberships as any[]).map((m) => m.status);
    expect(statuses).toContain('revoked');
    expect(statuses).not.toContain('active');
    const cases = await c.tom.get('/api/cases');
    expect([200, 403]).toContain(cases.statusCode);
    if (cases.statusCode === 200) expect(cases.json().cases).toHaveLength(0);
  });
  // Revoked permissions: case direct link refused
  it('cannot open the case by direct link (403)', async () => {
    expect((await c.tom.get(CASE)).statusCode).toBe(403);
  });
  // Revoked permissions: export refused
  it('cannot download the case export (403)', async () => {
    expect((await c.tom.get(EXPORT)).statusCode).toBe(403);
  });
  // Revoked permissions: document refused
  it('cannot download the RFQ document (403)', async () => {
    expect((await c.tom.get(DOC_RFQ)).statusCode).toBe(403);
  });
  // Revoked permissions: former company refused
  it('cannot read his former company Delta Fuels (403)', async () => {
    expect((await c.tom.get(`/api/organizations/${ORG_IDS.delta}`)).statusCode).toBe(403);
  });
});

// ---------- Unrelated company: Sofia Park, Granite Bay Petroleum ----------
describe('Unrelated company Sofia Park (Granite Bay Petroleum)', () => {
  // Case access needed: unrelated company sees no cases
  it('sees no cases in her list', async () => {
    const res = await c.sofia.get('/api/cases');
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(CASE_ID);
  });
  // Direct link to case refused without case access
  it('cannot open DGT-2027-027 by direct link (403)', async () => {
    expect((await c.sofia.get(CASE)).statusCode).toBe(403);
  });
  // Export refused without case access
  it('cannot download the case export (403)', async () => {
    expect((await c.sofia.get(EXPORT)).statusCode).toBe(403);
  });
  // Document refused without case access
  it('cannot download the RFQ document (403)', async () => {
    expect((await c.sofia.get(DOC_RFQ)).statusCode).toBe(403);
  });
  // Document refused without case access
  it('cannot download the offer v1 document (403)', async () => {
    expect((await c.sofia.get(DOC_OFFER)).statusCode).toBe(403);
  });
  // Cross-company read refused
  it('cannot read another company (Delta Fuels) profile (403)', async () => {
    expect((await c.sofia.get(`/api/organizations/${ORG_IDS.delta}`)).statusCode).toBe(403);
  });
  // Cross-company write refused
  it('cannot edit another company (Delta Fuels) profile (403)', async () => {
    expect((await c.sofia.patch(`/api/organizations/${ORG_IDS.delta}`, { website: 'https://evil.example' })).statusCode).toBe(403);
  });
  // Active membership: her own company is visible
  it('can view her own company (Granite Bay Petroleum)', async () => {
    expect((await c.sofia.get(`/api/organizations/${ORG_IDS.granite}`)).statusCode).toBe(200);
  });
});

// ---------- Signed out ----------
describe('Signed-out requests', () => {
  const anon = () => new Client(t.app);
  // Server-side check on every API request
  it('GET /api/me signed out is refused (401)', async () => { expect((await anon().get('/api/me')).statusCode).toBe(401); });
  it('GET /api/cases signed out is refused (401)', async () => { expect((await anon().get('/api/cases')).statusCode).toBe(401); });
  it('opening the case signed out is refused (401)', async () => { expect((await anon().get(CASE)).statusCode).toBe(401); });
  it('the case export signed out is refused (401)', async () => { expect((await anon().get(EXPORT)).statusCode).toBe(401); });
  it('a document download signed out is refused (401)', async () => { expect((await anon().get(DOC_RFQ)).statusCode).toBe(401); });
  it('reading a company signed out is refused (401)', async () => { expect((await anon().get(`/api/organizations/${ORG_IDS.delta}`)).statusCode).toBe(401); });
  // Session ended: after sign-out the old cookie no longer works
  it('after sign-out, the same session is refused (401)', async () => {
    const s = await signedIn(t.app, EMAILS.leon);
    const cookie = s.cookie;
    expect((await s.post('/api/auth/signout', {})).statusCode).toBe(200);
    const replay = new Client(t.app);
    replay.cookie = cookie;
    expect((await replay.get(CASE)).statusCode).toBe(401);
  });
  // Sign-in rejects a wrong password
  it('sign-in with a wrong password is refused (401)', async () => {
    const res = await anon().post('/api/auth/signin', { email: EMAILS.omar, password: 'Wrong-Password-2027' });
    expect(res.statusCode).toBe(401);
  });
});

// ---------- CSRF ----------
describe('Writes without the CSRF token', () => {
  // Contract "Conventions": signed-in write without x-csrf-token -> 403 csrf
  it('a company edit without the CSRF token is refused (403 csrf)', async () => {
    const res = await c.mara.patch(`/api/organizations/${ORG_IDS.delta}`, { phone: '+31 no token' }, { 'x-csrf-token': '' });
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe('csrf');
  });
  // Contract "Conventions": wrong token -> 403 csrf
  it('a company edit with a wrong CSRF token is refused (403 csrf)', async () => {
    const res = await c.mara.patch(`/api/organizations/${ORG_IDS.delta}`, { phone: '+31 wrong token' }, { 'x-csrf-token': 'wrong-token' });
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe('csrf');
  });
  // Contract "Conventions": operator write without token -> 403 csrf
  it('an operator invitation without the CSRF token is refused (403 csrf)', async () => {
    const res = await c.iris.post('/api/admin/invitations',
      { organization_id: ORG_IDS.granite, full_name: 'No Token Person', email: 'no.token@fictional-test.example' }, { 'x-csrf-token': '' });
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe('csrf');
  });
  // Contract "Conventions": foreign Origin -> 403 csrf
  it('a company edit from another origin is refused (403 csrf)', async () => {
    const res = await c.mara.patch(`/api/organizations/${ORG_IDS.delta}`, { phone: '+31 cross origin' }, { origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
    expect(errorCode(res)).toBe('csrf');
  });
});

// ---------- Revocation takes effect on the next request ----------
describe('Revocation while signed in', () => {
  let r: TestApp;
  beforeAll(async () => { r = await startTestApp(); });
  afterAll(async () => { await r?.close(); });

  // People and permissions + contract "Authorization model": checked at request time, revoked member loses access at once
  it('a member revoked while signed in (Omar Reed) loses case, export and document access on the next request', async () => {
    const omar = await signedIn(r.app, EMAILS.omar);
    expect((await omar.get(CASE)).statusCode).toBe(200);
    const membershipId = await membershipIdOf(r.app, EMAILS.omar, ORG_IDS.northQuay);
    const iris = await signedIn(r.app, EMAILS.iris);
    const rev = await iris.post(`/api/admin/memberships/${membershipId}/revoke`, { reason: 'Left the company (test).' });
    expect(rev.statusCode, rev.body).toBe(200);
    expect(rev.json().status).toBe('revoked');
    expect((await omar.get(CASE)).statusCode).toBe(403);
    expect((await omar.get(EXPORT)).statusCode).toBe(403);
    expect((await omar.get(DOC_RFQ)).statusCode).toBe(403);
    expect((await omar.get(`/api/organizations/${ORG_IDS.northQuay}`)).statusCode).toBe(403);
    // his colleague Leon is not affected
    expect((await (await signedIn(r.app, EMAILS.leon)).get(CASE)).statusCode).toBe(200);
  });

  // Company revoked state: all members of a revoked company lose access
  it('when Iris revokes a company (Tide Agency), its signed-in member Eva loses access and the company shows revoked', async () => {
    const eva = await signedIn(r.app, EMAILS.eva);
    expect((await eva.get(CASE)).statusCode).toBe(200);
    const iris = await signedIn(r.app, EMAILS.iris);
    const res = await iris.post(`/api/admin/organizations/${ORG_IDS.tide}/revoke`, { reason: 'Mandate ended (test).' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('revoked');
    expect((await eva.get(CASE)).statusCode).toBe(403);
    expect((await eva.get(`/api/organizations/${ORG_IDS.tide}`)).statusCode).toBe(403);
    const orgs = (await iris.get('/api/admin/organizations')).json().organizations as any[];
    expect(orgs.find((o) => o.id === ORG_IDS.tide)?.status).toBe('revoked');
  });
});
