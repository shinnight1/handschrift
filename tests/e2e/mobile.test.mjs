// Browser-Test: iPad hochkant und Handy (Roadmap R09, R26, R20).
// - Setzen: ab 700 px zwei Spalten, die Vorschau steht neben dem Text und bleibt beim Tippen
//   sichtbar, auch mit Bildschirmtastatur (visualViewport als Attrappe). Schmal: Handschrift,
//   Text, Vorschau mit Fehlt-Hinweis und Speichern, danach Format, Papier, Farbe.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, settle } from './harness.mjs';

const site = await openSite();

const TEXT = 'app/#text=Liebe%20Oma%2C%20danke%20f%C3%BCr%20das%20Paket!&hand=cursive';
const TEXT_EN = 'en/app/#text=Dear%20Grandma%2C%20thanks%20for%20the%20parcel!&hand=cursive';

// Lage von Elementen im Fenster (CSS-Pixel), null wenn nicht gerendert
const boxes = (page, selectors) => page.evaluate((sels) => Object.fromEntries(sels.map((s) => {
  const el = document.querySelector(s);
  if (!el || !el.getClientRects().length) return [s, null];
  const r = el.getBoundingClientRect();
  return [s, { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }];
})), selectors);

// Bildschirmtastatur nachbilden: Safari verkleinert nur window.visualViewport. Chromium hat
// keine Bildschirmtastatur; die Attrappe ersetzt das Objekt, bevor app.js es liest.
async function fakeViewport(context) {
  await context.addInitScript(() => {
    const vv = new EventTarget();
    Object.assign(vv, { offsetTop: 0, offsetLeft: 0, pageTop: 0, scale: 1, width: innerWidth, height: innerHeight });
    window.visualViewport = vv;
    window.__keyboard = (height, offsetTop = 0) => {
      vv.height = height ?? innerHeight;
      vv.offsetTop = offsetTop;
      vv.dispatchEvent(new Event('resize'));
    };
  });
}

for (const [device, viewport] of [['ipad', { width: 820, height: 1180 }], ['ipad', { width: 834, height: 1194 }]]) {
  for (const [lang, path] of [['de', TEXT], ['en', TEXT_EN]]) {
    test(`iPad hochkant ${viewport.width} px (${lang}): Vorschau neben dem Text, beim Tippen sichtbar, auch mit Tastatur`, { skip: site.skip }, async () => {
      const { page, errors, context } = await site.newPage(device, { viewport });
      await fakeViewport(context);
      await openApp(page, `${site.url}${path}`);
      await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
      const b = await boxes(page, ['#text', '#preview', '.export', '#settings-panel', '.panel-text']);
      // Zwei Spalten: die Vorschau rechts vom Text, oben im ersten Bildschirm
      assert.ok(b['#preview'].left >= b['#text'].right, `Vorschau rechts vom Text: ${JSON.stringify(b)}`);
      assert.ok(b['#preview'].top < 250, `Vorschau beginnt oben: ${b['#preview'].top}`);
      assert.ok(b['#preview'].width >= 380, `Vorschau breit genug: ${b['#preview'].width}`);
      assert.ok(b['.export'].bottom <= viewport.height, 'Speichern im ersten Bildschirm');
      // Einstellungen links unter dem Text
      assert.ok(b['#settings-panel'].top > b['.panel-text'].bottom && b['#settings-panel'].right <= b['#preview'].left);

      // Tippen: Text ganz unten im Feld, die Vorschau bleibt im Fenster und zeigt ihn
      await page.click('#text');
      await page.keyboard.press('End');
      await page.keyboard.type(' Bis bald');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('handschrift.text.v1')).endsWith('Bis bald'));
      const typed = await boxes(page, ['#preview', '#text']);
      assert.ok(typed['#preview'].top >= 0 && typed['#preview'].top < 250, `Vorschau sichtbar beim Tippen: ${JSON.stringify(typed)}`);

      // Tastatur geht auf (400 px), Safari hat den Ausschnitt um 300 px nach unten gerückt:
      // Kopf und Vorschau rücken mit, der Anfang der Seite steht über der Tastatur
      await page.evaluate(() => window.__keyboard(innerHeight - 400, 300));
      await settle(page);
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('has-keyboard')), true);
      const kb = await boxes(page, ['.top', '.sheet', '#preview']);
      assert.ok(kb['.top'].top >= 300 && kb['.top'].top < 330, `Kopf am Rand des Ausschnitts: ${kb['.top'].top}`);
      assert.ok(kb['.sheet'].top >= 300 + 56, `Vorschau unter dem Kopf im Ausschnitt: ${kb['.sheet'].top}`);
      const visibleBottom = 300 + viewport.height - 400;
      assert.ok(kb['#preview'].top + 200 <= visibleBottom, `Anfang der Vorschau über der Tastatur: ${JSON.stringify(kb)}`);
      // Tastatur zu: alles wie vorher
      await page.evaluate(() => window.__keyboard(null, 0));
      await settle(page);
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains('has-keyboard')), false);
      assert.ok((await boxes(page, ['.top']))['.top'].top < 30);
      assert.deepEqual(errors, []);
      await context.close();
    });
  }
}

for (const [lang, path] of [['de', TEXT], ['en', TEXT_EN]]) {
  test(`Handy (${lang}): Handschrift, Text, Vorschau mit Speichern, dann Format, Papier, Farbe`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage('phone');
    await openApp(page, `${site.url}${path}`);
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
    // Ein Zeichen, das die fertige Handschrift nicht hat: der Fehlt-Hinweis steht bei der Vorschau
    await page.fill('#text', 'Liebe Oma ☃');
    await page.waitForSelector('#missing:not([hidden])');
    // Die Exportleiste schwebt am Handy am unteren Rand; für die Reihenfolge zählt ihr Platz im Fluss
    const order = ['#hands', '#text', '#missing', '#preview', '#save-goodnotes', '#format-field', '#paper-field', '#inks', '#size'];
    const flow = await page.addStyleTag({ content: '.export { position: static !important; }' });
    const tops = await page.evaluate((sels) => sels.map((s) => document.querySelector(s).getBoundingClientRect().top + scrollY), order);
    await flow.evaluate((el) => el.remove());
    for (let i = 1; i < order.length; i++) assert.ok(tops[i] > tops[i - 1], `${order[i]} unter ${order[i - 1]}: ${tops.join(', ')}`);
    // Eine Spalte, kein Querscrollen; die Vorschau beginnt nach etwa einem Bildschirm, nicht nach zwei
    const b = await boxes(page, ['#preview', '#text']);
    assert.ok(Math.abs(b['#preview'].left - b['#text'].left) < 40 && b['#preview'].width > 300);
    assert.ok(tops[3] < 1000, `Vorschau beginnt bei ${tops[3]}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    // Die Tab-Reihenfolge folgt dem Bild: nach dem Text kommen die Knöpfe der Vorschau
    const tabOrder = await page.evaluate(() => [...document.querySelectorAll('#compose button, #compose textarea, #compose input')]
      .filter((el) => el.getClientRects().length && !el.disabled && el.tabIndex >= 0).map((el) => el.id).filter(Boolean));
    assert.ok(tabOrder.indexOf('text') < tabOrder.indexOf('save-goodnotes') && tabOrder.indexOf('save-goodnotes') < tabOrder.indexOf('size'));
    assert.deepEqual(errors, []);
    await context.close();
  });
}
