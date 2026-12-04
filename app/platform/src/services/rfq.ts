// Milestone 2: private requests for quotation, supplier invitations, offers with immutable revisions,
// correction requests and one award. Every write checks membership, case access and action permission
// on the server, and saves the case status, the audit entry and the outbound message in one transaction.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" steps 1-3, "Relational model".
import { emailedSpecFile, supersedeCorrectionDrafts } from './jarvis.js';
import type { Db, Queryable } from '../db.js';
import {
  CASE_ROLE_PERMISSIONS, isActiveMembership, requireActor, requireCasePermission,
  type Actor, type CaseAccess,
} from '../authz.js';
import { audit, outbox } from './audit.js';
import { conflict, forbidden, HttpError, newId, notFound } from '../security.js';
import { draftContract, refreshCaseHeadline } from './settlement.js';

export const SELLER_SIDE = new Set(['supplier', 'seller_finance']);
const MAX_PDF_BYTES = 5 * 1024 * 1024;

export const OFFER_STATUS_LABELS: Record<string, string> = {
  under_review: 'Under review',
  correction_requested: 'Correction requested',
  withdrawn: 'Withdrawn',
  selected: 'Selected',
  not_selected: 'Not selected',
};

const validation = (fields: Record<string, string>) =>
  new HttpError(422, 'Please correct the highlighted fields.', 'validation', fields);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const fmtMoney = (v: string | number) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const fmtDay = (v: string) => new Date(`${String(v).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/* ---------------- reading ---------------- */

export interface RfqRow {
  id: string; case_id: string; buyer_organization_id: string; created_by: string; product: string; quantity_t: string;
  destination: string; window_from: string; window_to: string; reply_deadline: string; notes: string | null;
  status: 'open' | 'awarded'; document_id: string | null; created_at: string;
}
export interface OfferRow {
  id: string; rfq_id: string; case_id: string; organization_id: string; organization_name: string;
  status: keyof typeof OFFER_STATUS_LABELS; current_revision: number; status_reason: string | null; updated_at: string;
}
export interface RevisionRow {
  id: string; offer_id: string; revision: number; price: string; currency: string; price_unit: string; delivery_basis: string;
  freight: 'included' | 'excluded'; valid_until: string; payment_terms: string; specification: string;
  spec_document_id: string | null; offer_document_id: string | null; note: string | null;
  submitted_by: string; submitted_by_name: string; submitted_at: string;
  correction_reason: string | null; correction_at: string | null; correction_by_name: string | null;
}

export async function loadRfq(q: Queryable, caseId: string): Promise<RfqRow | null> {
  const r = (await q.query<RfqRow>(`SELECT * FROM rfqs WHERE case_id = $1`, [caseId])).rows[0];
  if (!r) return null;
  return { ...r, window_from: dayOf(r.window_from), window_to: dayOf(r.window_to), reply_deadline: dayOf(r.reply_deadline) };
}

async function loadOffers(q: Queryable, caseId: string, organizationId?: string): Promise<OfferRow[]> {
  const { rows } = await q.query<OfferRow>(
    `SELECT f.id, f.rfq_id, f.case_id, f.organization_id, o.name AS organization_name, f.status, f.current_revision, f.status_reason, f.updated_at
       FROM offers f JOIN organizations o ON o.id = f.organization_id
      WHERE f.case_id = $1 AND ($2::text IS NULL OR f.organization_id = $2::text)
      ORDER BY f.created_at, f.id`,
    [caseId, organizationId ?? null],
  );
  return rows;
}

async function loadRevisions(q: Queryable, offerId: string): Promise<RevisionRow[]> {
  const { rows } = await q.query<RevisionRow>(
    `SELECT r.*, u.full_name AS submitted_by_name, c.reason AS correction_reason, c.requested_at AS correction_at, cu.full_name AS correction_by_name
       FROM offer_revisions r JOIN users u ON u.id = r.submitted_by
       LEFT JOIN correction_requests c ON c.revision_id = r.id LEFT JOIN users cu ON cu.id = c.requested_by
      WHERE r.offer_id = $1 ORDER BY r.revision`,
    [offerId],
  );
  return rows.map((r) => ({ ...r, valid_until: dayOf(r.valid_until) }));
}

async function loadAward(q: Queryable, caseId: string) {
  return (await q.query<{ id: string; offer_id: string; revision_id: string; selected_at: string; selected_by_name: string; organization_id: string; organization_name: string; revision: number; price: string; currency: string; price_unit: string }>(
    `SELECT a.id, a.offer_id, a.revision_id, a.selected_at, u.full_name AS selected_by_name, f.organization_id, o.name AS organization_name,
            r.revision, r.price, r.currency, r.price_unit
       FROM awards a JOIN users u ON u.id = a.selected_by JOIN offers f ON f.id = a.offer_id
       JOIN organizations o ON o.id = f.organization_id JOIN offer_revisions r ON r.id = a.revision_id
      WHERE a.case_id = $1`,
    [caseId],
  )).rows[0] ?? null;
}

async function invitedOrgIds(q: Queryable, rfqId: string): Promise<Set<string>> {
  return new Set((await q.query<{ organization_id: string }>(`SELECT organization_id FROM rfq_invitations WHERE rfq_id = $1`, [rfqId])).rows.map((r) => r.organization_id));
}

/** Why a revision cannot be selected now, or null if it can. */
export function blockedReason(rfq: RfqRow, offer: OfferRow, rev: RevisionRow, today: string, award: { revision_id: string } | null): string | null {
  if (award?.revision_id === rev.id) return 'Selected';
  if (rev.correction_reason) return 'Returned for correction';
  if (award) return 'Another revision is already selected';
  if (rfq.status !== 'open') return 'The request is closed';
  if (rev.revision !== offer.current_revision) return `Replaced by v${offer.current_revision}`;
  if (offer.status === 'withdrawn') return 'Withdrawn by the supplier';
  if (offer.status !== 'under_review') return OFFER_STATUS_LABELS[offer.status];
  if (!rev.spec_document_id) return 'Specification sheet missing';
  if (rev.valid_until < today) return `Offer validity ended on ${fmtDay(rev.valid_until)}`;
  return null;
}

function revisionView(rfq: RfqRow, offer: OfferRow, rev: RevisionRow, today: string, award: { revision_id: string } | null, withEligibility: boolean) {
  const blocked = blockedReason(rfq, offer, rev, today, award);
  return {
    id: rev.id, revision: rev.revision, label: `v${rev.revision}`,
    price: rev.price, currency: rev.currency, priceUnit: rev.price_unit, deliveryBasis: rev.delivery_basis, freight: rev.freight,
    validUntil: rev.valid_until, paymentTerms: rev.payment_terms, specification: rev.specification, note: rev.note,
    specificationDocumentId: rev.spec_document_id, offerDocumentId: rev.offer_document_id,
    complete: !!rev.spec_document_id, expired: rev.valid_until < today,
    submittedBy: rev.submitted_by_name, submittedAt: rev.submitted_at,
    correction: rev.correction_reason ? { reason: rev.correction_reason, requestedAt: rev.correction_at, requestedBy: rev.correction_by_name } : null,
    ...(withEligibility ? { selectable: blocked === null, blockedReason: blocked } : {}),
  };
}

/**
 * Offers on a case as this user may see them. Buyer and operator: every offer. Supplier side: only its own company's offer.
 * Broker or anyone else: nothing.
 */
export async function offersFor(q: Queryable, access: CaseAccess, caseId: string, today: string) {
  if (!access.permissions.includes('offer.view')) return null;
  const rfq = await loadRfq(q, caseId);
  if (!rfq) return null;
  const sellerSide = SELLER_SIDE.has(access.role);
  const award = await loadAward(q, caseId);
  const offers = await loadOffers(q, caseId, sellerSide ? access.organizationId : undefined);
  const out = [];
  for (const o of offers) {
    const revisions = await loadRevisions(q, o.id);
    out.push({
      id: o.id, company: o.organization_name, organizationId: o.organization_id, status: o.status, statusLabel: OFFER_STATUS_LABELS[o.status],
      statusReason: o.status_reason, currentRevision: o.current_revision,
      revisions: revisions.map((r) => revisionView(rfq, o, r, today, award, !sellerSide)),
    });
  }
  const invitations = sellerSide
    ? []
    : (await q.query<{ organization: string; organization_id: string; person: string; created_at: string }>(
        `SELECT o.name AS organization, o.id AS organization_id, u.full_name AS person, i.created_at FROM rfq_invitations i
           JOIN organizations o ON o.id = i.organization_id JOIN users u ON u.id = i.invited_user_id WHERE i.rfq_id = $1 ORDER BY i.created_at, i.id`,
        [rfq.id],
      )).rows;
  const invited = sellerSide ? (await invitedOrgIds(q, rfq.id)).has(access.organizationId) : null;
  const awardView = award && (!sellerSide || award.organization_id === access.organizationId)
    ? { offerId: award.offer_id, revisionId: award.revision_id, company: award.organization_name, revision: award.revision,
        label: `v${award.revision}`, price: award.price, currency: award.currency, priceUnit: award.price_unit,
        selectedBy: award.selected_by_name, selectedAt: award.selected_at }
    : null;
  return {
    rfq: {
      id: rfq.id, status: rfq.status, product: rfq.product, quantity: rfq.quantity_t, destination: rfq.destination,
      windowFrom: rfq.window_from, windowTo: rfq.window_to, replyDeadline: rfq.reply_deadline, notes: rfq.notes, documentId: rfq.document_id,
      invitations, invitedToQuote: invited,
    },
    offers: out,
    award: awardView,
  };
}

export async function getOffer(q: Queryable, actor: Actor | null, caseId: string, offerId: string, today: string) {
  const access = await requireCasePermission(q, actor, caseId, 'offer.view');
  const offer = (await loadOffers(q, caseId)).find((o) => o.id === offerId);
  if (!offer) throw notFound('Offer not found.');
  // Rival bids stay private: a supplier-side user sees only its own company's offer.
  if (SELLER_SIDE.has(access.role) && offer.organization_id !== access.organizationId) throw forbidden('Other companies’ offers are private.');
  const view = await offersFor(q, access, caseId, today);
  return { caseId, role: access.role, offer: view!.offers.find((o) => o.id === offerId)!, rfq: view!.rfq, award: view!.award };
}

/** Status, responsible person and next action as a supplier-side user sees them: its own offer only, never a rival. */
export async function sellerHeadline(q: Queryable, access: CaseAccess, c: { id: string; status: string; responsible_label: string }) {
  const rfq = await loadRfq(q, c.id);
  const buyer = (await q.query<{ responsible: string }>(
    `SELECT 'Buyer · ' || u.full_name || ' · ' || o.name AS responsible FROM rfqs r JOIN users u ON u.id = r.created_by
       JOIN organizations o ON o.id = r.buyer_organization_id WHERE r.case_id = $1`, [c.id])).rows[0]?.responsible ?? c.responsible_label;
  if (!rfq) return { status: c.status, responsible: buyer, nextAction: WAITING };
  const own = (await loadOffers(q, c.id, access.organizationId))[0];
  const invited = (await invitedOrgIds(q, rfq.id)).has(access.organizationId);
  const supplierPerson = async (userId?: string) => {
    const r = (await q.query<{ label: string }>(
      `SELECT 'Supplier · ' || u.full_name || ' · ' || o.name AS label FROM users u, organizations o WHERE u.id = $1 AND o.id = $2`,
      [userId, access.organizationId])).rows[0];
    return r?.label ?? buyer;
  };
  const canSubmit = access.permissions.includes('offer.submit');
  if (!own) {
    if (rfq.status !== 'open') return { status: 'Request closed', responsible: buyer, nextAction: { title: 'No further action', detail: 'The buyer has closed this request.', button: '', href: '' } };
    if (!invited) return { status: 'Request issued', responsible: buyer, nextAction: WAITING };
    const inviteeId = (await q.query<{ invited_user_id: string }>(`SELECT invited_user_id FROM rfq_invitations WHERE rfq_id = $1 AND organization_id = $2`, [rfq.id, access.organizationId])).rows[0]?.invited_user_id;
    return {
      status: 'Invited to quote', responsible: await supplierPerson(inviteeId),
      nextAction: { title: 'Submit your offer', detail: `Replies are due by ${fmtDay(rfq.reply_deadline)}. Only the buyer sees your offer.`, button: canSubmit ? 'Submit your offer' : '', href: '#your-offer' },
    };
  }
  const revs = await loadRevisions(q, own.id);
  const cur = revs[revs.length - 1];
  switch (own.status) {
    case 'correction_requested':
      return {
        status: 'Correction requested', responsible: await supplierPerson(cur.submitted_by),
        nextAction: { title: 'Submit revised offer', detail: `The buyer returned v${cur.revision}: ${cur.correction_reason ?? ''}`, button: canSubmit ? 'Submit revised offer' : '', href: '#your-offer' },
      };
    case 'under_review':
      return {
        status: cur.revision > 1 ? 'Revised offer under review' : 'Offer under review', responsible: buyer,
        nextAction: { title: 'Waiting for the buyer', detail: `The buyer is reviewing your v${cur.revision}. You will be told when it is returned or decided.`, button: '', href: '' },
      };
    case 'withdrawn':
      return { status: 'Offer withdrawn', responsible: buyer, nextAction: { title: 'No further action', detail: `Your company withdrew its offer: ${own.status_reason ?? ''}`, button: '', href: '' } };
    case 'selected':
      return {
        status: 'Offer selected', responsible: buyer,
        nextAction: { title: 'Countersign the contract', detail: `The buyer selected your v${cur.revision}. The buyer signs the contract first.`, button: '', href: '#contract' },
      };
    default:
      return { status: 'Not selected', responsible: buyer, nextAction: { title: 'No further action', detail: 'The buyer selected another offer. Your offer and its revisions stay in your history.', button: '', href: '' } };
  }
}

const WAITING = {
  title: 'Waiting for the buyer',
  detail: 'The buyer issued this private request for quotation. Your company has not been invited to quote on it.',
  button: '',
  href: '',
};

/* ---------------- directory for invitations ---------------- */

/** Approved partner companies and their active members, so a buyer can name who should quote. No emails. */
export async function supplierDirectory(q: Queryable, actor: Actor | null, caseId: string) {
  const access = await requireCasePermission(q, actor, caseId, 'rfq.invite');
  const rfq = await loadRfq(q, caseId);
  if (!rfq) throw notFound('This case has no request for quotation.');
  const invited = await invitedOrgIds(q, rfq.id);
  const { rows } = await q.query<{ organization_id: string; organization: string; country: string; user_id: string; full_name: string; job_title: string | null }>(
    `SELECT o.id AS organization_id, o.name AS organization, o.country, u.id AS user_id, u.full_name, m.job_title
       FROM organizations o JOIN memberships m ON m.organization_id = o.id AND m.status = 'active' JOIN users u ON u.id = m.user_id
      WHERE o.status = 'approved' AND NOT o.is_operator AND o.id <> $1
      ORDER BY o.name, u.full_name`,
    [access.organizationId],
  );
  const companies = new Map<string, { id: string; name: string; country: string; invited: boolean; members: { userId: string; name: string; jobTitle: string | null }[] }>();
  for (const r of rows) {
    if (!companies.has(r.organization_id)) companies.set(r.organization_id, { id: r.organization_id, name: r.organization, country: r.country, invited: invited.has(r.organization_id), members: [] });
    companies.get(r.organization_id)!.members.push({ userId: r.user_id, name: r.full_name, jobTitle: r.job_title });
  }
  return { companies: [...companies.values()] };
}

/* ---------------- writing ---------------- */

async function lockCase(q: Queryable, caseId: string, expectedVersion: unknown) {
  const c = (await q.query<{ id: string; status: string; version: number; responsible_label: string }>(
    `SELECT id, status, version, responsible_label FROM cases WHERE id = $1 FOR UPDATE`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '' && Number(expectedVersion) !== c.version) {
    throw conflict('This case changed since you opened it. Reload the page and check the latest state.');
  }
  return c;
}

interface CaseChange {
  status?: string; responsibleUserId?: string | null; responsibleLabel?: string;
  next?: { title: string; detail: string; button: string };
  quote?: { price: string; basis: string; revision: string; organizationId: string; attachment: string };
  attachment?: string; contract?: string;
}

/** Updates the case and writes the audit entry, with the case version, in the caller's transaction. */
async function changeCase(q: Queryable, actor: Actor, caseId: string, prior: { status: string; version: number }, ch: CaseChange,
  action: string, message: string, extra: { reason?: string; offerOrganizationId?: string; offerId?: string; revision?: number } = {}) {
  const version = prior.version + 1;
  await q.query(
    `UPDATE cases SET version = $2, updated_at = now(),
        status = COALESCE($3, status), responsible_user_id = CASE WHEN $4::boolean THEN $5 ELSE responsible_user_id END,
        responsible_label = COALESCE($6, responsible_label),
        next_action_title = COALESCE($7, next_action_title), next_action_detail = COALESCE($8, next_action_detail), next_action_button = COALESCE($9, next_action_button),
        quoted_price = COALESCE($10::numeric, quoted_price), pricing_basis = COALESCE($11, pricing_basis), offer_revision = COALESCE($12, offer_revision),
        offer_organization_id = COALESCE($13, offer_organization_id), attachment_state = COALESCE($14, attachment_state), contract_state = COALESCE($15, contract_state)
      WHERE id = $1`,
    [caseId, version, ch.status ?? null, ch.responsibleUserId !== undefined, ch.responsibleUserId ?? null, ch.responsibleLabel ?? null,
      ch.next?.title ?? null, ch.next?.detail ?? null, ch.next?.button ?? null,
      ch.quote?.price ?? null, ch.quote?.basis ?? null, ch.quote?.revision ?? null, ch.quote?.organizationId ?? null,
      ch.quote?.attachment ?? ch.attachment ?? null, ch.contract ?? null],
  );
  await audit(q, {
    actor, actorLabel: await actorLabel(q, actor), entityType: 'case', entityId: caseId, action,
    priorStatus: prior.status, newStatus: ch.status ?? prior.status, reason: extra.reason ?? null, caseId, caseVersion: version,
    details: { message, offer_organization_id: extra.offerOrganizationId, offer_id: extra.offerId, revision: extra.revision },
  });
  return version;
}

async function actorLabel(q: Queryable, actor: Actor) {
  const m = actor.memberships.find(isActiveMembership);
  return m ? `${actor.fullName} · ${m.organization_name}` : actor.fullName;
}

async function userAndOrg(q: Queryable, userId: string, orgId: string) {
  return (await q.query<{ full_name: string; email: string; organization: string }>(
    `SELECT u.full_name, u.email, o.name AS organization FROM users u, organizations o WHERE u.id = $1 AND o.id = $2`, [userId, orgId])).rows[0];
}

/** A buyer issues a private RFQ. It opens a new case with the next ID; the buyer's company is the buyer. */
export async function createRfq(db: Db, actor: Actor | null, body: unknown, today: string) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const m = a.memberships.find((x) => isActiveMembership(x) && !x.is_operator_org && x.permissions.includes('rfq.create')
    && (!b.organization_id || b.organization_id === x.organization_id));
  if (!m) throw forbidden('Only a company admin with an active membership may issue a request for quotation.');
  const fields: Record<string, string> = {};
  const product = str(b.product), destination = str(b.destination), notes = str(b.notes), title = str(b.title);
  const quantity = str(b.quantity_t);
  if (product.length < 5 || product.length > 300) fields.product = 'Describe the product (5 to 300 characters).';
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0) fields.quantity_t = 'Enter the quantity in metric tonnes, for example 25000.';
  if (destination.length < 2 || destination.length > 120) fields.destination = 'Enter the delivery port or place.';
  if (title.length > 120) fields.title = 'Keep the title under 120 characters.';
  if (!isDate(b.window_from)) fields.window_from = 'Enter the first delivery day (YYYY-MM-DD).';
  if (!isDate(b.window_to)) fields.window_to = 'Enter the last delivery day (YYYY-MM-DD).';
  else if (isDate(b.window_from) && b.window_to < b.window_from) fields.window_to = 'The window must end on or after its first day.';
  if (!isDate(b.reply_deadline)) fields.reply_deadline = 'Enter the reply deadline (YYYY-MM-DD).';
  else if (b.reply_deadline < today) fields.reply_deadline = 'The reply deadline cannot be in the past.';
  else if (isDate(b.window_from) && b.reply_deadline > b.window_from) fields.reply_deadline = 'Replies must be due before the delivery window opens.';
  if (notes.length > 2000) fields.notes = 'Keep the notes under 2,000 characters.';
  if (Object.keys(fields).length) throw validation(fields);

  return db.tx(async (q) => {
    const year = '2027'; // pilot case numbering, as DGT-2027-027
    const last = (await q.query<{ n: number }>(
      `SELECT COALESCE(MAX(CAST(substring(id from 'DGT-${year}-([0-9]+)$') AS integer)), 0) AS n FROM cases WHERE id LIKE 'DGT-${year}-%'`)).rows[0].n;
    const caseId = `DGT-${year}-${String(Number(last) + 1).padStart(3, '0')}`;
    const rfqId = newId('rfq');
    const buyerLabel = `Buyer · ${a.fullName} · ${m.organization_name}`;
    await q.query(
      `INSERT INTO cases (id, title, status, version, responsible_user_id, responsible_label, next_action_title, next_action_detail, next_action_button,
                          product, quantity_t, destination, window_from, window_to, attachment_state, contract_state, settlement_state)
       VALUES ($1, $2, 'Request issued', 1, $3, $4, 'Invite suppliers to quote', 'Name an approved company and the person who should quote. Only invited companies see this request.',
               'Invite a supplier', $5, $6, $7, $8, $9, 'No offer yet', 'Awaiting offer selection', 'Awaiting delivery')`,
      [caseId, title || `${destination} cargo request`, a.userId, buyerLabel, product, quantity, destination, b.window_from, b.window_to],
    );
    const docId = newId('doc');
    const text = `REQUEST FOR QUOTATION - ${caseId} (FICTIONAL PILOT RECORD)\n\nBuyer: ${m.organization_name} (${a.fullName})\nProduct: ${product}\nQuantity: ${quantity} metric tonnes\nDestination and window: ${destination}, ${b.window_from} to ${b.window_to}\nReplies due by: ${b.reply_deadline}\n${notes ? `Notes: ${notes}\n` : ''}\nPrivate: only invited companies see this request, and each sees only its own offer.\n`;
    await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by)
                   VALUES ($1, $2, 'Request for quotation', 1, $3, 'text/plain; charset=utf-8', $4, $5, NULL, $6)`,
      [docId, caseId, `${caseId}-RFQ.txt`, Buffer.from(text), ['buyer', 'supplier', 'seller_finance'], a.userId]);
    await q.query(`INSERT INTO rfqs (id, case_id, buyer_organization_id, created_by, product, quantity_t, destination, window_from, window_to, reply_deadline, notes, status, document_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'open', $12)`,
      [rfqId, caseId, m.organization_id, a.userId, product, quantity, destination, b.window_from, b.window_to, b.reply_deadline, notes || null, docId]);
    await q.query(`INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status) VALUES ($1, $2, $3, $4, 'buyer', $5, 'active')`,
      [newId('asg'), caseId, a.userId, m.organization_id, CASE_ROLE_PERMISSIONS.buyer]);
    await audit(q, {
      actor: a, actorLabel: `${a.fullName} · ${m.organization_name}`, entityType: 'case', entityId: caseId, action: 'rfq_issued',
      priorStatus: null, newStatus: 'Request issued', caseId, caseVersion: 1,
      details: { message: `${a.fullName} issued a private request for ${fmtMoney(quantity)} t delivered in ${destination}.` },
    });
    return { caseId, rfqId, status: 'Request issued', version: 1 };
  });
}

