// Design stream: cursor spotlight and card tilt (owner requests, 2026-12-04). Decoration only: it writes the pointer
// position into CSS variables and never reads or sends page data. Without this file (scripts blocked,
// touch screens, reduced motion) the pages look and work the same, just without the light.
(() => {
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  if (!fine.matches || calm.matches) return;
  const root = document.documentElement;
  const SURF = '.card, .fig, .steps li, .table-wrap, .mo-stage, .casehead, .pass3d';
  let x = 0, y = 0, queued = false, lit = null;
  const paint = () => {
    queued = false;
    root.style.setProperty('--mx', x + 'px');
    root.style.setProperty('--my', y + 'px');
    if (lit) {
      const r = lit.getBoundingClientRect();
      lit.style.setProperty('--sx', (x - r.left) + 'px');
      lit.style.setProperty('--sy', (y - r.top) + 'px');
      // Tilt: the card leans gently toward the pointer (at most about 5 degrees each way).
      const px = (x - r.left) / r.width - 0.5, py = (y - r.top) / r.height - 0.5;
      lit.style.setProperty('--ry', (px * 10).toFixed(2) + 'deg');
      lit.style.setProperty('--rx', (-py * 10).toFixed(2) + 'deg');
    }
  };
  addEventListener('pointermove', (e) => {
    x = e.clientX; y = e.clientY;
    const t = e.target instanceof Element ? e.target.closest(SURF) : null;
    if (t !== lit) { if (lit) { lit.classList.remove('lit'); lit.style.removeProperty('--rx'); lit.style.removeProperty('--ry'); } lit = t; if (lit) lit.classList.add('lit'); }
    root.classList.add('spot-on');
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
  document.addEventListener('pointerleave', () => root.classList.remove('spot-on'));
})();
