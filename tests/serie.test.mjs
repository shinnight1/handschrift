// Serienbrief (R53): {Name} im Text, Namen je Zeile oder als Tabelle (CSV, Tab, „;“), je Name eine
// Karte ab einer neuen Seite mit dem Startwert seed + i, ein PDF mit allen Karten (Text je Seite mit
// PDF.js gelesen), GoodNotes-Dateien und Dateinamen je Karte. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { MAX_NAMES, hasPlaceholder, fillName, withoutName, parseNames, seriesLayout, seriesFileNames } from '../src/serie.js';
import { layoutText, FORMATS, missingChars } from '../src/layout.js';
import { markupPlain } from '../src/markup.js';
import { pagesToPdf, pageToGoodNotes, pagesToSvg, INKS } from '../src/render.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { DEFAULT_SETTINGS, layoutOptions, fileBase, docTitle } from '../src/compose.js';
import { readStoredZip } from '../src/goodnotes/zip.js';

globalThis.DOMMatrix ??= class {};
globalThis.Path2D ??= class {};
const warn = console.warn;
console.warn = (...args) => { if (!/^Warning:/.test(String(args[0]))) warn(...args); };
const pdfjs = await import('../vendor/pdfjs-6.4.299/pdf.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs-6.4.299/pdf.worker.min.js', import.meta.url).href;

async function pdfText(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim());
  }
  return pages;
}

const SHAPE = [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]];
const table = glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((c, i) => [i, SHAPE])) });
const fonts = await loadFonts();
const cursive = glyphTable(presetProfile('cursive', fonts), { snap: 0 });
const CARD = { ...DEFAULT_SETTINGS, hand: 'cursive', format: 'a6-landscape', seed: 41 };
const TEXT = '->Liebe {Name},<-\n\nvielen Dank für das schöne Fest!\n\n->Lena und Tom->';
const ink = (page) => page.strokes.map((st) => st.points.flat().join(',')).join(';');

test('Platzhalter: {Name} in jeder Schreibweise, alle Stellen, Namen wörtlich', () => {
  assert.ok(hasPlaceholder('Liebe {Name},'));
  assert.ok(hasPlaceholder('Hallo {name}!'));
  assert.ok(hasPlaceholder('Hallo { Name }!'));
  assert.ok(!hasPlaceholder('Hallo Name, {1}/{2} und x^{2}'));
  assert.equal(fillName('Liebe {Name}, danke, {name}!', 'Anna'), 'Liebe Anna, danke, Anna!');
  // {{Name}} wie in anderen Serienbrief-Werkzeugen und aus dem Chat: beide Klammern fallen weg
  assert.ok(hasPlaceholder('Liebe {{Name}}, danke'));
  assert.equal(fillName('Liebe {{Name}}, danke, {{ name }} und {Name}', 'Anna'), 'Liebe Anna, danke, Anna und Anna');
  assert.equal(withoutName('Liebe {{Name}}, danke'), 'Liebe , danke');
  // „==“ und „!!“ im Namen sind keine Auszeichnung: geschrieben wird, was dasteht
  const filled = fillName('Für {Name}', '!!Kim!!');
  assert.equal(markupPlain(filled), 'Für !!Kim!!');
  assert.equal(withoutName('Liebe {Name}, vielen Dank'), 'Liebe , vielen Dank');
  assert.equal(fileBase(withoutName('Liebe {Name}, vielen Dank'), 'Handschrift'), 'Handschrift - Liebe vielen Dank');
  assert.equal(docTitle(withoutName('Liebe {Name}, vielen Dank'), 'Handschrift'), 'Handschrift - Liebe vielen Dank');
});

test('Namen je Zeile: leere Zeilen und Listenzeichen fallen weg, „Name“ als Kopf auch', () => {
  assert.deepEqual(parseNames(''), { names: [], more: 0, from: null });
  assert.deepEqual(parseNames('  Anna \n\n Ben  Berger\r\nFamilie Schulz-Müller\n'), { names: ['Anna', 'Ben Berger', 'Familie Schulz-Müller'], more: 0, from: null });
  assert.deepEqual(parseNames('- Anna\n• Ben\n1. Carl\n2) Dana').names, ['Anna', 'Ben', 'Carl', 'Dana']);
  assert.deepEqual(parseNames('\uFEFFName\nAnna\nBen').names, ['Anna', 'Ben']);
  assert.deepEqual(parseNames('Name\n- Anna\n- Ben').names, ['Anna', 'Ben']);
  // Komma ohne Kopfzeile: der Name bleibt ganz
  assert.deepEqual(parseNames('Müller, Anna\nSchmidt, Ben').names, ['Müller, Anna', 'Schmidt, Ben']);
});

