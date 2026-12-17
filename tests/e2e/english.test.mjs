// Browser-Test: die englische App (/en/app/). Dieselben Module, Texte über tr() aus src/i18n.js.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, writeCells, download, lastCopied } from './harness.mjs';
import { FIRST_PASS } from '../../src/charset.js';

const site = await openSite();

// Deutsche Wörter, die auf der englischen Seite nirgends stehen dürfen
const GERMAN = /\b(Schreiben|Setzen|Seite|Kästchen|Handschrift|Fehlt|Speichern|Mitnehmen|Sichern|Laden|Rückgängig|Arbeitsblatt|Zeichen)\b/;
const visibleText = (page) => page.evaluate(() => document.body.innerText);

test('Englisch: Schreiben ohne Pflicht-Umlaute, Setzen, Meldungen und Dateinamen auf Englisch', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop', { locale: 'en-US' });
  await openApp(page, `${site.url}en/app/`);
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  assert.equal(await page.textContent('h1'), 'Write your alphabet');
  const required = FIRST_PASS.filter((c) => !'äöüßÄÖÜ'.includes(c)).length;
  assert.equal(await page.textContent('#total'), String(required), 'Umlaute sind freiwillig');
  assert.equal(await page.textContent('#phase-hint'), 'Every character once.');
  assert.equal(await page.textContent('.progress-row'), `Main set: 0 of ${required}`);
  assert.match(await page.textContent('#page-info'), /^Page 1 of \d+\. After that, everything is optional\.$/);
  assert.equal(await page.getAttribute('#grid .cell canvas >> nth=0', 'aria-label'), 'Box for a');
  assert.doesNotMatch(await visibleText(page), GERMAN);

  // Nach z kommt gleich A: kein ä-Kästchen
  const chars = await page.$$eval('#grid .cell-char', (els) => els.map((el) => el.textContent));
  assert.ok(!chars.some((c) => 'äöüß'.includes(c)), chars.join(''));

  await writeCells(page, 3);
  assert.equal(await page.textContent('#phase-hint'), 'Every character once.');
  assert.equal(await page.textContent('.progress-row'), `Main set: 3 of ${required}`);
  await page.click('#share-profile');
  assert.ok((await lastCopied(page)).startsWith(`${site.url}en/app/#gn`), 'Mitnehmen-Link auf die englische App');
  await page.waitForSelector('#toast:has-text("Link copied. Open it on your other device.")');

  // Text-Link auf Englisch: #compose statt #setzen, fertige Handschrift mit englischem Namen
  await page.goto(`${site.url}en/app/#text=Dear%20Grandma&hand=print`);
  await page.waitForFunction(() => location.hash === '#compose' && !document.getElementById('save-pdf').disabled);
  assert.equal(await page.inputValue('#text'), 'Dear Grandma');
  assert.equal(await page.isVisible('#view-setzen'), true);
  assert.equal(await page.textContent('label:has(input[name="hand"][value="print"]) .hand-name'), 'Print');
  assert.equal(await page.textContent('label:has(input[name="hand"][value="own"]) .hand-name'), 'Mine');
  const pdf = await download(page, '#save-pdf');
  assert.equal(pdf.name, 'Handwriting - Dear Grandma.pdf');
  // Titel im PDF (R41), als UTF-16BE
  const title = [...'Handwriting - Dear Grandma'].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()).join('');
  assert.ok(new TextDecoder('latin1').decode(pdf.bytes).includes(`/Title <FEFF${title}>`), 'Titel');
  await page.waitForSelector('#toast:has-text("PDF saved")');

  // Eigene Handschrift mit drei Zeichen: was fehlt, steht auf Englisch da
  await page.click('label:has(input[name="hand"][value="own"])');
  await page.waitForSelector('#missing:not([hidden])');
  assert.match(await page.textContent('#missing-chars'), /^Missing: /);
  assert.doesNotMatch(await visibleText(page), GERMAN);

  // Sprachwechsel oben: zur deutschen App und zurück
  await page.click('a.lang');
  await page.waitForSelector('html[lang="de"][data-ready]', { state: 'attached' });
  assert.equal(new URL(page.url()).pathname, '/app/');
  await page.click('a.lang');
  await page.waitForSelector('html[lang="en"][data-ready]', { state: 'attached' });

  assert.deepEqual(errors, []);
  await context.close();
});

test('Englisch auf dem Handy: Seite passt in die Breite, Schritte heißen Write und Compose', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone', { locale: 'en-US' });
  await openApp(page, `${site.url}en/app/#compose`);
  // Noch keine Handschrift: Setzen bietet eine fertige an
  await page.waitForSelector('#compose-empty:not([hidden])');
  await page.tap('#empty-preset');
  await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
  assert.deepEqual(await page.$$eval('a.step', (els) => els.map((el) => el.textContent.replace(/\d/, '').trim())), ['Write', 'Compose']);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'kein Querscrollen');
  assert.doesNotMatch(await visibleText(page), GERMAN);
  assert.deepEqual(errors, []);
  await context.close();
});
