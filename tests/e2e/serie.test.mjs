// Browser-Test: Serienbrief (R53). Häkchen „Serienbrief mit Namensliste“ unter dem Format, {Name}
// im Text, Namen je Zeile oder als Tabelle; je Name eine Seite in der Vorschau, ein PDF mit allen
// Karten (Text je Seite mit PDF.js gelesen), GoodNotes und SVG je Karte mit dem Namen im
// Dateinamen (am Rechner als ZIP, auf dem iPad in einem Teilen-Menü), ohne Namen kein Speichern,
// alles bleibt nach dem Neuladen, bis „Alle Daten löschen“. Läuft nur mit Playwright (harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, download, settle } from './harness.mjs';
import { readStoredZip } from '../../src/goodnotes/zip.js';

const site = await openSite();

globalThis.DOMMatrix ??= class {};
globalThis.Path2D ??= class {};
const warn = console.warn;
console.warn = (...args) => { if (!/^Warning:/.test(String(args[0]))) warn(...args); };
const pdfjs = await import('../../vendor/pdfjs-6.4.299/pdf.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs-6.4.299/pdf.worker.min.js', import.meta.url).href;
async function pdfPages(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [, , w, h] = page.view;
    const text = (await page.getTextContent()).items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
    out.push({ size: `${Math.round(w)} × ${Math.round(h)}`, text });
  }
  return out;
}

const ready = (page) => page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const info = (page) => page.textContent('#sheet-info');
const waitInfo = (page, text) => page.waitForFunction((t) => document.getElementById('sheet-info').textContent === t, text);
const TEXT = '->Liebe {Name},<-\n\nvielen Dank für das schöne Fest!\n\n->Lena und Tom->';
const BASE = 'Handschrift - Liebe vielen Dank';
// Pixel der Vorschau als kurzer Fingerabdruck
const previewPrint = (page) => page.evaluate(() => {
  const c = document.getElementById('preview');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let h = 0;
  for (let i = 0; i < d.length; i += 16) h = (h * 31 + d[i]) >>> 0;
  return h;
});

// Teilen-Menü als Attrappe (wie share.test.mjs): Namen der Dateien je Aufruf in window.__shared
async function fakeShare(page) {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0;
    navigator.share = async (data) => { window.__shared.push(data.files.map((f) => f.name)); };
  });
}

