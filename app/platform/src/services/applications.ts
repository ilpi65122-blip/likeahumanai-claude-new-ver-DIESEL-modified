// Company applications: apply -> operator approves, or rejects with a reason -> applicant corrects and resubmits.
import type { Db, Queryable } from '../db.js';
import { requireOperator, type Actor } from '../authz.js';
import { conflict, HttpError, newId, newToken, notFound, sha256 } from '../security.js';
import { audit, outbox } from './audit.js';

export const COMMERCIAL_ROLES = { buyer: 'Buyer', supplier: 'Supplier', broker: 'Introducing broker' } as const;
export type CommercialRole = keyof typeof COMMERCIAL_ROLES;

export interface ApplicationInput {
  company_name: string;
  country: string;
  registration_no: string;
  website?: string;
  commercial_roles: CommercialRole[];
  contact_name: string;
  contact_email: string;
  contact_title: string;
  summary: string;
  confirm_fictional?: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function validateApplication(raw: any): ApplicationInput {
  const roles = (Array.isArray(raw?.commercial_roles) ? raw.commercial_roles : raw?.commercial_roles ? [raw.commercial_roles] : [])
    .map(String)
    .filter((r: string) => r in COMMERCIAL_ROLES);
  const input: ApplicationInput = {
    company_name: str(raw?.company_name),
    country: str(raw?.country),
    registration_no: str(raw?.registration_no),
    website: str(raw?.website) || undefined,
    commercial_roles: [...new Set(roles)] as CommercialRole[],
    contact_name: str(raw?.contact_name),
    contact_email: str(raw?.contact_email).toLowerCase(),
    contact_title: str(raw?.contact_title),
    summary: str(raw?.summary),
    confirm_fictional: raw?.confirm_fictional === true || raw?.confirm_fictional === 'on' || raw?.confirm_fictional === 'true',
  };
  const fields: Record<string, string> = {};
  const need = (key: keyof ApplicationInput, label: string, min = 2, max = 200) => {
    const v = String(input[key] ?? '');
    if (v.length < min) fields[key] = `${label} is required.`;
    else if (v.length > max) fields[key] = `${label} is too long (maximum ${max} characters).`;
  };
  need('company_name', 'Company name');
  need('country', 'Country of registration');
  need('registration_no', 'Company registration number');
  need('contact_name', 'Contact name');
  need('contact_title', 'Job title');
  need('summary', 'Trading summary', 20, 2000);
  if (input.website && input.website.length > 200) fields.website = 'Website is too long.';
  if (!EMAIL.test(input.contact_email) || input.contact_email.length > 200) fields.contact_email = 'Enter a valid work email.';
  if (!input.commercial_roles.length) fields.commercial_roles = 'Choose at least one commercial role.';
  if (!input.confirm_fictional) fields.confirm_fictional = 'Confirm that this pilot uses fictional test data only.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Please correct the highlighted fields.', 'validation', fields);
  return input;
}

const snapshot = (i: ApplicationInput) => ({
  company_name: i.company_name,
  country: i.country,
  registration_no: i.registration_no,
  website: i.website ?? null,
  commercial_roles: i.commercial_roles,
  contact_name: i.contact_name,
  contact_email: i.contact_email,
  contact_title: i.contact_title,
  summary: i.summary,
});

async function nextReference(q: Queryable): Promise<string> {
  const { rows } = await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM applications`);
  return `APP-2027-${String(Number(rows[0].n) + 1).padStart(4, '0')}`;
}

export async function submitApplication(db: Db, raw: unknown) {
  const input = validateApplication(raw);
  const token = newToken();
  const id = newId('app');
  return db.tx(async (q) => {
    const reference = await nextReference(q);
    await q.query(
      `INSERT INTO applications (id, reference, status, version, company_name, country, registration_no, website, commercial_roles,
                                 contact_name, contact_email, contact_title, summary, access_token_hash)
       VALUES ($1, $2, 'pending', 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [id, reference, input.company_name, input.country, input.registration_no, input.website ?? null, input.commercial_roles,
        input.contact_name, input.contact_email, input.contact_title, input.summary, sha256(token)],
    );
    await q.query(`INSERT INTO application_revisions (application_id, version, data) VALUES ($1, 1, $2)`, [id, JSON.stringify(snapshot(input))]);
    await audit(q, {
      actor: null, actorLabel: `Applicant · ${input.contact_name}`, entityType: 'application', entityId: id,
      action: 'submitted', priorStatus: null, newStatus: 'pending', details: { reference, version: 1 },
    });
    await outbox(q, {
      type: 'application.received', entityType: 'application', entityId: id, entityVersion: 1,
      recipientName: input.contact_name, recipientEmail: input.contact_email,
      subject: `DGT application ${reference} received`,
      body: `Dear ${input.contact_name},\n\nDiesel Global Trading received the application for ${input.company_name}. A DGT operator will review it. Use your private status link to follow the review and, if needed, correct and resubmit the application.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/apply/status/${token}`,
    });
    return { id, reference, status: 'pending' as const, version: 1, statusToken: token, statusPath: `/apply/status/${token}` };
  });
}

