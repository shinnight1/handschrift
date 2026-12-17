// Browser-Test: Akzente als freiwillige Kästchengruppe (R44). Nach der Basis ein Knopf, der die
// Gruppe zeigt; „Ohne Akzent: é“ führt zum Akzent-Kästchen statt zu einem Kästchen für é; ist ´
// geschrieben, steht José ohne Meldung da, und die Gruppe bleibt nach dem Neuladen. Dazu: Die
// Knöpfe nach der Basis kosten eine Zeile, und eine leere Gruppe steht nie ohne ihren Knopf da.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, stroke, textOf, settle } from './harness.mjs';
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
    assert.equal(await page.textContent('#group-accents'), '+ Akzente');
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
  assert.equal(await page.textContent('#group-accents'), '+ Accents');
  await page.click('#group-accents');
  await toast(page, 'Write each accent once.');
  assert.match(await page.textContent('#page-group'), /Accents/);
  assert.deepEqual(errors, []);
  await context.close();
});

// Die Basis ohne ihr letztes Zeichen
const last = FIRST_PASS.length - 1;
const almost = { ...upload, buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells: Object.fromEntries(Object.entries(cells).filter(([k]) => Number(k) !== last)) })) };
const docTop = (page, selector) => page.$eval(selector, (el) => el.getBoundingClientRect().top + window.scrollY);

// Auf Englisch bricht auf dem iPad hochkant zugleich „Page 4 of 4. After that, everything is
// optional.“ neben dem längeren „Done, now compose your text“ um (13 px, schon vor den Gruppen so):
// Dort zählt, was die Einleitung wächst.
for (const [device, path] of [['desktop', 'app/'], ['ipad', 'app/'], ['phone', 'app/'], ['ipad', 'en/app/']]) {
  test(`Basis fertig (${device}, ${path}): die Knöpfe danach stehen in einer Zeile, die Kästchen rücken nur um sie`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device, device === 'desktop' ? { viewport: { width: 1440, height: 900 } } : {});
    await openApp(page, `${site.url}${path}`);
    await page.setInputFiles('#import-profile', almost);
    await page.waitForSelector('#toast:not([hidden])');
    // Vorher kostet die leere Reihe keinen Platz
    assert.equal(await page.$eval('.more-row', (el) => el.getBoundingClientRect().height), 0);
    const cell = cellOf(page, FIRST_PASS[last]);
    for (let i = 0; i < 30 && !(await cell.count()); i++) await page.click('#next');
    await cell.scrollIntoViewIfNeeded();
    const measured = path === 'app/' ? '#grid' : '.toolbar';
    const before = await docTop(page, measured);
    await stroke(page, cell.locator('canvas'));
    await page.waitForSelector('#more-passes:not([hidden])');
    await settle(page);
    const tops = await page.$$eval('.more-row .btn-more:not([hidden])', (els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    assert.equal(tops.length, 3);
    assert.equal(new Set(tops).size, 1, `alle drei in einer Zeile: ${tops}`);
    const jump = (await docTop(page, measured)) - before;
    assert.ok(jump <= 50, `${measured} ${jump} px tiefer`);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Akzente: Nach „Handschrift löschen“ sind leere Gruppen weg, „Fehlt“ holt sie mit Knopf zurück', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  await page.setInputFiles('#import-profile', upload);
  await toast(page, 'Kästchen geladen');
  await page.click('#group-accents');
  await page.click('#group-math');
  assert.equal(await cellOf(page, '´').count() + await cellOf(page, '√').count() > 0, true);

  await page.click('#clear-all');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:has-text("Handschrift löschen")');
  await toast(page, 'Gelöscht');
  const all = await labelsToEnd(page);
  assert.ok(!all.some((c) => '´`^~¨¸ˇ√π≈≤≥·÷±∞Δ'.includes(c)), `keine leeren Gruppen: ${all.slice(-20).join('')}`);
  for (const id of ['#group-accents', '#group-math', '#more-passes']) assert.equal(await page.isHidden(id), true, id);

  // Vor dem Ende der Basis holt „Ohne Akzent: é“ die Gruppe; ihr Knopf blendet sie wieder aus
  await page.setInputFiles('#import-profile', almost);
  await page.waitForSelector('#toast:not([hidden])');
  await page.evaluate(() => { location.hash = '#setzen'; });
  await page.click('label:has(input[name="hand"][value="own"])');
  await page.fill('#text', 'José');
  await textOf(page, '#missing-chars', 'Ohne Akzent: é');
  await page.click('#missing');
  await page.waitForFunction(() => location.hash === '#schreiben');
  assert.equal(await page.textContent('#grid .cell.next .cell-char'), '´');
  await page.waitForSelector('#group-accents:not([hidden])');
  assert.equal(await page.textContent('#group-accents'), 'Akzente ausblenden');
  await page.click('#group-accents');
  assert.equal(await cellOf(page, '´').count(), 0);
  assert.equal(await page.isHidden('#group-accents'), true, 'Basis noch nicht fertig: kein „+ Akzente“');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Akzente: Nach dem Neuladen und Leeren des einzigen Akzents bietet der Knopf Ausblenden an', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  const withAccent = { ...upload, buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells, custom: { '´': [[[0.3, -0.2], [0.45, -0.45]]] } })) };
  await page.setInputFiles('#import-profile', withAccent);
  await toast(page, 'Kästchen geladen');
  await reloadApp(page);
  await page.evaluate(() => { location.hash = '#schreiben'; });
  assert.equal(await page.isHidden('#group-accents'), true, 'etwas darin: kein Knopf');
  const accent = cellOf(page, '´');
  for (let i = 0; i < 40 && !(await accent.count()); i++) await page.click('#next');
  await accent.locator('.cell-clear').click();
  await page.waitForSelector('#group-accents:not([hidden])');
  assert.equal(await page.textContent('#group-accents'), 'Akzente ausblenden');
  await page.click('#group-accents');
  assert.equal(await cellOf(page, '´').count(), 0);
  assert.equal(await page.textContent('#group-accents'), '+ Akzente');
  assert.deepEqual(errors, []);
  await context.close();
});
