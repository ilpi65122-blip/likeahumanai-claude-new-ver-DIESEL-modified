// Milestone 4: backup and isolated restore of the database and the evidence files stored in it.
// A backup folder holds every table as JSON, every stored file (documents, emailed attachments) as its own file, and a
// manifest with SHA-256 checksums. A restore loads it into a NEW, separate database and refuses if any checksum differs.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Db, Queryable } from './db.js';

export const BACKUP_FORMAT = 'dgt-backup-1';
const SKIP = new Set(['schema_migrations']);

interface TableDump { name: string; byteaColumns: string[]; rows: Record<string, unknown>[]; }
export interface Snapshot { format: string; createdAt: string; database: string; tables: TableDump[]; }

const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

async function tableNames(q: Queryable): Promise<string[]> {
  const { rows } = await q.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY table_name`);
  return rows.map((r) => r.table_name).filter((n) => !SKIP.has(n));
}

/** Every table of the working database, read in one transaction (a consistent snapshot). bytea values come as \x hex. */
export async function backupSnapshot(db: Db): Promise<Snapshot> {
  return db.tx(async (q) => {
    const tables: TableDump[] = [];
    for (const name of await tableNames(q)) {
      const bytea = (await q.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND data_type = 'bytea' ORDER BY ordinal_position`, [name])).rows.map((r) => r.column_name);
      const { rows } = await q.query<{ data: Record<string, unknown>[] | null }>(`SELECT json_agg(t) AS data FROM "${name}" t`);
      tables.push({ name, byteaColumns: bytea, rows: rows[0].data ?? [] });
    }
    return { format: BACKUP_FORMAT, createdAt: new Date().toISOString(), database: db.label, tables };
  });
}