/** The buyer invites one named active member of an approved company to quote. */
export async function inviteSupplier(db: Db, actor: Actor | null, caseId: string, body: unknown, today: string) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    const access = await requireCasePermission(q, a, caseId, 'rfq.invite');
    const c = await lockCase(q, caseId, b.expected_version);
    const rfq = await loadRfq(q, caseId);
    if (!rfq) throw notFound('This case has no request for quotation.');
    if (rfq.status !== 'open') throw conflict('The request is closed: an offer is already selected.');
    if (rfq.reply_deadline < today) throw conflict('The reply deadline has passed.');
    const orgId = str(b.organization_id), userId = str(b.user_id);
    const target = (await q.query<{ name: string; full_name: string; email: string; is_operator: boolean }>(
      `SELECT o.name, u.full_name, u.email, o.is_operator FROM organizations o JOIN memberships m ON m.organization_id = o.id JOIN users u ON u.id = m.user_id
        WHERE o.id = $1 AND u.id = $2 AND o.status = 'approved' AND m.status = 'active'`, [orgId, userId])).rows[0];
    if (!target || target.is_operator) throw validation({ user_id: 'Choose an active member of an approved partner company.' });
    if (orgId === access.organizationId) throw validation({ organization_id: 'Your own company cannot quote on its own request.' });
    if ((await invitedOrgIds(q, rfq.id)).has(orgId)) throw conflict(`${target.name} is already invited to quote.`);
    const existing = (await q.query<{ case_role: string; status: string }>(`SELECT case_role, status FROM case_assignments WHERE case_id = $1 AND user_id = $2`, [caseId, userId])).rows[0];
    if (existing && (existing.status === 'active' && existing.case_role !== 'supplier')) throw conflict('This person already has another role on this case.');
    await q.query(`INSERT INTO rfq_invitations (id, rfq_id, organization_id, invited_user_id, invited_by) VALUES ($1, $2, $3, $4, $5)`,
      [newId('rinv'), rfq.id, orgId, userId, a.userId]);
    if (existing) {
      await q.query(`UPDATE case_assignments SET status = 'active', case_role = 'supplier', organization_id = $3, permissions = $4 WHERE case_id = $1 AND user_id = $2`,
        [caseId, userId, orgId, CASE_ROLE_PERMISSIONS.supplier]);
    } else {
      await q.query(`INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status) VALUES ($1, $2, $3, $4, 'supplier', $5, 'active')`,
        [newId('asg'), caseId, userId, orgId, CASE_ROLE_PERMISSIONS.supplier]);
    }
    const firstInvite = c.status === 'Request issued';
    const version = await changeCase(q, a, caseId, c, firstInvite
      ? { next: { title: 'Waiting for offers', detail: `Invited companies reply by ${fmtDay(rfq.reply_deadline)}. You can invite more suppliers until then.`, button: '' } }
      : {}, 'supplier_invited', `${a.fullName} invited ${target.name} to quote.`, { offerOrganizationId: orgId });
    await outbox(q, {
      type: 'rfq.invitation', caseId, entityType: 'rfq', entityId: rfq.id, entityVersion: version, recipientName: target.full_name, recipientEmail: target.email,
      subject: `${caseId}: private request for quotation`,
      body: `Dear ${target.full_name},\n\n${(await userAndOrg(q, a.userId, access.organizationId)).organization} invites ${target.name} to quote privately on ${caseId}: ${fmtMoney(rfq.quantity_t)} t, ${rfq.destination}, ${fmtDay(rfq.window_from)} to ${fmtDay(rfq.window_to)}. Replies are due by ${fmtDay(rfq.reply_deadline)}.\nOnly the buyer sees your offer.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/cases/${caseId}`,
    });
    return { invited: target.name, version };
  });
}

