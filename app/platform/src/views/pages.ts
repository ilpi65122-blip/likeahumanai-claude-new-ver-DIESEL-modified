import { casePanel as jarvisPanel } from './jarvis.js';
import { CASE_ROLE_LABELS, isActiveMembership, isOperator, type Actor } from '../authz.js';
import { COMMERCIAL_ROLES, type ApplicationRow } from '../services/applications.js';
import type { InvitationRow } from '../services/invitations.js';
import type { MemberRow, OrganizationRow } from '../services/organizations.js';
import { esc, fmtDate, fmtDateTime, fmtNumber, html, raw, type Raw } from './html.js';
import { pill } from './layout.js';
import { quotingSection, type CaseExtras } from './rfq.js';
import { dossierSection } from './settlement.js';
import { brokerageCard } from './brokerage.js';
import { offerTeardown, partnerGlobe, revisionWipe, routeMap } from './motion.js';
import { caseRail, initials } from './chrome.js';

type Errors = Record<string, string> | undefined;
const err = (errors: Errors, key: string) => (errors?.[key] ? html`<span class="error" id="${key}-error">${errors[key]}</span>` : '');
const inv = (errors: Errors, key: string) => (errors?.[key] ? raw(`aria-invalid="true" aria-describedby="${key}-error"`) : '');
const csrf = (actor: Actor) => html`<input type="hidden" name="_csrf" value="${actor.csrfToken}">`;

/* ---------- Public ---------- */

export function landingHero(): Raw {
  return html`<section class="hero cine" aria-labelledby="hero-title">
    <div class="cine-field" aria-hidden="true"><i class="glow g1"></i><i class="glow g2"></i><i class="glow g3"></i><i class="floor"></i></div>
    <div class="wrap">
    <div class="hero-copy">
      <p class="chip-live"><i></i>Private pilot · fictional data</p>
      <h1 id="hero-title"><span>From enquiry</span><span class="dim">to settled cargo.</span></h1>
      <p class="lead">A private trading desk for diesel buyers, suppliers and their appointed brokers. One cargo ID, one agreed revision, every decision on the record.</p>
      <div class="actions">
        <a class="btn pill-light" href="/apply">Request access <span aria-hidden="true">→</span></a>
        <a class="btn pill-glass" href="/signin">Partner sign-in</a>
      </div>
      <p class="trust"><span class="faces" aria-hidden="true"><b>BU</b><b>SU</b><b>FI</b><b>BR</b><b>OP</b></span>Five roles, one shared cargo record</p>
    </div>
    <div class="hero-stage">
      <figure class="tanker3d">
        <img src="/images/blue-hour-tanker.png" width="1672" height="941" alt="Illustration of a tanker alongside a fuel terminal at dusk">
        <figcaption>ILLUSTRATION · BLUE HOUR TANKER · SHOWN IN FULL</figcaption>
      </figure>
      <div class="live-card" aria-hidden="true">
        <div class="lc-top"><span>✦ Cargo record</span><span class="lc-live"><i></i>LIVE</span></div>
        <ol class="lc-steps"><li>Private request issued</li><li class="warn">Offer v1 returned · sheet missing</li><li>Offer v2 · sheet attached</li><li class="ok">Award locked to v2</li></ol>
        <div class="lc-bar"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="lc-foot"><b>One agreed version</b><span>Revisions kept, never overwritten</span></div>
      </div>
    </div>
  </div></section>`;
}

// Public showcase only: generic sample values, no case or company record.
const SAMPLE_V1 = { label: 'v1', price: 700, currency: 'USD', deliveryBasis: 'Delivered, sample port', freight: 'included', validUntil: '2027-01-05',
  paymentTerms: 'Sample terms', specificationDocumentId: null, selectable: false, blockedReason: 'Specification sheet missing' };
const SAMPLE_V2 = { ...SAMPLE_V1, label: 'v2', specificationDocumentId: 'sample', selectable: true, blockedReason: undefined };

export function landing(): Raw {
  return html`
  <section aria-labelledby="why">
    <p class="eyebrow">Partner brief</p>
    <h2 id="why">One agreed version of the deal</h2>
    <p style="max-width:780px">A quote in email, a revised window in chat and a missing specification can leave the buyer unsure which terms to sign.
    DGT links each negotiation, approval, delivery and invoice to one cargo record. The supplier and buyer contract directly.</p>
  </section>
  <section class="section" aria-labelledby="watch">
    <p class="sample-tag">ILLUSTRATION · SAMPLE VALUES, NOT A LIVE CASE</p>
    <h2 id="watch" style="margin-top:12px">Watch one cargo move</h2>
    <p style="max-width:720px">Inside the private workspace every cargo record moves like this: the route to the delivery port, the offer opened up term by term, and each revision kept beside the one it replaced.</p>
    <div class="showcase">
      <div class="show wide"><p class="show-h"><b>1</b><span>Route flyover<small>The camera follows the agreed route to the delivery port.</small></span></p>
        ${routeMap({ destination: 'Sample port', windowFrom: '2027-01-10', windowTo: '2027-01-15', quantity: 10000, settlement: 'Sample cargo' })}</div>
      <div class="show"><p class="show-h"><b>2</b><span>Offer, opened up<small>Each term lifts out so the buyer checks it before selecting.</small></span></p>
        ${offerTeardown('Sample supplier', SAMPLE_V2, 10000)}</div>
      <div class="show"><p class="show-h"><b>3</b><span>Revision beside revision<small>The earlier version is kept; the change is scanned and marked.</small></span></p>
        ${revisionWipe('Sample supplier', SAMPLE_V1, SAMPLE_V2)}</div>
    </div>
  </section>
  <section class="section" aria-labelledby="how">
    <h2 id="how">How access works</h2>
    <div class="access-split"><ol class="steps">
      <li><h3>Request access</h3><p>Your company applies with its company, contact, country and commercial role.</p></li>
      <li><h3>Operator review</h3><p>A DGT operator approves the company, or returns the application with a reason you can correct.</p></li>
      <li><h3>Named invitation</h3><p>Each person receives their own invitation and signs in to the private workspace.</p></li>
      <li><h3>Only your records</h3><p>Every person sees only the companies, cases and actions their membership and case role permit.</p></li>
    </ol>
    ${partnerGlobe()}</div>
  </section>
  <section class="section cards" aria-label="Commercial model">
    <div class="card"><p class="eyebrow">Company role · proposed</p><h3>Network operator</h3><p>DGT admits companies, operates the marketplace and maintains the transaction record.</p></div>
    <div class="card"><p class="eyebrow">Pilot revenue · assumption</p><h3>USD 300 per company per month</h3><p>Illustrative only. Two paying companies generate USD 600 monthly before costs. DGT earns zero transaction commission in the sample case.</p></div>
    <div class="card"><p class="eyebrow">Decisions stay human</p><h3>People approve, sign and settle</h3><p>Humans authorize admission, awards, signatures, bank-detail changes and settlement.</p></div>
  </section>
  <p class="note small">This is a pilot build with fictional people, companies and prices. Cargo and company records are private and never shown on public pages.</p>`;
}