export interface ApplicationRow {
  id: string; reference: string; status: 'pending' | 'approved' | 'rejected'; version: number;
  company_name: string; country: string; registration_no: string; website: string | null; commercial_roles: string[];
  contact_name: string; contact_email: string; contact_title: string; summary: string;
  rejection_reason: string | null; decided_at: string | null; organization_id: string | null;
  submitted_at: string; updated_at: string; fictional: boolean;
}

const APP_COLUMNS = `id, reference, status, version, company_name, country, registration_no, website, commercial_roles, contact_name,
  contact_email, contact_title, summary, rejection_reason, decided_at, organization_id, submitted_at, updated_at, fictional`;

async function history(q: Queryable, id: string) {
  const { rows } = await q.query(
    `SELECT at, actor_label, action, prior_status, new_status, reason FROM audit_log
      WHERE entity_type = 'application' AND entity_id = $1 ORDER BY id`,
    [id],
  );
  return rows;
}

async function revisions(q: Queryable, id: string) {
  const { rows } = await q.query(`SELECT version, data, submitted_at FROM application_revisions WHERE application_id = $1 ORDER BY version`, [id]);
  return rows;
}

/** The applicant's own view, reached only through the private status link. An applicant sees its application only. */
export async function getApplicationByToken(q: Queryable, token: string) {
  const { rows } = await q.query<ApplicationRow>(`SELECT ${APP_COLUMNS} FROM applications WHERE access_token_hash = $1`, [sha256(String(token ?? ''))]);
  const app = rows[0];
  if (!app) throw notFound('This status link is not valid.');
  return { application: app, revisions: await revisions(q, app.id), history: await history(q, app.id) };
}

export async function resubmitApplication(db: Db, token: string, raw: any) {
  const input = validateApplication(raw);
  const expectedVersion = Number(raw?.expected_version);
  return db.tx(async (q) => {
    const { rows } = await q.query<ApplicationRow>(`SELECT ${APP_COLUMNS} FROM applications WHERE access_token_hash = $1 FOR UPDATE`, [sha256(String(token ?? ''))]);
    const app = rows[0];
    if (!app) throw notFound('This status link is not valid.');
    if (app.status !== 'rejected') throw conflict(`Only a rejected application can be corrected. This one is ${app.status}.`);
    if (Number.isFinite(expectedVersion) && expectedVersion !== app.version) throw conflict('This application changed since you opened it. Reload the page.');
    const version = app.version + 1;
    await q.query(
      `UPDATE applications SET status = 'pending', version = $2, company_name = $3, country = $4, registration_no = $5, website = $6,
              commercial_roles = $7, contact_name = $8, contact_email = $9, contact_title = $10, summary = $11,
              decided_by = NULL, decided_at = NULL, updated_at = now()
        WHERE id = $1`,
      [app.id, version, input.company_name, input.country, input.registration_no, input.website ?? null, input.commercial_roles,
        input.contact_name, input.contact_email, input.contact_title, input.summary],
    );
    await q.query(`INSERT INTO application_revisions (application_id, version, data) VALUES ($1, $2, $3)`, [app.id, version, JSON.stringify(snapshot(input))]);
    await audit(q, {
      actor: null, actorLabel: `Applicant · ${input.contact_name}`, entityType: 'application', entityId: app.id,
      action: 'resubmitted', priorStatus: 'rejected', newStatus: 'pending', details: { reference: app.reference, version },
    });
    await outbox(q, {
      type: 'application.resubmitted', entityType: 'application', entityId: app.id, entityVersion: version,
      recipientName: input.contact_name, recipientEmail: input.contact_email,
      subject: `DGT application ${app.reference} resubmitted (version ${version})`,
      body: `Dear ${input.contact_name},\n\nWe received the corrected application for ${input.company_name} (version ${version}). A DGT operator will review it again.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/apply/status/${token}`,
    });
    return { id: app.id, reference: app.reference, status: 'pending' as const, version };
  });
}

export async function listApplications(q: Queryable, actor: Actor | null, status?: string) {
  requireOperator(actor, 'admission.review');
  const params: unknown[] = [];
  let where = '';
  if (status && ['pending', 'approved', 'rejected'].includes(status)) {
    params.push(status);
    where = 'WHERE status = $1';
  }
  const { rows } = await q.query<ApplicationRow>(`SELECT ${APP_COLUMNS} FROM applications ${where} ORDER BY updated_at DESC`, params);
  return rows;
}

