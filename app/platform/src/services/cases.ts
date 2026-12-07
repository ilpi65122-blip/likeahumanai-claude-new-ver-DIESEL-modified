// Case DGT-2027-027 views, export and document download, each filtered by the signed-in user's case access.
import type { Queryable } from '../db.js';
import { CASE_ROLE_LABELS, getCaseAccess, isOperator, requireActor, requireCasePermission, type Actor, type CaseAccess } from '../authz.js';
import { forbidden, notFound } from '../security.js';
import { offersFor, sellerHeadline } from './rfq.js';
import { deskFigures, dossierFor, SETTLEMENT_STATUSES, settlementHeadline } from './settlement.js';

export interface CaseRow {
  id: string; title: string; status: string; version: number; responsible_label: string;
  next_action_title: string; next_action_detail: string; next_action_button: string;
  product: string; quantity_t: string; quantity_unit: string; destination: string; window_from: string; window_to: string;
  quoted_price: string | null; price_currency: string; price_unit: string; pricing_basis: string | null;
  offer_revision: string | null; offer_organization_id: string | null; attachment_state: string | null; contract_state: string | null; settlement_state: string | null;
  fictional: boolean;
}

const SELLER_SIDE = new Set(['supplier', 'seller_finance']);
const isSellerSide = (access: CaseAccess) => SELLER_SIDE.has(access.role);

/**
 * What the signed-in user sees as the case status, responsible person and next action.
 * Buyer and operator: the case record. Supplier side: its own offer only, never a rival's (milestone 2).
 */
async function headline(q: Queryable, access: CaseAccess, c: CaseRow) {
  // Milestone 3: after the award, the dossier gives the status and next action to the buyer, the operator and the
  // winning company. A supplier that did not win keeps its own offer's view ("Not selected").
  if (SETTLEMENT_STATUSES.has(c.status)) {
    const s = await settlementHeadline(q, access, c.id);
    if (s) return s;
  }
  if (isSellerSide(access)) return sellerHeadline(q, access, c);
  const href = c.next_action_button === 'Invite a supplier' ? '#invite' : ['Review the offers', 'Request missing specification'].includes(c.next_action_button) ? '#offers' : '';
  return {
    status: c.status, responsible: c.responsible_label,
    nextAction: {
      title: c.next_action_title, detail: c.next_action_detail,
      // The operator views the case but takes no buyer decision.
      button: access.role === 'operator' ? '' : c.next_action_button, href,
    },
  };
}

export async function listMyCases(q: Queryable, actor: Actor | null) {
  const a = requireActor(actor);
  let ids: string[];
  if (isOperator(a, 'case.view_all')) {
    ids = (await q.query<{ id: string }>(`SELECT id FROM cases ORDER BY id`)).rows.map((r) => r.id);
  } else {
    ids = (await q.query<{ case_id: string }>(`SELECT case_id FROM case_assignments WHERE user_id = $1 ORDER BY case_id`, [a.userId])).rows.map((r) => r.case_id);
  }
  const out = [];
  for (const id of ids) {
    const access = await getCaseAccess(q, a, id);
    if (!access) continue;
    const c = (await q.query<CaseRow>(`SELECT * FROM cases WHERE id = $1`, [id])).rows[0];
    if (access.permissions.includes('case.view')) {
      const h = await headline(q, access, c);
      const deadline = (await q.query<{ reply_deadline: string; status: string }>(`SELECT reply_deadline, status FROM rfqs WHERE case_id = $1`, [id])).rows[0];
      const figures = SETTLEMENT_STATUSES.has(c.status) ? await deskFigures(q, access, id) : null;
      out.push({
        id: c.id, title: c.title, role: access.role, roleLabel: CASE_ROLE_LABELS[access.role], scope: 'case' as const,
        status: h.status, responsible: h.responsible, nextAction: h.nextAction.title,
        replyDeadline: deadline && deadline.status === 'open' ? new Date(deadline.reply_deadline).toISOString().slice(0, 10) : null,
        // Milestone 3: open balance and open exceptions, only for the parties of the selected offer and the operator.
        balance: figures?.balance ?? null, currency: figures?.currency ?? null, openExceptions: figures?.openExceptions ?? [],
        actionForMe: !!h.nextAction.button,
      });
    } else if (access.permissions.includes('introduction.view')) {
      out.push({ id: c.id, title: 'Introduction record', role: access.role, roleLabel: CASE_ROLE_LABELS[access.role], scope: 'introduction' as const });
    }
  }
  return out;
}