export interface ApplicationFormValues {
  company_name?: string; country?: string; registration_no?: string; website?: string | null; commercial_roles?: string[];
  contact_name?: string; contact_email?: string; contact_title?: string; summary?: string; confirm_fictional?: boolean;
}

export function applicationForm(action: string, v: ApplicationFormValues, errors: Errors, submitLabel: string, extra: Raw = html``): Raw {
  const roles = v.commercial_roles ?? [];
  return html`<form class="stack card" method="post" action="${action}" novalidate>
    ${extra}
    <fieldset><legend class="eyebrow">Company</legend><div class="stack" style="display:grid;gap:14px">
      <div class="field"><label for="company_name">Company legal name</label><input id="company_name" name="company_name" type="text" autocomplete="organization" required value="${v.company_name ?? ''}" ${inv(errors, 'company_name')}>${err(errors, 'company_name')}</div>
      <div class="grid2">
        <div class="field"><label for="country">Country of registration</label><input id="country" name="country" type="text" autocomplete="country-name" required value="${v.country ?? ''}" ${inv(errors, 'country')}>${err(errors, 'country')}</div>
        <div class="field"><label for="registration_no">Company registration number</label><input id="registration_no" name="registration_no" type="text" required value="${v.registration_no ?? ''}" ${inv(errors, 'registration_no')}>${err(errors, 'registration_no')}</div>
      </div>
      <div class="field"><label for="website">Website <span class="muted">(optional)</span></label><input id="website" name="website" type="text" inputmode="url" value="${v.website ?? ''}" ${inv(errors, 'website')}>${err(errors, 'website')}</div>
      <div class="field"><span id="roles-label" style="font-weight:650">Commercial role</span><span class="hint">A company can buy in one case and sell in another. Choose all that apply.</span>
        <div class="checks" role="group" aria-labelledby="roles-label" ${inv(errors, 'commercial_roles')}>
          ${Object.entries(COMMERCIAL_ROLES).map(([k, label]) => html`<label class="check"><input type="checkbox" name="commercial_roles" value="${k}" ${roles.includes(k) ? raw('checked') : ''}> ${label}</label>`)}
        </div>${err(errors, 'commercial_roles')}</div>
    </div></fieldset>
    <fieldset><legend class="eyebrow">Contact person</legend><div style="display:grid;gap:14px">
      <div class="grid2">
        <div class="field"><label for="contact_name">Full name</label><input id="contact_name" name="contact_name" type="text" autocomplete="name" required value="${v.contact_name ?? ''}" ${inv(errors, 'contact_name')}>${err(errors, 'contact_name')}</div>
        <div class="field"><label for="contact_title">Job title</label><input id="contact_title" name="contact_title" type="text" autocomplete="organization-title" required value="${v.contact_title ?? ''}" ${inv(errors, 'contact_title')}>${err(errors, 'contact_title')}</div>
      </div>
      <div class="field"><label for="contact_email">Work email</label><input id="contact_email" name="contact_email" type="email" autocomplete="email" required value="${v.contact_email ?? ''}" ${inv(errors, 'contact_email')}>${err(errors, 'contact_email')}</div>
    </div></fieldset>
    <div class="field"><label for="summary">Trading summary</label><span class="hint">What you buy or supply, typical volumes and ports (at least 20 characters).</span>
      <textarea id="summary" name="summary" required ${inv(errors, 'summary')}>${v.summary ?? ''}</textarea>${err(errors, 'summary')}</div>
    <div class="field"><label class="check"><input type="checkbox" name="confirm_fictional" value="on" ${v.confirm_fictional ? raw('checked') : ''} ${inv(errors, 'confirm_fictional')}> I understand this pilot uses fictional test data only. I will not enter real company, bank or personal details.</label>${err(errors, 'confirm_fictional')}</div>
    <div class="actions"><button class="btn" type="submit">${submitLabel}</button></div>
  </form>`;
}

export function applyPage(v: ApplicationFormValues, errors: Errors, message?: string): Raw {
  return html`<p class="eyebrow">Request access</p><h1>Apply for partner access</h1>
  <p style="max-width:720px">Tell DGT who your company is and how it trades. A DGT operator reviews every application. If something is missing, you can correct it and resubmit.</p>
  ${message ? html`<div class="flash bad" role="alert">${message}</div>` : ''}
  ${applicationForm('/apply', v, errors, 'Submit application')}`;
}

export function applySubmitted(reference: string, statusPath: string): Raw {
  return html`<p class="eyebrow">Application received</p><h1>Thank you. Application ${reference} is pending review.</h1>
  <div class="card">
    <p>Keep your private status link. It is the only way to see this application, read the operator’s decision and, if it is returned, correct and resubmit it.</p>
    <p><a class="btn" href="${statusPath}">Open my application status</a></p>
    <p class="small muted">Normally this link is also emailed to you. Email is switched off in this pilot, so the message appears only in the <a href="/dev/outbox">local message preview</a>.</p>
  </div>`;
}

