// Browser-Test: Arbeitsblatt aus einem hier erzeugten PDF öffnen (PDF.js), auf eine
// Antwortlinie tippen, Text eintragen, als PDF und GoodNotes speichern.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1, settle, fakeViewport } from './harness.mjs';
import { PdfDoc, MM } from '../../src/pdf.js';
import { readStoredZip } from '../../src/goodnotes/zip.js';
import { photoSheet, deskJpeg } from '../desk-photo.mjs';
import { lockedPdf } from '../locked-pdf.mjs';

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

const storedFields = (page) => page.evaluate(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null') ?? []);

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
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.length === 1);
    const [field] = await storedFields(page);
    assert.ok(Math.abs(field.x - LINE.x0) < 2 * MM && Math.abs(field.x + field.w - LINE.x1) < 2 * MM, `Feld so breit wie die Linien: ${JSON.stringify(field)}`);
    assert.ok(field.y < RULES[0] && field.y > RULES[0] - 10 * MM, 'Platz zum Schreiben über der ersten Linie');
    assert.ok(Math.abs(field.y + field.h - RULES[2]) < 2 * MM, 'reicht bis zur dritten Linie');

    // Text am Feld; bei Maus springt der Fokus gleich hinein, mit dem Finger erst beim zweiten Tipp
    if (touch) await page.locator('#sheet-layer .sbox:not(.is-band)').first().tap();
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.type('Pflanzen machen aus Licht Zucker.');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.[0]?.text === 'Pflanzen machen aus Licht Zucker.');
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

// Zwei Seiten: Dann stehen über dem Blatt auch die Pfeile zum Blättern
function twoPagePdf() {
  const doc = new PdfDoc();
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage();
    page.fillColor(0, 0, 0);
    page.text(25 * MM, 25 * MM, 16, `Seite ${p + 1}`, true);
    page.text(25 * MM, 45 * MM, 11, '1. Wie heißt das grüne Blattpigment?');
    page.strokeColor(0, 0, 0).lineWidth(0.8);
    for (const y of [60, 69, 78, 100]) page.line(25 * MM, y * MM, 185 * MM, y * MM);
  }
  return Buffer.from(doc.toBytes());
}

const rect = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el || el.hidden || !el.getClientRects().length) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height, fixed: getComputedStyle(el).position === 'fixed' };
}, selector);

// Die Leiste über dem Blatt bleibt eine Zeile (44 px), auch auf Deutsch mit „Breite einpassen“ im
// iPad quer (1024 × 768) und in schmalen Spalten: Sonst rückt das Blatt nach unten, sobald die Wahl
// erscheint, und mit „Seite einpassen“ stand „Speichern“ unter dem Fensterrand. Passt sie selbst
// eng nicht (Englisch, 700 px, zwei Seiten), zieht „Seite einpassen“ die zweite Zeile ab.
for (const [lang, path, shuffle, labels] of [
  ['de', 'app/', 'Neu mischen', ['Breite einpassen', 'Seite einpassen']],
  ['en', 'en/app/', 'Shuffle', ['Fit width', 'Fit page']],
]) {
  test(`Arbeitsblatt mit zwei Seiten (${lang}): Leiste über dem Blatt in einer Zeile, Speichern im Fenster`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage('desktop', { viewport: { width: 1133, height: 744 } });
    await openApp(page, `${site.url}${path}?hand=print`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: twoPagePdf() });
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    for (const [width, height] of [[1133, 744], [1024, 768], [900, 700], [820, 700], [760, 600], [700, 600]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400); // app.js rendert 120 ms nach dem letzten resize neu
      const at = `${width} × ${height}`;
      assert.equal(await page.isVisible('#fit'), true, `${at}: Wahl zu sehen`);
      await page.click('label:has(#fit-width)');
      await page.evaluate(() => scrollTo(0, 0));
      const bar = await rect(page, '.sheet-bar');
      if (lang === 'de' || width > 700) assert.ok(bar.height <= 50, `${at}: Leiste ${bar.height} px hoch`);
      // Namen bleiben ganz, auch wenn nur das Zeichen oder „Breite“ zu sehen ist
      assert.equal(await page.getByRole('button', { name: shuffle, exact: true }).count(), 1, `${at}: ${shuffle}`);
      assert.deepEqual((await page.locator('#fit label').allTextContents()).map((t) => t.trim()), labels);
      for (const sel of ['#page-prev', '#page-next', '#reshuffle', '#fit label']) {
        for (const box of await page.locator(sel).evaluateAll((els) => els.map((el) => el.getBoundingClientRect())))
          assert.ok(box.height >= 44 && box.width >= 44, `${at}: ${sel} ${box.width} × ${box.height}`);
      }
      const top = (await rect(page, '#page-frame')).top;
      await page.click('label:has(#fit-page)');
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(100);
      assert.equal((await rect(page, '.sheet-bar')).height, bar.height, `${at}: Leiste bleibt gleich hoch`);
      assert.ok(Math.abs((await rect(page, '#page-frame')).top - top) < 1, `${at}: Blatt springt nicht`);
      const save = await rect(page, '.export');
      assert.ok(save.bottom <= height, `${at}: Speichern im Fenster (${save.bottom})`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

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
    const besideField = async (where, when, high = 56) => {
      // Die Eingabe steigt beim Erscheinen 8 px auf (rise): erst danach messen
      await page.waitForFunction(() => document.querySelector('.sedit').getAnimations().every((a) => a.playState !== 'running'));
      const editor = await rect(page, '.sedit');
      const field = await rect(page, '#sheet-layer .sbox.is-selected');
      const frame = await rect(page, '#page-frame');
      assert.ok(editor && field, `${when}: Eingabe und gewähltes Feld zu sehen`);
      assert.equal(editor.fixed, false, `${when}: Eingabe am Feld, nicht als Leiste`);
      assert.ok(editor.height <= high, `${when}: Eingabe ${high > 56 ? 'so hoch wie der Text' : 'eine Zeile hoch'} (${editor.height} px)`);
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

    // iPad hochkant und Handy: Die Spalte ist schmaler als die ganze Seite, es gibt nichts zu wählen
    if (touch) assert.equal(await page.isHidden('#fit'), true, 'keine Wahl Breite/Seite');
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
    await page.waitForFunction((t) => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.[0]?.text === t, long);
    assert.ok((await rect(page, '.sedit')).height <= 56, 'langer Text: Eingabe bleibt eine Zeile');
    // Rollt er bis ans Ende, bleibt links und rechts Luft bis zum Fokusring: Das Textfeld (es rollt)
    // endet 12 px davor, die Hülle trägt Mulde und Ring
    const inset = await page.evaluate(() => {
      const t = document.querySelector('.sedit textarea');
      const a = t.getBoundingClientRect();
      const b = t.closest('.sedit-field').getBoundingClientRect();
      return { left: a.left - b.left, right: b.right - a.right, end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 1 };
    });
    assert.ok(inset.end && inset.left >= 10 && inset.right >= 10, `Luft neben dem Text: ${JSON.stringify(inset)}`);
    // Umschalt+Enter: zweite Zeile, die Eingabe wird so hoch, dass beide ganz zu sehen sind
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('Zweite Zeile');
    await page.waitForFunction(() => document.querySelector('.sedit textarea').clientHeight >= 66);
    const two = await page.evaluate(() => { const t = document.querySelector('.sedit textarea'); return { scroll: t.scrollTop, inner: t.scrollHeight, shown: t.clientHeight }; });
    assert.ok(two.scroll === 0 && two.inner <= two.shown, `zwei Zeilen ganz zu sehen: ${JSON.stringify(two)}`);
    assert.ok((await rect(page, '.sedit')).height <= 80, 'zwei Zeilen hoch, nicht mehr');
    if (device !== 'phone') await besideField('above', 'Feld 1 mit zwei Zeilen', 80);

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
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.some((f) => f.text === 'Chlorophyll'));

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

// Tipp auf eine Stelle des Blatts (mm); vorher so rollen, dass sie mitten im Fenster steht, wenn
// sie nah am Rand liegt oder etwas darüber liegt (Meldung, Speichern-Leiste am Handy)
async function tapSheet(page, xmm, ymm, touch) {
  const where = async () => {
    const box = await page.locator('#sheet-layer').boundingBox();
    const k = box.width / 595.28;
    return { x: box.x + xmm * MM * k, y: box.y + ymm * MM * k };
  };
  let p = await where();
  const vh = page.viewportSize().height;
  const covered = await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest('#sheet-layer'), [p.x, p.y]);
  if (covered || p.y < 150 || p.y > vh - 150) {
    await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), p.y - vh / 2);
    await settle(page);
    p = await where();
  }
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await settle(page);
}

