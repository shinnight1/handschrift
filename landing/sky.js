// Sternenhimmel hinter der Seite, aus zwei Canvas-Ebenen: hinten Sternenstaub, vorn die helleren
// Sterne. Der Himmel steht still (M04): keine Sternschnuppen, keine Sternbilder, kein Mitwandern
// beim Scrollen. Nach dem Laden funkeln die Sterne höchstens 5 Sekunden, dann bleibt ein festes Bild
// und es läuft keine Schleife mehr.
//
// Hinter Text stehen keine Sterne (Nachbesserung M2, Regel G26). Zwei Arten:
// - area + avoid (Startseite): Der Himmel liegt nur hinter dem Bereich area (dem Hero), scrollt mit
//   der Seite und spart die Zeilen von Titel, Text, Knöpfen und den Schreibtisch aus. Darunter ist
//   die Nacht flach.
// - clear (Ratgeber, Rechtstexte, App): Der Himmel steht fest im Fenster, aber über die ganze Höhe
//   bleibt die Breite der Textspalte frei. Die Spalte bewegt sich beim Scrollen nicht seitlich,
//   also steht auch beim Scrollen kein Stern hinter einer Zeile. Auf dem Handy bleibt kaum Rand,
//   dann gibt es dort keine Sterne. avoid nennt hier Teile des klebenden Kopfs: Der bleibt beim
//   Scrollen oben stehen, also genügt eine Aussparung im Fenster.
// calm: sofort festes Bild. Wer weniger Bewegung eingestellt hat, bekommt es auch.

import { motionLeft } from './motion.js?v=ea34e087';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TWINKLE_MS = 4500; // so lange funkeln die Sterne höchstens nach dem Laden, dann steht das Bild.
// Sie teilen sich die Zeit mit dem Beispiel im Blatt (motion.js): Startet das zuerst, funkeln sie
// kürzer, mit zu wenig Zeit gar nicht. Gemessen in tests/e2e/design.test.mjs.
const TWINKLE_MIN = 1600; // darunter reicht es nicht zum Ein- und Ausklingen
const PAD = 14; // Abstand der Sterne zu Text in CSS-Pixeln
const FEATHER = 56; // daneben dünnen die Sterne aus, damit keine harte Kante entsteht

// Farben der Sterne: meist Weiß, einige leicht kühl, einige warm
const TINTS = [[255, 255, 255], [238, 240, 246], [222, 227, 240], [255, 243, 226], [255, 228, 198]];
const pickTint = (r) => TINTS[r < 0.5 ? 0 : r < 0.72 ? 1 : r < 0.86 ? 2 : r < 0.95 ? 3 : 4];

