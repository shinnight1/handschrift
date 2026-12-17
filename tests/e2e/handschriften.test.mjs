// Browser-Test: mehrere eigene Handschriften auf einem Gerät (R49). Anlegen, schreiben, wechseln,
// umbenennen, löschen und zurückholen; Sichern trägt den Namen; ein Link oder eine Datei mit
// einer anderen Handschrift lässt sich als neue speichern; „Alle Daten löschen“ nimmt alle mit.
// Mit Google (Attrappe, tests/fake-google.mjs): Abgeglichen wird nur die Haupt-Handschrift.
// Weitere anlegen, beschreiben, wechseln oder löschen schreibt nie etwas nach Drive und ersetzt
// die Haupt-Handschrift nicht, auch nicht mitten in einem Abgleich.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, download, lastCopied, storedCells, textOf, settle } from './harness.mjs';
import { fakeGoogle } from '../fake-google.mjs';

const site = await openSite();
const pointerOf = (device) => (device === 'desktop' ? 'mouse' : 'touch');

const storage = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
  .filter((k) => k.startsWith('handschrift.')).sort().map((k) => [k, localStorage.getItem(k)])));
const toast = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
const index = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.hands.v1') ?? 'null'));
// Kästchen einer weiteren Handschrift (nach Namen) im localStorage
const handCells = (page, name) => page.evaluate((n) => {
  const entry = JSON.parse(localStorage.getItem('handschrift.hands.v1')).list.find((h) => h.name === n);
  return entry ? Object.keys(JSON.parse(localStorage.getItem(`handschrift.hand.${entry.id}.v1`)).cells) : null;
}, name);
const tiles = (page) => page.$$eval('#hands label.hand-own', (ls) => ls.map((l) => `${l.querySelector('.hand-name').textContent}${l.querySelector('input').checked ? '*' : ''}`));

async function nameHand(page, name) {
  await page.waitForSelector('#hand-dialog[open]');
  await page.fill('#hand-name', name);
  await page.click('#hand-dialog-ok');
}

