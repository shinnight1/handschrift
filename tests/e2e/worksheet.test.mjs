// Browser-Test: Arbeitsblatt aus einem hier erzeugten PDF öffnen (PDF.js), auf eine
// Antwortlinie tippen, Text eintragen, als PDF und GoodNotes speichern.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1 } from './harness.mjs';
import { PdfDoc, MM } from '../../src/pdf.js';
import { readStoredZip } from '../../src/goodnotes/zip.js';

const site = await openSite();

// A4-Blatt: Überschrift, Aufgabe 1 mit drei Antwortlinien im Abstand von 9 mm, Aufgabe 2 mit einer.
const LINE = { x0: 25 * MM, x1: 185 * MM };
const RULES = [60, 69, 78].map((mm) => mm * MM);
const SINGLE = 110 * MM;
function worksheetPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt Biologie', true);
  page.text(25 * MM, 45 * MM, 11, '1. Was passiert bei der Fotosynthese?');
  page.text(25 * MM, 100 * MM, 11, '2. Wie heißt das grüne Blattpigment?');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (const y of [...RULES, SINGLE]) page.line(LINE.x0, y, LINE.x1, y);
  return Buffer.from(doc.toBytes());
}

// Punkt auf dem Blatt (pt) → Punkt im Fenster, über die Lage der Feld-Ebene. Auf dem Handy liegt
// das Blatt unter den Einstellungen: erst hinscrollen.
async function onSheet(page, x, y) {
  await page.locator('#sheet-layer').scrollIntoViewIfNeeded();
  const box = await page.locator('#sheet-layer').boundingBox();
  const k = box.width / 595.28;
  return { x: box.x + x * k, y: box.y + y * k };
}

const storedFields = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.sheet.v1') ?? 'null')?.fields ?? []);

for (const device of ['desktop', 'ipad', 'phone']) {
  const touch = device !== 'desktop';
  test(`Arbeitsblatt (${device}): PDF öffnen, auf die Linie tippen, Text, speichern`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    // Ohne eigene Handschrift: mit einer fertigen
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.waitForSelector('#sheet-drop:not([hidden])');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: worksheetPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    await page.waitForSelector('#sheet-layer:not([hidden])');
    assert.equal(await page.textContent('#sheet-name'), 'Fotosynthese');

    // Knapp über die erste der drei Linien tippen: ein Feld über alle drei
    const at = await onSheet(page, 100 * MM, RULES[0] - 2 * MM);
    if (touch) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
    assert.equal(await page.locator('#sheet-fields li').count(), 1);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('handschrift.sheet.v1') ?? 'null')?.fields?.length === 1);
    const [field] = await storedFields(page);
    assert.ok(Math.abs(field.x - LINE.x0) < 2 * MM && Math.abs(field.x + field.w - LINE.x1) < 2 * MM, `Feld so breit wie die Linien: ${JSON.stringify(field)}`);
    assert.ok(field.y < RULES[0] && field.y > RULES[0] - 10 * MM, 'Platz zum Schreiben über der ersten Linie');
    assert.ok(Math.abs(field.y + field.h - RULES[2]) < 2 * MM, 'reicht bis zur dritten Linie');

    // Text am Feld; bei Maus springt der Fokus gleich hinein, mit dem Finger erst beim zweiten Tipp
    if (touch) await page.locator('#sheet-layer .sbox:not(.is-band)').first().tap();
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.type('Pflanzen machen aus Licht Zucker.');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('handschrift.sheet.v1') ?? 'null')?.fields?.[0]?.text === 'Pflanzen machen aus Licht Zucker.');
    assert.equal(await page.inputValue('#sheet-fields li textarea'), 'Pflanzen machen aus Licht Zucker.');
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);

    const pdf = await download(page, '#save-pdf');
    assert.equal(pdf.name, 'Handschrift - Fotosynthese.pdf');
    const text = latin1(pdf.bytes);
    assert.match(text, /\/MediaBox \[0 0 595\.28 841\.89\]/, 'Größe des Blatts');
    assert.match(text, /\/Subtype \/Image .*\/Filter \/DCTDecode/, 'Blatt als Bild unter den Strichen');
    const gn = await download(page, '#save-goodnotes');
    const entries = readStoredZip(gn.bytes);
    const bg = entries.get([...entries.keys()].find((n) => n.startsWith('attachments/')));
    assert.match(latin1(bg), /\/DCTDecode/, 'GoodNotes-Hintergrund ist das Blatt');

    // Nach dem Neuladen ist das Blatt mit Feld und Text noch da (IndexedDB und localStorage)
    await reloadApp(page);
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
    assert.equal(await page.textContent('#sheet-name'), 'Fotosynthese');
    assert.equal(await page.locator('#sheet-fields li').count(), 1);
    assert.equal(await page.inputValue('#sheet-fields li textarea'), 'Pflanzen machen aus Licht Zucker.');

    assert.deepEqual(errors, []);
    await context.close();
  });
}
