// Schreibt ein .goodnotes-Dokument mit bearbeitbaren Kugelschreiber-Strichen.
//
// Das Format ist nicht dokumentiert. Der Aufbau folgt InkLift (MIT), dessen
// Writer mit Goodnotes 7.1.18 für Mac geprüft wurde: eine Ein-Seiten-Vorlage
// (Indizes, Ereignisprotokoll, Hintergrund-PDF), ersetzt werden der Strich-Stream
// der Seite, der Suchindex, das Vorschaubild und der Hintergrund (eigenes PDF,
// eigene Anhang-UUID, ohne Verweis auf Goodnotes' Punktpapier).
// Kurzfassung des Formats: README.md, Abschnitt "Das .goodnotes-Format".

import { ZipWriter } from './zip.js?v=16c5f55f';
import { ProtoWriter, varintBytes, decodeMessage, decodeRecords, first } from './proto.js?v=3a55086e';
import { appleLz4Compress } from './lz4.js?v=1418f50a';
import { encodeBallpoint } from './tpl.js?v=369948f9';
import { concat, fromBase64, fromUtf8, utf8, uuid, randomU32 } from './bytes.js?v=62e2da98';
import { TEMPLATE_FILES } from './template-data.js?v=feddcebf';

// GoodNotes-Einheiten pro PDF-Punkt (834.24 Einheiten für eine 455.04-pt-Seite).
const UNITS_PER_POINT = 132 / 72;

const PAGE_FORMATS = {
  // Seitengröße der geprüften Vorlage.
  standard: { width: 455.04, height: 588.45, label: 'GoodNotes-Standard', tested: true },
  // Gleiche Vorlage, Seitengröße im Ereignisprotokoll umgeschrieben. Ungetestet.
  a3: { width: 841.89, height: 1190.55, label: 'A3', tested: false },
  a4: { width: 595.28, height: 841.89, label: 'A4', tested: false },
  a5: { width: 419.53, height: 595.28, label: 'A5', tested: false },
  letter: { width: 612, height: 792, label: 'Letter', tested: false },
  a6: { width: 297.64, height: 419.53, label: 'A6', tested: false },
  'a6-landscape': { width: 419.53, height: 297.64, label: 'A6 quer', tested: false },
  'a7-landscape': { width: 297.64, height: 209.76, label: 'A7 quer', tested: false },
  dl: { width: 623.62, height: 311.81, label: 'DL', tested: false },
  c6: { width: 459.21, height: 323.15, label: 'C6', tested: false },
};

const PAGE_UUID = '47C42002-8FC8-521C-80C0-A3C6E11DA9C1';
// UUID des Hintergrund-PDFs in der Vorlage; jede Datei bekommt eine eigene (eventsWithOwnPaper).
const ATTACHMENT_UUID = 'F8C077F2-68CA-5AFC-B1D1-EFEA5ED4D254';
// Name der Goodnotes-eigenen Papiervorlage, auf der das Vorlagenheft angelegt war: Punktraster, weiß.
const BUILTIN_PAPER = 'CC365888-75C9-5DBF-B1D4-A7E8E0AD3B7F_standard_1_2 - White';
// Undurchsichtige Konstanten aus Dateien, die GoodNotes 7.1 geschrieben hat.
const DEVICE_TAG = 1184897455800006800n;
const APP_TAG = 5381;
const BALLPOINT = 24;

const template = (name) => fromBase64(TEMPLATE_FILES[name]);

// Feld 1 und 2 als fixed32: so steht die Seitengröße im Ereignisprotokoll.
function sizePair(widthPt, heightPt) {
  return new ProtoWriter()
    .fixed32f(1, widthPt * UNITS_PER_POINT)
    .fixed32f(2, heightPt * UNITS_PER_POINT)
    .result();
}

// Ersetzt die Seitengröße im "Seite hinzugefügt"-Ereignis.
function eventsWithPageSize(events, widthPt, heightPt) {
  const std = PAGE_FORMATS.standard;
  const needle = sizePair(std.width, std.height);
  const replacement = sizePair(widthPt, heightPt);
  const out = events.slice();
  let found = 0;
  outer: for (let i = 0; i <= out.length - needle.length; i++) {
    for (let k = 0; k < needle.length; k++) if (out[i + k] !== needle[k]) continue outer;
    out.set(replacement, i);
    found++;
  }
  if (found !== 1) throw new Error(`Seitengröße ${found}-mal statt einmal gefunden`);
  return out;
}