test('Aufzählung aus Word, Pages oder Outlook: Listenzeichen mit Tab, keine Tabelle', () => {
  for (const mark of ['•', '·', '\uF0B7', '\uF0A7', '▪', '◦', '–', '-', '*']) {
    assert.deepEqual(parseNames(`${mark}\tAnna\n${mark}\tBen\n${mark}\tCarl`), { names: ['Anna', 'Ben', 'Carl'], more: 0, from: null }, mark);
  }
  assert.deepEqual(parseNames('1.\tAnna\n2.\tBen\n3.\tCarl').names, ['Anna', 'Ben', 'Carl']);
  assert.deepEqual(parseNames('9) Anna\n10) Ben').names, ['Anna', 'Ben']);
  // Eine Nummer fällt nur in einer durchgezählten Liste weg: Vereine bleiben ganz
  assert.deepEqual(parseNames('1. FC Köln\nAnna').names, ['1. FC Köln', 'Anna']);
  assert.deepEqual(parseNames('1. FC Köln').names, ['1. FC Köln']);
  assert.deepEqual(parseNames('1. FC Köln\n1. FC Nürnberg\n1. FSV Mainz 05').names, ['1. FC Köln', '1. FC Nürnberg', '1. FSV Mainz 05']);
  assert.deepEqual(parseNames('1. 1. FC Köln\n2. Anna').names, ['1. FC Köln', 'Anna']);
});

test('Ein „;“ oder Tab in einer Zeile macht die Liste nicht zur Tabelle', () => {
  assert.deepEqual(parseNames('Anna\nTante Erika; Onkel Hans\nDora'), { names: ['Anna', 'Tante Erika; Onkel Hans', 'Dora'], more: 0, from: null });
  assert.deepEqual(parseNames('Anna\nBen\tSchmidt').names, ['Anna', 'Ben Schmidt']);
  // Getippt, mit Leerzeichen nach „;“, in jeder Zeile: auch keine Tabelle
  assert.deepEqual(parseNames('Tante Erika; Onkel Hans\nOma; Opa').names, ['Tante Erika; Onkel Hans', 'Oma; Opa']);
  // Eine Zeile allein ist ein Name
  assert.deepEqual(parseNames('Anna;Ben').names, ['Anna;Ben']);
});

test('Namen aus einer Tabelle: Spalte „Name“, sonst Vor- und Nachname, sonst die erste', () => {
  // Aus Excel oder Numbers kopiert: Tab zwischen den Spalten
  assert.deepEqual(parseNames('Ort\tName\nBerlin\tAnna\nKöln\tBen').names, ['Anna', 'Ben']);
  // CSV aus Excel (deutsch): „;“, mit Kopfzeile Vorname und Nachname
  assert.deepEqual(parseNames('Vorname;Nachname;E-Mail\nAnna;Berger;a@b.de\nBen;Ott;b@c.de').names, ['Anna Berger', 'Ben Ott']);
  // CSV mit Komma: nur mit Kopfzeile, Felder in Anführungszeichen mit Komma und ""
  assert.deepEqual(parseNames('email,name\na@b.de,"Müller, Anna"\nb@c.de,"Ben ""Benni"" Ott"').names, ['Müller, Anna', 'Ben "Benni" Ott']);
  assert.deepEqual(parseNames('First name,Last name\nAnna,Berger').names, ['Anna Berger']);
  // Ohne Kopfzeile: die erste Spalte mit Buchstaben
  assert.deepEqual(parseNames('Anna;Berlin\nBen;Köln\n;\n'), { names: ['Anna', 'Ben'], more: 0, from: { column: 1 } });
  assert.deepEqual(parseNames('1\tAnna\tBerlin\n2\tBen\tKöln'), { names: ['Anna', 'Ben'], more: 0, from: { column: 2 } });
  // Zeilenumbruch in Anführungszeichen wird ein Leerzeichen
  assert.deepEqual(parseNames('Name;Ort\n"Anna\nBerger";Berlin').names, ['Anna Berger']);
  // Woher die Namen kommen, für den Satz unter der Liste
  assert.deepEqual(parseNames('Ort\tName\nBerlin\tAnna').from, { head: ['Name'] });
  assert.deepEqual(parseNames('Vorname;Nachname\nAnna;Berger').from, { head: ['Vorname', 'Nachname'] });
});