export function applicationStatusPage(app: ApplicationRow, revisions: any[], history: any[], statusPath: string, errors?: Errors, values?: ApplicationFormValues, message?: string): Raw {
  const heading: Record<string, string> = {
    pending: 'Your application is pending review',
    approved: 'Your company is approved',
    rejected: 'Your application was returned for a correction',
  };
  const formValues = values ?? { ...app, confirm_fictional: false };
  return html`<p class="eyebrow">Application ${app.reference} · version ${app.version}</p>
  <h1>${heading[app.status]}</h1>
  <p>${pill(app.status)} <span class="muted">${app.company_name} · submitted ${fmtDateTime(app.submitted_at)}</span></p>
  ${message ? html`<div class="flash bad" role="alert">${message}</div>` : ''}
  ${app.status === 'rejected' ? html`<div class="note copper" role="status"><strong>Reason from DGT:</strong> ${app.rejection_reason}</div>
     <h2 class="section">Correct and resubmit</h2>
     ${applicationForm(`${statusPath}/resubmit`, formValues, errors, 'Resubmit corrected application', html`<input type="hidden" name="expected_version" value="${app.version}">`)}` : ''}
  ${app.status === 'pending' ? html`<div class="note">A DGT operator will approve the application or return it with a reason. Come back to this link to see the decision.</div>` : ''}
  ${app.status === 'approved' ? html`<div class="note">DGT approved ${app.company_name}. Each person receives a named invitation to sign in. You cannot sign in with this link.</div>` : ''}
  <div class="grid2 section">
    <div class="card"><h3>Submitted details (version ${app.version})</h3>${applicationDetails(app)}</div>
    <div class="card"><h3>Review history</h3>${historyList(history)}
      <p class="small muted">${revisions.length} version(s) kept. Earlier versions are never overwritten.</p></div>
  </div>`;
}

export function applicationDetails(app: ApplicationRow): Raw {
  return html`<dl class="kv">
    <dt>Company</dt><dd>${app.company_name}</dd><dt>Country</dt><dd>${app.country}</dd><dt>Registration</dt><dd>${app.registration_no}</dd>
    <dt>Website</dt><dd>${app.website || '—'}</dd><dt>Commercial role</dt><dd>${app.commercial_roles.map((r) => (COMMERCIAL_ROLES as any)[r] ?? r).join(', ')}</dd>
    <dt>Contact</dt><dd>${app.contact_name}, ${app.contact_title}</dd><dt>Email</dt><dd>${app.contact_email}</dd><dt>Summary</dt><dd>${app.summary}</dd>
  </dl>`;
}

function historyList(rows: any[]): Raw {
  if (!rows.length) return html`<p class="muted">No history yet.</p>`;
  return html`<ol class="small" style="padding-left:20px;margin:0">${rows.map((h) => html`<li style="margin-bottom:8px"><strong>${h.action.replace(/_/g, ' ')}</strong>
    ${h.prior_status || h.new_status ? html` · ${h.prior_status ?? '—'} → ${h.new_status ?? '—'}` : ''}<br>
    <span class="muted">${h.actor_label} · ${fmtDateTime(h.at)}</span>${h.reason ? html`<br>Reason: ${h.reason}` : ''}</li>`)}</ol>`;
}

export function signInPage(email: string, message?: string, next?: string): Raw {
  return html`<div class="signin-split"><div>
    <p class="eyebrow">Partner sign-in</p><h1>Sign in</h1>
    ${message ? html`<div class="flash bad" role="alert">${message}</div>` : ''}
    <form class="stack card" method="post" action="/signin">
      ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required value="${email}"></div>
      <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
      <div class="actions"><button class="btn" type="submit">Sign in</button></div>
    </form>
    <p class="small muted section">New partners sign in after accepting a named invitation from DGT. No account yet? <a href="/apply">Request access</a>.</p>
  </div>
  <div class="pass-stage" aria-hidden="true"><div class="pass3d">
    <div class="pass-face"><span class="pass-chip"></span><b>DGT PARTNER PASS</b><span class="pass-sub">Named · private · revocable</span>
      <span class="pass-rows"><i>Company membership</i><i>Case assignment</i><i>Action permission</i></span>
      <span class="pass-foot">Checked on every request</span></div>
    <i class="pass-glare"></i></div></div>
  </div>`;
}

export function invitationPage(invitation: InvitationRow, existingAccount: boolean, token: string, errors?: Errors, message?: string): Raw {
  const blocked = invitation.status !== 'pending' || invitation.expired || invitation.organization_status !== 'approved';
  const why = invitation.status === 'accepted' ? 'This invitation was already accepted. Sign in instead.'
    : invitation.status === 'revoked' ? 'This invitation was revoked by DGT.'
    : invitation.expired ? 'This invitation has expired. Ask DGT for a new one.'
    : invitation.organization_status !== 'approved' ? `${invitation.organization_name} no longer has access.` : '';
  return html`<div style="max-width:560px;margin:0 auto">
    <p class="eyebrow">Named invitation</p>
    <h1>Join ${invitation.organization_name}</h1>
    <div class="card"><dl class="kv">
      <dt>Invited person</dt><dd>${invitation.full_name}</dd><dt>Email</dt><dd>${invitation.email}</dd><dt>Company</dt><dd>${invitation.organization_name}</dd>
      ${invitation.case_id ? html`<dt>Case access</dt><dd>${invitation.case_id} · ${CASE_ROLE_LABELS[invitation.case_role as keyof typeof CASE_ROLE_LABELS]}</dd>` : ''}
      <dt>Status</dt><dd>${pill(invitation.expired && invitation.status === 'pending' ? 'expired' : invitation.status)}</dd>
      <dt>Expires</dt><dd>${fmtDateTime(invitation.expires_at)}</dd>
    </dl></div>
    ${blocked ? html`<div class="flash bad section" role="alert">${why}</div><p><a class="btn" href="/signin">Partner sign-in</a></p>` : html`
    ${message ? html`<div class="flash bad section" role="alert">${message}</div>` : ''}
    <form class="stack card section" method="post" action="/invite/${token}" novalidate>
      ${existingAccount ? html`<p>You already have a DGT account with this email. Enter its password to add this company to it.</p>
        <div class="field"><label for="password">Current password</label><input id="password" name="password" type="password" autocomplete="current-password" required ${inv(errors, 'password')}>${err(errors, 'password')}</div>`
      : html`<p>Set a password to accept the invitation. Use at least 12 characters. This is a test environment: never reuse a real password.</p>
        <div class="field"><label for="password">New password</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="12" required ${inv(errors, 'password')}>${err(errors, 'password')}</div>
        <div class="field"><label for="password_confirm">Repeat password</label><input id="password_confirm" name="password_confirm" type="password" autocomplete="new-password" required ${inv(errors, 'password_confirm')}>${err(errors, 'password_confirm')}</div>`}
      <div class="actions"><button class="btn" type="submit">Accept invitation and sign in</button></div>
    </form>`}
  </div>`;
}

