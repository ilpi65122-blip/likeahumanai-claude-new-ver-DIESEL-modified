// Milestone 4 acceptance tests: backup and restore in isolation, then reopen DGT-2027-027 from its selected revision.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md "MVP build order and acceptance checks" step 4 ("Restore the database and evidence
// files in isolation and reopen the case"); instruction.md "Task" item 7, "Rules decided for this milestone" (Backup and restore:
// "never touching the working database. It refuses if any checksum differs") and "Details" (restore test on PostgreSQL).
// Contract: app/docs/api-contract.md "Milestone 4" > "Backup and isolated restore". Uses the module functions backupSnapshot,
// writeBackupFolder, readBackupFolder, restoreInto and caseSummary (app/platform/src/backup.ts).
// PGlite: the copy is a separate, fresh in-memory PGlite. PostgreSQL: RESTORE_TEST_DATABASE_URL, else schema restore_copy.
// All data is fictional test data.
import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backupSnapshot, caseSummary, readBackupFolder, restoreInto, writeBackupFolder } from '../../platform/src/backup.js';
import { readConfig } from '../../platform/src/config.js';
import { migrate, openPglite, openPostgres, type Db } from '../../platform/src/db.js';
import { buildServer } from '../../platform/src/server.js';
import { CASE_ID, EMAILS, PASSWORD, signedIn } from '../helpers.js';
import { advanceTo } from './_m3.js';
import { setup, type People, type TestApp } from './_m4.js';

let t: TestApp;
let p: People;
let dir: string;
let copy: Db | null = null;
let original: any;
const extra: Db[] = [];

async function freshTarget(schema = 'restore_copy'): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) { const d = await openPglite(); await migrate(d); return d; }
  // Each target gets its own empty schema, in RESTORE_TEST_DATABASE_URL if set, else in the test database.
  const base = process.env.RESTORE_TEST_DATABASE_URL || url;
  const admin = base === url ? t.db : await openPostgres(base);
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.query(`CREATE SCHEMA ${schema}`);
  if (admin !== t.db) await admin.close();
  const sep = base.includes('?') ? '&' : '?';
  const d = await openPostgres(`${base}${sep}options=-c%20search_path%3D${schema}`);
  await migrate(d);
  return d;
}

beforeAll(async () => {
  ({ t, p } = await setup());
  await advanceTo(p, 'signed'); // correction, v2 with the sheet, v2 selected, both signatures
  original = await caseSummary(t.db, CASE_ID);
  dir = await mkdtemp(path.join(os.tmpdir(), 'dgt-m4-backup-'));
});
afterAll(async () => {
  for (const d of extra) await d.close().catch(() => {});
  await copy?.close().catch(() => {});
  await t?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('Backup (contract "Backup and isolated restore")', () => {
  it('the case is at "Contract signed" with v2 selected before the backup', async () => {
    expect(original.case.status).toBe('Contract signed');
    expect(original.selectedRevision.revision).toBe(2);
  });
  it('writeBackupFolder writes tables/*.json, files/... and a manifest with a SHA-256 for every file', async () => {
    const manifest = await writeBackupFolder(await backupSnapshot(t.db), path.join(dir, 'backup'));
    const entries = await readdir(path.join(dir, 'backup'));
    expect(entries).toEqual(expect.arrayContaining(['manifest.json', 'tables', 'files']));
    expect(manifest.files.length).toBeGreaterThan(0);
    for (const f of manifest.files) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.files.some((f: any) => f.path.startsWith('files/documents/'))).toBe(true);
  });
});

describe('Restore in isolation (MVP build order step 4)', () => {
  it('readBackupFolder accepts the untouched folder; restoreInto loads it into a separate fresh database', async () => {
    const snap = await readBackupFolder(path.join(dir, 'backup'));
    copy = await freshTarget();
    const counts = await restoreInto(copy, snap);
    expect(counts.cases).toBeGreaterThan(0);
  });
  it('the copy has the same status, selected revision, contract versions, document checksums and history count', async () => {
    const s = await caseSummary(copy!, CASE_ID);
    expect(s.case.status).toBe(original.case.status);
    expect(s.case.version).toBe(original.case.version);
    expect(s.selectedRevision).toEqual(original.selectedRevision);
    expect(s.contractVersions).toBe(original.contractVersions);
    expect(s.documents).toEqual(original.documents);
    expect(s.historyEntries).toBe(original.historyEntries);
  });
  it('the copy shows JARVIS as offline (no heartbeat carried over from the working database)', async () => {
    expect((await copy!.query(`SELECT last_heartbeat FROM jarvis_state`)).rows[0].last_heartbeat).toBeNull();
  });
  it('the working database is unchanged by the restore', async () => {
    expect(await caseSummary(t.db, CASE_ID)).toEqual(original);
  });
  it('a write on the copy does not reach the working database (isolation)', async () => {
    await copy!.query(`UPDATE cases SET next_action_title = 'Changed only in the restored copy (test)' WHERE id = $1`, [CASE_ID]);
    const w = (await t.db.query(`SELECT next_action_title FROM cases WHERE id = $1`, [CASE_ID])).rows[0].next_action_title;
    expect(w).not.toBe('Changed only in the restored copy (test)');
  });
  it('the restored copy served by buildServer: Mara signs in again and opens DGT-2027-027 on its selected revision v2', async () => {
    const config = readConfig({ SEED_PASSWORD: PASSWORD, DEV_PREVIEW: 'true', DGT_TODAY: '2026-12-10' } as any);
    const app = await buildServer({ db: copy!, config });
    await app.ready();
    try {
      const mara = await signedIn(app, EMAILS.mara);
      const r = await mara.get(`/api/cases/${CASE_ID}`);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().status).toBe('Contract signed');
      expect(r.json().award?.revision).toBe(2);
      const sofia = await signedIn(app, EMAILS.sofia);
      expect((await sofia.get(`/api/cases/${CASE_ID}`)).statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });
});

describe('A tampered backup is refused and nothing is restored ("It refuses if any checksum differs")', () => {
  it('one changed evidence file -> readBackupFolder throws; the target database stays empty', async () => {
    const bad = path.join(dir, 'tampered');
    await cp(path.join(dir, 'backup'), bad, { recursive: true });
    const docs = await readdir(path.join(bad, 'files', 'documents'));
    await writeFile(path.join(bad, 'files', 'documents', docs[0]), Buffer.from('%PDF-1.4 tampered (test)'));
    const target = await freshTarget('restore_tampered');
    extra.push(target);
    await expect((async () => { const s = await readBackupFolder(bad); await restoreInto(target, s); })()).rejects.toThrow(/checksum/i);
    expect(Number((await target.query(`SELECT count(*)::int AS n FROM cases`)).rows[0].n)).toBe(0);
  });
  it('one changed table file -> refused too', async () => {
    const bad = path.join(dir, 'tampered2');
    await cp(path.join(dir, 'backup'), bad, { recursive: true });
    const f = path.join(bad, 'tables', 'cases.json');
    const { readFile } = await import('node:fs/promises');
    await writeFile(f, (await readFile(f, 'utf8')).replace('Contract signed', 'Closed'));
    await expect(readBackupFolder(bad)).rejects.toThrow();
  });
});
