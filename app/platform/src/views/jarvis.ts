// Milestone 4: the JARVIS screen (incoming tasks, source documents, drafts and approval queue, delivery failures and
// retries, manual review) and the JARVIS panel on the case page. Server-rendered, no JavaScript.
import type { Actor } from '../authz.js';
import { fmtDateTime, html, raw, type Raw } from './html.js';
import { explainer, sidebar, simulateBar, todayGrid, todayModel, type WorkspaceCtx } from './jarvisWorkspace.js';

type Errors = Record<string, string> | undefined;
export interface JarvisExtras { errors?: Errors; values?: Record<string, any>; message?: string; form?: string; }

const csrf = (actor: Actor) => html`<input type="hidden" name="_csrf" value="${actor.csrfToken}">`;
const err = (errors: Errors, key: string) => (errors?.[key] ? html`<span class="error" id="${key}-error">${errors[key]}</span>` : '');
const formMsg = (x: JarvisExtras, form: string) => (x.form === form && x.message ? html`<div class="flash bad" role="alert">${x.message}</div>` : '');
const errsFor = (x: JarvisExtras, form: string) => (x.form === form ? x.errors : undefined);

const OUTCOME: Record<string, string> = { matches: 'Matches', ok: 'OK', differs: 'Differs', not_found: 'Not found', problem: 'Problem' };
const outcomeClass = (o: string) => (o === 'matches' || o === 'ok' ? 'approved' : o === 'differs' || o === 'problem' ? 'rejected' : 'pending');
const STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting for review', approved: 'Approved · notification queued', rejected: 'Rejected', noted: 'Read', superseded: 'No longer needed',
  blocked: 'Recipient no longer has access', open: 'Open', done: 'Done', dismissed: 'Dismissed', matched: 'Matched to case', manual_review: 'Manual review',
  queued: 'Queued', delivered: 'Delivered (simulated)', failed: 'Delivery failed',
};
const statusPill = (s: string) => html`<span class="pill ${['approved', 'noted', 'done', 'matched', 'delivered'].includes(s) ? 'approved' : ['rejected', 'blocked', 'failed', 'dismissed'].includes(s) ? 'rejected' : 'pending'}">${STATUS_LABEL[s] ?? s}</span>`;

export function statusBadge(st: any): Raw {
  return st.online
    ? html`<p class="note" role="status"><span class="pill approved">JARVIS online</span> Last heartbeat ${fmtDateTime(st.lastHeartbeat)} · events waiting: ${st.waitingEvents}</p>`
    : html`<p class="note copper" role="status"><span class="pill rejected">JARVIS offline</span> JARVIS is offline. Cases continue; new emails and drafts wait.
        ${st.lastHeartbeat ? html` Last heartbeat ${fmtDateTime(st.lastHeartbeat)}.` : ' JARVIS has not connected yet.'} Events waiting: ${st.waitingEvents}.</p>`;
}

function sourceLinks(sources: any[], caseId: string | null): Raw {
  if (!sources?.length) return html``;
  return html`<p class="small"><strong>Sources:</strong> ${sources.map((s: any, i: number) => {
    const link = s.type === 'attachment' ? html`<a href="/jarvis/attachments/${s.id}">${s.label}</a>`
      : s.type === 'revision' && caseId ? html`<a href="/cases/${caseId}#offers">${s.label}</a>`
      : s.type === 'email' ? html`<a href="#email-${s.id}">${s.label}</a>`
      : s.type === 'document' && caseId ? html`<a href="/cases/${caseId}/documents/${s.id}">${s.label}</a>`
      : html`${s.label}`;
    return html`${i ? ' · ' : ''}${link}`;
  })}</p>`;
}

function findingsList(findings: any[]): Raw {
  if (!findings?.length) return html``;
  return html`<ul class="small" style="margin:6px 0 0;padding-left:18px">${findings.map((f: any) => html`<li><span class="pill ${outcomeClass(f.outcome)}">${OUTCOME[f.outcome] ?? f.outcome}</span> <strong>${f.check}:</strong> ${f.text}</li>`)}</ul>`;
}

function taskCard(t: any): Raw {
  return html`<article class="card" id="task-${t.id}">
    <p class="eyebrow">${t.case_id ?? 'No case'} · ${t.agent} agent · ${fmtDateTime(t.created_at)}</p>
    <h3>${t.title}</h3>
    <p>${t.detail}</p>
    ${findingsList(t.findings)}
    ${sourceLinks(t.sources, t.case_id)}
    <p class="small">${statusPill(t.status)}</p>
  </article>`;
}