interface SpecFile { filename: string; content: Buffer; }

function parseRevision(b: Record<string, unknown>, today: string, file: SpecFile | null) {
  const fields: Record<string, string> = {};
  const price = str(b.price), currency = (str(b.currency) || 'USD').toUpperCase();
  const deliveryBasis = str(b.delivery_basis), freight = str(b.freight), paymentTerms = str(b.payment_terms), specification = str(b.specification), note = str(b.note);
  const validUntil = str(b.valid_until);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(price) || Number(price) <= 0) fields.price = 'Enter the price per tonne, for example 710 or 710.50.';
  if (!['USD', 'EUR'].includes(currency)) fields.currency = 'Choose USD or EUR.';
  if (deliveryBasis.length < 3 || deliveryBasis.length > 200) fields.delivery_basis = 'Describe the delivery basis, for example "Delivered Rotterdam".';
  if (!['included', 'excluded'].includes(freight)) fields.freight = 'Say whether freight is included.';
  if (!isDate(validUntil)) fields.valid_until = 'Enter the last day the offer is valid (YYYY-MM-DD).';
  else if (validUntil < today) fields.valid_until = 'The validity date cannot be in the past.';
  if (paymentTerms.length < 3 || paymentTerms.length > 300) fields.payment_terms = 'Describe the payment terms.';
  if (specification.length < 3 || specification.length > 1000) fields.specification = 'Summarise the product specification (3 to 1,000 characters).';
  if (note.length > 1000) fields.note = 'Keep the note under 1,000 characters.';
  if (file) {
    if (file.content.length === 0) fields.specification_file = 'The file is empty.';
    else if (file.content.length > MAX_PDF_BYTES) fields.specification_file = 'The specification sheet must be 5 MB or smaller.';
    else if (file.content.subarray(0, 5).toString('latin1') !== '%PDF-') fields.specification_file = 'Attach the specification sheet as a PDF file.';
  }
  if (Object.keys(fields).length) throw validation(fields);
  return { price, currency, deliveryBasis, freight, validUntil, paymentTerms, specification, note: note || null };
}

