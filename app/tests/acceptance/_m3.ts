// Shared helpers for the milestone 3 acceptance tests (contract, delivery, invoice, payment matching, closure).
// Expected values come from Diesel-Global-Trading-2027/CLAUDE.md ("One case across all screens and records", "Workflow and
// dashboard behavior"), instruction.md ("Rules decided for this milestone") and app/docs/api-contract.md ("Milestone 3").
// All people, companies, amounts and bank references are fictional test data (case DGT-2027-027).
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { sampleBankStatementPdf, sampleDischargePdf, sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, EMAILS, OFFER_IDS, signedIn } from '../helpers.js';

export const CASE = `/api/cases/${CASE_ID}`;
export const PAGE = `/cases/${CASE_ID}`;
export const NQ = OFFER_IDS.northQuay;
const b64 = (b: Buffer) => b.toString('base64');

export interface People {
  mara: Client; leon: Client; omar: Client; iris: Client; ines: Client; eva: Client; tom: Client; sofia: Client; anon: Client;
}

export async function people(app: FastifyInstance): Promise<People> {
  const [mara, leon, omar, iris, ines, eva, sofia] = await Promise.all([
    signedIn(app, EMAILS.mara), signedIn(app, EMAILS.leon), signedIn(app, EMAILS.omar), signedIn(app, EMAILS.iris),
    signedIn(app, EMAILS.ines), signedIn(app, EMAILS.eva), signedIn(app, EMAILS.sofia),
  ]);
  // Tom (revoked) can still sign in (contract "Session"), but every case request is refused.
  const tom = new Client(app);
  await tom.signIn(EMAILS.tom);
  return { mara, leon, omar, iris, ines, eva, tom, sofia, anon: new Client(app) };
}

// ---- Request bodies (fictional test data) ----

export function v2Body() {
  return {
    price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
    payment_terms: 'Payment 30 days after delivery against invoice',
    specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    specification_file: { filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', content_base64: b64(sampleSpecificationPdf()) },
  };
}

export const signBody = (name: string, extra: Record<string, unknown> = {}) => ({ typed_name: name, confirm: true, ...extra });

export function dischargeBody(quantity = '25000', extra: Record<string, unknown> = {}) {
  const shown = Number(quantity).toLocaleString('en-US');
  return {
    vessel: 'MT Quay Spirit', location: 'Rotterdam', discharge_date: '2027-03-12', quantity_t: quantity,
    evidence_file: { filename: 'DGT-2027-027-discharge-record-FICTIONAL.pdf', content_base64: b64(sampleDischargePdf(shown)) },
    ...extra,
  };
}

export const invoiceBody = (extra: Record<string, unknown> = {}) => ({ issue_date: '2027-03-12', due_date: '2027-04-11', ...extra });

export function receiptBody(reference: string, amount: string, extra: Record<string, unknown> = {}) {
  return {
    bank_reference: reference, value_date: '2027-04-09', payer_name: 'Delta Fuels', amount, currency: 'USD',
    statement_file: { filename: 'DGT-2027-027-bank-statement-FICTIONAL.pdf', content_base64: b64(sampleBankStatementPdf(amount, reference)) },
    ...extra,
  };
}

// ---- Reading the case ----

export async function view(c: Client) {
  const res = await c.get(CASE);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
export async function dossier(c: Client) { return (await view(c)).dossier; }

export function errorCode(res: { json(): any }): string | undefined {
  try { return res.json()?.error?.code; } catch { return undefined; }
}

/** Number of rows in a table (direct database read, used only to prove "nothing recorded"). */
export async function rows(db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }, table: string) {
  return Number((await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);
}

// ---- Moving the case forward (each step asserts its own success) ----

export const STAGES = ['corrected', 'revised', 'selected', 'buyerSigned', 'signed', 'discharged', 'confirmed', 'invoiced', 'paid', 'closed'] as const;
export type Stage = (typeof STAGES)[number];

export async function step(p: People, s: Stage) {
  let r;
  switch (s) {
    case 'corrected': r = await p.mara.post(`${CASE}/offers/${NQ}/correction`, { reason: 'Please attach the complete agreed specification sheet (fictional).' }); expect(r.statusCode, r.body).toBe(200); break;
    case 'revised': r = await p.leon.post(`${CASE}/offers/${NQ}/revisions`, v2Body()); expect(r.statusCode, r.body).toBe(201); break;
    case 'selected': r = await p.mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 }); expect(r.statusCode, r.body).toBe(200); break;
    case 'buyerSigned': r = await p.mara.post(`${CASE}/contract/signatures`, signBody('Mara Vale')); expect(r.statusCode, r.body).toBe(201); break;
    case 'signed': r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart')); expect(r.statusCode, r.body).toBe(201); break;
    case 'discharged': r = await p.leon.post(`${CASE}/discharges`, dischargeBody()); expect(r.statusCode, r.body).toBe(201); break;
    case 'confirmed': r = await p.mara.post(`${CASE}/delivery/acceptance`, {}); expect(r.statusCode, r.body).toBe(201); break;
    case 'invoiced': r = await p.omar.post(`${CASE}/invoice`, invoiceBody()); expect(r.statusCode, r.body).toBe(201); break;
    case 'paid': r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-001', '17750000.00')); expect(r.statusCode, r.body).toBe(201); break;
    case 'closed': r = await p.iris.post(`${CASE}/close`, {}); expect(r.statusCode, r.body).toBe(200); break;
  }
  return r;
}

/** Runs every stage from the start (seeded "Offer under review") up to and including `to`. */
export async function advanceTo(p: People, to: Stage) {
  for (const s of STAGES) {
    await step(p, s);
    if (s === to) return;
  }
}

/** Runs the stages after `from` up to and including `to`. */
export async function advanceFromTo(p: People, from: Stage | null, to: Stage) {
  let on = from === null;
  for (const s of STAGES) {
    if (on) await step(p, s);
    if (s === from) on = true;
    if (s === to) return;
  }
}

/** A urlencoded page-form post (cookie + _csrf field, like a browser form without JavaScript). */
export async function formPost(app: FastifyInstance, c: Client, url: string, fields: Record<string, string>) {
  return app.inject({
    method: 'POST', url,
    headers: { cookie: `dgt_session=${c.cookie}`, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ _csrf: c.csrf!, ...fields }).toString(),
  });
}

/** A multipart page-form post with one PDF file field (pattern from m2-pages.test.ts). */
export async function multipartPost(app: FastifyInstance, c: Client, url: string, fields: Record<string, string>, file: { name: string; filename: string; data: Buffer }) {
  const boundary = '----dgtFictionalM3Boundary' + Math.random().toString(16).slice(2);
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries({ _csrf: c.csrf!, ...fields })) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: application/pdf\r\n\r\n`, 'utf8'));
  parts.push(file.data, Buffer.from('\r\n', 'utf8'), Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return app.inject({
    method: 'POST', url,
    headers: { cookie: `dgt_session=${c.cookie}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat(parts),
  });
}
