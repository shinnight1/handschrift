// Serienbrief (R53): ein Text mit dem Platzhalter {Name} und eine Liste von Namen. Jeder Name
// bekommt eine eigene Karte, die auf einer neuen Seite beginnt, gesetzt mit dem Startwert
// seed + i: So fällt die Schrift auf jeder Karte etwas anders aus, wie mehrmals von Hand
// geschrieben. Die Namen kommen je Zeile oder als Tabelle (CSV, auch mit Tab oder „;“ aus einer
// Tabellenkalkulation). Ohne Browser (tests/serie.test.mjs); die App setzt und speichert damit.

import { layoutText } from './layout.js?v=9fe53698';
import { escapeMarkup } from './markup.js?v=c9b90ca6';
import { fileBase } from './compose.js?v=b67dc0fc';

// {Name}, auch {name} und { Name }, und {{Name}} wie in anderen Serienbrief-Werkzeugen (so
// schreiben ihn Chatbots oft): dort gehören beide Klammern zum Platzhalter
const PLACEHOLDER = /\{\{[ \t]*name[ \t]*\}\}|\{[ \t]*name[ \t]*\}/gi;
// So viele Namen nimmt die App höchstens: je Name mindestens eine Seite im PDF und eine Datei
const MAX_NAMES = 200;

const hasPlaceholder = (text) => String(text).search(PLACEHOLDER) >= 0;

// Den Namen einsetzen. Er wird geschrieben, wie er dasteht: „==“ oder „!!“ in einem Namen sind
// keine Auszeichnung (markup.js).
const fillName = (text, name) => String(text).replace(PLACEHOLDER, () => escapeMarkup(name, { headings: false }));

// Der Text ohne Platzhalter, für Dateiname und Titel: „Liebe {Name}, danke“ wird „Liebe , danke“,
// fileBase und docTitle lassen das Komma allein weg.
const withoutName = (text) => String(text).replace(PLACEHOLDER, '');

// Kopfzeile einer Tabelle: Spalten für den ganzen Namen, für Vor-, weitere Vor- und Nachnamen
const FULL = new Set(['name', 'namen', 'vollständiger name', 'empfänger', 'empfängerin', 'full name', 'fullname', 'recipient', 'display name']);
const FIRST = new Set(['vorname', 'first name', 'firstname', 'given name']);
const MIDDLE = new Set(['weitere vornamen', 'zweiter vorname', 'middle name']);
const LAST = new Set(['nachname', 'familienname', 'last name', 'lastname', 'surname', 'family name']);
const headWord = (cell) => cell.trim().replace(/^\uFEFF/, '').replace(/^"(.*)"$/, '$1').trim().toLowerCase().replace(/[_-]+/g, ' ');
const isHead = (cell) => { const w = headWord(cell); return FULL.has(w) || FIRST.has(w) || MIDDLE.has(w) || LAST.has(w); };

// CSV lesen: Felder mit sep getrennt, in Anführungszeichen auch mit sep, Zeilenumbruch und "" darin.
function csvRows(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((v) => v.trim()));
}

// Welche Spalten den Namen bilden, aus der Kopfzeile. Neben „Vorname“ ist „Name“ der Nachname, wie
// in der Mitgliederliste eines Vereins; sonst ist „Name“ (auch „Empfänger“) der ganze Name.
function nameColumns(head) {
  const words = head.map(headWord);
  const find = (set) => words.findIndex((w) => set.has(w));
  const [full, first, middle, last] = [find(FULL), find(FIRST), find(MIDDLE), find(LAST)];
  const surname = last >= 0 ? last : first >= 0 && ['name', 'namen'].includes(words[full]) ? full : -1;
  if (first >= 0 && surname >= 0) return [first, middle, surname].filter((i) => i >= 0);
  if (full >= 0) return [full];
  return [first, middle, last].filter((i) => i >= 0);
}

/**
 * Ist der Text eine Tabelle? Mit Kopfzeile (Tab, „;“ oder Komma; die Kopfzeile hat mindestens zwei
 * Spalten, eine davon für den Namen) oder ohne: Tab oder „;“ in jeder von mindestens zwei Zeilen.
 * Ein einzelnes „;“ oder Tab in einer Liste macht sie nicht zur Tabelle, „Oma; Opa“ (mit
 * Leerzeichen, wie man es tippt, nicht wie ein Export) auch nicht.
 * @returns {{rows: string[][], cols: number[], head: string[]|null}|null}  cols: die Spalten des Namens
 */
function readTable(text) {
  for (const sep of ['\t', ';', ',']) {
    if (!text.includes(sep)) continue;
    const rows = csvRows(text, sep);
    if (rows[0].length > 1 && rows[0].some(isHead)) return { rows: rows.slice(1), cols: nameColumns(rows[0]), head: rows[0] };
  }
  for (const sep of ['\t', ';']) {
    if (!text.includes(sep)) continue;
    const rows = csvRows(text, sep);
    if (rows.length < 2 || rows.some((r) => r.length < 2)) continue;
    if (sep === ';' && rows.some((r) => r.slice(1).some((c) => /^ +\S/.test(c)))) continue;
    // Die erste Spalte mit Buchstaben: eine Spalte mit Nummern oder Listenzeichen davor zählt nicht
    const width = Math.max(...rows.map((r) => r.length));
    const col = Array.from({ length: width }, (_, c) => c).find((c) => rows.some((r) => /\p{L}/u.test(r[c] ?? ''))) ?? 0;
    return { rows, cols: [col], head: null };
  }
  return null;
}

