// Milestone 5 (pilot): DGT as broker on a specific cargo.
// A brokerage mandate names the payer, the rate and unit, the calculation basis, the earning event and the due date
// (Diesel-Global-Trading-2027/CLAUDE.md, "Business model"). It is kept apart from the cargo invoice and from membership fees.
// Working assumptions (Geo, 2026-12-04, "continue without asking for approvals"; see decision-log.md):
//   the seller pays USD 2.00/t on the accepted quantity; DGT keeps 25 %, the introducing intermediary 75 %;
//   earned when the cargo payment is confirmed (value date of the last receipt); due 15 days later;
//   the fee agreement is signed by the payer, DGT and each payee before the seller countersigns the sale contract.
// Every write checks membership, case access and the action on the server, and writes the audit entry in the same transaction.
import type { Db, Queryable } from '../db.js';
import { getCaseAccess, isActiveMembership, isOperator, requireActor, type Actor, type CaseAccess } from '../authz.js';
import { audit, outbox } from './audit.js';
import { conflict, forbidden, HttpError, newId, notFound } from '../security.js';

export const SIMULATED_FEE_SIGNATURE = 'Simulated signature on the fee agreement, not legally binding';

const validation = (fields: Record<string, string>, message = 'Please correct the highlighted fields.') => new HttpError(422, message, 'validation', fields);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim());
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: unknown): v is string => typeof v === 'string' && DATE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : '');
const decimal = (v: unknown) => str(v).replace(/[,\s]/g, '');
const fmtAmount = (v: string | number) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (currency: string, v: string | number) => `${currency} ${fmtAmount(v)}`;
const confirmedBox = (v: unknown) => v === true || v === 'true' || v === 'on' || v === 'yes';
const sign = (s: string) => `\n\n${s}\n\nDGT operations (local preview, not sent)`;

export const MANDATE_STATUS_LABEL: Record<string, string> = {
  awaiting_signatures: 'Fee agreement awaiting signatures',
  active: 'Active · commission not yet earned',
  earned: 'Commission earned · payment due',
  settled: 'Commission paid',
  not_earned: 'No commission',
};

interface MandateRow {
  id: string; case_id: string; payer_organization_id: string; payer: string; broker_organization_id: string; broker: string;
  rate: string; currency: string; rate_unit: string; basis: string; earning_event: string; due_days: number; status: string;
  status_reason: string | null; terms_note: string | null; created_at: string;
}

export async function loadMandate(q: Queryable, caseId: string) {
  const m = (await q.query<MandateRow>(
    `SELECT m.*, po.name AS payer, bo.name AS broker FROM brokerage_mandates m
       JOIN organizations po ON po.id = m.payer_organization_id JOIN organizations bo ON bo.id = m.broker_organization_id
      WHERE m.case_id = $1`, [caseId])).rows[0];
  if (!m) return null;
  const shares = (await q.query<{ id: string; organization_id: string; organization: string; share_pct: string; label: string }>(
    `SELECT s.id, s.organization_id, o.name AS organization, s.share_pct::text, s.label FROM brokerage_shares s JOIN organizations o ON o.id = s.organization_id
      WHERE s.mandate_id = $1 ORDER BY s.share_pct, o.name`, [m.id])).rows;
  const signatures = (await q.query<any>(
    `SELECT s.organization_id, o.name AS organization, u.full_name AS signer, s.typed_name, s.evidence, s.signed_at
       FROM fee_agreement_signatures s JOIN organizations o ON o.id = s.organization_id JOIN users u ON u.id = s.signer_user_id
      WHERE s.mandate_id = $1 ORDER BY s.signed_at, o.name`, [m.id])).rows;
  const fees = (await q.query<any>(
    `SELECT f.*, f.quantity_t::text AS quantity_t, f.rate::text AS rate, f.share_pct::text AS share_pct, f.amount::text AS amount,
            pe.name AS payee, pa.name AS payer,
            r.bank_reference, r.value_date AS paid_value_date, r.amount::text AS paid_amount, ru.full_name AS paid_recorded_by, r.recorded_at AS paid_recorded_at
       FROM fee_invoices f JOIN organizations pe ON pe.id = f.payee_organization_id JOIN organizations pa ON pa.id = f.payer_organization_id
       LEFT JOIN fee_receipts r ON r.fee_invoice_id = f.id LEFT JOIN users ru ON ru.id = r.recorded_by
      WHERE f.mandate_id = $1 ORDER BY f.kind DESC, f.number`, [m.id])).rows
    .map((f) => ({ ...f, earned_on: dayOf(f.earned_on), due_on: dayOf(f.due_on), paid_value_date: f.paid_value_date ? dayOf(f.paid_value_date) : null }));
  /** Who must sign the fee agreement: the payer, the broker (DGT) and every payee, once each. */
  const signers = [...new Map([[m.payer_organization_id, m.payer], [m.broker_organization_id, m.broker], ...shares.map((s) => [s.organization_id, s.organization] as [string, string])]).entries()]
    .map(([organizationId, organization]) => ({ organizationId, organization, signed: signatures.find((s) => s.organization_id === organizationId) ?? null }));
  return { ...m, rate: String(m.rate), shares, signatures, signers, fees };
}
export type Mandate = NonNullable<Awaited<ReturnType<typeof loadMandate>>>;