/** Reads `specification_file` from a JSON body ({filename, content_base64}) or from a page upload ({filename, content}). */
export function specFileFrom(b: Record<string, unknown>): SpecFile | null {
  const f = b.specification_file as any;
  if (!f) return null;
  if (Buffer.isBuffer(f.content)) return f.content.length ? { filename: String(f.filename || 'specification.pdf'), content: f.content } : null;
  if (typeof f.content_base64 === 'string') return { filename: String(f.filename || 'specification.pdf'), content: Buffer.from(f.content_base64, 'base64') };
  return null;
}

/** Milestone 4: the sheet may come from an emailed attachment of the same company ("Submit v2 with this attachment"). */
async function specFileOrEmailed(q: Queryable, access: CaseAccess, caseId: string, b: Record<string, unknown>) {
  const file = specFileFrom(b);
  const attId = str(b.specification_document_id);
  if (file || !attId) return { file, emailed: null };
  const emailed = await emailedSpecFile(q, access, caseId, attId);
  return { file: { filename: emailed.filename, content: emailed.content } as SpecFile, emailed };
}

async function markEmailedUsed(q: Queryable, emailed: { id: string } | null, revId: string) {
  if (!emailed) return;
  const r = await q.query(`UPDATE inbound_attachments SET used_by_revision_id = $2 WHERE id = $1 AND used_by_revision_id IS NULL RETURNING id`, [emailed.id, revId]);
  if (!r.rows.length) throw conflict('This emailed attachment is already part of a revision.');
}

