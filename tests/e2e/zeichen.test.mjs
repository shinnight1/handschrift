// Browser-Test: Akzente als freiwillige Kästchengruppe (R44). Nach der Basis ein Knopf, der die
// Gruppe zeigt; „Ohne Akzent: é“ führt zum Akzent-Kästchen statt zu einem Kästchen für é; ist ´
// geschrieben, steht José ohne Meldung da, und die Gruppe bleibt nach dem Neuladen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, stroke, textOf } from './harness.mjs';
import { FIRST_PASS } from '../../src/charset.js';

const site = await openSite();

// Basis fertig: jedes Zeichen einmal, ein Strich je Kästchen
const cells = Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3 - (i % 5) * 0.02], [0.4, 0]]]]));
const upload = { name: 'basis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells })) };

const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const cellOf = (page, char) => page.locator(`#grid .cell:has(.cell-char:text-is("${char}"))`);
const labels = (page) => page.$$eval('#grid .cell .cell-char', (els) => els.map((el) => el.textContent));
// Zeichen aller Kästchen ab der offenen Seite bis zur letzten (die Gruppe kann umbrechen)
async function labelsToEnd(page) {
  const all = await labels(page);
  while (!(await page.locator('#next').isDisabled())) {
    await page.click('#next');
    all.push(...await labels(page));
  }
  return all;
}

for (const device of ['desktop', 'phone']) {
  test(`Akzente (${device}): Knopf nach der Basis, „Ohne Akzent“ führt zum Akzent, é aus e und ´`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await page.setInputFiles('#import-profile', upload);
    await toast(page, 'Kästchen geladen');

    // Nach der Basis: Knopf, die Gruppe steht noch nicht da
    await page.waitForSelector('#group-accents:not([hidden])');
    assert.equal(await page.textContent('#group-accents'), '+ Akzente für é, ñ, ç');
    if (device === 'phone') assert.ok((await page.$eval('#group-accents', (b) => b.getBoundingClientRect().height)) >= 44, 'Tippziel');
    assert.ok(!(await labels(page)).includes('´'));

    // Einschalten: sieben Kästchen unter „Akzente“, Hinweis; Ausblenden geht, solange nichts darin steht
    await page.click('#group-accents');
    await toast(page, 'Schreib jeden Akzent einmal.');
    assert.match(await page.textContent('#page-group'), /Akzente/);
    assert.equal(await cellOf(page, '´').count(), 1);
    assert.equal(await page.textContent('#group-accents'), 'Akzente ausblenden');
    const after = await labelsToEnd(page);
    assert.deepEqual(after.slice(after.indexOf('´'), after.indexOf('´') + 7), [...'´`^~¨¸ˇ']);
    await page.click('#group-accents');
    assert.equal(await cellOf(page, '´').count(), 0);

    // Setzen: José año ohne Akzente meldet „Ohne Akzent“; der Hinweis führt zum ersten Akzent
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.fill('#text', 'José año');
    assert.equal(await textOf(page, '#missing-chars', 'Ohne Akzent: é ñ'), 'Ohne Akzent: é ñ');
    await page.click('#missing');
    await page.waitForFunction(() => location.hash === '#schreiben');
    await toast(page, 'Hier schreiben');
    assert.equal(await page.textContent('#grid .cell.next .cell-char'), '´');
    assert.ok(!(await labels(page)).includes('é'), 'kein eigenes Kästchen für é');
    assert.match(await page.textContent('#page-group'), /Akzente/);
    assert.doesNotMatch(await page.textContent('#page-group'), /Eigene Zeichen/);

    // ´ schreiben: é ist da, ñ fehlt noch der Akzent
    await stroke(page, cellOf(page, '´').locator('canvas'));
    await page.waitForSelector('#grid .cell.filled:has(.cell-char:text-is("´"))');
    await page.waitForSelector('#group-accents', { state: 'hidden' }); // steht etwas darin, bleibt die Gruppe
    await page.evaluate(() => { location.hash = '#setzen'; });
    assert.equal(await textOf(page, '#missing-chars', 'Ohne Akzent: ñ'), 'Ohne Akzent: ñ');

    // Nach dem Neuladen steht die Gruppe da, weil etwas darin geschrieben ist
    await reloadApp(page);
    await page.evaluate(() => { location.hash = '#schreiben'; });
    await page.waitForSelector('#grid');
    const again = await labelsToEnd(page);
    assert.deepEqual(again.filter((c) => '´`^~¨¸ˇ'.includes(c)), [...'´`^~¨¸ˇ'], 'die ganze Gruppe, nicht nur das beschriebene Kästchen');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Akzente auf Englisch: Knopf und Gruppe heißen „Accents“', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}en/app/`);
  await page.setInputFiles('#import-profile', upload);
  await page.waitForSelector('#group-accents:not([hidden])');
  assert.equal(await page.textContent('#group-accents'), '+ Accents for é, ñ, ç');
  await page.click('#group-accents');
  await toast(page, 'Write each accent once.');
  assert.match(await page.textContent('#page-group'), /Accents/);
  assert.deepEqual(errors, []);
  await context.close();
});