/** Who may see the brokerage record: the operator; the payer company's seller side; each payee company. Nobody else. */
export function brokerageScope(access: CaseAccess | null, m: Mandate): 'all' | 'own_share' | null {
  if (!access) return null;
  if (access.role === 'operator') return 'all';
  if (access.organizationId === m.payer_organization_id && (access.role === 'supplier' || access.role === 'seller_finance')) return 'all';
  if (m.shares.some((s) => s.organization_id === access.organizationId)) return 'own_share';
  return null;
}

/** The accepted quantity, the cargo invoice and how much of it is paid: the inputs of the commission. */
async function cargoFigures(q: Queryable, caseId: string) {
  const acc = (await q.query<{ quantity: string }>(`SELECT accepted_quantity_t::text AS quantity FROM delivery_acceptances WHERE case_id = $1`, [caseId])).rows[0];
  const inv = (await q.query<{ amount: string; allocated: string }>(
    `SELECT i.amount::text AS amount, COALESCE(sum(a.amount), 0)::numeric(18,2)::text AS allocated FROM invoices i
       LEFT JOIN payment_allocations a ON a.invoice_id = i.id WHERE i.case_id = $1 GROUP BY i.amount`, [caseId])).rows[0];
  const seller = (await q.query<{ seller: string }>(`SELECT f.organization_id AS seller FROM awards a JOIN offers f ON f.id = a.offer_id WHERE a.case_id = $1`, [caseId])).rows[0];
  return { acceptedQuantity: acc?.quantity ?? null, invoiceAmount: inv?.amount ?? null, allocated: inv?.allocated ?? '0.00', sellerOrgId: seller?.seller ?? null };
}

/** Commission for a quantity and share, computed in the database with decimals (never floating point). */
async function shareAmount(q: Queryable, quantity: string, rate: string, pct: string, paidFraction = '1') {
  return (await q.query<{ a: string }>(`SELECT round($1::numeric * $2::numeric * $3::numeric / 100 * $4::numeric, 2)::numeric(18,2)::text AS a`,
    [quantity, rate, pct, paidFraction])).rows[0].a;
}

