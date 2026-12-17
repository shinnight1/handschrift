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
// Klick auf eine Stelle der Seite (Punkte) in der Vorschau; das Blatt steht dafür in der Mitte
// des Fensters (sonst läge die erste Zeile womöglich unter dem Kopf)
async function tapAt(page, x, y) {
  await page.locator('#preview').evaluate((c) => c.scrollIntoView({ block: 'center' }));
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
    // Der Hinweis verspricht nur, was das Menü hier kann
    assert.match(await page.textContent('#preview-help'), /^Tippst du in der Vorschau auf ein Wort, kannst du es neu würfeln\.( Mit der Tastatur|$)/);
    // Ein Tipp lässt nicht die ganze Seite aufblitzen (Tipp-Hervorhebung des Browsers)
    assert.equal(await page.$eval('#preview', (c) => getComputedStyle(c).webkitTapHighlightColor), 'rgba(0, 0, 0, 0)');

    // Arbeitsblatt: ein Tipp gehört den Feldern, kein Menü
    await page.click('label:has(#mode-sheet)');
    assert.equal(await page.isVisible('#word-menu'), false);
    await page.waitForSelector('#preview-help', { state: 'hidden' }); // mit dem nächsten Satz
    assert.equal(await page.getAttribute('#preview', 'tabindex'), null, 'die Vorschau ist dann kein Tab-Ziel');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Vorschau mit der Tastatur: Tab, Pfeile, Enter ins Menü, Esc zurück; Drehen; zu lange Wörter', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  await page.setInputFiles('#import-profile', upload);
  await toast(page, 'Kästchen geladen');
  await page.evaluate(() => { location.hash = '#setzen'; });
  await page.click('label:has(input[name="hand"][value="own"])');
  await page.fill('#text', TEXT);
  await settle(page);
  assert.match(await page.textContent('#preview-help'), /Mit der Tastatur gehst du mit Tab in die Vorschau und wählst mit den Pfeiltasten einen Buchstaben\./);
  const live = () => page.textContent('#word-live');
  const active = () => page.evaluate(() => document.activeElement.id);

  // Vom Text aus mit Tab erreichbar, der Fokusring liegt sichtbar um das Blatt
  await page.focus('#text');
  for (let i = 0; i < 10 && (await active()) !== 'preview'; i++) await page.keyboard.press('Tab');
  assert.equal(await active(), 'preview', 'die Vorschau bekommt den Fokus');
  assert.equal(await page.$eval('#page-frame', (f) => getComputedStyle(f).outlineStyle), 'solid');
  assert.equal(await page.getAttribute('#preview', 'aria-describedby'), 'preview-help');

  // Pfeil rechts: erster Buchstabe, Rahmen und Menü wie nach einem Tipp
  const words = layout().pages[0].words;
  const spots = words.flatMap((w) => w.glyphs.map((g) => ({ w, g })));
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('#word-menu:not([hidden])');
  assert.equal(await live(), `${spots[0].g.char} im Wort „${words[0].key.split('\u00ad')[0]}“`);
  assert.equal(await active(), 'preview', 'der Fokus bleibt auf der Vorschau');
  // Bis zum ersten „a“ der ersten Form: „Dieses a neu schreiben“ ist erreichbar
  const a = spots.findIndex((s) => s.g.cell === 0);
  for (let i = 0; i < a; i++) await page.keyboard.press('ArrowRight');
  assert.equal(await live(), `a im Wort „${spots[a].w.key.split('\u00ad')[0]}“`);
  assert.deepEqual(await menu(page), ['Wort neu würfeln', 'Dieses a neu schreiben', 'Form nicht mehr verwenden']);
  // Strg+Pfeil: nächstes Wort; Pfeil runter: Wort in der nächsten Zeile
  await page.keyboard.press('Control+ArrowRight');
  const next = words[words.indexOf(spots[a].w) + 1];
  assert.equal(await live(), `${next.glyphs[0].char} im Wort „${next.key.split('\u00ad')[0]}“`);
  const markY = (await page.locator('#word-mark').boundingBox()).y;
  await page.keyboard.press('ArrowDown');
  assert.ok((await page.locator('#word-mark').boundingBox()).y > markY + 5, 'Rahmen eine Zeile tiefer');
  // In der zweiten Zeile das Wort, das waagerecht am nächsten am „K“ liegt
  const x = next.glyphs[0].x + next.glyphs[0].w / 2;
  const below = words.filter((w) => w.y > next.y + next.h / 2);
  const dist = (w) => Math.max(w.x - x, 0, x - (w.x + w.w));
  const under = below.filter((w) => w.y < Math.min(...below.map((b) => b.y)) + 5).reduce((p, w) => (dist(w) < dist(p) ? w : p));
  assert.match(await live(), new RegExp(`im Wort „${under.key.split('\u00ad')[0]}“$`));
  await page.keyboard.press('ArrowUp');
  assert.equal(await live(), `${next.glyphs[0].char} im Wort „${next.key.split('\u00ad')[0]}“`);

  // Enter führt ins Menü, Enter würfelt, Esc schließt und gibt den Fokus an die Vorschau zurück
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  assert.equal(await active(), 'word-roll');
  await page.keyboard.press('Enter');
  await toast(page, 'Wort neu gewürfelt');
  assert.deepEqual(await rollsOf(page), { [words[0].key]: 1 });
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#word-menu'), false);
  assert.equal(await active(), 'preview');
  // Mit Tab aus dem Menü hinaus: Es geht zu
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  assert.equal(await page.isVisible('#word-menu'), false, 'Menü zu, wenn der Fokus woanders ist');

  // Fenster ändert die Größe (iPad gedreht): Rahmen und Menü gehen mit dem Wort
  await page.focus('#preview');
  await page.keyboard.press('ArrowRight');
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.waitForTimeout(400);
  await settle(page);
  const frame = await page.locator('#page-frame').boundingBox();
  const k = frame.width / layout().pages[0].width;
  const mark = await page.locator('#word-mark').boundingBox();
  const w0 = layout({ [words[0].key]: 1 }).pages[0].words[0];
  assert.ok(Math.abs(mark.x - (frame.x + w0.x * k - 3)) < 2 && Math.abs(mark.y - (frame.y + w0.y * k - 3)) < 2, 'Rahmen am Wort nach dem Drehen');
  const box = await page.locator('#word-menu').boundingBox();
  assert.ok(box.x + box.width <= frame.x + frame.width + 0.5, 'Menü ganz auf dem Blatt');

  // Ein Wort über 200 Zeichen würfelt nur „Neu mischen“: ehrlich sagen statt „neu gewürfelt“
  await page.keyboard.press('Escape');
  await page.fill('#text', `https://example.org/${'abcdefghij'.repeat(25)}`);
  await settle(page);
  const kept = await rollsOf(page);
  await page.focus('#preview');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await toast(page, 'Dieses Wort ist zu lang, um es allein neu zu würfeln. „Neu mischen“ würfelt alle Wörter neu.');
  assert.deepEqual(await rollsOf(page), kept, 'nichts gewürfelt');
  assert.deepEqual(errors, []);
  await context.close();
});
