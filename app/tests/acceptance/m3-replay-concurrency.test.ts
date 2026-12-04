// Milestone 3 acceptance test: two requests with the same bank reference at the same moment count once.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" step 3 ("a replayed receipt cannot count
// twice"), "Relational model" ("Enforce uniqueness for ... receipt allocation"); instruction.md "Working means" ("recording the same
// bank reference again (also at the same moment, tested with concurrent requests) gives exactly one receipt and one allocation, and
// the balance is unchanged").
// Contract: app/docs/api-contract.md, "Milestone 3" > "Routes" (POST /receipts: "Same bank reference again (also at the same
// moment) -> 409 {code:"duplicate_receipt"}"), "Records" (receipts unique per receiving company and bank reference).
// A partial amount is used so the case stays at "Invoice issued" and the only reason to refuse the second request is the replay.
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { CASE, advanceTo, errorCode, people, receiptBody, rows, view, type People } from './_m3.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'invoiced');
});
afterAll(async () => { await t?.close(); });

describe('Concurrent replay of one receipt (Promise.all)', () => {
  it('two simultaneous USD 10,000,000 receipts with reference NQ-BANK-2027-0409-005 -> exactly one 201 and one 409 duplicate_receipt', async () => {
    const [a, b] = await Promise.all([
      p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-005', '10000000.00')),
      p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-005', '10000000.00')),
    ]);
    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes, `${a.body} | ${b.body}`).toEqual([201, 409]);
    const refused = a.statusCode === 409 ? a : b;
    expect(errorCode(refused)).toBe('duplicate_receipt');
  });

  it('exactly one receipt row and one allocation row exist; balance USD 7,750,000', async () => {
    expect(await rows(t.db, 'receipts')).toBe(1);
    expect(await rows(t.db, 'payment_allocations')).toBe(1);
    const d = (await view(p.mara)).dossier;
    expect(d.receipts).toHaveLength(1);
    expect(d.allocated).toBe('10000000.00');
    expect(d.balance).toBe('7750000.00');
  });

  it('exactly one payment_shortfall exception is open', async () => {
    const open = (await view(p.iris)).dossier.exceptions.filter((e: any) => e.status === 'open');
    expect(open.map((e: any) => e.kind)).toEqual(['payment_shortfall']);
  });

  it('a third, sequential replay of the same reference -> 409 duplicate_receipt, balance unchanged', async () => {
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-005', '7750000.00'));
    expect(r.statusCode, r.body).toBe(409);
    expect(errorCode(r)).toBe('duplicate_receipt');
    expect((await view(p.mara)).dossier.balance).toBe('7750000.00');
    expect(await rows(t.db, 'receipts')).toBe(1);
  });
});
