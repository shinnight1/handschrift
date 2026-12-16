// Browser-Test: Daten schützen. Fremde Handschrift aus einem Link nur ansehen, die vorige
// Handschrift bleibt nach jedem Ersetzen dauerhaft, „Laden“ fragt vorher.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, download, lastCopied, storedCells, textOf, settle } from './harness.mjs';

const site = await openSite();
const pointerOf = (device) => (device === 'desktop' ? 'mouse' : 'touch');

// Alles, was die App im localStorage hat (handschrift.*), für Vorher-nachher-Vergleiche.
const storage = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
  .filter((k) => k.startsWith('handschrift.')).sort().map((k) => [k, localStorage.getItem(k)])));
const prevCells = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.prev.v1') ?? '{"cells":{}}').cells).length);
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const preview = (page) => page.evaluate(() => document.getElementById('preview').toDataURL());
// Satz und Vorschau laufen im nächsten Bild: zwei Bilder abwarten, dann ist die Vorschau aktuell
const settled = async (page) => {
  await page.waitForFunction(() => !document.getElementById('reshuffle').disabled);
  await settle(page);
};

// Gerät A schreibt `cells` Kästchen und einen Text auf kariertem Papier und kopiert den Mitnehmen-Link.
async function linkFrom(cells, text) {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, cells);
  await a.page.click('a.step[data-view="setzen"]');
  await a.page.fill('#text', text);
  await a.page.click('label:has(#paper-grid)');
  await a.page.click('#share-profile');
  const link = await lastCopied(a.page);
  assert.deepEqual(a.errors, []);
  await a.context.close();
  return link;
}

