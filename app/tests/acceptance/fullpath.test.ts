// Acceptance tests: the full admission path, the audit trail and the visible states.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" step 1;
// "Relational model" ("Record actor, timestamp, reason, prior status, new status and case version for each transition");
// instruction.md "Working means" (full path) and "Task" ("Show the states pending, approved, rejected and revoked").
// Contract: app/docs/api-contract.md, "Applications", "Operator: admission", "Operator: partner CRM and invitations".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, EMAILS, ORG_IDS, sampleApplication, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { apply, membershipIdOf, tokenFromPath } from './_local.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t?.close(); });

describe('Full path: apply -> reject with reason -> correct and resubmit -> approve -> invite -> accept -> sign in', () => {
  // MVP build order step 1 + Relational model (audit of each transition)
  it('works end to end and saves the reason and each state change with actor, time, prior and new state', async () => {
    const reason = 'Registration number missing the country prefix (fictional test data).';
    const email = 'nina.brandt@harborline.example';
    const password = 'Harbor-Line-Test-2027';

    // 1 apply
    const a = await apply(t.app, { registration_no: '7007' });
    expect(a.status).toBe('pending');
    const iris = await signedIn(t.app, EMAILS.iris);

    // 2 reject with reason
    const rej = await iris.post(`/api/admin/applications/${a.id}/reject`, { reason, expected_version: 1 });
    expect(rej.statusCode, rej.body).toBe(200);

    // 3 correct and resubmit
    const pub = new Client(t.app);
    const re = await pub.post(`/api/applications/status/${a.statusToken}/resubmit`, sampleApplication({ registration_no: 'FICT-NL-7007', expected_version: 1 }));
    expect(re.statusCode, re.body).toBe(200);
    expect(re.json().version).toBe(2);

    // 4 approve
    const ap = await iris.post(`/api/admin/applications/${a.id}/approve`, { expected_version: 2 });
    expect(ap.statusCode, ap.body).toBe(200);
    const orgId = ap.json().organizationId;

    // 5 invite with case access
    const inv = await iris.post('/api/admin/invitations', {
      organization_id: orgId, full_name: 'Nina Brandt', email, job_title: 'Head of trading', company_admin: true, case_id: CASE_ID, case_role: 'supplier',
    });
    expect(inv.statusCode, inv.body).toBe(201);
    const invId = inv.json().id;

    // 6 accept
    const person = new Client(t.app);
    const acc = await person.post(`/api/invitations/${tokenFromPath(inv.json().invitePath)}/accept`, { password, password_confirm: password });
    expect(acc.statusCode, acc.body).toBe(200);

    // 7 sign in afresh and see the case
    const nina = new Client(t.app);
    expect((await nina.signIn(email, password)).statusCode).toBe(200);
    expect((await nina.get(`/api/organizations/${orgId}`)).statusCode).toBe(200);
    expect((await nina.get(`/api/cases/${CASE_ID}`)).statusCode).toBe(200);

    // applicant's own history keeps the reason and each change
    const status = (await pub.get(`/api/applications/status/${a.statusToken}`)).json();
    expect(status.application.status).toBe('approved');
    expect(status.revisions).toHaveLength(2);
    expect(JSON.stringify(status.history)).toContain(reason);

    // audit log: actor, time, prior and new state, reason
    const audit = await iris.get('/api/admin/audit');
    expect(audit.statusCode).toBe(200);
    const entries = audit.json().entries as any[];
    const forApp = entries.filter((e) => e.entity_id === a.id || e.entity_id === a.reference);
    const find = (prior: string | null, next: string) => forApp.find((e) => (e.prior_status ?? null) === prior && e.new_status === next);
    const rejected = find('pending', 'rejected');
    expect(rejected, JSON.stringify(forApp)).toBeTruthy();
    expect(rejected.reason).toBe(reason);
    expect(rejected.actor_label).toContain('Iris Chen');
    expect(Number.isNaN(Date.parse(rejected.at))).toBe(false);
    const resubmitted = find('rejected', 'pending');
    expect(resubmitted, JSON.stringify(forApp)).toBeTruthy();
    expect(resubmitted.actor_label).toBeTruthy();
    const approved = find('pending', 'approved');
    expect(approved, JSON.stringify(forApp)).toBeTruthy();
    expect(approved.actor_label).toContain('Iris Chen');
    expect(approved.at).toBeTruthy();
    const created = forApp.find((e) => e.new_status === 'pending' && (e.prior_status ?? null) === null);
    expect(created, 'application submission audited').toBeTruthy();

    const forInv = entries.filter((e) => e.entity_id === invId);
    const invAccepted = forInv.find((e) => e.prior_status === 'pending' && e.new_status === 'accepted');
    expect(invAccepted, JSON.stringify(forInv)).toBeTruthy();
    expect(invAccepted.at).toBeTruthy();
    expect(forInv.some((e) => e.new_status === 'pending' && String(e.actor_label).includes('Iris Chen'))).toBe(true);
  });
});

