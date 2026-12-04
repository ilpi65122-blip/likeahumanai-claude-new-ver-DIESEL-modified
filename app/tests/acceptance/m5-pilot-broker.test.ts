// Milestone 5 acceptance tests: the first pilot cargo DGT-2027-P01 and DGT as broker.
// Rules: milestones/m5-pilot-broker/instruction.md and decision-log.md (Geo's answers of 4 December 2026 and Claude's
// working assumptions: Santos pays USD 2.00/t on the accepted quantity, DGT 25 %, Ronifica 75 %, earned when the cargo
// payment is confirmed, due 15 days later; fee agreement before the seller's countersignature).
// All people, amounts, dates and bank references are fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, Client, EMAILS, signedIn, startTestApp, type TestApp } from '../helpers.js';
import { sampleBankStatementPdf, sampleDischargePdf } from '../../platform/src/samplePdf.js';
import { PILOT_CASE_ID } from '../../platform/src/seedPilot.js';
import { formPost } from './_m3.js';

const P = `/api/cases/${PILOT_CASE_ID}`;
const B = `${P}/brokerage`;
const OFFER = 'off_p01_santos';
const PILOT = { who: 'who@mrwho.example', sig: 'signatory@santos.example', fin: 'finance@santos.example', ron: 'desk@ronifica.example' };
const b64 = (b: Buffer) => b.toString('base64');
const sign = (name: string) => ({ typed_name: name, confirm: true });
const receipt = (ref: string, amount: string, valueDate = '2027-05-10') => ({
  bank_reference: ref, value_date: valueDate, payer_name: 'Mr WHO', amount, currency: 'USD',
  statement_file: { filename: 'P01-bank-statement-FICTIONAL.pdf', content_base64: b64(sampleBankStatementPdf(amount, ref, valueDate)) },
});

let t: TestApp;
let who: Client, sig: Client, fin: Client, ron: Client, iris: Client, mara: Client, sofia: Client, leon: Client, eva: Client;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  [who, sig, fin, ron, iris, mara, sofia, leon, eva] = await Promise.all(
    [PILOT.who, PILOT.sig, PILOT.fin, PILOT.ron, EMAILS.iris, EMAILS.mara, EMAILS.sofia, EMAILS.leon, EMAILS.eva].map((e) => signedIn(t.app, e)));
}, 60_000);
afterAll(async () => { await t?.close(); });

describe('Pilot cargo DGT-2027-P01 is seeded from Geo’s answers', () => {
  it('has the buyer, seller, intermediary, route and Santos’s v1 with its specification sheet', async () => {
    const r = await who.get(P);
    expect(r.statusCode, r.body).toBe(200);
    const v = r.json();
    expect(v.status).toBe('Offer under review');
    expect(v.terms.destination).toBe('Buenos Aires');
    expect(Number(v.terms.quantity)).toBe(25000);
    expect(v.parties.map((p: any) => p.organization)).toEqual(expect.arrayContaining(['Mr WHO', 'Santos']));
    expect(v.introduction.broker).toContain('Ronifica');
    const offer = v.offers.find((o: any) => o.id === OFFER);
    expect(offer).toBeTruthy();
    expect(JSON.stringify(v)).toContain('CIF Buenos Aires');
  });

  it('keeps the demo case DGT-2027-027 without a mandate', async () => {
    expect((await mara.get(`/api/cases/${CASE_ID}/brokerage`)).statusCode).toBe(404);
    expect((await t.db.query(`SELECT count(*)::int AS n FROM brokerage_mandates WHERE case_id = $1`, [CASE_ID])).rows[0].n).toBe(0);
  });

  it('a new request still gets the next demo number, not a pilot number', async () => {
    const r = await mara.post('/api/rfqs', { product: 'Diesel, maximum sulfur 10 ppm (fictional).', quantity_t: '5000', destination: 'Antwerp',
      window_from: '2027-05-01', window_to: '2027-05-05', reply_deadline: '2027-01-20' });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().caseId).toBe('DGT-2027-028');
  });
});

