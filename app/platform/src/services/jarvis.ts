// Milestone 4: the platform side of JARVIS (VPS 2). JARVIS has no database access. It calls the scoped JARVIS API
// (routes/jarvis.ts) with its service token; people review its drafts here. Every "exactly once" rule is a unique key
// in migration 004, so a replay, a retry or a second click returns the record that already exists.
import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db.js';
import { getCaseAccess, isActiveMembership, isOperator, requireActor, requireOperator, type Actor, type CaseAccess } from '../authz.js';
import { audit, outbox } from './audit.js';
import { conflict, forbidden, HttpError, newId, notFound, sha256, unauthenticated } from '../security.js';

export const JARVIS_USER_ID = 'usr_jarvis';
export const JARVIS_LABEL = 'JARVIS · service account';
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** After this long without a heartbeat the JARVIS screen says "offline". */
export const OFFLINE_AFTER_MS = 60_000;

const CASE_ID_RE = /\bDGT-\d{4}-(?:\d{3}|P\d{2})\b/g; // milestone 5: pilot cases DGT-2027-P01
const SELLER_SIDE = new Set(['supplier', 'seller_finance']);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const validation = (fields: Record<string, string>, message = 'Please correct the highlighted fields.') => new HttpError(422, message, 'validation', fields);
const bad = (message: string) => new HttpError(400, message, 'bad_request');

/* ---------------- service token ---------------- */

export async function registerServiceToken(q: Queryable, token: string, label = 'JARVIS worker', opts: { replace?: boolean } = {}): Promise<void> {
  // Security review 2026-12-07: at start-up the current token is the only one. A changed JARVIS_SERVICE_TOKEN
  // (rotation after a leak) stops the old token at once instead of leaving it valid for ever.
  if (opts.replace) await q.query(`DELETE FROM service_tokens WHERE user_id = $1 AND token_hash <> $2`, [JARVIS_USER_ID, sha256(token)]);
  await q.query(`INSERT INTO service_tokens (token_hash, user_id, label) VALUES ($1, $2, $3) ON CONFLICT (token_hash) DO NOTHING`,
    [sha256(token), JARVIS_USER_ID, label]);
}

/** The JARVIS routes accept only a valid service token (Authorization: Bearer ...). */
export async function requireService(q: Queryable, authorization: string | undefined): Promise<void> {
  const m = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
  if (!m) throw unauthenticated();
  const { rows } = await q.query(`SELECT 1 FROM service_tokens WHERE token_hash = $1 AND user_id = $2`, [sha256(m[1]), JARVIS_USER_ID]);
  if (!rows.length) throw new HttpError(401, 'Unknown service token.', 'unauthenticated');
}

/* ---------------- people and access, checked again at each step ---------------- */

interface UserAccess { userId: string; fullName: string; email: string; role: string; organizationId: string; organizationName: string; }

/** A person's current access to a case (active, unexpired assignment, active membership, approved company), or operator. */
export async function userCaseAccess(q: Queryable, userId: string, caseId: string): Promise<UserAccess | null> {
  const a = (await q.query<UserAccess>(
    `SELECT u.id AS "userId", u.full_name AS "fullName", u.email, ca.case_role AS role, ca.organization_id AS "organizationId", o.name AS "organizationName"
       FROM case_assignments ca
       JOIN users u ON u.id = ca.user_id
       JOIN memberships m ON m.user_id = ca.user_id AND m.organization_id = ca.organization_id
       JOIN organizations o ON o.id = ca.organization_id
      WHERE ca.case_id = $1 AND ca.user_id = $2 AND ca.status = 'active' AND (ca.expires_at IS NULL OR ca.expires_at > now())
        AND m.status = 'active' AND o.status = 'approved'`, [caseId, userId])).rows[0];
  if (a) return a;
  const op = (await q.query<UserAccess>(
    `SELECT u.id AS "userId", u.full_name AS "fullName", u.email, 'operator' AS role, o.id AS "organizationId", o.name AS "organizationName"
       FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id
      WHERE u.id = $1 AND o.is_operator AND o.status = 'approved' AND m.status = 'active' AND 'case.view_all' = ANY(u.platform_permissions)`, [userId])).rows[0];
  return op ?? null;
}

async function firstOperator(q: Queryable): Promise<string | null> {
  return (await q.query<{ id: string }>(
    `SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id
      WHERE o.is_operator AND o.status = 'approved' AND m.status = 'active' AND 'case.view_all' = ANY(u.platform_permissions) ORDER BY u.id LIMIT 1`)).rows[0]?.id ?? null;
}

const actorLabel = (a: Actor) => {
  const m = a.memberships.find(isActiveMembership);
  return m ? `${a.fullName} · ${m.organization_name}` : a.fullName;
};

/* ---------------- event queue ---------------- */

export async function listEvents(q: Queryable, after: unknown, limit: unknown) {
  const state = (await q.query<{ cursor_seq: string }>(`SELECT cursor_seq FROM jarvis_state WHERE id = 'jarvis'`)).rows[0];
  const from = after !== undefined && after !== '' && /^\d+$/.test(String(after)) ? Number(after) : Number(state?.cursor_seq ?? 0);
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const { rows } = await q.query(
    `SELECT id, seq::text AS seq, type, case_id AS "caseId", case_version AS "caseVersion", entity_type AS "entityType", entity_id AS "entityId",
            entity_version AS "entityVersion", internal, created_at AS "createdAt"
       FROM outbox_events WHERE seq > $1 ORDER BY seq LIMIT $2`, [from, n]);
  return { cursor: String(from), events: rows.map((r: any) => ({ ...r, seq: Number(r.seq) })) };
}

