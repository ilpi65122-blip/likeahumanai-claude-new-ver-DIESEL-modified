// JARVIS workspace (owner request, 2026-12-04: "make JARVIS look much more like" a daily CRM workspace).
// Layout only: a left menu with counts, a "Today" overview for the signed-in person, and a right-hand panel that explains
// the rules behind the screen. Every number and item comes from the same checked queue as before (services/jarvis.ts
// queueFor and services/cases.ts listMyCases), so nobody sees more than they did. The "Simulate as" bar, the guided
// scenarios and the reset exist only in the local demo (DEV_PREVIEW on this computer). Server-rendered, no JavaScript.
import type { Actor } from '../authz.js';
import { initials } from './chrome.js';
import { fmtDate, fmtDateTime, html, raw, type Raw } from './html.js';

export type JarvisView = 'today' | 'inbox' | 'drafts' | 'manual' | 'failures' | 'notifications' | 'deadlines' | 'sources';
/** Each menu item is its own page (owner request 2026-12-04: "their own tab, not scroll down"). */
export const VIEWS: Record<JarvisView, { path: string; title: string; operator?: boolean; about: string }> = {
  today: { path: '/jarvis', title: 'Today', about: 'Each person starts the day with one list: new emails and tasks, drafts that need their approval, and deadlines or missing evidence on their cases. Fixed rules, so every line can be explained.' },
  inbox: { path: '/jarvis/inbox', title: 'Inbox · tasks', about: 'Tasks JARVIS prepared from emails and case events: attachment checks, revision comparisons, evidence received. Each one lists its findings and the sources it read.' },
  drafts: { path: '/jarvis/drafts', title: 'Drafts / approval queue', about: 'Messages JARVIS drafted for a named reviewer. You can edit, approve or reject. Approving only queues the message; it never changes an offer or a case status.' },
  manual: { path: '/jarvis/manual', title: 'Manual review', operator: true, about: 'Unknown senders, emails without exactly one case ID and ambiguous attachments wait here. Nothing reaches a case until the operator links it.' },
  failures: { path: '/jarvis/failures', title: 'Delivery failures and retries', operator: true, about: 'Messages the provider refused or did not confirm. A retry first checks the provider’s receipts, so nothing is sent twice.' },
  notifications: { path: '/jarvis/notifications', title: 'All notifications', operator: true, about: 'Every approved message and what happened to it, attempt by attempt (simulated email).' },
  deadlines: { path: '/jarvis/deadlines', title: 'Deadlines and missing evidence', about: 'Reply deadlines, open delivery or payment exceptions, and evidence JARVIS found missing or different on your cases.' },
  sources: { path: '/jarvis/sources', title: 'Source documents', about: 'Emails and their original attachments, kept unchanged with a SHA-256 checksum.' },
};

export interface DemoAccount { id: string; name: string; label: string }
export interface WorkspaceCtx {
  /** YYYY-MM-DD: the app's "today" (DGT_TODAY or the real date). */
  today: string;
  /** listMyCases for this person (already filtered by access). */
  cases: any[];
  /** Local demo only. */
  demo?: { accounts: DemoAccount[]; scenario?: string; mailboxUrl: string };
}

const TZ = 'Europe/Amsterdam';

/** "Good morning" by the time in Rotterdam (DGT's office), on the app's date. */
function greeting(now = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }).format(now));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const clock = (now = new Date()) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(now);

const ICON = {
  mail: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5h12v9H2z M2 4l6 5 6-5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'),
  pen: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13l1-3.5L11 2.5l2.5 2.5L6.5 12z M9.5 4l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>'),
  eye: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>'),
  retry: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'),
  clock: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'),
  lock: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'),
  rule: raw('<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7v4M8 5v.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'),
};

const jpill = (kind: 'wait' | 'bad' | 'ok' | 'info', text: string, icon?: Raw) => html`<span class="jw-pill ${kind}">${icon ?? ''}${text}</span>`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const BAD_OUTCOMES = new Set(['not_found', 'problem', 'differs']);

