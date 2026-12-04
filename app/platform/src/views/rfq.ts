// Milestone 2 screens: the RFQ, the offer comparison (buyer and operator), the supplier's own offer,
// correction requests and selection. Plain HTML forms, no JavaScript.
import { emailedChoice } from './jarvis.js';
import type { Actor } from '../authz.js';
import { fmtDate, fmtDateTime, fmtNumber, html, raw, type Raw } from './html.js';
import { offerTeardown, revisionWipe } from './motion.js';

type Errors = Record<string, string> | undefined;
const err = (errors: Errors, key: string) => (errors?.[key] ? html`<span class="error" id="${key}-error">${errors[key]}</span>` : '');
const inv = (errors: Errors, key: string) => (errors?.[key] ? raw(`aria-invalid="true" aria-describedby="${key}-error"`) : '');
const csrf = (actor: Actor) => html`<input type="hidden" name="_csrf" value="${actor.csrfToken}">`;
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const money = (r: any) => `${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'}`;

export interface CaseExtras {
  directory?: { companies: { id: string; name: string; country: string; invited: boolean; members: { userId: string; name: string; jobTitle: string | null }[] }[] } | null;
  errors?: Errors;
  values?: Record<string, any>;
  message?: string;
  /** Which form the errors belong to: 'invite', 'offer', 'correction:<offerId>', 'withdraw'. */
  form?: string;
  /** Milestone 5: the brokerage record as this user may see it (null when none or no access). */
  brokerage?: any;
  /** Milestone 4: the JARVIS panel, and emailed attachments the supplier may use for its next revision. */
  jarvis?: any;
  emailed?: any[];
  use?: string;
}

const statusClass = (s: string) => (s === 'selected' ? 'approved' : s === 'under_review' ? 'pending' : s === 'correction_requested' ? 'pending' : 'rejected');

function specCell(caseId: string, r: any) {
  return r.specificationDocumentId
    ? html`<a href="/cases/${caseId}/documents/${r.specificationDocumentId}">Specification sheet (PDF)</a>`
    : html`<strong class="missing">Missing</strong>`;
}

