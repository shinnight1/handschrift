// Karten und Briefe (R45): Ausrichtung je Absatz (->mittig<-, ->rechts->), Seitenumbruch bei
// „---“, Formate Letter, A6, A6 und A7 quer, Umschläge DL und C6 (Satz, PDF, GoodNotes, Namen in
// Links und für Agenten). Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { readLine, markupPlain, escapeMarkup } from '../src/markup.js';
import { layoutText, layoutBox, breakText, missingChars, FORMATS } from '../src/layout.js';
import { stripMarkdown } from '../src/plaintext.js';
import { MM } from '../src/pdf.js';
import { pagesToPdf, pagesToGoodNotes } from '../src/render.js';
import { PAGE_FORMATS, UNITS_PER_POINT } from '../src/goodnotes/writer.js';
import { pickSettings, cleanSettings } from '../src/compose.js';
import { readTextLink, textLink } from '../src/textlink.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { makeHandwriting } from '../agent/make.mjs';

const SHAPE = [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]];
const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, SHAPE])) });
const OPTS = { format: FORMATS.a4, natural: 0 };
const xs = (strokes) => strokes.flatMap((st) => st.points.map(([x]) => x));
const ys = (strokes) => strokes.flatMap((st) => st.points.map(([, y]) => y));
// Striche je Zeile (Grundlinien mehr als 3 mm auseinander), von oben nach unten: linke und rechte Kante
function rows(strokes) {
  const sorted = strokes.map((st) => ({ st, y: Math.max(...st.points.map(([, y]) => y)) })).sort((a, b) => a.y - b.y);
  const groups = [];
  for (const { st, y } of sorted) {
    const last = groups[groups.length - 1];
    if (last && y - last.y < 3 * MM) { last.strokes.push(st); last.y = y; } else groups.push({ y, strokes: [st] });
  }
  return groups.map((g) => ({ left: Math.min(...xs(g.strokes)), right: Math.max(...xs(g.strokes)) }));
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} statt ${b}`);

test('Ausrichtung lesen: ->mittig<-, ->rechts->, nur mit beiden Marken, wörtlich mit \\', () => {
  assert.deepEqual(readLine('->Frohe Weihnachten!<-'), { spaces: 0, heading: 0, list: false, text: 'Frohe Weihnachten!', align: 'center' });
  assert.equal(readLine('->Berlin, 24.12.2026->').align, 'right');
  assert.equal(readLine('-> Mitte <-').text, 'Mitte', 'Leerzeichen innen fallen weg');
  assert.equal(readLine('-># Titel<-').heading, 1);
  assert.equal(readLine('-># Titel<-').align, 'center');
  assert.equal(readLine('# ->Titel<-').align, 'center', 'auch hinter der Raute');
  assert.equal(readLine('# ->Titel<-').text, 'Titel');
  for (const plain of ['-> siehe oben', 'A -> B', 'x <- y', '->', '-><-', 'Pfeil -> hin und zurück <-']) {
    assert.equal(readLine(plain).align, undefined, plain);
  }
  assert.equal(readLine('\\->wörtlich<-').text, '->wörtlich<-');
  assert.equal(readLine('\\->wörtlich<-').align, undefined);
  // In Feldern (headings: false) bleibt alles Text
  assert.equal(readLine('->Feld<-', { headings: false }).align, undefined);
  assert.equal(readLine('->Feld<-', { headings: false }).text, '->Feld<-');
  // Fehlende Zeichen: die Marken zählen nicht
  assert.equal(markupPlain('->Mitte<-\n->Rechts->'), 'Mitte\nRechts');
  assert.deepEqual(missingChars('->Hallo<-', table), []);
});

test('Seitenumbruch lesen: eine Zeile nur aus ---, wörtlich mit \\, Chat-Trennlinien fallen weg', () => {
  assert.equal(readLine('---').pageBreak, true);
  assert.equal(readLine('  -----  ').pageBreak, true);
  for (const plain of ['--', '--- weiter', '- - -', '\\---']) assert.equal(readLine(plain).pageBreak, undefined, plain);
  assert.equal(readLine('\\---').text, '---');
  assert.equal(readLine('---', { headings: false }).text, '---', 'in Feldern Text');
  assert.equal(markupPlain('a\n---\nb'), 'a\n\nb');
  // Markdown wörtlich und Code: maskiert, so steht es da, wie es kam
  for (const text of ['->Mitte<-', '->Rechts->', '---', '  ->x<-']) {
    const escaped = escapeMarkup(text);
    assert.notEqual(escaped, text, text);
    assert.equal(markupPlain(escaped), text.trimStart() === text ? text : text, text);
    assert.equal(readLine(escaped).align, undefined, text);
    assert.equal(readLine(escaped).pageBreak, undefined, text);
  }
  // Aus dem Chat: eine Trennlinie --- ist keine neue Seite, ->…<- bleibt
  assert.equal(stripMarkdown('Teil 1\n\n---\n\nTeil 2').text, 'Teil 1\n\nTeil 2');
  assert.equal(stripMarkdown('->Mitte<-').text, '->Mitte<-');
  // Beim Einfügen ins Textfeld (app.js): Mit pageBreaks bleibt „---“ und macht die Zeile davor
  // nicht zur Überschrift. Ein eigener Brief ändert sich so gar nicht, Chat-Text wird aufgeräumt.
  const letter = 'Liebe Oma,\ndanke!\nLena\n---\n->Frohe Weihnachten<-';
  assert.equal(stripMarkdown(letter).text, 'Liebe Oma,\ndanke!\n## Lena\n->Frohe Weihnachten<-', 'ohne: Überschrift');
  assert.deepEqual(stripMarkdown(letter, { pageBreaks: true }), { text: letter, changed: false });
  assert.deepEqual(stripMarkdown('Vorne\r\n  -----  \r\nInnen', { pageBreaks: true }).changed, false);
  assert.equal(stripMarkdown('**Teil 1**\n---\nTeil 2', { pageBreaks: true }).text, 'Teil 1\n---\nTeil 2');
  assert.equal(stripMarkdown('Titel\n===\nText', { pageBreaks: true }).text, '# Titel\nText');
});

test('Mittig und rechts: die Zeile steht in der Mitte oder am rechten Rand, auch mit Schwankung', () => {
  const left = FORMATS.a4.margins.left * MM;
  const right = FORMATS.a4.width - FORMATS.a4.margins.right * MM;
  for (const natural of [0, 0.5, 1]) {
    const o = { ...OPTS, natural, seed: 3 };
    const [plain, centre, end] = rows(layoutText('Links steht es\n->Mitte der Seite<-\n->Rechts->', table, o).pages[0].strokes);
    assert.ok(plain.left < left + 5 * MM, `${natural}: links bleibt links`);
    near((centre.left + centre.right) / 2, (left + right) / 2, natural ? 4 * MM : 1, `${natural}: Mitte`);
    assert.ok(end.right <= right + 1 && end.right > right - (natural ? 6 : 1) * MM, `${natural}: rechts endet am Rand ${end.right} / ${right}`);
    assert.ok(centre.left >= left - 1 && end.left >= left - 1, 'nie über den linken Rand');
  }
  // Ein langer mittiger Absatz bricht um, jede Zeile steht für sich in der Mitte und im Rand
  const long = `->${'Wort '.repeat(60).trim()}<-`;
  const lines = rows(layoutText(long, table, OPTS).pages[0].strokes);
  assert.ok(lines.length >= 2);
  for (const l of lines) {
    assert.ok(l.left >= left - 1 && l.right <= right + 1, 'im Rand');
    near((l.left + l.right) / 2, (left + right) / 2, 1, 'jede Zeile mittig');
  }
  // Einzug mit Leerzeichen gilt nur links; gesetzt wird ohne die Marken
  assert.deepEqual(breakText('->Mitte<-', table, OPTS).map((l) => l.text), ['Mitte']);
});

test('Ausrichtung im Feld: layoutBox mit align richtet jede Zeile im Feld aus', () => {
  const box = { x: 100, y: 100, w: 200, h: 60 };
  const mid = rows(layoutBox('Hallo', table, box, { natural: 0, align: 'center' }).strokes)[0];
  near((mid.left + mid.right) / 2, box.x + box.w / 2, 1, 'mittig im Feld');
  const end = rows(layoutBox('Hallo', table, box, { natural: 0, align: 'right' }).strokes)[0];
  assert.ok(end.right <= box.x + box.w && end.right > box.x + box.w - 3 * MM, 'rechts im Feld');
});

test('Seitenumbruch: neue Seite bei ---, nicht doppelt nach voller Seite, leere Seite am Anfang und bei zwei ---', () => {
  const o = { ...OPTS, format: FORMATS['a6-landscape'], lineSpacingMm: 9 };
  const count = (text) => layoutText(text, table, o).pages.length;
  assert.equal(count('Vorne\n---\nInnen'), 2);
  const [front, inside] = layoutText('Vorne\n---\nInnen', table, o).pages;
  assert.ok(front.strokes.length && inside.strokes.length);
  // Innen beginnt oben auf Seite 2, in der ersten Zeile
  near(Math.min(...ys(inside.strokes)), Math.min(...ys(front.strokes)), 2, 'oben auf der neuen Seite');
  assert.equal(count('Vorne\n---\n---\nHinten'), 3, 'zwei --- lassen eine Seite leer');
  assert.equal(layoutText('Vorne\n---\n---\nHinten', table, o).pages[1].strokes.length, 0);
  assert.equal(count('---\nInnen'), 2, '--- am Anfang: die erste Seite bleibt leer');
  assert.equal(count('Vorne\n---'), 1, '--- am Ende: keine leere Seite');
  assert.equal(count('Vorne\n---\n\n'), 1);
  // Seite gerade voll: --- macht keine leere Seite dazwischen
  const { linesPerPage } = layoutText('x', table, o);
  const full = Array.from({ length: linesPerPage }, (_, i) => `Zeile ${i}`).join('\n');
  assert.equal(count(`${full}\n---\nWeiter`), 2);
  assert.equal(count(`${full}\nNoch eine\n---\nWeiter`), 3);
});

test('Formate: Letter, A6, A6 und A7 quer, DL und C6 im Satz, im PDF und in GoodNotes', () => {
  const sizes = { letter: [215.9, 279.4], a6: [105, 148], 'a6-landscape': [148, 105], 'a7-landscape': [105, 74], dl: [220, 110], c6: [162, 114] };
  for (const [key, [w, h]] of Object.entries(sizes)) {
    const f = FORMATS[key];
    near(f.width / MM, w, 0.1, `${key} Breite`);
    near(f.height / MM, h, 0.1, `${key} Höhe`);
    assert.deepEqual([PAGE_FORMATS[key].width, PAGE_FORMATS[key].height], [f.width, f.height], `${key} wie in GoodNotes`);
    assert.equal(PAGE_FORMATS[key].tested, false, `${key} ist Beta`);
    const layout = layoutText('Liebe Grüße\n->aus Berlin<-', table, { ...OPTS, format: f });
    const page = layout.pages[0];
    assert.deepEqual([page.width, page.height], [f.width, f.height]);
    assert.ok(Math.max(...xs(page.strokes)) <= f.width - f.margins.right * MM + 1, `${key}: rechter Rand`);
    const pdf = new TextDecoder('latin1').decode(pagesToPdf(layout.pages, { paper: 'lined', layout }));
    assert.match(pdf, new RegExp(`/MediaBox \\[0 0 ${Math.round(f.width * 100) / 100} ${Math.round(f.height * 100) / 100}\\]`), `${key}: PDF-Seite`);
    const [file] = pagesToGoodNotes(layout.pages, { paper: 'lined', layout });
    const entries = readStoredZip(file);
    assert.ok(entries.size > 3, `${key}: GoodNotes-Datei`);
  }
  // Quer heißt quer
  for (const key of ['a6-landscape', 'a7-landscape', 'dl', 'c6']) assert.ok(FORMATS[key].width > FORMATS[key].height, key);
  assert.ok(UNITS_PER_POINT > 0);
});

test('Namen für Formate: Links, Agenten und Speicher verstehen Letter, Postkarte, A7, Umschläge', () => {
  const pick = (format) => pickSettings({ format }).settings.format;
  assert.equal(pick('letter'), 'letter');
  assert.equal(pick('US Letter'), 'letter');
  assert.equal(pick('8.5x11'), 'letter');
  assert.equal(pick('A6'), 'a6');
  assert.equal(pick('Postkarte'), 'a6-landscape');
  assert.equal(pick('postcard'), 'a6-landscape');
  assert.equal(pick('A6 quer'), 'a6-landscape');
  assert.equal(pick('a7'), 'a7-landscape');
  assert.equal(pick('A7 quer'), 'a7-landscape');
  assert.equal(pick('DL'), 'dl');
  assert.equal(pick('Umschlag C6'), 'c6');
  assert.deepEqual(pickSettings({ format: 'legal' }).invalid, ['format']);
  assert.equal(cleanSettings({ format: 'letter' }).format, 'letter');
  assert.equal(readTextLink('#text=Hi&format=letter').settings.format, 'letter');
  assert.equal(readTextLink('#text=Hi&format=postkarte').settings.format, 'a6-landscape');
  assert.match(textLink({ text: 'Hi', format: 'a6-landscape' }), /format=a6-landscape/);
});

test('Agent: --format letter und Ausrichtung wie in der App', async () => {
  const r = await makeHandwriting({ text: '->Merry Christmas!<-\n->Love, Anna->', hand: 'print', format: 'letter', output: 'pdf' });
  assert.equal(r.settings.format, 'letter');
  const pdf = new TextDecoder('latin1').decode(r.files[0].bytes);
  assert.match(pdf, /\/MediaBox \[0 0 612 792\]/);
  const card = await makeHandwriting({ text: 'Hallo', hand: 'print', format: 'Postkarte' });
  assert.equal(card.settings.format, 'a6-landscape');
  assert.match(card.link, /format=a6-landscape/);
  await assert.rejects(makeHandwriting({ text: 'Hi', hand: 'print', format: 'legal' }), /letter/);
});
