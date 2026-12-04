// Milestone 3: the cargo dossier after the award. Contract versions, two simulated signatures on one version,
// discharge evidence, the buyer's acceptance, the cargo invoice, bank receipt evidence with allocations,
// exceptions with a reviewer, and closure by the operator.
// Every write checks membership, case access and action permission on the server, and saves the case status,
// responsible person, next action, the audit entry and the outbound message in one transaction.
// Rules: Diesel-Global-Trading-2027/CLAUDE.md, "Workflow and dashboard behavior" steps 4-9; instruction.md.
import type { Db, Queryable } from '../db.js';
import { isActiveMembership, requireActor, requireCasePermission, type Actor, type CaseAccess } from '../authz.js';
import { audit, outbox } from './audit.js';
import { conflict, forbidden, HttpError, newId, notFound } from '../security.js';
import { textPdf } from '../samplePdf.js';
import { feeAgreementBlocker, mandateLine, onCargoPaymentConfirmed } from './brokerage.js';

const MAX_PDF_BYTES = 5 * 1024 * 1024;
const SELLER_SIDE = new Set(['supplier', 'seller_finance']);
const EVIDENCE_ROLES = ['buyer', 'supplier', 'seller_finance'];

/** The nine workflow steps (CLAUDE.md). Milestone 3 adds steps 4 to 9. */
export const WORKFLOW = [
  'Correction requested', 'Revised offer under review', 'Offer selected', 'Buyer signature recorded', 'Contract signed',
  'Delivery confirmed', 'Invoice issued', 'Payment confirmed', 'Closed',
] as const;
export const SETTLEMENT_STATUSES = new Set(['Offer selected', 'Buyer signature recorded', 'Contract signed', 'Delivery confirmed', 'Invoice issued', 'Payment confirmed', 'Closed']);

export const SIMULATED_SIGNATURE = 'Simulated signature, not legally binding';

