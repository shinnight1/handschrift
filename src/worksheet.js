// Arbeitsblatt ausfüllen: ein PDF oder Foto als Seite, darauf Felder, in die je ein Text in
// Handschrift kommt. Hier die Teile ohne Browser: gedruckte Linien finden, ein Feld aus einem
// Tipp auf eine Linie, Felder ordnen, alle Felder setzen, eingefügte Antworten verteilen.
// Datei laden, Felder ziehen und Speichern im Browser: sheet.js.
//
// Eine Seite: {width, height (Punkte), jpeg (Bild der Seite), rules und columns (gedruckte
// Linien, detectLines)}.
// Ein Feld: {id, page, x, y, w, h (Punkte, oben links), text}.

import { MM } from './pdf.js?v=aac2d992';
import { layoutBox } from './layout.js?v=c666dbac';
import { plainText } from './plaintext.js?v=57245301';

// Papierweiß eines Graustufenbilds: der Median, denn auf einem Blatt ist mehr als die Hälfte
// leer. Bei Fotos ist das Weiß grauer, Schwellen wandern damit mit.
function paperWhite(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= gray.length / 2) return v;
  }
  return 255;
}

// Für jede Pixelzeile, welcher Teil in einem konvexen Viereck liegt: [von, bis) je Zeile.
// Ohne Viereck die ganze Zeile.
function quadSpans(quad, width, height) {
  const from = new Int32Array(height);
  const to = new Int32Array(height).fill(width);
  if (!quad) return { from, to };
  to.fill(0);
  for (let y = 0; y < height; y++) {
    const yc = y + 0.5;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = quad[i];
      const [bx, by] = quad[(i + 1) % 4];
      if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
        const x = ax + ((yc - ay) / (by - ay)) * (bx - ax);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    if (hi > lo) {
      from[y] = Math.max(0, Math.ceil(lo - 0.5));
      to[y] = Math.min(width, Math.floor(hi - 0.5) + 1);
    }
  }
  return { from, to };
}

/**
 * Schräglage eines fotografierten oder gescannten Blatts in Grad (positiv: Zeilen fallen nach
 * rechts ab, im Uhrzeigersinn gedreht). Gesucht wird der Winkel, bei dem die dunklen Pixel,
 * waagerecht aufsummiert, die schärfsten Spitzen bilden: Dann liegen Zeilen und Linien
 * waagerecht. Die Spitze ist schmal (bei 800 Pixeln Breite etwa 0,15°), deshalb grob in
 * Zehntelgrad bis ±5°, dann fein in Fünfzigsteln.
 * @param {Uint8Array|Uint8ClampedArray} gray  zeilenweise, 0 schwarz … 255 weiß
 * @param {{quad?: number[][]}} [o]  nur Pixel in diesem Viereck zählen (das Blatt aus findSheet):
 *   Kanten eines Tischs im Foto ergäben sonst die schärfsten Spitzen
 */
function estimateSkew(gray, width, height, { quad = null } = {}) {
  const rows = quadSpans(quad, width, height);
  let thr;
  if (quad) {
    const hist = new Uint32Array(256);
    let n = 0;
    for (let y = 0; y < height; y++) for (let x = rows.from[y]; x < rows.to[y]; x++, n++) hist[gray[y * width + x]]++;
    let acc = 0;
    let v = 0;
    while (v < 255 && (acc += hist[v]) < n / 2) v++;
    thr = v * 0.75;
  } else {
    thr = paperWhite(gray) * 0.75;
  }
  const xs = [];
  const ys = [];
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / 400000))); // höchstens ~400 000 Pixel ansehen
  for (let y = 0; y < height; y += step) {
    for (let x = Math.ceil(rows.from[y] / step) * step; x < rows.to[y]; x += step) {
      if (gray[y * width + x] < thr) { xs.push(x); ys.push(y); }
    }
  }
  if (xs.length < 200) return 0;
  // Fächer so hoch wie der Abstand der angesehenen Zeilen, sonst bekäme 0° künstlich die
  // schärfsten Spitzen (jede zweite Zeile leer, die anderen doppelt voll)
  const bins = new Float64Array(Math.ceil((height + width) / step) + 2);
  const score = (deg) => {
    const t = Math.tan((deg * Math.PI) / 180);
    bins.fill(0);
    const off = (width * Math.abs(t)) / step + 1;
    for (let i = 0; i < xs.length; i++) bins[Math.round((ys[i] - xs[i] * t) / step + off)]++;
    let sum = 0;
    for (let i = 0; i < bins.length; i++) sum += bins[i] * bins[i];
    return sum;
  };
  const best = (from, to, by) => {
    let angle = 0;
    let top = -1;
    for (let d = from; d <= to + 1e-9; d += by) {
      const v = score(d);
      if (v > top) { top = v; angle = d; }
    }
    return angle;
  };
  const coarse = best(-5, 5, 0.1);
  const fine = best(coarse - 0.1, coarse + 0.1, 0.02);
  return Math.abs(fine) < 0.1 ? 0 : Math.round(fine * 100) / 100;
}

// Viereck (Ecken im Uhrzeigersinn) um d Pixel nach innen verkleinern, mit negativem d vergrößern:
// jede Kante parallel verschieben, neue Ecken dort, wo sich die verschobenen Kanten schneiden.
function insetQuad(quad, d) {
  const cx = quad.reduce((a, p) => a + p[0], 0) / 4;
  const cy = quad.reduce((a, p) => a + p[1], 0) / 4;
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = -(b[1] - a[1]) / len;
    let ny = (b[0] - a[0]) / len;
    if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) { nx = -nx; ny = -ny; } // Normale nach innen
    return { x: a[0] + nx * d, y: a[1] + ny * d, dx: b[0] - a[0], dy: b[1] - a[1] };
  });
  return quad.map((p, i) => {
    const l1 = lines[(i + 3) % 4];
    const l2 = lines[i];
    const den = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(den) < 1e-9) return [l2.x, l2.y];
    const t = ((l2.x - l1.x) * l2.dy - (l2.y - l1.y) * l2.dx) / den;
    return [l1.x + l1.dx * t, l1.y + l1.dy * t];
  });
}

// Dunkelstes und Hellstes im Fenster (2r + 1) × (2r + 1) um jedes Pixel, getrennt nach Zeilen und
// Spalten gerechnet. Am Bildrand zählt nur, was im Bild liegt.
function minMax(img, width, height, r) {
  const rowLo = new Uint8Array(width * height);
  const rowHi = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let a = 255;
      let b = 0;
      for (let u = Math.max(0, x - r); u <= Math.min(width - 1, x + r); u++) {
        const g = img[y * width + u];
        if (g < a) a = g;
        if (g > b) b = g;
      }
      rowLo[y * width + x] = a;
      rowHi[y * width + x] = b;
    }
  }
  const lo = new Uint8Array(width * height);
  const hi = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let a = 255;
      let b = 0;
      for (let v = Math.max(0, y - r); v <= Math.min(height - 1, y + r); v++) {
        const i = v * width + x;
        if (rowLo[i] < a) a = rowLo[i];
        if (rowHi[i] > b) b = rowHi[i];
      }
      lo[y * width + x] = a;
      hi[y * width + x] = b;
    }
  }
  return { lo, hi };
}