// Jede Linie eine eigene Antwort: Wer das Feld über drei Linien auf die erste verkleinert, bekommt
// mit einem Tipp auf Linie 3 und Linie 2 je ein Feld nur für diese Linie (vorher wurde das
// kleine Feld gewählt, weil es ganz im Block liegt). Ein zweiter Tipp wählt das vorhandene.
for (const device of ['desktop', 'ipad']) {
  const touch = device !== 'desktop';
  test(`Arbeitsblatt (${device}): Feld auf eine Linie verkleinert, die anderen Linien bekommen je ein Feld`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    const [l1, l2, l3] = TASKS.lines[0];
    const fieldsMm = async () => (await storedFields(page)).map((f) => [f.y / MM, (f.y + f.h) / MM]).sort((a, b) => a[0] - b[0]);
    const settled = (n) => page.waitForFunction((count) => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.length === count, n);

    await tapSheet(page, 100, l1 - 2, touch);
    await settled(1);
    await page.keyboard.press('Escape');
    // Feld wählen und am Griff unten rechts auf Linie 1 verkleinern (Griffe gehen mit Maus und Stift)
    await tapSheet(page, 100, l2 - 3, false);
    await page.waitForSelector('#sheet-layer .sbox.is-selected');
    const handle = await page.locator('#sheet-layer .sbox.is-selected .sbox-se').boundingBox();
    const layer = await page.locator('#sheet-layer').boundingBox();
    const k = layer.width / 595.28;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, layer.y + (l1 + 1) * MM * k, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await page.waitForFunction((bottom) => {
      const [f] = JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null') ?? [];
      return f && Math.abs(f.y + f.h - bottom) < 1.5 * 2.8346;
    }, (l1 + 1) * MM);

    // Tipp auf Linie 3: neues Feld nur für Linie 3, nicht das kleine Feld gewählt
    await tapSheet(page, 100, l3 - 2, touch);
    await settled(2);
    let f = await fieldsMm();
    // Gefundene Linien liegen auf ein paar Zehntel genau; jedes Feld reicht bis knapp unter seine Linie
    const only = ([top, bottom], line, before) => top > before && top < line - 5 && bottom > line && bottom < line + 2;
    assert.ok(only(f[1], l3, l2), `Feld für Linie 3: ${JSON.stringify(f)}`);
    assert.equal(await page.inputValue('.sedit textarea'), '', 'Eingabe gehört zum neuen Feld');
    await page.keyboard.type('Zellwand');
    await page.keyboard.press('Enter');
    // Tipp auf Linie 2: noch ein Feld, genau zwischen den beiden
    await tapSheet(page, 100, l2 - 2, touch);
    await settled(3);
    f = await fieldsMm();
    assert.ok(only(f[1], l2, l1) && only(f[2], l3, l2), `Feld für Linie 2: ${JSON.stringify(f)}`);
    assert.ok(Math.abs(f[1][1] - f[2][0]) < 0.01, `die Felder der Linien 2 und 3 stoßen aneinander: ${JSON.stringify(f)}`);
    await page.keyboard.press('Escape');
    // Noch einmal auf Linie 3, knapp unter die Linie: das Feld gibt es, es wird gewählt
    await tapSheet(page, 100, l3 + 1.5, touch);
    assert.equal(await page.locator('#sheet-layer .sbox:not(.is-band)').count(), 3, 'kein doppeltes Feld');
    assert.equal(await page.inputValue('.sedit textarea'), 'Zellwand', 'das Feld für Linie 3 ist gewählt');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Am Handy steht die Eingabe beim Tippen als Leiste über der Tastatur, die Speichern-Leiste tritt
// so lange zurück. Wird das Blatt dabei entfernt, muss sie wiederkommen: auch mit „Leeres Blatt“
// und wenn die Eingabe den Fokus nicht von selbst verliert (Safari).
test('Arbeitsblatt (phone): Blatt beim Tippen entfernt, Speichern-Leiste kommt wieder', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await fakeViewport(context);
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
  const state = () => page.evaluate(() => ({
    typing: document.documentElement.classList.contains('sheet-typing'),
    visibility: getComputedStyle(document.querySelector('.export')).visibility,
  }));
  // Erreicht ein Tipp mitten auf „Als PDF“ den Knopf?
  const reachable = async () => {
    await page.locator('#save-pdf').scrollIntoViewIfNeeded();
    await settle(page);
    return page.evaluate(() => {
      const b = document.getElementById('save-pdf').getBoundingClientRect();
      return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('#save-pdf') != null;
    });
  };
  for (const how of ['Fokus geht', 'Fokus bleibt']) {
    if (how === 'Fokus bleibt') {
      await page.locator('#sheet-file').setInputFiles({ name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
      await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    }
    await tapSheet(page, 100, TASKS.lines[0][0] - 2, true);
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.type('x');
    assert.deepEqual(await state(), { typing: true, visibility: 'hidden' }, `${how}: Leiste steht`);
    // Wie auf dem iPhone: Der Tipp auf „Löschen“ nimmt der Eingabe den Fokus nicht immer
    if (how === 'Fokus bleibt') await page.evaluate(() => document.getElementById('sheet-remove').click());
    else await page.locator('#sheet-remove').tap();
    await page.waitForSelector('#sheet-layer', { state: 'hidden' });
    await settle(page);
    assert.deepEqual(await state(), { typing: false, visibility: 'visible' }, `${how}: nach dem Löschen`);
    await page.locator('label:has(#mode-text)').tap();
    await settle(page);
    assert.deepEqual(await state(), { typing: false, visibility: 'visible' }, `${how}: Leeres Blatt`);
    assert.ok(await reachable(), `${how}: „Als PDF“ lässt sich antippen`);
    await page.locator('label:has(#mode-sheet)').tap();
  }
  assert.deepEqual(errors, []);
  await context.close();
});

// R36: Am Laptop war das Blatt im Arbeitsblatt-Modus 331 px breit, die Schrift darauf kaum zu
// lesen. Jetzt füllt es zuerst die Spalte („Breite einpassen“), „Seite einpassen“ zeigt die ganze
// Seite im Fenster. Die Wahl bleibt gespeichert und steht nur da, wo beides verschieden ist.
for (const [lang, path, labels] of [['de', 'app/', ['Breite einpassen', 'Seite einpassen']], ['en', 'en/app/', ['Fit width', 'Fit page']]]) {
  test(`Arbeitsblatt am Laptop 1366 × 768 (${lang}): Blatt so breit wie die Spalte, Seite einpassen auf Wunsch`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage('desktop', { viewport: { width: 1366, height: 768 } });
    await openApp(page, `${site.url}${path}?hand=print`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    const width = async () => (await rect(page, '#page-frame')).width;

    assert.equal(await page.isVisible('#fit'), true, 'Wahl zu sehen');
    assert.deepEqual((await page.locator('#fit label').allTextContents()).map((t) => t.trim()), labels);
    for (const box of await page.locator('#fit label').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) assert.ok(box >= 44, `Wahl ${box} px hoch`);
    assert.equal(await page.isChecked('#fit-width'), true, 'Breite einpassen ist voreingestellt');
    const wide = await width();
    assert.ok(wide >= 600, `Blatt deutlich breiter als 338 px: ${wide}`);
    // Tipp auf die erste Linie: Das Feld sitzt auch auf dem breiten Blatt an der Linie
    await page.locator('#sheet-layer').scrollIntoViewIfNeeded();
    const layer = await page.locator('#sheet-layer').boundingBox();
    const k = layer.width / 595.28;
    await page.mouse.click(layer.x + 100 * MM * k, layer.y + (TASKS.lines[0][0] - 2) * MM * k);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? 'null')?.length === 1);
    const [field] = await storedFields(page);
    assert.ok(Math.abs(field.y + field.h - TASKS.lines[0][2] * MM) < 2 * MM, `Feld bis zur dritten Linie: ${JSON.stringify(field)}`);
    await page.keyboard.press('Escape');

    // Seite einpassen: die ganze Seite im Fenster, wie vorher
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('label:has(#fit-page)');
    await page.waitForFunction(() => document.getElementById('page-frame').getBoundingClientRect().width < 400);
    const whole = await rect(page, '#page-frame');
    assert.ok(Math.abs(whole.width - (768 - 300) / 1.4142) < 3, `Seite eingepasst: ${whole.width}`);
    assert.ok(whole.bottom <= 768, `ganze Seite im Fenster: ${whole.bottom}`);
    assert.equal(await page.evaluate(() => localStorage.getItem('handschrift.fit.v1')), '"page"');
    // Bleibt nach dem Neuladen
    await reloadApp(page);
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
    assert.equal(await page.isChecked('#fit-page'), true);
    assert.ok(Math.abs((await width()) - whole.width) < 1, 'nach dem Neuladen eingepasst');
    await page.click('label:has(#fit-width)');
    await page.waitForFunction(() => document.getElementById('page-frame').getBoundingClientRect().width >= 600);
    // Leeres Blatt: keine Wahl, die Vorschau passt wie immer ins Fenster
    await page.click('label:has(#mode-text)');
    await page.waitForFunction(() => document.getElementById('fit').hidden);
    assert.ok(Math.abs((await width()) - whole.width) < 3, 'Leeres Blatt: ganze Seite im Fenster');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// R02: Handyfoto eines Blatts auf dem Tisch, um 3,2° gedreht. Vorher richtete sich die Schräglage
// nach den Tischkanten, es fanden sich kaum Linien, und der Tisch kam mit ins PDF.
const DESK = deskJpeg(photoSheet(), { W: 1200, H: 1600, noise: 3 });
// Das Blatt im Speicher (IndexedDB) und am Rand seines Bilds: wie viele Pixel sind dunkel?
const storedPhoto = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open('siebwrite');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const all = req.result.transaction('sheet').objectStore('sheet').getAll();
    all.onsuccess = async () => {
      req.result.close();
      const sheet = all.result.find((x) => x?.pages?.length);
      const p = sheet.pages[0];
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([p.jpeg], { type: 'image/jpeg' }));
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      let dark = 0;
      let edge = 0;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (x > 2 && y > 2 && x < c.width - 3 && y < c.height - 3) continue;
          edge++;
          if (data[(y * c.width + x) * 4 + 1] < 150) dark++;
        }
      }
      resolve({ width: p.width, height: p.height, rules: p.rules.filter((r) => r.x1 - r.x0 > 340).length, all: p.rules.map((r) => [Math.round(r.y), Math.round(r.x0), Math.round(r.x1)]), dark: dark / edge });
    };
  };
}));

