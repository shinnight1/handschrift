// Browser-Test: Alphabet schreiben (Maus, Stift, Finger), dann mit der eigenen Handschrift setzen
// und als GoodNotes und PDF speichern. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, stroke, download, storedCells, latin1, textOf, settle } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';
import { decodeRecords } from '../../src/goodnotes/proto.js';
import { FIRST_PASS } from '../../src/charset.js';
import { decodeStrokes } from '../../src/store.js';

const site = await openSite();

test('Alphabet mit der Maus schreiben, setzen, als GoodNotes und PDF speichern', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  // Ohne Handschrift beginnt die App beim Schreiben
  assert.equal(await page.isVisible('#view-schreiben'), true);
  assert.equal(await page.textContent('#total'), String(FIRST_PASS.length));
  assert.equal(await page.isVisible('#tips'), true, 'Anleitung beim ersten Mal');

  // Ein Strich, rückgängig, wieder da
  const first = page.locator('#grid .cell').first();
  await stroke(page, first.locator('canvas'));
  assert.equal(await textOf(page, '#count', '1'), '1');
  await page.click('#undo');
  assert.equal(await textOf(page, '#count', '0'), '0');
  await page.keyboard.press('Control+z'); // nichts mehr da: Meldung statt Fehler
  await page.waitForSelector('#toast:not([hidden])');

  const pages = await writeCells(page, FIRST_PASS.length - 1);
  assert.ok(pages > 1, 'über mehrere Seiten geblättert');
  // Ein Zeichen fehlt noch: Einzahl
  assert.equal(await textOf(page, '#phase-hint', `Es fehlt noch: ${FIRST_PASS.at(-1)}`), `Es fehlt noch: ${FIRST_PASS.at(-1)}`);
  await writeCells(page, FIRST_PASS.length);
  assert.equal((await storedCells(page)).length, FIRST_PASS.length, 'jedes Kästchen gespeichert');
  assert.equal(await page.textContent('#phase-hint'), 'Alle Zeichen da. Varianten sind freiwillig.');
  assert.equal(await page.isVisible('#tips'), false, 'Anleitung weg, sobald geschrieben wird');
  assert.ok(await page.locator('#to-compose').evaluate((el) => el.classList.contains('btn-primary')));
  // Basis fertig: einmal ans Sichern erinnern
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Alle Zeichen da. Jetzt sichern?');
  await page.click('#ask-actions button:has-text("Später")');
  assert.equal(await page.textContent('#backup-text'), 'Zuletzt gesichert: nie');

  // Neu laden: Die Handschrift kommt aus dem localStorage zurück. Weil alle Zeichen da sind,
  // öffnet die App gleich „Setzen“.
  await reloadApp(page);
  assert.equal(await page.isVisible('#view-setzen'), true, 'nach dem Neuladen gleich Setzen');
  await page.click('a.step[data-view="schreiben"]');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  assert.equal(await page.textContent('#pass-label'), 'Varianten, freiwillig');
  // Ein weiterer Strich kommt dazu, statt die geladenen Kästchen zu ersetzen
  await stroke(page, page.locator('#grid .cell:not(.filled) canvas').first());
  assert.equal(await textOf(page, '#count', '1'), '1');
  await page.waitForFunction((n) => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells).length === n, FIRST_PASS.length + 1);

  // Setzen mit der eigenen Handschrift
  await page.click('#to-compose');
  await page.waitForSelector('#view-setzen:not([hidden])');
  assert.equal(await page.isChecked('input[name="hand"][value="own"]'), true);
  await page.fill('#text', 'Liebe Oma, vielen Dank für das Paket! Grüße, Lena');
  await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
  assert.equal(await page.isHidden('#missing'), true, 'alle Zeichen da');
  assert.ok(await page.locator('.hand-own').evaluate((el) => el.classList.contains('has-sample')), '„Meine“ zeigt die eigene Schrift');

  const pdf = await download(page, '#save-pdf');
  assert.equal(pdf.name, 'Handschrift - Liebe Oma vielen.pdf');
  const text = latin1(pdf.bytes);
  assert.ok(text.startsWith('%PDF-1.4') && text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/Count 1\b/);
  assert.ok((text.match(/ l\b| c\b/g) ?? []).length > 200, 'Striche im PDF');
  await page.waitForSelector('#toast:has-text("PDF gespeichert")');

  const gn = await download(page, '#save-goodnotes');
  assert.equal(gn.name, 'Handschrift - Liebe Oma vielen.goodnotes');
  const entries = readStoredZip(gn.bytes);
  for (const name of ['schema.pb', 'index.events.pb', 'index.notes.pb', 'document.info.pb']) assert.ok(entries.has(name), name);
  const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
  const records = decodeRecords(entries.get(notes)).length;
  assert.ok(records > 40 && records % 2 === 0, `Strich-Datensätze: ${records}`);

  assert.deepEqual(errors, []);
  await context.close();
});