/** The brokerage record as the signed-in user may see it, or null. Payees see only their own share and fee. */
export async function brokerageFor(q: Queryable, actor: Actor, caseId: string) {
  const m = await loadMandate(q, caseId);
  if (!m) return null;
  const access = await getCaseAccess(q, actor, caseId);
  const scope = brokerageScope(access, m);
  if (!scope || !access) return null;
  const mine = (orgId: string) => scope === 'all' || orgId === access.organizationId;
  const cargo = await cargoFigures(q, caseId);
  // Commission accruing: the share earned so far in proportion to the cargo invoice paid (part payment, pro rata).
  let accrual: { quantity: string; paidPct: string; shares: { organization: string; amount: string }[] } | null = null;
  if (cargo.acceptedQuantity && cargo.invoiceAmount && m.status === 'active' && cargo.sellerOrgId === m.payer_organization_id) {
    const frac = (await q.query<{ f: string; pct: string }>(`SELECT ($1::numeric / NULLIF($2::numeric, 0))::text AS f, round($1::numeric * 100 / NULLIF($2::numeric, 0), 1)::text AS pct`,
      [cargo.allocated, cargo.invoiceAmount])).rows[0];
    accrual = {
      quantity: cargo.acceptedQuantity, paidPct: frac.pct ?? '0',
      shares: await Promise.all(m.shares.filter((s) => mine(s.organization_id)).map(async (s) => ({ organization: s.organization, amount: await shareAmount(q, cargo.acceptedQuantity!, m.rate, s.share_pct, frac.f ?? '0') }))),
    };
  }
  const exampleQty = (await q.query<{ quantity: string }>(`SELECT quantity_t::text AS quantity FROM rfqs WHERE case_id = $1`, [caseId])).rows[0]?.quantity ?? '0';
  const totalPerUnit = m.rate;
  const mySigner = m.signers.find((s) => s.organizationId === access.organizationId);
  const signRole = access.role === 'operator' ? m.broker_organization_id === access.organizationId
    : access.organizationId === m.payer_organization_id ? access.role === 'supplier' : access.role === 'broker';
  return {
    caseId, scope, role: access.role,
    status: m.status, statusLabel: MANDATE_STATUS_LABEL[m.status] ?? m.status, statusReason: m.status_reason,
    payer: m.payer, broker: m.broker, rate: m.rate, currency: m.currency, rateUnit: m.rate_unit,
    basis: 'Accepted (delivered) quantity confirmed by the buyer', earningEvent: 'Cargo payment confirmed: the seller has received the buyer’s full payment',
    dueDays: m.due_days, termsNote: m.terms_note,
    shares: m.shares.filter((s) => mine(s.organization_id)).map((s) => ({ organization: s.organization, organizationId: s.organization_id, sharePct: s.share_pct, label: s.label })),
    example: {
      quantity: exampleQty,
      total: scope === 'all' ? (await q.query<{ a: string }>(`SELECT round($1::numeric * $2::numeric, 2)::text AS a`, [exampleQty, totalPerUnit])).rows[0].a : null,
      shares: await Promise.all(m.shares.filter((s) => mine(s.organization_id)).map(async (s) => ({ organization: s.organization, amount: await shareAmount(q, exampleQty, m.rate, s.share_pct) }))),
    },
    signers: m.signers.map((s) => ({ organization: s.organization, signed: !!s.signed, signer: s.signed?.signer ?? null, signedAt: s.signed?.signed_at ?? null, evidence: s.signed?.evidence ?? null })),
    simulatedSignature: SIMULATED_FEE_SIGNATURE,
    accrual,
    fees: m.fees.filter((f) => mine(f.payee_organization_id)).map((f) => ({
      id: f.id, kind: f.kind, kindLabel: f.kind === 'dgt_invoice' ? 'DGT fee invoice' : 'Commission statement', number: f.number,
      payee: f.payee, payer: f.payer, quantity: f.quantity_t, rate: f.rate, sharePct: f.share_pct, amount: f.amount, currency: f.currency,
      earnedOn: f.earned_on, dueOn: f.due_on, status: f.status,
      payment: f.bank_reference ? { bankReference: f.bank_reference, valueDate: f.paid_value_date, amount: f.paid_amount, recordedBy: f.paid_recorded_by, recordedAt: f.paid_recorded_at } : null,
      canConfirm: f.status === 'open' && f.payee_organization_id === access.organizationId && (access.role === 'operator' || access.role === 'broker'),
    })),
    can: {
      sign: m.status === 'awaiting_signatures' && !!mySigner && !mySigner.signed && signRole,
    },
  };
}

