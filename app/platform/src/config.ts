import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const repoRoot = path.resolve(appRoot, '..');

/** Loads app/.env (if present) without overriding variables already set. */
export function loadEnvFile(file = path.join(appRoot, '.env')): void {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export interface Config {
  port: number;
  host: string;
  databaseUrl?: string;
  pgliteDir: string;
  cookieSecure: boolean;
  devPreview: boolean;
  seedPassword: string;
  /** Fixed "today" (YYYY-MM-DD) for tests of offer expiry. Unset: the real date (UTC). */
  fixedToday?: string;
  /** Live messaging, payments and deployment stay off until the owner authorizes them. */
  liveMessaging: false;
  payments: false;
  /** Milestone 4: the JARVIS service token (JARVIS_SERVICE_TOKEN, or generated once into app/.jarvis/service-token). */
  jarvisToken?: string;
}

export function readConfig(env = process.env): Config {
  if (env.LIVE_MESSAGING === 'true' || env.PAYMENTS === 'true') {
    throw new Error('LIVE_MESSAGING and PAYMENTS are disabled in this milestone until the owner authorizes them.');
  }
  const host = env.HOST ?? '127.0.0.1';
  const localHost = ['127.0.0.1', 'localhost', '::1'].includes(host);
  // Security review 2026-12-07: the local demo controls (Simulate as, Reset, message preview with private links)
  // never run on an address other people can reach. They stay on by default on this computer only.
  if (!localHost && env.DEV_PREVIEW === 'true') {
    throw new Error(`DEV_PREVIEW=true is refused with HOST=${host}: the local demo controls must not be reachable from other computers. Set DEV_PREVIEW=false.`);
  }
  return {
    port: Number(env.PORT ?? 3000),
    host,
    databaseUrl: env.DATABASE_URL || undefined,
    pgliteDir: path.resolve(appRoot, env.PGLITE_DIR ?? '.pglite'),
    cookieSecure: env.COOKIE_SECURE === 'true',
    devPreview: localHost && env.DEV_PREVIEW !== 'false',
    seedPassword: env.SEED_PASSWORD ?? 'Test-Only-2027!',
    fixedToday: /^\d{4}-\d{2}-\d{2}$/.test(env.DGT_TODAY ?? '') ? env.DGT_TODAY : undefined,
    liveMessaging: false,
    payments: false,
    jarvisToken: env.JARVIS_SERVICE_TOKEN || undefined,
  };
}

export const tankerImagePath = path.join(repoRoot, 'Diesel-Global-Trading-2027', 'Images', 'Blue-Hour-Tanker.png');

/** Today's date (UTC, YYYY-MM-DD): offer validity and RFQ deadlines are whole days. */
export const todayOf = (config: Pick<Config, 'fixedToday'>) => config.fixedToday ?? new Date().toISOString().slice(0, 10);

/** Local demo: JARVIS and the platform share one generated token file (ignored by Git). Never commit a token. */
export const jarvisDir = path.join(appRoot, '.jarvis');
export const jarvisTokenFile = path.join(jarvisDir, 'service-token');