const validation = (fields: Record<string, string>, message = 'Please correct the highlighted fields.') => new HttpError(422, message, 'validation', fields);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : '');
/** Decimal text without thousands separators, e.g. "17750000.00". Amounts are never parsed into floating point for storage. */
const decimal = (v: unknown) => str(v).replace(/[,\s]/g, '');
const fmt = (v: string | number, digits = 2) => Number(v).toLocaleString('en-US', { maximumFractionDigits: digits });
const fmtAmount = (v: string | number) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtDay = (v: unknown) => new Date(`${dayOf(v)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (currency: string, v: string | number) => `${currency} ${fmtAmount(v)}`;
const dollars = (currency: string, v: string | number) => (currency === 'USD' ? `$${fmtAmount(v)}` : money(currency, v));

interface FileIn { filename: string; content: Buffer }

/** Reads a file field from a JSON body ({filename, content_base64}) or from a page upload ({filename, content}). */
export function fileFrom(b: Record<string, unknown>, key: string): FileIn | null {
  const f = b[key] as any;
  if (!f) return null;
  if (Buffer.isBuffer(f.content)) return f.content.length ? { filename: String(f.filename || `${key}.pdf`), content: f.content } : null;
  if (typeof f.content_base64 === 'string') return { filename: String(f.filename || `${key}.pdf`), content: Buffer.from(f.content_base64, 'base64') };
  return null;
}

function pdfProblem(file: FileIn | null, what: string): string | null {
  if (!file) return `Attach the ${what} as a PDF file.`;
  if (file.content.length === 0) return 'The file is empty.';
  if (file.content.length > MAX_PDF_BYTES) return `The ${what} must be 5 MB or smaller.`;
  if (file.content.subarray(0, 5).toString('latin1') !== '%PDF-') return `Attach the ${what} as a PDF file.`;
  return null;
}

/* ---------------- reading ---------------- */

interface Person { userId: string; name: string; email: string; organization: string; organizationId: string }

export interface Dossier {
  caseId: string; status: string; version: number; closedAt: string | null;
  rfq: { quantity: string; destination: string; windowFrom: string; windowTo: string; product: string; createdBy: string };
  award: { id: string; offerId: string; revisionId: string; revision: number; sellerOrgId: string; sellerOrg: string; submittedBy: string; selectedAt: string };
  contract: null | {
    id: string; status: string; currentVersion: number; buyerOrgId: string; sellerOrgId: string;
    versions: any[]; signatures: any[]; current: any;
  };
  discharges: any[]; dischargedTotal: string;
  acceptance: any | null;
  exceptions: any[];
  invoice: any | null;
  receipts: any[];
  allocated: string; balance: string | null;
  people: { buyer: Person | null; sellerSigner: Person | null; sellerFinance: Person | null; reviewer: Person | null };
}

async function personOnCase(q: Queryable, caseId: string, role: string, orgId: string | null, preferUserId?: string): Promise<Person | null> {
  const r = (await q.query<{ user_id: string; full_name: string; email: string; organization: string; organization_id: string }>(
    `SELECT u.id AS user_id, u.full_name, u.email, o.name AS organization, o.id AS organization_id
       FROM case_assignments ca JOIN users u ON u.id = ca.user_id JOIN organizations o ON o.id = ca.organization_id
       JOIN memberships m ON m.user_id = ca.user_id AND m.organization_id = ca.organization_id
      WHERE ca.case_id = $1 AND ca.case_role = $2 AND ca.status = 'active' AND m.status = 'active' AND o.status = 'approved'
        AND ($3::text IS NULL OR ca.organization_id = $3::text)
        AND (ca.expires_at IS NULL OR ca.expires_at > now())
      ORDER BY (u.id = $4) DESC, u.full_name LIMIT 1`,
    [caseId, role, orgId, preferUserId ?? ''],
  )).rows[0];
  return r ? { userId: r.user_id, name: r.full_name, email: r.email, organization: r.organization, organizationId: r.organization_id } : null;
}

/** The DGT operator who reviews exceptions: an active operator with case.view_all. */
async function reviewer(q: Queryable): Promise<Person | null> {
  const r = (await q.query<{ user_id: string; full_name: string; email: string; organization: string; organization_id: string }>(
    `SELECT u.id AS user_id, u.full_name, u.email, o.name AS organization, o.id AS organization_id
       FROM users u JOIN memberships m ON m.user_id = u.id JOIN organizations o ON o.id = m.organization_id
      WHERE o.is_operator AND o.status = 'approved' AND m.status = 'active' AND 'case.view_all' = ANY(u.platform_permissions)
      ORDER BY u.full_name LIMIT 1`,
  )).rows[0];
  return r ? { userId: r.user_id, name: r.full_name, email: r.email, organization: r.organization, organizationId: r.organization_id } : null;
}

export async function loadDossier(q: Queryable, caseId: string): Promise<Dossier | null> {
  const award = (await q.query<any>(
    `SELECT a.id, a.offer_id, a.revision_id, a.selected_at, r.revision, f.organization_id AS seller_org_id, o.name AS seller_org, r.submitted_by
       FROM awards a JOIN offers f ON f.id = a.offer_id JOIN organizations o ON o.id = f.organization_id JOIN offer_revisions r ON r.id = a.revision_id
      WHERE a.case_id = $1`, [caseId])).rows[0];
  if (!award) return null;
  const c = (await q.query<any>(`SELECT status, version, closed_at FROM cases WHERE id = $1`, [caseId])).rows[0];
  const rfq = (await q.query<any>(`SELECT quantity_t, destination, window_from, window_to, product, created_by, buyer_organization_id FROM rfqs WHERE case_id = $1`, [caseId])).rows[0];
  const contractRow = (await q.query<any>(`SELECT * FROM contracts WHERE case_id = $1`, [caseId])).rows[0];
  let contract: Dossier['contract'] = null;
  if (contractRow) {
    const versions = (await q.query<any>(
      `SELECT v.*, u.full_name AS created_by_name FROM contract_versions v JOIN users u ON u.id = v.created_by WHERE v.contract_id = $1 ORDER BY v.version`,
      [contractRow.id])).rows.map((v) => ({ ...v, window_from: dayOf(v.window_from), window_to: dayOf(v.window_to) }));
    const signatures = (await q.query<any>(
      `SELECT s.*, v.version, u.full_name AS signer_name, o.name AS organization FROM contract_signatures s
         JOIN contract_versions v ON v.id = s.contract_version_id JOIN users u ON u.id = s.signer_user_id JOIN organizations o ON o.id = s.organization_id
        WHERE s.contract_id = $1 ORDER BY s.signed_at, s.side`, [contractRow.id])).rows;
    contract = {
      id: contractRow.id, status: contractRow.status, currentVersion: contractRow.current_version,
      buyerOrgId: contractRow.buyer_organization_id, sellerOrgId: contractRow.seller_organization_id,
      versions, signatures, current: versions.find((v) => v.version === contractRow.current_version),
    };
  }
  const discharges = (await q.query<any>(
    `SELECT d.*, u.full_name AS recorded_by_name FROM discharges d JOIN users u ON u.id = d.recorded_by WHERE d.case_id = $1 ORDER BY d.recorded_at, d.id`,
    [caseId])).rows.map((d) => ({ ...d, discharge_date: dayOf(d.discharge_date) }));
  const dischargedTotal = (await q.query<{ t: string }>(`SELECT COALESCE(sum(quantity_t), 0)::numeric(14,3)::text AS t FROM discharges WHERE case_id = $1`, [caseId])).rows[0].t;
  const acceptance = (await q.query<any>(
    `SELECT a.*, u.full_name AS accepted_by_name FROM delivery_acceptances a JOIN users u ON u.id = a.accepted_by WHERE a.case_id = $1`, [caseId])).rows[0] ?? null;
  const exceptions = (await q.query<any>(
    `SELECT e.*, ru.full_name AS raised_by_name, vu.full_name AS reviewer_name, su.full_name AS resolved_by_name
       FROM case_exceptions e LEFT JOIN users ru ON ru.id = e.raised_by LEFT JOIN users vu ON vu.id = e.reviewer_user_id LEFT JOIN users su ON su.id = e.resolved_by
      WHERE e.case_id = $1 ORDER BY e.raised_at, e.id`, [caseId])).rows;
  const invoice = (await q.query<any>(
    `SELECT i.*, u.full_name AS issued_by_name, io.name AS issuer, po.name AS payer FROM invoices i JOIN users u ON u.id = i.issued_by
       JOIN organizations io ON io.id = i.issuer_organization_id JOIN organizations po ON po.id = i.payer_organization_id WHERE i.case_id = $1`, [caseId])).rows[0] ?? null;
  if (invoice) { invoice.issue_date = dayOf(invoice.issue_date); invoice.due_date = dayOf(invoice.due_date); }
  const receipts = (await q.query<any>(
    `SELECT r.*, u.full_name AS recorded_by_name, a.amount AS allocated_amount, a.invoice_id FROM receipts r JOIN users u ON u.id = r.recorded_by
       LEFT JOIN payment_allocations a ON a.receipt_id = r.id WHERE r.case_id = $1 ORDER BY r.recorded_at, r.id`, [caseId])).rows
    .map((r) => ({ ...r, value_date: dayOf(r.value_date) }));
  let allocated = '0.00';
  let balance: string | null = null;
  if (invoice) {
    const b = (await q.query<{ allocated: string; balance: string }>(
      `SELECT COALESCE(sum(a.amount), 0)::numeric(18,2)::text AS allocated, (i.amount - COALESCE(sum(a.amount), 0))::numeric(18,2)::text AS balance
         FROM invoices i LEFT JOIN payment_allocations a ON a.invoice_id = i.id WHERE i.id = $1 GROUP BY i.amount`, [invoice.id])).rows[0];
    allocated = b.allocated;
    balance = b.balance;
  }
  const sellerOrg = contract?.sellerOrgId ?? award.seller_org_id;
  return {
    caseId, status: c.status, version: c.version, closedAt: c.closed_at,
    rfq: { quantity: rfq.quantity_t, destination: rfq.destination, windowFrom: dayOf(rfq.window_from), windowTo: dayOf(rfq.window_to), product: rfq.product, createdBy: rfq.created_by },
    award: { id: award.id, offerId: award.offer_id, revisionId: award.revision_id, revision: award.revision, sellerOrgId: award.seller_org_id, sellerOrg: award.seller_org, submittedBy: award.submitted_by, selectedAt: award.selected_at },
    contract, discharges, dischargedTotal, acceptance, exceptions, invoice, receipts, allocated, balance,
    people: {
      buyer: await personOnCase(q, caseId, 'buyer', rfq.buyer_organization_id, rfq.created_by),
      sellerSigner: await personOnCase(q, caseId, 'supplier', sellerOrg, award.submitted_by),
      sellerFinance: await personOnCase(q, caseId, 'seller_finance', sellerOrg),
      reviewer: await reviewer(q),
    },
  };
}

const openException = (d: Dossier, kind: string) => d.exceptions.find((e) => e.kind === kind && e.status === 'open') ?? null;
const lastResolvedDelivery = (d: Dossier) => [...d.exceptions].reverse().find((e) => e.kind === 'delivery' && e.status === 'resolved') ?? null;
const sameQuantity = (a: string | number, b: string | number) => Number(a).toFixed(3) === Number(b).toFixed(3);

/** The quantity the buyer may accept now, or the reason it cannot accept. */
export function acceptableQuantity(d: Dossier): { quantity: string | null; blocked: string | null } {
  if (!d.contract?.current) return { quantity: null, blocked: 'No contract yet.' };
  if (d.acceptance) return { quantity: null, blocked: 'Delivery already confirmed.' };
  if (!d.discharges.length) return { quantity: null, blocked: 'Waiting for the supplier to record the discharge evidence.' };
  if (openException(d, 'delivery')) return { quantity: null, blocked: 'A delivery exception is open with the reviewer.' };
  const resolved = lastResolvedDelivery(d);
  if (resolved?.agreed_quantity_t) return { quantity: resolved.agreed_quantity_t, blocked: null };
  const ordered = d.contract.current.quantity_t;
  if (!sameQuantity(d.dischargedTotal, ordered)) {
    return { quantity: null, blocked: `Discharged ${fmt(d.dischargedTotal, 3)} t differs from the contract quantity of ${fmt(ordered, 3)} t. Report a discrepancy.` };
  }
  return { quantity: ordered, blocked: null };
}

export interface ClosureCheck { key: string; label: string; ok: boolean; detail: string }

/** Iris checks both signatures, delivery, zero balance and resolved exceptions (CLAUDE.md step 9). */
export function closureChecks(d: Dossier): ClosureCheck[] {
  const sigs = d.contract?.signatures ?? [];
  const buyerSig = sigs.find((s) => s.side === 'buyer');
  const sellerSig = sigs.find((s) => s.side === 'seller');
  const same = !!buyerSig && !!sellerSig && buyerSig.contract_version_id === sellerSig.contract_version_id;
  const open = d.exceptions.filter((e) => e.status === 'open');
  return [
    { key: 'buyer_signature', label: 'Buyer signature', ok: !!buyerSig, detail: buyerSig ? `${buyerSig.signer_name} · ${buyerSig.organization} · contract v${buyerSig.version}` : 'Not recorded' },
    { key: 'seller_signature', label: 'Seller signature on the same version', ok: same, detail: sellerSig ? `${sellerSig.signer_name} · ${sellerSig.organization} · contract v${sellerSig.version}` : 'Not recorded' },
    { key: 'delivery', label: 'Delivery confirmed', ok: !!d.acceptance, detail: d.acceptance ? `${fmt(d.acceptance.accepted_quantity_t, 3)} t accepted by ${d.acceptance.accepted_by_name}` : 'Not confirmed' },
    { key: 'invoice', label: 'Cargo invoice issued', ok: !!d.invoice, detail: d.invoice ? `${d.invoice.number} · ${money(d.invoice.currency, d.invoice.amount)}` : 'Not issued' },
    { key: 'balance', label: 'Balance zero', ok: d.balance !== null && Number(d.balance) === 0, detail: d.balance === null ? 'No invoice yet' : `${money(d.invoice.currency, d.balance)} outstanding` },
    { key: 'exceptions', label: 'No open exception', ok: open.length === 0, detail: open.length ? open.map((e) => (e.kind === 'delivery' ? 'Delivery discrepancy' : 'Payment shortfall')).join(', ') + ' open' : 'None open' },
  ];
}

/* ---------------- headline: status, responsible, next action ---------------- */

interface Next {
  responsibleUserId: string | null; responsible: string; title: string; detail: string;
  button: string; href: string;
  /** Who may press the button: a case permission and, for signatures, the side. */
  perm: string; role?: 'buyer' | 'supplier' | 'seller_finance' | 'operator';
}

const label = (prefix: string, p: Person | null, fallback: string) => (p ? `${prefix} · ${p.name} · ${p.organization}` : `${prefix} · ${fallback}`);

export function computeNext(d: Dossier): Next {
  const { buyer, sellerSigner, sellerFinance, reviewer: iris } = d.people;
  const seller = d.award.sellerOrg;
  const cv = d.contract?.current;
  const total = cv ? dollars(cv.currency, cv.total_amount) : '';
  const op = (title: string, detail: string, button: string, href: string, perm: string): Next =>
    ({ responsibleUserId: iris?.userId ?? null, responsible: label('Platform operator', iris, 'DGT'), title, detail, button, href, perm, role: 'operator' });
  switch (d.status) {
    case 'Offer selected':
      return {
        responsibleUserId: buyer?.userId ?? null, responsible: label('Buyer signatory', buyer, 'buyer'),
        title: "Record the buyer's signature",
        detail: cv ? `The selected offer is locked to v${d.award.revision}. Record ${buyer?.name ?? 'the buyer'}'s sample signature against contract v${cv.version} for ${fmt(cv.quantity_t, 3)} t at ${dollars(cv.currency, cv.price)}/t.` : 'The contract is being drafted.',
        button: 'Record buyer signature', href: '#contract', perm: 'contract.sign', role: 'buyer',
      };
    case 'Buyer signature recorded':
      return {
        responsibleUserId: sellerSigner?.userId ?? null, responsible: label('Seller signatory', sellerSigner, seller),
        title: 'Countersign the agreed terms',
        detail: `${d.people.buyer?.organization ?? 'The buyer'} has signed. Record ${sellerSigner?.name ?? 'the seller'}'s sample countersignature against the same contract version (v${cv?.version}).`,
        button: 'Record seller signature', href: '#contract', perm: 'contract.sign', role: 'supplier',
      };
    case 'Contract signed': {
      const exc = openException(d, 'delivery');
      if (exc) return op('Resolve the delivery exception', `${exc.raised_by_name ?? 'The buyer'} reported: ${exc.reason} Agree the accepted quantity with both parties and record it.`, 'Resolve exception', '#exceptions', 'exception.resolve');
      if (!d.discharges.length) {
        return {
          responsibleUserId: sellerSigner?.userId ?? null, responsible: label('Supplier', sellerSigner, seller),
          title: 'Record the discharge evidence',
          detail: `Both signatures are recorded. Record the discharge in ${d.rfq.destination} with its quantity and evidence (PDF), so the buyer can confirm receipt.`,
          button: 'Record discharge', href: '#delivery', perm: 'delivery.record', role: 'supplier',
        };
      }
      const acc = acceptableQuantity(d);
      return {
        responsibleUserId: buyer?.userId ?? null, responsible: label('Buyer', buyer, 'buyer'),
        title: `Confirm receipt in ${d.rfq.destination}`,
        detail: acc.quantity
          ? `The discharge record reports ${fmt(d.dischargedTotal, 3)} t delivered. Confirm the accepted quantity${lastResolvedDelivery(d) ? ` agreed with the reviewer (${fmt(acc.quantity, 3)} t)` : ''} against the signed contract.`
          : acc.blocked ?? '',
        button: acc.quantity ? `Confirm ${fmt(acc.quantity, 3)} t received` : 'Report a discrepancy', href: '#delivery',
        perm: acc.quantity ? 'delivery.accept' : 'delivery.accept', role: 'buyer',
      };
    }
    case 'Delivery confirmed':
      return {
        responsibleUserId: sellerFinance?.userId ?? null, responsible: label('Seller finance', sellerFinance, seller),
        title: 'Issue the cargo invoice',
        detail: `The confirmed discharge quantity is ${fmt(d.acceptance?.accepted_quantity_t ?? 0, 3)} t. Issue ${seller}'s invoice to ${buyer?.organization ?? 'the buyer'} for ${cv ? dollars(cv.currency, Number(d.acceptance?.accepted_quantity_t ?? 0) * Number(cv.price)) : ''}.`,
        button: 'Issue cargo invoice', href: '#invoice', perm: 'invoice.issue', role: 'seller_finance',
      };
    case 'Invoice issued': {
      const short = openException(d, 'payment_shortfall');
      return {
        responsibleUserId: sellerFinance?.userId ?? null, responsible: label('Seller finance', sellerFinance, seller),
        title: short ? 'Reconcile the remaining balance' : 'Reconcile the receipt',
        detail: short
          ? `${money(d.invoice.currency, d.allocated)} is matched. ${money(d.invoice.currency, d.balance!)} is still outstanding; a payment shortfall exception is open with ${short.reviewer_name ?? 'the reviewer'}. Match the next bank receipt to the invoice.`
          : `Match the bank receipt from ${buyer?.organization ?? 'the buyer'} to ${d.invoice?.number} (${d.invoice ? money(d.invoice.currency, d.invoice.amount) : total}) before confirming settlement.`,
        button: 'Confirm matched payment', href: '#payment', perm: 'payment.record', role: 'seller_finance',
      };
    }
    case 'Payment confirmed':
      return op('Close the case', 'The two signatures, delivery and reconciled receipt are recorded. Check the closure list and close the case; the revision history is preserved.', 'Close cargo case', '#closure', 'case.close');
    case 'Closed':
      return { ...op('Cargo case closed', 'Review the case history to see the rejected revision, corrected offer and settlement evidence.', '', '', 'case.close') };
    default:
      return { responsibleUserId: null, responsible: '', title: '', detail: '', button: '', href: '', perm: '' };
  }
}

