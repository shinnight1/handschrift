// Nachspur-Blätter und Schullineatur (R47): vier Linien je Zeile, Schrift bis 15 mm nur dort,
// Übungszeile unter jeder Zeile, im PDF hell und gestrichelt mit einem Punkt am Anfang jedes
// Strichs. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { layoutText, FORMATS } from '../src/layout.js';
import { MM } from '../src/pdf.js';
import { paperLines, pagesToPdf, inkRgb, PAPERS } from '../src/render.js';
import { DEFAULT_SETTINGS, RANGES, SIZE_MAX, cleanSettings, pickSettings, lineSpacing, sizeForPaper, layoutOptions } from '../src/compose.js';
import { cardPages } from '../src/cards.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { makeHandwriting } from '../agent/make.mjs';

const SHAPE = [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]];
const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, SHAPE])) });
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const school = (over = {}) => ({ ...DEFAULT_SETTINGS, paper: 'school', size: 9, natural: 0, ...over });
const baselines = (strokes) => [...new Set(strokes.map((st) => Math.round(Math.max(...st.points.map(([, y]) => y)))))].sort((a, b) => a - b);

test('Schullineatur: neues Papier, Zeilenabstand fünf x-Höhen, Namen in Links', () => {
  assert.equal(PAPERS.school, 'Schullineatur');
  assert.equal(lineSpacing(school()), 45);
  assert.equal(lineSpacing(school({ size: 3.2 })), 16);
  for (const name of ['schullineatur', 'Lineatur 1', 'primary ruled', 'school']) assert.equal(pickSettings({ paper: name }).settings.paper, 'school', name);
  assert.equal(DEFAULT_SETTINGS.trace, false);
  assert.deepEqual(cleanSettings({ paper: 'school', trace: true, size: 15 }), { paper: 'school', trace: true, size: 15 });
  assert.equal(cleanSettings({ paper: 'school', size: 40 }).size, RANGES.size[1], 'höchstens 15 mm');
  assert.equal(cleanSettings({ paper: 'lined', size: 12 }).size, SIZE_MAX, 'auf anderem Papier höchstens 6 mm');
  assert.equal(cleanSettings({ size: 12 }).size, SIZE_MAX, 'ohne Papier wie liniert breit');
});

test('Vier Linien je Zeile: zwei und eine x-Höhe über der Grundlinie, Grundlinie, eine darunter', () => {
  const layout = layoutText('Anna\nOma', table, layoutOptions(school(), null));
  const xh = 9 * MM;
  assert.ok(Math.abs(layout.xHeight - xh) < 1e-6);
  assert.ok(Math.abs(layout.lineHeight - 45 * MM) < 1e-6);
  const ys = paperLines(layout.pages[0], 'school', layout).map((l) => l[1]);
  assert.equal(ys.length, 4 * layout.linesPerPage);
  const first = layout.top + layout.lineHeight;
  assert.deepEqual(ys.slice(0, 4).map((y) => Math.round((y - first) / xh * 100) / 100), [-2, -1, 0, 1]);
  // Jede Zeile Text steht auf einer Grundlinie der Lineatur
  for (const base of baselines(layout.pages[0].strokes)) {
    assert.ok(ys.some((y) => Math.abs(y - base) < 1.5), `Grundlinie ${base} auf einer Linie`);
  }
  // Ohne x-Höhe (anderes Papier) bleibt alles wie bisher
  assert.deepEqual(paperLines(layout.pages[0], 'blank', layout), []);
});

test('Größe: bis 15 mm nur auf der Schullineatur, hinein bleibt sie, heraus wie auf liniert breit', () => {
  assert.equal(layoutOptions(school({ size: 14 }), null).xHeightMm, 14);
  assert.equal(layoutOptions({ ...school({ size: 14 }), paper: 'lined' }, null).xHeightMm, SIZE_MAX);
  assert.equal(sizeForPaper(3.2, { ...DEFAULT_SETTINGS }, school({ size: 3.2 })), 3.2);
  assert.equal(sizeForPaper(12, school({ size: 12 }), { ...DEFAULT_SETTINGS, paper: 'lined' }), 3.2);
  assert.equal(sizeForPaper(12, school({ size: 12 }), { ...DEFAULT_SETTINGS, paper: 'narrow' }), 2.3);
  assert.equal(sizeForPaper(3.2, { ...DEFAULT_SETTINGS, paper: 'lined' }, { ...DEFAULT_SETTINGS, paper: 'narrow' }), 2.3, 'wie bisher');
});

test('Übungszeile: unter jeder Zeile mit Text eine leere, beide auf derselben Seite', () => {
  const o = layoutOptions(school({ size: 4, trace: true }), null);
  assert.equal(o.practice, true);
  const layout = layoutText('eins\nzwei\n\ndrei', table, o);
  const rows = baselines(layout.pages[0].strokes).map((y) => Math.round((y - layout.top) / layout.lineHeight));
  assert.deepEqual(rows, [1, 3, 6], 'Zeile 2 und 4 zum Üben, die leere Zeile bleibt eine');
  // Fiele eine Zeile auf die letzte der Seite, kommt sie samt Übungszeile auf die nächste
  const lpp = layout.linesPerPage;
  const many = layoutText(Array.from({ length: lpp }, (_, i) => `z${i}`).join('\n'), table, o);
  for (const page of many.pages) {
    const last = Math.max(...baselines(page.strokes).map((y) => Math.round((y - many.top) / many.lineHeight)));
    assert.ok(last < lpp, `Text auf Zeile ${last} von ${lpp}: darunter fehlte die Übungszeile`);
  }
  // Ohne Nachspuren keine Übungszeilen
  assert.equal(layoutOptions(school(), null).practice, false);
});

