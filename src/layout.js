// Textsatz: Text → Seiten mit Strichen in PDF-Punkten (Ursprung oben links).
// Jedes Zeichen bekommt eine Variante und kleine Schwankungen in Größe, Lage
// und Neigung, damit kein Wort wie gestempelt aussieht. Der Zufall hängt am Wort und
// an der Zeile, nicht an allem, was davor steht: Eine Korrektur ändert nur ihr Wort.
// layoutText() füllt ganze Seiten, layoutBox() ein Feld auf einem Arbeitsblatt
// (worksheet.js); beide nutzen denselben Setzer.

import { MM } from './pdf.js?v=aac2d992';
import { measureXHeight } from './profile.js?v=88619d25';
import { densify } from './geometry.js?v=fb287a83';
import { rng, hash } from './random.js?v=100ea841';
import { isCustomChar, MARKS } from './charset.js?v=21abbf36';
import { readLine, markupPlain, SIGNS, HEADING_SCALE } from './markup.js?v=c9b90ca6';

// Ränder in mm. A5 und A3 sind A4 mal 1/√2 bzw. √2; die Ränder wachsen nicht ganz mit,
// so wie man auch auf A3 keine 3 cm Rand lässt. Karten und Umschläge (R45, R31) liegen quer.
const FORMATS = {
  a3: { width: 841.89, height: 1190.55, margins: { top: 28, right: 20, bottom: 20, left: 28 } },
  a4: { width: 595.28, height: 841.89, margins: { top: 22, right: 15, bottom: 15, left: 22 } },
  a5: { width: 419.53, height: 595.28, margins: { top: 16, right: 11, bottom: 11, left: 16 } },
  // US Letter, 8,5 × 11 Zoll, Ränder wie A4
  letter: { width: 612, height: 792, margins: { top: 22, right: 15, bottom: 15, left: 22 } },
  // Seitengröße der geprüften GoodNotes-Vorlage (ca. 160 × 208 mm).
  standard: { width: 455.04, height: 588.45, margins: { top: 15, right: 10, bottom: 10, left: 14 } },
  a6: { width: 297.64, height: 419.53, margins: { top: 12, right: 8, bottom: 8, left: 12 } },
  // A6 quer, 148 × 105 mm: Postkarte und Karteikarte
  'a6-landscape': { width: 419.53, height: 297.64, margins: { top: 10, right: 10, bottom: 8, left: 12 } },
  // A7 quer, 105 × 74 mm: kleine Karteikarte
  'a7-landscape': { width: 297.64, height: 209.76, margins: { top: 8, right: 7, bottom: 6, left: 8 } },
  // Umschläge: DL 220 × 110 mm, C6 162 × 114 mm
  dl: { width: 623.62, height: 311.81, margins: { top: 12, right: 15, bottom: 10, left: 15 } },
  c6: { width: 459.21, height: 323.15, margins: { top: 12, right: 12, bottom: 10, left: 12 } },
};

const DEFAULTS = {
  xHeightMm: 3.2,
  lineSpacingMm: 9,
  letterSpacing: 0.18, // Abstand zwischen Buchstaben, Anteil der x-Höhe
  minGap: 0.02, // kleinster Abstand; fertige Handschriften setzen nach Vorschub und dürfen enger
  wordSpacing: 0.9, // Wortabstand, Anteil der x-Höhe
  natural: 0.5, // 0 = gleichmäßig, 1 = sehr unruhig
  penWidthMm: 0.35,
  seed: 1,
  headings: true, // „# “ am Zeilenanfang als Überschrift (markup.js); in Feldern nicht
  align: 'left', // Ausrichtung der Absätze ohne eigene (->…<-, R45): left, center, right
};

// Platz, den eine Zeile über und unter der Grundlinie braucht, als Vielfaches der x-Höhe.
// Die Schreibkästchen lassen 2,2 und 1,25 (charset.js); geschrieben wird meist knapper, und
// eine einzelne lange Ober- oder Unterlänge darf etwas aus dem Feld ragen.
const ASCENT = 2.0;
const DESCENT = 0.8;

// Einzug je Leerzeichen am Zeilenanfang, als Anteil der x-Höhe: drei Leerzeichen unter „1. “
// rücken etwa so weit ein wie „1. “ breit ist.
const LEAD = 0.6;

// Auszeichnung (R30, markup.js): Farben am Strich, als [r, g, b] von 0 bis 1. Rot wie die Farbe
// „rot“ im Text-Link (compose.js), Textmarker in Gelb. Ein Strich ohne color hat die Farbe der Datei.
const INK_RED = [198 / 255, 40 / 255, 40 / 255];
const INK_MARK = [1, 0.91, 0.4];
// Gezogene Linien, in x-Höhen: y über (negativ) oder unter der Grundlinie, Überstand links und
// rechts; width: Breite des Textmarkers (sonst die Stiftbreite). Der Textmarker bleibt über der
// Grundlinie, damit die Papierlinie zu sehen ist (in GoodNotes deckt er).
const DECOR = {
  under: { y: 0.3, pad: [0.05, 0.15] },
  strike: { y: -0.45, pad: [0.1, 0.1] },
  mark: { y: -0.66, pad: [0.06, 0.06], width: 1 },
};
const STYLES = ['under', 'strike', 'mark', 'red'];
const styleOf = (g) => Object.fromEntries(STYLES.filter((k) => g[k]).map((k) => [k, g[k]]));

const SUBSTITUTES = {
  '“': '"', '”': '"', '„': '"', '‟': '"', '«': '"', '»': '"', '″': '"',
  '‘': "'", '’': "'", '‚': "'", '‹': "'", '›': "'", '`': "'", '´': "'", '′': "'",
  '–': '-', '—': '-', '‐': '-', '‑': '-', '−': '-',
  '…': '...', 'ß': 'ss', 'ẞ': 'SS', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ä': 'ae', 'ö': 'oe', 'ü': 'ue',
  '×': 'x', ' ': ' ',
};

// Kopierter Text (PDF, Webseite, Word, Chatbot) bringt unsichtbare oder zerlegte Zeichen mit:
// „u“ + Trema statt „ü“, geschützte und schmale Leerzeichen, Zeilentrenner, Null-Breite-Zeichen,
// BOM, Steuerzeichen, Emoji-Varianten und Hautfarben (die Handschrift hat eine Farbe). Ohne
// Aufräumen fehlen Umlaut-Punkte, Wörter kleben zusammen und „Fehlt“ zeigt Zeichen, die man nicht
// sieht. Der Verbinder in Emoji wie 👨‍👩‍👧 bleibt: Sie sind ein Zeichen. Der weiche Trennstrich
// (SHY) bleibt auch: Dort darf breakLines() ein Wort mit Trennstrich teilen (R40).
const SHY = '\u00ad';
function cleanText(text) {
  const s = String(text).normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029\u0085\v\f]/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[^\P{Cc}\n]|[^\P{Cf}\u200d\u00ad]|[\ufe0e\ufe0f\u{1F3FB}-\u{1F3FF}]/gu, '');
  const parts = s.split('\u200d');
  let out = parts[0];
  for (let i = 1; i < parts.length; i++) {
    out += (/\p{Extended_Pictographic}$/u.test(out) && /^\p{Extended_Pictographic}/u.test(parts[i]) ? '\u200d' : '') + parts[i];
  }
  return out;
}

// Was beim Lesen ein Zeichen ist: ein Buchstabe mit seinen Akzenten, ein Emoji samt Verbinder
// (👨‍👩‍👧), eine Flagge aus zwei Buchstaben-Symbolen (🇩🇪). So zählt ein Emoji als ein fehlendes
// Zeichen und bekommt eine Lücke, nicht drei. Ohne Intl.Segmenter, damit es überall gleich ist.
const UNITS = /\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\p{M}*(?:\u200d\p{Extended_Pictographic}\p{M}*)*|[^\p{M}]\p{M}*|\p{M}+/gu;
const units = (word) => word.match(UNITS) ?? [];
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

// Formeln (R33): x^{2} hochgestellt, H_{2}O tiefgestellt, {a+b}/{2} als Bruch mit gezogenem
// Strich. Nur mit geschweiften Klammern, damit Text bleibt, wie er ist: km/h, und/oder, 24/7,
// 12/24/2026, max_muster@web.de, snake_case und x^2. Drinnen darf eine Ebene Klammern stehen
// (e^{x_{1}}, {x^{2}}/{2}). Leerzeichen in einer Formel trennen keine Wörter, ein Bruch bricht
// nicht um: Sie werden vor dem Teilen zu TIE (cleanText lässt kein solches Zeichen im Text). Nur
// wenn eine Formel breiter ist als die Zeile, passt breakLines() sie ein (fitFormula).
const INNER = String.raw`(?:[^{}\n]|\{[^{}\n]*\})+`;
const FORMULA = new RegExp(String.raw`([\^_])\{(${INNER})\}|\{(${INNER})\}\/\{(${INNER})\}`, 'g');
const TIE = '\u0000';
const tieFormulas = (s) => s.replace(FORMULA, (m) => m.replaceAll(' ', TIE));
// Was in den Formeln steht, ohne ihre Schreibweise (für missingChars)
const formulaText = (s) => s.replace(FORMULA, (m, op, inner, num, den) => ` ${formulaText(op ? inner : `${num} ${den}`)} `);
// Zähler und Nenner im Bruch, Anteil der Schriftgröße (hoch- und tiefgestellt: SMALL)
const FRACTION = 0.7;
// So weit wird ein Bruch, der breiter ist als die Zeile, höchstens verkleinert
const MIN_FIT = 0.5;

