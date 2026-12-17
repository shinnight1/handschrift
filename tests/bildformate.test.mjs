// Mehr Formate (R39): SVG in Millimetern mit einem <path> je Strich und den Papierlinien als
// eigener Gruppe, PNG mit 300 dpi (pHYs) und eine Obergrenze für Safaris Leinwand. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable } from '../src/profile.js';
import { layoutText } from '../src/layout.js';
import { pageToSvg, pagesToSvg, pngWithDpi, pngSize, paperLines, drawOrder, INKS } from '../src/render.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { DEFAULT_SETTINGS, layoutOptions } from '../src/compose.js';
import { layoutSheet } from '../src/worksheet.js';
import { crc32 } from '../src/goodnotes/zip.js';
import { MM } from '../src/pdf.js';

const fonts = await loadFonts();
const cursive = glyphTable(presetProfile('cursive', fonts), { snap: 0 });
const settings = { ...DEFAULT_SETTINGS, hand: 'cursive' };
const PT_MM = 25.4 / 72;

// Inhalt einer Gruppe <g id="…"> bis zu ihrem </g>
const group = (svg, id) => svg.match(new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`))?.[1] ?? null;
const tags = (str, name) => str.match(new RegExp(`<${name}\\b[^>]*/>`, 'g')) ?? [];

test('SVG: A4 in Millimetern, ein Pfad je Strich, die Linien in einer eigenen Gruppe', () => {
  const layout = layoutText('Liebe Oma, hier ist ein Brief.', cursive, layoutOptions({ ...settings, paper: 'lined' }, null));
  const page = layout.pages[0];
  const svg = pageToSvg(page, { paper: 'lined', ink: INKS.blau.rgb, layout, labels: { paper: 'Papier', ink: 'Handschrift' } });
  assert.match(svg, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /width="210mm" height="297mm" viewBox="0 0 210 297"/);
  // Kein weißes Rechteck: Ein Plotter würde es mitzeichnen
  assert.doesNotMatch(svg, /<rect/);

  const paper = group(svg, 'paper');
  assert.match(svg, /<g id="paper" fill="none" stroke="#b8cce6" stroke-width="0.18">\n<title>Papier<\/title>/);
  assert.doesNotMatch(svg, /inkscape/);
  assert.equal(tags(paper, 'path').length, paperLines(page, 'lined', layout).length);
  const [x1, y1] = paperLines(page, 'lined', layout)[0];
  assert.match(tags(paper, 'path')[0], new RegExp(`d="M${Math.round(x1 * PT_MM * 100) / 100} ${Math.round(y1 * PT_MM * 100) / 100}L210 `));

  const ink = group(svg, 'handwriting');
  assert.match(svg, /<g id="handwriting" fill="none" stroke="#143394" stroke-width="[\d.]+" stroke-linecap="round" stroke-linejoin="round">\n<title>Handschrift<\/title>/);
  const paths = tags(ink, 'path');
  assert.equal(paths.length, page.strokes.length);
  // Der erste Punkt jedes Strichs in Millimetern auf 0,01 mm
  const [px, py] = drawOrder(page.strokes)[0].points[0];
  assert.match(paths[0], new RegExp(`^<path d="M${Math.round(px * PT_MM * 100) / 100} ${Math.round(py * PT_MM * 100) / 100}L`));
  // Alle Zahlen liegen auf dem Blatt
  for (const p of paths) {
    const nums = p.match(/[ML]([\d.]+) ([\d.]+)/g).map((s) => s.slice(1).split(' ').map(Number));
    for (const [x, y] of nums) assert.ok(x >= 0 && x <= 210 && y >= 0 && y <= 297, `${x} ${y}`);
  }
});

