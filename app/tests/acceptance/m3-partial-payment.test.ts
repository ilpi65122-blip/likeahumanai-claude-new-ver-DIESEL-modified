// Milestone 3 acceptance tests: partial payment blocks closure; a replayed receipt cannot count twice; over-balance and
// other-currency receipts are refused.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" step 3 ("Verify partial payment blocks
// closure and a replayed receipt cannot count twice"), "Workflow and dashboard behavior" ("If ... payment falls short, show the
// discrepancy, assign a reviewer and keep closure blocked"); instruction.md "Rules decided for this milestone" ("Payment matching",
// "Details of delivery, invoice and payment": over-balance / other currency 422, duplicate_receipt 409, Iris cannot close a
// shortfall by hand; "Closure").
// Contract: app/docs/api-contract.md, "Milestone 3" > "Routes" (POST /receipts, POST /exceptions/:excId/resolve, POST /close).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { CASE, advanceTo, errorCode, people, receiptBody, rows, view, type People } from './_m3.js';

let t: TestApp;
let p: People;
let shortfallId = '';

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'invoiced');
});
afterAll(async () => { await t?.close(); });

async function settlement() {
  const d = (await view(p.mara)).dossier;
  return { balance: d.balance, receipts: d.receipts.length, allocated: d.allocated, version: (await view(p.mara)).version, rows: await rows(t.db, 'receipts'), allocs: await rows(t.db, 'payment_allocations') };
}

describe('Partial payment blocks closure (CLAUDE.md "MVP build order" step 3)', () => {
  it('a USD 10,000,000 receipt leaves USD 7,750,000 open; status stays "Invoice issued"', async () => {
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-002', '10,000,000.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().balance).toBe('7750000.00');
    expect(r.json().currency).toBe('USD');
    expect(r.json().caseStatus).toBe('Invoice issued');
    expect(r.json().exceptionId).toBeTruthy();
    shortfallId = r.json().exceptionId;
    const v = await view(p.mara);
    expect(v.status).toBe('Invoice issued');
    expect(v.dossier.balance).toBe('7750000.00');
  });

  it('a payment_shortfall exception is open and assigned to Iris Chen', async () => {
    const ex = (await view(p.iris)).dossier.exceptions;
    const open = ex.filter((e: any) => e.status === 'open');
    expect(open).toHaveLength(1);
    expect(open[0].kind).toBe('payment_shortfall');
    expect(open[0].id).toBe(shortfallId);
    expect(open[0].reviewer).toBe('Iris Chen');
  });

  it('closing is refused with 409 closure_blocked naming the open balance and the open exception', async () => {
    const before = (await view(p.mara)).version;
    const r = await p.iris.post(`${CASE}/close`, {});
    expect(r.statusCode, r.body).toBe(409);
    expect(errorCode(r)).toBe('closure_blocked');
    expect(r.body).toMatch(/7,750,000|7750000/);
    expect(r.body).toMatch(/exception|shortfall/i);
    expect((await view(p.mara)).version).toBe(before);
  });

  it('the closure checks show balance and exceptions failing', async () => {
    const closure = (await view(p.iris)).dossier.closure as any[];
    expect(closure.find((c) => c.key === 'balance').ok).toBe(false);
    expect(closure.find((c) => c.key === 'exceptions').ok).toBe(false);
  });

  it('Iris cannot resolve the payment shortfall by hand -> 409; it stays open', async () => {
    const r = await p.iris.post(`${CASE}/exceptions/${shortfallId}/resolve`, { resolution: 'Trying to resolve the shortfall by hand (fictional).', agreed_quantity_t: '25000' });
    expect(r.statusCode, r.body).toBe(409);
    const ex = (await view(p.iris)).dossier.exceptions.find((e: any) => e.id === shortfallId);
    expect(ex.status).toBe('open');
  });
});

describe('A replayed receipt cannot count twice (CLAUDE.md "MVP build order" step 3)', () => {
  it('the same bank reference again -> 409 duplicate_receipt, balance unchanged, no new receipt or allocation', async () => {
    const before = await settlement();
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-002', '7750000.00'));
    expect(r.statusCode, r.body).toBe(409);
    expect(errorCode(r)).toBe('duplicate_receipt');
    expect(await settlement()).toEqual(before);
  });
});

describe('Receipts the invoice cannot take are refused (instruction.md "Payment matching")', () => {
  it('a receipt larger than the open balance (USD 8,000,000 > 7,750,000) -> 422, nothing recorded', async () => {
    const before = await settlement();
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0410-010', '8000000.00'));
    expect(r.statusCode, r.body).toBe(422);
    expect(await settlement()).toEqual(before);
  });

  it('a receipt in another currency (EUR) -> 422, nothing recorded', async () => {
    const before = await settlement();
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0410-011', '1000000.00', { currency: 'EUR' }));
    expect(r.statusCode, r.body).toBe(422);
    expect(await settlement()).toEqual(before);
  });

  it('the refused receipts stored nothing: only NQ-BANK-2027-0409-002 is on record', async () => {
    const refs = (await view(p.omar)).dossier.receipts.map((x: any) => x.bankReference);
    expect(refs).toEqual(['NQ-BANK-2027-0409-002']);
  });
});

describe('The rest settles the invoice and unblocks closure', () => {
  it('USD 7,750,000 more (reference NQ-BANK-2027-0410-010, refused before) -> balance 0, "Payment confirmed"', async () => {
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0410-010', '7,750,000.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect(Number(r.json().balance)).toBe(0);
    expect(r.json().caseStatus).toBe('Payment confirmed');
    const d = (await view(p.mara)).dossier;
    expect(d.allocated).toBe('17750000.00');
    expect(d.receipts).toHaveLength(2);
  });

  it('the shortfall exception resolved automatically with a note', async () => {
    const ex = (await view(p.iris)).dossier.exceptions.find((e: any) => e.id === shortfallId);
    expect(ex.status).toBe('resolved');
    expect(String(ex.resolution ?? '')).not.toBe('');
  });

  it('Iris now closes -> "Closed"', async () => {
    const r = await p.iris.post(`${CASE}/close`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().caseStatus).toBe('Closed');
  });
});
