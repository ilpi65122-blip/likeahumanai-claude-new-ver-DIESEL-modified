// Milestone 3 acceptance tests: each state change saves status, responsible person, next action, the audit entry and an outbox
// message together; a stale expected_version is refused with 409 and changes nothing.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" ("Update the status, owner, next action, JARVIS
// queue and audit history together"), "Two-server design" ("Commit each status change, audit entry and outbound event in one
// database transaction. Include event ID, case ID, version and type"), "Relational model" ("Record actor, timestamp, reason, prior
// status, new status and case version for each transition"); instruction.md "Working means" ("A retried or stale request (old case
// version) is refused with 409 and changes nothing"), "Not allowed yet" (notices only in the local preview).
// Contract: app/docs/api-contract.md, "Milestone 3" > "Routes" (expected_version), "Status, responsible person and next action",
// "Messages"; "Operator: partner CRM" (GET /admin/audit); "Local only" (GET /dev/outbox). All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CASE_ID, startTestApp, type TestApp } from '../helpers.js';
import { CASE, advanceTo, dischargeBody, invoiceBody, people, receiptBody, rows, signBody, view, type People } from './_m3.js';

let t: TestApp;
let p: People;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'selected');
});
afterAll(async () => { await t?.close(); });

async function audit() {
  const r = await p.iris.get('/api/admin/audit');
  expect(r.statusCode).toBe(200);
  return (r.json().entries as any[]).filter((e) => e.case_id === CASE_ID);
}
async function outbox() {
  const r = await p.iris.get('/api/dev/outbox');
  expect(r.statusCode).toBe(200);
  return (r.json().events as any[]).filter((e) => e.case_id === CASE_ID);
}
const TABLES = ['contract_versions', 'contract_signatures', 'discharges', 'delivery_acceptances', 'case_exceptions', 'invoices', 'receipts', 'payment_allocations'];
async function snapshot() {
  const v = await view(p.mara);
  const counts: Record<string, number> = {};
  for (const table of TABLES) counts[table] = await rows(t.db, table);
  return { version: v.version, status: v.status, responsible: v.responsible, next: v.nextAction.title, audit: (await audit()).length, outbox: (await outbox()).length, counts };
}

interface Transition {
  name: string; who: keyof People; actor: string; path: string; body: () => Record<string, unknown>;
  status: string; responsible: string; message: string; statusCode: number;
  invalid?: [string, () => Record<string, unknown>];
}
const transitions: Transition[] = [
  { name: 'buyer signature', who: 'mara', actor: 'Mara Vale', path: '/contract/signatures', body: () => signBody('Mara Vale'), status: 'Buyer signature recorded', responsible: 'Seller signatory · Leon Hart · North Quay', message: 'contract.buyer_signed', statusCode: 201, invalid: ['a typed name that is not the signer', () => signBody('Not Mara')] },
  { name: 'seller signature', who: 'leon', actor: 'Leon Hart', path: '/contract/signatures', body: () => signBody('Leon Hart'), status: 'Contract signed', responsible: 'Supplier · Leon Hart · North Quay', message: 'contract.signed', statusCode: 201, invalid: ['no confirmation ticked', () => ({ typed_name: 'Leon Hart', confirm: false })] },
  { name: 'discharge record (no status change)', who: 'leon', actor: 'Leon Hart', path: '/discharges', body: () => dischargeBody('25000'), status: 'Contract signed', responsible: 'Buyer · Mara Vale · Delta Fuels', message: 'delivery.discharge_recorded', statusCode: 201, invalid: ['an evidence file that is not a PDF', () => dischargeBody('25000', { evidence_file: { filename: 'x.pdf', content_base64: Buffer.from('not a pdf').toString('base64') } })] },
  { name: 'delivery acceptance', who: 'mara', actor: 'Mara Vale', path: '/delivery/acceptance', body: () => ({}), status: 'Delivery confirmed', responsible: 'Seller finance · Omar Reed · North Quay', message: 'delivery.confirmed', statusCode: 201 },
  { name: 'invoice', who: 'omar', actor: 'Omar Reed', path: '/invoice', body: () => invoiceBody(), status: 'Invoice issued', responsible: 'Seller finance · Omar Reed · North Quay', message: 'invoice.issued', statusCode: 201, invalid: ['a due date before the issue date', () => invoiceBody({ due_date: '2027-03-01' })] },
  { name: 'matched receipt', who: 'omar', actor: 'Omar Reed', path: '/receipts', body: () => receiptBody('NQ-BANK-2027-0409-001', '17750000.00'), status: 'Payment confirmed', responsible: 'Platform operator · Iris Chen · DGT', message: 'payment.confirmed', statusCode: 201, invalid: ['an amount of 0', () => receiptBody('NQ-BANK-2027-0409-001', '0')] },
  { name: 'closure', who: 'iris', actor: 'Iris Chen', path: '/close', body: () => ({}), status: 'Closed', responsible: 'Platform operator · Iris Chen · DGT', message: 'case.closed', statusCode: 200 },
];

