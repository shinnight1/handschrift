// Karteikarten (R31): Karten aus „vorn = hinten“ und aus Exporten von Anki und Quizlet, je Karte
// zwei Seiten mittig gesetzt, Druckbogen A4 mit vier A6-Karten und Schnittmarken. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseCards, cardPages, cardSheetPdf, CARD_FORMATS, SHEET } from '../src/cards.js';
import { FORMATS } from '../src/layout.js';
import { MM } from '../src/pdf.js';
import { pagesToPdf, pagesToGoodNotes } from '../src/render.js';
import { cleanSettings, DEFAULT_SETTINGS, layoutOptions } from '../src/compose.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { readStoredZip } from '../src/goodnotes/zip.js';

const SHAPE = [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]];
const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, SHAPE])) });
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const xs = (strokes) => strokes.flatMap((st) => st.points.map(([x]) => x));
const ys = (strokes) => strokes.flatMap((st) => st.points.map(([, y]) => y));
const options = (over = {}) => ({ ...layoutOptions({ ...DEFAULT_SETTINGS, natural: 0 }, null), format: FORMATS['a6-landscape'], ruled: true, ...over });

test('Karten lesen: vorn = hinten, je Zeile eine, leere Zeilen zählen nicht', () => {
  assert.deepEqual(parseCards('la mer = das Meer\n\n  le ciel=der Himmel  \r\nnur vorn\n'), [
    { front: 'la mer', back: 'das Meer' },
    { front: 'le ciel', back: 'der Himmel' },
    { front: 'nur vorn', back: '' },
  ]);
  // Erstes „=“ trennt; „==Textmarker==“ und „\\=“ trennen nicht
  assert.deepEqual(parseCards('Energie = E = mc^{2}'), [{ front: 'Energie', back: 'E = mc^{2}' }]);
  assert.deepEqual(parseCards('==wichtig== = ==important=='), [{ front: '==wichtig==', back: '==important==' }]);
  assert.deepEqual(parseCards('1 + 1 \\= 2 = eins und eins'), [{ front: '1 + 1 \\= 2', back: 'eins und eins' }]);
  assert.deepEqual(parseCards(''), []);
  assert.deepEqual(parseCards('\n  \n'), []);
});

test('Export aus Quizlet und Anki: Tab trennt, Kopfzeilen, Anführungszeichen und HTML', () => {
  // Quizlet: Begriff, Tab, Definition, je Zeile eine Karte
  assert.deepEqual(parseCards('la mer\tdas Meer\nle ciel\tder Himmel = Luft'), [
    { front: 'la mer', back: 'das Meer' },
    { front: 'le ciel', back: 'der Himmel = Luft' },
  ]);
  // Anki „Notizen als Text“ mit HTML, Spalten für GUID und Notiztyp, Feld über zwei Zeilen
  const anki = [
    '#separator:tab',
    '#html:true',
    '#guid column:1',
    '#notetype column:2',
    'aB3$x\tBasic\tla mer\tdas Meer<br>(die See)',
    'Q9!z\tBasic\t"le ""ciel""\nim Wind"\t<div>der Himmel</div><div>&amp; die Luft</div>',
    'Zz1\tBasic\t{{c1::Paris::Stadt}} ist die Hauptstadt\t[sound:paris.mp3]Frankreich&nbsp;',
  ].join('\n');
  assert.deepEqual(parseCards(anki), [
    { front: 'la mer', back: 'das Meer\n(die See)' },
    { front: 'le "ciel"\nim Wind', back: 'der Himmel\n& die Luft' },
    { front: 'Paris ist die Hauptstadt', back: 'Frankreich' },
  ]);
  // Windows-Zeilenenden und ein Feld ohne Rückseite
  assert.deepEqual(parseCards('eins\tone\r\nzwei\t\r\n'), [{ front: 'eins', back: 'one' }, { front: 'zwei', back: '' }]);
});