const contractState = (d: Dossier) => {
  if (!d.contract) return 'Awaiting signatures';
  if (d.contract.status === 'signed') return `Signed by buyer and seller (v${d.contract.currentVersion}) · ${SIMULATED_SIGNATURE.toLowerCase()}`;
  if (d.contract.status === 'buyer_signed') return `Buyer signed · seller pending (v${d.contract.currentVersion})`;
  return `Awaiting signatures (draft v${d.contract.currentVersion})`;
};
const settlementState = (d: Dossier) => {
  if (d.invoice) {
    return Number(d.balance) === 0 ? `Paid · ${dollars(d.invoice.currency, 0)} outstanding` : `${dollars(d.invoice.currency, d.balance!)} outstanding`;
  }
  if (d.acceptance) return `${fmt(d.acceptance.accepted_quantity_t, 3)} t received · ready to invoice`;
  if (openException(d, 'delivery')) return 'Delivery discrepancy under review';
  if (d.discharges.length) return `${fmt(d.dischargedTotal, 3)} t discharged · awaiting buyer confirmation`;
  return 'Awaiting delivery';
};

/** Whether the signed-in user may see the dossier: buyer, operator, or the winning company's supplier side. */
export function mayViewDossier(access: CaseAccess, d: Pick<Dossier, 'award' | 'contract'>): boolean {
  if (access.role === 'operator' || access.role === 'buyer') return access.permissions.includes('contract.view');
  if (SELLER_SIDE.has(access.role)) return access.organizationId === (d.contract?.sellerOrgId ?? d.award.sellerOrgId) && access.permissions.includes('contract.view');
  return false;
}

/** Whether this user may press the next-action button. */
function mayPress(access: CaseAccess, n: Next): boolean {
  if (!n.button || !n.perm || !access.permissions.includes(n.perm)) return false;
  return !n.role || n.role === access.role;
}

/** Status, responsible person and next action for a case with an award, as this user sees it. */
export async function settlementHeadline(q: Queryable, access: CaseAccess, caseId: string) {
  const d = await loadDossier(q, caseId);
  if (!d || !mayViewDossier(access, d)) return null;
  const n = computeNext(d);
  return { status: d.status, responsible: n.responsible, nextAction: { title: n.title, detail: n.detail, button: mayPress(access, n) ? n.button : '', href: n.href } };
}

/** Balance and open exceptions for the trade desk. */
export async function deskFigures(q: Queryable, access: CaseAccess, caseId: string) {
  const d = await loadDossier(q, caseId);
  if (!d || !mayViewDossier(access, d)) return null;
  return {
    balance: d.balance, currency: d.invoice?.currency ?? d.contract?.current?.currency ?? 'USD',
    openExceptions: d.exceptions.filter((e) => e.status === 'open').map((e) => ({ kind: e.kind, reviewer: e.reviewer_name, reason: e.reason })),
  };
}

