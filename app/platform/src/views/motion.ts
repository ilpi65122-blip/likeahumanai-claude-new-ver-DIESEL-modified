// Design stream: the four DGT motion styles (route map, offer teardown, revision wipe, partner globe).
// Pure CSS and SVG (the page CSP blocks scripts). Styles live in public/motion.css.
// Every animation ends in a complete still picture and is switched off under prefers-reduced-motion.
// The moving pictures are decorative copies of facts already in the page text, so each stage is aria-hidden
// and carries a plain-text summary beside it.
import { fmtDate, fmtNumber, html, type Raw } from './html.js';

const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const ROUTE = 'M60 380 C 180 360 250 300 330 290 S 470 250 520 200 S 600 150 655 140';

/** Style 1 · Route map: the cargo's route drawn to its destination, delivery facts landing on arrival. */
export function routeMap(t: { destination: string; windowFrom: unknown; windowTo: unknown; quantity: unknown; settlement?: string }): Raw {
  const window = `${fmtDate(day(t.windowFrom))} to ${fmtDate(day(t.windowTo))}`;
  return html`<figure class="mo-route" aria-labelledby="mo-route-cap">
    <div class="mo-stage" aria-hidden="true">
      <svg viewBox="0 0 800 500" preserveAspectRatio="xMaxYMid slice" focusable="false">
        <path class="mo-grat" d="M0 100H800M0 200H800M0 300H800M0 400H800M120 0V500M280 0V500M440 0V500M600 0V500M760 0V500"/>
        <path class="mo-land" d="M0 0H360C350 40 372 70 350 100C330 130 360 160 340 200C322 232 300 250 262 262C220 274 160 270 110 290C70 306 30 300 0 312Z"/>
        <path class="mo-land" d="M800 0V500H560C590 470 600 430 640 400C670 378 690 340 676 300C664 262 690 220 700 180C706 150 680 120 700 90C716 60 700 30 720 0Z"/>
        <path class="mo-land" d="M0 420C60 410 120 440 200 450C280 460 330 500 330 500H0Z"/>
        <path class="mo-route-ghost" d="${ROUTE}"/>
        <path class="mo-route-line" d="${ROUTE}"/>
        <circle cx="60" cy="380" r="5" fill="#a9c8c1"/>
        <text x="74" y="404" class="mo-label mo-soft mo-static">Loading port · to be confirmed</text>
        <circle class="mo-pulse" cx="655" cy="140" r="12"/>
        <circle cx="655" cy="140" r="7" fill="#ecd0a0" stroke="#0b292e" stroke-width="2"/>
        <text x="645" y="118" text-anchor="end" class="mo-label mo-late">${t.destination}</text>
        <g class="mo-ship"><path d="M-14 -5H8L15 0L8 5H-14Z" fill="#fdfcf7"/><rect x="-11" y="-3" width="6" height="6" fill="#bd733c"/></g>
      </svg>
      <div class="mo-mapcard"><b>Delivery to ${t.destination}</b>Window ${window}<br><span>${fmtNumber(t.quantity)} t · ${t.settlement ?? 'Awaiting delivery'}</span></div>
    </div>
    <figcaption id="mo-route-cap" class="small">Route to ${t.destination}, delivery window ${window}. The route line is illustrative until the loading terminal is agreed.</figcaption>
  </figure>`;
}

interface Rev { label: string; price: unknown; currency: string; priceUnit?: string; deliveryBasis: string; freight: string; validUntil: unknown;
  paymentTerms: string; specificationDocumentId?: string | null; selectable?: boolean; blockedReason?: string; expired?: boolean }