export function outboxPage(events: any[]): Raw {
  return html`<p class="eyebrow">Local preview · nothing is sent</p><h1>Message preview</h1>
  <div class="note copper"><span class="sim">Simulated</span> Live messaging is switched off until the owner authorizes it. These are the messages DGT would send.
  Each one was saved in the database in the same transaction as the change that caused it. Links work only on this computer.</div>
  ${events.length ? events.map((e) => html`<article class="card section">
    <p class="eyebrow">${e.type} · ${fmtDateTime(e.created_at)} · <span class="sim">Not sent</span></p>
    <h3>${e.subject}</h3>
    <p class="small muted">To: ${e.recipient_name ?? '—'} &lt;${e.recipient_email ?? '—'}&gt;${e.case_id ? html` · Case ${e.case_id}` : ''}</p>
    <p style="white-space:pre-line">${e.body}</p>
    ${e.link_path ? html`<p><a class="btn" href="${e.link_path}">Open link: ${e.link_path.split('/').slice(0, 2).join('/')}/…</a></p>` : ''}
  </article>`) : html`<p class="muted">No messages yet.</p>`}`;
}

export function errorPage(status: number, message: string, actor: Actor | null): Raw {
  const title = status === 403 ? 'No access' : status === 404 ? 'Not found' : status === 401 ? 'Sign in required'
    : status === 409 ? 'This cannot be done right now' : status === 410 ? 'No longer available' : status === 422 ? 'Check the details' : status === 429 ? 'Please wait' : 'Something went wrong';
  return html`<p class="eyebrow">Error ${status}</p><h1>${title}</h1><div class="card"><p>${message}</p>
    <div class="actions">${actor ? html`<a class="btn" href="/desk">Back to the trade desk</a>` : html`<a class="btn" href="/signin">Partner sign-in</a> <a class="btn ghost" href="/">Home</a>`}</div></div>`;
}

/* ---------- Private: trade desk ---------- */

