// Ruhige Bewegung: Schieber, die von einer Wahl zur nächsten gleiten, ein Kopf, der beim
// Scrollen eine Fläche bekommt, und ein einziges Element, das einblendet (M04). Kein
// Glanzlicht unter dem Zeiger, kein Hüpfen, kein Überschwingen (M02, M04).
// Reine Zugabe: ohne dieses Modul ist alles da.
//
// glass({ header, reveal })
//   header  Selektor des Kopfs, der beim Scrollen die Klasse is-stuck bekommt
//   reveal  Selektor des einen Elements, das beim ersten Sichtbarwerden einblendet

import { motionLeft } from './motion.js?v=ea34e087';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function glass({ header = '', reveal = '' } = {}) {
  document.documentElement.classList.add('lg');
  // iOS setzt :active nur, wenn jemand auf Berührungen hört: nötig für das Eindrücken der Knöpfe
  document.addEventListener('touchstart', () => {}, { passive: true });
  for (const el of document.querySelectorAll('.seg')) {
    const t = thumb(el, () => el.querySelector('label:has(input:checked)'));
    el.addEventListener('change', () => t(true));
  }
  for (const el of document.querySelectorAll('.steps')) {
    const t = thumb(el, () => el.querySelector('[aria-current="page"]'));
    new MutationObserver(() => t(true)).observe(el, { subtree: true, attributeFilter: ['aria-current'] });
  }
  if (header) stuck(document.querySelector(header));
  if (reveal) reveals(reveal);
}

// Eine Fläche hinter der aktuellen Wahl. Beim Wechsel gleitet sie hinüber, ohne sich zu
// verformen und ohne nachzuschwingen.
function thumb(track, current) {
  const drop = document.createElement('span');
  drop.className = 'lg-thumb';
  drop.setAttribute('aria-hidden', 'true');
  track.prepend(drop);
  track.classList.add('has-thumb');
  let last = null;

  const place = (animate) => {
    const el = current();
    if (!el || !track.offsetParent) { last = null; drop.style.opacity = '0'; return; }
    const now = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    Object.assign(drop.style, { opacity: '1', width: `${now.w}px`, height: `${now.h}px`, transform: `translate(${now.x}px, ${now.y}px)` });
    const from = last;
    last = now;
    if (!animate || !from || reduced || (from.x === now.x && from.w === now.w)) return;
    drop.animate([
      { width: `${from.w}px`, transform: `translate(${from.x}px, ${now.y}px)` },
      { width: `${now.w}px`, transform: `translate(${now.x}px, ${now.y}px)` },
    ], { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  };

  // Größe ändert sich mit Schriften, Fenster und wenn ein versteckter Schritt sichtbar wird
  new ResizeObserver(() => place(false)).observe(track);
  document.fonts?.ready.then(() => place(false));
  place(false);
  return place;
}

// Kopf: oben offen, beim Scrollen eine Fläche
function stuck(el) {
  if (!el) return;
  let on = null;
  const check = () => {
    const now = scrollY > 8;
    if (now !== on) { on = now; el.classList.toggle('is-stuck', now); }
  };
  addEventListener('scroll', check, { passive: true });
  check();
}

// Einblenden: weich und leicht von unten, nur für das eine übergebene Element
function reveals(selector) {
  if (reduced || !('IntersectionObserver' in window)) return;
  const els = [...document.querySelectorAll(selector)];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      motionLeft(); // blendet von selbst ein: zählt zum gemeinsamen Fenster (motion.js)
      e.target.classList.add('in');
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  for (const el of els) {
    // Ohne eigenen Kasten (display: contents, am Handy beim Schreibtisch) gibt es nichts einzublenden
    if (getComputedStyle(el).display === 'contents') continue;
    el.classList.add('lg-reveal');
    io.observe(el);
  }
}