const quadArea = (q) => Math.abs(q.reduce((a, p, i) => a + p[0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * p[1], 0)) / 2;

/**
 * Das Blatt in einem Handyfoto finden: die hellste zusammenhängende Fläche, die sich vom Tisch
 * abhebt, als Viereck. Nachbarpixel gehören zusammen, solange keins an einer Kante liegt: Dort
 * springt die Helligkeit (zum Tisch, an Gedrucktem), Schatten und ungleiches Licht verlaufen
 * weich. Löcher (Gedrucktes) zählen mit. Die Seiten sind Geraden durch die äußersten Pixel der
 * Fläche, die Ecken ihre Schnittpunkte.
 * Ist das Bild schon nur Blatt (Scan, Bildschirmfoto), hebt sich nichts sicher ab, ist die
 * Fläche kein Viereck oder steht draußen etwas so Helles wie das Blatt oder Gedrucktes (Teil
 * des Blatts im Schatten, ein Balken oben auf dem Blatt): null, dann bleibt das ganze Bild.
 * @param {Uint8Array|Uint8ClampedArray} gray  zeilenweise, klein (etwa 400 Pixel lange Seite)
 * @returns {number[][]|null}  Ecken oben links, oben rechts, unten rechts, unten links (Pixel)
 */
function findSheet(gray, width, height) {
  const n = width * height;
  if (width < 32 || height < 32) return null;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[gray[i]]++;
  let acc = 0;
  let p95 = 255;
  for (let v = 255; v >= 0; v--) if ((acc += hist[v]) >= n * 0.05) { p95 = v; break; }
  // Kante: Pixel, an denen die Helligkeit springt: Im Fenster 3 × 3 ändert sie sich fast so stark
  // wie im Fenster 7 × 7. Über Kanten wächst keine Fläche, auch nicht in kleinen Schritten an einer
  // fast geraden Kante entlang (Kantenglättung). Schatten verlaufen weicher und trennen nicht.
  const EDGE = Math.max(12, Math.round(p95 * 0.08));
  const m3 = minMax(gray, width, height, 1);
  const m7 = minMax(gray, width, height, 3);
  const edge = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r3 = m3.hi[i] - m3.lo[i];
    edge[i] = r3 > EDGE && r3 >= 0.6 * (m7.hi[i] - m7.lo[i]) ? 1 : 0;
  }

  // Zusammenhängende Flächen; die hellste ab einem Achtel des Bilds ist das Blatt
  const label = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let pick = -1;
  let pickMean = -1;
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (label[s] >= 0) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    label[s] = count;
    let sum = 0;
    while (head < tail) {
      const i = queue[head++];
      sum += gray[i];
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= n || label[j] >= 0 || edge[i] || edge[j]) continue;
        label[j] = count;
        queue[tail++] = j;
      }
    }
    if (tail >= n / 8 && sum / tail > pickMean) { pick = count; pickMean = sum / tail; }
    count++;
  }
  if (pick < 0) return null;

  // Löcher füllen: alles, was nicht von außen (vom Bildrand) erreichbar ist, gehört zum Blatt.
  // Vorher schmale Lücken schließen (Linien und Zeilen, die ein angeschnittenes Blatt bis an den
  // Bildrand führt): erst um 3 Pixel wachsen lassen, dann wieder schrumpfen.
  let sheet = new Uint8Array(n);
  for (let i = 0; i < n; i++) sheet[i] = label[i] === pick ? 1 : 0;
  sheet = minMax(minMax(sheet, width, height, 3).hi, width, height, 3).lo;
  const outer = new Uint8Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    if ((x === 0 || y === 0 || x === width - 1 || y === height - 1) && !sheet[i]) { outer[i] = 1; queue[tail++] = i; }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= n || outer[j] || sheet[j]) continue;
      outer[j] = 1;
      queue[tail++] = j;
    }
  }
  let area = 0;
  let tl = null; let tr = null; let br = null; let bl = null;
  const left = new Int32Array(height).fill(-1);
  const right = new Int32Array(height).fill(-1);
  const top = new Int32Array(width).fill(-1);
  const bottom = new Int32Array(width).fill(-1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (outer[y * width + x]) continue;
      area++;
      if (left[y] < 0) left[y] = x;
      right[y] = x + 1;
      if (top[x] < 0) top[x] = y;
      bottom[x] = y + 1;
      if (!tl || x + y < tl[0] + tl[1]) tl = [x, y];
      if (!br || x + y > br[0] + br[1]) br = [x, y];
      if (!tr || x - y > tr[0] - tr[1]) tr = [x, y];
      if (!bl || x - y < bl[0] - bl[1]) bl = [x, y];
    }
  }
  if (area < n / 8) return null;
  // Jede Seite als Gerade durch die äußersten Pixel zwischen den Ecken. Gedrucktes am Rand und
  // Schatten nagen die Fläche nur von innen an: Punkte, die weiter innen liegen, fallen beim
  // zweiten und dritten Durchgang weg.
  const side = (edgeOf, from, to, out) => {
    const pts = [];
    const cut = Math.round((to - from) * 0.1);
    for (let t = from + cut; t <= to - cut; t++) if (edgeOf[t] >= 0) pts.push([t, edgeOf[t]]);
    let line = null;
    for (let round = 0; round < 4; round++) {
      const use = line ? pts.filter(([t, v]) => out * (v - (line.a * t + line.b)) >= -1.5) : pts;
      if (use.length < 8) return null;
      let st = 0; let sv = 0; let stt = 0; let stv = 0;
      for (const [t, v] of use) { st += t; sv += v; stt += t * t; stv += t * v; }
      const den = use.length * stt - st * st;
      const a = den ? (use.length * stv - st * sv) / den : 0;
      line = { a, b: (sv - a * st) / use.length };
    }
    return line;
  };
  const L = side(left, tl[1], bl[1], -1); // x = a·y + b
  const R = side(right, tr[1], br[1], 1);
  const T = side(top, tl[0], tr[0], -1); // y = a·x + b
  const B = side(bottom, bl[0], br[0], 1);
  if (!L || !R || !T || !B) return null;
  const meet = (h, v) => {
    const x = (v.a * h.b + v.b) / (1 - h.a * v.a);
    return [Math.min(width, Math.max(0, x)), Math.min(height, Math.max(0, h.a * x + h.b))];
  };
  const quad = [meet(T, L), meet(T, R), meet(B, R), meet(B, L)];
  const qa = quadArea(quad);
  if (qa < n / 8) return null;

  // Viereck und Fläche decken sich fast ganz (sonst ist es kein Blatt, etwa ein Fleck Licht)
  const rows = quadSpans(quad, width, height);
  let both = 0;
  for (let y = 0; y < height; y++) for (let x = rows.from[y]; x < rows.to[y]; x++) if (!outer[y * width + x]) both++;
  if (both / (area + qa - both) < 0.9) return null;

  // Draußen, mit etwas Abstand zur Kante: genug Tisch, nichts so hell wie das Blatt, nichts Gedrucktes
  const level = (() => {
    const h = new Uint32Array(256);
    let m = 0;
    for (let i = 0; i < n; i++) if (label[i] === pick) { h[gray[i]]++; m++; }
    let a = 0;
    for (let v = 0; v < 256; v++) if ((a += h[v]) >= m / 2) return v;
    return 255;
  })();
  const band = Math.max(6, Math.round(Math.max(width, height) / 50));
  const wide = quadSpans(insetQuad(quad, -band), width, height);
  let out = 0;
  let bright = 0;
  let ink = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= wide.from[y] && x < wide.to[y]) continue;
      const i = y * width + x;
      out++;
      if (gray[i] >= level * 0.9) bright++;
      // Gedrucktes: viel dunkler als das Hellste ringsum (3 Pixel), auf etwas Hellem
      let top = 0;
      for (let v = Math.max(0, y - 3); v <= Math.min(height - 1, y + 3); v++) {
        for (let u = Math.max(0, x - 3); u <= Math.min(width - 1, x + 3); u++) top = Math.max(top, gray[v * width + u]);
      }
      if (gray[i] < top * 0.6 && top > level * 0.4) ink++;
    }
  }
  if (out < n * 0.02 || bright > out * 0.05 || ink > out * 0.01) return null;
  // Ganz zu sehen (berührt keinen Bildrand): Seiten im Verhältnis eines Blatts (A4, Letter,
  // auch etwas schräg von oben fotografiert)
  const touches = quad.some(([x, y]) => x <= 1 || y <= 1 || x >= width - 1 || y >= height - 1);
  if (!touches) {
    const side = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const w = (side(quad[0], quad[1]) + side(quad[3], quad[2])) / 2;
    const h = (side(quad[0], quad[3]) + side(quad[1], quad[2])) / 2;
    const ratio = Math.max(w, h) / Math.min(w, h);
    if (ratio < 1.1 || ratio > 1.8) return null;
  }
  return quad;
}

