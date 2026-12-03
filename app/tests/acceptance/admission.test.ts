// Acceptance tests: company admission (apply, approve/reject, resubmit).
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" step 1,
// "People and permissions" (Iris approves company access), "Relational model" (actor, timestamp, reason,
// prior and new status for each transition). Contract: app/docs/api-contract.md, "Applications", "Operator: admission".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, EMAILS, sampleApplication, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { apply, errorCode } from './_local.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t?.close(); });

describe('A company applies on the public site', () => {
  // MVP build order step 1 (company admission); instruction.md "Task" 1
  it('a valid application is saved as pending, version 1, with a private status link', async () => {
    const res = await new Client(t.app).post('/api/applications', sampleApplication({ registration_no: 'FICT-ADM-1' }));
    expect(res.statusCode, res.body).toBe(201);
    const b = res.json();
    expect(b.status).toBe('pending');
    expect(b.version).toBe(1);
    expect(b.id).toBeTruthy();
    expect(b.statusToken).toBeTruthy();
    expect(b.statusPath).toContain(b.statusToken);
    const status = await new Client(t.app).get(`/api/applications/status/${b.statusToken}`);
    expect(status.statusCode).toBe(200);
    expect(status.json().application.status).toBe('pending');
  });

  // MVP build order step 1 (company admission): server-side validation
  it('an invalid application is refused with 422 and the failing fields', async () => {
    const res = await new Client(t.app).post('/api/applications', sampleApplication({ contact_email: 'not-an-email', summary: 'too short' }));
    expect(res.statusCode).toBe(422);
    expect(errorCode(res)).toBe('validation');
    const fields = JSON.stringify(res.json().error.fields);
    expect(fields).toContain('contact_email');
    expect(fields).toContain('summary');
  });
});

describe('Operator Iris Chen approves or rejects an application', () => {
  // People and permissions: "Iris Chen ... Approves company access"
  it('Iris approves a pending application and the company becomes approved', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-2', company_name: 'Approve Me Fuels' });
    const iris = await signedIn(t.app, EMAILS.iris);
    const res = await iris.post(`/api/admin/applications/${a.id}/approve`, {});
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('approved');
    const orgId = res.json().organizationId;
    expect(orgId).toBeTruthy();
    const orgs = (await iris.get('/api/admin/organizations')).json().organizations as any[];
    const org = orgs.find((o) => o.id === orgId);
    expect(org?.status).toBe('approved');
  });

  // People and permissions (Iris approves access); Relational model (reason saved)
  it('Iris rejects a pending application with a reason, and the reason is saved', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-3' });
    const iris = await signedIn(t.app, EMAILS.iris);
    const reason = 'Registration number does not match the trade register extract.';
    const res = await iris.post(`/api/admin/applications/${a.id}/reject`, { reason });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('rejected');
    expect(res.json().reason).toBe(reason);
    const view = (await new Client(t.app).get(`/api/applications/status/${a.statusToken}`)).json();
    expect(view.application.status).toBe('rejected');
    expect(JSON.stringify(view.history)).toContain(reason);
  });

  // Relational model: every transition records a reason; contract: reject without reason -> 422
  it('rejecting without a reason is refused (422) and the application stays pending', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-4' });
    const iris = await signedIn(t.app, EMAILS.iris);
    const res = await iris.post(`/api/admin/applications/${a.id}/reject`, {});
    expect(res.statusCode).toBe(422);
    const view = (await iris.get(`/api/admin/applications/${a.id}`)).json();
    expect(view.application.status).toBe('pending');
  });

  // People and permissions: only the operator approves company access
  it('a partner (Mara Vale, buyer) cannot approve an application (403)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-5' });
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await mara.post(`/api/admin/applications/${a.id}/approve`, {});
    expect(res.statusCode).toBe(403);
  });

  // People and permissions: only the operator rejects
  it('a partner (Leon Hart, supplier) cannot reject an application (403)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-6' });
    const leon = await signedIn(t.app, EMAILS.leon);
    const res = await leon.post(`/api/admin/applications/${a.id}/reject`, { reason: 'Partner should not be able to do this.' });
    expect(res.statusCode).toBe(403);
  });

  // People and permissions: operator review list is not visible to partners
  it('a partner (Sofia Park, unrelated company) cannot list applications (403)', async () => {
    const sofia = await signedIn(t.app, EMAILS.sofia);
    expect((await sofia.get('/api/admin/applications')).statusCode).toBe(403);
  });

  // Signed-out request to the operator API is refused
  it('a signed-out request cannot approve an application (401)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-7' });
    const res = await new Client(t.app).post(`/api/admin/applications/${a.id}/approve`, {});
    expect(res.statusCode).toBe(401);
  });

  // Workflow: a decided application cannot be decided again (approve twice -> 409)
  it('approving an already approved application is refused (409)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-8', company_name: 'Twice Approved Fuels' });
    const iris = await signedIn(t.app, EMAILS.iris);
    expect((await iris.post(`/api/admin/applications/${a.id}/approve`, {})).statusCode).toBe(200);
    const again = await iris.post(`/api/admin/applications/${a.id}/approve`, {});
    expect(again.statusCode).toBe(409);
  });

  // Workflow: a decided application cannot be decided again (reject after approve -> 409)
  it('rejecting an already approved application is refused (409)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-9', company_name: 'Approve Then Reject Fuels' });
    const iris = await signedIn(t.app, EMAILS.iris);
    expect((await iris.post(`/api/admin/applications/${a.id}/approve`, {})).statusCode).toBe(200);
    const res = await iris.post(`/api/admin/applications/${a.id}/reject`, { reason: 'Too late, already approved.' });
    expect(res.statusCode).toBe(409);
  });
});

