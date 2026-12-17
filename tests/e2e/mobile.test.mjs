// Browser-Test: iPad hochkant und Handy (Roadmap R09, R26, R20).
// - Setzen: ab 700 px zwei Spalten, die Vorschau steht neben dem Text und bleibt beim Tippen
//   sichtbar, auch mit Bildschirmtastatur (visualViewport als Attrappe). Schmal: Handschrift,
//   Text, Vorschau mit Fehlt-Hinweis und Speichern, danach Format, Papier, Farbe.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, settle, stroke, textOf, fakeViewport } from './harness.mjs';
import { PdfDoc, MM } from '../../src/pdf.js';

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
      // Tab-Reihenfolge wie im Markenbuch beschrieben: nach dem Text rechts die Vorschau mit
      // Speichern, dann zurück nach links unten zu den Einstellungen
      const tabOrder = await page.evaluate(() => [...document.querySelectorAll('#compose button, #compose textarea, #compose input, #compose select')]
        .filter((el) => el.getClientRects().length && !el.disabled && el.tabIndex >= 0).map((el) => el.id).filter(Boolean));
      const at = (id) => tabOrder.indexOf(id);
      assert.ok(at('text') < at('reshuffle') && at('reshuffle') < at('save-goodnotes') && at('save-pdf') < at('format'), `Tab-Reihenfolge: ${tabOrder.join(' ')}`);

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
    const tabOrder = await page.evaluate(() => [...document.querySelectorAll('#compose button, #compose textarea, #compose input, #compose select')]
      .filter((el) => el.getClientRects().length && !el.disabled && el.tabIndex >= 0).map((el) => el.id).filter(Boolean));
    assert.ok(tabOrder.indexOf('text') < tabOrder.indexOf('save-goodnotes') && tabOrder.indexOf('save-goodnotes') < tabOrder.indexOf('size'));
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Handy: Die schwebende Speichern-Leiste liegt nie auf den Knöpfen über der Vorschau', { skip: site.skip }, async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 393, height: 852 }, { width: 412, height: 780 }, { width: 390, height: 664 }]) {
    const { page, errors, context } = await site.newPage('phone', { viewport });
    await openApp(page, `${site.url}${TEXT}`);
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
    // Im ersten Bildschirm: Ein Tipp auf den unteren Rand von „Neu mischen“ trifft den Knopf
    const r = (await boxes(page, ['#reshuffle']))['#reshuffle'];
    if (r.bottom <= viewport.height) {
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.id, [r.left + r.width / 2, r.bottom - 4]);
      assert.equal(hit, 'reshuffle', `${viewport.width} × ${viewport.height}`);
    }
    // Beim Scrollen bleibt die Leiste unter der Zeile über dem Blatt
    for (let y = 0; y <= 1400; y += 100) {
      await page.evaluate((top) => scrollTo(0, top), y);
      await settle(page);
      const b = await boxes(page, ['.sheet-bar', '.export']);
      assert.ok(b['.export'].top >= b['.sheet-bar'].bottom - 0.5, `${viewport.width} × ${viewport.height}, scrollY ${y}: Leiste ab ${b['.export'].top}, Knöpfe bis ${b['.sheet-bar'].bottom}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Schmale Spalten (320, 700, 720, 744 px): Segmentschalter bleiben in ihrem Feld, jede Wahl 44 px', { skip: site.skip }, async () => {
  for (const width of [320, 700, 720, 744]) for (const path of [TEXT, TEXT_EN]) {
    const { page, errors, context } = await site.newPage('phone', { viewport: { width, height: 1000 } });
    await openApp(page, `${site.url}${path}`);
    // Sichtbare: „Worauf schreiben“ (drei Wahlen, darf umbrechen, R31); die Kartengröße erst mit Karten
    const segs = await page.$$eval('#compose .field .seg', (els) => els.filter((seg) => seg.getClientRects().length).map((seg) => {
      const s = seg.getBoundingClientRect();
      const f = seg.closest('.field').getBoundingClientRect();
      return { id: seg.getAttribute('aria-labelledby'), over: s.right - f.right, labels: [...seg.querySelectorAll('label')].map((el) => el.getBoundingClientRect()).map((b) => Math.min(b.width, b.height)) };
    }));
    assert.equal(segs.length, 1);
    for (const seg of segs) {
      assert.ok(seg.over <= 0.5, `${width} px, ${seg.id}: ragt ${seg.over} px über das Feld`);
      assert.ok(seg.labels.every((v) => v >= 44), `${width} px, ${seg.id}: ${seg.labels}`);
    }
    // Das Format ist eine Auswahl (R45): ganz im Feld, 44 px hoch
    const format = await page.$eval('#format', (el) => {
      const s = el.getBoundingClientRect();
      const f = el.closest('.field').getBoundingClientRect();
      return { over: s.right - f.right, height: s.height };
    });
    assert.ok(format.over <= 0.5 && format.height >= 44, `${width} px, Format: ${JSON.stringify(format)}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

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

// iPad quer: Die Spalte der Einstellungen ist dort am knappsten
const SWATCH_DEVICES = [['phone'], ['ipad'], ['ipad', { viewport: { width: 1180, height: 820 } }, 'iPad quer']];
for (const [device, options, name = device] of SWATCH_DEVICES) test(`${name}: Farbfelder 40 px mit 44 px Fläche in einer Zeile, Segmente 44 px`, { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage(device, options);
  await openApp(page, `${site.url}${TEXT}`);
  assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
  const sizes = await page.evaluate(() => ({
    swatch: [...document.querySelectorAll('#inks .swatch')].map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    target: [...document.querySelectorAll('#inks > label')].map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
    rows: [...document.querySelectorAll('#inks > *')].map((el) => Math.round(el.getBoundingClientRect().top)),
    seg: [...document.querySelectorAll('.seg label')].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect()).map((r) => Math.min(r.width, r.height)),
  }));
  assert.ok(sizes.swatch.length >= 5 && sizes.swatch.every((v) => v >= 40), `Farbfelder sichtbar: ${sizes.swatch}`);
  assert.ok(sizes.target.length >= 5 && sizes.target.every((v) => v >= 44), `Farbfelder Ziel: ${sizes.target}`);
  assert.equal(new Set(sizes.rows).size, 1, `Farbfelder und Plus in einer Zeile: ${sizes.rows}`);
  assert.ok(sizes.seg.length >= 2 && sizes.seg.every((v) => v >= 44), `Segmente: ${sizes.seg}`);
  assert.ok((await page.locator('#format').boundingBox()).height >= 44, 'Format-Auswahl 44 px');
  // Ein Tipp auf das Farbfeld wählt die Farbe
  await page.locator('#inks > label').nth(3).tap();
  assert.equal(await page.locator('#inks > label').nth(3).locator('input').isChecked(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------- R20: Schreiben am Handy ----------

// Ein Fingerzug als echte Eingabe über das Chrome-Protokoll: von a nach b in `steps` Schritten,
// je Schritt `ms` Millisekunden. Die Zeit steht in den Ereignissen selbst (timestamp): So hängt
// „schnell“ nicht davon ab, wie lange der Browser im Test zum Zeichnen braucht.
async function swipe(page, [x0, y0], [x1, y1], { steps = 10, ms = 12 } = {}) {
  const pts = Array.from({ length: steps + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps]);
  await touchPath(page, pts, ms);
}

// Ein Fingerzug durch beliebige Punkte, je Schritt `ms` Millisekunden (Zeit wie bei swipe)
async function touchPath(page, pts, ms) {
  const cdp = await page.context().newCDPSession(page);
  const start = Date.now() / 1000;
  const touch = (type, [x, y], i) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: start + (i * ms) / 1000, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await touch('touchStart', pts[0], 0);
  for (let i = 1; i < pts.length; i++) await touch('touchMove', pts[i], i);
  await touch('touchEnd', pts.at(-1), pts.length - 1);
  await cdp.detach();
}

// Warten, bis die Seite nicht mehr scrollt (nach einem Wischer gleitet sie noch etwas)
async function scrollRest(page) {
  await page.waitForFunction(() => new Promise((resolve) => {
    const y = scrollY;
    setTimeout(() => resolve(scrollY === y), 200);
  }), null, { polling: 50 });
  return page.evaluate(() => scrollY);
}

// Ein Stiftstrich (Apple Pencil) von a nach b, schnell
async function penLine(page, [x0, y0], [x1, y1], steps = 10) {
  const cdp = await page.context().newCDPSession(page);
  const pen = (type, x, y, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, pointerType: 'pen', force: 0.5 });
  await pen('mousePressed', x0, y0, 1);
  for (let i = 1; i <= steps; i++) await pen('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, 1);
  await pen('mouseReleased', x1, y1, 0);
  await cdp.detach();
}

const canvasBox = (page, n = 0) => page.locator('#grid .cell canvas').nth(n).boundingBox();
// Platz unter der App, damit sich die Seite scrollen lässt
const roomBelow = (page) => page.addStyleTag({ content: 'body { padding-bottom: 1600px; }' });

test('Handy: zwei Spalten, die Kästchen stehen im ersten Bildschirm', { skip: site.skip }, async () => {
  for (const path of ['app/', 'en/app/']) {
    const { page, errors, context } = await site.newPage('phone');
    await openApp(page, `${site.url}${path}`);
    const cells = await page.$$eval('#grid .cell canvas', (els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom, width: r.width, left: r.left })));
    assert.equal(new Set(cells.map((c) => Math.round(c.left))).size, 2, 'zwei Spalten');
    assert.ok(cells[0].width >= 150, `Kästchen ${cells[0].width} px breit`);
    assert.ok(cells[0].top < 480, `Gitter beginnt bei ${cells[0].top} px (Einleitung eingeklappt)`);
    assert.ok(cells.length >= 4 && cells.every((c) => c.bottom <= 844), 'alle Kästchen der Seite ohne Scrollen');
    assert.equal(await page.isVisible('#tips'), true, 'Anleitung bleibt beim ersten Mal');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Handy: schneller Wisch über den Rand scrollt, zeichnet nicht; langsam im Kästchen bleibt ein Strich', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  const box = await canvasBox(page, 2);
  const cx = box.x + box.width / 2;
  // Nach oben über den oberen Rand: Die Seite scrollt um etwa den Weg des Fingers
  await swipe(page, [cx, box.y + box.height * 0.8], [cx + 3, box.y - 60]);
  const y1 = await scrollRest(page);
  assert.ok(y1 > 100, `gescrollt: ${y1}`);
  assert.equal(await page.textContent('#count'), '0', 'kein Strich');
  assert.equal(await page.locator('#grid .cell.filled').count(), 0);
  // Nach unten über den unteren Rand: zurück
  const b2 = await canvasBox(page, 2);
  await swipe(page, [cx, b2.y + b2.height * 0.2], [cx, b2.y + b2.height + 60]);
  assert.ok(await scrollRest(page) < y1 - 80, 'zurückgescrollt');
  assert.equal(await page.textContent('#count'), '0');
  // Derselbe Weg langsam und im Kästchen: ein Strich wie immer
  const b3 = await canvasBox(page, 0);
  await swipe(page, [b3.x + b3.width / 2, b3.y + b3.height * 0.2], [b3.x + b3.width / 2, b3.y + b3.height * 0.85], { ms: 40 });
  assert.equal(await textOf(page, '#count', '1'), '1');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: Gleitet die Seite nach einem Wisch noch, hält der nächste Finger sie an, und sein Strich landet unverzerrt', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  // Lage der Seite bei jedem Aufsetzen und Abheben
  await page.evaluate(() => {
    window.__scrollAt = [];
    for (const type of ['pointerdown', 'pointerup']) addEventListener(type, () => window.__scrollAt.push(scrollY), true);
  });
  const box = await canvasBox(page, 2);
  const cx = box.x + box.width / 2;
  await swipe(page, [cx, box.y + box.height * 0.8], [cx + 3, box.y - 60]);
  await new Promise((r) => setTimeout(r, 80));
  const y0 = await page.evaluate(() => scrollY);
  await new Promise((r) => setTimeout(r, 30));
  assert.notEqual(await page.evaluate(() => scrollY), y0, 'die Seite gleitet noch');
  // Ein ruhiger Bogen über 200 ms in die Mitte des Kästchens, das jetzt im Bild ist: 16 px hoch
  const n = await page.$$eval('#grid .cell canvas', (els) => els.findIndex((el) => { const r = el.getBoundingClientRect(); return r.top > 120 && r.bottom < innerHeight - 120; }));
  const b = await canvasBox(page, n);
  const arc = Array.from({ length: 9 }, (_, i) => [b.x + (0.2 + 0.5 * i / 8) * b.width, b.y + (0.5 - 0.12 * Math.sin(Math.PI * i / 8)) * b.height]);
  await touchPath(page, arc, 25);
  assert.equal(await textOf(page, '#count', '1'), '1');
  const [down, up] = await page.evaluate(() => window.__scrollAt.slice(-2));
  assert.equal(up, down, 'die Seite steht, solange der Finger schreibt');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await page.evaluate(() => scrollY), up, 'und gleitet danach nicht weiter');
  // Gespeichert in Höhen des Kästchens: so hoch wie gezogen (0,12), nicht gestreckt
  const strokes = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells));
  const ys = strokes[0].split(/[ |]/).map((p) => Number(p.split(',')[1]));
  const span = Math.max(...ys) - Math.min(...ys);
  assert.ok(Math.abs(span - 0.12) < 0.03, `Strich ${span.toFixed(2)} hoch`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy mit reduzierter Bewegung: nach einem Wisch gleitet und springt die Seite nicht', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone', { reducedMotion: 'reduce' });
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  await page.evaluate(() => {
    window.__scrollAt = [];
    addEventListener('pointerup', () => window.__scrollAt.push(scrollY), true);
  });
  const box = await canvasBox(page, 2);
  const cx = box.x + box.width / 2;
  await swipe(page, [cx, box.y + box.height * 0.8], [cx + 3, box.y - 60]);
  await settle(page);
  const [up] = await page.evaluate(() => window.__scrollAt);
  assert.ok(up > 150, `gescrollt: ${up}`);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(await page.evaluate(() => scrollY), up, 'die Seite bleibt, wo der Finger sie gelassen hat');
  assert.equal(await page.textContent('#count'), '0');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: Ein Wisch zum Scrollen in der Pause nach dem letzten Strich hält Markierung und nächstes Zeichen nicht auf', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  // Zustand der Kästchen: Nummer, F für gefüllt, * für „hier weiter“
  const cells = () => page.$$eval('#grid .cell', (els) => els.slice(0, 3).map((c) => `${c.querySelector('.cell-num').textContent}${c.classList.contains('filled') ? 'F' : ''}${c.classList.contains('next') ? '*' : ''}`).join(' '));
  const scrollUp = async (n) => {
    const b = await canvasBox(page, n);
    await swipe(page, [b.x + b.width / 2, b.y + b.height * 0.8], [b.x + b.width / 2 + 3, b.y - 60]);
  };
  await stroke(page, page.locator('#grid .cell canvas').first(), { pointer: 'touch' });
  assert.equal(await textOf(page, '#count', '1'), '1');
  await new Promise((r) => setTimeout(r, 300));
  await scrollUp(0);
  await page.waitForFunction(() => document.querySelector('#grid .cell:nth-child(2)').classList.contains('next'), null, { timeout: 4000 }).catch(() => {});
  assert.equal(await cells(), '1F 2* 3', 'die Markierung wandert nach der Pause weiter');
  assert.ok(await page.evaluate(() => scrollY) > 100, 'gescrollt');

  // Ein Zeichen groß: nach dem Wisch kommt trotzdem das nächste Zeichen
  await page.evaluate(() => scrollTo(0, 0));
  await page.tap('#big-mode');
  assert.equal(await page.textContent('.cell-char'), 'b');
  await stroke(page, page.locator('#grid .cell canvas'), { pointer: 'touch' });
  assert.equal(await textOf(page, '#count', '2'), '2');
  await new Promise((r) => setTimeout(r, 500));
  await scrollUp(0);
  await page.waitForFunction(() => document.querySelector('.cell-char')?.textContent === 'c', null, { timeout: 4000 }).catch(() => {});
  assert.equal(await page.textContent('#page-info'), 'Kästchen 3 von 87. Danach ist alles freiwillig.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: ein schneller Abstrich knapp unter das Kästchen bleibt ein Strich, ebenso ein Wisch, für den die Seite nicht scrollen kann', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  // Stamm eines p: von der Mittellinie in 120 ms 10 px unter das Kästchen
  const b0 = await canvasBox(page, 0);
  const x = b0.x + b0.width * 0.4;
  await swipe(page, [x, b0.y + b0.height * 0.46], [x, b0.y + b0.height + 10]);
  assert.equal(await textOf(page, '#count', '1'), '1', 'p-Stamm');
  // Die Seite steht oben und kann nicht weiter hinauf: Ein schneller Zug 60 px unter das Kästchen
  // scrollt nicht, also ist er ein Strich (abgeschnitten), statt spurlos zu verschwinden
  const b1 = await canvasBox(page, 1);
  await swipe(page, [b1.x + b1.width / 2, b1.y + b1.height * 0.2], [b1.x + b1.width / 2, b1.y + b1.height + 60]);
  assert.equal(await textOf(page, '#count', '2'), '2');
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy, Ein Zeichen groß: ein schneller, gerader Strich zur Seite blättert nur, wenn er über den Rand geht', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  await page.tap('#big-mode');
  await page.tap('#next');
  assert.equal(await page.textContent('#page-info'), 'Kästchen 2 von 87. Danach ist alles freiwillig.');
  const box = await canvasBox(page);
  const y = box.y + box.height * 0.55;
  // Bindestrich von 20 % bis 87 % der Breite, 0,6 px/ms, nach rechts und zurück nach links
  await swipe(page, [box.x + box.width * 0.2, y], [box.x + box.width * 0.87, y + 2], { steps: 12, ms: 32 });
  await swipe(page, [box.x + box.width * 0.85, y + 20], [box.x + box.width * 0.13, y + 20], { steps: 12, ms: 32 });
  await settle(page);
  assert.equal(await page.textContent('#page-info'), 'Kästchen 2 von 87. Danach ist alles freiwillig.', 'nicht geblättert');
  assert.equal(await textOf(page, '#count', '1'), '1');
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells['1'])).split('|').length, 2, 'beide Striche gespeichert');
  assert.equal(await page.textContent('#toast'), 'Nach einer kurzen Pause kommt das nächste Zeichen. Zum Blättern wischst du mit dem Finger seitlich über den Rand des Kästchens.');
  assert.deepEqual(errors, []);
  await context.close();
});

