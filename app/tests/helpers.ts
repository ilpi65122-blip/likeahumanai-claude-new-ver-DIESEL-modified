// Test harness: a fresh database with the seed data for each test file.
// Default: PGlite in memory (PostgreSQL compiled to WebAssembly).
// Set TEST_DATABASE_URL to run the same tests against a real PostgreSQL server (its public schema is dropped and rebuilt).
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { readConfig } from '../platform/src/config.js';
import { dropAll, migrate, openPglite, openPostgres, type Db } from '../platform/src/db.js';
import { seed, SEED_ACCOUNTS, CASE_ID } from '../platform/src/seed.js';
import { buildServer } from '../platform/src/server.js';

export const PASSWORD = 'Test-Only-2027!';
export { CASE_ID, SEED_ACCOUNTS };

export const EMAILS = {
  iris: 'iris.chen@dgt.example',
  mara: 'mara.vale@deltafuels.example',
  leon: 'leon.hart@northquay.example',
  omar: 'omar.reed@northquay.example',
  eva: 'eva.noor@tideagency.example',
  tom: 'tom.ash@deltafuels.example', // revoked member (fictional test data)
  sofia: 'sofia.park@granitebay.example', // unrelated company (fictional test data)
  ines: 'ines.duarte@saltmarsh.example', // rival supplier, Saltmarsh Energy (fictional test data, milestone 2)
} as const;

export const ORG_IDS = { dgt: 'org_dgt', delta: 'org_delta', northQuay: 'org_northquay', tide: 'org_tide', granite: 'org_granite', saltmarsh: 'org_saltmarsh' } as const;
export const DOC_IDS = { rfq: 'doc_rfq', offerV1: 'doc_offer_v1', saltmarshOfferV1: 'doc_saltmarsh_offer_v1', saltmarshSpecV1: 'doc_saltmarsh_spec_v1' } as const;
export const OFFER_IDS = { northQuay: 'off_027_northquay', saltmarsh: 'off_027_saltmarsh' } as const;

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  databaseLabel: string;
  close(): Promise<void>;
}

/** `today` fixes the app's date (YYYY-MM-DD) for offer validity and deadline tests. */
export async function startTestApp(opts: { today?: string } = {}): Promise<TestApp> {
  const url = process.env.TEST_DATABASE_URL;
  const db = url ? await openPostgres(url) : await openPglite();
  if (url) await dropAll(db);
  await migrate(db);
  await seed(db, PASSWORD);
  const config = readConfig({ SEED_PASSWORD: PASSWORD, DEV_PREVIEW: 'true', ...(opts.today ? { DGT_TODAY: opts.today } : {}) } as any);
  const app = await buildServer({ db, config });
  await app.ready();
  return { app, db, databaseLabel: url ? 'PostgreSQL (TEST_DATABASE_URL)' : db.label, close: async () => { await app.close(); await db.close(); } };
}

/** A browser-like client: keeps the session cookie and sends the CSRF token on writes. */
export class Client {
  cookie?: string;
  csrf?: string;
  constructor(private app: FastifyInstance) {}

  private capture(res: LightMyRequestResponse) {
    const set = res.headers['set-cookie'];
    const list = Array.isArray(set) ? set : set ? [set] : [];
    for (const c of list) {
      const m = /^dgt_session=([^;]*)/.exec(c);
      if (m) this.cookie = m[1] ? m[1] : undefined;
    }
    return res;
  }

  async request(method: 'GET' | 'POST' | 'PATCH', url: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extraHeaders };
    if (this.cookie) headers.cookie = `dgt_session=${this.cookie}`;
    if (method !== 'GET' && this.csrf && !('x-csrf-token' in headers)) headers['x-csrf-token'] = this.csrf;
    const res = await this.app.inject({ method, url, headers, payload: body as any });
    return this.capture(res);
  }

  get(url: string, headers?: Record<string, string>) { return this.request('GET', url, undefined, headers); }
  post(url: string, body: unknown = {}, headers?: Record<string, string>) { return this.request('POST', url, body, headers); }
  patch(url: string, body: unknown = {}, headers?: Record<string, string>) { return this.request('PATCH', url, body, headers); }

  /** Signs in through POST /api/auth/signin and keeps the CSRF token from the answer. */
  async signIn(email: string, password = PASSWORD) {
    const res = await this.post('/api/auth/signin', { email, password });
    if (res.statusCode === 200) this.csrf = res.json().csrfToken;
    return res;
  }

  /** After accepting an invitation (which sets the cookie), fetch the CSRF token. */
  async refreshCsrf() {
    const res = await this.get('/api/me');
    if (res.statusCode === 200) this.csrf = res.json().csrfToken;
    return res;
  }
}

export async function signedIn(app: FastifyInstance, email: string): Promise<Client> {
  const c = new Client(app);
  const res = await c.signIn(email);
  if (res.statusCode !== 200) throw new Error(`Sign-in failed for ${email}: ${res.statusCode} ${res.body}`);
  return c;
}

/** A valid fictional application body (fictional test data). */
export function sampleApplication(overrides: Record<string, unknown> = {}) {
  return {
    company_name: 'Harbor Line Energy',
    country: 'Netherlands',
    registration_no: 'FICT-NL-7007',
    website: 'https://harborline.example',
    commercial_roles: ['supplier'],
    contact_name: 'Nina Brandt',
    contact_email: 'nina.brandt@harborline.example',
    contact_title: 'Head of trading',
    summary: 'Supplies ultra-low sulfur diesel cargoes into Rotterdam and Antwerp (fictional test data).',
    confirm_fictional: true,
    ...overrides,
  };
}
