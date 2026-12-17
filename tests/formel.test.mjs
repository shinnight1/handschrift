// Formeln (R33). Stufe 1: freiwillige Kästchengruppe „Mathe“ (√ π ≈ ≤ ≥ · ÷ ± ∞ Δ), gespeichert
// wie eigene Zeichen. Stufe 2: x^{2}, H_{2}O und {1}/{2} im Satz.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable, parseProfile, measureXHeight } from '../src/profile.js';
import { MATH, groupOf, isCustomChar } from '../src/charset.js';
import { layoutText, layoutBox, missingChars, FORMATS } from '../src/layout.js';
import { presetProfile, loadFonts, PRESETS } from '../src/presets.js';
import { stripMarkdown } from '../src/plaintext.js';
import { textLink, readTextLink } from '../src/textlink.js';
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

// ---- Stufe 2: hoch, tief, Bruch ----

const strokesOf = (text, table) => set(text, table).pages[0].strokes;
const count = (text, table) => strokesOf(text, table).length;
// Tabelle ohne bestimmte Zeichen: zeigt, ob ein Zeichen als Zeichen gesetzt wird
const without = (chars) => {
  const t = own();
  for (const c of chars) t.delete(c);
  return t;
};

test('Formeln: kein Fehlalarm in normalem Text, „/“, „^“ und „_“ bleiben Zeichen', () => {
  const plain = [
    'km/h', 'und/oder', '24/7', '17.12.2026', '12/24/2026', '2026-12-17', 'max_muster@web.de', 'snake_case',
    '__init__.py', 'x^2', 'a_b', '{a}/b', 'a/{b}', '{a} / {b}', '^{', '_{}', '{}/{}', 'f(x)=x^2/2',
  ];
  const table = own();
  for (const t of plain) {
    // Jedes Zeichen steht da, mit seinen Strichen, wie einzeln gesetzt
    const each = [...t].filter((c) => c !== ' ').reduce((sum, c) => sum + count(c, table), 0);
    assert.equal(count(t, table), each, t);
    // Fehlt der Handschrift „/“, „^“, „_“ oder eine Klammer, meldet der Satz es auch hier
    const lacking = without(['/', '^', '_', '{', '}']);
    const want = [...new Set([...t].filter((c) => '/^_{}'.includes(c)))];
    assert.deepEqual(set(t, lacking).missing.sort(), want.sort(), t);
    assert.deepEqual(missingChars(t, lacking).sort(), want.sort(), `${t}: missingChars wie der Satz`);
  }
  // x^2 bleibt auf der Zeile: die 2 sitzt auf der Grundlinie
  assert.ok(Math.abs(ink(strokesOf('x^2', table).slice(-count('2', table))).bottom) < 0.1);
});

test('Formeln: x^{2} hoch wie ², H_{2}O tief wie ₂, ohne dass die Klammern fehlen', () => {
  const table = without(['^', '_', '{', '}']);
  const r = set('x^{2} + y^{2} = r^{2}, H_{2}O, a_{n+1}, e^{x_{1}}', table);
  assert.deepEqual([r.missing, r.approx], [[], []]);
  const two = count('2', table);
  const sup = ink(strokesOf('x^{2}', table).slice(-two));
  const built = ink(strokesOf('²', table));
  assert.ok(Math.abs(sup.bottom - built.bottom) < 0.05 && Math.abs(sup.top - built.top) < 0.05, JSON.stringify({ sup, built }));
  const normal = ink(strokesOf('2', table));
  assert.ok(Math.abs((sup.top - sup.bottom) / (normal.top - normal.bottom) - 0.6) < 0.03);
  // H_{2}O: die 2 tiefer, das O danach wieder auf der Grundlinie
  const all = strokesOf('H_{2}O', table);
  const h = count('H', table);
  const sub = ink(all.slice(h, h + two));
  const o = ink(all.slice(h + two));
  assert.ok(sub.bottom < -0.15 && sub.top < normal.top * 0.6, JSON.stringify(sub));
  assert.ok(Math.abs(o.bottom) < 0.1, JSON.stringify(o));
  // Was in der Formel fehlt, fehlt wie sonst auch
  assert.deepEqual(set('x^{7}', without(['7'])).missing, ['7']);
});

