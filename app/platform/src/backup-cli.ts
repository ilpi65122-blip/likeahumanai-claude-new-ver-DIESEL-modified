// npm run backup            : saves the database and every stored file of the RUNNING platform into app/backups/backup-DATE/
// npm run restore -- FOLDER : restores that backup into a NEW, separate database and starts it on port 3200 (RESTORE_PORT).
// The working database is never touched by a restore.
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { appRoot, loadEnvFile, readConfig } from './config.js';
import { migrate, openPglite, openPostgres } from './db.js';
import { ensureJarvisToken } from './jarvisToken.js';
import { caseSummary, readBackupFolder, restoreInto, writeBackupFolder } from './backup.js';
import { buildServer } from './server.js';
import { CASE_ID } from './seed.js';

loadEnvFile();
const config = readConfig();
const [command, arg] = process.argv.slice(2);
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

if (command === 'backup') {
  const { token } = ensureJarvisToken(config);
  const url = `http://127.0.0.1:${config.port}/jarvis/v1/admin/backup`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  } catch {
    console.error(`The platform is not running at http://localhost:${config.port}. Start it with "npm start" first, then run "npm run backup" in another window.`);
    process.exit(1);
  }
  if (!res.ok) { console.error(`Backup refused: HTTP ${res.status} ${await res.text()}`); process.exit(1); }
  const dir = path.join(appRoot, 'backups', `backup-${stamp()}`);
  const manifest = await writeBackupFolder(await res.json(), dir);
  const fileCount = manifest.files.filter((f) => f.path.startsWith('files/')).length;
  console.log(`Backup saved: ${dir}\n${Object.keys(manifest.tables).length} tables, ${fileCount} stored files, SHA-256 checksums in manifest.json.`);
  console.log(`Restore it in isolation with: npm run restore -- "${dir}"`);
} else if (command === 'restore') {
  const dir = arg ? path.resolve(arg) : latestBackup();
  if (!dir || !existsSync(path.join(dir, 'manifest.json'))) { console.error('Usage: npm run restore -- FOLDER (a folder made by npm run backup).'); process.exit(1); }
  const snap = await readBackupFolder(dir); // refuses if any checksum differs
  const restoreUrl = process.env.RESTORE_DATABASE_URL || undefined;
  if (restoreUrl && restoreUrl === config.databaseUrl) { console.error('RESTORE_DATABASE_URL must be a different database from DATABASE_URL.'); process.exit(1); }
  const target = restoreUrl ? null : path.join(appRoot, 'restored', `restore-${stamp()}`);
  if (target && path.resolve(target) === path.resolve(config.pgliteDir)) { console.error('Refusing to restore over the working database.'); process.exit(1); }
  if (target) mkdirSync(path.dirname(target), { recursive: true });
  const db = restoreUrl ? await openPostgres(restoreUrl) : await openPglite(target!);
  await migrate(db);
  const counts = await restoreInto(db, snap);
  const s = await caseSummary(db, CASE_ID);
  console.log(`Restored ${Object.values(counts).reduce((a, b) => a + b, 0)} rows from ${dir}\ninto ${restoreUrl ? 'RESTORE_DATABASE_URL' : target} (a separate copy; the working database is untouched).`);
  console.log(`${CASE_ID}: ${s.case?.status ?? 'not found'} · selected revision ${s.selectedRevision ? `v${s.selectedRevision.revision}` : 'none yet'} · ${s.documents.length} documents (checksums verified) · ${s.historyEntries} history entries.`);
  const port = Number(process.env.RESTORE_PORT ?? 3200);
  const app = await buildServer({ db, config: { ...config, port } });
  await app.listen({ port, host: config.host });
  console.log(`\nRestored copy running at http://localhost:${port}/cases/${CASE_ID} (sign in again; same fictional accounts). Press Ctrl+C to stop it.`);
  const stop = async () => { await app.close(); await db.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} else {
  console.log('Usage: npm run backup | npm run restore -- FOLDER');
  process.exitCode = 1;
}

function latestBackup(): string | null {
  const root = path.join(appRoot, 'backups');
  if (!existsSync(root)) return null;
  const all = readdirSync(root).filter((d) => d.startsWith('backup-')).sort();
  return all.length ? path.join(root, all[all.length - 1]) : null;
}
