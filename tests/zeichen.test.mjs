// Zeichen, die aus vorhandenen Strichen gebaut werden (R37): ² und ₂ aus Ziffern, • aus „.“,
// ° aus „o“, → aus „-“ mit Spitze, ½ aus 1 / 2. Für die eigene und die fertigen Handschriften.
// Akzente (R44): é aus e und dem Akzent-Kästchen ´.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable, parseProfile } from '../src/profile.js';
import { LOWER, UPPER, ACCENTS, groupOf, accentsOf } from '../src/charset.js';
import { handoffLink, readHandoff } from '../src/handoff.js';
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

// ---- Akzente (R44): é aus e und ´ ----

// Akzente, wie man sie in ihr Kästchen schreibt: zu groß und irgendwo, der Satz rückt sie zurecht
const ACCENT_CELLS = {
  '´': [[[0.33, -0.30], [0.50, -0.58]]],
  '`': [[[0.33, -0.58], [0.50, -0.30]]],
  '^': [[[0.26, -0.30], [0.38, -0.56], [0.50, -0.30]]],
  '~': [[[0.22, -0.40], [0.30, -0.48], [0.40, -0.42], [0.48, -0.36], [0.56, -0.44]]],
  '¨': [[[0.30, -0.45], [0.31, -0.46]], [[0.46, -0.45], [0.47, -0.46]]],
  '¸': [[[0.38, -0.02], [0.40, 0.04], [0.46, 0.07], [0.42, 0.12], [0.35, 0.13]]],
  'ˇ': [[[0.26, -0.56], [0.38, -0.30], [0.50, -0.56]]],
};

test('Akzente: é aus e und ´, ñ aus n und ~, ç mit Cedille; gemeldet wird nichts', () => {
  const table = own(ACCENT_CELLS);
  const r = set('José año garçon naïve Škoda Ǘ q\u0303', table);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.approx, []);
  // é: die Striche von e und dazu der Akzent
  const strokes = (t) => set(t, table).pages[0].strokes.length;
  assert.equal(strokes('é'), strokes('e') + 1);
  assert.equal(strokes('ǘ'), strokes('u') + 3, 'zwei Akzente übereinander');
  // Ohne die Akzent-Kästchen wie bisher: ohne Akzent gesetzt und gemeldet
  assert.deepEqual(set('José año', own()).approx, ['é', 'ñ']);
});

test('Akzente: über der Mitte des Buchstabens mit Luft, Cedille unter der Grundlinie, i ohne Punkt', () => {
  const table = own(ACCENT_CELLS);
  const pageOf = (t) => set(t, table).pages[0].strokes;
  const e = ink(pageOf('e'));
  const all = pageOf('é');
  const accent = ink(all.slice(-1));
  assert.ok(accent.bottom > e.top + 0.08 && accent.top < e.top + 0.75, `über dem e: ${JSON.stringify({ e, accent })}`);
  assert.ok(accent.top - accent.bottom <= 0.46, 'zu groß geschriebene Akzente werden kleiner');
  const centre = (b) => (b.left + b.right) / 2;
  assert.ok(Math.abs(centre(accent) - centre(e)) < 0.25 * XH, 'mittig');
  // Großbuchstaben: Akzent flacher, aber über dem Buchstaben
  const E = ink(pageOf('E'));
  const acute = ink(pageOf('É').slice(-1));
  assert.ok(acute.bottom > E.top && acute.top - acute.bottom <= 0.37, JSON.stringify(acute));
  // Cedille unten am c
  const cedilla = ink(pageOf('ç').slice(-1));
  assert.ok(cedilla.top <= 0.05 && cedilla.bottom < -0.2, JSON.stringify(cedilla));
  // í: der Punkt des i fällt weg, der Akzent kommt dazu
  assert.equal(pageOf('í').length, pageOf('i').length);
  // Eigenes Kästchen für é hat Vorrang vor e + ´
  const mine = [[[0.1, -0.1], [0.2, -0.2]], [[0.1, -0.3], [0.2, -0.3]], [[0.15, -0.4], [0.16, -0.41]], [[0.1, 0], [0.2, 0]]];
  assert.equal(set('é', own({ ...ACCENT_CELLS, é: mine })).pages[0].strokes.length, 4);
});

test('Akzente: fertige Handschriften setzen ć, ś, š aus ihren eigenen Akzenten (ˇ aus ^)', () => {
  for (const p of PRESETS) {
    const r = set('Ćwiczenie śnieg Škoda čeština ž ř ĉ ş', preset(p.id));
    assert.deepEqual([r.missing, r.approx], [[], []], p.id);
  }
});

test('Akzente: welche Kästchen ein Buchstabe braucht, und die Gruppe im Profil', () => {
  assert.deepEqual(accentsOf('é'), ['´']);
  assert.deepEqual(accentsOf('ǘ'), ['¨', '´']);
  assert.deepEqual(accentsOf('Ç'), ['¸']);
  assert.equal(accentsOf('ğ'), null, 'Breve gibt es nicht als Kästchen');
  assert.equal(accentsOf('e'), null);
  assert.deepEqual(ACCENTS, [...'´`^~¨¸ˇ']);
  for (const a of ACCENTS) assert.equal(groupOf(a)?.id, 'accents');
  // Gespeichert wie eigene Zeichen: Datei, Mitnehmen-Link und Abgleich kennen sie schon
  const parsed = parseProfile({ app: 'handschrift', version: 1, cells: {}, custom: ACCENT_CELLS });
  assert.deepEqual(Object.keys(parsed.custom).sort(), Object.keys(ACCENT_CELLS).sort());
});

test('Agent: Profil mit Akzenten setzt José ohne Meldung, Mitnehmen-Link behält sie', async () => {
  const { cells } = presetProfile('print', fonts);
  const profile = { app: 'handschrift', version: 1, cells, custom: { '´': ACCENT_CELLS['´'] } };
  const r = await makeHandwriting({ text: 'José', profile, output: 'pdf' });
  assert.deepEqual([r.missing, r.approx], [[], []]);
  const without = await makeHandwriting({ text: 'José', profile: { ...profile, custom: {} }, output: 'pdf' });
  assert.deepEqual(without.approx, ['é']);
  const link = await handoffLink({ cells: {}, custom: { '´': ACCENT_CELLS['´'] }, text: 'José' }, 'https://siebwrite.de/app/');
  const back = await readHandoff(link.slice(link.indexOf('#')));
  assert.equal(back.custom['´'].length, 1);
});
