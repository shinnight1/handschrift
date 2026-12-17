// Browser-Test: Arbeitsblatt aus einem hier erzeugten PDF öffnen (PDF.js), auf eine
// Antwortlinie tippen, Text eintragen, als PDF und GoodNotes speichern.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1, settle, fakeViewport } from './harness.mjs';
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
    // Am Handy ist die Eingabe beim Tippen eine Leiste am unteren Rand, die Speichern-Leiste tritt
    // so lange zurück: erst „Fertig“
    if (device === 'phone') await page.locator('.sedit-done').tap();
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

// Blatt wie aus der Schule: Unter jeder Antwort steht gleich die nächste Frage. Aufgabe 1 hat drei
// Linien, 2 und 3 je eine; unter Aufgabe 3 ist die Seite leer.
const TASKS = { lines: [[60, 69, 78], [100], [128]], questions: [45, 87, 115] };
function tightPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt Biologie', true);
  page.text(25 * MM, TASKS.questions[0] * MM, 11, '1. Was passiert bei der Fotosynthese?');
  page.text(25 * MM, TASKS.questions[1] * MM, 11, '2. Wie heißt das grüne Blattpigment?');
  page.text(25 * MM, TASKS.questions[2] * MM, 11, '3. Wo in der Zelle findet sie statt?');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (const y of TASKS.lines.flat()) page.line(25 * MM, y * MM, 185 * MM, y * MM);
  return Buffer.from(doc.toBytes());
}

const rect = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el || el.hidden || !el.getClientRects().length) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height, fixed: getComputedStyle(el).position === 'fixed' };
}, selector);

