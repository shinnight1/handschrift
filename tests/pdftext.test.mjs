// PDF durchsuchbar (R41): unsichtbare Textebene je Zeile (Textmodus 3, per Tz auf die Breite der
// Handschrift), /Info mit Titel in UTF-16BE, Programm und Datum. Gelesen mit PDF.js aus vendor/,
// wie ein PDF-Programm es liest. Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable } from '../src/profile.js';
import { layoutText, layoutBox } from '../src/layout.js';
import { pagesToPdf, pageToGoodNotes, INKS } from '../src/render.js';
import { PdfDoc, helveticaWidth, pdfTextString, pdfDate } from '../src/pdf.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { DEFAULT_SETTINGS, layoutOptions, docTitle, fileBase } from '../src/compose.js';
import { cardPages, cardSheetPdf, parseCards } from '../src/cards.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { layoutSheet } from '../src/worksheet.js';
import { makeHandwriting } from '../agent/make.mjs';

// PDF.js sucht in Node ein Canvas-Paket für DOMMatrix und Path2D und meldet, dass es fehlt. Zum
// Lesen von Text reicht ein Platzhalter; seine Meldungen („Warning: …“) bleiben aus der Ausgabe.
globalThis.DOMMatrix ??= class {};
globalThis.Path2D ??= class {};
const warn = console.warn;
console.warn = (...args) => { if (!/^Warning:/.test(String(args[0]))) warn(...args); };
const pdfjs = await import('../vendor/pdfjs-6.4.299/pdf.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs-6.4.299/pdf.worker.min.js', import.meta.url).href;

const fonts = await loadFonts();
const cursive = glyphTable(presetProfile('cursive', fonts), { snap: 0 });
const settings = { ...DEFAULT_SETTINGS, hand: 'cursive' };
const latin1 = (bytes) => new TextDecoder('latin1').decode(bytes);

// Text je Seite und die Angaben aus /Info, wie PDF.js sie liest
async function read(bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.filter((item) => item.str.trim()));
  }
  const { info } = await doc.getMetadata();
  await task.destroy();
  return { pages, info };
}

test('PDF: jede Zeile als unsichtbarer Text, PDF.js findet „Köln ist schön“ mit Umlauten', async () => {
  const text = 'Köln ist schön, sagt Jürgen.\nStraße, 3 € für Ärger.';
  const layout = layoutText(text, cursive, layoutOptions(settings, null));
  assert.equal(layout.pages.length, 1);
  assert.deepEqual(layout.pages[0].texts.map((t) => t.text), ['Köln ist schön, sagt Jürgen.', 'Straße, 3 € für Ärger.']);
  const bytes = pagesToPdf(layout.pages, { paper: 'lined', ink: INKS.blau.rgb, layout, title: docTitle(text, 'Handschrift') });
  const pdf = latin1(bytes);
  // Textmodus 3 (unsichtbar) in jedem Textblock, mit q … Q, damit er nicht an anderem Text hängt
  const blocks = pdf.match(/q BT .*? ET Q/g);
  assert.equal(blocks.length, 2);
  for (const b of blocks) assert.match(b, /^q BT 3 Tr \/F1 [\d.]+ Tf [\d.]+ Tz [\d.]+ [\d.]+ Td \(.*\) Tj ET Q$/);
  assert.ok(pdf.includes('(K\\366ln ist sch\\366n, sagt J\\374rgen.)'), 'Umlaute in WinAnsi');

  const { pages, info } = await read(bytes);
  const found = pages[0].map((item) => item.str).join('\n');
  assert.match(found, /Köln ist schön, sagt Jürgen\./);
  assert.match(found, /Straße, 3 € für Ärger\./);
  // Breite und Lage wie die Handschrift: Suchtreffer und Markieren liegen auf der Schrift
  pages[0].forEach((item, i) => {
    const t = layout.pages[0].texts[i];
    assert.ok(Math.abs(item.width - t.width) / t.width < 0.02, `Breite ${item.width} statt ${t.width}`);
    assert.ok(Math.abs(item.transform[4] - t.x) < 0.1, 'Anfang');
    assert.ok(Math.abs(item.transform[5] - (layout.pages[0].height - t.y)) < 0.1, 'Grundlinie');
  });
  assert.equal(info.Title, 'Handschrift - Köln ist schön');
  assert.equal(info.Producer, 'Siebwrite');
  assert.match(info.CreationDate, /^D:\d{14}(Z|[+-]\d\d'\d\d')$/);
});

test('PDF: Titel mit Umlauten, wo der Dateiname ASCII bleibt; Datum mit Zeitzone', () => {
  assert.equal(fileBase('Köln, Größe — Café!', 'Handschrift'), 'Handschrift - Koeln Groesse Cafe');
  assert.equal(docTitle('Köln, Größe — Café!', 'Handschrift'), 'Handschrift - Köln Größe Café');
  assert.equal(docTitle('# ->Frohe Weihnachten<-', 'Handschrift'), 'Handschrift - Frohe Weihnachten');
  assert.equal(docTitle('  ', 'Handschrift'), 'Handschrift');
  assert.equal(pdfTextString('Kö'), '<FEFF004B00F6>');
  assert.equal(pdfTextString('😀'), '<FEFFD83DDE00>', 'Emoji als Ersatzpaar');
  assert.match(pdfDate(new Date(Date.UTC(2026, 11, 17, 9, 5, 7))), /^D:20261217\d{6}(Z|[+-]\d\d'\d\d')$/);
  assert.equal(helveticaWidth('ä'), helveticaWidth('a'));
  assert.equal(helveticaWidth('Hallo'), (722 + 556 + 222 + 222 + 556) / 1000);
});