for (const device of ['desktop', 'phone']) {
  test(`Arbeitsblatt aus einem Handyfoto mit Tisch (${device}): zugeschnitten, gerade, alle Linien`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(DESK.jpeg) });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 30000 });
    const stored = await storedPhoto(page);
    assert.ok(Math.abs(stored.height / stored.width - 841.89 / 595.28) < 0.03, `aufs Blatt zugeschnitten (A4 hochkant): ${stored.width} × ${stored.height}`);
    assert.equal(stored.rules, 18, `alle 18 Antwortlinien gefunden: ${JSON.stringify(stored.all)}`);
    assert.ok(stored.dark < 0.02, `kein Tisch am Rand: ${stored.dark}`);
    // Ein Tipp knapp über die erste Linie: ein Feld so breit wie die Linien (20 bis 190 mm)
    await tapSheet(page, 100, 47, device !== 'desktop');
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
    const box = await page.evaluate(() => {
      const el = document.querySelector('#sheet-layer .sbox:not(.is-band)');
      const layer = document.getElementById('sheet-layer').getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { left: (r.left - layer.left) / layer.width, right: (r.right - layer.left) / layer.width };
    });
    assert.ok(Math.abs(box.left * 210 - 20) < 3 && Math.abs(box.right * 210 - 190) < 3, `Feld auf der Linie: ${JSON.stringify(box)}`);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// R27: Word-Datei, RTF, HEIC-Foto und PDF mit Passwort. Vorher hieß es bei allen „Das Bild ließ sich
// nicht öffnen“, und das PDF ließ sich gar nicht öffnen.
const LANG = {
  de: {
    path: 'app/', word: 'Word-Dateien kann Siebwrite nicht öffnen. Speichere das Blatt in Word als PDF und öffne das PDF.',
    rtf: 'RTF-Dateien kann Siebwrite nicht öffnen. Speichere oder drucke das Blatt in deinem Textprogramm als PDF und öffne das PDF.',
    heic: 'Dieser Browser kann HEIC-Fotos nicht öffnen. Speichere oder teile das Foto als JPG und öffne das JPG.',
    title: 'PDF mit Passwort', asks: /„Englisch\.pdf“ ist mit einem Passwort geschützt/, wrong: 'Das Passwort stimmt nicht. Versuch es noch einmal.',
    opened: 'Tippe auf eine Linie', none: 'Ohne Passwort lässt sich das PDF nicht öffnen.',
  },
  en: {
    path: 'en/app/', word: "Siebwrite can't open Word files. Save the worksheet as a PDF in Word and open the PDF.",
    rtf: "Siebwrite can't open RTF files. Save or print the worksheet as a PDF in your word processor and open the PDF.",
    heic: "This browser can't open HEIC photos. Save or share the photo as a JPG and open the JPG.",
    title: 'Password-protected PDF', asks: /“Englisch\.pdf” is password-protected/, wrong: "That password isn't right. Try again.",
    opened: 'Tap a line', none: "The PDF can't be opened without its password.",
  },
};
for (const [device, lang] of [['desktop', 'de'], ['phone', 'en']]) {
  const L = LANG[lang];
  test(`Falsche Datei fürs Arbeitsblatt und PDF mit Passwort (${device}, ${lang})`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}${L.path}?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    const toastIs = async (text) => {
      await page.waitForSelector('#toast:not([hidden])', { timeout: 20000 });
      await page.waitForFunction((t) => document.getElementById('toast').textContent.includes(t), text, { timeout: 20000 })
        .catch(async () => assert.fail(`Meldung „${text}“, da steht: ${await page.textContent('#toast')}`));
    };

    // Word: gleich ein Hinweis, ohne Versuch, die Datei als Bild zu lesen
    await page.setInputFiles('#sheet-file', { name: 'Arbeitsblatt Englisch.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK\x03\x04 kein Bild') });
    await toastIs(L.word);
    // RTF (TextEdit, WordPad): kein Word-Hinweis, Word ist oft gar nicht da
    await page.setInputFiles('#sheet-file', { name: 'Aufgabe.rtf', mimeType: 'application/rtf', buffer: Buffer.from('{\\rtf1 kein Bild}') });
    await toastIs(L.rtf);
    // HEIC vom iPhone: Chromium öffnet es nicht
    await page.setInputFiles('#sheet-file', { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('\0\0\0\x18ftypheic kein Bild') });
    await toastIs(L.heic);

    // PDF mit Passwort: erst falsch, dann richtig
    await page.setInputFiles('#sheet-file', { name: 'Englisch.pdf', mimeType: 'application/pdf', buffer: lockedPdf('geheim') });
    await page.waitForSelector('#pdf-password[open]', { timeout: 20000 });
    assert.equal(await page.textContent('#pdf-password-title'), L.title);
    assert.match(await page.textContent('#pdf-password-text'), L.asks);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pdf-password-input', 'Fokus im Passwortfeld');
    assert.equal(await page.textContent('#pdf-password-note'), '');
    await page.fill('#pdf-password-input', 'falsch');
    await page.press('#pdf-password-input', 'Enter');
    await page.waitForFunction(() => document.getElementById('pdf-password-note').textContent !== '', null, { timeout: 20000 });
    assert.equal(await page.textContent('#pdf-password-note'), L.wrong);
    assert.equal(await page.inputValue('#pdf-password-input'), '', 'das falsche Passwort ist weg');
    await page.fill('#pdf-password-input', 'geheim');
    await page.click('#pdf-password button[type=submit]');
    await toastIs(L.opened);
    assert.equal(await page.isVisible('#pdf-password'), false);
    await tapSheet(page, 100, 57, device !== 'desktop');
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');

    // Noch einmal öffnen und abbrechen (Knopf und Esc): das offene Blatt bleibt
    for (const how of ['Knopf', 'Esc']) {
      await page.setInputFiles('#sheet-file', { name: 'Englisch.pdf', mimeType: 'application/pdf', buffer: lockedPdf('geheim') });
      await page.waitForSelector('#pdf-password[open]', { timeout: 20000 });
      if (how === 'Knopf') await page.click('#pdf-password-cancel');
      else await page.keyboard.press('Escape');
      await toastIs(L.none);
      assert.equal(await page.isVisible('#pdf-password'), false, how);
      assert.equal(await page.locator('#sheet-layer .sbox:not(.is-band)').count(), 1, `${how}: das Blatt von vorher ist noch da`);
    }

    // Langer Name ohne Leerzeichen (Downloads, Scans): bricht im Fenster um, statt über den Rand zu laufen
    const long = 'Arbeitsblatt_Biologie_Klasse_7b_Fotosynthese_und_Zellatmung_Wiederholung_2026.pdf';
    await page.setInputFiles('#sheet-file', { name: long, mimeType: 'application/pdf', buffer: lockedPdf('geheim') });
    await page.waitForSelector('#pdf-password[open]', { timeout: 20000 });
    assert.ok((await page.textContent('#pdf-password-text')).includes(long));
    const fits = await page.evaluate(() => {
      const text = document.getElementById('pdf-password-text');
      return { text: text.scrollWidth <= text.clientWidth, page: document.documentElement.scrollWidth <= innerWidth };
    });
    assert.deepEqual(fits, { text: true, page: true }, 'der Name bleibt im Fenster, die Seite wird nicht breiter');
    await page.click('#pdf-password-cancel');
    await toastIs(L.none);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// R15: „Antworten einfügen“ überschrieb eigene Antworten ohne Rückgängig, und Antworten ohne Feld