// Listenzeichen aus einem Chat oder einer Aufzählung aus Word, Pages und Outlook („- Anna“,
// „•<Tab>Ben“, in Word auch U+F0B7) gehören nicht zum Namen. Eine Nummer („1. Carl“) fällt nur weg,
// wenn mindestens zwei Zeilen durchgezählt sind: „1. FC Köln“ bleibt ganz.
const BULLET = /^[ \t]*[-\u2013\u2014\u2022\u00B7\u2219*+\u25AA\u25E6\u2023\u25CF\u25CB\u25A0\u25A1\u25BA\u27A2\uF0A7\uF0B7\uF0D8][ \t]+(?=\S)/;
const NUMBER = /^[ \t]*(\d{1,3})[.)][ \t]+(?=\S)/;
function stripMarkers(lines) {
  const out = lines.map((l) => l.replace(BULLET, ''));
  const nums = out.map((l) => NUMBER.exec(l)?.[1]).filter(Boolean).map(Number);
  const counted = nums.length >= 2 && nums.every((n, i) => !i || n === nums[i - 1] + 1);
  return counted ? out.map((l) => l.replace(NUMBER, '')) : out;
}
const tidy = (name) => name.replace(/\s+/g, ' ').trim();

/**
 * Namen aus der Liste lesen. Je Zeile ein Name, Listenzeichen davor fallen weg. Eine Tabelle
 * (readTable) gibt die Spalte „Name“ (auch „Empfänger“, „Full name“), sonst Vor- und Nachname
 * zusammen, ohne Kopfzeile die erste Spalte mit Buchstaben. Leere Zeilen fallen weg.
 * @returns {{names: string[], more: number, from: null|{head: string[]}|{column: number}}}
 *   more: Namen über MAX_NAMES, die wegfallen; from: woher die Namen in einer Tabelle kommen, die
 *   Köpfe der Spalten oder die Nummer der Spalte (ab 1), null bei einer Liste
 */
function parseNames(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = stripMarkers(raw.split('\n'));
  const table = readTable(lines.join('\n'));
  let names = [];
  let from = null;
  if (table?.cols.length) {
    names = table.rows.map((r) => table.cols.map((c) => r[c] ?? '').join(' '));
    from = table.head ? { head: table.cols.map((c) => tidy(table.head[c])) } : { column: table.cols[0] + 1 };
  } else {
    names = lines.filter((l) => l.trim());
    if (names.length && isHead(names[0])) names.shift(); // eine Spalte mit „Name“ darüber
  }
  names = names.map(tidy).filter(Boolean);
  return { names: names.slice(0, MAX_NAMES), more: Math.max(0, names.length - MAX_NAMES), from };
}

/**
 * Je Name eine Karte setzen (layoutText), jede ab einer neuen Seite, mit dem Startwert seed + i.
 * cache: ein Objekt, das die App behält. Karten, deren Text und Startwert gleich bleiben, kommen
 * als dieselben Seiten zurück (so bleiben auch ihre fertigen GoodNotes-Dateien), solange Tabelle
 * und Einstellungen gleich sind.
 * @returns wie layoutText, dazu series: [{name, first, count}] (erste Seite und Zahl der Seiten
 *   je Karte); missing und approx über alle Karten
 */
function seriesLayout(text, names, table, options, cache = null) {
  const seed = options.seed ?? 1;
  const base = JSON.stringify({ ...options, seed: 0 });
  const old = cache && cache.table === table && cache.base === base ? cache.map : new Map();
  const map = new Map();
  const pages = [];
  const series = [];
  const missing = new Set();
  const approx = new Set();
  let first = null;
  names.forEach((name, i) => {
    const filled = fillName(text, name);
    const key = `${seed + i}\n${filled}`;
    const layout = old.get(key) ?? layoutText(filled, table, { ...options, seed: seed + i });
    map.set(key, layout);
    first ??= layout;
    series.push({ name, first: pages.length, count: layout.pages.length });
    pages.push(...layout.pages);
    for (const c of layout.missing) missing.add(c);
    for (const c of layout.approx) approx.add(c);
  });
  if (cache) Object.assign(cache, { table, base, map });
  return { ...first, pages, missing: [...missing], approx: [...approx], series };
}

/**
 * Dateinamen je Seite: base, der Name (nur ASCII wie fileBase in compose.js) und bei Karten mit
 * mehreren Seiten „(Seite 1 von 2)“. Gleiche Namen bekommen eine Zahl dahinter, ein Name ohne
 * ASCII-Buchstaben seine Nummer in der Liste.
 * @param {{name: string, count: number}[]} series
 * @param {string} base  etwa „Handschrift - Liebe vielen Dank“
 * @param {string} ext
 * @param {(n: string, count: number) => string} pageLabel  etwa tr('Seite {n} von {count}')
 */
function seriesFileNames(series, base, ext, pageLabel = (n, count) => `Seite ${n} von ${count}`) {
  const used = new Set();
  const out = [];
  series.forEach(({ name, count }, i) => {
    let stem = fileBase(name, base);
    if (stem === base) stem = `${base} - ${i + 1}`;
    let unique = stem;
    for (let k = 2; used.has(unique.toLowerCase()); k++) unique = `${stem} ${k}`;
    used.add(unique.toLowerCase());
    const digits = String(count).length;
    for (let p = 0; p < count; p++) {
      out.push(count > 1 ? `${unique} (${pageLabel(String(p + 1).padStart(digits, '0'), count)}).${ext}` : `${unique}.${ext}`);
    }
  });
  return out;
}

export { MAX_NAMES, hasPlaceholder, fillName, withoutName, parseNames, seriesLayout, seriesFileNames };