// Linien einer Richtung im Pixelraster: Abschnitte einer Zeile, die dunkel sind, während es
// k Pixel darüber und darunter hell bleibt; Abschnitte benachbarter Zeilen sind eine Linie.
// dark: 1 = dunkel, zeilenweise. minLen in Pixeln; cover: wie viel eines Fensters dunkel sein
// muss; gaps: wie viele schlechte Fenster hintereinander eine Linie nicht unterbrechen.
// Liefert {y0, y1, x0, x1} in Pixeln und count(y, a, b), die Zahl dunkler Pixel in Zeile y
// zwischen a (einschließlich) und b.
function scanLines(dark, width, height, mm, { minLen, cover, gaps }) {
  const W1 = width + 1;
  const pre = new Uint16Array(W1 * height);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    const row = y * width;
    const o = y * W1;
    for (let x = 0; x < width; x++) {
      sum += dark[row + x];
      pre[o + x + 1] = sum;
    }
  }
  const count = (y, a, b) => pre[y * W1 + b] - pre[y * W1 + a];

  const win = Math.max(3, Math.round(1.5 * mm)); // Fenster von 1,5 mm
  const k = Math.max(2, Math.round(0.8 * mm)); // so weit daneben muss es hell sein
  const k2 = Math.round(1.5 * k);
  const groups = [];
  let open = [];
  for (let y = k2; y < height - k2; y++) {
    const segs = [];
    let start = -1;
    let end = -1;
    let misses = 0;
    for (let a = 0; a < width; a += win) {
      const b = Math.min(width, a + win);
      const n = b - a;
      let good = false;
      if (count(y, a, b) >= cover * n) {
        const above = Math.max(count(y - k, a, b), count(y - k - 1, a, b), count(y - k2, a, b));
        const below = Math.max(count(y + k, a, b), count(y + k + 1, a, b), count(y + k2, a, b));
        good = above <= 0.1 * n && below <= 0.1 * n;
      }
      if (good) {
        if (start < 0) start = a;
        end = b;
        misses = 0;
      } else if (start >= 0 && ++misses > gaps) {
        if (end - start >= minLen) segs.push([start, end]);
        start = -1;
        misses = 0;
      }
    }
    if (start >= 0 && end - start >= minLen) segs.push([start, end]);
    // Fenstergrenzen auf das erste und letzte dunkle Pixel der Zeile kürzen
    const row = y * width;
    for (const seg of segs) {
      while (seg[0] < seg[1] - 1 && !dark[row + seg[0]]) seg[0]++;
      while (seg[1] > seg[0] + 1 && !dark[row + seg[1] - 1]) seg[1]--;
    }

    // Ein Abschnitt, der mehrere offene Linien berührt, verbindet sie (Stücke einer leicht
    // schrägen oder unterbrochenen Linie in Nachbarzeilen).
    open = open.filter((g) => !g.gone && g.y1 >= y - 2);
    for (const [a, b] of segs) {
      const hits = open.filter((o) => !o.gone && Math.min(o.x1, b) - Math.max(o.x0, a) > 0.5 * Math.min(o.x1 - o.x0, b - a));
      if (!hits.length) {
        const fresh = { y0: y, y1: y, x0: a, x1: b };
        groups.push(fresh);
        open.push(fresh);
        continue;
      }
      const g = hits[0];
      for (const o of hits.slice(1)) {
        Object.assign(g, { y0: Math.min(g.y0, o.y0), x0: Math.min(g.x0, o.x0), x1: Math.max(g.x1, o.x1) });
        o.gone = true;
      }
      g.y1 = y;
      g.x0 = Math.min(g.x0, a);
      g.x1 = Math.max(g.x1, b);
    }
  }
  // Dicker als eine Linie: Balken oder Rahmen, keine Linie zum Schreiben
  return { groups: groups.filter((g) => !g.gone && g.y1 - g.y0 <= 1.2 * mm), count };
}

/**
 * Gedruckte Linien im Graustufenbild einer Seite. Waagerecht: Antwortlinien, Lücken (____),
 * gepunktete Linien, Tabellenränder. Senkrecht: Tabellenränder, damit ein Tipp in eine Zelle
 * genau die Zelle trifft. Text fällt heraus: Eine Linie ist dünn, knapp daneben ist das Blatt
 * hell; bei Buchstaben ist es dort dunkel, und sie sind kürzer.
 * @param {Uint8Array|Uint8ClampedArray} gray  Helligkeit je Pixel (0 schwarz … 255 weiß), zeilenweise
 * @param {number} width
 * @param {number} height
 * @param {number} scale  Pixel pro Punkt
 * @param {{level?: number}} [o]  dunkel ist, was dunkler ist als level mal Papierweiß (Fotos nach dem
 *   Ausgleich vertragen eine höhere Schwelle für blasse Punktlinien)
 * @returns {{rules: {y: number, t: number, x0: number, x1: number, free: number}[], columns: {x: number, t: number, y0: number, y1: number}[], boxes: {x: number, y: number, w: number, h: number}[]}}
 *   in Punkten. rules: y Oberkante, t Dicke, free freier Platz darüber (bis zum nächsten
 *   Gedruckten, höchstens 25 mm). columns: x linke Kante, t Dicke. boxes: Ankreuzkästchen
 *   (findBoxes), außen gemessen.
 */
function detectLines(gray, width, height, scale, { level = 0.8 } = {}) {
  const dark = darkMask(gray, level);
  return { ...linesIn(dark, width, height, scale), boxes: findBoxes(dark, width, height, scale) };
}

// Dunkle Pixel (1) eines Graustufenbilds: dunkler als level mal Papierweiß
function darkMask(gray, level, white = paperWhite(gray)) {
  const thr = white * level;
  const dark = new Uint8Array(gray.length);
  for (let i = 0; i < dark.length; i++) dark[i] = gray[i] < thr ? 1 : 0;
  return dark;
}

