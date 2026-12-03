// Acceptance test: data survives a restart.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Two-server design" (VPS 1 owns the PostgreSQL database and audit log);
// instruction.md "Working means" ("Data survives a restart (saved in the database, not only in the browser)").
// Wiring only: openPglite/openPostgres/migrate/dropAll (platform/src/db.ts), seed, buildServer, readConfig.
// Default database: PGlite with a data folder in a temp dir; with TEST_DATABASE_URL set, that PostgreSQL database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readConfig } from '../../platform/src/config.js';
import { dropAll, migrate, openPglite, openPostgres } from '../../platform/src/db.js';
import { seed } from '../../platform/src/seed.js';
import { buildServer } from '../../platform/src/server.js';
import { Client, EMAILS, PASSWORD, sampleApplication } from '../helpers.js';

const url = process.env.TEST_DATABASE_URL;
const dir = url ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'dgt-restart-'));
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
  const app = await buildServer({ db, config: readConfig({ SEED_PASSWORD: PASSWORD, DEV_PREVIEW: 'true' } as any) });
  await app.ready();
  return { app, db, close: async () => { await app.close(); await db.close(); } };
}

describe('Data survives a restart', () => {
  // instruction.md "Working means": saved in the database; Relational model: audit history kept
  it('an application, its rejection reason and the audit entry written by one server are read back by a new server on the same database', async () => {
    const reason = 'Restart test: missing registration certificate (fictional).';
    const s1 = await open(true);
    const a = (await new Client(s1.app).post('/api/applications', sampleApplication({ registration_no: 'FICT-RESTART-1' }))).json();
    const iris1 = new Client(s1.app);
    expect((await iris1.signIn(EMAILS.iris)).statusCode).toBe(200);
    expect((await iris1.post(`/api/admin/applications/${a.id}/reject`, { reason })).statusCode).toBe(200);
    await s1.close();

    const s2 = await open(false);
    try {
      const view = await new Client(s2.app).get(`/api/applications/status/${a.statusToken}`);
      expect(view.statusCode).toBe(200);
      expect(view.json().application.status).toBe('rejected');
      expect(view.body).toContain(reason);
      const iris2 = new Client(s2.app);
      expect((await iris2.signIn(EMAILS.iris)).statusCode).toBe(200);
      const entries = (await iris2.get('/api/admin/audit')).json().entries as any[];
      expect(entries.some((e) => e.entity_id === a.id && e.new_status === 'rejected' && e.reason === reason)).toBe(true);
      // seed data still there and still enforced
      const mara = new Client(s2.app);
      expect((await mara.signIn(EMAILS.mara)).statusCode).toBe(200);
      expect((await mara.get('/api/cases/DGT-2027-027')).statusCode).toBe(200);
    } finally {
      await s2.close();
    }
  });
});