/** The RFQ terms, deadline and (for the buyer and operator) the invited companies. */
function rfqBox(view: any, actor: Actor, x: CaseExtras) {
  const r = view.rfq;
  const canInvite = view.permissions.includes('rfq.invite') && r.status === 'open';
  return html`<section class="card section" aria-labelledby="rfq-title" id="rfq">
    <p class="eyebrow">Private request for quotation · ${r.status === 'open' ? 'open' : 'closed: offer selected'}</p>
    <h2 id="rfq-title">Request for quotation</h2>
    <dl class="kv">
      <dt>Product</dt><dd>${r.product}</dd>
      <dt>Quantity</dt><dd>${fmtNumber(r.quantity)} metric tonnes</dd>
      <dt>Delivery</dt><dd>${r.destination} · ${fmtDate(day(r.windowFrom))} to ${fmtDate(day(r.windowTo))}</dd>
      <dt>Replies due</dt><dd>${fmtDate(day(r.replyDeadline))}</dd>
      ${r.notes ? html`<dt>Buyer's notes</dt><dd>${r.notes}</dd>` : ''}
      ${r.documentId ? html`<dt>Document</dt><dd><a href="/cases/${view.id}/documents/${r.documentId}">Request for quotation</a> <span class="sim">Fictional</span></dd>` : ''}
      ${r.invitations.length ? html`<dt>Invited to quote</dt><dd>${r.invitations.map((i: any) => html`${i.organization} (${i.person})<br>`)}</dd>` : ''}
    </dl>
    ${view.role === 'supplier' || view.role === 'seller_finance' ? html`<p class="small muted" style="margin-top:10px">Only the buyer sees your offer. You never see other companies' offers, and they never see yours.</p>` : ''}
    ${canInvite ? inviteForm(view, actor, x) : ''}
  </section>`;
}

function inviteForm(view: any, actor: Actor, x: CaseExtras) {
  const e = x.form === 'invite' ? x.errors : undefined;
  const choices = (x.directory?.companies ?? []).filter((c) => !c.invited);
  return html`<form method="post" action="/cases/${view.id}/rfq/invitations" class="stack section" id="invite" aria-labelledby="invite-title">
    ${csrf(actor)}<input type="hidden" name="expected_version" value="${view.version}">
    <h3 id="invite-title">Invite a supplier to quote</h3>
    ${x.form === 'invite' && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : ''}
    ${choices.length ? html`<div class="field"><label for="invitee">Company and the person who should quote</label>
      <select id="invitee" name="invitee" required ${inv(e, 'user_id')}>
        ${choices.map((c) => html`<optgroup label="${c.name} · ${c.country}">${c.members.map((m) => html`<option value="${c.id}|${m.userId}">${m.name}${m.jobTitle ? ` · ${m.jobTitle}` : ''} · ${c.name}</option>`)}</optgroup>`)}
      </select>${err(e, 'user_id')}${err(e, 'organization_id')}
      <span class="hint">Only approved partner companies are listed. The invited company sees this request and only its own offer.</span></div>
      <div class="actions"><button class="btn" type="submit">Invite to quote</button></div>`
      : html`<p class="muted">Every approved partner company is already invited.</p>`}
  </form>`;
}

/** Side-by-side comparison of each offer's current revision, for the buyer and the operator. */
function comparison(view: any, actor: Actor, x: CaseExtras) {
  const offers = view.offers as any[];
  if (!offers.length) return html`<section class="section" id="offers"><h2>Offers</h2><p class="muted">No offer yet. Invited companies reply by ${fmtDate(day(view.rfq.replyDeadline))}.</p></section>`;
  const cur = (o: any) => o.revisions[o.revisions.length - 1];
  const row = (label: string, cell: (o: any, r: any) => unknown) =>
    html`<tr><th scope="row">${label}</th>${offers.map((o) => html`<td>${cell(o, cur(o))}</td>`)}</tr>`;
  const isBuyer = view.permissions.includes('offer.select');
  return html`<section class="section" id="offers" aria-labelledby="offers-title">
    <h2 id="offers-title">Compare offers</h2>
    <p class="muted">Each column is a company's current revision. Earlier revisions are kept unchanged below. Prices are fictional.</p>
    <div class="table-wrap"><table class="compare">
      <thead><tr><th scope="col">Term</th>${offers.map((o) => html`<th scope="col">${o.company}<br><span class="pill ${statusClass(o.status)}">${o.statusLabel}</span></th>`)}</tr></thead>
      <tbody>
        ${row('Revision', (_o, r) => html`${r.label} · ${fmtDateTime(r.submittedAt)}`)}
        ${row('Price', (_o, r) => html`<strong>${money(r)}</strong>`)}
        ${row('Cargo value', (_o, r) => `${r.currency} ${fmtNumber(Number(r.price) * Number(view.rfq.quantity))}`)}
        ${row('Delivery basis', (_o, r) => r.deliveryBasis)}
        ${row('Freight', (_o, r) => (r.freight === 'included' ? 'Included' : 'Excluded'))}
        ${row('Valid until', (_o, r) => html`${fmtDate(r.validUntil)}${r.expired ? html` <strong class="missing">expired</strong>` : ''}`)}
        ${row('Payment terms', (_o, r) => r.paymentTerms)}
        ${row('Specification', (_o, r) => r.specification)}
        ${row('Specification sheet', (_o, r) => specCell(view.id, r))}
        ${row('Can be selected', (_o, r) => (r.selectable ? html`<span class="pill approved">Yes</span>` : html`No: ${r.blockedReason}`))}
      </tbody>
    </table></div>
    ${offers.map((o) => offerHistory(view, actor, o, x, isBuyer))}
  </section>`;
}

/** One company's offer with every revision, and the buyer's actions on the current one. */
export function offerHistory(view: any, actor: Actor, o: any, x: CaseExtras, isBuyer: boolean): Raw {
  const caseId = view.id;
  const current = o.revisions[o.revisions.length - 1];
  const corrForm = `correction:${o.id}`;
  const e = x.form === corrForm ? x.errors : undefined;
  return html`<article class="card section offer" aria-labelledby="offer-${o.id}">
    <p class="eyebrow">${o.company} · <span class="pill ${statusClass(o.status)}">${o.statusLabel}</span></p>
    <h3 id="offer-${o.id}"><a href="/cases/${caseId}/offers/${o.id}">${o.company} offer</a></h3>
    ${o.status === 'withdrawn' && o.statusReason ? html`<p class="small">Withdrawn: ${o.statusReason}</p>` : ''}
    ${isBuyer && current ? offerTeardown(o.company, current, view.rfq.quantity) : ''}
    ${o.revisions.length > 1 ? html`<div class="section">${revisionWipe(o.company, o.revisions[o.revisions.length - 2], current)}</div>` : ''}
    <ol class="revisions">
      ${o.revisions.map((r: any) => html`<li>
        <div class="rev-head"><strong>${r.label}</strong> · ${money(r)} · ${r.deliveryBasis} · freight ${r.freight} · valid until ${fmtDate(r.validUntil)}
          <span class="small muted">· submitted ${fmtDateTime(r.submittedAt)} by ${r.submittedBy}</span></div>
        <div class="small">Payment: ${r.paymentTerms} · Specification: ${r.specification} · Sheet: ${specCell(caseId, r)}
          ${r.offerDocumentId ? html` · <a href="/cases/${caseId}/documents/${r.offerDocumentId}">Offer document</a>` : ''}</div>
        ${r.note ? html`<div class="small">Note: ${r.note}</div>` : ''}
        ${r.correction ? html`<div class="note copper small">Returned for correction by ${r.correction.requestedBy} on ${fmtDateTime(r.correction.requestedAt)}: ${r.correction.reason}<br>${r.label} is kept unchanged.</div>` : ''}
        ${isBuyer && r.blockedReason !== undefined ? html`<div class="small">${r.selectable ? html`<span class="pill approved">Can be selected</span>` : html`Cannot be selected: <strong>${r.blockedReason}</strong>`}</div>` : ''}
      </li>`)}
    </ol>
    ${isBuyer && o.status === 'under_review' && view.rfq.status === 'open' ? html`<div class="offer-actions">
      ${current.selectable ? html`<form method="post" action="/cases/${caseId}/award">${csrf(actor)}
        <input type="hidden" name="offer_id" value="${o.id}"><input type="hidden" name="revision" value="${current.revision}"><input type="hidden" name="expected_version" value="${view.version}">
        <button class="btn" type="submit">Select this revision (${o.company} ${current.label})</button>
        <p class="small muted">Selecting locks the award to ${current.label} and closes the request. Other suppliers are told only that they were not selected.</p></form>`
      : html`<p><button class="btn" type="button" disabled aria-describedby="why-${o.id}">Select this revision</button> <span id="why-${o.id}" class="small">${current.blockedReason}</span></p>`}
      <form method="post" action="/cases/${caseId}/offers/${o.id}/correction" class="stack">${csrf(actor)}
        <input type="hidden" name="revision" value="${current.revision}"><input type="hidden" name="expected_version" value="${view.version}">
        ${x.form === corrForm && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : ''}
        <div class="field"><label for="reason-${o.id}">Reason for the correction</label>
          <textarea id="reason-${o.id}" name="reason" required minlength="10" maxlength="1000" ${inv(e, 'reason')}>${x.form === corrForm ? x.values?.reason ?? '' : current.complete ? '' : 'The agreed product specification sheet is missing. Please attach the complete sheet and resubmit with the same price and dates.'}</textarea>${err(e, 'reason')}
          <span class="hint">${current.label} is kept unchanged. ${o.company} is assigned the correction.</span></div>
        <div class="actions"><button class="btn gold" type="submit">${current.complete ? 'Request a correction' : 'Request missing specification'}</button></div>
      </form></div>` : ''}
  </article>`;
}

/** The supplier's own offer: its revisions, the correction asked for, and the form for the next revision. */
function ownOffer(view: any, actor: Actor, x: CaseExtras) {
  const o = view.offers[0];
  const canSubmit = view.permissions.includes('offer.submit');
  const open = view.rfq.status === 'open';
  const showForm = canSubmit && open && (o ? o.status === 'correction_requested' : view.rfq.invitedToQuote);
  const last = o?.revisions[o.revisions.length - 1];
  return html`<section class="section" id="your-offer" aria-labelledby="own-title">
    <h2 id="own-title">Your company's offer</h2>
    ${!o && !view.rfq.invitedToQuote ? html`<p class="muted">Your company has not been invited to quote on this request.</p>` : ''}
    ${!o && view.rfq.invitedToQuote && !canSubmit ? html`<p class="muted">No offer yet. Your company's supplier submits it.</p>` : ''}
    ${o ? html`<article class="card offer"><p class="eyebrow">Status · <span class="pill ${statusClass(o.status)}">${o.statusLabel}</span></p>
      ${o.status === 'correction_requested' ? html`<div class="note copper"><strong>The buyer asked for a correction on ${last.label}:</strong> ${last.correction?.reason}</div>` : ''}
      ${o.status === 'not_selected' ? html`<p>The buyer selected another offer. Your revisions stay here for your records.</p>` : ''}
      ${o.revisions.length > 1 ? html`<div style="margin-bottom:14px">${revisionWipe('Your offer', o.revisions[o.revisions.length - 2], last)}</div>` : ''}
      ${o.status === 'selected' ? html`<p>The buyer selected your ${view.award?.label ?? last.label}. Contract signatures follow in milestone 3.</p>` : ''}
      <ol class="revisions">${o.revisions.map((r: any) => html`<li>
        <div class="rev-head"><strong>${r.label}</strong> · ${money(r)} · ${r.deliveryBasis} · freight ${r.freight} · valid until ${fmtDate(r.validUntil)}
          <span class="small muted">· ${fmtDateTime(r.submittedAt)} by ${r.submittedBy}</span></div>
        <div class="small">Payment: ${r.paymentTerms} · Specification: ${r.specification} · Sheet: ${specCell(view.id, r)}${r.offerDocumentId ? html` · <a href="/cases/${view.id}/documents/${r.offerDocumentId}">Offer document</a>` : ''}</div>
        ${r.correction ? html`<div class="small">Returned: ${r.correction.reason}</div>` : ''}
      </li>`)}</ol>
      ${view.permissions.includes('offer.withdraw') && open && ['under_review', 'correction_requested'].includes(o.status) ? html`<details class="section"><summary>Withdraw this offer</summary>
        <form method="post" action="/cases/${view.id}/offers/${o.id}/withdraw" class="stack">${csrf(actor)}<input type="hidden" name="expected_version" value="${view.version}">
          <div class="field"><label for="wreason">Reason</label><input type="text" id="wreason" name="reason" required minlength="5" maxlength="1000" ${inv(x.form === 'withdraw' ? x.errors : undefined, 'reason')}>${err(x.form === 'withdraw' ? x.errors : undefined, 'reason')}</div>
          <div class="actions"><button class="btn danger" type="submit">Withdraw offer</button></div></form></details>` : ''}
    </article>` : ''}
    ${showForm ? offerForm(view, actor, x, o, last) : ''}
  </section>`;
}

function offerForm(view: any, actor: Actor, x: CaseExtras, o: any, last: any) {
  const e = x.form === 'offer' ? x.errors : undefined;
  const v = x.form === 'offer' && x.values ? x.values : last
    ? { price: Number(last.price).toString(), currency: last.currency, delivery_basis: last.deliveryBasis, freight: last.freight, valid_until: last.validUntil, payment_terms: last.paymentTerms, specification: last.specification }
    : { currency: 'USD', freight: 'included', delivery_basis: `Delivered ${view.rfq.destination}` };
  const next = o ? `v${o.currentRevision + 1}` : 'v1';
  const action = o ? `/cases/${view.id}/offers/${o.id}/revisions` : `/cases/${view.id}/offers`;
  const field = (name: string, label: string, input: Raw, hint = '') =>
    html`<div class="field"><label for="f-${name}">${label}</label>${input}${err(e, name)}${hint ? html`<span class="hint">${hint}</span>` : ''}</div>`;
  return html`<form method="post" action="${action}" enctype="multipart/form-data" class="card stack section" aria-labelledby="offer-form-title">
    ${csrf(actor)}<input type="hidden" name="expected_version" value="${view.version}">${o ? html`<input type="hidden" name="expected_revision" value="${o.currentRevision}">` : ''}
    <h3 id="offer-form-title">${o ? `Submit revised offer (${next})` : 'Submit your offer (v1)'}</h3>
    ${o ? html`<p class="small muted">${last.label} stays unchanged in the history. The buyer sees ${next} next to it.</p>` : ''}
    ${x.form === 'offer' && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : ''}
    <div class="grid2">
      ${field('price', 'Price per tonne', html`<input type="text" inputmode="decimal" id="f-price" name="price" required value="${v.price ?? ''}" ${inv(e, 'price')}>`, 'Fictional pilot price, for example 710')}
      ${field('currency', 'Currency', html`<select id="f-currency" name="currency">${['USD', 'EUR'].map((c) => html`<option ${v.currency === c ? raw('selected') : ''}>${c}</option>`)}</select>`)}
      ${field('delivery_basis', 'Delivery basis', html`<input type="text" id="f-delivery_basis" name="delivery_basis" required value="${v.delivery_basis ?? ''}" ${inv(e, 'delivery_basis')}>`)}
      <fieldset class="field"><legend>Freight</legend><div class="checks">
        ${['included', 'excluded'].map((f) => html`<label class="check"><input type="radio" name="freight" value="${f}" ${v.freight === f ? raw('checked') : ''} required> ${f === 'included' ? 'Included' : 'Excluded'}</label>`)}
      </div>${err(e, 'freight')}</fieldset>
      ${field('valid_until', 'Offer valid until', html`<input type="date" id="f-valid_until" name="valid_until" required value="${v.valid_until ?? ''}" ${inv(e, 'valid_until')}>`)}
      ${field('payment_terms', 'Payment terms', html`<input type="text" id="f-payment_terms" name="payment_terms" required value="${v.payment_terms ?? ''}" ${inv(e, 'payment_terms')}>`)}
    </div>
    ${field('specification', 'Product specification (summary)', html`<textarea id="f-specification" name="specification" required ${inv(e, 'specification')}>${v.specification ?? ''}</textarea>`)}
    ${field('specification_file', 'Specification sheet (PDF, up to 5 MB)', html`<input type="file" id="f-specification_file" name="specification_file" accept="application/pdf,.pdf" ${inv(e, 'specification_file')}>`,
      'Required before the buyer can select your offer. A fictional sample is in the app folder: samples/DGT-2027-027-specification-sheet-FICTIONAL.pdf')}
    ${emailedChoice(x.emailed ?? [], x.form === 'offer' ? x.values?.specification_document_id : x.use)}
    ${field('note', 'Note to the buyer (optional)', html`<input type="text" id="f-note" name="note" value="${v.note ?? ''}" maxlength="1000">`)}
    <div class="actions"><button class="btn gold" type="submit">${o ? 'Submit revised offer' : 'Submit offer'}</button></div>
  </form>`;
}

/** The milestone 2 part of the case page, below the case desk. */
export function quotingSection(view: any, actor: Actor, x: CaseExtras): Raw {
  if (!view.rfq) return html``;
  const seller = view.role === 'supplier' || view.role === 'seller_finance';
  return html`${x.form === 'award' && x.message ? html`<div class="flash bad section" role="alert">${x.message}</div>` : ''}
  ${rfqBox(view, actor, x)}
  ${view.award && !seller ? html`<div class="note section" role="status"><strong>Award locked:</strong> ${view.award.company} ${view.award.label} at ${view.award.currency} ${fmtNumber(view.award.price)}/${view.award.priceUnit},
    selected by ${view.award.selectedBy} on ${fmtDateTime(view.award.selectedAt)}.</div>` : ''}
  ${seller ? ownOffer(view, actor, x) : comparison(view, actor, x)}`;
}

/** A single offer by direct link. */
export function offerPage(actor: Actor, r: any): Raw {
  const view = { id: r.caseId, rfq: r.rfq, permissions: [], version: 0 };
  return html`<p class="eyebrow">Case ${r.caseId} · offer</p><h1>${r.offer.company} offer</h1>
  <p><a href="/cases/${r.caseId}#offers">Back to the case</a></p>
  ${offerHistory(view, actor, r.offer, {}, r.role !== 'supplier' && r.role !== 'seller_finance')}
  <p class="small muted section"><span class="sim">Fictional</span> All prices and companies are fictional.</p>`;
}

/** The buyer's form for a new private RFQ. */
export function newRfqPage(actor: Actor, companyName: string, values: Record<string, any> = {}, errors?: Errors, message?: string): Raw {
  const field = (name: string, label: string, input: Raw, hint = '') =>
    html`<div class="field"><label for="r-${name}">${label}</label>${input}${err(errors, name)}${hint ? html`<span class="hint">${hint}</span>` : ''}</div>`;
  const val = (k: string) => values[k] ?? '';
  return html`<p class="eyebrow">Marketplace · ${companyName}</p><h1>New request for quotation</h1>
  <p class="muted">A private request. Only the companies you invite see it, and each sees only its own offer. It opens a new case.</p>
  ${message ? html`<div class="flash bad" role="alert">${message}</div>` : ''}
  <form method="post" action="/rfqs" class="card stack">${csrf(actor)}
    ${field('title', 'Short title (optional)', html`<input type="text" id="r-title" name="title" maxlength="120" value="${val('title')}">`, 'For example "Antwerp spring cargo"')}
    ${field('product', 'Product and specification required', html`<textarea id="r-product" name="product" required ${inv(errors, 'product')}>${val('product') || 'Diesel, maximum sulfur 10 ppm. A complete agreed specification sheet is required.'}</textarea>`)}
    <div class="grid2">
      ${field('quantity_t', 'Quantity (metric tonnes)', html`<input type="text" inputmode="decimal" id="r-quantity_t" name="quantity_t" required value="${val('quantity_t')}" ${inv(errors, 'quantity_t')}>`)}
      ${field('destination', 'Delivery port or place', html`<input type="text" id="r-destination" name="destination" required value="${val('destination')}" ${inv(errors, 'destination')}>`)}
      ${field('window_from', 'Delivery window: first day', html`<input type="date" id="r-window_from" name="window_from" required value="${val('window_from')}" ${inv(errors, 'window_from')}>`)}
      ${field('window_to', 'Delivery window: last day', html`<input type="date" id="r-window_to" name="window_to" required value="${val('window_to')}" ${inv(errors, 'window_to')}>`)}
      ${field('reply_deadline', 'Replies due by', html`<input type="date" id="r-reply_deadline" name="reply_deadline" required value="${val('reply_deadline')}" ${inv(errors, 'reply_deadline')}>`)}
    </div>
    ${field('notes', 'Notes for suppliers (optional)', html`<textarea id="r-notes" name="notes" maxlength="2000">${val('notes')}</textarea>`)}
    <div class="actions"><button class="btn gold" type="submit">Issue private request</button> <a class="btn ghost" href="/desk">Cancel</a></div>
  </form>
  <p class="small muted section"><span class="sim">Fictional</span> Pilot build: use fictional values only.</p>`;
}
