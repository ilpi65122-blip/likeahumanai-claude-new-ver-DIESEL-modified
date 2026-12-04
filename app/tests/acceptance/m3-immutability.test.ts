// Milestone 3 acceptance tests: the database refuses UPDATE and DELETE on settlement evidence.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Relational model" ("Each offer has immutable revisions", "Link both signatures to
// the same contract version", "Enforce uniqueness for ... receipt allocation"); instruction.md "Working means" ("the database
// refuses ... any change or delete of a signed contract version, signature, invoice, receipt or allocation"), "Invoice"
// ("Immutable once issued").
// Contract: app/docs/api-contract.md, "Milestone 3" > "Records" ("Contract versions, signatures, discharges, acceptances, invoices,
// receipts and allocations are immutable (trigger refuses UPDATE and DELETE)").
// The statements go straight to the database (t.db.query), bypassing the API. All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { advanceTo, people, rows, view, type People } from './_m3.js';

const TABLES = ['contract_versions', 'contract_signatures', 'discharges', 'delivery_acceptances', 'invoices', 'receipts', 'payment_allocations'];

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'paid'); // every table has at least one row
});
afterAll(async () => { await t?.close(); });

async function firstColumn(table: string): Promise<string> {
  const r = await t.db.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema() ORDER BY ordinal_position LIMIT 1`,
    [table],
  );
  return r.rows[0].column_name;
}

describe('Immutable settlement records (contract "Records")', () => {
  it('each table has a row to protect', async () => {
    for (const table of TABLES) expect(await rows(t.db, table), table).toBeGreaterThan(0);
  });

  for (const table of TABLES) {
    it(`UPDATE on ${table} is refused by the database`, async () => {
      const col = await firstColumn(table);
      const before = (await t.db.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
      await expect(t.db.query(`UPDATE ${table} SET ${col} = ${col}`)).rejects.toThrow();
      const after = (await t.db.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
      expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    });

    it(`DELETE on ${table} is refused by the database`, async () => {
      const n = await rows(t.db, table);
      await expect(t.db.query(`DELETE FROM ${table}`)).rejects.toThrow();
      expect(await rows(t.db, table)).toBe(n);
    });
  }

  it('the API still shows the same signed contract, invoice and receipt afterwards', async () => {
    const d = (await view(p.mara)).dossier;
    expect(d.contract.signatures).toHaveLength(2);
    expect(d.invoice.amount).toBe('17750000.00');
    expect(d.receipts).toHaveLength(1);
    expect(Number(d.balance)).toBe(0);
  });
});
