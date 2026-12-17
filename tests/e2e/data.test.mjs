// Browser-Test: Daten schützen. Fremde Handschrift aus einem Link nur ansehen, die vorige
// Handschrift bleibt nach jedem Ersetzen dauerhaft, „Laden“ fragt vorher, beide Arten zu
// löschen, dauerhafter Speicher und Erinnerung ans Sichern.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, stroke, download, lastCopied, storedCells, textOf, settle } from './harness.mjs';
import { FIRST_PASS } from '../../src/charset.js';
import { packProfile } from '../../src/store.js';

const site = await openSite();
const pointerOf = (device) => (device === 'desktop' ? 'mouse' : 'touch');

// Alles, was die App im localStorage hat (handschrift.*), für Vorher-nachher-Vergleiche.
const storage = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
  .filter((k) => k.startsWith('handschrift.')).sort().map((k) => [k, localStorage.getItem(k)])));
const prevCells = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.prev.v1') ?? '{"cells":{}}').cells).length);
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const preview = (page) => page.evaluate(() => document.getElementById('preview').toDataURL());
// Wo der Fokus steht: id oder Tag (BODY heißt: verloren, Tastatur und Screenreader am Seitenanfang)
const focused = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
// Satz und Vorschau laufen im nächsten Bild: zwei Bilder abwarten, dann ist die Vorschau aktuell
const settled = async (page) => {
  await page.waitForFunction(() => !document.getElementById('reshuffle').disabled);
  await settle(page);
};

// Gerät A schreibt `cells` Kästchen und einen Text auf kariertem Papier und kopiert den Mitnehmen-Link.
async function linkFrom(cells, text) {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, cells);
  await a.page.click('a.step[data-view="setzen"]');
  await a.page.fill('#text', text);
  await a.page.click('label:has(#paper-grid)');
  await a.page.click('#share-profile');
  const link = await lastCopied(a.page);
  assert.deepEqual(a.errors, []);
  await a.context.close();
  return link;
}

