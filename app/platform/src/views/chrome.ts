// Design stream: shared visual pieces of the restyle (logo mark, person chip, case progress rail).
// Styles in public/theme.css. Markup only; no business rules.
import { isActiveMembership, type Actor } from '../authz.js';
import { html, raw, type Raw } from './html.js';

export const logoMark = (): Raw => raw(`<span class="mark" aria-hidden="true"><svg width="18" height="20" viewBox="0 0 18 20" focusable="false"><path d="M9 1C9 1 2 9 2 13a7 7 0 0 0 14 0C16 9 9 1 9 1Z" fill="#ecd0a0"/><path d="M5.5 13.5a3.5 3.5 0 0 0 3.5 3.5" stroke="#0b4b4c" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg></span>`);

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

/** Signed-in person: initials, name and their own company (never another company's name). */
export function personChip(actor: Actor): Raw {
  const own = actor.memberships.find((m) => isActiveMembership(m));
  return html`<span class="me"><span class="avatar" aria-hidden="true">${initials(actor.fullName)}</span>
    <span class="me-text">${actor.fullName}${own ? html`<small>${own.organization_name}${own.job_title ? ` · ${own.job_title}` : ''}</small>` : ''}</span></span>`;
}

/** The case workflow from CLAUDE.md, in order. Short labels on purpose: the full status is in the badge. */
const STAGES: [status: string, label: string][] = [
  ['Request issued', 'Request'],
  ['Offer under review', 'Offers in'],
  ['Correction requested', 'Correction'],
  ['Revised offer under review', 'Revised offer'],
  ['Offer selected', 'Selected'],
  ['Buyer signature recorded', 'Buyer signed'],
  ['Contract signed', 'Countersigned'],
  ['Delivery confirmed', 'Delivered'],
  ['Invoice issued', 'Invoiced'],
  ['Payment confirmed', 'Paid'],
  ['Closed', 'Closed'],
];

/** Progress rail: done stages filled, the current one marked. An unknown status (an exception) marks none. */
export function caseRail(status: string): Raw {
  const at = STAGES.findIndex(([s]) => s === status);
  return html`<ol class="rail" aria-label="Case progress">${STAGES.map(([, label], i) => {
    const cls = at < 0 ? '' : i < at ? 'done' : i === at ? 'now' : '';
    return html`<li class="${cls}" ${i === at ? raw('aria-current="step"') : ''}>${label}${i < at ? html`<span class="visually-hidden"> (done)</span>` : ''}</li>`;
  })}</ol>`;
}
