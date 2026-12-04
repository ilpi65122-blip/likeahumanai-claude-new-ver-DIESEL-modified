// Milestone 3 acceptance test: the full path of DGT-2027-027 from "Offer under review" through all nine workflow steps to "Closed".
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" (steps 1-9, "Update the status, owner, next
// action ... together"), "One case across all screens and records" (25,000 t, USD 710/t, USD 17,750,000, closing balance USD 0);
// instruction.md "Rules decided for this milestone" (invoice number, due date 30 days, closure checks).
// Contract: app/docs/api-contract.md, "Milestone 3" > "Routes", "Status, responsible person and next action".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, startTestApp, type TestApp } from '../helpers.js';
import { CASE, NQ, dischargeBody, invoiceBody, people, receiptBody, signBody, v2Body, view, type People } from './_m3.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
});
afterAll(async () => { await t?.close(); });

async function expectCase(status: string, responsible: string, title: RegExp) {
  const v = await view(p.mara);
  expect(v.status).toBe(status);
  expect(v.responsible).toBe(responsible);
  expect(v.nextAction.title).toMatch(title);
  return v;
}
async function buttonFor(who: keyof People) { return (await view(p[who])).nextAction.button as string; }

describe('Full path DGT-2027-027: nine steps to "Closed" (CLAUDE.md "Workflow and dashboard behavior")', () => {
  it('starts at "Offer under review" with Mara responsible', async () => {
    await expectCase('Offer under review', 'Buyer · Mara Vale · Delta Fuels', /review/i);
  });

  it('step 1: Mara requests the missing specification -> "Correction requested", responsible Leon', async () => {
    const r = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete agreed specification sheet (fictional).' });
    expect(r.statusCode, r.body).toBe(200);
    const v = await view(p.mara);
    expect(v.status).toBe('Correction requested');
    expect(v.responsible).toContain('Leon Hart');
  });

  it('step 2: Leon submits v2 with the sample specification PDF -> "Revised offer under review", price unchanged', async () => {
    const r = await p.leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body());
    expect(r.statusCode, r.body).toBe(201);
    const v = await view(p.mara);
    expect(v.status).toBe('Revised offer under review');
    expect(v.responsible).toContain('Mara Vale');
    const nq = v.offers.find((o: any) => o.id === NQ);
    expect(nq.revisions.map((x: any) => x.price)).toEqual(['710.00', '710.00']);
  });

  it('step 3: Mara selects v2 -> "Offer selected"; contract v1 drafted from v2 (25,000 t x USD 710 = USD 17,750,000); responsible Mara as buyer signatory', async () => {
    const r = await p.mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
    expect(r.statusCode, r.body).toBe(200);
    const v = await expectCase('Offer selected', 'Buyer signatory · Mara Vale · Delta Fuels', /buyer.s signature/i);
    expect(v.dossier.contract.currentVersion).toBe(1);
    const cur = v.dossier.contract.current;
    expect(cur.quantity).toMatch(/^25000(\.0+)?$/);
    expect(cur.price).toBe('710.00');
    expect(cur.currency).toBe('USD');
    expect(cur.total).toBe('17750000.00');
    expect(v.dossier.chosenRevision.label).toBe('v2');
    expect(await buttonFor('mara')).toBe('Record buyer signature');
    expect(await buttonFor('leon')).not.toBe('Record buyer signature');
  });

  it('step 4: Mara signs for Delta Fuels -> "Buyer signature recorded", responsible Leon as seller signatory; simulated', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, signBody('Mara Vale'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().side).toBe('buyer');
    expect(r.json().simulated).toBe(true);
    expect(r.json().caseStatus).toBe('Buyer signature recorded');
    await expectCase('Buyer signature recorded', 'Seller signatory · Leon Hart · North Quay', /countersign/i);
    expect(await buttonFor('leon')).toBe('Record seller signature');
    expect(await buttonFor('mara')).toBe('');
  });

  it('step 5: Leon countersigns the same contract version -> "Contract signed", responsible Leon to record discharge', async () => {
    const r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().side).toBe('seller');
    expect(r.json().caseStatus).toBe('Contract signed');
    const v = await expectCase('Contract signed', 'Supplier · Leon Hart · North Quay', /discharge/i);
    const sigs = v.dossier.contract.signatures;
    expect(sigs).toHaveLength(2);
    expect(new Set(sigs.map((s: any) => s.version)).size).toBe(1);
    expect(v.dossier.contract.sameVersion).toBe(true);
    expect(await buttonFor('leon')).toBe('Record discharge');
  });

  it('Leon records 25,000 t discharge with the evidence PDF: no status change, responsible becomes Mara with "Confirm 25,000 t received"', async () => {
    const before = await view(p.mara);
    const r = await p.leon.post(`${CASE}/discharges`, dischargeBody('25000'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().caseStatus).toBe('Contract signed');
    expect(r.json().caseVersion).toBe(before.version + 1);
    await expectCase('Contract signed', 'Buyer · Mara Vale · Delta Fuels', /confirm receipt/i);
    expect(await buttonFor('mara')).toBe('Confirm 25,000 t received');
  });

  it('step 6: Mara accepts 25,000 t -> "Delivery confirmed", responsible Omar (seller finance)', async () => {
    const r = await p.mara.post(`${CASE}/delivery/acceptance`, {});
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().caseStatus).toBe('Delivery confirmed');
    expect(String(r.json().acceptedQuantity)).toMatch(/^25000(\.0+)?$/);
    await expectCase('Delivery confirmed', 'Seller finance · Omar Reed · North Quay', /invoice/i);
    expect(await buttonFor('omar')).toBe('Issue cargo invoice');
  });

  it('step 7: Omar issues INV-DGT-2027-027-01 for USD 17,750,000.00 (25,000 x 710), North Quay to Delta Fuels -> "Invoice issued"', async () => {
    const r = await p.omar.post(`${CASE}/invoice`, invoiceBody());
    expect(r.statusCode, r.body).toBe(201);
    const inv = r.json();
    expect(inv.number).toBe(`INV-${CASE_ID}-01`);
    expect(inv.amount).toBe('17750000.00');
    expect(inv.currency).toBe('USD');
    expect(inv.unitPrice).toBe('710.00');
    expect(inv.caseStatus).toBe('Invoice issued');
    const v = await expectCase('Invoice issued', 'Seller finance · Omar Reed · North Quay', /receipt|balance/i);
    expect(v.dossier.invoice.issuer).toBe('North Quay');
    expect(v.dossier.invoice.payer).toBe('Delta Fuels');
    expect(v.dossier.invoice.dueDate).toBe('2027-04-11');
    expect(v.dossier.balance).toBe('17750000.00');
    expect(await buttonFor('omar')).toBe('Confirm matched payment');
  });

  it('step 8: Omar matches a USD 17,750,000 receipt -> balance USD 0, "Payment confirmed", responsible Iris', async () => {
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-001', '17750000.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect(Number(r.json().balance)).toBe(0);
    expect(r.json().caseStatus).toBe('Payment confirmed');
    const v = await expectCase('Payment confirmed', 'Platform operator · Iris Chen · DGT', /close/i);
    expect(Number(v.dossier.balance)).toBe(0);
    expect(v.dossier.closure.every((c: any) => c.ok)).toBe(true);
    expect(await buttonFor('iris')).toBe('Close cargo case');
  });

  it('step 9: Iris checks signatures, delivery, zero balance and exceptions and closes -> "Closed"', async () => {
    const r = await p.iris.post(`${CASE}/close`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().caseStatus).toBe('Closed');
    const keys = (r.json().checks as any[]).map((c) => c.key ?? c.label);
    expect(keys.length).toBeGreaterThanOrEqual(6);
    const v = await expectCase('Closed', 'Platform operator · Iris Chen · DGT', /closed/i);
    expect(v.nextAction.button).toBe('');
    expect(v.dossier.closedAt).toBeTruthy();
    expect(v.dossier.steps.map((s: any) => s.state)).toEqual(Array(9).fill('done'));
  });

  it('the closed dossier keeps ordered, discharged and accepted quantities and the receipt apart (CLAUDE.md "Relational model")', async () => {
    const d = (await view(p.iris)).dossier;
    for (const q of [d.delivery.ordered, d.delivery.discharged, d.delivery.accepted]) expect(String(q)).toMatch(/^25000(\.0+)?$/);
    expect(d.receipts).toHaveLength(1);
    expect(d.receipts[0].amount).toBe('17750000.00');
    expect(d.mandate).toMatch(/No brokerage mandate/i);
  });
});