// fielen ohne Hinweis weg. Jetzt: Schalter „Nur leere Felder füllen“, Hinweis im Dialog, Rückgängig.
for (const device of ['desktop', 'phone']) {
  const touch = device !== 'desktop';
  test(`Antworten einfügen (${device}): nur leere Felder, ohne Feld, Rückgängig`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    // Drei Felder: Aufgabe 1 (drei Linien), 2 und 3
    for (const [i, y] of [[1, 58], [2, 98], [3, 126]]) {
      await tapSheet(page, 100, y, touch);
      await page.waitForFunction((n) => document.querySelectorAll('#sheet-fields li').length === n, i);
      await page.keyboard.press('Escape');
    }
    const texts = () => page.$$eval('#sheet-fields li textarea', (all) => all.map((a) => a.value));
    await page.fill('#sheet-fields li:nth-child(2) textarea', 'Mein Chlorophyll');
    const PASTE = '1. Licht wird zu Zucker\n2. Chlorophyll\n3. Im Chloroplasten\n4. Zusatz\n5. Noch einer';
    const note = () => page.textContent('#paste-note');
    const toastText = () => page.evaluate(() => [...document.getElementById('toast').childNodes].filter((n) => n.nodeName !== 'BUTTON').map((n) => n.textContent).join(''));

    // Mit eigenem Text: Schalter da, der Dialog sagt, was wegfällt und was überschrieben wird
    await page.locator('#sheet-paste').scrollIntoViewIfNeeded();
    await page.click('#sheet-paste');
    await page.waitForSelector('#paste-dialog[open]');
    assert.equal(await page.isVisible('#paste-only-empty-row'), true, 'Schalter, weil ein Feld Text hat');
    assert.equal(await page.isChecked('#paste-only-empty'), false);
    assert.equal(await note(), '');
    await page.fill('#paste-text', PASTE);
    assert.equal(await note(), '2 Antworten bleiben ohne Feld. Ein Feld mit Text wird überschrieben.');
    await page.check('#paste-only-empty');
    assert.equal(await note(), '2 Antworten bleiben ohne Feld. Eine Antwort fällt weg, weil ihr Feld schon Text hat.');
    const box = await page.locator('#paste-only-empty-row').boundingBox();
    assert.ok(box.height >= 44, `Schalter mindestens 44 px hoch: ${box.height}`);
    await page.click('#paste-apply');
    await page.waitForSelector('#toast:not([hidden])');
    assert.equal(await toastText(),
      '2 Felder ausgefüllt. 2 Antworten bleiben ohne Feld. Eine Antwort fällt weg, weil ihr Feld schon Text hat.');
    assert.deepEqual(await texts(), ['Licht wird zu Zucker', 'Mein Chlorophyll', 'Im Chloroplasten'], 'eigene Antwort bleibt');
    // Rückgängig: wie vorher
    await page.click('#toast button:has-text("Rückgängig")');
    assert.deepEqual(await texts(), ['', 'Mein Chlorophyll', '']);

    // Ohne Schalter überschreibt „Verteilen“; Rückgängig holt die eigene Antwort zurück, auch nach Neuladen
    await page.click('#sheet-paste');
    await page.waitForSelector('#paste-dialog[open]');
    assert.equal(await page.isChecked('#paste-only-empty'), true, 'der Schalter bleibt, wie er war');
    await page.uncheck('#paste-only-empty');
    await page.fill('#paste-text', '1. Licht wird zu Zucker\n2. Chlorophyll\n3. Im Chloroplasten');
    assert.equal(await note(), 'Ein Feld mit Text wird überschrieben.');
    await page.click('#paste-apply');
    await page.waitForSelector('#toast:not([hidden])');
    assert.equal(await toastText(), '3 Felder ausgefüllt.');
    assert.deepEqual(await texts(), ['Licht wird zu Zucker', 'Chlorophyll', 'Im Chloroplasten']);
    await page.click('#toast button:has-text("Rückgängig")');
    assert.deepEqual(await texts(), ['', 'Mein Chlorophyll', '']);
    await reloadApp(page);
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll('#sheet-fields li').length === 3);
    assert.deepEqual(await texts(), ['', 'Mein Chlorophyll', ''], 'Rückgängig ist gespeichert');

    // Ohne Text in den Feldern gibt es keinen Schalter; nur Antworten ohne Feld füllen nichts
    await page.fill('#sheet-fields li:nth-child(2) textarea', '');
    await page.locator('#sheet-paste').scrollIntoViewIfNeeded();
    await page.click('#sheet-paste');
    await page.waitForSelector('#paste-dialog[open]');
    assert.equal(await page.isVisible('#paste-only-empty-row'), false);
    await page.fill('#paste-text', '5. Zu weit\n6. Auch zu weit');
    assert.equal(await note(), '2 Antworten bleiben ohne Feld.');
    await page.click('#paste-apply');
    await page.waitForSelector('#toast:not([hidden])');
    assert.equal(await toastText(), 'Kein Feld ausgefüllt. 2 Antworten bleiben ohne Feld.');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// R19: Mehrere Arbeitsblätter. Vorher gab es einen Platz; ein zweites Blatt überschrieb das erste
// samt Antworten ohne Rückfrage, Rückgängig nur 8 s lang.
function mathPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Mathe: Brüche', true);
  page.text(25 * MM, 45 * MM, 11, '1. Kürze 6/8.');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  page.line(25 * MM, 60 * MM, 185 * MM, 60 * MM);
  return Buffer.from(doc.toBytes());
}
// Was im Speicher liegt: Liste, Felder je Blatt, Schlüssel in IndexedDB, alles mit handschrift.
const stored = (page) => page.evaluate(() => new Promise((resolve) => {
  const list = JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? 'null');
  const fields = Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('handschrift.fields.v1.'))
    .map((k) => [k.slice(22), JSON.parse(localStorage.getItem(k)).map((f) => f.text)]));
  const keys = Object.keys(localStorage).filter((k) => k.startsWith('handschrift.'));
  const req = indexedDB.open('siebwrite');
  req.onsuccess = () => {
    const all = req.result.transaction('sheet').objectStore('sheet').getAllKeys();
    all.onsuccess = () => { req.result.close(); resolve({ list, fields, keys, db: all.result.map(String).sort() }); };
  };
}));
const savedRows = (page) => page.$$eval('#sheet-saved-list li', (all) => all.map((li) => [li.querySelector('.ssheet-name').textContent, li.querySelector('.ssheet-meta').textContent]));
const answerFirst = async (page, y, text, touch) => {
  await tapSheet(page, 100, y, touch);
  await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await page.waitForFunction((t) => Object.keys(localStorage).some((k) => k.startsWith('handschrift.fields.v1.') && localStorage.getItem(k).includes(t)), text);
};

for (const device of ['desktop', 'phone']) {
  const touch = device !== 'desktop';
  test(`Mehrere Arbeitsblätter (${device}): zweites Blatt, Liste, wechseln, löschen, Alle Daten löschen`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    assert.equal(await page.isVisible('#sheet-saved'), false, 'noch keine Liste');
    await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    await answerFirst(page, TASKS.lines[0][0] - 2, 'Licht wird zu Zucker', touch);

    // Zweites Blatt: keine Rückfrage, das erste bleibt samt Antwort und steht in der Liste
    await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("„Fotosynthese“ findest du unter „Weitere Blätter“.")', { timeout: 20000 });
    assert.equal(await page.isVisible('#ask-dialog'), false);
    assert.equal(await page.textContent('#sheet-name'), 'Mathe');
    assert.equal(await page.textContent('#sheet-saved-title'), 'Weitere Blätter');
    assert.deepEqual(await savedRows(page), [['Fotosynthese', '1 Seite, 1 von 1 Feld ausgefüllt']]);
    await answerFirst(page, 58, '3/4', touch);
    let s = await stored(page);
    assert.equal(s.list.list.length, 2);
    assert.deepEqual(s.db, s.list.list.map((e) => e.id).sort(), 'beide Blätter in IndexedDB unter ihrer Id');
    assert.deepEqual(Object.values(s.fields).sort(), [['3/4'], ['Licht wird zu Zucker']]);

    // Wechseln: Fotosynthese mit ihrer Antwort, Mathe rückt in die Liste
    await page.locator('#sheet-saved-list .ssheet-open').scrollIntoViewIfNeeded();
    await page.click('#sheet-saved-list .ssheet-open');
    await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Fotosynthese');
    assert.deepEqual(await page.$$eval('#sheet-fields textarea', (a) => a.map((x) => x.value)), ['Licht wird zu Zucker']);
    assert.deepEqual(await savedRows(page), [['Mathe', '1 Seite, 1 von 1 Feld ausgefüllt']]);
    // Nach dem Neuladen ist das zuletzt geöffnete offen
    await reloadApp(page);
    await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Fotosynthese', null, { timeout: 20000 });
    assert.deepEqual(await savedRows(page), [['Mathe', '1 Seite, 1 von 1 Feld ausgefüllt']]);

    // Löschen aus der Liste, Rückgängig, wieder löschen
    await page.locator('#sheet-saved-list .sfield-del').scrollIntoViewIfNeeded();
    assert.equal(await page.getAttribute('#sheet-saved-list .sfield-del', 'aria-label'), '„Mathe“ löschen');
    await page.click('#sheet-saved-list .sfield-del');
    await page.waitForSelector('#toast:not([hidden]):has-text("„Mathe“ gelöscht")');
    assert.equal(await page.isVisible('#sheet-saved'), false);
    assert.equal((await stored(page)).db.length, 1);
    await page.click('#toast button:has-text("Rückgängig")');
    await page.waitForSelector('#sheet-saved:not([hidden])');
    s = await stored(page);
    assert.equal(s.db.length, 2);
    assert.deepEqual(Object.values(s.fields).sort(), [['3/4'], ['Licht wird zu Zucker']], 'mit Antwort zurück');
    assert.equal(await page.textContent('#sheet-name'), 'Fotosynthese', 'das offene bleibt offen');
    await page.click('#sheet-saved-list .sfield-del');
    await page.waitForSelector('#toast:not([hidden]):has-text("„Mathe“ gelöscht")');
    s = await stored(page);
    assert.equal(s.db.length, 1);
    assert.equal(Object.keys(s.fields).length, 1, 'die Felder von Mathe sind mit weg');

    // „Löschen“ löscht das offene Blatt, dasselbe Wort wie in der Liste; die Liste heißt dann „Deine Blätter“
    await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("findest du unter")', { timeout: 20000 });
    assert.equal(await page.textContent('#sheet-remove'), 'Löschen');
    await page.click('#sheet-remove');
    await page.waitForSelector('#toast:not([hidden]):has-text("„Mathe“ gelöscht")');
    assert.equal(await page.textContent('#sheet-saved-title'), 'Deine Blätter');
    assert.deepEqual(await savedRows(page), [['Fotosynthese', '1 Seite, 1 von 1 Feld ausgefüllt']]);

    // Alle Daten löschen: alle Blätter, die Liste und alle Felder sind weg
    await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    assert.equal((await stored(page)).db.length, 2);
    await page.click('#clear-all');
    await page.waitForSelector('#ask-dialog[open]');
    assert.match(await page.textContent('#ask-text'), /alle Arbeitsblätter mit ihren Antworten/);
    await Promise.all([page.waitForEvent('load'), page.click('#ask-actions button:has-text("Alle Daten löschen")')]);
    await page.waitForSelector('html[data-ready]', { state: 'attached' });
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('handschrift.'))), []);
    assert.equal(await page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'siebwrite')), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Prüfung R19: Ein Doppelklick oder Doppeltipp auf × löschte auch das Blatt, das danach unter den