test('Komma-CSV mit Anführungszeichen um jedes Feld, auch der Export aus Outlook', () => {
  assert.deepEqual(parseNames('"Name","Ort"\n"Anna Müller","Berlin"\n"Ben Schmidt","Hamburg"'),
    { names: ['Anna Müller', 'Ben Schmidt'], more: 0, from: { head: ['Name'] } });
  assert.deepEqual(parseNames('"First Name","Middle Name","Last Name","E-mail Address"\n"Anna","","Müller","a@b.de"\n"Ben","J.","Ott","b@c.de"').names,
    ['Anna Müller', 'Ben J. Ott']);
  assert.deepEqual(parseNames('"Vorname","Weitere Vornamen","Nachname"\n"Anna","Maria","Müller"').names, ['Anna Maria Müller']);
  // Eine Spalte mit „Name“ in Anführungszeichen darüber
  assert.deepEqual(parseNames('"Name"\nAnna\nBen').names, ['Anna', 'Ben']);
});

test('Neben „Vorname“ ist „Name“ der Nachname, wie in der Mitgliederliste eines Vereins', () => {
  assert.deepEqual(parseNames('Vorname;Name\nAnna;Müller\nBen;Schmidt'), { names: ['Anna Müller', 'Ben Schmidt'], more: 0, from: { head: ['Vorname', 'Name'] } });
  assert.deepEqual(parseNames('Name;Vorname;Ort\nMüller;Anna;Berlin').names, ['Anna Müller']);
  assert.deepEqual(parseNames('Name\tVorname\nMüller\tAnna').names, ['Anna Müller']);
  // „Empfänger“ bleibt der ganze Name, auch neben „Vorname“; „Name“ allein auch
  assert.deepEqual(parseNames('Vorname;Empfänger\nAnna;Familie Müller').names, ['Familie Müller']);
  assert.deepEqual(parseNames('Name;Ort\nAnna Müller;Berlin').names, ['Anna Müller']);
});

test(`Höchstens ${MAX_NAMES} Namen, der Rest wird gezählt`, () => {
  const list = Array.from({ length: MAX_NAMES + 5 }, (_, i) => `Kind ${i + 1}`).join('\n');
  const { names, more } = parseNames(list);
  assert.equal(names.length, MAX_NAMES);
  assert.equal(names[MAX_NAMES - 1], `Kind ${MAX_NAMES}`);
  assert.equal(more, 5);
});

test('Je Name eine Karte ab einer neuen Seite, Startwert seed + i', () => {
  const o = layoutOptions(CARD, null);
  const names = ['Anna', 'Ben', 'Anna'];
  const res = seriesLayout(TEXT, names, cursive, o);
  assert.equal(res.pages.length, 3);
  assert.deepEqual(res.series.map(({ name, first, count }) => [name, first, count]), [['Anna', 0, 1], ['Ben', 1, 1], ['Anna', 2, 1]]);
  // Jede Karte ist genau der Satz ihres Texts mit seed + i
  names.forEach((name, i) => {
    const alone = layoutText(fillName(TEXT, name), cursive, { ...o, seed: CARD.seed + i });
    assert.equal(ink(res.pages[i]), ink(alone.pages[0]), `Karte ${i + 1}`);
  });
  // Derselbe Name zweimal sieht trotzdem anders aus
  assert.notEqual(ink(res.pages[0]), ink(res.pages[2]));
  // Satz-Angaben fürs Papier wie bei einem einzelnen Text
  const one = layoutText(fillName(TEXT, 'Anna'), cursive, o);
  for (const key of ['lineHeight', 'top', 'linesPerPage', 'xHeight']) assert.equal(res[key], one[key], key);
  // Format aus R45: A6 quer
  assert.deepEqual([res.pages[0].width, res.pages[0].height], [FORMATS['a6-landscape'].width, FORMATS['a6-landscape'].height]);
});

test('Ein langer Name schiebt seine Karte auf zwei Seiten, die nächste beginnt neu', () => {
  const o = layoutOptions({ ...CARD, size: 5 }, null);
  const long = 'Maximiliane Josefine Theodora von Hohenzollern-Sigmaringen und Familie';
  // So viele Zeilen, dass der Text mit „Al“ gerade auf eine Seite passt, mit dem langen Namen nicht
  const pagesOf = (text, name) => layoutText(fillName(text, name), table, o).pages.length;
  let text = 'Liebe {Name},';
  while (pagesOf(`${text}\nDanke`, 'Al') === 1) text += '\nDanke';
  assert.equal(pagesOf(text, 'Al'), 1);
  assert.equal(pagesOf(text, long), 2);
  const res = seriesLayout(text, ['Al', long, 'Bo'], table, o);
  assert.deepEqual(res.series.map(({ first, count }) => [first, count]), [[0, 1], [1, 2], [3, 1]]);
  assert.equal(res.pages.length, 4);
});

