// Browser-Test: Nachspur-Blätter und Schullineatur (R47). Papier „Schullineatur“, Größe bis 15 mm
// nur dort, „Zum Nachspuren“ macht die Schrift hell und gestrichelt mit Startpunkten und lässt
// unter jeder Zeile eine frei; vorerst ohne GoodNotes (PDF, SVG, PNG). Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1, settle } from './harness.mjs';

const site = await openSite();

const ready = (page) => page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1') ?? 'null'));
const setSize = (page, v) => page.$eval('#size', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
// Rote Tinte in der Vorschau (die Linien des Papiers sind blau): Pixel in voller Farbe und helle
const inkShades = (page) => page.evaluate(() => {
  const c = document.getElementById('preview');
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let full = 0;
  let light = 0;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i] - data[i + 1];
    if (red > 120) full++;
    else if (red > 40 && data[i] > data[i + 2]) light++;
  }
  return { full, light };
});

for (const device of ['desktop', 'phone']) {
  test(`Nachspuren (${device}): Schullineatur bis 15 mm, hell und gestrichelt, ohne GoodNotes`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await ready(page);
    await page.fill('#text', 'Anna\nOma');
    // Rot und dicker Stift: in der Vorschau gut von den Linien zu unterscheiden
    await page.click('label:has(input[name="ink"][value="schwarz"])');
    await page.$eval('#pen', (el) => { el.value = 0.9; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.evaluate(() => { document.getElementById('ink-picker').value = '#c62828'; document.getElementById('ink-picker').dispatchEvent(new Event('change', { bubbles: true })); });
    await settle(page);
    // Fünf Papiere, jedes ganz im Feld und groß genug zum Tippen
    const tiles = await page.$$eval('.paper', (els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height, right: r.right })));
    const field = await page.$eval('#paper-field', (el) => el.getBoundingClientRect().right);
    assert.equal(tiles.length, 5);
    assert.ok(tiles.every((t) => t.w >= 44 && t.h >= 44 && t.right <= field + 0.5), JSON.stringify(tiles));
    assert.equal(await page.getAttribute('#size', 'max'), '6');

    await page.click('label:has(#paper-school)');
    await settle(page);
    assert.equal(await page.getAttribute('#size', 'max'), '15');
    assert.equal((await stored(page)).size, 3.2, 'die Schrift bleibt beim Wechsel auf die Schullineatur');
    await setSize(page, 12);
    await settle(page);
    assert.equal(await page.textContent('#size-out'), '12,0 mm');
    assert.equal(await page.textContent('#lines-out'), '60,0 mm', 'fünf x-Höhen je Zeile');
    assert.equal(await page.isDisabled('#lines'), true);

    // Ohne Nachspuren: Schrift in voller Farbe, GoodNotes geht
    assert.equal(await page.isDisabled('#save-goodnotes'), false);
    const before = await inkShades(page);
    assert.ok(before.full > before.light, JSON.stringify(before));

    await page.click('#trace-row');
    await settle(page);
    assert.equal((await stored(page)).trace, true);
    // Vorschau: überwiegend hell (die Punkte sind dunkel), GoodNotes aus, mit Grund
    const after = await inkShades(page);
    assert.ok(after.light > after.full && after.full < before.full / 2, `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    assert.equal(await page.isDisabled('#save-goodnotes'), true);
    assert.equal(await page.textContent('#goodnotes-note'), 'Zum Nachspuren gibt es vorerst keine GoodNotes-Datei. Das PDF kannst du in GoodNotes importieren.');
    // „Mehr Formate“ bleibt: SVG und PNG kommen als Nachspur-Fassung (Texte sagen darum nicht „nur PDF“)
    assert.equal(await page.isDisabled('#more-formats'), false);
    assert.doesNotMatch(await page.textContent('#trace-help'), /nur als PDF/);

    // PDF: gestrichelt, ein Punkt je Strich (die Übungszeilen prüft tests/nachspuren.test.mjs)
    const pdf = latin1((await download(page, '#save-pdf')).bytes);
    assert.match(pdf, /\[[\d.]+ [\d.]+\] 0 d/);
    assert.ok((pdf.match(/ c f/g) ?? []).length >= 5, 'Startpunkte');

    // Postkarte mit 12 mm: nur eine Zeile je Seite, die Übungszeile steht auf der nächsten.
    // Blättern und PDF gehen über alle Seiten.
    await page.selectOption('#format', 'a6-landscape');
    await settle(page);
    assert.equal(await page.textContent('#sheet-info'), '1/4');
    for (let i = 0; i < 3; i++) await page.click('#page-next');
    await settle(page);
    assert.equal(await page.textContent('#sheet-info'), '4/4');
    const card = latin1((await download(page, '#save-pdf')).bytes);
    assert.equal((card.match(/\/Type \/Page\b/g) ?? []).length, 4);
    await page.selectOption('#format', 'a4');
    await settle(page);

    // Nach dem Neuladen noch da; heraus aus der Schullineatur: Größe wieder wie auf liniert breit
    await reloadApp(page);
    await ready(page);
    assert.equal(await page.isChecked('#paper-school'), true);
    assert.equal(await page.isChecked('#trace'), true);
    assert.equal(await page.inputValue('#size'), '12');
    await page.click('label:has(#paper-lined)');
    await settle(page);
    assert.equal((await stored(page)).size, 3.2);
    assert.equal(await page.getAttribute('#size', 'max'), '6');

    // Nur für Text auf dem leeren Blatt
    await page.click('label:has(#mode-cards)');
    await settle(page);
    assert.equal(await page.isVisible('#trace-field'), false);
    assert.equal(await page.isDisabled('#save-goodnotes'), false, 'Karten gehen nach GoodNotes');
    await page.click('label:has(#mode-text)');
    await settle(page);
    assert.equal(await page.isVisible('#trace-field'), true);
    await page.click('#trace-row');
    await settle(page);
    assert.equal(await page.isDisabled('#save-goodnotes'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Nachspuren auf Englisch: Namen und Hinweis', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}en/app/?hand=print#compose`);
  await ready(page);
  assert.equal(await page.textContent('label:has(#paper-school) .paper-name'), 'Primary ruled');
  await page.click('#trace-row');
  await settle(page);
  assert.equal(await page.textContent('#goodnotes-note'), "There's no GoodNotes file for tracing yet. You can import the PDF into GoodNotes.");
  assert.match(await page.textContent('#trace-help'), /There’s no GoodNotes file for this yet\./);
  assert.deepEqual(errors, []);
  await context.close();
});
