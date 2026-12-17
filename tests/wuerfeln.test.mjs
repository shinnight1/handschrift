// Vorschau antippen (R32): layoutText nennt je Wort Rahmen und Schlüssel und je Glyphe das
// Kästchen, aus dem ihre Form kommt; ein Wort lässt sich einzeln neu würfeln (o.rolls), und der
// Wurf reist im Mitnehmen-Link mit. Ohne Browser: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL_CHARS, FIRST_PASS } from '../src/charset.js';
import { glyphTable } from '../src/profile.js';
import { layoutText, fillTable, FORMATS } from '../src/layout.js';
import { DEFAULT_SETTINGS, layoutOptions, ownTableOptions } from '../src/compose.js';
import { handoffLink, readHandoff } from '../src/handoff.js';
import { MM } from '../src/pdf.js';

// Jedes Zeichen der Basis einmal, ein paar krumme Striche je Kästchen (wie tests/satz.test.mjs)
function basisCells(count = FIRST_PASS.length) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const cells = {};
  for (let i = 0; i < count; i++) {
    const pts = [];
    let x = 0.25 + rnd() * 0.1;
    let y = -0.02 - rnd() * 0.18;
    for (let k = 0; k < 12; k++) {
      x += 0.015 + rnd() * 0.01;
      y += (rnd() - 0.5) * 0.04;
      pts.push([Math.round(x * 1e4) / 1e4, Math.round(Math.min(0, y) * 1e4) / 1e4]);
    }
    cells[i] = [pts];
  }
  return cells;
}