describe('A rejected applicant corrects and resubmits through its private status link', () => {
  // Relational model: revisions are immutable; instruction.md "Task" 3
  it('resubmitting a rejected application makes it pending, version 2, and keeps v1 unchanged', async () => {
    const original = 'Original summary: supplies diesel cargoes to Rotterdam (fictional test data).';
    const corrected = 'Corrected summary: supplies ULSD cargoes to Rotterdam and Antwerp (fictional test data).';
    const a = await apply(t.app, { registration_no: 'FICT-WRONG-10', summary: original });
    const iris = await signedIn(t.app, EMAILS.iris);
    expect((await iris.post(`/api/admin/applications/${a.id}/reject`, { reason: 'Wrong registration number given.' })).statusCode).toBe(200);

    const pub = new Client(t.app);
    const res = await pub.post(`/api/applications/status/${a.statusToken}/resubmit`,
      sampleApplication({ registration_no: 'FICT-RIGHT-10', summary: corrected, expected_version: 1 }));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().status).toBe('pending');
    expect(res.json().version).toBe(2);

    const view = (await pub.get(`/api/applications/status/${a.statusToken}`)).json();
    expect(view.application.status).toBe('pending');
    expect(view.application.version).toBe(2);
    expect(view.revisions).toHaveLength(2);
    const v1 = view.revisions.find((r: any) => r.version === 1);
    const v2 = view.revisions.find((r: any) => r.version === 2);
    expect(JSON.stringify(v1)).toContain(original);
    expect(JSON.stringify(v1)).toContain('FICT-WRONG-10');
    expect(JSON.stringify(v1)).not.toContain(corrected);
    expect(JSON.stringify(v2)).toContain(corrected);
  });

  // Workflow: only a rejected application can be resubmitted
  it('resubmitting while the application is still pending is refused (409)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-11' });
    const res = await new Client(t.app).post(`/api/applications/status/${a.statusToken}/resubmit`, sampleApplication({ registration_no: 'FICT-ADM-11b' }));
    expect(res.statusCode).toBe(409);
  });

  // Workflow: stale version is refused (contract, resubmit expected_version)
  it('resubmitting with a stale expected_version is refused (409)', async () => {
    const a = await apply(t.app, { registration_no: 'FICT-ADM-12' });
    const iris = await signedIn(t.app, EMAILS.iris);
    await iris.post(`/api/admin/applications/${a.id}/reject`, { reason: 'Missing company website details.' });
    const res = await new Client(t.app).post(`/api/applications/status/${a.statusToken}/resubmit`,
      sampleApplication({ registration_no: 'FICT-ADM-12b', expected_version: 7 }));
    expect(res.statusCode).toBe(409);
  });

  // Screens: "Keep cargo and company records private" — an unknown status link shows nothing
  it('an unknown status token is refused (404)', async () => {
    const res = await new Client(t.app).get('/api/applications/status/this-token-does-not-exist-0000');
    expect(res.statusCode).toBe(404);
  });

  // Screens: company records stay private — an applicant sees only its own application
  it('an applicant sees only its own application through its status link', async () => {
    const mine = await apply(t.app, { company_name: 'Own Applicant Oil', registration_no: 'FICT-ADM-13' });
    await apply(t.app, { company_name: 'Other Applicant Gasoil', registration_no: 'FICT-ADM-14', contact_email: 'other@other-applicant.example' });
    const view = await new Client(t.app).get(`/api/applications/status/${mine.statusToken}`);
    expect(view.statusCode).toBe(200);
    expect(view.json().application.id).toBe(mine.id);
    expect(view.body).toContain('Own Applicant Oil');
    expect(view.body).not.toContain('Other Applicant Gasoil');
    expect(view.body).not.toContain('Kestrel Bunker Supply');
    expect(view.body).not.toContain('DGT-2027-027');
  });
});