/** Everything the Today screen counts, from the already-filtered queue and case list. */
export function todayModel(actor: Actor, qv: any, ctx: WorkspaceCtx) {
  const op = !!qv.operator;
  const drafts = qv.drafts.filter((d: any) => d.status === 'pending' && d.mine);
  const openTasks = qv.tasks.filter((t: any) => t.status === 'open');
  const evidence = openTasks.filter((t: any) => (t.findings ?? []).some((f: any) => BAD_OUTCOMES.has(f.outcome)));
  const manual = op ? qv.manualReview : [];
  const failures = op ? qv.failures : [];
  const sources = qv.emails.filter((e: any) => e.status !== 'manual_review');
  const caseItems: { caseId: string; title: string; text: string; kind: 'bad' | 'wait'; tag: string }[] = [];
  for (const c of ctx.cases) {
    if (c.scope !== 'case') continue;
    if (c.replyDeadline) {
      const overdue = c.replyDeadline < ctx.today;
      caseItems.push({ caseId: c.id, title: c.title, kind: overdue ? 'bad' : 'wait', tag: overdue ? `Overdue since ${fmtDate(c.replyDeadline)}` : `Replies due ${fmtDate(c.replyDeadline)}`, text: c.nextAction });
    }
    for (const e of c.openExceptions ?? []) {
      caseItems.push({ caseId: c.id, title: c.title, kind: 'bad', tag: e.kind === 'delivery' ? 'Delivery discrepancy open' : 'Payment shortfall open', text: `Reviewer: ${e.reviewer ?? 'not assigned'}. Closure stays blocked.` });
    }
    if (c.actionForMe && !c.replyDeadline) caseItems.push({ caseId: c.id, title: c.title, kind: 'wait', tag: 'Your turn', text: c.nextAction });
  }
  const today = drafts.length + openTasks.length + manual.length + failures.length + caseItems.length;
  return { op, drafts, openTasks, evidence, manual, failures, sources, caseItems, today };
}

export function sidebar(actor: Actor, m: ReturnType<typeof todayModel>, notifications: number, demo = false, view: JarvisView = 'today'): Raw {
  const own = actor.memberships.find((x) => x.status === 'active');
  const item = (v: JarvisView | '/desk', label: string, n?: number) =>
    html`<a href="${v === '/desk' ? '/desk' : VIEWS[v].path}" ${v === view ? raw('aria-current="page"') : ''}><span>${label}</span>${n ? html`<span class="jw-count">${n}</span>` : ''}</a>`;
  return html`<aside class="jw-side jw-panel" aria-label="JARVIS menu">
    <div class="jw-person"><span class="jw-avatar" aria-hidden="true">${initials(actor.fullName)}</span>
      <div><strong>${actor.fullName}</strong><small>${own ? `${own.job_title ?? 'Member'} · ${own.organization_name}` : ''}</small>
      <span class="jw-secure">${ICON.lock} Signed in · checked on every action</span></div></div>
    <nav class="jw-nav" aria-label="JARVIS sections">
      <p class="jw-group">Day</p>
      ${item('today', 'Today', m.today)}
      ${item('inbox', 'Inbox · tasks', m.openTasks.length)}
      <p class="jw-group">Review</p>
      ${item('drafts', 'Approval queue', m.drafts.length)}
      ${m.op ? item('manual', 'Manual review', m.manual.length) : ''}
      ${m.op ? html`<p class="jw-group">Delivery</p>${item('failures', 'Failures and retries', m.failures.length)}${item('notifications', 'All notifications', notifications)}` : ''}
      <p class="jw-group">Cases</p>
      ${item('deadlines', 'Deadlines and evidence', m.caseItems.length + m.evidence.length)}
      ${item('sources', 'Source documents', m.sources.length)}
      ${item('/desk', 'Trade desk')}
    </nav>
    <p class="jw-sidenote">Your role comes from the signed-in account and the server checks it on every action.${demo ? ' The “Simulate as” switch above exists only in the local demo.' : ''}</p>
  </aside>`;
}

function itemRow(n: number, title: Raw | string, meta: Raw | string, pills: Raw | string, actions: Raw | string): Raw {
  return html`<li class="jw-item"><span class="jw-num">${String(n).padStart(2, '0')}</span><div>
    <p class="jw-item-title">${title}</p>${pills ? html`<p class="jw-pills">${pills}</p>` : ''}<p class="jw-meta">${meta}</p>
    ${actions ? html`<p class="jw-actions">${actions}</p>` : ''}</div></li>`;
}

function card(id: string, title: string, badge: Raw | string, body: Raw, empty: string, wide = false): Raw {
  return html`<section class="jw-card jw-panel${wide ? ' wide' : ''}" aria-labelledby="${id}"><header><h3 id="${id}">${title}</h3>${badge}</header>
    ${body.value ? html`<ol class="jw-list">${body}</ol>` : html`<p class="jw-empty">${empty}</p>`}</section>`;
}