describe('Who sees the brokerage record', () => {
  it('operator and the payer’s seller side see the whole mandate', async () => {
    for (const c of [iris, sig, fin]) {
      const r = await c.get(B);
      expect(r.statusCode, r.body).toBe(200);
      const b = r.json();
      expect(b.scope).toBe('all');
      expect(b.status).toBe('awaiting_signatures');
      expect(b.rate).toBe('2.00');
      expect(b.dueDays).toBe(15);
      expect(b.shares.map((s: any) => [s.organization, Number(s.sharePct)])).toEqual(expect.arrayContaining([['DGT', 25], ['Ronifica', 75]]));
      expect(b.example.total).toBe('50000.00');
    }
  });

  it('Ronifica sees only its own share', async () => {
    const r = await ron.get(B);
    expect(r.statusCode, r.body).toBe(200);
    const b = r.json();
    expect(b.scope).toBe('own_share');
    expect(b.shares).toHaveLength(1);
    expect(b.shares[0].organization).toBe('Ronifica');
    expect(b.example.total).toBeNull();
    expect(b.example.shares).toEqual([{ organization: 'Ronifica', amount: '37500.00' }]);
    expect(JSON.stringify(b)).not.toContain('12500');
  });

  it('the buyer, other companies, the demo broker and anonymous users are refused', async () => {
    expect((await who.get(B)).statusCode).toBe(403);
    expect((await mara.get(B)).statusCode).toBe(403);
    expect((await sofia.get(B)).statusCode).toBe(403);
    expect((await eva.get(B)).statusCode).toBe(403);
    expect((await new Client(t.app).get(B)).statusCode).toBe(401);
  });

  it('the buyer’s dossier line says a seller-paid mandate exists without the terms', async () => {
    // Before the award there is no dossier; the line is checked after selection below.
    const page = await who.get(`/cases/${PILOT_CASE_ID}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain('Open the brokerage record');
    const ronPage = await ron.get(`/cases/${PILOT_CASE_ID}`);
    expect(ronPage.body).toContain('Open the brokerage record');
  });
});

describe('Operator records a mandate (validation)', () => {
  it('only the operator, shares must add up to 100 and include DGT, once per case', async () => {
    const body = { payer_organization_id: 'org_northquay', rate: '1.50', currency: 'USD', due_days: '15',
      shares: [{ organization_id: 'org_dgt', share_pct: '40', label: 'Broker' }, { organization_id: 'org_tide', share_pct: '60', label: 'Intermediary' }] };
    expect((await leon.post(`/api/cases/${CASE_ID}/brokerage`, body)).statusCode).toBe(403);
    const bad = await iris.post(`/api/cases/${CASE_ID}/brokerage`, { ...body, shares: [{ organization_id: 'org_dgt', share_pct: '40' }] });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.fields.shares).toMatch(/100/);
    const noDgt = await iris.post(`/api/cases/${CASE_ID}/brokerage`, { ...body, shares: [{ organization_id: 'org_tide', share_pct: '100' }] });
    expect(noDgt.statusCode).toBe(422);
    expect((await iris.post(B, body)).statusCode).toBe(409);
  });
});

describe('Fee agreement and the sale contract', () => {
  it('only the named signatory of each party signs, once', async () => {
    expect((await who.post(`${B}/signatures`, sign('Mr WHO'))).statusCode).toBe(403);
    expect((await fin.post(`${B}/signatures`, sign('Santos Finance'))).statusCode).toBe(403);
    expect((await sig.post(`${B}/signatures`, sign('Someone Else'))).statusCode).toBe(422);
    const r = await sig.post(`${B}/signatures`, sign('Santos Signatory'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ mandateStatus: 'awaiting_signatures', signed: 1, of: 3, simulated: true });
    expect((await sig.post(`${B}/signatures`, sign('Santos Signatory'))).statusCode).toBe(409);
  });

  it('the seller cannot countersign the sale contract before every party signed the fee agreement', async () => {
    let r = await who.post(`${P}/award`, { offer_id: OFFER, revision: 1 });
    expect(r.statusCode, r.body).toBe(200);
    const d = (await who.get(`${P}/dossier`)).json().dossier;
    expect(d.mandate).toMatch(/mandate paid by Santos/);
    expect(d.mandate).not.toMatch(/2\.00/);
    r = await who.post(`${P}/contract/signatures`, sign('Mr WHO'));
    expect(r.statusCode, r.body).toBe(201);
    r = await sig.post(`${P}/contract/signatures`, sign('Santos Signatory'));
    expect(r.statusCode).toBe(409);
    expect(r.json().error.message).toMatch(/fee agreement.*DGT, Ronifica|fee agreement.*Ronifica/);
  });

  it('after Ronifica and DGT sign, the mandate is active and the seller countersigns', async () => {
    let r = await ron.post(`${B}/signatures`, sign('Ronifica Desk'));
    expect(r.statusCode, r.body).toBe(201);
    r = await iris.post(`${B}/signatures`, sign('Iris Chen'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().mandateStatus).toBe('active');
    r = await sig.post(`${P}/contract/signatures`, sign('Santos Signatory'));
    expect(r.statusCode, r.body).toBe(201);
    const ev = (await t.db.query(`SELECT count(*)::int AS n FROM outbox_events WHERE type = 'brokerage.agreement_signed' AND case_id = $1`, [PILOT_CASE_ID])).rows[0].n;
    expect(ev).toBe(2); // Santos and Ronifica (DGT is the sender)
  });
});

describe('Commission is earned when the cargo payment is confirmed', () => {
  it('a part payment accrues pro rata and creates no fee yet', async () => {
    let r = await sig.post(`${P}/discharges`, { vessel: 'MT Pilot One (fictional)', location: 'Buenos Aires', discharge_date: '2027-04-25', quantity_t: '25000',
      evidence_file: { filename: 'P01-discharge-FICTIONAL.pdf', content_base64: b64(sampleDischargePdf('25,000')) } });
    expect(r.statusCode, r.body).toBe(201);
    r = await who.post(`${P}/delivery/acceptance`, {});
    expect(r.statusCode, r.body).toBe(201);
    r = await fin.post(`${P}/invoice`, { issue_date: '2027-04-25', due_date: '2027-05-25' });
    expect(r.statusCode, r.body).toBe(201);
    r = await fin.post(`${P}/receipts`, receipt('SANTOS-BANK-001', '9312500.00', '2027-05-05'));
    expect(r.statusCode, r.body).toBe(201);
    const b = (await iris.get(B)).json();
    expect(b.fees).toHaveLength(0);
    expect(b.accrual.paidPct).toBe('50.0');
    expect(b.accrual.shares).toEqual(expect.arrayContaining([{ organization: 'DGT', amount: '6250.00' }, { organization: 'Ronifica', amount: '18750.00' }]));
  });

  it('the full payment creates DGT’s fee invoice and Ronifica’s statement, due 15 days after the value date', async () => {
    const r = await fin.post(`${P}/receipts`, receipt('SANTOS-BANK-002', '9312500.00', '2027-05-10'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().caseStatus).toBe('Payment confirmed');
    const b = (await sig.get(B)).json();
    expect(b.status).toBe('earned');
    const dgt = b.fees.find((f: any) => f.kind === 'dgt_invoice');
    const comm = b.fees.find((f: any) => f.kind === 'commission_statement');
    expect(dgt).toMatchObject({ number: `DGT-FEE-${PILOT_CASE_ID}`, payee: 'DGT', payer: 'Santos', amount: '12500.00', earnedOn: '2027-05-10', dueOn: '2027-05-25', status: 'open' });
    expect(comm).toMatchObject({ payee: 'Ronifica', amount: '37500.00', dueOn: '2027-05-25' });
    const ronView = (await ron.get(B)).json();
    expect(ronView.fees).toHaveLength(1);
    expect(ronView.fees[0].payee).toBe('Ronifica');
    const msg = (await t.db.query(`SELECT recipient_email, subject FROM outbox_events WHERE type = 'brokerage.commission_earned' AND case_id = $1`, [PILOT_CASE_ID])).rows;
    expect(msg).toEqual([{ recipient_email: PILOT.fin, subject: `${PILOT_CASE_ID}: broker commission due 2027-05-25` }]);
  });

  it('the cargo invoice is unchanged: the commission is a separate record', async () => {
    const d = (await who.get(`${P}/dossier`)).json().dossier;
    expect(d.invoice.amount).toBe('18625000.00');
    expect(d.balance).toBe('0.00');
  });

  it('closure does not wait for the commission', async () => {
    const r = await iris.post(`${P}/close`, {});
    expect(r.statusCode, r.body).toBe(200);
  });
});

describe('Fee payments', () => {
  it('only the payee confirms its own fee, in full, once', async () => {
    const b = (await iris.get(B)).json();
    const dgt = b.fees.find((f: any) => f.kind === 'dgt_invoice');
    const comm = b.fees.find((f: any) => f.kind === 'commission_statement');
    const pay = (ref: string, amount: string) => ({ bank_reference: ref, value_date: '2027-05-20', amount });
    expect((await fin.post(`${B}/fees/${dgt.id}/payment`, pay('DGT-RCV-1', '12500.00'))).statusCode).toBe(403);
    expect((await ron.post(`${B}/fees/${dgt.id}/payment`, pay('DGT-RCV-1', '12500.00'))).statusCode).toBe(403);
    const short = await iris.post(`${B}/fees/${dgt.id}/payment`, pay('DGT-RCV-1', '10000.00'));
    expect(short.statusCode).toBe(422);
    let r = await iris.post(`${B}/fees/${dgt.id}/payment`, pay('DGT-RCV-1', '12500.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect((await iris.post(`${B}/fees/${dgt.id}/payment`, pay('DGT-RCV-2', '12500.00'))).statusCode).toBe(409);
    r = await ron.post(`${B}/fees/${comm.id}/payment`, pay('RON-RCV-1', '37500.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().mandateStatus).toBe('settled');
  });
});

describe('Pages', () => {
  it('the brokerage page renders for Ronifica (own share) and is refused for the buyer', async () => {
    const page = await ron.get(`/cases/${PILOT_CASE_ID}/brokerage`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Commission statement');
    expect(page.body).not.toContain('DGT fee invoice');
    expect((await who.get(`/cases/${PILOT_CASE_ID}/brokerage`)).statusCode).toBe(403);
  });

  it('the fee agreement form signs through a plain form post', async () => {
    // A fresh app, so the agreement is unsigned.
    const t2 = await startTestApp({ today: '2026-12-10' });
    try {
      const s2 = await signedIn(t2.app, PILOT.sig);
      const bad = await formPost(t2.app, s2, `/cases/${PILOT_CASE_ID}/brokerage/signatures`, { typed_name: 'Wrong Name' });
      expect(bad.statusCode).toBe(422);
      expect(bad.body).toContain('Type your full name exactly');
      const ok = await formPost(t2.app, s2, `/cases/${PILOT_CASE_ID}/brokerage/signatures`, { typed_name: 'Santos Signatory', confirm: 'yes' });
      expect(ok.statusCode).toBe(303);
      expect(ok.headers.location).toContain('notice=fee_signed');
      const after = await s2.get(`/cases/${PILOT_CASE_ID}/brokerage`);
      expect(after.body).toContain('Santos Signatory');
      expect(after.body).toContain('Simulated signature on the fee agreement');
    } finally { await t2.close(); }
  });
});
