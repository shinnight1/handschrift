// Schreibkästchen im Browser: Apple Pencil, Finger oder Maus. Jedes Kästchen
// ist ein Canvas mit Hilfslinien; Striche werden in Glyphen-Koordinaten
// gespeichert (Einheit = Kästchenhöhe, y = 0 auf der Grundlinie).
// Welche Kästchen es gibt, sagt setSlots(): je Platz ein Schlüssel für den
// Speicher und das Zeichen, das hineingehört, dazu der Abschnitt (section, etwa Basis und
// Varianten). Wo der Abschnitt wechselt, beginnt eine neue Seite.

import { BOX_ASPECT, GUIDES, fromTop, toGlyphY } from './charset.js?v=21abbf36';
import { simplify, smooth, steady, round4, clipToRect } from './geometry.js?v=fb287a83';
import { tr } from './i18n.js?v=fc1f1228';

const SIMPLIFY_EPS = 0.002;
// „Ruhige Hand“ (0 = aus … 1): glättet jeden neuen Strich beim Loslassen über die Zeit, Gauß mit
// sigma von 10 bis 40 ms (geometry.js steady), danach vereinfacht mit bis zu 0,005 statt 0,002.
// Beim Schreiben selbst wird nichts gerechnet: Der Strich folgt dem Stift so schnell wie ohne.
const STEADY = { from: 10, to: 40, eps: 0.003 };
// Pause nach dem letzten Strich (ms): Erst dann wandert die Markierung weiter und nimmt das ×
// des Kästchens wieder Tipps an. Bei i, j, ä oder ! setzt man ab und schreibt weiter.
const PAUSE = 1200;
// „Ein Zeichen groß“: so lange nach dem letzten Strich, bis das nächste Zeichen kommt (ms)
const BIG_PAUSE = 1500;
// Wischer mit dem Finger statt Strich (swipeOf): Mindestlänge in px und als Anteil der
// Schreibfläche, mindestens so schnell (px/ms, im Schnitt), so weit über den Rand hinaus (px):
// senkrecht 20 px, denn ein schneller Abstrich (p, q, j) rutscht oft ein Stück unter das Kästchen;
// zur Seite 8 px, denn am Handy ist neben dem großen Kästchen nur 24 px Platz bis zum Bildschirmrand.
// Auch langsam zählt ein Wischer, der weit über den Rand hinausgeht (far, auch als Anteil).
const SWIPE = { min: 60, share: 0.35, speed: 0.5, out: 20, side: 8, far: 48, farShare: 0.3 };
// Nachgleiten nach einem Scroll-Wischer (glide): Die Seite wird mit dieser Zeitkonstante (ms)
// langsamer und kommt so v · reach weit; höchstens max px/ms, also höchstens 900 px.
const GLIDE = { reach: 250, max: 3.6 };

/**
 * Ist ein Fingerstrich auf einer Schreibfläche ein Wischer? Beim Schreiben bleibt man im Kästchen;
 * wer scrollen oder blättern will, wischt schnell und gerade darüber hinaus.
 * @param {number[][]} track  [x, y, Zeit in ms] in Fenster-Pixeln, vom Aufsetzen an
 * @param {{left: number, top: number, right: number, bottom: number}} box  Schreibfläche beim Aufsetzen
 * @param {{sides?: boolean}} opts  sides: auch waagerecht (ein Kästchen groß: blättern)
 * @returns {'scroll'|'next'|'prev'|null}  null: ein Strich
 */
