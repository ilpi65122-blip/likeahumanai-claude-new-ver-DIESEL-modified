// Design stream: the four DGT motion styles, cinematic 3D version (route flyover, exploded offer,
// revision sheets, wireframe globe). Pure CSS 3D and SVG: the page CSP blocks scripts.
// Styles live in public/motion.css. Every animation ends in a complete still picture and is switched
// off under prefers-reduced-motion. The moving pictures repeat facts already in the page text, so each
// stage is aria-hidden and carries a plain-text caption.
import { fmtDate, fmtNumber, html, type Raw } from './html.js';

const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));
const ROUTE = 'M60 400 C 180 380 250 320 330 300 S 470 250 520 200 S 600 150 655 140';

/** Style 1 · Route flyover: a tilted map plane, the camera pushing in along the drawn route to a beacon. */
export function routeMap(t: { destination: string; windowFrom: unknown; windowTo: unknown; quantity: unknown; settlement?: string }): Raw {
  const window = `${fmtDate(day(t.windowFrom))} to ${fmtDate(day(t.windowTo))}`;
  return html`<figure class="mo-route" aria-labelledby="mo-route-cap">
    <div class="mo-stage" aria-hidden="true">
      <div class="mo-sky"></div>
      <div class="mo-cam"><div class="mo-plane">
        <svg viewBox="0 0 800 500" focusable="false">
          <defs>
            <linearGradient id="mo-sea-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c3236"/><stop offset="1" stop-color="#071d21"/></linearGradient>
            <linearGradient id="mo-route-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#bd733c"/><stop offset="1" stop-color="#ffe2a8"/></linearGradient>
          </defs>
          <rect width="800" height="500" fill="url(#mo-sea-g)"/>
          <path class="mo-grat" d="M0 50H800M0 100H800M0 150H800M0 200H800M0 250H800M0 300H800M0 350H800M0 400H800M0 450H800M80 0V500M160 0V500M240 0V500M320 0V500M400 0V500M480 0V500M560 0V500M640 0V500M720 0V500"/>
          <path class="mo-land" d="M0 0H360C350 40 372 70 350 100C330 130 360 160 340 200C322 232 300 250 262 262C220 274 160 270 110 290C70 306 30 300 0 312Z"/>
          <path class="mo-land" d="M800 0V500H560C590 470 600 430 640 400C670 378 690 340 676 300C664 262 690 220 700 180C706 150 680 120 700 90C716 60 700 30 720 0Z"/>
          <path class="mo-land" d="M0 440C60 430 120 455 200 465C280 475 330 500 330 500H0Z"/>
          <path class="mo-route-ghost" d="${ROUTE}"/>
          <path class="mo-route-glow" d="${ROUTE}"/>
          <path class="mo-route-line" d="${ROUTE}"/>
          <circle cx="60" cy="400" r="6" fill="#a9c8c1"/>
          <circle class="mo-ripple" cx="655" cy="140" r="14"/>
          <circle class="mo-ripple r2" cx="655" cy="140" r="14"/>
          <circle cx="655" cy="140" r="8" fill="#ecd0a0"/>
          <g class="mo-ship"><path d="M-16 -6H9L17 0L9 6H-16Z" fill="#fdfcf7"/><rect x="-12" y="-3.5" width="7" height="7" fill="#bd733c"/></g>
        </svg>
        <div class="mo-beacon" style="left:81.9%;top:28%"><span>${t.destination}</span></div>
        <div class="mo-beacon small" style="left:7.5%;top:80%"><span>Loading port · TBC</span></div>
      </div></div>
      <div class="mo-fog"></div>
      <div class="mo-mapcard"><b>Delivery to ${t.destination}</b>Window ${window}<br><span>${fmtNumber(t.quantity)} t · ${t.settlement ?? 'Awaiting delivery'}</span></div>
      <div class="mo-hud"><i></i>ROUTE · ILLUSTRATIVE</div>
    </div>
    <figcaption id="mo-route-cap" class="small">Route to ${t.destination}, delivery window ${window}. The route line is illustrative until the loading terminal is agreed.</figcaption>
  </figure>`;
}

interface Rev { label: string; price: unknown; currency: string; priceUnit?: string; deliveryBasis: string; freight: string; validUntil: unknown;
  paymentTerms: string; specificationDocumentId?: string | null; selectable?: boolean; blockedReason?: string; expired?: boolean }

