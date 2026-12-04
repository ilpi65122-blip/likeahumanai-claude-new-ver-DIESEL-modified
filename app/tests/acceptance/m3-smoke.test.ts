import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestApp, signedIn, EMAILS, CASE_ID, OFFER_IDS, type TestApp } from '../helpers.js';
import { sampleSpecificationPdf, sampleDischargePdf, sampleBankStatementPdf } from '../../platform/src/samplePdf.js';

const b64 = (b: Buffer) => b.toString('base64');
let t: TestApp;
beforeAll(async () => { t = await startTestApp({ today: '2026-12-10' }); });
afterAll(async () => { await t.close(); });

describe('smoke', () => {
  it('runs the nine steps', async () => {
    const mara = await signedIn(t.app, EMAILS.mara), leon = await signedIn(t.app, EMAILS.leon), omar = await signedIn(t.app, EMAILS.omar), iris = await signedIn(t.app, EMAILS.iris), ines = await signedIn(t.app, EMAILS.ines);
    let r = await mara.post(`/api/cases/${CASE_ID}/offers/${OFFER_IDS.northQuay}/correction`, { reason: 'Please attach the full specification sheet.' }); expect(r.statusCode).toBe(200);
    r = await leon.post(`/api/cases/${CASE_ID}/offers/${OFFER_IDS.northQuay}/revisions`, { price: '710', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31', payment_terms: 'Payment 30 days after delivery against invoice', specification: 'Diesel 10 ppm, sheet attached', specification_file: { filename: 's.pdf', content_base64: b64(sampleSpecificationPdf()) } }); expect(r.statusCode, r.body).toBe(201);
    r = await mara.post(`/api/cases/${CASE_ID}/award`, { offer_id: OFFER_IDS.northQuay, revision: 2 }); expect(r.statusCode, r.body).toBe(200);
    let v = (await mara.get(`/api/cases/${CASE_ID}`)).json(); expect(v.nextAction.button).toBe('Record buyer signature'); expect(v.dossier.contract.current.total).toBe('17750000.00');
    r = await mara.post(`/api/cases/${CASE_ID}/contract/signatures`, { typed_name: 'Mara Vale', confirm: true }); expect(r.statusCode, r.body).toBe(201);
    r = await leon.post(`/api/cases/${CASE_ID}/contract/signatures`, { typed_name: 'Leon Hart', confirm: true }); expect(r.statusCode, r.body).toBe(201);
    r = await leon.post(`/api/cases/${CASE_ID}/discharges`, { vessel: 'MT Quay Spirit', discharge_date: '2027-03-12', quantity_t: '25000', evidence_file: { filename: 'd.pdf', content_base64: b64(sampleDischargePdf()) } }); expect(r.statusCode, r.body).toBe(201);
    r = await mara.post(`/api/cases/${CASE_ID}/delivery/acceptance`, {}); expect(r.statusCode, r.body).toBe(201);
    r = await omar.post(`/api/cases/${CASE_ID}/invoice`, { issue_date: '2027-03-12', due_date: '2027-04-11' }); expect(r.statusCode, r.body).toBe(201); expect(r.json().amount).toBe('17750000.00');
    r = await omar.post(`/api/cases/${CASE_ID}/receipts`, { bank_reference: 'NQ-BANK-2027-0409-002', value_date: '2027-04-09', payer_name: 'Delta Fuels', amount: '10000000', currency: 'USD', statement_file: { filename: 'b.pdf', content_base64: b64(sampleBankStatementPdf()) } }); expect(r.statusCode, r.body).toBe(201); expect(r.json().balance).toBe('7750000.00');
    r = await iris.post(`/api/cases/${CASE_ID}/close`, {}); expect(r.statusCode).toBe(409);
    r = await omar.post(`/api/cases/${CASE_ID}/receipts`, { bank_reference: 'NQ-BANK-2027-0409-002', value_date: '2027-04-09', payer_name: 'Delta Fuels', amount: '7750000', currency: 'USD', statement_file: { filename: 'b.pdf', content_base64: b64(sampleBankStatementPdf()) } }); expect(r.statusCode).toBe(409); expect(r.json().error.code).toBe('duplicate_receipt');
    r = await omar.post(`/api/cases/${CASE_ID}/receipts`, { bank_reference: 'NQ-BANK-2027-0416-003', value_date: '2027-04-16', payer_name: 'Delta Fuels', amount: '7,750,000.00', currency: 'USD', statement_file: { filename: 'b.pdf', content_base64: b64(sampleBankStatementPdf()) } }); expect(r.statusCode, r.body).toBe(201); expect(r.json().caseStatus).toBe('Payment confirmed');
    r = await iris.post(`/api/cases/${CASE_ID}/close`, {}); expect(r.statusCode, r.body).toBe(200);
    v = (await mara.get(`/api/cases/${CASE_ID}`)).json(); expect(v.status).toBe('Closed');
    const iv = (await ines.get(`/api/cases/${CASE_ID}`)).json(); expect(iv.dossier).toBeNull(); expect(JSON.stringify(iv)).not.toContain('17750000');
    expect((await ines.get(`/api/cases/${CASE_ID}/dossier`)).statusCode).toBe(403);
    const page = await mara.get(`/cases/${CASE_ID}`); expect(page.statusCode).toBe(200); expect(page.body).toContain('Case closed');
    const ipage = await iris.get(`/cases/${CASE_ID}`); expect(ipage.statusCode).toBe(200);
    const desk = await omar.get(`/desk`); expect(desk.statusCode).toBe(200);
    const csv = await mara.get(`/api/cases/${CASE_ID}/export.csv`); expect(csv.body).toContain('INV-DGT-2027-027-01');
  });
});
