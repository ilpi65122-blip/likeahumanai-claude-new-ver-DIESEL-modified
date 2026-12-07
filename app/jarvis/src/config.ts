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

export type GmailSend = 'off' | 'test' | 'live';

export interface GmailSettings {
  address: string;
  appPassword: string;
  send: GmailSend;
  testTo: string;
  allowlist: string[];
  filter: string;
  since?: string;
  pollMs: number;
  imapHost: string;
  smtpHost: string;
}

export interface JarvisConfig {
  mailMode: 'simulated' | 'gmail';
  gmail?: GmailSettings;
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
  const mailMode = (env.JARVIS_MAIL_MODE || 'simulated').trim().toLowerCase();
  if (!['simulated', 'gmail'].includes(mailMode)) throw new Error(`JARVIS_MAIL_MODE must be "simulated" or "gmail" (it is "${mailMode}").`);
  return {
    mailMode: mailMode as 'simulated' | 'gmail',
    gmail: mailMode === 'gmail' ? readGmail(env) : undefined,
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

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Gmail settings. Errors name the setting but never print the password. */
export function readGmail(env = process.env): GmailSettings {
  const address = (env.JARVIS_GMAIL_ADDRESS || env.JARVIS_LIVE_MAILBOX || '').trim().toLowerCase();
  if (!EMAIL.test(address)) throw new Error('JARVIS_MAIL_MODE=gmail needs JARVIS_GMAIL_ADDRESS (the Gmail address JARVIS reads and sends from).');
  const appPassword = (env.JARVIS_GMAIL_APP_PASSWORD ?? '').replace(/\s+/g, '');
  if (appPassword.length !== 16) {
    throw new Error('JARVIS_MAIL_MODE=gmail needs JARVIS_GMAIL_APP_PASSWORD: the 16-letter Google app password (not your normal Gmail password). See app/SETUP-WINDOWS.md, section 5f.');
  }
  const send = (env.JARVIS_GMAIL_SEND || 'off').trim().toLowerCase() as GmailSend;
  if (!['off', 'test', 'live'].includes(send)) throw new Error(`JARVIS_GMAIL_SEND must be off, test or live (it is "${send}").`);
  const testTo = (env.JARVIS_GMAIL_TEST_TO || address).trim().toLowerCase();
  if (!EMAIL.test(testTo)) throw new Error('JARVIS_GMAIL_TEST_TO is not an email address.');
  const allowlist = (env.JARVIS_SEND_ALLOWLIST ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  for (const a of allowlist) if (!(EMAIL.test(a) || /^@[^\s@]+\.[^\s@]+$/.test(a))) throw new Error(`JARVIS_SEND_ALLOWLIST: "${a}" is not an address or @domain.`);
  if (send === 'live' && !allowlist.length) throw new Error('JARVIS_GMAIL_SEND=live needs JARVIS_SEND_ALLOWLIST: the only addresses (or @domains) JARVIS may send to.');
  const since = env.JARVIS_GMAIL_SINCE?.trim() || undefined;
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error('JARVIS_GMAIL_SINCE must be a date like 2026-12-07.');
  return {
    address, appPassword, send, testTo, allowlist, since,
    filter: env.JARVIS_GMAIL_FILTER === undefined ? 'subject:DGT' : env.JARVIS_GMAIL_FILTER.trim(),
    pollMs: Math.max(Number(env.JARVIS_GMAIL_POLL_MS ?? 60000) || 60000, 10000),
    imapHost: env.JARVIS_GMAIL_IMAP_HOST || 'imap.gmail.com',
    smtpHost: env.JARVIS_GMAIL_SMTP_HOST || 'smtp.gmail.com',
  };
}