/** Writes the snapshot as a folder: tables/*.json, files/<table>/<n>-<column>.bin and manifest.json with checksums. */
export async function writeBackupFolder(snap: Snapshot, dir: string) {
  await mkdir(path.join(dir, 'tables'), { recursive: true });
  const files: { path: string; sha256: string; bytes: number }[] = [];
  const counts: Record<string, number> = {};
  for (const t of snap.tables) {
    counts[t.name] = t.rows.length;
    const rows = [];
    let n = 0;
    for (const r of t.rows) {
      n++;
      const out: Record<string, unknown> = { ...r };
      for (const col of t.byteaColumns) {
        const v = r[col];
        if (typeof v !== 'string') continue;
        const content = Buffer.from(v.replace(/^\\x/, ''), 'hex');
        const rel = `files/${t.name}/${String(n).padStart(5, '0')}-${col}.bin`;
        await mkdir(path.join(dir, 'files', t.name), { recursive: true });
        await writeFile(path.join(dir, rel), content);
        const sum = hash(content);
        files.push({ path: rel, sha256: sum, bytes: content.length });
        out[col] = { $file: rel, sha256: sum };
      }
      rows.push(out);
    }
    const rel = `tables/${t.name}.json`;
    const text = JSON.stringify({ name: t.name, byteaColumns: t.byteaColumns, rows });
    await writeFile(path.join(dir, rel), text);
    files.push({ path: rel, sha256: hash(text), bytes: Buffer.byteLength(text) });
  }
  const manifest = { format: BACKUP_FORMAT, createdAt: snap.createdAt, source: snap.database, fictional: true, tables: counts, files };
  await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

/** Reads a backup folder and checks every checksum. Any difference: refused, nothing is restored. */
export async function readBackupFolder(dir: string): Promise<Snapshot> {
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
  if (manifest.format !== BACKUP_FORMAT) throw new Error(`Not a DGT backup folder (format ${manifest.format}).`);
  const bad: string[] = [];
  const content = new Map<string, Buffer>();
  for (const f of manifest.files as { path: string; sha256: string }[]) {
    if (f.path.includes('..') || path.isAbsolute(f.path)) { bad.push(f.path); continue; }
    let b: Buffer;
    try { b = await readFile(path.join(dir, f.path)); } catch { bad.push(`${f.path} (missing)`); continue; }
    if (hash(b) !== f.sha256) bad.push(f.path);
    content.set(f.path, b);
  }
  if (bad.length) throw new Error(`Checksum check failed, nothing restored: ${bad.join(', ')}`);
  const tables: TableDump[] = [];
  for (const name of Object.keys(manifest.tables)) {
    const t = JSON.parse(content.get(`tables/${name}.json`)!.toString('utf8')) as TableDump;
    for (const r of t.rows) {
      for (const col of t.byteaColumns) {
        const v = r[col] as any;
        if (v && typeof v === 'object' && v.$file) r[col] = `\\x${content.get(v.$file)!.toString('hex')}`;
      }
    }
    tables.push(t);
  }
  return { format: manifest.format, createdAt: manifest.createdAt, database: manifest.source, tables };
}

/** Foreign-key order, so rows load even where triggers cannot be switched off. */
async function loadOrder(q: Queryable, names: string[]): Promise<string[]> {
  const { rows } = await q.query<{ child: string; parent: string }>(
    `SELECT tc.table_name AS child, ccu.table_name AS parent FROM information_schema.table_constraints tc
       JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = current_schema()`);
  const deps = new Map(names.map((n) => [n, new Set<string>()]));
  for (const r of rows) if (r.child !== r.parent && deps.has(r.child) && deps.has(r.parent)) deps.get(r.child)!.add(r.parent);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (n: string) => { if (seen.has(n)) return; seen.add(n); for (const p of deps.get(n) ?? []) visit(p); out.push(n); };
  names.forEach(visit);
  return out;
}

/** Loads a snapshot into a freshly migrated, separate database (its seed rows are replaced). */
export async function restoreInto(db: Db, snap: Snapshot): Promise<Record<string, number>> {
  const present = new Set(await tableNames(db));
  const tables = snap.tables.filter((t) => present.has(t.name));
  const counts: Record<string, number> = {};
  await db.tx(async (q) => {
    await q.query(`TRUNCATE ${[...present].map((n) => `"${n}"`).join(', ')} CASCADE`);
    const order = await loadOrder(q, tables.map((t) => t.name));
    for (const name of order) {
      const t = tables.find((x) => x.name === name)!;
      // The restored audit and evidence rows are copied as they were; row-level triggers would re-check them against today.
      await q.query(`ALTER TABLE "${name}" DISABLE TRIGGER USER`);
      for (let i = 0; i < t.rows.length; i += 200) {
        await q.query(`INSERT INTO "${name}" SELECT * FROM json_populate_recordset(NULL::"${name}", $1::json)`, [JSON.stringify(t.rows.slice(i, i + 200))]);
      }
      await q.query(`ALTER TABLE "${name}" ENABLE TRIGGER USER`);
      counts[name] = t.rows.length;
    }
    const serials = (await q.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema() AND column_default LIKE 'nextval(%'`)).rows;
    for (const s of serials) {
      await q.query(`SELECT setval(pg_get_serial_sequence('"${s.table_name}"', '${s.column_name}'), GREATEST((SELECT COALESCE(MAX("${s.column_name}"), 0) FROM "${s.table_name}"), 1))`);
    }
    // Sign-ins do not travel with a backup: everyone signs in again on the restored copy.
    await q.query(`DELETE FROM sessions`);
    // The copy has no JARVIS of its own yet: show it as offline instead of carrying over the old heartbeat.
    if (present.has('jarvis_state')) await q.query(`UPDATE jarvis_state SET last_heartbeat = NULL`);
  });
  return counts;
}

/** What the restored copy shows for a case: status, selected revision, contract and the evidence checksums. */
export async function caseSummary(q: Queryable, caseId: string) {
  const c = (await q.query<any>(`SELECT id, status, version FROM cases WHERE id = $1`, [caseId])).rows[0] ?? null;
  const award = (await q.query<any>(`SELECT a.revision_id, r.revision, o.organization_id FROM awards a JOIN offer_revisions r ON r.id = a.revision_id
                                      JOIN offers o ON o.id = r.offer_id WHERE a.case_id = $1`, [caseId])).rows[0] ?? null;
  const contract = (await q.query<any>(`SELECT count(*)::int AS versions FROM contract_versions v JOIN contracts c ON c.id = v.contract_id WHERE c.case_id = $1`, [caseId])).rows[0] ?? null;
  const docs = (await q.query<any>(`SELECT id, content FROM documents WHERE case_id = $1 ORDER BY id`, [caseId])).rows
    .map((d) => ({ id: d.id, sha256: hash(Buffer.from(d.content)) }));
  const history = Number((await q.query<any>(`SELECT count(*)::int AS n FROM audit_log WHERE case_id = $1`, [caseId])).rows[0].n);
  return { case: c, selectedRevision: award, contractVersions: contract?.versions ?? 0, documents: docs, historyEntries: history };
}