/** The dossier as the signed-in user may see it, or null (no award yet, or a company that did not win). */
export async function dossierFor(q: Queryable, access: CaseAccess, caseId: string) {
  const d = await loadDossier(q, caseId);
  if (!d || !mayViewDossier(access, d)) return null;
  const n = computeNext(d);
  const acc = acceptableQuantity(d);
  const cv = d.contract?.current;
  const stepIndex = WORKFLOW.indexOf(d.status as any);
  const can = (perm: string, role?: string) => access.permissions.includes(perm) && (!role || role === access.role);
  const sig = (side: string) => d.contract?.signatures.find((s) => s.side === side) ?? null;
  return {
    status: d.status,
    version: d.version,
    closedAt: d.closedAt,
    simulatedSignature: SIMULATED_SIGNATURE,
    steps: WORKFLOW.map((s, i) => ({
      step: i + 1, status: s,
      state: i < stepIndex || d.status === 'Closed' ? 'done' : i === stepIndex ? 'current' : 'todo',
      blocked: i === stepIndex + 1 && (d.exceptions.some((e) => e.status === 'open')) ? 'An open exception blocks this step' : null,
    })),
    mandate: (await mandateLine(q, access, caseId)) ?? 'No brokerage mandate on this case; DGT earns no transaction commission. Platform fees are kept separately and are not part of this dossier.',
    hasMandate: !!(await q.query(`SELECT 1 FROM brokerage_mandates WHERE case_id = $1`, [caseId])).rows.length,
    chosenRevision: { offerId: d.award.offerId, revisionId: d.award.revisionId, label: `v${d.award.revision}`, company: d.award.sellerOrg, selectedAt: d.award.selectedAt },
    contract: d.contract && cv ? {
      id: d.contract.id, status: d.contract.status, currentVersion: d.contract.currentVersion, state: contractState(d),
      current: contractVersionView(cv),
      versions: d.contract.versions.map(contractVersionView),
      signatures: d.contract.signatures.map((s) => ({
        side: s.side, signer: s.signer_name, organization: s.organization, version: s.version, versionId: s.contract_version_id,
        typedName: s.typed_name, evidence: s.evidence, signedAt: s.signed_at, simulated: true,
      })),
      sameVersion: !!sig('buyer') && !!sig('seller') && sig('buyer').contract_version_id === sig('seller').contract_version_id,
    } : null,
    delivery: {
      ordered: cv?.quantity_t ?? d.rfq.quantity, unit: 't',
      discharged: d.dischargedTotal,
      accepted: d.acceptance?.accepted_quantity_t ?? null,
      discharges: d.discharges.map((x) => ({
        id: x.id, vessel: x.vessel, location: x.location, date: x.discharge_date, quantity: x.quantity_t, unit: x.quantity_unit,
        documentId: x.document_id, recordedBy: x.recorded_by_name, recordedAt: x.recorded_at,
      })),
      acceptance: d.acceptance ? { quantity: d.acceptance.accepted_quantity_t, discharged: d.acceptance.discharged_quantity_t, ordered: d.acceptance.ordered_quantity_t, by: d.acceptance.accepted_by_name, at: d.acceptance.accepted_at, exceptionId: d.acceptance.exception_id } : null,
      acceptableQuantity: acc.quantity, acceptBlocked: acc.blocked,
      discrepancy: d.discharges.length && cv && !sameQuantity(d.dischargedTotal, cv.quantity_t)
        ? { ordered: cv.quantity_t, discharged: d.dischargedTotal, difference: (Number(d.dischargedTotal) - Number(cv.quantity_t)).toFixed(3) } : null,
    },
    exceptions: d.exceptions.map((e) => ({
      id: e.id, kind: e.kind, kindLabel: e.kind === 'delivery' ? 'Delivery discrepancy' : 'Payment shortfall', status: e.status,
      reason: e.reason, raisedBy: e.raised_by_name ?? 'System', raisedAt: e.raised_at, reviewer: e.reviewer_name,
      resolution: e.resolution, agreedQuantity: e.agreed_quantity_t, resolvedBy: e.resolved_by_name ?? (e.status === 'resolved' ? 'System' : null), resolvedAt: e.resolved_at,
    })),
    invoice: d.invoice ? {
      id: d.invoice.id, number: d.invoice.number, kind: d.invoice.invoice_kind, issuer: d.invoice.issuer, payer: d.invoice.payer,
      quantity: d.invoice.quantity_t, unit: d.invoice.quantity_unit, unitPrice: d.invoice.unit_price, currency: d.invoice.currency, amount: d.invoice.amount,
      issueDate: d.invoice.issue_date, dueDate: d.invoice.due_date, documentId: d.invoice.document_id, issuedBy: d.invoice.issued_by_name, issuedAt: d.invoice.issued_at,
      contractVersion: d.contract?.versions.find((v) => v.id === d.invoice.contract_version_id)?.version ?? null,
    } : null,
    receipts: d.receipts.map((r) => ({
      id: r.id, bankReference: r.bank_reference, valueDate: r.value_date, payer: r.payer_name, amount: r.amount, currency: r.currency,
      allocated: r.allocated_amount, documentId: r.document_id, recordedBy: r.recorded_by_name, recordedAt: r.recorded_at,
    })),
    allocated: d.allocated,
    balance: d.balance,
    currency: d.invoice?.currency ?? cv?.currency ?? 'USD',
    closure: closureChecks(d),
    next: { ...n, button: mayPress(access, n) ? n.button : '' },
    can: {
      replaceContract: can('contract.replace', 'buyer') && d.status === 'Offer selected' && !d.contract?.signatures.length,
      signBuyer: can('contract.sign', 'buyer') && d.status === 'Offer selected',
      signSeller: can('contract.sign', 'supplier') && d.status === 'Buyer signature recorded',
      recordDischarge: can('delivery.record', 'supplier') && d.status === 'Contract signed' && !d.acceptance,
      acceptDelivery: can('delivery.accept', 'buyer') && d.status === 'Contract signed' && !!acc.quantity,
      reportDiscrepancy: can('delivery.accept', 'buyer') && d.status === 'Contract signed' && !d.acceptance && d.discharges.length > 0 && !openException(d, 'delivery'),
      resolveException: can('exception.resolve', 'operator') && !!openException(d, 'delivery') && !d.closedAt,
      issueInvoice: can('invoice.issue', 'seller_finance') && d.status === 'Delivery confirmed',
      recordReceipt: can('payment.record', 'seller_finance') && d.status === 'Invoice issued',
      close: can('case.close', 'operator') && d.status === 'Payment confirmed',
    },
    defaults: {
      dischargeDate: '2027-03-12' >= d.rfq.windowFrom && '2027-03-12' <= d.rfq.windowTo ? '2027-03-12' : d.rfq.windowFrom,
      dischargeQuantity: cv ? Number(cv.quantity_t).toFixed(3).replace(/\.?0+$/, '') : '',
      location: d.rfq.destination,
      issueDate: d.discharges.length ? d.discharges[d.discharges.length - 1].discharge_date : '',
      dueDate: d.discharges.length ? addDays(d.discharges[d.discharges.length - 1].discharge_date, 30) : '',
      receiptAmount: d.balance ?? '',
      payer: d.people.buyer?.organization ?? '',
    },
  };
}

function contractVersionView(v: any) {
  return {
    id: v.id, version: v.version, label: `v${v.version}`, product: v.product, specification: v.specification, specDocumentId: v.spec_document_id,
    quantity: v.quantity_t, unit: v.quantity_unit, destination: v.destination, windowFrom: v.window_from, windowTo: v.window_to,
    deliveryBasis: v.delivery_basis, freight: v.freight, price: v.price, currency: v.currency, priceUnit: v.price_unit,
    paymentTerms: v.payment_terms, total: v.total_amount, additionalClauses: v.additional_clauses, reason: v.reason,
    documentId: v.document_id, createdBy: v.created_by_name, createdAt: v.created_at,
  };
}

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/* ---------------- writing helpers ---------------- */

async function lockCase(q: Queryable, caseId: string, expectedVersion: unknown) {
  const c = (await q.query<{ id: string; status: string; version: number; closed_at: string | null }>(
    `SELECT id, status, version, closed_at FROM cases WHERE id = $1 FOR UPDATE`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  if (c.closed_at || c.status === 'Closed') throw conflict('This case is closed. The dossier is read only.');
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== '' && Number(expectedVersion) !== c.version) {
    throw conflict('This case changed since you opened it. Reload the page and check the latest state.');
  }
  return c;
}

async function actorLabel(actor: Actor) {
  const m = actor.memberships.find(isActiveMembership);
  return m ? `${actor.fullName} · ${m.organization_name}` : actor.fullName;
}

/**
 * Saves the new case version, status, responsible person, next action and the contract and settlement fields,
 * then the audit entry. Called inside the action's transaction. The history entry is tagged with the winning
 * company, so a rival supplier never sees it.
 */
async function commit(q: Queryable, actor: Actor, caseId: string, prior: { status: string; version: number }, newStatus: string | null,
  action: string, message: string, extra: { reason?: string | null; details?: Record<string, unknown> } = {}) {
  const version = prior.version + 1;
  const status = newStatus ?? prior.status;
  await q.query(`UPDATE cases SET version = $2, status = $3, updated_at = now() WHERE id = $1`, [caseId, version, status]);
  const d = (await loadDossier(q, caseId))!;
  const n = computeNext(d);
  await q.query(
    `UPDATE cases SET responsible_user_id = $2, responsible_label = $3, next_action_title = $4, next_action_detail = $5, next_action_button = $6,
            contract_state = $7, settlement_state = $8 WHERE id = $1`,
    [caseId, n.responsibleUserId, n.responsible, n.title, n.detail, n.button, contractState(d), settlementState(d)],
  );
  await audit(q, {
    actor, actorLabel: await actorLabel(actor), entityType: 'case', entityId: caseId, action,
    priorStatus: prior.status, newStatus: status, reason: extra.reason ?? null, caseId, caseVersion: version,
    details: { message, offer_organization_id: d.award.sellerOrgId, ...(extra.details ?? {}) },
  });
  return { version, dossier: d, next: n };
}

/** A case permission plus, for the supplier side, membership of the winning company. */
async function requireDossierPermission(q: Queryable, a: Actor, caseId: string, permission: string, role?: string) {
  const access = await requireCasePermission(q, a, caseId, permission);
  const d = await loadDossier(q, caseId);
  if (!d) throw conflict('No offer has been selected on this case yet.');
  if (!mayViewDossier(access, d)) throw forbidden('This dossier belongs to the parties of the selected offer.');
  if (role && access.role !== role) throw forbidden('Your role on this case does not include this action.');
  return { access, d };
}

async function storePdf(q: Queryable, caseId: string, title: string, version: number, filename: string, content: Buffer, ownerOrg: string, uploadedBy: string) {
  const id = newId('doc');
  await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by)
                 VALUES ($1, $2, $3, $4, $5, 'application/pdf', $6, $7, $8, $9)`,
    [id, caseId, title, version, filename, content, EVIDENCE_ROLES, ownerOrg, uploadedBy]);
  return id;
}

const sign = (s: string) => `\n\n${s}\n\nDGT operations (local preview, not sent)`;
const ref = (b: Record<string, unknown>) => b.expected_version;

/* ---------------- contract ---------------- */

function contractPdf(caseId: string, v: { version: number; buyer: string; seller: string; product: string; specification: string; quantity: string; destination: string;
  windowFrom: string; windowTo: string; deliveryBasis: string; freight: string; price: string; currency: string; paymentTerms: string; total: string; clauses: string | null; revision: number }) {
  return textPdf([
    'FICTIONAL PILOT RECORD - NOT A REAL CONTRACT',
    '',
    `Cargo contract ${caseId} - version ${v.version}`,
    `Seller: ${v.seller}   Buyer: ${v.buyer}`,
    `Based on the selected offer revision v${v.revision}`,
    '',
    `Product: ${v.product}`,
    `Specification: ${v.specification.slice(0, 90)}`,
    `Quantity: ${fmt(v.quantity, 3)} metric tonnes`,
    `Delivery: ${v.deliveryBasis}, ${v.destination}, ${fmtDay(v.windowFrom)} to ${fmtDay(v.windowTo)}`,
    `Price: ${v.currency} ${fmtAmount(v.price)} per tonne, freight ${v.freight}`,
    `Contract value: ${v.currency} ${fmtAmount(v.total)} before taxes and adjustments`,
    `Payment terms: ${v.paymentTerms.slice(0, 90)}`,
    ...(v.clauses ? ['', `Additional clauses: ${v.clauses.slice(0, 200)}`] : []),
    '',
    'Signatures are recorded on the DGT platform as simulated signatures,',
    'not legally binding. All people, companies, values and dates are fictional.',
  ]);
}

async function insertContractVersion(q: Queryable, caseId: string, contractId: string, version: number, revisionId: string, createdBy: string,
  clauses: string | null, reason: string | null) {
  const r = (await q.query<any>(
    `SELECT rv.*, f.organization_id AS seller_org, so.name AS seller_name, rq.product, rq.quantity_t, rq.destination, rq.window_from, rq.window_to,
            rq.buyer_organization_id, bo.name AS buyer_name, (rq.quantity_t * rv.price)::numeric(18,2)::text AS total
       FROM offer_revisions rv JOIN offers f ON f.id = rv.offer_id JOIN rfqs rq ON rq.id = f.rfq_id
       JOIN organizations so ON so.id = f.organization_id JOIN organizations bo ON bo.id = rq.buyer_organization_id
      WHERE rv.id = $1`, [revisionId])).rows[0];
  const windowFrom = dayOf(r.window_from), windowTo = dayOf(r.window_to);
  const pdf = contractPdf(caseId, {
    version, buyer: r.buyer_name, seller: r.seller_name, product: r.product, specification: r.specification, quantity: r.quantity_t,
    destination: r.destination, windowFrom, windowTo, deliveryBasis: r.delivery_basis, freight: r.freight, price: r.price,
    currency: r.currency, paymentTerms: r.payment_terms, total: r.total, clauses, revision: r.revision,
  });
  const docId = await storePdf(q, caseId, `Cargo contract v${version}`, version, `${caseId}-contract-v${version}.pdf`, pdf, r.seller_org, createdBy);
  const id = newId('cv');
  await q.query(
    `INSERT INTO contract_versions (id, contract_id, case_id, version, revision_id, product, specification, spec_document_id, quantity_t, destination,
                                    window_from, window_to, delivery_basis, freight, price, currency, payment_terms, total_amount, additional_clauses, reason, document_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
    [id, contractId, caseId, version, revisionId, r.product, r.specification, r.spec_document_id, r.quantity_t, r.destination, windowFrom, windowTo,
      r.delivery_basis, r.freight, r.price, r.currency, r.payment_terms, r.total, clauses, reason, docId, createdBy],
  );
  return { id, total: r.total as string, currency: r.currency as string };
}

