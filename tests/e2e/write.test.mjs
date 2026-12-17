// Browser-Test: Alphabet schreiben (Maus, Stift, Finger), dann mit der eigenen Handschrift setzen
// und als GoodNotes und PDF speichern. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, stroke, download, storedCells, latin1, textOf, settle } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';
import { decodeRecords } from '../../src/goodnotes/proto.js';
import { FIRST_PASS, BASE_CELLS } from '../../src/charset.js';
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
  // Letzte Seite der Basis: Hauptaktion ist jetzt Setzen, nicht der Pfeil zu den Varianten
  assert.equal(await page.textContent('#to-compose'), 'Fertig, jetzt Text setzen');
  assert.match(await page.textContent('#page-info'), /^Seite (\d+) von \1\. Danach ist alles freiwillig\.$/);
  assert.equal(await page.locator('#next.nudge').count(), 0, 'kein Stups zu den Varianten');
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
  const info = await textOf(page, '#page-info', /^Seite 2 von \d+\./);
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
  assert.match(info, /^Seite 2 von \d+\. Danach ist alles freiwillig\.$/, `${why}\nFehler der Seite: ${JSON.stringify(errors)}`);
  // Kein Querscrollen auf dem Handy
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  await context.close();
});

// Basis fertig, ohne 87 Kästchen von Hand zu schreiben: direkt in den Speicher, dann neu laden.
// skip: diese Kästchen bleiben leer.
async function storeBasis(page, skip = []) {
  await page.evaluate(([n, skip]) => {
    const cells = {};
    for (let i = 0; i < n; i++) if (!skip.includes(i)) cells[i] = '0.1,-0.4 0.2,-0.1 0.35,-0.3';
    localStorage.setItem('handschrift.profile.v1', JSON.stringify({ cells, custom: {} }));
  }, [FIRST_PASS.length, skip]);
  await reloadApp(page);
}

// Mac, iPad und iPhone: navigator.platform wie dort, ohne userAgentData (Safari kennt es nicht)
const asApple = (context) => context.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });
  Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
});

