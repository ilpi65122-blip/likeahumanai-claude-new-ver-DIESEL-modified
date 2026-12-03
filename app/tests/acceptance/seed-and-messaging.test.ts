// Acceptance tests: the seeded case and disabled live messaging.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "One case across all screens and records" (case values),
// "People and permissions" (the five people and companies), "Workflow and dashboard behavior" ("Start the demo at
// Offer under review"), "Standing instructions"/"First working session" (external messages need explicit authorization).
// Contract: app/docs/api-contract.md, "Seed accounts", "Local only".
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, EMAILS, ORG_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { apply } from './_local.js';

let t: TestApp;
beforeAll(async () => { t = await startTestApp(); });
afterAll(async () => { await t?.close(); });

describe('Case DGT-2027-027 is seeded with exactly the CLAUDE.md values', () => {
  // One case across all screens and records; Workflow: start at Offer under review
  it('status is "Offer under review" and the responsible person is Mara Vale (Delta Fuels)', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const res = await iris.get(`/api/cases/${CASE_ID}`);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(CASE_ID);
    expect(res.body).toContain('Offer under review');
    const b = res.json();
    const responsible = JSON.stringify(b.responsible ?? b.case?.responsible ?? b);
    expect(responsible).toContain('Mara Vale');
    expect(responsible).toContain('Delta Fuels');
  });

  // One case across all screens and records: quantity, price, destination and window
  it('terms are 25,000 t, USD 710/t, Rotterdam 10–15 March 2027', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const body = (await mara.get(`/api/cases/${CASE_ID}`)).body;
    expect(body).toMatch(/25[,.\s]?000/);
    expect(body).toMatch(/710/);
    expect(body).toMatch(/USD/);
    expect(body).toContain('Rotterdam');
    expect(body).toMatch(/10\s*[–-]\s*15 March 2027|2027-03-10[\s\S]*2027-03-15/);
    expect(body).not.toMatch(/DGT-2026-|DGT-2025-/); // no older case reference
  });

  // People and permissions: exactly the five people and their companies
  it('the parties are Mara Vale (Delta Fuels), Leon Hart and Omar Reed (North Quay), Eva Noor (Tide Agency), Iris Chen (DGT)', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const body = (await iris.get(`/api/cases/${CASE_ID}`)).body;
    for (const s of ['Mara Vale', 'Delta Fuels', 'Leon Hart', 'North Quay', 'Omar Reed', 'Eva Noor', 'Tide Agency', 'Iris Chen']) {
      expect(body, s).toContain(s);
    }
    // the fictional extra accounts are not parties to the case
    expect(body).not.toContain('Sofia Park');
    expect(body).not.toContain('Granite Bay');
  });

  // Workflow: next action at Offer under review
  it('the next action is to review North Quay' + "'" + 's offer', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await mara.get('/api/cases');
    expect(res.body).toMatch(/Review North Quay.s offer/);
  });

  // Seed accounts: each seeded person signs in to the right company
  it('each seeded person signs in with the test password and belongs to the right company', async () => {
    const expected: Record<string, string> = {
      iris: ORG_IDS.dgt, mara: ORG_IDS.delta, leon: ORG_IDS.northQuay, omar: ORG_IDS.northQuay, eva: ORG_IDS.tide, tom: ORG_IDS.delta, sofia: ORG_IDS.granite,
    };
    for (const [k, org] of Object.entries(expected)) {
      const cl = await signedIn(t.app, (EMAILS as any)[k]);
      const me = (await cl.get('/api/me')).json();
      expect(JSON.stringify(me.memberships), k).toContain(org);
    }
  });
});

describe('Live messaging is disabled', () => {
  // Standing instructions: external messages need explicit authorization; payments off
  it('/health reports liveMessaging false and payments false', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.liveMessaging).toBe(false);
    expect(b.payments).toBe(false);
  });

  // Live messaging off: the application message appears only in the local preview outbox
  it('an application message appears only in the local outbox with delivery "preview_only"', async () => {
    const email = 'outbox.apply@fictional-test.example';
    await apply(t.app, { registration_no: 'FICT-OUT-1', contact_email: email });
    const res = await new Client(t.app).get('/api/dev/outbox');
    expect(res.statusCode).toBe(200);
    const msgs = (res.json().events ?? res.json().messages ?? res.json().outbox ?? res.json()) as any[];
    const mine = msgs.filter((m) => JSON.stringify(m).includes(email));
    expect(mine.length).toBeGreaterThan(0);
    for (const m of mine) expect(m.delivery).toBe('preview_only');
  });

  // Live messaging off: the invitation message appears only in the local preview outbox
  it('an invitation message appears only in the local outbox with delivery "preview_only"', async () => {
    const iris = await signedIn(t.app, EMAILS.iris);
    const email = 'outbox.invite@granitebay.example';
    const inv = await iris.post('/api/admin/invitations', { organization_id: ORG_IDS.granite, full_name: 'Outbox Person', email });
    expect(inv.statusCode, inv.body).toBe(201);
    const res = await new Client(t.app).get('/api/dev/outbox');
    const msgs = (res.json().events ?? res.json().messages ?? res.json().outbox ?? res.json()) as any[];
    const mine = msgs.filter((m) => JSON.stringify(m).includes(email));
    expect(mine.length).toBeGreaterThan(0);
    for (const m of mine) expect(m.delivery).toBe('preview_only');
    expect(JSON.stringify(mine)).toContain(inv.json().invitePath);
    expect(msgs.every((m) => m.delivery === 'preview_only')).toBe(true);
  });
});
