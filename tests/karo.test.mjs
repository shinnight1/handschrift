// Kariertes Papier (R24): Das Karo läuft durch die erste Grundlinie, der Zeilenabstand rastet
// auf 5, 10 oder 15 mm ein. So sitzt jede Zeile auf einer Karolinie, in jedem Format.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FIRST_PASS } from '../src/charset.js';
import { glyphTable } from '../src/profile.js';
import { layoutText, FORMATS } from '../src/layout.js';
import { DEFAULT_SETTINGS, GRID_SPACINGS, cleanSettings, lineSpacing, layoutOptions, settleGrid } from '../src/compose.js';
import { paperLines, GRID_STEP } from '../src/render.js';
import { MM } from '../src/pdf.js';
import { makeHandwriting } from '../agent/make.mjs';

const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]]])) });

test('Karo: Zeilenabstand rastet auf 5, 10 und 15 mm ein, die anderen Papiere bleiben', () => {
  assert.deepEqual(GRID_SPACINGS, [5, 10, 15]);
  const grid = (lines) => lineSpacing({ paper: 'grid', lines });
  assert.deepEqual([5, 6, 7.4, 7.6, 9, 12.4, 12.6, 14, 15].map(grid), [5, 5, 5, 10, 10, 10, 15, 15, 15]);
  assert.equal(lineSpacing({ paper: 'blank', lines: 9 }), 9, 'leeres Papier: wie eingestellt');
  assert.equal(lineSpacing({ paper: 'lined', lines: 9 }), 8.7, 'liniert: der Linienabstand');
  assert.equal(lineSpacing({ ...DEFAULT_SETTINGS, paper: 'grid' }), 10, 'Standard 9 mm wird auf Karo 10 mm');
  // 5 und 15 mm aus dem Speicher bleiben stehen
  assert.equal(cleanSettings({ lines: 5 }).lines, 5);
  assert.equal(cleanSettings({ lines: 15 }).lines, 15);
  assert.equal(cleanSettings({ lines: 40 }).lines, 15);
});

test('Karo aus dem Speicher von vor dem Einrasten: die Schrift schrumpft einmal mit, wenn die Zeilen sonst ineinanderliefen', () => {
  // 7 mm mit 3,2 mm Schrift rastet auf 5 mm ein: Die Schrift schrumpft im selben Verhältnis
  const old = { ...DEFAULT_SETTINGS, paper: 'grid', lines: 7, size: 3.2 };
  const settled = settleGrid(old);
  assert.deepEqual([settled.lines, settled.size], [5, 2.3]);
  assert.equal(settleGrid(settled), settled, 'danach ändert sich nichts mehr');
  // Wo nichts überlappt, bleibt alles, wie es ist: weiter auseinander, schon kleine Schrift, kein Karo
  for (const s of [
    { ...DEFAULT_SETTINGS, paper: 'grid', lines: 9, size: 3.7 },
    { ...DEFAULT_SETTINGS, paper: 'grid', lines: 7, size: 2.2 },
    { ...DEFAULT_SETTINGS, paper: 'grid', lines: 11, size: 3.2 },
    { ...DEFAULT_SETTINGS, paper: 'blank', lines: 7, size: 3.2 },
  ]) assert.equal(settleGrid(s), s, JSON.stringify(s));
});

test('Karo: alle Grundlinien liegen auf Karolinien, in jedem Format und Zeilenabstand', () => {
  const text = Array.from({ length: 200 }, (_, i) => `Zeile ${i}`).join('\n');
  for (const format of Object.keys(FORMATS)) {
    for (const lines of [6, 9, 10, 13, 14]) {
      const settings = { ...DEFAULT_SETTINGS, paper: 'grid', format, lines };
      const layout = layoutText(text, table, { ...layoutOptions(settings, null), natural: 0 });
      assert.ok(layout.pages.length > 1, 'mehrere Seiten');
      const page = layout.pages[0];
      const rows = paperLines(page, 'grid', layout).filter(([, y1, , y2]) => y1 === y2).map(([, y]) => y);
      // Karo im Abstand von 5 mm, über die ganze Seite
      assert.ok(rows[0] > 0 && rows[0] <= GRID_STEP + 1e-9, `${format}: erste Linie bei ${rows[0]}`);
      assert.ok(page.height - rows[rows.length - 1] <= GRID_STEP + 1e-9, `${format}: Karo bis unten`);
      for (let i = 1; i < rows.length; i++) assert.ok(Math.abs(rows[i] - rows[i - 1] - 5 * MM) < 1e-9);
      // Jede Grundlinie der Seite (top + k · Zeilenabstand) trifft eine Karolinie
      for (let k = 1; k <= layout.linesPerPage; k++) {
        const baseline = layout.top + k * layout.lineHeight;
        const off = Math.min(...rows.map((y) => Math.abs(y - baseline)));
        assert.ok(off < 1e-6, `${format}, ${lines} mm: Zeile ${k} liegt ${(off / MM).toFixed(2)} mm neben dem Karo`);
      }
      // Ohne Schwankung endet jeder Strich (er geht bis y = 0 im Kästchen) auf einer Karolinie,
      // auch auf Seite 2
      for (const p of layout.pages.slice(0, 2)) {
        for (const st of p.strokes) {
          const y = Math.max(...st.points.map((pt) => pt[1]));
          const nearest = Math.min(...rows.map((r) => Math.abs(r - y)));
          assert.ok(nearest < 0.01, `${format}: Strich endet ${nearest} pt neben dem Karo`);
        }
      }
    }
  }
});

test('Karo im Agenten: gleiches Einrasten, Schrift wächst mit dem Abstand', async () => {
  const r = await makeHandwriting({ text: 'Mathe auf Karo', hand: 'print', paper: 'kariert', output: 'pdf' });
  // Standard: 9 mm → 10 mm; die Schrift wächst wie beim Wechsel des Papiers in der App
  assert.equal(r.settings.paper, 'grid');
  assert.equal(r.settings.size, 3.7);
});
