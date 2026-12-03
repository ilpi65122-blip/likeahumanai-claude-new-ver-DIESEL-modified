// Case DGT-2027-027 views, export and document download, each filtered by the signed-in user's case access.
import type { Queryable } from '../db.js';
import { CASE_ROLE_LABELS, getCaseAccess, isOperator, requireActor, requireCasePermission, type Actor, type CaseAccess } from '../authz.js';
import { forbidden, notFound } from '../security.js';

export interface CaseRow {
  id: string; title: string; status: string; version: number; responsible_label: string;
  next_action_title: string; next_action_detail: string; next_action_button: string;
  product: string; quantity_t: string; quantity_unit: string; destination: string; window_from: string; window_to: string;
  quoted_price: string | null; price_currency: string; price_unit: string; pricing_basis: string | null;
  offer_revision: string | null; offer_organization_id: string | null; attachment_state: string | null; contract_state: string | null; settlement_state: string | null;
  fictional: boolean;
}

const SELLER_SIDE = new Set(['supplier', 'seller_finance']);

/** A supplier-side user from another company than the offer's: sees the RFQ and its own submissions only, never a rival quote. */
export function isRivalSeller(access: CaseAccess, c: Pick<CaseRow, 'offer_organization_id'>): boolean {
  return SELLER_SIDE.has(access.role) && !!c.offer_organization_id && c.offer_organization_id !== access.organizationId;
}

const RIVAL_NEXT_ACTION = {
  title: 'Waiting for the buyer',
  detail: 'Delta Fuels issued this private request for quotation. Your company has no submission on this case yet. Submitting offers arrives in milestone 2.',
  button: '',
};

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
      out.push({
        id: c.id, title: c.title, role: access.role, roleLabel: CASE_ROLE_LABELS[access.role], scope: 'case' as const,
        status: c.status, responsible: c.responsible_label, nextAction: isRivalSeller(access, c) ? RIVAL_NEXT_ACTION.title : c.next_action_title,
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

async function history(q: Queryable, caseId: string, hideActorsOfOrg?: string) {
  const { rows } = await q.query(
    `SELECT a.at, a.actor_label, a.action, a.prior_status, a.new_status, a.reason, a.case_version, a.details FROM audit_log a
      WHERE a.case_id = $1 AND a.entity_type = 'case'
        AND ($2::text IS NULL OR NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = a.actor_user_id AND m.organization_id = $2::text))
      ORDER BY a.id`,
    [caseId, hideActorsOfOrg ?? null],
  );
  return rows;
}

/** The case as the signed-in user may see it. The introduction-only broker gets the introduction and nothing else. */
export async function getCase(q: Queryable, actor: Actor | null, caseId: string) {
  const a = requireActor(actor);
  const access = await getCaseAccess(q, a, caseId);
  if (!access || !(access.permissions.includes('case.view') || access.permissions.includes('introduction.view'))) {
    throw forbidden('You do not have access to this case record.');
  }
  const c = (await q.query<CaseRow>(`SELECT * FROM cases WHERE id = $1`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  const base = { id: c.id, role: access.role, roleLabel: CASE_ROLE_LABELS[access.role], permissions: access.permissions, fictional: c.fictional };
  // A rival supplier-side company was not part of the introduction (it names the offering supplier): hide it.
  const intro = access.permissions.includes('introduction.view') && !isRivalSeller(access, c) ? await introduction(q, caseId) : null;
  if (!access.permissions.includes('case.view')) {
    return { ...base, scope: 'introduction' as const, introduction: intro };
  }
  const rival = isRivalSeller(access, c);
  return {
    ...base,
    scope: 'case' as const,
    title: c.title,
    status: c.status,
    version: c.version,
    responsible: c.responsible_label,
    nextAction: rival ? RIVAL_NEXT_ACTION : { title: c.next_action_title, detail: c.next_action_detail, button: c.next_action_button },
    terms: access.permissions.includes('case.terms.view')
      ? {
          product: c.product, quantity: c.quantity_t, quantityUnit: c.quantity_unit, destination: c.destination,
          windowFrom: c.window_from, windowTo: c.window_to,
          // Quote fields belong to the offering company's submission: hidden from rival supplier-side companies.
          quotedPrice: rival ? null : c.quoted_price, currency: c.price_currency, priceUnit: c.price_unit,
          pricingBasis: rival ? null : c.pricing_basis, offerRevision: rival ? null : c.offer_revision,
          attachment: rival ? null : c.attachment_state, contract: c.contract_state, settlement: c.settlement_state,
        }
      : null,
    parties: await parties(q, caseId, rival ? access.organizationId : undefined),
    introduction: intro,
    documents: access.permissions.includes('case.documents.download') ? await documentsFor(q, caseId, access) : [],
    history: access.permissions.includes('case.history.view') ? await history(q, caseId, rival ? c.offer_organization_id! : undefined) : [],
  };
}

const csv = (v: unknown) => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export async function exportCase(q: Queryable, actor: Actor | null, caseId: string) {
  const access = await requireCasePermission(q, actor, caseId, 'case.export');
  const view: any = await getCase(q, actor, caseId);
  const rows: [string, unknown][] = [
    ['Case', view.id], ['Fictional record', 'yes'], ['Exported for role', CASE_ROLE_LABELS[access.role]], ['Status', view.status],
    ['Responsible', view.responsible], ['Next action', view.nextAction.title],
  ];
  if (view.terms) {
    rows.push(['Product', view.terms.product], ['Quantity', `${view.terms.quantity} ${view.terms.quantityUnit}`], ['Destination', view.terms.destination],
      ['Delivery window', `${view.terms.windowFrom} to ${view.terms.windowTo}`], ['Quoted price', view.terms.quotedPrice ? `${view.terms.currency} ${view.terms.quotedPrice}/${view.terms.priceUnit} ${view.terms.pricingBasis ?? ''}`.trim() : ''],
      ['Offer revision', view.terms.offerRevision]);
  }
  for (const p of view.parties) rows.push(['Party', `${p.role}: ${p.name} (${p.organization})`]);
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