// Umbruch in einem Wort (R40): nach Bindestrich, Gedankenstrich und Schrägstrich, wenn davor und
// danach je mindestens zwei Zeichen stehen und nicht beides Ziffern sind (km/h, 24/7, 12/24/2026
// und 1-2 bleiben ganz). Am weichen Trennstrich mit Trennstrich. Passt ein Wort gar nicht in die
// Zeile, wird es zwischen zwei Buchstaben mit Trennstrich geteilt, mindestens MIN_PART Buchstaben
// je Teil (forceSplit).
const BREAK_AFTER = new Set(['-', '–', '/']);
const MIN_PART = 3;
const canBreakAfter = (us, k) => BREAK_AFTER.has(us[k]) && k >= 2 && us.length - k - 1 >= 2
  && !(/\p{N}/u.test(us[k - 1]) && /\p{N}/u.test(us[k + 1]));

// Wie ein Zeichen aus mehreren Codepunkten gesetzt wird. chars: einzeln zu setzen (fehlt eins
// davon, wird nur das zur Lücke); missing: das Ganze fehlt (ein Emoji); approx: ohne Akzent
// gesetzt, den es nicht als ein Zeichen gibt („q̃“ als q, wie é als e).
function plan(unit, table) {
  if (table.has(unit)) return { chars: [unit] };
  const base = [...unit.replace(/[\p{M}\u200d]/gu, '')];
  if (!base.length) return { chars: [] }; // Akzent ohne Buchstaben: kein Platz, fehlt nicht
  if (base.length === 1 && base[0] === unit) return { chars: base };
  if (built(unit, table)) return { chars: [unit] }; // „q̃“ aus q und ~ (R44)
  const all = base.every((c) => resolve(c, table));
  if (!all && EMOJI.test(unit)) return { missing: unit };
  return { chars: base, approx: all && /\p{M}/u.test(unit) && !EMOJI.test(unit) };
}

// Liefert eine Folge von {variants, scale, rise} für ein Zeichen, oder null. rise: senkrechter
// Versatz nach oben in x-Höhen (hochgestellt positiv, tiefgestellt negativ). Eigene Kästchen
// haben Vorrang, dann gebaute Zeichen (built), dann Ersatz („ß“ als „ss“). approx: ohne Akzent.
function resolve(char, table, depth = 0) {
  if (table.has(char)) return [{ variants: table.get(char), scale: 1 }];
  if (depth > 1) return null;
  const made = built(char, table);
  if (made) return made;
  const sub = SUBSTITUTES[char];
  if (sub) {
    const parts = [...sub].map((c) => resolve(c, table, depth + 1));
    if (parts.every(Boolean)) return parts.flat();
  }
  const plain = char.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (plain !== char && plain.length === 1 && table.has(plain)) return [{ variants: table.get(plain), scale: 1, approx: true }];
  const lower = char.toLowerCase();
  const upper = char.toUpperCase();
  if (lower !== char && table.has(lower)) return [{ variants: table.get(lower), scale: 1.3 }];
  if (upper !== char && table.has(upper)) return [{ variants: table.get(upper), scale: 0.75 }];
  return null;
}

// ---- Gebaute Zeichen (R37, R44) ----
// Zeichen, die eine Handschrift nicht als eigenes Kästchen hat, aus vorhandenen Strichen: ² und
// ₂ aus Ziffern (kleiner, höher oder tiefer), • aus „.“, ° aus „o“, → aus „-“ mit Spitze, ½ aus
// 1 / 2, Buchstaben mit Akzent aus Grundbuchstabe und Akzent. Je Handschrift gemerkt, damit
// dieselben Varianten-Objekte wiederkommen (Varianten-Wechsel im Wort, verdichtete Striche).

// Hoch- und tiefgestellt: 0,6-fach, höher oder tiefer, gemessen an der Höhe der Ziffern dieser
// Handschrift. Auch für x^{2} und H_{2}O (R33).
const SMALL = 0.6;
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉';

// Die Cedille hängt unten, alle anderen Akzente (charset.js, MARKS) stehen oben.
const BELOW = new Set(['¸']);

const BUILT = new WeakMap(); // Tabelle → {memo: Map(Zeichen → Folge oder null), Maße}
function builtOf(table) {
  let b = BUILT.get(table);
  if (!b) BUILT.set(table, (b = { memo: new Map(), metrics: null }));
  return b;
}
function built(char, table) {
  const { memo } = builtOf(table);
  if (!memo.has(char)) memo.set(char, build(char, table));
  return memo.get(char);
}

const middle = (values, fallback) => {
  if (!values.length) return fallback;
  const v = [...values].sort((a, b) => a - b);
  return v[v.length >> 1];
};

// Maße einer Handschrift in x-Höhen: wie hoch Ziffern und Großbuchstaben sind und wie hoch
// und tief gestellt wird. Hochgestelltes endet oben etwa dort, wo Großbuchstaben enden.
function metrics(table) {
  const b = builtOf(table);
  if (b.metrics) return b.metrics;
  const xh = measureXHeight(table);
  const heights = (chars) => [...chars].flatMap((c) => (table.get(c) ?? []).map((v) => -(v.minY + v.shift) / xh)).filter((h) => h > 0.5);
  const digit = middle(heights('0123456789'), 1.45);
  const top = Math.max(digit, middle(heights('ABDEFHIKLMNPRTUVWXYZ'), digit));
  b.metrics = { xh, digit, top, sup: top + 0.05 - SMALL * digit, sub: -0.2 * digit };
  return b.metrics;
}

function build(char, table) {
  const one = (c, scale, rise = 0) => (table.has(c) ? { variants: table.get(c), scale, rise } : null);
  const all = (...parts) => (parts.every(Boolean) ? parts : null);
  const m = metrics(table);
  if (char.length === 1 && SUPERSCRIPTS.includes(char)) return all(one(String(SUPERSCRIPTS.indexOf(char)), SMALL, m.sup));
  if (char.length === 1 && SUBSCRIPTS.includes(char)) return all(one(String(SUBSCRIPTS.indexOf(char)), SMALL, m.sub));
  if (char === '•') return bullet(table);
  if (char === '°') return all(one('o', 0.45, m.top - 0.45)); // klein, oben bündig mit den Ziffern
  if (char === '½') return all(one('1', SMALL, m.top - SMALL * m.digit), one('/', 0.8), one('2', SMALL));
  if (char === '→') return arrow(table);
  return accented(char, table);
}

