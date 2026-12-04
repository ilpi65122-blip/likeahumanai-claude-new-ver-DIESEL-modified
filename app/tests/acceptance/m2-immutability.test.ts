// Milestone 2 acceptance tests: revisions, correction requests, awards and documents are immutable in the database.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Relational model" ("Each offer has immutable revisions"; "Version documents");
// "Workflow and dashboard behavior" ("Never overwrite a returned offer"). instruction.md "Working means" ("a revision cannot be
// edited after submission (the database refuses it, not only the screen)").
// Contract: app/docs/api-contract.md, "Offer states and selection" ("the database refuses UPDATE and DELETE on them (trigger)").
// Tested straight against the database through t.db.query. All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, DOC_IDS, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
let t: TestApp;

const count = async (table: string) => Number((await t.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);
const rowsOf = async (table: string) => (await t.db.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  const mara = await signedIn(t.app, EMAILS.mara);
  const leon = await signedIn(t.app, EMAILS.leon);
  // Create one row in each table: a correction request, a v2 with a document, an award.
  const c = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete specification sheet (fictional).' });
  if (c.statusCode !== 200) throw new Error(`correction: ${c.statusCode} ${c.body}`);
  const r = await leon.post(`${CASE}/offers/${NQ}/revisions`, {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'spec-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
  });
  if (r.statusCode !== 201) throw new Error(`revision: ${r.statusCode} ${r.body}`);
  const a = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
  if (a.statusCode !== 200) throw new Error(`award: ${a.statusCode} ${a.body}`);
});
afterAll(async () => { await t?.close(); });

describe('The database refuses UPDATE and DELETE (Relational model: immutable revisions)', () => {
  it('offer_revisions holds v1 and v2 of North Quay as separate rows', async () => {
    const view = (await (await signedIn(t.app, EMAILS.mara)).get(CASE)).json();
    const ids = ((view.offers as any[]).find((o) => o.id === NQ).revisions as any[]).map((r) => r.id);
    expect(ids).toHaveLength(2);
    const found = await t.db.query('SELECT id FROM offer_revisions WHERE id = ANY($1)', [ids]);
    expect(found.rows).toHaveLength(2);
  });

  for (const table of ['offer_revisions', 'correction_requests', 'awards', 'documents']) {
    it(`UPDATE on ${table} is refused by the database`, async () => {
      expect(await count(table)).toBeGreaterThan(0);
      const before = await rowsOf(table);
      await expect(t.db.query(`UPDATE ${table} SET id = id`)).rejects.toThrow();
      expect(await rowsOf(table)).toEqual(before);
    });

    it(`DELETE on ${table} is refused by the database`, async () => {
      const n = await count(table);
      expect(n).toBeGreaterThan(0);
      await expect(t.db.query(`DELETE FROM ${table}`)).rejects.toThrow();
      expect(await count(table)).toBe(n);
    });
  }

  it('UPDATE of the returned v1 price is refused (the returned offer is never overwritten)', async () => {
    await expect(t.db.query(`UPDATE offer_revisions SET id = id WHERE id = 'rev_027_northquay_1'`)).rejects.toThrow();
  });

  it('DELETE of the seeded offer document doc_offer_v1 is refused', async () => {
    await expect(t.db.query(`DELETE FROM documents WHERE id = $1`, [DOC_IDS.offerV1])).rejects.toThrow();
    expect((await t.db.query('SELECT id FROM documents WHERE id = $1', [DOC_IDS.offerV1])).rows).toHaveLength(1);
  });

  // Relational model: "Enforce uniqueness for awards" — a second award row is refused by the database
  it('a second award row for the same case is refused by the database (uniqueness)', async () => {
    const [row] = (await t.db.query('SELECT * FROM awards')).rows as any[];
    const cols = Object.keys(row).filter((k) => k !== 'id');
    const sql = `INSERT INTO awards (id, ${cols.join(', ')}) SELECT 'awd_dup_test', ${cols.join(', ')} FROM awards WHERE id = $1`;
    await expect(t.db.query(sql, [row.id])).rejects.toThrow();
    expect(await count('awards')).toBe(1);
  });
});
