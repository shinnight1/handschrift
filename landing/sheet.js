// Blatt im Hero: Was man tippt, steht sofort in Handschrift auf dem Papier, Strich für Strich.
// Solange niemand tippt, schreibt es einmal ein Beispiel. Ein selbst geschriebenes Zeichen
// (Notizzettel, note.js) ersetzt das der Vorlage.
// Das Blatt sieht aus wie die exportierte Seite: kühles Weiß, Linien, ein Rand. Kein Füller und
// keine Lochung, denn exportiert werden Kugelschreiber-Striche auf einer GoodNotes-Seite (Nachbesserung).

import { Hand, measure } from './film.js?v=6ba90ffd';
import { lang, tr } from '../src/i18n.js?v=d9767e25';
import { motionLeft } from './motion.js?v=ea34e087';

const NS = 'http://www.w3.org/2000/svg';
const W = 1000;
const H = 700;
const LEFT = 150; // rechts vom roten Rand
const RIGHT = 940;
const FIRST = 178; // erste Grundlinie
const GAP = 58; // Zeilenabstand
const LINES = 9;
const EM = 74;
const SPEED = 1700; // Einheiten pro Sekunde
const INK = '#1e3a9b';

// Ein Beispiel aus dem Schulalltag, kein Biologie-Satz (der steht schon im Film)
const EXAMPLES = lang === 'en' ? [
  'History, 12 Nov: The French Revolution begins in 1789 with the storming of the Bastille.',
] : [
  'Geschichte, 12.11.: 1789 beginnt die Französische Revolution mit dem Sturm auf die Bastille.',
];

// Zeichen, die die Vorlage nicht hat, auf ähnliche abbilden
const plain = (text) => text
  .replace(/ß/g, 'ss').replace(/[„“”«»]/g, '"').replace(/[‚‘’´`]/g, "'").replace(/[–—]/g, '-')
  .replace(/…/g, '...').replace(/\s+/g, ' ');

const el = (tag, attrs, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
};

// Zeilenumbruch nach Wörtern; zu viele Zeilen werden abgeschnitten.
function wrap(text, glyphs) {
  const lines = [];
  let line = '';
  for (const word of plain(text).trim().split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, EM, glyphs) > RIGHT - LEFT) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, LINES).join('\n');
}

function paper(svg) {
  el('rect', { width: W, height: H, rx: 10, fill: 'var(--paper)' }, svg);
  el('rect', { width: W, height: H, rx: 10, fill: 'url(#sheet-light)' }, svg);
  for (let k = 0; k < LINES + 1; k++) el('line', { x1: 0, x2: W, y1: FIRST + k * GAP, y2: FIRST + k * GAP, stroke: 'var(--rule)', 'stroke-width': 1.4 }, svg);
  el('line', { x1: 118, x2: 118, y1: 0, y2: H, stroke: 'var(--margin)', 'stroke-width': 1.6 }, svg);
}

export function sheet(root, input) {
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sheet-svg', role: 'img', 'aria-label': tr('Blatt Papier, auf dem der getippte Text in Handschrift erscheint') }, root);
  // Leichte Schattierung für die Tiefe: oben links Weiß, unten rechts ein Hauch Grau (M8)
  svg.innerHTML = `<defs>
    <linearGradient id="sheet-light" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.6"/><stop offset="1" stop-color="#d9dde3" stop-opacity="0.35"/></linearGradient>
  </defs>`;
  paper(svg);
  const ink = el('g', {}, svg);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const glyphs = {};
  let hand = null;
  let shown = '';
  let raf = 0;
  let auto = true;
  let example = 0;
  let timer = 0;

  // Neues Blatt für text, noch ohne Tinte
  function build(text) {
    cancelAnimationFrame(raf);
    ink.replaceChildren();
    shown = wrap(text, glyphs);
    hand = shown.replace(/\s/g, '')
      ? new Hand(ink, shown, { x: LEFT, y: FIRST, em: EM, color: INK, width: 3.1, lineGap: GAP, seed: 11, jitter: 0.9, gap: 0.35, glyphs })
      : null;
  }

  // Schreibt ab dem Anteil from bis zum Ende
  function animate(from = 0, done, max = 6500) {
    if (!hand || still) { hand?.draw(1); done?.(); return; }
    const start = performance.now();
    const length = hand.total * (1 - from);
    const ms = Math.min(max, (length / SPEED) * 1000);
    const tick = (now) => {
      const p = ms ? Math.min(1, (now - start) / ms) : 1;
      hand.draw(from + (1 - from) * p);
      if (p < 1) raf = requestAnimationFrame(tick);
      else done?.();
    };
    raf = requestAnimationFrame(tick);
  }

  // Anteil der Gesamtlänge, den die ersten n Zeichen (ohne Leerzeichen) ausmachen
  function share(n) {
    if (!hand || !n) return 0;
    let acc = 0;
    for (const [i, p] of hand.paths.entries()) {
      if (hand.glyphs.indexOf(p.glyph) >= n) break;
      acc += p.len + (i ? hand.gap : 0);
    }
    return Math.min(1, acc / hand.total);
  }

  // Ein Beispiel, einmal geschrieben in höchstens 4,5 Sekunden; danach steht das Blatt still,
  // bis jemand tippt (M04, WCAG 2.2.2: nichts bewegt sich von selbst länger als 5 Sekunden). Von
  // selbst teilt es sich die Zeit mit dem Funkeln des Himmels (motion.js); bleibt dafür weniger als
  // eine Sekunde, steht es gleich ganz da. Nach einem eigenen Zeichen (byUser) die ganze Zeit.
  function playExample(byUser = false) {
    if (!auto) return;
    build(EXAMPLES[example]);
    const ms = byUser || still ? 4500 : Math.min(4500, motionLeft());
    animate(0, null, ms < 1000 ? 0 : ms);
  }

  let typed = 0;
  input.addEventListener('input', () => {
    auto = false;
    clearTimeout(timer);
    clearTimeout(typed);
    typed = setTimeout(() => {
      // Nur angehängt: nur das Neue schreiben, der Rest steht schon da
      const before = shown;
      build(input.value);
      const kept = shown.startsWith(before) ? before.replace(/\s/g, '').length : 0;
      animate(share(kept));
    }, 140);
  });

  // Start, sobald das Blatt zu sehen ist
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    timer = setTimeout(playExample, 500);
  }, { threshold: 0.3 });
  io.observe(svg);

  return {
    // Selbst geschriebenes Zeichen übernehmen und den Text damit neu schreiben
    setGlyph(ch, glyph) {
      glyphs[ch] = glyph;
      clearTimeout(timer);
      if (auto) playExample(true);
      else { build(input.value); animate(0); }
    },
  };
}