for (const device of ['desktop', 'ipad', 'phone']) {
  test(`Serienbrief (${device}): Häkchen, {Name}, je Name eine Seite, PDF, GoodNotes und SVG je Karte`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    if (device === 'ipad') await fakeShare(page);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await ready(page);
    await page.selectOption('#format', 'a6-landscape');
    // Erst nur das Häkchen; die Liste kommt mit ihm
    assert.equal(await page.isVisible('#series-row'), true);
    assert.equal(await page.isVisible('#series-names'), false);
    const row = await page.$eval('#series-row', (el) => el.getBoundingClientRect().height);
    assert.ok(row >= 44, `Häkchen-Zeile ${row} px`);
    await page.click('#series-row');
    assert.equal(await page.isVisible('#series-names'), true);
    // Den Hinweis schreibt compose(), das nach dem Häkchen im nächsten Bild läuft
    await page.waitForFunction(() => document.getElementById('series-note').textContent !== '');
    assert.equal(await page.textContent('#series-note'), 'Im Text steht noch kein {Name}.');
    assert.equal(await page.$eval('#series-note', (el) => el.classList.contains('hint-warn')), true);

    // {Name} im Text, noch keine Namen: eine Karte mit „Name“, Speichern führt zur Liste
    await page.fill('#text', TEXT);
    await page.waitForFunction(() => /Noch keine Namen/.test(document.getElementById('series-note').textContent));
    assert.equal(await info(page), '1/1');
    assert.equal(await page.isVisible('#missing'), false, 'keine Lücke für { und }');
    await page.click('#save-pdf');
    await page.waitForSelector('#toast:not([hidden])');
    assert.match(await page.textContent('#toast'), /^Schreib zuerst die Namen in die Liste\./);
    await page.click('#toast button:has-text("Zur Liste")');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'series-names');

    await page.fill('#series-names', 'Anna\nBen\nZoë');
    await waitInfo(page, '1/3');
    assert.equal(await page.textContent('#series-note'), '3 Namen, 3 Seiten im PDF.');
    assert.deepEqual(await stored(page, 'handschrift.series.v1'), { on: true, names: 'Anna\nBen\nZoë' });
    assert.match(await page.textContent('#goodnotes-note'), /Jede Datei trägt den Namen aus der Liste\./);
    assert.doesNotMatch(await page.textContent('#goodnotes-note'), /Zusammenführen/);
    const first = await previewPrint(page);
    await page.click('#page-next');
    assert.equal(await info(page), '2/3');
    assert.notEqual(await previewPrint(page), first);

    // Ein PDF, je Karte eine Seite A6 quer mit ihrem Namen in der Textebene. Auf dem iPad geht es
    // wie jedes PDF übers Teilen-Menü.
    if (device === 'ipad') {
      await page.tap('#save-pdf');
      await page.waitForFunction(() => window.__shared.length === 1);
      assert.deepEqual(await page.evaluate(() => window.__shared[0]), [`${BASE}.pdf`]);
    } else {
      const pdf = await download(page, '#save-pdf');
      assert.equal(pdf.name, `${BASE}.pdf`);
      const pages = await pdfPages(pdf.bytes);
      assert.deepEqual(pages.map((p) => p.size), Array(3).fill('420 × 298'));
      assert.deepEqual(pages.map((p) => p.text.split(',')[0]), ['Liebe Anna', 'Liebe Ben', 'Liebe Zoë']);
    }

    // GoodNotes: eine Datei je Karte mit dem Namen, am Rechner und am Handy ohne Teilen-Menü als
    // ZIP, auf dem iPad alle in einem Teilen-Menü
    const names = ['Anna', 'Ben', 'Zoe'].map((n) => `${BASE} - ${n}.goodnotes`);
    if (device === 'ipad') {
      await page.tap('#save-goodnotes');
      await page.waitForFunction(() => window.__shared.length === 2);
      assert.deepEqual(await page.evaluate(() => window.__shared[1]), names);
    } else {
      const gn = await download(page, '#save-goodnotes');
      assert.equal(gn.name, `${BASE}.zip`);
      const zip = readStoredZip(gn.bytes);
      assert.deepEqual([...zip.keys()], names);
      for (const bytes of zip.values()) assert.ok(readStoredZip(bytes).size > 3, 'jede Datei ein GoodNotes-Paket');
    }

    // Mehr Formate: SVG je Karte, mit Namen
    await page.click('#more-formats');
    const svg = await download(page, '#save-svg');
    assert.equal(svg.name, `${BASE}.zip`);
    assert.deepEqual([...readStoredZip(svg.bytes).keys()], ['Anna', 'Ben', 'Zoe'].map((n) => `${BASE} - ${n}.svg`));
    await page.click('#formats-close');

    // Nach dem Neuladen ist alles noch da
    await reloadApp(page);
    await ready(page);
    assert.equal(await page.isChecked('#series'), true);
    assert.equal(await page.inputValue('#series-names'), 'Anna\nBen\nZoë');
    await waitInfo(page, '1/3');
    // Häkchen weg: wieder ein einzelner Text, die Liste bleibt gespeichert
    await page.click('#series-row');
    await waitInfo(page, '1/1');
    assert.equal(await page.isVisible('#series-names'), false);
    assert.equal((await stored(page, 'handschrift.series.v1')).names, 'Anna\nBen\nZoë');
    // Arbeitsblatt und Karteikarten haben keinen Serienbrief
    await page.click('label:has(#mode-cards)');
    await settle(page);
    assert.equal(await page.isVisible('#series-row'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Eingefügt wie aus der Zwischenablage: ohne das Aufräumen von Markdown (wie aus Word oder Excel)
async function pasteNames(page, text) {
  await page.focus('#series-names');
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    const area = document.getElementById('series-names');
    if (area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))) {
      area.select();
      area.value = t;
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, text);
}

test('Serienbrief: Aufzählung aus Word, {{Name}} aus dem Chat, Mitgliederliste mit „Vorname“ und „Name“', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await ready(page);
  await page.selectOption('#format', 'a6-landscape');
  await page.click('#series-row');
  await page.fill('#text', 'Liebe {{Name}},\nvielen Dank!');
  // Word, Pages und Outlook trennen Listenzeichen und Namen mit einem Tab
  await pasteNames(page, '•\tAnna\n•\tBen\n•\tCarl');
  await waitInfo(page, '1/3');
  assert.equal(await page.textContent('#series-note'), '3 Namen, 3 Seiten im PDF.');
  let pages = await pdfPages((await download(page, '#save-pdf')).bytes);
  assert.deepEqual(pages.map((p) => p.text.split(',')[0]), ['Liebe Anna', 'Liebe Ben', 'Liebe Carl']);
  // Mitgliederliste eines Vereins: „Name“ neben „Vorname“ ist der Nachname
  await pasteNames(page, 'Vorname;Name;Ort\nAnna;Müller;Berlin\nBen;Schmidt;Köln');
  await waitInfo(page, '1/2');
  assert.equal(await page.textContent('#series-note'), '2 Namen, 2 Seiten im PDF. Die Namen kommen aus den Spalten „Vorname“ und „Name“.');
  pages = await pdfPages((await download(page, '#save-pdf')).bytes);
  assert.deepEqual(pages.map((p) => p.text.split(',')[0]), ['Liebe Anna Müller', 'Liebe Ben Schmidt']);
  // Komma-CSV mit Anführungszeichen (Export aus Outlook oder LibreOffice)
  await pasteNames(page, '"Name","Ort"\n"Anna Müller","Berlin"\n"Ben Schmidt","Hamburg"\n"Carl Ott","Kiel"');
  await waitInfo(page, '1/3');
  assert.equal(await page.textContent('#series-note'), '3 Namen, 3 Seiten im PDF. Die Namen kommen aus der Spalte „Name“.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Mail merge (English): table from a spreadsheet, a long name, delete all data', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}en/app/?hand=print#compose`);
  await ready(page);
  await page.selectOption('#format', 'a6-landscape');
  await page.click('#series-row');
  await page.fill('#text', 'Dear {name},\nthank you so much for coming!\nLena');
  // Pasted from a spreadsheet: tab between columns, stays as it came (no Markdown tidy-up)
  const sheet = 'Email\tName\na@example.org\tAnna\nb@example.org\tBen\nc@example.org\tCarl';
  await pasteNames(page, sheet);
  assert.equal(await page.inputValue('#series-names'), sheet);
  await waitInfo(page, '1/3');
  assert.equal(await page.isVisible('#toast:has-text("Markdown")'), false);
  assert.equal(await page.textContent('#series-note'), '3 names, 3 pages in the PDF. The names come from the “Name” column.');
  // A name long enough to push its card onto a second page
  const long = 'Maximiliane Josefine Theodora Wilhelmine von Hohenzollern-Sigmaringen und Familie Schulz-Müller';
  await page.fill('#size', '6');
  await page.dispatchEvent('#size', 'input');
  await page.fill('#text', 'Dear {name},\nthank you so much for coming to our party in the garden!\nLots of love\nLena');
  await page.fill('#series-names', `Name\nAl\n${long}\nBo`);
  await page.waitForFunction(() => /runs onto another page/.test(document.getElementById('series-note').textContent));
  assert.match(await page.textContent('#series-note'), /^3 names, \d+ pages in the PDF\. For Maximiliane Josefine Theodora Wilhelmine von Hohenzollern-Sigmaringen und Familie Schulz-Müller, the text runs onto another page\.$/);
  assert.equal(await page.$eval('#series-note', (el) => el.classList.contains('hint-warn')), true);
  const gn = await download(page, '#save-goodnotes');
  assert.equal(gn.name, 'Handwriting - Dear thank you.zip');
  const files = [...readStoredZip(gn.bytes).keys()];
  assert.equal(files[0], 'Handwriting - Dear thank you - Al.goodnotes');
  assert.match(files[1], /^Handwriting - Dear thank you - Maximiliane Josefine Theodora \(Page 1 of \d\)\.goodnotes$/);
  assert.equal(files.at(-1), 'Handwriting - Dear thank you - Bo.goodnotes');

  await page.click('#clear-all');
  await Promise.all([page.waitForEvent('load'), page.click('#ask-actions button:has-text("Delete all data")')]);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('handschrift.'))), []);
  assert.equal(await page.isChecked('#series'), false);
  assert.equal(await page.inputValue('#series-names'), '');
  assert.deepEqual(errors, []);
  await context.close();
});