function draftCard(actor: Actor, d: any, x: JarvisExtras, back: string): Raw {
  const form = `draft:${d.id}`;
  const e = errsFor(x, form);
  const vals = x.form === form && x.values ? x.values : {};
  const canDecide = d.mine && d.status === 'pending';
  const selfDraft = d.audience_user_id === d.reviewer_user_id;
  const useLink = d.kind === 'evidence_received' && d.status === 'pending' && d.case_id;
  return html`<article class="card" id="draft-${d.id}">
    <p class="eyebrow">${d.case_id} · ${d.kindLabel} · ${fmtDateTime(d.created_at)}</p>
    <h3>${d.subject}</h3>
    <p class="small"><strong>For:</strong> ${d.audience_name} · <strong>Reviewer:</strong> ${d.reviewer_name} · ${statusPill(d.status)}${d.status_reason ? html` · ${d.status_reason}` : ''}</p>
    ${!canDecide ? html`<p style="white-space:pre-line">${d.body}</p>` : ''}
    ${sourceLinks(d.sources, d.case_id)}
    ${formMsg(x, form)}
    ${canDecide ? html`
      ${useLink ? html`<p><a class="btn gold" href="/cases/${d.case_id}?use=${encodeURIComponent((d.sources.find((s: any) => s.type === 'attachment') ?? {}).id ?? '')}#your-offer">Submit the next revision with this attachment</a>
        <span class="small muted">You submit it yourself; JARVIS changes nothing.</span></p>` : ''}
      ${d.kind === 'correction_request' ? html`<p class="note small">Approving only sends this message; the offer stays under review. To return the offer
        and tell Leon in one step, use <a href="/cases/${d.case_id}">Request missing specification</a> on the case page; this draft then closes by itself.</p>` : ''}
      <form method="post" action="/jarvis/drafts/${d.id}/approve" class="stack">
        ${csrf(actor)}<input type="hidden" name="expected_version" value="${d.version}"><input type="hidden" name="back" value="${back}">
        ${selfDraft ? html`<p style="white-space:pre-line">${d.body}</p>` : html`
        <div class="field"><label for="s-${d.id}">Subject</label><input type="text" id="s-${d.id}" name="subject" value="${vals.subject ?? d.subject}" required maxlength="300">${err(e, 'subject')}</div>
        <div class="field"><label for="b-${d.id}">Message (you can edit it before approving)</label><textarea id="b-${d.id}" name="body" rows="6" required maxlength="5000">${vals.body ?? d.body}</textarea>${err(e, 'body')}</div>`}
        <div class="actions"><button class="btn gold" type="submit">${selfDraft ? 'Mark as read' : 'Approve and queue the message'}</button>
          ${selfDraft ? '' : html`<span class="small muted">Simulated email: it goes to the local preview only.</span>`}</div>
      </form>
      ${selfDraft ? '' : html`<details><summary>Reject this draft</summary>
        <form method="post" action="/jarvis/drafts/${d.id}/reject" class="stack">${csrf(actor)}<input type="hidden" name="expected_version" value="${d.version}"><input type="hidden" name="back" value="${back}">
          <div class="field"><label for="r-${d.id}">Reason</label><input type="text" id="r-${d.id}" name="reason" required minlength="5" maxlength="1000" value="${vals.reason ?? ''}">${err(e, 'reason')}</div>
          <div class="actions"><button class="btn danger" type="submit">Reject draft</button></div></form></details>`}` : ''}
  </article>`;
}

