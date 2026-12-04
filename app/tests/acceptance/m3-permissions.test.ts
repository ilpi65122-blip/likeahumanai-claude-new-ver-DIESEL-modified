// Milestone 3 acceptance tests: every rule is enforced on the server, for each refused actor separately.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" (Mara signs and confirms receipt, Leon signs for the
// seller, Omar issues the invoice and reconciles payment, Iris handles exceptions and closes, Eva sees only the introduction;
// "Require active membership, case access and action permission on every API request"); instruction.md "Working means"
// ("only the buyer signs for the buyer and accepts delivery; only the supplier signs for the seller and records discharge; only
// seller finance issues the invoice and records receipts; only the operator resolves exceptions and closes"), "Who sees what".
// Contract: app/docs/api-contract.md, "Conventions" (401/403), "Milestone 3" > "Who may do what", "Routes".
// Each refused request must also change nothing (case version unchanged). All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { CASE, advanceFromTo, dischargeBody, invoiceBody, people, receiptBody, signBody, view, type People } from './_m3.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
});
afterAll(async () => { await t?.close(); });

type Who = keyof People;
const LABEL: Record<Who, string> = {
  mara: 'Mara (buyer)', leon: 'Leon (winning supplier)', omar: 'Omar (seller finance)', iris: 'Iris (operator)',
  ines: 'Ines (rival supplier, Saltmarsh)', eva: 'Eva (broker)', tom: 'Tom (revoked member)', sofia: 'Sofia (unrelated company)', anon: 'signed out',
};

function refused(action: string, who: Who, path: string, body: () => unknown, status: number) {
  it(`${action}: ${LABEL[who]} -> ${status}, nothing changes`, async () => {
    const before = await view(p.mara);
    const r = await p[who].post(`${CASE}${path}`, body());
    expect(r.statusCode, r.body).toBe(status);
    const after = await view(p.mara);
    expect(after.version).toBe(before.version);
    expect(after.status).toBe(before.status);
  });
}
const outsiders: Who[] = ['ines', 'eva', 'tom', 'sofia'];

describe('At "Offer selected": only Mara signs for the buyer, only Mara replaces the draft', () => {
  beforeAll(async () => { await advanceFromTo(p, null, 'selected'); });

  for (const who of ['omar', 'iris', ...outsiders] as Who[]) refused('Buyer signature', who, '/contract/signatures', () => signBody(who === 'omar' ? 'Omar Reed' : who === 'iris' ? 'Iris Chen' : 'Mara Vale'), 403);
  refused('Buyer signature', 'anon', '/contract/signatures', () => signBody('Mara Vale'), 401);
  for (const who of ['leon', 'omar', 'iris', ...outsiders] as Who[]) refused('Replace the draft contract', who, '/contract/versions', () => ({ reason: 'Not allowed to replace the draft (fictional).', additional_clauses: 'Fictional clause.' }), 403);
  refused('Replace the draft contract', 'anon', '/contract/versions', () => ({ reason: 'Not allowed to replace the draft (fictional).' }), 401);

  for (const who of ['mara', 'leon', 'omar', 'iris'] as Who[]) {
    it(`Dossier read: ${LABEL[who]} -> 200`, async () => {
      const r = await p[who].get(`${CASE}/dossier`);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().dossier).toBeTruthy();
    });
  }
  for (const who of outsiders) {
    it(`Dossier read: ${LABEL[who]} -> 403`, async () => {
      const r = await p[who].get(`${CASE}/dossier`);
      expect(r.statusCode).toBe(403);
      expect(r.body).not.toContain('17750000');
    });
  }
  it('Dossier read: signed out -> 401', async () => {
    expect((await p.anon.get(`${CASE}/dossier`)).statusCode).toBe(401);
  });
});