test('PDF: Formeln, gebaute Zeichen, Trennstrich und Lücken stehen als Text da, wie sie gemeint sind', () => {
  const layout = layoutText('x^{2} und H_{2}O, {1}/{2} Liter, 20 °C, ½', cursive, layoutOptions(settings, null));
  assert.deepEqual(layout.pages[0].texts.map((t) => t.text), ['x2 und H2O, 1/2 Liter, 20 °C, ½']);
  // Ein fehlendes Zeichen ist eine Lücke in der Schrift, im Text steht es
  const gap = layoutText('Pi ist π', cursive, layoutOptions(settings, null));
  assert.ok(gap.missing.includes('π'));
  assert.deepEqual(gap.pages[0].texts.map((t) => t.text), ['Pi ist π']);
  // Ein langes Wort mit Trennstrich am Zeilenende: der Strich als „-“
  const narrow = layoutText('Donaudampfschifffahrtsgesellschaftskapitän', cursive, layoutOptions({ ...settings, format: 'a7-landscape', size: 6 }, null));
  const lines = narrow.pages.flatMap((p) => p.texts.map((t) => t.text));
  assert.ok(lines.length > 1 && lines[0].endsWith('-'), lines.join(' | '));
  assert.equal(lines.join('').replaceAll('-', ''), 'Donaudampfschifffahrtsgesellschaftskapitän');
});

test('PDF: Karteikarten, Druckbogen und Arbeitsblatt haben die Textebene auch', async () => {
  const { pages: cards, ...res } = cardPages(parseCards('Hauptstadt von Österreich = Wien'), cursive, layoutOptions(settings, null), 'a6-landscape');
  assert.deepEqual(cards.map((p) => p.texts.map((t) => t.text).join(' ')), ['Hauptstadt von Österreich', 'Wien']);
  const sheet = cardSheetPdf([...cards], { paper: 'lined', layout: { ...res, pages: cards }, title: 'Karteikarten - Hauptstadt von Österreich' });
  const read1 = await read(sheet);
  assert.deepEqual(read1.pages.map((items) => items.map((i) => i.str)), [['Hauptstadt von Österreich'], ['Wien']]);
  assert.equal(read1.info.Title, 'Karteikarten - Hauptstadt von Österreich');

  const blatt = layoutSheet([{ width: 595.28, height: 841.89 }], [{ id: 'f1', page: 0, x: 60, y: 100, w: 300, h: 30, text: 'Antwort: Äpfel' }], cursive, layoutOptions(settings, null));
  assert.deepEqual(blatt.pages[0].texts.map((t) => t.text), ['Antwort: Äpfel']);
  const box = layoutBox('ein Feld', cursive, { x: 0, y: 0, w: 200, h: 30 }, layoutOptions(settings, null));
  assert.deepEqual(box.texts.map((t) => t.text), ['ein Feld']);
});

test('PDF: Hintergrund der GoodNotes-Datei ohne /Info und ohne Text, Byte für Byte gleich', () => {
  const layout = layoutText('Köln', cursive, layoutOptions(settings, null));
  const one = readStoredZip(pageToGoodNotes(layout.pages[0], { paper: 'lined', layout }));
  const two = readStoredZip(pageToGoodNotes(layout.pages[0], { paper: 'lined', layout }));
  const bg = (files) => [...files].find(([name]) => name.startsWith('attachments/'))[1];
  assert.deepEqual(bg(one), bg(two));
  assert.doesNotMatch(latin1(bg(one)), /\/Info|\/Producer| Tr /);
  // Ohne Angaben schreibt toBytes auch kein /Info (etwa die Vorlage des Arbeitsblatts in Tests)
  const plain = new PdfDoc();
  plain.addPage();
  assert.doesNotMatch(latin1(plain.toBytes()), /\/Info/);
});

test('Agent: PDF mit Textebene und Titel mit Umlauten, eigener Name als Titel', async () => {
  const r = await makeHandwriting({ text: 'Grüße aus Köln', hand: 'print', output: 'pdf' });
  assert.equal(r.files[0].name, 'Handschrift - Gruesse aus Koeln.pdf');
  const { pages, info } = await read(r.files[0].bytes);
  assert.equal(info.Title, 'Handschrift - Grüße aus Köln');
  assert.deepEqual(pages[0].map((i) => i.str), ['Grüße aus Köln']);
  const named = await makeHandwriting({ text: 'Hallo', hand: 'print', output: 'pdf', name: 'Brief an Jörg' });
  assert.equal((await read(named.files[0].bytes)).info.Title, 'Brief an Jörg');
});