for (const device of ['desktop', 'ipad', 'phone']) {
  test(`Mitnehmen-Link mit anderer Handschrift (${device}): nur ansehen speichert nichts, übernehmen hebt die eigene dauerhaft auf`, { skip: site.skip }, async () => {
    const link = await linkFrom(4, 'Von der Freundin');

    // B hat eine eigene Handschrift (3 Kästchen) und einen eigenen Text
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 3, { pointer: pointerOf(device) });
    await page.click('a.step[data-view="setzen"]');
    await page.fill('#text', 'Mein Brief');
    await settled(page);
    const mine = await preview(page);
    const before = await storage(page);

    // Link öffnen: Rückfrage mit drei Wegen, bis dahin ändert sich nichts
    await page.goto(link);
    await page.waitForSelector('#goodnotes-result[data-state="ask"]');
    assert.match(await page.textContent('#goodnotes-result'), /mit 4 Feldern\. Auf diesem Gerät gibt es schon eine mit 3\..*nur ansehen/);
    assert.deepEqual(await page.$$eval('#goodnotes-result button', (b) => b.map((x) => x.textContent)), ['Die aus dem Link', 'Meine behalten', 'Nur ansehen']);
    assert.deepEqual(await storage(page), before, 'vor der Antwort nichts gespeichert');
    assert.equal(await page.inputValue('#text'), 'Mein Brief');

    // Nur ansehen: Vorschau in der fremden Schrift, Bedienfeld erklärt, Speichern aus
    await page.click('#goodnotes-result button:has-text("Nur ansehen")');
    await page.waitForSelector('#guest-field:not([hidden])');
    assert.equal(await page.isHidden('.settings'), true);
    assert.equal(await page.isHidden('#text-field'), true);
    assert.equal(await page.isHidden('#goodnotes-result'), true);
    assert.equal(await page.isDisabled('#save-pdf'), true);
    assert.equal(await page.isDisabled('#save-goodnotes'), true);
    assert.match(await textOf(page, '#goodnotes-note', /Nur ansehen/), /Nur ansehen/);
    await page.waitForFunction((own) => document.getElementById('preview').toDataURL() !== own, mine);
    await settle(page);
    const theirs = await preview(page);
    assert.deepEqual(await storage(page), before, 'Nur ansehen speichert nichts');
    // Auf dem Handy liegt das Bedienfeld oben: die Erklärung ist zu sehen
    assert.equal(await page.locator('#guest-field').isVisible(), true);

    // Schließen: wieder die eigene Ansicht, nichts übernommen
    await page.click('#guest-close');
    await toast(page, 'Nichts aus dem Link gespeichert');
    assert.equal(await page.isHidden('#guest-field'), true);
    assert.equal(await page.isVisible('.settings'), true);
    assert.equal(await page.inputValue('#text'), 'Mein Brief');
    assert.equal(await page.isChecked('#paper-lined'), true, 'eigenes Papier, nicht das aus dem Link');
    await page.waitForFunction((guest) => document.getElementById('preview').toDataURL() !== guest, theirs);
    assert.doesNotMatch(await textOf(page, '#goodnotes-note', /goodnotes/i), /Nur ansehen/);
    assert.equal(await page.isDisabled('#save-pdf'), false);
    assert.deepEqual(await storage(page), before);

    // „Eigene Handschrift schreiben“ führt zum Schreiben und beendet das Ansehen
    await page.goto(link);
    await page.click('#goodnotes-result button:has-text("Nur ansehen")');
    await page.click('#guest-write');
    await page.waitForSelector('#view-schreiben:not([hidden])');
    await page.click('a.step[data-view="setzen"]');
    assert.equal(await page.isHidden('#guest-field'), true);
    assert.deepEqual(await storage(page), before);

    // Ansehen, dann übernehmen: die bisherige bleibt als vorige liegen, auch nach dem Neuladen
    await page.goto(link);
    await page.click('#goodnotes-result button:has-text("Nur ansehen")');
    await page.click('#guest-take');
    await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
    assert.equal((await storedCells(page)).length, 4);
    assert.equal(await page.inputValue('#text'), 'Von der Freundin');
    assert.equal(await page.isChecked('#paper-grid'), true);
    assert.equal(await prevCells(page), 3);
    await reloadApp(page);
    assert.equal(await page.isVisible('#restore-prev'), true, 'nach dem Neuladen noch zurückholbar');
    await page.click('#restore-prev');
    await toast(page, 'Vorige Handschrift zurückgeholt (3 Felder)');
    assert.equal((await storedCells(page)).length, 3);
    assert.equal(await prevCells(page), 4, 'Zurückholen tauscht: die aus dem Link ist jetzt die vorige');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Laden fragt, bevor eine andere Handschrift ersetzt wird; die bisherige bleibt zurückholbar', { skip: site.skip }, async () => {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, 4);
  const file = await download(a.page, '#export-profile');
  const upload = { name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.bytes) };

  for (const device of ['phone', 'ipad']) {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 2, { pointer: 'touch' });
    const before = await storage(page);

    await page.setInputFiles('#import-profile', upload);
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), 'Andere Handschrift laden?');
    assert.match(await page.textContent('#ask-text'), /mit 4 Feldern\. Auf diesem Gerät gibt es schon eine mit 2\./);
    // Tippziele im Fenster mindestens 44 px
    for (const box of await page.$$eval('#ask-actions .btn', (b) => b.map((x) => x.offsetHeight))) assert.ok(box >= 44, `Knopf ${box}px hoch`);
    await page.click('#ask-actions button:has-text("Meine behalten")');
    await toast(page, 'Deine Handschrift bleibt');
    assert.deepEqual(await storage(page), before);

    await page.setInputFiles('#import-profile', upload);
    await page.click('#ask-actions button:has-text("Die aus der Datei")');
    await toast(page, '4 Felder geladen');
    assert.equal((await storedCells(page)).length, 4);
    assert.equal(await page.isVisible('#restore-prev'), true);
    assert.equal(await prevCells(page), 2);

    // Dieselbe Datei noch einmal: nichts ginge verloren, also keine Frage
    await page.setInputFiles('#import-profile', upload);
    await toast(page, '4 Felder geladen');
    assert.equal(await page.isVisible('#ask-dialog'), false);

    await page.click('#restore-prev');
    assert.equal(await textOf(page, '#count', '2'), '2');
    assert.equal((await storedCells(page)).length, 2);
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.deepEqual(a.errors, []);
  await a.context.close();
});
