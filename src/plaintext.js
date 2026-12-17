// Text aus Chatbots aufräumen. Der Kopieren-Knopf von ChatGPT, Claude & Co. liefert Markdown;
// von Hand schreibt aber niemand „**fett**“ oder „[Link](https://…)“. Sternchen, Code-Zeichen,
// Tabellenstriche und Link-Adressen fallen weg, Aufzählungszeichen werden zum Gedankenstrich „– “.
// Was der Satz als Gliederung zeichnet (R30, markup.js), bleibt: Überschriften („# “ bis
// „###### “, auch „Titel“ mit „===“ oder „---“ darunter), Nummern („1.“, „a)“), Einzüge,
// ==markiert== (auch <mark>), ~~durchgestrichen~~ und !!rot!!. Code und mit „\“ maskierte
// Zeichen bleiben wörtlich: Wo sie sonst als Auszeichnung gälten, steht ein „\“ davor.
// Gemeinsam für das Textfeld (beim Einfügen), den Text-Link (textlink.js), Arbeitsblätter
// (worksheet.js, splitAnswers, dort ohne Überschriften) und agent/: überall dieselben Regeln.
//
// Vorsichtig, wo Zeichen auch ohne Markdown vorkommen: „C#“, „#1“, „2 * 3“, „snake_case“,
// „__init__.py“, Lücken wie „____“ oder „__.__.____“ und Pfade wie „\\server\share“ bleiben stehen.
// Code (`…` und ```-Blöcke) bleibt, wie er ist.
//
// Keine Regex mit Lookbehind („(?<!…)“): Safari kennt sie erst ab 16.4, auf iPadOS 15 bräche
// sonst die ganze App beim Laden ab (tests/robust.test.mjs prüft das).

import { escapeMarkup } from './markup.js?v=c9b90ca6';

const BULLET = '–';

// Platzhalter für geschützte Stellen (Code, mit „\“ maskierte Zeichen) aus dem privaten
// Bereich von Unicode, damit keine Regel hineingreift.
const OPEN = '';
const CLOSE = '';
const SLOT = /(\d+)/g;