function inkBox(strokes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const st of strokes) {
    for (const [x, y] of st) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

// Neue Striche für eine Variante, ihr Vorschub wächst mit: Abstand links und rechts der Tinte
// (bei fertigen Handschriften der Rand im Vorschub) bleibt, wie er war.
function reshaped(v, char, strokes) {
  const was = inkBox(v.strokes);
  const now = inkBox(strokes);
  return { ...v, char, strokes, minX: now.minX - (was.minX - v.minX), maxX: now.maxX + (v.maxX - was.maxX), minY: now.minY, maxY: now.maxY };
}

// → aus dem eigenen Bindestrich: auf gut anderthalb x-Höhen gestreckt, am rechten Ende eine
// Spitze in einem Zug, je Variante ein wenig anders.
function arrow(table) {
  const dashes = table.get('-');
  if (!dashes) return null;
  const { xh } = metrics(table);
  const variants = dashes.map((v, i) => {
    const ink = inkBox(v.strokes);
    const k = Math.min(4, Math.max(1, (1.5 * xh) / Math.max(ink.maxX - ink.minX, 1e-6)));
    const line = v.strokes.map((st) => st.map(([x, y]) => [ink.minX + (x - ink.minX) * k, y]));
    let tip = line[0][0];
    for (const st of line) for (const p of st) if (p[0] > tip[0]) tip = p;
    const r = rng(hash('→', i));
    const len = 0.36 * xh * r.range(0.9, 1.1);
    const up = r.range(0.42, 0.56);
    const down = r.range(0.42, 0.56);
    const head = [[tip[0] - len * Math.cos(up), tip[1] - len * Math.sin(up)], [...tip], [tip[0] - len * Math.cos(down), tip[1] + len * Math.sin(down)]];
    return reshaped(v, '→', [...line, head]);
  });
  return [{ variants, scale: 1 }];
}

// • an der Stelle des eigenen Punkts, aber auf halber x-Höhe und gefüllt: ein Punkt ist von
// Hand oft nur ein winziger Strich, vergrößert sähe er aus wie ein Bindestrich. Darum eine
// kleine Spirale, wie man einen dicken Punkt malt, je Variante ein wenig anders.
function bullet(table) {
  const dots = table.get('.');
  if (!dots) return null;
  const { xh } = metrics(table);
  const variants = dots.map((v, i) => {
    const ink = inkBox(v.strokes);
    const r = rng(hash('•', i));
    const radius = 0.16 * xh * r.range(0.9, 1.1);
    const cx = (ink.minX + ink.maxX) / 2;
    const cy = -0.5 * xh - v.shift;
    const start = r.range(0, 2 * Math.PI);
    // erst ein Kreis, dann nach innen
    const spiral = Array.from({ length: 31 }, (_, k) => {
      const t = k / 30;
      const a = start + t * 2.4 * 2 * Math.PI;
      const rr = radius * Math.min(1, (1 - t) / 0.6);
      return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
    });
    return reshaped(v, '•', [spiral]);
  });
  return [{ variants, scale: 1 }];
}

// ˇ fehlt den fertigen Handschriften: dann ein ^ auf dem Kopf.
function accentForms(table, accent) {
  if (table.has(accent)) return table.get(accent);
  if (accent !== 'ˇ' || !table.has('^')) return null;
  return table.get('^').map((v) => {
    const b = inkBox(v.strokes);
    return { ...v, strokes: v.strokes.map((st) => st.map(([x, y]) => [x, b.minY + b.maxY - y])) };
  });
}

// é aus e und ´ (R44): eigene Kästchen für é haben Vorrang (resolve). Der Akzent sitzt mittig
// über dem oberen Teil des Buchstabens, mit etwas Luft, die Cedille unter dem unteren Teil. Wie
// groß und wo er im Kästchen geschrieben wurde, zählt nicht; zu große werden kleiner. Unter
// einem Akzent verliert i (und j) seinen Punkt. Mehrere Akzente stehen übereinander.
function accented(char, table) {
  const [base, ...marks] = char.normalize('NFD');
  if (!marks.length || !table.has(base)) return null;
  const accents = [];
  for (const m of marks) {
    const forms = MARKS[m] ? accentForms(table, MARKS[m]) : null;
    if (!forms?.length) return null;
    accents.push({ below: BELOW.has(MARKS[m]), forms });
  }
  const { xh } = metrics(table);
  const variants = table.get(base).map((v, i) => {
    const height = (y) => -(y + v.shift); // über der Grundlinie, in Glyphen-Einheiten
    let strokes = v.strokes;
    if ((base === 'i' || base === 'j') && accents.some((a) => !a.below)) {
      const rest = strokes.filter((st) => Math.min(...st.map(([, y]) => height(y))) < 1.1 * xh);
      if (rest.length) strokes = rest;
    }
    const pts = strokes.flat();
    const top = Math.max(...pts.map(([, y]) => height(y)));
    const bottom = Math.min(...pts.map(([, y]) => height(y)));
    const centre = (lo, hi) => {
      const xs = pts.filter(([, y]) => height(y) >= lo && height(y) <= hi).map(([x]) => x);
      return xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : (v.minX + v.maxX) / 2;
    };
    const tall = top > 1.25 * xh; // Großbuchstabe oder Oberlänge: flacher, näher dran
    const out = [...strokes];
    let above = top;
    for (const { below, forms } of accents) {
      const form = forms[i % forms.length];
      const b = inkBox(form.strokes);
      const k = Math.min(1,
        (0.8 * xh) / Math.max(b.maxX - b.minX, 1e-6),
        ((below ? 0.5 : tall ? 0.36 : 0.45) * xh) / Math.max(b.maxY - b.minY, 1e-6));
      const cx = below ? centre(bottom, bottom + 0.3 * xh) : centre(top - 0.3 * xh, top);
      const mid = (b.minX + b.maxX) / 2;
      // Höhe über der Grundlinie, auf der die Unterkante (oben) bzw. Oberkante (Cedille) liegt
      const at = below ? bottom + 0.02 * xh : above + (tall ? 0.1 : 0.16) * xh;
      const place = ([x, y]) => [cx + (x - mid) * k, -(below ? at - (y - b.minY) * k : at + (b.maxY - y) * k) - v.shift];
      out.push(...form.strokes.map((st) => st.map(place)));
      if (!below) above = at + (b.maxY - b.minY) * k;
    }
    const box = inkBox(out);
    return { ...v, char, strokes: out, minY: box.minY, maxY: box.maxY };
  });
  return [{ variants, scale: 1 }];
}

// Neu würfeln (R32): Ein Wort, das o.rolls nennt, würfelt mit diesem Zusatz und der Zahl der
// Würfe. Gültig sind ganze Zahlen ab 1; was sonst in einem Link steht, zählt nicht.
const ROLL = '\u21bb';
const rollOf = (rolls, id) => {
  const n = rolls && Object.hasOwn(rolls, id) ? rolls[id] : 0;
  return Number.isInteger(n) && n > 0 ? n : 0;
};

// Zufall einer Zeile (Welle, Schräge, Einzug) aus Startwert und Zeilennummer. „\n“ und „\t“
// stehen nie in einem Wort, so kommt keine Zeile auf den Zufall eines Worts.
const lineRng = (seed, i, part) => rng(hash(seed, part, i));

// Wo die Zeilen anfangen, als Anteil 0–1 des größten Einzugs. Von Hand trifft man den linken
// Rand nie genau: Der Anfang wandert über ein paar Zeilen langsam nach rechts oder links und
// springt dazu von Zeile zu Zeile ein wenig. Jede Zeile würfelt aus ihrer Nummer; die Wanderung
// ist die abklingende Summe der Würfe der Zeilen davor (je Zeile 0,75-mal, nach 16 Zeilen
// vergessen). Gemerkt, weil der Umbruch schon vorher wissen muss, wie viel Platz jede Zeile hat.
function lineStarts(seed) {
  const throws = [];
  const roll = (i) => (throws[i] ??= (() => { const r = lineRng(seed, i, '\t'); return [r.gauss(), r.gauss()]; })());
  const starts = [];
  return (i) => {
    if (starts[i] === undefined) {
      let drift = 0;
      for (let k = Math.max(0, i - 16); k <= i; k++) drift = 0.75 * drift + 0.66 * roll(k)[0]; // langsame Wanderung, Streuung etwa 1
      const z = 0.75 * drift + 0.66 * roll(i)[1]; // plus Sprung je Zeile, Streuung etwa 1
      starts[i] = Math.max(0, Math.min(1, 0.5 + z / 4));
    }
    return starts[i];
  };
}

// Setzer für eine Schriftgröße: macht aus Text Zeilen und aus Zeilen Striche. Jedes Wort würfelt
// mit eigenem Startwert aus Startwert, Wort und dem wievielten Vorkommen im Absatz (Varianten,
// Größe, Neigung, Abstände, der Wortabstand davor), jede Zeile aus ihrer Nummer (Welle, Einzug).
// Gleiche Einstellungen ergeben so dieselbe Handschrift, und eine Korrektur in Absatz 1 lässt
// Absatz 4 stehen, solange sich der Umbruch nicht verschiebt.
function typesetter(table, o) {
  const n = Math.max(0, Math.min(1, o.natural));
  const xh = measureXHeight(table);
  const xhPt = o.xHeightMm * MM;
  const s = xhPt / xh; // Punkte pro Glyphen-Einheit
  const penPt = o.penWidthMm * MM;

  // Einzug von Zeile i, nie nach links über den Rand hinaus. Bei mittlerer Schwankung bis gut
  // eine x-Höhe (Standard 0 bis 4 mm), in schmalen Feldern höchstens 8 % der Breite (room).
  const starts = lineStarts(o.seed);
  const indent = (i, room) => Math.min(n * 2.5 * xhPt, 0.08 * room) * starts(i);

  const missing = new Set();
  const approx = new Set(); // ohne Akzent gesetzt (é als e): lässt sich als eigenes Zeichen nachschreiben
  const dense = new Map();
  const denseStrokes = (v) => {
    if (!dense.has(v)) dense.set(v, v.strokes.map((st) => densify(st, 0.5 / s)));
    return dense.get(v);
  };

  // Ein Zeichen, das die Handschrift nicht hat, wird eine Lücke in Zeichenbreite statt nichts:
  // So fällt es auf, und man kann es später von Hand nachtragen. Die Vorschau zeichnet dort ein
  // blasses Kästchen (render.js, blanks), PDF und GoodNotes lassen die Stelle frei. Ohne Zufall,
  // damit die übrigen Zeichen dieselben Varianten behalten. Was fehlt, hat immer eine Lücke:
  // Unsichtbares räumt cleanText() vorher weg, Akzente ohne Buchstaben übergeht plan().
  function blank(char) {
    missing.add(char);
    const k = /\p{P}/u.test(char) ? 0.45 : /[\p{Lu}\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(char) ? 1.1 : 0.85;
    return [{ blank: char, width: k * xhPt, f: 1, rot: 0, dy: 0, gap: xhPt * Math.max(o.minGap, o.letterSpacing) }];
  }

  // Auszeichnung, die gerade gilt (markup.js): je Art die Nummer ihres Abschnitts oder 0. Jede
  // Glyphe trägt sie (paint); placeLine() zieht danach Linien unter, durch oder hinter gleich
  // ausgezeichnete Glyphen. Die Nummer trennt zwei Abschnitte, die zufällig aneinanderstoßen.
  let style = {};
  let spans = 0;
  const paint = (g) => Object.assign(g, style);

  // Ein Wort mit seinem Zufall r. Im selben Wort kommt dieselbe Variante nicht zweimal
  // hintereinander („Kaffee“), über Wörter hinweg darf sie: Sonst hinge jedes Wort am vorigen.
  // Formeln darin (FORMULA) werden je eine Glyphe aus Teilen, ihr Inhalt ist wieder ein Wort.
  function wordGlyphs(w, r, lastVariant = new Map()) {
    // Ein Zeichen, wie man es liest (units): Emoji aus mehreren Teilen und Flaggen am Stück.
    // Platzhalter aus markup.js schalten Auszeichnung an und aus oder stehen für ein Zeichen.
    const unit = (u) => {
      const sign = SIGNS.get(u);
      if (sign?.style) {
        const { [sign.style]: was, ...rest } = style;
        style = sign.on ? { ...rest, [sign.style]: ++spans } : rest;
        return [];
      }
      if (sign) u = sign.char;
      const p = plan(u, table);
      // Das Zeichen, wie es im Text stand, an der ersten seiner Glyphen (für die Textebene im
      // PDF, R41): „é“ ohne eigenes Kästchen ist dann „é“ und nicht „e“, „½“ nicht „1/2“.
      const tagged = (gs) => { gs.forEach((g, k) => { g.source = k ? '' : u; }); return gs; };
      if (p.missing) return tagged(blank(p.missing).map(paint));
      if (p.approx) approx.add(u);
      return tagged(p.chars.flatMap((c) => instance(c, r, lastVariant)).map(paint));
    };
    // Trennstellen merkt sich die Glyphe davor: hard (nach - – /), soft (weicher Trennstrich, der
    // selbst nichts zeichnet). breakLines() teilt dort, wenn das Wort nicht mehr in die Zeile passt.
    const run = (part) => {
      const us = units(part).filter((u, k, all) => u !== SHY || (k > 0 && k < all.length - 1 && all[k - 1] !== SHY));
      const out = [];
      us.forEach((u, k) => {
        if (u === SHY) {
          if (out.length) out[out.length - 1].soft = true;
          return;
        }
        const gs = unit(u);
        if (gs.length && canBreakAfter(us, k)) gs[gs.length - 1].hard = true;
        out.push(...gs);
      });
      return out;
    };
    const plain = (t) => t.split(TIE).flatMap((part, i) => [...(i ? [paint(spacer())] : []), ...run(part)]);
    if (!w.includes('{')) return plain(w);
    const out = [];
    let at = 0;
    for (const m of w.matchAll(FORMULA)) {
      out.push(...plain(w.slice(at, m.index)));
      const outer = style;
      out.push(Object.assign(formula(m, r, lastVariant), outer));
      at = m.index + m[0].length;
    }
    return [...out, ...plain(w.slice(at))];
  }

  // ---- Formeln (R33) ----
  // Eine Formel ist eine Glyphe aus Teilen {g, dx, dy} (Punkte, ab ihrer linken Kante und ihrer
  // Grundlinie), mit ihrem Umriss top/bottom (über der Grundlinie positiv). So bricht sie nicht
  // um, und placeLine() zeichnet die Teile mit Welle und Einzug der Zeile.
  const letterGap = (r) => xhPt * Math.max(o.minGap, o.letterSpacing + n * 0.05 * r.gauss());
  const spacer = () => ({ spacer: true, width: 0.5 * Math.max(0.3, o.wordSpacing) * xhPt, f: 1, rot: 0, dy: 0, gap: 0 });
  // kind: 'row' (hoch- oder tiefgestellt) oder 'fraction'
  const group = (kind, parts, width, gap, top, bottom) => ({ kind, parts, width, gap, top, bottom, f: 1, rot: 0, dy: 0 });

  function formula([, op, inner, num, den], r, lastVariant) {
    const m = metrics(table);
    if (op) {
      const b = row(wordGlyphs(inner, r, lastVariant), SMALL);
      const rise = (op === '^' ? m.sup : m.sub) * xhPt;
      return group('row', b.parts.map((p) => ({ ...p, dy: p.dy - rise })), b.width, letterGap(r), b.top + rise, b.bottom + rise);
    }
    // Bruch: Zähler und Nenner kleiner und mittig, dazwischen der Bruchstrich. Nenner aus Ziffern
    // und aus kleinen Buchstaben stehen gleich tief.
    const above = wordGlyphs(num, r, lastVariant);
    const below = wordGlyphs(den, r, lastVariant);
    const a = row(above, FRACTION);
    const b = row(below, FRACTION);
    const pad = 0.15 * xhPt;
    const width = Math.max(a.width, b.width) + 2 * pad;
    const bar = fractionBar(width - pad, r);
    const clear = 0.2 * xhPt;
    const up = bar.axis + clear - a.bottom;
    const down = Math.max(b.top, FRACTION * m.digit * xhPt) + clear - bar.axis;
    const centred = (p, w, dy) => ({ ...p, dx: p.dx + (width - w) / 2, dy: p.dy + dy });
    const g = group('fraction', [
      ...a.parts.map((p) => centred(p, a.width, -up)),
      { g: bar.g, dx: pad / 2, dy: 0 },
      ...b.parts.map((p) => centred(p, b.width, down)),
    ], width, letterGap(r), up + a.top, b.bottom - down);
    g.inline = () => inlineFraction(above, below, num, den);
    g.source = `${above.map(plainOf).join('')}/${below.map(plainOf).join('')}`;
    return g;
  }

  // Ein Bruch, der auch halb so groß nicht in die Zeile passt, auf der Zeile als (Zähler)/(Nenner)
  // in voller Größe: Das bricht um wie Text. Mit eigenem Zufall, damit die Zeichen davor und danach
  // bleiben, wie sie sind. null, wenn der Handschrift „/“ oder eine Klammer fehlt.
  function inlineFraction(above, below, num, den) {
    if (![...'/()'].every((c) => resolve(c, table))) return null;
    const r = rng(hash(o.seed, '/', num, den));
    const last = new Map();
    const mark = (c) => instance(c, r, last);
    const wrap = (glyphs) => (glyphs.length > 1 ? [...mark('('), ...glyphs, ...mark(')')] : glyphs);
    return [...wrap(above), ...mark('/'), ...wrap(below)];
  }

  // Eine Formel, die breiter ist als die Zeile (width), passend machen. Hoch- und Tiefgestelltes
  // wird wieder zu einzelnen Glyphen an derselben Stelle und bricht dann um wie ein Wort. Ein Bruch
  // wird kleiner, bis er passt, höchstens auf die Hälfte; danach steht er auf der Zeile (inline).
  // Gibt die Glyphen zurück, die an die Stelle von g treten.
  function fitFormula(g, width) {
    if (g.kind === 'row') {
      return g.parts.map((p, i) => {
        const next = g.parts[i + 1];
        return { ...p.g, dy: g.dy + p.dy + p.g.dy, gap: next ? next.dx - p.dx - p.g.width : g.gap };
      });
    }
    const k = (width / g.width) * (1 - 1e-9); // knapp darunter, damit es sicher passt
    const flat = k < MIN_FIT && g.inline ? g.inline() : null;
    if (flat) return flat.map((x) => ({ ...x, ...styleOf(g) }));
    return [{ ...shrink(g, k), dy: g.dy, gap: g.gap }];
  }

  // Glyphen nebeneinander, um k verkleinert: Teile und Umriss (Punkte)
  function row(glyphs, k) {
    const parts = [];
    let x = 0;
    let top = 0;
    let bottom = 0;
    glyphs.forEach((g, i) => {
      if (i) x += glyphs[i - 1].gap * k;
      const small = shrink(g, k);
      parts.push({ g: small, dx: x, dy: 0 });
      const e = extent(small);
      top = Math.max(top, e.top);
      bottom = Math.min(bottom, e.bottom);
      x += small.width;
    });
    return { parts, width: x, top, bottom };
  }

  function shrink(g, k) {
    const out = { ...g, f: g.f * k, width: g.width * k, gap: g.gap * k, dy: g.dy * k };
    if (g.parts) {
      out.parts = g.parts.map((p) => ({ g: shrink(p.g, k), dx: p.dx * k, dy: p.dy * k }));
      out.top = g.top * k;
      out.bottom = g.bottom * k;
      out.inline = null; // ein Bruch in einer Formel wird nur kleiner
    }
    return out;
  }

  // Umriss einer Glyphe über ihrer Grundlinie (Punkte, oben positiv), ohne Neigung
  function extent(g) {
    if (g.parts) return { top: g.top - g.dy, bottom: g.bottom - g.dy };
    if (g.spacer) return { top: 0, bottom: 0 };
    if (g.blank) return { top: 1.5 * xhPt * g.f - g.dy, bottom: -0.25 * xhPt * g.f - g.dy };
    const v = g.variant;
    return { top: -(g.dy + (v.minY + v.shift) * s * g.f), bottom: -(g.dy + (v.maxY + v.shift) * s * g.f) };
  }

  // Bruchstrich: der eigene Bindestrich, auf die Breite des Bruchs gezogen, auf der Höhe, auf der
  // er als Minus steht (zwischen 0,3 und 0,8 x-Höhen). Ohne Bindestrich ein gerader Strich.
  // axis: Höhe der Mitte über der Grundlinie (Punkte).
  function fractionBar(length, r) {
    const { xh } = metrics(table);
    const len = length / s;
    const dash = table.has('-') ? r.pick(table.get('-')) : null;
    let strokes = [[[0, -0.5 * xh], [len / 2, -0.52 * xh], [len, -0.5 * xh]]];
    if (dash) {
      const ink = inkBox(dash.strokes);
      const k = len / Math.max(ink.maxX - ink.minX, 1e-6);
      const mid = -((ink.minY + ink.maxY) / 2 + dash.shift);
      const lift = Math.min(0.8 * xh, Math.max(0.3 * xh, mid)) - mid;
      strokes = dash.strokes.map((st) => st.map(([x, y]) => [(x - ink.minX) * k, y + dash.shift - lift]));
    }
    const b = inkBox(strokes);
    const variant = { char: '-', strokes, minX: 0, maxX: len, minY: b.minY, maxY: b.maxY, shift: 0 };
    return { g: { variant, f: 1, rot: 0, dy: 0, width: length, gap: 0 }, axis: -((b.minY + b.maxY) / 2) * s };
  }

  function instance(char, r, lastVariant) {
    const seq = resolve(char, table);
    if (!seq) return blank(char);
    if (seq.some((p) => p.approx) && isCustomChar(char)) approx.add(char);
    return seq.map(({ variants, scale, rise = 0 }) => {
      const last = lastVariant.get(variants);
      const pool = variants.length > 1 ? variants.filter((v) => v !== last) : variants;
      const variant = r.pick(pool);
      lastVariant.set(variants, variant);
      const f = scale * (1 + n * 0.05 * r.gauss());
      return {
        variant,
        f,
        rot: (n * 2.2 * r.gauss() * Math.PI) / 180,
        dy: n * 0.05 * xhPt * r.gauss() - rise * xhPt,
        width: (variant.maxX - variant.minX) * s * f,
        gap: xhPt * Math.max(o.minGap, o.letterSpacing + n * 0.05 * r.gauss()),
      };
    });
  }

  const wordWidth = (glyphs) => glyphs.reduce((sum, g, i) => sum + g.width + (i ? glyphs[i - 1].gap : 0), 0);

  // Was eine Glyphe als Text bedeutet (R41): das Zeichen aus dem Text, bei Formeln ihr Inhalt
  // (x², H₂O als „x2“, „H2O“, Brüche als „1/2“), ein Trennstrich als „-“.
  const plainOf = (g) => g.source ?? (g.parts ? g.parts.map((p) => plainOf(p.g)).join('')
    : g.spacer ? ' ' : g.added ? '-' : g.blank ?? g.variant?.char ?? '');

  // Trennstrich am Ende einer geteilten Zeile (R40): der eigene Bindestrich, mit eigenem Zufall
  // aus Wort und Stelle, damit die Zeichen davor bleiben, wie sie sind. Leer, wenn er fehlt.
  // In einer Überschrift so groß wie sie und ausgezeichnet wie die Glyphe davor (prev).
  const dash = (word, piece, prev) => (resolve('-', table)
    ? instance('-', rng(hash(o.seed, word.key, piece, SHY)), new Map()).map((g) => ({ ...shrink(g, word.scale), ...styleOf(prev), added: true }))
    : []);

  // Größter Anfang des Worts bis zu einer Trennstelle, der in avail passt: {head, tail} oder null.
  // Am weichen Trennstrich kommt ein Trennstrich dazu.
  function breakAt(glyphs, avail, word, piece) {
    for (let j = glyphs.length - 1; j >= 1; j--) {
      const g = glyphs[j - 1];
      if (!g.hard && !g.soft) continue;
      const head = g.soft ? [...glyphs.slice(0, j), ...dash(word, piece, g)] : glyphs.slice(0, j);
      if (wordWidth(head) <= avail) return { head, tail: glyphs.slice(j) };
    }
    return null;
  }

  // Ein Wort, das allein nicht in die Zeile passt, zwangsweise teilen: in einer Formel an einem
  // ihrer Leerzeichen (es fällt weg), sonst mit Trennstrich zwischen zwei Buchstaben, mindestens
  // MIN_PART Buchstaben je Teil. In Zahlen und Rechnungen („x=1234567“, „1+2+3“, eine IBAN) läse
  // sich ein Trennstrich als Minus oder Bereich: Dort, und wo es sonst nicht geht (schmales Feld,
  // kurzes Wort), so viel wie passt, ohne Trennstrich.
  function forceSplit(glyphs, maxWidth, word, piece) {
    let k = 1;
    while (k < glyphs.length && wordWidth(glyphs.slice(0, k + 1)) <= maxWidth) k++;
    if (k < glyphs.length) for (let j = k; j > 0; j--) if (glyphs[j].spacer) return { head: glyphs.slice(0, j), tail: glyphs.slice(j) };
    if (resolve('-', table)) {
      const letter = glyphs.map((g) => !g.parts && !g.spacer && /\p{L}/u.test(g.variant?.char ?? g.blank ?? ''));
      const total = letter.filter(Boolean).length;
      let before = letter.slice(0, Math.min(k, glyphs.length - 1)).filter(Boolean).length; // Buchstaben vor j
      for (let j = Math.min(k, glyphs.length - 1); j >= 1; j--) {
        if (letter[j - 1] && letter[j] && before >= MIN_PART && total - before >= MIN_PART) {
          const head = [...glyphs.slice(0, j), ...dash(word, piece, glyphs[j - 1])];
          if (wordWidth(head) <= maxWidth) return { head, tail: glyphs.slice(j) };
        }
        if (letter[j - 1]) before--;
      }
    }
    return { head: glyphs.slice(0, k), tail: glyphs.slice(k) };
  }

  // Absätze → Zeilen aus Wörtern (greedy Umbruch; Wörter brechen an Trennstellen um, überlange
  // werden geteilt). widthFor(i): Breite, die Zeile i zur Verfügung hat. Jede Zeile trägt in lead
  // ihren Einzug.
  function breakLines(text, widthFor) {
    const lines = [];
    const everywhere = new Map(); // Wort → wie oft schon im ganzen Text (für o.rolls)
    let afterHeading = false; // die Zeile davor ist eine Überschrift
    for (const paragraph of cleanText(text).split('\n')) {
      // Auszeichnung der Zeile (R30, markup.js): Überschrift, Liste, Abschnitte im Text
      const { spaces, heading, list, text: body, align = o.align, pageBreak } = readLine(paragraph, { headings: o.headings });
      // „---“ (R45): hier beginnt eine neue Seite (layoutText). Eine leere Zeile, die das weiß.
      if (pageBreak) {
        lines.push(Object.assign([], { lead: 0, pageBreak: true }));
        afterHeading = false;
        continue;
      }
      // Leerzeichen am Anfang (ein Tab zählt vier) rücken den ganzen Absatz ein, etwa die
      // Unterpunkte einer Liste aus dem Chat. Höchstens 40 % der Zeile. Mittig und rechts nicht.
      const lead = align === 'left' ? Math.min(spaces * LEAD * xhPt, 0.4 * widthFor(lines.length)) : 0;
      // Eine Überschrift ist unterstrichen, über alle ihre Zeilen
      style = heading ? { under: ++spans } : {};
      // Je Wort ein eigener Zufall: Startwert, Wort und wievieltes Vorkommen im Absatz. Der
      // Wortabstand davor kommt aus demselben, auch am Zeilenanfang, wo er wegfällt. Weiche
      // Trennstriche und Auszeichnung zählen dabei nicht: Sie ändern nichts am Aussehen des Worts.
      // Neu gewürfelt (R32): o.rolls zählt je Wort (id: Wort und wievieltes Vorkommen im ganzen
      // Text), wie oft. Nur dieses Wort würfelt dann anders, alle anderen bleiben.
      const seen = new Map();
      const words = tieFormulas(body).split(/ +/).filter(Boolean).map((text) => {
        const key = [...text].map((c) => (c === SHY ? '' : SIGNS.has(c) ? SIGNS.get(c).char ?? '' : c)).join('');
        const k = seen.get(key) ?? 0;
        seen.set(key, k + 1);
        const all = everywhere.get(key) ?? 0;
        everywhere.set(key, all + 1);
        const id = `${key}${SHY}${all}`;
        const roll = rollOf(o.rolls, id);
        const r = rng(roll ? hash(o.seed, key, k, ROLL, roll) : hash(o.seed, key, k));
        const glyphs = wordGlyphs(text, r);
        const space = xhPt * Math.max(0.3, o.wordSpacing + n * 0.12 * r.gauss());
        return { glyphs, space, key: `${key}${SHY}${k}`, id, scale: 1 };
      }).filter((w) => w.glyphs.length);
      style = {};
      // Größer ist eine Überschrift (#: 1,4-fach, ##: 1,2-fach) nur auf einer Zeile: Passt sie so
      // nicht, wird sie kleiner, bis sie passt, und bricht erst in Textgröße um. Zwei große Zeilen
      // untereinander liefen ineinander, die Linie der einen durch die Großbuchstaben der nächsten.
      const free = lines.length > 0 && lines[lines.length - 1].length > 0; // Zeile davor beschrieben
      let scale = 1;
      if (heading && words.length) {
        const width = words.reduce((sum, w, k) => sum + (k ? w.space : 0) + wordWidth(w.glyphs), 0);
        const fit = (widthFor(lines.length + (free ? 1 : 0)) - lead) / width;
        scale = Math.max(1, Math.min(HEADING_SCALE[heading - 1], fit * (1 - 1e-9)));
      }
      if (scale > 1) {
        for (const w of words) {
          w.glyphs = w.glyphs.map((g) => shrink(g, scale));
          w.space *= scale;
          w.scale = scale;
        }
      }
      // Unter einer Überschrift bleibt eine Zeile frei (gap), wie im Heft, über einer großen auch:
      // Ihre Ober- und Unterlängen reichen weiter als eine Zeile, und die Linie stieße an die
      // Großbuchstaben darunter. Am Anfang und neben einer leeren Zeile nicht; oben auf einer
      // Seite fällt sie weg (layoutText).
      if (words.length && (scale > 1 || afterHeading) && free) lines.push(Object.assign([], { lead: 0, gap: true }));
      afterHeading = heading > 0 && words.length > 0;
      // Ein Listenpunkt hat einen hängenden Einzug: Seine weiteren Zeilen beginnen unter dem Text
      // nach der Marke („– “, „1. “), nicht unter der Marke.
      const first = lines.length;
      let hang = 0;
      const room = (i) => Math.max(xhPt, widthFor(i) - lead - (i > first ? hang : 0));
      const push = (l) => { l.lead = lead + (lines.length > first ? hang : 0); l.align = align; lines.push(l); };
      if (list && words.length > 1 && align === 'left') hang = Math.min(wordWidth(words[0].glyphs) + words[1].space, 0.3 * room(first));
      let line = [];
      let used = 0;
      const flush = () => { push(line); line = []; used = 0; };
      for (const word of words) {
        let glyphs = word.glyphs;
        let piece = 0; // wievielter Teil des Worts, für den Zufall des Trennstrichs
        while (glyphs.length) {
          const i = lines.length;
          const space = line.length ? word.space : 0;
          if (used + space + wordWidth(glyphs) <= room(i)) {
            line.push({ glyphs, space, id: word.id });
            used += space + wordWidth(glyphs);
            break;
          }
          // Bis zu einer Trennstelle auf diese Zeile, der Rest auf die nächste
          const cut = breakAt(glyphs, room(i) - used - space, word, piece);
          if (cut) {
            line.push({ glyphs: cut.head, space, id: word.id });
            flush();
            glyphs = cut.tail;
            piece++;
            continue;
          }
          // Steht schon etwas auf der Zeile, kommt das Wort auf die nächste. Außer es ist nur die
          // Marke eines Listenpunkts („1.“, „–“): Dahinter passt es auch auf der nächsten Zeile
          // nicht (hängender Einzug), es wird gleich hier geteilt, sonst stünde die Marke allein.
          const marker = list && i === first && line.length === 1 && room(i) - used - space >= 0.5 * room(i);
          if (line.length && !marker) { flush(); continue; }
          // Allein auf der Zeile (oder hinter der Marke) und zu breit. Formeln, die so nicht auf die
          // Zeile passen, passend machen (R33): Hoch- und Tiefgestelltes breiter als die Zeile
          // überall im Wort, einen Bruch, wenn er vorn steht. Was ihm folgt, etwa ein Punkt, soll
          // mit auf die Zeile, wenn es kurz ist.
          const maxWidth = room(i) - used - space;
          const rest = wordWidth(glyphs) - glyphs[0].width;
          const fit = rest < 0.25 * maxWidth ? maxWidth - rest : maxWidth;
          const wide = (g, at) => (g.kind === 'row' ? g.width > maxWidth : g.kind === 'fraction' && at === 0 && g.width > fit);
          if (glyphs.some(wide)) {
            glyphs = glyphs.flatMap((g, at) => (wide(g, at) ? fitFormula(g, fit) : [g]));
            continue;
          }
          const split = forceSplit(glyphs, maxWidth, word, piece);
          if (marker) {
            line.push({ glyphs: split.head, space, id: word.id });
            flush();
          } else push([{ glyphs: split.head, space: 0, id: word.id }]);
          glyphs = split.tail;
          piece++;
          while (glyphs[0]?.spacer) glyphs = glyphs.slice(1);
        }
      }
      push(line);
    }
    while (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop();
    return lines;
  }

  // Wo eine Glyphe auf der Seite steht, für die Vorschau (R32): Rahmen in Punkten, das Zeichen und
  // das Kästchen, aus dem sie kommt (variant.cell). Eine Formel Teil für Teil. base: Grundlinie.
  function frame(out, g, x, base) {
    if (g.spacer) return;
    if (g.parts) {
      for (const p of g.parts) frame(out, p.g, x + p.dx, base + g.dy + p.dy);
      return;
    }
    const e = extent(g);
    const v = g.variant;
    out.push({
      x, y: base - e.top, w: g.width, h: Math.max(e.top - e.bottom, 0.5 * xhPt),
      char: g.blank ?? v.char,
      ...(g.blank ? { blank: true } : { cell: v.cell }),
      ...(v?.auto ? { auto: true } : {}),
      ...(v?.borrowed ? { borrowed: true } : {}),
      ...(g.added ? { added: true } : {}),
    });
  }

  // Zeile index ab left auf die Grundlinie; Striche landen in sink, Lücken für fehlende Zeichen
  // in blanks ({x, y, w, h, char}, Punkte). Jede Zeile schwingt ein wenig (Welle, leichte
  // Schräge), mit dem Zufall ihrer Nummer. Den Einzug (indent) rechnet der Aufrufer in left ein.
  // texts bekommt die Zeile als Klartext ({text, x, y, width, xHeight}: Anfang, Grundlinie,
  // Breite und x-Höhe in Punkten), für die unsichtbare Textebene im PDF (R41).
  // words (falls da): je Wort sein Rahmen {key, x, y, w, h, glyphs} (R32); ein geteiltes Wort hat
  // auf jeder Zeile einen, mit demselben key.
  function placeLine(sink, line, left, baseline, blanks, index, texts = null, words = null) {
    const r = lineRng(o.seed, index, '\n');
    const phase = r.range(0, Math.PI * 2);
    const wavelength = r.range(70, 150) * MM;
    const amp = n * 0.1 * xhPt;
    const slope = n * 0.005 * r.gauss();
    const wander = (x) => amp * Math.sin((2 * Math.PI * x) / wavelength + phase) + slope * x;

    // Eine Glyphe ab x auf die Grundlinie base; eine Formel Teil für Teil
    const draw = (g, x, base) => {
      const by = base + g.dy;
      if (g.parts) {
        for (const p of g.parts) draw(p.g, x + p.dx, by + p.dy);
        return;
      }
      if (g.spacer) return;
      if (g.blank) {
        // Von gut der Höhe eines Großbuchstabens bis knapp unter die Grundlinie
        blanks?.push({ x, y: by - 1.5 * xhPt * g.f, w: g.width, h: 1.75 * xhPt * g.f, char: g.blank });
        return;
      }
      const { variant, f, rot } = g;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const cx = g.width / 2;
      for (const st of denseStrokes(variant)) {
        sink.push({
          width: penPt,
          points: st.map(([u, v]) => {
            const lx = (u - variant.minX) * s * f - cx;
            const ly = (v + variant.shift) * s * f;
            return [x + cx + lx * cos - ly * sin, by + lx * sin + ly * cos];
          }),
          ...(g.red ? { color: INK_RED } : {}),
        });
      }
    };

    // Gleich ausgezeichnete Glyphen nebeneinander (auch über Wortabstände): je Art ein Lauf
    // {kind, id, x0, x1, f, red}
    const runs = [];
    const open = {};
    let x = left;
    for (const word of line) {
      x += word.space;
      const glyphs = words && word.id ? [] : null;
      word.glyphs.forEach((g, gi) => {
        if (gi) x += word.glyphs[gi - 1].gap;
        draw(g, x, baseline + wander(x - left));
        if (glyphs) frame(glyphs, g, x, baseline + wander(x - left));
        for (const kind of ['under', 'strike', 'mark']) {
          const run = open[kind];
          if (!g[kind]) open[kind] = null;
          else if (run?.id === g[kind]) { run.x1 = x + g.width; run.f = Math.max(run.f, g.f); }
          else runs.push(open[kind] = { kind, id: g[kind], x0: x, x1: x + g.width, f: g.f, red: Boolean(g.red) });
        }
        x += g.width;
      });
      if (glyphs?.length) {
        const x0 = Math.min(...glyphs.map((g) => g.x));
        const y0 = Math.min(...glyphs.map((g) => g.y));
        const x1 = Math.max(...glyphs.map((g) => g.x + g.w));
        const y1 = Math.max(...glyphs.map((g) => g.y + g.h));
        words.push({ key: word.id, x: x0, y: y0, w: x1 - x0, h: y1 - y0, glyphs });
      }
    }
    runs.forEach((run, i) => decorate(sink, run, (at) => baseline + wander(at - left), lineRng(o.seed, index, `${run.kind}${i}`)));
    const text = texts ? line.map((word) => word.glyphs.map(plainOf).join('')).join(' ') : '';
    if (text.trim()) {
      const sizes = line.flatMap((word) => word.glyphs.map((g) => g.f));
      const start = left + (line[0]?.space ?? 0);
      texts.push({ text, x: start, y: baseline, width: x - start, xHeight: (xhPt * sizes.reduce((a, b) => a + b, 0)) / sizes.length });
    }
  }

  // Unterstreichen, Durchstreichen, Markieren: ein gezogener Strich mit der Welle der Zeile, von
  // Hand leicht schief und gebogen. Der Textmarker ist breit und gelb (kind 'mark': render.js
  // zeichnet ihn unter die Schrift), die Linien haben die Stiftbreite und die Farbe des Texts.
  function decorate(sink, run, baselineAt, r) {
    const d = DECOR[run.kind];
    const size = xhPt * run.f;
    const width = d.width ? d.width * size : penPt;
    const cap = d.width ? width / 2 : 0; // runde Enden ragen um die halbe Breite über
    let x0 = run.x0 - d.pad[0] * size + cap;
    let x1 = run.x1 + d.pad[1] * size - cap;
    if (x1 < x0) x0 = x1 = (x0 + x1) / 2;
    const tilt = n * 0.08 * xhPt * r.gauss();
    const bow = n * 0.06 * xhPt * r.gauss();
    const count = Math.max(2, Math.ceil((x1 - x0) / (2 * MM)) + 1);
    const points = Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1);
      const at = x0 + t * (x1 - x0);
      return [at, baselineAt(at) + d.y * size + tilt * (t - 0.5) + bow * 4 * t * (1 - t)];
    });
    const paint = run.kind === 'mark' ? { color: INK_MARK, kind: 'mark' } : run.red ? { color: INK_RED } : {};
    sink.push({ width, points: densify(points, 0.5), ...paint });
  }

  // Wo Zeile i beginnt, die in room ab left Platz hat (R45). Links: mit Einzug (indent) und
  // eingerücktem Absatz (lead). Rechts endet sie um den Einzug vor dem Rand, so wandert die Kante
  // von Hand wie links. Mittig schwankt sie um die Mitte halb so weit. Nie über den Rand hinaus.
  const lineWidth = (line) => line.reduce((sum, w) => sum + w.space + wordWidth(w.glyphs), 0);
  function lineStart(line, i, left, room) {
    const ind = indent(i, room);
    if (line.align !== 'center' && line.align !== 'right') return left + ind + line.lead;
    const free = Math.max(0, room - lineWidth(line));
    if (line.align === 'right') return left + Math.max(0, free - ind);
    const sway = (ind - Math.min(n * 2.5 * xhPt, 0.08 * room) / 2) / 2;
    return left + Math.min(free, Math.max(0, free / 2 + sway));
  }

  return { breakLines, placeLine, lineStart, indent, missing, approx, xhPt };
}

