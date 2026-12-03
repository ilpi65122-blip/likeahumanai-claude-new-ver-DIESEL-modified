// Local helpers for the acceptance tests (kept in this folder; helpers.ts is not changed).
// Expected results come from Diesel-Global-Trading-2027/CLAUDE.md and app/docs/api-contract.md.
import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import { Client, EMAILS, ORG_IDS, sampleApplication, signedIn } from '../helpers.js';

/** "/invite/<token>" or "/apply/status/<token>" -> "<token>" */
export function tokenFromPath(p: string): string {
  const parts = String(p).split('?')[0].split('/').filter(Boolean);
  return parts[parts.length - 1];
}

export function errorCode(res: { json(): any }): string | undefined {
  try {
    return res.json()?.error?.code;
  } catch {
    return undefined;
  }
}

/** Public apply; returns the 201 body. */
export async function apply(app: FastifyInstance, overrides: Record<string, unknown> = {}) {
  const res = await new Client(app).post('/api/applications', sampleApplication(overrides));
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string; reference: string; status: string; version: number; statusToken: string; statusPath: string };
}

let counter = 0;
/** Fictional test data: a new company applies and Iris approves it. Returns its organization id. */
export async function approvedCompany(app: FastifyInstance, iris?: Client) {
  counter += 1;
  const n = `${Date.now() % 100000}-${counter}`;
  const a = await apply(app, {
    company_name: `Fictional Test Co ${n}`,
    registration_no: `FICT-T-${n}`,
    contact_email: `contact.${n}@fictional-test.example`,
  });
  const op = iris ?? (await signedIn(app, EMAILS.iris));
  const res = await op.post(`/api/admin/applications/${a.id}/approve`, {});
  expect(res.statusCode, res.body).toBe(200);
  return { application: a, organizationId: res.json().organizationId as string, iris: op };
}

/** Find a membership id for a person in a company, via the operator's company view or the person's own /api/me. */
export async function membershipIdOf(app: FastifyInstance, email: string, orgId: string): Promise<string> {
  const pick = (m: any) => m?.id ?? m?.membershipId ?? m?.membership_id;
  const iris = await signedIn(app, EMAILS.iris);
  const org = await iris.get(`/api/organizations/${orgId}`);
  if (org.statusCode === 200) {
    const members: any[] = org.json().members ?? [];
    const m = members.find((x) => JSON.stringify(x).toLowerCase().includes(email.toLowerCase()));
    if (m && pick(m)) return pick(m);
  }
  const me = await (await signedIn(app, email)).get('/api/me');
  const ms: any[] = me.json().memberships ?? [];
  const m = ms.find((x) => JSON.stringify(x).includes(orgId)) ?? ms[0];
  const id = pick(m);
  if (!id) throw new Error(`No membership id found for ${email} in ${orgId}`);
  return id;
}

export { ORG_IDS };