for (const device of ['phone', 'ipad']) {
  test(`${device}: Ein Zeichen groß: ein Kästchen über die Breite, nach der Pause das nächste, Wischen blättert, die Wahl bleibt`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    assert.equal(await page.getAttribute('#big-mode', 'aria-pressed'), 'false');
    await page.tap('#big-mode');
    assert.equal(await page.getAttribute('#big-mode', 'aria-pressed'), 'true');
    await page.waitForSelector('#toast:has-text("Nach einer kurzen Pause kommt das nächste Zeichen.")');
    assert.equal(await page.locator('#grid .cell').count(), 1);
    const vw = await page.evaluate(() => innerWidth);
    let box = await canvasBox(page);
    assert.ok(box.width >= (device === 'phone' ? 0.85 * vw : 600), `Kästchen ${box.width} px breit`);
    assert.ok(box.y + box.height <= (await page.evaluate(() => innerHeight)), 'ganz im Fenster');
    assert.equal(await page.textContent('#page-info'), 'Kästchen 1 von 87. Danach ist alles freiwillig.');
    assert.equal(await page.getAttribute('#next', 'aria-label'), 'Nächstes Kästchen');
    assert.equal(await page.textContent('.cell-char'), 'a');

    // Schreiben: Während der Pause bleibt das Kästchen, danach kommt das nächste
    await stroke(page, page.locator('#grid .cell canvas'), { pointer: 'touch' });
    assert.equal(await textOf(page, '#count', '1'), '1');
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(await page.textContent('.cell-char'), 'a', 'in der Pause bleibt es');
    await stroke(page, page.locator('#grid .cell canvas'), { pointer: 'touch', k: 3 }); // zweiter Strich, etwa der Punkt
    await page.waitForFunction(() => document.querySelector('.cell-char')?.textContent === 'b', null, { timeout: 4000 });
    assert.equal(await page.textContent('#page-info'), 'Kästchen 2 von 87. Danach ist alles freiwillig.');
    assert.equal(await page.textContent('#count'), '1', 'a ist da, mit zwei Strichen');

    // Wischen nach links über den Rand: nächstes, nach rechts: voriges. Kein Strich bleibt.
    box = await canvasBox(page);
    const mid = box.y + box.height * 0.55;
    await swipe(page, [box.x + box.width * 0.85, mid], [Math.max(2, box.x - 12), mid + 4]);
    await page.waitForFunction(() => document.querySelector('.cell-char')?.textContent === 'c');
    await swipe(page, [box.x + box.width * 0.15, mid], [box.x + box.width + 12, mid]);
    await page.waitForFunction(() => document.querySelector('.cell-char')?.textContent === 'b');
    // Wischen über den Kopf des Kästchens (neben der Schreibfläche) blättert auch
    const head = await page.locator('#grid .cell .cell-head').boundingBox();
    await swipe(page, [head.x + head.width * 0.8, head.y + 11], [head.x + head.width * 0.2, head.y + 13]);
    await page.waitForFunction(() => document.querySelector('.cell-char')?.textContent === 'c');
    assert.equal(await page.textContent('#count'), '1', 'Wischen schreibt nichts');
    await settle(page);
    assert.deepEqual(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells)), ['0']);

    // Die Wahl bleibt nach dem Neuladen; aus geht es zurück zum Gitter
    await reloadApp(page);
    assert.equal(await page.getAttribute('#big-mode', 'aria-pressed'), 'true');
    assert.equal(await page.locator('#grid .cell').count(), 1);
    assert.equal(await page.textContent('.cell-char'), 'b', 'beim ersten leeren');
    await page.tap('#big-mode');
    assert.ok(await page.locator('#grid .cell').count() >= 4);
    assert.match(await page.textContent('#page-info'), /^Seite 1 von \d+\. Danach ist alles freiwillig\.$/);
    assert.equal(await page.getAttribute('#next', 'aria-label'), 'Nächste Seite');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('iPad mit Stift: schnelle gerade Stiftstriche bleiben Striche, die Hand zeichnet und wischt nicht', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await openApp(page, `${site.url}app/`);
  await roomBelow(page);
  // Ein schneller, gerader Stiftstrich über den unteren Rand: ein Strich (abgeschnitten), kein Scrollen
  const box = await canvasBox(page, 0);
  const cx = box.x + box.width / 2;
  await penLine(page, [cx, box.y + box.height * 0.15], [cx, box.y + box.height + 80]);
  assert.equal(await textOf(page, '#count', '1'), '1');
  assert.equal(await page.isVisible('#pen-chip'), true);
  assert.equal(await page.evaluate(() => scrollY), 0, 'der Stift scrollt nicht');
  // Jetzt ist ein Finger die Hand: kein Strich, kein Scrollen
  const b1 = await canvasBox(page, 1);
  await swipe(page, [b1.x + b1.width / 2, b1.y + b1.height * 0.8], [b1.x + b1.width / 2, b1.y - 80]);
  await settle(page);
  assert.equal(await page.textContent('#count'), '1');
  assert.equal(await page.evaluate(() => scrollY), 0, 'die Hand scrollt nicht');
  // Ein Zeichen groß mit Stift: Die Hand blättert nicht, der Stift schreibt, nach der Pause kommt das nächste
  await page.click('#big-mode');
  // Der Hinweis nennt die Pfeile: Wischen mit dem Finger blättert mit Stift nicht
  assert.equal(await page.textContent('#toast'), 'Nach einer kurzen Pause kommt das nächste Zeichen. Zum Blättern tippst du auf die Pfeile.');
  const before = await page.textContent('.cell-char');
  const big = await canvasBox(page);
  await swipe(page, [big.x + big.width * 0.85, big.y + big.height / 2], [big.x - 10, big.y + big.height / 2]);
  await settle(page);
  assert.equal(await page.textContent('.cell-char'), before, 'Hand blättert nicht');
  await penLine(page, [big.x + big.width * 0.85, big.y + big.height * 0.6], [big.x - 10, big.y + big.height * 0.6]);
  assert.equal(await textOf(page, '#count', '2'), '2', 'gerader Stiftstrich zur Seite ist ein Strich');
  await page.waitForFunction((b) => document.querySelector('.cell-char')?.textContent !== b, before, { timeout: 4000 });
  assert.deepEqual(errors, []);
  await context.close();
});

