// Fehlende Zeichen: Lücke statt stillem Weglassen (layout.js, render.js), Ergänzen aus einer
// fertigen Handschrift (fillTable), wie die App es vor dem Speichern anbietet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutText, layoutBox, missingChars, fillTable, FORMATS } from '../src/layout.js';
import { layoutSheet } from '../src/worksheet.js';
import { glyphTable, measureXHeight } from '../src/profile.js';
import { drawPage, pagesToPdf } from '../src/render.js';
import { FIRST_PASS } from '../src/charset.js';
import { loadFonts, presetProfile } from '../src/presets.js';
import { MM } from '../src/pdf.js';
import { makeHandwriting } from '../agent/make.mjs';

// Eigene Handschrift mit den ersten n Zeichen (a, b, c …), jedes ein Strich
const own = (n = FIRST_PASS.length) => glyphTable({
  cells: Object.fromEntries(FIRST_PASS.slice(0, n).map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]]])),
});
const set = (text, table = own(), o = {}) => layoutText(text, table, { format: FORMATS.a4, natural: 0, ...o });

test('Fehlendes Zeichen: Lücke in Zeichenbreite statt nichts', () => {
  const with$ = set('ab ж cd');
  assert.deepEqual(with$.missing, ['ж']);
  const [page] = with$.pages;
  assert.equal(page.blanks.length, 1);
  const b = page.blanks[0];
  assert.equal(b.char, 'ж');
  const xh = 3.2 * MM;
  assert.ok(Math.abs(b.w - 0.85 * xh) < 1e-6, `Breite ${b.w}`);
  assert.ok(b.h > xh && b.y < 22 * MM + 9 * MM, 'auf der ersten Zeile, höher als die x-Höhe');
  // Die Wörter danach rücken um die Lücke weiter: Ohne Lücke stünde „cd“ weiter links
  const lastX = (layout) => Math.max(...layout.pages[0].strokes.map((s) => s.points[0][0]));
  assert.ok(lastX(with$) > lastX(set('ab  cd')) + b.w, 'Platz für das fehlende Zeichen');
  // Satzzeichen schmaler, Großbuchstaben und Emoji breiter
  const widths = Object.fromEntries(set('a ж § ; Ω 🎉', own(1)).pages[0].blanks.map((x) => [x.char, x.w / xh]));
  assert.ok(widths[';'] === widths['§'] && widths['§'] < widths['ж'] && widths['ж'] < widths['Ω'] && widths['Ω'] === widths['🎉'], JSON.stringify(widths));
  // Unsichtbares braucht keinen Platz
  assert.equal(set('á\u{1F3FB}', own(1)).pages[0].blanks.length, 0);
});

test('Emoji aus mehreren Teilen, Flaggen und Unsichtbares: ein Zeichen, eine Lücke', () => {
  const cases = [
    ['Daumen 👍🏽 hoch', ['👍']], // Hautfarbe: die Handschrift hat eine Farbe
    ['Flagge 🇩🇪', ['🇩🇪']],
    ['Familie 👨‍👩‍👧 da', ['👨‍👩‍👧']],
    ['Herz ❤️', ['❤']],
    ['x\u0007y\u202e z', []], // Steuerzeichen: unsichtbar, fehlt nicht
    ['Akzent \u0301 allein', []],
    ['a\u200db', []], // Verbinder zwischen Buchstaben fällt weg
  ];
  for (const [text, missing] of cases) {
    const r = set(text);
    assert.deepEqual(r.missing, missing, text);
    assert.deepEqual(r.pages[0].blanks.map((b) => b.char), missing, `${text}: je Zeichen eine Lücke`);
    assert.deepEqual(missingChars(text, own()), missing, `${text}: missingChars wie der Satz`);
  }
  // Breite eines Emojis, auch einer Flagge
  const [flag] = set('🇩🇪').pages[0].blanks;
  assert.ok(Math.abs(flag.w - 1.1 * 3.2 * MM) < 1e-6);
  // Ein Buchstabe mit Akzent, den es nicht als ein Zeichen gibt: ohne Akzent, wie é als e
  const q = set('q\u0303');
  assert.deepEqual([q.missing, q.approx], [[], ['q\u0303']]);
});

