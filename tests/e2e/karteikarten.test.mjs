// Browser-Test: Karteikarten (R31). „Worauf schreiben“ hat eine dritte Wahl; je Zeile eine Karte
// „vorn = hinten“ oder Tab-getrennt aus Anki und Quizlet; jede Karte zwei Seiten quer; das PDF
// als Kartenpaare oder als A4-Bogen mit vier Karten; die Karten bleiben gespeichert, bis „Alle
// Daten löschen“ sie entfernt. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1, settle } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';

const site = await openSite();

const ready = (page) => page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const info = (page) => page.textContent('#sheet-info');
const boxes = (pdf) => [...latin1(pdf.bytes).matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => `${m[1]} × ${m[2]}`);
// Dunkle Pixel der Vorschau: oberste, unterste, linke und rechte Kante der Tinte, als Anteil
const inkBox = (page) => page.evaluate(() => {
  const c = document.getElementById('preview');
  const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let t = height, b = -1, l = width, r = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (data[i] + data[i + 1] + data[i + 2] < 300) { t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); r = Math.max(r, x); }
  }
  return b < 0 ? null : { t: t / height, b: b / height, l: l / width, r: r / width, ratio: width / height };
});

for (const device of ['desktop', 'phone']) {
  test(`Karteikarten (${device}): Wahl, Beispiel, je Karte vorn und hinten, PDF und Druckbogen`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await ready(page);
    assert.equal(await page.isVisible('#cards-field'), false);
    await page.click('label:has(#mode-cards)');
    await settle(page);
    // Statt Text und Format: Karten und Kartengröße; das Beispiel der Startseite steht da
    assert.equal(await page.isVisible('#cards-field'), true);
    assert.equal(await page.isVisible('#text-field'), false);
    assert.equal(await page.isVisible('#format-field'), false);
    assert.equal(await page.isVisible('#card-field'), true);
    assert.match(await page.inputValue('#cards-text'), /^la mer = das Meer\n/);
    assert.equal(await stored(page, 'handschrift.mode.v1'), 'cards');
    // Jede Wahl 44 px, die Rinne ragt nicht aus dem Feld (auf dem Handy bricht die dritte um)
    const seg = await page.$eval('.seg-wrap', (el) => ({
      over: el.getBoundingClientRect().right - el.closest('.field').getBoundingClientRect().right,
      sizes: [...el.querySelectorAll('label')].map((l) => l.getBoundingClientRect()).map((b) => Math.min(b.width, b.height)),
    }));
    assert.ok(seg.over <= 0.5 && seg.sizes.every((v) => v >= 44), JSON.stringify(seg));

    await page.fill('#cards-text', 'Hund = dog\nKatze = cat');
    await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '1/4');
    assert.equal(await stored(page, 'handschrift.cards.v1'), 'Hund = dog\nKatze = cat');
    // Vorderseite der ersten Karte: quer, Tinte in der Mitte
    const front = await inkBox(page);
    assert.ok(Math.abs(front.ratio - 148 / 105) < 0.02, `quer: ${front.ratio}`);
    assert.ok(Math.abs((front.l + front.r) / 2 - (12 + 126 / 2) / 148) < 0.04, `waagrecht mittig: ${JSON.stringify(front)}`);
    assert.ok(Math.abs((front.t + front.b) / 2 - 0.5) < 0.12, `senkrecht mittig: ${JSON.stringify(front)}`);
    await page.click('#page-next');
    assert.equal(await info(page), '2/4');
    assert.ok(await inkBox(page), 'Rückseite beschrieben');
    assert.match(await page.textContent('#goodnotes-note'), /A6 quer ist Beta/);
    // Ein Tipp auf die Vorschau öffnet hier kein Wortmenü (R32): dann auch kein Hinweis darauf
    assert.equal(await page.isVisible('#preview-help'), false);

    // PDF: je Karte zwei Seiten A6 quer
    const pdf = await download(page, '#save-pdf');
    assert.match(pdf.name, /^Karteikarten - Hund\.pdf$/);
    assert.deepEqual(boxes(pdf), Array(4).fill('419.53 × 297.64'));

    // Druckbogen: eine A4-Seite vorn, eine hinten, mit der Anleitung zum Drucken
    assert.equal(await page.isVisible('#card-sheet-help'), false);
    await page.click('#card-sheet-row');
    assert.equal(await page.isVisible('#card-sheet-help'), true);
    assert.equal((await stored(page, 'handschrift.settings.v1')).cardSheet, true);
    const sheet = await download(page, '#save-pdf');
    assert.deepEqual(boxes(sheet), Array(2).fill('841.89 × 595.28'));
    assert.equal((latin1(sheet.bytes).match(/q 1 0 0 1 /g) ?? []).length, 4, 'zwei Karten vorn, zwei hinten');

    // A7 quer: kleiner, ohne Bogen
    await page.click('label:has(#card-a7)');
    await settle(page);
    assert.equal(await page.isVisible('#card-sheet-row'), false);
    const a7 = await download(page, '#save-pdf');
    assert.deepEqual(boxes(a7), Array(4).fill('297.64 × 209.76'));
    assert.match(await page.textContent('#goodnotes-note'), /A7 quer ist Beta/);
    // GoodNotes: eine Datei je Seite, am Rechner zusammen in einem ZIP (R10)
    const gn = await download(page, '#save-goodnotes');
    assert.match(gn.name, /^Karteikarten - Hund\.zip$/);
    assert.deepEqual([...readStoredZip(gn.bytes).keys()].map((n) => n.replace(/^.* \(/, '(')), ['(Seite 1 von 4).goodnotes', '(Seite 2 von 4).goodnotes', '(Seite 3 von 4).goodnotes', '(Seite 4 von 4).goodnotes']);

    // Nach dem Neuladen: Karten, Größe und Wahl sind noch da
    await reloadApp(page);
    await ready(page);
    assert.equal(await page.isChecked('#mode-cards'), true);
    assert.equal(await page.inputValue('#cards-text'), 'Hund = dog\nKatze = cat');
    assert.equal(await page.isChecked('#card-a7'), true);
    // Zurück zum leeren Blatt: der Brief ist unverändert, das Format wieder zu sehen
    await page.click('label:has(#mode-text)');
    await settle(page);
    assert.equal(await page.isVisible('#format-field'), true);
    assert.equal(await page.isVisible('#card-field'), false);
    assert.match(await page.inputValue('#text'), /^Liebe Oma/);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Karteikarten: Export aus Anki einfügen bleibt, wie er ist; „Alle Daten löschen“ entfernt die Karten', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}en/app/?hand=print#compose`);
  await ready(page);
  await page.click('label:has(#mode-cards)');
  assert.match(await page.inputValue('#cards-text'), /^la mer = the sea\n/);
  await page.fill('#cards-text', '');
  await page.focus('#cards-text');
  // Einfügen wie aus der Zwischenablage: <br> und Tab bleiben, Anki-Kopfzeilen fallen beim Satz weg
  const anki = '#separator:tab\n#html:true\nchien\tdog<br>(animal)\nchat\tcat';
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.getElementById('cards-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, anki);
  await page.evaluate((text) => { const t = document.getElementById('cards-text'); if (!t.value) { t.value = text; t.dispatchEvent(new Event('input', { bubbles: true })); } }, anki);
  assert.equal(await page.inputValue('#cards-text'), anki);
  await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '1/4');
  assert.equal(await page.isVisible('#toast:has-text("Markdown")'), false, 'kein Aufräumen');
  // Zu viel Text auf einer Karte: Hinweis mit der Nummer
  await page.fill('#cards-text', `a = b\n${'word '.repeat(900)}= x`);
  await page.waitForSelector('#cards-over:not([hidden])');
  assert.match(await page.textContent('#cards-over'), /^Not everything fits on card 2\./);

  await page.click('#clear-all');
  await Promise.all([page.waitForEvent('load'), page.click('#ask-actions button:has-text("Delete all data")')]);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('handschrift.'))), []);
  assert.equal(await page.isChecked('#mode-text'), true);
  assert.deepEqual(errors, []);
  await context.close();
});