async function introduction(q: Queryable, caseId: string) {
  const intro = (await q.query<{ id: string; summary: string; introduced_at: string; broker_name: string; broker_org: string }>(
    `SELECT i.id, i.summary, i.introduced_at, u.full_name AS broker_name, o.name AS broker_org
       FROM introductions i JOIN users u ON u.id = i.broker_user_id JOIN organizations o ON o.id = i.broker_organization_id
      WHERE i.case_id = $1`,
    [caseId],
  )).rows[0];
  if (!intro) return null;
  const acks = (await q.query<{ organization: string; acknowledged_by: string; acknowledged_at: string }>(
    `SELECT o.name AS organization, u.full_name AS acknowledged_by, a.acknowledged_at
       FROM introduction_acknowledgements a JOIN organizations o ON o.id = a.organization_id JOIN users u ON u.id = a.acknowledged_by
      WHERE a.introduction_id = $1 ORDER BY o.name`,
    [intro.id],
  )).rows;
  return { broker: `${intro.broker_name} · ${intro.broker_org}`, summary: intro.summary, introducedAt: intro.introduced_at, acknowledgements: acks };
}

async function parties(q: Queryable, caseId: string, hideSellerOrgsExcept?: string) {
  const { rows } = await q.query<{ full_name: string; organization: string; organization_id: string; case_role: keyof typeof CASE_ROLE_LABELS }>(
    `SELECT u.full_name, o.name AS organization, o.id AS organization_id, ca.case_role FROM case_assignments ca
       JOIN users u ON u.id = ca.user_id JOIN organizations o ON o.id = ca.organization_id
      WHERE ca.case_id = $1 AND ca.status = 'active' AND ca.case_role <> 'broker'
      ORDER BY array_position(ARRAY['buyer','supplier','seller_finance','operator'], ca.case_role::text), u.full_name`,
    [caseId],
  );
  return rows
    .filter((r) => !hideSellerOrgsExcept || !SELLER_SIDE.has(r.case_role) || r.organization_id === hideSellerOrgsExcept)
    .map((r) => ({ name: r.full_name, organization: r.organization, role: CASE_ROLE_LABELS[r.case_role] }));
}

async function documentsFor(q: Queryable, caseId: string, access: CaseAccess) {
  const { rows } = await q.query<{ id: string; title: string; version: number; filename: string; access_roles: string[]; owner_organization_id: string | null; fictional: boolean }>(
    `SELECT id, title, version, filename, access_roles, owner_organization_id, fictional FROM documents WHERE case_id = $1 ORDER BY title, version`,
    [caseId],
  );
  return rows.filter((d) => mayOpenDocument(access, d)).map(({ access_roles, owner_organization_id, ...d }) => d);
}

/** Document scope: the case role must be listed, and a company's own submission is closed to other supplier-side companies. */
function mayOpenDocument(access: CaseAccess, d: { access_roles: string[]; owner_organization_id: string | null }): boolean {
  if (access.role === 'operator') return true;
  if (!d.access_roles.includes(access.role)) return false;
  if (d.owner_organization_id && SELLER_SIDE.has(access.role) && d.owner_organization_id !== access.organizationId) return false;
  return true;
}

/**
 * Case history. A supplier-side company sees general entries, entries about its own offer and entries made by its own
 * people, never an entry about another company's offer or made by another supplier-side company.
 */
async function history(q: Queryable, caseId: string, sellerOrg?: string) {
  const { rows } = await q.query(
    `SELECT a.at, a.actor_label, a.action, a.prior_status, a.new_status, a.reason, a.case_version, a.details FROM audit_log a
      WHERE a.case_id = $1 AND a.entity_type = 'case'
        AND ($2::text IS NULL
             OR a.details->>'offer_organization_id' = $2::text
             OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = a.actor_user_id AND m.organization_id = $2::text)
             OR (a.details->>'offer_organization_id' IS NULL
                 AND NOT EXISTS (SELECT 1 FROM case_assignments ca WHERE ca.case_id = a.case_id AND ca.user_id = a.actor_user_id
                                  AND ca.case_role IN ('supplier', 'seller_finance') AND ca.organization_id <> $2::text)))
      ORDER BY a.id`,
    [caseId, sellerOrg ?? null],
  );
  // A supplier never sees the reason another company gave, nor a reason on an entry about another company's offer.
  return rows;
}