// Finger rückte, und nur eins ließ sich zurückholen. Jetzt nimmt die Liste nach dem Löschen kurz
// keinen Tipp an, und „Rückgängig“ holt alles, was kurz nacheinander gelöscht wurde.
for (const device of ['desktop', 'phone']) {
  const touch = device !== 'desktop';
  test(`Mehrere Arbeitsblätter (${device}): Doppeltipp auf × löscht eins, Rückgängig holt alle`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    for (const name of ['Alpha', 'Beta', 'Gamma']) {
      await page.setInputFiles('#sheet-file', { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: mathPdf() });
      await page.waitForFunction((n) => document.getElementById('sheet-name').textContent === n, name, { timeout: 20000 });
      await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
      await answerFirst(page, 58, `Antwort ${name}`, touch);
    }
    const answers = async () => Object.values((await stored(page)).fields).map(([t]) => t).sort();
    assert.deepEqual((await savedRows(page)).map(([n]) => n), ['Beta', 'Alpha']);

    // Doppelt auf das × von Beta: Danach steht Alpha an seiner Stelle und bleibt
    // Die Liste in die Mitte, damit die Meldung unten sie nicht verdeckt
    const center = () => page.evaluate(() => document.getElementById('sheet-saved').scrollIntoView({ block: 'center' }));
    await center();
    const box = await page.locator('#sheet-saved-list li:first-child .sfield-del').boundingBox();
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    if (touch) {
      await page.touchscreen.tap(...at);
      await page.waitForTimeout(250);
      await page.touchscreen.tap(...at);
    } else {
      await page.mouse.dblclick(...at);
    }
    await page.waitForSelector('#toast:not([hidden]):has-text("„Beta“ gelöscht")');
    await page.waitForTimeout(800); // Zeit für einen zweiten Löschvorgang, falls es einen gäbe
    assert.deepEqual((await savedRows(page)).map(([n]) => n), ['Alpha'], 'nur Beta ist gelöscht');
    assert.equal((await stored(page)).db.length, 2);
    assert.match(await page.textContent('#toast'), /„Beta“ gelöscht/, 'die Meldung mit Rückgängig steht noch');

    // Nach der Pause ein zweites mit Absicht: Rückgängig holt beide samt Antworten
    await center();
    if (touch) await page.locator('#sheet-saved-list .sfield-del').tap();
    else await page.click('#sheet-saved-list .sfield-del');
    await page.waitForSelector('#toast:not([hidden]):has-text("2 Blätter gelöscht")');
    assert.equal(await page.isVisible('#sheet-saved'), false);
    assert.deepEqual(await answers(), ['Antwort Gamma']);
    await page.click('#toast button:has-text("Rückgängig")');
    await page.waitForFunction(() => document.querySelectorAll('#sheet-saved-list li').length === 2);
    assert.deepEqual((await savedRows(page)).map(([n]) => n), ['Beta', 'Alpha'], 'in der alten Reihenfolge');
    assert.deepEqual(await answers(), ['Antwort Alpha', 'Antwort Beta', 'Antwort Gamma']);
    assert.equal((await stored(page)).db.length, 3);

    // „Löschen“ am offenen Blatt und gleich danach × in der Liste: Rückgängig holt beide, das offene ist wieder offen
    await page.locator('#sheet-remove').scrollIntoViewIfNeeded();
    await page.click('#sheet-remove');
    await page.waitForSelector('#toast:not([hidden]):has-text("„Gamma“ gelöscht")');
    await center();
    await page.click('#sheet-saved-list li:first-child .sfield-del');
    await page.waitForSelector('#toast:not([hidden]):has-text("2 Blätter gelöscht")');
    assert.deepEqual((await savedRows(page)).map(([n]) => n), ['Alpha']);
    await page.click('#toast button:has-text("Rückgängig")');
    await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Gamma');
    await page.waitForFunction(() => document.querySelectorAll('#sheet-saved-list li').length === 2);
    assert.deepEqual(await page.$$eval('#sheet-fields textarea', (a) => a.map((x) => x.value)), ['Antwort Gamma']);
    assert.deepEqual(await answers(), ['Antwort Alpha', 'Antwort Beta', 'Antwort Gamma']);
    const s = await stored(page);
    assert.equal(s.db.length, 3);
    assert.equal(s.list.list.find((e) => e.id === s.list.current)?.name, 'Gamma');

    if (!touch) {
      // Mit der Tastatur: Nach Öffnen und Löschen bleibt der Fokus in der Liste
      await page.focus('#sheet-saved-list li:first-child .ssheet-open');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Beta');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('#sheet-saved-list li')?.dataset.id != null), true, 'Fokus nach dem Öffnen');
      await page.focus('#sheet-saved-list li:first-child .sfield-del');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#toast:not([hidden]):has-text("gelöscht")');
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ssheet-open')), true, 'Fokus nach dem Löschen');
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Prüfung R19: Die Liste stand erst da, wenn IndexedDB das offene Blatt geliefert hatte, und schob
// dann die Einstellungen nach unten. Sie kommt aus dem localStorage und steht gleich beim Start.
test('Mehrere Arbeitsblätter: Liste steht beim Start, bevor das Blatt geladen ist', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("findest du unter")', { timeout: 20000 });
  // IndexedDB antwortet nicht: Das Blatt kommt nie, die Liste muss trotzdem stimmen
  await page.addInitScript(() => { IDBFactory.prototype.open = () => ({}); });
  await reloadApp(page);
  assert.equal(await page.isVisible('#sheet-saved'), true);
  assert.equal(await page.textContent('#sheet-saved-title'), 'Weitere Blätter');
  assert.deepEqual(await savedRows(page), [['Fotosynthese', '1 Seite, noch keine Felder']], 'ohne das offene Blatt');
  assert.deepEqual(errors, []);
  await context.close();
});

// Ähnliche Namen: Abgeschnitten sahen zwei Zeilen am Handy und iPad hochkant gleich aus.
for (const device of ['ipad', 'phone']) {
  test(`Mehrere Arbeitsblätter (${device}): lange Namen stehen ganz in der Liste`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    const names = ['Arbeitsblatt Biologie Klasse 7b Fotosynthese', 'Arbeitsblatt Biologie Klasse 7b Zellatmung', 'Kurz'];
    for (const [i, name] of names.entries()) {
      await page.setInputFiles('#sheet-file', { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: mathPdf() });
      await page.waitForFunction((n) => document.querySelectorAll('#sheet-saved-list li').length === n, i, { timeout: 20000 });
      await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    }
    const rows = await page.$$eval('#sheet-saved-list .ssheet-name', (all) => all.map((el) => ({ text: el.textContent, cut: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight })));
    assert.deepEqual(rows, names.slice(0, 2).reverse().map((text) => ({ text, cut: false })));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'die Seite wird nicht breiter');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Das eine Blatt von früher (IndexedDB-Schlüssel 'current', Felder unter handschrift.sheet.v1)
// wird beim ersten Start übernommen, samt Antwort.
test('Mehrere Arbeitsblätter: das Blatt von früher wird samt Antworten übernommen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  await answerFirst(page, TASKS.lines[0][0] - 2, 'Alte Antwort', false);
  // Speicher ins alte Format bringen, wie ihn die Version mit einem Blatt hinterließ
  const id = await page.evaluate(() => new Promise((resolve) => {
    const { current } = JSON.parse(localStorage.getItem('handschrift.sheets.v1'));
    const fields = JSON.parse(localStorage.getItem(`handschrift.fields.v1.${current}`));
    localStorage.removeItem('handschrift.sheets.v1');
    localStorage.removeItem(`handschrift.fields.v1.${current}`);
    localStorage.setItem('handschrift.sheet.v1', JSON.stringify({ id: current, fields }));
    const req = indexedDB.open('siebwrite');
    req.onsuccess = () => {
      const tx = req.result.transaction('sheet', 'readwrite');
      const store = tx.objectStore('sheet');
      store.get(current).onsuccess = (e) => { store.put(e.target.result, 'current'); store.delete(current); };
      tx.oncomplete = () => { req.result.close(); resolve(current); };
    };
  }));
  await reloadApp(page);
  await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Fotosynthese', null, { timeout: 20000 });
  assert.deepEqual(await page.$$eval('#sheet-fields textarea', (a) => a.map((x) => x.value)), ['Alte Antwort']);
  const s = await stored(page);
  assert.deepEqual(s.db, [id], 'unter der Id, nicht mehr unter current');
  assert.equal(s.list.current, id);
  assert.deepEqual(s.fields, { [id]: ['Alte Antwort'] });
  assert.equal(s.keys.includes('handschrift.sheet.v1'), false, 'der alte Schlüssel ist weg');
  // Danach ein zweites Blatt: das übernommene bleibt in der Liste
  await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("findest du unter")', { timeout: 20000 });
  assert.deepEqual(await savedRows(page), [['Fotosynthese', '1 Seite, 1 von 1 Feld ausgefüllt']]);
  assert.deepEqual(errors, []);
  await context.close();
});

// Speichert der Browser keine Blätter (hier: Speicher voll), geht das offene beim Wechsel
// verloren. Dann fragt die App, bevor es ersetzt wird, wenn Felder Text haben. Die Meldung
// schickt nur zu „Weitere Blätter“, wenn es die Liste gibt; lange Namen bleiben im Fenster.
test('Mehrere Arbeitsblätter: Speicher voll, Rückfrage vor dem Ersetzen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await page.addInitScript(() => {
    window.full = true;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (window.full) throw new DOMException('voll', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  const long = 'Arbeitsblatt_Biologie_Klasse_7b_Fotosynthese_und_Zellatmung_Wiederholung_2026';
  await page.setInputFiles('#sheet-file', { name: `${long}.pdf`, mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Der Speicher im Browser ist voll")', { timeout: 20000 });
  assert.equal(await page.textContent('#toast'), 'Der Speicher im Browser ist voll, das Blatt bleibt nur bis zum Neuladen.', 'ohne Liste kein Hinweis auf „Weitere Blätter“');
  assert.equal(await page.isVisible('#sheet-saved'), false);
  await tapSheet(page, 100, TASKS.lines[0][0] - 2, false);
  await page.keyboard.type('Nicht gespeichert');
  await page.keyboard.press('Escape');
  await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#ask-dialog[open]', { timeout: 20000 });
  assert.equal(await page.textContent('#ask-title'), 'Anderes Blatt öffnen?');
  assert.match(await page.textContent('#ask-text'), new RegExp(`„${long}“ ist nicht gespeichert`));
  assert.equal(await page.$eval('#ask-text p', (p) => p.scrollWidth <= p.clientWidth), true, 'der lange Name bricht im Fenster um');
  await page.click('#ask-actions button:has-text("Abbrechen")');
  assert.equal(await page.textContent('#sheet-name'), long, 'abgebrochen: das Blatt bleibt');
  assert.deepEqual(await page.$$eval('#sheet-fields textarea', (a) => a.map((x) => x.value)), ['Nicht gespeichert']);
  await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#ask-dialog[open]', { timeout: 20000 });
  await page.click('#ask-actions button:has-text("Anderes Blatt öffnen")');
  // Der Name steht schon da, während das Blatt noch in den Speicher geht. Erst wenn es ganz offen
  // ist (#sheet-status leer), ist der Versuch vorbei; gab der Test den Speicher vorher frei,
  // landete Mathe doch darin (CI, wo IndexedDB langsamer antwortet).
  await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Mathe' && !document.getElementById('sheet-status').textContent);
  assert.equal(await page.isVisible('#sheet-saved'), false, 'nichts gespeichert, keine Liste');

  // Liegt ein anderes Blatt im Speicher, nennt die Meldung die Liste, wo man Platz machen kann
  await page.evaluate(() => { window.full = false; });
  await page.setInputFiles('#sheet-file', { name: 'Deutsch.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  await page.evaluate(() => { window.full = true; });
  await page.setInputFiles('#sheet-file', { name: 'Englisch.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Der Speicher im Browser ist voll")', { timeout: 20000 });
  assert.match(await page.textContent('#toast'), /Lösch unter „Weitere Blätter“, was du nicht mehr brauchst\./);
  assert.deepEqual(await savedRows(page), [['Deutsch', '1 Seite, noch keine Felder']]);
  assert.deepEqual(errors, []);
  await context.close();
});

// Wer ein Blatt wählt, während das vorige noch aufgeht (hier antwortet IndexedDB eine Sekunde zu
// spät, wie auf einem langsamen Gerät), dem geht die Wahl nicht still verloren: Es kommt danach dran.
test('Mehrere Arbeitsblätter: gewählt, während das vorige noch aufgeht, kommt das Blatt danach', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const req = open.apply(this, args);
      let done = null;
      Object.defineProperty(req, 'onsuccess', { get: () => done, set: (fn) => { done = fn; } });
      req.addEventListener('success', (e) => setTimeout(() => done?.call(req, e), 1000));
      return req;
    };
  });
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Fotosynthese');
  assert.notEqual(await page.textContent('#sheet-status'), '', 'Fotosynthese geht noch in den Speicher');
  await page.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("„Fotosynthese“ findest du unter")', { timeout: 20000 });
  assert.equal(await page.textContent('#sheet-name'), 'Mathe');
  assert.deepEqual(await savedRows(page), [['Fotosynthese', '1 Seite, noch keine Felder']]);
  assert.deepEqual(errors, []);
  await context.close();
});

// Zwei Tabs: Wird das offene Blatt im anderen Tab gelöscht, geht es hier zu, und die Liste folgt.
test('Mehrere Arbeitsblätter: zwei Tabs', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  const other = await context.newPage();
  const otherErrors = [];
  other.on('pageerror', (e) => otherErrors.push(String(e)));
  await openApp(other, `${site.url}app/?hand=print#setzen`);
  await other.waitForFunction(() => document.getElementById('sheet-name').textContent === 'Fotosynthese', null, { timeout: 20000 });
  await other.setInputFiles('#sheet-file', { name: 'Mathe.pdf', mimeType: 'application/pdf', buffer: mathPdf() });
  await other.waitForSelector('#toast:not([hidden]):has-text("findest du unter")', { timeout: 20000 });
  // Der erste Tab sieht Mathe in der Liste
  await page.waitForFunction(() => document.querySelector('#sheet-saved-list .ssheet-name')?.textContent === 'Mathe');
  // Im anderen Tab Fotosynthese löschen: Hier geht sie zu
  await other.click('#sheet-saved-list .sfield-del');
  await page.waitForSelector('#toast:not([hidden]):has-text("in einem anderen Tab gelöscht")');
  assert.equal(await page.textContent('#sheet-name'), '');
  assert.deepEqual(await savedRows(page), [['Mathe', '1 Seite, noch keine Felder']]);
  assert.deepEqual([...errors, ...otherErrors], []);
  await context.close();
});

// Langes Blatt (R38): Auf dem iPad baut die App die GoodNotes-Dateien nach einer Tipp-Pause Seite
// für Seite vor und behält die Datei einer Seite, die sich nicht geändert hat. Ändert sich danach
// ein Feld auf Seite 1, ist nur deren Datei neu, die von Seite 2 bleibt Byte für Byte dieselbe.
test('Langes Blatt (ipad): GoodNotes je Seite vorbereitet, unveränderte Seiten behalten ihre Datei', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0;
    navigator.share = async (data) => {
      window.__shared.push(await Promise.all(data.files.map(async (f) => ({ name: f.name, bytes: [...new Uint8Array(await f.arrayBuffer())] }))));
    };
  });
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Zwei.pdf', mimeType: 'application/pdf', buffer: twoPagePdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  const type = async (text) => {
    await page.locator('#sheet-layer .sbox.is-selected').tap();
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.type(text);
    await page.locator('.sedit-done').tap();
  };
  await tapSheet(page, 100, 98, true);
  await type('Eins');
  await page.tap('#page-next');
  await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '2/2');
  await tapSheet(page, 100, 98, true);
  await type('Zwei');
  const share = async () => {
    const n = await page.evaluate(() => window.__shared.length);
    await page.locator('#save-goodnotes').tap();
    await page.waitForFunction((k) => window.__shared.length > k, n);
    return (await page.evaluate(() => window.__shared.at(-1))).map((f) => ({ name: f.name, bytes: Uint8Array.from(f.bytes) }));
  };
  // Größe der Striche in der Datei (notes/…): wächst mit jedem Buchstaben
  const ink = (file) => {
    const entries = readStoredZip(file.bytes);
    return entries.get([...entries.keys()].find((k) => k.startsWith('notes/'))).length;
  };
  // Nach der Pause vorbereitet: Der Tipp nimmt die fertigen Dateien
  await page.waitForTimeout(2500);
  const before = await share();
  assert.deepEqual(before.map((f) => f.name), ['Handschrift - Zwei (Seite 1 von 2).goodnotes', 'Handschrift - Zwei (Seite 2 von 2).goodnotes']);
  assert.ok(ink(before[0]) > 0 && ink(before[1]) > 0, 'beide Seiten haben Striche');

  // Seite 1 ändern und sofort speichern (die Vorbereitung ist noch nicht dran)
  await page.tap('#page-prev');
  await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '1/2');
  await page.locator('#sheet-layer .sbox:not(.is-band)').first().tap();
  await type(' und drei');
  const typed = await share();
  assert.ok(ink(typed[0]) > ink(before[0]), 'Seite 1 hat die neuen Striche');
  assert.deepEqual(typed[1].bytes, before[1].bytes, 'Seite 2 ist dieselbe Datei');
  // Und wieder vorbereitet: dasselbe Ergebnis
  await page.waitForTimeout(2500);
  const again = await share();
  assert.equal(ink(again[0]), ink(typed[0]));
  assert.deepEqual(again[1].bytes, before[1].bytes);
  assert.deepEqual(errors, []);
  await context.close();
});