test('iPad: Stift schreibt, danach zählt die aufliegende Hand nicht mehr', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await openApp(page, `${site.url}app/`);
  const cells = page.locator('#grid .cell');
  // Vor dem ersten Stiftstrich schreibt auch der Finger
  await stroke(page, cells.nth(0).locator('canvas'), { pointer: 'touch' });
  assert.equal(await textOf(page, '#count', '1'), '1');
  assert.equal(await page.isHidden('#pen-chip'), true);
  await stroke(page, cells.nth(1).locator('canvas'), { pointer: 'pen' });
  assert.equal(await textOf(page, '#count', '2'), '2');
  assert.equal(await page.isVisible('#pen-chip'), true, '„Stift erkannt“');
  // Jetzt ist ein Finger die Hand auf dem Display: kein Strich
  await stroke(page, cells.nth(2).locator('canvas'), { pointer: 'touch' });
  await settle(page);
  assert.equal(await page.textContent('#count'), '2');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Handy: mit dem Finger schreiben und blättern', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  const perPage = await page.locator('#grid .cell').count();
  assert.ok(perPage >= 4, `${perPage} Kästchen auf dem Handy`);
  await stroke(page, page.locator('#grid .cell canvas').first(), { pointer: 'touch' });
  assert.equal(await textOf(page, '#count', '1'), '1');
  await page.tap('#next');
  assert.match(await textOf(page, '#page-info', /^Seite 2 von \d+$/), /^Seite 2 von \d+$/);
  // Kein Querscrollen auf dem Handy
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  await context.close();
});

// Ein zitternder Bogen wie von einer unruhigen Hand: 9 Hz, 480 ms lang, die Lage aus der echten
// Zeit, damit das Zittern auch auf einer ausgelasteten Maschine 9 Hz bleibt.
async function shakyStroke(page, n) {
  const box = await page.locator('#grid .cell canvas').nth(n).boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const at = (t) => {
    const a = Math.PI * 0.25 + (t / 480) * Math.PI * 1.5;
    const w = 2 * Math.PI * 9 * (t / 1000);
    return [box.x + (0.5 + 0.22 * Math.cos(a) + 0.05 * Math.sin(w)) * box.width, box.y + (0.45 + 0.17 * Math.sin(a) + 0.05 * Math.cos(1.1 * w)) * box.height];
  };
  const send = (type, [x, y], buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const t0 = Date.now();
  await send('mousePressed', at(0), 1);
  for (let t = 0; t < 480; t = Date.now() - t0) {
    await send('mouseMoved', at(t), 1);
    await new Promise((r) => setTimeout(r, 5));
  }
  await send('mouseMoved', at(480), 1);
  await send('mouseReleased', at(480), 0);
  await cdp.detach();
}
// Länge der gespeicherten Striche eines Kästchens (Kästchenhöhen): Zittern macht sie länger
const inkLength = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells[k], key)
  .then((text) => decodeStrokes(text).reduce((sum, s) => sum + s.slice(1).reduce((l, p, i) => l + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0), 0));

test('Ruhige Hand: glättet neue Striche, aus wie bisher, die Wahl bleibt', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  assert.equal(await page.inputValue('#steady'), '0');
  assert.equal(await page.textContent('#steady-out'), 'aus');

  await shakyStroke(page, 0);
  await textOf(page, '#count', '1');
  const raw = await inkLength(page, 0);

  await page.locator('#steady').fill('1');
  await page.waitForSelector('#toast:not([hidden]):has-text("Ruhige Hand glättet ab jetzt jeden neuen Strich")');
  assert.equal(await page.textContent('#steady-out'), '100 %');
  assert.equal(await page.getAttribute('#steady', 'aria-valuetext'), '100 %');
  assert.equal(await page.evaluate(() => localStorage.getItem('handschrift.steady.v1')), '1');
  await shakyStroke(page, 1);
  await textOf(page, '#count', '2');
  const calm = await inkLength(page, 1);
  assert.ok(calm < 0.85 * raw, `geglättet ${calm.toFixed(2)} statt ${raw.toFixed(2)}`);
  assert.equal(await inkLength(page, 0), raw, 'das erste Kästchen bleibt, wie es war');

  // Die Wahl bleibt nach dem Neuladen; aus schreibt wieder wie vorher
  await reloadApp(page);
  await page.click('a.step[data-view="schreiben"]').catch(() => {});
  await page.waitForSelector('#view-schreiben:not([hidden])');
  assert.equal(await page.inputValue('#steady'), '1');
  assert.equal(await page.textContent('#steady-out'), '100 %');
  await page.locator('#steady').fill('0');
  await page.waitForSelector('#toast:not([hidden]):has-text("Ruhige Hand ist aus.")');
  await shakyStroke(page, 2);
  await textOf(page, '#count', '3');
  const again = await inkLength(page, 2);
  assert.ok(again > 0.9 * raw && again < 1.1 * raw, `aus: ${again.toFixed(2)} wie ${raw.toFixed(2)}`);
  assert.deepEqual(errors, []);
  await context.close();
});
