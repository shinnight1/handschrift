// Browser-Test: iPad hochkant und Handy (Roadmap R09, R26, R20).
// - Setzen: ab 700 px zwei Spalten, die Vorschau steht neben dem Text und bleibt beim Tippen
//   sichtbar, auch mit Bildschirmtastatur (visualViewport als Attrappe). Schmal: Handschrift,
//   Text, Vorschau mit Fehlt-Hinweis und Speichern, danach Format, Papier, Farbe.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, settle, stroke, textOf } from './harness.mjs';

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

// ---------- R26: Tippziele und Kopf ----------

for (const device of ['phone', 'ipad']) test(`${device}: Das × eines Kästchens trifft man erst nach einer Pause, mit 44 px Fläche über der Schreibfläche`, { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage(device);
  await openApp(page, `${site.url}app/`);
  const cell = page.locator('#grid .cell').first();
  await stroke(page, cell.locator('canvas'), { pointer: 'touch' });
  assert.equal(await textOf(page, '#count', '1'), '1');
  // Gleich nach dem Strich: Ein Tipp aufs × (etwa der Finger für den nächsten Strich) löscht nichts
  const x = await cell.locator('.cell-clear').boundingBox();
  const hit = (dx, dy) => page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    return el?.closest('.cell-clear') ? 'clear' : el?.tagName.toLowerCase();
  }, [x.x + x.width / 2 + dx, x.y + x.height / 2 + dy]);
  assert.notEqual(await hit(0, 0), 'clear', 'während des Schreibens kein ×');
  await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
  await settle(page);
  assert.equal(await page.textContent('#count'), '1');
  // Nach der Pause: das × ist da und hat 44 × 44 px, die nach oben reichen, nicht in die Schreibfläche
  await page.waitForFunction(() => {
    const x = document.querySelector('#grid .cell .cell-clear');
    return !x.closest('.cell').classList.contains('is-writing') && getComputedStyle(x).scale === '1' && getComputedStyle(x).opacity === '1';
  });
  assert.equal(await hit(0, 0), 'clear');
  assert.equal(await hit(-20, 0), 'clear', '20 px links vom Kreis');
  assert.equal(await hit(20, 0), 'clear', '20 px rechts vom Kreis');
  assert.equal(await hit(0, -20), 'clear', '20 px über dem Kreis');
  const canvasTop = (await cell.locator('canvas').boundingBox()).y;
  assert.equal(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [x.x + x.width / 2, canvasTop + 1]), 'CANVAS', 'Schreibfläche direkt darunter gehört dem Strich');
  await page.touchscreen.tap(x.x + x.width / 2, x.y - 12);
  assert.equal(await textOf(page, '#count', '0'), '0');
  assert.deepEqual(errors, []);
  await context.close();
});

// Kopf: eine Zeile, nichts ragt hinaus, jedes Ziel mindestens 44 px. Das Konto zeigt cloud.js nur
// mit Google-Zugang; hier steht es da, wie auf siebwrite.de.
for (const width of [390, 375, 360, 320]) {
  for (const [lang, path] of [['de', 'app/#schreiben'], ['en', 'en/app/#write']]) {
    test(`Kopf bei ${width} px (${lang}): ${width >= 352 ? 'eine Zeile' : 'zwei Zeilen'}, Ziele ≥ 44 px`, { skip: site.skip }, async () => {
      const { page, errors, context } = await site.newPage('phone', { viewport: { width, height: 700 } });
      await openApp(page, `${site.url}${path}`);
      await page.evaluate(() => { document.getElementById('cloud-btn').hidden = false; });
      const top = await page.evaluate(() => {
        const t = document.querySelector('.top');
        const parts = ['.word', '.step[data-view="schreiben"]', '.step[data-view="setzen"]', '.lang', '.account'].map((s) => document.querySelector(s).getBoundingClientRect());
        const r = t.getBoundingClientRect();
        return {
          height: r.height, left: r.left, right: r.right,
          inside: parts.every((p) => p.left >= r.left - 0.5 && p.right <= r.right + 0.5),
          rows: new Set(parts.map((p) => Math.round(p.top + p.height / 2))).size,
          small: parts.filter((p) => p.width < 44 || p.height < 44).length,
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      assert.ok(top.inside, `alles im Kopf: ${JSON.stringify(top)}`);
      assert.equal(top.overflow, 0, 'kein Querscrollen');
      assert.equal(top.small, 0, 'Ziele ≥ 44 px');
      if (width >= 352) {
        assert.equal(top.rows, 1, `eine Zeile: ${JSON.stringify(top)}`);
        assert.ok(top.height <= 56, `Kopf ${top.height} px hoch`);
      } else {
        assert.equal(top.rows, 2);
      }
      // Der Name steht nur noch im Zeichen, für Screenreader bleibt er
      assert.equal(await page.getByRole('link', { name: 'Siebwrite' }).count(), 1);
      assert.deepEqual(errors, []);
      await context.close();
    });
  }
}

for (const device of ['phone', 'ipad']) test(`${device}: Farbfelder 40 px mit 44 px Fläche, Segmente 44 px`, { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage(device);
  await openApp(page, `${site.url}${TEXT}`);
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  const sizes = await page.evaluate(() => ({
    swatch: [...document.querySelectorAll('#inks .swatch')].map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    target: [...document.querySelectorAll('#inks > label')].map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    seg: [...document.querySelectorAll('.seg label')].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
  }));
  assert.ok(sizes.swatch.length >= 5 && sizes.swatch.every((v) => v >= 40), `Farbfelder sichtbar: ${sizes.swatch}`);
  assert.ok(sizes.target.length >= 5 && sizes.target.every((v) => v >= 44), `Farbfelder Ziel: ${sizes.target}`);
  assert.ok(sizes.seg.length >= 6 && sizes.seg.every((v) => v >= 44), `Segmente: ${sizes.seg}`);
  // Ein Tipp auf das Farbfeld wählt die Farbe
  await page.locator('#inks > label').nth(3).tap();
  assert.equal(await page.locator('#inks > label').nth(3).locator('input').isChecked(), true);
  assert.deepEqual(errors, []);
  await context.close();
});