// Ersetzt jede Stelle von `from` durch `to` (gleich lang, ASCII), z. B. eine UUID.
function replaceAscii(buf, from, to) {
  if (from.length !== to.length) throw new Error('Ersatz muss gleich lang sein');
  const out = buf.slice();
  outer: for (let i = 0; i <= out.length - from.length; i++) {
    for (let k = 0; k < from.length; k++) if (out[i + k] !== from.charCodeAt(k)) continue outer;
    for (let k = 0; k < to.length; k++) out[i + k] = to.charCodeAt(k);
  }
  return out;
}

const text = (fields, n) => {
  const v = first(fields, n);
  return v instanceof Uint8Array ? fromUtf8(v) : undefined;
};

// Ändert genau ein Ereignis: dessen Nachricht in Feld `kind`, auf die match() passt.
function rewriteEvent(events, kind, match, edit) {
  let found = 0;
  const records = decodeRecords(events).map((rec) => {
    const top = decodeMessage(rec);
    const i = top.findIndex((f) => f.field === kind && f.wire === 2);
    if (i < 0) return rec;
    const inner = decodeMessage(top[i].value);
    if (!match(inner)) return rec;
    found++;
    top[i] = { ...top[i], value: new ProtoWriter().fields(edit(inner)).result() };
    return new ProtoWriter().fields(top).result();
  });
  if (found !== 1) throw new Error(`Ereignis ${kind} ${found}-mal statt einmal gefunden`);
  return concat(records.map((r) => concat([varintBytes(r.length), r])));
}

// Das Vorlagenheft lag auf Goodnotes' eigenem Punktpapier. Solange die Seite dessen Namen
// trägt und der Anhang die UUID von damals hat, zeigt Goodnotes sein Punktraster statt
// unseres Hintergrund-PDFs (liniert, kariert, blanko). Darum: Vorlagenname raus, eigene
// UUID für den Anhang und dessen echte Größe in Bytes.
function eventsWithOwnPaper(events, attachmentUuid, attachmentSize) {
  let out = replaceAscii(events, ATTACHMENT_UUID, attachmentUuid);
  // "Anhang hinzugefügt": Feld 5 ist die Dateigröße (in der Vorlage die des Punkt-PDFs).
  out = rewriteEvent(out, 6,
    (m) => text(m, 1) === attachmentUuid && first(m, 5) !== undefined,
    (m) => m.map((f) => (f.field === 5 ? { field: 5, wire: 0, value: BigInt(attachmentSize) } : f)));
  // Papier der Seite: Anhang in Feld 4, Name der eingebauten Vorlage in Feld 9.
  out = rewriteEvent(out, 2,
    (m) => text(m, 4) === attachmentUuid && text(m, 9) === BUILTIN_PAPER,
    (m) => m.filter((f) => f.field !== 9));
  return out;
}

function strokeRecords(strokeUuid, lz4, color, counter, timestamp) {
  const clock = new ProtoWriter().varint(1, 2).varint(2, randomU32());

  const meta = new ProtoWriter()
    .string(1, strokeUuid)
    .message(2, clock)
    .string(6, uuid())
    .varint(8, DEVICE_TAG)
    .varint(9, counter)
    .varint(14, APP_TAG)
    .varint(16, BALLPOINT);

  const rgba = new ProtoWriter()
    .fixed32f(1, color[0]).fixed32f(2, color[1]).fixed32f(3, color[2]).fixed32f(4, color[3] ?? 1);
  const stampBox = new ProtoWriter().message(1, new ProtoWriter().varint(1, counter).varint(2, timestamp));

  const inner = new ProtoWriter()
    .string(1, strokeUuid)
    .bytes(2, lz4)
    .message(4, rgba)
    .bytes(6, new Uint8Array(0))
    .message(7, stampBox)
    .bytes(9, new Uint8Array(0))
    .message(15, clock)
    .bytes(20, new Uint8Array(0))
    .varint(21, BALLPOINT);

  const stroke = new ProtoWriter().message(7, inner);
  return concat([meta.record(), stroke.record()]);
}

