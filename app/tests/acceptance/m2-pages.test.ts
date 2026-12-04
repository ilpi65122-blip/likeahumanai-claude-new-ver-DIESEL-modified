// Milestone 2 acceptance tests: the HTML case page and the multipart page form.
// Rules: instruction.md "Design" (buyer: side-by-side comparison and "Request missing specification"; supplier: only its own
// offer), "Working means" (every rule enforced on every page); Diesel-Global-Trading-2027/CLAUDE.md "People and permissions"
// (Leon "Cannot see rival bids"), "Screens and menus" (comparison by specification, delivery basis, freight, validity, payment terms).
// Contract: app/docs/api-contract.md, "Milestone 2" > "Pages" ("Page forms post to the same paths without /api and redirect
// back to the case"; offer form is multipart), "Revision fields", "Conventions" (CSRF form field _csrf).
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { CASE_ID, Client, EMAILS, OFFER_IDS, signedIn, startTestApp, type TestApp } from '../helpers.js';

const NQ = OFFER_IDS.northQuay;
let t: TestApp;

function multipart(boundary: string, fields: Record<string, string>, file?: { name: string; filename: string; type: string; data: Buffer }) {
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`, 'utf8'));
  }
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.type}\r\n\r\n`, 'utf8'));
    parts.push(file.data);
    parts.push(Buffer.from('\r\n', 'utf8'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

beforeAll(async () => { t = await startTestApp({ today: '2026-12-10' }); });
afterAll(async () => { await t?.close(); });

describe('HTML case page (instruction.md "Design")', () => {
  it('for Mara the case page shows "Request missing specification" and the comparison of both offers', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const res = await mara.get(`/cases/${CASE_ID}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    const html = res.body;
    expect(html).toContain('Request missing specification');
    expect(html).toContain('North Quay');
    expect(html).toContain('Saltmarsh Energy');
    expect(html).toMatch(/\b710\b/);
    expect(html).toMatch(/\b724\b/);
    for (const label of [/specification/i, /delivery basis/i, /freight/i, /valid/i, /payment/i]) expect(html).toMatch(label);
  });

  it('for Ines (rival supplier) the case page does not contain "North Quay" or "710"', async () => {
    const ines = await signedIn(t.app, EMAILS.ines);
    const res = await ines.get(`/cases/${CASE_ID}`);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('North Quay');
    expect(res.body).not.toMatch(/\b710\b/);
    expect(res.body).not.toContain('Leon Hart');
    expect(res.body).not.toContain('Request missing specification');
  });

  it("Ines opening North Quay's offer page by direct link is refused (403)", async () => {
    const ines = await signedIn(t.app, EMAILS.ines);
    const res = await ines.get(`/cases/${CASE_ID}/offers/${NQ}`);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toMatch(/\b710\b/);
  });
});

describe('Multipart page form: Submit revised offer (contract "Pages", "Revision fields")', () => {
  it('Leon posts v2 through the multipart page form with _csrf and the sample PDF: redirect back to the case, v2 stored with its sheet', async () => {
    const mara = await signedIn(t.app, EMAILS.mara);
    const c = await mara.post(`/api/cases/${CASE_ID}/offers/${NQ}/correction`, { reason: 'Please attach the complete specification sheet (fictional).' });
    expect(c.statusCode, c.body).toBe(200);

    const leon = await signedIn(t.app, EMAILS.leon);
    const boundary = '----dgtFictionalBoundary7MA4YWxkTrZu0gW';
    const body = multipart(boundary, {
      _csrf: leon.csrf!,
      price: '710.00',
      currency: 'USD',
      delivery_basis: 'Delivered Rotterdam',
      freight: 'included',
      valid_until: '2027-01-31',
      payment_terms: 'Payment 30 days after delivery against invoice',
      specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
    }, { name: 'specification_file', filename: 'DGT-2027-027-specification-sheet-FICTIONAL.pdf', type: 'application/pdf', data: sampleSpecificationPdf() });

    // Raw inject: the session cookie and the _csrf form field only (no x-csrf-token header), like a browser form.
    const res = await t.app.inject({
      method: 'POST',
      url: `/cases/${CASE_ID}/offers/${NQ}/revisions`,
      headers: { cookie: `dgt_session=${leon.cookie}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect([302, 303], res.body).toContain(res.statusCode);
    expect(String(res.headers.location)).toContain(`/cases/${CASE_ID}`);

    const view = (await mara.get(`/api/cases/${CASE_ID}`)).json();
    expect(view.status).toBe('Revised offer under review');
    const nq = (view.offers as any[]).find((o) => o.id === NQ);
    expect(nq.revisions.map((r: any) => r.revision)).toEqual([1, 2]);
    const docId = nq.revisions[1].specificationDocumentId;
    expect(docId).toBeTruthy();
    const dl = await mara.get(`/api/cases/${CASE_ID}/documents/${docId}`);
    expect(dl.statusCode).toBe(200);
    expect(dl.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('the same multipart page form without _csrf is refused (403) and adds no revision', async () => {
    const leon = await signedIn(t.app, EMAILS.leon);
    const boundary = '----dgtFictionalBoundaryNoCsrf';
    const body = multipart(boundary, { price: '710.00', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31', payment_terms: 'Payment 30 days', specification: 'No token (fictional).' });
    const res = await t.app.inject({
      method: 'POST',
      url: `/cases/${CASE_ID}/offers/${NQ}/revisions`,
      headers: { cookie: `dgt_session=${leon.cookie}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect(res.statusCode).toBe(403);
    const mara = await signedIn(t.app, EMAILS.mara);
    const nq = ((await mara.get(`/api/cases/${CASE_ID}`)).json().offers as any[]).find((o) => o.id === NQ);
    expect(nq.revisions).toHaveLength(2);
  });

  it('signed out, the case page redirects to /signin (303)', async () => {
    const res = await new Client(t.app).get(`/cases/${CASE_ID}`);
    expect(res.statusCode).toBe(303);
    expect(String(res.headers.location)).toContain('/signin');
  });
});
