// Browser-Test: Gliederung und Farbe im Text (R30). Hinweis unter dem Textfeld, Überschrift,
// Textmarker und Rot in der Vorschau, im PDF und in der GoodNotes-Datei. Läuft nur mit Playwright
// (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, download, latin1 } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';
import { decodeRecords, decodeMessage, first } from '../../src/goodnotes/proto.js';
import { PdfDoc, MM } from '../../src/pdf.js';

const site = await openSite();

const TEXT = '# Lernzettel\n– Das ist ==wichtig==\n– Das ist ~~falsch~~ !!richtig!!\n   eingerückt';
const HELP = {
  de: 'Eine Zeile „#\u00a0Titel“ wird zur Überschrift. Du markierst ==gelb==, streichst ~~durch~~ und schreibst !!rot!!. Ein \\\u00a0davor lässt ein Zeichen stehen.',
  en: 'Start a line with # and a space to make it a heading. You can mark ==yellow==, strike ~~through~~ and write !!red!!. A \\\u00a0in front keeps a character as it is.',
};

// Rote und gelbe Pixel in der Vorschau (das Papier ist weiß, die Schrift blau)
const colors = (page) => page.evaluate(() => {
  const c = document.getElementById('preview');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let red = 0;
  let yellow = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > d[i + 1] + 60 && d[i] > d[i + 2] + 60) red++; // auch kantengeglättet, rosa auf Weiß
    if (d[i] > 230 && d[i + 1] > 200 && d[i + 2] < 150) yellow++;
  }
  return { red, yellow };
});

for (const [device, lang] of [['desktop', 'de'], ['phone', 'en']]) {
  test(`Gliederung (${device}, ${lang}): Hinweis, Textmarker und Rot in der Vorschau`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}${lang === 'en' ? 'en/' : ''}app/?hand=print#setzen`);
    assert.equal(await page.textContent('#markup-help'), HELP[lang]);
    assert.equal(await page.isVisible('#markup-help'), true);

    await page.fill('#text', TEXT.replace(/==|!!/g, ''));
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
    const plain = await colors(page);
    assert.deepEqual(plain, { red: 0, yellow: 0 }, 'ohne Auszeichnung nur die Farbe der Schrift');

    await page.fill('#text', TEXT);
    let marked;
    for (let tries = 0; tries < 50; tries++) {
      marked = await colors(page);
      if (marked.red > 20 && marked.yellow > 100) break;
      await page.waitForTimeout(100);
    }
    assert.ok(marked.red > 20, `rot: ${marked.red}`);
    assert.ok(marked.yellow > 100, `gelb: ${marked.yellow}`);
    assert.equal(await page.isHidden('#missing'), true, '# = ~ ! fehlen nicht, sie sind Auszeichnung');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Gliederung: PDF und GoodNotes tragen Rot und Textmarker', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/#text=${encodeURIComponent(TEXT)}&hand=print&ink=blau`);
  assert.equal(await page.inputValue('#text'), TEXT, 'der Text-Link lässt die Auszeichnung stehen');
  await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);

  const pdf = latin1((await download(page, '#save-pdf')).bytes);
  assert.match(pdf, /\/ExtGState << \/Bmultiply << \/Type \/ExtGState \/BM \/Multiply >>/);
  assert.match(pdf, /\/Bmultiply gs/);
  assert.match(pdf, /^0\.78 0\.16 0\.16 RG$/m, 'rot');
  assert.match(pdf, /^1 0\.91 0\.4 RG$/m, 'gelb');
  // Durchsuchbar (R41): der Text unsichtbar über der Schrift, ohne Auszeichnung; Titel und Programm
  assert.match(pdf, /q BT 3 Tr \/F1 [\d.]+ Tf [\d.]+ Tz [\d.]+ [\d.]+ Td \(Lernzettel\) Tj ET Q/);
  assert.match(pdf, /\/Title <FEFF[0-9A-F]+> \/Producer \(Siebwrite\) \/CreationDate \(D:\d{14}/);

  const gn = await download(page, '#save-goodnotes');
  const entries = readStoredZip(gn.bytes);
  const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
  const records = decodeRecords(entries.get(notes));
  const rgba = (i) => decodeMessage(first(decodeMessage(first(decodeMessage(records[i]), 7)), 4)).map((f) => Math.round(f.value * 100) / 100);
  assert.deepEqual(rgba(1), [1, 0.91, 0.4, 1], 'der Textmarker zuerst');
  const all = Array.from({ length: records.length / 2 }, (_, k) => rgba(2 * k + 1).join());
  assert.ok(all.includes([0.78, 0.16, 0.16, 1].join()), 'rote Striche');
  assert.ok(all.filter((c) => c === all.at(-1)).length > 20, 'die Schrift in der Farbe der Datei');

  assert.deepEqual(errors, []);
  await context.close();
});

// Ein Arbeitsblatt mit einer Antwortlinie
const LINE_Y = 110;
function sheetPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt Biologie', true);
  page.text(25 * MM, 100 * MM, 11, '2. Wie heißt das grüne Blattpigment?');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  page.line(25 * MM, LINE_Y * MM, 185 * MM, LINE_Y * MM);
  return Buffer.from(doc.toBytes());
}

test('Gliederung im Arbeitsblatt: Einfügen in ein Feld macht aus „## Titel“ eine Zeile', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Bio.pdf', mimeType: 'application/pdf', buffer: sheetPdf() });
  await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
  await page.locator('#sheet-layer').scrollIntoViewIfNeeded();
  const box = await page.locator('#sheet-layer').boundingBox();
  const k = box.width / 595.28;
  await page.mouse.click(box.x + 100 * MM * k, box.y + (LINE_Y - 2) * MM * k);
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', '## Chlorophyll');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector('#toast:not([hidden]):has-text("Markdown aufgeräumt")');
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Chlorophyll', 'in ein Feld gehört keine Überschrift');
  assert.deepEqual(errors, []);
  await context.close();
});
