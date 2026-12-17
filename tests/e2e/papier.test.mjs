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

    const stored = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('handschrift.settings.v1')); return [s.paper, s.lines, s.size]; });
    const blankSize = Number(await page.inputValue('#size'));
    await page.click('label:has(#paper-grid)');
    assert.deepEqual(await slider(page), { min: '5', max: '15', step: '5', value: '10', disabled: false, out: '10,0 mm' });
    const size = Number(await page.inputValue('#size'));
    assert.equal(size, Math.round(blankSize * 10 / 9 * 10) / 10, '9 → 10 mm: die Schrift wächst mit');

    // Farbe und Format auf Karo ändern den Abstand für leeres Papier nicht: zurück bei 9 mm und
    // der Schrift von vorher
    await page.click('label:has(input[name="format"][value="a5"])');
    await page.click('label:has(input[name="ink"]:not(:checked))');
    assert.deepEqual(await stored(), ['grid', 9, size]);
    await page.click('label:has(#paper-blank)');
    assert.deepEqual(await slider(page), { min: '6', max: '14', step: '0.05', value: '9', disabled: false, out: '9,0 mm' });
    assert.deepEqual(await stored(), ['blank', 9, blankSize]);
    await page.click('label:has(input[name="format"][value="a4"])');
    await page.click('label:has(#paper-grid)');

    // Mit der Tastatur: ein Schritt sind 5 mm, die Schrift rastet mit ein, damit die Zeilen nicht
    // ineinanderlaufen (10 → 5 mm: halb so groß, höchstens bis 2 mm)
    await page.click('details.more summary');
    // Solange „Feinschliff“ aufgeht, nimmt der Regler den Fokus noch nicht
    await page.waitForFunction(() => { const l = document.getElementById('lines'); l.focus(); return document.activeElement === l; });
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    assert.equal((await slider(page)).out, '5,0 mm');
    assert.deepEqual(await stored(), ['grid', 5, Math.max(2, Math.round(size * 5) / 10)]);
    assert.equal(Number(await page.inputValue('#size')), Math.max(2, Math.round(size * 5) / 10));
    await page.keyboard.press('End');
    await settle(page);
    assert.equal((await slider(page)).out, '15,0 mm');
    const big = Number(await page.inputValue('#size'));
    assert.equal(big, Math.min(6, Math.max(2, Math.round(size * 5) / 10) * 3), '5 → 15 mm: dreimal so groß');

    // Bleibt nach dem Neuladen, und auf leerem Papier passt der Wert wieder auf den Regler
    await reloadApp(page);
    assert.deepEqual(await slider(page), { min: '5', max: '15', step: '5', value: '15', disabled: false, out: '15,0 mm' });
    assert.equal(Number(await page.inputValue('#size')), big);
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

test('Karo aus dem Speicher von vor dem Einrasten: 7 mm werden 5 mm, die Schrift schrumpft mit', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('handschrift.settings.v1', JSON.stringify({ hand: 'print', paper: 'grid', lines: 7, size: 3.2 }));
  });
  await openApp(page, `${site.url}app/#setzen`);
  assert.equal((await slider(page)).out, '5,0 mm');
  assert.equal(await page.inputValue('#size'), '2.3', '3,2 mm · 5/7');
  assert.deepEqual(errors, []);
  await context.close();
});
