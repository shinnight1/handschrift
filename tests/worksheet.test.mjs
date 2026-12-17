// Prüft Formate, Linierungen und das Ausfüllen von Arbeitsblättern ohne Browser:
// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { FIRST_PASS } from '../src/charset.js';
import { glyphTable } from '../src/profile.js';
import { layoutText, layoutBox, FORMATS } from '../src/layout.js';
import { pagesToPdf, pagesToGoodNotes, paperLines, RULINGS, INKS } from '../src/render.js';
import { MM, jpegInfo } from '../src/pdf.js';
import { PAGE_FORMATS, UNITS_PER_POINT } from '../src/goodnotes/writer.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { decodeRecords } from '../src/goodnotes/proto.js';
import { ProtoWriter } from '../src/goodnotes/proto.js';
import { DEFAULT_SETTINGS, pickSettings, cleanSettings, lineSpacing, layoutOptions } from '../src/compose.js';
import { loadFonts, presetProfile, presetById } from '../src/presets.js';
import {
  fileKind, estimateSkew, findSheet, quadSpans, detectLines, findLines, rulesInBox, cellAt, boxAt, fieldAt, freeField, crossStrokes, inkIn, orderFields, layoutSheet, splitAnswers, placeAnswers, fillPlan,
} from '../src/worksheet.js';
import { encodeJpeg } from '../agent/thumbnail.mjs';
import { photoSheet, deskPhoto, shrink } from './desk-photo.mjs';