test('Eigene Karten mit „=“ und Zeilen aus Quizlet gemischt; nur Ankis Kopfzeilen fallen weg', () => {
  // Ein Tab irgendwo macht aus den Zeilen mit „=“ keine Karten ohne Rückseite
  assert.deepEqual(parseCards('la mer = das Meer\nle ciel\tder Himmel\n\nle vent = der Wind'), [
    { front: 'la mer', back: 'das Meer' },
    { front: 'le ciel', back: 'der Himmel' },
    { front: 'le vent', back: 'der Wind' },
  ]);
  // Ein Anführungszeichen am Anfang ohne passendes Ende ist ein Zeichen, kein Feld über alle Zeilen
  assert.deepEqual(parseCards('"Hallo\tHello\nla mer\tthe sea'), [{ front: '"Hallo', back: 'Hello' }, { front: 'la mer', back: 'the sea' }]);
  assert.deepEqual(parseCards('"to be" or not\tSein'), [{ front: '"to be" or not', back: 'Sein' }]);
  // Aus einer Tabelle kopiert: Zelle mit Zeilenumbruch in Anführungszeichen
  assert.deepEqual(parseCards('"eins\nzwei"\tone, two\ndrei = three'), [{ front: 'eins\nzwei', back: 'one, two' }, { front: 'drei', back: 'three' }]);
  // Eigene Zeilen mit „#“ und Doppelpunkt bleiben Karten
  assert.deepEqual(parseCards('#Lektion: 3\nHund = dog\n#Thema:Tiere = topic'), [
    { front: '#Lektion: 3', back: '' },
    { front: 'Hund', back: 'dog' },
    { front: '#Thema:Tiere', back: 'topic' },
  ]);
  // Anki ohne HTML: Lücken und Ton fallen trotzdem weg; mit Kopfzeilen trennt nur der Tab
  assert.deepEqual(parseCards('#separator:tab\n#html:false\n{{c1::Paris}} ist die Hauptstadt\t\n[sound:a.mp3]E = mc^{2}\tEinstein'), [
    { front: 'Paris ist die Hauptstadt', back: '' },
    { front: 'E = mc^{2}', back: 'Einstein' },
  ]);
});

test('Je Karte zwei Seiten im Kartenformat, Text waagrecht und senkrecht in der Mitte', () => {
  const format = FORMATS['a6-landscape'];
  const res = cardPages(parseCards('mer = Meer\nciel = Himmel'), table, options({ ruled: false }));
  assert.equal(res.pages.length, 4);
  assert.deepEqual(res.pages.map((p) => [p.card, p.side]), [[1, 'front'], [1, 'back'], [2, 'front'], [2, 'back']]);
  for (const page of res.pages) {
    assert.equal(page.width, format.width);
    assert.equal(page.height, format.height);
    assert.ok(page.strokes.length > 0);
    const x = xs(page.strokes);
    const y = ys(page.strokes);
    const box = { left: format.margins.left * MM, right: format.width - format.margins.right * MM, top: format.margins.top * MM, bottom: format.height - format.margins.bottom * MM };
    // mittig zwischen den Rändern (Schwankung aus, ein Wort): auf wenige Millimeter
    assert.ok(Math.abs((Math.min(...x) + Math.max(...x)) / 2 - (box.left + box.right) / 2) < 3 * MM, `waagrecht: ${Math.min(...x)}–${Math.max(...x)}`);
    assert.ok(Math.abs((Math.min(...y) + Math.max(...y)) / 2 - (box.top + box.bottom) / 2) < 6 * MM, `senkrecht: ${Math.min(...y)}–${Math.max(...y)}`);
  }
  assert.deepEqual(res.overflow, []);
  // Andere Rückseite: Vorderseite bleibt dieselbe (Zufall am Text, nicht an der Nummer)
  const again = cardPages(parseCards('neu = new\nmer = anders'), table, options({ ruled: false }));
  assert.deepEqual(again.pages[2].strokes, res.pages[0].strokes);
});

test('Liniertes Papier: Text auf den Linien, die render.js zeichnet, auf den mittleren', () => {
  const res = cardPages([{ front: 'mer', back: '' }], table, options());
  const lineHeight = res.lineHeight;
  assert.ok(Math.abs(lineHeight - 8.7 * MM) < 0.01, 'liniert breit: 8,7 mm');
  const baseline = Math.max(...ys(res.pages[0].strokes));
  const k = (baseline - res.top) / lineHeight;
  assert.ok(Math.abs(k - Math.round(k)) < 0.05, `Grundlinie ${baseline} liegt auf einer Linie (k = ${k})`);
  // zehn Linien auf A6 quer, eine Zeile Text: auf der fünften oder sechsten
  assert.ok(Math.round(k) >= 4 && Math.round(k) <= 6, `Zeile ${Math.round(k)}`);
  assert.deepEqual(res.pages[1].strokes, [], 'leere Rückseite');
});

