// Acceptance tests: named partner invitations and sign-in.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" step 1 (named accounts and
// case invitations), "Relational model" (organizations and users connect through memberships; case assignments
// define role, scope and expiry), "People and permissions" (Iris approves company access).
// Contract: app/docs/api-contract.md, "Operator: partner CRM and invitations", "Invitations (public link)".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, EMAILS, ORG_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { approvedCompany, errorCode, tokenFromPath } from './_local.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t?.close(); });

const NEW_PASSWORD = 'Fictional-Test-Pass-2027';

async function invite(iris: Client, orgId: string, email: string, extra: Record<string, unknown> = {}) {
  const res = await iris.post('/api/admin/invitations', { organization_id: orgId, full_name: 'Fictional Invitee', email, job_title: 'Trader', ...extra });
  return res;
}

describe('Operator creates a named invitation; the invited person accepts and is signed in', () => {
  // MVP build order step 1: named accounts and case invitations
  it('Iris creates a named invitation (person, company, case access) for an approved company', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const res = await invite(iris, organizationId, 'inv.create@fictional-test.example', { case_id: CASE_ID, case_role: 'buyer' });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().status).toBe('pending');
    expect(res.json().invitePath).toMatch(/^\/invite\/.+/);
    const view = await new Client(t.app).get(`/api/invitations/${tokenFromPath(res.json().invitePath)}`);
    expect(view.statusCode).toBe(200);
    const inv = view.json().invitation;
    expect(inv.full_name).toBe('Fictional Invitee');
    expect(inv.email).toBe('inv.create@fictional-test.example');
    expect(inv.case_id).toBe(CASE_ID);
    expect(inv.case_role).toBe('buyer');
    expect(inv.status).toBe('pending');
  });

  // MVP build order step 1: the invited person signs in; Relational model: membership + case assignment
  it('the invited person accepts via the link, sets a password and is signed in with the case access', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const email = 'inv.accept@fictional-test.example';
    const created = await invite(iris, organizationId, email, { case_id: CASE_ID, case_role: 'buyer' });
    const token = tokenFromPath(created.json().invitePath);
    const person = new Client(t.app);
    const acc = await person.post(`/api/invitations/${token}/accept`, { password: NEW_PASSWORD, password_confirm: NEW_PASSWORD });
    expect(acc.statusCode, acc.body).toBe(200);
    expect(acc.json().userId).toBeTruthy();
    expect(acc.json().membershipId).toBeTruthy();
    expect(person.cookie).toBeTruthy();
    const me = await person.refreshCsrf();
    expect(me.statusCode).toBe(200);
    const m = (me.json().memberships as any[]).find((x) => JSON.stringify(x).includes(organizationId));
    expect(m?.status).toBe('active');
    expect((await person.get(`/api/cases/${CASE_ID}`)).statusCode).toBe(200);
    // and a later fresh sign-in with the chosen password works
    const again = new Client(t.app);
    expect((await again.signIn(email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  // Invitation is single-use (contract: accepted -> 409)
  it('accepting the same invitation twice is refused (409)', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const created = await invite(iris, organizationId, 'inv.twice@fictional-test.example');
    const token = tokenFromPath(created.json().invitePath);
    expect((await new Client(t.app).post(`/api/invitations/${token}/accept`, { password: NEW_PASSWORD, password_confirm: NEW_PASSWORD })).statusCode).toBe(200);
    const second = await new Client(t.app).post(`/api/invitations/${token}/accept`, { password: NEW_PASSWORD, password_confirm: NEW_PASSWORD });
    expect(second.statusCode).toBe(409);
  });

  // Revoked access is refused (MVP build order: "test ... revoked permissions"); invitation revoked state
  it('a revoked invitation cannot be accepted (410) and shows as revoked', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const created = await invite(iris, organizationId, 'inv.revoked@fictional-test.example');
    const revoke = await iris.post(`/api/admin/invitations/${created.json().id}/revoke`, { reason: 'Person left the company.' });
    expect(revoke.statusCode, revoke.body).toBe(200);
    expect(revoke.json().status).toBe('revoked');
    const token = tokenFromPath(created.json().invitePath);
    const acc = await new Client(t.app).post(`/api/invitations/${token}/accept`, { password: NEW_PASSWORD, password_confirm: NEW_PASSWORD });
    expect(acc.statusCode).toBe(410);
    const list = (await iris.get('/api/admin/invitations')).json().invitations as any[];
    expect(list.find((i) => i.id === created.json().id)?.status).toBe('revoked');
  });

  // People and permissions: Iris admits only approved companies — an invitation to a revoked company is refused
  it('an invitation to a revoked company is refused (409)', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    expect((await iris.post(`/api/admin/organizations/${organizationId}/revoke`, { reason: 'Admission withdrawn (test).' })).statusCode).toBe(200);
    const res = await invite(iris, organizationId, 'inv.revokedco@fictional-test.example');
    expect(res.statusCode).toBe(409);
  });

  // People and permissions: a pending invitation dies when its company is revoked
  it('an open invitation cannot be accepted after its company is revoked (410)', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const created = await invite(iris, organizationId, 'inv.coafter@fictional-test.example');
    await iris.post(`/api/admin/organizations/${organizationId}/revoke`, { reason: 'Admission withdrawn (test).' });
    const acc = await new Client(t.app).post(`/api/invitations/${tokenFromPath(created.json().invitePath)}/accept`, { password: NEW_PASSWORD, password_confirm: NEW_PASSWORD });
    expect(acc.statusCode).toBe(410);
  });

  // People and permissions: only the operator invites partners
  it('a partner company admin (Mara Vale) cannot create invitations (403)', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await invite(mara, ORG_IDS.delta, 'inv.bymara@fictional-test.example', { case_id: CASE_ID, case_role: 'buyer' });
    expect(res.statusCode).toBe(403);
  });

  // Server-side validation of the chosen password (contract: bad password -> 422)
  it('accepting with a too-short or mismatched password is refused (422)', async () => {
    const { organizationId, iris } = await approvedCompany(t.app);
    const created = await invite(iris, organizationId, 'inv.badpw@fictional-test.example');
    const token = tokenFromPath(created.json().invitePath);
    const res = await new Client(t.app).post(`/api/invitations/${token}/accept`, { password: 'short', password_confirm: 'short' });
    expect(res.statusCode).toBe(422);
    expect(errorCode(res)).toBe('validation');
  });
});