for (const device of ['desktop', 'ipad', 'phone']) {
  test(`Mitnehmen-Link mit anderer Handschrift (${device}): nur ansehen speichert nichts, übernehmen hebt die eigene dauerhaft auf`, { skip: site.skip }, async () => {
    const link = await linkFrom(4, 'Von der Freundin');

    // B hat eine eigene, andere Handschrift (3 Kästchen) und einen eigenen Text
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 3, { pointer: pointerOf(device), shape: 1 });
    await page.click('a.step[data-view="setzen"]');
    await page.fill('#text', 'Mein Brief');
    await settled(page);
    const mine = await preview(page);
    const before = await storage(page);

    // Link öffnen: Rückfrage mit drei Wegen, bis dahin ändert sich nichts
    await page.goto(link);
    await page.waitForSelector('#goodnotes-result[data-state="ask"]');
    assert.match(await page.textContent('#goodnotes-result'), /mit 4 Kästchen\. Auf diesem Gerät gibt es schon eine mit 3\..*als neue Handschrift speichern oder deine ersetzen.*nur ansehen/);
    assert.deepEqual(await page.$$eval('#goodnotes-result button', (b) => b.map((x) => x.textContent)), ['Als neue Handschrift speichern', 'Meine ersetzen', 'Meine behalten', 'Nur ansehen']);
    assert.deepEqual(await storage(page), before, 'vor der Antwort nichts gespeichert');
    assert.equal(await page.inputValue('#text'), 'Mein Brief');

    // Nur ansehen (mit der Tastatur): Vorschau in der fremden Schrift, Bedienfeld erklärt,
    // Speichern aus. Der Fokus geht aufs Bedienfeld, das Name und Beschreibung hat
    await page.focus('#goodnotes-result button:has-text("Nur ansehen")');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#guest-field:not([hidden])');
    assert.equal(await focused(page), 'guest-field', 'Fokus aufs Bedienfeld, nicht an den Seitenanfang');
    assert.equal(await page.getByRole('region', { name: 'Handschrift aus dem Link' }).isVisible(), true);
    assert.equal(await page.isHidden('.settings'), true);
    assert.equal(await page.isHidden('#text-field'), true);
    assert.equal(await page.isHidden('#goodnotes-result'), true);
    assert.equal(await page.isDisabled('#save-pdf'), true);
    assert.equal(await page.isDisabled('#save-goodnotes'), true);
    assert.equal(await page.isDisabled('#more-formats'), true, 'auch SVG und PNG nicht');
    assert.match(await textOf(page, '#goodnotes-note', /Nur ansehen/), /Nur ansehen/);
    await page.waitForFunction((own) => document.getElementById('preview').toDataURL() !== own, mine);
    await settle(page);
    const theirs = await preview(page);
    // Der fremden Handschrift fehlen Zeichen: Der Hinweis erklärt die roten Lücken in der Vorschau,
    // führt aber nicht zum Schreiben (es ist nicht die eigene)
    assert.match(await textOf(page, '#missing-chars', /^Fehlt: /), /^Fehlt: /);
    assert.equal(await page.isVisible('#missing'), true);
    assert.match(await page.getAttribute('#missing', 'class'), /\bis-static\b/);
    await page.click('#missing');
    const lacking = (await page.textContent('#missing-chars')).split('\n').flatMap((l) => l.replace(/^[^:]+: /, '').split(' ')).length;
    await toast(page, lacking > 1 ? 'Diese Handschrift hat diese Zeichen nicht' : 'Diese Handschrift hat das Zeichen nicht');
    assert.equal(await page.isVisible('#view-setzen'), true);
    assert.deepEqual(await storage(page), before, 'Nur ansehen speichert nichts');
    // Auf dem Handy liegt das Bedienfeld oben: die Erklärung ist zu sehen
    assert.equal(await page.locator('#guest-field').isVisible(), true);

    // Schließen: wieder die eigene Ansicht, nichts übernommen; Fokus auf den eigenen Einstellungen
    await page.click('#guest-close');
    await toast(page, 'Nichts aus dem Link gespeichert');
    assert.equal(await focused(page), 'mode-text');
    assert.equal(await page.isHidden('#guest-field'), true);
    assert.equal(await page.isVisible('.settings'), true);
    assert.equal(await page.inputValue('#text'), 'Mein Brief');
    assert.equal(await page.isChecked('#paper-lined'), true, 'eigenes Papier, nicht das aus dem Link');
    await page.waitForFunction((guest) => document.getElementById('preview').toDataURL() !== guest, theirs);
    assert.doesNotMatch(await textOf(page, '#goodnotes-note', /goodnotes/i), /Nur ansehen/);
    assert.equal(await page.isDisabled('#save-pdf'), false);
    assert.equal(await page.isDisabled('#more-formats'), false);
    assert.deepEqual(await storage(page), before);

    // „Eigene Handschrift schreiben“ führt zum Schreiben und beendet das Ansehen
    await page.goto(link);
    await page.click('#goodnotes-result button:has-text("Nur ansehen")');
    await page.click('#guest-write');
    await page.waitForSelector('#view-schreiben:not([hidden])');
    await page.click('a.step[data-view="setzen"]');
    assert.equal(await page.isHidden('#guest-field'), true);
    assert.deepEqual(await storage(page), before);

    // Ansehen, dann übernehmen: die bisherige bleibt als vorige liegen, auch nach dem Neuladen
    await page.goto(link);
    await page.click('#goodnotes-result button:has-text("Nur ansehen")');
    await page.click('#guest-take');
    await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
    assert.equal(await focused(page), 'goodnotes-result', 'Fokus auf der Meldung, was passiert ist');
    assert.equal((await storedCells(page)).length, 4);
    assert.equal(await page.inputValue('#text'), 'Von der Freundin');
    assert.equal(await page.isChecked('#paper-grid'), true);
    assert.equal(await prevCells(page), 3);
    await reloadApp(page);
    assert.equal(await page.isVisible('#restore-prev'), true, 'nach dem Neuladen noch zurückholbar');
    await page.click('#restore-prev');
    await toast(page, 'Vorige Handschrift zurückgeholt (3 Kästchen)');
    assert.equal((await storedCells(page)).length, 3);
    assert.equal(await prevCells(page), 4, 'Zurückholen tauscht: die aus dem Link ist jetzt die vorige');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

for (const device of ['desktop', 'phone']) {
  test(`Mitnehmen-Link (${device}): Rückgängig holt Handschrift, Text und Einstellungen zurück`, { skip: site.skip }, async () => {
    const link = await linkFrom(4, 'Von der Freundin');
    // B schreibt anders als A (shape: 1); gleiche Striche wären nur ein Teil der Handschrift aus dem Link
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 3, { pointer: pointerOf(device), shape: 1 });
    await page.click('a.step[data-view="setzen"]');
    await page.fill('#text', 'Mein Brief');
    await page.click('label:has(#paper-narrow)'); // eigene Einstellung: schmal liniert
    await settled(page);
    const before = await storage(page);
    assert.match(before['handschrift.settings.v1'], /"paper":"narrow"/);

    for (const choice of ['Meine ersetzen', 'Meine behalten']) {
      await page.goto(link);
      await page.focus(`#goodnotes-result button:has-text("${choice}")`);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
      assert.equal(await focused(page), 'goodnotes-result', `${choice}: Fokus auf der Antwort`);
      assert.equal(await page.isChecked('#paper-grid'), true, `${choice}: Papier aus dem Link`);
      assert.equal(await page.inputValue('#text'), 'Von der Freundin');
      await page.click('#toast button:has-text("Rückgängig")');
      await page.waitForFunction(() => document.getElementById('text').value === 'Mein Brief');
      assert.equal(await page.isChecked('#paper-narrow'), true, `${choice}: eigenes Papier zurück`);
      assert.equal((await storedCells(page)).length, 3, `${choice}: eigene Handschrift`);
      const after = await storage(page);
      for (const key of ['handschrift.profile.v1', 'handschrift.text.v1', 'handschrift.settings.v1']) {
        assert.equal(after[key], before[key], `${choice}: ${key} wie vorher`);
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Laden fragt, bevor eine andere Handschrift ersetzt wird; die bisherige bleibt zurückholbar', { skip: site.skip }, async () => {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, 4);
  const file = await download(a.page, '#export-profile');
  const upload = { name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.bytes) };

  for (const device of ['phone', 'ipad']) {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 2, { pointer: 'touch', shape: 1 });
    const before = await storage(page);

    await page.setInputFiles('#import-profile', upload);
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), 'Andere Handschrift laden?');
    assert.match(await page.textContent('#ask-text'), /mit 4 Kästchen\. Auf diesem Gerät gibt es schon eine mit 2\./);
    // Tippziele im Fenster mindestens 44 px
    for (const box of await page.$$eval('#ask-actions .btn', (b) => b.map((x) => x.offsetHeight))) assert.ok(box >= 44, `Knopf ${box}px hoch`);
    await page.click('#ask-actions button:has-text("Meine behalten")');
    await toast(page, 'Deine Handschrift bleibt');
    assert.deepEqual(await storage(page), before);

    await page.setInputFiles('#import-profile', upload);
    await page.click('#ask-actions button:has-text("Meine ersetzen")');
    await toast(page, '4 Kästchen geladen');
    assert.equal((await storedCells(page)).length, 4);
    assert.equal(await page.isVisible('#restore-prev'), true);
    assert.equal(await prevCells(page), 2);

    // Dieselbe Datei noch einmal: nichts ginge verloren, also keine Frage
    await page.setInputFiles('#import-profile', upload);
    await toast(page, '4 Kästchen geladen');
    assert.equal(await page.isVisible('#ask-dialog'), false);

    await page.click('#restore-prev');
    assert.equal(await textOf(page, '#count', '2'), '2');
    assert.equal((await storedCells(page)).length, 2);
    assert.deepEqual(errors, []);
    await context.close();
  }
  assert.deepEqual(a.errors, []);
  await a.context.close();
});