function swipeOf(track, box, { sides = false } = {}) {
  if (track.length < 2) return null;
  const [x0, y0, t0] = track[0];
  const [x1, y1, t1] = track[track.length - 1];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const vertical = Math.abs(dy) >= Math.abs(dx);
  if (!vertical && !sides) return null;
  const along = Math.abs(vertical ? dy : dx);
  const size = vertical ? box.bottom - box.top : box.right - box.left;
  if (along < Math.max(SWIPE.min, SWIPE.share * size)) return null;
  if (Math.abs(vertical ? dx : dy) > along / 3) return null;
  // Gerade: kein Punkt weiter als 12 % der Länge neben der Linie vom Anfang zum Ende
  const len = Math.hypot(dx, dy);
  for (const [x, y] of track) {
    if (Math.abs((x - x0) * dy - (y - y0) * dx) / len > Math.max(10, 0.12 * len)) return null;
  }
  // Wie weit über den Rand hinaus. Ein Strich, der in der Schreibfläche bleibt, ist nie ein Wischer,
  // auch wenn er schnell und gerade ist (Bindestrich, Querstrich eines T).
  const outside = vertical ? Math.max(box.top - y1, y1 - box.bottom)
    : dx < 0 ? box.left - x1 : x1 - box.right;
  const fast = along / Math.max(1, t1 - t0) >= SWIPE.speed;
  const far = outside >= Math.max(SWIPE.far, SWIPE.farShare * size);
  if (!far && !(fast && outside >= (vertical ? SWIPE.out : SWIPE.side))) return null;
  if (vertical) return 'scroll';
  return dx < 0 ? 'next' : 'prev';
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Kann die Seite um dy px weiter scrollen (dy > 0: nach unten)?
function canScroll(dy) {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return dy > 0 ? window.scrollY < max - 1 : window.scrollY > 0;
}

class DrawingGrid {
  /**
   * @param {HTMLElement} root
   * @param {object} hooks  getCell(key) → strokes | undefined, setCell(key, strokes|null)
   */
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    this.first = 0; // erster Platz der Seite, immer ein Eintrag aus starts
    this.perPage = 12;
    this.slots = []; // [{key, char, group, section}] in Schreibreihenfolge
    this.starts = [0]; // erster Platz jeder Seite (paginate)
    this.focus = null; // Kästchen, zu dem goToKey gesprungen ist: wird als nächstes markiert
    this.cells = new Map(); // Schlüssel → {canvas, ctx, el, char}
    // Leinwände der Kästchen werden beim Blättern wiederverwendet (R38): iOS hat eine feste Grenze
    // für Canvas-Speicher, und jede neue Seite machte bisher ein Dutzend neue. keyOf: Leinwand →
    // Kästchen, das sie gerade zeigt; spare: gerade unbenutzte, auf 0 × 0 verkleinert.
    this.keyOf = new WeakMap();
    this.spare = [];
    this.penSeen = false;
    this.active = null; // {pointerId, type, key, points, times, track, box, scroll, held}
    this.steady = 0; // „Ruhige Hand“, 0 = aus (setSteady)
    this.big = false; // „Ein Zeichen groß“: ein Kästchen je Seite
    this.flick = null; // Wischer neben der Schreibfläche (ein Kästchen groß)
    this.undoStack = [];
    this.glideFrame = null;
    this.nextTimer = null;
    this.advanceTimer = null;
    this.advanceKey = null; // Kästchen, nach dem advanceLater weiterblättert
    // Gleitet die Seite noch nach (glide), hält sie jede neue Berührung an, noch bevor das Kästchen
    // darunter den Strich beginnt (Capture am Fenster), ebenso Mausrad und Tasten
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, () => this.stopGlide(), { capture: true, passive: true });
    this.colors = { guide: '#c9d6ee', base: '#9fb2d8', ink: '#1f2a44' };
    this.bindFlick();
  }

  // „Ruhige Hand“: 0 = aus (wie bisher), bis 1 = stark. Gilt für Striche ab jetzt.
  setSteady(level) {
    this.steady = Math.max(0, Math.min(1, Number(level) || 0));
  }

  setColors(colors) {
    this.colors = colors;
    for (const i of this.cells.keys()) this.paint(i);
  }

  // Wie viele Kästchen auf eine Seite passen, aus der verfügbaren Breite.
  // Die Zahlen folgen style.css: 12px Abstand, 8px Innenrand, 1px Rand, 22px Kopf, 6px Lücke.
  // Schmaler als 500 px reichen zwei Spalten: So wird das Kästchen am Handy fast doppelt so groß.
  // Ein Zeichen groß: ein Kästchen, so breit wie Platz ist, aber nicht höher als bis zum unteren
  // Rand (--big-w, style.css).
  layout(width, height) {
    let cols = Math.max(width < 500 ? 2 : 3, Math.min(8, Math.floor(width / 150)));
    let perPage;
    if (this.big) {
      cols = 1;
      perPage = 1;
      const fit = (height - 46 - 12) * BOX_ASPECT + 18;
      this.root.style.setProperty('--big-w', `${Math.round(Math.max(240, Math.min(width, fit, 720)))}px`);
    } else {
      const cellW = (width - (cols - 1) * 12) / cols;
      const rowH = (cellW - 18) / BOX_ASPECT + 46 + 12;
      const rows = Math.max(2, Math.min(5, Math.floor(height / rowH)));
      perPage = cols * rows;
    }
    if (perPage !== this.perPage || cols !== this.cols) {
      // Die neue Seite enthält das Kästchen, an dem es weitergeht (sonst das erste der alten):
      // Beim Drehen oder wenn die Leiste umbricht, springt die Arbeit nicht weg.
      const next = this.slots.findIndex((s) => s.key === this.nextKey());
      this.cols = cols;
      this.perPage = perPage;
      this.paginate();
      this.first = this.starts[this.pageOf(next >= 0 ? next : this.first)];
      this.render();
    }
  }

  setSlots(slots) {
    this.slots = slots;
    this.paginate();
    this.first = this.starts[this.pageOf(this.first)];
    this.render();
  }

  // Seiten einteilen: höchstens perPage Plätze, und wo der Abschnitt wechselt, beginnt eine neue
  // Seite, auch wenn die alte nicht voll ist. So endet die Basis mit ihrer letzten Seite, und die
  // Varianten zählen für sich.
  paginate() {
    const starts = [];
    let count = 0;
    this.slots.forEach((slot, i) => {
      if (i === 0 || count === this.perPage || slot.section !== this.slots[i - 1].section) {
        starts.push(i);
        count = 0;
      }
      count++;
    });
    this.starts = starts.length ? starts : [0];
  }

  // Seite, auf der Platz index steht (dahinter: die letzte)
  pageOf(index) {
    let p = 0;
    while (p + 1 < this.starts.length && this.starts[p + 1] <= index) p++;
    return p;
  }

  get pageCount() { return this.starts.length; }
  get page() { return this.pageOf(this.first); }
  // Platz nach dem letzten der Seite
  get pageEnd() { return this.starts[this.page + 1] ?? this.slots.length; }

  // Die Seite innerhalb ihres Abschnitts: at zählt ab 0, of ist die Zahl der Seiten darin,
  // last sagt, ob danach ein anderer Abschnitt (oder nichts) kommt.
  get sectionPage() {
    const p = this.page;
    const section = (q) => this.slots[this.starts[q]]?.section;
    let a = p;
    while (a > 0 && section(a - 1) === section(p)) a--;
    let b = p;
    while (b + 1 < this.pageCount && section(b + 1) === section(p)) b++;
    return { section: section(p), at: p - a, of: b - a + 1, last: p === b };
  }

  goTo(page) {
    const p = Math.max(0, Math.min(this.pageCount - 1, page));
    this.first = this.starts[p];
    this.focus = null;
    this.stopAdvance();
    this.render();
  }

  // „Ein Zeichen groß“ an oder aus. Es geht mit dem ersten leeren Kästchen der Seite weiter (wie
  // markNext, auch wenn die Markierung noch auf die Pause wartet), sonst mit dem ersten der Seite.
  // Danach layout() aufrufen: Es rechnet die Seite neu.
  setBig(on) {
    if (Boolean(on) === this.big) return;
    const next = this.nextKey() ?? [...this.cells.keys()][0];
    const at = this.slots.findIndex((s) => s.key === next);
    this.big = Boolean(on);
    this.root.classList.toggle('is-big', this.big);
    if (!this.big) this.root.style.removeProperty('--big-w');
    if (at >= 0) this.first = at;
    this.stopAdvance();
    this.cols = null; // layout() zeichnet neu
  }

  // Ein Zeichen groß: Nach einer Pause kommt das nächste leere Kästchen (danach das erste leere
  // überhaupt), aber nur im selben Abschnitt: Nach dem letzten Zeichen der Basis geht es nicht
  // von selbst in die freiwilligen Varianten. Ein neuer Strich, Blättern oder Rückgängig in der
  // Pause hält es an.
  advanceLater(key) {
    this.stopAdvance();
    this.advanceKey = key;
    this.advanceTimer = setTimeout(() => {
      this.advanceTimer = null;
      this.advanceKey = null;
      if (this.active || !this.big || !this.cells.has(key) || !this.hooks.getCell(key)?.length) return;
      const at = this.slots.findIndex((s) => s.key === key);
      const section = this.slots[at]?.section;
      const empty = (slot) => slot.section === section && !this.hooks.getCell(slot.key)?.length;
      let to = this.slots.findIndex((slot, i) => i > at && empty(slot));
      if (to < 0) to = this.slots.findIndex(empty);
      if (to >= 0 && to !== at) this.goTo(to);
    }, BIG_PAUSE);
  }

  stopAdvance() {
    clearTimeout(this.advanceTimer);
    this.advanceTimer = null;
    this.advanceKey = null;
  }

  // Was in der Pause nach dem letzten Strich noch aussteht: die Markierung (markLater) und bei
  // einem Zeichen groß das nächste Zeichen (advanceLater). Ein neuer Strich hält beides an
  // (hold); wird aus ihm ein Wischer zum Scrollen, läuft es danach weiter (resume). Sonst bliebe
  // die Markierung auf dem gefüllten Kästchen stehen, und das nächste Zeichen käme nie.
  hold() {
    const held = { mark: this.nextTimer != null, advance: this.advanceKey };
    clearTimeout(this.nextTimer);
    this.nextTimer = null;
    this.stopAdvance();
    return held;
  }

  resume(held) {
    if (held.mark) this.markLater();
    if (held.advance != null) this.advanceLater(held.advance);
  }

  // Wischen neben der Schreibfläche (Kopf und Rand des großen Kästchens): waagerecht blättert.
  // Senkrecht scrollt der Browser selbst (style.css: touch-action: pan-y). Nach dem ersten
  // Stiftstrich zählt der Finger hier so wenig wie auf der Schreibfläche: Es ist die Hand.
  bindFlick() {
    this.root.addEventListener('pointerdown', (e) => {
      this.flick = null;
      if (!this.big || e.pointerType !== 'touch' || this.penSeen || e.target.closest('canvas, button')) return;
      const r = (e.target.closest('.cell') ?? this.root).getBoundingClientRect();
      this.flick = { id: e.pointerId, track: [[e.clientX, e.clientY, e.timeStamp]], box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } };
    });
    this.root.addEventListener('pointermove', (e) => {
      if (this.flick?.id === e.pointerId) this.flick.track.push([e.clientX, e.clientY, e.timeStamp]);
    });
    this.root.addEventListener('pointerup', (e) => {
      if (this.flick?.id !== e.pointerId) return;
      const { track } = this.flick;
      this.flick = null;
      track.push([e.clientX, e.clientY, e.timeStamp]);
      const [x0, y0, t0] = track[0];
      const dx = e.clientX - x0;
      // Neben der Schreibfläche ist jeder Zug ein Wischer: nur lang genug, waagerecht, nicht träge
      if (Math.abs(dx) >= SWIPE.min && Math.abs(e.clientY - y0) <= Math.abs(dx) / 2 && e.timeStamp - t0 <= 800) {
        this.goTo(this.page + (dx < 0 ? 1 : -1));
      }
    });
    this.root.addEventListener('pointercancel', () => { this.flick = null; });
  }

  // Ein Wischer zum Scrollen ist zu Ende: Die Seite gleitet noch etwas weiter, so schnell, wie der
  // Finger zuletzt war (die letzten 80 ms), und wird dann langsamer, höchstens 900 px weit und
  // gut eine Sekunde lang. Wie beim Scrollen des Browsers hält jede neue Berührung, das Mausrad oder
  // eine Taste sie sofort an (stopGlide): Sonst rutschte das Kästchen unter dem nächsten Strich weg,
  // er landete verzerrt oder im falschen Kästchen. Mit reduzierter Bewegung gleitet nichts; ein
  // Sprung um den ganzen Weg auf einmal wäre unruhiger als gar keiner.
  glide(track) {
    this.stopGlide();
    if (reducedMotion()) return;
    const last = track[track.length - 1];
    let i = track.length - 1;
    while (i > 0 && last[2] - track[i - 1][2] <= 80) i--;
    const dt = last[2] - track[i][2];
    if (dt <= 0) return;
    let v = Math.max(-GLIDE.max, Math.min(GLIDE.max, -(last[1] - track[i][1]) / dt)); // px/ms
    if (Math.abs(v) * GLIDE.reach < 24) return;
    let then = performance.now();
    let rest = 0;
    const step = (now) => {
      const ms = Math.max(0, Math.min(50, now - then));
      then = now;
      rest += v * ms;
      const by = Math.trunc(rest);
      rest -= by;
      const y = window.scrollY;
      if (by) window.scrollBy(0, by);
      v *= Math.exp(-ms / GLIDE.reach);
      // Langsam genug, oder die Seite ist am Ende
      if (Math.abs(v) < 0.05 || (by && window.scrollY === y)) { this.glideFrame = null; return; }
      this.glideFrame = requestAnimationFrame(step);
    };
    this.glideFrame = requestAnimationFrame(step);
  }

  stopGlide() {
    if (this.glideFrame) cancelAnimationFrame(this.glideFrame);
    this.glideFrame = null;
  }

  // Springt zur Seite mit dem ersten leeren Kästchen.
  goToFirstEmpty() {
    const p = this.slots.findIndex(({ key }) => !this.hooks.getCell(key));
    this.goTo(this.pageOf(p < 0 ? 0 : p));
  }

  // Springt zur Seite eines Kästchens. false, wenn es das Kästchen gerade nicht gibt.
  goToKey(key) {
    const p = this.slots.findIndex((s) => s.key === key);
    if (p < 0) return false;
    this.goTo(this.pageOf(p));
    this.focus = key;
    return true;
  }

  render() {
    // Neue Kästchen mitten im Strich (Gerät gedreht, Fenster verkleinert): Der Strich gehört zu
    // einer Leinwand, die es nicht mehr gibt. Er fällt weg, sonst landete er im falschen
    // Kästchen oder bliebe für immer offen und sperrte jedes weitere Schreiben.
    this.active = null;
    this.root.style.setProperty('--cols', this.cols ?? 4);
    for (const cell of this.cells.values()) {
      clearTimeout(cell.unlock);
      this.spare.push(cell.canvas);
    }
    this.root.replaceChildren();
    this.cells.clear();
    const last = this.pageEnd;
    for (let p = this.first; p < last; p++) {
      const { key, char } = this.slots[p];
      const el = document.createElement('div');
      el.className = 'cell';
      const head = document.createElement('div');
      head.className = 'cell-head';
      const label = document.createElement('span');
      label.className = 'cell-char';
      label.textContent = char;
      const num = document.createElement('span');
      num.className = 'cell-num';
      num.textContent = String(p + 1);
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'cell-clear';
      clear.setAttribute('aria-label', tr('Kästchen {n} ({char}) leeren', { n: p + 1, char }));
      clear.title = tr('Kästchen leeren');
      clear.textContent = '×';
      clear.addEventListener('click', () => this.clearCell(key));
      head.append(label, num, clear);
      let canvas = this.spare.pop();
      // Bis zum Malen im nächsten Bild nicht das vorige Zeichen zeigen
      if (canvas?.width) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'cell-canvas';
        this.bind(canvas);
      }
      this.keyOf.set(canvas, key);
      canvas.setAttribute('aria-label', tr('Kästchen für {char}', { char }));
      el.append(head, canvas);
      this.root.append(el);
      this.cells.set(key, { el, canvas, ctx: canvas.getContext('2d'), char });
    }
    // Was übrig bleibt (die neue Seite hat weniger Kästchen, etwa „Ein Zeichen groß“), gibt seinen
    // Speicher gleich frei; Safari hielte ihn sonst, bis die Leinwand eingesammelt wird.
    for (const canvas of this.spare) canvas.width = canvas.height = 0;
    requestAnimationFrame(() => {
      for (const i of this.cells.keys()) this.paint(i);
      this.markNext();
    });
    this.root.dispatchEvent(new CustomEvent('pagechange'));
  }

  // Das erste leere Kästchen der Seite hervorheben: dort geht es weiter.
  // Nach einem Sprung (goToKey) wird ab dem angesprungenen Kästchen gesucht.
  markNext() {
    const next = this.nextKey();
    for (const [k, cell] of this.cells) cell.el.classList.toggle('next', k === next);
  }

  nextKey() {
    const keys = [...this.cells.keys()];
    const from = Math.max(0, keys.indexOf(this.focus));
    const empty = (k) => !this.hooks.getCell(k)?.length;
    return keys.slice(from).find(empty) ?? keys.find(empty);
  }

  // Alle Kästchen der Seite ausgefüllt?
  get pageDone() {
    return [...this.cells.keys()].every((i) => this.hooks.getCell(i)?.length);
  }

  // Die Markierung wandert erst nach einer kurzen Pause weiter: Bei i, j, ä oder ! setzt man ab
  // und schreibt im selben Feld weiter, da soll nichts springen.
  changed() {
    this.markLater();
    this.root.dispatchEvent(new CustomEvent('change'));
  }

  markLater() {
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      this.nextTimer = null;
      this.markNext();
    }, PAUSE);
  }

  // Solange in einem Kästchen geschrieben wird und eine Pause lang danach, ist sein × weg und
  // nimmt keinen Tipp an (style.css, .is-writing): Sonst löschte ein Finger, der für den nächsten
  // Strich oben rechts ansetzt, das ganze Kästchen.
  writing(key, on) {
    const cell = this.cells.get(key);
    if (!cell) return;
    clearTimeout(cell.unlock);
    if (on) cell.el.classList.add('is-writing');
    // Ein Zeichen groß: erst nach dem Weiterblättern, sonst stünde das × kurz da und verschwände
    else cell.unlock = setTimeout(() => cell.el.classList.remove('is-writing'), this.big ? BIG_PAUSE + 100 : PAUSE);
  }

  size(cell) {
    const rect = cell.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (cell.canvas.width !== w || cell.canvas.height !== h) {
      cell.canvas.width = w;
      cell.canvas.height = h;
    }
    return { w, h, dpr };
  }

  paint(key) {
    const cell = this.cells.get(key);
    if (!cell) return;
    const { w, h, dpr } = this.size(cell);
    const ctx = cell.ctx;
    ctx.clearRect(0, 0, w, h);
    const line = (f, color, width, dash) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * dpr;
      ctx.setLineDash(dash.map((d) => d * dpr));
      ctx.beginPath();
      ctx.moveTo(6 * dpr, f * h);
      ctx.lineTo(w - 6 * dpr, f * h);
      ctx.stroke();
    };
    line(GUIDES.ascender, this.colors.guide, 1, [1, 4]);
    line(GUIDES.xline, this.colors.guide, 1, [5, 4]);
    line(GUIDES.baseline, this.colors.base, 1.5, []);
    ctx.setLineDash([]);

    const strokes = this.hooks.getCell(key) ?? [];
    // Leeres Feld: das Zeichen blass als Vorlage, in der Größe, die es haben soll.
    // Großbuchstaben, Ziffern und eigene Zeichen (meist Symbole wie # oder §) reichen bis zur
    // oberen Linie, der Rest bis zur gestrichelten.
    if (!strokes.length && this.active?.key !== key && this.colors.ghost) {
      const ch = cell.char;
      const tall = /[A-ZÄÖÜ0-9]/.test(ch) || (typeof key === 'string' && !/\p{Ll}/u.test(ch));
      const size = tall ? (GUIDES.baseline - GUIDES.ascender) / 0.7 : (GUIDES.baseline - GUIDES.xline) / 0.52;
      ctx.fillStyle = this.colors.ghost;
      ctx.font = `400 ${size * h}px "IBM Plex Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ch, w / 2, GUIDES.baseline * h);
    }
    ctx.strokeStyle = this.colors.ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.5 * dpr, h * 0.022);
    for (const s of strokes) this.strokePath(ctx, s, h);
    if (this.active?.key === key) this.strokePath(ctx, this.active.points, h);
    cell.el.classList.toggle('filled', strokes.length > 0);
  }

  strokePath(ctx, points, h) {
    if (!points.length) return;
    ctx.beginPath();
    ctx.moveTo(points[0][0] * h, fromTop(points[0][1]) * h);
    if (points.length === 1) ctx.lineTo(points[0][0] * h + 0.5, fromTop(points[0][1]) * h);
    for (let k = 1; k < points.length; k++) ctx.lineTo(points[k][0] * h, fromTop(points[k][1]) * h);
    ctx.stroke();
  }

  // Ereignisse einer Leinwand, einmal je Leinwand: Welches Kästchen sie zeigt, steht in keyOf.
  bind(canvas) {
    const toGlyph = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) / r.height, toGlyphY((e.clientY - r.top) / r.height)];
    };
    const ignore = (e) => {
      if (e.pointerType === 'pen' && !this.penSeen) {
        this.penSeen = true;
        this.root.dispatchEvent(new CustomEvent('pendetected'));
      }
      // Nach dem ersten Stift-Ereignis zeichnet die Hand nicht mehr mit.
      return this.penSeen && e.pointerType === 'touch';
    };

    canvas.addEventListener('pointerdown', (e) => {
      const key = this.keyOf.get(canvas);
      if (key === undefined || !this.cells.has(key)) return;
      if (ignore(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      // Lag die Hand vor dem ersten Stiftstrich auf, ist ihr Strich der aktive: Der Stift gewinnt,
      // der Handballen-Fleck fällt weg (sonst ginge der Buchstabe verloren und das Kästchen
      // zählte trotzdem als geschrieben).
      if (this.active && e.pointerType === 'pen' && this.active.type === 'touch') {
        const palm = this.active.key;
        this.active = null;
        this.paint(palm);
        this.writing(palm, false);
      }
      if (this.active) return;
      e.preventDefault();
      // preventDefault hält auch den Fokus fest, wo er war. Ein Klick auf die Leinwand soll ihn
      // aber wie überall sonst lösen: Stünde er noch auf einem Regler oder Knopf, gingen Strg+Z
      // und die Pfeile dorthin statt an die Kästchen.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
      canvas.setPointerCapture(e.pointerId);
      // Weiterschreiben im selben Feld hält die Markierung fest, ein neues Feld zieht sie sofort nach
      const held = this.hold();
      if (!this.hooks.getCell(key)?.length) this.markNext();
      // Für den Finger auch die Bahn in Fenster-Pixeln mit Zeit: Vielleicht ist es ein Wischer (swipeOf)
      const r = canvas.getBoundingClientRect();
      this.active = {
        pointerId: e.pointerId, type: e.pointerType, key, points: [toGlyph(e)], times: [e.timeStamp],
        track: [[e.clientX, e.clientY, e.timeStamp]], box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, scroll: false, held,
      };
      this.writing(key, true);
      this.paint(key);
    });
    canvas.addEventListener('pointermove', (e) => {
      const active = this.active;
      const key = this.keyOf.get(canvas);
      if (!active || active.pointerId !== e.pointerId || active.key !== key) return;
      e.preventDefault();
      // Wischer zum Scrollen: Die Seite folgt dem Finger, es wird nichts gezeichnet
      if (active.scroll) {
        window.scrollBy(0, active.lastY - e.clientY);
        active.lastY = e.clientY;
        active.track.push([e.clientX, e.clientY, e.timeStamp]);
        return;
      }
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events.length ? events : [e]) {
        active.points.push(toGlyph(ev));
        active.times.push(ev.timeStamp || e.timeStamp);
        if (active.type === 'touch') active.track.push([ev.clientX, ev.clientY, ev.timeStamp || e.timeStamp]);
      }
      // Schnell und gerade senkrecht über den Rand: kein Strich, sondern Scrollen. Was der Finger
      // bis hier zurückgelegt hat, holt die Seite auf einmal nach. Kann die Seite in diese Richtung
      // nicht scrollen (sie steht schon oben oder unten), bleibt es ein Strich: Sonst verschwände
      // er, und sonst geschähe nichts.
      if (active.type === 'touch' && swipeOf(active.track, active.box) === 'scroll' && canScroll(active.track[0][1] - e.clientY)) {
        active.scroll = true;
        active.points = [];
        active.times = [];
        window.scrollBy(0, active.track[0][1] - e.clientY);
        active.lastY = e.clientY;
      }
      this.paint(key);
    });
    const finish = (e) => {
      const key = this.keyOf.get(canvas);
      if (!this.active || this.active.pointerId !== e.pointerId || this.active.key !== key) return;
      const { points, times, type, track, box, scroll, held } = this.active;
      this.active = null;
      this.writing(key, false);
      if (scroll) {
        this.paint(key);
        this.glide(track);
        this.resume(held);
        return;
      }
      // Ein Zeichen groß: schnell und gerade zur Seite über den Rand blättert
      if (type === 'touch' && this.big && e.type === 'pointerup') {
        track.push([e.clientX, e.clientY, e.timeStamp]);
        const swipe = swipeOf(track, box, { sides: true });
        if (swipe === 'next' || swipe === 'prev') {
          this.paint(key);
          this.goTo(this.page + (swipe === 'next' ? 1 : -1));
          return;
        }
      }
      // Was über den Kästchenrand rutscht, zeigt das Kästchen nicht. Es wird auch nicht
      // gespeichert: Sonst wäre der Buchstabe im Satz breiter, als man ihn geschrieben sieht.
      // Mit „Ruhige Hand“ wird vorher über die Zeit geglättet, danach gröber vereinfacht.
      const calm = this.steady;
      const source = calm > 0 ? steady(points, times, STEADY.from + (STEADY.to - STEADY.from) * calm) : points;
      const parts = clipToRect(source, 0, toGlyphY(0), BOX_ASPECT, toGlyphY(1));
      const before = this.hooks.getCell(key) ?? [];
      if (!parts.length) { this.paint(key); return; }
      const eps = calm > 0 ? SIMPLIFY_EPS + STEADY.eps * calm : SIMPLIFY_EPS;
      const clean = parts.map((part) => simplify(smooth(part), eps).map(([x, y]) => [round4(x), round4(y)]));
      this.hooks.setCell(key, [...before, ...clean]);
      this.undoStack.push({ key, before });
      this.paint(key);
      this.changed();
      if (this.big) this.advanceLater(key);
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
  }

  clearCell(key) {
    const before = this.hooks.getCell(key);
    if (!before?.length) return;
    this.undoStack.push({ key, before });
    this.hooks.setCell(key, null);
    this.paint(key);
    this.changed();
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return false;
    this.stopAdvance();
    this.hooks.setCell(step.key, step.before.length ? step.before : null);
    if (!this.cells.has(step.key)) this.goToKey(step.key);
    else this.paint(step.key);
    this.changed();
    return true;
  }
}

export { DrawingGrid, swipeOf };