describe('Replacing the draft contract is audited and announced (contract "Messages": contract.replaced)', () => {
  it('stale expected_version on replace -> 409, nothing changes', async () => {
    const before = await snapshot();
    const r = await p.mara.post(`${CASE}/contract/versions`, { reason: 'Add the inspection clause (fictional).', additional_clauses: 'Inspection (fictional).', expected_version: before.version - 1 });
    expect(r.statusCode, r.body).toBe(409);
    expect(await snapshot()).toEqual(before);
  });

  it('replace with the current expected_version -> 201; version +1, audit entry with the reason, contract.replaced in the preview', async () => {
    const before = await snapshot();
    const reason = 'Add the agreed inspection clause before signing (fictional).';
    const r = await p.mara.post(`${CASE}/contract/versions`, { reason, additional_clauses: 'Independent inspection (fictional).', expected_version: before.version });
    expect(r.statusCode, r.body).toBe(201);
    const after = await snapshot();
    expect(after.version).toBe(before.version + 1);
    const top = (await audit())[0];
    expect(top.case_version).toBe(after.version);
    expect(top.reason).toBe(reason);
    expect(top.actor_label).toContain('Mara Vale');
    const types = (await outbox()).slice(0, after.outbox - before.outbox).map((e) => e.type);
    expect(types).toContain('contract.replaced');
  });
});

describe('Each step: status, responsible, next action, audit and outbox move together', () => {
  for (const tr of transitions) {
    if (tr.invalid) {
      const [what, body] = tr.invalid;
      it(`${tr.name} with ${what} -> 422 and nothing changes`, async () => {
        const before = await snapshot();
        const r = await p[tr.who].post(`${CASE}${tr.path}`, body());
        expect(r.statusCode, r.body).toBe(422);
        expect(await snapshot()).toEqual(before);
      });
    }

    it(`${tr.name}: stale expected_version -> 409 and nothing changes`, async () => {
      const before = await snapshot();
      const r = await p[tr.who].post(`${CASE}${tr.path}`, { ...tr.body(), expected_version: before.version - 1 });
      expect(r.statusCode, r.body).toBe(409);
      expect(await snapshot()).toEqual(before);
    });

    it(`${tr.name} by ${tr.actor}: -> "${tr.status}", responsible "${tr.responsible}", audit entry and ${tr.message} message (preview_only)`, async () => {
      const before = await snapshot();
      const r = await p[tr.who].post(`${CASE}${tr.path}`, { ...tr.body(), expected_version: before.version });
      expect(r.statusCode, r.body).toBe(tr.statusCode);
      const after = await snapshot();
      expect(after.version).toBe(before.version + 1);
      expect(after.status).toBe(tr.status);
      expect(after.responsible).toBe(tr.responsible);
      expect(after.next).not.toBe(before.next);

      const entries = await audit();
      expect(after.audit).toBeGreaterThan(before.audit);
      const top = entries[0];
      expect(top.actor_label).toContain(tr.actor);
      expect(top.prior_status).toBe(before.status);
      expect(top.new_status).toBe(tr.status);
      expect(top.case_version).toBe(after.version);
      expect(top.at).toBeTruthy();

      const events = (await outbox()).slice(0, after.outbox - before.outbox);
      expect(events.length).toBeGreaterThan(0);
      expect(events.map((e) => e.type)).toContain(tr.message);
      for (const e of events) {
        expect(e.delivery).toBe('preview_only');
        expect(e.case_id).toBe(CASE_ID);
        expect(e.id).toBeTruthy();
      }
    });

  }
});

describe('Messages stay local (instruction.md "Not allowed yet")', () => {
  it('every outbox message of the case is preview_only and /health reports live messaging and payments off', async () => {
    const health = (await t.app.inject({ method: 'GET', url: '/health' })).json();
    expect(health.liveMessaging).toBe(false);
    expect(health.payments).toBe(false);
    for (const e of await outbox()) expect(e.delivery).toBe('preview_only');
  });
});