/** Whether a supplier-side company took part in the introduction (it acknowledged it). Others do not see it. */
async function sawIntroduction(q: Queryable, caseId: string, organizationId: string) {
  return (await q.query(`SELECT 1 FROM introductions i JOIN introduction_acknowledgements a ON a.introduction_id = i.id
                          WHERE i.case_id = $1 AND a.organization_id = $2`, [caseId, organizationId])).rows.length > 0;
}

/** The case as the signed-in user may see it. The introduction-only broker gets the introduction and nothing else. */
export async function getCase(q: Queryable, actor: Actor | null, caseId: string, today = new Date().toISOString().slice(0, 10)) {
  const a = requireActor(actor);
  const access = await getCaseAccess(q, a, caseId);
  if (!access || !(access.permissions.includes('case.view') || access.permissions.includes('introduction.view'))) {
    throw forbidden('You do not have access to this case record.');
  }
  const c = (await q.query<CaseRow>(`SELECT * FROM cases WHERE id = $1`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  const base = { id: c.id, role: access.role, roleLabel: CASE_ROLE_LABELS[access.role], permissions: access.permissions, fictional: c.fictional };
  const seller = isSellerSide(access);
  // A supplier-side company that was not part of the introduction (it names the introduced supplier) does not see it.
  const intro = access.permissions.includes('introduction.view') && (!seller || await sawIntroduction(q, caseId, access.organizationId))
    ? await introduction(q, caseId) : null;
  if (!access.permissions.includes('case.view')) {
    return { ...base, scope: 'introduction' as const, introduction: intro };
  }
  const h = await headline(q, access, c);
  const quoting = await offersFor(q, access, caseId, today);
  // Quote fields: the buyer and the operator see the case's latest offer; a supplier sees only its own company's offer.
  let quote: { price: string | null; basis: string | null; revision: string | null; attachment: string | null };
  if (seller) {
    const own = quoting?.offers[0];
    const cur = own?.revisions[own.revisions.length - 1];
    quote = cur
      ? { price: cur.price, basis: `${cur.freight === 'included' ? 'including' : 'excluding'} freight`, revision: cur.label,
          attachment: cur.complete ? `Specification sheet attached (${cur.label})` : `Missing from ${cur.label}` }
      : { price: null, basis: null, revision: null, attachment: null };
  } else {
    quote = { price: c.quoted_price, basis: c.pricing_basis, revision: c.offer_revision, attachment: c.attachment_state };
  }
  // A supplier that did not win learns only that its own offer was not selected: no contract, delivery or settlement.
  const lost = seller && !quoting?.award && quoting?.rfq.status === 'awarded';
  const contract = lost ? 'Not applicable: another offer was selected' : c.contract_state;
  const settlement = lost ? 'Not applicable: another offer was selected' : c.settlement_state;
  const dossier = !lost && access.permissions.includes('contract.view') ? await dossierFor(q, access, caseId) : null;
  return {
    ...base,
    scope: 'case' as const,
    title: c.title,
    status: h.status,
    version: c.version,
    responsible: h.responsible,
    nextAction: h.nextAction,
    terms: access.permissions.includes('case.terms.view')
      ? {
          product: c.product, quantity: c.quantity_t, quantityUnit: c.quantity_unit, destination: c.destination,
          windowFrom: c.window_from, windowTo: c.window_to,
          quotedPrice: quote.price, currency: c.price_currency, priceUnit: c.price_unit,
          pricingBasis: quote.basis, offerRevision: quote.revision,
          attachment: quote.attachment, contract, settlement,
        }
      : null,
    parties: await parties(q, caseId, seller ? access.organizationId : undefined),
    introduction: intro,
    rfq: quoting?.rfq ?? null,
    offers: quoting?.offers ?? [],
    award: quoting?.award ?? null,
    dossier,
    documents: access.permissions.includes('case.documents.download') ? await documentsFor(q, caseId, access) : [],
    history: access.permissions.includes('case.history.view') ? await history(q, caseId, seller ? access.organizationId : undefined) : [],
  };
}

const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export const csv = (v: unknown) => {
  let t = v === null || v === undefined ? '' : String(v);
  // Security review 2026-12-07: a partner-typed value such as =HYPERLINK(...) must not run as a spreadsheet formula.
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export async function exportCase(q: Queryable, actor: Actor | null, caseId: string, today?: string) {
  const access = await requireCasePermission(q, actor, caseId, 'case.export');
  const view: any = await getCase(q, actor, caseId, today);
  const rows: [string, unknown][] = [
    ['Case', view.id], ['Fictional record', 'yes'], ['Exported for role', CASE_ROLE_LABELS[access.role]], ['Status', view.status],
    ['Responsible', view.responsible], ['Next action', view.nextAction.title],
  ];
  if (view.terms) {
    rows.push(['Product', view.terms.product], ['Quantity', `${view.terms.quantity} ${view.terms.quantityUnit}`], ['Destination', view.terms.destination],
      ['Delivery window', `${day(view.terms.windowFrom)} to ${day(view.terms.windowTo)}`], ['Quoted price', view.terms.quotedPrice ? `${view.terms.currency} ${view.terms.quotedPrice}/${view.terms.priceUnit} ${view.terms.pricingBasis ?? ''}`.trim() : ''],
      ['Offer revision', view.terms.offerRevision]);
  }
  for (const p of view.parties) rows.push(['Party', `${p.role}: ${p.name} (${p.organization})`]);
  if (view.rfq) rows.push(['Request for quotation', `${view.rfq.status} · replies due ${day(view.rfq.replyDeadline)}`]);
  for (const o of view.offers ?? []) {
    for (const r of o.revisions) {
      rows.push(['Offer revision', `${o.company} ${r.label}: ${r.currency} ${r.price}/${r.priceUnit} · ${r.deliveryBasis} · freight ${r.freight} · valid until ${r.validUntil} · ${r.paymentTerms} · specification sheet ${r.complete ? 'attached' : 'missing'}${r.correction ? ` · returned: ${r.correction.reason}` : ''}`]);
    }
    rows.push(['Offer status', `${o.company}: ${o.statusLabel}`]);
  }
  if (view.award) rows.push(['Award', `${view.award.company} ${view.award.label} at ${view.award.currency} ${view.award.price}/${view.award.priceUnit}`]);
  const d = view.dossier;
  if (d) {
    if (d.contract) {
      rows.push(['Contract', `v${d.contract.currentVersion} · ${d.contract.state}`]);
      for (const s of d.contract.signatures) rows.push(['Signature', `${s.side}: ${s.signer} (${s.organization}) on contract v${s.version} at ${new Date(s.signedAt).toISOString()} · simulated, not legally binding`]);
    }
    rows.push(['Quantity ordered', `${d.delivery.ordered} t`], ['Quantity discharged', `${d.delivery.discharged} t`], ['Quantity accepted', d.delivery.accepted ? `${d.delivery.accepted} t` : '']);
    for (const x of d.delivery.discharges) rows.push(['Discharge record', `${x.vessel} · ${x.location} · ${x.date} · ${x.quantity} t`]);
    for (const e of d.exceptions) rows.push(['Exception', `${e.kindLabel} · ${e.status} · reviewer ${e.reviewer ?? ''} · ${e.reason}${e.resolution ? ` · resolved: ${e.resolution}` : ''}`]);
    if (d.invoice) rows.push(['Invoice', `${d.invoice.number} · ${d.invoice.issuer} to ${d.invoice.payer} · ${d.invoice.quantity} t x ${d.invoice.currency} ${d.invoice.unitPrice} = ${d.invoice.currency} ${d.invoice.amount} · due ${d.invoice.dueDate}`]);
    for (const r of d.receipts) rows.push(['Receipt', `${r.bankReference} · ${r.valueDate} · ${r.payer} · ${r.currency} ${r.amount} matched to the invoice`]);
    if (d.balance !== null) rows.push(['Open balance', `${d.currency} ${d.balance}`]);
    rows.push(['Mandate', d.mandate]);
  }
  return 'field,value\r\n' + rows.map(([k, v]) => `${csv(k)},${csv(v)}`).join('\r\n') + '\r\n';
}

export async function downloadDocument(q: Queryable, actor: Actor | null, caseId: string, docId: string) {
  const access = await requireCasePermission(q, actor, caseId, 'case.documents.download');
  const doc = (await q.query<{ filename: string; mime_type: string; content: Uint8Array; access_roles: string[]; owner_organization_id: string | null }>(
    `SELECT filename, mime_type, content, access_roles, owner_organization_id FROM documents WHERE id = $1 AND case_id = $2`,
    [docId, caseId],
  )).rows[0];
  if (!doc) throw notFound('Document not found.');
  if (!mayOpenDocument(access, doc)) throw forbidden('You do not have access to this document.');
  return { filename: doc.filename, mimeType: doc.mime_type, content: Buffer.from(doc.content) };
}
