// Milestone 3 acceptance tests: a delivery that differs from the contract quantity.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" ("If delivery differs ..., show the discrepancy,
// assign a reviewer and keep closure blocked"), "Relational model" ("Track shipment and discharge records separately from ordered
// quantity"), "People and permissions" (Iris "handles assigned exceptions"); instruction.md "Rules decided for this milestone"
// ("Delivery", "Details of delivery, invoice and payment": exception opens only when Mara reports it; Iris resolves with a reason
// and the agreed quantity; invoice = accepted quantity x contract price), "Working means".
// Contract: app/docs/api-contract.md, "Milestone 3" > "Routes" (discharges, delivery/discrepancy, exceptions/:excId/resolve,
// delivery/acceptance, invoice), "Status, responsible person and next action".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { CASE, advanceTo, dischargeBody, invoiceBody, people, view, type People } from './_m3.js';

let t: TestApp;
let p: People;
let excId = '';

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'signed');
});
afterAll(async () => { await t?.close(); });

const resolveBody = (q: string) => ({ resolution: 'Both parties agreed to settle on the measured outturn (fictional).', agreed_quantity_t: q });

describe('Discharge of 24,500 t against 25,000 t ordered', () => {
  it('Leon records 24,500 t: status stays "Contract signed"; no exception opens by itself', async () => {
    const r = await p.leon.post(`${CASE}/discharges`, dischargeBody('24500'));
    expect(r.statusCode, r.body).toBe(201);
    expect(String(r.json().dischargedTotal)).toMatch(/^24500(\.0+)?$/);
    const v = await view(p.mara);
    expect(v.status).toBe('Contract signed');
    expect(v.dossier.exceptions).toHaveLength(0);
    expect(String(v.dossier.delivery.ordered)).toMatch(/^25000(\.0+)?$/);
    expect(String(v.dossier.delivery.discharged)).toMatch(/^24500(\.0+)?$/);
    expect(v.dossier.delivery.accepted ?? null).toBeNull();
  });

  it('Mara is not offered "Confirm 25,000 t received"; accept is blocked with a reason', async () => {
    const v = await view(p.mara);
    expect(v.nextAction.button).not.toMatch(/^Confirm .* received$/);
    expect(v.dossier.can.acceptDelivery).toBe(false);
    expect(v.dossier.can.reportDiscrepancy).toBe(true);
    expect(String(v.dossier.delivery.acceptBlocked ?? '')).not.toBe('');
  });

  it('accepting 24,500 t as it is -> 409 with the reason; nothing changes', async () => {
    const before = (await view(p.mara)).version;
    const r = await p.mara.post(`${CASE}/delivery/acceptance`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().error.message).toBeTruthy();
    const r2 = await p.mara.post(`${CASE}/delivery/acceptance`, { quantity_t: '24500' });
    expect(r2.statusCode, r2.body).toBe(409);
    expect((await view(p.mara)).version).toBe(before);
  });

  it('a discrepancy without a reason -> 422', async () => {
    const r = await p.mara.post(`${CASE}/delivery/discrepancy`, {});
    expect(r.statusCode, r.body).toBe(422);
    expect((await view(p.mara)).dossier.exceptions).toHaveLength(0);
  });

  it('Mara reports the discrepancy -> a delivery exception opens assigned to Iris; status stays "Contract signed"; responsible Iris', async () => {
    const r = await p.mara.post(`${CASE}/delivery/discrepancy`, { reason: 'Discharged 24,500 t against 25,000 t contracted (fictional).' });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().kind).toBe('delivery');
    expect(String(r.json().reviewer)).toContain('Iris Chen');
    expect(r.json().caseStatus).toBe('Contract signed');
    excId = r.json().exceptionId;
    const v = await view(p.mara);
    expect(v.status).toBe('Contract signed');
    expect(v.responsible).toBe('Platform operator · Iris Chen · DGT');
    expect(v.nextAction.title).toMatch(/resolve the delivery exception/i);
    const ex = v.dossier.exceptions.find((e: any) => e.id === excId);
    expect(ex.status).toBe('open');
    expect(ex.reviewer).toBe('Iris Chen');
    expect((await view(p.iris)).nextAction.button).toBe('Resolve exception');
  });

  it('a second delivery discrepancy while one is open -> 409', async () => {
    const r = await p.mara.post(`${CASE}/delivery/discrepancy`, { reason: 'Reporting the same discrepancy again (fictional).' });
    expect(r.statusCode, r.body).toBe(409);
  });

  it('closure stays blocked: Iris closing -> 409', async () => {
    const r = await p.iris.post(`${CASE}/close`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect((await view(p.iris)).dossier.closure.find((c: any) => c.key === 'exceptions').ok).toBe(false);
  });

  it('with the exception open, Mara cannot accept and Omar cannot invoice -> 409', async () => {
    expect((await p.mara.post(`${CASE}/delivery/acceptance`, {})).statusCode).toBe(409);
    expect((await p.omar.post(`${CASE}/invoice`, invoiceBody())).statusCode).toBe(409);
  });
});

