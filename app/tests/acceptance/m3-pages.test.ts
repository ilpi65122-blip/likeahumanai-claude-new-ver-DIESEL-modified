// Milestone 3 acceptance tests: the cargo dossier page and its forms (no JavaScript).
// Rules: instruction.md "Design" (status, responsible person and next action prominent; one clear button with the prototype's
// wording: "Record buyer signature", "Record seller signature", "Record discharge", "Confirm 25,000 t received", "Issue cargo
// invoice", "Confirm matched payment", "Close cargo case"), "Working means" (every rule on every page), "Not allowed yet"
// (signatures labelled simulated); Diesel-Global-Trading-2027/CLAUDE.md "Screens and menus" (Cargo dossier).
// Contract: app/docs/api-contract.md, "Milestone 3" > "Pages" ("Page forms post to the same paths without /api and redirect back";
// discharge and receipt forms are multipart), "Conventions" (CSRF form field _csrf).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleBankStatementPdf, sampleDischargePdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, startTestApp, type TestApp } from '../helpers.js';
import { CASE, PAGE, advanceTo, formPost, multipartPost, people, view, type People } from './_m3.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'selected');
});
afterAll(async () => { await t?.close(); });

const ROLES = ['mara', 'leon', 'omar', 'iris', 'ines'] as const;

function pagesRender(stage: string) {
  for (const who of ROLES) {
    it(`at "${stage}" the case page renders for ${who} (200, HTML, case id shown)`, async () => {
      const r = await p[who].get(PAGE);
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-type']).toMatch(/text\/html/);
      expect(r.body).toContain(CASE_ID);
      if (who === 'ines') expect(r.body).not.toContain('INV-DGT-2027-027-01');
    });
  }
  it(`at "${stage}" the broker page renders the introduction only (200)`, async () => {
    const r = await p.eva.get(PAGE);
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain('INV-DGT-2027-027-01');
  });
}

/** The value a browser would send for the confirmation checkbox, read from the rendered form ("on" without a value). */
function checkboxValue(html: string): string {
  const tag = /<input[^>]*name="confirm"[^>]*>/i.exec(html)?.[0] ?? '';
  return /value="([^"]*)"/i.exec(tag)?.[1] ?? 'on';
}
function expectRedirectToCase(r: { statusCode: number; headers: any; body: string }) {
  expect(r.statusCode, r.body.slice(0, 300)).toBe(303);
  expect(String(r.headers.location)).toContain(`/cases/${CASE_ID}`);
}
const words = (s: string) => s.replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter((w) => w.length > 3);