// Aufzählungszeichen am Zeilenanfang: Markdown (- *), Word und PDF (• ◦ ▪ …) und Emoji-Punkte,
// die Chatbots gern nehmen. „+“ nicht: „+ Vorteil / - Nachteil“ meint etwas.
const BULLETS = /^([ \t]*)(?:[-*•◦▪▫‣∙·▸►▶]|🔹|🔸)️?[ \t]+(?=\S)/u;
// Kästchen einer Aufgabenliste („- [ ] Milch“): fällt weg, eckige Klammern hat keine Handschrift
const TASK = /^\[[ xX]\][ \t]+/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}-[ \t]*-[ \t]*-[ \t-]*$/; // --- (Trennlinie oder Unterstreichung einer Überschrift)
const PAGE_BREAK = /^ *-{3,}[ \t]*$/; // „---“ allein: im Satz eine neue Seite (markup.js, R45)
const UNDERLINE = /^ {0,3}={3,}[ \t]*$/; // === unter einer Überschrift
const QUOTE = /^ {0,3}(?:>[ \t]?)+/;
// Link-Verweis „[1]: https://…“ am Ende einer Antwort
const REFERENCE = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*<?(?:https?:\/\/|www\.|mailto:|\/|#)\S*(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/i;
const STARS = /^[ \t]*\*(?:[ \t]*\*){2,}[ \t]*$/; // „* * *“ zwischen zwei Abschnitten: bleibt
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// Zellen einer Tabellenzeile ohne die Striche am Rand; „\|“ ist ein Strich im Text.
const PIPE = '\uE002';
function cells(line) {
  return line.replace(/\\\|/g, PIPE).trim().replace(/^\|/, '').replace(/\|$/, '')
    .split('|').map((c) => c.trim().replaceAll(PIPE, '|')).filter(Boolean);
}

// Kopfzeile + Trennzeile (|---|---|) leiten eine Tabelle ein.
const tableStart = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-')
  && TABLE_RULE.test(lines[i + 1]) && (lines[i + 1].includes('|') || lines[i].trim().startsWith('|'));

// Mit „\“ maskierte Zeichen („\*kein Stern\*“, „1\. Platz“): nur solche, mit denen Markdown
// etwas auszeichnet. Ein Wort mit „\\“ oder „\“ vor Buchstabe oder Ziffer ist ein Pfad
// („\\server\share“, „C:\Users\_alt“), dort gehört jeder „\“ zum Text; „\(x\)“ (LaTeX) ebenso.
const ESCAPED = /\\([*_#`[\]|~<>!.+=-])/g;
// Maskierte Zeichen, mit denen der Satz auszeichnet: bleiben maskiert (markup.js)
const MARKUP_CHARS = new Set(['#', '=', '~', '!']);
const PATH = /\\\\|\\[\p{L}\p{N}]/u;

// Fett und kursiv: nur an Wortgrenzen, und drinnen steht mindestens ein Buchstabe oder eine
// Ziffer. So bleiben „2*3*4“, „snake_case“ und Lücken („____“, „__.__.____“, „__:__ Uhr“).
// Nach „__“ und „_“ auch kein Satzzeichen mitten im Wort: „__init__.py“ bleibt.
const emphasis = (m, before, inner) => (/[\p{L}\p{N}]/u.test(inner) ? before + inner : m);

// Auszeichnung innerhalb einer Zeile. keep() schützt Code und maskierte Zeichen.
function inline(line, keep) {
  return line
    .replace(/(`+)(.+?)\1(?!`)/g, (m, ticks, code) => keep(code.trim()))
    .replace(/\S+/g, (word) => (PATH.test(word) ? word : word.replace(ESCAPED, (m, c) => keep(c))))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<mark>(?=\S)(.*?\S)<\/mark>/gi, '==$1==')
    .replace(/<\/?(?:b|i|u|em|strong|sup|sub|mark|small)>/gi, '')
    .replace(/!\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:[ \t]+"[^"\n]*")?\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\((?:[^()\s]|\([^()\s]*\))+(?:[ \t]+"[^"\n]*")?\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, '$1')
    .replace(/(^|[^\p{L}\p{N}*])\*\*\*(?=[^\s*])(.*?[^\s*])\*\*\*(?![\p{L}\p{N}*])/gu, emphasis)
    .replace(/(^|[^\p{L}\p{N}*])\*\*(?=[^\s*])(.*?[^\s*])\*\*(?![\p{L}\p{N}])/gu, emphasis)
    .replace(/(^|[^\p{L}\p{N}_])__(?=[^\s_])(.*?[^\s_])__(?![\p{L}\p{N}_]|\p{P}[\p{L}\p{N}])/gu, emphasis)
    .replace(/(^|[^\p{L}\p{N}*])\*(?=[^\s*])(.*?[^\s*])\*(?![\p{L}\p{N}*])/gu, emphasis)
    .replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])(.*?[^\s_])_(?![\p{L}\p{N}_]|\p{P}[\p{L}\p{N}])/gu, emphasis);
}

// Eine Zeile, die zu einer Überschrift mit „===“ oder „---“ darunter werden kann: Text, kein
// Listenpunkt, keine Überschrift, kein Zitat
const PARAGRAPH = /^ {0,3}(?![-*+•]\s|\d{1,3}[.)]\s|#|>|\|)\S/;

/**
 * Markdown und Aufzählungszeichen aus Chat-Text entfernen; was der Satz als Gliederung zeichnet,
 * bleibt (siehe oben).
 * @param {string} text
 * @param {{headings?: boolean, pageBreaks?: boolean}} [o]  headings: false nimmt auch „#“ und „===“
 *   weg (Arbeitsblätter); pageBreaks: eine Zeile nur aus „---“ bleibt (neue Seite) und macht die
 *   Zeile davor nicht zur Überschrift
 * @returns {{text: string, changed: boolean}}  changed: ob sich außer Zeilenenden etwas geändert hat
 */
