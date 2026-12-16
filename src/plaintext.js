// Text aus Chatbots aufräumen. Der Kopieren-Knopf von ChatGPT, Claude & Co. liefert Markdown;
// von Hand schreibt aber niemand „## Überschrift“ oder „**fett**“. Rauten, Sternchen, Code-Zeichen,
// Tabellenstriche und Link-Adressen fallen weg, Aufzählungszeichen werden zum Gedankenstrich „– “.
// Nummern („1.“, „a)“) und Einzüge bleiben; Einzüge setzt layout.js als Einzug.
// Gemeinsam für das Textfeld (beim Einfügen), den Text-Link (textlink.js), Arbeitsblätter
// (worksheet.js, splitAnswers) und agent/: überall dieselben Regeln.
//
// Vorsichtig, wo Zeichen auch ohne Markdown vorkommen: „C#“, „#1“, „2 * 3“, „snake_case“ und
// Lücken wie „____“ bleiben stehen. Code (`…` und ```-Blöcke) bleibt, wie er ist.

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
const HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}-[ \t]*-[ \t]*-[ \t-]*$/; // --- (Trennlinie oder Unterstreichung einer Überschrift)
const UNDERLINE = /^ {0,3}={3,}[ \t]*$/; // === unter einer Überschrift
const QUOTE = /^ {0,3}(?:>[ \t]?)+/;
// Link-Verweis „[1]: https://…“ am Ende einer Antwort
const REFERENCE = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*<?(?:https?:\/\/|www\.|mailto:|\/|#)\S*(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/i;
const STARS = /^[ \t]*\*(?:[ \t]*\*){2,}[ \t]*$/; // „* * *“ zwischen zwei Abschnitten: bleibt
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// Zellen einer Tabellenzeile ohne die Striche am Rand; „\|“ ist ein Strich im Text.
function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')).filter(Boolean);
}

// Kopfzeile + Trennzeile (|---|---|) leiten eine Tabelle ein.
const tableStart = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-')
  && TABLE_RULE.test(lines[i + 1]) && (lines[i + 1].includes('|') || lines[i].trim().startsWith('|'));

// Auszeichnung innerhalb einer Zeile. keep() schützt Code und maskierte Zeichen.
function inline(line, keep) {
  return line
    .replace(/(`+)(.+?)\1(?!`)/g, (m, ticks, code) => keep(code.trim()))
    .replace(/\\([!-/:-@[-`{-~])/g, (m, c) => keep(c))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|i|u|em|strong|sup|sub|mark|small)>/gi, '')
    .replace(/!\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:[ \t]+"[^"\n]*")?\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\((?:[^()\s]|\([^()\s]*\))+(?:[ \t]+"[^"\n]*")?\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, '$1')
    // Fett und kursiv nur an Wortgrenzen: „2*3*4“, „snake_case“ und Lücken „____“ bleiben
    .replace(/(^|[^\p{L}\p{N}*])\*\*\*(?=[^\s*])(.*?[^\s*])\*\*\*(?![\p{L}\p{N}*])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}*])\*\*(?=[^\s*])(.*?[^\s*])\*\*(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])__(?=[^\s_])(.*?[^\s_])__(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}*])\*(?=[^\s*])(.*?[^\s*])\*(?![\p{L}\p{N}*])/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])(.*?[^\s_])_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/~~(?=\S)(.*?\S)~~/g, '$1');
}

/**
 * Markdown und Aufzählungszeichen aus Chat-Text entfernen.
 * @param {string} text
 * @returns {{text: string, changed: boolean}}  changed: ob sich außer Zeilenenden etwas geändert hat
 */
function stripMarkdown(text) {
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
    if (RULE.test(line) || (UNDERLINE.test(line) && i > 0 && lines[i - 1].trim()) || REFERENCE.test(line)) {
      out.push(null);
      continue;
    }
    let s = line.replace(QUOTE, '');
    const heading = s.match(HEADING);
    if (heading) s = heading[1];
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
  const restore = (s) => s.replace(SLOT, (m, n) => (Number(n) < kept.length ? kept[Number(n)] : m));
  const clean = restore(result.join('\n'));
  return { text: clean, changed: clean !== src };
}

/** Wie stripMarkdown, nur der Text. */
const plainText = (text) => stripMarkdown(text).text;

export { stripMarkdown, plainText, BULLET };
