// Leichte Auszeichnung im Text (R30), passend zu Markdown aus Chatbots, damit ein Lernzettel
// gegliedert aussieht wie von Hand:
//
//   # Überschrift      am Zeilenanfang: größer (#: 1,4-fach, ##: 1,2-fach) und unterstrichen
//   - Punkt, 1. Punkt  Liste mit hängendem Einzug (auch –, •, *, 1), a))
//     Einzug           Leerzeichen am Zeilenanfang rücken den Absatz ein (layout.js, LEAD)
//   ==markiert==       mit Textmarker hinterlegt
//   ~~gestrichen~~     durchgestrichen
//   !!rot!!            in Rot, etwa für Korrekturen
//   ->Titel<-          mittig (R45), wie in Markdown von rentry.co
//   ->Datum->          rechtsbündig
//   ---                allein auf einer Zeile: hier beginnt eine neue Seite
//
// Ein „\“ davor schreibt das Zeichen wörtlich: \# am Zeilenanfang, \==, \~~, \!!, \-> und \---. In einem
// Pfad („C:\temp\!neu“, „\\server\share“: ein „\“ vor Buchstabe oder Ziffer) bleibt jeder „\“
// stehen, wie in plaintext.js.
// Gesetzt wird in layout.js; plaintext.js räumt Chat-Text so auf, dass das hier stehen bleibt.
//
// Wie bei fett und kursiv in plaintext.js nur an Wortgrenzen und mit etwas drinnen: „a == b“,
// „x==y“, „Achtung!!“, „Wow!!!“ und „~~~“ bleiben, wie sie sind.
// Keine Regex mit Lookbehind (Safari vor 16.4, tests/robust.test.mjs).

// Zeichen aus dem privaten Bereich von Unicode, die layout.js beim Setzen liest: Anfang und
// Ende einer Auszeichnung, und Platzhalter für wörtlich gemeinte Zeichen.
const ON = { mark: '\uE010', strike: '\uE012', red: '\uE014' };
const OFF = { mark: '\uE011', strike: '\uE013', red: '\uE015' };
const SPANS = [['mark', '='], ['strike', '~'], ['red', '!']];
const LITERAL = { '#': '\uE016', '=': '\uE017', '~': '\uE018', '!': '\uE019' };
const CODES = /[\uE010-\uE019]/g;
const FROM_LITERAL = Object.fromEntries(Object.entries(LITERAL).map(([c, p]) => [p, c]));
// Was ein Platzhalter beim Setzen bedeutet: {style, on} oder {char}
const SIGNS = new Map([
  ...Object.entries(ON).map(([style, c]) => [c, { style, on: true }]),
  ...Object.entries(OFF).map(([style, c]) => [c, { style, on: false }]),
  ...Object.entries(FROM_LITERAL).map(([p, char]) => [p, { char }]),
]);