async function insertRevision(q: Queryable, a: Actor, caseId: string, offerId: string, org: { id: string; name: string }, revision: number,
  r: ReturnType<typeof parseRevision>, file: SpecFile | null) {
  const revId = newId('rev');
  const roles = ['buyer', 'supplier', 'seller_finance'];
  let specDocId: string | null = null;
  if (file) {
    specDocId = newId('doc');
    await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by)
                   VALUES ($1, $2, $3, $4, $5, 'application/pdf', $6, $7, $8, $9)`,
      [specDocId, caseId, `${org.name} specification sheet (v${revision})`, revision, `${caseId}-${org.id}-specification-v${revision}.pdf`, file.content, roles, org.id, a.userId]);
  }
  const offerDocId = newId('doc');
  const text = `OFFER ${caseId} v${revision} - ${org.name} (FICTIONAL PILOT RECORD)\n\nSupplier: ${org.name} (${a.fullName})\nPrice: ${r.currency} ${r.price}/t ${r.freight === 'included' ? 'including' : 'excluding'} freight\nDelivery basis: ${r.deliveryBasis}\nValid until: ${r.validUntil}\nPayment terms: ${r.paymentTerms}\nSpecification: ${r.specification}\nSpecification sheet: ${file ? 'ATTACHED (' + file.filename + ')' : 'NOT ATTACHED'}\n${r.note ? `Note: ${r.note}\n` : ''}\nAll people, companies, terms and dates are fictional.\n`;
  await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by)
                 VALUES ($1, $2, $3, $4, $5, 'text/plain; charset=utf-8', $6, $7, $8, $9)`,
    [offerDocId, caseId, `${org.name} offer v${revision}${file ? '' : ' (no specification sheet)'}`, revision, `${caseId}-${org.id}-offer-v${revision}.txt`, Buffer.from(text), roles, org.id, a.userId]);
  await q.query(`INSERT INTO offer_revisions (id, offer_id, revision, price, currency, delivery_basis, freight, valid_until, payment_terms, specification,
                                              spec_document_id, offer_document_id, note, submitted_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [revId, offerId, revision, r.price, r.currency, r.deliveryBasis, r.freight, r.validUntil, r.paymentTerms, r.specification, specDocId, offerDocId, r.note, a.userId]);
  return { revId, specDocId };
}

async function buyerOf(q: Queryable, rfq: RfqRow) {
  return (await q.query<{ full_name: string; email: string; organization: string }>(
    `SELECT u.full_name, u.email, o.name AS organization FROM users u, organizations o WHERE u.id = $1 AND o.id = $2`, [rfq.created_by, rfq.buyer_organization_id])).rows[0];
}

/** An invited supplier submits its company's first offer (v1). */
export async function submitOffer(db: Db, actor: Actor | null, caseId: string, body: unknown, today: string) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    const access = await requireCasePermission(q, a, caseId, 'offer.submit');
    const { file, emailed } = await specFileOrEmailed(q, access, caseId, b);
    const r = parseRevision(b, today, file);
    const c = await lockCase(q, caseId, b.expected_version);
    const rfq = await loadRfq(q, caseId);
    if (!rfq) throw notFound('This case has no request for quotation.');
    if (!(await invitedOrgIds(q, rfq.id)).has(access.organizationId)) throw forbidden('Your company has not been invited to quote on this request.');
    if (rfq.status !== 'open') throw conflict('The request is closed: an offer is already selected.');
    if (rfq.reply_deadline < today) throw conflict('The reply deadline has passed.');
    if ((await loadOffers(q, caseId, access.organizationId)).length) throw conflict('Your company already has an offer on this request. Submit a revision instead.');
    const org = { id: access.organizationId, name: (await userAndOrg(q, a.userId, access.organizationId)).organization };
    const offerId = newId('off');
    await q.query(`INSERT INTO offers (id, rfq_id, case_id, organization_id, status, current_revision) VALUES ($1, $2, $3, $4, 'under_review', 1)`,
      [offerId, rfq.id, caseId, org.id]);
    const { revId, specDocId } = await insertRevision(q, a, caseId, offerId, org, 1, r, file);
    await markEmailedUsed(q, emailed, revId);
    const buyer = await buyerOf(q, rfq);
    const version = await changeCase(q, a, caseId, c, {
      status: 'Offer under review', responsibleUserId: rfq.created_by, responsibleLabel: `Buyer · ${buyer.full_name} · ${buyer.organization}`,
      next: { title: `Review ${org.name}'s offer`, detail: `${org.name} quoted ${r.currency} ${fmtMoney(r.price)}/t ${specDocId ? 'with' : 'without'} a specification sheet. Compare the offers, return one for correction or select a revision.`, button: 'Review the offers' },
      quote: { price: r.price, basis: `${r.freight === 'included' ? 'including' : 'excluding'} freight`, revision: 'v1', organizationId: org.id, attachment: specDocId ? 'Specification sheet attached (v1)' : 'Missing from v1' },
    }, 'offer_submitted', `${org.name} submitted v1 ${specDocId ? 'with' : 'without'} the specification sheet.`, { offerOrganizationId: org.id, offerId, revision: 1 });
    await outbox(q, {
      type: 'offer.submitted', caseId, entityType: 'offer', entityId: offerId, entityVersion: version, recipientName: buyer.full_name, recipientEmail: buyer.email,
      subject: `${caseId}: ${org.name} submitted offer v1`, body: `Dear ${buyer.full_name},\n\n${org.name} submitted offer v1 on ${caseId}. Open the case to compare the offers.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/cases/${caseId}#offers`,
    });
    return { offerId, revisionId: revId, revision: 1, status: 'under_review', caseVersion: version };
  });
}

