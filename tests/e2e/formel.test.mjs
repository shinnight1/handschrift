// Browser-Test: Formeln (R33). Mathe-Zeichen als freiwillige Kästchengruppe: nach der Basis ein
// Knopf, „Fehlt: ≤“ führt in die Gruppe, ein geschriebenes ≤ steht danach ohne Meldung im Satz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, stroke, textOf } from './harness.mjs';
import { FIRST_PASS } from '../../src/charset.js';

const site = await openSite();

// Basis fertig: jedes Zeichen einmal, ein Strich je Kästchen
const cells = Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3 - (i % 5) * 0.02], [0.4, 0]]]]));
const upload = { name: 'basis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells })) };

const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const cellOf = (page, char) => page.locator(`#grid .cell:has(.cell-char:text-is("${char}"))`);
const labels = (page) => page.$$eval('#grid .cell .cell-char', (els) => els.map((el) => el.textContent));
async function labelsToEnd(page) {
  const all = await labels(page);
  while (!(await page.locator('#next').isDisabled())) {
    await page.click('#next');
    all.push(...await labels(page));
  }
  return all;
}

for (const device of ['desktop', 'phone']) {
  test(`Mathe-Zeichen (${device}): Knopf nach der Basis, „Fehlt: ≤“ führt in die Gruppe`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await page.setInputFiles('#import-profile', upload);
    await toast(page, 'Kästchen geladen');

    await page.waitForSelector('#group-math:not([hidden])');
    assert.equal(await page.textContent('#group-math'), '+ Mathe-Zeichen wie √, π, ≤');
    if (device === 'phone') assert.ok((await page.$eval('#group-math', (b) => b.getBoundingClientRect().height)) >= 44, 'Tippziel');
    assert.ok(!(await labels(page)).includes('√'));

    // Einschalten: zehn Kästchen unter „Mathe“, Hinweis; Ausblenden geht, solange nichts darin steht
    await page.click('#group-math');
    await toast(page, 'Schreib jedes Zeichen so hoch und so groß');
    assert.match(await page.textContent('#page-group'), /Mathe/);
    assert.equal(await page.textContent('#group-math'), 'Mathe-Zeichen ausblenden');
    const all = await labelsToEnd(page);
    assert.deepEqual(all.slice(all.indexOf('√'), all.indexOf('√') + 10), [...'√π≈≤≥·÷±∞Δ']);
    await page.click('#group-math');
    assert.equal(await cellOf(page, '√').count(), 0);

    // Setzen: ≤ fehlt; der Hinweis führt zum Kästchen in der Gruppe, nicht zu „Eigene Zeichen“
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.fill('#text', 'a ≤ b');
    assert.equal(await textOf(page, '#missing-chars', 'Fehlt: ≤'), 'Fehlt: ≤');
    await page.click('#missing');
    await page.waitForFunction(() => location.hash === '#schreiben');
    assert.equal(await page.textContent('#grid .cell.next .cell-char'), '≤');
    assert.match(await page.textContent('#page-group'), /Mathe/);

    // ≤ schreiben: nichts fehlt mehr
    await stroke(page, cellOf(page, '≤').locator('canvas'));
    await page.waitForSelector('#grid .cell.filled:has(.cell-char:text-is("≤"))');
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.waitForSelector('#missing', { state: 'hidden' });

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Mathe-Zeichen auf Englisch: Knopf und Gruppe heißen „Maths“', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}en/app/`);
  await page.setInputFiles('#import-profile', upload);
  await page.waitForSelector('#group-math:not([hidden])');
  assert.equal(await page.textContent('#group-math'), '+ Maths symbols like √, π, ≤');
  await page.click('#group-math');
  await toast(page, 'Write each symbol as high and as large');
  assert.match(await page.textContent('#page-group'), /Maths/);
  assert.deepEqual(errors, []);
  await context.close();
});