// Ankreuzkästchen (R48): „☐ ja ☐ nein“ mit 4-mm-Kästchen. Ein Tipp setzt ein Kreuz in
// Kästchengröße, ein weiterer nimmt es weg; ein Tipp auf „ja“ daneben trifft auch. Mit der
// Tastatur: Tab und Leertaste. Ohne Linie entsteht ein Feld von 40 mm, nicht über anderen Feldern.
const CHECKS = { y: 60, boxes: [25, 45], size: 4 };
function checkboxPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt Biologie', true);
  page.text(25 * MM, 50 * MM, 11, '1. Ist Chlorophyll grün?');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (const x of CHECKS.boxes) page.rect(x * MM, CHECKS.y * MM, CHECKS.size * MM, CHECKS.size * MM);
  page.text(31 * MM, (CHECKS.y + 3.5) * MM, 11, 'ja');
  page.text(51 * MM, (CHECKS.y + 3.5) * MM, 11, 'nein');
  page.text(25 * MM, 90 * MM, 11, '2. Notizen');
  return Buffer.from(doc.toBytes());
}

for (const device of ['desktop', 'ipad']) {
  const touch = device !== 'desktop';
  test(`Ankreuzkästchen (${device}): Tipp setzt und nimmt das Kreuz, ohne Linie ein Feld von 40 mm`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Kreuze.pdf', mimeType: 'application/pdf', buffer: checkboxPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    await page.waitForSelector('#sheet-layer .scheck');
    const states = () => page.$$eval('#sheet-layer .scheck', (els) => els.map((el) => [el.getAttribute('aria-label'), el.getAttribute('aria-checked')]));
    assert.deepEqual(await states(), [['Ankreuzkästchen 1', 'false'], ['Ankreuzkästchen 2', 'false']]);
    // Tinte im Kästchen auf der Vorschau (das gedruckte Kästchen ist schwarz, das Kreuz blau)
    const inkIn = (xmm) => page.evaluate(({ xmm, y, s }) => {
      const c = document.getElementById('preview');
      const k = c.width / 595.28;
      const mm = 72 / 25.4;
      const d = c.getContext('2d').getImageData(Math.round((xmm + 0.8) * mm * k), Math.round((y + 0.8) * mm * k), Math.round((s - 1.6) * mm * k), Math.round((s - 1.6) * mm * k)).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 40) n++;
      return n;
    }, { xmm, y: CHECKS.y, s: CHECKS.size });
    const crosses = async () => (await storedFields(page)).filter((f) => f.check);
    assert.equal(await inkIn(25), 0);

    // Tipp ins erste Kästchen: Kreuz
    await tapSheet(page, 27, CHECKS.y + 2, touch);
    await page.waitForFunction(() => document.querySelector('#sheet-layer .scheck')?.getAttribute('aria-checked') === 'true');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]').some((f) => f.check));
    const [cross] = await crosses();
    assert.ok(Math.abs(cross.x - 25 * MM) < 1 && Math.abs(cross.w - 4 * MM) < 1.5, `Kreuz in Kästchengröße: ${JSON.stringify(cross)}`);
    await settle(page);
    assert.ok(await inkIn(25) > 5, 'Kreuz in der Vorschau');
    assert.equal(await inkIn(45), 0);
    assert.equal(await page.locator('#sheet-fields li').count(), 0, 'ein Kreuz ist kein Feld in der Liste');
    assert.equal(await page.isVisible('#sheet-paste'), false, 'ohne Felder kein „Antworten einfügen“');

    // Noch ein Tipp: weg
    await tapSheet(page, 27, CHECKS.y + 2, touch);
    await page.waitForFunction(() => document.querySelector('#sheet-layer .scheck')?.getAttribute('aria-checked') === 'false');
    await settle(page);
    assert.equal(await inkIn(25), 0);
    // Auf „nein“ neben dem zweiten Kästchen: trifft das zweite
    await tapSheet(page, 51.5, CHECKS.y + 2, touch);
    await page.waitForFunction(() => document.querySelectorAll('#sheet-layer .scheck')[1]?.getAttribute('aria-checked') === 'true');
    assert.deepEqual((await states()).map((s) => s[1]), ['false', 'true']);

    if (!touch) {
      // Tastatur: Fokus aufs erste Kästchen, Leertaste kreuzt an, noch einmal nimmt es weg
      await page.locator('#sheet-layer .scheck').first().focus();
      await page.keyboard.press('Space');
      assert.deepEqual((await states()).map((s) => s[1]), ['true', 'true']);
      assert.equal(await page.evaluate(() => document.activeElement?.className), 'scheck', 'Fokus bleibt');
      await page.keyboard.press('Space');
      assert.deepEqual((await states()).map((s) => s[1]), ['false', 'true']);
    }

    // Knapp daneben: 4 mm links vom Kästchen „ja“ (auf dem iPad hochkant 8 px neben seinem Rand,
    // außerhalb der 11 mm um das Kästchen). Die Trefferfläche misst auf dem Bildschirm mindestens
    // 44 px, also gibt es ein Kreuz und kein Feld ohne Linie über beiden Optionen.
    await tapSheet(page, 21, CHECKS.y + 2, touch);
    await page.waitForFunction(() => document.querySelector('#sheet-layer .scheck')?.getAttribute('aria-checked') === 'true');
    assert.equal(await page.locator('#sheet-layer .sbox:not(.is-band)').count(), 0, 'kein Feld');
    await tapSheet(page, 21, CHECKS.y + 2, touch);
    await page.waitForFunction(() => document.querySelector('#sheet-layer .scheck')?.getAttribute('aria-checked') === 'false');

    // Ohne Linie: ein Feld von 40 mm, das nicht über das nächste reicht
    await tapSheet(page, 100, 120, touch);
    await page.waitForSelector('#sheet-layer .sbox:not(.is-band)');
    if (touch) await page.locator('.sedit-done').tap();
    else await page.keyboard.press('Escape');
    await tapSheet(page, 80, 121, touch);
    await page.waitForFunction(() => document.querySelectorAll('#sheet-layer .sbox:not(.is-band)').length === 2);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]').filter((f) => !f.check).length === 2);
    const [a, b] = (await storedFields(page)).filter((f) => !f.check).sort((p, q) => p.x - q.x);
    assert.ok(Math.abs(b.w - 40 * MM) < 0.5, `erstes Feld 40 mm: ${b.w / MM}`);
    assert.ok(a.x + a.w <= b.x, `zweites Feld endet vor dem ersten: ${(a.x + a.w) / MM} ≤ ${b.x / MM}`);
    assert.ok(a.w < 40 * MM && a.w > 15 * MM, `${a.w / MM} mm`);

    // Nach dem Neuladen ist das Kreuz noch da
    await reloadApp(page);
    await page.waitForSelector('#sheet-layer .scheck');
    assert.deepEqual((await states()).map((s) => s[1]), ['false', 'true']);
    assert.equal(await page.locator('#sheet-fields li').count(), 2);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Felder mit der Tastatur (R52): „Feld hinzufügen“ legt ein Feld an der nächsten freien Linie an,