/** One line for the cargo dossier. The buyer learns only that a seller-paid mandate exists. */
export async function mandateLine(q: Queryable, access: CaseAccess, caseId: string): Promise<string | null> {
  const m = await loadMandate(q, caseId);
  if (!m) return null;
  const scope = brokerageScope(access, m);
  if (!scope) return `${m.broker} acts as broker on this cargo under a mandate paid by ${m.payer}. The commission terms are private to ${m.payer}, ${m.broker} and the intermediary; they do not change the cargo price or the cargo invoice.`;
  const share = scope === 'own_share' ? m.shares.find((s) => s.organization_id === access.organizationId) : null;
  return `${m.broker} acts as broker. ${m.payer} pays ${money(m.currency, m.rate)}/${m.rate_unit} on the accepted quantity, earned when the cargo payment is confirmed and due ${m.due_days} days later`
    + `${share ? `; your share is ${Number(share.share_pct)} %` : `; split ${m.shares.map((s) => `${s.organization} ${Number(s.share_pct)} %`).join(', ')}`}. Status: ${MANDATE_STATUS_LABEL[m.status] ?? m.status}.`;
}

/** Used by the contract service: the seller countersigns only after the fee agreement is fully signed. */
export async function feeAgreementBlocker(q: Queryable, caseId: string): Promise<string | null> {
  const m = await loadMandate(q, caseId);
  if (!m || m.status !== 'awaiting_signatures') return null;
  const missing = m.signers.filter((s) => !s.signed).map((s) => s.organization);
  return `The fee agreement for ${caseId} must be signed by ${missing.join(', ')} before the seller countersigns the sale contract.`;
}

async function actorLabel(actor: Actor) {
  const m = actor.memberships.find(isActiveMembership);
  return m ? `${actor.fullName} · ${m.organization_name}` : actor.fullName;
}

async function caseVersionBump(q: Queryable, caseId: string) {
  const c = (await q.query<{ version: number; status: string; closed_at: string | null }>(`SELECT version, status, closed_at FROM cases WHERE id = $1 FOR UPDATE`, [caseId])).rows[0];
  if (!c) throw notFound('Case not found.');
  return c;
}

async function personOf(q: Queryable, caseId: string, orgId: string, roles: string[]) {
  return (await q.query<{ user_id: string; full_name: string; email: string }>(
    `SELECT u.id AS user_id, u.full_name, u.email FROM case_assignments ca JOIN users u ON u.id = ca.user_id
       JOIN memberships m ON m.user_id = ca.user_id AND m.organization_id = ca.organization_id
      WHERE ca.case_id = $1 AND ca.organization_id = $2 AND ca.case_role = ANY($3) AND ca.status = 'active' AND m.status = 'active'
      ORDER BY array_position($3::text[], ca.case_role::text), u.full_name LIMIT 1`, [caseId, orgId, roles])).rows[0] ?? null;
}

/**
 * The operator records a brokerage mandate on a case (once). Body: payer_organization_id, rate, currency, due_days,
 * shares: [{organization_id, share_pct, label}] adding up to 100, one of them DGT.
 */