export async function getApplication(q: Queryable, actor: Actor | null, id: string) {
  requireOperator(actor, 'admission.review');
  const { rows } = await q.query<ApplicationRow>(`SELECT ${APP_COLUMNS} FROM applications WHERE id = $1`, [id]);
  if (!rows[0]) throw notFound('Application not found.');
  return { application: rows[0], revisions: await revisions(q, id), history: await history(q, id) };
}

async function lockPending(q: Queryable, id: string, expectedVersion: unknown): Promise<ApplicationRow> {
  const { rows } = await q.query<ApplicationRow>(`SELECT ${APP_COLUMNS} FROM applications WHERE id = $1 FOR UPDATE`, [id]);
  const app = rows[0];
  if (!app) throw notFound('Application not found.');
  if (app.status !== 'pending') throw conflict(`This application is already ${app.status}.`);
  const v = Number(expectedVersion);
  if (expectedVersion !== undefined && expectedVersion !== '' && Number.isFinite(v) && v !== app.version) {
    throw conflict('The applicant changed this application since you opened it. Reload and review the latest version.');
  }
  return app;
}

export async function approveApplication(db: Db, actor: Actor | null, id: string, expectedVersion?: unknown) {
  const op = requireOperator(actor, 'admission.review');
  return db.tx(async (q) => {
    const app = await lockPending(q, id, expectedVersion);
    const existing = await q.query(`SELECT 1 FROM organizations WHERE lower(name) = lower($1)`, [app.company_name]);
    if (existing.rows.length) throw conflict(`A company named "${app.company_name}" already exists. Reject the application with a reason instead.`);
    const orgId = newId('org');
    await q.query(
      `INSERT INTO organizations (id, name, country, registration_no, website, status) VALUES ($1, $2, $3, $4, $5, 'approved')`,
      [orgId, app.company_name, app.country, app.registration_no, app.website],
    );
    await q.query(
      `UPDATE applications SET status = 'approved', rejection_reason = NULL, decided_by = $2, decided_at = now(), organization_id = $3, updated_at = now() WHERE id = $1`,
      [id, op.userId, orgId],
    );
    await audit(q, { actor: op, entityType: 'application', entityId: id, action: 'approved', priorStatus: 'pending', newStatus: 'approved', details: { version: app.version, organization_id: orgId } });
    await audit(q, { actor: op, entityType: 'organization', entityId: orgId, action: 'admitted', priorStatus: null, newStatus: 'approved', details: { application: app.reference } });
    await outbox(q, {
      type: 'application.approved', entityType: 'application', entityId: id, entityVersion: app.version,
      recipientName: app.contact_name, recipientEmail: app.contact_email,
      subject: `DGT application ${app.reference} approved`,
      body: `Dear ${app.contact_name},\n\n${app.company_name} is approved for the DGT pilot. A named invitation for each person follows separately.\n\nDGT operations (local preview, not sent)`,
    });
    return { id, status: 'approved' as const, organizationId: orgId };
  });
}

export async function rejectApplication(db: Db, actor: Actor | null, id: string, reasonRaw: unknown, expectedVersion?: unknown) {
  const op = requireOperator(actor, 'admission.review');
  const reason = str(reasonRaw);
  if (reason.length < 10) throw new HttpError(422, 'Give the applicant a reason of at least 10 characters.', 'validation', { reason: 'A reason of at least 10 characters is required.' });
  if (reason.length > 1000) throw new HttpError(422, 'The reason is too long.', 'validation', { reason: 'Maximum 1000 characters.' });
  return db.tx(async (q) => {
    const app = await lockPending(q, id, expectedVersion);
    await q.query(`UPDATE applications SET status = 'rejected', rejection_reason = $2, decided_by = $3, decided_at = now(), updated_at = now() WHERE id = $1`, [id, reason, op.userId]);
    await audit(q, { actor: op, entityType: 'application', entityId: id, action: 'rejected', priorStatus: 'pending', newStatus: 'rejected', reason, details: { version: app.version } });
    await outbox(q, {
      type: 'application.rejected', entityType: 'application', entityId: id, entityVersion: app.version,
      recipientName: app.contact_name, recipientEmail: app.contact_email,
      subject: `DGT application ${app.reference} needs a correction`,
      body: `Dear ${app.contact_name},\n\nThe application for ${app.company_name} was returned with this reason:\n\n"${reason}"\n\nOpen your private status link (from the confirmation message) to correct and resubmit it.\n\nDGT operations (local preview, not sent)`,
    });
    return { id, status: 'rejected' as const, reason };
  });
}
