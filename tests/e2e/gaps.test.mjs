// Browser-Test: Fehlende Zeichen. Die Seite zeigt Lücken, vor dem Speichern fragt die App einmal:
// jetzt schreiben, mit der Druckschrift ergänzen oder trotzdem speichern. Läuft nur mit Playwright
// (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, download, textOf, latin1 } from './harness.mjs';

const site = await openSite();

// Eigene Handschrift nur mit Kleinbuchstaben (a–z, ä ö ü ß): Satzzeichen und Ziffern fehlen
// (Großbuchstaben setzt die App ersatzweise aus den kleinen)
const cells = {};
for (let i = 0; i < 30; i++) cells[i] = [[[0.1, -0.05], [0.25, -0.3 - (i % 5) * 0.02], [0.4, 0]]];
const upload = { name: 'klein.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells })) };

const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const buttons = (page) => page.$$eval('#ask-actions button', (b) => b.map((x) => x.textContent.trim()));

for (const device of ['desktop', 'phone']) {
  test(`Fehlende Zeichen (${device}): Lücke, Frage vor dem Speichern, Ergänzen`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await page.setInputFiles('#import-profile', upload);
    await toast(page, '30 Kästchen geladen');
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.fill('#text', 'Hallo Welt, wie geht es dir.');
    assert.equal(await textOf(page, '#missing-chars', 'Fehlt: , .'), 'Fehlt: , .');

    // Abbrechen: nichts gespeichert
    await page.click('#save-pdf');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), '2 Zeichen fehlen');
    assert.equal(await page.textContent('#ask-text'), 'Deine Handschrift hat sie noch nicht: , .Auf der Seite bleiben dort Lücken.');
    assert.deepEqual(await buttons(page), ['Jetzt schreiben', 'Mit Druckschrift ergänzen', 'Trotzdem speichern', 'Abbrechen']);
    for (const h of await page.$$eval('#ask-actions .btn', (b) => b.map((x) => x.offsetHeight))) assert.ok(h >= 44, `Knopf ${h}px hoch`);
    let saved = false;
    page.once('download', () => { saved = true; });
    await page.click('#ask-actions button:has-text("Abbrechen")');
    await page.waitForSelector('#ask-dialog:not([open])', { state: 'attached' });
    await page.waitForTimeout(300);
    assert.equal(saved, false);

    // Trotzdem speichern: die Seite mit Lücken; dieselben Lücken fragt die App nicht noch einmal
    await page.click('#save-pdf');
    const pdf = await download(page, '#ask-actions button:has-text("Trotzdem speichern")');
    assert.match(pdf.name, /\.pdf$/);
    assert.doesNotMatch(latin1(pdf.bytes), / re\n/, 'kein Kästchen im PDF');
    await toast(page, 'PDF gespeichert, mit Lücken für , .');
    const again = await download(page, '#save-pdf');
    assert.match(again.name, /\.pdf$/);
    assert.equal(await page.isVisible('#ask-dialog'), false);

    // Ein neues fehlendes Zeichen: wieder fragen. Ergänzen nimmt die Druckschrift.
    await page.fill('#text', 'Hallo Welt, wie geht es dir. 2!');
    await textOf(page, '#missing-chars', 'Fehlt: , . 2 !');
    await page.click('#save-goodnotes');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), '4 Zeichen fehlen');
    const filled = await download(page, '#ask-actions button:has-text("Mit Druckschrift ergänzen")');
    assert.match(filled.name, /\.goodnotes$/);
    assert.equal(await textOf(page, '#missing-chars', 'Aus der Druckschrift: , . 2 !'), 'Aus der Druckschrift: , . 2 !');
    await download(page, '#save-pdf'); // nichts fehlt mehr: keine Frage

    // Der Hinweis fragt: nachschreiben oder nicht mehr ergänzen
    await page.click('#missing');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), 'Aus der Druckschrift ergänzt');
    assert.deepEqual(await buttons(page), ['Jetzt schreiben', 'Nicht mehr ergänzen', 'Abbrechen']);
    await page.click('#ask-actions button:has-text("Nicht mehr ergänzen")');
    assert.equal(await textOf(page, '#missing-chars', 'Fehlt: , . 2 !'), 'Fehlt: , . 2 !');

    // Jetzt schreiben: zum Kästchen des ersten fehlenden Zeichens
    await page.click('#save-pdf');
    await page.waitForSelector('#ask-dialog[open]');
    await page.click('#ask-actions button:has-text("Jetzt schreiben")');
    await page.waitForFunction(() => location.hash === '#schreiben');
    await toast(page, 'Hier schreiben');

    // Hat auch die Druckschrift nicht alle Zeichen, sagt die Frage, welche Lücken bleiben, und die
    // Meldung nach dem Speichern ebenso
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.fill('#text', 'Hallo Welt, 1 → 🎄.');
    await textOf(page, '#missing-chars', 'Fehlt: , 1 → 🎄 .');
    await page.click('#save-goodnotes');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), '5 Zeichen fehlen');
    assert.equal(await page.textContent('#ask-text'),
      'Deine Handschrift hat sie noch nicht: , 1 → 🎄 .Auf der Seite bleiben dort Lücken.Die Druckschrift ergänzt alle außer: → 🎄');
    await download(page, '#ask-actions button:has-text("Mit Druckschrift ergänzen")');
    await toast(page, 'Gespeichert, mit Lücken für → 🎄');
    assert.equal(await textOf(page, '#missing-chars', 'Fehlt: → 🎄\nAus der Druckschrift: , 1 .'), 'Fehlt: → 🎄\nAus der Druckschrift: , 1 .');

    // Ein langer Hinweis bricht um, der Stift davor bleibt so groß wie bei einem kurzen
    await page.fill('#text', 'Hallo 0123456789 → ✓ ✗ ★ ♥ ☀ ☁ ☂ ☃ ☎ ✈ ✉ ✏ ✂ ⌘ ⌥ ⇧ ⏎ ⌫ 🎄 🎁 🎉 🎈 🎂 🍀 🌙 ⭐');
    await page.waitForFunction(() => document.getElementById('missing-chars').textContent.includes('⭐'));
    const pen = await page.$eval('#missing svg', (svg) => { const r = svg.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    assert.deepEqual(pen, [15, 15], 'Stift im Hinweis gestaucht');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Fertige Handschrift ohne das Zeichen: Frage ohne Nachschreiben, Lücke bleibt', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.fill('#text', 'Frohes Fest 🎄');
  await textOf(page, '#missing-chars', 'Fehlt: 🎄');
  await page.click('#save-pdf');
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), '1 Zeichen fehlt');
  assert.equal(await page.textContent('#ask-text'), 'Diese Handschrift hat es nicht: 🎄Auf der Seite bleibt dort eine Lücke.');
  assert.deepEqual(await buttons(page), ['Trotzdem speichern', 'Abbrechen']);
  const pdf = await download(page, '#ask-actions button:has-text("Trotzdem speichern")');
  assert.match(pdf.name, /\.pdf$/);
  await toast(page, 'PDF gespeichert, mit Lücken für 🎄');
  // Der Hinweis lässt sich hier nicht nachschreiben und sagt das, in Einzahl und Mehrzahl
  await page.click('#missing');
  await toast(page, 'Diese Handschrift hat das Zeichen nicht');
  await page.fill('#text', 'Frohes Fest 🎄 ✓ 🎁');
  await textOf(page, '#missing-chars', 'Fehlt: 🎄 ✓ 🎁');
  await page.click('#missing');
  await toast(page, 'Diese Handschrift hat diese Zeichen nicht');
  assert.equal(await page.getAttribute('#missing', 'title'), 'Diese Handschrift hat diese Zeichen nicht');
  // Ein Emoji aus mehreren Teilen ist ein Zeichen, eine Lücke; zweimal dasselbe: zwei Lücken
  await page.fill('#text', 'Daumen 👍🏽 und 👨‍👩‍👧, noch mal 👨‍👩‍👧');
  await textOf(page, '#missing-chars', 'Fehlt: 👍 👨‍👩‍👧');
  await page.click('#save-pdf');
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), '2 Zeichen fehlen');
  assert.equal(await page.textContent('#ask-text'), 'Diese Handschrift hat sie nicht: 👍 👨‍👩‍👧Auf der Seite bleiben dort Lücken.');
  await page.click('#ask-actions button:has-text("Abbrechen")');
  assert.deepEqual(errors, []);
  await context.close();
});