function emailCard(actor: Actor, e: any, x: JarvisExtras, cases: { id: string; people: { id: string; name: string; role: string }[] }[]): Raw {
  const form = `email:${e.id}`;
  const errs = errsFor(x, form);
  return html`<article class="card" id="email-${e.id}">
    <p class="eyebrow">Simulated email · ${fmtDateTime(e.received_at)} · ${statusPill(e.status)}</p>
    <h3>${e.subject || '(no subject)'}</h3>
    <p class="small"><strong>From:</strong> ${e.from_address}${e.sender_name ? html` (${e.sender_name})` : ''} · <strong>Message ID:</strong> ${e.provider_message_id}${e.case_id ? html` · <strong>Case:</strong> <a href="/cases/${e.case_id}">${e.case_id}</a>` : ''}</p>
    ${e.review_reason ? html`<p class="note copper small"><strong>Why manual review:</strong> ${e.review_reason}</p>` : ''}
    <p class="small" style="white-space:pre-line">${e.body}</p>
    ${e.attachments.length ? html`<ul class="small">${e.attachments.map((a: any) => html`<li><a href="/jarvis/attachments/${a.id}">${a.filename}</a> · ${Number(a.size).toLocaleString('en-US')} bytes · SHA-256 ${String(a.sha256).slice(0, 16)}…
      ${a.check?.platformProblems?.length ? html` · <span class="pill rejected">${a.check.platformProblems.join('; ')}</span>` : a.check?.readable ? html` · <span class="pill approved">Readable PDF</span>` : ''}
      ${a.used ? html` · used in a revision` : ''}</li>`)}</ul>` : html`<p class="small muted">No attachments.</p>`}
    ${e.resolution_note ? html`<p class="small"><strong>Decision:</strong> ${e.resolution_note}</p>` : ''}
    ${e.status === 'manual_review' ? html`${formMsg(x, form)}
      <form method="post" action="/jarvis/emails/${e.id}/link" class="stack">${csrf(actor)}<input type="hidden" name="expected_version" value="${e.version}">
        <div class="grid2">
          <div class="field"><label for="c-${e.id}">Case</label><select id="c-${e.id}" name="case_id">${cases.map((c) => html`<option>${c.id}</option>`)}</select>${err(errs, 'case_id')}</div>
          <div class="field"><label for="u-${e.id}">Sender</label><select id="u-${e.id}" name="sender_user_id"><option value="">Choose the sender</option>${cases.flatMap((c) => c.people.map((p) => html`<option value="${p.id}">${p.name} · ${p.role} · ${c.id}</option>`))}</select>${err(errs, 'sender_user_id')}</div>
        </div>
        <div class="field"><label for="n-${e.id}">Note (optional)</label><input type="text" id="n-${e.id}" name="note" maxlength="1000"></div>
        <div class="actions"><button class="btn gold" type="submit">Link to case and sender</button></div>
      </form>
      <details><summary>Dismiss this email</summary><form method="post" action="/jarvis/emails/${e.id}/dismiss" class="stack">${csrf(actor)}<input type="hidden" name="expected_version" value="${e.version}">
        <div class="field"><label for="d-${e.id}">Reason</label><input type="text" id="d-${e.id}" name="reason" required minlength="5" maxlength="1000">${err(errs, 'reason')}</div>
        <div class="actions"><button class="btn danger" type="submit">Dismiss</button></div></form></details>` : ''}
  </article>`;
}