test('Fehlende Zeichen aus allen Namen; Karten, die gleich bleiben, setzt der Cache nicht neu', () => {
  const o = { format: FORMATS.a6, natural: 0, seed: 5 };
  const res = seriesLayout('Hallo {Name}', ['Anna', 'Łukasz', 'Ben ☃'], table, o);
  assert.deepEqual(res.missing.sort(), ['Ł', '☃'].sort());
  assert.deepEqual(missingChars('Hallo Łukasz Ben ☃', table).sort(), res.missing.sort());

  const cache = {};
  const first = seriesLayout('Hallo {Name}', ['Anna', 'Ben', 'Carl'], table, o, cache);
  // Eine Zeile mehr unten: die ersten drei Karten bleiben dieselben Seiten
  const more = seriesLayout('Hallo {Name}', ['Anna', 'Ben', 'Carl', 'Dana'], table, o, cache);
  assert.ok(more.pages.slice(0, 3).every((p, i) => p === first.pages[i]));
  // Ein Name ändert sich: nur seine Karte ist neu
  const changed = seriesLayout('Hallo {Name}', ['Anna', 'Bea', 'Carl', 'Dana'], table, o, cache);
  assert.equal(changed.pages[0], first.pages[0]);
  assert.notEqual(changed.pages[1], first.pages[1]);
  assert.equal(changed.pages[2], first.pages[2]);
  // Andere Einstellungen oder ein anderer Startwert: alles neu
  assert.notEqual(seriesLayout('Hallo {Name}', ['Anna'], table, { ...o, natural: 0.5 }, cache).pages[0], first.pages[0]);
  assert.notEqual(seriesLayout('Hallo {Name}', ['Anna'], table, { ...o, seed: 6 }, cache).pages[0], first.pages[0]);
});

test('Ein PDF mit allen Karten: je Seite der Text mit ihrem Namen', async () => {
  const o = layoutOptions(CARD, null);
  const res = seriesLayout(TEXT, ['Anna', 'Ben', 'Zoë'], cursive, o);
  const pdf = pagesToPdf(res.pages, { paper: 'lined', ink: INKS.blau.rgb, layout: res, title: docTitle(withoutName(TEXT), 'Handschrift') });
  const text = await pdfText(pdf);
  assert.equal(text.length, 3);
  assert.match(text[0], /^Liebe Anna, vielen Dank/);
  assert.match(text[1], /^Liebe Ben, vielen Dank/);
  assert.match(text[2], /^Liebe Zoë, vielen Dank/);
  // GoodNotes: jede Karte eine Datei, wie eine einzelne Seite gebaut
  const gn = readStoredZip(pageToGoodNotes(res.pages[1], { paper: 'lined', ink: INKS.blau.rgb, layout: res }));
  assert.ok(gn.size > 3);
  // SVG für Plotter (R39): eine Datei je Karte
  assert.equal(pagesToSvg(res.pages, { paper: 'lined', ink: INKS.blau.rgb, layout: res }).length, 3);
});

test('Dateinamen je Karte: Name in ASCII, gleiche Namen mit Zahl, mehrere Seiten mit „Seite“', () => {
  const series = [{ name: 'Anna', count: 1 }, { name: 'Jürgen Groß', count: 1 }, { name: 'anna', count: 1 }, { name: '李雷', count: 1 }, { name: 'Ben', count: 2 }];
  assert.deepEqual(seriesFileNames(series, 'Handschrift - Danke', 'goodnotes'), [
    'Handschrift - Danke - Anna.goodnotes',
    'Handschrift - Danke - Juergen Gross.goodnotes',
    'Handschrift - Danke - anna 2.goodnotes',
    'Handschrift - Danke - 4.goodnotes',
    'Handschrift - Danke - Ben (Seite 1 von 2).goodnotes',
    'Handschrift - Danke - Ben (Seite 2 von 2).goodnotes',
  ]);
  assert.deepEqual(seriesFileNames([{ name: 'Ben', count: 2 }], 'Handwriting', 'svg', (n, count) => `page ${n} of ${count}`),
    ['Handwriting - Ben (page 1 of 2).svg', 'Handwriting - Ben (page 2 of 2).svg']);
});