export function todayGrid(actor: Actor, qv: any, ctx: WorkspaceCtx, only?: 'deadlines'): Raw {
  const limit = only ? 1000 : 5;
  const m = todayModel(actor, qv, ctx);
  const first = actor.fullName.split(/\s+/)[0];
  const top = <T,>(list: T[], n = 3) => list.slice(0, n);

  const inbox = html`${top(m.openTasks).map((t: any, i: number) => itemRow(i + 1, html`${t.title}`,
    html`${t.case_id ?? 'No case'} · ${t.agent} agent · ${fmtDateTime(t.created_at)}`,
    (t.findings ?? []).some((f: any) => BAD_OUTCOMES.has(f.outcome)) ? jpill('bad', 'Evidence missing or different') : jpill('info', 'New'),
    html`<a class="btn gold jw-sm" href="/jarvis/inbox#task-${t.id}">Open</a>${t.case_id ? html`<a class="jw-btn" href="/cases/${t.case_id}">Open case</a>` : ''}`))}`;

  const drafts = html`${top(m.drafts).map((d: any, i: number) => itemRow(i + 1, html`${d.subject}`,
    html`${d.case_id} · ${d.kindLabel} · for ${d.audience_name} · drafted ${fmtDateTime(d.created_at)}`,
    jpill('wait', 'Waiting for your approval', ICON.clock),
    html`<a class="btn gold jw-sm" href="/jarvis/drafts#draft-${d.id}">Review draft</a>`))}`;

  const manual = html`${top(m.manual).map((e: any, i: number) => itemRow(i + 1, html`${e.subject || '(no subject)'}`,
    html`From ${e.from_address} · ${fmtDateTime(e.received_at)}${e.review_reason ? html`<br>Why here: ${e.review_reason}` : ''}`,
    jpill('wait', 'Not linked to any case', ICON.eye),
    html`<a class="btn gold jw-sm" href="/jarvis/manual#email-${e.id}">Link or dismiss</a>`))}`;

  const failures = html`${top(m.failures).map((n: any, i: number) => itemRow(i + 1, html`${n.subject}`,
    html`${n.case_id} · to ${n.recipient_name} · ${plural(Number(n.attempts), 'attempt')}${n.last_error ? html` · ${n.last_error}` : ''}`,
    jpill('bad', 'Delivery failed'),
    html`<a class="btn gold jw-sm" href="/jarvis/failures#notification-${n.id}">Retry</a>`))}`;

  const deadlines = html`${[...m.caseItems.map((c) => ({ ...c, task: null as any })), ...m.evidence.map((t: any) => ({ caseId: t.case_id, title: t.title, kind: 'bad' as const, tag: 'Missing or different evidence', text: t.detail, task: t }))]
    .slice(0, limit).map((c, i) => itemRow(i + 1, html`${c.caseId} · ${c.title}`, html`${c.text}`, jpill(c.kind, c.tag, c.kind === 'bad' ? undefined : ICON.clock),
      c.task ? html`<a class="btn gold jw-sm" href="/jarvis/inbox#task-${c.task.id}">See the findings</a>` : html`<a class="btn gold jw-sm" href="/cases/${c.caseId}">Open case</a>`))}`;

  const dlCount = m.caseItems.length + m.evidence.length;
  const dlBad = m.caseItems.filter((c) => c.kind === 'bad').length + m.evidence.length;

  const dlCard = card('jw-c-dead', 'Deadlines and missing evidence', dlCount ? jpill(dlBad ? 'bad' : 'wait', dlBad ? `${dlBad} need attention` : `${dlCount} due`) : jpill('ok', 'On track'), deadlines, 'No open deadlines, exceptions or missing evidence on your cases.', true);
  if (only) return html`<div class="jw-cards">${dlCard}</div>`;
  return html`<div class="jw-hello" id="today">
    <p class="jw-date">Today · ${longDate(ctx.today)}</p>
    <h1>${greeting()}, ${first}</h1>
    <p class="jw-sub">${clock()} Rotterdam time. JARVIS sorted your day by fixed rules from recorded data; it updates as you work.</p>
    <p class="jw-chips">
      <span class="jw-pill info">${ICON.rule}Rule-based, no outside AI</span>
      <a class="jw-chip" href="/jarvis/inbox">${ICON.mail}${plural(m.openTasks.length, 'new task')} in the inbox</a>
      <a class="jw-chip" href="/jarvis/drafts">${ICON.pen}${plural(m.drafts.length, 'draft')} to approve</a>
      ${m.op ? html`<a class="jw-chip" href="/jarvis/manual">${ICON.eye}${plural(m.manual.length, 'email')} for manual review</a>
        <a class="jw-chip" href="/jarvis/failures">${ICON.retry}${plural(m.failures.length, 'failed delivery', 'failed deliveries')}</a>` : ''}
    </p>
  </div>
  <div class="jw-cards">
    ${card('jw-c-inbox', 'New emails and tasks', m.openTasks.length ? jpill('wait', `${m.openTasks.length} waiting`, ICON.clock) : jpill('ok', 'All read'), inbox, 'Nothing new. JARVIS hands each email over within seconds.')}
    ${card('jw-c-drafts', 'Drafts awaiting your approval', m.drafts.length ? jpill('wait', `${m.drafts.length} to approve`, ICON.pen) : jpill('ok', 'None waiting'), drafts, 'No drafts are waiting for you. Nothing is sent without a person’s approval.')}
    ${m.op ? card('jw-c-manual', 'Manual review', m.manual.length ? jpill('bad', `${m.manual.length} unlinked`) : jpill('ok', 'Clear'), manual, 'No unknown senders or unclear emails.') : ''}
    ${m.op ? card('jw-c-fail', 'Delivery failures and retries', m.failures.length ? jpill('bad', `${m.failures.length} failed`) : jpill('ok', 'All delivered'), failures, 'No failed deliveries. Retries never send twice.') : ''}
    ${dlCard}
  </div>`;
}