// IndexedDB der App: gibt es die Datenbank „siebwrite“ noch?
const hasDb = (page) => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'siebwrite'));
// Etwas in die Datenbank legen, wie es ein Arbeitsblatt täte (ohne ein echtes PDF zu öffnen)
const fillDb = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open('siebwrite', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('sheet');
  req.onsuccess = () => {
    const tx = req.result.transaction('sheet', 'readwrite');
    tx.objectStore('sheet').put({ probe: 1 }, 'probe');
    tx.oncomplete = () => { req.result.close(); resolve(); };
  };
  req.onerror = () => reject(req.error);
}));

for (const device of ['desktop', 'phone']) {
  test(`Alles löschen (${device}): Handschrift löschen hebt eine Kopie auf, „Alle Daten löschen“ lässt nichts zurück`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);

    // Nichts gespeichert: der Knopf ist trotzdem da und sagt es ehrlich
    assert.equal(await page.isVisible('#clear-all'), true);
    await page.click('#clear-all');
    assert.equal(await textOf(page, '#ask-title', 'Nichts zu löschen'), 'Nichts zu löschen');
    await page.click('#ask-actions button:has-text("Schließen")');

    // Nur Text (aus einem Text-Link, mit fertiger Handschrift), keine Kästchen: löscht trotzdem alles
    await page.goto(`${site.url}app/#text=${encodeURIComponent('Liebe Frau Dr. Müller, wegen meiner Diagnose …')}&hand=cursive`);
    await page.waitForFunction(() => document.getElementById('text').value.startsWith('Liebe Frau'));
    await page.click('#clear-all');
    assert.equal(await textOf(page, '#ask-title', 'Was soll weg?'), 'Was soll weg?');
    assert.deepEqual(await page.$$eval('#ask-actions button', (b) => b.map((x) => x.textContent)), ['Alle Daten löschen', 'Abbrechen']);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Abbrechen', 'Fokus auf dem harmlosen Knopf');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#ask-dialog'), false);

    // Handschrift, Text, Einstellungen, Arbeitsblatt
    await page.click('a.step[data-view="schreiben"]');
    // Die fertigen Handschriften (hand=cursive) laden gerade: erst wenn das Schreiben zu sehen ist
    await page.waitForSelector('#view-schreiben:not([hidden])');
    await settle(page);
    await writeCells(page, 3, { pointer: pointerOf(device) });
    await page.click('a.step[data-view="setzen"]');
    await page.click('label:has(#paper-grid)');
    await fillDb(page);
    assert.equal(await hasDb(page), true);

    // Handschrift löschen: nur die Kästchen, eine Kopie bleibt
    await page.click('#clear-all');
    assert.match(await page.textContent('#ask-text'), /Eine Kopie bleibt auf diesem Gerät/);
    assert.doesNotMatch(await page.textContent('#ask-text'), /Google/, 'ohne Anmeldung kein Wort von Google');
    await page.click('#ask-actions button:has-text("Handschrift löschen")');
    await toast(page, 'Gelöscht');
    assert.equal((await storedCells(page)).length, 0);
    assert.equal(await prevCells(page), 3);
    assert.equal(await page.inputValue('#text'), 'Liebe Frau Dr. Müller, wegen meiner Diagnose …');
    await page.click('#restore-prev');
    assert.equal((await storedCells(page)).length, 3);

    // Alle Daten löschen: Seite lädt neu, nichts mehr im Browser
    await page.click('#clear-all');
    await Promise.all([
      page.waitForEvent('load'),
      page.click('#ask-actions button:has-text("Alle Daten löschen")'),
    ]);
    await page.waitForSelector('html[data-ready]', { state: 'attached' });
    await toast(page, 'Alle Daten auf diesem Gerät gelöscht.');
    assert.deepEqual(await storage(page), {}, 'kein handschrift.*-Schlüssel mehr');
    assert.equal(await hasDb(page), false, 'IndexedDB „siebwrite“ gelöscht');
    assert.equal(await page.isVisible('#view-schreiben'), true);
    assert.equal(await page.textContent('#count'), '0');
    assert.equal(await page.isVisible('#restore-prev'), false);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(history.state)), /wiped/, 'Meldung nur einmal');
    await page.click('a.step[data-view="setzen"]');
    assert.match(await page.inputValue('#text'), /^Liebe Oma/, 'Beispieltext statt des eigenen');
    assert.equal(await page.isChecked('#paper-lined'), true);
    assert.equal(await page.isChecked('input[name="hand"][value="own"]'), true, 'Einstellungen zurück auf Anfang');

    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Dauerhafter Speicher als Attrappe: Ob Chromium ihn gewährt, hängt an seinen eigenen Regeln.
