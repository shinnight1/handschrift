// Browser-Test: kariertes Papier (R24). Der Regler für den Zeilenabstand rastet bei Karo auf
// 5, 10 und 15 mm ein, die Vorschau legt das Karo durch die erste Grundlinie. Läuft nur mit
// Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, settle } from './harness.mjs';

const site = await openSite();

const slider = (page) => page.$eval('#lines', (el) => ({ min: el.min, max: el.max, step: el.step, value: el.value, disabled: el.disabled, out: document.getElementById('lines-out').textContent }));

for (const device of ['desktop', 'phone']) {
  test(`Karo (${device}): Zeilenabstand rastet auf 5, 10 und 15 mm ein, zurück auf Leer wieder frei`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.fill('#text', 'Mathe auf Karo');
    await page.click('label:has(#paper-blank)');
    assert.deepEqual(await slider(page), { min: '6', max: '14', step: '0.05', value: '9', disabled: false, out: '9,0 mm' });

    await page.click('label:has(#paper-grid)');
    assert.deepEqual(await slider(page), { min: '5', max: '15', step: '5', value: '10', disabled: false, out: '10,0 mm' });
    const size = Number(await page.inputValue('#size'));

    // Mit der Tastatur: ein Schritt sind 5 mm
    await page.click('details.more summary');
    // Solange „Feinschliff“ aufgeht, nimmt der Regler den Fokus noch nicht
    await page.waitForFunction(() => { const l = document.getElementById('lines'); l.focus(); return document.activeElement === l; });
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    assert.equal((await slider(page)).out, '5,0 mm');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1')).lines), 5);
    await page.keyboard.press('End');
    await settle(page);
    assert.equal((await slider(page)).out, '15,0 mm');
    assert.equal(Number(await page.inputValue('#size')), size, 'der Regler ändert die Schrift nicht');

    // Bleibt nach dem Neuladen, und auf leerem Papier passt der Wert wieder auf den Regler
    await reloadApp(page);
    assert.deepEqual(await slider(page), { min: '5', max: '15', step: '5', value: '15', disabled: false, out: '15,0 mm' });
    await page.click('label:has(#paper-blank)');
    assert.deepEqual(await slider(page), { min: '6', max: '14', step: '0.05', value: '14', disabled: false, out: '14,0 mm' });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1')).lines), 14);

    // Liniert: der Regler zeigt den Linienabstand und ist gesperrt
    await page.click('label:has(#paper-narrow)');
    assert.equal((await slider(page)).disabled, true);
    assert.equal((await slider(page)).out, '6,35 mm');
    assert.deepEqual(errors, []);
    await context.close();
  });
}