// Linien in den dunklen Pixeln einer Seite (detectLines ohne die Kästchen)
function linesIn(dark, width, height, scale) {
  const mm = MM * scale;

  // Waagerecht auch Punkt- und Strichlinien: wenig Deckung, Lücken bis 3 mm. Eine Pixelzeile
  // dazugenommen, damit leicht schräge Linien (Foto, Scan) nicht in Stücke zerfallen. Kurze
  // Stücke zählen erst einmal mit; die Mindestlänge von 8 mm gilt nach dem Verbinden.
  const thick = dark.slice();
  for (let i = 0; i < thick.length - width; i++) thick[i] |= dark[i + width];
  const across = scanLines(thick, width, height, mm, { minLen: 3 * mm, cover: 0.15, gaps: 2 });
  const ink = (y0, y1, a, b) => {
    let n = 0;
    for (let y = Math.max(0, y0); y < y1; y++) n += across.count(y, a, b);
    return n;
  };
  // In Pixeln; + 1: die mitgenommene Pixelzeile (thick) liegt über der Linie. fill: an wie vielen
  // Stellen die Linie dunkel ist (durchgezogen fast überall, gepunktet etwa an einem Drittel; nach
  // Spalten gezählt, weil eine dünne Linie mit Kantenglättung zwei Pixelzeilen halb füllt).
  // holes: Unterbrechungen durchgezogener Linien ab 1,5 mm (scanLines überbrückt kurze Lücken
  // für Punktlinien).
  const pieces = across.groups.map((g) => {
    const p = { y0: g.y0 + 1, y1: g.y1, x0: g.x0, x1: g.x1, holes: [] };
    const holes = [];
    let run = -1;
    let lit = 0;
    for (let x = p.x0; x <= p.x1; x++) {
      let on = x === p.x1;
      for (let y = p.y0 - 1; !on && y <= p.y1 + 1; y++) on = dark[y * width + x] === 1;
      if (!on && run < 0) run = x;
      if (!on) continue;
      if (x < p.x1) lit++;
      if (run >= 0 && x - run >= 1.5 * mm) holes.push({ a: run, b: x });
      run = -1;
    }
    p.fill = lit / (p.x1 - p.x0);
    if (p.fill >= 0.7) p.holes = holes;
    return p;
  });
  // Anteil des Bereichs 3 mm über einer Lücke der Linie bei y0, auf dem etwas gedruckt ist
  const above = (y0, a, b) => ink(y0 - Math.round(3 * mm), y0 - 1, a, b) / ((b - a) * 3 * mm);
  const dotted = (r) => r.fill < 0.7;
  const row = 0.6 * mm;
  // Alle Lücken der Seite: zwischen den Stücken einer Zeile und in einem Stück. Liegt eine Lücke ab
  // 3,5 mm in einer anderen Zeile an derselben Stelle, ist sie der Abstand zwischen zwei Spalten mit
  // Antwortlinien und bleibt offen. Nicht bei Zeilen mit mehr als zwei Lücken: Strichlinien und
  // blasse Linien im Foto, deren Lücken zufällig übereinanderliegen.
  pieces.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
  const gaps = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    let next = null;
    for (let j = i - 1; j >= 0 && p.y0 - pieces[j].y0 <= row; j--) {
      if (pieces[j].x0 >= p.x1 && (!next || pieces[j].x0 < next.x0)) next = pieces[j];
    }
    for (let j = i + 1; j < pieces.length && pieces[j].y0 - p.y0 <= row; j++) {
      if (pieces[j].x0 >= p.x1 && (!next || pieces[j].x0 < next.x0)) next = pieces[j];
    }
    if (next) gaps.push({ y: p.y0, a: p.x1, b: next.x0 });
    for (const h of p.holes) gaps.push({ y: p.y0, ...h });
  }
  const busy = (y) => gaps.filter((g) => Math.abs(g.y - y) <= row).length > 2;
  const column = (y, a, b) => b - a >= 3.5 * mm && !busy(y) && gaps.some((g) => Math.abs(g.y - y) > 2 * row
    && Math.abs(g.a - a) <= 1.5 * mm && Math.abs(g.b - b) <= 1.5 * mm && !busy(g.y));
  // Durchgezogene Linie mit Unterbrechung, über der etwas steht („3 + ____ = ____“), oder an einem
  // Spaltenabstand: auftrennen.
  const found = [];
  for (const p of pieces) {
    let start = p.x0;
    for (const { a, b } of p.holes) {
      if (above(p.y0, a, b) <= 0.03 && !column(p.y0, a, b)) continue;
      found.push({ ...p, x0: start, x1: a });
      start = b;
    }
    found.push({ ...p, x0: start });
  }
  found.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
  // Stücke derselben Linie wieder verbinden: kleine Lücken, wenn darüber nichts steht; Punktlinien,
  // die im Foto zerfallen sind, auch über größere Lücken. Getrennt bleiben zwei Lücken in einer
  // Zeile („Name: ____ Datum: ____“, „____ und ____“): Dazwischen steht etwas. Und Spalten.
  for (let i = 0; i < found.length; i++) {
    const r = found[i];
    for (let j = i + 1; j < found.length && found[j].y0 - r.y0 <= row; j++) {
      const o = found[j];
      const [a, b] = o.x0 >= r.x1 ? [r.x1, o.x0] : [o.x1, r.x0];
      const gap = b - a;
      if (gap > 0) {
        if (gap > 30 * mm || column(r.y0, a, b)) continue;
        if (gap > 6 * mm ? !(dotted(r) && dotted(o) && above(r.y0, a, b) <= 0.01) : above(r.y0, a, b) > 0.03) continue;
      }
      const len = (q) => q.x1 - q.x0;
      Object.assign(r, {
        fill: (r.fill * len(r) + o.fill * len(o)) / (len(r) + len(o)),
        y1: Math.max(r.y1, o.y1), x0: Math.min(r.x0, o.x0), x1: Math.max(r.x1, o.x1),
      });
      found.splice(j, 1);
      j = i; // die längere Linie erreicht vielleicht weitere Stücke
    }
  }
  const rules = found.filter((g) => g.x1 - g.x0 >= 8 * mm).map((g) => {
    // Freier Platz darüber: bis zur ersten Zeile mit etwas Gedrucktem über der Linie.
    const a = Math.min(g.x1 - 1, g.x0 + Math.round(mm));
    const b = Math.max(a + 1, g.x1 - Math.round(mm));
    const limit = Math.max(0, g.y0 - Math.round(25 * mm));
    let y = g.y0 - 3;
    while (y > limit && across.count(y, a, b) < Math.max(1, 0.02 * (b - a))) y--;
    return { y: g.y0 / scale, t: (g.y1 + 1 - g.y0) / scale, x0: g.x0 / scale, x1: g.x1 / scale, free: (g.y0 - 1 - y) / scale };
  }).sort((p, q) => p.y - q.y || p.x0 - q.x0);

  // Senkrechte Linien: dasselbe auf dem gedrehten Bild.
  const turned = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) turned[x * height + y] = dark[y * width + x];
  }
  // Senkrecht nur durchgezogene Linien, sonst sähen Buchstaben untereinander wie eine aus
  const down = scanLines(turned, height, width, mm, { minLen: 8 * mm, cover: 0.25, gaps: 1 });
  const columns = down.groups.map((g) => ({ x: g.y0 / scale, t: (g.y1 + 1 - g.y0) / scale, y0: g.x0 / scale, y1: g.x1 / scale }))
    .sort((p, q) => p.x - q.x || p.y0 - q.y0);
  return { rules, columns };
}