/** Acknowledges a handled event once: one audit entry per handled event, never two. */
export async function ackEvent(db: Db, eventId: string, body: unknown) {
  const result = str((body as any)?.result) || 'handled';
  return db.tx(async (q) => {
    const e = (await q.query<{ id: string; seq: string; type: string; case_id: string | null; case_version: number | null }>(
      `SELECT id, seq::text AS seq, type, case_id, case_version FROM outbox_events WHERE id = $1`, [eventId])).rows[0];
    if (!e) throw notFound('Event not found.');
    const ins = await q.query(`INSERT INTO jarvis_event_acks (event_id, seq, result) VALUES ($1, $2, $3) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [e.id, e.seq, result.slice(0, 200)]);
    if (ins.rows.length) {
      await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_event', entityId: e.id, action: 'event_handled',
        caseId: e.case_id, caseVersion: e.case_version, details: { type: e.type, seq: Number(e.seq), result } });
    }
    await q.query(`UPDATE jarvis_state SET cursor_seq = GREATEST(cursor_seq, $1) WHERE id = 'jarvis'`, [e.seq]);
    return { eventId: e.id, seq: Number(e.seq), duplicate: ins.rows.length === 0 };
  });
}

/** How JARVIS reports its mailbox: simulated folders (default) or the real Gmail mailbox, with sending off, test-only or live. */
export const MAIL_MODES = ['simulated', 'gmail-receive', 'gmail-test', 'gmail-live'];

export async function heartbeat(q: Queryable, body: unknown) {
  const info = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  await q.query(`UPDATE jarvis_state SET last_heartbeat = now(), worker_info = $1 WHERE id = 'jarvis'`, [JSON.stringify({
    version: str(info.version).slice(0, 40), provider: str(info.provider).slice(0, 80), failureMode: str(info.failureMode).slice(0, 40),
    mailMode: MAIL_MODES.includes(str(info.mailMode)) ? str(info.mailMode) : 'simulated',
  })]);
  return { ok: true };
}

export async function jarvisStatus(q: Queryable, now = Date.now()) {
  const s = (await q.query<{ cursor_seq: string; last_heartbeat: Date | null; worker_info: any }>(`SELECT cursor_seq::text, last_heartbeat, worker_info FROM jarvis_state WHERE id = 'jarvis'`)).rows[0];
  const last = s?.last_heartbeat ? new Date(s.last_heartbeat) : null;
  const online = !!last && now - last.getTime() < OFFLINE_AFTER_MS;
  const waiting = Number((await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM outbox_events WHERE seq > $1`, [s?.cursor_seq ?? 0])).rows[0].n);
  return { online, lastHeartbeat: last, cursor: Number(s?.cursor_seq ?? 0), waitingEvents: waiting, worker: s?.worker_info ?? {} };
}

/* ---------------- what JARVIS may read ---------------- */

