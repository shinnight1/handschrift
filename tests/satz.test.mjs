// Satz mit der eigenen Handschrift: automatische Varianten für leere Plätze (R05) und Zufall je
// Wort, damit eine Korrektur nur ihr Wort ändert (R21). Ohne Browser: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL_CHARS, FIRST_PASS, BASE_CELLS } from '../src/charset.js';
import { glyphTable } from '../src/profile.js';
import { layoutText } from '../src/layout.js';
import { DEFAULT_SETTINGS, layoutOptions, ownTableOptions } from '../src/compose.js';
import { pagesToPdf, inkRgb } from '../src/render.js';
import { makeHandwriting } from '../agent/make.mjs';

// Eigene Handschrift nach der Basis: jedes Zeichen einmal, ein paar krumme Striche je Kästchen.
function basisCells(count = FIRST_PASS.length) {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const cells = {};
  for (let i = 0; i < count; i++) {
    const strokes = [];
    for (let s = 0, n = 1 + Math.floor(rnd() * 2); s < n; s++) {
      const pts = [];
      let x = 0.25 + rnd() * 0.1;
      let y = -0.02 - rnd() * 0.18;
      for (let k = 0; k < 14; k++) {
        x += 0.015 + rnd() * 0.01;
        y += (rnd() - 0.5) * 0.04;
        pts.push([Math.round(x * 1e4) / 1e4, Math.round(Math.min(0, y) * 1e4) / 1e4]);
      }
      strokes.push(pts);
    }
    cells[i] = strokes;
  }
  return cells;
}

// Welche Varianten der Satz benutzt: Er liest die Striche jeder Variante einmal (densify).
function watchVariants(table, char) {
  const used = new Set();
  for (const v of table.get(char)) {
    const strokes = v.strokes;
    Object.defineProperty(v, 'strokes', { get() { used.add(v); return strokes; } });
  }
  return used;
}

const OPTIONS = layoutOptions(DEFAULT_SETTINGS, null);

test('Auto-Varianten: leere Plätze bekommen verzogene Kopien der ersten Form, gespeichert wird nichts', () => {
  const cells = basisCells();
  const before = JSON.stringify(cells);
  const table = glyphTable({ cells }, ownTableOptions(DEFAULT_SETTINGS));
  // e hat vier Plätze, E zwei, Satzzeichen nur einen
  assert.equal(table.get('e').length, 4);
  assert.equal(table.get('e').filter((v) => v.auto).length, 3);
  assert.equal(table.get('E').length, 2);
  assert.equal(table.get('7').length, 2);
  assert.equal(table.get('.').length, 1);
  const [first, ...auto] = table.get('e');
  assert.equal(first.strokes, cells[FIRST_PASS.indexOf('e')], 'die erste Form bleibt, wie sie ist');
  for (const v of auto) {
    assert.notDeepEqual(v.strokes, first.strokes, 'jede Kopie ist verzogen');
    assert.equal(v.strokes.length, first.strokes.length);
  }
  assert.equal(JSON.stringify(cells), before, 'das Profil bleibt unverändert');
  // Gleiche Handschrift, gleiche Kopien
  assert.deepEqual(glyphTable({ cells }, ownTableOptions(DEFAULT_SETTINGS)).get('e').map((v) => v.strokes), table.get('e').map((v) => v.strokes));
});

test('Auto-Varianten: geschriebene Varianten haben Vorrang, Stärke folgt der Schwankung', () => {
  const cells = basisCells();
  const second = CELL_CHARS.indexOf('e', FIRST_PASS.length);
  cells[second] = [[[0.3, -0.2], [0.4, -0.05], [0.5, 0]]];
  const table = glyphTable({ cells }, ownTableOptions(DEFAULT_SETTINGS));
  const real = table.get('e').find((v) => v.cell === second);
  assert.equal(real.strokes, cells[second]);
  assert.ok(!real.auto);
  assert.equal(table.get('e').length, 4);
  assert.equal(table.get('e').filter((v) => v.auto).length, 2, 'nur die leeren Plätze');
  // Ohne Schwankung keine Kopien, mehr Schwankung verzieht stärker
  assert.equal(glyphTable({ cells }, ownTableOptions({ natural: 0 })).get('e').length, 2);
  assert.equal(glyphTable({ cells }).get('e').length, 2, 'ohne Angabe wie bisher');
  const spread = (natural) => {
    const [a, ...rest] = glyphTable({ cells: basisCells() }, ownTableOptions({ natural })).get('e');
    const d = (s, t) => s.flat().reduce((sum, [x, y], i) => sum + Math.hypot(x - t.flat()[i][0], y - t.flat()[i][1]), 0);
    return rest.reduce((sum, v) => sum + d(v.strokes, a.strokes), 0);
  };
  assert.ok(spread(1) > spread(0.25) * 2, 'Schwankung 100 % verzieht mehr als 25 %');
  // Nur die Basis: Zusatz-Durchgänge bleiben frei
  assert.ok(table.get('e').every((v) => v.cell < BASE_CELLS));
});

test('20 × „e“ nutzt mehrere Formen, auch wenn nur die Basis geschrieben ist', () => {
  const table = glyphTable({ cells: basisCells() }, ownTableOptions(DEFAULT_SETTINGS));
  const used = watchVariants(table, 'e');
  layoutText(Array.from({ length: 20 }, () => 'e').join(' '), table, OPTIONS);
  assert.ok(used.size >= 3, `${used.size} Formen`);
  // Ohne Auto-Varianten immer dieselbe
  const plain = glyphTable({ cells: basisCells() });
  const one = watchVariants(plain, 'e');
  layoutText(Array.from({ length: 20 }, () => 'e').join(' '), plain, OPTIONS);
  assert.equal(one.size, 1);
});

test('Agent: eigene Handschrift bekommt dieselben Auto-Varianten wie die App', async () => {
  const cells = basisCells();
  const profile = JSON.stringify({ app: 'handschrift', version: 1, cells });
  const text = 'eee nennen sehen, Seele';
  const r = await makeHandwriting({ text, profile, output: 'pdf' });
  const settings = { ...DEFAULT_SETTINGS, hand: 'own' };
  const pdf = (table) => {
    const layout = layoutText(text, table, layoutOptions(settings, null));
    return pagesToPdf(layout.pages, { paper: settings.paper, ink: inkRgb(settings.ink), layout });
  };
  assert.deepEqual(r.files[0].bytes, pdf(glyphTable({ cells }, ownTableOptions(settings))));
  assert.notDeepEqual(r.files[0].bytes, pdf(glyphTable({ cells })));
});
