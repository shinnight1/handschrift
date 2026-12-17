// Browser-Test: Text-Link (Chatbots, Agenten), Mitnehmen-Link hin und zurück samt Rückfrage,
// Sichern und Laden als Datei. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, download, lastCopied, storedCells, latin1, undated, textOf } from './harness.mjs';
import { fileBase } from '../../src/compose.js';
import { handoffLink, MAX_LINK } from '../../src/handoff.js';
import { CELL_CHARS } from '../../src/charset.js';
import { round4 } from '../../src/geometry.js';
import { packProfile } from '../../src/store.js';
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
  assert.equal(await page.inputValue('#format'), 'a5');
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
  // Gleich bis auf die Uhrzeit in /CreationDate: App und Agent schreiben nicht in derselben Sekunde
  assert.match(latin1(pdf.bytes), /\/CreationDate \(D:\d{14}/);
  assert.ok(undated(pdf.bytes) === undated(agent.files[0].bytes), 'dieselbe PDF wie vom Agenten');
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
  assert.deepEqual(await gold(c.page), ['Als neue Handschrift speichern']);
  await c.page.click('#goodnotes-result button:has-text("Meine behalten")');
  assert.deepEqual(await gold(c.page), ['Als GoodNotes importieren']);
  const kept = 'Deine Handschrift bleibt. Text und Einstellungen kommen aus dem Link.';
  assert.equal(await textOf(c.page, '#goodnotes-result', kept), kept);
  assert.equal((await storedCells(c.page)).length, 3);
  assert.equal(await c.page.inputValue('#text'), 'Zurück an A');
  // Noch einmal, jetzt die aus dem Link
  await c.page.goto(`${site.url}app/#schreiben`);
  await c.page.goto(back);
  await c.page.click('#goodnotes-result button:has-text("Meine ersetzen")');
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
  await a.page.click('a.step[data-view="setzen"]');
  await a.page.click('label:has(#paper-grid)');
  const file = await download(a.page, '#export-profile');
  assert.equal(file.name, 'Handschrift-Profil.json');
  const json = JSON.parse(new TextDecoder().decode(file.bytes));
  assert.equal(json.app, 'handschrift');
  assert.equal(Object.keys(json.cells).length, 4);
  // Die Einstellungen der App kommen mit (für das Agenten-Paket)
  const stored = await a.page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.settings.v1')));
  assert.deepEqual(json.settings, stored);
  assert.equal(json.settings.paper, 'grid');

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

// Alle 631 Kästchen mit krummen Strichen wie geschrieben: Der Mitnehmen-Link würde zu lang.
function allCells() {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  return Object.fromEntries(CELL_CHARS.map((_, i) => [i, Array.from({ length: 3 }, () => {
    let x = 0.1 + rnd() * 0.3;
    let y = -0.1 - rnd() * 0.4;
    return Array.from({ length: 40 }, () => [round4((x += (rnd() - 0.3) * 0.03)), round4((y += (rnd() - 0.5) * 0.03))]);
  })]));
}

for (const device of ['desktop', 'phone']) {
  test(`Mitnehmen mit sehr vielen Kästchen (${device}): Datei statt Link, Hinweis auf Google`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    const touch = device !== 'desktop';
    if (touch) {
      // Teilen-Menü als Attrappe (wie share.test.mjs): nimmt nur Dateien
      await page.addInitScript(() => {
        window.__shared = [];
        navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0;
        navigator.share = async (data) => {
          window.__shared.push(await Promise.all(data.files.map(async (f) => ({ name: f.name, text: await f.text(), activated: navigator.userActivation?.isActive ?? true }))));
        };
      });
    }
    await openApp(page, `${site.url}app/`);
    const cells = allCells();
    await page.evaluate(([profile, backup]) => {
      localStorage.setItem('handschrift.profile.v1', profile);
      localStorage.setItem('handschrift.backup.v1', backup); // keine Erinnerung ans Sichern beim Start
    }, [JSON.stringify(packProfile({ cells, custom: {} })), JSON.stringify({ reminded: Date.now() })]);
    await reloadApp(page);
    await page.click('a.step[data-view="setzen"]');
    await page.fill('#text', 'Langer Weg');
    if (touch) await page.tap('#share-profile');
    else await page.click('#share-profile');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), 'Der Link wäre zu lang');
    const texts = await page.$$eval('#ask-text p', (ps) => ps.map((p) => p.textContent));
    const chars = Number(/^Deine Handschrift hat so viele Kästchen, dass der Link ([\d.]+) Zeichen hätte\./.exec(texts[0])[1].replace(/\./g, ''));
    assert.ok(chars > MAX_LINK, texts[0]);
    assert.match(texts[1], touch ? /als Datei, etwa per AirDrop/ : /als Datei und bring sie/);
    assert.equal(texts[2], 'Der Text kommt dabei nicht mit, und das andere Gerät behält seine Einstellungen.');
    assert.match(texts[3], /Ohne Datei geht es mit Google/);
    const buttons = await page.$$eval('#ask-actions button', (bs) => bs.map((b) => b.textContent));
    assert.deepEqual(buttons, [touch ? 'Als Datei teilen' : 'Als Datei sichern', 'Mit Google anmelden', 'Abbrechen']);
    assert.deepEqual(await page.evaluate(() => window.__copied), [], 'kein Link in der Zwischenablage');

    let file;
    if (touch) {
      await page.tap('#ask-actions button >> nth=0');
      await page.waitForFunction(() => window.__shared.length > 0);
      const [shared] = await page.evaluate(() => window.__shared[0]);
      assert.equal(shared.name, 'Handschrift-Profil.json');
      assert.equal(shared.activated, true, 'Teilen-Menü direkt nach dem Tipp');
      file = JSON.parse(shared.text);
    } else {
      const saved = await download(page, '#ask-actions button >> nth=0');
      assert.equal(saved.name, 'Handschrift-Profil.json');
      file = JSON.parse(new TextDecoder().decode(saved.bytes));
    }
    assert.equal(Object.keys(file.cells).length, CELL_CHARS.length);
    // Die Meldung nimmt das Wort des Knopfs: Teilen → Geteilt, Sichern → Gesichert
    await toast(page, touch ? 'Geteilt' : 'Gesichert');

    // „Mit Google anmelden“ öffnet das Fenster zum Verbinden; Google lädt erst danach
    if (touch) await page.tap('#share-profile');
    else await page.click('#share-profile');
    await page.waitForSelector('#ask-dialog[open]');
    await page.click('#ask-actions button:has-text("Mit Google anmelden")');
    await page.waitForSelector('#cloud-dialog[open]');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Text aus Wörtern, der sich ähnlich schlecht packen lässt wie echter
function wordsText(length) {
  let seed = 5;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const words = 'Haus Baum Schule lernen schreiben Heft Mathe Aufgabe Lösung über Größe Brief Oma Wetter heute morgen Zeile Seite Stift Papier'.split(' ');
  let text = '';
  while (text.length < length) text += words[Math.floor(rnd() * words.length)] + (rnd() < 0.1 ? '.\n' : ' ');
  return text.slice(0, length);
}

test('Mitnehmen mit langem Text: Link mit den ersten 20 000 Zeichen; liegt es nur am Text, sagt das Fenster es', { skip: site.skip }, async () => {
  const a = await site.newPage('desktop');
  const cells = allCells();
  const setProfile = async (count) => {
    await a.page.evaluate(([profile, backup]) => {
      localStorage.setItem('handschrift.profile.v1', profile);
      localStorage.setItem('handschrift.backup.v1', backup);
    }, [JSON.stringify(packProfile({ cells: Object.fromEntries(Object.entries(cells).slice(0, count)), custom: {} })), JSON.stringify({ reminded: Date.now() })]);
    await reloadApp(a.page);
    await a.page.click('a.step[data-view="setzen"]');
  };
  await openApp(a.page, `${site.url}app/`);

  // Wenige Kästchen, 60 000 Zeichen: Der Link geht, das andere Gerät liest die ersten 20 000
  await setProfile(4);
  const long = wordsText(60000);
  await a.page.fill('#text', long);
  await a.page.click('#share-profile');
  const link = await lastCopied(a.page);
  assert.ok(link.length < MAX_LINK / 2, `${link.length} Zeichen`);
  assert.equal(await a.page.isVisible('#ask-dialog'), false);
  const b = await site.newPage('desktop');
  await openApp(b.page, link);
  await b.page.waitForSelector('#goodnotes-result[data-state="ok"]');
  assert.match(await b.page.textContent('#goodnotes-result'), /Der Text im Link war zu lang und endet nach 20\.000 Zeichen\./);
  assert.equal(await b.page.inputValue('#text'), long.slice(0, 20000));

  // 210 Kästchen: mit kurzem Text ein Link, mit 20 000 Zeichen zu lang, und das liegt am Text
  await setProfile(210);
  await a.page.fill('#text', wordsText(1000));
  await a.page.evaluate(() => { window.__copied.length = 0; });
  await a.page.click('#share-profile');
  assert.ok((await lastCopied(a.page)).length <= MAX_LINK);
  await a.page.fill('#text', wordsText(20000));
  await a.page.click('#share-profile');
  await a.page.waitForSelector('#ask-dialog[open]');
  const texts = await a.page.$$eval('#ask-text p', (ps) => ps.map((p) => p.textContent));
  assert.match(texts[0], /^Mit dem langen Text hätte der Link [\d.]+ Zeichen\. So lange Links kommen in manchen Apps nicht ganz an\. Mit einem kürzeren Text geht es\.$/);
  assert.match(texts[1], /^Sichere die Handschrift als Datei/);

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

// Handy quer: Das lange Fenster ist höher als der Bildschirm und beginnt oben, mit der Überschrift
test('Mitnehmen auf dem Handy quer: das Fenster „Der Link wäre zu lang“ beginnt oben', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone', { viewport: { width: 844, height: 390 } });
  await openApp(page, `${site.url}app/`);
  await page.evaluate(([profile, backup]) => {
    localStorage.setItem('handschrift.profile.v1', profile);
    localStorage.setItem('handschrift.backup.v1', backup);
  }, [JSON.stringify(packProfile({ cells: allCells(), custom: {} })), JSON.stringify({ reminded: Date.now() })]);
  await reloadApp(page);
  await page.click('a.step[data-view="setzen"]');
  await page.fill('#text', 'Quer');
  await page.tap('#share-profile');
  await page.waitForSelector('#ask-dialog[open]');
  const box = await page.evaluate(() => {
    const d = document.getElementById('ask-dialog');
    const title = document.getElementById('ask-title').getBoundingClientRect();
    return { overflow: d.scrollHeight > d.clientHeight, scrollTop: d.scrollTop, titleTop: title.top, dialogTop: d.getBoundingClientRect().top, focus: document.activeElement.id };
  });
  assert.ok(box.overflow, 'höher als der Bildschirm');
  assert.equal(box.scrollTop, 0);
  assert.ok(box.titleTop >= box.dialogTop, 'Überschrift ganz zu sehen');
  assert.equal(box.focus, 'ask-dialog');
  // Tab führt zum ersten Knopf
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Als Datei teilen');
  assert.deepEqual(errors, []);
  await context.close();
});
