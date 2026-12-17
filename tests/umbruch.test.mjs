// Umbruch langer Wörter (R40): nach -, – und / darf ein Wort umbrechen, am weichen Trennstrich
// (U+00AD) mit Trennstrich, und ein Wort, das nicht in die Zeile passt, wird mit Trennstrich
// geteilt, mindestens drei Zeichen je Teil. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FIRST_PASS } from '../src/charset.js';
import { glyphTable } from '../src/profile.js';
import { breakText, layoutText, layoutBox } from '../src/layout.js';
import { MM } from '../src/pdf.js';

// Jedes Zeichen gleich breit und ohne Schwankung: So lassen sich Breiten genau vorhersagen.
const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]]])) });
const page = (width) => ({ width, height: 4000, margins: { top: 0, right: 0, bottom: 0, left: 0 } });
const opts = (width, extra = {}) => ({ format: page(width), natural: 0, ...extra });
const lines = (text, width, t = table) => breakText(text, t, opts(width)).map((l) => l.text);
// Breite einer Zeile, wie der Satz sie misst; knapp darüber passt sie gerade
const widthOf = (text, t = table) => breakText(text, t, opts(10000))[0].width;
const justFits = (text, t) => widthOf(text, t) + 0.01; // Punkte

test('Umbruch nach Bindestrich, Gedankenstrich und Schrägstrich, wenn der Rest nicht mehr passt', () => {
  assert.deepEqual(lines('Ich habe eine Rechtsschutz-Versicherung', justFits('Ich habe eine Rechtsschutz-')),
    ['Ich habe eine Rechtsschutz-', 'Versicherung']);
  assert.deepEqual(lines('Wir suchen Lehrer/Lehrerin', justFits('Wir suchen Lehrer/')), ['Wir suchen Lehrer/', 'Lehrerin']);
  assert.deepEqual(lines('Die Strecke Berlin–Hamburg', justFits('Die Strecke Berlin-')), ['Die Strecke Berlin-', 'Hamburg']);
  // An der letzten Trennstelle, die noch passt
  assert.deepEqual(lines('Ein Mehr-Generationen-Haus', justFits('Ein Mehr-Generationen-')), ['Ein Mehr-Generationen-', 'Haus']);
  assert.deepEqual(lines('Ein Mehr-Generationen-Haus', justFits('Ein Mehr-Generationen')), ['Ein Mehr-', 'Generationen-Haus']);
  // Passt das ganze Wort, bricht nichts
  assert.deepEqual(lines('Rechtsschutz-Versicherung', justFits('Rechtsschutz-Versicherung')), ['Rechtsschutz-Versicherung']);
});

test('Kein Umbruch an kurzen Teilen und zwischen Ziffern: km/h, 24/7, Datum, E-Mail, 1-2', () => {
  for (const [text, head] of [
    ['Tempo 50 km/h', 'Tempo 50 km/'],
    ['Wir haben 24/7 offen', 'Wir haben 24/'],
    ['Wir feiern am 12/24/2026', 'Wir feiern am 12/24/'],
    ['Schreib eine E-Mail', 'Schreib eine E-'],
    ['Seite 10-12 lesen', 'Seite 10-'],
  ]) {
    const out = lines(text, justFits(head));
    assert.ok(!out.some((l) => /[-/]$/.test(l)), `${text}: ${JSON.stringify(out)}`);
    assert.equal(out.join(' '), text, 'ganze Wörter auf der nächsten Zeile');
  }
});

test('Weicher Trennstrich: dort mit Trennstrich, sonst unsichtbar', () => {
  const word = 'Rechts\u00adschutz\u00adversiche\u00adrung';
  assert.deepEqual(lines(`Das ist eine ${word}`, justFits('Das ist eine Rechtsschutz-')),
    ['Das ist eine Rechtsschutz\u2010', 'versicherung']);
  assert.deepEqual(lines(`Das ist eine ${word}`, justFits('Das ist eine Rechtsschutzversiche-')),
    ['Das ist eine Rechtsschutzversiche\u2010', 'rung']);
  assert.deepEqual(lines(`Das ist eine ${word}`, 10000), ['Das ist eine Rechtsschutzversicherung']);
  // Ein Wort, das auch allein nicht passt, teilt an den weichen Trennstrichen
  assert.deepEqual(lines(`${word}s\u00adgesellschaft`, justFits('Rechtsschutz-')),
    ['Rechtsschutz\u2010', 'versiche\u2010', 'rungs\u2010', 'gesellschaft']);
  // Gleiche Striche wie ohne weichen Trennstrich, wenn er nicht gebraucht wird
  const a = layoutText(`Die ${word} zahlt.`, table, { natural: 0.5 });
  const b = layoutText('Die Rechtsschutzversicherung zahlt.', table, { natural: 0.5 });
  assert.deepEqual(a.pages, b.pages);
  assert.deepEqual(a.missing, []);
});