// Esc bringt den Fokus ans Feld. Dort verschieben die Pfeiltasten (an einer Linie springt es zur
// nächsten freien), Umschalt+Pfeil ändert die Größe, Enter schreibt, Entf löscht.
test('Arbeitsblatt mit der Tastatur: Feld hinzufügen, verschieben, Größe, schreiben, löschen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  assert.equal(await page.isVisible('#sheet-add'), true);
  const fields = () => storedFields(page).then((list) => list.map((f) => ({ ...f, x: f.x / MM, y: f.y / MM, w: f.w / MM, h: f.h / MM })));
  const stored = (n) => page.waitForFunction((k) => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]').length === k, n);
  const focused = () => page.evaluate(() => {
    const el = document.activeElement;
    return { cls: el?.className, role: el?.getAttribute('role'), label: el?.getAttribute('aria-label'), tab: el?.tabIndex };
  });

  // Erstes Feld: über die drei Linien von Aufgabe 1, die Eingabe hat den Fokus
  await page.focus('#sheet-add');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.keyboard.type('Erste');
  await page.keyboard.press('Escape');
  assert.deepEqual(await focused(), { cls: 'sbox', role: 'button', label: 'Feld 1', tab: 0 });
  await stored(1);
  let [one] = await fields();
  assert.ok(Math.abs(one.y + one.h - TASKS.lines[0][2]) < 2, `Feld 1 reicht bis Linie 3: ${JSON.stringify(one)}`);
  assert.match(await page.$eval('#sbox-keys', (el) => el.textContent), /^Mit Enter schreibst du in das Feld\./);
  assert.equal(await page.getAttribute('#sheet-layer .sbox:not(.is-band)', 'aria-describedby'), 'sbox-keys');

  // Zweites: die nächste freie Linie (Aufgabe 2)
  await page.focus('#sheet-add');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.keyboard.type('Zweite');
  await page.keyboard.press('Enter');
  assert.equal((await focused()).label, 'Feld 2');
  await stored(2);
  let two = (await fields()).find((f) => f.text === 'Zweite');
  assert.ok(Math.abs(two.y + two.h - TASKS.lines[1][0]) < 2, `Feld 2 an Linie 100: ${JSON.stringify(two)}`);

  // Pfeil runter: springt zur nächsten freien Linie (Aufgabe 3), hoch wieder zurück
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Feld 2');
  await page.waitForTimeout(500);
  two = (await fields()).find((f) => f.text === 'Zweite');
  assert.ok(Math.abs(two.y + two.h - TASKS.lines[2][0]) < 2, `Feld 2 an Linie 128: ${JSON.stringify(two)}`);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(500);
  two = (await fields()).find((f) => f.text === 'Zweite');
  assert.ok(Math.abs(two.y + two.h - TASKS.lines[1][0]) < 2, `wieder an Linie 100: ${JSON.stringify(two)}`);
  const at = two;

  // Pfeil rechts: 1 mm; danach liegt es nicht mehr genau an der Linie, Pfeil runter auch 1 mm
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  two = (await fields()).find((f) => f.text === 'Zweite');
  assert.ok(Math.abs(two.x - at.x - 1) < 0.05 && Math.abs(two.y - at.y - 1) < 0.05, `1 mm nach rechts und unten: ${JSON.stringify(two)}`);
  // Umschalt+Pfeil: Größe
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowDown');
  await page.waitForTimeout(500);
  const sized = (await fields()).find((f) => f.text === 'Zweite');
  assert.ok(Math.abs(sized.w - (two.w - 2)) < 0.05 && Math.abs(sized.h - (two.h + 1)) < 0.05 && Math.abs(sized.x - two.x) < 0.05, `Größe: ${JSON.stringify(sized)}`);
  assert.equal((await focused()).label, 'Feld 2', 'der Fokus bleibt am Feld');

  // Enter: schreiben; Tab-Reihenfolge folgt dem Blatt
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  assert.equal(await page.inputValue('.sedit textarea'), 'Zweite');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Tab');
  assert.equal((await focused()).label, 'Feld 1');
  await page.keyboard.press('Tab');
  assert.equal((await focused()).label, 'Feld 2');

  // Entf: löscht, mit Rückgängig; der Fokus geht zum Feld davor
  await page.keyboard.press('Delete');
  await page.waitForSelector('#toast:not([hidden]):has-text("Feld gelöscht")');
  await stored(1);
  assert.equal((await focused()).label, 'Feld 1');
  // „Fertig“ mit der Maus: kein Fokusring am Feld
  await page.click('#sheet-layer .sbox:not(.is-band)');
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.click('.sedit-done');
  assert.notEqual((await focused()).cls, 'sbox');
  assert.deepEqual(errors, []);
  await context.close();
});