describe('After "Closed" every write is refused (instruction.md "Closure")', () => {
  const writes: [string, keyof People, string, () => unknown][] = [
    ['Mara replaces the contract', 'mara', '/contract/versions', () => ({ reason: 'Late change after closure (fictional).', additional_clauses: 'x' })],
    ['Mara signs again', 'mara', '/contract/signatures', () => signBody('Mara Vale')],
    ['Leon records a discharge', 'leon', '/discharges', () => dischargeBody('100')],
    ['Mara reports a discrepancy', 'mara', '/delivery/discrepancy', () => ({ reason: 'Discrepancy after closure (fictional test).' })],
    ['Mara accepts delivery again', 'mara', '/delivery/acceptance', () => ({})],
    ['Omar issues a second invoice', 'omar', '/invoice', () => invoiceBody()],
    ['Omar records another receipt', 'omar', '/receipts', () => receiptBody('NQ-BANK-2027-0501-999', '1.00')],
    ['Iris closes again', 'iris', '/close', () => ({})],
  ];
  for (const [name, who, path, body] of writes) {
    it(`${name} -> 409, version unchanged`, async () => {
      const before = await view(p.mara);
      const r = await p[who].post(`${CASE}${path}`, body());
      expect(r.statusCode, r.body).toBe(409);
      const after = await view(p.mara);
      expect(after.version).toBe(before.version);
      expect(after.status).toBe('Closed');
    });
  }

  it('Mara still reads the closed dossier and the export names the invoice', async () => {
    const csv = await p.mara.get(`${CASE}/export.csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain(`INV-${CASE_ID}-01`);
  });
});
