// Milestone 3 acceptance tests: rival privacy and outsiders on the settlement dossier.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "People and permissions" (Leon "Cannot see rival bids"; Eva "Sees only the
// introduction and acknowledgement"; "Require active membership, case access and action permission on every API request, export
// and document download"), "MVP build order" ("Before pilot access, test direct links, exports, revoked permissions and
// cross-company reads"); instruction.md "Rules decided for this milestone" ("Who sees what": Ines sees only "Not selected", never
// the contract, delivery, invoice, receipts, exceptions or balance; holds for pages, API, export and every document download).
// Contract: app/docs/api-contract.md, "Milestone 3" > "Who may do what" (dossier null, 403 on /dossier and documents, no milestone
// 3 history entries), "`dossier` in GET /cases/:id" (GET /cases fields), "Partner: company and cases".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, startTestApp, type TestApp } from '../helpers.js';
import { CASE, PAGE, advanceFromTo, advanceTo, people, receiptBody, view, type People } from './_m3.js';

let t: TestApp;
let p: People;
let awardVersion = 0;
const docs: Record<string, string> = {};
const SECRETS = ['INV-DGT-2027-027-01', '17750000', '17,750,000', '7750000', '7,750,000', 'NQ-BANK-2027', 'MT Quay Spirit', 'Leon Hart', 'North Quay'];

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'selected');
  awardVersion = (await view(p.mara)).version;
  await advanceFromTo(p, 'selected', 'invoiced');
  const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-002', '10000000.00')); // part payment: shortfall open
  expect(r.statusCode, r.body).toBe(201);
  const list = (await view(p.mara)).documents as any[];
  const find = (re: RegExp) => list.find((d) => re.test(d.title))?.id as string;
  docs.contract = find(/contract/i);
  docs.discharge = find(/discharge/i);
  docs.invoice = find(/invoice/i);
  docs.receipt = find(/receipt|bank/i);
});
afterAll(async () => { await t?.close(); });

describe('Ines (rival supplier, Saltmarsh, not selected) sees only "Not selected"', () => {
  it('the four dossier documents exist and Mara can download each', async () => {
    for (const [k, id] of Object.entries(docs)) {
      expect(id, k).toBeTruthy();
      expect((await p.mara.get(`${CASE}/documents/${id}`)).statusCode, k).toBe(200);
    }
  });

  it('GET /cases/:id: status "Not selected", dossier null, no contract, invoice, balance or receipt values', async () => {
    const r = await p.ines.get(CASE);
    expect(r.statusCode).toBe(200);
    const v = r.json();
    expect(v.status).toBe('Not selected');
    expect(v.dossier).toBeNull();
    for (const s of SECRETS) expect(r.body, s).not.toContain(s);
  });

  it('GET /cases/:id/dossier -> 403', async () => {
    const r = await p.ines.get(`${CASE}/dossier`);
    expect(r.statusCode).toBe(403);
    expect(r.body).not.toContain('17750000');
  });

  for (const kind of ['contract', 'discharge', 'invoice', 'receipt']) {
    it(`direct link to the ${kind} document (API) -> 403`, async () => {
      const r = await p.ines.get(`${CASE}/documents/${docs[kind]}`);
      expect(r.statusCode).toBe(403);
      expect(r.body).not.toContain('%PDF-');
    });
    it(`direct link to the ${kind} document (page path) -> 403`, async () => {
      const r = await p.ines.get(`${PAGE}/documents/${docs[kind]}`);
      expect(r.statusCode).toBe(403);
    });
  }

  it('her documents list names none of the dossier documents', async () => {
    const ids = ((await view(p.ines)).documents as any[]).map((d) => d.id);
    for (const id of Object.values(docs)) expect(ids).not.toContain(id);
  });

  it('her history has no milestone 3 entries (nothing after the award version)', async () => {
    const h = (await view(p.ines)).history as any[];
    expect(h.length).toBeGreaterThan(0);
    expect(h.filter((e) => Number(e.case_version) > awardVersion)).toEqual([]);
    expect(JSON.stringify(h)).not.toMatch(/signature|discharge|invoice|receipt|shortfall/i);
  });

  it('her CSV export has no contract, signature, invoice, receipt, balance or exception rows', async () => {
    const r = await p.ines.get(`${CASE}/export.csv`);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('Not selected');
    for (const s of SECRETS) expect(r.body, s).not.toContain(s);
    expect(r.body).not.toMatch(/^(Signature|Invoice|Receipt|Open balance|Exception),/m);
  });

  it('GET /cases: no balance, no open exceptions, no action for her', async () => {
    const c = ((await p.ines.get('/api/cases')).json().cases as any[]).find((x) => x.id === CASE_ID);
    expect(c.status).toBe('Not selected');
    expect(c.balance ?? null).toBeNull();
    expect(c.openExceptions ?? []).toEqual([]);
    expect(c.actionForMe).toBeFalsy();
  });

  it('the case page shows none of the invoice, balance or receipt values', async () => {
    const r = await p.ines.get(PAGE);
    expect(r.statusCode).toBe(200);
    for (const s of SECRETS) expect(r.body, s).not.toContain(s);
  });
});