export function deskPage(actor: Actor, cases: any[], operatorData?: { pending: ApplicationRow[]; counts: Record<string, number>; invitations: number }, jarvis?: { myDrafts: number; manualReview: number; failures: number }): Raw {
  const op = isOperator(actor, 'admission.review');
  const partnerMemberships = actor.memberships.filter((m) => !m.is_operator_org);
  const anyActive = actor.memberships.some(isActiveMembership);
  return html`<p class="eyebrow">${op ? 'Operator · Iris Chen · DGT' : 'Partner workspace'}</p>
  <h1>Trade desk</h1>
  <p class="muted">Signed in as ${actor.fullName} (${actor.email}).</p>

  ${!op ? html`<section aria-labelledby="mem"><h2 id="mem">Company membership</h2><div class="cards">
    ${partnerMemberships.map((m) => html`<div class="card">
      <p class="eyebrow">${m.job_title ?? 'Member'}</p><h3>${m.organization_name}</h3>
      <p>Membership ${pill(m.status)} ${m.organization_status !== 'approved' ? html` · Company ${pill(m.organization_status)}` : ''}</p>
      ${m.status === 'revoked' ? html`<p class="small">Revoked by DGT. Reason: ${m.status_reason}</p><p class="small muted">You can no longer open this company’s records or its cases.</p>` : ''}
      ${m.organization_status === 'revoked' ? html`<p class="small">Company access revoked. Reason: ${m.organization_status_reason}</p>` : ''}
      ${isActiveMembership(m) ? html`<a href="/company/${m.organization_id}">Open company profile</a>` : ''}
    </div>`)}
  </div></section>` : ''}

  ${op && operatorData ? html`<section aria-labelledby="ops" class="section"><h2 id="ops">Pending approvals</h2>
    <div class="cards">
      <div class="card"><p class="eyebrow">Applications</p><p class="serif" style="font-size:34px;margin:0">${operatorData.counts.pending ?? 0}</p><p>pending review · ${operatorData.counts.rejected ?? 0} returned · ${operatorData.counts.approved ?? 0} approved</p><a href="/admin/applications">Review applications</a></div>
      <div class="card"><p class="eyebrow">Invitations</p><p class="serif" style="font-size:34px;margin:0">${operatorData.invitations}</p><p>open named invitation${operatorData.invitations === 1 ? '' : 's'}</p><a href="/admin/invitations">Manage invitations</a></div>
    </div>
    ${operatorData.pending.length ? html`<div class="table-wrap section"><table><caption class="eyebrow" style="text-align:left;padding:10px 12px">Waiting for a decision</caption>
      <thead><tr><th>Reference</th><th>Company</th><th>Version</th><th>Submitted</th><th></th></tr></thead><tbody>
      ${operatorData.pending.map((a) => html`<tr><td>${a.reference}</td><td>${a.company_name}</td><td>v${a.version}</td><td>${fmtDateTime(a.updated_at)}</td><td><a href="/admin/applications/${a.id}">Review</a></td></tr>`)}
      </tbody></table></div>` : ''}
  </section>` : ''}

  ${actor.memberships.some((m) => isActiveMembership(m) && !m.is_operator_org && m.permissions.includes('rfq.create'))
    ? html`<div class="actions section"><a class="btn gold" href="/rfqs/new">New request for quotation</a><span class="small muted">Private: only the companies you invite see it.</span></div>` : ''}
  <section aria-labelledby="cases" class="section"><h2 id="cases">Assigned cases</h2>
    ${!anyActive ? html`<p class="note copper">You have no active membership, so no company or case records are available.</p>` : ''}
    ${cases.length ? html`<div class="cards">${cases.map((c) => c.scope === 'case' ? html`<a class="card" href="/cases/${c.id}" style="text-decoration:none;color:inherit">
        <p class="eyebrow">${c.id} · ${c.roleLabel}</p><h3>${c.title}</h3>
        <p><span class="pill pending">${c.status}</span></p>
        <div class="mini-rail" aria-hidden="true">${caseRail(c.status)}</div>
        <p class="small"><strong>Responsible:</strong> ${c.responsible}<br><strong>Next action:</strong> ${c.nextAction}${c.actionForMe ? html` <span class="pill pending">Your turn</span>` : ''}${c.replyDeadline ? html`<br><strong>Replies due:</strong> ${fmtDate(c.replyDeadline)}` : ''}
        ${c.balance !== null && c.balance !== undefined ? html`<br><strong>Open balance:</strong> ${c.currency} ${fmtNumber(c.balance)}` : ''}</p>
        ${c.openExceptions?.length ? html`<p class="note copper small">${c.openExceptions.map((e: any) => html`${e.kind === 'delivery' ? 'Delivery discrepancy' : 'Payment shortfall'} open · reviewer ${e.reviewer ?? 'not assigned'}<br>`)}</p>` : ''}
        <span style="color:var(--link);font-weight:600">Open case →</span></a>`
      : html`<a class="card" href="/cases/${c.id}" style="text-decoration:none;color:inherit"><p class="eyebrow">${c.id} · ${c.roleLabel}</p><h3>${c.title}</h3>
        <p class="small">Introduction and acknowledgement only. No prices, files or settlement.</p><span style="color:var(--link);font-weight:600">Open introduction →</span></a>`)}</div>`
      : anyActive ? html`<p class="muted">No cases are assigned to you yet.</p>` : ''}
  </section>
  ${jarvis ? html`<section aria-labelledby="jv" class="section"><h2 id="jv">JARVIS</h2><div class="cards">
    <div class="card"><p class="eyebrow">Drafts for your review</p><p class="serif" style="font-size:34px;margin:0">${jarvis.myDrafts}</p><a href="/jarvis#review">Open the approval queue</a></div>
    ${op ? html`<div class="card"><p class="eyebrow">Manual review</p><p class="serif" style="font-size:34px;margin:0">${jarvis.manualReview}</p><p>emails from unknown senders or for an unclear case</p><a href="/jarvis#manual">Review emails</a></div>
    <div class="card"><p class="eyebrow">Delivery failures</p><p class="serif" style="font-size:34px;margin:0">${jarvis.failures}</p><a href="/jarvis#failures">Retry deliveries</a></div>` : ''}
  </div></section>` : ''}`;
}

