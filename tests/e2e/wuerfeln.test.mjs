// Browser-Test: Vorschau antippen (R32). Ein Tipp auf ein Wort zeigt „Wort neu würfeln“ (nur
// dieses Wort, wandert im Mitnehmen-Link mit), „Dieses a neu schreiben“ (springt zum Kästchen der
// Form) und „Form nicht mehr verwenden“ (die nächste Form rückt nach). Wo das Wort steht, rechnet
// der Test mit demselben Satz aus (layoutText), den die App benutzt. Läuft nur mit Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, lastCopied, settle } from './harness.mjs';
import { FIRST_PASS } from '../../src/charset.js';
import { glyphTable } from '../../src/profile.js';
import { layoutText } from '../../src/layout.js';
import { DEFAULT_SETTINGS, layoutOptions, ownTableOptions } from '../../src/compose.js';
import { readHandoff } from '../../src/handoff.js';

const site = await openSite();

// Jedes Zeichen einmal, dazu eine zweite Form von „a“ (Kästchen der 2. Variante)
const A2 = FIRST_PASS.length; // 2. Variante beginnt mit „a“
const shape = (i) => [[[0.12, -0.04], [0.2 + (i % 7) * 0.02, -0.3 - (i % 5) * 0.03], [0.36, -0.02]], [[0.18, -0.15], [0.3, -0.16 - (i % 3) * 0.02]]];
const cells = {};
for (let i = 0; i < FIRST_PASS.length; i++) cells[i] = shape(i);
cells[A2] = [[[0.1, -0.1], [0.22, -0.28], [0.34, -0.05]]];
const upload = { name: 'mit-a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'handschrift', version: 1, cells })) };
const TEXT = 'Kakao, Kaffee und Tee.\nKaffee am Abend, Salat am Mittag.';

const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const menu = (page) => page.$$eval('#word-menu button:not([hidden])', (b) => b.map((x) => x.textContent.trim()));
const rollsOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.rolls.v1') ?? '{}'));
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells);
const picture = (page) => page.evaluate(() => document.getElementById('preview').toDataURL());

// Wie die App setzt: dieselbe Handschrift, dieselben Einstellungen, dieselben Würfe
function layout(rolls = {}) {
  const table = glyphTable({ cells, custom: {} }, ownTableOptions(DEFAULT_SETTINGS));
  return layoutText(TEXT, table, layoutOptions(DEFAULT_SETTINGS, null, { rolls }));
}
// Klick auf eine Stelle der Seite (Punkte) in der Vorschau
async function tapAt(page, x, y) {
  const box = await page.locator('#preview').boundingBox();
  const k = box.width / layout().pages[0].width;
  await page.mouse.click(box.x + x * k, box.y + y * k);
}
const tapGlyph = (page, g) => tapAt(page, g.x + g.w / 2, g.y + g.h / 2);