describe('Eva (broker) still sees only the introduction', () => {
  it('GET /cases/:id -> introduction scope, no dossier or amounts', async () => {
    const r = await p.eva.get(CASE);
    expect(r.statusCode).toBe(200);
    expect(r.json().scope).toBe('introduction');
    expect(r.json().dossier ?? null).toBeNull();
    for (const s of ['INV-DGT-2027-027-01', '17750000', '7750000', 'NQ-BANK-2027']) expect(r.body).not.toContain(s);
  });
  it('GET /cases/:id/dossier -> 403', async () => { expect((await p.eva.get(`${CASE}/dossier`)).statusCode).toBe(403); });
  it('export -> 403', async () => { expect((await p.eva.get(`${CASE}/export.csv`)).statusCode).toBe(403); });
  it('invoice document by direct link -> 403', async () => { expect((await p.eva.get(`${CASE}/documents/${docs.invoice}`)).statusCode).toBe(403); });
  it('receipt document by direct link -> 403', async () => { expect((await p.eva.get(`${CASE}/documents/${docs.receipt}`)).statusCode).toBe(403); });
});

describe('Tom (revoked) and Sofia (unrelated) see nothing', () => {
  for (const who of ['tom', 'sofia'] as const) {
    it(`${who}: GET /cases/:id -> 403`, async () => { expect((await p[who].get(CASE)).statusCode).toBe(403); });
    it(`${who}: GET /cases/:id/dossier -> 403`, async () => { expect((await p[who].get(`${CASE}/dossier`)).statusCode).toBe(403); });
    it(`${who}: export -> 403`, async () => { expect((await p[who].get(`${CASE}/export.csv`)).statusCode).toBe(403); });
    for (const kind of ['contract', 'discharge', 'invoice', 'receipt']) {
      it(`${who}: ${kind} document by direct link -> 403`, async () => { expect((await p[who].get(`${CASE}/documents/${docs[kind]}`)).statusCode).toBe(403); });
    }
    it(`${who}: case page -> 403`, async () => { expect((await p[who].get(PAGE)).statusCode).toBe(403); });
  }
  it('signed out: dossier -> 401, invoice document -> 401', async () => {
    expect((await p.anon.get(`${CASE}/dossier`)).statusCode).toBe(401);
    expect((await p.anon.get(`${CASE}/documents/${docs.invoice}`)).statusCode).toBe(401);
  });
});

describe('The winning side and the operator do see the dossier documents', () => {
  for (const who of ['leon', 'omar', 'iris'] as const) {
    it(`${who}: invoice and receipt documents -> 200 PDF`, async () => {
      for (const id of [docs.invoice, docs.receipt]) {
        const r = await p[who].get(`${CASE}/documents/${id}`);
        expect(r.statusCode).toBe(200);
        expect(r.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      }
    });
  }
});