test('Formeln: {1}/{2} als Bruch, Zähler und Nenner mittig über und unter dem gezogenen Strich', () => {
  const table = without(['/', '{', '}']);
  const all = strokesOf('{1}/{2}', table);
  const [n1, nd, n2] = [count('1', table), count('-', table), count('2', table)];
  assert.equal(all.length, n1 + nd + n2, 'Zähler, Bindestrich als Bruchstrich, Nenner');
  const num = ink(all.slice(0, n1));
  const bar = ink(all.slice(n1, n1 + nd));
  const den = ink(all.slice(n1 + nd));
  assert.ok(num.bottom > bar.top && den.top < bar.bottom, JSON.stringify({ num, bar, den }));
  const mid = (bar.top + bar.bottom) / 2;
  assert.ok(mid > 0.3 && mid < 0.8, `Bruchstrich auf Minushöhe: ${mid}`);
  const centre = (b) => (b.left + b.right) / 2;
  assert.ok(Math.abs(centre(num) - centre(bar)) < 0.15 * XH && Math.abs(centre(den) - centre(bar)) < 0.15 * XH);
  assert.ok(bar.right - bar.left >= Math.max(num.right - num.left, den.right - den.left), 'so breit wie Zähler und Nenner');
  const two = ink(strokesOf('2', table));
  assert.ok(Math.abs((den.top - den.bottom) / (two.top - two.bottom) - 0.7) < 0.03, 'Nenner 0,7-fach');
  // Leerzeichen im Bruch: ein Wort, der ganze Zähler steht über dem Strich
  const sum = strokesOf('{a + b}/{2}', table);
  const head = count('a', table) + count('+', table) + count('b', table);
  assert.ok(ink(sum.slice(0, head)).bottom > ink(sum.slice(head, head + nd)).top);
  // Ohne Bindestrich zieht der Satz einen geraden Strich
  const noDash = without(['/', '{', '}', '-']);
  const r = set('{1}/{2}', noDash);
  assert.deepEqual(r.missing, []);
  assert.equal(r.pages[0].strokes.length, n1 + 1 + n2);
  // Gemischte Zahl und Bruch in der Hochzahl
  assert.deepEqual(set('3{1}/{4} und e^{{1}/{2}}', table).missing, []);
});

test('Formeln: eine Formel bricht nicht um, auch im schmalen Feld', () => {
  const table = own();
  const box = { x: 0, y: 0, w: 22 * MM, h: 40 * MM, rules: [] };
  const r = layoutBox('{a + b + c}/{2}', table, box, { natural: 0 });
  assert.equal(r.lines, 1);
  assert.deepEqual(r.missing, []);
});

test('Formeln: fertige Handschriften setzen hoch, tief und Brüche ohne Lücke', () => {
  for (const p of PRESETS) {
    const t = glyphTable(presetProfile(p.id, fonts), { snap: 0 });
    const r = set('E = mc^{2}, H_{2}SO_{4}, {1}/{2} + {a + b}/{c}', t);
    assert.deepEqual([r.missing, r.approx], [[], []], p.id);
  }
});

test('Formeln: Chat-Text, Text-Link und Agent lassen die Schreibweise stehen', async () => {
  const text = 'x^{2} H_{2}O (a+b)_{1} und (c)_{2}, {1}/{2} und _{3}';
  assert.equal(stripMarkdown(text).text, text);
  assert.equal(readTextLink(textLink({ text }).replace(/^[^#]*/, '')).text, text);
  const { cells } = presetProfile('print', fonts);
  const r = await makeHandwriting({ text: 'CO_{2}, x^{2}, {1}/{2}', profile: { app: 'handschrift', version: 1, cells }, output: 'pdf' });
  assert.deepEqual(r.missing, []);
});
