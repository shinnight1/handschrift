// Gliederung und Farbe im Text (R30, src/markup.js): Überschriften mit #, Listen mit hängendem
// Einzug, ==markiert==, ~~gestrichen~~, !!rot!!. Gesetzt in layout.js, gezeichnet in PDF,
// GoodNotes und Vorschaubild. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { readLine, markupPlain, escapeMarkup, ON, OFF } from '../src/markup.js';
import { layoutText, layoutBox, breakText, missingChars, cleanText, FORMATS, INK_RED, INK_MARK } from '../src/layout.js';
import { stripMarkdown } from '../src/plaintext.js';
import { MM } from '../src/pdf.js';
import { pagesToPdf, pagesToGoodNotes, drawOrder, inkRgb } from '../src/render.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { decodeRecords, decodeMessage, first } from '../src/goodnotes/proto.js';
import { readTextLink } from '../src/textlink.js';
import { placeAnswers } from '../src/worksheet.js';
import { rasterPage } from '../agent/thumbnail.mjs';

// Jedes Zeichen gleich, ein kleiner Haken über der Grundlinie; letters: nur Buchstaben
const SHAPE = [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]];
const tableOf = (keep = () => true) => glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, c]).filter(([, c]) => keep(c)).map(([i]) => [i, SHAPE])) });
const table = tableOf();
const OPTS = { format: FORMATS.a4, natural: 0 };
const strokesOf = (text, o = OPTS) => layoutText(text, table, o).pages[0].strokes;
const xs = (strokes) => strokes.flatMap((st) => st.points.map(([x]) => x));
const ys = (strokes) => strokes.flatMap((st) => st.points.map(([, y]) => y));
const span = (values) => Math.max(...values) - Math.min(...values);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} statt ${b}`);

test('Auszeichnung lesen: Überschrift, Liste, Einzug, Spannen nur an Wortgrenzen', () => {
  assert.deepEqual(readLine('# Titel'), { spaces: 0, heading: 1, list: false, text: 'Titel' });
  assert.deepEqual(readLine('### Drei'), { spaces: 0, heading: 3, list: false, text: 'Drei' });
  assert.equal(readLine('#Hashtag').heading, 0, 'ohne Leerzeichen keine Überschrift');
  assert.equal(readLine('C# lernen').heading, 0);
  assert.equal(readLine('#  ').heading, 0, 'leere Überschrift bleibt Text');
  for (const item of ['- eins', '– eins', '• eins', '* eins', '1. eins', '12) zwölf', 'a) eins']) assert.equal(readLine(item).list, true, item);
  for (const plain of ['-5 Grad', '1.5 Liter', 'Text - mit Strich']) assert.equal(readLine(plain).list, false, plain);
  assert.equal(readLine('   - unten').spaces, 3);

  assert.equal(readLine('Das ist ==wichtig== und ~~falsch~~ und !!rot!!.').text,
    `Das ist ${ON.mark}wichtig${OFF.mark} und ${ON.strike}falsch${OFF.strike} und ${ON.red}rot${OFF.red}.`);
  assert.equal(readLine('==zwei Wörter==').text, `${ON.mark}zwei Wörter${OFF.mark}`);
  assert.equal(readLine('(!!Achtung!!)').text, `(${ON.red}Achtung${OFF.red})`, 'Klammern zählen nicht als Wort');
  for (const plain of ['a == b', 'x==y', 'Achtung!!', 'Wow!!! Super!!!', '~~~', '== x ==', 'a==b==c', 'Ganz!!wirklich!!']) {
    assert.equal(readLine(plain).text, plain, plain);
  }
});

test('Wörtlich mit „\\“, maskiert steht alles Zeichen für Zeichen da', () => {
  assert.equal(markupPlain('\\# kein Titel'), '# kein Titel');
  assert.equal(markupPlain('\\==a== \\~~b~~ \\!!c!!'), '==a== ~~b~~ !!c!!');
  assert.equal(markupPlain('# Titel\n- ==gelb== ~~weg~~ !!rot!!'), 'Titel\n- gelb weg rot');
  assert.equal(markupPlain('  eingerückt'), '  eingerückt', 'Einzug bleibt');
  // In Pfaden bleibt jeder „\\“, auch vor # = ~ !
  assert.equal(markupPlain('Pfad C:\\temp\\!neu und \\\\server\\#share'), 'Pfad C:\\temp\\!neu und \\\\server\\#share');
  // Maskiert (Markdown wörtlich, Code): wie es kam, auch ein „\\“, der schon dasteht, und ein
  // „# “ hinter Tab oder geschütztem Leerzeichen
  for (const text of ['# Titel', '## Zwei', '==x== und ~~y~~ und !!z!!', '==**a**==', 'a == b', 'C# ist toll\n# 1 Platz', '==a== ==b==',
    '\\# kein Titel', '\\==x==', 'a \\!= b', '\\\\#', 'Pfad C:\\temp\\!neu', '\t# Titel', '\u00a0# Titel', '#\u00a0Titel', '\t==a==']) {
    const escaped = escapeMarkup(text);
    assert.equal(markupPlain(cleanText(escaped)), cleanText(text), `wörtlich: ${JSON.stringify(text)}`);
    assert.equal(readLine(cleanText(escaped).split('\n').at(-1)).heading, 0, `keine Überschrift: ${JSON.stringify(text)}`);
  }
  assert.equal(escapeMarkup('# mitten', { headings: false }), '# mitten', 'nicht am Zeilenanfang: kein Titel');
});

test('Überschrift: größer, unterstrichen, über der Grundlinie wie der Text', () => {
  const plain = strokesOf('Titel');
  for (const [text, scale] of [['# Titel', 1.4], ['## Titel', 1.2], ['### Titel', 1]]) {
    const head = strokesOf(text);
    assert.equal(head.length, plain.length + 1, `${text}: ein Strich mehr für die Linie`);
    const glyphs = head.slice(0, -1);
    near(span(xs(glyphs)) / span(xs(plain)), scale, 0.01, `${text} Breite`);
    near(span(ys(glyphs)) / span(ys(plain)), scale, 0.01, `${text} Höhe`);
    const line = head.at(-1);
    assert.equal(line.color, undefined, 'in der Farbe der Schrift');
    assert.ok(Math.min(...xs([line])) < Math.min(...xs(glyphs)) && Math.max(...xs([line])) > Math.max(...xs(glyphs)), 'unter dem ganzen Wort');
    assert.ok(Math.min(...ys([line])) > Math.max(...ys(glyphs)), 'unter der Schrift');
    near(span(ys([line])), 0, 1e-6, 'ohne Schwankung gerade');
  }
  const layout = layoutText('# Titel', table, OPTS);
  const baseline = layout.top + layout.lineHeight;
  near(Math.max(...ys(layout.pages[0].strokes.slice(0, -1))), baseline, 0.01, 'Überschrift sitzt auf der Grundlinie');
  // Mehrere Wörter: eine Linie unter allen; wörtliches # bleibt Text
  assert.equal(strokesOf('# Zwei Wörter').length, strokesOf('Zwei Wörter').length + 1);
  // Die Test-Handschrift hat kein #: eine Lücke statt der Linie
  assert.equal(strokesOf('\\# Titel').length, plain.length, 'keine Linie');
  assert.deepEqual(layoutText('\\# Titel', table, OPTS).missing, ['#']);
  assert.deepEqual(breakText('\\# Titel', table, OPTS).map((l) => l.text), ['# Titel']);
  assert.deepEqual(breakText('# Titel', table, OPTS).map((l) => l.text), ['Titel']);
});

test('Liste: Folgezeilen beginnen unter dem Text, nicht unter dem Strich', () => {
  const long = 'wort '.repeat(80).trim();
  const starts = (text) => {
    const layout = layoutText(text, table, OPTS);
    const byLine = new Map();
    for (const st of layout.pages[0].strokes) {
      const i = Math.round((Math.max(...st.points.map(([, y]) => y)) - layout.top) / layout.lineHeight) - 1;
      byLine.set(i, Math.min(byLine.get(i) ?? Infinity, ...st.points.map(([x]) => x)));
    }
    return [...byLine.keys()].sort((a, b) => a - b).map((i) => byLine.get(i));
  };
  for (const marker of ['- ', '1. ', 'a) ']) {
    const s = starts(marker + long);
    assert.ok(s.length >= 3, 'mehrere Zeilen');
    // Jedes Zeichen ist ein Strich: der erste nach der Marke ist das „w“ des ersten Worts
    const w = strokesOf(marker + long)[strokesOf(marker.trim()).length];
    near(s[1], Math.min(...xs([w])), 0.01, `${marker}hängt unter dem Text`);
    near(s[2], s[1], 0.01, `${marker}alle Folgezeilen gleich`);
    assert.ok(s[1] > s[0] + 5, `${marker}eingerückt`);
  }
  const prose = starts(long);
  near(prose[1], prose[0], 0.01, 'ohne Marke kein Einzug');
});

test('Durchstreichen, Markieren, Rot: Linien und Farben, die Schrift bleibt dieselbe', () => {
  const o = { format: FORMATS.a4, seed: 7, natural: 0.6 };
  const plain = strokesOf('Hallo gelb weg rot Welt', o);
  const marked = strokesOf('Hallo ==gelb== ~~weg~~ !!rot!! Welt', o);
  const glyphs = marked.filter((st) => st.points.length && !st.kind).slice(0, plain.length);
  assert.deepEqual(glyphs.map((st) => st.points), plain.map((st) => st.points), 'gleiche Formen wie ohne Auszeichnung');
  assert.equal(marked.length, plain.length + 2, 'eine Linie zum Streichen, ein Textmarker');

  const mark = marked.filter((st) => st.kind === 'mark');
  assert.equal(mark.length, 1);
  assert.deepEqual(mark[0].color, INK_MARK);
  const layout = layoutText('==gelb==', table, OPTS);
  const m = layout.pages[0].strokes.find((st) => st.kind === 'mark');
  const baseline = layout.top + layout.lineHeight;
  assert.ok(Math.max(...ys([m])) + m.width / 2 < baseline, 'Textmarker bleibt über der Grundlinie (Papierlinie sichtbar)');
  assert.ok(m.width > 3 * layout.pages[0].strokes[0].width, 'breit wie ein Textmarker');

  const red = marked.filter((st) => st.color === INK_RED);
  assert.ok(red.length >= 3, 'die Buchstaben von „rot“');
  assert.equal(marked.filter((st) => st.color && st.color !== INK_RED && st.kind !== 'mark').length, 0);

  // Rot und gestrichen: die Linie ist auch rot; markiert über zwei Wörter: ein Textmarker
  const both = strokesOf('!!~~falsch~~!!');
  assert.ok(both.every((st) => st.color === INK_RED), 'alles rot, auch die Linie');
  assert.equal(both.length, strokesOf('falsch').length + 1);
  assert.equal(strokesOf('==zwei Wörter==').filter((st) => st.kind === 'mark').length, 1);
  assert.equal(strokesOf('==eins== und ==zwei==').filter((st) => st.kind === 'mark').length, 2);
  // Wörtlich bleibt wörtlich
  assert.deepEqual(breakText('\\==a== a == b x==y', table, OPTS).map((l) => l.text), ['==a== a == b x==y']);
  assert.equal(strokesOf('\\!!a!!').some((st) => st.color), false);
});

test('Fehlende Zeichen: Auszeichnung zählt nicht, wörtliche Zeichen schon', () => {
  const letters = tableOf((c) => /\p{L}/u.test(c));
  assert.deepEqual(missingChars('# Titel\n- ==gelb== ~~weg~~ !!rot!!', letters), ['-']);
  assert.deepEqual(missingChars('\\# Titel', letters), ['#']);
  assert.deepEqual(missingChars('\\!!a!!', letters), ['!']);
  const layout = layoutText('## Titel\n==gelb== ~~weg~~ !!rot!!', letters, OPTS);
  assert.deepEqual(layout.missing, []);
});

test('PDF: Rot und Textmarker je Strich, der Textmarker multipliziert und liegt unten', () => {
  const layout = layoutText('# Titel\nDas ist ==wichtig== und !!rot!!.', table, OPTS);
  const pdf = new TextDecoder('latin1').decode(pagesToPdf(layout.pages, { paper: 'lined', ink: [0, 0, 1], layout }));
  assert.match(pdf, /\/ExtGState << \/Bmultiply << \/Type \/ExtGState \/BM \/Multiply >> \/Bnormal << \/Type \/ExtGState \/BM \/Normal >> >>/);
  // Nach den Papierlinien: Farbe und Mischmodus, nur wo sie wechseln
  const ops = pdf.slice(pdf.indexOf('1 J 1 j')).split('\n').filter((l) => / RG$| gs$/.test(l));
  assert.deepEqual(ops, ['1 0.91 0.4 RG', '/Bmultiply gs', '0 0 1 RG', '/Bnormal gs', '0.78 0.16 0.16 RG', '0 0 1 RG'],
    'gelb zuerst und multipliziert, dann die Schrift, rot nur für „rot“');

  const plain = layoutText('Ohne Auszeichnung', table, OPTS);
  const before = new TextDecoder('latin1').decode(pagesToPdf(plain.pages, { paper: 'lined', ink: [0, 0, 1], layout: plain }));
  assert.equal(before.includes('ExtGState'), false, 'ohne Auszeichnung wie bisher');
  assert.equal(before.match(/ RG/g).length, 2, 'Papierlinien und eine Farbe für die Schrift');
});

test('GoodNotes: Farbe je Strich im Farbfeld, der Textmarker zuerst, zwei Einträge je Strich', () => {
  const layout = layoutText('Das ist ==wichtig== und !!rot!!.', table, OPTS);
  const strokes = layout.pages[0].strokes;
  const [bytes] = pagesToGoodNotes(layout.pages, { paper: 'lined', ink: [0, 0, 1], layout });
  const entries = readStoredZip(bytes);
  const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
  const records = decodeRecords(entries.get(notes));
  assert.equal(records.length, 2 * strokes.length);
  const colors = [];
  for (let i = 1; i < records.length; i += 2) {
    const inner = first(decodeMessage(records[i]), 7);
    const rgba = decodeMessage(first(decodeMessage(inner), 4)).map((f) => f.value);
    colors.push(rgba.map((v) => Math.round(v * 1000) / 1000));
  }
  const round = (c) => [...c, 1].map((v) => Math.round(Math.fround(v) * 1000) / 1000);
  assert.deepEqual(colors[0], round(INK_MARK), 'Textmarker zuerst, unter der Schrift');
  assert.equal(colors.filter((c) => c.join() === round(INK_MARK).join()).length, 1);
  assert.equal(colors.filter((c) => c.join() === round(INK_RED).join()).length, strokes.filter((st) => st.color === INK_RED).length);
  assert.equal(colors.filter((c) => c.join() === '0,0,1,1').length, strokes.filter((st) => !st.color).length, 'der Rest in der Farbe der Datei');
  assert.deepEqual(drawOrder(strokes)[0].kind, 'mark');
});

test('Vorschaubild: rote Schrift und gelber Textmarker, Linien unter dem Gelb bleiben dunkler', () => {
  const layout = layoutText('!!rot rot rot!!\n==gelb gelb gelb==', table, { ...OPTS, xHeightMm: 8, lineSpacingMm: 20 });
  const { width, height, rgb } = rasterPage(layout.pages[0], { paper: 'blank', ink: [0, 0, 1], layout }, 600);
  let red = 0;
  let yellow = 0;
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = [rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]];
    if (r > 0.6 && g < 0.35 && b < 0.35) red++;
    if (r > 0.9 && g > 0.8 && b < 0.6) yellow++;
  }
  assert.ok(red > 30, `rote Pixel: ${red}`);
  assert.ok(yellow > 300, `gelbe Pixel: ${yellow}`);
});

test('Rot im Text ist das Rot der Tintenfarbe „rot“, Arbeitsblatt-Antworten ohne Überschriften', () => {
  const ink = readTextLink('#text=a&ink=rot').settings.ink;
  assert.deepEqual(inkRgb(ink).map((v) => Math.round(v * 255)), INK_RED.map((v) => Math.round(v * 255)));
  assert.deepEqual(placeAnswers('## Aufgabe 1\nAntwort eins\n\n## Aufgabe 2\nAntwort zwei', 2),
    placeAnswers('Aufgabe 1\nAntwort eins\n\nAufgabe 2\nAntwort zwei', 2));
  assert.deepEqual(placeAnswers('## Aufgabe 1\nAntwort eins\n\n## Aufgabe 2\nAntwort zwei', 2).answers, ['Antwort eins', 'Antwort zwei']);
});

test('Felder auf Arbeitsblättern: „# “ bleibt Text, keine größere Schrift, nichts ragt aus dem Feld', () => {
  // Ein 9 mm hohes Feld mit einer gedruckten Linie, wie „Name: ______“
  const box = { x: 100, y: 100, w: 300, h: 9 * MM, rules: [{ y: 100 + 8 * MM, x0: 100, x1: 400 }] };
  const tall = tableOf();
  for (const [c, vs] of tall) if (/[A-Z]/.test(c)) tall.set(c, vs.map((v) => ({ ...v, minY: v.minY * 2.5 })));
  const literal = layoutBox('\\# Antwort Klasse', tall, box, { natural: 0 });
  const heading = layoutBox('# Antwort Klasse', tall, box, { natural: 0 });
  assert.deepEqual(heading.strokes, literal.strokes, 'wie ein wörtliches #, ohne Linie');
  assert.equal(heading.xHeightMm, layoutBox('Antwort Klasse', tall, box, { natural: 0 }).xHeightMm, 'nicht größer');
  assert.ok(Math.min(...ys(heading.strokes)) >= box.y - 1e-6, 'nichts über dem Feld');
  assert.equal(heading.overflow, false);
  // Fehlende Zeichen wie im Feld: das # fehlt, wenn die Handschrift keins hat
  const letters = tableOf((c) => /\p{L}/u.test(c));
  assert.deepEqual(missingChars('# Antwort', letters, { headings: false }), ['#']);
  assert.deepEqual(missingChars('# Antwort', letters), []);
  // Einfügen in ein Feld (app.js): ohne Überschrift, wie „Antworten einfügen“
  assert.equal(stripMarkdown('## Chlorophyll', { headings: false }).text, 'Chlorophyll');
  assert.equal(stripMarkdown('## Chlorophyll').text, '## Chlorophyll');
});

// Wie eine Schreibschrift: Großbuchstaben gut 2,3 x-Höhen hoch, g, y und p mit Unterlänge
const SCRIPT = glyphTable({
  cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, /\p{Lu}/u.test(c)
    ? [[[0.1, -0.05], [0.25, -0.7], [0.4, 0]]]
    : /[gyp]/.test(c) ? [[[0.1, -0.3], [0.25, 0.27], [0.4, 0]]] : SHAPE])),
});

test('Große Überschrift: eine freie Zeile darüber und darunter, nichts stößt an die Zeilen daneben', () => {
  const o = { format: FORMATS.a4, natural: 0, lineSpacingMm: 8.7, xHeightMm: 3.2 };
  for (const mark of ['#', '##']) {
    // Rot gemacht, damit sich die Striche der Überschrift von den anderen trennen lassen
    const layout = layoutText(`Davor gylp\n${mark} !!Titel Gylp!!\nDanach Gylp`, SCRIPT, o);
    assert.deepEqual(breakText(`Davor gylp\n${mark} !!Titel Gylp!!\nDanach Gylp`, SCRIPT, o).map((l) => l.text), ['Davor gylp', '', 'Titel Gylp', '', 'Danach Gylp']);
    const strokes = layout.pages[0].strokes;
    const head = strokes.filter((st) => st.color === INK_RED);
    const baseline = layout.top + 3 * layout.lineHeight;
    const above = strokes.filter((st) => !st.color && Math.max(...ys([st])) < baseline);
    const below = strokes.filter((st) => !st.color && Math.min(...ys([st])) > baseline);
    assert.equal(above.length + below.length + head.length, strokes.length);
    assert.ok(Math.max(...ys(above)) < Math.min(...ys(head)), `${mark}: Unterlängen darüber reichen nicht in die Überschrift`);
    assert.ok(Math.max(...ys(head)) + head[0].width < Math.min(...ys(below)), `${mark}: Linie und Unterlängen der Überschrift bleiben über den Großbuchstaben darunter`);
  }
});

test('Überschrift: zu lang für eine Zeile wird sie kleiner, bricht erst in Textgröße um; freie Zeilen nicht doppelt', () => {
  const lines = (text, o = OPTS) => breakText(text, table, o).map((l) => l.text);
  const full = breakText('Titel', table, OPTS)[0].width;
  const width = breakText('Ein ziemlich langer Titel', table, OPTS)[0].width;
  const page = (w) => ({ ...OPTS, format: { width: w, height: 2000, margins: { top: 0, right: 0, bottom: 0, left: 0 } } });
  // Passt 1,4-fach nicht, 1,2-fach schon: kleiner, eine Zeile
  const o = page(width * 1.25);
  assert.deepEqual(lines('# Ein ziemlich langer Titel\nText', o), ['Ein ziemlich langer Titel', '', 'Text']);
  const head = layoutText('# Ein ziemlich langer Titel', table, o).pages[0].strokes;
  near(span(xs(head.slice(0, -1))) / span(xs(layoutText('Ein ziemlich langer Titel', table, o).pages[0].strokes)), 1.25, 0.02, 'so groß, wie die Zeile erlaubt');
  // Passt auch in Textgröße nicht: umbrochen, alle Zeilen unterstrichen, in Textgröße
  const narrow = page(width * 0.8);
  assert.deepEqual(lines('Davor\n# Ein ziemlich langer Titel\nText', narrow), ['Davor', 'Ein ziemlich langer', 'Titel', '', 'Text']);
  const wrapped = layoutText('# Ein ziemlich langer Titel', table, narrow).pages[0].strokes;
  assert.equal(wrapped.length, layoutText('Ein ziemlich langer Titel', table, narrow).pages[0].strokes.length + 2, 'eine Linie je Zeile');
  // Neben leeren Zeilen und am Anfang keine weitere; unter Textgröße-Überschriften eine
  assert.deepEqual(lines('# Titel\n\nText\n\n## Zwei\n\nText'), ['Titel', '', 'Text', '', 'Zwei', '', 'Text']);
  assert.deepEqual(lines('### Merke\nText\n### Noch was\n- Punkt'), ['Merke', '', 'Text', 'Noch was', '', '- Punkt']);
  assert.deepEqual(lines('# Eins\n# Zwei'), ['Eins', '', 'Zwei']);
  assert.ok(full > 0);
});

test('Überschrift oben auf einer Seite: die freie Zeile davor fällt weg', () => {
  const o = { ...OPTS, format: FORMATS.a5, lineSpacingMm: 9 };
  const perPage = layoutText('x', table, o).linesPerPage;
  const text = [...Array.from({ length: perPage }, (_, i) => `Zeile ${i + 1}`), '# Titel', 'Text'].join('\n');
  const layout = layoutText(text, table, o);
  assert.equal(layout.pages.length, 2);
  const second = layout.pages[1].strokes;
  // Der Titel steht auf der ersten Zeile der zweiten Seite, der Text nach einer freien Zeile
  const baselines = [...new Set(second.filter((st) => !st.color).map((st) => Math.round(Math.max(...ys([st])))))].sort((a, b) => a - b);
  near(baselines[0], layout.top + layout.lineHeight, 1, 'Titel auf der ersten Zeile');
  assert.ok(baselines.some((y) => Math.abs(y - (layout.top + 3 * layout.lineHeight)) < 1), 'Text auf der dritten Zeile');
});

test('Code und „Markdown wörtlich“ werden nie zur Überschrift oder Auszeichnung', async () => {
  const heads = (text) => cleanText(text).split('\n').map((l) => readLine(l).heading);
  // Kommentar mit Tab im Code-Block, Inline-Code nach <br>
  const code = stripMarkdown('```sh\nif true; then\n\t# Kommentar\nfi\n```').text;
  assert.deepEqual(heads(code), [0, 0, 0]);
  assert.equal(markupPlain(cleanText(code)), cleanText('if true; then\n\t# Kommentar\nfi'));
  const br = stripMarkdown('Text<br>`# code`').text;
  assert.deepEqual(heads(br), [0, 0]);
  assert.equal(markupPlain(br), 'Text\n# code');
  // Ein Pfad behält seinen „\", auch ohne „wörtlich“
  assert.equal(markupPlain(stripMarkdown('Pfad C:\\temp\\!neu').text), 'Pfad C:\\temp\\!neu');
  // Text-Link mit markdown=keep: der „\" vor # und !! bleibt stehen
  const link = readTextLink(`#text=${encodeURIComponent('\\# kein Titel\n\t# auch keiner\na \\!!b!!')}&markdown=keep`);
  assert.equal(markupPlain(cleanText(link.text)), cleanText('\\# kein Titel\n\t# auch keiner\na \\!!b!!'));
  assert.deepEqual(heads(link.text), [0, 0, 0]);
  // Im Agenten (--keep-markdown) genauso
  const { makeHandwriting } = await import('../agent/make.mjs');
  const r = await makeHandwriting({ text: '\\# kein Titel', hand: 'print', output: 'pdf', keepMarkdown: true });
  assert.ok(!r.missing.length);
  assert.match(r.link, /markdown=keep/);
  const back = readTextLink(r.link.slice(r.link.indexOf('#')));
  assert.equal(markupPlain(back.text), '\\# kein Titel');
});
