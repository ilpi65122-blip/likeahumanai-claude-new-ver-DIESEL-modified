// Shared helpers for the milestone 4 acceptance tests (JARVIS email intake, attachment checks, drafts, review, safe retries).
// Expected values come from Diesel-Global-Trading-2027/CLAUDE.md ("Two-server design", "Relational model", "MVP build order and
// acceptance checks" step 4, "People and permissions"), instruction.md ("Rules decided for this milestone") and
// app/docs/api-contract.md ("Milestone 4"). All people, companies, emails and files are fictional test data (case DGT-2027-027).
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { registerServiceToken } from '../../platform/src/services/jarvis.js';
import { emailedSpecificationPdf } from '../../platform/src/sampleEmails.js';
import { CASE_ID, EMAILS, startTestApp, type Client, type TestApp } from '../helpers.js';
import { people, type People } from './_m3.js';

/** A fictional service token for the tests only (registered by the test, as the platform does at start-up). */
export const TOKEN = 'test-only-jarvis-service-token-fictional-0123456789abcdef';
export const CASE = `/api/cases/${CASE_ID}`;
export const NQ = 'off_027_northquay';
export const SM = 'off_027_saltmarsh';
export const USER_IDS = { iris: 'usr_iris', mara: 'usr_mara', leon: 'usr_leon', omar: 'usr_omar', eva: 'usr_eva', tom: 'usr_tom', sofia: 'usr_sofia', ines: 'usr_ines' } as const;
export const b64 = (b: Buffer) => b.toString('base64');
export const specPdf = () => emailedSpecificationPdf();

export async function setup(opts: { today?: string } = {}): Promise<{ t: TestApp; p: People }> {
  const t = await startTestApp({ today: opts.today ?? '2026-12-10' });
  await registerServiceToken(t.db, TOKEN);
  const p = await people(t.app);
  return { t, p };
}

/** A request as JARVIS (service token, no cookie). */
export async function jv(app: FastifyInstance, method: 'GET' | 'POST', url: string, body?: unknown, token = TOKEN) {
  return app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as any });
}

