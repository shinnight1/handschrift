// Browser-Test: „Mehr Formate“ (R39). SVG und PNG als Download, mehrere Seiten als ZIP, „Als Bild
// teilen“ nur, wo der Browser Bilder teilen kann (Attrappe wie in share.test.mjs).
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, settle, download } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';

const site = await openSite();

// Breite, Höhe und Pixel je Meter (pHYs) eines PNG
function pngInfo(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(String.fromCharCode(...bytes.subarray(1, 4)), 'PNG');
  const info = { width: v.getUint32(16), height: v.getUint32(20), chunks: [] };
  for (let at = 8; at < bytes.length;) {
    const len = v.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    info.chunks.push(type);
    if (type === 'pHYs') info.ppm = [v.getUint32(at + 8), v.getUint32(at + 12), bytes[at + 16]];
    at += 12 + len;
  }
  return info;
}

// Meldungen aus dem Fenster stehen als Zeile darin, nicht als Meldung unten (#toast): Die läge
// hinter dem Fenster, gedimmt, am Handy ganz verdeckt, und wäre für Screenreader inert. Hier:
// sichtbar, nicht verdeckt, im Barrierefreiheitsbaum als status.
async function noteSays(page, start) {
  await page.waitForFunction((s) => document.getElementById('formats-note').textContent.startsWith(s), start);
  const seen = await page.evaluate(() => {
    const note = document.getElementById('formats-note');
    const r = note.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { inView: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight, onTop: note.contains(hit), toastHidden: document.getElementById('toast').hidden };
  });
  assert.deepEqual(seen, { inView: true, onTop: true, toastHidden: true }, start);
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#formats-note' });
  const [ax] = (await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })).nodes;
  assert.deepEqual([ax.role?.value, ax.ignored], ['status', false], 'Screenreader sagen sie an');
  await cdp.detach();
}

// Das SVG im Browser lesen, wie ein Programm es öffnet: Fehler, Maße, Gruppen und Pfade
const readSvg = (page, text) => page.evaluate((src) => {
  const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
  const svg = doc.documentElement;
  return {
    error: doc.querySelector('parsererror')?.textContent ?? null,
    width: svg.getAttribute('width'),
    height: svg.getAttribute('height'),
    groups: [...svg.children].filter((el) => el.localName === 'g').map((g) => [g.id, g.querySelector(':scope > title')?.textContent, g.querySelectorAll('path').length]),
    title: svg.querySelector(':scope > title')?.textContent,
  };
}, text);