// Zusammenhängende dunkle Flächen (auch über Ecken), als umschließende Rechtecke in Pixeln:
// [x0, y0, x1, y1] je Fläche. Zeile für Zeile über Läufe dunkler Pixel; ein Lauf, der einen Lauf
// der Zeile darüber berührt, gehört zu dessen Fläche (Union-Find). Das sieht jedes Pixel einmal
// an, statt jedes dunkle mit acht Nachbarn: Auf einem dunklen Foto ist das ein Vielfaches schneller.
function darkAreas(dark, width, height) {
  let size = 1 << 14;
  let parent = new Int32Array(size);
  let box = new Int32Array(4 * size); // je Lauf x0, y0, x1, y1; gültig an der Wurzel
  let runX0 = new Int32Array(size);
  let runX1 = new Int32Array(size);
  const grow = () => {
    size *= 2;
    const more = (a, n) => { const b = new Int32Array(n); b.set(a); return b; };
    [parent, runX0, runX1, box] = [more(parent, size), more(runX0, size), more(runX1, size), more(box, 4 * size)];
  };
  const root = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  let runs = 0;
  let prev = 0; // erster Lauf der Zeile darüber
  for (let y = 0; y < height; y++) {
    const first = runs;
    const base = y * width;
    let k = prev;
    let x = 0;
    while (x < width) {
      if (!dark[base + x]) { x++; continue; }
      const a = x;
      while (x < width && dark[base + x]) x++;
      const b = x - 1;
      if (runs === size) grow();
      const id = runs++;
      runX0[id] = a;
      runX1[id] = b;
      parent[id] = id;
      box[4 * id] = a;
      box[4 * id + 1] = y;
      box[4 * id + 2] = b;
      box[4 * id + 3] = y;
      while (k < first && runX1[k] < a - 1) k++;
      for (let j = k; j < first && runX0[j] <= b + 1; j++) {
        const p = root(j);
        const q = root(id);
        if (p === q) continue;
        parent[q] = p;
        if (box[4 * q] < box[4 * p]) box[4 * p] = box[4 * q];
        if (box[4 * q + 1] < box[4 * p + 1]) box[4 * p + 1] = box[4 * q + 1];
        if (box[4 * q + 2] > box[4 * p + 2]) box[4 * p + 2] = box[4 * q + 2];
        if (box[4 * q + 3] > box[4 * p + 3]) box[4 * p + 3] = box[4 * q + 3];
      }
    }
    prev = first;
  }
  const out = [];
  for (let i = 0; i < runs; i++) if (parent[i] === i) out.push([box[4 * i], box[4 * i + 1], box[4 * i + 2], box[4 * i + 3]]);
  return out;
}

// Ankreuzkästchen (R48): kleine, geschlossene, leere Quadrate von etwa 3 bis 8 mm („☐ ja ☐ nein“).
// Jede zusammenhängende dunkle Fläche wird vermessen. Ein Kästchen ist fast quadratisch, auf allen
// vier Seiten durchgezogen und innen leer. Buchstaben wie O oder D fallen an den Seiten heraus
// (rund), ausgemalte Quadrate innen, Tabellen und Kästchenpapier an der Größe: Ihre Linien hängen
// zusammen. Ein Kästchen, das an einer Linie klebt, gehört zu ihr und wird nicht erkannt.
const BOX_MM = { min: 2.5, max: 8.5 };
function findBoxes(dark, width, height, scale) {
  const mm = MM * scale;
  const min = BOX_MM.min * mm;
  const max = BOX_MM.max * mm;
  const boxes = [];
  for (const [x0, y0, x1, y1] of darkAreas(dark, width, height)) {
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w < min || h < min || w > max || h > max || Math.abs(w - h) > 0.2 * Math.max(w, h)) continue;
    // Rand: in einem Streifen von 0,4 mm an jeder Seite fast überall etwas Dunkles
    const band = Math.max(2, Math.round(0.4 * mm));
    const lit = (xa, xb, ya, yb) => {
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) if (dark[y * width + x]) return true;
      return false;
    };
    let top = 0;
    let bottom = 0;
    let left = 0;
    let right = 0;
    for (let x = x0; x <= x1; x++) {
      if (lit(x, x, y0, y0 + band - 1)) top++;
      if (lit(x, x, y1 - band + 1, y1)) bottom++;
    }
    for (let y = y0; y <= y1; y++) {
      if (lit(x0, x0 + band - 1, y, y)) left++;
      if (lit(x1 - band + 1, x1, y, y)) right++;
    }
    if (Math.min(top / w, bottom / w, left / h, right / h) < 0.85) continue;
    // Innen (ohne den Rand) fast nichts
    let inner = 0;
    let area = 0;
    for (let y = y0 + band + 1; y <= y1 - band - 1; y++) {
      for (let x = x0 + band + 1; x <= x1 - band - 1; x++) { area++; inner += dark[y * width + x]; }
    }
    if (!area || inner > 0.05 * area) continue;
    boxes.push({ x: x0 / scale, y: y0 / scale, w: w / scale, h: h / scale });
  }
  return boxes.sort((a, b) => a.y - b.y || a.x - b.x);
}