export async function events(app: FastifyInstance, after = 0) {
  const r = await jv(app, 'GET', `/jarvis/v1/events?after=${after}&limit=200`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json().events as any[];
}

export async function seededEvent(app: FastifyInstance) {
  const e = (await events(app)).find((x) => x.type === 'case.seeded' && x.caseId === CASE_ID);
  expect(e, 'case.seeded event').toBeTruthy();
  return e;
}

export async function context(app: FastifyInstance) {
  const r = await jv(app, 'GET', `/jarvis/v1/cases/${CASE_ID}/context`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

/** The id of an offer's revision n (from the scoped case context). */
export async function revisionId(app: FastifyInstance, offerId: string, n: number) {
  const ctx = await context(app);
  const o = ctx.offers.find((x: any) => x.id === offerId);
  const r = o?.revisions.find((x: any) => x.revision === n);
  expect(r, `${offerId} v${n}`).toBeTruthy();
  return r.id as string;
}

/** JARVIS saves the "Attachment check" task on North Quay v1 (from case.seeded) with its correction draft. */
export async function attachmentCheckBody(app: FastifyInstance) {
  const ev = await seededEvent(app);
  return {
    kind: 'attachment_check', sourceEventId: ev.id, revisionId: await revisionId(app, NQ, 1), title: 'Attachment check',
    detail: 'JARVIS flagged the absent specification sheet on v1. Mara owns the decision to return or select the offer.',
    findings: [{ check: 'Specification sheet', outcome: 'not_found', text: 'North Quay v1 has no specification sheet attached.' }],
    sources: [{ type: 'event', id: ev.id, label: 'Event case.seeded' }],
    draft: { subject: `${CASE_ID}: please attach the missing specification sheet`,
      body: `Dear Leon Hart,\n\nPlease attach the missing diesel specification sheet to ${CASE_ID} and submit a new offer revision.\n\nDGT operations` },
  };
}

export async function createAttachmentCheck(app: FastifyInstance) {
  const r = await jv(app, 'POST', '/jarvis/v1/tasks', await attachmentCheckBody(app));
  expect([200, 201], r.body).toContain(r.statusCode);
  return r.json();
}

export async function queue(c: Client) {
  const r = await c.get('/api/jarvis');
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

/** The pending correction draft as Mara (its reviewer) sees it. */
export async function correctionDraft(c: Client) {
  const d = (await queue(c)).drafts.find((x: any) => x.kind === 'correction_request');
  expect(d, 'correction draft in the queue').toBeTruthy();
  return d;
}

let n = 0;
/** One simulated email for POST /jarvis/v1/inbound. */
export function email(overrides: Record<string, unknown> = {}) {
  n++;
  return {
    providerMessageId: `<m4-test-${Date.now()}-${n}@mail.simulated>`,
    from: EMAILS.leon, to: 'cases@dgt.example',
    subject: `${CASE_ID} specification sheet`,
    body: 'Please find attached the specification sheet. Price and dates unchanged. (fictional test data)',
    receivedAt: '2026-12-10T09:00:00Z',
    attachments: [{ filename: 'DGT-2027-027-specification-sheet.pdf', mimeType: 'application/pdf', contentBase64: b64(specPdf()), check: { isPdf: true, readable: true } }],
    ...overrides,
  };
}

export async function inbound(app: FastifyInstance, body: unknown) {
  return jv(app, 'POST', '/jarvis/v1/inbound', body);
}

export async function count(db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }, sql: string, params: unknown[] = []) {
  return Number((await db.query(sql, params)).rows[0].n);
}

export async function auditEntries(iris: Client) {
  const r = await iris.get('/api/admin/audit');
  expect(r.statusCode, r.body).toBe(200);
  return r.json().entries as any[];
}

export function errorCode(res: { json(): any }): string | undefined {
  try { return res.json()?.error?.code; } catch { return undefined; }
}

export async function devOutbox(c: Client) {
  const r = await c.get('/api/dev/outbox');
  expect(r.statusCode, r.body).toBe(200);
  return r.json().events as any[];
}

export { CASE_ID, EMAILS };
export type { People, TestApp };

// ---- Two real processes: the platform on a real port, JARVIS as a child process (worker tests) ----
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface LivePlatform { t: TestApp; p: People; url: string; mailbox: string; close(): Promise<void>; }

/** The platform listening on 127.0.0.1 with a free port, and an empty temporary simulated mailbox. */
export async function startLivePlatform(): Promise<LivePlatform> {
  const { t, p } = await setup();
  await t.app.listen({ port: 0, host: '127.0.0.1' });
  const addr = t.app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const mailbox = mkdtempSync(path.join(os.tmpdir(), 'dgt-m4-mailbox-'));
  return { t, p, url: `http://127.0.0.1:${port}`, mailbox, close: async () => { await t.close(); rmSync(mailbox, { recursive: true, force: true }); } };
}

const children = new Set<ReturnType<typeof spawn>>();
export function killChildren() { for (const c of children) c.kill('SIGKILL'); children.clear(); }

/** Runs `tsx jarvis/src/main.ts` once until it is idle (or crashes). Returns its exit code and output. */
export function runJarvis(live: LivePlatform, env: Record<string, string> = {}, timeoutMs = 30000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(APP_DIR, 'node_modules', '.bin', 'tsx'), ['jarvis/src/main.ts'], {
      cwd: APP_DIR,
      env: {
        ...process.env, PLATFORM_URL: live.url, JARVIS_SERVICE_TOKEN: TOKEN, JARVIS_MAILBOX_DIR: live.mailbox, JARVIS_PAGE: 'false',
        JARVIS_POLL_MS: '100', JARVIS_RETRY_BASE_MS: '10', JARVIS_EXIT_WHEN_IDLE: 'true', SIMULATE_SEND_FAILURE: 'none',
        JARVIS_MAIL_MODE: 'simulated', ...env, // never the real Gmail mailbox from a .env on this computer
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`JARVIS did not finish in ${timeoutMs} ms:\n${out}`)); }, timeoutMs);
    child.on('exit', (code) => { clearTimeout(timer); children.delete(child); resolve({ code, out }); });
    child.on('error', (e) => { clearTimeout(timer); children.delete(child); reject(e); });
  });
}

export function files(dir: string): string[] {
  try { return readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
}
