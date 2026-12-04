// Milestone 3 acceptance test: data survives a restart after each settlement transition ("reload after" each step).
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" ("reload after correction"), "Two-server
// design" (VPS 1 owns the database, documents and audit log); instruction.md "Working means" ("Data survives a restart at every
// step ('reload after' each of the nine transitions)").
// Pattern from tests/acceptance/m2-persistence.test.ts: PGlite with a data folder in a temp dir (or TEST_DATABASE_URL); each test
// opens a new server on the same data, checks what the previous server saved, performs the next step and closes.
// All data is fictional test data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readConfig } from '../../platform/src/config.js';
import { dropAll, migrate, openPglite, openPostgres } from '../../platform/src/db.js';
import { seed } from '../../platform/src/seed.js';
import { buildServer } from '../../platform/src/server.js';
import { PASSWORD } from '../helpers.js';
import { people, receiptBody, step, view, CASE, type People, type Stage } from './_m3.js';

const url = process.env.TEST_DATABASE_URL;
const dir = url ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'dgt-m3-restart-'));
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

async function open(first: boolean) {
  const db = url ? await openPostgres(url) : await openPglite(dir);
  if (first) {
    if (url) await dropAll(db);
    await migrate(db);
    await seed(db, PASSWORD);
  } else {
    await migrate(db); // must be a no-op on an existing database
  }
  const app = await buildServer({ db, config: readConfig({ SEED_PASSWORD: PASSWORD, DEV_PREVIEW: 'true', DGT_TODAY: '2026-12-10' } as any) });
  await app.ready();
  return { app, db, close: async () => { await app.close(); await db.close(); } };
}

/** Opens a server, runs `fn` with fresh sign-ins, closes the server. */
async function withServer(first: boolean, fn: (p: People) => Promise<void>) {
  const s = await open(first);
  try { await fn(await people(s.app)); } finally { await s.close(); }
}

let lastVersion = 0;
async function expectSaved(p: People, status: string, extra?: (v: any) => void) {
  const v = await view(p.mara);
  expect(v.status).toBe(status);
  expect(v.version).toBe(lastVersion);
  extra?.(v);
}
async function doStep(p: People, s: Stage) { await step(p, s); lastVersion = (await view(p.mara)).version; }

describe('Reload after each settlement step (a new server on the same database)', () => {
  it('server 1: steps 1-3 (correction, v2, award of v2)', async () => {
    await withServer(true, async (p) => {
      for (const s of ['corrected', 'revised', 'selected'] as Stage[]) await doStep(p, s);
    });
  });

  it('after restart: "Offer selected" with contract v1 (USD 17,750,000); then Mara signs', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Offer selected', (v) => {
        expect(v.dossier.contract.current.total).toBe('17750000.00');
        expect(v.dossier.chosenRevision.label).toBe('v2');
      });
      await doStep(p, 'buyerSigned');
    });
  });

  it('after restart: "Buyer signature recorded", responsible Leon; then Leon countersigns', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Buyer signature recorded', (v) => {
        expect(v.responsible).toBe('Seller signatory · Leon Hart · North Quay');
        expect(v.dossier.contract.signatures).toHaveLength(1);
      });
      await doStep(p, 'signed');
    });
  });

  it('after restart: "Contract signed", both signatures on one version; then Leon records the discharge', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Contract signed', (v) => {
        expect(v.dossier.contract.signatures).toHaveLength(2);
        expect(v.dossier.contract.sameVersion).toBe(true);
      });
      await doStep(p, 'discharged');
    });
  });

  it('after restart: discharge of 25,000 t and its evidence PDF are kept; then Mara confirms delivery', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Contract signed', (v) => {
        expect(v.dossier.delivery.discharges).toHaveLength(1);
        expect(v.responsible).toBe('Buyer · Mara Vale · Delta Fuels');
      });
      const docId = (await view(p.mara)).dossier.delivery.discharges[0].documentId;
      const dl = await p.mara.get(`${CASE}/documents/${docId}`);
      expect(dl.statusCode).toBe(200);
      expect(dl.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      await doStep(p, 'confirmed');
    });
  });

  it('after restart: "Delivery confirmed"; then Omar issues the invoice', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Delivery confirmed', (v) => expect(String(v.dossier.delivery.accepted)).toMatch(/^25000(\.0+)?$/));
      await doStep(p, 'invoiced');
    });
  });

  it('after restart: "Invoice issued", USD 17,750,000 open; then a part payment of USD 10,000,000', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Invoice issued', (v) => {
        expect(v.dossier.invoice.number).toBe('INV-DGT-2027-027-01');
        expect(v.dossier.balance).toBe('17750000.00');
      });
      const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-002', '10000000.00'));
      expect(r.statusCode, r.body).toBe(201);
      lastVersion = (await view(p.mara)).version;
    });
  });

  it('after restart: USD 7,750,000 open with the shortfall exception; the replayed reference is still refused; then the rest is paid', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Invoice issued', (v) => {
        expect(v.dossier.balance).toBe('7750000.00');
        expect(v.dossier.exceptions.filter((e: any) => e.status === 'open').map((e: any) => e.kind)).toEqual(['payment_shortfall']);
      });
      const dup = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0409-002', '7750000.00'));
      expect(dup.statusCode).toBe(409);
      expect(dup.json().error.code).toBe('duplicate_receipt');
      const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0416-003', '7750000.00'));
      expect(r.statusCode, r.body).toBe(201);
      lastVersion = (await view(p.mara)).version;
    });
  });

  it('after restart: "Payment confirmed", balance 0; then Iris closes', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Payment confirmed', (v) => expect(Number(v.dossier.balance)).toBe(0));
      await doStep(p, 'closed');
    });
  });

  it('after restart: "Closed" and still read only (a write -> 409)', async () => {
    await withServer(false, async (p) => {
      await expectSaved(p, 'Closed', (v) => expect(v.dossier.closedAt).toBeTruthy());
      const r = await p.omar.post(`${CASE}/receipts`, receiptBody('NQ-BANK-2027-0501-004', '1.00'));
      expect(r.statusCode).toBe(409);
    });
  });
});