// ==…==, ~~…~~, !!…!!: davor kein Buchstabe, keine Ziffer, kein „\“ und nicht dasselbe Zeichen,
// gleich innen kein Leerzeichen, danach kein Buchstabe und keine Ziffer.
const spanRe = (c) => {
  const e = c; // = ~ ! brauchen in einer Regex keinen „\“
  return new RegExp(`(^|[^\\p{L}\\p{N}\\\\${e}])${e}${e}(?=[^\\s${e}])(.*?[^\\s${e}])${e}${e}(?![\\p{L}\\p{N}${e}])`, 'gu');
};
const SPAN_RES = SPANS.map(([style, c]) => [style, c, spanRe(c)]);
const HEADING = /^(#{1,6})[ \t]+(?=\S)/;
const ESCAPE = /\\([#=~!])/g;
const PATH = /\\[\p{L}\p{N}]/u;
// „\“ vor # = ~ ! wörtlich lesen, außer in Pfaden
const unescape = (s) => s.replace(/\S+/g, (w) => (PATH.test(w) ? w : w.replace(ESCAPE, (m, c) => LITERAL[c])));
// „# “ am Zeilenanfang, wie readLine es nach cleanText() (layout.js) sieht: davor auch Tabs,
// geschützte Leerzeichen und Unsichtbares, danach auch ein Tab oder geschütztes Leerzeichen
const HEADING_AT = /^([\s\p{Cf}]*)(#{1,6}[ \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]+)(?=\S)/u;
// Marke einer Liste: Strich oder Punkt, „1.“ „1)“, „a)“
const LIST = /^(?:[-–•*]|\d{1,3}[.)]|[a-z]\))[ \t]+(?=\S)/;

// Ausrichtung je Absatz (R45): ->Text<- mittig, ->Text-> rechtsbündig. Nur mit beiden Marken,
// damit „-> siehe oben“ Text bleibt. Seitenumbruch: eine Zeile nur aus drei oder mehr „-“.
const ALIGN = /^->[ \t]*(.*?\S)[ \t]*(<-|->)[ \t]*$/;
const BREAK = /^-{3,}[ \t]*$/;
const alignOf = (text) => {
  const m = text.match(ALIGN);
  return m && { align: m[2] === '<-' ? 'center' : 'right', text: m[1] };
};

// Größe der Überschriften je Ebene (# bis ######)
const HEADING_SCALE = [1.4, 1.2, 1, 1, 1, 1];

/**
 * Eine Zeile (ein Absatz) lesen.
 * @param {string} line  ohne Zeilenumbruch, aus cleanText()
 * @param {{headings?: boolean}} [o]  headings: false in Feldern eines Arbeitsblatts, dort gehört
 *   keine Überschrift hin (wie worksheet.js placeAnswers): „# “ bleibt dann Text, ebenso „->“
 *   und „---“
 * @returns {{spaces: number, heading: number, list: boolean, text: string, align?: string, pageBreak?: true}}
 *   spaces: Leerzeichen am Anfang; heading: Ebene 1–6 oder 0; list: beginnt mit einer Listenmarke;
 *   text: die Zeile ohne Leerzeichen am Anfang, ohne „# “ und ohne Marken der Ausrichtung,
 *   Auszeichnung und wörtliche Zeichen als Platzhalter; align: 'center' oder 'right' (nur dann
 *   da); pageBreak: die Zeile ist „---“ (R45)
 */
function readLine(line, { headings = true } = {}) {
  const spaces = line.match(/^ */)[0].length;
  let rest = line.slice(spaces).replace(CODES, '');
  let align = null;
  if (headings) {
    if (BREAK.test(rest)) return { spaces, heading: 0, list: false, text: '', pageBreak: true };
    // „\->…<-“ und „\---“ stehen wörtlich da
    if (rest.startsWith('\\') && (alignOf(rest.slice(1)) || BREAK.test(rest.slice(1)))) rest = rest.slice(1);
    else if ((align = alignOf(rest))) rest = align.text;
  }
  let text = unescape(rest);
  let heading = 0;
  const h = headings && text.match(HEADING);
  if (h) {
    heading = h[1].length;
    text = text.slice(h[0].length);
    // „# ->Titel<-“ geht wie „-># Titel<-“
    if (!align && (align = alignOf(text))) text = align.text;
  }
  const list = !heading && LIST.test(text);
  for (const [style, , re] of SPAN_RES) text = text.replace(re, (m, before, inner) => `${before}${ON[style]}${inner}${OFF[style]}`);
  return { spaces, heading, list, text, ...(align ? { align: align.align } : {}) };
}

/** Text ohne Auszeichnung, wie er geschrieben wird (etwa um fehlende Zeichen zu finden). o wie readLine. */
function markupPlain(text, o) {
  return String(text).split('\n').map((line) => {
    const r = readLine(line, o);
    return ' '.repeat(r.spaces) + r.text.replace(CODES, (c) => FROM_LITERAL[c] ?? '');
  }).join('\n');
}

/**
 * Text so maskieren, dass er Zeichen für Zeichen so geschrieben wird, wie er dasteht (für
 * „Markdown wörtlich“ und Code): „\“ vor „#“ einer Überschrift und vor ==, ~~ und !! einer
 * Auszeichnung, und ein „\“, der schon vor # = ~ ! steht, doppelt, damit er bleibt (nicht in
 * Pfaden, dort bleibt er ohnehin). Nur einmal anwenden, auf den Text, wie er kam.
 * @param {string} text
 * @param {{headings?: boolean}} [o]  headings: false, wenn der Text nicht am Zeilenanfang steht
 */
function escapeMarkup(text, { headings = true } = {}) {
  return String(text).split('\n').map((line) => {
    let s = line.replace(/\S+/g, (w) => (PATH.test(w) ? w : w.replace(/\\(?=[#=~!])/g, '\\\\')));
    if (headings) {
      s = s.replace(HEADING_AT, '$1\\$2');
      // ->…<-, ->…-> und --- am Zeilenanfang (R45)
      const lead = s.match(/^ */)[0];
      if (alignOf(s.slice(lead.length)) || BREAK.test(s.slice(lead.length))) s = `${lead}\\${s.slice(lead.length)}`;
    }
    for (const [, c, re] of SPAN_RES) {
      // Von innen nach außen: Ein maskierter Anfang zählt beim nächsten Durchgang nicht mehr
      for (let before = null; before !== s;) {
        before = s;
        s = s.replace(re, (m, pre, inner) => `${pre}\\${c}${c}${inner}${c}${c}`);
      }
    }
    return s;
  }).join('\n');
}

export { ON, OFF, LITERAL, SIGNS, HEADING_SCALE, readLine, markupPlain, escapeMarkup };