// strokes: [{points: [[x, y], ...], width}] in PDF-Punkten auf der Zielseite, Ursprung oben links.
// start: Zähler vor dem ersten Strich; im Heft bekommt jede Seite einen eigenen Bereich.
function noteStream(strokes, color = [0, 0, 0, 1], now = Date.now(), start = 3653600) {
  const parts = [];
  let counter = start;
  for (const s of strokes) {
    if (!s.points.length) continue;
    counter++;
    const pts = s.points.map(([x, y]) => [x * UNITS_PER_POINT, y * UNITS_PER_POINT]);
    if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1] + 0.01]);
    const width = Math.max(0.5, s.width * UNITS_PER_POINT);
    const lz4 = appleLz4Compress(encodeBallpoint(width, pts));
    parts.push(strokeRecords(uuid(), lz4, s.color ?? color, counter, now));
  }
  return concat(parts);
}

// Seitengröße aus einem Schlüssel von PAGE_FORMATS oder direkt {width, height} in Punkten
// (Arbeitsblätter haben die Größe ihrer Vorlage).
function pageSize(format) {
  const page = typeof format === 'string' ? PAGE_FORMATS[format] : format;
  if (!page || !(page.width > 0) || !(page.height > 0)) throw new Error(`unbekanntes Seitenformat ${format}`);
  return page;
}

// Ereignisprotokoll der Vorlage für eine Seite dieser Größe mit eigenem Hintergrund-PDF
function templateEvents(page, attachment, size) {
  const std = PAGE_FORMATS.standard;
  let events = template('index.events.pb');
  if (page.width !== std.width || page.height !== std.height) events = eventsWithPageSize(events, page.width, page.height);
  return eventsWithOwnPaper(events, attachment, size);
}

/**
 * @param {object} o
 * @param {Array} o.strokes     Striche in PDF-Punkten (siehe noteStream)
 * @param {string|{width: number, height: number}} o.format  Schlüssel aus PAGE_FORMATS oder Größe in Punkten
 * @param {Uint8Array} o.background  einseitiges PDF in genau dieser Seitengröße
 * @param {Uint8Array} [o.thumbnail] JPEG-Vorschau
 */
function writeGoodNotes({ strokes, format = 'standard', background, thumbnail, color }) {
  const page = pageSize(format);
  const attachment = uuid();
  const events = templateEvents(page, attachment, background.length);
  const own = (name) => replaceAscii(template(name), ATTACHMENT_UUID, attachment);

  const zip = new ZipWriter();
  zip.add('document.info.pb', new Uint8Array(0));
  zip.add('index.search.pb', own('index.search.pb'));
  zip.add('index.notes.pb', template('index.notes.pb'));
  zip.add(`search/${PAGE_UUID}`, new Uint8Array([0x04, 0x10, 0x01, 0x1a, 0x00]));
  zip.add(`search/${attachment}`, template(`search/${ATTACHMENT_UUID}`));
  zip.add(`notes/${PAGE_UUID}`, noteStream(strokes, color));
  zip.add('index.events.pb', events);
  if (thumbnail) zip.add('thumbnail.jpg', thumbnail);
  zip.add('index.attachments.pb', own('index.attachments.pb'));
  zip.add(`attachments/${attachment}`, background);
  zip.add('schema.pb', template('schema.pb'));
  return zip.finish();
}

// ---------- Ein Heft mit mehreren Seiten (R34, Beta) ----------
//
// Ungeprüft an einem echten iPad. Aufbau: Seite 1 ist genau die Ein-Seiten-Datei. Jede weitere
// Seite wiederholt die Ereignisse der Vorlage, die eine Seite anlegen (Anhang, Papier, Seite,
// Ebene, Striche der Ebene, Suchindex), mit eigenen UUIDs, angehängt nach dem letzten Ereignis
// der Vorlage: als hätte jemand später Seiten dazugelegt. Dazu je Seite ein Eintrag in den
// Indizes, ein Strich-Stream und ein Hintergrund-PDF.