/** The heading of a section page: where you are, what the page shows, a way back to Today. */
export function sectionHead(view: JarvisView, count?: number): Raw {
  const v = VIEWS[view];
  return html`<div class="jw-hello jw-section-head">
    <p class="jw-date"><a href="/jarvis">JARVIS</a> · ${v.title}</p>
    <h1>${v.title}${count !== undefined ? html` <span class="jw-h1count">${count}</span>` : ''}</h1>
    <p class="jw-sub">${v.about}</p>
  </div>`;
}

/* Guided scenarios: the order to click things in the local demo. Steps only; nothing runs by itself. */
const SCENARIOS: Record<string, { title: string; as: string; steps: string[] }> = {
  'spec-email': { title: 'A supplier emails the missing specification sheet', as: 'usr_leon', steps: [
    'Simulate as Leon (supplier).',
    'Open the JARVIS mailbox page and drop sample (a). JARVIS hands it to the platform within seconds.',
    'The email appears under Source documents, matched to DGT-2027-027 because the sender is a named account with access.',
    'JARVIS checks the PDF (readable, case ID, sulfur limit, quantity) and prepares a task and a draft for Leon.',
    'Leon submits the next revision himself with the emailed file. JARVIS never changes an offer.',
    'Simulate as Mara (buyer) to see the revised offer and the comparison.' ] },
  'unknown-sender': { title: 'An unknown sender writes in', as: 'usr_iris', steps: [
    'On the JARVIS mailbox page, drop sample (b) or (c).',
    'Simulate as Iris (operator). The email waits under Manual review with the reason.',
    'Link it to a case and a named sender, or dismiss it with a reason. Nothing reaches a case until you decide.' ] },
  'approve-draft': { title: 'Approve a draft message', as: 'usr_mara', steps: [
    'Simulate as Mara (buyer). Her correction request draft waits under Drafts to approve.',
    'Edit the text if you like, then approve. At that moment the platform checks again that the recipient still has access.',
    'JARVIS delivers it to the simulated sent folder only. Check it on the mailbox page.' ] },
  'delivery-retry': { title: 'A delivery fails and is retried safely', as: 'usr_iris', steps: [
    'On the JARVIS mailbox page, set the outgoing switch to “Refuse every message”.',
    'Approve a draft (for example as Mara). JARVIS tries, waits longer each time, then gives up.',
    'Simulate as Iris (operator). The message is under Failures and retries with each attempt.',
    'Set the switch back to Normal and press Retry delivery. JARVIS checks the provider’s receipts first, so it is sent once.' ] },
  'offline': { title: 'JARVIS is offline', as: 'usr_mara', steps: [
    'Close the JARVIS window on your PC.',
    'The badge here says JARVIS is offline. The trade desk and every case keep working.',
    'Start JARVIS again (npm run jarvis). Waiting events are handled once, never twice.' ] },
};