// Linien, die ein Feld trifft: in seiner Höhe (oder knapp darunter, wenn das Feld auf der Linie
// endet) und über mindestens die halbe Breite. Auf die Feldbreite gekürzt.
function rulesInBox(rules, box) {
  const out = [];
  for (const r of rules) {
    if (r.y < box.y || r.y > box.y + box.h + 1.5 * MM) continue;
    const x0 = Math.max(r.x0, box.x);
    const x1 = Math.min(r.x1, box.x + box.w);
    if (x1 - x0 < 0.5 * box.w) continue;
    out.push({ y: r.y, x0, x1 });
  }
  out.sort((a, b) => a.y - b.y);
  // Zweimal erkannte Linie (z. B. doppelt gezogen): nur einmal beschreiben
  return out.filter((r, i) => i === 0 || r.y - out[i - 1].y > 2 * MM);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Ankreuzkästchen unter einem Tipp (R48): das erkannte Kästchen, dessen Mitte am nächsten liegt,
 * wenn der Tipp darin oder knapp daneben liegt. Ein Finger trifft ein 4-mm-Kästchen selten genau:
 * Die Trefferfläche ist ein Quadrat von mindestens size (11 mm auf dem Blatt, am Desktop etwa
 * 35 px), sonst 1,5 mm um das Kästchen. Die Beschriftung gleich daneben („ja“) trifft so auch.
 * Für 44 px auf dem Bildschirm gibt die App size passend zur Ansicht mit (sheet.js, tap).
 * @param {{boxes?: Array}} page  aus detectLines
 * @param {number} [size]  Seitenlänge der Trefferfläche in Punkten
 * @returns {{x: number, y: number, w: number, h: number}|null}
 */
function boxAt(page, x, y, size = 11 * MM) {
  let best = null;
  let near = Infinity;
  for (const b of page.boxes ?? []) {
    const rx = Math.max(1.5 * MM, (size - b.w) / 2);
    const ry = Math.max(1.5 * MM, (size - b.h) / 2);
    if (x < b.x - rx || x > b.x + b.w + rx || y < b.y - ry || y > b.y + b.h + ry) continue;
    const d = Math.hypot(x - (b.x + b.w / 2), y - (b.y + b.h / 2));
    if (d < near) { best = b; near = d; }
  }
  return best;
}

// Tabellenzelle um einen Punkt: je eine Linie darüber, darunter, links und rechts, die die
// Zelle ganz einfassen. null, wenn der Punkt in keiner Tabelle liegt.
function cellAt(page, x, y) {
  const rules = page.rules ?? [];
  const columns = page.columns ?? [];
  const spans = (r) => r.x0 - 1 * MM <= x && r.x1 + 1 * MM >= x;
  const above = rules.filter((r) => r.y <= y && spans(r)).pop();
  const below = rules.find((r) => r.y > y && spans(r));
  if (!above || !below || below.y - above.y < 4 * MM || below.y - above.y > 60 * MM) return null;
  // Senkrechte Linien werden an Kreuzungen erst ein Stück weiter erkannt
  const covers = (c) => c.y0 <= above.y + 3 * MM && c.y1 >= below.y - 3 * MM;
  const left = columns.filter((c) => c.x <= x && covers(c)).pop();
  const right = columns.find((c) => c.x > x && covers(c));
  if (!left || !right || right.x - left.x < 6 * MM) return null;
  // Innen, mit etwas Abstand zu den Rändern; die untere Linie bleibt außerhalb, damit der Text
  // mittig in der Zelle steht statt auf ihrem Rand.
  const x0 = left.x + left.t + 0.8 * MM;
  const y0 = above.y + above.t + 0.8 * MM;
  return { x: x0, y: y0, w: right.x - 0.8 * MM - x0, h: below.y - 1.6 * MM - y0 };
}

/**
 * Feld zu einem Tipp auf die Seite: in einer Tabelle die Zelle; auf oder über einer Linie die
 * Linie samt gleich langen, leeren Linien im gleichen Abstand darunter und darüber
 * (mehrzeilige Antwort) und Platz zum Schreiben darüber; sonst ein Feld für eine Zeile.
 * @param {{width: number, height: number, rules?: Array, columns?: Array}} page  aus detectLines
 * Bei mehreren Linien steht in row zusätzlich das Feld nur für die angetippte Linie: vom Rand der
 * Linie darüber (oder dem Platz über der ersten) bis knapp unter sie. Die Felder der Linien eines
 * Blocks stoßen so genau aneinander.
 * @param {{x: number, y: number, w: number, h: number}[]} [taken]  Felder, die schon auf der Seite
 *   liegen: Das Feld für eine Zeile (ohne Linie) legt sich nicht darüber und nicht über erkannte
 *   Ankreuzkästchen (R48)
 * @returns {{x: number, y: number, w: number, h: number, snapped: boolean, cell?: true, row?: {x: number, y: number, w: number, h: number}}|null}
 *   cell: eine Tabellenzelle. null: Ohne Linie ist neben den anderen Feldern kein Platz für ein Feld.
 */
function fieldAt(page, x, y, taken = []) {
  const cell = cellAt(page, x, y);
  if (cell) return { ...cell, snapped: true, cell: true };
  const rules = page.rules ?? [];
  const near = rules.filter((r) => x >= r.x0 - 3 * MM && x <= r.x1 + 3 * MM && r.y >= y - 3 * MM && r.y <= y + 10 * MM);
  if (!near.length) return freeField(page, x, y, taken);
  // Am liebsten die Linie, auf die man schreiben würde: knapp unter dem Finger
  const first = near.reduce((best, r) => (Math.abs(r.y - y - 3 * MM) < Math.abs(best.y - y - 3 * MM) ? r : best));
  const similar = rules
    .filter((r) => Math.abs(r.x0 - first.x0) < 4 * MM && Math.abs(r.x1 - first.x1) < 4 * MM)
    .sort((a, b) => a.y - b.y);
  let lo = similar.indexOf(first);
  let hi = lo;
  let gap = null;
  // Nächste Linie gehört dazu: gleicher Abstand, und zwischen beiden steht nichts
  const joins = (upper, lower) => {
    const g = lower.y - upper.y;
    return g >= 4 * MM && g <= 15 * MM && (gap === null || Math.abs(g - gap) < 0.25 * gap) && lower.free >= 0.7 * (g - upper.t);
  };
  while (hi + 1 < similar.length && joins(similar[hi], similar[hi + 1])) { gap ??= similar[hi + 1].y - similar[hi].y; hi++; }
  while (lo > 0 && joins(similar[lo - 1], similar[lo])) { gap ??= similar[lo].y - similar[lo - 1].y; lo--; }
  const block = similar.slice(lo, hi + 1);
  const top = block[0];
  const room = Math.max(0, top.free - 0.6 * MM);
  const head = clamp(gap ? Math.min(0.85 * gap, room) : room, 4 * MM, 10 * MM);
  const x0 = Math.min(...block.map((r) => r.x0));
  const x1 = Math.max(...block.map((r) => r.x1));
  const y0 = Math.max(0, top.y - head);
  const box = { x: x0, y: y0, w: x1 - x0, h: block[block.length - 1].y + 1.2 * MM - y0, snapped: true };
  if (block.length > 1) {
    const i = block.indexOf(first);
    const from = i > 0 ? block[i - 1].y + 1.2 * MM : y0;
    box.row = { x: x0, y: from, w: x1 - x0, h: first.y + 1.2 * MM - from };
  }
  return box;
}

// Feld für eine Zeile, wo keine Linie ist: etwa 40 mm breit (R48: vorher 70 mm, die über
// Nachbaroptionen und Felder reichten), 10 mm hoch, der Tipp links in der Mitte. Liegt schon ein
// Feld oder ein erkanntes Ankreuzkästchen im Weg, endet es davor: rechts oder links vom Tipp
// schmaler, darüber oder darunter niedriger. So reicht ein Feld auf der Beschriftung einer Option
// nicht über das Kästchen der nächsten. Bleibt dabei weniger als 6 × 4 mm, gibt es kein Feld (null).
const FREE = { w: 40 * MM, h: 10 * MM, gap: 0.5 * MM, minW: 6 * MM, minH: 4 * MM };
function freeField(page, x, y, taken = []) {
  const w = Math.min(FREE.w, page.width - 4 * MM);
  const box = { x: clamp(x - 2 * MM, 2 * MM, page.width - w - 2 * MM), y: clamp(y - FREE.h / 2, 0, page.height - FREE.h), w, h: FREE.h };
  let [x0, y0, x1, y1] = [box.x, box.y, box.x + box.w, box.y + box.h];
  const all = [...taken, ...(page.boxes ?? [])];
  const inside = (f) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h;
  if (all.some(inside)) return null;
  // Erst seitlich kürzen (Felder neben dem Tipp), dann in der Höhe (Felder darüber, darunter)
  for (const side of [true, false]) {
    for (const f of all) {
      if (f.x >= x1 || f.x + f.w <= x0 || f.y >= y1 || f.y + f.h <= y0) continue;
      const beside = f.y <= y && f.y + f.h >= y;
      if (side !== beside) continue;
      if (beside && f.x > x) x1 = Math.min(x1, f.x - FREE.gap);
      else if (beside) x0 = Math.max(x0, f.x + f.w + FREE.gap);
      else if (f.y > y) y1 = Math.min(y1, f.y - FREE.gap);
      else y0 = Math.max(y0, f.y + f.h + FREE.gap);
    }
  }
  if (x1 - x0 < FREE.minW || y1 - y0 < FREE.minH) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, snapped: false };
}