const DOC_UUID = 'E838B1FD-A246-57EE-A23B-666A1F4ED19C';
// Seite in der Vorlage; ihre Ebene (PAGE_UUID) heißt gleich, nur mit 1 statt 0 am Ende.
const SHEET_UUID = '47C42002-8FC8-521C-80C0-A3C6E11DA9C0';
const PAPER_UUID = '12604F64-65D0-560A-930D-228A125221CC';
const UUID_RE = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g;
// Art (Feld der Nachricht) der Ereignisse in der Vorlage, der Reihe nach: Heft angelegt, Anhang,
// Papier, Seite, Ebene, Striche der Ebene, Heft umbenannt, Suchindex des Anhangs, Suchindex der
// Ebene (zweimal), zuletzt angesehene Seite.
const TEMPLATE_KINDS = [30, 6, 2, 54, 102, 106, 31, 105, 105, 104, 10];
const PAGE_EVENTS = [1, 2, 3, 4, 5, 7, 8, 9];
// Feld mit der Uhr des Protokolls (steigt je Ereignis), je Art; sonst 14
const CLOCK_FIELD = { 6: 15, 2: 16, 104: 18 };
// Zähler der Striche: jede Seite ihr eigener Bereich (so viele Striche hat keine Seite)
const STROKES_PER_PAGE = 100000;
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const latin1 = (bytes) => String.fromCharCode(...bytes);
const kindIndex = (top) => top.findIndex((f) => f.wire === 2 && f.field !== 1);
const withLength = (body) => concat([varintBytes(body.length), body]);

// Reihenfolge der Seiten: Die Vorlage hat „4ES6R“. Weitere Seiten zählen die letzten beiden
// Zeichen in Base62 hoch, gleich lang, damit sie auch als Text dahinter sortieren.
function orderKey(i) {
  const n = BASE62.indexOf('6') * 62 + BASE62.indexOf('R') + i;
  if (n >= 62 * 62) throw new Error('zu viele Seiten für ein Heft');
  return `4ES${BASE62[Math.floor(n / 62)]}${BASE62[n % 62]}`;
}

// Neue UUID für Seite und Ebene: gleich bis aufs letzte Zeichen, 0 und 1 wie in der Vorlage
function pageIds() {
  const base = uuid().slice(0, -1);
  return { sheet: `${base}0`, layer: `${base}1` };
}

// Größte Zeit (Feld 10) und Uhr im Protokoll der Vorlage
function templateClock(events) {
  let time = 0;
  let clock = 0n;
  for (const rec of decodeRecords(events)) {
    const top = decodeMessage(rec);
    const inner = decodeMessage(top[kindIndex(top)].value);
    const kind = top[kindIndex(top)].field;
    time = Math.max(time, first(inner, 10) ?? 0);
    const c = first(inner, CLOCK_FIELD[kind] ?? 14);
    if (c > clock) clock = c;
  }
  return { time, clock };
}

// Die Ereignisse, die Seite i (ab 1) anlegen, aus dem Protokoll einer Ein-Seiten-Datei in ihrer
// Größe mit ihrem Anhang. Alle UUIDs außer Heft und Anhang neu; Zeit und Uhr ab `at`.
function extraPageEvents(events, i, { attachment, sheet, layer }, at) {
  const records = decodeRecords(events);
  const kinds = records.map((rec) => { const top = decodeMessage(rec); return top[kindIndex(top)].field; });
  if (kinds.join() !== TEMPLATE_KINDS.join()) throw new Error(`Vorlage unerwartet: ${kinds.join()}`);
  const ids = new Map([[DOC_UUID, DOC_UUID], [attachment, attachment], [SHEET_UUID, sheet], [PAGE_UUID, layer]]);
  return PAGE_EVENTS.map((r, j) => {
    let rec = records[r];
    for (const id of new Set(latin1(rec).match(UUID_RE))) {
      if (!ids.has(id)) ids.set(id, uuid());
      if (ids.get(id) !== id) rec = replaceAscii(rec, id, ids.get(id));
    }
    const top = decodeMessage(rec);
    const k = kindIndex(top);
    const kind = top[k].field;
    const clockField = CLOCK_FIELD[kind] ?? 14;
    let seen = 0;
    const inner = decodeMessage(top[k].value).map((f) => {
      if (f.field === 10 && f.wire === 1) { seen++; return { ...f, value: at.time + j }; }
      if (f.field === clockField && f.wire === 0) { seen++; return { ...f, value: at.clock + BigInt(j) }; }
      if (kind === 54 && f.field === 4 && f.wire === 2) {
        seen++;
        const key = decodeMessage(f.value).map((g) => (g.field === 1 ? { ...g, value: utf8(orderKey(i)) } : g));
        return { ...f, value: new ProtoWriter().fields(key).result() };
      }
      return f;
    });
    if (seen !== (kind === 54 ? 3 : 2)) throw new Error(`Ereignis ${kind}: Zeit, Uhr oder Reihenfolge fehlt`);
    top[k] = { ...top[k], value: new ProtoWriter().fields(inner).result() };
    return withLength(new ProtoWriter().fields(top).result());
  });
}

