// Browser-Test: Text aus Chatbots. Markdown fällt beim Einfügen und im Text-Link weg, Rückgängig
// holt ihn. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp } from './harness.mjs';

const site = await openSite();

const CHAT = '## Zusammenfassung\n\n**Photosynthese** ist:\n- Licht in *Energie*\n   - Unterpunkt\n\n| A | B |\n|---|---|\n| 1 | 2 |';
const PLAIN = 'Zusammenfassung\n\nPhotosynthese ist:\n– Licht in Energie\n   – Unterpunkt\n\nA – B\n1 – 2';
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);

// Einfügen wie aus der Zwischenablage: ein paste-Ereignis mit dem Text
const paste = (page, selector, text) => page.evaluate(([sel, t]) => {
  const area = document.querySelector(sel);
  area.focus();
  const data = new DataTransfer();
  data.setData('text/plain', t);
  area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, [selector, text]);

for (const device of ['desktop', 'phone']) {
  test(`Chat-Text (${device}): Markdown fällt beim Einfügen weg, Rückgängig holt ihn`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.fill('#text', 'Liebe Oma, ');
    await page.evaluate(() => { const t = document.getElementById('text'); t.setSelectionRange(t.value.length, t.value.length); });
    await paste(page, '#text', CHAT);
    await toast(page, 'Markdown entfernt');
    assert.equal(await page.inputValue('#text'), `Liebe Oma, ${PLAIN}`, 'an der Einfügestelle, aufgeräumt');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.text.v1'))), `Liebe Oma, ${PLAIN}`, 'gespeichert');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.equal(await page.inputValue('#text'), `Liebe Oma, ${CHAT}`, 'so, wie es kam');

    // Text ohne Markdown: keine Meldung, der Browser fügt selbst ein
    await page.fill('#text', '');
    await page.evaluate(() => { document.getElementById('toast').hidden = true; });
    await paste(page, '#text', 'Nur Text, 2 * 3 = 6');
    await page.waitForTimeout(200);
    assert.equal(await page.isHidden('#toast'), true);

    // Text-Link mit Markdown: aufgeräumt, Rückgängig holt den Text aus dem Link
    await page.goto(`${site.url}app/#text=${encodeURIComponent('## Titel\n- **eins**')}`);
    await toast(page, 'Markdown entfernt');
    assert.equal(await page.inputValue('#text'), 'Titel\n– eins');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.equal(await page.inputValue('#text'), '## Titel\n- **eins**');

    assert.deepEqual(errors, []);
    await context.close();
  });
}