function notificationRow(actor: Actor, n: any, x: JarvisExtras): Raw {
  return html`<article class="card" id="notification-${n.id}">
    <p class="eyebrow">${n.case_id} · ${fmtDateTime(n.created_at)} · ${statusPill(n.status)}</p>
    <h3>${n.subject}</h3>
    <p class="small"><strong>To:</strong> ${n.recipient_name} &lt;${n.recipient_email}&gt; · <strong>Attempts:</strong> ${n.attempts}${n.last_error ? html` · <strong>Last error:</strong> ${n.last_error}` : ''}</p>
    ${n.attempt_log?.length ? html`<ol class="small">${n.attempt_log.map((a: any) => html`<li>${fmtDateTime(a.at)} · ${a.result.replace(/_/g, ' ')}${a.detail ? html` · ${a.detail}` : ''}</li>`)}</ol>` : ''}
    ${formMsg(x, `retry:${n.id}`)}
    ${n.status === 'failed' ? html`<form method="post" action="/jarvis/notifications/${n.id}/retry">${csrf(actor)}<input type="hidden" name="expected_version" value="${n.version}">
      <button class="btn gold" type="submit">Retry delivery</button> <span class="small muted">JARVIS first checks the provider's receipts, so nothing is sent twice.</span></form>` : ''}
  </article>`;
}

export function jarvisPage(actor: Actor, qv: any, cases: { id: string; people: { id: string; name: string; role: string }[] }[], x: JarvisExtras = {}, ws?: WorkspaceCtx): Raw {
  const pending = qv.drafts.filter((d: any) => d.status === 'pending' && d.mine);
  const decided = qv.drafts.filter((d: any) => !(d.status === 'pending' && d.mine));
  const ctx: WorkspaceCtx = ws ?? { today: new Date().toISOString().slice(0, 10), cases: [] };
  const m = todayModel(actor, qv, ctx);
  return html`${simulateBar(actor, ctx)}
  <div class="jw-grid">
  ${sidebar(actor, m, qv.notifications.length, !!ctx.demo)}
  <div class="jw-main">
  ${todayGrid(actor, qv, ctx)}
  <div class="note jw-simnote"><span class="sim">Simulated</span> Email in and out is simulated: nothing is received from or sent to a real mailbox. JARVIS prepares tasks and drafts;
    only the assigned reviewer can approve one, and approving never changes an offer or a case status. Demo queue · external delivery disabled.</div>
  <h2 class="jw-details">Details</h2>

  <section class="section" id="review" aria-labelledby="h-review"><h2 id="h-review">Drafts / approval queue</h2>
    ${pending.length ? html`<div class="cards">${pending.map((d: any) => draftCard(actor, d, x, '/jarvis'))}</div>` : html`<p class="muted">No drafts are waiting for your review.</p>`}
    ${decided.length ? html`<details class="section"><summary>Earlier drafts (${decided.length})</summary><div class="cards">${decided.map((d: any) => draftCard(actor, d, x, '/jarvis'))}</div></details>` : ''}
  </section>

  ${qv.operator ? html`<section class="section" id="manual" aria-labelledby="h-manual"><h2 id="h-manual">Manual review</h2>
    <p class="small muted">Unknown senders, emails without exactly one case ID and ambiguous attachments wait here. Nothing reaches a case until you link it.</p>
    ${qv.manualReview.length ? html`<div class="cards">${qv.manualReview.map((e: any) => emailCard(actor, e, x, cases))}</div>` : html`<p class="muted">Nothing waiting.</p>`}
  </section>` : ''}

  <section class="section" id="tasks" aria-labelledby="h-tasks"><h2 id="h-tasks">Incoming tasks</h2>
    ${qv.tasks.length ? html`<div class="cards">${qv.tasks.map(taskCard)}</div>` : html`<p class="muted">No JARVIS tasks for you.</p>`}
  </section>

  <section class="section" id="sources" aria-labelledby="h-sources"><h2 id="h-sources">Source documents</h2>
    <p class="small muted">Emails and their original attachments, kept unchanged with a SHA-256 checksum.</p>
    ${qv.emails.filter((e: any) => e.status !== 'manual_review').length ? html`<div class="cards">${qv.emails.filter((e: any) => e.status !== 'manual_review').map((e: any) => emailCard(actor, e, x, cases))}</div>` : html`<p class="muted">No emails for you.</p>`}
  </section>

  ${qv.operator ? html`<section class="section" id="failures" aria-labelledby="h-fail"><h2 id="h-fail">Delivery failures and retries</h2>
    ${qv.failures.length ? html`<div class="cards">${qv.failures.map((n: any) => notificationRow(actor, n, x))}</div>` : html`<p class="muted">No failed deliveries.</p>`}
    ${qv.notifications.filter((n: any) => n.status !== 'failed').length ? html`<details class="section"><summary>All notifications (${qv.notifications.length})</summary>
      <div class="cards">${qv.notifications.filter((n: any) => n.status !== 'failed').map((n: any) => notificationRow(actor, n, x))}</div></details>` : ''}
  </section>` : ''}
  </div>
  ${explainer(qv, ctx, statusBadge(qv.status))}
  </div>`;
}

/** The case page panel (prototype: "JARVIS · DGT-2027-027"), now from the database. */
export function casePanel(view: any, panel: any): Raw {
  if (!panel) return html``;
  const t = panel.task, d = panel.draft;
  return html`<section class="card section" id="jarvis" aria-labelledby="jarvis-title">
    <p class="eyebrow">JARVIS · ${view.id}</p>
    <h2 id="jarvis-title" style="margin-top:0">${t ? t.title : 'No JARVIS task for you'}</h2>
    ${t ? html`<p>${t.detail}</p>${findingsList(t.findings)}` : html`<p class="muted">JARVIS has nothing for you on this case.</p>`}
    ${d ? html`<p class="small" style="margin-top:10px"><strong>${d.kindLabel}:</strong> ${d.subject} · ${statusPill(d.status)}
      ${panel.openDrafts ? html` · <a href="/jarvis#review">Review ${panel.openDrafts} draft${panel.openDrafts === 1 ? '' : 's'}</a>` : ''}</p>` : ''}
    <p class="small muted">${panel.status.online ? 'JARVIS online.' : 'JARVIS is offline. Cases continue; new emails and drafts wait.'} Demo queue · external delivery disabled.</p>
  </section>`;
}

/** "Submit v2 with this attachment": the emailed PDFs the supplier may choose instead of uploading a file. */
export function emailedChoice(list: any[], selected?: string): Raw {
  if (!list?.length) return html``;
  return html`<fieldset class="field"><legend>Or use a specification sheet you emailed</legend><div class="checks">
    <label class="check"><input type="radio" name="specification_document_id" value="" ${!selected ? raw('checked') : ''}> Do not use an emailed file</label>
    ${list.map((a) => html`<label class="check"><input type="radio" name="specification_document_id" value="${a.id}" ${selected === a.id ? raw('checked') : ''}>
      ${a.filename} · from your email "${a.subject}" · ${fmtDateTime(a.received_at)} · SHA-256 ${String(a.sha256).slice(0, 12)}…</label>`)}
  </div><span class="hint">JARVIS received it by (simulated) email and checked it. You still submit the revision yourself.</span></fieldset>`;
}
