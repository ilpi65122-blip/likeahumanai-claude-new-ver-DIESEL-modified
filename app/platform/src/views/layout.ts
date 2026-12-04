import { isActiveMembership, isOperator, type Actor } from '../authz.js';
import { html, raw, type Raw } from './html.js';
import { logoMark, personChip } from './chrome.js';

export interface PageOpts {
  title: string;
  actor?: Actor | null;
  current?: string;
  flash?: { kind: 'ok' | 'bad'; text: string } | null;
  devPreview?: boolean;
  hero?: Raw;
  /** Full-width workspace (JARVIS). */
  wide?: boolean;
}

function nav(actor: Actor | null | undefined, current: string | undefined, devPreview: boolean) {
  const link = (href: string, label: string) =>
    html`<a href="${href}" ${current === href ? raw('aria-current="page"') : ''}>${label}</a>`;
  if (!actor) {
    return html`<nav aria-label="Public">${link('/', 'Home')}${link('/apply', 'Request access')}${link('/signin', 'Partner sign-in')}${devPreview ? link('/dev/outbox', 'Local message preview') : ''}</nav>`;
  }
  const op = isOperator(actor, 'admission.review');
  const ownOrg = actor.memberships.find((m) => isActiveMembership(m) && !m.is_operator_org);
  return html`<nav aria-label="Private workspace">
    ${link('/desk', 'Trade desk')}
    ${actor.memberships.some(isActiveMembership) ? link('/jarvis', 'JARVIS') : ''}
    ${op ? link('/admin/applications', 'Applications') : ''}
    ${op ? link('/admin/companies', 'Partner CRM') : ownOrg ? link(`/company/${ownOrg.organization_id}`, 'Company') : ''}
    ${op ? link('/admin/invitations', 'Invitations') : ''}
    ${op ? link('/admin/audit', 'Audit history') : ''}
    ${devPreview ? link('/dev/outbox', 'Message preview') : ''}
    ${personChip(actor)}
    <form method="post" action="/signout"><input type="hidden" name="_csrf" value="${actor.csrfToken}"><button class="linkbtn" type="submit">Sign out</button></form>
  </nav>`;
}

export function page(body: Raw, o: PageOpts): string {
  const devPreview = o.devPreview ?? false;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title} | Diesel Global Trading 2027</title>
<link rel="stylesheet" href="/static/app.css">
<link rel="stylesheet" href="/static/motion.css">
<link rel="stylesheet" href="/static/theme.css">
<link rel="stylesheet" href="/static/cinema.css">
<link rel="stylesheet" href="/static/night.css">
<link rel="stylesheet" href="/static/jarvis.css">
<script src="/static/spotlight.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead"><div class="wrap">
  <a class="brand" href="${o.actor ? '/desk' : '/'}">${logoMark()}<span>DIESEL GLOBAL TRADING<small>Partner edition · 2027 · pilot with fictional data</small></span></a>
  ${nav(o.actor, o.current, devPreview)}
</div></header>
${o.hero ?? ''}
<main id="main"><div class="wrap${o.wide ? ' wide' : ''}">
${o.flash ? html`<div class="flash ${o.flash.kind}" role="status">${o.flash.text}</div>` : ''}
${body}
</div></main>
<footer class="site"><div class="wrap">
  Diesel Global Trading 2027 · Milestone 4 pilot build · all people, companies, prices and dates are fictional.
  Live messaging, payments and deployment are switched off: messages appear only in the local preview, and JARVIS email is simulated.
</div></footer>
</body>
</html>`.value;
}

export const pill = (status: string) => html`<span class="pill ${status}">${status.charAt(0).toUpperCase() + status.slice(1)}</span>`;