// Ohne freie Linie legt „Feld hinzufügen“ ein Feld für eine Zeile an einer freien Stelle an.
test('Feld hinzufügen: ohne freie Linie eine freie Stelle', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Fotosynthese.pdf', mimeType: 'application/pdf', buffer: tightPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  for (let i = 0; i < 4; i++) {
    await page.click('#sheet-add');
    await page.waitForFunction((n) => document.querySelectorAll('#sheet-layer .sbox:not(.is-band)').length === n, i + 1);
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.press('Escape');
  }
  await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]').length === 4);
  const list = (await storedFields(page)).sort((a, b) => a.y - b.y);
  assert.equal(list.length, 4);
  const last = list[3];
  assert.ok(last.y > TASKS.lines[2][0] * MM, `das vierte liegt unter den Linien: ${last.y / MM}`);
  assert.ok(Math.abs(last.w - 40 * MM) < 1, `${last.w / MM} mm breit`);
  for (const a of list) for (const b of list) if (a !== b) assert.ok(a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01 || a.x + a.w <= b.x || b.x + b.w <= a.x, 'keine Felder übereinander');
  assert.deepEqual(errors, []);
  await context.close();
});

// Mängel aus der Prüfung von R52: Ein Klick neben das Feld lässt den Fokus nicht am Feld stehen
// (sonst bliebe der Ring, und die Pfeiltasten verschöben es statt zu rollen). Springt ein Feld per
// Pfeil zur nächsten Linie außerhalb des Fensters, rollt die Seite mit. Wird das letzte Feld mit
// Entf gelöscht, geht der Fokus zu „Feld hinzufügen“.
function farPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt Biologie', true);
  page.text(25 * MM, 50 * MM, 11, '1. Wie heißt das grüne Blattpigment?');
  page.text(25 * MM, 260 * MM, 11, '2. Was brauchen Pflanzen zum Wachsen?');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (const y of [60, 275]) page.line(25 * MM, y * MM, 185 * MM, y * MM);
  return Buffer.from(doc.toBytes());
}

test('Arbeitsblatt mit der Tastatur: Klick daneben, Sprung außer Sicht, letztes Feld gelöscht', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Weit.pdf', mimeType: 'application/pdf', buffer: farPdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  const one = async () => (await storedFields(page))[0];
  const active = () => page.evaluate(() => {
    const el = document.activeElement;
    return { tag: el?.tagName, cls: el?.className, id: el?.id, label: el?.getAttribute('aria-label'), ring: Boolean(el?.matches(':focus-visible')) };
  });

  // Feld an Linie 1, tippen, Esc: Fokus am Feld, oben im Fenster
  await page.focus('#sheet-add');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.keyboard.type('Chlorophyll');
  await page.keyboard.press('Escape');
  assert.equal((await active()).label, 'Feld 1');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  // Pfeil runter: springt zur Linie bei 275 mm, weit unter dem Fenster; die Seite rollt mit
  await page.keyboard.press('ArrowDown');
  const inView = () => page.evaluate(() => {
    const r = document.activeElement.getBoundingClientRect();
    const head = document.querySelector('.top').getBoundingClientRect().bottom;
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), head: Math.round(head), vh: innerHeight };
  });
  let v = await inView();
  assert.ok(v.top >= v.head && v.bottom <= v.vh, `Feld nach dem Sprung im Fenster: ${JSON.stringify(v)}`);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]')[0]?.y > 250 * 72 / 25.4);
  // und wieder hoch
  await page.keyboard.press('ArrowUp');
  v = await inView();
  assert.ok(v.top >= v.head && v.bottom <= v.vh, `Feld nach dem Sprung zurück im Fenster: ${JSON.stringify(v)}`);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]')[0]?.y < 60 * 72 / 25.4);
  const before = await one();

  // Mit der Maus ins Feld, tippen, daneben klicken: Der Fokus geht nicht ans Feld, kein Ring,
  // und die Pfeiltasten rollen die Seite, statt das Feld zu verschieben
  await tapSheet(page, 100, 55, false);
  await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
  await page.keyboard.type(' a');
  await tapSheet(page, 150, 170, false);
  const away = await active();
  assert.notEqual(away.cls, 'sbox', `Fokus nach dem Klick daneben: ${JSON.stringify(away)}`);
  assert.equal(await page.locator('#sheet-layer .sbox:focus-visible').count(), 0, 'kein Fokusring am Feld');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(600);
  const after = await one();
  assert.ok(Math.abs(after.y - before.y) < 0.01 && Math.abs(after.x - before.x) < 0.01, `Feld bleibt: ${before.y / MM} → ${after.y / MM}`);
  assert.ok(await page.evaluate(() => scrollY) > 0, 'die Seite rollt');

  // Entf am einzigen Feld: gelöscht, der Fokus geht zu „Feld hinzufügen“
  await page.focus('#sheet-layer .sbox:not(.is-band)');
  await page.keyboard.press('Delete');
  await page.waitForSelector('#toast:not([hidden]):has-text("Feld gelöscht")');
  assert.equal((await active()).id, 'sheet-add');
  assert.deepEqual(errors, []);
  await context.close();
});

// „Feld hinzufügen“ in einer Tabelle: jede leere Zelle, Zeile für Zeile, alle Spalten; nicht die
// bedruckte Kopfzeile und nicht über die Tabelle (ihre Oberkante ist keine Antwortlinie).
function tablePdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Tiere im Wald', true);
  page.text(25 * MM, 45 * MM, 11, 'Fülle die Tabelle aus.');
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (const y of [55, 65, 77, 89]) page.line(25 * MM, y * MM, 185 * MM, y * MM);
  for (const x of [25, 75, 125, 185]) page.line(x * MM, 55 * MM, x * MM, 89 * MM);
  page.text(27 * MM, 62 * MM, 11, 'Tier');
  page.text(77 * MM, 62 * MM, 11, 'Nahrung');
  page.text(127 * MM, 62 * MM, 11, 'Lebensraum');
  return Buffer.from(doc.toBytes());
}

test('Feld hinzufügen: Tabelle Zelle für Zelle ohne Kopfzeile', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.click('label:has(#mode-sheet)');
  await page.setInputFiles('#sheet-file', { name: 'Tabelle.pdf', mimeType: 'application/pdf', buffer: tablePdf() });
  await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
  for (let i = 0; i < 6; i++) {
    await page.click('#sheet-add');
    await page.waitForFunction((n) => document.querySelectorAll('#sheet-layer .sbox:not(.is-band)').length === n, i + 1);
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    await page.keyboard.press('Escape');
  }
  await page.waitForFunction(() => JSON.parse(localStorage.getItem(`handschrift.fields.v1.${JSON.parse(localStorage.getItem('handschrift.sheets.v1') ?? '{}').current}`) ?? '[]').length === 6);
  const order = (await storedFields(page)).map((f) => [Math.round(f.x / MM), Math.round(f.y / MM), Math.round((f.y + f.h) / MM)]);
  // Zeile 2 (65–77 mm) in allen drei Spalten, dann Zeile 3 (77–89 mm)
  assert.deepEqual(order.map(([x]) => x), [26, 76, 126, 26, 76, 126], JSON.stringify(order));
  for (const [, y0, y1] of order.slice(0, 3)) assert.ok(y0 >= 65 && y1 <= 77, `Zeile 2: ${y0}–${y1}`);
  for (const [, y0, y1] of order.slice(3)) assert.ok(y0 >= 77 && y1 <= 89, `Zeile 3: ${y0}–${y1}`);
  assert.deepEqual(errors, []);
  await context.close();
});

// Ist auf der Seite keine leere Stelle mehr (hier ist alles grau bedruckt), sagt die Meldung,
// was man tun kann.
for (const lang of ['de', 'en']) {
  test(`Feld hinzufügen (${lang}): ohne leere Stelle eine Meldung, die sagt, was zu tun ist`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage('desktop', { locale: lang === 'en' ? 'en-US' : 'de-DE' });
    await openApp(page, `${site.url}${lang === 'en' ? 'en/' : ''}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    const doc = new PdfDoc();
    const p = doc.addPage();
    p.fillColor(0.4, 0.4, 0.4);
    p.rect(5 * MM, 5 * MM, 200 * MM, 287 * MM, 'f');
    await page.setInputFiles('#sheet-file', { name: 'Grau.pdf', mimeType: 'application/pdf', buffer: Buffer.from(doc.toBytes()) });
    await page.waitForSelector('#sheet-layer:not([hidden])', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('#preview')?.width > 0);
    await page.waitForTimeout(500); // das Bild der Seite (printedIn)
    await page.click('#sheet-add');
    const text = lang === 'en' ? "There's no empty spot left on this page for a field. Tap where you want to write, or drag out a field there."
      : 'Auf dieser Seite ist keine leere Stelle mehr für ein Feld. Tippe dorthin, wo du schreiben willst, oder zieh dort ein Feld auf.';
    await page.waitForSelector(`#toast:not([hidden]):has-text("${text.slice(0, 40)}")`);
    assert.equal(await page.locator('#sheet-layer .sbox:not(.is-band)').count(), 0);
    assert.ok((await page.textContent('#toast')).includes(text));
    assert.deepEqual(errors, []);
    await context.close();
  });
}