export function casePage(view: any, actor?: Actor, extras: CaseExtras = {}): Raw {
  if (view.scope === 'introduction') {
    const i = view.introduction;
    return html`<p class="eyebrow">${view.id} · ${view.roleLabel}</p><h1>Introduction record</h1>
    <div class="note">Your assignment is introduction-only. It grants no quote, contract, invoice, payment or attachment access.</div>
    ${i ? html`<div class="card"><dl class="kv"><dt>Introduced by</dt><dd>${i.broker}</dd><dt>Date</dt><dd>${fmtDate(i.introducedAt)}</dd><dt>Introduction</dt><dd>${i.summary}</dd></dl>
      <h3 class="section">Acknowledgements</h3>
      <ul>${i.acknowledgements.map((a: any) => html`<li>${a.organization} acknowledged · ${a.acknowledged_by} · ${fmtDate(a.acknowledged_at)}</li>`)}</ul></div>` : html`<p>No introduction recorded.</p>`}
    ${brokerageCard(view.id, extras.brokerage)}
    <p class="small muted section"><span class="sim">Fictional</span> sample case.</p>`;
  }
  const t = view.terms;
  const priceLabel = view.role === 'supplier' || view.role === 'seller_finance' ? 'Your price' : view.award ? 'Awarded price' : 'Latest offer price';
  const owner = String(view.responsible ?? '').split(' · ')[1] ?? String(view.responsible ?? '');
  return html`<p class="crumb"><a href="/desk">Trade desk</a> / ${view.id}</p>
  <section class="casehead" aria-labelledby="desk-title">
    <div class="ch-top">
      <div><div class="over">Case ${view.id} · sample case <span class="sim">Fictional</span></div><h1 id="desk-title">${view.title}</h1>
        <div class="ch-role">You are ${view.roleLabel}${t ? html` · ${fmtNumber(t.quantity)} t · ${t.destination}` : ''}</div></div>
      <div role="status" class="status-badge" aria-label="Case status">${view.status}</div>
    </div>
    ${caseRail(view.status)}
    <div class="next">
      <div class="next-who"><span class="avatar" aria-hidden="true">${initials(owner)}</span><div>
        <div class="next-lbl">Responsible now · ${view.responsible}</div>
        <h2 class="next-title">${view.nextAction.title}</h2>
        <p>${view.nextAction.detail}</p>
      </div></div>
      ${view.nextAction.button && view.nextAction.href ? html`<a class="btn copper" href="${view.nextAction.href}">${view.nextAction.button}</a>` : ''}
    </div>
  </section>
  ${t ? html`<div class="figs" aria-label="Key figures">
    <div class="fig"><div class="k">Ordered quantity</div><div class="v">${fmtNumber(t.quantity)} t</div></div>
    <div class="fig"><div class="k">${priceLabel}</div><div class="v">${t.quotedPrice ? `$${fmtNumber(t.quotedPrice)}/t` : '—'}</div></div>
    <div class="fig"><div class="k">${view.role === 'supplier' || view.role === 'seller_finance' ? 'Value at your price' : 'Ordered value'}</div><div class="v">${t.quotedPrice ? `$${fmtNumber(Number(t.quantity) * Number(t.quotedPrice))}` : '—'}</div></div>
    <div class="fig"><div class="k">${view.award ? 'Selected revision' : 'Offer revision'}</div><div class="v">${t.offerRevision ?? '—'}</div></div>
  </div>` : ''}
  <div class="cols">
    <div class="col">
      <div class="card"><h3>Cargo record</h3>
        ${t ? html`<dl class="kv">
          <dt>Product</dt><dd>${t.product}</dd>
          <dt>Quantity</dt><dd>${fmtNumber(t.quantity)} ${t.quantityUnit}</dd>
          <dt>Delivery</dt><dd>${t.destination} · ${fmtDate(t.windowFrom)} to ${fmtDate(t.windowTo)}</dd>
          ${t.quotedPrice ? html`<dt>Price quoted</dt><dd>${t.currency} ${fmtNumber(t.quotedPrice)}/${t.priceUnit} ${t.pricingBasis}</dd>
          <dt>Attachment</dt><dd>${t.attachment}</dd>` : html`<dt>Offers</dt><dd>Other companies’ offers are private.</dd>`}<dt>Contract</dt><dd>${t.contract}</dd><dt>Settlement</dt><dd>${t.settlement}</dd>
        </dl>` : html`<p>Your role does not include the commercial terms.</p>`}
      </div>
      ${t ? html`<div class="card"><h3>Route</h3>${routeMap(t)}</div>` : ''}
    </div>
    <div class="col">
      <div class="card"><h3>Parties</h3>
        ${view.parties.map((p: any) => html`<div class="party"><span class="avatar" aria-hidden="true">${initials(p.name)}</span><div><b>${p.name}</b><span>${p.organization}</span></div><span class="tag">${p.role}</span></div>`)}
        ${view.introduction ? html`<p class="small muted" style="margin-top:10px">Introduced by ${view.introduction.broker} on ${fmtDate(view.introduction.introducedAt)}.
          Acknowledged by ${view.introduction.acknowledgements.map((a: any) => a.organization).join(' and ')}.</p>` : ''}
      </div>
      <div class="card"><h3>Documents ${view.permissions.includes('case.export') ? html`<a class="h-link" href="/cases/${view.id}/export.csv">Export case summary (CSV)</a>` : ''}</h3>
        ${view.documents.length ? view.documents.map((d: any) => html`<a class="doc" href="/cases/${view.id}/documents/${d.id}"><span class="ic" aria-hidden="true">PDF</span><span><b>${d.title}</b><span>v${d.version} · <span class="sim">Fictional</span></span></span></a>`) : html`<p>No documents for your role.</p>`}
      </div>
    </div>
  </div>
  ${view.history.length ? html`<div class="card section"><h3>Case history</h3><ol class="timeline">
    ${view.history.map((h: any) => html`<li><time>${fmtDateTime(h.at)} · ${h.actor_label}</time>${h.details?.message ?? h.action}${h.new_status ? html` <span class="to">${h.new_status}</span>` : ''}</li>`)}
  </ol></div>` : ''}
  ${brokerageCard(view.id, extras.brokerage)}
  ${extras.jarvis ? jarvisPanel(view, extras.jarvis) : ''}
  ${actor ? dossierSection(view, actor, extras) : ''}
  ${actor ? quotingSection(view, actor, extras) : ''}
  <p class="small muted section"><span class="sim">Fictional</span> All people, companies, prices and dates in ${view.id} are fictional. Nothing here is a real price, signature or payment.</p>`;
}

export function companyPage(actor: Actor, org: OrganizationRow, members: MemberRow[] | null, canEdit: boolean, errors?: Errors): Raw {
  return html`<p class="eyebrow">Company profile</p><h1>${org.name}</h1>
  <p>${pill(org.status)} ${org.fictional ? html`<span class="sim">Fictional</span>` : ''}</p>
  ${org.status_reason ? html`<p class="note copper">Reason: ${org.status_reason}</p>` : ''}
  <div class="grid2">
    <div class="card"><h3>Details</h3><dl class="kv">
      <dt>Country</dt><dd>${org.country}</dd><dt>Registration</dt><dd>${org.registration_no ?? '—'}</dd>
      <dt>Website</dt><dd>${org.website ?? '—'}</dd><dt>Phone</dt><dd>${org.phone ?? '—'}</dd><dt>Address</dt><dd>${org.address ?? '—'}</dd></dl>
      ${canEdit ? html`<details class="section"><summary>Edit contact details</summary>
        <form class="stack" method="post" action="/company/${org.id}" style="margin-top:12px">${csrf(actor)}
          <div class="field"><label for="website">Website</label><input id="website" name="website" type="text" value="${org.website ?? ''}" ${inv(errors, 'website')}>${err(errors, 'website')}</div>
          <div class="field"><label for="phone">Phone</label><input id="phone" name="phone" type="text" value="${org.phone ?? ''}" ${inv(errors, 'phone')}>${err(errors, 'phone')}</div>
          <div class="field"><label for="address">Address</label><input id="address" name="address" type="text" value="${org.address ?? ''}" ${inv(errors, 'address')}>${err(errors, 'address')}</div>
          <div class="actions"><button class="btn" type="submit">Save</button></div>
        </form></details>` : ''}
    </div>
    <div class="card"><h3>People</h3>
      ${members ? html`<ul style="padding-left:18px;margin:0">${members.map((m) => html`<li>${m.full_name} · ${m.job_title ?? 'Member'} ${pill(m.status)}</li>`)}</ul>` : html`<p class="muted">Your role does not include the member list.</p>`}
    </div>
  </div>`;
}

/* ---------- Operator ---------- */