// Linien einer Seite, wie die App sie sucht. Fotos vertragen nach dem Ausgleich eine höhere Schwelle.
// Sehr helle Linien (Word „Grau 15 %“, #D9D9D9) liegen bei PDFs über der üblichen Schwelle: Findet der
// erste Durchlauf kaum etwas, noch einmal heller suchen. Die Prüfung „darüber und darunter hell“
// hält Text dabei weiter heraus. Ankreuzkästchen sucht sie danach nur einmal, in den dunklen Pixeln
// des Durchlaufs, der gilt.
function findLines(gray, width, height, scale, { photo = false } = {}) {
  const white = paperWhite(gray);
  let dark = darkMask(gray, photo ? 0.86 : 0.8, white);
  let found = linesIn(dark, width, height, scale);
  if (!photo && found.rules.length < 3) {
    const pale = darkMask(gray, 0.93, white);
    const light = linesIn(pale, width, height, scale);
    if (light.rules.length > found.rules.length) [found, dark] = [light, pale];
  }
  return { ...found, boxes: findBoxes(dark, width, height, scale) };
}

/**
 * Wie viel in einem Rechteck der Seite gedruckt ist: die Zahl dunkler Pixel (Grau unter 150).
 * Die Eingabe eines Felds stellt sich damit über das Feld, wenn sie darunter Text verdecken würde.
 * @param {{gray: Uint8Array, width: number, height: number, scale: number}} ink  Graustufen der
 *   Seite, scale Pixel je Punkt
 * @param {{x: number, y: number, w: number, h: number}} box  in Punkten
 */
function inkIn(ink, box) {
  const x0 = Math.max(0, Math.floor(box.x * ink.scale));
  const y0 = Math.max(0, Math.floor(box.y * ink.scale));
  const x1 = Math.min(ink.width, Math.ceil((box.x + box.w) * ink.scale));
  const y1 = Math.min(ink.height, Math.ceil((box.y + box.h) * ink.scale));
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = y * ink.width + x0; x < x1; x++, i++) if (ink.gray[i] < 150) n++;
  }
  return n;
}

// Dateien, die kein PDF und kein Bild sind, aber oft fürs Arbeitsblatt gewählt werden: aus welchem
// Programm sie kommen (dort lässt sich das Blatt als PDF speichern). RTF schreiben viele Programme
// (TextEdit, WordPad, Word), es bekommt einen eigenen Hinweis. Dazu Bildarten, die nicht jeder
// Browser öffnet (HEIC vom iPhone, TIFF vom Scanner).
const OFFICE = {
  doc: 'Word', docx: 'Word', docm: 'Word', dotx: 'Word',
  odt: 'LibreOffice', ods: 'LibreOffice', odp: 'LibreOffice',
  pages: 'Pages', numbers: 'Numbers', key: 'Keynote',
  ppt: 'PowerPoint', pptx: 'PowerPoint', xls: 'Excel', xlsx: 'Excel',
  goodnotes: 'GoodNotes',
};

/**
 * Welche Art Datei das ist, nach Endung und Typ.
 * @returns {{kind: 'office', app: string} | {kind: 'rtf'} | {kind: 'heic'} | {kind: 'tiff'} | null}  null: PDF,
 *   Bild oder unbekannt (dann entscheidet der Versuch, sie zu öffnen)
 */
function fileKind(name, type = '') {
  const ext = /\.([a-z0-9]+)$/i.exec(String(name))?.[1]?.toLowerCase() ?? '';
  if (OFFICE[ext]) return { kind: 'office', app: OFFICE[ext] };
  if (ext === 'rtf') return { kind: 'rtf' };
  if (/^(heic|heif)$/.test(ext) || /image\/hei[cf]/i.test(type)) return { kind: 'heic' };
  if (/^tiff?$/.test(ext) || /image\/tiff/i.test(type)) return { kind: 'tiff' };
  return null;
}

// Lesereihenfolge: Seite, dann von oben nach unten; was etwa auf einer Höhe liegt, von links.
// Nach der Oberkante, nicht der Mitte: Stehen nebeneinander Felder mit verschieden vielen Linien,
// käme sonst das kürzere rechte vor das linke.
function orderFields(fields) {
  const top = (f) => f.y;
  return [...fields].sort((a, b) => a.page - b.page || (Math.abs(top(a) - top(b)) > 3 * MM ? top(a) - top(b) : a.x - b.x));
}

// Fester Startwert je Feld (aus seiner Id): gleiche Texte in zwei Feldern sehen verschieden
// aus, und ein Feld behält sein Aussehen, wenn andere dazukommen.
function fieldSeed(id) {
  let h = 2166136261;
  for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return h;
}

/**
 * Kreuz in einem Ankreuzkästchen (R48): zwei Striche von Ecke zu Ecke, etwas schief und gebogen
 * wie von Hand, immer gleich für dasselbe Feld. In Punkten, wie die Striche aus layoutBox.
 * @param {{id: string, x: number, y: number, w: number, h: number}} f
 * @param {{penWidthMm?: number, seed?: number}} [options]
 */
function crossStrokes(f, options = {}) {
  let state = ((options.seed ?? 1) * 7919 + fieldSeed(f.id)) >>> 0;
  const rnd = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32 - 0.5; // -0,5 … 0,5
  };
  const width = (options.penWidthMm ?? 0.35) * MM;
  const line = ([ax, ay], [bx, by]) => {
    const bow = rnd() * 0.16; // Bogen quer zum Strich, bis 8 % der Länge
    const points = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const lift = bow * Math.sin(Math.PI * t);
      points.push([ax + (bx - ax) * t - (by - ay) * lift, ay + (by - ay) * t + (bx - ax) * lift]);
    }
    return { points, width };
  };
  const at = (u, v) => [f.x + f.w * (u + rnd() * 0.14), f.y + f.h * (v + rnd() * 0.14)];
  return [line(at(0.12, 0.1), at(0.92, 0.93)), line(at(0.9, 0.08), at(0.1, 0.94))];
}

// Eine Seite des Blatts setzen: die Felder, die auf ihr liegen.
function layoutPage(page, fields, table, options) {
  const out = { width: page.width, height: page.height, strokes: [], blanks: [], texts: [], image: page.jpeg ? { jpeg: page.jpeg } : null };
  const missing = new Set();
  const approx = new Set();
  const results = new Map();
  for (const f of fields) {
    if (f.check) { out.strokes.push(...crossStrokes(f, options)); continue; }
    if (!String(f.text ?? '').trim()) continue;
    const box = { x: f.x, y: f.y, w: f.w, h: f.h, rules: rulesInBox(page.rules ?? [], f) };
    const res = layoutBox(f.text, table, box, { ...options, seed: (options.seed ?? 1) * 7919 + fieldSeed(f.id) });
    out.strokes.push(...res.strokes);
    out.blanks.push(...res.blanks);
    out.texts.push(...res.texts);
    for (const c of res.missing) missing.add(c);
    for (const c of res.approx ?? []) approx.add(c);
    results.set(f.id, { overflow: res.overflow, xHeightMm: res.xHeightMm });
  }
  return { page: out, missing, approx, results };
}

