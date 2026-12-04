// Milestone 5 (pilot): the brokerage page (mandate terms, fee agreement signatures, fee invoices and payments)
// and the brokerage card on the case page. Plain HTML forms, no JavaScript. Uses the existing card classes.
import type { Actor } from '../authz.js';
import { fmtDate, fmtDateTime, fmtNumber, html, raw, type Raw } from './html.js';

type Errors = Record<string, string> | undefined;
export interface BrokerageExtras { errors?: Errors; values?: Record<string, any>; message?: string; form?: string }

const err = (errors: Errors, key: string) => (errors?.[key] ? html`<span class="error" id="${key}-error">${errors[key]}</span>` : '');
const inv = (errors: Errors, key: string) => (errors?.[key] ? raw(`aria-invalid="true" aria-describedby="${key}-error"`) : '');
const csrf = (actor: Actor) => html`<input type="hidden" name="_csrf" value="${actor.csrfToken}">`;
const amt = (currency: string, v: unknown) => `${currency} ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const val = (x: BrokerageExtras, form: string, key: string, fallback: unknown = '') => (x.form === form && x.values?.[key] !== undefined ? x.values[key] : fallback);
const formError = (x: BrokerageExtras, form: string) => (x.form === form && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : '');
const errs = (x: BrokerageExtras, form: string) => (x.form === form ? x.errors : undefined);
const statusPill = (s: string, label: string) => html`<span class="pill ${s === 'settled' || s === 'paid' || s === 'active' ? 'approved' : s === 'not_earned' ? 'rejected' : 'pending'}">${label}</span>`;

/** Short card on the case page with a link to the brokerage page. */
export function brokerageCard(caseId: string, b: any): Raw {
  if (!b) return html``;
  const signed = b.signers.filter((s: any) => s.signed).length;
  return html`<section class="card section" id="brokerage" aria-labelledby="brokerage-card-title">
    <p class="eyebrow">Brokerage mandate · ${b.broker} as broker</p>
    <h2 id="brokerage-card-title">Broker commission</h2>
    <p>${statusPill(b.status, b.statusLabel)} ${b.payer} pays ${amt(b.currency, b.rate)}/${b.rateUnit} on the accepted quantity${b.scope === 'own_share' && b.shares[0] ? html`; your share is ${Number(b.shares[0].sharePct)} %` : ''}.
      Fee agreement: ${signed} of ${b.signers.length} signatures.</p>
    ${b.can.sign ? html`<p class="note copper">Your company still has to sign the fee agreement.</p>` : ''}
    <a class="btn copper" href="/cases/${caseId}/brokerage">Open the brokerage record</a>
  </section>`;
}

function termsCard(b: any): Raw {
  return html`<div class="card"><h3>Mandate terms <span class="sim">Working assumption</span></h3><dl class="kv">
    <dt>Broker</dt><dd>${b.broker}</dd>
    <dt>Who pays</dt><dd>${b.payer} (seller), from the cargo proceeds</dd>
    <dt>Rate</dt><dd>${amt(b.currency, b.rate)} per ${b.rateUnit === 't' ? 'metric tonne' : b.rateUnit}</dd>
    <dt>Calculation basis</dt><dd>${b.basis}</dd>
    <dt>Earning event</dt><dd>${b.earningEvent}</dd>
    <dt>Due</dt><dd>${b.dueDays} days after the earning event</dd>
    <dt>Part payment</dt><dd>Earned pro rata on the cargo amount received; the rest when the balance arrives</dd>
    <dt>Split</dt><dd>${b.shares.map((s: any) => html`${s.organization} · ${Number(s.sharePct)} % (${s.label})<br>`)}</dd>
    <dt>Example</dt><dd>On ${fmtNumber(b.example.quantity)} t: ${b.example.total ? html`total ${amt(b.currency, b.example.total)}; ` : ''}${b.example.shares.map((s: any, i: number) => html`${i ? ', ' : ''}${s.organization} ${amt(b.currency, s.amount)}`)}</dd>
    ${b.termsNote ? html`<dt>Note</dt><dd>${b.termsNote}</dd>` : ''}
  </dl>
  <p class="small muted">The commission is a separate record. It does not change the cargo price, the cargo invoice or the buyer’s payment.</p></div>`;
}

function agreementCard(actor: Actor, caseId: string, b: any, x: BrokerageExtras): Raw {
  const e = errs(x, 'fee-sign');
  return html`<div class="card" id="agreement"><h3>Fee agreement</h3>
    <p class="small">Signed once by each company: the payer, DGT and each payee. The seller countersigns the sale contract only after every party has signed.</p>
    <div class="table-wrap"><table><thead><tr><th scope="col">Company</th><th scope="col">Signature</th></tr></thead><tbody>
      ${b.signers.map((s: any) => html`<tr><th scope="row">${s.organization}</th><td>${s.signed
        ? html`<strong>${s.signer}</strong> · ${fmtDateTime(s.signedAt)}<br><span class="sim">${b.simulatedSignature}</span>`
        : html`<span class="muted">Not signed yet</span>`}</td></tr>`)}
    </tbody></table></div>
    ${b.can.sign ? html`${formError(x, 'fee-sign')}<form method="post" action="/cases/${caseId}/brokerage/signatures" class="stack section sign-form">${csrf(actor)}
      <p class="note copper small">This records a <strong>simulated signature, not legally binding</strong>. Real electronic signatures stay off until the owner authorizes them.</p>
      <div class="field"><label for="fee_typed_name">Type your full name to sign for your company</label>
        <input id="fee_typed_name" name="typed_name" type="text" autocomplete="name" value="${val(x, 'fee-sign', 'typed_name')}" ${inv(e, 'typed_name')}>${err(e, 'typed_name')}
        <span class="hint">Signing as ${actor.fullName}.</span></div>
      <label class="check"><input type="checkbox" name="confirm" value="yes" ${inv(e, 'confirm')}> I confirm this signature for my company.</label>${err(e, 'confirm')}
      <div class="actions"><button class="btn gold" type="submit">Record fee agreement signature</button></div></form>` : ''}
  </div>`;
}

function feesCard(actor: Actor, caseId: string, b: any, x: BrokerageExtras): Raw {
  return html`<div class="card" id="fees"><h3>Commission and fee payments</h3>
    ${b.statusReason ? html`<p class="note copper">${b.statusReason}</p>` : ''}
    ${b.accrual ? html`<p class="note">Cargo invoice ${b.accrual.paidPct} % paid. Commission accruing (not yet due): ${b.accrual.shares.map((s: any, i: number) => html`${i ? ', ' : ''}${s.organization} ${amt(b.currency, s.amount)}`)}.</p>` : ''}
    ${!b.fees.length && !b.accrual && !b.statusReason ? html`<p class="muted">Nothing is earned yet. The commission is earned when the cargo payment is confirmed.</p>` : ''}
    ${b.fees.map((f: any) => {
      const form = `fee:${f.id}`;
      const e = errs(x, form);
      return html`<article class="card" id="fee-${f.id}">
        <p class="eyebrow">${f.kindLabel} · ${f.number}</p>
        <h4>${f.payee} · ${amt(f.currency, f.amount)} ${statusPill(f.status, f.status === 'paid' ? 'Paid' : 'Open')}</h4>
        <p class="small">${f.payer} pays ${fmtNumber(f.quantity)} t × ${amt(f.currency, f.rate)}/t × ${Number(f.sharePct)} %. Earned ${fmtDate(f.earnedOn)} · due ${fmtDate(f.dueOn)}.</p>
        ${f.payment ? html`<p class="small">Paid: reference ${f.payment.bankReference} · value date ${fmtDate(f.payment.valueDate)} · ${amt(f.currency, f.payment.amount)} · recorded by ${f.payment.recordedBy}</p>` : ''}
        ${f.canConfirm ? html`${formError(x, form)}<form method="post" action="/cases/${caseId}/brokerage/fees/${f.id}/payment" class="stack">${csrf(actor)}
          <div class="field"><label for="bank_reference_${f.id}">Bank reference</label><input id="bank_reference_${f.id}" name="bank_reference" type="text" value="${val(x, form, 'bank_reference')}" ${inv(e, 'bank_reference')}>${err(e, 'bank_reference')}</div>
          <div class="field"><label for="value_date_${f.id}">Value date</label><input id="value_date_${f.id}" name="value_date" type="date" value="${val(x, form, 'value_date', f.dueOn)}" ${inv(e, 'value_date')}>${err(e, 'value_date')}</div>
          <div class="field"><label for="amount_${f.id}">Amount received (${f.currency})</label><input id="amount_${f.id}" name="amount" type="text" inputmode="decimal" value="${val(x, form, 'amount', f.amount)}" ${inv(e, 'amount')}>${err(e, 'amount')}
            <span class="hint">Record the full payment. No money moves through DGT.</span></div>
          <div class="actions"><button class="btn gold" type="submit">Confirm fee received</button></div></form>` : ''}
      </article>`;
    })}
  </div>`;
}

export function brokeragePage(actor: Actor, b: any, history: any[], x: BrokerageExtras = {}): Raw {
  return html`<p class="crumb"><a href="/desk">Trade desk</a> / <a href="/cases/${b.caseId}">${b.caseId}</a> / Brokerage</p>
  <section class="casehead" aria-labelledby="brokerage-title">
    <div class="ch-top">
      <div><div class="over">Case ${b.caseId} · brokerage mandate <span class="sim">Pilot · terms are working assumptions</span></div>
        <h1 id="brokerage-title">${b.broker} as broker</h1>
        <div class="ch-role">${b.scope === 'own_share' ? 'You see your own share only.' : 'You see the whole mandate.'}</div></div>
      <div role="status" class="status-badge" aria-label="Mandate status">${b.statusLabel}</div>
    </div>
  </section>
  <div class="cols section">
    <div class="col">${termsCard(b)}</div>
    <div class="col">${agreementCard(actor, b.caseId, b, x)}</div>
  </div>
  <section class="section">${feesCard(actor, b.caseId, b, x)}</section>
  ${history.length ? html`<div class="card section"><h3>Brokerage history</h3><ol class="timeline">
    ${history.map((h: any) => html`<li><time>${fmtDateTime(h.at)} · ${h.actor_label}</time>${h.details?.message ?? h.action}</li>`)}
  </ol></div>` : ''}
  <p class="small muted section"><span class="sim">Simulated</span> Signatures are simulated and not legally binding. No money moves through DGT; payments are recorded evidence only. Commission terms are working assumptions until the parties agree them.</p>`;
}