export function adminApplicationsPage(apps: ApplicationRow[], filter?: string): Raw {
  const tab = (value: string, label: string) => html`<a class="btn ${filter === value || (!filter && value === '') ? '' : 'ghost'}" href="/admin/applications${value ? `?status=${value}` : ''}">${label}</a>`;
  return html`<p class="eyebrow">Administration · admission</p><h1>Company applications</h1>
  <div class="actions" role="group" aria-label="Filter by state">${tab('', 'All')}${tab('pending', 'Pending')}${tab('rejected', 'Rejected')}${tab('approved', 'Approved')}</div>
  <div class="table-wrap section"><table><thead><tr><th>Reference</th><th>Company</th><th>Contact</th><th>State</th><th>Version</th><th>Updated</th><th></th></tr></thead><tbody>
  ${apps.length ? apps.map((a) => html`<tr><td>${a.reference}</td><td>${a.company_name}<br><span class="small muted">${a.country}</span></td><td>${a.contact_name}<br><span class="small muted">${a.contact_email}</span></td>
    <td>${pill(a.status)}</td><td>v${a.version}</td><td>${fmtDateTime(a.updated_at)}</td><td><a href="/admin/applications/${a.id}">${a.status === 'pending' ? 'Review' : 'View'}</a></td></tr>`)
    : html`<tr><td colspan="7" class="muted">No applications.</td></tr>`}
  </tbody></table></div>`;
}

export function adminApplicationPage(actor: Actor, app: ApplicationRow, revisions: any[], history: any[], errors?: Errors): Raw {
  return html`<p class="eyebrow"><a href="/admin/applications">Applications</a> · ${app.reference}</p>
  <h1>${app.company_name}</h1>
  <p>${pill(app.status)} <span class="muted">version ${app.version} · ${revisions.length} submission(s)</span> <span class="sim">Fictional</span></p>
  ${app.status === 'rejected' ? html`<div class="note copper">Returned with reason: ${app.rejection_reason}. Waiting for the applicant to correct and resubmit.</div>` : ''}
  <div class="grid2">
    <div class="card"><h3>Application v${app.version}</h3>${applicationDetails(app)}
      <p class="small muted section">Screening and company checks are not automated in this pilot. The operator decides from the application details.</p></div>
    <div>
      ${app.status === 'pending' ? html`<div class="card"><h3>Decision</h3>
        <form method="post" action="/admin/applications/${app.id}/approve">${csrf(actor)}<input type="hidden" name="expected_version" value="${app.version}">
          <p>Approve ${app.company_name}. This creates the company record. Named invitations are created next.</p>
          <button class="btn" type="submit">Approve company</button></form>
        <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
        <form class="stack" method="post" action="/admin/applications/${app.id}/reject" novalidate>${csrf(actor)}<input type="hidden" name="expected_version" value="${app.version}">
          <div class="field"><label for="reason">Reason for rejection</label><span class="hint">The applicant sees this reason and can correct and resubmit.</span>
            <textarea id="reason" name="reason" required ${inv(errors, 'reason')}></textarea>${err(errors, 'reason')}</div>
          <div class="actions"><button class="btn danger" type="submit">Reject with reason</button></div></form>
      </div>` : ''}
      ${app.status === 'approved' && app.organization_id ? html`<div class="card"><h3>Next step</h3><p>Create a named invitation for each person at ${app.company_name}.</p>
        <a class="btn" href="/admin/invitations?organization_id=${app.organization_id}&full_name=${encodeURIComponent(app.contact_name)}&email=${encodeURIComponent(app.contact_email)}&job_title=${encodeURIComponent(app.contact_title)}">Invite ${app.contact_name}</a></div>` : ''}
      <div class="card section"><h3>History</h3>${historyList(history)}</div>
    </div>
  </div>
  ${revisions.length > 1 ? html`<h2 class="section">Earlier versions</h2>${revisions.slice(0, -1).reverse().map((r) => html`<details class="card" style="margin-bottom:10px"><summary>Version ${r.version} · ${fmtDateTime(r.submitted_at)}</summary>
    <pre style="white-space:pre-wrap;font-size:13px">${JSON.stringify(r.data, null, 2)}</pre></details>`)}` : ''}`;
}

export function adminCompaniesPage(actor: Actor, orgs: any[], details: Map<string, MemberRow[]>): Raw {
  return html`<p class="eyebrow">Partner CRM</p><h1>Companies and memberships</h1>
  ${orgs.map((o) => html`<section class="card section" aria-labelledby="org-${o.id}">
    <div style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:space-between">
      <h3 id="org-${o.id}" style="margin:0">${o.name} ${o.is_operator ? html`<span class="muted small">(operator)</span>` : ''}</h3>
      <span>${pill(o.status)} <span class="sim">Fictional</span></span>
    </div>
    <p class="small muted">${o.country} · ${o.registration_no ?? ''} · ${o.active_members} active, ${o.revoked_members} revoked</p>
    ${o.status_reason ? html`<p class="small">Reason: ${o.status_reason}</p>` : ''}
    <div class="table-wrap"><table><thead><tr><th>Person</th><th>Title</th><th>Membership</th><th></th></tr></thead><tbody>
    ${(details.get(o.id) ?? []).map((m) => html`<tr><td>${m.full_name}<br><span class="small muted">${m.email}</span></td><td>${m.job_title ?? ''}</td>
      <td>${pill(m.status)}${m.status_reason ? html`<br><span class="small">${m.status_reason}</span>` : ''}</td>
      <td>${m.status === 'active' && !o.is_operator ? html`<details><summary>Revoke</summary><form class="stack" method="post" action="/admin/memberships/${m.membership_id}/revoke" style="margin-top:8px">${csrf(actor)}
        <div class="field"><label for="r-${m.membership_id}">Reason</label><input id="r-${m.membership_id}" name="reason" type="text" required minlength="5"></div>
        <button class="btn danger" type="submit">Revoke membership</button></form></details>` : ''}</td></tr>`)}
    </tbody></table></div>
    ${!o.is_operator && o.status === 'approved' ? html`<div class="actions"><a class="btn ghost" href="/admin/invitations?organization_id=${o.id}">Invite a person</a>
      <details><summary>Revoke company access</summary><form class="stack" method="post" action="/admin/companies/${o.id}/revoke" style="margin-top:8px">${csrf(actor)}
        <div class="field"><label for="ro-${o.id}">Reason</label><input id="ro-${o.id}" name="reason" type="text" required minlength="5"></div>
        <button class="btn danger" type="submit">Revoke company</button></form></details></div>` : ''}
  </section>`)}`;
}

