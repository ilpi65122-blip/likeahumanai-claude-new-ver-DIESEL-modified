// Named partner invitations: one person, one company, optional case access. Accepted through a private link
// shown in the local invitation preview (live email is disabled).
import type { Db, Queryable } from '../db.js';
import { CASE_ROLE_PERMISSIONS, COMPANY_ADMIN_PERMISSIONS, DEFAULT_MEMBER_PERMISSIONS, requireOperator, type Actor } from '../authz.js';
import { conflict, hashPassword, HttpError, newId, newToken, notFound, sha256 } from '../security.js';
import { audit, outbox } from './audit.js';
import { checkPassword, createSession } from './auth.js';

const INVITE_DAYS = 7;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export interface InvitationRow {
  id: string; organization_id: string; organization_name: string; organization_status: string;
  full_name: string; email: string; job_title: string | null; membership_permissions: string[];
  case_id: string | null; case_title: string | null; case_role: string | null;
  status: 'pending' | 'accepted' | 'revoked'; status_reason: string | null; expires_at: string; created_at: string;
  expired: boolean;
}

const INV_SELECT = `SELECT i.id, i.organization_id, o.name AS organization_name, o.status AS organization_status, i.full_name, i.email,
  i.job_title, i.membership_permissions, i.case_id, c.title AS case_title, i.case_role, i.status, i.status_reason, i.expires_at,
  i.created_at, (i.expires_at <= now()) AS expired
  FROM invitations i JOIN organizations o ON o.id = i.organization_id LEFT JOIN cases c ON c.id = i.case_id`;

export async function createInvitation(db: Db, actor: Actor | null, raw: any) {
  const op = requireOperator(actor, 'invitation.manage');
  const input = {
    organization_id: s(raw?.organization_id),
    full_name: s(raw?.full_name),
    email: s(raw?.email).toLowerCase(),
    job_title: s(raw?.job_title) || null,
    company_admin: raw?.company_admin === true || raw?.company_admin === 'on' || raw?.company_admin === 'true',
    case_id: s(raw?.case_id) || null,
    case_role: s(raw?.case_role) || null,
  };
  const fields: Record<string, string> = {};
  if (!input.organization_id) fields.organization_id = 'Choose the company.';
  if (input.full_name.length < 2 || input.full_name.length > 120) fields.full_name = 'Enter the person’s full name.';
  if (!EMAIL.test(input.email) || input.email.length > 200) fields.email = 'Enter a valid email.';
  if (input.case_id && !(input.case_role && input.case_role in CASE_ROLE_PERMISSIONS)) fields.case_role = 'Choose the case role.';
  if (!input.case_id && input.case_role) fields.case_id = 'Choose the case for this role.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Please correct the highlighted fields.', 'validation', fields);

  return db.tx(async (q) => {
    const org = (await q.query<{ id: string; name: string; status: string; is_operator: boolean }>(`SELECT id, name, status, is_operator FROM organizations WHERE id = $1`, [input.organization_id])).rows[0];
    if (!org) throw new HttpError(422, 'Unknown company.', 'validation', { organization_id: 'Unknown company.' });
    if (org.status !== 'approved') throw conflict(`${org.name} is ${org.status}. Only an approved company can receive invitations.`);
    if (org.is_operator) throw conflict('Operator accounts are not created through partner invitations.');
    if (input.case_id) {
      const c = await q.query(`SELECT 1 FROM cases WHERE id = $1`, [input.case_id]);
      if (!c.rows.length) throw new HttpError(422, 'Unknown case.', 'validation', { case_id: 'Unknown case.' });
    }
    const active = await q.query(
      `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1 AND m.organization_id = $2 AND m.status = 'active'`,
      [input.email, org.id],
    );
    if (active.rows.length) throw conflict(`${input.email} already has an active membership at ${org.name}.`);
    const pending = await q.query(`SELECT 1 FROM invitations WHERE email = $1 AND organization_id = $2 AND status = 'pending' AND expires_at > now()`, [input.email, org.id]);
    if (pending.rows.length) throw conflict(`An open invitation for ${input.email} at ${org.name} already exists. Revoke it first.`);

    const id = newId('inv');
    const token = newToken();
    const perms = input.company_admin ? COMPANY_ADMIN_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS;
    await q.query(
      `INSERT INTO invitations (id, token_hash, organization_id, full_name, email, job_title, membership_permissions, case_id, case_role, status, expires_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', now() + interval '${INVITE_DAYS} days', $10)`,
      [id, sha256(token), org.id, input.full_name, input.email, input.job_title, perms, input.case_id, input.case_role, op.userId],
    );
    await audit(q, {
      actor: op, entityType: 'invitation', entityId: id, action: 'created', priorStatus: null, newStatus: 'pending',
      caseId: input.case_id, details: { organization_id: org.id, email: input.email, case_role: input.case_role },
    });
    const caseLine = input.case_id ? `\nYou are also invited to case ${input.case_id} as ${input.case_role?.replace('_', ' ')}.` : '';
    await outbox(q, {
      type: 'invitation.email', caseId: input.case_id, entityType: 'invitation', entityId: id,
      recipientName: input.full_name, recipientEmail: input.email,
      subject: `Your invitation to the ${org.name} workspace on Diesel Global Trading`,
      body: `Dear ${input.full_name},\n\nIris Chen at DGT invited you to join the ${org.name} workspace on Diesel Global Trading.${caseLine}\n\nOpen the link to set your password and sign in. The invitation is for you only and expires in ${INVITE_DAYS} days.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/invite/${token}`,
    });
    return { id, status: 'pending' as const, invitePath: `/invite/${token}`, token };
  });
}