test('Lücken ändern die übrigen Buchstaben nicht und kommen nicht in PDF und GoodNotes', () => {
  const table = own();
  const a = set('Wort § Wort', table, { natural: 0.5 });
  const b = set('Wort  Wort', table, { natural: 0.5 });
  // Gleiche Varianten und Schwankungen: dieselbe Zahl Striche, gleiche Formen (nur verschoben)
  assert.equal(a.pages[0].strokes.length, b.pages[0].strokes.length);
  const shape = (s) => s.points.map(([x, y]) => [x - s.points[0][0], y - s.points[0][1]].map((v) => v.toFixed(3)));
  assert.deepEqual(a.pages[0].strokes.slice(0, 4).map(shape), b.pages[0].strokes.slice(0, 4).map(shape));
  // PDF: nur Striche und Papier, kein Kästchen
  const pdf = new TextDecoder('latin1').decode(pagesToPdf(a.pages, { paper: 'blank', layout: a }));
  assert.doesNotMatch(pdf, / re\b/, 'kein Rechteck im PDF');
});

test('Vorschau: blasse Kästchen nur mit Farbe, nicht im Vorschaubild', () => {
  const layout = set('a § b');
  const calls = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...args) => calls.push([k, ...args])),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  drawPage(ctx, layout.pages[0], 1, { paper: 'blank', layout });
  assert.equal(calls.filter(([k]) => k === 'fillRect').length, 1, 'nur das Weiß der Seite');
  calls.length = 0;
  drawPage(ctx, layout.pages[0], 1, { paper: 'blank', layout, blanks: '#e5484d' });
  const rects = calls.filter(([k]) => k === 'fillRect' || k === 'strokeRect');
  assert.equal(rects.length, 3, 'Weiß, dazu Fläche und Rand der Lücke');
  assert.deepEqual(rects[1].slice(1), [layout.pages[0].blanks[0].x, layout.pages[0].blanks[0].y, layout.pages[0].blanks[0].w, layout.pages[0].blanks[0].h]);
});

test('Arbeitsblatt: Lücken auch in Feldern', () => {
  const box = { x: 20 * MM, y: 20 * MM, w: 120 * MM, h: 12 * MM };
  assert.equal(layoutBox('a § b', own(), box).blanks.length, 1);
  const res = layoutSheet([{ width: 595, height: 842, rules: [] }], [{ id: 'f', page: 0, ...box, text: 'a § b' }], own());
  assert.equal(res.pages[0].blanks.length, 1);
  assert.deepEqual(res.missing, ['§']);
});

test('Ergänzen aus der Druckschrift: fehlende Zeichen geliehen, auf die eigene Größe gebracht', async () => {
  const mine = own(3); // a b c
  const print = glyphTable(presetProfile('print', await loadFonts()), { snap: 0 });
  const text = 'Hallo abc, 🎉';
  const chars = missingChars(text, mine);
  assert.deepEqual(chars, set(text, mine).missing, 'dieselben Zeichen wie beim Setzen');
  assert.ok(chars.includes('H') && chars.includes(',') && !chars.includes('a') && !chars.includes(' '));
  const { table, filled } = fillTable(mine, print, chars);
  assert.deepEqual(filled, chars.filter((c) => c !== '🎉'), 'was die Druckschrift hat');
  assert.equal(table.get('a'), mine.get('a'), 'eigene Zeichen bleiben');
  assert.equal(mine.has('H'), false, 'die eigene Tabelle bleibt, wie sie war');
  // Auf die x-Höhe der eigenen Schrift: gleiches Verhältnis Glyphe zu x-Höhe wie in der Druckschrift
  const k = measureXHeight(mine) / measureXHeight(print);
  assert.ok(Math.abs(table.get('H')[0].maxY - print.get('H')[0].maxY * k) < 1e-9);
  assert.ok(Math.abs(table.get('H')[0].strokes[0][0][1] - print.get('H')[0].strokes[0][0][1] * k) < 1e-9);
  const filledLayout = set(text, table);
  assert.deepEqual(filledLayout.missing, ['🎉']);
  assert.equal(filledLayout.pages[0].blanks.length, 1);
});

test('Agent: fehlende Zeichen lassen eine Lücke und werden gemeldet', async () => {
  const r = await makeHandwriting({ text: 'Hallo 🎉 Welt', hand: 'print', output: 'pdf' });
  assert.deepEqual(r.missing, ['🎉']);
});
