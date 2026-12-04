// Milestone 3 screens: the cargo dossier after the award. Step line, contract and simulated signatures, delivery,
// exceptions, invoice, receipts and balance, closure checks. Plain HTML forms, no JavaScript.
import type { Actor } from '../authz.js';
import { fmtDate, fmtDateTime, fmtNumber, html, raw, type Raw } from './html.js';
import type { CaseExtras } from './rfq.js';

type Errors = Record<string, string> | undefined;
const err = (errors: Errors, key: string) => (errors?.[key] ? html`<span class="error" id="${key}-error">${errors[key]}</span>` : '');
const inv = (errors: Errors, key: string) => (errors?.[key] ? raw(`aria-invalid="true" aria-describedby="${key}-error"`) : '');
const csrf = (actor: Actor) => html`<input type="hidden" name="_csrf" value="${actor.csrfToken}">`;
const ver = (view: any) => html`<input type="hidden" name="expected_version" value="${view.version}">`;
const qty = (v: unknown) => `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 })} t`;
const amt = (currency: string, v: unknown) => `${currency} ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const val = (x: CaseExtras, form: string, key: string, fallback: unknown = '') => (x.form === form && x.values?.[key] !== undefined ? x.values[key] : fallback);
const formError = (x: CaseExtras, form: string) => (x.form === form && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : '');
const errs = (x: CaseExtras, form: string) => (x.form === form ? x.errors : undefined);
const docLink = (caseId: string, id: string | null, label: string) => (id ? html`<a href="/cases/${caseId}/documents/${id}">${label}</a>` : '');

/** The nine workflow steps with done, current and to-do states. */
function stepLine(d: any) {
  return html`<ol class="workflow" aria-label="Workflow steps">
    ${d.steps.map((s: any) => html`<li class="${s.state}${s.blocked ? ' blocked' : ''}" ${s.state === 'current' ? raw('aria-current="step"') : ''}>
      <span class="n">${s.step}</span><span class="t">${s.status}</span>${s.blocked ? html`<span class="b">${s.blocked}</span>` : ''}</li>`)}
  </ol>`;
}

function contractSection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier, c = d.contract;
  if (!c) return html`<section class="card section" id="contract"><h2>Contract</h2><p class="muted">The contract is being drafted from the selected revision.</p></section>`;
  const v = c.current;
  const sig = (side: string) => c.signatures.find((s: any) => s.side === side);
  const sigRow = (side: string, label: string) => {
    const s = sig(side);
    return html`<tr><th scope="row">${label}</th><td>${s
      ? html`<strong>${s.signer}</strong> · ${s.organization}<br><span class="small">Typed name “${s.typedName}” · contract v${s.version} · ${fmtDateTime(s.signedAt)}</span><br><span class="sim">Simulated signature, not legally binding</span>`
      : html`<span class="muted">Not signed yet</span>`}</td></tr>`;
  };
  const canSign = d.can.signBuyer || d.can.signSeller;
  const e = errs(x, 'sign');
  return html`<section class="card section" id="contract" aria-labelledby="contract-title">
    <p class="eyebrow">Contract · ${c.state}</p>
    <h2 id="contract-title">Cargo contract v${v.version}</h2>
    <dl class="kv">
      <dt>Based on</dt><dd>${d.chosenRevision.company} offer ${d.chosenRevision.label} (selected ${fmtDate(d.chosenRevision.selectedAt)})</dd>
      <dt>Product</dt><dd>${v.product}</dd>
      <dt>Specification</dt><dd>${v.specification}${v.specDocumentId ? html` · ${docLink(view.id, v.specDocumentId, 'Specification sheet (PDF)')}` : ''}</dd>
      <dt>Quantity</dt><dd>${qty(v.quantity)}</dd>
      <dt>Delivery</dt><dd>${v.deliveryBasis} · ${v.destination} · ${fmtDate(v.windowFrom)} to ${fmtDate(v.windowTo)}</dd>
      <dt>Price</dt><dd>${amt(v.currency, v.price)}/${v.priceUnit}, freight ${v.freight}</dd>
      <dt>Contract value</dt><dd><strong>${amt(v.currency, v.total)}</strong> before taxes and adjustments</dd>
      <dt>Payment terms</dt><dd>${v.paymentTerms}</dd>
      ${v.additionalClauses ? html`<dt>Additional clauses</dt><dd>${v.additionalClauses}</dd>` : ''}
      <dt>Document</dt><dd>${docLink(view.id, v.documentId, `Contract v${v.version} (PDF)`)} <span class="sim">Fictional</span></dd>
    </dl>
    <div class="table-wrap section"><table><caption class="eyebrow" style="text-align:left;padding:10px 12px">Signatures${c.sameVersion ? ' · both on the same version' : ''}</caption>
      <tbody>${sigRow('buyer', 'Buyer')}${sigRow('seller', 'Seller')}</tbody></table></div>
    ${c.versions.length > 1 ? html`<details class="section"><summary>Earlier contract versions (${c.versions.length - 1})</summary><ul>
      ${c.versions.filter((cv: any) => cv.version !== v.version).map((cv: any) => html`<li>v${cv.version} · ${fmtDateTime(cv.createdAt)} · ${docLink(view.id, cv.documentId, 'PDF')}${cv.reason ? html` · replaced: ${cv.reason}` : ''}</li>`)}
    </ul></details>` : ''}
    ${canSign ? html`<form method="post" action="/cases/${view.id}/contract/signatures" class="stack section sign-form" aria-labelledby="sign-title">
      ${csrf(actor)}${ver(view)}<input type="hidden" name="contract_version" value="${v.version}">
      <h3 id="sign-title">${d.can.signBuyer ? 'Record buyer signature' : 'Record seller signature'}</h3>
      ${formError(x, 'sign')}
      <p class="note copper small">This records a <strong>simulated signature, not legally binding</strong>, against contract v${v.version}. Real electronic signatures stay off until the owner authorizes them.</p>
      <div class="field"><label for="typed_name">Type your full name to sign for your company</label>
        <input id="typed_name" name="typed_name" type="text" autocomplete="name" value="${val(x, 'sign', 'typed_name')}" ${inv(e, 'typed_name')}>${err(e, 'typed_name')}
        <span class="hint">Signing as ${actor.fullName}.</span></div>
      <label class="check"><input type="checkbox" name="confirm" value="true" ${inv(e, 'confirm')}> I confirm I sign contract v${v.version} for my company.</label>${err(e, 'confirm')}
      <div class="actions"><button class="btn gold" type="submit">${d.can.signBuyer ? 'Record buyer signature' : 'Record seller signature'}</button></div>
    </form>` : ''}
    ${d.can.replaceContract ? html`<details class="section" ${x.form === 'contract' ? raw('open') : ''}><summary>Replace the draft with a new version</summary>
      <form method="post" action="/cases/${view.id}/contract/versions" class="stack" style="margin-top:12px">${csrf(actor)}${ver(view)}
        ${formError(x, 'contract')}
        <p class="small muted">The commercial terms always come from the selected revision. Only the additional clauses can change, and only before anyone signs.</p>
        <div class="field"><label for="additional_clauses">Additional clauses</label><textarea id="additional_clauses" name="additional_clauses" ${inv(errs(x, 'contract'), 'additional_clauses')}>${val(x, 'contract', 'additional_clauses', v.additionalClauses ?? '')}</textarea>${err(errs(x, 'contract'), 'additional_clauses')}</div>
        <div class="field"><label for="contract_reason">Reason for the new version</label><input id="contract_reason" name="reason" type="text" value="${val(x, 'contract', 'reason')}" ${inv(errs(x, 'contract'), 'reason')}>${err(errs(x, 'contract'), 'reason')}</div>
        <div class="actions"><button class="btn" type="submit">Issue contract v${v.version + 1}</button></div>
      </form></details>` : ''}
  </section>`;
}

function deliverySection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier, del = d.delivery;
  const e = errs(x, 'discharge');
  return html`<section class="card section" id="delivery" aria-labelledby="delivery-title">
    <p class="eyebrow">Delivery · ${del.acceptance ? 'confirmed' : del.discharges.length ? 'awaiting the buyer' : 'awaiting discharge evidence'}</p>
    <h2 id="delivery-title">Delivery and discharge</h2>
    <div class="figures">
      <div><span class="k">Ordered</span><span class="v">${qty(del.ordered)}</span></div>
      <div><span class="k">Discharged</span><span class="v">${qty(del.discharged)}</span></div>
      <div><span class="k">Accepted</span><span class="v">${del.accepted ? qty(del.accepted) : '—'}</span></div>
    </div>
    ${del.discrepancy && !del.acceptance ? html`<div class="note copper" role="note"><strong>Discrepancy:</strong> discharged ${qty(del.discrepancy.discharged)} against ${qty(del.discrepancy.ordered)} contracted (difference ${qty(del.discrepancy.difference)}).</div>` : ''}
    ${del.discharges.length ? html`<div class="table-wrap"><table><thead><tr><th>Vessel</th><th>Location</th><th>Date</th><th>Quantity</th><th>Evidence</th></tr></thead><tbody>
      ${del.discharges.map((r: any) => html`<tr><td>${r.vessel}</td><td>${r.location}</td><td>${fmtDate(r.date)}</td><td>${qty(r.quantity)}</td><td>${docLink(view.id, r.documentId, 'Discharge evidence (PDF)')}<br><span class="small muted">by ${r.recordedBy}</span></td></tr>`)}
    </tbody></table></div>` : html`<p class="muted">No discharge evidence recorded yet.</p>`}
    ${del.acceptance ? html`<p class="section"><strong>${qty(del.acceptance.quantity)} accepted</strong> by ${del.acceptance.by} on ${fmtDateTime(del.acceptance.at)}${del.acceptance.exceptionId ? ' (quantity agreed in a resolved exception)' : ''}.</p>` : ''}
    ${d.can.recordDischarge ? html`<form method="post" action="/cases/${view.id}/discharges" enctype="multipart/form-data" class="stack section" aria-labelledby="dis-title">
      ${csrf(actor)}${ver(view)}<h3 id="dis-title">Record discharge</h3>${formError(x, 'discharge')}
      <div class="grid2">
        <div class="field"><label for="vessel">Vessel</label><input id="vessel" name="vessel" type="text" value="${val(x, 'discharge', 'vessel', 'MT Quay Spirit')}" ${inv(e, 'vessel')}>${err(e, 'vessel')}</div>
        <div class="field"><label for="location">Location</label><input id="location" name="location" type="text" value="${val(x, 'discharge', 'location', d.defaults.location)}" ${inv(e, 'location')}>${err(e, 'location')}</div>
        <div class="field"><label for="discharge_date">Discharge date</label><input id="discharge_date" name="discharge_date" type="date" value="${val(x, 'discharge', 'discharge_date', d.defaults.dischargeDate)}" ${inv(e, 'discharge_date')}>${err(e, 'discharge_date')}</div>
        <div class="field"><label for="quantity_t">Quantity discharged (metric tonnes)</label><input id="quantity_t" name="quantity_t" type="text" inputmode="decimal" value="${val(x, 'discharge', 'quantity_t', d.defaults.dischargeQuantity)}" ${inv(e, 'quantity_t')}>${err(e, 'quantity_t')}</div>
      </div>
      <div class="field"><label for="evidence_file">Discharge evidence (PDF, at most 5 MB)</label><input id="evidence_file" name="evidence_file" type="file" accept="application/pdf" ${inv(e, 'evidence_file')}>${err(e, 'evidence_file')}
        <span class="hint">For the demo: app/samples/DGT-2027-027-discharge-record-FICTIONAL.pdf</span></div>
      <div class="actions"><button class="btn gold" type="submit">Record discharge</button></div>
    </form>` : ''}
    ${d.can.acceptDelivery ? html`<form method="post" action="/cases/${view.id}/delivery/acceptance" class="stack section">${csrf(actor)}${ver(view)}
      <input type="hidden" name="quantity_t" value="${del.acceptableQuantity}">${formError(x, 'accept')}
      <div class="actions"><button class="btn gold" type="submit">Confirm ${qty(del.acceptableQuantity)} received</button>
      <span class="small muted">Against the signed contract and the discharge evidence above.</span></div></form>`
      : view.role === 'buyer' && del.acceptBlocked && !del.acceptance && view.dossier.status === 'Contract signed' ? html`<p class="note copper small section">${del.acceptBlocked}</p>` : ''}
    ${d.can.reportDiscrepancy ? html`<details class="section" ${x.form === 'discrepancy' || (!d.can.acceptDelivery && del.discrepancy) ? raw('open') : ''}><summary>Report a discrepancy</summary>
      <form method="post" action="/cases/${view.id}/delivery/discrepancy" class="stack" style="margin-top:12px">${csrf(actor)}${ver(view)}${formError(x, 'discrepancy')}
        <p class="small muted">An exception opens, assigned to the DGT operator as reviewer. Closure stays blocked until it is resolved.</p>
        <div class="field"><label for="disc_reason">What differs</label><textarea id="disc_reason" name="reason" ${inv(errs(x, 'discrepancy'), 'reason')}>${val(x, 'discrepancy', 'reason')}</textarea>${err(errs(x, 'discrepancy'), 'reason')}</div>
        <div class="actions"><button class="btn danger" type="submit">Report a discrepancy</button></div>
      </form></details>` : ''}
  </section>`;
}

function exceptionsSection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier;
  if (!d.exceptions.length) return html`<section class="card section" id="exceptions"><h2>Exceptions</h2><p class="muted">No exception on this case.</p></section>`;
  return html`<section class="card section" id="exceptions" aria-labelledby="exc-title">
    <h2 id="exc-title">Exceptions</h2>
    <ul class="exceptions">${d.exceptions.map((e: any) => {
      const fe = errs(x, `resolve:${e.id}`);
      return html`<li class="${e.status}">
        <p><span class="pill ${e.status === 'open' ? 'rejected' : 'approved'}">${e.status === 'open' ? 'Open' : 'Resolved'}</span> <strong>${e.kindLabel}</strong> · reviewer ${e.reviewer ?? 'not assigned'}</p>
        <p class="small">${e.reason}<br><span class="muted">Raised by ${e.raisedBy} · ${fmtDateTime(e.raisedAt)}</span></p>
        ${e.status === 'resolved' ? html`<p class="small"><strong>Resolved</strong> by ${e.resolvedBy} · ${fmtDateTime(e.resolvedAt)}: ${e.resolution}${e.agreedQuantity ? html` Agreed quantity ${qty(e.agreedQuantity)}.` : ''}</p>` : ''}
        ${e.status === 'open' && e.kind === 'payment_shortfall' ? html`<p class="small muted">Resolves automatically when the balance reaches zero. Closure is blocked until then.</p>` : ''}
        ${e.status === 'open' && e.kind === 'delivery' && d.can.resolveException ? html`<form method="post" action="/cases/${view.id}/exceptions/${e.id}/resolve" class="stack">${csrf(actor)}${ver(view)}
          ${formError(x, `resolve:${e.id}`)}
          <div class="grid2">
            <div class="field"><label for="agreed_${e.id}">Agreed accepted quantity (t)</label><input id="agreed_${e.id}" name="agreed_quantity_t" type="text" inputmode="decimal" value="${val(x, `resolve:${e.id}`, 'agreed_quantity_t', d.delivery.discharged)}" ${inv(fe, 'agreed_quantity_t')}>${err(fe, 'agreed_quantity_t')}</div>
            <div class="field"><label for="resolution_${e.id}">How it was resolved</label><input id="resolution_${e.id}" name="resolution" type="text" value="${val(x, `resolve:${e.id}`, 'resolution')}" ${inv(fe, 'resolution')}>${err(fe, 'resolution')}</div>
          </div>
          <div class="actions"><button class="btn" type="submit">Resolve exception</button></div></form>` : ''}
      </li>`;
    })}</ul>
  </section>`;
}

function invoiceSection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier, i = d.invoice;
  const e = errs(x, 'invoice');
  return html`<section class="card section" id="invoice" aria-labelledby="inv-title">
    <p class="eyebrow">Cargo invoice · seller to buyer</p>
    <h2 id="inv-title">Invoice</h2>
    ${i ? html`<dl class="kv">
      <dt>Number</dt><dd>${i.number} · ${docLink(view.id, i.documentId, 'Invoice (PDF)')} <span class="sim">Fictional</span></dd>
      <dt>From / to</dt><dd>${i.issuer} → ${i.payer}</dd>
      <dt>Calculation</dt><dd>${qty(i.quantity)} × ${amt(i.currency, i.unitPrice)}/t = <strong>${amt(i.currency, i.amount)}</strong> (contract v${i.contractVersion})</dd>
      <dt>Dates</dt><dd>Issued ${fmtDate(i.issueDate)} · due ${fmtDate(i.dueDate)}</dd>
      <dt>Issued by</dt><dd>${i.issuedBy} · ${fmtDateTime(i.issuedAt)}</dd>
    </dl>` : html`<p class="muted">${d.delivery.acceptance ? 'Ready to invoice.' : 'The invoice follows the confirmed delivery.'}</p>`}
    ${d.can.issueInvoice ? html`<form method="post" action="/cases/${view.id}/invoice" class="stack section" aria-labelledby="issue-title">${csrf(actor)}${ver(view)}
      <h3 id="issue-title">Issue cargo invoice</h3>${formError(x, 'invoice')}
      <p>Amount: ${qty(d.delivery.accepted)} × ${amt(d.contract.current.currency, d.contract.current.price)}/t = <strong>${amt(d.contract.current.currency, Number(d.delivery.accepted) * Number(d.contract.current.price))}</strong>, calculated by the server.</p>
      <div class="grid2">
        <div class="field"><label for="issue_date">Issue date</label><input id="issue_date" name="issue_date" type="date" value="${val(x, 'invoice', 'issue_date', d.defaults.issueDate)}" ${inv(e, 'issue_date')}>${err(e, 'issue_date')}</div>
        <div class="field"><label for="due_date">Due date</label><input id="due_date" name="due_date" type="date" value="${val(x, 'invoice', 'due_date', d.defaults.dueDate)}" ${inv(e, 'due_date')}>${err(e, 'due_date')}
          <span class="hint">Proposed: delivery date + 30 days (the payment terms).</span></div>
      </div>
      <div class="actions"><button class="btn gold" type="submit">Issue cargo invoice</button></div>
    </form>` : ''}
  </section>`;
}

function paymentSection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier;
  const e = errs(x, 'receipt');
  const outstanding = d.balance !== null && Number(d.balance) > 0;
  return html`<section class="card section" id="payment" aria-labelledby="pay-title">
    <p class="eyebrow">Manual reconciliation · no money moves through DGT</p>
    <h2 id="pay-title">Receipts and balance</h2>
    <div class="figures">
      <div><span class="k">Invoiced</span><span class="v">${d.invoice ? amt(d.invoice.currency, d.invoice.amount) : '—'}</span></div>
      <div><span class="k">Matched</span><span class="v">${d.invoice ? amt(d.currency, d.allocated) : '—'}</span></div>
      <div class="${outstanding ? 'warn' : ''}"><span class="k">Open balance</span><span class="v">${d.balance !== null ? amt(d.currency, d.balance) : '—'}</span></div>
    </div>
    ${outstanding && d.receipts.length ? html`<div class="note copper" role="note"><strong>Short payment:</strong> ${amt(d.currency, d.balance)} is still outstanding. A payment shortfall exception is open and closure is blocked.</div>` : ''}
    ${d.receipts.length ? html`<div class="table-wrap"><table><thead><tr><th>Bank reference</th><th>Value date</th><th>Payer</th><th>Amount</th><th>Evidence</th></tr></thead><tbody>
      ${d.receipts.map((r: any) => html`<tr><td>${r.bankReference}</td><td>${fmtDate(r.valueDate)}</td><td>${r.payer}</td><td>${amt(r.currency, r.amount)}<br><span class="small muted">matched to ${d.invoice?.number}</span></td><td>${docLink(view.id, r.documentId, 'Bank statement (PDF)')}</td></tr>`)}
    </tbody></table></div>` : html`<p class="muted">No receipt matched yet.</p>`}
    ${d.can.recordReceipt ? html`<form method="post" action="/cases/${view.id}/receipts" enctype="multipart/form-data" class="stack section" aria-labelledby="rcp-title">
      ${csrf(actor)}${ver(view)}<h3 id="rcp-title">Confirm matched payment</h3>${formError(x, 'receipt')}
      <p class="small muted">Record the bank receipt evidence and match it to ${d.invoice.number}. A bank reference counts only once.</p>
      <div class="grid2">
        <div class="field"><label for="bank_reference">Bank reference</label><input id="bank_reference" name="bank_reference" type="text" value="${val(x, 'receipt', 'bank_reference')}" ${inv(e, 'bank_reference')}>${err(e, 'bank_reference')}<span class="hint">As on the bank statement, for example NQ-BANK-2027-0409-001.</span></div>
        <div class="field"><label for="value_date">Value date</label><input id="value_date" name="value_date" type="date" value="${val(x, 'receipt', 'value_date')}" ${inv(e, 'value_date')}>${err(e, 'value_date')}</div>
        <div class="field"><label for="payer_name">Payer</label><input id="payer_name" name="payer_name" type="text" value="${val(x, 'receipt', 'payer_name', d.defaults.payer)}" ${inv(e, 'payer_name')}>${err(e, 'payer_name')}</div>
        <div class="field"><label for="amount">Amount received</label><input id="amount" name="amount" type="text" inputmode="decimal" value="${val(x, 'receipt', 'amount', d.defaults.receiptAmount)}" ${inv(e, 'amount')}>${err(e, 'amount')}</div>
      </div>
      <input type="hidden" name="currency" value="${d.currency}">
      <div class="field"><label for="statement_file">Bank statement (PDF, at most 5 MB)</label><input id="statement_file" name="statement_file" type="file" accept="application/pdf" ${inv(e, 'statement_file')}>${err(e, 'statement_file')}
        <span class="hint">For the demo: app/samples/DGT-2027-027-bank-statement-full-FICTIONAL.pdf</span></div>
      <div class="actions"><button class="btn gold" type="submit">Confirm matched payment</button></div>
    </form>` : ''}
  </section>`;
}

function closureSection(view: any, actor: Actor, x: CaseExtras) {
  const d = view.dossier;
  return html`<section class="card section" id="closure" aria-labelledby="close-title">
    <p class="eyebrow">Closure · operator</p>
    <h2 id="close-title">${d.closedAt ? 'Case closed' : 'Closure checks'}</h2>
    <ul class="checklist">${d.closure.map((c: any) => html`<li class="${c.ok ? 'ok' : 'fail'}"><span aria-hidden="true">${c.ok ? '✓' : '✕'}</span> <strong>${c.label}</strong> · ${c.detail}<span class="visually-hidden">${c.ok ? ' (passed)' : ' (not yet)'}</span></li>`)}</ul>
    ${d.closedAt ? html`<p class="small">Closed ${fmtDateTime(d.closedAt)}. The dossier is read only; every revision, signature and receipt is kept.</p>` : ''}
    ${formError(x, 'close')}
    ${d.can.close ? html`<form method="post" action="/cases/${view.id}/close" class="actions">${csrf(actor)}${ver(view)}
      <button class="btn gold" type="submit">Close cargo case</button></form>` : ''}
  </section>`;
}

/** The cargo dossier on the case page, for the buyer, the operator and the winning company. */
export function dossierSection(view: any, actor: Actor, x: CaseExtras = {}): Raw {
  const d = view.dossier;
  if (!d) return html``;
  return html`<section class="section dossier" aria-labelledby="dossier-title">
    <p class="eyebrow">Cargo dossier · ${view.id}</p>
    <h2 id="dossier-title">From selected offer to closed case</h2>
    ${stepLine(d)}
    <div class="card"><dl class="kv">
      <dt>Parties</dt><dd>${view.parties.map((p: any) => html`${p.role} · ${p.name} · ${p.organization}<br>`)}</dd>
      <dt>Mandate</dt><dd>${d.mandate}${d.hasMandate && view.permissions?.includes("contract.view") && view.role !== "buyer" ? html` · <a href="/cases/${view.id}/brokerage">brokerage record</a>` : ""}</dd>
      <dt>Chosen revision</dt><dd>${d.chosenRevision.company} ${d.chosenRevision.label} · <a href="/cases/${view.id}/offers/${d.chosenRevision.offerId}">offer and revisions</a></dd>
    </dl></div>
    ${contractSection(view, actor, x)}
    ${deliverySection(view, actor, x)}
    ${exceptionsSection(view, actor, x)}
    ${invoiceSection(view, actor, x)}
    ${paymentSection(view, actor, x)}
    ${closureSection(view, actor, x)}
    <p class="small muted">Signatures are simulated and not legally binding. Receipts are recorded evidence only: no payment runs through DGT. All amounts are fictional.</p>
  </section>`;
}

export { fmtNumber };