export function simulateBar(actor: Actor, ctx: WorkspaceCtx, view: JarvisView = 'today'): Raw {
  const d = ctx.demo;
  if (!d) return html``;
  const sc = d.scenario ? SCENARIOS[d.scenario] : undefined;
  return html`<div class="jw-top" role="region" aria-label="Local demo controls">
    <div class="jw-sim"><p class="jw-label">Simulate as <span class="sim">Local demo only</span></p>
      <form method="post" action="/dev/simulate-as" class="jw-seg"><input type="hidden" name="_csrf" value="${actor.csrfToken}">
        ${d.scenario ? html`<input type="hidden" name="scenario" value="${d.scenario}">` : ''}<input type="hidden" name="view" value="${view}">
        ${d.accounts.map((a) => html`<button type="submit" name="user_id" value="${a.id}" class="${a.id === actor.userId ? 'on' : sc?.as === a.id ? 'hint' : ''}" ${a.id === actor.userId ? raw('aria-pressed="true"') : raw('aria-pressed="false"')}>${a.name.split(' ')[0]}<small>${a.label}</small></button>`)}
      </form></div>
    <div class="jw-scen"><p class="jw-label">Guided scenario</p>
      <form method="get" action="${VIEWS[view].path}" class="jw-scen-form"><label class="visually-hidden" for="jw-scenario">Choose a scenario</label>
        <select id="jw-scenario" name="scenario"><option value="">Choose a scenario…</option>
          ${Object.entries(SCENARIOS).map(([k, s]) => html`<option value="${k}" ${k === d.scenario ? raw('selected') : ''}>${s.title}</option>`)}</select>
        <button class="jw-btn" type="submit">Show steps</button></form></div>
    <details class="jw-reset"><summary class="jw-btn">Reset simulation</summary>
      <form method="post" action="/dev/reset" class="jw-reset-form"><input type="hidden" name="_csrf" value="${actor.csrfToken}">
        <p>Puts every fictional record on this computer back to the start (cases, emails, drafts, messages). You stay signed in as ${actor.fullName}.</p>
        <label><input type="checkbox" name="confirm" value="yes" required> Yes, start the demo again</label>
        <button class="btn danger jw-sm" type="submit">Reset the demo data</button></form></details>
  </div>`;
}

export function explainer(qv: any, ctx: WorkspaceCtx, statusBadge: Raw, view: JarvisView = 'today'): Raw {
  const op = !!qv.operator;
  const sc = ctx.demo?.scenario ? SCENARIOS[ctx.demo.scenario] : undefined;
  return html`<aside class="jw-explain jw-panel" aria-label="How this screen works">
    ${sc ? html`<p class="jw-h">Guided scenario</p><p class="jw-tag">${sc.title}</p>
      <ol class="jw-steps">${sc.steps.map((s) => html`<li>${s}</li>`)}</ol>
      ${ctx.demo ? html`<p class="jw-small">Mailbox page: <a href="${ctx.demo.mailboxUrl}">${ctx.demo.mailboxUrl.replace(/^https?:\/\//, '')}</a> (start JARVIS first)</p>` : ''}
      <hr>` : ''}
    <p class="jw-h">How this page works · ${VIEWS[view].title}</p>
    <p class="jw-tag">JARVIS · VPS 2 · humans decide</p>
    ${statusBadge}
    <p>${view === 'today' ? `Each person starts the day with one list: new emails and tasks, drafts that need their approval${op ? ', emails nobody could match and failed deliveries' : ''}, and deadlines or missing evidence on their cases. Fixed rules, so every line can be explained.` : VIEWS[view].about}</p>
    <p class="jw-h">Rules the platform enforces</p>
    <ul class="jw-rules">
      <li>JARVIS has no database access. It reads and writes only through the scoped service API with its own token.</li>
      <li>A draft is sent only after its named reviewer approves it. At approval the recipient’s access is checked again.</li>
      <li>Unknown senders, emails without exactly one case ID and unreadable attachments go to manual review.</li>
      <li>Suppliers never see a rival’s offer, email or attachment. You see only items on your own cases.</li>
      <li>A retry first checks the provider’s receipts, so a message is never sent twice.</li>
    </ul>
    <p class="jw-h">JARVIS never</p>
    <ul class="jw-rules never"><li>awards an offer, signs, accepts delivery or confirms payment</li><li>admits a company or changes bank details</li><li>sends a real email (this is a simulation)</li></ul>
    <p class="jw-h">Data on this screen</p>
    <dl class="jw-data"><dt>Tasks and drafts</dt><dd>Database</dd><dt>Emails and attachments</dt><dd>Database · SHA-256</dd><dt>Approvals</dt><dd>Database · audit</dd><dt>Email in and out</dt><dd class="sim-dd">Simulated</dd></dl>
    <p class="jw-h">Decisions still open</p>
    <p class="jw-small">Real mailbox, WhatsApp and Telegram stay off until you switch them on in the chat.</p>
  </aside>`;
}

export const SCENARIO_KEYS = Object.keys(SCENARIOS);
