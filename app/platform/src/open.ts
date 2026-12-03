import type { Config } from './config.js';
import { openPglite, openPostgres, type Db } from './db.js';

/** PostgreSQL when DATABASE_URL is set; otherwise PGlite saved in PGLITE_DIR (default app/.pglite). */
export async function openDatabase(config: Config): Promise<Db> {
  return config.databaseUrl ? openPostgres(config.databaseUrl) : openPglite(config.pgliteDir);
}