/** Style 2 · Offer teardown: one revision opened into numbered callouts, ending on what decides selection. */
export function offerTeardown(company: string, r: Rev, quantity: unknown): Raw {
  const total = Number(r.price) * Number(quantity);
  const decisive = r.selectable
    ? { title: 'Can be selected', text: 'Complete revision with its specification sheet', cls: 'ok' }
    : { title: 'Blocks selection', text: r.blockedReason ?? 'Incomplete revision', cls: 'bad' };
  return html`<figure class="mo-tear">
    <div class="mo-stage" aria-hidden="true"><div class="mo-tear-grid">
      <div class="mo-notes l">
        <div class="mo-note d1"><strong>1 · Price</strong>${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'} × ${fmtNumber(quantity)} t = ${r.currency} ${fmtNumber(total)}</div>
        <div class="mo-note d2"><strong>2 · Delivery basis</strong>${r.deliveryBasis}, freight ${r.freight}</div>
      </div>
      <div class="mo-ocard">
        <b>${company} · ${r.label}</b>
        <div class="mo-price"><span class="mo-mk d1">1</span>${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'}</div>
        <div class="mo-row"><span><span class="mo-mk d2">2</span>Delivery</span><span>${r.deliveryBasis}</span></div>
        <div class="mo-row"><span><span class="mo-mk d3">3</span>Valid until</span><span>${fmtDate(r.validUntil)}</span></div>
        <div class="mo-row"><span><span class="mo-mk d4">4</span>Spec sheet</span><span class="${r.specificationDocumentId ? 'mo-good' : 'mo-bad'}">${r.specificationDocumentId ? 'Attached' : 'Missing'}</span></div>
      </div>
      <div class="mo-notes r">
        <div class="mo-note d3"><strong>3 · Validity</strong>${r.expired ? 'Expired' : `Open until ${fmtDate(r.validUntil)}`} · ${r.paymentTerms}</div>
        <div class="mo-note d4 ${decisive.cls}"><strong>4 · ${decisive.title}</strong>${decisive.text}</div>
      </div>
    </div></div>
  </figure>`;
}

/** Style 3 · Revision wipe: the previous and current revision in one frame, a gold line sweeping between them. */
export function revisionWipe(company: string, prev: Rev, cur: Rev): Raw {
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const price = (r: Rev) => `${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'}`;
  const rows = (r: Rev, mark: boolean) => html`
    <div class="mo-row"><span>Price</span><span>${price(r)}${mark && same(price(prev), price(cur)) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row"><span>Delivery</span><span>${r.deliveryBasis}${mark && same(prev.deliveryBasis, cur.deliveryBasis) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row"><span>Valid until</span><span>${fmtDate(r.validUntil)}${mark && same(day(prev.validUntil), day(cur.validUntil)) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row"><span>Specification sheet</span><span class="${r.specificationDocumentId ? 'mo-good' : 'mo-bad'}">${r.specificationDocumentId ? 'Attached (PDF)' : 'Missing'}</span></div>`;
  const changed = [
    !same(price(prev), price(cur)) && `price ${price(prev)} → ${price(cur)}`,
    !same(prev.deliveryBasis, cur.deliveryBasis) && 'delivery basis',
    !same(day(prev.validUntil), day(cur.validUntil)) && `validity → ${fmtDate(cur.validUntil)}`,
    !prev.specificationDocumentId && cur.specificationDocumentId && 'specification sheet attached',
  ].filter(Boolean);
  return html`<figure class="mo-wipe">
    <div class="mo-stage" aria-hidden="true">
      <div class="mo-layer before"><div class="mo-rev"><div class="mo-h"><b>${company}</b><span class="mo-vt v1">${prev.label} · kept</span></div>${rows(prev, false)}</div></div>
      <div class="mo-layer after"><div class="mo-rev"><div class="mo-h"><b>${company}</b><span class="mo-vt v2">${cur.label} · current</span></div>${rows(cur, true)}</div></div>
      <span class="mo-cap l">Before · ${prev.label}</span><span class="mo-cap r">After · ${cur.label}</span>
      <div class="mo-handle"></div>
    </div>
    <figcaption class="small">What changed from ${prev.label} to ${cur.label}: ${changed.length ? changed.join(', ') : 'no term changed'}. ${prev.label} is kept unchanged.</figcaption>
  </figure>`;
}

/** Style 4 · Partner globe: a slowly turning globe with the admitted roles linked to the DGT workspace.
 *  Public page: roles only, never company names (company records stay private). */