/** The supplier submits the next revision after a correction request. The earlier revision stays unchanged. */
export async function reviseOffer(db: Db, actor: Actor | null, caseId: string, offerId: string, body: unknown, today: string) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    const access = await requireCasePermission(q, a, caseId, 'offer.submit');
    const offer = (await loadOffers(q, caseId)).find((o) => o.id === offerId);
    if (!offer) throw notFound('Offer not found.');
    if (offer.organization_id !== access.organizationId) throw forbidden('You can only revise your own company’s offer.');
    const { file, emailed } = await specFileOrEmailed(q, access, caseId, b);
    const r = parseRevision(b, today, file);
    const c = await lockCase(q, caseId, b.expected_version);
    const rfq = (await loadRfq(q, caseId))!;
    const fresh = (await q.query<{ status: string; current_revision: number }>(`SELECT status, current_revision FROM offers WHERE id = $1 FOR UPDATE`, [offerId])).rows[0];
    if (rfq.status !== 'open') throw conflict('The request is closed: an offer is already selected.');
    if (fresh.status !== 'correction_requested') throw conflict(fresh.status === 'under_review'
      ? 'Your offer is under review. You can revise it when the buyer returns it for correction.'
      : `This offer is ${OFFER_STATUS_LABELS[fresh.status].toLowerCase()} and cannot be revised.`);
    if (b.expected_revision !== undefined && b.expected_revision !== '' && Number(b.expected_revision) !== fresh.current_revision) {
      throw conflict('A newer revision was already submitted. Reload the page.');
    }
    const revision = fresh.current_revision + 1;
    const org = { id: offer.organization_id, name: offer.organization_name };
    const { revId, specDocId } = await insertRevision(q, a, caseId, offerId, org, revision, r, file);
    await markEmailedUsed(q, emailed, revId);
    await q.query(`UPDATE offers SET status = 'under_review', current_revision = $2, status_reason = NULL, updated_at = now() WHERE id = $1`, [offerId, revision]);
    const buyer = await buyerOf(q, rfq);
    const version = await changeCase(q, a, caseId, c, {
      status: 'Revised offer under review', responsibleUserId: rfq.created_by, responsibleLabel: `Buyer · ${buyer.full_name} · ${buyer.organization}`,
      next: { title: `Review ${org.name}'s revised offer`, detail: `${org.name} submitted v${revision} ${specDocId ? 'with' : 'without'} the specification sheet. Check the attachment, then select a revision.`, button: 'Review the offers' },
      quote: { price: r.price, basis: `${r.freight === 'included' ? 'including' : 'excluding'} freight`, revision: `v${revision}`, organizationId: org.id, attachment: specDocId ? `Specification sheet attached (v${revision})` : `Missing from v${revision}` },
    }, 'offer_revised', `${org.name} submitted v${revision} ${specDocId ? 'with' : 'without'} the specification sheet. v${revision - 1} is kept unchanged.`, { offerOrganizationId: org.id, offerId, revision });
    await outbox(q, {
      type: 'offer.revised', caseId, entityType: 'offer', entityId: offerId, entityVersion: version, recipientName: buyer.full_name, recipientEmail: buyer.email,
      subject: `${caseId}: ${org.name} submitted revised offer v${revision}`, body: `Dear ${buyer.full_name},\n\n${org.name} submitted v${revision} on ${caseId}. Check the attachment and select a revision when ready.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/cases/${caseId}#offers`,
    });
    return { offerId, revisionId: revId, revision, status: 'under_review', caseVersion: version };
  });
}