test('Fortschritt: Die Seiten zählen erst nur die Basis, die Varianten für sich, am Ende „Fertig, jetzt Text setzen“', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  const perPage = await page.locator('#grid .cell').count();
  const basisPages = Math.ceil(FIRST_PASS.length / perPage);
  assert.equal(await page.textContent('#page-info'), `Seite 1 von ${basisPages}. Danach ist alles freiwillig.`);
  assert.equal(await page.textContent('#to-compose'), 'Weiter zum Setzen');
  assert.equal(await page.locator('#bar-tick').count(), 0, 'kein Strich mehr im Balken');
  // Die letzte Seite der Basis endet mit dem letzten Pflichtzeichen, auch wenn sie nicht voll ist
  for (let i = 1; i < basisPages; i++) await page.click('#next');
  assert.equal(await page.textContent('#page-info'), `Seite ${basisPages} von ${basisPages}. Danach ist alles freiwillig.`);
  const nums = await page.$$eval('#grid .cell-num', (els) => els.map((el) => Number(el.textContent)));
  assert.deepEqual([nums.length, nums.at(-1)], [FIRST_PASS.length - (basisPages - 1) * perPage, FIRST_PASS.length]);
  // Danach die Varianten als eigene Phase, mit eigenem Zähler
  await page.click('#next');
  assert.equal(await page.textContent('#page-group'), '2. Variante');
  assert.equal(await page.textContent('#grid .cell-num >> nth=0'), String(FIRST_PASS.length + 1));
  const variantPages = Math.ceil((BASE_CELLS - FIRST_PASS.length) / perPage);
  assert.equal(await page.textContent('#page-info'), `Seite 1 von ${variantPages}. Alles hier ist freiwillig.`);
  // Eine Variante zählt nicht zur Basis, weder in der Zahl noch im Balken
  await stroke(page, page.locator('#grid .cell canvas').first());
  await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.v1') ?? '{"cells":{}}').cells).length === 1);
  assert.equal(await page.textContent('.progress-row'), `Basis: 0 von ${FIRST_PASS.length}`);
  assert.equal(await page.getAttribute('#bar-fill', 'style'), 'width: 0%;');

  // Basis fertig: Die Zahl und der Balken zählen jetzt die Varianten, Setzen ist die Hauptaktion
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('handschrift.profile.v1'));
    for (let i = 0; i < 87; i++) data.cells[i] = '0.1,-0.4 0.2,-0.1 0.35,-0.3';
    localStorage.setItem('handschrift.profile.v1', JSON.stringify(data));
  });
  await reloadApp(page);
  await page.click('a.step[data-view="schreiben"]');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  const variants = BASE_CELLS - FIRST_PASS.length;
  assert.equal(await page.textContent('.progress-row'), `Varianten, freiwillig: 1 von ${variants}`);
  const fill = await page.$eval('#bar-fill', (el) => parseFloat(el.style.width));
  assert.ok(Math.abs(fill - 100 / variants) < 0.01, `Balken ${fill} %`);
  assert.equal(await page.textContent('#to-compose'), 'Fertig, jetzt Text setzen');
  assert.ok(await page.locator('#to-compose').evaluate((el) => el.classList.contains('btn-primary')));
  // Eine Hauptaktion je Ansicht (G31): Auch auf einer vollen Seite der Basis stupst der Pfeil
  // nicht golden weiter, wenn „Fertig, jetzt Text setzen“ schon gold ist
  while (!(await page.isDisabled('#prev'))) await page.click('#prev');
  assert.equal(await page.textContent('#page-info'), `Seite 1 von ${basisPages}. Danach ist alles freiwillig.`);
  await page.waitForFunction(() => !document.querySelector('#grid .cell:not(.filled)')); // die Seite ist voll
  assert.equal(await page.locator('#next.nudge').count(), 0, 'kein zweites Gold');
  await page.click('#to-compose');
  await page.waitForSelector('#view-setzen:not([hidden])');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Ein Zeichen groß: nach dem letzten Zeichen der Basis geht es nicht von selbst in die Varianten', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  await storeBasis(page, [FIRST_PASS.length - 1]);
  await page.click('#big-mode');
  assert.equal(await page.textContent('.cell-char'), FIRST_PASS.at(-1));
  assert.equal(await page.textContent('#page-info'), `Kästchen ${FIRST_PASS.length} von ${FIRST_PASS.length}. Danach ist alles freiwillig.`);
  await stroke(page, page.locator('#grid .cell canvas'));
  assert.equal(await textOf(page, '#pass-label', 'Varianten, freiwillig'), 'Varianten, freiwillig');
  await page.waitForTimeout(2500); // länger als die Pause bis zum nächsten Zeichen
  assert.equal(await page.textContent('.cell-char'), FIRST_PASS.at(-1), 'bleibt beim letzten Zeichen der Basis');
  assert.equal(await page.textContent('#to-compose'), 'Fertig, jetzt Text setzen');
  // Wer will, blättert selbst weiter
  const dialog = page.locator('#ask-dialog[open] #ask-actions button:has-text("Später")');
  if (await dialog.count()) await dialog.click();
  await page.click('#next');
  assert.equal(await page.textContent('#page-info'), `Kästchen 1 von ${BASE_CELLS - FIRST_PASS.length}. Alles hier ist freiwillig.`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Rückgängig: ⌘ auf Apple-Geräten, Strg sonst, auf Touch ein Satz zum Pfeil', { skip: site.skip }, async () => {
  // Rechner mit Linux oder Windows
  let { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  assert.equal(await page.textContent('#mod-key'), 'Strg');
  assert.equal(await page.getAttribute('#undo', 'title'), 'Rückgängig (Strg+Z)');
  assert.equal(await page.isVisible('.tips .keys'), true);
  assert.equal(await page.isVisible('.tips .keys-touch'), false);
  assert.deepEqual(errors, []);
  await context.close();

  // Mac, deutsch und englisch; ⌘Z macht rückgängig
  for (const [lang, title] of [['de', 'Rückgängig (⌘Z)'], ['en', 'Undo (⌘Z)']]) {
    ({ page, errors, context } = await site.newPage('desktop', lang === 'en' ? { locale: 'en-US' } : {}));
    await asApple(context);
    await openApp(page, `${site.url}${lang === 'en' ? 'en/' : ''}app/`);
    assert.equal(await page.textContent('#mod-key'), '⌘');
    assert.equal(await page.getAttribute('#undo', 'title'), title);
    await stroke(page, page.locator('#grid .cell canvas').first());
    assert.equal(await textOf(page, '#count', '1'), '1');
    await page.keyboard.press('Meta+z');
    assert.equal(await textOf(page, '#count', '0'), '0');
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Handy (iPhone): keine Tastenkürzel, dafür der Satz zum Pfeil; die Seiten zählen die Basis
  for (const [lang, sentence, info] of [
    ['de', 'Der Pfeil nimmt den letzten Strich zurück.', (n) => `Seite 1 von ${n}. Danach ist alles freiwillig.`],
    ['en', 'The arrow undoes your last stroke.', (n) => `Page 1 of ${n}. After that, everything is optional.`],
  ]) {
    ({ page, errors, context } = await site.newPage('phone', lang === 'en' ? { locale: 'en-US' } : {}));
    await asApple(context);
    await openApp(page, `${site.url}${lang === 'en' ? 'en/' : ''}app/`);
    assert.equal(await page.isVisible('.tips .keys'), false);
    assert.equal(await page.isVisible('.tips .keys-touch'), true);
    // Der Satz zeigt den Pfeil selbst (Bild), vorgelesen wird er ohne
    assert.equal((await page.textContent('.tips .keys-touch')).replace(/\s+/g, ' '), sentence);
    assert.equal(await page.locator('.tips .keys-touch svg use').getAttribute('href'), '#i-undo');
    const required = lang === 'en' ? FIRST_PASS.filter((c) => !'äöüßÄÖÜ'.includes(c)).length : FIRST_PASS.length;
    const perPage = await page.locator('#grid .cell').count();
    assert.equal(await page.textContent('#page-info'), info(Math.ceil(required / perPage)));
    // Rückgängig steht neben dem Seitenzähler, nicht in einer eigenen Zeile
    const [pager, undo] = await Promise.all([page.locator('.toolbar .pager').boundingBox(), page.locator('#undo').boundingBox()]);
    assert.ok(undo.y < pager.y + pager.height && undo.y + undo.height > pager.y, 'Rückgängig in der Zeile des Seitenzählers');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'kein Querscrollen');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('Ruhige Hand mit der Maus gestellt: Strg+Z und die Pfeile gehen danach weiter an die Kästchen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  // Ein Klick in die Spur bei einem Viertel stellt 25 % ein, der Fokus steht dann auf dem Regler
  const track = await page.locator('#steady').boundingBox();
  await page.mouse.click(track.x + track.width * 0.25, track.y + track.height / 2);
  assert.equal(await page.inputValue('#steady'), '0.25');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'steady');
  // Ein Strich in ein Kästchen löst den Fokus wie ein Klick irgendwo sonst
  await stroke(page, page.locator('#grid .cell canvas').first());
  assert.equal(await textOf(page, '#count', '1'), '1');
  assert.notEqual(await page.evaluate(() => document.activeElement.id), 'steady');
  await page.keyboard.press('Control+z');
  assert.equal(await textOf(page, '#count', '0'), '0', 'Strg+Z nimmt den Strich zurück');
  await page.keyboard.press('ArrowRight');
  assert.match(await textOf(page, '#page-info', /^Seite 2 /), /^Seite 2 von /, '→ blättert');
  assert.equal(await page.inputValue('#steady'), '0.25', 'der Regler bleibt');
  await page.keyboard.press('ArrowLeft');
  assert.match(await textOf(page, '#page-info', /^Seite 1 /), /^Seite 1 von /);
  // Mit der Tastatur gewählt: Die Pfeile stellen den Regler, Strg+Z bleibt das Rückgängig der Kästchen
  await stroke(page, page.locator('#grid .cell canvas').first());
  assert.equal(await textOf(page, '#count', '1'), '1');
  await page.focus('#steady');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.inputValue('#steady'), '0.5');
  assert.match(await page.textContent('#page-info'), /^Seite 1 von /, 'nicht geblättert');
  await page.keyboard.press('Control+z');
  assert.equal(await textOf(page, '#count', '0'), '0');
  assert.deepEqual(errors, []);
  await context.close();
});