// granted: Antwort auf persist(); schon: persisted() von Anfang an. Zählt die Bitten, auch über
// Neuladen hinweg (sessionStorage).
async function fakePersist(page, { granted, already = false }) {
  await page.addInitScript(({ granted, already }) => {
    const get = () => JSON.parse(sessionStorage.getItem('__persist') ?? 'null') ?? { calls: 0, on: already };
    const put = (v) => sessionStorage.setItem('__persist', JSON.stringify(v));
    put(get());
    navigator.storage.persisted = async () => get().on;
    navigator.storage.persist = async () => {
      const v = get();
      put({ calls: v.calls + 1, on: v.on || granted });
      return v.on || granted;
    };
  }, { granted, already });
}
const persistCalls = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('__persist')).calls);

// Handschrift direkt in den Speicher legen (wie von einem früheren Besuch): die ersten n Kästchen.
async function seedCells(page, n) {
  const cells = Object.fromEntries(Array.from({ length: n }, (_, i) => [i, [[[0.2, 0.3], [0.5, 0.6], [0.7, 0.4]]]]));
  const packed = JSON.stringify(packProfile({ cells, custom: {} }));
  await page.evaluate((v) => localStorage.setItem('handschrift.profile.v1', v), packed);
  await reloadApp(page);
}
const backupText = (page) => page.textContent('#backup-text');
const backupDot = (page) => page.getAttribute('#backup-text', 'data-state');
const dialogTexts = (page) => page.$$eval('#ask-text p', (ps) => ps.map((p) => p.textContent));
const dialogButtons = (page) => page.$$eval('#ask-actions button', (b) => b.map((x) => x.textContent));
const noDialogFor = async (page, ms) => {
  await page.waitForTimeout(ms);
  assert.equal(await page.isVisible('#ask-dialog'), false, 'keine Erinnerung');
};