/** The buyer returns the current revision with a reason. The revision is kept; the supplier is assigned the correction. */
export async function requestCorrection(db: Db, actor: Actor | null, caseId: string, offerId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason);
  return db.tx(async (q) => {
    await requireCasePermission(q, a, caseId, 'offer.request_correction');
    if (reason.length < 10 || reason.length > 1000) throw validation({ reason: 'Give the supplier a reason (10 to 1,000 characters).' });
    const c = await lockCase(q, caseId, b.expected_version);
    const rfq = (await loadRfq(q, caseId))!;
    const offer = (await loadOffers(q, caseId)).find((o) => o.id === offerId);
    if (!offer) throw notFound('Offer not found.');
    const fresh = (await q.query<{ status: string; current_revision: number }>(`SELECT status, current_revision FROM offers WHERE id = $1 FOR UPDATE`, [offerId])).rows[0];
    if (rfq.status !== 'open') throw conflict('The request is closed: an offer is already selected.');
    if (fresh.status !== 'under_review') throw conflict(`This offer is ${OFFER_STATUS_LABELS[fresh.status].toLowerCase()}, so it cannot be returned now.`);
    if (b.revision !== undefined && b.revision !== '' && Number(b.revision) !== fresh.current_revision) throw conflict(`v${b.revision} is not the current revision.`);
    const rev = (await loadRevisions(q, offerId)).find((r) => r.revision === fresh.current_revision)!;
    await q.query(`INSERT INTO correction_requests (id, offer_id, revision_id, reason, requested_by) VALUES ($1, $2, $3, $4, $5)`, [newId('corr'), offerId, rev.id, reason, a.userId]);
    await q.query(`UPDATE offers SET status = 'correction_requested', status_reason = $2, updated_at = now() WHERE id = $1`, [offerId, reason]);
    await supersedeCorrectionDrafts(q, rev.id, a);
    const supplier = await userAndOrg(q, rev.submitted_by, offer.organization_id);
    const version = await changeCase(q, a, caseId, c, {
      status: 'Correction requested', responsibleUserId: rev.submitted_by, responsibleLabel: `Supplier · ${supplier.full_name} · ${supplier.organization}`,
      next: { title: `Waiting for ${offer.organization_name}'s revised offer`, detail: `v${rev.revision} was returned: ${reason}`, button: '' },
      attachment: `Requested from ${offer.organization_name} (v${rev.revision} returned)`,
    }, 'correction_requested', `${a.fullName} returned ${offer.organization_name}'s v${rev.revision} and assigned ${supplier.full_name} the correction. v${rev.revision} is kept.`,
    { reason, offerOrganizationId: offer.organization_id, offerId, revision: rev.revision });
    await outbox(q, {
      type: 'offer.correction_requested', caseId, entityType: 'offer', entityId: offerId, entityVersion: version, recipientName: supplier.full_name, recipientEmail: supplier.email,
      subject: `${caseId}: correction requested on v${rev.revision}`, body: `Dear ${supplier.full_name},\n\nThe buyer returned your offer v${rev.revision} on ${caseId} with this reason:\n"${reason}"\nPlease submit a revised offer. Your v${rev.revision} is kept unchanged.\n\nDGT operations (local preview, not sent)`,
      linkPath: `/cases/${caseId}#your-offer`,
    });
    return { offerId, status: 'correction_requested', revision: rev.revision, caseStatus: 'Correction requested', caseVersion: version };
  });
}

/** A supplier withdraws its own company's offer before the award. It stays in the history. */
export async function withdrawOffer(db: Db, actor: Actor | null, caseId: string, offerId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason);
  return db.tx(async (q) => {
    const access = await requireCasePermission(q, a, caseId, 'offer.withdraw');
    const offer = (await loadOffers(q, caseId)).find((o) => o.id === offerId);
    if (!offer) throw notFound('Offer not found.');
    if (offer.organization_id !== access.organizationId) throw forbidden('You can only withdraw your own company’s offer.');
    if (reason.length < 5 || reason.length > 1000) throw validation({ reason: 'Give a reason (5 to 1,000 characters).' });
    const c = await lockCase(q, caseId, b.expected_version);
    const rfq = (await loadRfq(q, caseId))!;
    const fresh = (await q.query<{ status: string }>(`SELECT status FROM offers WHERE id = $1 FOR UPDATE`, [offerId])).rows[0];
    if (rfq.status !== 'open') throw conflict('The request is closed: an offer is already selected.');
    if (!['under_review', 'correction_requested'].includes(fresh.status)) throw conflict(`This offer is ${OFFER_STATUS_LABELS[fresh.status].toLowerCase()}.`);
    await q.query(`UPDATE offers SET status = 'withdrawn', status_reason = $2, updated_at = now() WHERE id = $1`, [offerId, reason]);
    const live = (await loadOffers(q, caseId)).filter((o) => ['under_review', 'correction_requested'].includes(o.status));
    const buyer = await buyerOf(q, rfq);
    const version = await changeCase(q, a, caseId, c, live.length
      ? { next: { title: 'Review the remaining offers', detail: `${offer.organization_name} withdrew its offer.`, button: 'Review the offers' }, responsibleUserId: rfq.created_by, responsibleLabel: `Buyer · ${buyer.full_name} · ${buyer.organization}` }
      : { status: 'Request issued', responsibleUserId: rfq.created_by, responsibleLabel: `Buyer · ${buyer.full_name} · ${buyer.organization}`, next: { title: 'Waiting for offers', detail: `${offer.organization_name} withdrew its offer. No offer is open.`, button: '' } },
      'offer_withdrawn', `${offer.organization_name} withdrew its offer.`, { reason, offerOrganizationId: offer.organization_id, offerId });
    await outbox(q, {
      type: 'offer.withdrawn', caseId, entityType: 'offer', entityId: offerId, entityVersion: version, recipientName: buyer.full_name, recipientEmail: buyer.email,
      subject: `${caseId}: ${offer.organization_name} withdrew its offer`, body: `Dear ${buyer.full_name},\n\n${offer.organization_name} withdrew its offer on ${caseId}. Reason: ${reason}\n\nDGT operations (local preview, not sent)`,
      linkPath: `/cases/${caseId}#offers`,
    });
    return { offerId, status: 'withdrawn', caseVersion: version };
  });
}