for (const device of ['desktop', 'phone']) {
  test(`Mehrere Handschriften (${device}): anlegen, schreiben, wechseln, umbenennen, sichern, löschen`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device);
    const pointer = pointerOf(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 3, { pointer });
    const mainRaw = (await storage(page))['handschrift.profile.v1'];
    assert.equal(await page.isVisible('#hand-now'), false, 'mit einer Handschrift kein Wort davon');
    await page.click('a.step[data-view="setzen"]');
    assert.equal(await page.isVisible('#hand-tools'), false);
    assert.equal(await page.isVisible('#hand-note'), false);

    // Neue Handschrift: ohne Namen und mit einem vergebenen geht es nicht
    await page.click('#hand-new');
    await page.waitForSelector('#hand-dialog[open]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'hand-name', 'Fokus im Namensfeld');
    assert.match(await page.textContent('#hand-dialog-text'), /nur auf diesem Gerät/);
    await nameHand(page, '  ');
    assert.equal(await textOf(page, '#hand-dialog-note', 'Gib der Handschrift einen Namen.'), 'Gib der Handschrift einen Namen.');
    await nameHand(page, 'meine');
    assert.match(await textOf(page, '#hand-dialog-note', /So heißt schon/), /So heißt schon eine Handschrift/);
    await nameHand(page, 'Oma');
    await toast(page, '„Oma“ ist angelegt. Schreib jetzt das Alphabet dafür.');
    await page.waitForSelector('#view-schreiben:not([hidden])');
    assert.equal(await page.textContent('#hand-now'), 'Du schreibst die Handschrift „Oma“. Sie liegt nur auf diesem Gerät.');
    assert.equal(await page.textContent('#count'), '0');

    // In „Oma“ schreiben: die Haupt-Handschrift bleibt, wie sie ist
    await page.waitForSelector('#toast', { state: 'hidden', timeout: 15_000 });
    await writeCells(page, 2, { pointer, shape: 1 });
    assert.deepEqual(await handCells(page, 'Oma'), ['0', '1']);
    assert.equal((await storage(page))['handschrift.profile.v1'], mainRaw, 'Haupt-Handschrift unberührt');

    // Neu laden: „Oma“ ist noch gewählt
    await reloadApp(page);
    assert.equal(await textOf(page, '#count', '2'), '2');
    await page.click('a.step[data-view="setzen"]');
    assert.deepEqual(await tiles(page), ['Meine', 'Oma*']);
    assert.equal(await page.textContent('#hand-note'), '„Oma“ liegt nur auf diesem Gerät.');
    for (const id of ['hand-new', 'hand-rename', 'hand-delete']) {
      const box = await page.locator(`#${id}`).boundingBox();
      assert.ok(box.height >= 44, `${id}: ${box.height}px hoch`);
    }

    // Sichern: die gewählte, mit Namen; ihr Sicherungsstand liegt bei ihr
    const file = await download(page, '#export-profile');
    assert.equal(file.name, 'Handschrift-Profil Oma.json');
    const saved = JSON.parse(new TextDecoder().decode(file.bytes));
    assert.equal(saved.name, 'Oma');
    assert.deepEqual(Object.keys(saved.cells), ['0', '1']);
    const after = await storage(page);
    assert.equal(after['handschrift.backup.v1'], undefined, 'Sicherungsstand der Haupt-Handschrift unberührt');
    assert.ok(Object.keys(after).some((k) => /^handschrift\.hand\.\w+\.backup\.v1$/.test(k)));

    // Wechseln zur Haupt-Handschrift
    await page.click('label:has(input[name="hand"][value="own"])');
    assert.equal(await page.textContent('#hand-note'), 'Deine Handschriften liegen nur auf diesem Gerät. Sichere jede einzeln als Datei.');
    assert.equal(await page.isVisible('#hand-delete'), false, 'die Haupt-Handschrift lässt sich nur leeren');
    await page.click('a.step[data-view="schreiben"]');
    assert.equal(await textOf(page, '#count', '3'), '3');
    assert.equal(await page.textContent('#hand-now'), 'Du schreibst die Handschrift „Meine“.');
    await page.click('a.step[data-view="setzen"]');

    // Umbenennen
    await page.click('label:has(input[value^="own:"])');
    assert.equal(await page.textContent('#hand-rename'), '„Oma“ umbenennen');
    await page.click('#hand-rename');
    await nameHand(page, 'Oma Erna');
    assert.deepEqual(await tiles(page), ['Meine', 'Oma Erna*']);
    assert.equal((await index(page)).list[0].name, 'Oma Erna');

    // Löschen, Rückgängig, wieder löschen
    await page.click('#hand-delete');
    assert.equal(await textOf(page, '#ask-title', '„Oma Erna“ löschen?'), '„Oma Erna“ löschen?');
    assert.match(await page.textContent('#ask-text'), /hat 2 Kästchen und liegt nur auf diesem Gerät/);
    await page.click('#ask-actions button:text-is("Löschen")');
    await toast(page, '„Oma Erna“ gelöscht');
    assert.deepEqual(await tiles(page), ['Meine*']);
    assert.equal(await page.isVisible('#hand-note'), false);
    await page.click('#toast button:has-text("Rückgängig")');
    assert.deepEqual(await tiles(page), ['Meine', 'Oma Erna*']);
    assert.deepEqual(await handCells(page, 'Oma Erna'), ['0', '1']);
    await page.click('#hand-delete');
    await page.click('#ask-actions button:text-is("Löschen")');
    await toast(page, '„Oma Erna“ gelöscht');
    const left = Object.keys(await storage(page));
    assert.ok(!left.some((k) => k.startsWith('handschrift.hand.')), `nichts von ihr bleibt: ${left}`);
    assert.equal((await storage(page))['handschrift.profile.v1'], mainRaw);

    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Mehrere Handschriften: eine neue, leere ist ehrlich leer, zurück geht es mit einem Tipp; Alle Daten löschen nimmt alle mit', { skip: site.skip }, async () => {
  const { page, errors, context } = await site.newPage('ipad');
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'touch' });
  await page.click('a.step[data-view="setzen"]');
  await page.click('#hand-new');
  await nameHand(page, 'Emil');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  // Rückgängig im Hinweis nimmt die leere wieder weg
  await page.click('#toast button:has-text("Rückgängig")');
  assert.equal(await index(page).then((i) => i.list.length), 0);
  assert.equal(await textOf(page, '#count', '2'), '2');

  await page.click('a.step[data-view="setzen"]');
  await page.click('#hand-new');
  await nameHand(page, 'Emil');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await page.click('a.step[data-view="setzen"]');
  await page.waitForSelector('#compose-empty:not([hidden])');
  assert.equal(await page.textContent('#empty-title'), '„Emil“ ist noch leer');
  assert.equal(await page.textContent('#empty-other'), '„Meine“ nehmen');
  await page.click('#empty-other');
  await page.waitForSelector('#compose:not([hidden])');
  assert.deepEqual(await tiles(page), ['Meine*', 'Emil']);
  assert.ok(await page.locator('label:has(input[value^="own:"])').evaluate((el) => el.classList.contains('is-empty')), '„noch leer“ an der Karte');

  // „Was soll weg?“ sagt, dass alle Handschriften gehen
  await page.click('#clear-all');
  assert.match(await textOf(page, '#ask-text', /alle Handschriften/), /alle Handschriften samt Kopien/);
  await Promise.all([page.waitForEvent('load'), page.click('#ask-actions button:has-text("Alle Daten löschen")')]);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.deepEqual(await storage(page), {});
  await page.click('a.step[data-view="setzen"]');
  assert.deepEqual(await tiles(page), ['Meine*']);
  assert.deepEqual(errors, []);
  await context.close();
});