export async function createMandate(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  if (!isOperator(a, 'case.view_all')) throw forbidden('Only a DGT operator may record a brokerage mandate.');
  const b = (body ?? {}) as Record<string, any>;
  const payer = str(b.payer_organization_id), rate = decimal(b.rate), currency = (str(b.currency) || 'USD').toUpperCase(), dueDays = str(b.due_days || '15');
  const shares: { organization_id: string; share_pct: string; label: string }[] = Array.isArray(b.shares)
    ? b.shares.map((s: any) => ({ organization_id: str(s?.organization_id), share_pct: decimal(s?.share_pct), label: str(s?.label) || 'Payee' })) : [];
  const fields: Record<string, string> = {};
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0) fields.rate = 'Enter the commission per tonne, for example 2.00.';
  if (!/^[A-Z]{3}$/.test(currency)) fields.currency = 'Enter the currency code, for example USD.';
  if (!/^\d{1,3}$/.test(dueDays) || Number(dueDays) > 180) fields.due_days = 'Enter the days between the earning event and the due date (0 to 180).';
  if (!shares.length || shares.some((s) => !/^\d{1,3}(\.\d{1,2})?$/.test(s.share_pct) || Number(s.share_pct) <= 0)) fields.shares = 'Give each payee a share above 0 %.';
  else if (Math.round(shares.reduce((t, s) => t + Number(s.share_pct) * 100, 0)) !== 10000) fields.shares = 'The shares must add up to 100 %.';
  if (Object.keys(fields).length) throw validation(fields);
  const dgt = a.memberships.find((m) => m.is_operator_org && isActiveMembership(m))!.organization_id;
  return db.tx(async (q) => {
    const c = await caseVersionBump(q, caseId);
    if (c.closed_at || c.status === 'Closed') throw conflict('This case is closed.');
    if ((await q.query(`SELECT 1 FROM brokerage_mandates WHERE case_id = $1`, [caseId])).rows.length) throw conflict('This case already has a brokerage mandate.');
    const orgs = new Set((await q.query<{ id: string }>(`SELECT id FROM organizations WHERE status = 'approved' AND id = ANY($1)`, [[payer, ...shares.map((s) => s.organization_id)]])).rows.map((r) => r.id));
    if (!orgs.has(payer)) throw validation({ payer_organization_id: 'Choose an approved company as payer.' });
    if (shares.some((s) => !orgs.has(s.organization_id))) throw validation({ shares: 'Every payee must be an approved company.' });
    if (!shares.some((s) => s.organization_id === dgt)) throw validation({ shares: 'DGT must hold a share when it acts as broker.' });
    if (shares.some((s) => s.organization_id === payer)) throw validation({ shares: 'The payer cannot also be a payee.' });
    const id = newId('mdt');
    await q.query(`INSERT INTO brokerage_mandates (id, case_id, payer_organization_id, broker_organization_id, rate, currency, due_days, terms_note, created_by)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, caseId, payer, dgt, rate, currency, Number(dueDays), str(b.terms_note) || null, a.userId]);
    for (const s of shares) {
      await q.query(`INSERT INTO brokerage_shares (id, mandate_id, organization_id, share_pct, label) VALUES ($1, $2, $3, $4, $5)`, [newId('shr'), id, s.organization_id, s.share_pct, s.label]);
    }
    const version = c.version + 1;
    await q.query(`UPDATE cases SET version = $2, updated_at = now() WHERE id = $1`, [caseId, version]);
    await audit(q, { actor: a, actorLabel: await actorLabel(a), entityType: 'brokerage_mandate', entityId: id, action: 'mandate_recorded', newStatus: 'awaiting_signatures',
      caseId, caseVersion: version, details: { message: `${a.fullName.split(' ')[0]} recorded DGT's brokerage mandate (${money(currency, rate)}/t, paid by the seller).`, brokerage: true } });
    return { mandateId: id, status: 'awaiting_signatures', caseVersion: version };
  });
}

