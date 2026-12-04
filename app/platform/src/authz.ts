// Server-side authorization. Every API request, page, export and document download goes through
// these checks: active membership (in an approved company), case access, and action permission.
import type { Queryable } from './db.js';
import { forbidden, unauthenticated } from './security.js';

export type CaseRole = 'buyer' | 'supplier' | 'seller_finance' | 'broker' | 'operator';

/** Default case permissions per case role. Stored per assignment, so an individual can differ. */
const VIEW = ['case.view', 'case.terms.view', 'case.history.view', 'case.documents.download', 'case.export', 'introduction.view'];
export const CASE_ROLE_PERMISSIONS: Record<Exclude<CaseRole, 'operator'>, string[]> = {
  // Milestone 2: the buyer invites suppliers, returns offers for correction and selects one revision.
  // Milestone 3: signs for the buyer, may replace the unsigned draft contract, accepts the delivered quantity.
  buyer: [...VIEW, 'offer.view', 'rfq.invite', 'offer.request_correction', 'offer.select',
    'contract.view', 'contract.sign', 'contract.replace', 'delivery.view', 'delivery.accept', 'invoice.view', 'payment.view'],
  // The supplier submits and revises (or withdraws) its own company's offer only.
  // Milestone 3: countersigns for the seller and records discharge evidence (winning company only).
  supplier: [...VIEW, 'offer.view', 'offer.submit', 'offer.withdraw',
    'contract.view', 'contract.sign', 'delivery.view', 'delivery.record', 'invoice.view', 'payment.view'],
  // Seller finance sees its own company's offer, but does not submit or select (milestone 3: invoicing).
  // Milestone 3: issues the cargo invoice and records bank receipt evidence (winning company only).
  seller_finance: [...VIEW, 'offer.view',
    'contract.view', 'delivery.view', 'invoice.view', 'invoice.issue', 'payment.view', 'payment.record'],
  // Introduction-only broker: no quote, contract, invoice, payment or attachment access.
  broker: ['introduction.view'],
};

/** The operator views everything on a case but takes no buyer or supplier decision. */
export const ALL_CASE_PERMISSIONS = [...VIEW, 'offer.view', 'contract.view', 'delivery.view', 'invoice.view', 'payment.view',
  // Milestone 3: the operator resolves assigned exceptions and closes the settled case. No signature, delivery or payment decision.
  'exception.resolve', 'case.close'];

/** Company-level permissions of a membership. */
export const MEMBERSHIP_PERMISSIONS = ['company.view', 'company.edit', 'company.members.view', 'rfq.create'] as const;
export const DEFAULT_MEMBER_PERMISSIONS = ['company.view', 'company.members.view'];
// Company admins may also issue requests for quotation for their company (milestone 2).
export const COMPANY_ADMIN_PERMISSIONS = ['company.view', 'company.edit', 'company.members.view', 'rfq.create'];

/** Operator (platform) permissions. Only valid with an active membership in the operator company. */
export const OPERATOR_PERMISSIONS = [
  'admission.review', 'invitation.manage', 'membership.revoke', 'organization.revoke', 'case.view_all', 'audit.view',
];

export const CASE_ROLE_LABELS: Record<CaseRole, string> = {
  buyer: 'Buyer',
  supplier: 'Supplier',
  seller_finance: 'Seller finance',
  broker: 'Introducing broker',
  operator: 'Operator',
};

export interface MembershipView {
  id: string;
  organization_id: string;
  organization_name: string;
  organization_status: 'approved' | 'revoked';
  organization_status_reason: string | null;
  is_operator_org: boolean;
  job_title: string | null;
  permissions: string[];
  status: 'active' | 'revoked';
  status_reason: string | null;
}

export interface Actor {
  userId: string;
  fullName: string;
  email: string;
  platformPermissions: string[];
  memberships: MembershipView[];
  csrfToken: string;
}

export async function loadMemberships(q: Queryable, userId: string): Promise<MembershipView[]> {
  const { rows } = await q.query<MembershipView>(
    `SELECT m.id, m.organization_id, o.name AS organization_name, o.status AS organization_status,
            o.status_reason AS organization_status_reason, o.is_operator AS is_operator_org,
            m.job_title, m.permissions, m.status, m.status_reason
       FROM memberships m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = $1 ORDER BY o.name`,
    [userId],
  );
  return rows;
}

export const isActiveMembership = (m: MembershipView) => m.status === 'active' && m.organization_status === 'approved';
export const hasActiveMembership = (a: Actor) => a.memberships.some(isActiveMembership);

export function requireActor(actor: Actor | null): Actor {
  if (!actor) throw unauthenticated();
  return actor;
}

/** Operator duties need the platform permission AND an active membership in the operator company. */
export function isOperator(actor: Actor | null, permission: string): boolean {
  if (!actor) return false;
  return actor.platformPermissions.includes(permission) && actor.memberships.some((m) => m.is_operator_org && isActiveMembership(m));
}

export function requireOperator(actor: Actor | null, permission: string): Actor {
  const a = requireActor(actor);
  if (!isOperator(a, permission)) throw forbidden('Only a DGT operator may do this.');
  return a;
}

/** Company access: an active membership in that (approved) company with the permission, or an operator. */
export function requireCompanyPermission(actor: Actor | null, organizationId: string, permission: string): Actor {
  const a = requireActor(actor);
  if (isOperator(a, 'admission.review')) return a;
  const m = a.memberships.find((x) => x.organization_id === organizationId);
  if (!m || !isActiveMembership(m) || !m.permissions.includes(permission)) {
    throw forbidden('You do not have access to this company record.');
  }
  return a;
}

export interface CaseAccess {
  caseId: string;
  role: CaseRole;
  organizationId: string;
  permissions: string[];
}

/** Case access: active, unexpired assignment + active membership in the assigned company + permission. */
export async function getCaseAccess(q: Queryable, actor: Actor | null, caseId: string): Promise<CaseAccess | null> {
  if (!actor) return null;
  if (isOperator(actor, 'case.view_all')) {
    const dgt = actor.memberships.find((m) => m.is_operator_org && isActiveMembership(m))!;
    const { rows } = await q.query('SELECT 1 FROM cases WHERE id = $1', [caseId]);
    if (!rows.length) return null;
    return { caseId, role: 'operator', organizationId: dgt.organization_id, permissions: ALL_CASE_PERMISSIONS };
  }
  const { rows } = await q.query<{ case_role: CaseRole; organization_id: string; permissions: string[] }>(
    `SELECT ca.case_role, ca.organization_id, ca.permissions
       FROM case_assignments ca
       JOIN memberships m ON m.user_id = ca.user_id AND m.organization_id = ca.organization_id
       JOIN organizations o ON o.id = ca.organization_id
      WHERE ca.case_id = $1 AND ca.user_id = $2
        AND ca.status = 'active' AND (ca.expires_at IS NULL OR ca.expires_at > now())
        AND m.status = 'active' AND o.status = 'approved'`,
    [caseId, actor.userId],
  );
  const row = rows[0];
  if (!row) return null;
  return { caseId, role: row.case_role, organizationId: row.organization_id, permissions: row.permissions };
}

export async function requireCasePermission(q: Queryable, actor: Actor | null, caseId: string, permission: string): Promise<CaseAccess> {
  const a = requireActor(actor);
  const access = await getCaseAccess(q, a, caseId);
  if (!access || !access.permissions.includes(permission)) {
    throw forbidden('You do not have access to this case record.');
  }
  return access;
}