describe('At "Buyer signature recorded": only Leon (winning supplier) signs for the seller', () => {
  beforeAll(async () => { await advanceFromTo(p, 'selected', 'buyerSigned'); });

  refused('Seller signature', 'omar', '/contract/signatures', () => signBody('Omar Reed'), 403);
  refused('Seller signature', 'iris', '/contract/signatures', () => signBody('Iris Chen'), 403);
  refused('Seller signature', 'ines', '/contract/signatures', () => signBody('Ines Duarte'), 403);
  refused('Seller signature', 'eva', '/contract/signatures', () => signBody('Eva Noor'), 403);
  refused('Seller signature', 'tom', '/contract/signatures', () => signBody('Tom Ash'), 403);
  refused('Seller signature', 'sofia', '/contract/signatures', () => signBody('Sofia Park'), 403);
  refused('Seller signature', 'anon', '/contract/signatures', () => signBody('Leon Hart'), 401);
});

describe('At "Contract signed": only Leon records discharge; only Mara accepts or reports a discrepancy', () => {
  beforeAll(async () => { await advanceFromTo(p, 'buyerSigned', 'signed'); });

  for (const who of ['mara', 'omar', 'iris', ...outsiders] as Who[]) refused('Record discharge', who, '/discharges', () => dischargeBody('25000'), 403);
  refused('Record discharge', 'anon', '/discharges', () => dischargeBody('25000'), 401);

  describe('after Leon records 25,000 t', () => {
    beforeAll(async () => { await advanceFromTo(p, 'signed', 'discharged'); });
    for (const who of ['leon', 'omar', 'iris', ...outsiders] as Who[]) refused('Accept delivery', who, '/delivery/acceptance', () => ({}), 403);
    refused('Accept delivery', 'anon', '/delivery/acceptance', () => ({}), 401);
    for (const who of ['leon', 'omar', 'iris', ...outsiders] as Who[]) refused('Report a discrepancy', who, '/delivery/discrepancy', () => ({ reason: 'Quantity does not match the evidence (fictional).' }), 403);
    refused('Report a discrepancy', 'anon', '/delivery/discrepancy', () => ({ reason: 'Quantity does not match the evidence (fictional).' }), 401);
  });
});

describe('At "Delivery confirmed": only Omar (winning seller finance) issues the invoice', () => {
  beforeAll(async () => { await advanceFromTo(p, 'discharged', 'confirmed'); });
  for (const who of ['leon', 'mara', 'iris', ...outsiders] as Who[]) refused('Issue cargo invoice', who, '/invoice', () => invoiceBody(), 403);
  refused('Issue cargo invoice', 'anon', '/invoice', () => invoiceBody(), 401);
});

describe('At "Invoice issued": only Omar records receipts; only Iris closes', () => {
  beforeAll(async () => { await advanceFromTo(p, 'confirmed', 'invoiced'); });
  for (const who of ['mara', 'leon', 'iris', ...outsiders] as Who[]) refused('Record receipt', who, '/receipts', () => receiptBody('NQ-BANK-2027-0409-777', '17750000.00'), 403);
  refused('Record receipt', 'anon', '/receipts', () => receiptBody('NQ-BANK-2027-0409-777', '17750000.00'), 401);
  it('the refused receipts stored nothing: no receipt, balance still USD 17,750,000', async () => {
    const d = (await view(p.mara)).dossier;
    expect(d.receipts).toHaveLength(0);
    expect(d.balance).toBe('17750000.00');
  });
});

describe('At "Payment confirmed": only Iris (operator) closes', () => {
  beforeAll(async () => {
    const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-777', '17750000.00'));
    expect(r.statusCode, r.body).toBe(201);
    expect((await view(p.mara)).status).toBe('Payment confirmed');
  });
  for (const who of ['mara', 'leon', 'omar', ...outsiders] as Who[]) refused('Close cargo case', who, '/close', () => ({}), 403);
  refused('Close cargo case', 'anon', '/close', () => ({}), 401);
  it('Iris closes -> 200 "Closed"', async () => {
    const r = await p.iris.post(`${CASE}/close`, {});
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().caseStatus).toBe('Closed');
  });
});

describe('A write without the CSRF token is refused (contract "Conventions")', () => {
  it('Mara accepting delivery with a wrong x-csrf-token -> 403', async () => {
    const r = await p.mara.post(`${CASE}/delivery/acceptance`, {}, { 'x-csrf-token': 'wrong-token' });
    expect(r.statusCode).toBe(403);
  });
});