// Vorschau antippen (R32) im Serienbrief: „Wort neu würfeln“ wirkt auch hier, auf jeder Karte
test('Serienbrief: Wort neu würfeln wirkt auf den Karten, Rückgängig holt sie zurück', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await ready(page);
  await page.click('#series-row');
  await page.fill('#text', TEXT);
  await page.fill('#series-names', 'Anna\nBen');
  await waitInfo(page, '1/2');
  await settle(page);
  const before = await previewPrint(page);
  const active = () => page.evaluate(() => document.activeElement.id);
  await page.focus('#text');
  for (let i = 0; i < 12 && (await active()) !== 'preview'; i++) await page.keyboard.press('Tab');
  assert.equal(await active(), 'preview', 'die Vorschau bekommt den Fokus');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('#word-menu:not([hidden])');
  await page.click('#word-roll');
  await page.waitForSelector('#toast:not([hidden]):has-text("Wort neu gewürfelt")');
  const rolls = await stored(page, 'handschrift.rolls.v1');
  assert.equal(Object.keys(rolls).length, 1);
  await page.waitForFunction((b) => {
    const c = document.getElementById('preview');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 0;
    for (let i = 0; i < d.length; i += 16) h = (h * 31 + d[i]) >>> 0;
    return h !== b;
  }, before);
  await page.click('#toast button:has-text("Rückgängig")');
  await page.waitForFunction(() => localStorage.getItem('handschrift.rolls.v1') === null);
  await settle(page);
  assert.equal(await previewPrint(page), before, 'Rückgängig holt die Karte zurück');
  assert.deepEqual(errors, []);
  await context.close();
});