/**
 * The buyer selects exactly one eligible revision. The award is locked to it (one award per RFQ: a unique key),
 * the RFQ closes, and the other suppliers learn only that they were not selected.
 */
export async function selectRevision(db: Db, actor: Actor | null, caseId: string, body: unknown, today: string) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  try {
    return await db.tx(async (q) => {
      await requireCasePermission(q, a, caseId, 'offer.select');
      const c = await lockCase(q, caseId, b.expected_version);
      const rfq = (await loadRfq(q, caseId));
      if (!rfq) throw notFound('This case has no request for quotation.');
      const award = await loadAward(q, caseId);
      if (award) throw conflict(`An offer is already selected: ${award.organization_name} v${award.revision}.`);
      const offers = await loadOffers(q, caseId);
      const offer = offers.find((o) => o.id === str(b.offer_id));
      if (!offer) throw notFound('Offer not found.');
      const revs = await loadRevisions(q, offer.id);
      const rev = revs.find((r) => r.revision === Number(b.revision) || r.id === b.revision_id);
      if (!rev) throw notFound('Revision not found.');
      const blocked = blockedReason(rfq, offer, rev, today, null);
      if (blocked) throw conflict(`v${rev.revision} cannot be selected: ${blocked}.`);
      await q.query(`INSERT INTO awards (id, rfq_id, case_id, offer_id, revision_id, selected_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        [newId('awd'), rfq.id, caseId, offer.id, rev.id, a.userId]);
      await q.query(`UPDATE rfqs SET status = 'awarded' WHERE id = $1`, [rfq.id]);
      await q.query(`UPDATE offers SET status = 'selected', updated_at = now() WHERE id = $1`, [offer.id]);
      const losers = offers.filter((o) => o.id !== offer.id && o.status !== 'withdrawn');
      for (const o of losers) await q.query(`UPDATE offers SET status = 'not_selected', updated_at = now() WHERE id = $1`, [o.id]);
      const total = Number(rfq.quantity_t) * Number(rev.price);
      const version = await changeCase(q, a, caseId, c, {
        status: 'Offer selected', responsibleUserId: a.userId, responsibleLabel: c.responsible_label.startsWith('Buyer') ? c.responsible_label : `Buyer · ${a.fullName} · ${(await userAndOrg(q, a.userId, rfq.buyer_organization_id)).organization}`,
        next: { title: 'Sign the contract', detail: `The award is locked to ${offer.organization_name} v${rev.revision} at ${rev.currency} ${fmtMoney(rev.price)}/t (${rev.currency} ${fmtMoney(total)} for ${fmtMoney(rfq.quantity_t)} t). Contract signatures arrive in milestone 3.`, button: 'Sign the contract' },
        quote: { price: rev.price, basis: `${rev.freight === 'included' ? 'including' : 'excluding'} freight`, revision: `v${rev.revision}`, organizationId: offer.organization_id, attachment: rev.spec_document_id ? `Specification sheet attached (v${rev.revision})` : 'Missing' },
        contract: 'Awaiting signatures (milestone 3)',
      }, 'offer_selected', `${a.fullName} selected ${offer.organization_name} v${rev.revision}. The award is locked to that revision.`,
      { offerOrganizationId: offer.organization_id, offerId: offer.id, revision: rev.revision });
      // Each supplier that did not win sees only its own line.
      for (const o of losers) {
        await audit(q, {
          actor: a, actorLabel: await actorLabel(q, a), entityType: 'case', entityId: caseId, action: 'offer_not_selected', priorStatus: 'Offer selected', newStatus: 'Offer selected',
          caseId, caseVersion: version, details: { message: `The buyer selected another offer. ${o.organization_name}'s offer was not selected.`, offer_organization_id: o.organization_id, offer_id: o.id },
        });
      }
      // Milestone 3: the award opens the dossier with contract v1 drafted from the selected revision.
      await draftContract(q, caseId, a.userId);
      await refreshCaseHeadline(q, caseId);
      const winner = await userAndOrg(q, rev.submitted_by, offer.organization_id);
      await outbox(q, {
        type: 'offer.selected', caseId, entityType: 'award', entityId: offer.id, entityVersion: version, recipientName: winner.full_name, recipientEmail: winner.email,
        subject: `${caseId}: your offer v${rev.revision} was selected`, body: `Dear ${winner.full_name},\n\nThe buyer selected ${offer.organization_name}'s offer v${rev.revision} on ${caseId}. Contract v1 is drafted from your revision; the buyer signs first, then you countersign the same version.\n\nDGT operations (local preview, not sent)`,
        linkPath: `/cases/${caseId}`,
      });
      for (const o of losers) {
        const last = (await loadRevisions(q, o.id)).pop()!;
        const person = await userAndOrg(q, last.submitted_by, o.organization_id);
        await outbox(q, {
          type: 'offer.not_selected', caseId, entityType: 'offer', entityId: o.id, entityVersion: version, recipientName: person.full_name, recipientEmail: person.email,
          subject: `${caseId}: request closed`, body: `Dear ${person.full_name},\n\nThe buyer closed the request ${caseId} and selected another offer. Your offer was not selected. Thank you for quoting.\n\nDGT operations (local preview, not sent)`,
          linkPath: `/cases/${caseId}`,
        });
      }
      return { awardedOfferId: offer.id, revision: rev.revision, revisionId: rev.id, caseStatus: 'Offer selected', caseVersion: version, total: String(total) };
    });
  } catch (e: any) {
    // A simultaneous selection that lost the race hits the unique key on awards: answer 409, change nothing.
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('An offer was selected at the same moment. Reload the page.');
    throw e;
  }
}

