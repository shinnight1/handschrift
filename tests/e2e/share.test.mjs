// Browser-Test: Speichern über das Teilen-Menü (src/save.js). Auf iPad und iPhone ist das der Weg
// zu GoodNotes. Chromium hat kein navigator.share; eine Attrappe nimmt die Dateien entgegen und
// bricht auf Wunsch ab (AbortError) oder scheitert (NotAllowedError, dann Download).
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, settle } from './harness.mjs';

const site = await openSite();

// Teilen-Menü als Attrappe: jeder Aufruf landet mit Name, Typ, Größe und Dateianfang in
// window.__shared. window.__shareFails = 'AbortError' (Person bricht ab) oder ein anderer Name.
// Jede Meldung (Toast) landet in window.__toasts.
async function fakeShare(page) {
  await page.addInitScript(() => {
    window.__shared = [];
    window.__shareFails = null;
    window.__toasts = [];
    navigator.canShare = (data) => Array.isArray(data?.files) && data.files.length > 0 && data.files.every((f) => f instanceof File);
    navigator.share = async (data) => {
      const files = await Promise.all(data.files.map(async (f) => ({
        name: f.name,
        type: f.type,
        size: f.size,
        head: new TextDecoder('latin1').decode(new Uint8Array(await f.slice(0, 5).arrayBuffer())),
      })));
      // Ohne Tipp kurz davor öffnet kein Browser das Teilen-Menü (NotAllowedError)
      window.__shared.push({ files, activated: navigator.userActivation?.isActive ?? true });
      if (window.__shareFails) throw new DOMException('Attrappe', window.__shareFails);
    };
    addEventListener('DOMContentLoaded', () => {
      const el = document.getElementById('toast');
      new MutationObserver(() => { if (!el.hidden) window.__toasts.push(el.firstChild?.textContent ?? ''); })
        .observe(el, { childList: true, attributes: true, attributeFilter: ['hidden'] });
    });
  });
  const downloads = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  return downloads;
}

// Tippt (oder klickt) auf einen Knopf und wartet, bis das Teilen-Menü aufgerufen ist.
async function shareVia(page, selector, { touch }) {
  const before = await page.evaluate(() => window.__shared.length);
  if (touch) await page.tap(selector);
  else await page.click(selector);
  await page.waitForFunction((n) => window.__shared.length > n, before);
  await settle(page);
  return page.evaluate(() => window.__shared.at(-1));
}

const toasts = (page) => page.evaluate(() => window.__toasts);

for (const device of ['ipad', 'phone']) {
  test(`Teilen-Menü (${device}): alle GoodNotes-Seiten auf einmal, PDF, Abbrechen, sonst Download`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    const downloads = await fakeShare(page);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.fill('#text', 'Liebe Oma, hier ist ein langer Brief. '.repeat(120));
    await page.waitForFunction(() => !document.getElementById('save-pdf').disabled && !/\/1$/.test(document.getElementById('sheet-info').textContent));
    const pages = Number((await page.textContent('#sheet-info')).split('/')[1]);
    assert.ok(pages > 1, `${pages} Seiten`);
    assert.match(await page.textContent('#goodnotes-note'), /^Im Teilen-Menü GoodNotes wählen\. Eine Datei pro Seite\./);

    // GoodNotes: eine Datei pro Seite, alle in einem einzigen Teilen-Menü
    let call = await shareVia(page, '#save-goodnotes', { touch: true });
    assert.equal(call.activated, true, 'Teilen-Menü direkt nach dem Tipp');
    const base = 'Handschrift - Liebe Oma hier';
    assert.deepEqual(call.files.map((f) => f.name), Array.from({ length: pages }, (_, i) => `${base} (Seite ${i + 1}).goodnotes`));
    for (const f of call.files) {
      assert.equal(f.type, 'application/octet-stream', f.name);
      assert.ok(f.head.startsWith('PK') && f.size > 1000, `${f.name} ist ein ZIP`);
    }
    await page.waitForFunction((n) => window.__toasts.includes(`${n} Dateien gespeichert`), pages);
    assert.equal(await page.evaluate(() => window.__shared.length), 1, 'ein Aufruf für alle Seiten');

    // PDF: eine Datei
    call = await shareVia(page, '#save-pdf', { touch: true });
    assert.deepEqual(call.files.map((f) => [f.name, f.type, f.head]), [[`${base}.pdf`, 'application/pdf', '%PDF-']]);
    await page.waitForFunction(() => window.__toasts.at(-1) === 'PDF gespeichert');

    // Abbrechen im Teilen-Menü: kein Download, keine Meldung
    await page.evaluate(() => { window.__shareFails = 'AbortError'; window.__toasts.length = 0; });
    await shareVia(page, '#save-goodnotes', { touch: true });
    await shareVia(page, '#save-pdf', { touch: true });
    await page.waitForTimeout(300);
    assert.deepEqual(await toasts(page), []);
    assert.deepEqual(downloads, []);

    // Anderer Fehler (etwa kein Tipp mehr gültig): stattdessen herunterladen
    await page.evaluate(() => { window.__shareFails = 'NotAllowedError'; });
    const [file] = await Promise.all([page.waitForEvent('download'), shareVia(page, '#save-pdf', { touch: true })]);
    assert.equal(file.suggestedFilename(), `${base}.pdf`);
    await page.waitForFunction(() => window.__toasts.at(-1) === 'PDF gespeichert');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Teilen-Menü (iPad): Handschrift sichern', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await fakeShare(page);
  await openApp(page, `${site.url}app/`);
  const call = await shareVia(page, '#export-profile', { touch: true });
  assert.deepEqual(call.files.map((f) => [f.name, f.type, f.head]), [['Handschrift-Profil.json', 'application/json', '{"ver']]);
  await page.waitForFunction(() => window.__toasts.at(-1) === 'Gesichert');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Rechner: Download, auch wenn der Browser teilen kann', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  const downloads = await fakeShare(page);
  await openApp(page, `${site.url}app/?hand=print#setzen`);
  await page.fill('#text', 'Hallo Welt');
  await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
  assert.match(await page.textContent('#goodnotes-note'), /^Lädt die \.goodnotes-Datei herunter\./);
  await Promise.all([page.waitForEvent('download'), page.click('#save-goodnotes')]);
  await page.waitForFunction(() => window.__toasts.at(-1) === 'Gespeichert');
  assert.deepEqual(downloads, ['Handschrift - Hallo Welt.goodnotes']);
  assert.equal(await page.evaluate(() => window.__shared.length), 0, 'kein Teilen-Menü am Rechner');
  assert.deepEqual(errors, []);
  await context.close();
});