/**
 * Drafts contract v1 from the selected revision. Called in the award's transaction (milestone 2 selectRevision),
 * and on start-up for a case that was awarded before milestone 3 existed.
 */
export async function draftContract(q: Queryable, caseId: string, createdBy: string): Promise<boolean> {
  if ((await q.query(`SELECT 1 FROM contracts WHERE case_id = $1`, [caseId])).rows.length) return false;
  const a = (await q.query<any>(
    `SELECT a.id, a.revision_id, f.organization_id AS seller_org, r.buyer_organization_id AS buyer_org
       FROM awards a JOIN offers f ON f.id = a.offer_id JOIN rfqs r ON r.id = a.rfq_id WHERE a.case_id = $1`, [caseId])).rows[0];
  if (!a) return false;
  const contractId = newId('ctr');
  await q.query(`INSERT INTO contracts (id, case_id, award_id, buyer_organization_id, seller_organization_id, current_version, status)
                 VALUES ($1, $2, $3, $4, $5, 1, 'draft')`, [contractId, caseId, a.id, a.buyer_org, a.seller_org]);
  await insertContractVersion(q, caseId, contractId, 1, a.revision_id, createdBy, null, null);
  return true;
}

/** Refreshes the case's responsible person, next action and contract and settlement fields from the dossier (no new version). */
export async function refreshCaseHeadline(q: Queryable, caseId: string) {
  const d = await loadDossier(q, caseId);
  if (!d) return;
  const n = computeNext(d);
  await q.query(
    `UPDATE cases SET responsible_user_id = $2, responsible_label = $3, next_action_title = $4, next_action_detail = $5, next_action_button = $6,
            contract_state = $7, settlement_state = $8 WHERE id = $1`,
    [caseId, n.responsibleUserId, n.responsible, n.title, n.detail, n.button, contractState(d), settlementState(d)],
  );
}

/** Start-up upgrade: cases awarded before milestone 3 get their draft contract and the new next action. */
export async function upgradeAwardedCases(db: Db): Promise<number> {
  return db.tx(async (q) => {
    const ids = (await q.query<{ case_id: string; selected_by: string }>(
      `SELECT a.case_id, a.selected_by FROM awards a LEFT JOIN contracts c ON c.case_id = a.case_id WHERE c.id IS NULL`)).rows;
    for (const r of ids) {
      await draftContract(q, r.case_id, r.selected_by);
      await refreshCaseHeadline(q, r.case_id);
    }
    return ids.length;
  });
}

/** The buyer replaces the unsigned draft with a new version. Only the "Additional clauses" text may change. */
export async function replaceContract(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason), clauses = str(b.additional_clauses);
  return db.tx(async (q) => {
    const { d } = await requireDossierPermission(q, a, caseId, 'contract.replace', 'buyer');
    const fields: Record<string, string> = {};
    if (reason.length < 10 || reason.length > 1000) fields.reason = 'Give a reason (10 to 1,000 characters).';
    if (clauses.length > 2000) fields.additional_clauses = 'Keep the additional clauses under 2,000 characters.';
    if (Object.keys(fields).length) throw validation(fields);
    const c = await lockCase(q, caseId, ref(b));
    const ct = (await q.query<{ id: string; current_version: number; status: string }>(`SELECT id, current_version, status FROM contracts WHERE case_id = $1 FOR UPDATE`, [caseId])).rows[0];
    if (!ct || c.status !== 'Offer selected' || ct.status !== 'draft') throw conflict('The contract is signed or being signed: it cannot be replaced.');
    const next = ct.current_version + 1;
    await insertContractVersion(q, caseId, ct.id, next, d.award.revisionId, a.userId, clauses || null, reason);
    await q.query(`UPDATE contracts SET current_version = $2 WHERE id = $1`, [ct.id, next]);
    const r = await commit(q, a, caseId, c, null, 'contract_replaced', `${a.fullName} replaced the draft contract with v${next}. v${ct.current_version} is kept.`, { reason, details: { contract_version: next } });
    const seller = r.dossier.people.sellerSigner;
    if (seller) {
      await outbox(q, {
        type: 'contract.replaced', caseId, entityType: 'contract', entityId: ct.id, entityVersion: r.version, recipientName: seller.name, recipientEmail: seller.email,
        subject: `${caseId}: draft contract replaced by v${next}`, body: `Dear ${seller.name},${sign(`The buyer replaced the draft contract on ${caseId} with v${next}. Reason: ${reason}`)}`, linkPath: `/cases/${caseId}#contract`,
      });
    }
    return { contractVersion: next, caseStatus: c.status, caseVersion: r.version };
  });
}

/** Records a simulated signature: buyer first, then the seller, both on the same contract version. */
export async function signContract(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const typed = str(b.typed_name);
  const confirmed = b.confirm === true || b.confirm === 'true' || b.confirm === 'on' || b.confirm === 'yes';
  try {
    return await db.tx(async (q) => {
      const { access } = await requireDossierPermission(q, a, caseId, 'contract.sign');
      if (access.role !== 'buyer' && access.role !== 'supplier') throw forbidden('Contract signatures belong to the appointed counterparties.');
      const side = access.role === 'buyer' ? 'buyer' : 'seller';
      const fields: Record<string, string> = {};
      if (typed.toLowerCase() !== a.fullName.toLowerCase()) fields.typed_name = `Type your full name exactly: ${a.fullName}.`;
      if (!confirmed) fields.confirm = 'Tick the box to confirm you sign for your company.';
      if (Object.keys(fields).length) throw validation(fields);
      const c = await lockCase(q, caseId, ref(b));
      const ct = (await q.query<{ id: string; current_version: number; status: string }>(`SELECT id, current_version, status FROM contracts WHERE case_id = $1 FOR UPDATE`, [caseId])).rows[0];
      if (!ct) throw conflict('The contract has not been drafted yet.');
      if (b.contract_version !== undefined && b.contract_version !== '' && Number(b.contract_version) !== ct.current_version) {
        throw conflict(`Contract v${b.contract_version} is not the current version (v${ct.current_version}). Reload and sign the current version.`);
      }
      if (side === 'buyer' && c.status !== 'Offer selected') throw conflict(ct.status === 'draft' ? 'The buyer cannot sign now.' : 'The buyer has already signed.');
      if (side === 'seller' && c.status !== 'Buyer signature recorded') throw conflict(ct.status === 'draft' ? 'The buyer signs first.' : 'The seller has already signed.');
      // Milestone 5 (pilot): with a brokerage mandate, the seller countersigns only after the fee agreement is signed by all parties.
      if (side === 'seller') { const blocked = await feeAgreementBlocker(q, caseId); if (blocked) throw conflict(blocked); }
      const cv = (await q.query<{ id: string }>(`SELECT id FROM contract_versions WHERE contract_id = $1 AND version = $2`, [ct.id, ct.current_version])).rows[0];
      const m = a.memberships.find((x) => x.organization_id === access.organizationId)!;
      const evidence = `${SIMULATED_SIGNATURE}. ${a.fullName} typed their name and confirmed signing contract v${ct.current_version} of ${caseId} for ${m.organization_name}.`;
      await q.query(`INSERT INTO contract_signatures (id, contract_id, contract_version_id, case_id, side, signer_user_id, organization_id, typed_name, evidence)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [newId('sig'), ct.id, cv.id, caseId, side, a.userId, access.organizationId, typed, evidence]);
      await q.query(`UPDATE contracts SET status = $2 WHERE id = $1`, [ct.id, side === 'buyer' ? 'buyer_signed' : 'signed']);
      const newStatus = side === 'buyer' ? 'Buyer signature recorded' : 'Contract signed';
      const message = side === 'buyer'
        ? `${a.fullName.split(' ')[0]} signed for ${m.organization_name}. Contract v${ct.current_version}; ${SIMULATED_SIGNATURE.toLowerCase()}.`
        : `${a.fullName.split(' ')[0]} countersigned for ${m.organization_name}. Both signatures recorded on contract v${ct.current_version}.`;
      const r = await commit(q, a, caseId, c, newStatus, side === 'buyer' ? 'buyer_signed' : 'seller_signed', message, { details: { contract_version: ct.current_version } });
      const to = side === 'buyer' ? r.dossier.people.sellerSigner : r.dossier.people.buyer;
      if (to) {
        await outbox(q, {
          type: side === 'buyer' ? 'contract.buyer_signed' : 'contract.signed', caseId, entityType: 'contract', entityId: ct.id, entityVersion: r.version,
          recipientName: to.name, recipientEmail: to.email,
          subject: side === 'buyer' ? `${caseId}: please countersign contract v${ct.current_version}` : `${caseId}: contract signed by both parties`,
          body: `Dear ${to.name},${sign(side === 'buyer'
            ? `${m.organization_name} signed contract v${ct.current_version} on ${caseId}. Please countersign the same version. (${SIMULATED_SIGNATURE}.)`
            : `${m.organization_name} countersigned contract v${ct.current_version} on ${caseId}. Both signatures are recorded on the same version. (${SIMULATED_SIGNATURE}.)`)}`,
          linkPath: `/cases/${caseId}#contract`,
        });
      }
      return { side, contractVersion: ct.current_version, caseStatus: newStatus, caseVersion: r.version, simulated: true };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('This side has already signed.');
    if (e?.code === 'P0002' || /same contract version|current contract version/i.test(String(e?.message))) throw conflict('Both signatures must be on the same, current contract version. Reload the page.');
    throw e;
  }
}

