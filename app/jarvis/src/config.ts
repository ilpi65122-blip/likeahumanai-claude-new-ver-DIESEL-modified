// JARVIS (VPS 2) settings. JARVIS has no database settings at all: it reaches the platform only through its API.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Reads app/.env without overriding variables already set (same file as the platform). */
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

export type FailureMode = 'none' | 'timeout_after_send' | 'refuse';

export interface JarvisConfig {
  platformUrl: string;
  tokenFile: string;
  token?: string;
  port: number;
  host: string;
  mailboxDir: string;
  samplesDir: string;
  pollMs: number;
  retryBaseMs: number;
  maxTries: number;
  crashAfter?: string;
  exitWhenIdle: boolean;
  failureMode: FailureMode;
  page: boolean;
}

export function readConfig(env = process.env): JarvisConfig {
  if (env.LIVE_MESSAGING === 'true') throw new Error('LIVE_MESSAGING is disabled until the owner authorizes it. JARVIS uses the simulated mailbox only.');
  const mode = (env.SIMULATE_SEND_FAILURE ?? 'none') as FailureMode;
  return {
    platformUrl: (env.PLATFORM_URL || `http://127.0.0.1:${env.PORT || 3000}`).replace(/\/$/, ''),
    tokenFile: path.join(appRoot, '.jarvis', 'service-token'),
    token: env.JARVIS_SERVICE_TOKEN || undefined,
    port: Number(env.JARVIS_PORT ?? 3100),
    host: env.HOST ?? '127.0.0.1',
    mailboxDir: path.resolve(appRoot, env.JARVIS_MAILBOX_DIR ?? '.jarvis/mailbox'),
    samplesDir: path.join(appRoot, 'samples'),
    pollMs: Number(env.JARVIS_POLL_MS ?? 2000),
    retryBaseMs: Number(env.JARVIS_RETRY_BASE_MS ?? 1000),
    maxTries: Math.min(Math.max(Number(env.JARVIS_MAX_TRIES ?? 5), 1), 10),
    crashAfter: env.JARVIS_CRASH_AFTER || undefined,
    exitWhenIdle: env.JARVIS_EXIT_WHEN_IDLE === 'true',
    failureMode: ['none', 'timeout_after_send', 'refuse'].includes(mode) ? mode : 'none',
    page: env.JARVIS_PAGE !== 'false',
  };
}

/** The token: JARVIS_SERVICE_TOKEN, or the file the platform writes on its first start. */
export function readToken(c: JarvisConfig): string | null {
  if (c.token) return c.token;
  if (!existsSync(c.tokenFile)) return null;
  const t = readFileSync(c.tokenFile, 'utf8').trim();
  return t.length >= 32 ? t : null;
}