/**
 * @param {string} text
 * @param {Map} table  aus glyphTable()
 * @param {object} options  DEFAULTS plus `format` (Objekt aus FORMATS); `rolls`: {Wort-key: n},
 *   wie oft ein Wort neu gewürfelt ist (R32)
 * @returns {{pages: Array, missing: string[], lineHeight: number, top: number}}  eine Seite ist
 *   {width, height, strokes, blanks, texts, words}; blanks: Lücken für fehlende Zeichen (nur für
 *   die Vorschau); texts: die Zeilen als Klartext für die Textebene im PDF (placeLine); words: je
 *   Wort {key, x, y, w, h, glyphs}, glyphs je {x, y, w, h, char, cell} in Punkten, cell: Kästchen
 *   der Form (Zahl oder eigenes Zeichen), dazu auto (verzogene Kopie, profile.js), borrowed (aus
 *   einer anderen Handschrift, fillTable), blank (Lücke)
 */
function layoutText(text, table, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const format = o.format ?? FORMATS.a4;
  const t = typesetter(table, o);

  const lineH = o.lineSpacingMm * MM;
  const left = format.margins.left * MM;
  const right = format.width - format.margins.right * MM;
  const top = format.margins.top * MM;
  const bottom = format.height - format.margins.bottom * MM;
  const maxWidth = right - left;

  // Eingerückte Zeilen sind kürzer, damit rechts nichts über den Rand läuft.
  const lines = t.breakLines(text, (i) => maxWidth - t.indent(i, maxWidth));

  // Zeilen auf Seiten setzen. Die freie Zeile um eine Überschrift (gap) fällt oben auf
  // einer Seite weg; Einzug und Zufall gehen weiter nach der Nummer der Zeile (i).
  const linesPerPage = Math.max(1, Math.floor((bottom - top) / lineH));
  const pages = [];
  const page = (index) => (pages[index] ??= { width: format.width, height: format.height, strokes: [], blanks: [], texts: [], words: [] });
  let slot = 0;
  lines.forEach((line, i) => {
    // „---“ (R45): weiter oben auf der nächsten Seite. Steht man dort schon, weil die Seite davor
    // gerade voll wurde, nicht noch einmal; am Anfang und nach einem „---“ bleibt eine Seite leer.
    if (line.pageBreak) {
      const at = Math.floor(slot / linesPerPage);
      if (slot % linesPerPage || pages[at] || slot === 0) {
        page(at);
        slot = (at + 1) * linesPerPage;
        page(at + 1);
      }
      return;
    }
    if (line.gap && slot % linesPerPage === 0) return;
    // Übungszeile (R47): eine beschriebene Zeile und die leere darunter bleiben auf einer Seite.
    // Passt nur eine Zeile auf die Seite (große Schrift auf Karte oder Umschlag), steht die
    // Übungszeile allein auf der nächsten Seite; auch die gibt es dann, mit ihrer Lineatur.
    const practice = o.practice && line.length > 0;
    if (practice && slot % linesPerPage === linesPerPage - 1 && linesPerPage > 1) slot++;
    const pageIndex = Math.floor(slot / linesPerPage);

    const baseline = top + ((slot % linesPerPage) + 1) * lineH;
    const sheet = page(pageIndex);
    t.placeLine(sheet.strokes, line, t.lineStart(line, i, left, maxWidth), baseline, sheet.blanks, i, sheet.texts, sheet.words);
    if (practice) page(Math.floor((slot + 1) / linesPerPage));
    slot += practice ? 2 : 1;
  });
  // Keine Lücken: Vorschau und PDF gehen jede Seite von der ersten bis zur letzten durch
  for (let k = 0; k < pages.length; k++) page(k);
  if (!pages.length) page(0);

  // xHeight (Punkte): für die Schullineatur (render.js) und die Striche zum Nachspuren
  return { pages, missing: [...t.missing], approx: [...t.approx], lineHeight: lineH, top, linesPerPage, xHeight: o.xHeightMm * MM };
}