/* ---------------- delivery ---------------- */

/** The supplier records one discharge record with its evidence PDF. No status change. */
export async function recordDischarge(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    const { access, d } = await requireDossierPermission(q, a, caseId, 'delivery.record', 'supplier');
    const vessel = str(b.vessel), location = str(b.location) || d.rfq.destination, date = str(b.discharge_date), quantity = decimal(b.quantity_t);
    const file = fileFrom(b, 'evidence_file');
    const fields: Record<string, string> = {};
    if (vessel.length < 2 || vessel.length > 120) fields.vessel = 'Enter the vessel name.';
    if (location.length < 2 || location.length > 120) fields.location = 'Enter the discharge location.';
    if (!isDate(date)) fields.discharge_date = 'Enter the discharge date (YYYY-MM-DD).';
    if (!/^\d{1,11}(\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0) fields.quantity_t = 'Enter the discharged quantity in metric tonnes, for example 25000.';
    const pdf = pdfProblem(file, 'discharge evidence');
    if (pdf) fields.evidence_file = pdf;
    if (Object.keys(fields).length) throw validation(fields);
    const c = await lockCase(q, caseId, ref(b));
    if (c.status !== 'Contract signed') throw conflict(c.status === 'Offer selected' || c.status === 'Buyer signature recorded' ? 'Both parties sign the contract before delivery is recorded.' : 'Delivery is already confirmed.');
    const n = d.discharges.length + 1;
    const docId = await storePdf(q, caseId, `Discharge evidence ${n} (${vessel})`, n, `${caseId}-discharge-${n}.pdf`, file!.content, access.organizationId, a.userId);
    const id = newId('dis');
    await q.query(`INSERT INTO discharges (id, case_id, contract_id, vessel, location, discharge_date, quantity_t, document_id, recorded_by)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, caseId, d.contract!.id, vessel, location, date, quantity, docId, a.userId]);
    const r = await commit(q, a, caseId, c, null, 'discharge_recorded',
      `${a.fullName} recorded the discharge of ${fmt(quantity, 3)} t from ${vessel} in ${location} on ${fmtDay(date)}.`, { details: { discharge_id: id, quantity_t: quantity } });
    const buyer = r.dossier.people.buyer;
    if (buyer) {
      await outbox(q, {
        type: 'delivery.discharge_recorded', caseId, entityType: 'discharge', entityId: id, entityVersion: r.version, recipientName: buyer.name, recipientEmail: buyer.email,
        subject: `${caseId}: discharge evidence recorded (${fmt(quantity, 3)} t)`, body: `Dear ${buyer.name},${sign(`${access.organizationId === d.award.sellerOrgId ? d.award.sellerOrg : 'The seller'} recorded the discharge of ${fmt(quantity, 3)} t in ${location} on ${fmtDay(date)}. Please check the evidence and confirm the received quantity.`)}`,
        linkPath: `/cases/${caseId}#delivery`,
      });
    }
    return { dischargeId: id, dischargedTotal: r.dossier.dischargedTotal, caseStatus: c.status, caseVersion: r.version };
  });
}

