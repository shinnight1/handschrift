// Browser-Test: Text aus Chatbots. Markdown wird beim Einfügen und im Text-Link aufgeräumt
// (Überschriften bleiben, Siebwrite zeichnet sie), Rückgängig holt ihn. Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp } from './harness.mjs';

const site = await openSite();

const CHAT = '## Zusammenfassung\n\n**Photosynthese** ist:\n- Licht in *Energie*\n   - Unterpunkt\n\n| A | B |\n|---|---|\n| 1 | 2 |';
const PLAIN = '## Zusammenfassung\n\nPhotosynthese ist:\n– Licht in Energie\n   – Unterpunkt\n\nA – B\n1 – 2';
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);

// Einfügen wie aus der Zwischenablage: ein paste-Ereignis mit dem Text
const paste = (page, selector, text) => page.evaluate(([sel, t]) => {
  const area = document.querySelector(sel);
  area.focus();
  const data = new DataTransfer();
  data.setData('text/plain', t);
  area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, [selector, text]);

for (const device of ['desktop', 'phone']) {
  test(`Chat-Text (${device}): Markdown wird beim Einfügen aufgeräumt, Rückgängig holt ihn`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/?hand=print#setzen`);
    await page.fill('#text', 'Liebe Oma, ');
    await page.evaluate(() => { const t = document.getElementById('text'); t.setSelectionRange(t.value.length, t.value.length); });
    await paste(page, '#text', CHAT);
    await toast(page, 'Markdown aufgeräumt');
    assert.equal(await page.inputValue('#text'), `Liebe Oma, ${PLAIN}`, 'an der Einfügestelle, aufgeräumt');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.text.v1'))), `Liebe Oma, ${PLAIN}`, 'gespeichert');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.equal(await page.inputValue('#text'), `Liebe Oma, ${CHAT}`, 'so, wie es kam');

    // Text ohne Markdown: keine Meldung, der Browser fügt selbst ein
    await page.fill('#text', '');
    await page.evaluate(() => { document.getElementById('toast').hidden = true; });
    await paste(page, '#text', 'Nur Text, 2 * 3 = 6');
    await page.waitForTimeout(200);
    assert.equal(await page.isHidden('#toast'), true);

    // Eigener Brief mit „---“ (neue Seite, R45): bleibt, wie er kam, und hat zwei Seiten
    const letter = 'Liebe Oma,\ndanke!\nLena\n---\n->Frohe Weihnachten<-';
    await page.fill('#text', '');
    await paste(page, '#text', letter);
    await page.waitForTimeout(200);
    assert.equal(await page.isHidden('#toast'), true);
    // Die App greift nicht ein. Einfügen tut dann der Browser, bei einem erfundenen
    // paste-Ereignis aber nicht; darum hier von Hand
    assert.ok(['', letter].includes(await page.inputValue('#text')), await page.inputValue('#text'));
    await page.fill('#text', letter);
    await page.waitForFunction(() => document.getElementById('sheet-info').textContent === '1/2');
    await page.fill('#text', '');

    // Text-Link mit Markdown: aufgeräumt, Rückgängig holt den Text aus dem Link
    await page.goto(`${site.url}app/#text=${encodeURIComponent('## Titel\n- **eins**')}`);
    await toast(page, 'Markdown aufgeräumt');
    assert.equal(await page.inputValue('#text'), '## Titel\n– eins');
    await page.click('#toast button:has-text("Rückgängig")');
    assert.equal(await page.inputValue('#text'), '## Titel\n- **eins**');

    // Stand schon Text da, führen zwei Wege zurück: zum Text von vorher und zum Text, wie er im
    // Link stand. Beide Knöpfe sind groß genug und liegen in der Meldung
    for (const [button, expected] of [['Rückgängig', 'Mein alter Text'], ['Mit Markdown', '## Titel\n- **eins**']]) {
      await page.fill('#text', 'Mein alter Text');
      await page.goto(`${site.url}app/#text=${encodeURIComponent('## Titel\n- **eins**')}`);
      await toast(page, 'Text aus dem Link übernommen, Markdown aufgeräumt');
      assert.equal(await page.inputValue('#text'), '## Titel\n– eins');
      await page.waitForFunction(() => !document.getElementById('toast').getAnimations().length); // ohne Einblenden messen
      const boxes = await page.$$eval('#toast button', (bs) => bs.map((b) => {
        const r = b.getBoundingClientRect();
        return { label: b.textContent, height: r.height, right: r.right, left: r.left };
      }));
      assert.deepEqual(boxes.map((b) => b.label), ['Rückgängig', 'Mit Markdown']);
      const width = await page.evaluate(() => innerWidth);
      for (const b of boxes) assert.ok(b.height >= 44 && b.left >= 0 && b.right <= width, JSON.stringify(b));
      // Die Meldung fängt einen Tipp auf ihren Text ab (er löst nichts darunter aus) und liegt an
      // keiner Scrollstelle auf den Knöpfen zum Speichern. Am Handy steht die Exportleiste kurz
      // vor dem Seitenende an ihrem Platz, höher als schwebend; dort traf ein Tipp auf „Als
      // GoodNotes importieren“ „Rückgängig“.
      const covered = await page.evaluate(async () => {
        const found = [];
        const toastEl = document.getElementById('toast');
        const end = document.documentElement.scrollHeight - innerHeight;
        for (let off = 0; off <= Math.min(end, 600); off += 10) {
          scrollTo(0, end - off);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const t = toastEl.querySelector('span').getBoundingClientRect();
          const onText = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
          if (!toastEl.contains(onText)) found.push(`${off} px vor dem Ende: Tipp auf den Text trifft „${onText?.textContent.trim()}“`);
          for (const b of document.querySelectorAll('#view-setzen .export .btn')) {
            const r = b.getBoundingClientRect();
            const y = r.top + r.height / 2;
            if (y < innerHeight / 2 || y > innerHeight) continue; // die Meldung liegt unten
            const hit = document.elementFromPoint(r.left + r.width / 2, y);
            if (!b.contains(hit)) found.push(`${off} px vor dem Ende: „${b.textContent.trim()}“ trifft „${hit?.textContent.trim()}“`);
          }
        }
        scrollTo(0, 0);
        return found;
      });
      assert.deepEqual(covered, []);
      await page.click(`#toast button:has-text("${button}")`);
      assert.equal(await page.inputValue('#text'), expected, button);
    }

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Text-Link mit deutschen Namen und Farbwort; Unbekanntes wird gemeldet', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await openApp(page, `${site.url}app/#text=Gut%20gemacht%2E&hand=Schreibschrift&ink=rot&paper=Kariert`);
  await page.waitForFunction(() => !document.getElementById('save-pdf').disabled);
  assert.equal(await page.inputValue('#text'), 'Gut gemacht.', 'Punkt am Ende kodiert, kommt an');
  assert.equal(await page.isChecked('input[name="hand"][value="cursive"]'), true);
  assert.equal(await page.isChecked('#paper-grid'), true);
  assert.equal(await page.isChecked('input[name="ink"][value="#c62828"]'), true, 'Rot als eigene Farbe');
  assert.equal(await page.textContent('#ink-name'), 'Eigene Farbe #C62828');

  // Was die App nicht kennt, sagt sie; die Einstellung bleibt
  await page.goto(`${site.url}app/#text=Noch%20einmal&hand=Comic&ink=glitzer`);
  await toast(page, 'Unbekannt im Link');
  assert.equal(await page.textContent('#toast'),
    'Text aus dem Link übernommen. Unbekannt im Link: Handschrift „Comic“, Farbe „glitzer“. Es bleibt bei deiner Einstellung.Rückgängig');
  assert.equal(await page.isChecked('input[name="hand"][value="cursive"]'), true, 'Handschrift bleibt');
  assert.equal(await page.isChecked('input[name="ink"][value="#c62828"]'), true, 'Farbe bleibt');

  // ?hand= mit deutschem Namen (etwa von der Startseite)
  await openApp(page, `${site.url}app/?hand=druckschrift#setzen`);
  assert.equal(await page.isChecked('input[name="hand"][value="print"]'), true);

  // Deutsche Namen der Teile, wie die App sie zeigt; ein Teil, den sie nicht kennt, landet
  // nicht auf dem Blatt, sondern in der Meldung. Die Startseite leitet auch so einen Link weiter
  await page.goto(`${site.url}#Farbe=lila&Text=Hallo%20Oma&stift=dick`);
  await toast(page, 'Unbekannt im Link');
  assert.equal(new URL(page.url()).pathname, '/app/');
  assert.equal(await page.inputValue('#text'), 'Hallo Oma');
  assert.equal(await page.isChecked('input[name="ink"][value="#6a1b9a"]'), true, 'Farbe=lila');
  assert.match(await page.textContent('#toast'), /Unbekannt im Link: „stift=dick“\./);

  assert.deepEqual(errors, []);
  await context.close();
});