describe('Only Iris resolves the delivery exception (instruction.md "Delivery")', () => {
  for (const who of ['mara', 'leon', 'omar', 'ines', 'eva', 'tom', 'sofia'] as const) {
    it(`resolve by ${who} -> 403`, async () => {
      const r = await p[who].post(`${CASE}/exceptions/${excId}/resolve`, resolveBody('24500'));
      expect(r.statusCode, r.body).toBe(403);
    });
  }
  it('resolve signed out -> 401', async () => {
    expect((await p.anon.post(`${CASE}/exceptions/${excId}/resolve`, resolveBody('24500'))).statusCode).toBe(401);
  });

  it('an agreed quantity above the discharged total (25,000 > 24,500) -> 422', async () => {
    const r = await p.iris.post(`${CASE}/exceptions/${excId}/resolve`, resolveBody('25000'));
    expect(r.statusCode, r.body).toBe(422);
  });

  it('an agreed quantity of 0 -> 422', async () => {
    const r = await p.iris.post(`${CASE}/exceptions/${excId}/resolve`, resolveBody('0'));
    expect(r.statusCode, r.body).toBe(422);
  });

  it('a resolution without a reason -> 422', async () => {
    const r = await p.iris.post(`${CASE}/exceptions/${excId}/resolve`, { agreed_quantity_t: '24500' });
    expect(r.statusCode, r.body).toBe(422);
  });

  it('Iris resolves with the agreed 24,500 t -> resolved; responsible back to Mara', async () => {
    const r = await p.iris.post(`${CASE}/exceptions/${excId}/resolve`, resolveBody('24500'));
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe('resolved');
    expect(String(r.json().agreedQuantity)).toMatch(/^24500(\.0+)?$/);
    const v = await view(p.mara);
    expect(v.responsible).toBe('Buyer · Mara Vale · Delta Fuels');
    expect(v.nextAction.button).toBe('Confirm 24,500 t received');
  });
});

describe('Mara confirms the agreed quantity; the invoice uses it', () => {
  it('accepting 25,000 t (not the agreed quantity) -> 409', async () => {
    const r = await p.mara.post(`${CASE}/delivery/acceptance`, { quantity_t: '25000' });
    expect(r.statusCode, r.body).toBe(409);
  });

  it('Mara confirms 24,500 t -> "Delivery confirmed", accepted 24,500 t kept apart from 25,000 t ordered', async () => {
    const r = await p.mara.post(`${CASE}/delivery/acceptance`, { quantity_t: '24500' });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().caseStatus).toBe('Delivery confirmed');
    expect(String(r.json().acceptedQuantity)).toMatch(/^24500(\.0+)?$/);
    const d = (await view(p.mara)).dossier;
    expect(String(d.delivery.ordered)).toMatch(/^25000(\.0+)?$/);
    expect(String(d.delivery.accepted)).toMatch(/^24500(\.0+)?$/);
  });

  it('Leon cannot add a discharge after acceptance -> 409', async () => {
    const r = await p.leon.post(`${CASE}/discharges`, dischargeBody('500'));
    expect(r.statusCode, r.body).toBe(409);
  });

  it('Omar invoices 24,500 x USD 710 = USD 17,395,000.00 (exact decimals)', async () => {
    const r = await p.omar.post(`${CASE}/invoice`, invoiceBody());
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().amount).toBe('17395000.00');
    expect(String(r.json().quantity)).toMatch(/^24500(\.0+)?$/);
    expect((await view(p.mara)).dossier.balance).toBe('17395000.00');
  });

  it('a second invoice -> 409 (one per case)', async () => {
    const r = await p.omar.post(`${CASE}/invoice`, invoiceBody());
    expect(r.statusCode, r.body).toBe(409);
  });

});