for (const device of ['desktop', 'phone']) {
  test(`Vorschau antippen (${device}): Wort neu würfeln, Form neu schreiben, Form nicht mehr verwenden`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await page.setInputFiles('#import-profile', upload);
    await toast(page, 'Kästchen geladen');
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.fill('#text', TEXT);
    await settle(page);
    assert.equal(await page.isVisible('#preview-help'), true, 'der Hinweis sagt, dass man tippen kann');
    await page.locator('#preview').scrollIntoViewIfNeeded();

    // Ein „a“ in der ersten Form (Kästchen 1): drei Wege
    const words = layout().pages[0].words;
    const word = words.find((w) => w.glyphs.some((g) => g.cell === 0));
    assert.ok(word, 'ein Wort mit dem ersten a');
    const a = word.glyphs.find((g) => g.cell === 0);
    await tapGlyph(page, a);
    await page.waitForSelector('#word-menu:not([hidden])');
    assert.deepEqual(await menu(page), ['Wort neu würfeln', 'Dieses a neu schreiben', 'Form nicht mehr verwenden']);
    assert.equal(await page.isVisible('#word-mark'), true, 'Rahmen um das Wort');
    for (const h of await page.$$eval('#word-menu .btn:not([hidden])', (b) => b.map((x) => x.offsetHeight))) assert.ok(h >= 44, `Knopf ${h}px hoch`);
    // Rahmen und Menü liegen auf dem Blatt, das Menü nicht auf dem Wort
    const frame = await page.locator('#page-frame').boundingBox();
    const mark = await page.locator('#word-mark').boundingBox();
    const box = await page.locator('#word-menu').boundingBox();
    assert.ok(box.x >= frame.x && box.x + box.width <= frame.x + frame.width + 0.5 && box.y >= frame.y && box.y + box.height <= frame.y + frame.height + 0.5, 'Menü ganz auf dem Blatt');
    assert.ok(box.y >= mark.y + mark.height || box.y + box.height <= mark.y, 'Menü deckt das Wort nicht');

    // Wort neu würfeln: nur dieses Wort, das Menü bleibt für den nächsten Wurf; Rückgängig
    const before = await picture(page);
    await page.click('#word-roll');
    await toast(page, 'Wort neu gewürfelt');
    assert.deepEqual(await rollsOf(page), { [word.key]: 1 });
    await settle(page);
    assert.notEqual(await picture(page), before, 'die Vorschau zeigt das Wort anders');
    assert.equal(await page.isVisible('#word-menu'), true);
    await page.click('#toast button:has-text("Rückgängig")');
    await settle(page);
    assert.deepEqual(await rollsOf(page), {});
    assert.equal(await picture(page), before, 'Rückgängig: wie vorher');
    await page.click('#word-roll');
    await page.click('#word-roll');
    assert.deepEqual(await rollsOf(page), { [word.key]: 2 });
    // Die App setzt wie layoutText mit diesen Würfen: Die anderen Wörter bleiben, wo sie waren
    const rolled = layout({ [word.key]: 2 }).pages[0].words;
    const others = (ws) => ws.filter((w) => w.key !== word.key && w.y < word.y - 1).map((w) => JSON.stringify(w));
    assert.deepEqual(others(rolled), others(words), 'Wörter davor unverändert');

    // Mitnehmen: der Link trägt die Würfe, ein leeres Gerät setzt genauso
    if (device === 'desktop') {
      await page.keyboard.press('Escape');
      assert.equal(await page.isVisible('#word-menu'), false, 'Esc schließt');
      await page.click('#share-profile');
      const link = await lastCopied(page);
      assert.deepEqual((await readHandoff(new URL(link).hash)).rolls, { [word.key]: 2 });
      const other = await site.newPage('desktop');
      await openApp(other.page, link);
      await other.page.waitForSelector('#goodnotes-result:has-text("Handschrift übernommen")');
      assert.deepEqual(await rollsOf(other.page), { [word.key]: 2 });
      await settle(other.page);
      assert.equal(await picture(other.page), await picture(page), 'gleiches Bild auf dem anderen Gerät');
      // „Neu mischen“ würfelt alles neu, einzelne Würfe gelten dann nicht mehr
      await other.page.click('#reshuffle');
      assert.deepEqual(await rollsOf(other.page), {});
      assert.deepEqual(other.errors, []);
      await other.context.close();
    }

    // Form nicht mehr verwenden: Beim ersten Kästchen rückt die zweite Form nach, sonst wird ihr
    // Kästchen leer. Rückgängig holt beide.
    const now = layout({ [word.key]: 2 }).pages[0].words.flatMap((w) => w.glyphs);
    const formA = now.find((g) => g.cell === 0) ?? now.find((g) => g.cell === A2);
    const first = formA.cell === 0;
    const was = await stored(page);
    await tapGlyph(page, formA);
    await page.waitForSelector('#word-menu:not([hidden])');
    await page.click('#word-drop');
    await toast(page, 'Diese Form von a kommt nicht mehr vor.');
    let saved = await stored(page);
    assert.equal(saved['0'], first ? was[String(A2)] : was['0'], first ? 'die zweite Form steht jetzt im ersten Kästchen' : 'das erste bleibt');
    assert.equal(saved[String(A2)], undefined, 'das Kästchen der zweiten ist leer');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.deepEqual(await stored(page), was, 'beide Formen zurück');

    // Dieses a neu schreiben: zum Kästchen, es ist leer; Rückgängig holt die alte Form
    await tapGlyph(page, formA);
    await page.waitForSelector('#word-menu:not([hidden])');
    await page.click('#word-rewrite');
    await page.waitForSelector('#view-schreiben:not([hidden])');
    await toast(page, 'Schreib das a hier neu.');
    assert.equal((await stored(page))[String(formA.cell)], undefined, 'Kästchen leer zum Neuschreiben');
    assert.equal(await page.locator('#grid .cell.next .cell-char').first().textContent(), 'a');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.deepEqual(await stored(page), was, 'alte Form zurück');

    // Tipp aufs leere Papier: kein Menü. Fertige Handschrift: nur würfeln
    await page.evaluate(() => { location.hash = '#setzen'; });
    await page.waitForSelector('#view-setzen:not([hidden])');
    await page.locator('#preview').scrollIntoViewIfNeeded();
    await tapAt(page, 300, 700);
    assert.equal(await page.isVisible('#word-menu'), false);
    await page.click('label:has(input[name="hand"][value="print"])');
    await settle(page);
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
    await page.locator('#preview').scrollIntoViewIfNeeded();
    await tapAt(page, 120, 100);
    await page.waitForSelector('#word-menu:not([hidden])');
    assert.deepEqual(await menu(page), ['Wort neu würfeln']);

    // Arbeitsblatt: ein Tipp gehört den Feldern, kein Menü
    await page.click('label:has(#mode-sheet)');
    assert.equal(await page.isVisible('#word-menu'), false);
    assert.equal(await page.isVisible('#preview-help'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}
