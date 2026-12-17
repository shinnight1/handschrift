// Browser-Test: Text-Link (Chatbots, Agenten), Mitnehmen-Link hin und zurück samt Rückfrage,
// Sichern und Laden als Datei. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, writeCells, download, lastCopied, storedCells, latin1, textOf } from './harness.mjs';
import { fileBase } from '../../src/compose.js';
import { handoffLink } from '../../src/handoff.js';
import { makeHandwriting } from '../../agent/make.mjs';

const site = await openSite();

const ready = (page) => page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);

test('Text-Link öffnet das Setzen mit Text und Einstellungen; Rückgängig holt den alten Text', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/#text=Hallo%20Welt%20&%20Co.&hand=cursive&paper=grid&ink=blue&format=a5`);
  assert.equal(await page.evaluate(() => location.hash), '#setzen', 'Text aus der Adresszeile genommen');
  assert.equal(await page.inputValue('#text'), 'Hallo Welt & Co.', 'vergessenes %26 gehört zum Text');
  assert.equal(await page.isVisible('#view-setzen'), true);
  await ready(page);
  assert.equal(await page.isChecked('input[name="hand"][value="cursive"]'), true);
  assert.equal(await page.isChecked('#paper-grid'), true);
  assert.equal(await page.isChecked('#format-a5'), true);
  assert.equal(await page.isChecked('input[name="ink"][value="blau"]'), true, '„blue“ heißt in der App „blau“');
  assert.equal(await page.isHidden('#missing'), true, 'fertige Handschrift hat alle Zeichen');
  assert.match(await page.textContent('#goodnotes-note'), /A5 ist Beta/);

  const pdf = await download(page, '#save-pdf');
  assert.equal(pdf.name, `${fileBase('Hallo Welt & Co.', 'Handschrift')}.pdf`);
  assert.match(latin1(pdf.bytes), /\/MediaBox \[0 0 419\.53 595\.28\]/, 'A5');
  const gn = await download(page, '#save-goodnotes');
  assert.equal(gn.name, `${fileBase('Hallo Welt & Co.', 'Handschrift')}.goodnotes`);
  assert.equal(latin1(gn.bytes.subarray(0, 2)), 'PK');

  // Eigener Text, dann ein zweiter Link in derselben Seite (hashchange): Rückgängig holt ihn zurück
  await page.fill('#text', 'Mein eigener Text');
  await page.goto(`${site.url}app/#text=Zweiter%20Text&hand=print`);
  await toast(page, 'Text aus dem Link übernommen');
  assert.equal(await page.inputValue('#text'), 'Zweiter Text');
  assert.equal(await page.isChecked('input[name="hand"][value="print"]'), true);
  await page.click('#toast button:has-text("Rückgängig")');
  assert.equal(await page.inputValue('#text'), 'Mein eigener Text');

  // Als Abfrage (?text=) und über die Startseite kommt der Text genauso an
  await openApp(page, `${site.url}app/?text=Per%20Abfrage`);
  assert.equal(await page.inputValue('#text'), 'Per Abfrage');
  assert.equal(await page.evaluate(() => location.search + location.hash), '#setzen');
  await page.goto(`${site.url}#text=Von%20der%20Startseite`);
  await page.waitForURL(/\/app\/#setzen$/);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.equal(await page.inputValue('#text'), 'Von der Startseite');

  assert.deepEqual(errors, []);
  await context.close();
});