/**
 * Wie layoutText umbrechen, ohne zu zeichnen: je Zeile der Text, wie er gesetzt wird, und die
 * Breite (Punkte). Ein Trennstrich, den der Umbruch dazusetzt, steht als „‐“ (U+2010), eine
 * Lücke als ihr Zeichen. Für Tests und zum Nachsehen.
 * @returns {{text: string, width: number}[]}
 */
function breakText(text, table, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const format = o.format ?? FORMATS.a4;
  const t = typesetter(table, o);
  const maxWidth = format.width - (format.margins.left + format.margins.right) * MM;
  const glyphText = (g) => (g.parts ? g.parts.map((p) => glyphText(p.g)).join('') : g.spacer ? ' ' : g.blank ?? (g.added ? '\u2010' : g.variant.char));
  const width = (glyphs) => glyphs.reduce((sum, g, i) => sum + g.width + (i ? glyphs[i - 1].gap : 0), 0);
  return t.breakLines(text, (i) => maxWidth - t.indent(i, maxWidth)).map((line) => ({
    text: line.map((w) => w.glyphs.map(glyphText).join('')).join(' '),
    width: line.reduce((sum, w) => sum + w.space + width(w.glyphs), 0),
  }));
}

const median = (values) => {
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

// Linien, auf die in einem Feld geschrieben wird: nur solche mit etwas Platz darüber, sonst
// wäre es die Oberkante einer Tabellenzelle.
const MIN_HEADROOM = 1.5 * MM;
const usableRules = (box) => (box.rules ?? [])
  .filter((rule) => rule.y - box.y >= MIN_HEADROOM)
  .sort((a, b) => a.y - b.y);

// Wo die Zeilen eines Felds stehen, für eine x-Höhe (Punkte). Mit Linien: auf den Linien,
// sonst so viele Zeilen untereinander, wie ins Feld passen.
function boxGeometry(box, rules, xhPt, ratio) {
  const padX = Math.min(1.2 * MM, box.w * 0.08);
  const extent = (rule) => [Math.max(box.x, rule?.x0 ?? box.x) + padX, Math.min(box.x + box.w, rule?.x1 ?? box.x + box.w) - padX];
  if (rules.length) {
    const step = rules.length > 1 ? median(rules.slice(1).map((rule, i) => rule.y - rules[i].y)) : xhPt * ratio;
    const last = rules[rules.length - 1];
    return {
      capacity: rules.length,
      baseline: (i) => (i < rules.length ? rules[i].y : last.y + (i - rules.length + 1) * step),
      extent: (i) => extent(rules[Math.min(i, rules.length - 1)]),
    };
  }
  const padY = Math.min(0.8 * MM, box.h * 0.1);
  const step = xhPt * ratio;
  const first = box.y + padY + ASCENT * xhPt;
  const room = box.y + box.h - padY - DESCENT * xhPt - first;
  const capacity = room < 0 ? 0 : Math.floor(room / step + 1e-6) + 1;
  return {
    capacity,
    first,
    step,
    baseline: (i) => first + i * step,
    extent: () => extent(null),
  };
}

/**
 * Text in ein Feld setzen (Arbeitsblatt). Erkannte Linien im Feld werden zu Grundlinien;
 * passt der Text nicht, wird die Schrift bis auf 1,5 mm x-Höhe kleiner, danach läuft er über.
 * @param {string} text
 * @param {Map} table  aus glyphTable()
 * @param {{x: number, y: number, w: number, h: number, rules?: {y: number, x0: number, x1: number}[]}} box
 *   in Punkten; rules: gedruckte Linien im Feld (y = Oberkante der Linie)
 * @param {object} options  wie layoutText, xHeightMm ist die größte Schrift; align: Ausrichtung der
 *   Zeilen (left, center, right); middle: senkrecht in die Mitte statt oben
 * @returns {{strokes: Array, blanks: Array, texts: Array, missing: string[], overflow: boolean, xHeightMm: number, lines: number}}
 */
function layoutBox(text, table, box, options = {}) {
  // In ein Feld gehört keine Überschrift (wie worksheet.js placeAnswers): „# “ bleibt Text, und
  // die Schrift bleibt so groß, wie das Feld sie erlaubt
  const o = { ...DEFAULTS, ...options, headings: false };
  const ratio = Math.max(2.2, o.lineSpacingMm / o.xHeightMm);
  const rules = usableRules(box);

  // Größte Schrift, die zum Feld passt: bei mehreren Linien ihr Abstand, bei einer der
  // Platz darüber, ohne Linien die Höhe für eine Zeile.
  let cap = o.xHeightMm;
  if (rules.length > 1) cap = Math.min(cap, (median(rules.slice(1).map((rule, i) => rule.y - rules[i].y)) * 0.38) / MM);
  else if (rules.length === 1) cap = Math.min(cap, (rules[0].y - box.y) / ASCENT / MM);
  else cap = Math.min(cap, (box.h - 2 * Math.min(0.8 * MM, box.h * 0.1)) / (ASCENT + DESCENT) / MM);
  const minXh = Math.min(o.xHeightMm, 1.5);
  let xh = Math.max(minXh, cap);

  for (;;) {
    const t = typesetter(table, { ...o, xHeightMm: xh });
    const geo = boxGeometry(box, rules, xh * MM, ratio);
    const room = (i) => geo.extent(i)[1] - geo.extent(i)[0];
    const widthFor = (i) => Math.max(xh * MM, room(i) - t.indent(i, room(i)));
    const lines = t.breakLines(text, widthFor);
    const used = lines.filter((line, i) => line.length || i < lines.length - 1).length;
    const fits = used <= geo.capacity;
    if (fits || xh <= minXh + 1e-9) {
      const strokes = [];
      const blanks = [];
      const texts = [];
      // Niedriges Feld ohne Linien, eine Zeile: mittig hinein (Ober- bis Unterlänge), wie man in
      // eine Tabellenzelle schreibt. In großen Feldern beginnt der Text oben, außer mit o.middle
      // (Karteikarten, R31): dann steht er senkrecht in der Mitte, mit Linien auf den mittleren.
      const single = !rules.length && lines.length === 1 && geo.capacity <= 2;
      const block = (ASCENT + DESCENT) * xh * MM + (Math.max(1, used) - 1) * (geo.step ?? 0);
      const middle = box.y + (box.h - block) / 2 + ASCENT * xh * MM;
      const skip = o.middle && rules.length ? Math.max(0, Math.floor((geo.capacity - used) / 2)) : 0;
      const baseline = (i) => (single || (o.middle && !rules.length) ? Math.max(geo.first, middle) + i * (geo.step ?? 0) : geo.baseline(i + skip));
      lines.forEach((line, i) => t.placeLine(strokes, line, t.lineStart(line, i, geo.extent(i + skip)[0], room(i + skip)), baseline(i), blanks, i, texts));
      return { strokes, blanks, texts, missing: [...t.missing], approx: [...t.approx], overflow: !fits, xHeightMm: xh, lines: lines.length };
    }
    xh = Math.max(minXh, xh * 0.9);
  }
}

/**
 * Zeichen des Texts, die die Handschrift nicht hat (wie layoutText sie in missing meldet), ohne
 * zu setzen: schnell genug für jede Taste. o.headings: false für Felder (wie layoutBox).
 */
function missingChars(text, table, o) {
  const out = new Set();
  for (const u of new Set(formulaText(markupPlain(cleanText(text), o).replaceAll(SHY, '')).split(/\s+/).flatMap(units))) {
    const p = plan(u, table);
    if (p.missing) out.add(p.missing);
    else for (const c of p.chars) if (!resolve(c, table)) out.add(c);
  }
  return [...out];
}

/**
 * Fehlende Zeichen aus einer anderen Handschrift leihen („Mit Druckschrift ergänzen“), auf die
 * x-Höhe der eigenen gebracht. Die eigene Tabelle bleibt, wie sie ist.
 * @param {Map} table  eigene Handschrift (glyphTable)
 * @param {Map} fallback  etwa die Druckschrift
 * @param {string[]} chars  welche Zeichen (missingChars)
 * @returns {{table: Map, filled: string[]}}  filled: Zeichen, die die andere Handschrift hatte
 */
function fillTable(table, fallback, chars) {
  const k = measureXHeight(table) / measureXHeight(fallback);
  const scale = (v) => ({
    ...v,
    borrowed: true, // nicht aus der eigenen Handschrift: lässt sich dort nicht neu schreiben (R32)
    strokes: v.strokes.map((st) => st.map(([x, y]) => [x * k, y * k])),
    minX: v.minX * k, maxX: v.maxX * k, minY: v.minY * k, maxY: v.maxY * k, shift: v.shift * k,
  });
  const out = new Map(table);
  const filled = [];
  for (const c of chars) {
    if (table.has(c) || !fallback.has(c)) continue;
    out.set(c, fallback.get(c).map(scale));
    filled.push(c);
  }
  return { table: out, filled };
}

export { FORMATS, DEFAULTS, ASCENT, DESCENT, INK_RED, INK_MARK, cleanText, layoutText, layoutBox, breakText, missingChars, fillTable };