/** The case as JARVIS needs it: status, owner, next action, terms and the offer revisions. No money records or bank details. */
export async function caseContext(q: Queryable, caseId: string) {
  const c = (await q.query<any>(`SELECT id, status, version, responsible_user_id, responsible_label, next_action_title, product, quantity_t, destination,
                                        window_from::text AS window_from, window_to::text AS window_to FROM cases WHERE id = $1`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  const rfq = (await q.query<any>(`SELECT id, status, created_by, buyer_organization_id FROM rfqs WHERE case_id = $1`, [caseId])).rows[0] ?? null;
  const offers = (await q.query<any>(`SELECT o.id, o.organization_id, org.name AS organization_name, o.status, o.current_revision
                                        FROM offers o JOIN organizations org ON org.id = o.organization_id WHERE o.case_id = $1 ORDER BY o.created_at`, [caseId])).rows;
  for (const o of offers) {
    o.revisions = (await q.query<any>(`SELECT id, revision, price::text AS price, currency, delivery_basis, freight, valid_until::text AS valid_until, payment_terms,
                                               spec_document_id, submitted_by FROM offer_revisions WHERE offer_id = $1 ORDER BY revision`, [o.id])).rows;
  }
  const award = (await q.query<any>(`SELECT revision_id FROM awards WHERE case_id = $1`, [caseId])).rows[0] ?? null;
  const people = (await q.query<any>(`SELECT ca.user_id, u.full_name, ca.case_role, ca.organization_id FROM case_assignments ca JOIN users u ON u.id = ca.user_id
                                       WHERE ca.case_id = $1 AND ca.status = 'active' ORDER BY ca.user_id`, [caseId])).rows;
  const responsible = c.responsible_user_id ? (await q.query<any>(`SELECT id, full_name FROM users WHERE id = $1`, [c.responsible_user_id])).rows[0] ?? null : null;
  return {
    case: { id: c.id, status: c.status, version: c.version, responsibleUserId: c.responsible_user_id, responsibleName: responsible?.full_name ?? null,
      responsibleLabel: c.responsible_label, nextAction: c.next_action_title, product: c.product, quantity: c.quantity_t, destination: c.destination,
      windowFrom: c.window_from, windowTo: c.window_to },
    rfq: rfq ? { id: rfq.id, status: rfq.status, buyerUserId: rfq.created_by, buyerOrganizationId: rfq.buyer_organization_id } : null,
    offers: offers.map((o) => ({ id: o.id, organizationId: o.organization_id, organizationName: o.organization_name, status: o.status, currentRevision: o.current_revision,
      revisions: o.revisions.map((r: any) => ({ id: r.id, revision: r.revision, price: r.price, currency: r.currency, deliveryBasis: r.delivery_basis, freight: r.freight,
        validUntil: r.valid_until, paymentTerms: r.payment_terms, specDocumentId: r.spec_document_id, submittedBy: r.submitted_by })) })),
    awardRevisionId: award?.revision_id ?? null,
    people: people.map((p) => ({ userId: p.user_id, name: p.full_name, role: p.case_role, organizationId: p.organization_id })),
  };
}

/** JARVIS may open offer specification sheets only (the files it checks), never contracts, invoices or bank statements. */
export async function documentForJarvis(q: Queryable, docId: string) {
  const d = (await q.query<any>(`SELECT d.id, d.case_id, d.filename, d.mime_type, d.content FROM documents d
                                  WHERE d.id = $1 AND EXISTS (SELECT 1 FROM offer_revisions r WHERE r.spec_document_id = d.id)`, [docId])).rows[0];
  if (!d) throw forbidden('JARVIS may open offer specification sheets only.');
  const content = Buffer.from(d.content);
  return { id: d.id, caseId: d.case_id, filename: d.filename, mimeType: d.mime_type, sha256: createHash('sha256').update(content).digest('hex'), contentBase64: content.toString('base64') };
}

export async function emailForJarvis(q: Queryable, emailId: string) {
  const e = (await q.query<any>(`SELECT id, provider_message_id, from_address, subject, body, status, case_id, sender_user_id, sender_organization_id, received_at
                                  FROM inbound_emails WHERE id = $1`, [emailId])).rows[0];
  if (!e) throw notFound('Email not found.');
  const atts = (await q.query<any>(`SELECT id, position, filename, mime_type, size_bytes, sha256, content, check_result FROM inbound_attachments WHERE email_id = $1 ORDER BY position`, [emailId])).rows;
  return {
    id: e.id, providerMessageId: e.provider_message_id, from: e.from_address, subject: e.subject, body: e.body, status: e.status, caseId: e.case_id,
    senderUserId: e.sender_user_id, senderOrganizationId: e.sender_organization_id, receivedAt: e.received_at,
    attachments: atts.map((a) => ({ id: a.id, position: a.position, filename: a.filename, mimeType: a.mime_type, size: a.size_bytes, sha256: a.sha256,
      check: a.check_result, contentBase64: Buffer.from(a.content).toString('base64') })),
  };
}

/* ---------------- email intake (inbox agent) ---------------- */

interface InboundAttachmentIn { filename: string; mimeType: string; content: Buffer; check: Record<string, unknown>; }

function parseInbound(body: unknown) {
  const b = (body ?? {}) as Record<string, any>;
  const fields: Record<string, string> = {};
  const providerMessageId = str(b.providerMessageId);
  const from = str(b.from).toLowerCase();
  const to = str(b.to) || 'cases@dgt.example';
  const subject = str(b.subject);
  const text = typeof b.body === 'string' ? b.body : '';
  if (providerMessageId.length < 3 || providerMessageId.length > 300) fields.providerMessageId = 'Required (3 to 300 characters).';
  if (!/^[^\s@]+@[^\s@]+$/.test(from) || from.length > 320) fields.from = 'A sender address is required.';
  if (subject.length > 500) fields.subject = 'Subject too long.';
  if (text.length > 100_000) fields.body = 'Body too long.';
  const attachments: InboundAttachmentIn[] = [];
  const list = Array.isArray(b.attachments) ? b.attachments : [];
  if (list.length > 10) fields.attachments = 'At most 10 attachments.';
  for (const a of list.slice(0, 10)) {
    const content = Buffer.from(str(a?.contentBase64), 'base64');
    attachments.push({ filename: str(a?.filename).slice(0, 255) || 'attachment', mimeType: str(a?.mimeType).slice(0, 100) || 'application/octet-stream',
      content, check: a?.check && typeof a.check === 'object' ? a.check : {} });
  }
  const receivedAt = b.receivedAt && !Number.isNaN(new Date(b.receivedAt).getTime()) ? new Date(b.receivedAt) : new Date();
  if (Object.keys(fields).length) throw validation(fields);
  // JARVIS says false only for mail it read from the real Gmail mailbox.
  return { providerMessageId, from, to, subject, body: text, receivedAt, attachments, simulated: b.simulated !== false };
}

/** Problems with an attachment that make an email ambiguous. The platform checks size and PDF form itself, whatever JARVIS says. */
function attachmentProblems(a: InboundAttachmentIn): string[] {
  const out: string[] = [];
  if (!a.content.length) out.push(`${a.filename}: the file is empty`);
  else if (a.content.length > MAX_ATTACHMENT_BYTES) out.push(`${a.filename}: larger than 10 MB`);
  else if (a.content.subarray(0, 5).toString('latin1') !== '%PDF-') out.push(`${a.filename}: not a PDF file`);
  else if (a.check.readable === false) out.push(`${a.filename}: the PDF could not be read`);
  return out;
}

/**
 * Stores one simulated email (once per provider message ID) and decides: a verified sender on exactly one case goes to
 * that case; anything else goes to manual review for the operator. Nothing in an email changes an offer or a status.
 */
export async function recordInbound(db: Db, body: unknown) {
  const m = parseInbound(body);
  return db.tx(async (q) => {
    const existing = (await q.query<any>(`SELECT id, status, case_id, review_reason FROM inbound_emails WHERE provider_message_id = $1`, [m.providerMessageId])).rows[0];
    if (existing) return { emailId: existing.id, status: existing.status, caseId: existing.case_id, reason: existing.review_reason, duplicate: true };

    const reasons: string[] = [];
    const sender = (await q.query<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1 AND id <> $2`, [m.from, JARVIS_USER_ID])).rows[0];
    const ids = [...new Set(`${m.subject}\n${m.body}`.match(CASE_ID_RE) ?? [])];
    let caseId: string | null = null;
    let access: UserAccess | null = null;
    if (!sender) reasons.push('Unknown sender: the address does not belong to a partner account.');
    if (ids.length === 0) reasons.push('No case ID (DGT-YYYY-NNN) in the subject or text.');
    else if (ids.length > 1) reasons.push(`More than one case ID (${ids.join(', ')}): the case is ambiguous.`);
    else {
      const exists = (await q.query(`SELECT 1 FROM cases WHERE id = $1`, [ids[0]])).rows.length > 0;
      if (sender) access = exists ? await userCaseAccess(q, sender.id, ids[0]) : null;
      if (sender && (!access || !['buyer', 'supplier', 'seller_finance'].includes(access.role))) {
        // Same reason whether or not the case exists: a sender is never told which cases exist.
        reasons.push('The sender has no active membership and assignment on the case named in the email.');
        access = null;
      } else if (access) caseId = ids[0];
    }
    const problems = m.attachments.flatMap(attachmentProblems);
    if (problems.length) reasons.push(`Ambiguous attachment: ${problems.join('; ')}.`);
    const matched = reasons.length === 0 && !!caseId && !!access;
    const emailId = newId('eml');
    await q.query(`INSERT INTO inbound_emails (id, provider_message_id, from_address, to_address, subject, body, received_at, status, review_reason,
                                               case_id, sender_user_id, sender_organization_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [emailId, m.providerMessageId, m.from, m.to, m.subject, m.body, m.receivedAt, matched ? 'matched' : 'manual_review', matched ? null : reasons.join(' '),
        matched ? caseId : null, matched ? access!.userId : null, matched ? access!.organizationId : null]);
    let i = 0;
    for (const a of m.attachments) {
      i++;
      await q.query(`INSERT INTO inbound_attachments (id, email_id, position, filename, mime_type, size_bytes, sha256, content, check_result)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [newId('att'), emailId, i, a.filename, a.mimeType, a.content.length, createHash('sha256').update(a.content).digest('hex'), a.content,
          JSON.stringify({ ...a.check, platformProblems: attachmentProblems(a) })]);
    }
    await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'inbound_email', entityId: emailId,
      action: matched ? 'email_matched' : 'email_to_manual_review', newStatus: matched ? 'matched' : 'manual_review', reason: matched ? null : reasons.join(' '),
      caseId: matched ? caseId : null, details: { provider_message_id: m.providerMessageId, from: m.from, attachments: m.attachments.length, simulated: m.simulated } });
    if (matched) {
      await outbox(q, { type: 'inbound.matched', caseId, entityType: 'inbound_email', entityId: emailId, subject: 'Internal event: email matched to a case',
        body: 'Internal event for JARVIS (not a message).', internal: true });
    }
    return { emailId, status: matched ? 'matched' : 'manual_review', caseId: matched ? caseId : null, reason: matched ? null : reasons.join(' '), duplicate: false };
  });
}

async function lockEmail(q: Queryable, emailId: string, expectedVersion: unknown) {
  const e = (await q.query<any>(`SELECT * FROM inbound_emails WHERE id = $1 FOR UPDATE`, [emailId])).rows[0];
  if (!e) throw notFound('Email not found.');
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '' && Number(expectedVersion) !== e.version) {
    throw conflict('This item changed since you opened it. Reload the page.');
  }
  if (e.status !== 'manual_review') throw conflict('This email is no longer waiting for manual review.');
  return e;
}

/** The operator links a manual-review email to a case and a sender; it then continues like a verified email. */
export async function linkInbound(db: Db, actor: Actor | null, emailId: string, body: unknown) {
  const a = requireOperator(actor, 'case.view_all');
  const b = (body ?? {}) as Record<string, unknown>;
  const caseId = str(b.case_id), userId = str(b.sender_user_id), note = str(b.note);
  return db.tx(async (q) => {
    const e = await lockEmail(q, emailId, b.expected_version);
    const fields: Record<string, string> = {};
    if (!caseId) fields.case_id = 'Choose the case.';
    if (!userId) fields.sender_user_id = 'Choose the sender.';
    if (note.length > 1000) fields.note = 'Keep the note under 1,000 characters.';
    if (Object.keys(fields).length) throw validation(fields);
    const access = await userCaseAccess(q, userId, caseId);
    if (!access || !['buyer', 'supplier', 'seller_finance'].includes(access.role)) {
      throw validation({ sender_user_id: 'This person has no active buyer or supplier-side assignment on that case.' });
    }
    await q.query(`UPDATE inbound_emails SET status = 'matched', case_id = $2, sender_user_id = $3, sender_organization_id = $4, resolved_by = $5,
                          resolved_at = now(), resolution_note = $6, version = version + 1 WHERE id = $1`,
      [emailId, caseId, userId, access.organizationId, a.userId, note || `Linked by ${a.fullName}.`]);
    await audit(q, { actor: a, actorLabel: actorLabel(a), entityType: 'inbound_email', entityId: emailId, action: 'email_linked',
      priorStatus: 'manual_review', newStatus: 'matched', reason: note || null, caseId, details: { sender_user_id: userId, from: e.from_address } });
    await outbox(q, { type: 'inbound.matched', caseId, entityType: 'inbound_email', entityId: emailId, subject: 'Internal event: email linked to a case',
      body: 'Internal event for JARVIS (not a message).', internal: true });
    return { emailId, status: 'matched', caseId };
  });
}

export async function dismissInbound(db: Db, actor: Actor | null, emailId: string, body: unknown) {
  const a = requireOperator(actor, 'case.view_all');
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason);
  return db.tx(async (q) => {
    await lockEmail(q, emailId, b.expected_version);
    if (reason.length < 5 || reason.length > 1000) throw validation({ reason: 'Give a reason (5 to 1,000 characters).' });
    await q.query(`UPDATE inbound_emails SET status = 'dismissed', resolved_by = $2, resolved_at = now(), resolution_note = $3, version = version + 1 WHERE id = $1`,
      [emailId, a.userId, reason]);
    await audit(q, { actor: a, actorLabel: actorLabel(a), entityType: 'inbound_email', entityId: emailId, action: 'email_dismissed',
      priorStatus: 'manual_review', newStatus: 'dismissed', reason });
    return { emailId, status: 'dismissed' };
  });
}

/* ---------------- tasks and drafts (document and operations agents) ---------------- */

const TASK_KINDS = ['attachment_check', 'revision_comparison', 'evidence_received', 'case_handoff', 'queue_clear'] as const;
type TaskKind = typeof TASK_KINDS[number];
const DRAFT_FOR: Record<TaskKind, string | null> = {
  attachment_check: 'correction_request', revision_comparison: 'revision_comparison', evidence_received: 'evidence_received', case_handoff: 'case_handoff', queue_clear: null,
};
const AGENT_FOR: Record<TaskKind, 'inbox' | 'document' | 'operations'> = {
  attachment_check: 'document', revision_comparison: 'document', evidence_received: 'inbox', case_handoff: 'operations', queue_clear: 'operations',
};

function cleanList(v: unknown, max = 30) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, max).map((x) => {
    const o: Record<string, string> = {};
    for (const [k, val] of Object.entries((x ?? {}) as Record<string, unknown>)) if (['check', 'outcome', 'text', 'type', 'id', 'label', 'href'].includes(k)) o[k] = str(val).slice(0, 500);
    return o;
  });
}

/**
 * JARVIS saves a task and, where the rule allows, one draft for a human reviewer. The platform decides the source key,
 * who may see the task and who reviews the draft; JARVIS only proposes the audience and the text.
 * A replay returns the existing task and draft (duplicate: true) and writes nothing.
 */
export async function createTask(db: Db, body: unknown) {
  const b = (body ?? {}) as Record<string, any>;
  const kind = str(b.kind) as TaskKind;
  if (!TASK_KINDS.includes(kind)) throw validation({ kind: 'Unknown task kind.' });
  const title = str(b.title).slice(0, 200), detail = str(b.detail).slice(0, 2000);
  if (!title || !detail) throw validation({ title: 'Title and detail are required.' });
  return db.tx(async (q) => {
    const event = b.sourceEventId ? (await q.query<any>(`SELECT id, case_id, case_version, type FROM outbox_events WHERE id = $1`, [str(b.sourceEventId)])).rows[0] : null;
    if (b.sourceEventId && !event) throw notFound('Source event not found.');
    const email = b.sourceEmailId ? (await q.query<any>(`SELECT id, case_id, status, sender_user_id, sender_organization_id FROM inbound_emails WHERE id = $1`, [str(b.sourceEmailId)])).rows[0] : null;
    if (b.sourceEmailId && !email) throw notFound('Source email not found.');
    const caseId = event?.case_id ?? email?.case_id ?? null;
    if (!caseId) throw bad('A task needs a source event or a matched email on a case.');
    const c = (await q.query<any>(`SELECT id, status, version, responsible_user_id FROM cases WHERE id = $1`, [caseId])).rows[0];
    const rfq = (await q.query<any>(`SELECT created_by, buyer_organization_id FROM rfqs WHERE case_id = $1`, [caseId])).rows[0] ?? null;

    let sourceKey: string, buyerVisible = false, ownerOrg: string | null = null, reviewer: string | null = null, audience: string | null = null;
    const draftKind = DRAFT_FOR[kind];
    if (kind === 'attachment_check' || kind === 'revision_comparison') {
      if (!event) throw bad('This task needs a source event.');
      const rev = (await q.query<any>(`SELECT r.id, r.revision, r.spec_document_id, r.submitted_by, o.organization_id, o.status AS offer_status FROM offer_revisions r
                                         JOIN offers o ON o.id = r.offer_id WHERE r.id = $1 AND o.case_id = $2`, [str(b.revisionId), caseId])).rows[0];
      if (!rev) throw notFound('Offer revision not found on this case.');
      sourceKey = `rev:${rev.id}`;
      buyerVisible = true;
      ownerOrg = rev.organization_id;
      reviewer = rfq?.created_by ?? null;
      audience = kind === 'attachment_check' ? rev.submitted_by : reviewer;
    } else if (kind === 'evidence_received') {
      if (!email || email.status !== 'matched') throw conflict('The email is not matched to a case.');
      sourceKey = `email:${email.id}`;
      ownerOrg = email.sender_organization_id;
      buyerVisible = rfq?.buyer_organization_id === email.sender_organization_id;
      reviewer = audience = email.sender_user_id;
    } else if (kind === 'case_handoff') {
      if (!event) throw bad('This task needs a source event.');
      sourceKey = `${caseId}@v${event.case_version ?? c.version}`;
      reviewer = await firstOperator(q);
      audience = c.responsible_user_id;
    } else {
      if (!event) throw bad('This task needs a source event.');
      sourceKey = `${caseId}:closed`;
      buyerVisible = true;
    }

    const existing = (await q.query<any>(`SELECT id FROM jarvis_tasks WHERE source_key = $1 AND kind = $2`, [sourceKey, kind])).rows[0];
    if (existing) return { ...(await taskWithDrafts(q, existing.id)), duplicate: true };

    const taskId = newId('jtk');
    const ins = await q.query(`INSERT INTO jarvis_tasks (id, kind, source_key, source_event_id, source_email_id, case_id, case_version, agent, title, detail, findings, sources,
                                                        buyer_visible, owner_organization_id)
                               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT (source_key, kind) DO NOTHING RETURNING id`,
      [taskId, kind, sourceKey, event?.id ?? null, email?.id ?? null, caseId, event?.case_version ?? c.version, AGENT_FOR[kind], title, detail,
        JSON.stringify(cleanList(b.findings)), JSON.stringify(cleanList(b.sources)), buyerVisible, ownerOrg]);
    if (!ins.rows.length) {
      const again = (await q.query<any>(`SELECT id FROM jarvis_tasks WHERE source_key = $1 AND kind = $2`, [sourceKey, kind])).rows[0];
      return { ...(await taskWithDrafts(q, again.id)), duplicate: true };
    }
    await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_task', entityId: taskId, action: 'task_created', newStatus: 'open', caseId,
      caseVersion: event?.case_version ?? c.version, details: { kind, source_key: sourceKey, source_event_id: event?.id ?? null, source_email_id: email?.id ?? null } });

    const d = b.draft as Record<string, unknown> | undefined;
    if (draftKind && d && audience && reviewer) {
      const audienceAccess = await userCaseAccess(q, audience, caseId);
      const reviewerAccess = await userCaseAccess(q, reviewer, caseId);
      // Rival privacy: a draft about one company's offer is only ever addressed to that company's people or the buyer.
      const audienceOk = audienceAccess && (!SELLER_SIDE.has(audienceAccess.role) || !ownerOrg || audienceAccess.organizationId === ownerOrg);
      if (audienceOk && reviewerAccess) {
        const subject = str(d.subject).slice(0, 300), text = str(d.body).slice(0, 5000);
        if (subject && text) {
          const draftId = newId('jdr');
          await q.query(`INSERT INTO jarvis_drafts (id, task_id, case_id, kind, audience_user_id, reviewer_user_id, subject, body, original_subject, original_body, sources)
                         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $7, $8, $9) ON CONFLICT (task_id, audience_user_id) DO NOTHING`,
            [draftId, taskId, caseId, draftKind, audience, reviewer, subject, text, JSON.stringify(cleanList(b.sources))]);
          await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_draft', entityId: draftId, action: 'draft_created', newStatus: 'pending', caseId,
            details: { kind: draftKind, task_id: taskId, audience_user_id: audience, reviewer_user_id: reviewer } });
        }
      }
    }
    return { ...(await taskWithDrafts(q, taskId)), duplicate: false };
  });
}

async function taskWithDrafts(q: Queryable, taskId: string) {
  const t = (await q.query<any>(`SELECT id, kind, source_key, status FROM jarvis_tasks WHERE id = $1`, [taskId])).rows[0];
  const drafts = (await q.query<any>(`SELECT id, kind, status, audience_user_id, reviewer_user_id FROM jarvis_drafts WHERE task_id = $1 ORDER BY created_at`, [taskId])).rows;
  return { taskId: t.id, kind: t.kind, sourceKey: t.source_key, status: t.status,
    drafts: drafts.map((d) => ({ id: d.id, kind: d.kind, status: d.status, audienceUserId: d.audience_user_id, reviewerUserId: d.reviewer_user_id })) };
}

/* ---------------- human review ---------------- */

async function lockDraft(q: Queryable, draftId: string) {
  const d = (await q.query<any>(`SELECT * FROM jarvis_drafts WHERE id = $1 FOR UPDATE`, [draftId])).rows[0];
  if (!d) throw notFound('Draft not found.');
  return d;
}

/** Only the assigned reviewer, with current access to the case, may decide on a draft. */
async function checkReviewer(q: Queryable, a: Actor, d: any) {
  if (d.reviewer_user_id !== a.userId) throw forbidden('Only the assigned reviewer can decide on this draft.');
  if (d.case_id && !(await getCaseAccess(q, a, d.case_id))) throw forbidden('You no longer have access to this case.');
}

const checkVersion = (d: any, expected: unknown) => {
  if (expected !== undefined && expected !== null && expected !== '' && Number(expected) !== d.version) {
    throw conflict('This draft changed since you opened it. Reload the page.');
  }
};

/**
 * Approve (optionally with edited text). The recipient's access is checked again now; the approval, the audit entry
 * and the outbound notification event are saved in one transaction. Two approvals at once give one notification.
 */
export async function approveDraft(db: Db, actor: Actor | null, draftId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const outcome = await db.tx(async (q) => {
    const d = await lockDraft(q, draftId);
    await checkReviewer(q, a, d);
    if (d.status !== 'pending') throw conflict(d.status === 'approved' ? 'This draft was already approved. One notification was queued.' : `This draft is ${d.status} and cannot be approved.`);
    checkVersion(d, b.expected_version);
    const subject = b.subject === undefined ? d.subject : str(b.subject);
    const text = b.body === undefined ? d.body : str(b.body);
    const fields: Record<string, string> = {};
    if (subject.length < 3 || subject.length > 300) fields.subject = 'Subject: 3 to 300 characters.';
    if (text.length < 10 || text.length > 5000) fields.body = 'Message: 10 to 5,000 characters.';
    if (Object.keys(fields).length) throw validation(fields);
    const edited = subject !== d.original_subject || text !== d.original_body;
    const label = actorLabel(a);

    // A correction draft is no longer needed once the buyer has returned the offer (no second message to the supplier).
    if (d.kind === 'correction_request') {
      const task = (await q.query<any>(`SELECT source_key FROM jarvis_tasks WHERE id = $1`, [d.task_id])).rows[0];
      const rev = (await q.query<any>(`SELECT o.status, o.current_revision, r.revision FROM offer_revisions r JOIN offers o ON o.id = r.offer_id WHERE r.id = $1`,
        [String(task.source_key).replace(/^rev:/, '')])).rows[0];
      if (!rev || rev.status !== 'under_review' || rev.current_revision !== rev.revision) {
        await q.query(`UPDATE jarvis_drafts SET status = 'superseded', status_reason = $2, decided_by = $3, decided_at = now(), version = version + 1 WHERE id = $1`,
          [draftId, 'No longer needed: the offer is no longer under review on this revision.', a.userId]);
        await audit(q, { actor: a, actorLabel: label, entityType: 'jarvis_draft', entityId: draftId, action: 'draft_superseded', priorStatus: 'pending', newStatus: 'superseded', caseId: d.case_id });
        return { kind: 'superseded' as const };
      }
    }
    if (d.audience_user_id === d.reviewer_user_id) {
      await q.query(`UPDATE jarvis_drafts SET status = 'noted', decided_by = $2, decided_at = now(), version = version + 1 WHERE id = $1`, [draftId, a.userId]);
      await q.query(`UPDATE jarvis_tasks SET status = 'done' WHERE id = $1`, [d.task_id]);
      await audit(q, { actor: a, actorLabel: label, entityType: 'jarvis_draft', entityId: draftId, action: 'draft_noted', priorStatus: 'pending', newStatus: 'noted', caseId: d.case_id });
      return { kind: 'noted' as const };
    }
    const recipient = d.case_id ? await userCaseAccess(q, d.audience_user_id, d.case_id) : null;
    if (!recipient) {
      await q.query(`UPDATE jarvis_drafts SET status = 'blocked', status_reason = 'Recipient no longer has access', decided_by = $2, decided_at = now(), version = version + 1 WHERE id = $1`,
        [draftId, a.userId]);
      await audit(q, { actor: a, actorLabel: label, entityType: 'jarvis_draft', entityId: draftId, action: 'draft_blocked', priorStatus: 'pending', newStatus: 'blocked',
        reason: 'Recipient no longer has access', caseId: d.case_id });
      return { kind: 'blocked' as const };
    }
    await q.query(`UPDATE jarvis_drafts SET status = 'approved', subject = $2, body = $3, decided_by = $4, decided_at = now(), version = version + 1 WHERE id = $1`,
      [draftId, subject, text, a.userId]);
    await q.query(`UPDATE jarvis_tasks SET status = 'done' WHERE id = $1`, [d.task_id]);
    const notificationId = newId('jnt');
    // JARVIS adds "(Simulated email: nothing is sent.)" itself when its mailbox is simulated; with real Gmail it is real.
    const fullBody = `${text}\n\nReviewed by ${a.fullName}. Prepared by JARVIS for ${d.case_id}.`;
    const eventId = await outbox(q, { type: 'jarvis.notification', caseId: d.case_id, entityType: 'jarvis_notification', entityId: notificationId,
      recipientName: recipient.fullName, recipientEmail: recipient.email, subject, body: fullBody, linkPath: d.case_id ? `/cases/${d.case_id}` : undefined });
    await q.query(`INSERT INTO jarvis_notifications (id, draft_id, case_id, recipient_user_id, recipient_email, subject, body, outbox_event_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [notificationId, draftId, d.case_id, recipient.userId, recipient.email, subject, fullBody, eventId]);
    await audit(q, { actor: a, actorLabel: label, entityType: 'jarvis_draft', entityId: draftId, action: 'draft_approved', priorStatus: 'pending', newStatus: 'approved',
      caseId: d.case_id, details: { edited, notification_id: notificationId, event_id: eventId, recipient_user_id: recipient.userId } });
    return { kind: 'approved' as const, notificationId, eventId };
  });
  if (outcome.kind === 'blocked') throw new HttpError(409, 'Recipient no longer has access. The draft was not approved and nothing will be sent.', 'recipient_no_access');
  return { draftId, status: outcome.kind, ...(outcome.kind === 'approved' ? { notificationId: outcome.notificationId, eventId: outcome.eventId } : {}) };
}

export async function rejectDraft(db: Db, actor: Actor | null, draftId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason);
  return db.tx(async (q) => {
    const d = await lockDraft(q, draftId);
    await checkReviewer(q, a, d);
    if (d.status !== 'pending') throw conflict(`This draft is ${d.status} and cannot be rejected.`);
    checkVersion(d, b.expected_version);
    if (reason.length < 5 || reason.length > 1000) throw validation({ reason: 'Give a reason (5 to 1,000 characters).' });
    await q.query(`UPDATE jarvis_drafts SET status = 'rejected', status_reason = $2, decided_by = $3, decided_at = now(), version = version + 1 WHERE id = $1`, [draftId, reason, a.userId]);
    await q.query(`UPDATE jarvis_tasks SET status = 'done' WHERE id = $1`, [d.task_id]);
    await audit(q, { actor: a, actorLabel: actorLabel(a), entityType: 'jarvis_draft', entityId: draftId, action: 'draft_rejected', priorStatus: 'pending', newStatus: 'rejected', reason, caseId: d.case_id });
    return { draftId, status: 'rejected' };
  });
}

/* ---------------- delivery and retries ---------------- */

/** What JARVIS needs to deliver one notification. The recipient's access is checked again at send time. */
export async function notificationForDelivery(db: Db, id: string) {
  return db.tx(async (q) => {
    const n = (await q.query<any>(`SELECT * FROM jarvis_notifications WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!n) throw notFound('Notification not found.');
    if (n.status === 'queued' && n.case_id && !(await userCaseAccess(q, n.recipient_user_id, n.case_id))) {
      await q.query(`INSERT INTO jarvis_delivery_attempts (notification_id, attempt_key, result, detail) VALUES ($1, 'access-check', 'recipient_no_access', $2)
                     ON CONFLICT (notification_id, attempt_key) DO NOTHING`, [id, 'Recipient no longer has access']);
      await q.query(`UPDATE jarvis_notifications SET status = 'failed', last_error = 'Recipient no longer has access', version = version + 1 WHERE id = $1`, [id]);
      await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_notification', entityId: id, action: 'notification_failed', priorStatus: 'queued', newStatus: 'failed',
        reason: 'Recipient no longer has access', caseId: n.case_id });
      n.status = 'failed';
      n.last_error = 'Recipient no longer has access';
    }
    return { id: n.id, status: n.status, caseId: n.case_id, to: n.recipient_email, subject: n.subject, body: n.body, attempts: n.attempts,
      providerMessageId: n.provider_message_id, lastError: n.last_error, idempotencyKey: n.id };
  });
}

const ATTEMPT_RESULTS = ['delivered', 'timeout', 'refused', 'receipt_found', 'receipt_missing', 'gave_up'];

/** Records one delivery attempt (once per attempt key). Delivered or receipt found: delivered, once. Gave up: failed. */
export async function recordAttempt(db: Db, id: string, body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const result = str(b.result), key = str(b.attemptKey).slice(0, 200);
  if (!ATTEMPT_RESULTS.includes(result) || !key) throw validation({ result: 'Unknown result or missing attempt key.' });
  return db.tx(async (q) => {
    const n = (await q.query<any>(`SELECT * FROM jarvis_notifications WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!n) throw notFound('Notification not found.');
    const ins = await q.query(`INSERT INTO jarvis_delivery_attempts (notification_id, attempt_key, result, provider_message_id, detail) VALUES ($1, $2, $3, $4, $5)
                               ON CONFLICT (notification_id, attempt_key) DO NOTHING RETURNING id`,
      [id, key, result, str(b.providerMessageId).slice(0, 300) || null, str(b.detail).slice(0, 500) || null]);
    if (!ins.rows.length) return { id, status: n.status, duplicate: true };
    if ((result === 'delivered' || result === 'receipt_found') && n.status !== 'delivered') {
      await q.query(`UPDATE jarvis_notifications SET status = 'delivered', provider_message_id = $2, delivered_at = now(), last_error = NULL, version = version + 1 WHERE id = $1`,
        [id, str(b.providerMessageId) || null]);
      await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_notification', entityId: id, action: 'notification_delivered', priorStatus: n.status, newStatus: 'delivered',
        caseId: n.case_id, details: { provider_message_id: str(b.providerMessageId), via: result, simulated: b.simulated !== false } });
      return { id, status: 'delivered', duplicate: false };
    }
    if (['timeout', 'refused'].includes(result)) {
      await q.query(`UPDATE jarvis_notifications SET attempts = attempts + 1, last_error = $2 WHERE id = $1`, [id, str(b.detail) || result]);
    }
    if (result === 'gave_up' && n.status === 'queued') {
      await q.query(`UPDATE jarvis_notifications SET status = 'failed', last_error = $2, version = version + 1 WHERE id = $1`, [id, str(b.detail) || 'Delivery failed after retries.']);
      await audit(q, { actor: null, actorLabel: JARVIS_LABEL, entityType: 'jarvis_notification', entityId: id, action: 'notification_failed', priorStatus: 'queued', newStatus: 'failed',
        reason: str(b.detail) || 'Delivery failed after retries.', caseId: n.case_id });
      return { id, status: 'failed', duplicate: false };
    }
    return { id, status: n.status, duplicate: false };
  });
}

/** The operator retries a failed delivery by hand. JARVIS checks the provider's receipts before it sends again. */
export async function retryNotification(db: Db, actor: Actor | null, id: string, body: unknown) {
  const a = requireOperator(actor, 'case.view_all');
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    const n = (await q.query<any>(`SELECT * FROM jarvis_notifications WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!n) throw notFound('Notification not found.');
    if (n.status !== 'failed') throw conflict(n.status === 'delivered' ? 'This notification was already delivered.' : 'This notification is already queued.');
    checkVersion(n, b.expected_version);
    if (n.case_id && !(await userCaseAccess(q, n.recipient_user_id, n.case_id))) throw conflict('Recipient no longer has access. Nothing will be sent.');
    await q.query(`UPDATE jarvis_notifications SET status = 'queued', version = version + 1 WHERE id = $1`, [id]);
    await audit(q, { actor: a, actorLabel: actorLabel(a), entityType: 'jarvis_notification', entityId: id, action: 'notification_retry', priorStatus: 'failed', newStatus: 'queued', caseId: n.case_id });
    await outbox(q, { type: 'jarvis.notification_retry', caseId: n.case_id, entityType: 'jarvis_notification', entityId: id, subject: 'Internal event: retry a delivery',
      body: 'Internal event for JARVIS (not a message).', internal: true });
    return { id, status: 'queued' };
  });
}

/* ---------------- what each person sees ---------------- */

const TASK_KIND_LABELS: Record<string, string> = {
  attachment_check: 'Attachment check', revision_comparison: 'Revision comparison ready', evidence_received: 'Evidence received by email',
  case_handoff: 'Case handoff ready', queue_clear: 'Queue clear',
};
export const DRAFT_KIND_LABELS: Record<string, string> = {
  correction_request: 'Correction request drafted', evidence_received: 'Submit a revision with this attachment', revision_comparison: 'Revision comparison ready',
  case_handoff: 'Internal reminder for the next owner',
};

async function accessCache(q: Queryable, a: Actor) {
  const cache = new Map<string, CaseAccess | null>();
  return async (caseId: string | null) => {
    if (!caseId) return null;
    if (!cache.has(caseId)) cache.set(caseId, await getCaseAccess(q, a, caseId));
    return cache.get(caseId)!;
  };
}

function taskVisible(access: CaseAccess | null, t: any) {
  if (!access) return false;
  if (access.role === 'operator') return true;
  if (!access.permissions.includes('case.view')) return false; // broker: introduction only
  if (access.role === 'buyer') return t.buyer_visible;
  if (SELLER_SIDE.has(access.role)) return !!t.owner_organization_id && t.owner_organization_id === access.organizationId;
  return false;
}

function emailVisible(access: CaseAccess | null, a: Actor, e: any, op: boolean) {
  if (op) return true;
  if (e.status !== 'matched' || !access || !access.permissions.includes('case.view')) return false;
  return e.sender_organization_id === access.organizationId && (SELLER_SIDE.has(access.role) || access.role === 'buyer');
}

/** The JARVIS screen for the signed-in person: only items they may see. */
export async function queueFor(q: Queryable, actor: Actor | null, opts: { caseId?: string } = {}) {
  const a = requireActor(actor);
  if (!a.memberships.some(isActiveMembership)) throw forbidden('JARVIS is for members with an active membership.');
  const op = isOperator(a, 'case.view_all');
  const accessOf = await accessCache(q, a);
  const caseFilter = opts.caseId ?? null;
  const tasksRaw = (await q.query<any>(`SELECT * FROM jarvis_tasks WHERE ($1::text IS NULL OR case_id = $1) ORDER BY created_at DESC, id DESC LIMIT 300`, [caseFilter])).rows;
  const tasks = [];
  for (const t of tasksRaw) if (taskVisible(await accessOf(t.case_id), t)) tasks.push(t);
  const draftsRaw = (await q.query<any>(`SELECT d.*, au.full_name AS audience_name, ru.full_name AS reviewer_name, t.title AS task_title, t.kind AS task_kind, t.findings AS task_findings
                                           FROM jarvis_drafts d JOIN users au ON au.id = d.audience_user_id JOIN users ru ON ru.id = d.reviewer_user_id JOIN jarvis_tasks t ON t.id = d.task_id
                                          WHERE ($1::text IS NULL OR d.case_id = $1) ORDER BY d.created_at DESC, d.id DESC LIMIT 300`, [caseFilter])).rows;
  const drafts = [];
  for (const d of draftsRaw) {
    const acc = await accessOf(d.case_id);
    if (!acc) continue;
    if (op || (d.reviewer_user_id === a.userId && acc.permissions.includes('case.view'))) drafts.push(d);
  }
  const emailsRaw = (await q.query<any>(`SELECT e.*, (SELECT json_agg(json_build_object('id', x.id, 'filename', x.filename, 'size', x.size_bytes, 'sha256', x.sha256, 'check', x.check_result,
                                                    'used', x.used_by_revision_id) ORDER BY x.position) FROM inbound_attachments x WHERE x.email_id = e.id) AS attachments,
                                                u.full_name AS sender_name
                                           FROM inbound_emails e LEFT JOIN users u ON u.id = e.sender_user_id
                                          WHERE ($1::text IS NULL OR e.case_id = $1) ORDER BY e.received_at DESC, e.id DESC LIMIT 200`, [caseFilter])).rows;
  const emails = [];
  for (const e of emailsRaw) if (emailVisible(await accessOf(e.case_id), a, e, op)) emails.push({ ...e, attachments: e.attachments ?? [] });
  const notifications = op ? (await q.query<any>(`SELECT n.*, u.full_name AS recipient_name,
                                                          (SELECT json_agg(json_build_object('at', x.at, 'result', x.result, 'detail', x.detail) ORDER BY x.id) FROM jarvis_delivery_attempts x WHERE x.notification_id = n.id) AS attempt_log
                                                     FROM jarvis_notifications n JOIN users u ON u.id = n.recipient_user_id
                                                    WHERE ($1::text IS NULL OR n.case_id = $1) ORDER BY n.created_at DESC LIMIT 200`, [caseFilter])).rows : [];
  return {
    operator: op,
    status: await jarvisStatus(q),
    tasks: tasks.map((t) => ({ ...t, kindLabel: TASK_KIND_LABELS[t.kind] ?? t.kind })),
    drafts: drafts.map((d) => ({ ...d, kindLabel: DRAFT_KIND_LABELS[d.kind] ?? d.kind, mine: d.reviewer_user_id === a.userId })),
    emails,
    manualReview: op ? emails.filter((e) => e.status === 'manual_review') : [],
    notifications,
    failures: notifications.filter((n) => n.status === 'failed'),
  };
}

/** Counts for the trade desk. */
export async function deskCounts(q: Queryable, actor: Actor) {
  const op = isOperator(actor, 'case.view_all');
  const myDrafts = Number((await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM jarvis_drafts WHERE reviewer_user_id = $1 AND status = 'pending'`, [actor.userId])).rows[0].n);
  if (!op) return { myDrafts, manualReview: 0, failures: 0 };
  const manualReview = Number((await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM inbound_emails WHERE status = 'manual_review'`)).rows[0].n);
  const failures = Number((await q.query<{ n: string }>(`SELECT count(*)::text AS n FROM jarvis_notifications WHERE status = 'failed'`)).rows[0].n);
  return { myDrafts, manualReview, failures };
}

/** The case page's JARVIS panel: the newest task and draft this person may see on the case. */
export async function casePanel(q: Queryable, actor: Actor, caseId: string) {
  const qv = await queueFor(q, actor, { caseId });
  const task = qv.tasks[0] ?? null;
  const draft = qv.drafts.find((d) => d.status === 'pending' && d.mine) ?? qv.drafts[0] ?? null;
  return { status: qv.status, task, draft, openDrafts: qv.drafts.filter((d) => d.status === 'pending' && d.mine).length };
}

/** An emailed attachment, for the sender's company and the operator (the buyer sees it once a revision uses it). */
export async function downloadInboundAttachment(q: Queryable, actor: Actor | null, attId: string) {
  const a = requireActor(actor);
  const x = (await q.query<any>(`SELECT x.filename, x.mime_type, x.content, e.case_id, e.status, e.sender_organization_id FROM inbound_attachments x
                                  JOIN inbound_emails e ON e.id = x.email_id WHERE x.id = $1`, [attId])).rows[0];
  if (!x) throw notFound('Attachment not found.');
  const op = isOperator(a, 'case.view_all');
  if (!op) {
    const access = x.case_id ? await getCaseAccess(q, a, x.case_id) : null;
    if (!emailVisible(access, a, x, false)) throw forbidden('You do not have access to this attachment.');
  }
  return { filename: x.filename, mimeType: x.mime_type === 'application/pdf' ? 'application/pdf' : 'application/octet-stream', content: Buffer.from(x.content) };
}

/** For "Submit v2 with this attachment": an emailed PDF from the submitting company on this case, not yet used. */
export async function emailedSpecFile(q: Queryable, access: CaseAccess, caseId: string, attId: string) {
  const x = (await q.query<any>(`SELECT x.id, x.filename, x.content, x.used_by_revision_id, e.case_id, e.status, e.sender_organization_id FROM inbound_attachments x
                                  JOIN inbound_emails e ON e.id = x.email_id WHERE x.id = $1`, [attId])).rows[0];
  if (!x || x.case_id !== caseId || x.status !== 'matched' || x.sender_organization_id !== access.organizationId) {
    throw validation({ specification_document_id: 'This emailed attachment does not belong to your company on this case.' });
  }
  if (x.used_by_revision_id) throw validation({ specification_document_id: 'This emailed attachment is already part of a revision.' });
  return { id: x.id, filename: x.filename, content: Buffer.from(x.content) };
}

/** Emailed attachments the signed-in supplier could use for its next revision. */
export async function usableAttachments(q: Queryable, access: CaseAccess, caseId: string) {
  if (!SELLER_SIDE.has(access.role)) return [];
  return (await q.query<any>(`SELECT x.id, x.filename, x.sha256, e.subject, e.received_at FROM inbound_attachments x JOIN inbound_emails e ON e.id = x.email_id
                               WHERE e.case_id = $1 AND e.status = 'matched' AND e.sender_organization_id = $2 AND x.used_by_revision_id IS NULL
                                 AND x.mime_type = 'application/pdf' AND substring(x.content from 1 for 5) = '\\x255044462d'::bytea
                               ORDER BY e.received_at DESC`, [caseId, access.organizationId])).rows;
}

/**
 * Called in the same transaction as the buyer's correction request: a JARVIS correction draft for that revision is no
 * longer needed (the platform already tells the supplier), so it can never send a second message.
 */
export async function supersedeCorrectionDrafts(q: Queryable, revisionId: string, actor: Actor) {
  const { rows } = await q.query<{ id: string; case_id: string; task_id: string }>(
    `UPDATE jarvis_drafts d SET status = 'superseded', status_reason = 'No longer needed: the buyer requested the correction on the case page.',
            decided_by = $2, decided_at = now(), version = version + 1
       FROM jarvis_tasks t WHERE t.id = d.task_id AND t.source_key = $1 AND t.kind = 'attachment_check' AND d.status = 'pending'
     RETURNING d.id, d.case_id, d.task_id`, [`rev:${revisionId}`, actor.userId]);
  for (const r of rows) {
    await q.query(`UPDATE jarvis_tasks SET status = 'done' WHERE id = $1`, [r.task_id]);
    await audit(q, { actor, actorLabel: actorLabel(actor), entityType: 'jarvis_draft', entityId: r.id, action: 'draft_superseded', priorStatus: 'pending', newStatus: 'superseded', caseId: r.case_id });
  }
}