const latin1 = (b) => new TextDecoder('latin1').decode(b);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} statt ${b} (±${tol})`);

// Einfache eigene Handschrift: jedes Zeichen ein Strich von der Grundlinie bis zur x-Höhe.
const OWN = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.05, 0], [0.12, -0.2], [0.2, 0]]]])) });

let printTable = null;
async function print() {
  printTable ??= glyphTable(presetProfile('print', await loadFonts()), { snap: 0 });
  return printTable;
}

// ---------- Formate und Papier ----------

test('A3 und A5: richtige Größe in Satz, PDF und GoodNotes-Datei', () => {
  near(FORMATS.a3.width / MM, 297, 0.05, 'A3 Breite');
  near(FORMATS.a3.height / MM, 420, 0.05, 'A3 Höhe');
  near(FORMATS.a5.width / MM, 148, 0.05, 'A5 Breite');
  near(FORMATS.a5.height / MM, 210, 0.05, 'A5 Höhe');
  for (const format of ['a3', 'a4', 'a5', 'standard']) {
    assert.deepEqual([PAGE_FORMATS[format].width, PAGE_FORMATS[format].height], [FORMATS[format].width, FORMATS[format].height], format);
  }
  const words = 'Wort '.repeat(2000);
  const pages = (format) => layoutText(words, OWN, { format: FORMATS[format] }).pages.length;
  assert.ok(pages('a5') > pages('a4') && pages('a4') > pages('a3'), 'kleineres Blatt, mehr Seiten');

  for (const format of ['a3', 'a5']) {
    const layout = layoutText('Hallo', OWN, { format: FORMATS[format] });
    const pdf = latin1(pagesToPdf(layout.pages, { paper: 'blank', layout }));
    assert.match(pdf, new RegExp(`MediaBox \\[0 0 ${FORMATS[format].width} ${FORMATS[format].height}\\]`));
    const [file] = pagesToGoodNotes(layout.pages, { paper: 'lined', layout });
    const events = readStoredZip(file).get('index.events.pb');
    // Seitengröße im Ereignisprotokoll, wie GoodNotes sie schreibt (fixed32, eigene Einheiten)
    const size = new ProtoWriter().fixed32f(1, FORMATS[format].width * UNITS_PER_POINT).fixed32f(2, FORMATS[format].height * UNITS_PER_POINT).result();
    assert.ok(Buffer.from(events).includes(Buffer.from(size)), `${format}: Seitengröße in index.events.pb`);
  }
});

test('Liniert breit und schmal: fester Linienabstand, Schrift sitzt auf den Linien', () => {
  assert.deepEqual(RULINGS, { lined: 8.7, narrow: 6.35 });
  assert.equal(lineSpacing({ ...DEFAULT_SETTINGS, paper: 'narrow' }), 6.35);
  assert.equal(lineSpacing({ ...DEFAULT_SETTINGS, paper: 'lined' }), 8.7);
  assert.equal(lineSpacing({ ...DEFAULT_SETTINGS, paper: 'blank', lines: 11 }), 11, 'leer: eigener Abstand');
  assert.equal(lineSpacing({ ...DEFAULT_SETTINGS, paper: 'grid', lines: 11 }), 10, 'kariert: eingerastet auf 5, 10 oder 15 mm');
  for (const paper of ['lined', 'narrow']) {
    const settings = { ...DEFAULT_SETTINGS, paper };
    const layout = layoutText('eins\nzwei\ndrei', OWN, layoutOptions(settings, null));
    const lines = paperLines(layout.pages[0], paper, layout).map(([, y]) => y);
    near((lines[1] - lines[0]) / MM, RULINGS[paper], 1e-9, `${paper}: Linienabstand`);
    // Unterkante jeder Textzeile liegt auf einer Linie
    const bottoms = [...new Set(layout.pages[0].strokes.map((s) => Math.round(Math.max(...s.points.map(([, y]) => y)))))];
    for (const b of bottoms) assert.ok(lines.some((y) => Math.abs(y - b) < 1.5), `${paper}: Zeile bei ${b} auf einer Linie`);
  }
  const narrowPdf = latin1(pagesToPdf(layoutText('x', OWN, layoutOptions({ ...DEFAULT_SETTINGS, paper: 'narrow' }, null)).pages,
    { paper: 'narrow', layout: layoutText('x', OWN, layoutOptions({ ...DEFAULT_SETTINGS, paper: 'narrow' }, null)) }));
  const widePdf = latin1(pagesToPdf(layoutText('x', OWN, layoutOptions(DEFAULT_SETTINGS, null)).pages,
    { paper: 'lined', layout: layoutText('x', OWN, layoutOptions(DEFAULT_SETTINGS, null)) }));
  assert.ok((narrowPdf.match(/ l S/g) ?? []).length > (widePdf.match(/ l S/g) ?? []).length, 'schmal hat mehr Linien');
});

test('Einstellungen: neue Werte und Namen aus Links und von Agenten', () => {
  assert.deepEqual(pickSettings({ paper: 'Liniert-Schmal', format: 'A5' }).settings, { paper: 'narrow', format: 'a5' });
  assert.deepEqual(pickSettings({ paper: 'breit', format: 'din-a3' }).settings, { paper: 'lined', format: 'a3' });
  assert.deepEqual(pickSettings({ paper: 'wide-ruled' }).settings, { paper: 'lined' });
  assert.deepEqual(pickSettings({ paper: 'narrow-ruled' }).settings, { paper: 'narrow' });
  assert.deepEqual(pickSettings({ format: 'b5', paper: 'gepunktet' }).invalid, ['paper', 'format']);
  assert.deepEqual(cleanSettings({ paper: 'narrow', format: 'a3' }), { paper: 'narrow', format: 'a3' });
});

// ---------- Arbeitsblatt: Linien finden ----------

// Synthetisches Blatt in Graustufen, 150 dpi, mit Antwortlinien, Punktlinie, Lückentext,
// Tabelle, Textabsatz und dickem Balken.
function worksheetRaster({ angle = 0 } = {}) {
  const scale = 150 / 72;
  const W = Math.round(595.28 * scale);
  const H = Math.round(841.89 * scale);
  const gray = new Uint8Array(W * H).fill(250);
  const px = (mm) => mm * MM * scale;
  const tilt = Math.tan((angle * Math.PI) / 180);
  const rect = (x0, y0, w, h, v = 20) => {
    const xa = Math.round(px(x0));
    const xb = Math.round(px(x0 + w));
    for (let x = xa; x < xb; x++) {
      const dy = (x - W / 2) * tilt;
      const ya = Math.round(px(y0) + dy);
      const yb = Math.max(ya + 1, Math.round(px(y0 + h) + dy));
      for (let y = ya; y < yb; y++) gray[y * W + x] = v;
    }
  };
  let seed = 5;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const text = (x0, baseline, x1) => {
    for (let x = x0; x < x1;) {
      for (let i = 0, n = 2 + Math.floor(rnd() * 6); i < n && x < x1; i++, x += 1.6) {
        const tall = rnd() < 0.3;
        rect(x, baseline - (tall ? 3 : 2), 0.3, tall ? 3 : 2);
        rect(x, baseline - 2, 1.2, 0.3);
        rect(x, baseline - 0.3, 1.2, 0.3);
        rect(x + 0.9, baseline - 2, 0.3, 2);
      }
      x += 2.2;
    }
  };
  text(20, 60, 190);
  text(20, 66, 150);
  for (const y of [80, 89, 98]) rect(20, y, 170, 0.3);
  for (let x = 20; x < 120; x += 1.2) rect(x, 120, 0.4, 0.4);
  text(20, 140, 70);
  rect(72, 139.9, 35, 0.25, 40);
  text(110, 140, 160);
  for (const y of [160, 170, 180]) rect(20, y, 170, 0.35);
  for (const x of [20, 80, 190]) rect(x, 160, 0.35, 20.35);
  text(22, 167, 70);
  rect(20, 200, 170, 6, 30);
  return { gray, W, H, scale };
}

test('Arbeitsblatt: Antwortlinien, Punktlinie, Lücke und Tabelle werden gefunden, Text und Balken nicht', () => {
  const { gray, W, H, scale } = worksheetRaster();
  const { rules, columns } = detectLines(gray, W, H, scale);
  const mm = (v) => v / MM;
  const at = (y) => rules.filter((r) => Math.abs(mm(r.y) - y) < 0.6);
  for (const y of [80, 89, 98]) {
    assert.equal(at(y).length, 1, `Antwortlinie ${y} mm`);
    near(mm(at(y)[0].x0), 20, 0.6, 'Linie beginnt');
    near(mm(at(y)[0].x1), 190, 0.6, 'Linie endet');
  }
  near(mm(at(120)[0].x1), 120, 1.5, 'Punktlinie ganz');
  near(mm(at(139.9)[0].x0), 72, 0.8, 'Lücke beginnt nach dem Text, nicht darin');
  near(mm(at(139.9)[0].x1), 107, 0.8, 'Lücke endet vor dem Text');
  assert.ok(at(139.9)[0].free > 15 * MM, 'über der Lücke ist Platz');
  for (const y of [160, 170, 180]) assert.equal(at(y).length, 1, `Tabellenrand ${y} mm`);
  assert.ok(at(170)[0].free < 5 * MM, 'in der Zelle darüber steht Text');
  assert.deepEqual(columns.map((c) => Math.round(mm(c.x))), [20, 80, 190], 'senkrechte Tabellenränder');
  for (const y of [58, 60, 64, 66, 167, 200, 203, 206]) assert.equal(at(y).length, 0, `bei ${y} mm keine Linie (Text oder Balken)`);
  assert.equal(rules.length, 8, "3 Antwortlinien, Punktlinie, Lücke, 3 Tabellenränder");
});

test('Arbeitsblatt: schiefes Foto wird erkannt und gerade gerückt', () => {
  for (const angle of [0, 0.7, -1.6, 3]) {
    const { gray, W, H } = worksheetRaster({ angle });
    near(estimateSkew(gray, W, H), angle, 0.08, `${angle}°`);
  }
});

test('Arbeitsblatt: Tipp auf Linie, Lücke oder Zelle ergibt das passende Feld', () => {
  const { gray, W, H, scale } = worksheetRaster();
  const page = { width: 595.28, height: 841.89, ...detectLines(gray, W, H, scale) };
  const tap = (x, y) => {
    const f = fieldAt(page, x * MM, y * MM);
    return { x: f.x / MM, y: f.y / MM, w: f.w / MM, h: f.h / MM, snapped: f.snapped, rules: rulesInBox(page.rules, f).map((r) => Math.round(r.y / MM)) };
  };
  // Drei Antwortlinien: ein Feld über alle, egal welche angetippt wird
  for (const y of [77, 87, 95]) {
    const f = tap(60, y);
    assert.deepEqual(f.rules, [80, 89, 98], `Tipp bei ${y} mm`);
    near(f.x, 20, 0.6, 'links bündig mit den Linien');
    near(f.w, 170, 1.2, 'so breit wie die Linien');
  }
  // Dazu je Linie ein Feld nur für sie (wenn ein Teil des Blocks schon ein Feld hat): Die Felder
  // stoßen aneinander, jedes enthält genau seine Linie, das oberste beginnt wie der Block
  const rows = [77, 87, 95].map((y) => fieldAt(page, 60 * MM, y * MM));
  assert.deepEqual(rows.map((f) => rulesInBox(page.rules, f.row).map((r) => Math.round(r.y / MM))), [[80], [89], [98]], 'eine Linie je Feld');
  near(rows[0].row.y, rows[0].y, 0.001, 'erste Linie mit dem Platz darüber');
  near(rows[1].row.y, rows[0].row.y + rows[0].row.h, 0.001, 'Linie 2 schließt an Linie 1 an');
  near(rows[2].row.y + rows[2].row.h, rows[2].y + rows[2].h, 0.001, 'letzte Linie endet wie der Block');
  for (const f of rows) assert.ok(f.row.x === f.x && f.row.w === f.w, 'so breit wie der Block');
  // Lücke im Text: nur die Lücke, mit Platz darüber
  const gap = tap(85, 137);
  assert.equal(fieldAt(page, 85 * MM, 137 * MM).row, undefined, 'eine Linie: kein eigenes Feld je Linie');
  assert.deepEqual(gap.rules, [140]);
  near(gap.x, 72, 0.8, 'Lücke');
  assert.ok(gap.w < 37 && gap.h >= 5, 'schmal wie die Lücke, Platz zum Schreiben');
  // Tabellenzelle: genau die Zelle, ohne ihre Ränder (Text steht dann mittig darin)
  const cell = tap(120, 176);
  assert.deepEqual(cell.rules, []);
  assert.ok(cell.x > 80 && cell.x < 82 && cell.x + cell.w < 190 && cell.x + cell.w > 187, `Zelle waagerecht: ${cell.x}–${cell.x + cell.w}`);
  assert.ok(cell.y > 170 && cell.y + cell.h < 180, `Zelle senkrecht: ${cell.y}–${cell.y + cell.h}`);
  assert.equal(fieldAt(page, 120 * MM, 176 * MM).cell, true, 'als Zelle erkennbar');
  assert.equal(fieldAt(page, 60 * MM, 77 * MM).cell, undefined, 'Linien sind keine Zelle');
  assert.equal(cellAt(page, 60 * MM, 85 * MM), null, 'Antwortlinien sind keine Tabelle');
  // Nichts in der Nähe: Feld für eine Zeile, etwa 40 mm breit (R48)
  const free = tap(100, 300);
  assert.equal(free.snapped, false);
  near(free.h, 10, 0.01, 'freies Feld');
  near(free.w, 40, 0.01, 'nicht mehr 70 mm über die Nachbaroptionen');
});

// Blatt mit Ankreuzkästchen (R48), 150 dpi: „☐ ja ☐ nein“ in 3, 4, 6 und 8 mm, dazu, was keines
// ist: ausgemaltes Quadrat, Kreis, zu großes Quadrat (10 mm), Kästchenpapier, ein Kästchen an einer
// Linie, ein offenes Kästchen (eine Seite fehlt), ein Rechteck 4 × 8 mm.
function boxesRaster() {
  const scale = 150 / 72;
  const W = Math.round(595.28 * scale);
  const H = Math.round(841.89 * scale);
  const gray = new Uint8Array(W * H).fill(250);
  const px = (mm) => Math.round(mm * MM * scale);
  const rect = (x0, y0, w, h, v = 20) => {
    for (let y = px(y0); y < Math.max(px(y0) + 1, px(y0 + h)); y++) for (let x = px(x0); x < Math.max(px(x0) + 1, px(x0 + w)); x++) gray[y * W + x] = v;
  };
  const frame = (x, y, w, h, t = 0.3, sides = 'tblr') => {
    if (sides.includes('t')) rect(x, y, w, t);
    if (sides.includes('b')) rect(x, y + h - t, w, t);
    if (sides.includes('l')) rect(x, y, t, h);
    if (sides.includes('r')) rect(x + w - t, y, t, h);
  };
  const want = [[20, 30, 3], [40, 30, 3], [20, 50, 4], [40, 50, 4], [20, 70, 6], [40, 70, 6], [20, 90, 8], [45, 90, 8]];
  for (const [x, y, s] of want) frame(x, y, s, s);
  rect(100, 30, 5, 5); // ausgemalt
  for (let a = 0; a < 720; a++) { // Kreis, 5 mm
    const r = 2.5;
    rect(102.5 + r * Math.cos(a / 114.6) - 0.15, 52.5 + r * Math.sin(a / 114.6) - 0.15, 0.3, 0.3);
  }
  frame(100, 70, 10, 10); // zu groß
  for (let i = 0; i <= 6; i++) { rect(100 + 5 * i, 100, 0.25, 30); rect(100, 100 + 5 * i, 30, 0.25); } // Kästchenpapier
  frame(20, 130, 5, 5); rect(25, 134.7, 60, 0.3); // Kästchen an einer Linie
  frame(20, 150, 5, 5, 0.3, 'tbl'); // offen
  frame(40, 150, 4, 8); // Rechteck
  return { gray, W, H, scale, want };
}

test('Ankreuzkästchen (R48): kleine geschlossene Quadrate werden gefunden, anderes nicht', () => {
  const { gray, W, H, scale, want } = boxesRaster();
  const { boxes } = detectLines(gray, W, H, scale);
  const mm = (v) => Math.round((v / MM) * 10) / 10;
  assert.equal(boxes.length, want.length, `gefunden: ${JSON.stringify(boxes.map((b) => [mm(b.x), mm(b.y), mm(b.w)]))}`);
  want.forEach(([x, y, s], i) => {
    near(boxes[i].x / MM, x, 0.5, `Kästchen ${i + 1} links`);
    near(boxes[i].y / MM, y, 0.5, `Kästchen ${i + 1} oben`);
    near(boxes[i].w / MM, s, 0.5, `Kästchen ${i + 1} breit`);
  });
  // Das Übungsblatt mit Linien, Text und Tabelle hat keine
  const sheet = worksheetRaster();
  assert.deepEqual(detectLines(sheet.gray, sheet.W, sheet.H, sheet.scale).boxes, []);

  // Ein Tipp trifft das nächste Kästchen, auch knapp daneben; weiter weg keins
  const page = { width: 595.28, height: 841.89, boxes };
  assert.equal(boxAt(page, 21.5 * MM, 31.5 * MM), boxes[0], 'mitten hinein');
  assert.equal(boxAt(page, 25 * MM, 31.5 * MM), boxes[0], 'auf „ja“ daneben');
  assert.equal(boxAt(page, 41 * MM, 31.5 * MM), boxes[1], 'das nächste Kästchen');
  assert.equal(boxAt(page, 30.5 * MM, 31.5 * MM), null, 'mitten zwischen zwei Kästchen: keins');
  assert.equal(boxAt(page, 21.5 * MM, 40 * MM), null, 'weit darunter');
  assert.equal(boxAt({ width: 595.28, height: 841.89 }, 21.5 * MM, 31.5 * MM), null, 'Blatt von früher ohne Kästchen');
});

test('Ankreuzkästchen (R48): ein Kreuz in Kästchengröße, als Striche im Satz', () => {
  const f = { id: 'k1', page: 0, x: 20 * MM, y: 30 * MM, w: 4 * MM, h: 4 * MM, text: '', check: true };
  const cross = crossStrokes(f, { penWidthMm: 0.5, seed: 2 });
  assert.equal(cross.length, 2, 'zwei Striche');
  const pts = cross.flatMap((st) => st.points);
  const xs = pts.map(([x]) => x);
  const ys = pts.map(([, y]) => y);
  assert.ok(Math.min(...xs) >= f.x - 0.5 * MM && Math.max(...xs) <= f.x + f.w + 0.5 * MM, 'waagerecht im Kästchen');
  assert.ok(Math.min(...ys) >= f.y - 0.5 * MM && Math.max(...ys) <= f.y + f.h + 0.5 * MM, 'senkrecht im Kästchen');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.6 * f.w, 'füllt das Kästchen');
  assert.ok(cross.every((st) => Math.abs(st.width - 0.5 * MM) < 1e-9), 'Stiftbreite aus den Einstellungen');
  assert.deepEqual(crossStrokes(f, { penWidthMm: 0.5, seed: 2 }), cross, 'immer gleich');
  assert.notDeepEqual(crossStrokes({ ...f, id: 'k2' }, { penWidthMm: 0.5, seed: 2 }), cross, 'jedes Kreuz etwas anders');

  // Im Satz: das Kreuz auf seiner Seite, ohne Text, ohne Ergebnis wie ein Feld
  const pages = [{ width: 595.28, height: 841.89, rules: [] }, { width: 595.28, height: 841.89, rules: [] }];
  const res = layoutSheet(pages, [{ ...f, page: 1 }, { id: 'a', page: 0, x: 20 * MM, y: 60 * MM, w: 80 * MM, h: 10 * MM, text: 'ja' }], OWN, { seed: 2, penWidthMm: 0.5 });
  assert.deepEqual(res.pages[1].strokes, cross);
  assert.deepEqual([...res.fields.keys()], ['a']);
  const pdf = latin1(pagesToPdf(res.pages, { paper: 'blank', layout: res }));
  assert.equal((pdf.match(/ l S/g) ?? []).length >= 2, true, 'Kreuz im PDF');
  const [, gn] = pagesToGoodNotes(res.pages, { paper: 'blank', layout: res });
  const entries = readStoredZip(gn);
  assert.equal(decodeRecords(entries.get([...entries.keys()].find((n) => n.startsWith('notes/')))).length, 4, 'zwei radierbare Striche in GoodNotes');
});

test('Feld ohne Linie (R48): etwa 40 mm breit und nicht über anderen Feldern', () => {
  const page = { width: 595.28, height: 841.89, rules: [], columns: [] };
  const mm = (f) => f && [f.x, f.y, f.w, f.h].map((v) => Math.round((v / MM) * 10) / 10);
  const free = fieldAt(page, 100 * MM, 100 * MM);
  assert.deepEqual(mm(free), [98, 95, 40, 10]);
  assert.equal(free.snapped, false);
  // Rechts daneben liegt ein Feld: endet davor
  const right = { x: 120 * MM, y: 90 * MM, w: 50 * MM, h: 20 * MM };
  assert.deepEqual(mm(fieldAt(page, 100 * MM, 100 * MM, [right])), [98, 95, 21.5, 10]);
  // Links: beginnt danach
  const left = { x: 60 * MM, y: 96 * MM, w: 40 * MM, h: 8 * MM };
  assert.deepEqual(mm(fieldAt(page, 101 * MM, 100 * MM, [left])), [100.5, 95, 38.5, 10]);
  // Darunter: niedriger
  const below = { x: 90 * MM, y: 102 * MM, w: 60 * MM, h: 10 * MM };
  assert.deepEqual(mm(fieldAt(page, 100 * MM, 99 * MM, [below])), [98, 94, 40, 7.5]);
  // Darüber und darunter so eng, dass kein Feld mehr passt
  const above = { x: 90 * MM, y: 90 * MM, w: 60 * MM, h: 8 * MM };
  assert.equal(fieldAt(page, 100 * MM, 100 * MM, [above, below]), null);
  // Am Rand der Seite bleibt es auf dem Blatt
  const edge = fieldAt(page, 205 * MM, 100 * MM);
  assert.ok(edge.x + edge.w <= page.width - 2 * MM + 1e-9 && edge.w > 39 * MM);
  // Erkannte Ankreuzkästchen sind auch im Weg: Ein Tipp ans Ende der Beschriftung „Licht“ reicht
  // nicht über das Kästchen „Wasser“ 18 mm weiter rechts
  const boxes = [25, 60, 95].map((x) => ({ x: x * MM, y: 100 * MM, w: 4 * MM, h: 4 * MM }));
  const options = { ...page, boxes };
  assert.deepEqual(mm(fieldAt(options, 42 * MM, 102 * MM)), [40, 97, 19.5, 10]);
  assert.deepEqual(mm(freeField(options, 42 * MM, 102 * MM)), [40, 97, 19.5, 10]);
  // Darunter bleibt es unter der Reihe mit den Kästchen
  assert.deepEqual(mm(fieldAt(options, 70 * MM, 106 * MM)), [68, 104.5, 40, 6.5]);
});

test('Ankreuzkästchen (R48): Trefferfläche wächst mit size, das nächste Kästchen gewinnt', () => {
  const page = { width: 595.28, height: 841.89, boxes: [25, 45].map((x) => ({ x: x * MM, y: 100 * MM, w: 4 * MM, h: 4 * MM })) };
  const [ja, nein] = page.boxes;
  // 4 mm links neben „ja“: mit 11 mm daneben, mit 22 mm (44 px auf dem iPad hochkant) ein Treffer
  assert.equal(boxAt(page, 21 * MM, 102 * MM), null);
  assert.equal(boxAt(page, 21 * MM, 102 * MM, 22 * MM), ja);
  // 7,5 mm darunter: erst ab 22 mm
  assert.equal(boxAt(page, 27 * MM, 109.5 * MM, 11 * MM), null);
  assert.equal(boxAt(page, 27 * MM, 109.5 * MM, 22 * MM), ja);
  // Zwischen beiden entscheidet die Mitte, auch wenn sich die Flächen überlappen
  assert.equal(boxAt(page, 36 * MM, 102 * MM, 26 * MM), ja);
  assert.equal(boxAt(page, 38 * MM, 102 * MM, 26 * MM), nein);
  // Weiter weg als die halbe Fläche: nichts
  assert.equal(boxAt(page, 60 * MM, 102 * MM, 22 * MM), null);
});

test('Arbeitsblatt: gedruckter Text im Rechteck wird gezählt, leerer Platz nicht', () => {
  const { gray, W, H, scale } = worksheetRaster();
  const ink = { gray, width: W, height: H, scale };
  const box = (x, y, w, h) => ({ x: x * MM, y: y * MM, w: w * MM, h: h * MM });
  assert.ok(inkIn(ink, box(20, 55, 170, 6)) > 200, 'Textzeile bei 60 mm');
  assert.equal(inkIn(ink, box(20, 82, 170, 6)), 0, 'zwischen den Antwortlinien ist nichts');
  assert.equal(inkIn(ink, box(20, 220, 170, 40)), 0, 'unten ist die Seite leer');
  assert.equal(inkIn(ink, box(-10, -10, 5, 5)), 0, 'außerhalb der Seite');
  // Graustufen in kleinerer Auflösung: gleiche Rechtecke in Punkten
  const half = { width: Math.floor(W / 2), height: Math.floor(H / 2), scale: scale / 2 };
  half.gray = new Uint8Array(half.width * half.height);
  for (let y = 0; y < half.height; y++) for (let x = 0; x < half.width; x++) half.gray[y * half.width + x] = gray[2 * y * W + 2 * x];
  assert.ok(inkIn(half, box(20, 55, 170, 6)) > 50, 'Textzeile auch halb so fein');
});

// ---------- Arbeitsblatt: Text in Felder setzen ----------

test('Feld mit Linien: Text steht auf den Linien, zu viel Text wird kleiner und meldet Überlauf', async () => {
  const table = await print();
  const rules = [80, 89, 98].map((y) => ({ y: y * MM, x0: 20 * MM, x1: 190 * MM }));
  const box = { x: 20 * MM, y: 72 * MM, w: 170 * MM, h: 27 * MM, rules };
  const o = { letterSpacing: 0.18 + presetById('print').spacing, minGap: -0.06 };
  const bottoms = (strokes) => strokes.map((s) => Math.max(...s.points.map(([, y]) => y)) / MM);

  const short = layoutBox('Zellwand und Kern', table, box, o); // ohne Unterlängen
  assert.equal(short.lines, 1);
  assert.equal(short.overflow, false);
  assert.equal(short.xHeightMm, 3.2, 'volle Größe');
  const low = bottoms(short.strokes).filter((b) => b > 78);
  assert.ok(low.every((b) => b < 80.6), 'auf der ersten Linie, nicht darunter');

  const long = layoutBox('Eine Zelle ist die kleinste Einheit des Lebens. '.repeat(3), table, box, o);
  assert.equal(long.lines, 3);
  assert.equal(long.overflow, false);
  const xs = long.strokes.flatMap((s) => s.points.map(([x]) => x / MM));
  assert.ok(Math.min(...xs) >= 20 && Math.max(...xs) <= 190, 'bleibt zwischen Anfang und Ende der Linien');

  const tooMuch = layoutBox('Viel zu viel Text für drei Linien. '.repeat(12), table, box, o);
  assert.equal(tooMuch.overflow, true);
  assert.equal(tooMuch.xHeightMm, 1.5, 'bis zur kleinsten Schrift verkleinert');
});

test('Feld ohne Linien: Tabellenzelle mittig, großes Feld von oben, Schrift passt sich an', async () => {
  const table = await print();
  const cell = { x: 81 * MM, y: 171 * MM, w: 107 * MM, h: 7.3 * MM };
  const r = layoutBox('steuert die Zelle', table, cell, {});
  assert.equal(r.overflow, false);
  assert.ok(r.xHeightMm < 3.2 && r.xHeightMm > 1.9, `kleiner für eine 7,3-mm-Zelle: ${r.xHeightMm}`);
  const ys = r.strokes.flatMap((s) => s.points.map(([, y]) => y / MM));
  assert.ok(Math.min(...ys) >= 171 && Math.max(...ys) <= 178.3, 'ganz in der Zelle');
  near((Math.min(...ys) + Math.max(...ys)) / 2, 171 + 7.3 / 2, 1.2, 'etwa mittig');

  const big = layoutBox('Oben', table, { x: 20 * MM, y: 200 * MM, w: 120 * MM, h: 60 * MM }, {});
  const top = Math.min(...big.strokes.flatMap((s) => s.points.map(([, y]) => y / MM)));
  assert.ok(top < 205, `großes Feld: Text beginnt oben (${top})`);
});

test('Ganzes Arbeitsblatt: Felder auf ihren Seiten, Bild darunter, fehlende Zeichen gesammelt', () => {
  const jpeg = encodeJpeg({ width: 16, height: 22, rgb: new Float32Array(16 * 22 * 3).fill(1) });
  const pages = [
    { width: 595.28, height: 841.89, jpeg, rules: [{ y: 80 * MM, t: 0.3 * MM, x0: 20 * MM, x1: 190 * MM, free: 10 * MM }] },
    { width: 841.89, height: 595.28, jpeg, rules: [] },
  ];
  const fields = [
    { id: 'a', page: 0, x: 20 * MM, y: 72 * MM, w: 170 * MM, h: 9 * MM, text: 'Hallo' },
    { id: 'b', page: 1, x: 20 * MM, y: 20 * MM, w: 60 * MM, h: 10 * MM, text: 'Welt ✓' },
    { id: 'c', page: 1, x: 20 * MM, y: 40 * MM, w: 60 * MM, h: 10 * MM, text: '   ' },
  ];
  const res = layoutSheet(pages, fields, OWN, { seed: 3 });
  assert.equal(res.pages.length, 2);
  assert.equal(res.pages[1].width, 841.89, 'Querformat bleibt');
  assert.ok(res.pages[0].strokes.length && res.pages[1].strokes.length);
  assert.equal(res.pages[0].image.jpeg, jpeg);
  assert.deepEqual(res.missing, ['✓']);
  assert.deepEqual([...res.fields.keys()], ['a', 'b'], 'leere Felder werden übersprungen');
  // Gleiches Feld, gleiche Handschrift; anderer Startwert, andere
  const again = layoutSheet(pages, fields, OWN, { seed: 3 });
  assert.deepEqual(again.pages[0].strokes, res.pages[0].strokes);

  // PDF: Blatt als Bild unter der Handschrift, Seiten in ihrer Größe
  const pdf = latin1(pagesToPdf(res.pages, { paper: 'blank', ink: INKS.blau.rgb, layout: res }));
  assert.equal((pdf.match(/\/Subtype \/Image/g) ?? []).length, 1, 'gleiches Bild nur einmal eingebettet');
  assert.match(pdf, /\/Filter \/DCTDecode/);
  assert.match(pdf, /\/XObject << \/Im1 \d+ 0 R >>/);
  assert.match(pdf, /MediaBox \[0 0 841.89 595.28\]/);
  assert.deepEqual(jpegInfo(jpeg), { width: 16, height: 22, components: 3 });

  // GoodNotes: eine Datei je Seite, Hintergrund-PDF mit dem Blatt, Striche wie sonst
  const files = pagesToGoodNotes(res.pages, { paper: 'blank', ink: INKS.blau.rgb, layout: res });
  assert.equal(files.length, 2);
  const entries = readStoredZip(files[1]);
  const bg = entries.get([...entries.keys()].find((n) => n.startsWith('attachments/')));
  assert.match(latin1(bg), /\/DCTDecode/);
  assert.match(latin1(bg), /MediaBox \[0 0 841.89 595.28\]/);
  const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
  assert.equal(decodeRecords(entries.get(notes)).length, res.pages[1].strokes.length * 2);
});

test('Langes Blatt (R38): beim Tippen nur die Seite des Felds neu setzen', () => {
  const pages = Array.from({ length: 6 }, () => ({ width: 595.28, height: 841.89, rules: [] }));
  const fields = pages.flatMap((_, p) => [0, 1].map((q) => ({ id: `f${p}${q}`, page: p, x: 20 * MM, y: (30 + q * 40) * MM, w: 150 * MM, h: 12 * MM, text: `Antwort ${p}${q}` })));
  const cache = {};
  const first = layoutSheet(pages, fields, OWN, { seed: 3 }, cache);
  // Ohne Cache dasselbe Ergebnis
  const plain = layoutSheet(pages, fields, OWN, { seed: 3 });
  assert.deepEqual(first.pages.map((p) => p.strokes), plain.pages.map((p) => p.strokes));
  assert.deepEqual([...first.fields.keys()], [...plain.fields.keys()]);

  // Ein Feld auf Seite 3 bekommt Text dazu: nur Seite 3 ist neu, die anderen dieselben Objekte
  fields.find((f) => f.id === 'f20').text += ' und mehr';
  const typed = layoutSheet(pages, fields, OWN, { seed: 3 }, cache);
  typed.pages.forEach((page, p) => {
    if (p === 2) assert.notEqual(page, first.pages[p], 'Seite 3 neu gesetzt');
    else assert.equal(page, first.pages[p], `Seite ${p + 1} unverändert`);
  });
  assert.ok(typed.pages[2].strokes.length > first.pages[2].strokes.length);
  assert.deepEqual(typed.pages[2].strokes, layoutSheet(pages, fields, OWN, { seed: 3 }).pages[2].strokes);
  assert.equal(typed.fields.size, 12, 'Ergebnisse aller Felder, auch aus dem Cache');

  // Verschieben zählt wie Tippen; ein gelöschtes Feld leert seine Seite
  fields.find((f) => f.id === 'f40').x += 5;
  const moved = layoutSheet(pages, fields, OWN, { seed: 3 }, cache);
  assert.notEqual(moved.pages[4], typed.pages[4]);
  assert.equal(moved.pages[0], typed.pages[0]);
  const fewer = layoutSheet(pages, fields.filter((f) => f.page !== 5), OWN, { seed: 3 }, cache);
  assert.equal(fewer.pages[5].strokes.length, 0);
  assert.ok(!fewer.fields.has('f50'));

  // Andere Einstellungen, andere Handschrift oder ein anderes Blatt: alles neu
  const other = layoutSheet(pages, fields, OWN, { seed: 4 }, cache);
  assert.ok(other.pages.every((page, p) => page !== fewer.pages[p]), 'andere Mischung: alle Seiten neu');
  const otherSheet = pages.map((p) => ({ ...p }));
  const fresh = layoutSheet(otherSheet, fields, OWN, { seed: 4 }, cache);
  assert.ok(fresh.pages.every((page, p) => page !== other.pages[p]), 'anderes Blatt: alle Seiten neu');
});

test('Felder: Lesereihenfolge und Antworten auf einmal verteilen', () => {
  const f = (id, page, y, x = 20) => ({ id, page, x: x * MM, y: y * MM, w: 50 * MM, h: 10 * MM });
  const order = orderFields([f('c', 1, 10), f('b', 0, 100), f('a2', 0, 20, 120), f('a1', 0, 21)]).map((x) => x.id);
  assert.deepEqual(order, ['a1', 'a2', 'b', 'c'], 'Seite, dann oben nach unten, auf einer Höhe von links');

  assert.deepEqual(splitAnswers('Hier die Antworten:\n1. Zelle\n2. Wand\n3) Kern', 3), ['Zelle', 'Wand', 'Kern']);
  assert.deepEqual(splitAnswers('2. zweite\n1. erste', 3), ['erste', 'zweite'], 'Nummern bestimmen das Feld');
  assert.deepEqual(splitAnswers('a) Erstens\nb) Zweitens\nmit zwei Zeilen', 2), ['Erstens', 'Zweitens\nmit zwei Zeilen']);
  assert.deepEqual(splitAnswers('- eins\n- zwei', 5), ['eins', 'zwei'], 'Spiegelstriche der Reihe nach');
  assert.deepEqual(splitAnswers('Absatz eins\nnoch eins\n\nAbsatz zwei', 2), ['Absatz eins\nnoch eins', 'Absatz zwei']);
  assert.deepEqual(splitAnswers('Zeile eins\nZeile zwei\nZeile drei', 2), ['Zeile eins', 'Zeile zwei']);
  assert.deepEqual(splitAnswers('1. a\n2. b', 1), ['1. a\n2. b'], 'ein Feld bekommt alles');
  const sparse = splitAnswers('1. a\n7. g', 3);
  assert.equal(sparse[0], 'a');
  assert.equal(sparse.length, 1, 'Nummer ohne Feld fällt weg');
  assert.deepEqual(splitAnswers('   ', 3), []);
});

test('Antworten aufteilen: Markdown, Unterpunkte, doppelte Nummern, Aufgabe/Frage', () => {
  assert.deepEqual(splitAnswers('**1.** Zelle\n**2.** Wand', 2), ['Zelle', 'Wand'], 'fette Nummern aus dem Chatbot');
  assert.deepEqual(splitAnswers('## Antworten\n1. Zelle\n2. Wand', 2), ['Zelle', 'Wand'], 'Überschrift fällt weg');
  assert.deepEqual(splitAnswers('1. Die __Zelle__ hat einen [Kern](https://x.de)\n2. Lücke: ____', 2), ['Die Zelle hat einen Kern', 'Lücke: ____'], 'Markdown wie im Textfeld, Lücken bleiben');
  assert.deepEqual(
    splitAnswers('1. Zelle\n   - Kern\n   - Wand\n2. Blatt', 2),
    ['Zelle\n   – Kern\n   – Wand', 'Blatt'],
    'eingerückte Unterpunkte bleiben bei ihrer Nummer, mit Gedankenstrich wie im Textfeld',
  );
  assert.deepEqual(splitAnswers('Aufgabe 1: rot\nAufgabe 2: blau', 2), ['rot', 'blau']);
  assert.deepEqual(splitAnswers('Frage 1\nrot\nFrage 2\nblau', 2), ['rot', 'blau']);
  assert.deepEqual(splitAnswers('(a) rot\n(b) blau', 2), ['rot', 'blau']);
  assert.deepEqual(splitAnswers('1. rot\n2. blau\n1. Teil zwei', 2), ['rot', 'blau\n1. Teil zwei'], 'zweite 1 gehört zur Antwort davor');
  assert.deepEqual(splitAnswers('1. Es wiegt\n1.5 kg', 1), ['1. Es wiegt\n1.5 kg']);
  assert.deepEqual(splitAnswers('1. Es wiegt\n2. Es hat\n-5 Grad', 2), ['Es wiegt', 'Es hat\n-5 Grad'], 'Zahlen mit Punkt oder Minus sind keine Marken');
});

// R15: Antworten ohne Feld zählen, und was „Verteilen“ mit Feldern macht, die schon Text haben
test('Antworten einfügen: ohne Feld, nur leere Felder, überschrieben', () => {
  assert.deepEqual(placeAnswers('1. a\n7. g\n9. i', 3), { answers: ['a'], unplaced: 2 }, 'Nummern über der Zahl der Felder');
  assert.deepEqual(placeAnswers('- eins\n- zwei\n- drei', 2), { answers: ['eins', 'zwei'], unplaced: 1 }, 'mehr Striche als Felder');
  assert.deepEqual(placeAnswers('eins\n\nzwei\n\ndrei\n\nvier', 2), { answers: ['eins', 'zwei'], unplaced: 2 }, 'mehr Absätze als Felder');
  assert.deepEqual(placeAnswers('1. a\n2. b', 2), { answers: ['a', 'b'], unplaced: 0 });
  assert.deepEqual(placeAnswers('1. a\n2. b', 1), { answers: ['1. a\n2. b'], unplaced: 0 }, 'ein Feld bekommt alles');
  assert.deepEqual(placeAnswers('a', 0), { answers: [], unplaced: 1 }, 'kein Feld');
  assert.deepEqual(placeAnswers('  ', 3), { answers: [], unplaced: 0 });

  const answers = ['neu 1', undefined, 'neu 3', 'neu 4'];
  const texts = ['eigene Antwort', '', '  ', 'neu 4'];
  assert.deepEqual(fillPlan(answers, texts), { texts: ['neu 1', , 'neu 3', 'neu 4'], filled: 3, kept: 0, replaced: 1 },
    'überschreibt, zählt aber nur Text, der sich ändert');
  assert.deepEqual(fillPlan(answers, texts, { onlyEmpty: true }), { texts: [, , 'neu 3'], filled: 1, kept: 2, replaced: 0 },
    'nur leere Felder: Felder mit Text (auch nur Leerzeichen zählen als leer) behalten ihn');
  assert.deepEqual(fillPlan(['x', 'y', 'z'], ['', ''], {}).filled, 2, 'Antworten ohne Feld füllen nichts');
});

test('Felder: nebeneinander nach der Oberkante, nicht nach der Mitte', () => {
  const left = { id: 'links', page: 0, x: 20 * MM, y: 50 * MM, w: 80 * MM, h: 40 * MM };
  const right = { id: 'rechts', page: 0, x: 110 * MM, y: 50 * MM, w: 80 * MM, h: 8 * MM };
  assert.deepEqual(orderFields([right, left]).map((f) => f.id), ['links', 'rechts']);
});

test('Arbeitsblatt: sehr helle Linien (Grau 15 %) werden im zweiten Durchlauf gefunden', async () => {
  const { findLines } = await import('../src/worksheet.js');
  const scale = 150 / 72;
  const W = Math.round(595.28 * scale);
  const H = Math.round(841.89 * scale);
  const gray = new Uint8Array(W * H).fill(255);
  const px = (mm) => Math.round(mm * MM * scale);
  for (const y of [80, 89, 98, 107]) for (let x = px(20); x < px(190); x++) for (let t = 0; t < 2; t++) gray[(px(y) + t) * W + x] = 217;
  assert.equal(detectLines(gray, W, H, scale).rules.length, 0, 'erster Durchlauf sieht sie nicht');
  const { rules } = findLines(gray, W, H, scale);
  assert.equal(rules.length, 4);
  // ein normales Blatt bleibt beim ersten Durchlauf
  const { gray: g2, W: w2, H: h2, scale: s2 } = worksheetRaster();
  assert.deepEqual(findLines(g2, w2, h2, s2), detectLines(g2, w2, h2, s2));
});

test('Arbeitsblatt: zwei Spalten und zwei Lücken in einem Satz bleiben getrennt, Strichlinien ganz', () => {
  const scale = 150 / 72;
  const W = Math.round(595.28 * scale);
  const H = Math.round(841.89 * scale);
  const gray = new Uint8Array(W * H).fill(250);
  const px = (mm) => mm * MM * scale;
  const rect = (x0, y0, w, h, v = 20) => {
    for (let y = Math.round(px(y0)); y < Math.max(Math.round(px(y0)) + 1, Math.round(px(y0 + h))); y++) {
      for (let x = Math.round(px(x0)); x < Math.round(px(x0 + w)); x++) gray[y * W + x] = v;
    }
  };
  // Zwei Spalten, durchgezogen mit 5 mm Abstand und gepunktet mit 8 mm
  for (const y of [50, 59, 68]) { rect(20, y, 82.5, 0.3); rect(107.5, y, 82.5, 0.3); }
  for (const y of [80, 90]) for (const [a, b] of [[20, 100], [108, 190]]) for (let x = a; x < b; x += 1.2) rect(x, y, 0.4, 0.4);
  // „3 + ____ = ____“ und „____ und ____“
  rect(30, 110, 30, 0.3); rect(61, 107, 2, 0.25); rect(61, 108, 2, 0.25); rect(64, 110, 30, 0.3);
  rect(20, 125, 40, 0.3); for (let i = 0; i < 3; i++) rect(61 + i * 1.3, 123, 0.9, 2); rect(65.5, 125, 40, 0.3);
  // Gegenproben: Strichlinien (Lücken übereinander) und eine Linie mit blasser Stelle
  for (const y of [140, 150]) for (let x = 20; x < 186; x += 14) rect(x, y, 10, 0.3);
  rect(20, 165, 80, 0.3); rect(103, 165, 87, 0.3);

  const page = { width: 595.28, height: 841.89, ...detectLines(gray, W, H, scale) };
  const mm = (v) => v / MM;
  const at = (y) => page.rules.filter((r) => Math.abs(mm(r.y) - y) < 0.6);
  for (const y of [50, 59, 68, 80, 90, 110, 125]) assert.equal(at(y).length, 2, `bei ${y} mm zwei Linien`);
  near(mm(at(50)[0].x1), 102.5, 0.8, 'linke Spalte endet am Abstand');
  near(mm(at(110)[1].x0), 64, 0.8, 'zweite Lücke beginnt nach dem =');
  const tap = (x, y) => { const f = fieldAt(page, x * MM, y * MM); return [mm(f.x), mm(f.x + f.w)]; };
  const right = tap(150, 46);
  near(right[0], 107.5, 0.8, 'Tipp rechte Spalte: Feld beginnt rechts');
  near(tap(150, 77)[0], 108, 1.5, 'Tipp rechte Punktspalte');
  near(tap(80, 107)[0], 64, 0.8, 'Tipp zweite Lücke: nur die Lücke');
  for (const y of [140, 150]) {
    assert.equal(at(y).length, 1, `Strichlinie ${y} mm ganz`);
    near(mm(at(y)[0].x0), 20, 0.6, 'Strichlinie beginnt');
  }
  assert.equal(at(165).length, 1, 'blasse Stelle ohne etwas darüber: eine Linie');
  near(mm(at(165)[0].x1), 190, 0.6, 'Linie endet');
});

// ---------- Handyfotos: Blatt auf dem Tisch (R02) ----------

// Wie straighten() in sheet.js: um -angle drehen, auf das gedrehte Viereck zuschneiden, außerhalb weiß
function straightenCut({ gray, W, H }, angle, quad) {
  const rad = (-angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const cx = W / 2;
  const cy = H / 2;
  const turned = quad.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
  const x0 = Math.floor(Math.min(...turned.map((p) => p[0])));
  const y0 = Math.floor(Math.min(...turned.map((p) => p[1])));
  const w = Math.ceil(Math.max(...turned.map((p) => p[0]))) - x0;
  const h = Math.ceil(Math.max(...turned.map((p) => p[1]))) - y0;
  const rows = quadSpans(quad, W, H);
  const out = new Uint8Array(w * h).fill(255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const X = x + x0 + 0.5 - cx;
      const Y = y + y0 + 0.5 - cy;
      const sx = Math.floor(cx + X * c + Y * s);
      const sy = Math.floor(cy - X * s + Y * c);
      if (sy >= 0 && sy < H && sx >= rows.from[sy] && sx < rows.to[sy]) out[y * w + x] = gray[sy * W + sx];
    }
  }
  return { gray: out, W: w, H: h };
}

const PHOTO_SHEET = photoSheet();
const cornerError = (found, f, corners) => Math.max(...found.map(([x, y], i) => Math.hypot(x * f - corners[i][0], y * f - corners[i][1])));

test('Handyfoto mit Tischrand: Blatt gefunden, Schräglage nur darin geschätzt', () => {
  const cases = {
    'dunkler Tisch': {},
    'heller Holztisch': { table: 150 },
    'fast so hell wie das Blatt': { table: 180, light: [1, 0.95] },
    'Licht von links oben': { light: [1.05, 0.55] },
    'weicher Schatten übers Blatt': { shadow: [0.7, 0.7, 650, 0.6, 40] },
    'von schräg oben (oben schmaler)': { keystone: 0.12, angle: 2 },
    'anders herum gedreht': { angle: -2.5 },
  };
  for (const [name, o] of Object.entries(cases)) {
    const photo = deskPhoto(PHOTO_SHEET, o);
    const small = shrink(photo);
    const quad = findSheet(small.gray, small.w, small.h);
    assert.ok(quad, `${name}: Blatt gefunden`);
    assert.ok(cornerError(quad, small.f, photo.corners) < 4 * small.f, `${name}: Ecken ${JSON.stringify(quad)} statt ${JSON.stringify(photo.corners)}`);
    const angle = estimateSkew(photo.gray, photo.W, photo.H, { quad: quad.map(([x, y]) => [x * small.f, y * small.f]) });
    near(angle, o.angle ?? 3.2, 0.15, `${name}: Schräglage im Blatt`);
  }
});

test('Handyfoto: kein Tisch, weißer Tisch, Balken oder harter Schatten: nichts wird abgeschnitten', () => {
  const plain = shrink(PHOTO_SHEET);
  assert.equal(findSheet(plain.gray, plain.w, plain.h), null, 'Scan ohne Tisch');
  for (const [name, o] of Object.entries({
    'weißer Tisch': { table: 238, light: [1, 1] },
    'Blatt füllt das Foto': { frac: 1.25, angle: 0 },
    'harter Schatten teilt das Blatt': { shadow: [1, 0, 450, 0.6, 1] },
  })) {
    const small = shrink(deskPhoto(PHOTO_SHEET, o));
    assert.equal(findSheet(small.gray, small.w, small.h), null, name);
  }
  // Scan mit schwarzem Balken über die ganze Breite: Der Balken ist kein Tischrand, ob mit Rand
  // darüber oder ganz oben mit weißer Überschrift darin
  for (const [top, title] of [[40, false], [0, true]]) {
    const bar = { ...PHOTO_SHEET, gray: PHOTO_SHEET.gray.slice() };
    for (let y = top; y < top + 120; y++) bar.gray.fill(30, y * bar.W, (y + 1) * bar.W);
    if (title) for (let y = 40; y < 80; y++) for (let x = 100; x < 700; x += 14) bar.gray.fill(250, y * bar.W + x, y * bar.W + x + 6);
    const small = shrink(bar);
    assert.equal(findSheet(small.gray, small.w, small.h), null, `Balken ${top ? 'mit Rand' : 'mit Überschrift'}`);
  }
  // Bildschirmfoto mit dunklem Rahmen: die Seite darin wird gefunden
  const frame = { W: 1400, H: 2000, gray: new Uint8Array(1400 * 2000).fill(35) };
  for (let y = 0; y < PHOTO_SHEET.H; y++) frame.gray.set(PHOTO_SHEET.gray.subarray(y * PHOTO_SHEET.W, (y + 1) * PHOTO_SHEET.W), (y + 120) * 1400 + 80);
  const f2 = shrink(frame);
  const quad = findSheet(f2.gray, f2.w, f2.h);
  assert.ok(quad && cornerError(quad, f2.f, [[80, 120], [80 + PHOTO_SHEET.W, 120], [80 + PHOTO_SHEET.W, 120 + PHOTO_SHEET.H], [80, 120 + PHOTO_SHEET.H]]) < 4 * f2.f, 'Seite im Rahmen');
  // Blatt rechts angeschnitten: Viereck bis zum Bildrand
  const cut = deskPhoto(PHOTO_SHEET, { shift: [250, 0] });
  const f3 = shrink(cut);
  const right = findSheet(f3.gray, f3.w, f3.h);
  assert.ok(right, 'angeschnittenes Blatt gefunden');
  assert.ok(right[1][0] >= f3.w - 1 && right[2][0] >= f3.w - 1, 'rechte Seite am Bildrand');
  near(right[0][0] * f3.f, cut.corners[0][0], 4 * f3.f, 'linke Ecke oben');
});

test('Handyfoto mit Tischrand: nach Drehen und Zuschneiden liegen alle Antwortlinien auf dem Blatt', () => {
  const photo = deskPhoto(PHOTO_SHEET, { W: 1500, H: 2000, light: [1, 0.92] });
  const lines = (img) => findLines(img.gray, img.W, img.H, img.H / 841.89, { photo: true }).rules.filter((r) => r.x1 - r.x0 > 120 * MM);
  // vorher: ganzes Bild, die Tischkanten richten die Schätzung aus, kaum eine Linie bleibt
  const before = { gray: photo.gray, W: photo.W, H: photo.H };
  const whole = [[0, 0], [photo.W, 0], [photo.W, photo.H], [0, photo.H]];
  const wrong = estimateSkew(photo.gray, photo.W, photo.H);
  assert.ok(Math.abs(wrong - 3.2) > 1, `ohne Blatt-Suche falsche Schräglage: ${wrong}`);
  const was = lines(straightenCut(before, wrong, whole)).length;
  assert.ok(was <= 6, `ohne Blatt-Suche kaum Linien: ${was}`);
  // jetzt
  const small = shrink(photo);
  const quad = findSheet(small.gray, small.w, small.h).map(([x, y]) => [x * small.f, y * small.f]);
  const page = straightenCut(before, estimateSkew(photo.gray, photo.W, photo.H, { quad }), quad);
  near(page.H / page.W, 841.89 / 595.28, 0.03, 'zugeschnitten auf das Blatt (A4 hochkant)');
  assert.equal(lines(page).length, 18, 'alle 18 Antwortlinien');
  // kein Tisch mehr am Rand: die äußersten Pixelreihen sind hell
  const edge = [];
  for (let x = 0; x < page.W; x++) edge.push(page.gray[x], page.gray[(page.H - 1) * page.W + x]);
  for (let y = 0; y < page.H; y++) edge.push(page.gray[y * page.W], page.gray[y * page.W + page.W - 1]);
  assert.ok(edge.filter((v) => v < 150).length < edge.length * 0.02, 'kein dunkler Tischrand');
});

// R27: Für Dateien, die kein PDF und kein Bild sind, sagt die App, aus welchem Programm sie kommen.
test('fileKind: Word, Pages und Co., RTF, HEIC und TIFF, sonst nichts', () => {
  assert.deepEqual(fileKind('Arbeitsblatt Englisch.docx'), { kind: 'office', app: 'Word' });
  assert.deepEqual(fileKind('alt.DOC'), { kind: 'office', app: 'Word' });
  assert.deepEqual(fileKind('Mathe.pages'), { kind: 'office', app: 'Pages' });
  assert.deepEqual(fileKind('Tabelle.xlsx'), { kind: 'office', app: 'Excel' });
  assert.deepEqual(fileKind('Folien.pptx'), { kind: 'office', app: 'PowerPoint' });
  assert.deepEqual(fileKind('blatt.odt'), { kind: 'office', app: 'LibreOffice' });
  assert.deepEqual(fileKind('Heft.goodnotes'), { kind: 'office', app: 'GoodNotes' });
  // RTF kommt oft aus TextEdit oder WordPad, ohne Word: kein Word-Hinweis
  assert.deepEqual(fileKind('Aufgabe.RTF'), { kind: 'rtf' });
  assert.deepEqual(fileKind('IMG_0001.HEIC', 'image/heic'), { kind: 'heic' });
  assert.deepEqual(fileKind('Foto', 'image/heif'), { kind: 'heic' }, 'nach dem Typ, auch ohne Endung');
  assert.deepEqual(fileKind('scan.tif'), { kind: 'tiff' });
  for (const name of ['blatt.pdf', 'foto.jpg', 'bild.PNG', 'ohne-endung', 'docx', '']) assert.equal(fileKind(name), null, name);
});