test('SVG: leeres Papier ohne Linien-Gruppe, Titel maskiert, je Seite ein SVG', () => {
  const text = 'Erste Seite\n---\nZweite Seite';
  const layout = layoutText(text, cursive, layoutOptions(settings, null));
  assert.equal(layout.pages.length, 2);
  const svgs = pagesToSvg(layout.pages, { paper: 'blank', layout, title: 'Tom & Jerry <3 "Brief"' });
  assert.equal(svgs.length, 2);
  for (const svg of svgs) {
    assert.equal(group(svg, 'paper'), null);
    assert.match(svg, /<title>Tom &amp; Jerry &lt;3 &quot;Brief&quot;<\/title>/);
    assert.doesNotMatch(svg, /Tom & Jerry/);
    // Jede Gruppe schließt, und nach </svg> kommt nichts außer dem Zeilenende
    assert.equal((svg.match(/<g /g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length);
    assert.match(svg, /<\/svg>\n$/);
  }
});

test('SVG: Arbeitsblatt als Bild in der Papier-Gruppe, Nachspuren gestrichelt mit Punkten', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const sheet = layoutSheet([{ width: 595.28, height: 841.89 }], [{ id: 'f1', page: 0, x: 60, y: 100, w: 300, h: 30, text: 'Antwort' }], cursive, layoutOptions(settings, null));
  const page = { ...sheet.pages[0], image: { jpeg } };
  const svg = pageToSvg(page, { paper: 'lined', layout: sheet });
  const paper = group(svg, 'paper');
  assert.equal(tags(paper, 'path').length, 0, 'auf dem Arbeitsblatt keine Linien');
  assert.match(paper, /<image width="210" height="297" preserveAspectRatio="none" href="data:image\/jpeg;base64,\/9j\/4AECA\/\/Z"\/>/);

  const school = { ...settings, paper: 'school', trace: true, size: 8 };
  const layout = layoutText('Ali', cursive, layoutOptions(school, null));
  const traced = pageToSvg(layout.pages[0], { paper: 'school', ink: INKS.schwarz.rgb, layout, trace: true });
  const ink = group(traced, 'handwriting');
  const n = layout.pages[0].strokes.length;
  assert.equal(tags(ink, 'path').filter((p) => /stroke-dasharray="[\d.]+ [\d.]+"/.test(p)).length, n);
  assert.equal(tags(ink, 'circle').length, n);
  // Die Schrift heller (lighter), die Punkte in voller Farbe
  assert.match(traced, /<g id="handwriting"[^>]* stroke="#8c8c8f"/);
  assert.match(tags(ink, 'circle')[0], /fill="#1a1a1f" stroke="none"/);
  // Vier Linien je Zeile der Schullineatur
  assert.equal(tags(group(traced, 'paper'), 'path').length, paperLines(layout.pages[0], 'school', layout).length);
});

test('SVG: Textmarker zuerst und multipliziert, rote Striche mit eigener Farbe', () => {
  const layout = layoutText('Das ist ==wichtig== und {rot}falsch{/rot}.', cursive, layoutOptions(settings, null));
  const page = layout.pages[0];
  const svg = pageToSvg(page, { layout });
  const paths = tags(group(svg, 'handwriting'), 'path');
  const marks = page.strokes.filter((st) => st.kind === 'mark').length;
  if (marks) {
    assert.ok(paths.slice(0, marks).every((p) => /mix-blend-mode:multiply/.test(p)));
    assert.ok(paths.slice(marks).every((p) => !/mix-blend-mode/.test(p)));
  }
  const colored = page.strokes.filter((st) => st.color && st.kind !== 'mark').length;
  assert.equal(paths.filter((p) => / stroke="#/.test(p) && !/multiply/.test(p)).length, colored);
});

// Ein kleines PNG aus Blöcken: Signatur, IHDR, IDAT, IEND, mit richtiger Prüfsumme
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function png(...chunks) {
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function chunksOf(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const list = [];
  for (let at = 8; at < bytes.length;) {
    const len = v.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    list.push({ type, data: bytes.subarray(at + 8, at + 8 + len), crc: v.getUint32(at + 8 + len), ok: v.getUint32(at + 8 + len) === crc32(bytes.subarray(at + 4, at + 8 + len)) });
    at += 12 + len;
  }
  return list;
}

test('PNG: pHYs mit 300 dpi direkt nach IHDR, ein altes pHYs wird ersetzt', () => {
  const ihdr = chunk('IHDR', new Uint8Array([0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0]));
  const base = png(ihdr, chunk('IDAT', new Uint8Array([1, 2, 3])), chunk('IEND', new Uint8Array()));
  const out = pngWithDpi(base, 300);
  const list = chunksOf(out);
  assert.deepEqual(list.map((c) => c.type), ['IHDR', 'pHYs', 'IDAT', 'IEND']);
  assert.ok(list.every((c) => c.ok), 'alle Prüfsummen stimmen');
  const phys = new DataView(list[1].data.buffer, list[1].data.byteOffset, 9);
  assert.equal(phys.getUint32(0), 11811); // 300 dpi = 11811 Pixel je Meter
  assert.equal(phys.getUint32(4), 11811);
  assert.equal(list[1].data[8], 1);
  assert.equal(out.length, base.length + 21);

  const again = pngWithDpi(pngWithDpi(out, 72), 300);
  assert.deepEqual(again, out, 'ein vorhandenes pHYs wird ersetzt, nicht verdoppelt');
  assert.throws(() => pngWithDpi(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 300), /kein PNG/);
});

test('PNG: A4 und A5 mit 300 dpi, A3 mit 287 dpi, unter Safaris Grenze für Leinwände', () => {
  const a4 = pngSize({ width: 210 * MM, height: 297 * MM });
  assert.equal(a4.dpi, 300);
  assert.deepEqual([a4.width, a4.height], [2480, 3508]);
  const a5 = pngSize({ width: 148 * MM, height: 210 * MM });
  assert.equal(a5.dpi, 300);
  const a3 = pngSize({ width: 297 * MM, height: 420 * MM });
  assert.equal(a3.dpi, 287);
  assert.ok(a3.width * a3.height <= 16000000);
  assert.equal(a3.pxPerPt, a3.dpi / 72);
});
