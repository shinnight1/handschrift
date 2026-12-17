// Zeichen, die aus vorhandenen Strichen gebaut werden (R37): ² und ₂ aus Ziffern, • aus „.“,
// ° aus „o“, → aus „-“ mit Spitze, ½ aus 1 / 2. Für die eigene und die fertigen Handschriften.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable } from '../src/profile.js';
import { LOWER, UPPER } from '../src/charset.js';
import { layoutText, missingChars, FORMATS } from '../src/layout.js';
import { presetProfile, loadFonts, PRESETS } from '../src/presets.js';
import { MM } from '../src/pdf.js';
import { makeHandwriting } from '../agent/make.mjs';

const fonts = await loadFonts();
// Eigene Handschrift ohne Sonderzeichen: die Kästchen der Druckschrift, ohne deren eigene Zeichen
const own = (custom = {}) => glyphTable({ ...presetProfile('print', fonts), custom });
const preset = (id) => glyphTable(presetProfile(id, fonts), { snap: 0 });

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
const inkOf = (text, table) => ink(set(text, table).pages[0].strokes);

const BUILT = '⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉•°→½';

test('Gebaute Zeichen fehlen weder der eigenen noch einer fertigen Handschrift', () => {
  for (const [name, table] of [['eigene', own()], ...PRESETS.map((p) => [p.id, preset(p.id)])]) {
    const r = set(`CO₂ H₂O x² m³ 10⁴ 90° 20 °C • Punkt a → b ½ ${BUILT}`, table);
    assert.deepEqual(r.missing, [], name);
    assert.deepEqual(r.approx, [], `${name}: nicht „ohne Akzent“`);
    assert.deepEqual(missingChars(BUILT, table), [], `${name}: missingChars wie der Satz`);
  }
});

test('² und ₂: kleiner, höher bzw. tiefer als die Ziffer', () => {
  const table = own();
  const two = inkOf('2', table);
  const sup = inkOf('²', table);
  const sub = inkOf('₂', table);
  const h = (b) => b.top - b.bottom;
  assert.ok(Math.abs(h(sup) / h(two) - 0.6) < 0.02, `Höhe ${h(sup) / h(two)}`);
  assert.ok(Math.abs(h(sub) / h(two) - 0.6) < 0.02);
  assert.ok(sup.bottom > 0.4 && sup.top > two.top - 0.05 && sup.top < two.top + 0.3, JSON.stringify(sup));
  assert.ok(sub.bottom < -0.15 && sub.top < two.top * 0.6, JSON.stringify(sub));
  // Steht die Ziffer schon als eigenes Kästchen da, gilt das eigene
  const mine = [[[0.1, -0.5], [0.2, -0.6]], [[0.1, -0.4], [0.2, -0.4]], [[0.3, -0.5], [0.3, -0.45]]];
  assert.equal(set('²', own({ '²': mine })).pages[0].strokes.length, 3);
});

test('• auf halber x-Höhe und gefüllt, ° oben an den Ziffern, → mit Spitze, ½ aus drei Teilen', () => {
  const table = own();
  const dot = inkOf('•', table);
  const mid = (dot.top + dot.bottom) / 2;
  assert.ok(Math.abs(mid - 0.5) < 0.08, `Mitte ${mid}`);
  assert.ok(dot.top - dot.bottom > 0.25 && dot.top - dot.bottom < 0.45, 'etwa ein Drittel der x-Höhe');
  assert.ok(set('•', table).pages[0].strokes[0].points.length > 20, 'eine Spirale, kein Strichlein');

  const ring = inkOf('°', table);
  const digit = inkOf('0', table);
  assert.ok(Math.abs(ring.top - digit.top) < 0.12 && ring.bottom > 0.8, JSON.stringify({ ring, digit }));

  const dash = set('-', table).pages[0].strokes;
  const arrow = set('→', table).pages[0].strokes;
  assert.equal(arrow.length, dash.length + 1, 'Strich plus Spitze');
  const a = ink(arrow);
  assert.ok(a.right - a.left > 1.3 * XH && a.right - a.left > 2 * (ink(dash).right - ink(dash).left), 'länger als der Bindestrich');

  const parts = ['1', '/', '2'].map((c) => set(c, table).pages[0].strokes.length);
  assert.equal(set('½', table).pages[0].strokes.length, parts[0] + parts[1] + parts[2]);
  const half = inkOf('½', table);
  assert.ok(half.top < inkOf('/', table).top + 0.3, 'nicht höher als ein Schrägstrich');
});

test('Ohne Grundzeichen bleibt das gebaute Zeichen eine Lücke', () => {
  // nur Buchstaben (die ersten Kästchen), kein „-“ und keine Ziffern
  const { cells } = presetProfile('print', fonts);
  const letters = glyphTable({ cells: Object.fromEntries(Object.entries(cells).filter(([k]) => Number(k) < LOWER.length + UPPER.length)), custom: {} });
  assert.deepEqual(set('→ ²', letters).missing, ['→', '²']);
});

test('Agent: CO₂ und → auch mit fertiger Handschrift ohne Lücke', async () => {
  for (const hand of ['print', 'cursive']) {
    const r = await makeHandwriting({ text: 'CO₂ → H₂O, 20 °C, • Punkt', hand, output: 'pdf' });
    assert.deepEqual(r.missing, [], hand);
  }
});