/** Style 2 · Exploded offer: the card tips into isometric space, its terms lift apart as layers, then settle. */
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
      <div class="mo-iso"><div class="mo-stack">
        <div class="mo-slab base"></div>
        <div class="mo-slab l1"><b>${company} · ${r.label}</b><span class="mo-price"><span class="mo-mk">1</span>${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'}</span></div>
        <div class="mo-slab l2"><span><span class="mo-mk">2</span>Delivery</span><span>${r.deliveryBasis}</span></div>
        <div class="mo-slab l3"><span><span class="mo-mk">3</span>Valid until</span><span>${fmtDate(r.validUntil)}</span></div>
        <div class="mo-slab l4 ${r.specificationDocumentId ? 'good' : 'bad'}"><span><span class="mo-mk">4</span>Spec sheet</span><span>${r.specificationDocumentId ? 'Attached' : 'Missing'}</span></div>
      </div></div>
      <div class="mo-notes r">
        <div class="mo-note d3"><strong>3 · Validity</strong>${r.expired ? 'Expired' : `Open until ${fmtDate(r.validUntil)}`} · ${r.paymentTerms}</div>
        <div class="mo-note d4 ${decisive.cls}"><strong>4 · ${decisive.title}</strong>${decisive.text}</div>
      </div>
    </div></div>
  </figure>`;
}

/** Style 3 · Revision sheets: the earlier revision recedes into depth, the current one flies forward and is scanned. */
export function revisionWipe(company: string, prev: Rev, cur: Rev): Raw {
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  const price = (r: Rev) => `${r.currency} ${fmtNumber(r.price)}/${r.priceUnit ?? 't'}`;
  const rows = (r: Rev, mark: boolean) => html`
    <div class="mo-row"><span>Price</span><span>${price(r)}${mark && same(price(prev), price(cur)) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row"><span>Delivery</span><span>${r.deliveryBasis}${mark && same(prev.deliveryBasis, cur.deliveryBasis) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row"><span>Valid until</span><span>${fmtDate(r.validUntil)}${mark && same(day(prev.validUntil), day(cur.validUntil)) ? html`<em>unchanged</em>` : ''}</span></div>
    <div class="mo-row ${mark && !prev.specificationDocumentId && r.specificationDocumentId ? 'changed' : ''}"><span>Specification sheet</span><span class="${r.specificationDocumentId ? 'mo-good' : 'mo-bad'}">${r.specificationDocumentId ? 'Attached (PDF)' : 'Missing'}</span></div>`;
  const changed = [
    !same(price(prev), price(cur)) && `price ${price(prev)} → ${price(cur)}`,
    !same(prev.deliveryBasis, cur.deliveryBasis) && 'delivery basis',
    !same(day(prev.validUntil), day(cur.validUntil)) && `validity → ${fmtDate(cur.validUntil)}`,
    !prev.specificationDocumentId && cur.specificationDocumentId && 'specification sheet attached',
  ].filter(Boolean);
  return html`<figure class="mo-wipe">
    <div class="mo-stage" aria-hidden="true"><div class="mo-sheets">
      <div class="mo-sheet before"><div class="mo-h"><b>${company}</b><span class="mo-vt v1">${prev.label} · kept</span></div>${rows(prev, false)}</div>
      <div class="mo-sheet after"><div class="mo-h"><b>${company}</b><span class="mo-vt v2">${cur.label} · current</span></div>${rows(cur, true)}<i class="mo-scan"></i></div>
    </div>
    <span class="mo-cap l">${prev.label} → ${cur.label}</span><span class="mo-cap r">${changed.length} change${changed.length === 1 ? '' : 's'}</span></div>
    <figcaption class="small">What changed from ${prev.label} to ${cur.label}: ${changed.length ? changed.join(', ') : 'no term changed'}. ${prev.label} is kept unchanged.</figcaption>
  </figure>`;
}

/** Style 4 · Partner globe: a CSS 3D wireframe sphere turning, role nodes riding it, tankers on orbits.
 *  Public page: roles only, never company names (company records stay private). */
export function partnerGlobe(): Raw {
  const meridians = Array.from({ length: 12 }, (_, i) => i * 15);
  const lats = [-60, -30, 0, 30, 60];
  const nodes: [lon: number, lat: number, cls: string][] = [
    [20, 25, 'hub'], [95, 40, 'buy'], [170, -10, 'sup'], [250, 30, 'fin'], [320, -35, 'brk'], [130, -45, 'sup'], [210, 55, 'buy'],
  ];
  return html`<figure class="mo-globe" aria-labelledby="mo-globe-cap">
    <div class="mo-stage" aria-hidden="true">
      <div class="mo-atmo"></div>
      <div class="mo-world"><div class="mo-sphere">
        ${meridians.map((d) => html`<i class="mo-mer" style="transform:rotateY(${d}deg)"></i>`)}
        ${lats.map((l) => html`<i class="mo-lat" style="transform:translateY(${(-Math.sin((l * Math.PI) / 180) * 50).toFixed(2)}%) rotateX(90deg) scale(${Math.cos((l * Math.PI) / 180).toFixed(3)})"></i>`)}
        ${nodes.map(([lon, lat, cls]) => html`<b class="mo-dot ${cls}" style="transform:rotateY(${lon}deg) rotateX(${lat}deg) translateZ(var(--R))"></b>`)}
      </div>
      <div class="mo-orbit o1"><i class="mo-tanker"></i></div>
      <div class="mo-orbit o2"><i class="mo-tanker"></i></div></div>
      <ul class="mo-legend">
        <li class="hub">DGT workspace</li><li class="buy">Buyers</li><li class="sup">Suppliers</li><li class="fin">Seller finance</li><li class="brk">Brokers</li>
      </ul>
    </div>
    <figcaption id="mo-globe-cap" class="small">Only companies admitted by a DGT operator join the network. Positions are symbolic.</figcaption>
  </figure>`;
}