for (const device of ['desktop', 'phone']) {
  test(`Sichern (${device}): dauerhafter Speicher, „Zuletzt gesichert“ im Fuß, Erklärung mit ehrlichem Hinweis`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    await fakePersist(page, { granted: false });
    await openApp(page, `${site.url}app/`);
    // Ohne Handschrift: nichts zu sichern, keine Bitte um dauerhaften Speicher
    assert.equal(await page.isHidden('#backup-state'), true);
    assert.equal(await persistCalls(page), 0);

    // Erste Striche: einmal um dauerhaften Speicher bitten, im Fuß steht „nie“ (noch nicht rot)
    await writeCells(page, 2, { pointer: pointerOf(device) });
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__persist')).calls === 1);
    await page.waitForSelector('#backup-state:not([hidden])');
    assert.equal(await backupText(page), 'Zuletzt gesichert: nie');
    assert.equal(await backupDot(page), null);
    assert.equal(await page.locator('#backup-state').evaluate((el) => el.offsetHeight >= 44), true, 'Tippziel');

    // Antippen erklärt: nur in diesem Browser, Safari löscht nach 7 Tagen, noch nie gesichert
    await page.click('#backup-state');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal(await page.textContent('#ask-title'), 'Handschrift sichern');
    const texts = await dialogTexts(page);
    assert.match(texts[0], /nur in diesem Browser.*Safari etwa tut das, wenn du Siebwrite 7 Tage lang nicht öffnest/);
    assert.equal(texts[1], 'Du hast sie noch nie gesichert.');
    const buttons = await dialogButtons(page);
    assert.equal(buttons[0], 'Als Datei sichern');
    assert.equal(buttons.at(-1), 'Schließen');

    // Als Datei sichern: Datei mit beiden Kästchen, danach „heute“ und leuchtender Punkt
    const file = await download(page, '#ask-actions button:has-text("Als Datei sichern")');
    assert.equal(file.name, 'Handschrift-Profil.json');
    assert.equal(Object.keys(JSON.parse(new TextDecoder().decode(file.bytes)).cells).length, 2);
    await toast(page, 'Gesichert');
    assert.equal(await textOf(page, '#backup-text', 'Zuletzt gesichert: heute'), 'Zuletzt gesichert: heute');
    assert.equal(await backupDot(page), 'cloud');
    assert.equal(await page.isVisible('#ask-dialog'), false);

    // Weitergeschrieben: Datum bleibt, Punkt nicht mehr hell, die Erklärung sagt es
    await writeCells(page, 3, { pointer: pointerOf(device) });
    await page.waitForFunction(() => !document.getElementById('backup-text').dataset.state);
    await page.click('#backup-state');
    await page.waitForSelector('#ask-dialog[open]');
    assert.equal((await dialogTexts(page))[1], 'Zuletzt gesichert: heute. Seitdem hast du weitergeschrieben.');
    await page.keyboard.press('Escape');

    // Nach dem Neuladen: Stand bleibt; einmal je Sitzung nachgefragt, der Browser sagte nein
    await reloadApp(page);
    assert.equal(await backupText(page), 'Zuletzt gesichert: heute');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__persist')).calls === 2);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Erinnerung ans Sichern: einmal, sobald die Basis fertig ist; nicht wieder nach dem Neuladen', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await fakePersist(page, { granted: true });
  await openApp(page, `${site.url}app/`);
  // Alles bis aufs letzte Zeichen der Basis schon da (früherer Besuch): keine Erinnerung
  await seedCells(page, FIRST_PASS.length - 1);
  await noDialogFor(page, 2000);
  assert.equal(await backupText(page), 'Zuletzt gesichert: nie');
  assert.equal(await persistCalls(page), 1, 'beim Start gebeten, weil schon geschrieben');

  // Das letzte Zeichen: jetzt kommt die Erinnerung. Der Browser hat dauerhaften Speicher zugesagt.
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await stroke(page, page.locator('#grid .cell:not(.filled) canvas').first(), { pointer: 'touch' });
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Alle Zeichen da. Jetzt sichern?');
  const texts = await dialogTexts(page);
  assert.match(texts[0], /Er hat zugesagt, sie dauerhaft aufzubewahren\. Löschst du die Browserdaten/);
  assert.doesNotMatch(texts.join(' '), /noch nie gesichert/);
  assert.equal((await dialogButtons(page)).at(-1), 'Später');
  assert.equal(await persistCalls(page), 1, 'schon zugesagt: nicht noch einmal gebeten');
  await page.click('#ask-actions button:has-text("Später")');
  // Fertige Basis, nie gesichert: roter Punkt im Fuß
  await page.waitForSelector('#backup-text[data-state="error"]');

  // Nach dem Neuladen keine zweite Erinnerung; der Fuß bleibt rot
  await reloadApp(page);
  await noDialogFor(page, 2000);
  assert.equal(await backupDot(page), 'error');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Erinnerung beim Start für eine schon fertige Basis, aber nicht, wenn ein Link geöffnet wird', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('phone');
  await fakePersist(page, { granted: false });
  await openApp(page, `${site.url}app/#text=${encodeURIComponent('Hallo aus dem Chat')}`);
  await page.evaluate((v) => localStorage.setItem('handschrift.profile.v1', v),
    JSON.stringify(packProfile({ cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.2, 0.3], [0.6, 0.5]]]])), custom: {} })));
  // Mit einem Text-Link: keine Erinnerung
  await openApp(page, `${site.url}app/?text=${encodeURIComponent('Noch ein Text')}`);
  await noDialogFor(page, 2500);

  // Ohne Link: Erinnerung mit dem Hinweis auf Safari
  await openApp(page, `${site.url}app/`);
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Alle Zeichen da. Jetzt sichern?');
  assert.match((await dialogTexts(page))[0], /Safari etwa tut das/);
  // Als Datei sichern zählt; die Erinnerung kommt danach nicht wieder
  await download(page, '#ask-actions button:has-text("Als Datei sichern")');
  await page.waitForSelector('#backup-text[data-state="cloud"]');
  await reloadApp(page);
  await noDialogFor(page, 2500);
  assert.equal(await backupText(page), 'Zuletzt gesichert: heute');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Erinnerung auch, wenn schon mittendrin gesichert wurde; eine geladene fertige Datei zählt als gesichert', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('desktop');
  await fakePersist(page, { granted: false });
  await openApp(page, `${site.url}app/`);
  // Alles bis aufs letzte Zeichen der Basis, und schon einmal als Datei gesichert
  await seedCells(page, FIRST_PASS.length - 1);
  await noDialogFor(page, 1800);
  await download(page, '#export-profile');
  await page.waitForSelector('#backup-text[data-state="cloud"]');
  assert.equal(await backupText(page), 'Zuletzt gesichert: heute');

  // Das letzte Zeichen: Die fertige Basis liegt nur im Browser. Erinnerung, und der Fuß wird rot
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await stroke(page, page.locator('#grid .cell:not(.filled) canvas').first());
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Alle Zeichen da. Jetzt sichern?');
  assert.match((await dialogTexts(page)).join(' '), /Zuletzt gesichert: heute\. Seitdem hast du weitergeschrieben\./);
  await page.click('#ask-actions button:has-text("Später")');
  await page.waitForSelector('#backup-text[data-state="error"]');
  assert.equal(await backupText(page), 'Zuletzt gesichert: heute');

  // Jetzt mit fertiger Basis gesichert: hell, und die Datei taugt fürs nächste Gerät
  const file = await download(page, '#export-profile');
  await page.waitForSelector('#backup-text[data-state="cloud"]');
  assert.deepEqual(errors, []);
  await context.close();

  // Anderer Browser lädt die fertige Datei: Die Handschrift liegt ja als Datei vor. Kein Fenster,
  // im Fuß „gesichert“ statt rot „nie“; auch nicht nach dem Neuladen
  const other = await site.newPage('phone');
  await fakePersist(other.page, { granted: false });
  await openApp(other.page, `${site.url}app/`);
  await other.page.setInputFiles('#import-profile', { name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.bytes) });
  await toast(other.page, `${FIRST_PASS.length} Kästchen geladen`);
  await other.page.waitForSelector('#backup-text[data-state="cloud"]');
  assert.equal(await backupText(other.page), 'Zuletzt gesichert: heute');
  await noDialogFor(other.page, 1500);
  await reloadApp(other.page);
  await noDialogFor(other.page, 2500);
  assert.equal(await backupDot(other.page), 'cloud');
  assert.deepEqual(other.errors, []);
  await other.context.close();
});