// Gerät A: Haupt-Handschrift „Lea“ mit `cells` Kästchen; Mitnehmen-Link und Datei
async function fromLea(cells, text) {
  const a = await site.newPage('desktop');
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, cells);
  await a.page.click('a.step[data-view="setzen"]');
  // Mit einer weiteren Handschrift lässt sich auch die Haupt-Handschrift umbenennen
  await a.page.click('#hand-new');
  await nameHand(a.page, 'Tmp');
  await a.page.waitForSelector('#view-schreiben:not([hidden])');
  await a.page.click('a.step[data-view="setzen"]');
  await a.page.click('#empty-other');
  await a.page.click('#hand-rename');
  await nameHand(a.page, 'Lea');
  await a.page.fill('#text', text);
  await a.page.click('#share-profile');
  const link = await lastCopied(a.page);
  const file = await download(a.page, '#export-profile');
  assert.equal(file.name, 'Handschrift-Profil Lea.json');
  assert.deepEqual(a.errors, []);
  await a.context.close();
  return { link, upload: { name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.bytes) } };
}

for (const device of ['desktop', 'phone']) {
  test(`Link und Datei mit anderer Handschrift (${device}): als neue Handschrift speichern, dann gehört der Link zu ihr`, { skip: site.skip }, async () => {
    const { link, upload } = await fromLea(4, 'Von Lea');
    const { page, errors, context } = await site.newPage(device);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 3, { pointer: pointerOf(device), shape: 1 });
    await page.click('a.step[data-view="setzen"]');
    await page.fill('#text', 'Mein Brief');
    const mainRaw = (await storage(page))['handschrift.profile.v1'];

    // Link: als neue Handschrift speichern, der Name aus dem Link steht schon da
    await page.goto(link);
    await page.waitForSelector('#goodnotes-result[data-state="ask"]');
    assert.match(await page.textContent('#goodnotes-result'), /Willst du sie als neue Handschrift speichern oder deine ersetzen\?/);
    for (const h of await page.$$eval('#goodnotes-result button', (b) => b.map((x) => x.offsetHeight))) assert.ok(h >= 44, `Knopf ${h}px hoch`);
    await page.click('#goodnotes-result button:has-text("Als neue Handschrift speichern")');
    await page.waitForSelector('#hand-dialog[open]');
    assert.equal(await page.inputValue('#hand-name'), 'Lea');
    // Abbrechen: alles bleibt, die Frage steht noch
    await page.click('#hand-dialog-cancel');
    assert.equal(await page.getAttribute('#goodnotes-result', 'data-state'), 'ask');
    assert.equal(await index(page), null);
    await page.click('#goodnotes-result button:has-text("Als neue Handschrift speichern")');
    await page.click('#hand-dialog-ok');
    await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
    assert.match(await textOf(page, '#goodnotes-result', /Lea/), /„Lea“ ist als neue Handschrift gespeichert und gewählt \(4 Kästchen\)\. Deine bisherige bleibt\./);
    assert.deepEqual((await handCells(page, 'Lea')).length, 4);
    assert.equal((await storage(page))['handschrift.profile.v1'], mainRaw, 'eigene Handschrift unberührt');
    assert.equal(await page.inputValue('#text'), 'Von Lea');
    assert.deepEqual(await tiles(page), ['Meine', 'Lea*']);
    // Rückgängig: die neue ist wieder weg, die eigene gewählt, der Text zurück
    await page.click('#toast button:has-text("Rückgängig")');
    await page.waitForFunction(() => document.getElementById('text').value === 'Mein Brief');
    assert.deepEqual(await tiles(page), ['Meine*']);
    assert.equal((await index(page)).list.length, 0);

    // Noch einmal als neue, dann denselben Link mit der eigenen gewählt: Er gehört zu „Lea“
    await page.goto(`${site.url}app/#schreiben`);
    await page.goto(link);
    await page.click('#goodnotes-result button:has-text("Als neue Handschrift speichern")');
    await page.click('#hand-dialog-ok');
    await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.goto(`${site.url}app/#schreiben`);
    await page.goto(link);
    await page.waitForFunction(() => document.getElementById('goodnotes-result').dataset.state === 'ok');
    assert.match(await page.textContent('#goodnotes-result'), /Der Link gehört zur Handschrift „Lea“\. Sie ist jetzt gewählt und hat 4 Kästchen\./);
    assert.deepEqual(await tiles(page), ['Meine', 'Lea*']);
    assert.equal((await index(page)).list.length, 1, 'keine zweite „Lea“');

    // Datei mit der eigenen gewählt: fragt, „Als neue speichern“ nimmt den Namen aus der Datei
    await page.click('label:has(input[name="hand"][value="own"])');
    await page.setInputFiles('#import-profile', upload);
    // Die Datei gehört zu „Lea“, die es schon gibt: kein Fenster, sie wird gewählt
    await toast(page, 'Die Datei gehört zur Handschrift „Lea“: 4 Kästchen geladen.');
    assert.deepEqual(await tiles(page), ['Meine', 'Lea*']);
    // Ohne „Lea“ fragt Laden
    await page.click('#hand-delete');
    await page.click('#ask-actions button:text-is("Löschen")');
    await page.setInputFiles('#import-profile', upload);
    await page.waitForSelector('#ask-dialog[open]');
    assert.deepEqual(await page.$$eval('#ask-actions button', (b) => b.map((x) => x.textContent)), ['Als neue Handschrift speichern', 'Meine ersetzen', 'Meine behalten']);
    await page.click('#ask-actions button:has-text("Als neue Handschrift speichern")');
    await page.waitForSelector('#hand-dialog[open]');
    assert.equal(await page.inputValue('#hand-name'), 'Lea');
    await page.click('#hand-dialog-ok');
    await toast(page, '„Lea“ ist gespeichert und gewählt (4 Kästchen).');
    assert.equal((await handCells(page, 'Lea')).length, 4);
    assert.equal((await storage(page))['handschrift.profile.v1'], mainRaw);

    assert.deepEqual(errors, []);
    await context.close();
  });
}