function stripMarkdown(text, { headings = true, pageBreaks = false } = {}) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const kept = [];
  const keep = (s) => `${OPEN}${kept.push(s) - 1}${CLOSE}`;
  const lines = src.split('\n');
  const out = []; // null: Zeile fällt weg
  let fence = null; // offener Code-Block: sein Zaun („```“ oder „~~~“)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = line.match(FENCE);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && !line.slice(close[0].length).trim()) {
        fence = null;
        out.push(null);
      } else out.push(keep(line));
      continue;
    }
    const open = line.match(FENCE);
    if (open && !(open[1][0] === '`' && line.slice(open[0].length).includes('`'))) {
      fence = open[1];
      out.push(null);
      continue;
    }
    if (tableStart(lines, i)) {
      // Kopf und Zeilen: Zellen mit Gedankenstrich verbunden, die Trennzeile fällt weg
      out.push(inline(cells(line).join(` ${BULLET} `), keep), null);
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
        out.push(inline(cells(lines[i]).join(` ${BULLET} `), keep));
      }
      i--;
      continue;
    }
    if (pageBreaks && PAGE_BREAK.test(line)) {
      out.push(line);
      continue;
    }
    // „Titel“ mit „===“ (Ebene 1) oder „---“ (Ebene 2) direkt darunter: eine Überschrift
    const setext = (UNDERLINE.test(line) || RULE.test(line)) && i > 0 && PARAGRAPH.test(lines[i - 1]) && typeof out[out.length - 1] === 'string';
    if (setext && headings) out[out.length - 1] = `${UNDERLINE.test(line) ? '#' : '##'} ${out[out.length - 1].trim()}`;
    if (setext || RULE.test(line) || (UNDERLINE.test(line) && i > 0 && lines[i - 1].trim()) || REFERENCE.test(line)) {
      out.push(null);
      continue;
    }
    let s = line.replace(QUOTE, '');
    const heading = s.match(HEADING);
    if (heading) s = headings && heading[2] ? `${heading[1]} ${heading[2]}` : heading[2];
    if (!STARS.test(s)) s = s.replace(BULLETS, `$1${BULLET} `);
    if (s.startsWith(`${BULLET} `, s.search(/\S/))) {
      const at = s.indexOf(BULLET) + 2;
      s = s.slice(0, at) + s.slice(at).replace(TASK, '');
    }
    out.push(inline(s, keep));
  }
  // Wo eine Zeile wegfällt (Trennlinie, Code-Zaun), keine doppelte Leerzeile zurücklassen
  const result = [];
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== null) { result.push(out[i]); continue; }
    const before = result.length ? result[result.length - 1] : '';
    if (!before.trim() && i + 1 < out.length && out[i + 1] !== null && !out[i + 1].trim()) i++;
  }
  // Geschütztes zurück: Code so, dass nichts darin als Auszeichnung gilt (am Zeilenanfang, auch
  // nach einem <br>, kein „#“), maskierte Zeichen der Auszeichnung mit ihrem „\“. Ohne
  // Überschriften (Arbeitsblätter) ist ein „#“ ohnehin nur ein Zeichen.
  const restore = (line) => line.replace(SLOT, (m, n, at) => {
    const s = kept[Number(n)];
    if (s === undefined) return m;
    if (s === '#' && !headings) return s;
    if (s.length === 1 && MARKUP_CHARS.has(s)) return `\\${s}`;
    const start = !line.slice(line.lastIndexOf('\n', at - 1) + 1, at).trim();
    return escapeMarkup(s, { headings: headings && start });
  });
  const clean = result.map(restore).join('\n');
  return { text: clean, changed: clean !== src };
}

/** Wie stripMarkdown, nur der Text. */
const plainText = (text, o) => stripMarkdown(text, o).text;

export { stripMarkdown, plainText, BULLET };