// Pixel einer Spalte im Bild eines Elements: höchster Kontrast gegen das oberste Pixel (den Grund)
async function columnContrast(page, selector, at) {
  const png = await page.locator(selector).screenshot();
  return page.evaluate(async ([b64, at]) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const x = Math.round(img.width * at);
    const col = ctx.getImageData(x, 0, 1, img.height).data;
    const lum = (i) => [0, 1, 2].map((k) => col[i + k] / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, k) => sum + v * [0.2126, 0.7152, 0.0722][k], 0);
    const ground = lum(0);
    let best = 1;
    for (let i = 0; i < col.length; i += 4) {
      const l = lum(i);
      best = Math.max(best, (Math.max(l, ground) + 0.05) / (Math.min(l, ground) + 0.05));
    }
    return best;
  }, [png.toString('base64'), at]);
}

test('Regler: Die leere Spur hebt sich mit mindestens 3:1 ab, auf der Nacht und im Panel', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/`);
  // „Ruhige Hand“ steht auf aus: rechts vom Griff ist die Spur ganz leer
  const steady = await columnContrast(page, '#steady', 0.8);
  assert.ok(steady >= 3, `Ruhige Hand ${steady.toFixed(2)}:1`);
  // Im Panel von „Setzen“ (Größe steht bei 30 %, rechts ist die Spur leer); das gibt es erst mit Handschrift
  await page.evaluate(() => localStorage.setItem('handschrift.backup.v1', JSON.stringify({ at: Date.now(), reminded: Date.now() })));
  await storeBasis(page);
  await page.click('a.step[data-view="setzen"]');
  await page.waitForSelector('#view-setzen:not([hidden])');
  await page.locator('#size').scrollIntoViewIfNeeded();
  const size = await columnContrast(page, '#size', 0.9);
  assert.ok(size >= 3, `Größe ${size.toFixed(2)}:1`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Ruhige Hand: unsichtbar, bis die Kästchen stehen (sonst rutschte sie beim Start nach unten)', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await openApp(page, `${site.url}app/`);
  assert.equal(await page.isVisible('#steady'), true);
  // Vor dem Start der App (ohne data-ready) stünde sie direkt unter der Leiste
  const before = await page.evaluate(() => {
    document.documentElement.removeAttribute('data-ready');
    return ['.steady', '.foot'].map((s) => getComputedStyle(document.querySelector(s)).visibility);
  });
  assert.deepEqual(before, ['hidden', 'hidden']);
  assert.deepEqual(errors, []);
  await context.close();
});

// Der erste Stiftstrich zeigt „Stift erkannt“. Weder dabei noch sonst darf die Werkzeugleiste
// umbrechen oder wachsen: Sonst springen die Kästchen unter dem Stift nach unten.
for (const [name, device, options] of [
  ['iPad hochkant', 'ipad', {}],
  ['iPad quer', 'ipad', { viewport: { width: 1180, height: 820 } }],
  ['iPad Pro quer', 'ipad', { viewport: { width: 1366, height: 1024 } }],
  ['Handy', 'phone', {}],
]) {
  test(`${name}: Der erste Stiftstrich verschiebt nichts, „Ruhige Hand“ steht unter den Kästchen`, { skip: site.skip }, async () => {
    for (const lang of ['de', 'en']) {
      for (const basisDone of [false, true]) {
        const { page, errors, context } = await site.newPage(device, { ...options, ...(lang === 'en' ? { locale: 'en-US' } : {}) });
        await openApp(page, `${site.url}${lang === 'en' ? 'en/' : ''}app/`);
        if (basisDone) {
          await storeBasis(page);
          await page.click('a.step[data-view="schreiben"]').catch(() => {});
          await page.waitForSelector('#view-schreiben:not([hidden])');
        }
        const where = () => page.evaluate(() => {
          const top = (el) => Math.round(el.getBoundingClientRect().top);
          const cells = [...document.querySelectorAll('#grid .cell')];
          return {
            grid: top(document.querySelector('#grid .cell canvas')),
            toolbar: Math.round(document.querySelector('.toolbar').getBoundingClientRect().height),
            composeRow: top(document.getElementById('to-compose')) - top(document.getElementById('big-mode')),
            steadyBelow: top(document.querySelector('.steady')) - Math.round(cells.at(-1).getBoundingClientRect().bottom),
          };
        });
        const before = await where();
        await stroke(page, page.locator('#grid .cell canvas').nth(1), { pointer: 'pen' });
        await page.waitForSelector('#pen-chip:not([hidden])');
        await page.waitForTimeout(100);
        const after = await where();
        const label = `${lang}, ${basisDone ? 'Basis fertig' : 'leer'}`;
        assert.deepEqual(after, before, `${label}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
        assert.equal(after.composeRow, 0, `${label}: „${await page.textContent('#to-compose')}“ in der Zeile von „Ein Zeichen groß“`);
        assert.ok(after.steadyBelow > 0, `${label}: Ruhige Hand unter den Kästchen`);
        // Tab-Folge wie im Bild: nach der Werkzeugleiste kommt nicht gleich der Regler unter den Kästchen
        const order = await page.$$eval('#view-schreiben :is(button, a, input):not([disabled])', (els) => els.map((el) => el.id).filter(Boolean));
        assert.ok(order.indexOf('to-compose') < order.indexOf('steady'), order.join(' '));
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  });
}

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

