import type { Queryable } from '../db.js';
import type { Actor } from '../authz.js';
import { newId } from '../security.js';

export interface AuditInput {
  actor: Actor | null;
  actorLabel?: string;
  entityType: string;
  entityId: string;
  action: string;
  priorStatus?: string | null;
  newStatus?: string | null;
  reason?: string | null;
  caseId?: string | null;
  caseVersion?: number | null;
  details?: Record<string, unknown>;
}

export async function audit(q: Queryable, e: AuditInput): Promise<void> {
  await q.query(
    `INSERT INTO audit_log (actor_user_id, actor_label, entity_type, entity_id, action, prior_status, new_status, reason, case_id, case_version, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      e.actor?.userId ?? null,
      e.actorLabel ?? (e.actor ? e.actor.fullName : 'System'),
      e.entityType,
      e.entityId,
      e.action,
      e.priorStatus ?? null,
      e.newStatus ?? null,
      e.reason ?? null,
      e.caseId ?? null,
      e.caseVersion ?? null,
      JSON.stringify(e.details ?? {}),
    ],
  );
}

export interface OutboxInput {
  type: string;
  caseId?: string | null;
  entityType: string;
  entityId: string;
  entityVersion?: number;
  recipientName?: string;
  recipientEmail?: string;
  subject: string;
  body: string;
  linkPath?: string;
  /** Milestone 4: an internal event for JARVIS only (no recipient, never shown as a message). */
  internal?: boolean;
}

/** Writes the message that would be sent. Live messaging is disabled: it only appears in the local preview. */
export async function outbox(q: Queryable, e: OutboxInput): Promise<string> {
  const id = newId('evt');
  await q.query(
    `INSERT INTO outbox_events (id, type, case_id, entity_type, entity_id, entity_version, recipient_name, recipient_email, subject, body, link_path, internal)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, e.type, e.caseId ?? null, e.entityType, e.entityId, e.entityVersion ?? 1, e.recipientName ?? null, e.recipientEmail ?? null, e.subject, e.body, e.linkPath ?? null, e.internal ?? false],
  );
  return id;
}

export async function listAudit(q: Queryable, limit = 200) {
  const { rows } = await q.query(
    `SELECT id::text, at, actor_label, entity_type, entity_id, action, prior_status, new_status, reason, case_id, case_version
       FROM audit_log ORDER BY audit_log.id DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function listOutbox(q: Queryable) {
  const { rows } = await q.query(
    `SELECT id, type, case_id, entity_type, entity_id, recipient_name, recipient_email, subject, body, link_path, delivery, created_at
       FROM outbox_events WHERE NOT internal ORDER BY created_at DESC, id DESC`,
  );
  return rows;
}