const table = glyphTable({ cells: basisCells() }, ownTableOptions(DEFAULT_SETTINGS));
const OPTIONS = layoutOptions(DEFAULT_SETTINGS, null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const inside = (p, r, pad = 0.01) => p[0] >= r.x - pad && p[0] <= r.x + r.w + pad && p[1] >= r.y - pad && p[1] <= r.y + r.h + pad;

test('Rahmen je Wort: jedes Wort hat einen Schlüssel, jede Glyphe ihr Kästchen, die Striche liegen darin', () => {
  const text = 'Hallo Welt, das ist ein Test.\nNoch ein Absatz mit dem Wort Test.';
  const layout = layoutText(text, table, OPTIONS);
  const words = layout.pages[0].words;
  assert.deepEqual(words.map((w) => w.key.split('\u00ad')[0]),
    ['Hallo', 'Welt,', 'das', 'ist', 'ein', 'Test.', 'Noch', 'ein', 'Absatz', 'mit', 'dem', 'Wort', 'Test.']);
  // Der Schlüssel zählt das Vorkommen im ganzen Text: „ein“ und „Test.“ zweimal, je eigener Schlüssel
  assert.equal(new Set(words.map((w) => w.key)).size, words.length);
  assert.deepEqual(words.filter((w) => w.key.startsWith('Test.')).map((w) => w.key.split('\u00ad')[1]), ['0', '1']);
  const hallo = words[0];
  assert.deepEqual(hallo.glyphs.map((g) => g.char), [...'Hallo']);
  // Das Kästchen der Form: H aus der Basis, die l aus Basis oder 2. Variante (dort verzogene Kopie)
  assert.equal(hallo.glyphs[0].cell, CELL_CHARS.indexOf('H'));
  for (const g of hallo.glyphs) assert.equal(CELL_CHARS[g.cell], g.char);
  assert.ok(hallo.glyphs.some((g) => g.auto) || hallo.glyphs.every((g) => g.cell < FIRST_PASS.length));
  // Jeder Strich der Seite liegt im Rahmen eines Worts (Schwankung und Neigung eingerechnet)
  for (const st of layout.pages[0].strokes) {
    assert.ok(words.some((w) => st.points.every((p) => inside(p, w, 0.6 * MM))), 'Strich in einem Rahmen');
  }
  // Rahmen in Leserichtung, innerhalb der Seite
  const f = FORMATS.a4;
  for (const w of words) assert.ok(w.x >= 0 && w.x + w.w <= f.width && w.y >= 0 && w.y + w.h <= f.height);
});

test('Wort neu würfeln: nur dieses Wort ändert sich, dasselbe Wort an anderer Stelle bleibt', () => {
  const text = 'Die Katze sitzt auf dem Dach.\n\nDie Katze schläft.\n\nDer Hund bellt laut.';
  const before = layoutText(text, table, OPTIONS);
  const key = before.pages[0].words.find((w) => w.key.startsWith('Katze') && w.key.endsWith('\u00ad1')).key;
  const after = layoutText(text, table, { ...OPTIONS, rolls: { [key]: 1 } });
  const wordsOf = (l) => l.pages[0].words;
  const glyphs = (w) => w.glyphs.map((g) => [g.cell, Math.round(g.w * 100)]);
  // Absatz 1 ist Strich für Strich gleich, auch die erste „Katze“
  const firstPara = (l) => wordsOf(l).filter((w) => w.y < wordsOf(l).find((x) => x.key === key).y - 1);
  assert.ok(same(firstPara(before), firstPara(after)), 'Absatz 1 bleibt');
  const rolled = (l) => wordsOf(l).find((w) => w.key === key);
  assert.ok(!same(rolled(before).glyphs, rolled(after).glyphs), 'die zweite „Katze“ sieht anders aus');
  // Der dritte Absatz behält seine Varianten (Zufall je Wort), er rückt höchstens mit
  const last = (l) => wordsOf(l).slice(-4).map(glyphs);
  assert.deepEqual(last(after), last(before));
  // Zweimal würfeln ist wieder anders, und ohne rolls ist alles wie vorher
  const twice = layoutText(text, table, { ...OPTIONS, rolls: { [key]: 2 } });
  assert.ok(!same(rolled(twice).glyphs, rolled(after).glyphs));
  assert.ok(same(layoutText(text, table, { ...OPTIONS, rolls: {} }).pages, before.pages));
  // Unbrauchbare Werte (aus einem Link) zählen nicht
  for (const bad of [0, -1, 1.5, '1', null, Infinity]) {
    assert.ok(same(layoutText(text, table, { ...OPTIONS, rolls: { [key]: bad } }).pages, before.pages), String(bad));
  }
  assert.ok(same(layoutText(text, table, { ...OPTIONS, rolls: { __proto__: { [key]: 1 } } }).pages, before.pages), 'geerbte Schlüssel zählen nicht');
});

test('Rahmen: geteiltes Wort hat auf beiden Zeilen denselben Schlüssel, Lücken und geliehene Formen sind gekennzeichnet', () => {
  const narrow = { ...OPTIONS, format: { width: 260, height: 600, margins: { top: 5, right: 5, bottom: 5, left: 5 } } };
  const layout = layoutText('Donaudampfschifffahrtsgesellschaft', table, narrow);
  const words = layout.pages[0].words;
  assert.ok(words.length >= 2, 'auf mehrere Zeilen geteilt');
  assert.equal(new Set(words.map((w) => w.key)).size, 1);
  assert.ok(words.flatMap((w) => w.glyphs).some((g) => g.added), 'der Trennstrich ist dazugesetzt');

  // ☺ fehlt: eine Lücke; mit der Druckschrift ergänzt: geliehen
  const gap = layoutText('a☺b', table, OPTIONS).pages[0].words[0].glyphs;
  assert.deepEqual(gap.map((g) => [g.char, Boolean(g.blank)]), [['a', false], ['☺', true], ['b', false]]);
  const other = glyphTable({ cells: { [CELL_CHARS.indexOf('a')]: [[[0.2, 0], [0.4, -0.3]]] }, custom: { '☺': [[[0.1, 0], [0.3, -0.4]]] } });
  const filled = fillTable(table, other, ['☺']);
  const lent = layoutText('a☺b', filled.table, OPTIONS).pages[0].words[0].glyphs;
  assert.deepEqual(lent.map((g) => Boolean(g.borrowed)), [false, true, false]);
  assert.equal(lent[1].cell, '☺');
});

test('Mitnehmen-Link: neu gewürfelte Wörter reisen mit, alte Links haben keine', async () => {
  const cells = { 0: [[[0.1, -0.1], [0.3, -0.2]]] };
  const rolls = { 'Katze\u00ad1': 2, 'Dach.\u00ad0': 1 };
  const link = await handoffLink({ cells, custom: {}, text: 'Die Katze', settings: { seed: 4 }, rolls }, 'https://siebwrite.de/app/');
  const data = await readHandoff(new URL(link).hash);
  assert.deepEqual(data.rolls, rolls);
  // Ohne Würfe kein Feld im Link, gelesen wird ein leeres
  const plain = await handoffLink({ cells, custom: {}, text: 'Die Katze', settings: {} }, 'https://siebwrite.de/app/');
  assert.deepEqual((await readHandoff(new URL(plain).hash)).rolls, {});
  assert.ok(plain.length < link.length);
  // Unbrauchbares im Link fällt weg
  const odd = await handoffLink({ cells, custom: {}, text: '', settings: {}, rolls: { a: 1, b: -2, c: 'x', d: 2.5, e: 1e9 } }, 'https://siebwrite.de/app/');
  assert.deepEqual((await readHandoff(new URL(odd).hash)).rolls, { a: 1 });
});
