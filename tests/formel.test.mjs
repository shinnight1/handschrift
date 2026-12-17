// Formeln (R33). Stufe 1: freiwillige Kästchengruppe „Mathe“ (√ π ≈ ≤ ≥ · ÷ ± ∞ Δ), gespeichert
// wie eigene Zeichen. Stufe 2: x^{2}, H_{2}O und {1}/{2} im Satz.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable, parseProfile, measureXHeight } from '../src/profile.js';
import { MATH, groupOf, isCustomChar } from '../src/charset.js';
import { layoutText, FORMATS } from '../src/layout.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { MM } from '../src/pdf.js';
import { makeHandwriting } from '../agent/make.mjs';

const fonts = await loadFonts();
const own = (custom = {}) => glyphTable({ ...presetProfile('print', fonts), custom });

const XH = 3.2 * MM;
const BASELINE = (22 + 9) * MM; // erste Zeile auf A4
const set = (text, table) => layoutText(text, table, { format: FORMATS.a4, natural: 0 });

// Umriss der Striche in x-Höhen, Höhe über der Grundlinie positiv
function ink(strokes) {
  const pts = strokes.flatMap((s) => s.points);
  const xs = pts.map(([x]) => x);
  const hs = pts.map(([, y]) => (BASELINE - y) / XH);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...hs), bottom: Math.min(...hs) };
}

// ---- Stufe 1: Mathe-Zeichen als freiwillige Gruppe ----

// Wie man sie in ihr Kästchen schreibt (Kästchen-Einheiten, Grundlinie bei 0, oben negativ)
const MATH_CELLS = {
  '√': [[[0.10, -0.25], [0.16, -0.20], [0.24, 0], [0.36, -0.62], [0.62, -0.62]]],
  'π': [[[0.12, -0.36], [0.56, -0.38]], [[0.24, -0.37], [0.22, 0]], [[0.44, -0.37], [0.48, 0]]],
  '≤': [[[0.50, -0.50], [0.15, -0.36], [0.50, -0.22]], [[0.15, -0.10], [0.50, -0.10]]],
  '·': [[[0.30, -0.18], [0.31, -0.19]]],
};

test('Mathe: Gruppe mit √ π ≈ ≤ ≥ · ÷ ± ∞ Δ, gespeichert wie eigene Zeichen', () => {
  assert.deepEqual(MATH, [...'√π≈≤≥·÷±∞Δ']);
  for (const c of MATH) {
    assert.equal(groupOf(c)?.id, 'math', c);
    assert.ok(isCustomChar(c), `${c} geht als eigenes Zeichen`);
  }
  const parsed = parseProfile({ app: 'handschrift', version: 1, cells: {}, custom: MATH_CELLS });
  assert.deepEqual(Object.keys(parsed.custom).sort(), Object.keys(MATH_CELLS).sort());
});

test('Mathe: geschriebene Zeichen stehen so hoch wie im Kästchen, ohne sie fehlen sie', () => {
  assert.deepEqual(set('a ≤ b · π', own()).missing, ['≤', '·', 'π']);
  const table = own(MATH_CELLS);
  const r = set('2 · 3 ≤ π √2', table);
  assert.deepEqual([r.missing, r.approx], [[], []]);
  // Der Malpunkt bleibt auf halber Höhe, wo er geschrieben ist, statt auf die Grundlinie zu rutschen
  const xh = measureXHeight(table);
  const dot = ink(set('·', table).pages[0].strokes);
  assert.ok(Math.abs(dot.bottom - 0.18 / xh) < 0.1, JSON.stringify({ dot, want: 0.18 / xh }));
});

test('Agent: Profil mit π und √ setzt die Formel ohne Lücke', async () => {
  const { cells } = presetProfile('print', fonts);
  const profile = { app: 'handschrift', version: 1, cells, custom: MATH_CELLS };
  const r = await makeHandwriting({ text: 'U = 2 · π · r, √2', profile, output: 'pdf' });
  assert.deepEqual(r.missing, []);
});
