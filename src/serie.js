// Serienbrief (R53): ein Text mit dem Platzhalter {Name} und eine Liste von Namen. Jeder Name
// bekommt eine eigene Karte, die auf einer neuen Seite beginnt, gesetzt mit dem Startwert
// seed + i: So fällt die Schrift auf jeder Karte etwas anders aus, wie mehrmals von Hand
// geschrieben. Die Namen kommen je Zeile oder als Tabelle (CSV, auch mit Tab oder „;“ aus einer
// Tabellenkalkulation). Ohne Browser (tests/serie.test.mjs); die App setzt und speichert damit.

import { layoutText } from './layout.js?v=33664633';
import { escapeMarkup } from './markup.js?v=c9b90ca6';
import { fileBase } from './compose.js?v=0b20c8c2';

// {Name}, auch {name} und { Name }
const PLACEHOLDER = /\{[ \t]*name[ \t]*\}/gi;
// So viele Namen nimmt die App höchstens: je Name mindestens eine Seite im PDF und eine Datei
const MAX_NAMES = 200;

const hasPlaceholder = (text) => /\{[ \t]*name[ \t]*\}/i.test(String(text));

// Den Namen einsetzen. Er wird geschrieben, wie er dasteht: „==“ oder „!!“ in einem Namen sind
// keine Auszeichnung (markup.js).
const fillName = (text, name) => String(text).replace(PLACEHOLDER, () => escapeMarkup(name, { headings: false }));

// Der Text ohne Platzhalter, für Dateiname und Titel: „Liebe {Name}, danke“ wird „Liebe , danke“,
// fileBase und docTitle lassen das Komma allein weg.
const withoutName = (text) => String(text).replace(PLACEHOLDER, '');

// Kopfzeile einer Tabelle: Spalten für den ganzen Namen, für Vor- und für Nachnamen
const FULL = new Set(['name', 'namen', 'vollständiger name', 'empfänger', 'empfängerin', 'full name', 'fullname', 'recipient', 'display name']);
const FIRST = new Set(['vorname', 'first name', 'firstname', 'given name']);
const LAST = new Set(['nachname', 'familienname', 'last name', 'lastname', 'surname', 'family name']);
const headWord = (cell) => cell.trim().replace(/^\uFEFF/, '').toLowerCase().replace(/[_-]+/g, ' ');
const isHead = (cell) => { const w = headWord(cell); return FULL.has(w) || FIRST.has(w) || LAST.has(w); };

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

// Welche Spalten den Namen bilden: aus der Kopfzeile, sonst die erste
function nameColumns(head) {
  const words = head.map(headWord);
  const full = words.findIndex((w) => FULL.has(w));
  if (full >= 0) return [full];
  const cols = [words.findIndex((w) => FIRST.has(w)), words.findIndex((w) => LAST.has(w))].filter((i) => i >= 0);
  return cols.length ? cols : [0];
}

// Listenzeichen aus einem Chat („- Anna“, „1. Ben“) gehören nicht zum Namen
const BULLET = /^(?:[-–•*]|\d{1,3}[.)])[ \t]+(?=\S)/;
const tidy = (name) => name.replace(/\s+/g, ' ').trim();

/**
 * Namen aus der Liste lesen. Je Zeile ein Name; enthält der Text Tabs oder „;“, ist es eine
 * Tabelle, mit Kommas nur, wenn die erste Zeile eine Kopfzeile ist (sonst bliebe „Müller, Anna“
 * nicht ganz). Aus einer Tabelle kommt die Spalte „Name“ (auch „Empfänger“, „Full name“), sonst
 * Vor- und Nachname zusammen, sonst die erste Spalte. Leere Zeilen fallen weg.
 * @returns {{names: string[], more: number}}  more: Namen über MAX_NAMES, die wegfallen
 */
function parseNames(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n').filter((l) => l.trim());
  let names = [];
  if (lines.length) {
    const first = lines[0];
    const sep = raw.includes('\t') ? '\t' : raw.includes(';') ? ';' : first.includes(',') && first.split(',').some(isHead) ? ',' : null;
    if (sep) {
      const rows = csvRows(raw, sep);
      const head = rows[0].some(isHead);
      const cols = head ? nameColumns(rows[0]) : [0];
      names = rows.slice(head ? 1 : 0).map((r) => cols.map((c) => r[c] ?? '').join(' '));
    } else {
      names = lines.map((l) => l.trim().replace(BULLET, ''));
      if (isHead(names[0])) names.shift(); // eine Spalte mit „Name“ darüber
    }
  }
  names = names.map(tidy).filter(Boolean);
  return { names: names.slice(0, MAX_NAMES), more: Math.max(0, names.length - MAX_NAMES) };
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