test('Zwangsteilung mit Trennstrich, mindestens drei Zeichen je Teil', () => {
  const word = 'Donaudampfschifffahrtsgesellschaft';
  const width = justFits('Donaudampf-');
  const out = lines(word, width);
  assert.ok(out.length >= 3, JSON.stringify(out));
  for (const l of out.slice(0, -1)) assert.ok(l.endsWith('\u2010'), `${l}: Trennstrich am Ende`);
  assert.equal(out.join('').replaceAll('\u2010', ''), word, 'kein Zeichen geht verloren');
  for (const l of out) assert.ok(l.replace('\u2010', '').length >= 3, `${l}: mindestens drei Zeichen`);
  for (const l of breakText(word, table, opts(width))) assert.ok(l.width <= width + 1e-6, 'nichts ragt über den Rand');
  // Der Rest bekäme nur zwei Zeichen: dann früher teilen
  assert.deepEqual(lines('Abcdefghi', justFits('Abcdefg-')), ['Abcdef\u2010', 'ghi']);
  // Erst die Wörter davor auf ihre Zeile, dann das lange Wort
  const sentence = lines(`Hallo ${word}`, width);
  assert.equal(sentence[0], 'Hallo');
});

test('Zu schmal für drei Zeichen und Trennstrich, oder ohne Bindestrich: geteilt wie bisher, ohne Trennstrich', () => {
  const narrow = lines('Abcdefgh', justFits('Ab-'));
  assert.ok(narrow.length >= 3, JSON.stringify(narrow));
  assert.equal(narrow.join(''), 'Abcdefgh');
  const noDash = new Map(table);
  noDash.delete('-');
  const out = breakText('Donaudampfschifffahrtsgesellschaft', noDash, opts(justFits('Donaudampf')));
  assert.equal(out.map((l) => l.text).join(''), 'Donaudampfschifffahrtsgesellschaft');
  const set = layoutText('Donaudampfschifffahrtsgesellschaft', noDash, opts(justFits('Donaudampf')));
  assert.deepEqual(set.missing, [], 'der fehlende Bindestrich fehlt nicht als Zeichen');
});

test('Felder auf Arbeitsblättern brechen genauso um', () => {
  const box = { x: 0, y: 0, w: 30 * MM, h: 40 * MM, rules: [] };
  const r = layoutBox('Rechtsschutz-Versicherungsgesellschaft', table, box, { xHeightMm: 3, natural: 0 });
  assert.equal(r.overflow, false);
  assert.ok(r.lines >= 2);
  const right = Math.max(...r.strokes.flatMap((st) => st.points.map(([x]) => x)));
  assert.ok(right <= box.x + box.w, `rechts bei ${right}, Feld endet bei ${box.w}`);
});

test('Zwangsteilung: Trennstrich nur zwischen Buchstaben, nicht in Zahlen und Rechnungen', () => {
  for (const [text, head] of [
    ['Rechnung: 1+2+3+4+5+6+7+8+9', 'Rechnung: 1+2+3+'],
    ['x=1234567890123', 'x=12345678'],
    ['IBAN DE12500105170648489890', 'DE1250010517'],
    ['Telefon 0123456789012345', 'Telefon 0123456789'],
  ]) {
    const out = lines(text, justFits(head));
    assert.ok(out.length >= 2, JSON.stringify(out));
    assert.ok(!out.some((l) => l.includes('\u2010')), `${text}: ${JSON.stringify(out)}`);
    assert.equal(out.join('').replace(/ /g, ''), text.replace(/ /g, ''), 'kein Zeichen geht verloren');
  }
  // Buchstaben zählen, nicht Zeichen: „ten.“ hat drei Buchstaben, „en.“ nur zwei
  assert.deepEqual(lines('Rechtsschutzversicherungsgesellschaften.', justFits('Rechtsschutzversicherungsgesellschaft')),
    ['Rechtsschutzversicherungsgesellschaf\u2010', 'ten.']);
  assert.deepEqual(lines('Covid19Pandemiebekämpfung', justFits('Covid19Pandemie-')), ['Covid19Pandemie\u2010', 'bekämpfung']);
});

test('Listenpunkt mit langem ersten Wort: die Marke steht nicht allein, das Wort wird hinter ihr geteilt', () => {
  const word = 'Rechtsschutzversicherungsgesellschaften';
  for (const marker of ['1.', '-', 'a)']) {
    const out = lines(`${marker} ${word} und Lehrer`, justFits(`${marker} Rechtsschutzversiche-`));
    assert.ok(out[0].startsWith(`${marker} Rechts`) && out[0].endsWith('\u2010'), JSON.stringify(out));
    assert.equal(out.join('').replaceAll('\u2010', '').replace(/ /g, ''), `${marker}${word}undLehrer`);
  }
  // Ohne Marke wie bisher: das lange Wort auf eine eigene Zeile
  assert.equal(lines(`Die ${word}`, justFits('Die Rechtsschutzversiche-'))[0], 'Die');
});