/**
 * Eine Seite fürs Heft vorbereiten (in der App Seite für Seite in eigenen Aufgaben).
 * @param {object} o  wie bei writeGoodNotes: strokes, format, background, color
 * @param {number} index  Seite im Heft, ab 0 (Bereich der Strich-Zähler)
 */
function goodNotesBookPage({ strokes, format = 'standard', background, color }, index) {
  return { page: pageSize(format), notes: noteStream(strokes, color, Date.now(), 3653600 + index * STROKES_PER_PAGE), background };
}

/**
 * Ein .goodnotes-Heft mit allen Seiten (Beta, R34). Eine Seite: genau writeGoodNotes.
 * @param {Array} pages  aus goodNotesBookPage, der Reihe nach
 * @param {Uint8Array} [thumbnail] JPEG-Vorschau der ersten Seite
 */
function writeGoodNotesBook(pages, { thumbnail } = {}) {
  if (!pages.length) throw new Error('Ein Heft braucht eine Seite');
  const parts = pages.map((p, i) => ({
    ...p,
    attachment: uuid(),
    ...(i ? pageIds() : { sheet: SHEET_UUID, layer: PAGE_UUID }),
  }));
  const own = parts.map((p) => templateEvents(p.page, p.attachment, p.background.length));
  const start = templateClock(own[0]);
  const events = concat([own[0], ...parts.slice(1).flatMap((p, k) => extraPageEvents(own[k + 1], k + 1, p, {
    time: start.time + 1 + k * PAGE_EVENTS.length,
    clock: start.clock + 1n + BigInt(k * PAGE_EVENTS.length),
  }))]);
  const each = (name, f) => concat(parts.map((p) => f(template(name), p)));
  const ids = (buf, p) => replaceAscii(replaceAscii(buf, ATTACHMENT_UUID, p.attachment), PAGE_UUID, p.layer);

  const zip = new ZipWriter();
  zip.add('document.info.pb', new Uint8Array(0));
  zip.add('index.search.pb', each('index.search.pb', ids));
  zip.add('index.notes.pb', each('index.notes.pb', ids));
  for (const p of parts) zip.add(`search/${p.layer}`, new Uint8Array([0x04, 0x10, 0x01, 0x1a, 0x00]));
  for (const p of parts) zip.add(`search/${p.attachment}`, template(`search/${ATTACHMENT_UUID}`));
  for (const p of parts) zip.add(`notes/${p.layer}`, p.notes);
  zip.add('index.events.pb', events);
  if (thumbnail) zip.add('thumbnail.jpg', thumbnail);
  zip.add('index.attachments.pb', each('index.attachments.pb', ids));
  for (const p of parts) zip.add(`attachments/${p.attachment}`, p.background);
  zip.add('schema.pb', template('schema.pb'));
  return zip.finish();
}

export {
  UNITS_PER_POINT, PAGE_FORMATS, eventsWithPageSize, eventsWithOwnPaper, noteStream, writeGoodNotes,
  goodNotesBookPage, writeGoodNotesBook, orderKey,
  PAGE_UUID, ATTACHMENT_UUID, BUILTIN_PAPER, DOC_UUID, SHEET_UUID, PAPER_UUID, TEMPLATE_KINDS, PAGE_EVENTS,
};