/** The payer's signatory, DGT's operator and each payee's broker sign the fee agreement once per company (simulated). */
export async function signFeeAgreement(db: Db, actor: Actor | null, caseId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const typed = str(b.typed_name);
  try {
    return await db.tx(async (q) => {
      const c = await caseVersionBump(q, caseId);
      const m = await loadMandate(q, caseId);
      if (!m) throw notFound('This case has no brokerage mandate.');
      const access = await getCaseAccess(q, a, caseId);
      const scope = brokerageScope(access, m);
      if (!scope || !access) throw forbidden('You do not have access to this brokerage record.');
      const allowed = access.role === 'operator' ? access.organizationId === m.broker_organization_id
        : access.organizationId === m.payer_organization_id ? access.role === 'supplier' : access.role === 'broker';
      if (!allowed) throw forbidden('Only the named signatory of each party signs the fee agreement.');
      const fields: Record<string, string> = {};
      if (typed.toLowerCase() !== a.fullName.toLowerCase()) fields.typed_name = `Type your full name exactly: ${a.fullName}.`;
      if (!confirmedBox(b.confirm)) fields.confirm = 'Tick the box to confirm you sign the fee agreement for your company.';
      if (Object.keys(fields).length) throw validation(fields);
      if (c.closed_at || c.status === 'Closed') throw conflict('This case is closed.');
      if (m.status !== 'awaiting_signatures') throw conflict('The fee agreement is already fully signed.');
      if (m.signatures.some((s) => s.organization_id === access.organizationId)) throw conflict('Your company has already signed the fee agreement.');
      const org = a.memberships.find((x) => x.organization_id === access.organizationId)!.organization_name;
      const evidence = `${SIMULATED_FEE_SIGNATURE}. ${a.fullName} typed their name and confirmed the fee agreement of ${caseId} for ${org}.`;
      await q.query(`INSERT INTO fee_agreement_signatures (id, mandate_id, organization_id, signer_user_id, typed_name, evidence) VALUES ($1, $2, $3, $4, $5, $6)`,
        [newId('fsg'), m.id, access.organizationId, a.userId, typed, evidence]);
      const signedCount = m.signatures.length + 1;
      const complete = signedCount === m.signers.length;
      if (complete) await q.query(`UPDATE brokerage_mandates SET status = 'active' WHERE id = $1`, [m.id]);
      const version = c.version + 1;
      await q.query(`UPDATE cases SET version = $2, updated_at = now() WHERE id = $1`, [caseId, version]);
      await audit(q, { actor: a, actorLabel: await actorLabel(a), entityType: 'brokerage_mandate', entityId: m.id, action: 'fee_agreement_signed',
        priorStatus: m.status, newStatus: complete ? 'active' : m.status, caseId, caseVersion: version,
        details: { message: `${a.fullName.split(' ')[0]} signed the fee agreement for ${org}${complete ? '. All parties have signed; the mandate is active' : ''}.`, brokerage: true, organization_id: access.organizationId } });
      if (complete) {
        for (const s of m.signers) {
          const p = s.organizationId === m.broker_organization_id ? null : await personOf(q, caseId, s.organizationId, ['supplier', 'broker']);
          if (!p) continue;
          await outbox(q, { type: 'brokerage.agreement_signed', caseId, entityType: 'brokerage_mandate', entityId: m.id, entityVersion: version,
            recipientName: p.full_name, recipientEmail: p.email, subject: `${caseId}: fee agreement signed by all parties`,
            body: `Dear ${p.full_name},${sign(`The fee agreement for ${caseId} is now signed by ${m.signers.map((x) => x.organization).join(', ')} (simulated signatures). The commission is earned only when the cargo payment is confirmed.`)}`,
            linkPath: `/cases/${caseId}/brokerage` });
        }
      }
      return { mandateStatus: complete ? 'active' : 'awaiting_signatures', signed: signedCount, of: m.signers.length, caseVersion: version, simulated: true };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict('Your company has already signed the fee agreement.');
    throw e;
  }
}

/**
 * Called inside the cargo receipt transaction when the cargo payment is confirmed (the earning event).
 * Creates one fee record per payee: DGT's fee invoice to the payer, and a commission statement for every other payee.
 * Earned on the value date of the receipt that cleared the balance; due `due_days` later. Runs once (unique per payee).
 */
export async function onCargoPaymentConfirmed(q: Queryable, actor: Actor, caseId: string, valueDate: string, caseVersion: number) {
  const m = await loadMandate(q, caseId);
  if (!m || m.fees.length) return null;
  const cargo = await cargoFigures(q, caseId);
  if (m.status !== 'active' || cargo.sellerOrgId !== m.payer_organization_id || !cargo.acceptedQuantity) {
    const why = m.status === 'awaiting_signatures' ? 'the fee agreement was not signed by every party before the earning event'
      : cargo.sellerOrgId !== m.payer_organization_id ? 'the selected seller is not the payer named in the mandate' : 'no accepted quantity';
    await q.query(`UPDATE brokerage_mandates SET status = 'not_earned', status_reason = $2 WHERE id = $1`, [m.id, `No commission: ${why}.`]);
    await audit(q, { actor, entityType: 'brokerage_mandate', entityId: m.id, action: 'commission_not_earned', priorStatus: m.status, newStatus: 'not_earned',
      caseId, caseVersion, details: { message: `No commission is due: ${why}.`, brokerage: true } });
    return null;
  }
  const due = (await q.query<{ d: string }>(`SELECT ($1::date + $2::integer)::text AS d`, [valueDate, m.due_days])).rows[0].d;
  const created: string[] = [];
  for (const s of m.shares) {
    const amount = await shareAmount(q, cargo.acceptedQuantity, m.rate, s.share_pct);
    const isDgt = s.organization_id === m.broker_organization_id;
    const number = isDgt ? `DGT-FEE-${caseId}` : `COMM-${caseId}-${s.organization.replace(/[^A-Za-z0-9]+/g, '').toUpperCase().slice(0, 20)}`;
    const id = newId('fee');
    await q.query(`INSERT INTO fee_invoices (id, mandate_id, case_id, kind, number, payee_organization_id, payer_organization_id, quantity_t, rate, share_pct, amount, currency, earned_on, due_on)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [id, m.id, caseId, isDgt ? 'dgt_invoice' : 'commission_statement', number, s.organization_id, m.payer_organization_id, cargo.acceptedQuantity, m.rate, s.share_pct, amount, m.currency, valueDate, due]);
    created.push(`${number} ${money(m.currency, amount)}`);
  }
  await q.query(`UPDATE brokerage_mandates SET status = 'earned' WHERE id = $1`, [m.id]);
  await audit(q, { actor, entityType: 'brokerage_mandate', entityId: m.id, action: 'commission_earned', priorStatus: 'active', newStatus: 'earned', caseId, caseVersion,
    details: { message: `Commission earned on ${valueDate} (cargo payment confirmed): ${created.join('; ')}. Due ${due}.`, brokerage: true } });
  const payer = await personOf(q, caseId, m.payer_organization_id, ['seller_finance', 'supplier']);
  if (payer) {
    await outbox(q, { type: 'brokerage.commission_earned', caseId, entityType: 'brokerage_mandate', entityId: m.id, entityVersion: caseVersion,
      recipientName: payer.full_name, recipientEmail: payer.email, subject: `${caseId}: broker commission due ${due}`,
      body: `Dear ${payer.full_name},${sign(`The cargo payment on ${caseId} is confirmed, so the broker commission under the fee agreement is earned: ${created.join('; ')}. Payment is due on ${due}. No money moves through DGT's platform; please pay by bank transfer and keep the reference.`)}`,
      linkPath: `/cases/${caseId}/brokerage` });
  }
  return created;
}

/** The payee records that its fee was paid in full (DGT's operator for DGT's invoice; the intermediary for its statement). */
export async function confirmFeePayment(db: Db, actor: Actor | null, caseId: string, feeId: string, body: unknown) {
  const a = requireActor(actor);
  const b = (body ?? {}) as Record<string, unknown>;
  const bankRef = str(b.bank_reference), valueDate = str(b.value_date), amount = decimal(b.amount);
  try {
    return await db.tx(async (q) => {
      const c = await caseVersionBump(q, caseId);
      const m = await loadMandate(q, caseId);
      if (!m) throw notFound('This case has no brokerage mandate.');
      const access = await getCaseAccess(q, a, caseId);
      if (!brokerageScope(access, m) || !access) throw forbidden('You do not have access to this brokerage record.');
      const f = m.fees.find((x) => x.id === feeId);
      if (!f) throw notFound('Fee record not found.');
      if (f.payee_organization_id !== access.organizationId || !(access.role === 'operator' || access.role === 'broker')) {
        throw forbidden('Only the company that receives this fee confirms its payment.');
      }
      const fields: Record<string, string> = {};
      if (!/^[A-Za-z0-9][A-Za-z0-9\-\/ .]{2,59}$/.test(bankRef)) fields.bank_reference = 'Enter the bank reference (3 to 60 letters, digits, - or /).';
      if (!isDate(valueDate)) fields.value_date = 'Enter the value date (YYYY-MM-DD).';
      if (!/^\d{1,16}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) fields.amount = 'Enter the amount received.';
      else if (Number(amount).toFixed(2) !== Number(f.amount).toFixed(2)) fields.amount = `The fee is ${money(f.currency, f.amount)}. Record the full payment; a part payment stays open with the payer.`;
      if (Object.keys(fields).length) throw validation(fields);
      if (f.status === 'paid') throw conflict(`${f.number} is already paid.`);
      await q.query(`INSERT INTO fee_receipts (id, fee_invoice_id, payee_organization_id, bank_reference, value_date, amount, currency, recorded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newId('frc'), f.id, access.organizationId, bankRef, valueDate, amount, f.currency, a.userId]);
      await q.query(`UPDATE fee_invoices SET status = 'paid' WHERE id = $1`, [f.id]);
      const allPaid = m.fees.every((x) => x.id === f.id || x.status === 'paid');
      if (allPaid) await q.query(`UPDATE brokerage_mandates SET status = 'settled' WHERE id = $1`, [m.id]);
      const version = c.version + 1;
      await q.query(`UPDATE cases SET version = $2, updated_at = now() WHERE id = $1`, [caseId, version]);
      const late = valueDate > f.due_on;
      await audit(q, { actor: a, actorLabel: await actorLabel(a), entityType: 'fee_invoice', entityId: f.id, action: 'fee_paid', priorStatus: 'open', newStatus: 'paid', caseId, caseVersion: version,
        details: { message: `${a.fullName.split(' ')[0]} confirmed ${f.number} paid (${money(f.currency, amount)}, reference ${bankRef}${late ? `, ${valueDate}, after the due date ${f.due_on}` : ''}).`, brokerage: true, organization_id: access.organizationId } });
      return { feeId: f.id, status: 'paid', mandateStatus: allPaid ? 'settled' : m.status, late, caseVersion: version };
    });
  } catch (e: any) {
    if (e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message))) throw conflict(`Bank reference ${bankRef} is already recorded, or this fee is already paid. It counts only once.`);
    throw e;
  }
}

/** Read access for the API: 404 without a mandate, 403 for anyone outside the mandate. */
export async function getBrokerage(q: Queryable, actor: Actor | null, caseId: string) {
  const a = requireActor(actor);
  const m = await loadMandate(q, caseId);
  if (!m) {
    if (!(await getCaseAccess(q, a, caseId))) throw forbidden('You do not have access to this case record.');
    throw notFound('This case has no brokerage mandate.');
  }
  const view = await brokerageFor(q, a, caseId);
  if (!view) throw forbidden('You do not have access to this brokerage record.');
  return view;
}

/** Brokerage history for the operator and the payer (entries with amounts of every payee). Payees see none. */
export async function brokerageHistory(q: Queryable, view: { caseId: string; scope: string }) {
  if (view.scope !== 'all') return [];
  return (await q.query(`SELECT at, actor_label, action, details FROM audit_log WHERE case_id = $1 AND entity_type IN ('brokerage_mandate', 'fee_invoice') ORDER BY id`, [view.caseId])).rows;
}