test('Mehr Formate (Rechner): SVG und PNG mit 300 dpi, zwei Seiten als ZIP, kein Teilen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.fill('#text', 'Liebe Oma, hier ist ein Brief.');
  await page.waitForFunction(() => !document.getElementById('more-formats').disabled);
  assert.equal(await page.textContent('#more-formats'), 'Mehr Formate');
  await page.click('#more-formats');
  await page.waitForSelector('#formats-dialog[open]');
  assert.equal(await page.isHidden('#share-png-row'), true, 'Chromium am Rechner teilt keine Bilder');
  assert.equal(await page.getByRole('dialog', { name: 'Mehr Formate' }).isVisible(), true);

  const svg = await download(page, '#save-svg');
  assert.equal(svg.name, 'Handschrift - Liebe Oma hier.svg');
  const read = await readSvg(page, new TextDecoder().decode(svg.bytes));
  assert.equal(read.error, null);
  assert.deepEqual([read.width, read.height], ['210mm', '297mm']);
  assert.equal(read.title, 'Handschrift - Liebe Oma hier');
  assert.equal(read.groups.length, 2);
  assert.deepEqual(read.groups[0].slice(0, 2), ['paper', 'Papier']);
  assert.ok(read.groups[0][2] > 20, 'Linien des Papiers');
  assert.deepEqual(read.groups[1].slice(0, 2), ['handwriting', 'Handschrift']);
  assert.ok(read.groups[1][2] > 20, 'ein Pfad je Strich');
  await noteSays(page, 'SVG gespeichert');

  const png = await download(page, '#save-png');
  assert.equal(png.name, 'Handschrift - Liebe Oma hier.png');
  const info = pngInfo(png.bytes);
  assert.deepEqual([info.width, info.height], [2480, 3508], 'A4 mit 300 dpi');
  assert.deepEqual(info.ppm, [11811, 11811, 1]);
  assert.equal(info.chunks[1], 'pHYs');
  // A3 bekommt 287 dpi (pngSize, tests/bildformate.test.mjs): Der Hinweis sagt das
  assert.match(await page.textContent('#save-png-help'), /300 dpi.*Sehr große Seiten wie A3 bekommen etwas weniger\./);
  await noteSays(page, 'PNG gespeichert');

  // Schließen mit dem Knopf, dann zwei Seiten: je Format ein ZIP mit „(Seite 1 von 2)“
  await page.click('#formats-close');
  assert.equal(await page.isHidden('#formats-dialog'), true);
  await page.fill('#text', 'Erste Seite\n---\nZweite Seite');
  await page.waitForFunction(() => /\/2$/.test(document.getElementById('sheet-info').textContent));
  await page.click('#more-formats');
  assert.equal(await page.textContent('#formats-note'), '', 'die Zeile ist beim nächsten Öffnen leer');
  const svgZip = await download(page, '#save-svg');
  assert.equal(svgZip.name, 'Handschrift - Erste Seite Zweite.zip');
  const svgs = readStoredZip(svgZip.bytes);
  assert.deepEqual([...svgs.keys()], ['Handschrift - Erste Seite Zweite (Seite 1 von 2).svg', 'Handschrift - Erste Seite Zweite (Seite 2 von 2).svg']);
  for (const bytes of svgs.values()) assert.equal((await readSvg(page, new TextDecoder().decode(bytes))).error, null);
  await noteSays(page, 'ZIP mit 2 Dateien geladen.');
  const pngZip = await download(page, '#save-png');
  const pngs = readStoredZip(pngZip.bytes);
  assert.deepEqual([...pngs.keys()], ['Handschrift - Erste Seite Zweite (Seite 1 von 2).png', 'Handschrift - Erste Seite Zweite (Seite 2 von 2).png']);
  for (const bytes of pngs.values()) assert.deepEqual(pngInfo(bytes).ppm, [11811, 11811, 1]);

  // Escape schließt das Fenster, der Fokus geht zurück auf den Knopf
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('formats-dialog').open);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'more-formats');
  assert.deepEqual(errors, []);
  await context.close();
});

for (const device of ['ipad', 'phone']) test(`Mehr Formate (${device}): als Bild teilen, SVG trotzdem als Datei, zweiter Tipp nach NotAllowedError`, { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage(device);
  await page.addInitScript(() => {
    window.__shared = [];
    window.__shareFails = null;
    navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0 && data.files.every((f) => f instanceof File);
    navigator.share = async (data) => {
      window.__shared.push(data.files.map((f) => [f.name, f.type, f.size]));
      if (window.__shareFails) {
        const name = window.__shareFails;
        window.__shareFails = null;
        throw new DOMException('Attrappe', name);
      }
    };
  });
  await openApp(page, `${site.url}en/app/?hand=print#compose`);
  await page.fill('#text', 'Dear Grandma\n---\nSee you soon');
  await page.waitForFunction(() => /\/2$/.test(document.getElementById('sheet-info').textContent));
  await page.tap('#more-formats');
  await page.waitForSelector('#formats-dialog[open]');
  assert.equal(await page.isVisible('#share-png'), true);
  assert.equal(await page.textContent('#share-png'), 'Share as image');

  // Der Browser lässt das Teilen-Menü nicht auf (der Tipp ist zu lange her): ein Hinweis
  await page.evaluate(() => { window.__shareFails = 'NotAllowedError'; });
  await page.tap('#share-png');
  await noteSays(page, 'The images are ready. Tap “Share as image” again.');
  await page.tap('#share-png');
  await page.waitForFunction(() => window.__shared.length === 2);
  const files = await page.evaluate(() => window.__shared[1]);
  assert.deepEqual(files.map(([name, type]) => [name, type]), [
    ['Handwriting - Dear Grandma See (Page 1 of 2).png', 'image/png'],
    ['Handwriting - Dear Grandma See (Page 2 of 2).png', 'image/png'],
  ]);
  assert.ok(files.every(([, , size]) => size > 10000));
  await noteSays(page, 'Shared');

  // Abbrechen im Teilen-Menü: keine Meldung
  await page.evaluate(() => { window.__shareFails = 'AbortError'; document.getElementById('formats-note').replaceChildren(); });
  await page.tap('#share-png');
  await page.waitForFunction(() => window.__shared.length === 3);
  await settle(page);
  assert.equal(await page.textContent('#formats-note'), '');
  assert.equal(await page.isHidden('#toast'), true);

  // SVG für den Plotter kommt als Datei, nicht ins Teilen-Menü
  const [file] = await Promise.all([page.waitForEvent('download'), page.tap('#save-svg')]);
  assert.equal(file.suggestedFilename(), 'Handwriting - Dear Grandma See.zip');
  assert.equal(await page.evaluate(() => window.__shared.length), 3);
  assert.deepEqual(errors, []);
  await context.close();
});