describe('States pending, approved, rejected and revoked are reachable and visible', () => {
  // instruction.md "Task": show the application states
  it('application states pending, approved and rejected are visible to the operator', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const p = await apply(t.app, { registration_no: 'FICT-ST-1' });
    const ap = await apply(t.app, { registration_no: 'FICT-ST-2', company_name: 'State Approved Fuels' });
    const rj = await apply(t.app, { registration_no: 'FICT-ST-3' });
    await iris.post(`/api/admin/applications/${ap.id}/approve`, {});
    await iris.post(`/api/admin/applications/${rj.id}/reject`, { reason: 'Insufficient trading references.' });
    for (const [s, id] of [['pending', p.id], ['approved', ap.id], ['rejected', rj.id]] as const) {
      const res = await iris.get(`/api/admin/applications?status=${s}`);
      expect(res.statusCode).toBe(200);
      const list = res.json().applications as any[];
      expect(list.some((x) => x.id === id)).toBe(true);
      expect(list.every((x) => x.status === s)).toBe(true);
    }
  });

  // Seed: pending application APP-2027-0001 Kestrel Bunker Supply (fictional test data)
  it('the seeded pending application (Kestrel Bunker Supply) is visible as pending', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const res = await iris.get('/api/admin/applications?status=pending');
    expect(res.body).toContain('Kestrel Bunker Supply');
  });

  // Membership states active and revoked are visible (Tom Ash revoked, Mara active)
  it('membership states active and revoked are visible in the company member list', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const res = await iris.get(`/api/organizations/${ORG_IDS.delta}`);
    expect(res.statusCode).toBe(200);
    const members = res.json().members as any[];
    const tom = members.find((m) => JSON.stringify(m).includes(EMAILS.tom));
    const mara = members.find((m) => JSON.stringify(m).includes(EMAILS.mara));
    expect(tom?.status).toBe('revoked');
    expect(mara?.status).toBe('active');
  });

  // Company states approved and revoked are visible to the operator
  it('company states approved and revoked are visible in the partner CRM', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const a = await apply(t.app, { registration_no: 'FICT-ST-4', company_name: 'Revoke Later Fuels' });
    const orgId = (await iris.post(`/api/admin/applications/${a.id}/approve`, {})).json().organizationId;
    let orgs = (await iris.get('/api/admin/organizations')).json().organizations as any[];
    expect(orgs.find((o) => o.id === orgId)?.status).toBe('approved');
    expect((await iris.post(`/api/admin/organizations/${orgId}/revoke`, { reason: 'Test revocation of company.' })).statusCode).toBe(200);
    orgs = (await iris.get('/api/admin/organizations')).json().organizations as any[];
    expect(orgs.find((o) => o.id === orgId)?.status).toBe('revoked');
  });

  // Invitation states pending, accepted and revoked are visible to the operator
  it('invitation states pending, accepted and revoked are visible in the invitation list', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const mk = (email: string) => iris.post('/api/admin/invitations', { organization_id: ORG_IDS.granite, full_name: 'Fictional Granite Person', email });
    const pend = (await mk('st.pending@granitebay.example')).json();
    const accd = (await mk('st.accepted@granitebay.example')).json();
    const revd = (await mk('st.revoked@granitebay.example')).json();
    await new Client(t.app).post(`/api/invitations/${tokenFromPath(accd.invitePath)}/accept`, { password: 'Granite-Test-2027', password_confirm: 'Granite-Test-2027' });
    await iris.post(`/api/admin/invitations/${revd.id}/revoke`, { reason: 'Wrong person invited.' });
    const list = (await iris.get('/api/admin/invitations')).json().invitations as any[];
    expect(list.find((i) => i.id === pend.id)?.status).toBe('pending');
    expect(list.find((i) => i.id === accd.id)?.status).toBe('accepted');
    expect(list.find((i) => i.id === revd.id)?.status).toBe('revoked');
  });

  // Membership revoked by the operator is audited with actor, prior and new state, reason
  it('revoking a membership is saved in the audit log with actor, prior and new state and reason', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const mid = await membershipIdOf(t.app, EMAILS.sofia, ORG_IDS.granite);
    const reason = 'Membership ended (fictional test).';
    expect((await iris.post(`/api/admin/memberships/${mid}/revoke`, { reason })).statusCode).toBe(200);
    const entries = (await iris.get('/api/admin/audit')).json().entries as any[];
    const e = entries.find((x) => x.entity_id === mid && x.new_status === 'revoked');
    expect(e, JSON.stringify(entries.slice(0, 5))).toBeTruthy();
    expect(e.prior_status).toBe('active');
    expect(e.reason).toBe(reason);
    expect(e.actor_label).toContain('Iris Chen');
    expect(e.at).toBeTruthy();
  });
});