test('Übungszeile, wenn nur eine Zeile auf die Seite passt: allein auf der nächsten Seite, keine Lücken', () => {
  // Postkarte, A6, Umschläge und A7 quer mit großer Schrift: eine Zeile je Seite
  for (const [format, size] of [['a6-landscape', 9], ['a6-landscape', 12], ['a6', 13], ['dl', 9], ['c6', 10], ['a7-landscape', 6.5]]) {
    const settings = school({ format, size, trace: true });
    const layout = layoutText('Anna\nBen\n\nOma', table, layoutOptions(settings, null));
    assert.equal(layout.linesPerPage, 1, `${format} ${size} mm`);
    const pages = Array.from(layout.pages);
    assert.ok(pages.every(Boolean), `${format}: keine Lücke in den Seiten`);
    // Anna, Übung, Ben, Übung, leere Zeile, Oma, Übung
    assert.deepEqual(pages.map((p) => p.strokes.length > 0), [true, false, true, false, false, true, false], format);
    for (const page of pages) {
      assert.equal(page.width, FORMATS[format].width);
      assert.equal(paperLines(page, 'school', layout).length, 4, `${format}: jede Seite mit Lineatur, auch die zum Üben`);
    }
    const pdf = latin1(pagesToPdf(layout.pages, { paper: 'school', layout, trace: true }));
    assert.equal((pdf.match(/\/Type \/Page\b/g) ?? []).length, pages.length, `${format}: PDF mit allen Seiten`);
  }
  // Ein „---“ direkt nach einer Übungsseite lässt keine leere Seite dazwischen
  const o = layoutOptions(school({ format: 'a6-landscape', size: 12, trace: true }), null);
  assert.equal(layoutText('Anna\n---\nBen', table, o).pages.length, 4);
});

test('PDF zum Nachspuren: hell, gestrichelt, Startpunkte in voller Farbe; ohne bleibt es wie bisher', () => {
  const settings = school({ trace: true });
  const layout = layoutText('Anna', table, layoutOptions(settings, null));
  const ink = inkRgb('blau');
  const plain = latin1(pagesToPdf(layout.pages, { paper: 'school', ink, layout }));
  assert.ok(!/\] 0 d/.test(plain), 'ohne Nachspuren keine Strichelung');
  assert.ok(!/ re f| c f/.test(plain), 'und keine Punkte');
  const pdf = latin1(pagesToPdf(layout.pages, { paper: 'school', ink, layout, trace: true }));
  const dash = pdf.match(/\[([\d.]+) ([\d.]+)\] 0 d/);
  assert.ok(dash, 'gestrichelt');
  const xh = 9 * MM;
  assert.ok(Number(dash[1]) >= 0.8 * MM && Math.abs(Number(dash[1]) - 0.14 * xh) < 0.05, `Strich ${dash[1]}`);
  // Farbe der Schrift heller als die Tinte, Punkte in der Tinte
  const light = ink.map((v) => Math.round((v + (1 - v) * 0.5) * 100) / 100).join(' ');
  assert.ok(pdf.includes(`${light} RG`), `helle Schrift ${light}`);
  assert.ok(pdf.includes(`${ink.map((v) => Math.round(v * 100) / 100).join(' ')} rg`), 'Punkte in der Tinte');
  const dots = (pdf.match(/ c f/g) ?? []).length;
  assert.equal(dots, layout.pages[0].strokes.length, 'ein Punkt je Strich');
  assert.ok(pdf.includes('[] 0 d') && pdf.indexOf('[] 0 d') < pdf.indexOf(' c f'), 'Strichelung vor den Punkten aus');
});

test('Karteikarten auf Schullineatur: Linien wie auf der Seite, Text auf einer Grundlinie', () => {
  const o = { ...layoutOptions(school({ size: 5 }), null), format: FORMATS['a6-landscape'], ruled: true };
  const res = cardPages([{ front: 'Haus', back: '' }], table, o);
  assert.ok(res.xHeight > 0 && res.linesPerPage > 0);
  const ys = paperLines(res.pages[0], 'school', res).map((l) => l[1]);
  assert.equal(ys.length, 4 * res.linesPerPage);
  const base = baselines(res.pages[0].strokes)[0];
  assert.ok(ys.some((y) => Math.abs(y - base) < 1.5), `Grundlinie ${base}`);
});

test('Agent: Schullineatur geht, die Schrift bleibt wie voreingestellt', async () => {
  const r = await makeHandwriting({ text: 'Anna', hand: 'print', paper: 'Schullineatur', output: 'pdf' });
  assert.equal(r.settings.paper, 'school');
  assert.equal(r.settings.size, DEFAULT_SETTINGS.size);
});