// Rechner, iPad quer und iPhone mit den Leisten von Safari: Das große Kästchen reicht bis an den
// unteren Rand, wo sonst die Meldung steht
for (const [device, viewport, pointer] of [['desktop', { width: 1440, height: 900 }, 'mouse'], ['ipad', { width: 1180, height: 820 }, 'touch'], ['phone', { width: 390, height: 664 }, 'touch']]) {
  test(`Ein Zeichen groß, ${viewport.width}×${viewport.height}: Der Hinweis liegt nicht auf dem Kästchen und geht weg, wenn er nicht mehr stimmt`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device, { viewport });
    await openApp(page, `${site.url}app/`);
    await page.click('#big-mode');
    await page.waitForSelector('#toast:has-text("Nach einer kurzen Pause kommt das nächste Zeichen.")');
    const [cell, note] = await page.$$eval(['#grid .cell', '#toast'].join(','), (els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    const apart = note.top >= cell.bottom || note.bottom <= cell.top || note.left >= cell.right || note.right <= cell.left;
    assert.ok(apart, `Meldung ${JSON.stringify(note)} auf dem Kästchen ${JSON.stringify(cell)}`);
    // Ein Strich ganz unten in der Unterlänge kommt an
    const b = await canvasBox(page);
    const y = b.y + b.height * 0.93;
    const pts = Array.from({ length: 9 }, (_, i) => [b.x + (0.3 + 0.04 * i) * b.width, y - 6 * Math.sin(Math.PI * i / 8)]);
    if (pointer === 'touch') await touchPath(page, pts, 30);
    else {
      await page.mouse.move(...pts[0]);
      await page.mouse.down();
      for (const p of pts.slice(1)) await page.mouse.move(...p);
      await page.mouse.up();
    }
    assert.equal(await textOf(page, '#count', '1'), '1');
    // Aus: Der Hinweis zum Modus geht gleich weg
    await page.click('#big-mode');
    assert.equal(await page.isHidden('#toast'), true, 'nach dem Ausschalten');
    // An und dann „Setzen“: dort geht es nicht ums Schreiben
    await page.click('#big-mode');
    assert.equal(await page.isVisible('#toast'), true);
    await page.click('#to-compose');
    await page.waitForSelector('#view-setzen:not([hidden])', { state: 'attached' });
    assert.equal(await page.isHidden('#toast'), true, 'in „Setzen“');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Arbeitsblatt mit Antwortlinien von 60 bis 255 mm alle 15 mm (A4)
function linedSheetPdf() {
  const doc = new PdfDoc();
  const page = doc.addPage();
  page.fillColor(0, 0, 0);
  page.text(25 * MM, 25 * MM, 16, 'Arbeitsblatt', true);
  page.strokeColor(0, 0, 0).lineWidth(0.8);
  for (let y = 60; y <= 255; y += 15) page.line(25 * MM, y * MM, 185 * MM, y * MM);
  return Buffer.from(doc.toBytes());
}

// iPad quer bietet „Breite einpassen“ (Standard: Das Blatt bleibt mit Tastatur so breit wie die
// Spalte) und „Seite einpassen“ (die Tastatur verkleinert das Blatt); hochkant gibt es nur das.
for (const [viewport, keyboard, fit] of [[{ width: 1180, height: 820 }, 400, 'page'], [{ width: 1180, height: 820 }, 400, 'width'], [{ width: 820, height: 1180 }, 500, null]]) {
  const how = fit ? `, ${fit === 'page' ? 'Seite' : 'Breite'} eingepasst` : '';
  test(`iPad ${viewport.width} × ${viewport.height}${how}: Die Eingabe eines Arbeitsblatt-Felds bleibt an ihrem Feld, wenn die Tastatur aufgeht`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage('ipad', { viewport });
    await fakeViewport(context);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.click('label:has(#mode-sheet)');
    await page.setInputFiles('#sheet-file', { name: 'Arbeitsblatt.pdf', mimeType: 'application/pdf', buffer: linedSheetPdf() });
    await page.waitForSelector('#toast:not([hidden]):has-text("Tippe auf eine Linie")', { timeout: 20000 });
    assert.equal(await page.isVisible('#fit'), Boolean(fit), 'Wahl Breite/Seite nur quer');
    if (fit) await page.locator(`label:has(#fit-${fit})`).tap();
    // Knapp über die vorletzte Linie tippen, dann aufs Feld: Die Eingabe bekommt den Fokus. Das
    // Blatt über die Breite reicht unter den Rand des Fensters: erst die Stelle in die Mitte rollen.
    const spot = async () => {
      const layer = await page.locator('#sheet-layer').boundingBox();
      const k = layer.width / 595.28;
      return { x: layer.x + 100 * MM * k, y: layer.y + 237 * MM * k };
    };
    let at = await spot();
    if (at.y > viewport.height - 150) {
      await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), at.y - viewport.height / 2);
      await settle(page);
      at = await spot();
    }
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForSelector('#sheet-layer .sbox.is-selected');
    await page.locator('#sheet-layer .sbox.is-selected').tap();
    await page.waitForFunction(() => document.activeElement?.closest('.sedit'));
    const widths = [];
    const check = async (when) => {
      await settle(page);
      // Die Eingabe steigt beim Erscheinen 8 px auf (rise): erst danach messen
      await page.waitForFunction(() => document.querySelector('.sedit').getAnimations().every((a) => a.playState !== 'running'));
      const r = await boxes(page, ['#page-frame', '#sheet-layer .sbox.is-selected', '.sedit', '.sedit-done']);
      const [frame, field, editor, done] = Object.values(r);
      widths.push(frame.width);
      assert.ok(editor.left >= frame.left - 0.5 && editor.right <= frame.right + 0.5, `${when}: Eingabe ${editor.left}–${editor.right} im Blatt ${frame.left}–${frame.right}`);
      assert.ok(done.right <= frame.right + 0.5, `${when}: „Fertig“ ganz zu sehen`);
      assert.ok(editor.bottom <= field.top + 0.5 || editor.top >= field.bottom - 0.5, `${when}: Eingabe deckt ihr Feld nicht`);
      const gap = Math.min(Math.abs(editor.top - field.bottom), Math.abs(field.top - editor.bottom));
      assert.ok(gap <= 12, `${when}: Eingabe direkt am Feld (${gap} px)`); // 10 px Abstand für die Griffe
      assert.ok(Math.abs(editor.left - Math.min(field.left, frame.right - 4 - editor.width)) < 2, `${when}: Eingabe beginnt bei ihrem Feld`);
    };
    await check('ohne Tastatur');
    await page.evaluate((h) => window.__keyboard(innerHeight - h), keyboard);
    await page.waitForFunction(() => document.documentElement.classList.contains('has-keyboard'));
    await check('mit Tastatur');
    await page.evaluate(() => window.__keyboard(null));
    await page.waitForFunction(() => !document.documentElement.classList.contains('has-keyboard'));
    await check('Tastatur wieder zu');
    if (fit === 'width') assert.deepEqual(widths.map(Math.round), Array(3).fill(Math.round(widths[0])), 'Breite eingepasst: Das Blatt bleibt so breit');
    else assert.notEqual(Math.round(widths[1]), Math.round(widths[0]), 'die Tastatur ändert die Breite des Blatts');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.sedit') != null), true, 'der Fokus bleibt in der Eingabe');
    assert.deepEqual(errors, []);
    await context.close();
  });
}