/**
 * Alle Felder setzen.
 * @param {{width: number, height: number, jpeg?: Uint8Array, rules?: Array}[]} pages
 * @param {{id: string, page: number, x: number, y: number, w: number, h: number, text: string}[]} fields
 * @param {Map} table  aus glyphTable()
 * @param {object} options  wie layoutBox
 * @param {object|null} [cache]  ein Objekt, das von Aufruf zu Aufruf bleibt (R38): Seiten, deren
 *   Felder, Blatt, Handschrift und Optionen gleich geblieben sind, kommen von dort, als dasselbe
 *   Objekt. Beim Tippen wird so nur die Seite des Felds neu gesetzt, und wer etwas je Seite
 *   zwischenspeichert (GoodNotes-Dateien, Vorschaubilder), erkennt unveränderte Seiten daran.
 * @returns {{pages: Array, missing: string[], approx: string[], fields: Map<string, {overflow: boolean, xHeightMm: number}>}}
 *   pages wie bei layoutText, mit image: {jpeg} für render.js
 */
function layoutSheet(pages, fields, table, options = {}, cache = null) {
  const key = JSON.stringify(options);
  const memo = cache ?? {};
  if (memo.pages !== pages || memo.table !== table || memo.key !== key) Object.assign(memo, { pages, table, key, done: [] });
  const onPage = pages.map(() => []);
  for (const f of fields) onPage[f.page]?.push(f);
  const missing = new Set();
  const approx = new Set();
  const results = new Map();
  const out = pages.map((page, p) => {
    const sig = JSON.stringify(onPage[p].map((f) => [f.id, f.x, f.y, f.w, f.h, f.text ?? '', f.check === true]));
    let done = memo.done[p];
    if (done?.sig !== sig) {
      done = { sig, ...layoutPage(page, onPage[p], table, options) };
      memo.done[p] = done;
    }
    for (const c of done.missing) missing.add(c);
    for (const c of done.approx) approx.add(c);
    for (const [id, r] of done.results) results.set(id, r);
    return done.page;
  });
  return { pages: out, missing: [...missing], approx: [...approx], fields: results };
}

/**
 * Mehrere Antworten auf einmal (etwa aus einem Chat) auf die Felder verteilen.
 * "1. … 2. …", "1) …", "a) … b) …" landen in Feld 1, 2 …; Spiegelstriche und Absätze der Reihe
 * nach; ein einzelner Absatz mit mehreren Zeilen zeilenweise, wenn es mehrere Felder gibt.
 * @param {string} text
 * @param {number} count  Zahl der Felder
 * @returns {{answers: (string|undefined)[], unplaced: number}}  answers: Index = Feld (in
 *   Lesereihenfolge), undefined = Feld bleibt, wie es ist; unplaced: Antworten ohne Feld (eine
 *   Nummer über der Zahl der Felder, mehr Absätze als Felder)
 */
function placeAnswers(text, count) {
  // Markdown aus Chatbots fällt weg, bevor nach Nummern gesucht wird (plaintext.js, wie beim
  // Textfeld): sonst wird „**1.**“ nicht erkannt und alles rutscht ein Feld weiter. Lücken
  // („____“) bleiben, Spiegelstriche werden zu „– “. Überschriften („## Aufgabe 1“) werden zur
  // Zeile: In ein Feld gehört keine, und „Aufgabe 1“ ist dann eine Nummer.
  const clean = plainText(text, { headings: false }).trim();
  if (!clean) return { answers: [], unplaced: 0 };
  if (count < 1) return { answers: [], unplaced: 1 };
  if (count === 1) return { answers: [clean], unplaced: 0 };
  // Marken: „1.“ „1)“ „1:“, „a)“ „(a)“, Aufzählungszeichen, auch „Aufgabe 1:“, „Frage 2“, „Task 3)“
  // als eigene Zeile oder vor der Antwort.
  const all = [...clean.matchAll(/^([ \t]*)(?:(?:(\d{1,2})[.):]|\(?([a-z])\)|([-*•–]))[ \t]+|(?:aufgabe|frage|nr\.?|nummer|task|question|exercise)[ \t]*(\d{1,2})[.):]?(?:[ \t]+|(?=\n|$)))/gim)];
  // Nur die äußerste Ebene zählt: eingerückte Unterpunkte („   - …“) gehören zur Antwort darüber.
  const depth = (m) => m[1].replace(/\t/g, '    ').length;
  const outer = all.filter((m) => depth(m) === Math.min(...all.map(depth)));
  // Gibt es Nummern, zählen nur sie; Buchstaben und Striche hängen dann an der laufenden Antwort.
  // Kommt eine Nummer doppelt vor („1. Mai 1990“ oder „2) 3 + 4 = 7“ mitten in einer Antwort),
  // zählen nur die aufsteigenden. Sonst bestimmt die Nummer das Feld, auch in anderer Reihenfolge.
  const num = (m) => (m[2] ?? m[5]) !== undefined ? Number(m[2] ?? m[5]) : null;
  const letter = (m) => (m[3] ? m[3].toLowerCase().charCodeAt(0) - 96 : null);
  const pick = (key) => {
    const keyed = outer.filter((m) => key(m) !== null && key(m) >= 1);
    if (new Set(keyed.map(key)).size === keyed.length) return keyed;
    return keyed.reduce((out, m) => {
      if (!out.length || key(m) > key(out[out.length - 1])) out.push(m);
      return out;
    }, []);
  };
  let marks = pick(num);
  let key = num;
  if (marks.length < 2) { marks = pick(letter); key = letter; }
  if (marks.length < 2) { marks = outer; key = null; }
  if (marks.length >= 2) {
    // Was vor der Liste steht („Hier die Antworten:“), fällt weg.
    const out = [];
    let unplaced = 0;
    marks.forEach((m, i) => {
      const text = clean.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : clean.length).trim();
      const at = key ? key(m) - 1 : i;
      if (at < count) out[at] = text;
      else unplaced++;
    });
    return { answers: out, unplaced };
  }
  let parts = clean.split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) parts = clean.split('\n').map((p) => p.trim()).filter(Boolean);
  return { answers: parts.slice(0, count), unplaced: Math.max(0, parts.length - count) };
}

/** Wie placeAnswers(), nur die Antworten je Feld. */
function splitAnswers(text, count) {
  return placeAnswers(text, count).answers;
}

/**
 * Was „Verteilen“ mit den Feldern macht.
 * @param {(string|undefined)[]} answers  aus placeAnswers(), Index = Feld in Lesereihenfolge
 * @param {string[]} texts  bisheriger Text der Felder, in Lesereihenfolge
 * @param {{onlyEmpty?: boolean}} [o]  onlyEmpty: Felder mit Text behalten ihn
 * @returns {{texts: (string|undefined)[], filled: number, kept: number, replaced: number}}
 *   texts: neuer Text je Feld (undefined = bleibt); filled: Felder, die eine Antwort bekommen;
 *   kept: Antworten, die wegfallen, weil ihr Feld schon Text hat; replaced: Felder, deren Text
 *   durch einen anderen ersetzt wird
 */
function fillPlan(answers, texts, { onlyEmpty = false } = {}) {
  const out = [];
  let filled = 0;
  let kept = 0;
  let replaced = 0;
  texts.forEach((old, i) => {
    const answer = answers[i];
    if (typeof answer !== 'string') return;
    const has = Boolean(old?.trim());
    if (has && onlyEmpty) { kept++; return; }
    if (has && old !== answer) replaced++;
    out[i] = answer;
    filled++;
  });
  return { texts: out, filled, kept, replaced };
}

export { fileKind, estimateSkew, findSheet, insetQuad, quadSpans, detectLines, findBoxes, findLines, rulesInBox, cellAt, boxAt, fieldAt, freeField, inkIn, orderFields, fieldSeed, crossStrokes, layoutSheet, placeAnswers, splitAnswers, fillPlan };