// ---------- Google: nur die Haupt-Handschrift ----------

function fakeDrive() {
  const google = fakeGoogle();
  const drive = google.drive;
  drive.install = (context) => google.install(context);
  return drive;
}
async function signIn(page) {
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-dialog[open]');
  await page.waitForSelector('#cloud-connect:not([disabled])');
  await page.click('#cloud-connect');
  await page.waitForSelector('#cloud-btn.is-on');
}
const until = async (check, what, seconds = 10) => {
  for (let i = 0; i < seconds * 10; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`nicht eingetreten: ${what}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const patches = (drive) => drive.requests.filter((r) => r.startsWith('PATCH') || r.startsWith('POST')).length;

test('Google Drive: Weitere Handschriften anlegen, beschreiben, wechseln und löschen schreibt nichts nach Drive', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  await until(async () => (await page.getAttribute('#cloud-btn', 'data-state')) === 'cloud', 'abgeglichen');
  const inDrive = drive.text();
  const writes = patches(drive);

  // Anlegen und beschreiben
  await page.click('a.step[data-view="setzen"]');
  await page.click('#hand-new');
  assert.match(await page.textContent('#hand-dialog-text'), /mit Google abgeglichen wird nur „Meine“/);
  await nameHand(page, 'Oma');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 15_000 });
  await writeCells(page, 5, { shape: 1 });
  await sleep(3500); // länger als die Pause vor dem Abgleich (2 s)
  assert.equal(drive.text(), inDrive, 'Oma kommt nicht nach Drive');
  assert.equal(patches(drive), writes);
  assert.equal(await page.getAttribute('#cloud-btn', 'data-state'), 'cloud', 'die Haupt-Handschrift bleibt abgeglichen');

  // Ehrlich: was abgeglichen wird
  await page.click('a.step[data-view="setzen"]');
  assert.equal(await page.textContent('#hand-note'), '„Oma“ liegt nur auf diesem Gerät. Mit Google abgeglichen wird nur „Meine“.');
  await page.click('#cloud-btn');
  assert.equal(await textOf(page, '#cloud-hands', /nur „Meine“/), 'Mit Google abgeglichen wird nur „Meine“. Deine anderen Handschriften liegen nur auf diesem Gerät.');
  await page.click('#cloud-close');
  // Sichern erinnert nicht an Google, wenn die gewählte gar nicht dorthin kommt
  await page.click('#backup-state');
  const backupText = await page.textContent('#ask-text');
  assert.match(backupText, /Mit Google abgeglichen wird nur „Meine“\. „Oma“ liegt nur in diesem Browser\./);
  assert.doesNotMatch(backupText, /Jede Änderung landet/);
  await page.click('#ask-actions button:has-text("Schließen")');

  // Wechseln, umbenennen, zurück, löschen: nichts davon geht nach Drive
  await page.click('label:has(input[name="hand"][value="own"])');
  await page.click('label:has(input[value^="own:"])');
  await page.click('#hand-rename');
  await nameHand(page, 'Omi');
  await page.click('label:has(input[name="hand"][value="own"])');
  assert.equal(await page.textContent('#hand-note'), '„Meine“ wird mit Google abgeglichen. Deine anderen Handschriften liegen nur auf diesem Gerät.');
  await page.click('label:has(input[value^="own:"])');
  await page.click('#hand-delete');
  await page.click('#ask-actions button:text-is("Löschen")');
  await sleep(3000);
  assert.equal(drive.text(), inDrive);
  assert.equal(patches(drive), writes);
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2']);

  // „Handschrift löschen“ mit einer weiteren gewählt: kein Wort von Drive, Drive bleibt
  await page.click('#hand-new');
  await nameHand(page, 'Paula');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 15_000 });
  await writeCells(page, 1, { shape: 1 });
  await page.click('#clear-all');
  assert.doesNotMatch(await textOf(page, '#ask-text', /Paula/), /auch in Google Drive/);
  await page.click('#ask-actions button:has-text("Handschrift löschen")');
  await sleep(3000);
  assert.equal(drive.text(), inDrive);
  assert.equal(patches(drive), writes);

  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Mitten im Abgleich eine weitere gewählt und beschrieben: Drive bekommt nur die Haupt-Handschrift, keine wird ersetzt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await page.click('a.step[data-view="setzen"]');
  await page.click('#hand-new');
  await nameHand(page, 'Oma');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await page.waitForSelector('#toast', { state: 'hidden', timeout: 15_000 });
  await writeCells(page, 2, { shape: 1 });
  await page.click('a.step[data-view="setzen"]');
  await page.click('label:has(input[name="hand"][value="own"])');
  await signIn(page);
  await until(() => drive.cells().length === 3, 'Haupt-Handschrift hochgeladen');
  await until(async () => (await page.getAttribute('#cloud-btn', 'data-state')) === 'cloud', 'abgeglichen');
  assert.deepEqual(drive.cells(), ['0', '1', '2'], 'nur die Haupt-Handschrift in Drive');

  // Ein anderes Gerät legt Kästchen 51 dazu. Hier kommt Kästchen 4 dazu; genau während der
  // Abgleich danach liest, wird „Oma“ gewählt und beschrieben, und gleich noch eine angelegt.
  const data = JSON.parse(drive.text());
  data.cells['50'] = '0.2,-0.3 0.6,-0.1';
  drive.put(JSON.stringify(data));
  let switched = false;
  let failed = null;
  drive.afterRead = async () => { try { await during(); } catch (e) { failed = e; } };
  const during = async () => {
    await page.click('a.step[data-view="setzen"]');
    await page.click('label:has(input[value^="own:"])');
    await page.click('a.step[data-view="schreiben"]');
    await writeCells(page, 3, { shape: 1 });
    await page.click('a.step[data-view="setzen"]');
    await page.click('#hand-new');
    await nameHand(page, 'Emil');
    switched = true;
  };
  await page.click('a.step[data-view="schreiben"]');
  await writeCells(page, 4);
  await until(() => switched || failed, 'mitten im Abgleich gewechselt', 40); // Klicks und Striche im Abgleich
  if (failed) throw failed;
  await toast(page, '„Meine“ hat einen neuen Stand aus Google Drive.');
  await until(() => drive.cells().length === 5, 'Kästchen 4 in Drive');
  assert.deepEqual(drive.cells().sort(), ['0', '1', '2', '3', '50'], 'Drive: Haupt-Handschrift von hier und vom anderen Gerät');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '50'], 'die Haupt-Handschrift hier hat beides');
  assert.deepEqual((await handCells(page, 'Oma')).sort(), ['0', '1', '2'], '„Oma“ bleibt, wie sie ist');
  assert.deepEqual(await handCells(page, 'Emil'), []);
  assert.equal(await page.textContent('#hand-now'), 'Du schreibst die Handschrift „Emil“. Sie liegt nur auf diesem Gerät.', 'gewählt bleibt, was gewählt wurde');
  await until(async () => (await page.getAttribute('#cloud-btn', 'data-state')) === 'cloud', 'wieder abgeglichen');
  await sleep(2500);
  assert.deepEqual(drive.cells().sort(), ['0', '1', '2', '3', '50'], 'auch danach nichts von „Oma“ oder „Emil“');

  // Nach dem Neuladen: „Emil“ gewählt, die Haupt-Handschrift mit dem Stand aus Drive
  await reloadApp(page);
  assert.equal(await textOf(page, '#count', '0'), '0');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '50']);

  assert.deepEqual(errors, []);
  await context.close();
});