// Beta (R34): alle Seiten in einem GoodNotes-Heft. Der Aufbau ist in tests/heft.test.mjs geprüft;
// hier Schalter, Hinweis, Dateiname und dass er nach dem Neuladen bleibt.
test('GoodNotes-Heft (Beta): aus, bis man es einschaltet; dann eine Datei mit allen Seiten', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.fill('#text', 'Erste Seite\n---\nZweite Seite');
  await page.waitForFunction(() => /\/2$/.test(document.getElementById('sheet-info').textContent));
  assert.match(await page.textContent('#goodnotes-note'), /^Lädt ein ZIP mit einer \.goodnotes-Datei pro Seite herunter\./);
  await page.click('#more-formats');
  assert.equal(await page.isChecked('#goodnotes-book'), false, 'aus, bis man es einschaltet');
  await page.check('#goodnotes-book');
  await page.click('#formats-close');
  assert.equal(await page.textContent('#goodnotes-note'), 'Lädt die .goodnotes-Datei herunter. Alle Seiten kommen in ein Heft (Beta). A4 ist Beta.');
  const file = await download(page, '#save-goodnotes');
  assert.equal(file.name, 'Handschrift - Erste Seite Zweite.goodnotes');
  const entries = readStoredZip(file.bytes);
  assert.equal([...entries.keys()].filter((n) => n.startsWith('notes/')).length, 2);
  assert.equal([...entries.keys()].filter((n) => n.startsWith('attachments/')).length, 2);
  assert.ok(entries.has('thumbnail.jpg'));
  await page.waitForFunction(() => document.getElementById('toast').textContent.startsWith('Gespeichert'));
  assert.equal(await page.evaluate(() => localStorage.getItem('handschrift.goodnotesBook.v1')), 'true');

  // Bleibt nach dem Neuladen; eine Seite bleibt eine einfache Datei ohne Hinweis aufs Heft
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready);
  await page.waitForFunction(() => /\/2$/.test(document.getElementById('sheet-info').textContent));
  assert.match(await page.textContent('#goodnotes-note'), /Alle Seiten kommen in ein Heft \(Beta\)\./);
  await page.click('#more-formats');
  assert.equal(await page.isChecked('#goodnotes-book'), true);
  await page.click('#formats-close');
  await page.fill('#text', 'Nur eine Seite');
  await page.waitForFunction(() => !/Heft/.test(document.getElementById('goodnotes-note').textContent));
  assert.equal(await page.textContent('#goodnotes-note'), 'Lädt die .goodnotes-Datei herunter. A4 ist Beta.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('GoodNotes-Heft (Beta, iPad): nach dem Umschalten geht die neue Datei ins Teilen-Menü', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0;
    navigator.share = async (data) => { window.__shared.push(data.files.map((f) => f.name)); };
  });
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.fill('#text', 'Erste Seite\n---\nZweite Seite');
  await page.waitForFunction(() => /\/2$/.test(document.getElementById('sheet-info').textContent));
  // Erst die Dateien je Seite vorbereiten lassen, dann umschalten: Die vorbereiteten gelten nicht mehr
  await page.waitForTimeout(1800);
  await page.tap('#more-formats');
  await page.tap('#goodnotes-book');
  await page.tap('#formats-close');
  await page.tap('#save-goodnotes');
  await page.waitForFunction(() => window.__shared.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__shared[0]), ['Handschrift - Erste Seite Zweite.goodnotes']);
  // Und wieder zurück: eine Datei je Seite
  await page.tap('#more-formats');
  await page.tap('#goodnotes-book');
  await page.tap('#formats-close');
  await page.tap('#save-goodnotes');
  await page.waitForFunction(() => window.__shared.length === 2);
  assert.deepEqual(await page.evaluate(() => window.__shared[1]), ['Handschrift - Erste Seite Zweite (Seite 1 von 2).goodnotes', 'Handschrift - Erste Seite Zweite (Seite 2 von 2).goodnotes']);
  assert.deepEqual(errors, []);
  await context.close();
});
