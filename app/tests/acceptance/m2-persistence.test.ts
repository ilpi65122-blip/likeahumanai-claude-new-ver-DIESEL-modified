// Milestone 2 acceptance test: data survives a restart, including after a correction ("reload after correction").
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "MVP build order and acceptance checks" ("reload after correction"),
// "Two-server design" (VPS 1 owns the PostgreSQL database and audit log); instruction.md "Working means" ("Data survives a
// restart, including after a correction").
// Pattern from tests/acceptance/persistence.test.ts: PGlite with a data folder in a temp dir (or TEST_DATABASE_URL).
// All data is fictional test data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readConfig } from '../../platform/src/config.js';
import { dropAll, migrate, openPglite, openPostgres } from '../../platform/src/db.js';
import { sampleSpecificationPdf } from '../../platform/src/samplePdf.js';
import { seed } from '../../platform/src/seed.js';
import { buildServer } from '../../platform/src/server.js';
import { CASE_ID, EMAILS, OFFER_IDS, PASSWORD, signedIn } from '../helpers.js';

const url = process.env.TEST_DATABASE_URL;
const dir = url ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'dgt-m2-restart-'));
afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

const CASE = `/api/cases/${CASE_ID}`;
const NQ = OFFER_IDS.northQuay;
const REASON = 'Restart test: please attach the complete specification sheet (fictional).';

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

describe('Data survives a restart (reload after correction)', () => {
  it('a correction on v1 is read back by a new server: status, responsible Leon, v1 with its reason, audit entry; then v2 and the award survive a second restart', async () => {
    // Server 1: Mara returns v1.
    const s1 = await open(true);
    let v1Before: any;
    try {
      const mara = await signedIn(s1.app, EMAILS.mara);
      v1Before = ((await mara.get(CASE)).json().offers as any[]).find((o) => o.id === NQ).revisions[0];
      const c = await mara.post(`${CASE}/offers/${NQ}/correction`, { reason: REASON });
      expect(c.statusCode, c.body).toBe(200);
    } finally {
      await s1.close();
    }

    // Server 2: the correction is still there; Leon submits v2.
    const s2 = await open(false);
    let v2Id = '';
    try {
      const mara = await signedIn(s2.app, EMAILS.mara);
      const view = (await mara.get(CASE)).json();
      expect(view.status).toBe('Correction requested');
      expect(String(view.responsible)).toContain('Leon Hart');
      expect(view.version).toBe(5);
      const nq = (view.offers as any[]).find((o) => o.id === NQ);
      expect(nq.status).toBe('correction_requested');
      expect(nq.revisions).toHaveLength(1);
      expect(nq.revisions[0].price).toBe(v1Before.price);
      expect(nq.revisions[0].validUntil).toBe(v1Before.validUntil);
      expect(JSON.stringify(nq)).toContain(REASON);
      const iris = await signedIn(s2.app, EMAILS.iris);
      const entries = (await iris.get('/api/admin/audit')).json().entries as any[];
      expect(entries.some((e) => e.case_id === CASE_ID && e.reason === REASON && e.case_version === 5)).toBe(true);

      const leon = await signedIn(s2.app, EMAILS.leon);
      expect((await leon.get(CASE)).json().status).toBe('Correction requested');
      const r = await leon.post(`${CASE}/offers/${NQ}/revisions`, {
        price: '710.00', currency: 'USD', delivery_basis: 'Delivered Rotterdam', freight: 'included', valid_until: '2027-01-31',
        payment_terms: 'Payment 30 days after delivery against invoice',
        specification: 'Diesel, maximum sulfur 10 ppm. Specification sheet attached (fictional test data).',
        specification_file: { filename: 'spec-FICTIONAL.pdf', content_base64: sampleSpecificationPdf().toString('base64') },
      });
      expect(r.statusCode, r.body).toBe(201);
      v2Id = r.json().revisionId;
      const a = await mara.post(`${CASE}/award`, { offer_id: NQ, revision: 2 });
      expect(a.statusCode, a.body).toBe(200);
    } finally {
      await s2.close();
    }

    // Server 3: v1, v2 (with its sheet) and the award are all still there.
    const s3 = await open(false);
    try {
      const mara = await signedIn(s3.app, EMAILS.mara);
      const view = (await mara.get(CASE)).json();
      expect(view.status).toBe('Offer selected');
      expect(view.award.revisionId).toBe(v2Id);
      const nq = (view.offers as any[]).find((o) => o.id === NQ);
      expect(nq.revisions.map((r: any) => r.revision)).toEqual([1, 2]);
      const doc = nq.revisions[1].specificationDocumentId;
      expect(doc).toBeTruthy();
      const dl = await mara.get(`${CASE}/documents/${doc}`);
      expect(dl.statusCode).toBe(200);
      expect(dl.rawPayload.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      // Privacy still enforced after the restart
      const ines = await signedIn(s3.app, EMAILS.ines);
      expect((await ines.get(`${CASE}/documents/${doc}`)).statusCode).toBe(403);
    } finally {
      await s3.close();
    }
  });
});
