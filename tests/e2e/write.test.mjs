// Browser-Test: Alphabet schreiben (Maus, Stift, Finger), dann mit der eigenen Handschrift setzen
// und als GoodNotes und PDF speichern. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, stroke, download, storedCells, latin1, textOf, settle } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';
import { decodeRecords } from '../../src/goodnotes/proto.js';
import { FIRST_PASS } from '../../src/charset.js';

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
  // In der CI blieb die Seite einmal nach dem Tipp stehen (lokal nie nachgestellt). Bleibt sie
  // wieder stehen, sagt die Meldung, was mit dem Tipp geschah: Berührung, Klick, Umblättern,
  // Fenstergröße, und was an der Stelle des Knopfs liegt.
  await page.evaluate(() => {
    const t0 = performance.now();
    const seen = (window.__tapLog = []);
    const note = (s) => seen.push(`${Math.round(performance.now() - t0)}ms ${s}`);
    for (const type of ['touchstart', 'touchend', 'touchcancel', 'click', 'contextmenu', 'resize']) {
      addEventListener(type, (e) => note(`${type} ${e.target?.id || e.target?.nodeName || 'window'} ${innerWidth}×${innerHeight} y=${scrollY} Knopf gesperrt: ${document.getElementById('next').disabled}`), { capture: true });
    }
    document.getElementById('grid').addEventListener('pagechange', () => note(`pagechange ${document.getElementById('page-info').textContent}`));
  });
  await page.tap('#next');
  const info = await textOf(page, '#page-info', /^Seite 2 von \d+$/);
  const why = /^Seite 2 /.test(info) ? '' : await page.evaluate(() => {
    const next = document.getElementById('next');
    const r = next.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const toast = document.getElementById('toast');
    return [
      `Knopf ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)}, gesperrt: ${next.disabled}, dort liegt: ${top === next || next.contains(top) ? 'der Knopf' : top?.id || top?.className || top?.nodeName}`,
      `Meldung: ${toast.hidden ? '-' : toast.textContent}; offene Fenster: ${[...document.querySelectorAll('dialog[open]')].map((d) => d.id).join(', ') || '-'}`,
      ...window.__tapLog,
    ].join('\n');
  });
  assert.match(info, /^Seite 2 von \d+$/, `${why}\nFehler der Seite: ${JSON.stringify(errors)}`);
  // Kein Querscrollen auf dem Handy
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  await context.close();
});
