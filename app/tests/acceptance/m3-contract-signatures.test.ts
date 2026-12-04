// Milestone 3 acceptance tests: contract versions and simulated signatures.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" steps 4-5 ("Leon countersigns the same contract
// version"), "Relational model" ("Link both signatures to the same contract version"), "Standing instructions" ("Never present a
// simulated ... signature ... as real"); instruction.md "Rules decided for this milestone" ("The contract", "Signatures are
// simulated": buyer first, then supplier; replace only before the first signature; a signature on any other than the current
// version is refused), "Working means" (database refuses a signature on another version and a second signature by the same side).
// Contract: app/docs/api-contract.md, "Milestone 3" > "Records" (contract_versions, contract_signatures), "Routes".
// All data is fictional test data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../helpers.js';
import { CASE, PAGE, advanceTo, errorCode, people, rows, signBody, view, type People } from './_m3.js';

let t: TestApp;
let p: People;
let v1Terms: any;

beforeAll(async () => {
  t = await startTestApp({ today: '2026-12-10' });
  p = await people(t.app);
  await advanceTo(p, 'selected');
  v1Terms = (await view(p.mara)).dossier.contract.current;
});
afterAll(async () => { await t?.close(); });

async function sigCount() { return rows(t.db, 'contract_signatures'); }

describe('Draft contract v1 is drafted from the selected revision (instruction.md "The contract")', () => {
  it('contract v1 carries the v2 terms: 25,000 t, USD 710/t, USD 17,750,000, payment 30 days after delivery, a generated document', async () => {
    expect(v1Terms.version).toBe(1);
    expect(v1Terms.price).toBe('710.00');
    expect(v1Terms.currency).toBe('USD');
    expect(v1Terms.total).toBe('17750000.00');
    expect(v1Terms.paymentTerms).toMatch(/30 days/);
    expect(v1Terms.specDocumentId).toBeTruthy();
    const doc = await p.mara.get(`${CASE}/documents/${v1Terms.documentId}`);
    expect(doc.statusCode).toBe(200);
  });
});

describe('Signature order and validation (instruction.md "Signatures are simulated")', () => {
  it('seller before buyer: Leon signing first -> 409, no signature stored', async () => {
    const r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart'));
    expect(r.statusCode, r.body).toBe(409);
    expect(await sigCount()).toBe(0);
  });

  it('Mara typing another name -> 422, no signature stored', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, signBody('Someone Else'));
    expect(r.statusCode, r.body).toBe(422);
    expect(await sigCount()).toBe(0);
  });

  it('Mara without ticking the confirmation -> 422, no signature stored', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, { typed_name: 'Mara Vale', confirm: false });
    expect(r.statusCode, r.body).toBe(422);
    expect(await sigCount()).toBe(0);
  });
});

describe('Replacing the draft before any signature (instruction.md "The contract")', () => {
  it('replacing without a reason -> 422', async () => {
    const r = await p.mara.post(`${CASE}/contract/versions`, { additional_clauses: 'Fictional clause.' });
    expect(r.statusCode, r.body).toBe(422);
    expect((await view(p.mara)).dossier.contract.currentVersion).toBe(1);
  });

  it('Mara replaces the draft with a reason -> v2; only the additional clauses change, v1 is kept unchanged', async () => {
    const r = await p.mara.post(`${CASE}/contract/versions`, {
      reason: 'Add the agreed inspection clause before signing (fictional).',
      additional_clauses: 'Independent inspection at the discharge port; costs shared equally (fictional test clause).',
      price: '1.00', quantity_t: '1', // must be ignored: commercial terms always come from the selected revision
    });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().contractVersion).toBe(2);
    const c = (await view(p.mara)).dossier.contract;
    expect(c.currentVersion).toBe(2);
    expect(c.versions).toHaveLength(2);
    const v1 = c.versions.find((x: any) => x.version === 1);
    const v2 = c.versions.find((x: any) => x.version === 2);
    expect(v1.additionalClauses ?? null).toBe(v1Terms.additionalClauses ?? null);
    expect(v2.additionalClauses).toContain('Independent inspection');
    for (const k of ['price', 'currency', 'quantity', 'total', 'paymentTerms', 'deliveryBasis']) expect(v2[k]).toBe(v1Terms[k]);
  });
});

describe('Both signatures on the same, current version (CLAUDE.md "Relational model")', () => {
  it('a buyer signature on the non-current version v1 -> 409', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, signBody('Mara Vale', { contract_version: 1 }));
    expect(r.statusCode, r.body).toBe(409);
    expect(await sigCount()).toBe(0);
  });

  it('Mara signs the current version v2 (name in any case) -> 201, simulated', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, signBody('mara vale', { contract_version: 2 }));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().contractVersion).toBe(2);
    expect(r.json().simulated).toBe(true);
  });

  it('a second buyer signature by Mara -> 409, still one buyer signature', async () => {
    const r = await p.mara.post(`${CASE}/contract/signatures`, signBody('Mara Vale'));
    expect(r.statusCode, r.body).toBe(409);
    expect(await sigCount()).toBe(1);
  });

  it('replacing the contract after the first signature -> 409, version stays v2', async () => {
    const r = await p.mara.post(`${CASE}/contract/versions`, { reason: 'Try to change after signing (fictional test).', additional_clauses: 'Changed.' });
    expect(r.statusCode, r.body).toBe(409);
    const c = (await view(p.mara)).dossier.contract;
    expect(c.currentVersion).toBe(2);
    expect(c.versions).toHaveLength(2);
  });

  it('Leon countersigning the old version v1 -> 409', async () => {
    const r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart', { contract_version: 1 }));
    expect(r.statusCode, r.body).toBe(409);
    expect(await sigCount()).toBe(1);
  });

  it('Leon countersigns v2 -> both signatures point to contract v2', async () => {
    const r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart'));
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().contractVersion).toBe(2);
    const c = (await view(p.leon)).dossier.contract;
    expect(c.signatures.map((s: any) => [s.side, s.version]).sort()).toEqual([['buyer', 2], ['seller', 2]]);
    expect(new Set(c.signatures.map((s: any) => s.versionId)).size).toBe(1);
    expect(c.sameVersion).toBe(true);
  });

  it('a second seller signature by Leon -> 409, still two signatures', async () => {
    const r = await p.leon.post(`${CASE}/contract/signatures`, signBody('Leon Hart'));
    expect(r.statusCode, r.body).toBe(409);
    expect(errorCode(r)).toBeTruthy();
    expect(await sigCount()).toBe(2);
  });

  it('every signature is labelled "Simulated signature, not legally binding" (CLAUDE.md "Standing instructions")', async () => {
    const d = (await view(p.mara)).dossier;
    expect(JSON.stringify(d)).toContain('Simulated signature, not legally binding');
    for (const s of d.contract.signatures) expect(s.simulated).toBe(true);
    const page = await p.mara.get(PAGE);
    expect(page.body).toMatch(/Simulated signature, not legally binding/i);
  });
});