// Gleiche Sterne bei jedem Besuch, damit sich der Himmel nach einem Neuladen nicht ändert
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Leuchtpunkt als kleines Bild: einmal zeichnen, danach nur noch kopieren
function sprite([r, g, b]) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.1, `rgba(${r},${g},${b},0.9)`);
  grad.addColorStop(0.3, `rgba(${r},${g},${b},0.2)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = grad;
  x.fillRect(0, 0, 64, 64);
  return c;
}

function layer(cls) {
  const c = document.createElement('canvas');
  c.className = cls;
  c.setAttribute('aria-hidden', 'true');
  return c;
}

// Zeilenkästen eines Elements (Text) oder sein Rechteck (Bild, Blatt); page: in Seitenkoordinaten
function boxes(node, page) {
  const out = [];
  const textish = node.matches('h1, h2, h3, p, li, a, span, label, summary, figcaption');
  if (textish) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let t;
    while ((t = walker.nextNode())) {
      if (!t.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) out.push(r);
    }
    // Bilder und Formularfelder im Element (das Handschrift-Wort, das Eingabefeld im Label)
    for (const inner of node.querySelectorAll('svg, img, input, textarea, select, button')) out.push(inner.getBoundingClientRect());
  }
  const r = node.getBoundingClientRect();
  if (!textish || !out.length) out.push(r);
  return out
    .filter((b) => b.width > 0 && b.height > 0)
    .map((b) => {
      const ox = page ? scrollX : 0;
      const oy = page ? scrollY : 0;
      return { x0: b.left + ox - PAD, x1: b.right + ox + PAD, y0: b.top + oy - PAD, y1: b.bottom + oy + PAD };
    });
}

// 0 = Stern fällt weg, 1 = Stern bleibt; dazwischen weich ausdünnen
function keep(x, y, holes, bands) {
  let k = 1;
  for (const h of holes) {
    const dx = Math.max(h.x0 - x, 0, x - h.x1);
    const dy = Math.max(h.y0 - y, 0, y - h.y1);
    const d = Math.hypot(dx, dy);
    if (d === 0) return 0;
    if (d < FEATHER) k = Math.min(k, d / FEATHER);
  }
  for (const b of bands) {
    const d = Math.max(b.x0 - x, 0, x - b.x1);
    if (d === 0) return 0;
    if (d < FEATHER) k = Math.min(k, d / FEATHER);
  }
  return k;
}

/** Hängt den Himmel an den Anfang von body. */
export function sky({ calm = false, area = null, avoid = [], clear = null } = {}) {
  const still = calm || reduced;
  const zone = area ? document.querySelector(area) : null;
  const far = layer('sky sky-far');
  const near = layer('sky sky-near');
  if (zone) { far.classList.add('sky-area'); near.classList.add('sky-area'); }
  document.body.prepend(far, near);
  const fx = far.getContext('2d');
  const nx = near.getContext('2d');
  const sprites = TINTS.map(sprite);
  let W = 0;
  let H = 0;
  let dpr = 1;
  let stars = [];

  function measure() {
    if (zone) {
      W = document.documentElement.clientWidth;
      H = Math.ceil(zone.getBoundingClientRect().bottom + scrollY);
      for (const c of [far, near]) { c.style.height = `${H}px`; c.style.width = `${W}px`; }
    } else {
      W = near.clientWidth;
      H = near.clientHeight;
    }
  }

  function build() {
    measure();
    dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [near, far]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    // Freizuhaltende Flächen: Zeilen (area) oder senkrechte Bänder der Textspalte (clear)
    const holes = avoid.flatMap((sel) => [...document.querySelectorAll(sel)].flatMap((node) => boxes(node, !!zone)));
    const bands = clear ? [...document.querySelectorAll(clear)].map((n) => { const r = n.getBoundingClientRect(); return { x0: r.left - PAD * 2, x1: r.right + PAD * 2 }; }) : [];
    // Am unteren Rand des Bereichs laufen die Sterne aus, statt an einer Linie zu enden
    const fadeFrom = zone ? H * 0.72 : Infinity;
    const allowed = (x, y, r) => {
      const fade = y > fadeFrom ? Math.max(0, 1 - (y - fadeFrom) / (H - fadeFrom)) : 1;
      return r < keep(x, y, holes, bands) * fade;
    };

    const rand = rng(1103);
    const area2 = W * H;

    // Hinten: Sternenstaub, etwas dichter entlang eines schrägen Bands (ohne Lichtwolken, M02)
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, W, H);
    const band = (t) => [W * (-0.1 + 1.2 * t), H * (0.98 - 0.9 * t)];
    const diag = Math.hypot(W, Math.min(H, 1200));
    const dust = Math.round(Math.min(2600, area2 / 650));
    for (let i = 0; i < dust; i++) {
      let x;
      let y;
      if (rand() < 0.55) {
        const [bx, by] = band(rand());
        const g = (rand() + rand() + rand() - 1.5) * diag * 0.09; // ungefähr normalverteilt
        x = bx + g * 0.6;
        y = by + g * 0.8;
      } else {
        x = rand() * W;
        y = rand() * H;
      }
      const [r, g, b] = pickTint(rand());
      const alpha = 0.08 + rand() * 0.32;
      const s = 0.5 + rand() * 0.6;
      if (!allowed(x, y, rand())) continue;
      fx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      fx.fillRect(x, y, s, s);
    }

    // Vorn: wenige helle, viele kleine
    const n = Math.round(Math.min(900, area2 / 2300));
    stars = [];
    for (let i = 0; i < n; i++) {
      const m = rand() ** 3;
      const s = {
        x: rand() * W,
        y: rand() * H,
        r: 0.4 + m * 1.6,
        a: 0.35 + rand() * 0.6,
        tint: pickTint(rand()),
        tw: rand() < 0.5 ? 0.5 + rand() * 2.4 : 0,
        ph: rand() * Math.PI * 2,
      };
      if (allowed(s.x, s.y, rand())) stars.push(s);
    }
  }

  // Vordere Ebene zeichnen; t in Sekunden, nur fürs Funkeln. tw = 0 heißt: festes Bild.
  function draw(t, tw = 1) {
    nx.setTransform(dpr, 0, 0, dpr, 0, 0);
    nx.clearRect(0, 0, W, H);
    for (const s of stars) {
      const a = s.tw && tw ? s.a * (1 - 0.28 * tw * (0.5 - 0.5 * Math.cos(t * s.tw + s.ph))) : s.a;
      if (s.r < 1) {
        const [r, g, b] = s.tint;
        nx.fillStyle = `rgba(${r},${g},${b},${a})`;
        nx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
      } else {
        const size = s.r * 8;
        nx.globalAlpha = a;
        nx.drawImage(sprites[TINTS.indexOf(s.tint)], s.x - size / 2, s.y - size / 2, size, size);
        nx.globalAlpha = 1;
      }
    }
  }

  let width = 0;
  let height = 0;
  const redraw = () => { build(); width = W; height = H; draw(0, 0); };

  // Erst messen, wenn die Schriften da sind: sonst stimmen die Zeilen nicht
  const ready = document.fonts?.ready ?? Promise.resolve();
  ready.then(() => requestAnimationFrame(() => {
    redraw();
    if (!still) twinkle(Math.min(TWINKLE_MS, motionLeft()));
  }));

  let wait = 0;
  const later = () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      if (zone) { redraw(); return; }
      // Auf dem Handy ändert die Adressleiste ständig die Höhe: nur bei echter Änderung neu würfeln
      if (near.clientWidth === width && Math.abs(near.clientHeight - height) < 120) return;
      redraw();
    }, 150);
  };
  addEventListener('resize', later);
  // Die Startseite ändert ihre Höhe noch (Handschrift, Blatt): dann die Aussparungen neu messen
  if (zone && 'ResizeObserver' in window) {
    let seen = 0;
    new ResizeObserver(() => { const h = Math.round(zone.getBoundingClientRect().height); if (seen && Math.abs(h - seen) > 2) later(); seen = h; }).observe(zone);
  }

  // Kurzes Funkeln nach dem Laden (ms lang), etwa 30 Bilder pro Sekunde; es setzt weich ein, klingt
  // in der letzten Sekunde aus und endet mit dem festen Bild. Danach keine Schleife mehr.
  function twinkle(ms) {
    if (ms < TWINKLE_MIN) return;
    const start = performance.now();
    let last = 0;
    const frame = (now) => {
      const age = now - start;
      if (age >= ms) { draw(0, 0); return; }
      requestAnimationFrame(frame);
      if (now - last < 32) return;
      last = now;
      draw(age / 1000, Math.min(1, age / 600, (ms - age) / 1000));
    };
    requestAnimationFrame(frame);
  }
}