/** The buyer reports a discrepancy: a delivery exception opens, assigned to the operator as reviewer. */
export async function reportDiscrepancy(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const reason = str(b.reason);
  try {
    return await db.tx(async (q) => {
      const { d } = await requireDossierPermission(q, a, caseId, 'delivery.accept', 'buyer');
      if (reason.length < 10 || reason.length > 1000) throw validation({ reason: 'Describe the discrepancy (10 to 1,000 characters).' });
      const c = await lockCase(q, caseId, ref(b));
      if (c.status !== 'Contract signed' || d.acceptance) throw conflict('Delivery is not waiting for the buyer.');
      if (!d.discharges.length) throw conflict('No discharge evidence is recorded yet.');
      if (openException(d, 'delivery')) throw conflict('A delivery exception is already open.');
      const rev = d.people.reviewer;
      const id = newId('exc');
      await q.query(`INSERT INTO case_exceptions (id, case_id, kind, status, reason, raised_by, reviewer_user_id) VALUES ($1, $2, 'delivery', 'open', $3, $4, $5)`,
        [id, caseId, reason, a.userId, rev?.userId ?? null]);
      const r = await commit(q, a, caseId, c, null, 'delivery_exception_opened',
        `${a.fullName} reported a delivery discrepancy (${fmt(d.dischargedTotal, 3)} t discharged, ${fmt(d.contract!.current.quantity_t, 3)} t contracted). Exception assigned to ${rev?.name ?? 'the operator'}; closure blocked.`,
        { reason, details: { exception_id: id } });
      if (rev) {
        await outbox(q, {
          type: 'exception.opened', caseId, entityType: 'exception', entityId: id, entityVersion: r.version, recipientName: rev.name, recipientEmail: rev.email,
          subject: `${caseId}: delivery discrepancy assigned to you`, body: `Dear ${rev.name},${sign(`The buyer reported a delivery discrepancy on ${caseId}: ${reason}\nDischarged ${fmt(d.dischargedTotal, 3)} t against ${fmt(d.contract!.current.quantity_t, 3)} t contracted. Please agree the accepted quantity with both parties.`)}`,
          linkPath: `/cases/${caseId}#exceptions`,
        });
      }
      return { exceptionId: id, kind: 'delivery', reviewer: rev?.name ?? null, caseStatus: c.status, caseVersion: r.version };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('A delivery exception is already open.');
    throw e;
  }
}

/** The operator resolves a delivery exception with the quantity both parties agreed. A payment shortfall resolves only at zero balance. */
export async function resolveException(db: Db, actor: Actor | null, caseId: string, exceptionId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const resolution = str(b.resolution), agreed = decimal(b.agreed_quantity_t);
  return db.tx(async (q) => {
    const { d } = await requireDossierPermission(q, a, caseId, 'exception.resolve', 'operator');
    const exc = d.exceptions.find((e) => e.id === exceptionId);
    if (!exc) throw notFound('Exception not found.');
    if (exc.status !== 'open') throw conflict('This exception is already resolved.');
    if (exc.kind === 'payment_shortfall') throw conflict('A payment shortfall resolves only when the balance reaches zero.');
    const fields: Record<string, string> = {};
    if (resolution.length < 10 || resolution.length > 1000) fields.resolution = 'Record how it was resolved (10 to 1,000 characters).';
    if (!/^\d{1,11}(\.\d{1,3})?$/.test(agreed) || Number(agreed) <= 0) fields.agreed_quantity_t = 'Enter the agreed accepted quantity in metric tonnes.';
    else if (Number(agreed) > Number(d.dischargedTotal)) fields.agreed_quantity_t = `The agreed quantity cannot be more than the ${fmt(d.dischargedTotal, 3)} t discharged.`;
    if (Object.keys(fields).length) throw validation(fields);
    const c = await lockCase(q, caseId, ref(b));
    await q.query(`UPDATE case_exceptions SET status = 'resolved', resolution = $2, agreed_quantity_t = $3, resolved_by = $4, resolved_at = now() WHERE id = $1 AND status = 'open'`,
      [exceptionId, resolution, agreed, a.userId]);
    const r = await commit(q, a, caseId, c, null, 'delivery_exception_resolved',
      `${a.fullName} resolved the delivery discrepancy: ${fmt(agreed, 3)} t agreed for acceptance.`, { reason: resolution, details: { exception_id: exceptionId, agreed_quantity_t: agreed } });
    const buyer = r.dossier.people.buyer;
    if (buyer) {
      await outbox(q, {
        type: 'exception.resolved', caseId, entityType: 'exception', entityId: exceptionId, entityVersion: r.version, recipientName: buyer.name, recipientEmail: buyer.email,
        subject: `${caseId}: delivery discrepancy resolved`, body: `Dear ${buyer.name},${sign(`The delivery discrepancy on ${caseId} is resolved: ${resolution}\nPlease confirm receipt of ${fmt(agreed, 3)} t.`)}`,
        linkPath: `/cases/${caseId}#delivery`,
      });
    }
    return { exceptionId, status: 'resolved', agreedQuantity: agreed, caseVersion: r.version };
  });
}

/** The buyer confirms the received quantity: the contract quantity, or the quantity agreed in a resolved exception. */
export async function acceptDelivery(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  try {
    return await db.tx(async (q) => {
      await requireDossierPermission(q, a, caseId, 'delivery.accept', 'buyer');
      const c = await lockCase(q, caseId, ref(b));
      const d = (await loadDossier(q, caseId))!;
      if (c.status !== 'Contract signed') throw conflict(d.acceptance ? 'Delivery is already confirmed.' : 'Both parties sign the contract before delivery is confirmed.');
      const acc = acceptableQuantity(d);
      if (!acc.quantity) throw conflict(acc.blocked ?? 'Delivery cannot be confirmed now.');
      const asked = decimal(b.quantity_t);
      if (asked && !sameQuantity(asked, acc.quantity)) throw conflict(`The quantity to confirm is ${fmt(acc.quantity, 3)} t. Reload the page.`);
      const resolved = lastResolvedDelivery(d);
      await q.query(`INSERT INTO delivery_acceptances (id, case_id, contract_id, ordered_quantity_t, discharged_quantity_t, accepted_quantity_t, exception_id, accepted_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newId('acc'), caseId, d.contract!.id, d.contract!.current.quantity_t, d.dischargedTotal, acc.quantity, resolved?.agreed_quantity_t ? resolved.id : null, a.userId]);
      const lastDate = d.discharges[d.discharges.length - 1].discharge_date;
      const r = await commit(q, a, caseId, c, 'Delivery confirmed', 'delivery_confirmed',
        `${a.fullName.split(' ')[0]} confirmed receipt of ${fmt(acc.quantity, 3)} t on ${fmtDay(lastDate)}.`, { details: { accepted_quantity_t: acc.quantity } });
      const fin = r.dossier.people.sellerFinance ?? r.dossier.people.sellerSigner;
      if (fin) {
        await outbox(q, {
          type: 'delivery.confirmed', caseId, entityType: 'delivery', entityId: caseId, entityVersion: r.version, recipientName: fin.name, recipientEmail: fin.email,
          subject: `${caseId}: delivery confirmed (${fmt(acc.quantity, 3)} t), ready to invoice`, body: `Dear ${fin.name},${sign(`The buyer confirmed receipt of ${fmt(acc.quantity, 3)} t on ${caseId}. You can issue the cargo invoice.`)}`,
          linkPath: `/cases/${caseId}#invoice`,
        });
      }
      return { acceptedQuantity: acc.quantity, caseStatus: 'Delivery confirmed', caseVersion: r.version };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('Delivery is already confirmed.');
    throw e;
  }
}

/* ---------------- invoice and payment ---------------- */

function invoicePdf(v: { number: string; caseId: string; issuer: string; payer: string; quantity: string; price: string; currency: string; amount: string; issueDate: string; dueDate: string; contractVersion: number }) {
  return textPdf([
    'FICTIONAL PILOT RECORD - NOT A REAL INVOICE',
    '',
    `Cargo invoice ${v.number}`,
    `Case: ${v.caseId}   Contract version: v${v.contractVersion}`,
    `Issuer (seller): ${v.issuer}`,
    `Payer (buyer): ${v.payer}`,
    '',
    `Issue date: ${fmtDay(v.issueDate)}   Due date: ${fmtDay(v.dueDate)}`,
    `Accepted quantity: ${fmt(v.quantity, 3)} metric tonnes`,
    `Price: ${v.currency} ${fmtAmount(v.price)} per tonne (signed contract)`,
    `Amount due: ${v.currency} ${fmtAmount(v.amount)} before taxes and adjustments`,
    '',
    'DGT earns no transaction commission on this cargo. Platform fees are invoiced separately.',
    'All people, companies, values and dates are fictional.',
  ]);
}

/** Seller finance issues the cargo invoice once: accepted quantity x contract price, exact decimals, from the seller to the buyer. */
export async function issueInvoice(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const issueDate = str(b.issue_date), dueDate = str(b.due_date);
  try {
    return await db.tx(async (q) => {
      const { access } = await requireDossierPermission(q, a, caseId, 'invoice.issue', 'seller_finance');
      const fields: Record<string, string> = {};
      if (!isDate(issueDate)) fields.issue_date = 'Enter the issue date (YYYY-MM-DD).';
      if (!isDate(dueDate)) fields.due_date = 'Enter the due date (YYYY-MM-DD).';
      else if (isDate(issueDate) && dueDate < issueDate) fields.due_date = 'The due date cannot be before the issue date.';
      if (Object.keys(fields).length) throw validation(fields);
      const c = await lockCase(q, caseId, ref(b));
      const d = (await loadDossier(q, caseId))!;
      if (c.status !== 'Delivery confirmed') throw conflict(d.invoice ? 'The cargo invoice is already issued.' : 'The buyer confirms delivery before the invoice is issued.');
      const cv = d.contract!.current;
      const amount = (await q.query<{ a: string }>(`SELECT ($1::numeric * $2::numeric)::numeric(18,2)::text AS a`, [d.acceptance.accepted_quantity_t, cv.price])).rows[0].a;
      const number = `INV-${caseId}-01`;
      const orgs = (await q.query<{ id: string; name: string }>(`SELECT id, name FROM organizations WHERE id = ANY($1)`, [[d.contract!.sellerOrgId, d.contract!.buyerOrgId]])).rows;
      const issuer = orgs.find((o) => o.id === d.contract!.sellerOrgId)!.name, payer = orgs.find((o) => o.id === d.contract!.buyerOrgId)!.name;
      const pdf = invoicePdf({ number, caseId, issuer, payer, quantity: d.acceptance.accepted_quantity_t, price: cv.price, currency: cv.currency, amount, issueDate, dueDate, contractVersion: cv.version });
      const docId = await storePdf(q, caseId, `Cargo invoice ${number}`, 1, `${number}.pdf`, pdf, access.organizationId, a.userId);
      const id = newId('inv');
      await q.query(`INSERT INTO invoices (id, case_id, number, invoice_kind, issuer_organization_id, payer_organization_id, contract_id, contract_version_id,
                                           quantity_t, unit_price, currency, amount, issue_date, due_date, document_id, issued_by)
                     VALUES ($1, $2, $3, 'cargo', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [id, caseId, number, d.contract!.sellerOrgId, d.contract!.buyerOrgId, d.contract!.id, cv.id, d.acceptance.accepted_quantity_t, cv.price, cv.currency, amount, issueDate, dueDate, docId, a.userId]);
      const r = await commit(q, a, caseId, c, 'Invoice issued', 'invoice_issued',
        `${a.fullName.split(' ')[0]} issued the ${dollars(cv.currency, amount)} cargo invoice (${number}).`, { details: { invoice_id: id, amount, currency: cv.currency } });
      const buyer = r.dossier.people.buyer;
      if (buyer) {
        await outbox(q, {
          type: 'invoice.issued', caseId, entityType: 'invoice', entityId: id, entityVersion: r.version, recipientName: buyer.name, recipientEmail: buyer.email,
          subject: `${caseId}: cargo invoice ${number} (${money(cv.currency, amount)})`, body: `Dear ${buyer.name},${sign(`${issuer} issued cargo invoice ${number} to ${payer} for ${money(cv.currency, amount)}, due ${fmtDay(dueDate)}. No payment is taken through DGT.`)}`,
          linkPath: `/cases/${caseId}#invoice`,
        });
      }
      return { invoiceId: id, number, amount, currency: cv.currency, quantity: d.acceptance.accepted_quantity_t, unitPrice: cv.price, caseStatus: 'Invoice issued', caseVersion: r.version };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('The cargo invoice is already issued.');
    throw e;
  }
}

/**
 * Seller finance records bank receipt evidence and matches it to the invoice in one step. A bank reference counts once
 * per receiving company; an allocation never exceeds the open balance. A short payment opens a shortfall exception;
 * a zero balance confirms the payment and resolves that exception.
 */
export async function recordReceipt(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const bankRef = str(b.bank_reference), valueDate = str(b.value_date), payer = str(b.payer_name), amount = decimal(b.amount);
  const currency = (str(b.currency) || 'USD').toUpperCase();
  const file = fileFrom(b, 'statement_file');
  try {
    return await db.tx(async (q) => {
      const { access } = await requireDossierPermission(q, a, caseId, 'payment.record', 'seller_finance');
      const fields: Record<string, string> = {};
      if (!/^[A-Za-z0-9][A-Za-z0-9\-\/ .]{2,59}$/.test(bankRef)) fields.bank_reference = 'Enter the bank reference (3 to 60 letters, digits, - or /).';
      if (!isDate(valueDate)) fields.value_date = 'Enter the value date (YYYY-MM-DD).';
      if (payer.length < 2 || payer.length > 120) fields.payer_name = 'Enter the payer as shown on the bank statement.';
      if (!/^\d{1,16}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) fields.amount = 'Enter the amount received, for example 17750000.00.';
      if (!/^[A-Z]{3}$/.test(currency)) fields.currency = 'Enter the currency code, for example USD.';
      const pdf = pdfProblem(file, 'bank statement');
      if (pdf) fields.statement_file = pdf;
      if (Object.keys(fields).length) throw validation(fields);
      const c = await lockCase(q, caseId, ref(b));
      const dup = (await q.query<{ id: string }>(`SELECT id FROM receipts WHERE receiving_organization_id = $1 AND bank_reference = $2`, [access.organizationId, bankRef])).rows[0];
      if (dup) throw new HttpError(409, `Bank reference ${bankRef} is already recorded. A receipt counts only once; the balance is unchanged.`, 'duplicate_receipt');
      if (c.status !== 'Invoice issued') throw conflict(c.status === 'Payment confirmed' ? 'The invoice is already paid in full.' : 'The cargo invoice must be issued first.');
      const d = (await loadDossier(q, caseId))!;
      const inv = d.invoice;
      if (currency !== inv.currency) throw validation({ currency: `The invoice is in ${inv.currency}. A receipt in ${currency} cannot be matched.` });
      const over = (await q.query<{ over: boolean }>(`SELECT $1::numeric > $2::numeric AS over`, [amount, d.balance])).rows[0].over;
      if (over) throw validation({ amount: `The open balance is ${money(inv.currency, d.balance!)}. A larger receipt cannot be matched in this pilot.` });
      const n = d.receipts.length + 1;
      const docId = await storePdf(q, caseId, `Bank receipt evidence ${bankRef}`, n, `${caseId}-receipt-${n}.pdf`, file!.content, access.organizationId, a.userId);
      const receiptId = newId('rcp');
      await q.query(`INSERT INTO receipts (id, case_id, receiving_organization_id, bank_reference, value_date, payer_name, amount, currency, document_id, recorded_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [receiptId, caseId, access.organizationId, bankRef, valueDate, payer, amount, currency, docId, a.userId]);
      await q.query(`INSERT INTO payment_allocations (id, receipt_id, invoice_id, amount, currency, allocated_by) VALUES ($1, $2, $3, $4, $5, $6)`,
        [newId('alc'), receiptId, inv.id, amount, currency, a.userId]);
      const bal = (await q.query<{ balance: string }>(
        `SELECT (i.amount - COALESCE(sum(a.amount), 0))::numeric(18,2)::text AS balance FROM invoices i LEFT JOIN payment_allocations a ON a.invoice_id = i.id WHERE i.id = $1 GROUP BY i.amount`,
        [inv.id])).rows[0].balance;
      const paid = Number(bal) === 0;
      const rev = d.people.reviewer;
      let exceptionId: string | null = null;
      if (paid) {
        await q.query(`UPDATE case_exceptions SET status = 'resolved', resolution = $2, resolved_at = now() WHERE case_id = $1 AND kind = 'payment_shortfall' AND status = 'open'`,
          [caseId, `Resolved automatically: receipt ${bankRef} brought the balance to ${money(inv.currency, 0)}.`]);
      } else {
        const open = openException(d, 'payment_shortfall');
        if (open) exceptionId = open.id;
        else {
          exceptionId = newId('exc');
          await q.query(`INSERT INTO case_exceptions (id, case_id, kind, status, reason, raised_by, reviewer_user_id) VALUES ($1, $2, 'payment_shortfall', 'open', $3, NULL, $4)`,
            [exceptionId, caseId, `Short payment: ${money(inv.currency, amount)} received against ${inv.number}; ${money(inv.currency, bal)} still outstanding.`, rev?.userId ?? null]);
        }
      }
      const message = paid
        ? (d.receipts.length ? `${a.fullName.split(' ')[0]} matched receipt ${bankRef} (${money(currency, amount)}). Cargo balance is ${dollars(currency, 0)}.` : `${a.fullName.split(' ')[0]} matched the full receipt. Cargo balance is ${dollars(currency, 0)}.`)
        : `${a.fullName.split(' ')[0]} matched receipt ${bankRef} (${money(currency, amount)}). ${money(currency, bal)} is still outstanding; payment shortfall exception assigned to ${rev?.name ?? 'the operator'}, closure blocked.`;
      const r = await commit(q, a, caseId, c, paid ? 'Payment confirmed' : null, paid ? 'payment_confirmed' : 'receipt_matched_partial', message,
        { details: { receipt_id: receiptId, amount, currency, balance: bal, exception_id: exceptionId } });
      // Milestone 5 (pilot): the cargo payment confirmed is the earning event of a brokerage mandate (same transaction).
      if (paid) await onCargoPaymentConfirmed(q, a, caseId, valueDate, r.version);
      const buyer = r.dossier.people.buyer;
      if (paid && rev) {
        await outbox(q, {
          type: 'payment.confirmed', caseId, entityType: 'invoice', entityId: inv.id, entityVersion: r.version, recipientName: rev.name, recipientEmail: rev.email,
          subject: `${caseId}: payment confirmed, ready to close`, body: `Dear ${rev.name},${sign(`${inv.number} is matched in full. The cargo balance is ${money(currency, 0)}. Please check the closure list and close the case.`)}`,
          linkPath: `/cases/${caseId}#closure`,
        });
      } else if (!paid && rev) {
        await outbox(q, {
          type: 'exception.opened', caseId, entityType: 'exception', entityId: exceptionId!, entityVersion: r.version, recipientName: rev.name, recipientEmail: rev.email,
          subject: `${caseId}: payment shortfall (${money(currency, bal)} outstanding)`, body: `Dear ${rev.name},${sign(`A short payment was matched to ${inv.number} on ${caseId}. ${money(currency, bal)} is still outstanding and closure is blocked.`)}`,
          linkPath: `/cases/${caseId}#exceptions`,
        });
      }
      if (buyer) {
        await outbox(q, {
          type: 'payment.receipt_matched', caseId, entityType: 'receipt', entityId: receiptId, entityVersion: r.version, recipientName: buyer.name, recipientEmail: buyer.email,
          subject: `${caseId}: receipt matched to ${inv.number}`, body: `Dear ${buyer.name},${sign(`${d.award.sellerOrg} matched a receipt of ${money(currency, amount)} (bank reference ${bankRef}) to ${inv.number}. Outstanding balance: ${money(currency, bal)}.`)}`,
          linkPath: `/cases/${caseId}#payment`,
        });
      }
      return { receiptId, allocated: amount, balance: bal, currency, caseStatus: paid ? 'Payment confirmed' : 'Invoice issued', exceptionId, caseVersion: r.version };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) {
      throw new HttpError(409, `Bank reference ${bankRef} is already recorded. A receipt counts only once; the balance is unchanged.`, 'duplicate_receipt');
    }
    if (e?.code === 'P0002' || /exceeds the open balance|currency differs/i.test(String(e?.message))) throw conflict('The receipt no longer fits the open balance. Reload the page.');
    throw e;
  }
}

/* ---------------- closure ---------------- */

/** The operator closes the settled case after every check passes. After that every write on the case is refused. */
export async function closeCase(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  return db.tx(async (q) => {
    await requireDossierPermission(q, a, caseId, 'case.close', 'operator');
    const c = await lockCase(q, caseId, ref(b));
    const d = (await loadDossier(q, caseId))!;
    const failed = closureChecks(d).filter((x) => !x.ok);
    if (failed.length || c.status !== 'Payment confirmed') {
      const why = failed.length ? failed.map((x) => `${x.label}: ${x.detail}`).join('; ') : `the case is at "${c.status}"`;
      throw new HttpError(409, `The case cannot be closed yet: ${why}.`, 'closure_blocked');
    }
    await q.query(`UPDATE cases SET closed_at = now(), closed_by = $2 WHERE id = $1`, [caseId, a.userId]);
    const r = await commit(q, a, caseId, c, 'Closed', 'case_closed', `${a.fullName.split(' ')[0]} closed the reconciled case.`, { details: { checks: closureChecks(d).map((x) => x.key) } });
    for (const p of [r.dossier.people.buyer, r.dossier.people.sellerSigner, r.dossier.people.sellerFinance]) {
      if (!p) continue;
      await outbox(q, {
        type: 'case.closed', caseId, entityType: 'case', entityId: caseId, entityVersion: r.version, recipientName: p.name, recipientEmail: p.email,
        subject: `${caseId}: case closed`, body: `Dear ${p.name},${sign(`DGT closed ${caseId} after checking both signatures, delivery, a zero balance and resolved exceptions. The dossier stays available read only.`)}`,
        linkPath: `/cases/${caseId}`,
      });
    }
    return { caseStatus: 'Closed', caseVersion: r.version, checks: closureChecks(d) };
  });
}

/** Read-only dossier for the API (403 for a company that did not win, the broker, revoked or unrelated users). */
export async function getDossier(q: Queryable, actor: Actor | null, caseId: string) {
  const a = requireActor(actor);
  const access = await requireCasePermission(q, a, caseId, 'contract.view');
  const d = await loadDossier(q, caseId);
  if (!d) throw notFound('No offer has been selected on this case yet.');
  if (!mayViewDossier(access, d)) throw forbidden('This dossier belongs to the parties of the selected offer.');
  return { caseId, role: access.role, dossier: await dossierFor(q, access, caseId) };
}