export async function getInvitationByToken(q: Queryable, token: string) {
  const { rows } = await q.query<InvitationRow>(`${INV_SELECT} WHERE i.token_hash = $1`, [sha256(String(token ?? ''))]);
  const inv = rows[0];
  if (!inv) throw notFound('This invitation link is not valid.');
  const existing = await q.query(`SELECT 1 FROM users WHERE email = $1`, [inv.email]);
  return { invitation: inv, existingAccount: existing.rows.length > 0 };
}

function usable(inv: InvitationRow) {
  if (inv.status === 'accepted') throw conflict('This invitation was already accepted. Sign in instead.');
  if (inv.status === 'revoked') throw new HttpError(410, 'This invitation was revoked by DGT.', 'revoked');
  if (inv.expired) throw new HttpError(410, 'This invitation has expired. Ask DGT for a new one.', 'expired');
  if (inv.organization_status !== 'approved') throw new HttpError(410, `${inv.organization_name} no longer has access.`, 'revoked');
}

export async function acceptInvitation(db: Db, token: string, raw: any) {
  const password = typeof raw?.password === 'string' ? raw.password : '';
  const confirm = typeof raw?.password_confirm === 'string' ? raw.password_confirm : '';
  // An existing account proves it is the same person with its current password, under the sign-in lockout.
  // Checked before the transaction, so a wrong password is still counted (security review 2026-12-07).
  let provenUserId: string | null = null;
  const pre = (await db.query<{ email: string }>(`SELECT i.email FROM invitations i WHERE i.token_hash = $1`, [sha256(String(token ?? ''))])).rows[0];
  if (pre) {
    const user = (await db.query<{ id: string; password_hash: string; failed_logins: number; locked_until: string | null }>(
      `SELECT id, password_hash, failed_logins, locked_until FROM users WHERE email = $1`, [pre.email])).rows[0];
    if (user) {
      const { rows } = await db.query<InvitationRow>(`${INV_SELECT} WHERE i.token_hash = $1`, [sha256(String(token ?? ''))]);
      usable(rows[0]);
      if (!(await checkPassword(db, user, password))) {
        throw new HttpError(422, 'Enter the current password of your existing DGT account.', 'validation', { password: 'Password not correct.' });
      }
      provenUserId = user.id;
    }
  }
  return db.tx(async (q) => {
    const { rows } = await q.query<InvitationRow>(`${INV_SELECT} WHERE i.token_hash = $1 FOR UPDATE OF i`, [sha256(String(token ?? ''))]);
    const inv = rows[0];
    if (!inv) throw notFound('This invitation link is not valid.');
    usable(inv);
    const existing = (await q.query<{ id: string; password_hash: string; full_name: string }>(`SELECT id, password_hash, full_name FROM users WHERE email = $1`, [inv.email])).rows[0];
    let userId: string;
    if (existing) {
      // The address already has an account: prove it is the same person before adding the membership.
      if (existing.id !== provenUserId) {
        throw new HttpError(422, 'Enter the current password of your existing DGT account.', 'validation', { password: 'Password not correct.' });
      }
      userId = existing.id;
    } else {
      const fields: Record<string, string> = {};
      if (password.length < 12) fields.password = 'Use at least 12 characters.';
      if (password.length > 200) fields.password = 'Too long.';
      if (password !== confirm) fields.password_confirm = 'The passwords do not match.';
      if (Object.keys(fields).length) throw new HttpError(422, 'Please correct the highlighted fields.', 'validation', fields);
      userId = newId('usr');
      await q.query(`INSERT INTO users (id, full_name, email, password_hash) VALUES ($1, $2, $3, $4)`, [userId, inv.full_name, inv.email, await hashPassword(password)]);
    }
    const actorLabel = `${inv.full_name} (invited)`;
    const prior = (await q.query<{ id: string; status: string }>(`SELECT id, status FROM memberships WHERE user_id = $1 AND organization_id = $2`, [userId, inv.organization_id])).rows[0];
    let membershipId: string;
    if (prior) {
      membershipId = prior.id;
      await q.query(`UPDATE memberships SET status = 'active', status_reason = NULL, permissions = $2, job_title = $3, updated_at = now() WHERE id = $1`, [prior.id, inv.membership_permissions, inv.job_title]);
      await audit(q, { actor: null, actorLabel, entityType: 'membership', entityId: prior.id, action: 'reinstated_by_invitation', priorStatus: prior.status, newStatus: 'active' });
    } else {
      membershipId = newId('mem');
      await q.query(
        `INSERT INTO memberships (id, user_id, organization_id, job_title, permissions, status) VALUES ($1, $2, $3, $4, $5, 'active')`,
        [membershipId, userId, inv.organization_id, inv.job_title, inv.membership_permissions],
      );
      await audit(q, { actor: null, actorLabel, entityType: 'membership', entityId: membershipId, action: 'created', priorStatus: null, newStatus: 'active' });
    }
    if (inv.case_id && inv.case_role) {
      const perms = CASE_ROLE_PERMISSIONS[inv.case_role as keyof typeof CASE_ROLE_PERMISSIONS];
      await q.query(
        `INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'active')
         ON CONFLICT (case_id, user_id) DO UPDATE SET organization_id = EXCLUDED.organization_id, case_role = EXCLUDED.case_role,
           permissions = EXCLUDED.permissions, status = 'active'`,
        [newId('asg'), inv.case_id, userId, inv.organization_id, inv.case_role, perms],
      );
      await audit(q, { actor: null, actorLabel, entityType: 'case_assignment', entityId: `${inv.case_id}:${userId}`, action: 'granted', newStatus: 'active', caseId: inv.case_id, details: { case_role: inv.case_role } });
    }
    await q.query(`UPDATE invitations SET status = 'accepted', accepted_user_id = $2, updated_at = now() WHERE id = $1`, [inv.id, userId]);
    await audit(q, { actor: null, actorLabel, entityType: 'invitation', entityId: inv.id, action: 'accepted', priorStatus: 'pending', newStatus: 'accepted', caseId: inv.case_id });
    const sessionToken = await createSession(q, userId);
    return { userId, membershipId, sessionToken };
  });
}

export async function listInvitations(q: Queryable, actor: Actor | null) {
  requireOperator(actor, 'invitation.manage');
  const { rows } = await q.query<InvitationRow>(`${INV_SELECT} ORDER BY i.created_at DESC`);
  return rows;
}

export async function revokeInvitation(db: Db, actor: Actor | null, id: string, reasonRaw: unknown) {
  const op = requireOperator(actor, 'invitation.manage');
  const reason = s(reasonRaw);
  if (reason.length < 5) throw new HttpError(422, 'Give a reason of at least 5 characters.', 'validation', { reason: 'A reason is required.' });
  return db.tx(async (q) => {
    const inv = (await q.query<{ status: string; case_id: string | null }>(`SELECT status, case_id FROM invitations WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!inv) throw notFound('Invitation not found.');
    if (inv.status !== 'pending') throw conflict(`This invitation is already ${inv.status}.`);
    await q.query(`UPDATE invitations SET status = 'revoked', status_reason = $2, updated_at = now() WHERE id = $1`, [id, reason]);
    await audit(q, { actor: op, entityType: 'invitation', entityId: id, action: 'revoked', priorStatus: 'pending', newStatus: 'revoked', reason, caseId: inv.case_id });
    return { id, status: 'revoked' as const };
  });
}