describe('Offer selected: buyer signature form', () => {
  pagesRender('Offer selected');

  it('Mara\'s page shows "Record buyer signature" and the simulated-signature label', async () => {
    const r = await p.mara.get(PAGE);
    expect(r.body).toContain('Record buyer signature');
    expect(r.body).toMatch(/Simulated signature, not legally binding/i);
  });

  it('a validation error (wrong typed name) re-shows the page with the message, nothing saved', async () => {
    const api = await p.mara.post(`${CASE}/contract/signatures`, { typed_name: 'Not Mara', confirm: true });
    expect(api.statusCode).toBe(422);
    const message: string = api.json().error.message;
    const page = await p.mara.get(PAGE);
    const r = await formPost(t.app, p.mara, `${PAGE}/contract/signatures`, { typed_name: 'Not Mara', confirm: checkboxValue(page.body) });
    expect([200, 400, 409, 422]).toContain(r.statusCode);
    expect(r.headers['content-type']).toMatch(/text\/html/);
    for (const w of words(message).slice(0, 4)) expect(r.body).toContain(w);
    expect((await view(p.mara)).status).toBe('Offer selected');
  });

  it('Mara signs through the page form -> 303 back to the case; "Buyer signature recorded"', async () => {
    const page = await p.mara.get(PAGE);
    const r = await formPost(t.app, p.mara, `${PAGE}/contract/signatures`, { typed_name: 'Mara Vale', confirm: checkboxValue(page.body) });
    expectRedirectToCase(r);
    expect((await view(p.mara)).status).toBe('Buyer signature recorded');
  });

  it('a page form without _csrf is refused (403)', async () => {
    const r = await t.app.inject({
      method: 'POST', url: `${PAGE}/contract/signatures`,
      headers: { cookie: `dgt_session=${p.leon.cookie}`, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'typed_name=Leon+Hart&confirm=on',
    });
    expect(r.statusCode).toBe(403);
    expect((await view(p.mara)).status).toBe('Buyer signature recorded');
  });

  it('Leon\'s page shows "Record seller signature"; he signs through the form -> 303, "Contract signed"', async () => {
    const page = await p.leon.get(PAGE);
    expect(page.body).toContain('Record seller signature');
    const r = await formPost(t.app, p.leon, `${PAGE}/contract/signatures`, { typed_name: 'Leon Hart', confirm: checkboxValue(page.body) });
    expectRedirectToCase(r);
    expect((await view(p.mara)).status).toBe('Contract signed');
  });

  it('Omar posting the signature page form is refused (403)', async () => {
    const r = await formPost(t.app, p.omar, `${PAGE}/contract/signatures`, { typed_name: 'Omar Reed', confirm: 'on' });
    expect(r.statusCode).toBe(403);
  });
});

describe('Contract signed: discharge (multipart) and acceptance forms', () => {
  pagesRender('Contract signed');

  it('Leon\'s page shows "Record discharge"; multipart form with the discharge PDF -> 303, discharge stored', async () => {
    expect((await p.leon.get(PAGE)).body).toContain('Record discharge');
    const r = await multipartPost(t.app, p.leon, `${PAGE}/discharges`,
      { vessel: 'MT Quay Spirit', location: 'Rotterdam', discharge_date: '2027-03-12', quantity_t: '25000' },
      { name: 'evidence_file', filename: 'DGT-2027-027-discharge-record-FICTIONAL.pdf', data: sampleDischargePdf() });
    expectRedirectToCase(r);
    expect((await view(p.mara)).dossier.delivery.discharges).toHaveLength(1);
  });

  it('Mara\'s page shows "Confirm 25,000 t received"; she confirms through the form -> 303, "Delivery confirmed"', async () => {
    expect((await p.mara.get(PAGE)).body).toContain('Confirm 25,000 t received');
    const r = await formPost(t.app, p.mara, `${PAGE}/delivery/acceptance`, {});
    expectRedirectToCase(r);
    expect((await view(p.mara)).status).toBe('Delivery confirmed');
  });
});

describe('Delivery confirmed and Invoice issued: invoice and receipt forms', () => {
  it('Omar\'s page shows "Issue cargo invoice"; a due date before the issue date re-shows the page, nothing saved', async () => {
    expect((await p.omar.get(PAGE)).body).toContain('Issue cargo invoice');
    const r = await formPost(t.app, p.omar, `${PAGE}/invoice`, { issue_date: '2027-03-12', due_date: '2027-03-01' });
    expect(r.statusCode).not.toBe(303);
    expect(r.headers['content-type']).toMatch(/text\/html/);
    expect((await view(p.mara)).status).toBe('Delivery confirmed');
  });

  it('Omar issues the invoice through the form -> 303, "Invoice issued", USD 17,750,000', async () => {
    const r = await formPost(t.app, p.omar, `${PAGE}/invoice`, { issue_date: '2027-03-12', due_date: '2027-04-11' });
    expectRedirectToCase(r);
    const d = (await view(p.mara)).dossier;
    expect(d.invoice.amount).toBe('17750000.00');
  });

  pagesRender('Invoice issued');

  it('Mara\'s page shows the invoice number and the balance with currency', async () => {
    const r = await p.mara.get(PAGE);
    expect(r.body).toContain('INV-DGT-2027-027-01');
    expect(r.body).toMatch(/USD\s?17,750,000/);
  });

  it('Omar\'s page shows "Confirm matched payment"; multipart receipt form with the bank statement PDF -> 303, "Payment confirmed"', async () => {
    expect((await p.omar.get(PAGE)).body).toContain('Confirm matched payment');
    const r = await multipartPost(t.app, p.omar, `${PAGE}/receipts`,
      { bank_reference: 'NQ-BANK-2027-0409-001', value_date: '2027-04-09', payer_name: 'Delta Fuels', amount: '17,750,000.00', currency: 'USD' },
      { name: 'statement_file', filename: 'DGT-2027-027-bank-statement-full-FICTIONAL.pdf', data: sampleBankStatementPdf() });
    expectRedirectToCase(r);
    expect((await view(p.mara)).status).toBe('Payment confirmed');
  });
});

describe('Payment confirmed and Closed: close form', () => {
  it('Iris\'s page shows "Close cargo case"; she closes through the form -> 303, "Closed"', async () => {
    expect((await p.iris.get(PAGE)).body).toContain('Close cargo case');
    const r = await formPost(t.app, p.iris, `${PAGE}/close`, {});
    expectRedirectToCase(r);
    expect((await view(p.mara)).status).toBe('Closed');
  });

  pagesRender('Closed');

  it('after closing, a page form write is refused and the status stays "Closed"', async () => {
    const r = await formPost(t.app, p.mara, `${PAGE}/delivery/acceptance`, {});
    expect(r.statusCode).toBe(409);
    expect((await view(p.mara)).status).toBe('Closed');
  });

  it('Tom (revoked) and Sofia (unrelated) get 403 on the case page; signed out is redirected to /signin', async () => {
    expect((await p.tom.get(PAGE)).statusCode).toBe(403);
    expect((await p.sofia.get(PAGE)).statusCode).toBe(403);
    const r = await p.anon.get(PAGE);
    expect(r.statusCode).toBe(303);
    expect(String(r.headers.location)).toContain('/signin');
  });
});