// Blättern (R38): Die Kästchen nehmen die Leinwände der vorigen Seite, statt bei jedem Blättern
// ein Dutzend neue anzulegen (iOS hat eine feste Grenze für Canvas-Speicher). Was übrig bleibt,
// hat 0 × 0 Pixel. Ein Strich landet trotzdem im richtigen Kästchen.
test('Blättern: Leinwände werden wiederverwendet, Striche bleiben im richtigen Kästchen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await context.addInitScript(() => {
    window.__canvases = [];
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (...a) {
      if (this.closest?.('#grid') || this.classList.contains('cell-canvas')) if (!window.__canvases.includes(this)) window.__canvases.push(this);
      return own.apply(this, a);
    };
  });
  await openApp(page, `${site.url}app/`);
  await settle(page);
  const count = () => page.evaluate(() => ({
    made: window.__canvases.length,
    shown: document.querySelectorAll('#grid canvas').length,
    big: window.__canvases.filter((c) => !c.isConnected && c.width * c.height > 0).length,
  }));
  const start = await count();
  assert.ok(start.shown >= 6, `${start.shown} Kästchen`);
  for (let i = 0; i < 5; i++) { await page.tap('#next'); await settle(page); }
  for (let i = 0; i < 5; i++) { await page.tap('#prev'); await settle(page); }
  for (let i = 0; i < 2; i++) { await page.tap('#next'); await settle(page); }
  const after = await count();
  assert.ok(after.made <= Math.max(start.made, after.shown), `nach zwölfmal Blättern ${after.made} Leinwände (am Anfang ${start.made})`);
  assert.equal(after.big, 0, 'unbenutzte Leinwände geben ihren Speicher frei');

  // Auf Seite 3 ins dritte Kästchen schreiben, weg- und zurückblättern: Es ist dasselbe Kästchen
  const third = page.locator('#grid .cell').nth(2);
  const num = await third.locator('.cell-num').textContent();
  await stroke(page, third.locator('canvas'), { pointer: 'touch' });
  await page.waitForFunction((n) => [...document.querySelectorAll('#grid .cell.filled .cell-num')].map((el) => el.textContent).join() === n, num);
  assert.deepEqual(await storedCells(page), [String(Number(num) - 1)]);
  await page.tap('#prev');
  await settle(page);
  assert.equal(await page.locator('#grid .cell.filled').count(), 0, 'auf der Seite davor ist nichts geschrieben');
  await page.tap('#next');
  await settle(page);
  assert.deepEqual(await page.$$eval('#grid .cell.filled .cell-num', (els) => els.map((el) => el.textContent)), [num]);
  assert.deepEqual(errors, []);
  await context.close();
});