test('Text-Link mit Mischung: die App setzt wie die Datei des Agenten; ältere Links gehen weiter', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  const text = 'Liebe Oma, vielen Dank!';
  const agent = await makeHandwriting({ text, hand: 'print', seed: 42, output: 'pdf' });
  await openApp(page, agent.link.replace('https://siebwrite.de/', site.url));
  await ready(page);
  const seed = () => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1')).seed);
  assert.equal(await seed(), 42);
  const pdf = await download(page, '#save-pdf');
  assert.ok(Buffer.from(pdf.bytes).equals(Buffer.from(agent.files[0].bytes)), 'dieselbe PDF wie vom Agenten');
  // Ohne seed (ältere Links) bleibt die Mischung, Unsinn wird gemeldet
  await page.goto(`${site.url}app/#text=Ohne%20Mischung&hand=print`);
  await page.waitForFunction(() => document.getElementById('text').value === 'Ohne Mischung');
  assert.equal(await seed(), 42);
  await page.goto(`${site.url}app/#text=Kaputt&seed=abc`);
  await toast(page, 'Unbekannt im Link: Mischung „abc“');
  assert.equal(await seed(), 42);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Mitnehmen-Link: hin, zurück und Rückfrage bei anderer Handschrift', { skip: site.skip }, async () => {
  // Gerät A (Rechner): fünf Kästchen, Text, kariertes Papier
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, 5);
  await a.page.click('a.step[data-view="setzen"]');
  await a.page.fill('#text', 'Hin und zurück');
  await a.page.click('label:has(#paper-grid)');
  await a.page.click('#share-profile');
  const there = await lastCopied(a.page);
  await toast(a.page, 'Link kopiert');
  assert.ok(there.startsWith(`${site.url}app/#gn`), there);

  // Gerät B (Handy, leer): bekommt alles
  const b = await site.newPage('phone');
  await openApp(b.page, there);
  await b.page.waitForSelector('#goodnotes-result:not([hidden])');
  assert.equal(await b.page.textContent('#goodnotes-result'), 'Handschrift übernommen (5 Kästchen). Sie ersetzt die bisherige auf diesem Gerät.');
  assert.equal(await b.page.evaluate(() => location.hash), '#setzen', 'langer Link aus der Adresszeile genommen');
  assert.equal(await b.page.inputValue('#text'), 'Hin und zurück');
  assert.equal(await b.page.isChecked('#paper-grid'), true);
  assert.deepEqual((await storedCells(b.page)).sort(), ['0', '1', '2', '3', '4']);

  // Zurück: B schickt neuen Text, A hat dieselbe Handschrift und wird nicht gefragt
  await b.page.fill('#text', 'Zurück an A');
  await b.page.evaluate(() => { window.__copied.length = 0; });
  await b.page.click('#share-profile');
  const back = await lastCopied(b.page);
  await a.page.goto(back); // dieselbe Seite: kommt über hashchange an
  await a.page.waitForFunction(() => document.getElementById('text').value === 'Zurück an A');
  assert.equal(await a.page.getAttribute('#goodnotes-result', 'data-state'), 'ok');
  assert.equal((await storedCells(a.page)).length, 5);

  // Gerät C (iPad) mit eigener, anderer Handschrift: erst fragen
  const c = await site.newPage('ipad');
  await openApp(c.page, `${site.url}app/`);
  await writeCells(c.page, 3, { pointer: 'touch', shape: 1 });
  await c.page.goto(back);
  await c.page.waitForSelector('#goodnotes-result[data-state="ask"]');
  assert.match(await c.page.textContent('#goodnotes-result'), /mit 5 Kästchen\. Auf diesem Gerät gibt es schon eine mit 3\./);
  // Ein Hauptknopf (Gold) je Ansicht: solange die Frage offen ist, ihre Antwort
  const gold = (page) => page.$$eval('#view-setzen .btn-primary', (bs) => bs.filter((b) => b.getClientRects().length).map((b) => b.textContent.trim()));
  assert.deepEqual(await gold(c.page), ['Die aus dem Link']);
  await c.page.click('#goodnotes-result button:has-text("Meine behalten")');
  assert.deepEqual(await gold(c.page), ['Als GoodNotes importieren']);
  const kept = 'Deine Handschrift bleibt. Text und Einstellungen kommen aus dem Link.';
  assert.equal(await textOf(c.page, '#goodnotes-result', kept), kept);
  assert.equal((await storedCells(c.page)).length, 3);
  assert.equal(await c.page.inputValue('#text'), 'Zurück an A');
  // Noch einmal, jetzt die aus dem Link
  await c.page.goto(`${site.url}app/#schreiben`);
  await c.page.goto(back);
  await c.page.click('#goodnotes-result button:has-text("Die aus dem Link")');
  await c.page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
  assert.equal((await storedCells(c.page)).length, 5);

  for (const d of [a, b, c]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

test('Sichern und Laden als Datei; eine falsche Datei gibt eine verständliche Meldung', { skip: site.skip }, async () => {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, 4);
  const file = await download(a.page, '#export-profile');
  assert.equal(file.name, 'Handschrift-Profil.json');
  const json = JSON.parse(new TextDecoder().decode(file.bytes));
  assert.equal(json.app, 'handschrift');
  assert.equal(Object.keys(json.cells).length, 4);

  const b = await site.newPage('desktop');
  await openApp(b.page, `${site.url}app/`);
  await b.page.setInputFiles('#import-profile', { name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('kein JSON') });
  await toast(b.page, 'Das ist keine Handschrift-Profildatei.');
  assert.equal((await storedCells(b.page)).length, 0);
  await b.page.setInputFiles('#import-profile', { name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.bytes) });
  await toast(b.page, '4 Kästchen geladen');
  assert.equal((await storedCells(b.page)).length, 4);
  assert.equal(await b.page.textContent('#count'), '4');

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

test('Unbekannte Adresse: 404 in beiden Sprachen; abgeschnittene Links mit #text= und #gn kommen in der App an', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  // Ohne # bleibt die 404 stehen, mit Status 404 wie bei GitHub Pages
  const res = await page.goto(`${site.url}ap`);
  assert.equal(res.status(), 404);
  assert.equal(await page.textContent('h1'), 'Diese Seite gibt es nicht');
  assert.equal(await page.textContent('#en-title'), 'This page doesn\'t exist');
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex');

  // Ein Text-Link, dem vom Pfad etwas fehlt (jede Adresse ein eigenes Dokument, sonst lädt nichts neu)
  await page.goto(`${site.url}ap-text#text=Vom%20Rand&hand=print`);
  await page.waitForURL(/\/app\/#setzen$/);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.equal(await page.inputValue('#text'), 'Vom Rand');
  assert.equal(await page.isChecked('input[name="hand"][value="print"]'), true);

  // Unter /en/ in die englische App
  await page.goto(`${site.url}en/ap-text#text=From%20the%20edge`);
  await page.waitForURL(/\/en\/app\/#compose$/);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.equal(await page.inputValue('#text'), 'From the edge');

  // Mitnehmen-Link mit falschem Pfad
  const link = await handoffLink({ cells: {}, text: 'Mitgenommen', settings: {} }, `${site.url}app-alt/`);
  await page.goto(link);
  await page.waitForURL(/\/app\/#setzen$/);
  await page.waitForFunction(() => document.getElementById('text').value === 'Mitgenommen');

  // Andere Anker bleiben auf der 404
  await page.goto(`${site.url}ap-anker#fragen`);
  await page.waitForTimeout(300);
  assert.match(page.url(), /\/ap-anker#fragen$/);

  const expected = ['ap', 'ap-text', 'en/ap-text', 'app-alt/', 'ap-anker'].map((p) => `404 ${site.url}${p}`);
  assert.deepEqual(errors.filter((e) => !expected.includes(e)), []);
  await context.close();
});