// R36: Ein Tipp auf eine Linie legt sofort ein Feld an, auch wenn gerade eines gewählt ist. Die
// Eingabe ist eine Zeile hoch und steht über dem Feld, wenn darunter schon die nächste Frage
// steht; am Handy ist sie beim Tippen eine Leiste über der Bildschirmtastatur.
for (const device of ['desktop', 'ipad', 'phone']) {
  const touch = device !== 'desktop';
  test(`Arbeitsblatt (${device}): ein Tipp je Feld, Eingabe eine Zeile, über dem Feld oder über der Tastatur`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await fakeViewport(context);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    await page.waitForSelector('#sheet-layer:not([hidden])');

    // Tipp auf eine Stelle des Blatts (mm); vorher so rollen, dass sie mitten im Fenster steht
    const tapAt = async (xmm, ymm) => {
      const where = async () => {
        const box = await page.locator('#sheet-layer').boundingBox();
        const k = box.width / 595.28;
        return { x: box.x + xmm * MM * k, y: box.y + ymm * MM * k };
      };
      let p = await where();
      const vh = page.viewportSize().height;
      if (p.y < 150 || p.y > vh - 150) {
        await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), p.y - vh / 2);
        await settle(page);
        p = await where();
      }
      if (touch) await page.touchscreen.tap(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
      await settle(page);
    };
    const fieldCount = () => page.locator('#sheet-layer .sbox:not(.is-band)').count();
    const focused = () => page.evaluate(() => document.activeElement?.closest('.sedit') != null);
    // Am Feld (nicht als Leiste): eine Zeile hoch, berührt das Feld nicht, liegt im Blatt
    const besideField = async (where, when) => {
      // Die Eingabe steigt beim Erscheinen 8 px auf (rise): erst danach messen
      await page.waitForFunction(() => document.querySelector('.sedit').getAnimations().every((a) => a.playState !== 'running'));
      const editor = await rect(page, '.sedit');
      const field = await rect(page, '#sheet-layer .sbox.is-selected');
      const frame = await rect(page, '#page-frame');
      assert.ok(editor && field, `${when}: Eingabe und gewähltes Feld zu sehen`);
      assert.equal(editor.fixed, false, `${when}: Eingabe am Feld, nicht als Leiste`);
      assert.ok(editor.height <= 56, `${when}: Eingabe eine Zeile hoch (${editor.height} px)`);
      assert.ok(editor.left >= frame.left - 0.5 && editor.right <= frame.right + 0.5, `${when}: Eingabe im Blatt`);
      if (where === 'above') {
        assert.ok(editor.bottom <= field.top && field.top - editor.bottom <= 14, `${when}: Eingabe direkt über dem Feld (${editor.bottom} / ${field.top})`);
      } else {
        assert.ok(editor.top >= field.bottom && editor.top - field.bottom <= 14, `${when}: Eingabe direkt unter dem Feld (${editor.top} / ${field.bottom})`);
      }
    };
    // Am Handy mit Fokus: Leiste am unteren Rand des sichtbaren Ausschnitts, das Feld darüber im Bild
    const asBar = async (when) => {
      await settle(page);
      const vv = await page.evaluate(() => ({ top: visualViewport.offsetTop, height: visualViewport.height, width: innerWidth }));
      const bar = await rect(page, '.sedit');
      const field = await rect(page, '#sheet-layer .sbox.is-selected');
      const head = await rect(page, '.top');
      assert.equal(bar.fixed, true, `${when}: Eingabe als Leiste`);
      assert.ok(bar.height <= 56, `${when}: Leiste eine Zeile hoch (${bar.height} px)`);
      assert.ok(Math.abs(bar.bottom - (vv.top + vv.height - 8)) < 1.5, `${when}: Leiste über der Tastatur (${bar.bottom} / ${vv.top + vv.height})`);
      assert.ok(bar.left >= 7 && bar.right <= vv.width - 7, `${when}: Leiste so breit wie das Fenster (${bar.left}–${bar.right} / ${vv.width})`);
      assert.ok(field.top >= head.bottom - 0.5 && field.bottom <= bar.top + 0.5, `${when}: Feld zwischen Kopf und Leiste zu sehen (${field.top}–${field.bottom}, Kopf ${head.bottom}, Leiste ${bar.top})`);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.export')).visibility), 'hidden', `${when}: Speichern-Leiste macht Platz`);
    };

    // Aufgabe 1: ein Tipp, Feld da, Eingabe hat den Fokus
    await tapAt(100, TASKS.lines[0][0] - 2);
    assert.equal(await fieldCount(), 1);
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    if (device === 'phone') {
      await asBar('Handy, Feld 1');
      // Tastatur geht auf: Ausschnitt 330 px niedriger, Leiste rückt mit, Feld bleibt zu sehen
      await page.evaluate(() => window.__keyboard(innerHeight - 330));
      await asBar('Handy mit Tastatur, Feld 1');
      // Tastatur zu und Fokus weg (so steht es auch, wenn iOS beim ersten Tipp keine Tastatur
      // öffnet): Eingabe wieder am Feld, Speichern-Leiste wieder da
      await page.evaluate(() => window.__keyboard(null));
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForFunction(() => !document.querySelector('.sedit').classList.contains('is-bar'));
      await besideField('above', 'Handy ohne Fokus, Feld 1');
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.export')).visibility), 'visible');
      await page.locator('#sheet-layer .sbox.is-selected').tap();
      await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    } else {
      // Unter Feld 1 steht Frage 2: Die Eingabe steht darüber
      await besideField('above', 'Feld 1');
    }
    const long = 'Pflanzen machen aus Licht, Wasser und Kohlendioxid Zucker und Sauerstoff.';
    await page.keyboard.type(long);
    await page.waitForFunction((t) => JSON.parse(localStorage.getItem('handschrift.sheet.v1') ?? 'null')?.fields?.[0]?.text === t, long);
    assert.ok((await rect(page, '.sedit')).height <= 56, 'langer Text: Eingabe bleibt eine Zeile');

    // Aufgabe 2, während Feld 1 noch gewählt ist: Der eine Tipp legt das Feld an
    await tapAt(100, TASKS.lines[1][0] - 2);
    assert.equal(await fieldCount(), 2, 'ein Tipp, ein neues Feld');
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    assert.equal(await page.inputValue('.sedit textarea'), '', 'Eingabe gehört zum neuen Feld');
    if (device !== 'phone') await besideField('above', 'Feld 2');
    await page.keyboard.type('Chlorophyll');
    // Tipp knapp unter die Linie von Aufgabe 2: das Feld gibt es schon, also kein zweites
    await tapAt(100, TASKS.lines[1][0] + 1.5);
    assert.equal(await fieldCount(), 2, 'kein doppeltes Feld');
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    assert.equal(await page.inputValue('.sedit textarea'), 'Chlorophyll', 'das vorhandene Feld ist gewählt');
    // Enter heißt Fertig
    await page.keyboard.press('Enter');
    await page.waitForSelector('.sedit', { state: 'hidden' });
    assert.equal(await page.locator('#sheet-layer .sbox.is-selected').count(), 0);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('handschrift.sheet.v1') ?? 'null')?.fields?.some((f) => f.text === 'Chlorophyll'));

    // Aufgabe 3: darunter ist die Seite leer, die Eingabe steht unter dem Feld
    await tapAt(100, TASKS.lines[2][0] - 2);
    assert.equal(await fieldCount(), 3);
    if (device === 'phone') {
      await asBar('Handy, Feld 3');
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForFunction(() => !document.querySelector('.sedit').classList.contains('is-bar'));
    }
    await besideField('below', 'Feld 3');
    // Tipp neben jede Linie wählt nur ab
    await tapAt(100, 250);
    assert.equal(await fieldCount(), 3, 'kein Feld im Leeren, solange eines gewählt war');
    assert.equal(await page.locator('#sheet-layer .sbox.is-selected').count(), 0);
    assert.equal(await page.isHidden('.sedit'), true);

    assert.deepEqual(errors, []);
    await context.close();
  });
}