export function partnerGlobe(): Raw {
  const node = (x: number, y: number, name: string, sub: string, delay: number, end = false) => html`
    <circle class="mo-node" cx="${x}" cy="${y}" r="6" fill="#fdfcf7" style="animation-delay:${delay}s"/>
    <text class="mo-label mo-late" x="${end ? x - 12 : x + 12}" y="${y - 2}" ${end ? html`text-anchor="end"` : ''} style="animation-delay:${delay + 0.1}s">${name}</text>
    <text class="mo-label mo-soft mo-late" x="${end ? x - 12 : x + 12}" y="${y + 14}" ${end ? html`text-anchor="end"` : ''} style="animation-delay:${delay + 0.1}s">${sub}</text>`;
  return html`<figure class="mo-globe" aria-labelledby="mo-globe-cap">
    <div class="mo-stage" aria-hidden="true">
      <svg viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet" focusable="false">
        <defs>
          <radialGradient id="mo-sea" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#1c6064"/><stop offset="1" stop-color="#0a2a2e"/></radialGradient>
          <radialGradient id="mo-shade" cx="35%" cy="30%" r="80%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
          <clipPath id="mo-disc"><circle cx="400" cy="250" r="170"/></clipPath>
          <g id="mo-lands" fill="#2f7f78" opacity=".85">
            <path d="M40 150c30-30 90-40 120-10s10 70-20 90-40 60-80 40-50-90-20-120z"/>
            <path d="M210 110c40-20 110 0 120 40s-40 40-50 80-60 30-80 0 0-100 10-120z"/>
            <path d="M150 300c30-10 70 10 70 50s-30 70-60 60-40-100-10-110z"/>
            <path d="M290 260c30 0 50 30 40 60s-40 30-50 0 0-60 10-60z"/>
          </g>
        </defs>
        <circle cx="400" cy="250" r="170" fill="url(#mo-sea)"/>
        <g clip-path="url(#mo-disc)">
          <g class="mo-spin"><use href="#mo-lands" x="230"/><use href="#mo-lands" x="630"/><use href="#mo-lands" x="1030"/></g>
          <g fill="none" stroke="#2c6a6b" stroke-width="1" opacity=".7">
            <ellipse cx="400" cy="250" rx="170" ry="40"/><ellipse cx="400" cy="250" rx="170" ry="110"/><path d="M230 250H570"/>
            <ellipse cx="400" cy="250" rx="60" ry="170"/><ellipse cx="400" cy="250" rx="125" ry="170"/><path d="M400 80V420"/>
          </g>
        </g>
        <circle cx="400" cy="250" r="170" fill="url(#mo-shade)"/>
        <circle cx="400" cy="250" r="170" fill="none" stroke="#3f8a84" stroke-width="1.5"/>
        <path class="mo-arc" style="animation-delay:.6s" d="M440 190Q520 120 600 140"/>
        <path class="mo-arc" style="animation-delay:.9s" d="M440 190Q500 260 610 330"/>
        <path class="mo-arc" style="animation-delay:1.2s" d="M440 190Q330 110 210 130"/>
        <path class="mo-arc" style="animation-delay:1.5s" d="M440 190Q300 300 200 350"/>
        <circle class="mo-node" cx="440" cy="190" r="9" fill="#ecd0a0" stroke="#0b292e" stroke-width="2" style="animation-delay:.3s"/>
        <text class="mo-label mo-late" x="456" y="184" style="animation-delay:.4s">DGT workspace</text>
        ${node(600, 140, 'Buyers', 'admitted companies', 1.9)}
        ${node(610, 330, 'Suppliers', 'invited to quote', 2.1)}
        ${node(210, 130, 'Seller finance', 'invoices, receipts', 2.3, true)}
        ${node(200, 350, 'Brokers', 'introductions only', 2.5, true)}
      </svg>
    </div>
    <figcaption id="mo-globe-cap" class="small">Only companies admitted by a DGT operator join the network. Positions are symbolic.</figcaption>
  </figure>`;
}