export function adminInvitationsPage(actor: Actor, invitations: InvitationRow[], orgs: any[], cases: { id: string; title: string }[], values: any, errors?: Errors, message?: string, created?: { invitePath: string }): Raw {
  const partnerOrgs = orgs.filter((o) => !o.is_operator && o.status === 'approved');
  return html`<p class="eyebrow">Partner CRM · named invitations</p><h1>Invitations</h1>
  ${created ? html`<div class="flash ok" role="status">Invitation created. <a href="/dev/outbox">See it in the local message preview</a> (email is switched off).</div>` : ''}
  ${message ? html`<div class="flash bad" role="alert">${message}</div>` : ''}
  <div class="grid2">
    <form class="stack card" method="post" action="/admin/invitations" novalidate>${csrf(actor)}
      <h3>New named invitation</h3>
      <div class="field"><label for="organization_id">Company</label><select id="organization_id" name="organization_id" ${inv(errors, 'organization_id')}>
        <option value="">Choose…</option>${partnerOrgs.map((o) => html`<option value="${o.id}" ${values.organization_id === o.id ? raw('selected') : ''}>${o.name}</option>`)}</select>${err(errors, 'organization_id')}</div>
      <div class="field"><label for="full_name">Person’s full name</label><input id="full_name" name="full_name" type="text" value="${values.full_name ?? ''}" ${inv(errors, 'full_name')}>${err(errors, 'full_name')}</div>
      <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" value="${values.email ?? ''}" ${inv(errors, 'email')}>${err(errors, 'email')}</div>
      <div class="field"><label for="job_title">Job title</label><input id="job_title" name="job_title" type="text" value="${values.job_title ?? ''}"></div>
      <label class="check"><input type="checkbox" name="company_admin" value="on" ${values.company_admin ? raw('checked') : ''}> May edit the company profile</label>
      <div class="grid2">
        <div class="field"><label for="case_id">Case access (optional)</label><select id="case_id" name="case_id" ${inv(errors, 'case_id')}><option value="">No case</option>
          ${cases.map((c) => html`<option value="${c.id}" ${values.case_id === c.id ? raw('selected') : ''}>${c.id} · ${c.title}</option>`)}</select>${err(errors, 'case_id')}</div>
        <div class="field"><label for="case_role">Case role</label><select id="case_role" name="case_role" ${inv(errors, 'case_role')}><option value="">—</option>
          ${(['buyer', 'supplier', 'seller_finance', 'broker'] as const).map((r) => html`<option value="${r}" ${values.case_role === r ? raw('selected') : ''}>${CASE_ROLE_LABELS[r]}</option>`)}</select>${err(errors, 'case_role')}</div>
      </div>
      <div class="actions"><button class="btn" type="submit">Create invitation</button></div>
    </form>
    <div class="card"><h3>How invitations work</h3><p>One invitation names one person at one approved company, with optional access to one case in one role. It expires after 7 days.</p>
      <p class="small"><span class="sim">Simulated</span> The email is not sent. It appears in the local message preview with its private link.</p></div>
  </div>
  <div class="table-wrap section"><table><thead><tr><th>Person</th><th>Company</th><th>Case</th><th>State</th><th>Expires</th><th></th></tr></thead><tbody>
  ${invitations.map((i) => {
    const state = i.status === 'pending' && i.expired ? 'expired' : i.status;
    return html`<tr><td>${i.full_name}<br><span class="small muted">${i.email}</span></td><td>${i.organization_name}</td>
      <td>${i.case_id ? html`${i.case_id}<br><span class="small muted">${CASE_ROLE_LABELS[i.case_role as keyof typeof CASE_ROLE_LABELS]}</span>` : '—'}</td>
      <td>${pill(state)}${i.status_reason ? html`<br><span class="small">${i.status_reason}</span>` : ''}</td><td>${fmtDateTime(i.expires_at)}</td>
      <td>${state === 'pending' ? html`<details><summary>Revoke</summary><form class="stack" method="post" action="/admin/invitations/${i.id}/revoke" style="margin-top:8px">${csrf(actor)}
        <div class="field"><label for="ri-${i.id}">Reason</label><input id="ri-${i.id}" name="reason" type="text" required minlength="5"></div>
        <button class="btn danger" type="submit">Revoke invitation</button></form></details>` : ''}</td></tr>`;
  })}
  ${invitations.length ? '' : html`<tr><td colspan="6" class="muted">No invitations yet.</td></tr>`}
  </tbody></table></div>`;
}

export function adminAuditPage(rows: any[]): Raw {
  return html`<p class="eyebrow">Administration</p><h1>Audit history</h1><p class="muted">Every state change with actor, time, reason, prior and new state. Newest first.</p>
  <div class="table-wrap"><table><thead><tr><th>When</th><th>Actor</th><th>Record</th><th>Action</th><th>Change</th><th>Reason</th></tr></thead><tbody>
  ${rows.map((r) => html`<tr><td>${fmtDateTime(r.at)}</td><td>${r.actor_label}</td><td>${r.entity_type}<br><span class="small muted">${r.case_id ?? r.entity_id}</span></td>
    <td>${r.action.replace(/_/g, ' ')}</td><td>${r.prior_status || r.new_status ? `${r.prior_status ?? '—'} → ${r.new_status ?? '—'}` : ''}</td><td>${r.reason ?? ''}</td></tr>`)}
  </tbody></table></div>`;
}

export { esc };
