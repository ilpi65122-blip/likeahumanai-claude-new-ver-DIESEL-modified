// Partner CRM: company profiles, memberships, revocation.
import type { Db, Queryable } from '../db.js';
import { requireCompanyPermission, requireOperator, isOperator, type Actor } from '../authz.js';
import { conflict, HttpError, notFound } from '../security.js';
import { audit } from './audit.js';

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface OrganizationRow {
  id: string; name: string; country: string; registration_no: string | null; website: string | null; phone: string | null;
  address: string | null; is_operator: boolean; status: 'approved' | 'revoked'; status_reason: string | null; fictional: boolean;
}

export interface MemberRow {
  membership_id: string; user_id: string; full_name: string; email: string; job_title: string | null;
  permissions: string[]; status: 'active' | 'revoked'; status_reason: string | null;
}

const ORG_COLUMNS = 'id, name, country, registration_no, website, phone, address, is_operator, status, status_reason, fictional';

async function members(q: Queryable, orgId: string) {
  const { rows } = await q.query<MemberRow>(
    `SELECT m.id AS membership_id, u.id AS user_id, u.full_name, u.email, m.job_title, m.permissions, m.status, m.status_reason
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = $1 ORDER BY u.full_name`,
    [orgId],
  );
  return rows;
}

export async function listOrganizations(q: Queryable, actor: Actor | null) {
  requireOperator(actor, 'admission.review');
  const { rows } = await q.query<OrganizationRow & { active_members: number; revoked_members: number }>(
    `SELECT ${ORG_COLUMNS.split(', ').map((c) => 'o.' + c).join(', ')},
            count(*) FILTER (WHERE m.status = 'active')::int AS active_members,
            count(*) FILTER (WHERE m.status = 'revoked')::int AS revoked_members
       FROM organizations o LEFT JOIN memberships m ON m.organization_id = o.id
      GROUP BY o.id ORDER BY o.is_operator DESC, o.name`,
  );
  return rows;
}

export async function getOrganization(q: Queryable, actor: Actor | null, id: string) {
  const a = requireCompanyPermission(actor, id, 'company.view');
  const org = (await q.query<OrganizationRow>(`SELECT ${ORG_COLUMNS} FROM organizations WHERE id = $1`, [id])).rows[0];
  if (!org) throw notFound('Company not found.');
  const own = a.memberships.find((m) => m.organization_id === id);
  const canSeeMembers = isOperator(a, 'admission.review') || !!own?.permissions.includes('company.members.view');
  const canEdit = isOperator(a, 'admission.review') || !!own?.permissions.includes('company.edit');
  return { organization: org, members: canSeeMembers ? await members(q, id) : null, canEdit };
}

export async function updateOrganization(db: Db, actor: Actor | null, id: string, raw: any) {
  const a = requireCompanyPermission(actor, id, 'company.edit');
  const input = { website: s(raw?.website) || null, phone: s(raw?.phone) || null, address: s(raw?.address) || null };
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) if (v && v.length > 300) fields[k] = 'Too long (maximum 300 characters).';
  if (Object.keys(fields).length) throw new HttpError(422, 'Please correct the highlighted fields.', 'validation', fields);
  return db.tx(async (q) => {
    const { rows } = await q.query(`UPDATE organizations SET website = $2, phone = $3, address = $4, updated_at = now() WHERE id = $1 RETURNING id`, [id, input.website, input.phone, input.address]);
    if (!rows.length) throw notFound('Company not found.');
    await audit(q, { actor: a, entityType: 'organization', entityId: id, action: 'profile_updated', details: input });
    return { id, ...input };
  });
}

export async function revokeMembership(db: Db, actor: Actor | null, membershipId: string, reasonRaw: unknown) {
  const op = requireOperator(actor, 'membership.revoke');
  const reason = s(reasonRaw);
  if (reason.length < 5) throw new HttpError(422, 'Give a reason of at least 5 characters.', 'validation', { reason: 'A reason is required.' });
  return db.tx(async (q) => {
    const m = (await q.query<{ user_id: string; organization_id: string; status: string; is_operator: boolean }>(
      `SELECT m.user_id, m.organization_id, m.status, o.is_operator FROM memberships m JOIN organizations o ON o.id = m.organization_id WHERE m.id = $1 FOR UPDATE OF m`,
      [membershipId],
    )).rows[0];
    if (!m) throw notFound('Membership not found.');
    if (m.is_operator) throw conflict('Operator memberships are not managed here.');
    if (m.status !== 'active') throw conflict('This membership is already revoked.');
    await q.query(`UPDATE memberships SET status = 'revoked', status_reason = $2, updated_at = now() WHERE id = $1`, [membershipId, reason]);
    await audit(q, { actor: op, entityType: 'membership', entityId: membershipId, action: 'revoked', priorStatus: 'active', newStatus: 'revoked', reason });
    const { rows } = await q.query<{ case_id: string }>(
      `UPDATE case_assignments SET status = 'revoked' WHERE user_id = $1 AND organization_id = $2 AND status = 'active' RETURNING case_id`,
      [m.user_id, m.organization_id],
    );
    for (const r of rows) {
      await audit(q, { actor: op, entityType: 'case_assignment', entityId: `${r.case_id}:${m.user_id}`, action: 'revoked', priorStatus: 'active', newStatus: 'revoked', reason, caseId: r.case_id });
    }
    return { id: membershipId, status: 'revoked' as const, caseAssignmentsRevoked: rows.length };
  });
}

export async function revokeOrganization(db: Db, actor: Actor | null, orgId: string, reasonRaw: unknown) {
  const op = requireOperator(actor, 'organization.revoke');
  const reason = s(reasonRaw);
  if (reason.length < 5) throw new HttpError(422, 'Give a reason of at least 5 characters.', 'validation', { reason: 'A reason is required.' });
  return db.tx(async (q) => {
    const org = (await q.query<{ status: string; is_operator: boolean }>(`SELECT status, is_operator FROM organizations WHERE id = $1 FOR UPDATE`, [orgId])).rows[0];
    if (!org) throw notFound('Company not found.');
    if (org.is_operator) throw conflict('The operator company cannot be revoked.');
    if (org.status !== 'approved') throw conflict('This company is already revoked.');
    await q.query(`UPDATE organizations SET status = 'revoked', status_reason = $2, updated_at = now() WHERE id = $1`, [orgId, reason]);
    await audit(q, { actor: op, entityType: 'organization', entityId: orgId, action: 'revoked', priorStatus: 'approved', newStatus: 'revoked', reason });
    return { id: orgId, status: 'revoked' as const };
  });
}