test('Zu viel Text: kleiner, und was auch klein nicht passt, steht in overflow', () => {
  const long = Array.from({ length: 120 }, () => 'wort').join(' ');
  const blank = options({ format: FORMATS['a7-landscape'], ruled: false });
  const res = cardPages([{ front: 'kurz', back: long }, { front: long + long + long + long, back: 'x' }], table, blank);
  assert.deepEqual(res.overflow, [{ card: 2, side: 'front' }]);
  // Auf Linien bleibt die Zahl der Zeilen: Dort läuft schon der kürzere Text über
  assert.deepEqual(cardPages([{ front: 'kurz', back: long }], table, { ...blank, ruled: true }).overflow, [{ card: 1, side: 'back' }]);
});

test('Zwischenspeicher: gleiche Karten werden nicht neu gesetzt, neue Einstellungen schon', () => {
  const cache = {};
  const a = cardPages([{ front: 'mer', back: 'Meer' }], table, options(), cache);
  const b = cardPages([{ front: 'mer', back: 'Meer' }, { front: 'ciel', back: 'Himmel' }], table, options(), cache);
  assert.equal(b.pages[0].strokes, a.pages[0].strokes, 'dasselbe Objekt');
  const c = cardPages([{ front: 'mer', back: 'Meer' }], table, options({ seed: 2 }), cache);
  assert.notEqual(c.pages[0].strokes, a.pages[0].strokes);
});

test('Druckbogen: A4 quer, je Bogen erst vier Vorderseiten, dann vier Rückseiten gespiegelt, Schnittmarken', () => {
  const cards = parseCards('a = 1\nb = 2\nc = 3\nd = 4\ne = 5');
  const res = cardPages(cards, table, options());
  const pdf = latin1(cardSheetPdf(res.pages, { paper: 'lined', layout: res }));
  const boxes = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(boxes.length, 4, 'fünf Karten: zwei Bögen mit Vorder- und Rückseite');
  for (const [w, h] of boxes) assert.deepEqual([w, h], [SHEET.width, SHEET.height]);
  // Verschiebungen der Karten: vorn links oben, rechts oben, links unten, rechts unten; hinten links und rechts getauscht
  const shifts = [...pdf.matchAll(/q 1 0 0 1 ([\d.-]+) ([\d.-]+) cm/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const w = FORMATS['a6-landscape'].width;
  const h = FORMATS['a6-landscape'].height;
  const x0 = (SHEET.width - 2 * w) / 2;
  const y0 = (SHEET.height - 2 * h) / 2;
  const at = (col, row) => [Math.round((x0 + col * w) * 100) / 100, Math.round(-(y0 + row * h) * 100) / 100 || 0];
  assert.deepEqual(shifts, [at(0, 0), at(1, 0), at(0, 1), at(1, 1), at(1, 0), at(0, 0), at(1, 1), at(0, 1), at(0, 0), at(1, 0)]);
  // Schnittmarken in der Mitte des Bogens, an allen vier Rändern
  const cx = Math.round((SHEET.width / 2) * 100) / 100;
  assert.ok(pdf.includes(`${cx} ${Math.round((SHEET.height - 4 * MM) * 100) / 100} m ${cx} ${Math.round((SHEET.height - 10 * MM) * 100) / 100} l S`), 'Marke oben');
  assert.equal((pdf.match(/ l S/g) ?? []).length > 6 * 4, true);
});

test('Formate und Ausgabe: A6 und A7 quer als PDF und GoodNotes, Einstellungen card und cardSheet', () => {
  assert.deepEqual(CARD_FORMATS, ['a6-landscape', 'a7-landscape']);
  const res = cardPages([{ front: 'mer', back: 'Meer' }], table, options({ format: FORMATS['a7-landscape'] }));
  const pdf = latin1(pagesToPdf(res.pages, { paper: 'lined', layout: res }));
  assert.equal((pdf.match(/\/MediaBox \[0 0 297.64 209.76\]/g) ?? []).length, 2);
  const files = pagesToGoodNotes(res.pages, { paper: 'lined', layout: res });
  assert.equal(files.length, 2);
  for (const file of files) assert.ok(readStoredZip(file).size > 0);
  assert.deepEqual(cleanSettings({ card: 'a7-landscape', cardSheet: true }), { card: 'a7-landscape', cardSheet: true });
  assert.deepEqual(cleanSettings({ card: 'a4', cardSheet: 'ja' }), {}, 'nur Kartenformate, nur ja oder nein');
  assert.equal(DEFAULT_SETTINGS.card, 'a6-landscape');
  assert.equal(DEFAULT_SETTINGS.cardSheet, false);
});
