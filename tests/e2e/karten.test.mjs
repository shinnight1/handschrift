// Browser-Test: Karten und Briefe (R45). Format-Auswahl mit Letter, A6, Karten quer und
// Umschlägen; Letter vorgewählt auf der englischen Seite in den USA, ohne eine gespeicherte Wahl zu
// ändern; ->mittig<- und ->rechts-> in der Vorschau; --- beginnt eine neue Seite. Läuft nur mit
// Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, latin1, settle } from './harness.mjs';

const site = await openSite();

const ready = (page) => page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1') ?? 'null'));

// Dunkle Pixel der Vorschau je Zeile: linke und rechte Kante der Tinte in Zeilen von Text
async function inkRows(page) {
  return page.evaluate(() => {
    const c = document.getElementById('preview');
    const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const rows = [];
    let cur = null;
    for (let y = 0; y < height; y++) {
      let l = -1;
      let r = -1;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i] + data[i + 1] + data[i + 2] < 300) { if (l < 0) l = x; r = x; }
      }
      if (l >= 0) {
        if (!cur || y - cur.y1 > 3) rows.push((cur = { y0: y, y1: y, l, r }));
        else Object.assign(cur, { y1: y, l: Math.min(cur.l, l), r: Math.max(cur.r, r) });
      }
    }
    return { width, rows };
  });
}

for (const device of ['desktop', 'phone']) {
  test(`Format (${device}): Auswahl mit Karten und Umschlägen, PDF in der Größe, Ausrichtung in der Vorschau`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await ready(page);
    assert.equal(await page.inputValue('#format'), 'a4');
    const options = await page.$$eval('#format option', (els) => els.map((o) => o.value));
    assert.deepEqual(options, ['a4', 'a5', 'a3', 'letter', 'standard', 'a6', 'a6-landscape', 'a7-landscape', 'dl', 'c6']);
    // Groß genug zum Tippen, ganz im Fenster
    const box = await page.locator('#format').boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= (await page.evaluate(() => innerWidth)), JSON.stringify(box));

    await page.selectOption('#format', 'a6-landscape');
    await page.fill('#text', '->Frohe Weihnachten<-\n->Anna->');
    await settle(page);
    assert.equal((await stored(page)).format, 'a6-landscape');
    assert.match(await page.textContent('#goodnotes-note'), /A6 quer ist Beta/);
    // Vorschau quer, die erste Zeile mittig, die zweite rechts
    const { width, rows } = await inkRows(page);
    const ratio = await page.$eval('#preview', (c) => c.width / c.height);
    assert.ok(Math.abs(ratio - 148 / 105) < 0.02, `quer: ${ratio}`);
    assert.equal(rows.length, 2, JSON.stringify(rows));
    const mid = (rows[0].l + rows[0].r) / 2;
    const margin = (12 + (148 - 22) / 2) / 148; // Mitte zwischen den Rändern (links 12, rechts 10 mm)
    assert.ok(Math.abs(mid / width - margin) < 0.03, `mittig: ${mid / width}`);
    assert.ok(rows[1].r / width > 0.88 && rows[1].l / width > 0.6, `rechts: ${rows[1].l / width} bis ${rows[1].r / width}`);

    const pdf = await download(page, '#save-pdf');
    assert.match(latin1(pdf.bytes), /\/MediaBox \[0 0 419\.53 297\.64\]/);

    // --- beginnt eine neue Seite
    await page.fill('#text', 'Vorne\n---\nInnen');
    await settle(page);
    await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '1/2');
    const two = await download(page, '#save-pdf');
    assert.equal((latin1(two.bytes).match(/\/Type \/Page /g) ?? []).length, 2);

    // Umschlag: die Wahl bleibt nach dem Neuladen
    await page.selectOption('#format', 'dl');
    await reloadApp(page);
    assert.equal(await page.inputValue('#format'), 'dl');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Letter: auf der englischen Seite in den USA vorgewählt, eine gespeicherte Wahl bleibt', { skip: site.skip }, async () => {
  // Neu in den USA: Letter
  const us = await site.newPage('desktop', { locale: 'en-US' });
  await openApp(us.page, `${site.url}en/app/?hand=print#compose`);
  await ready(us.page);
  assert.equal(await us.page.inputValue('#format'), 'letter');
  assert.match(await us.page.textContent('#goodnotes-note'), /Letter is beta/);
  const pdf = await download(us.page, '#save-pdf');
  assert.match(latin1(pdf.bytes), /\/MediaBox \[0 0 612 792\]/);
  assert.deepEqual(us.errors, []);
  await us.context.close();

  // Wer schon A4 gewählt hat, behält es
  const old = await site.newPage('desktop', { locale: 'en-US' });
  await old.context.addInitScript(() => {
    if (!localStorage.getItem('handschrift.settings.v1')) localStorage.setItem('handschrift.settings.v1', JSON.stringify({ format: 'a4', paper: 'lined', ink: 'blau', size: 3.2, lines: 9, letters: 0.18, words: 0.9, natural: 0.5, pen: 0.35, seed: 1, hand: 'print' }));
  });
  await openApp(old.page, `${site.url}en/app/#compose`);
  await ready(old.page);
  assert.equal(await old.page.inputValue('#format'), 'a4');
  assert.deepEqual(old.errors, []);
  await old.context.close();

  // In Großbritannien und auf der deutschen Seite bleibt A4
  for (const [locale, path] of [['en-GB', 'en/app/?hand=print#compose'], ['en-US', 'app/?hand=print#setzen']]) {
    const other = await site.newPage('desktop', { locale });
    await openApp(other.page, `${site.url}${path}`);
    await ready(other.page);
    assert.equal(await other.page.inputValue('#format'), 'a4', `${locale} ${path}`);
    assert.deepEqual(other.errors, []);
    await other.context.close();
  }
});

test('Hilfe zur Ausrichtung: ->Titel<-, ->Datum-> und --- brechen nicht am Strich um', { skip: site.skip }, async () => {
  for (const [lang, path, widths] of [['de', 'app/?hand=print#setzen', [320, 700, 1180]], ['en', 'en/app/?hand=print#compose', [320, 700, 1180]]]) {
    for (const width of widths) {
      const { page, errors, context } = await site.newPage('desktop', { viewport: { width, height: 900 }, locale: lang === 'en' ? 'en-GB' : 'de-DE' });
      await openApp(page, `${site.url}${path}`);
      const marks = await page.$$eval('#layout-help .nobr', (els) => els.map((el) => ({ text: el.textContent, lines: el.getClientRects().length })));
      assert.deepEqual(marks.map((m) => m.text), ['->Titel<-', '->Datum->', '---'].map((t) => (lang === 'en' ? t.replace('Titel', 'Title').replace('Datum', 'date') : t)));
      assert.ok(marks.every((m) => m.lines === 1), `${lang} ${width}: ${JSON.stringify(marks)}`);
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
});
