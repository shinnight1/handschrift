// Mehrere eigene Handschriften auf einem Gerät (R49, src/store.js und src/backup.js), ohne
// Browser: Die Haupt-Handschrift bleibt unter ihrem alten Schlüssel und wird von weiteren nie
// angefasst, jede weitere hat ihren eigenen Schlüssel, ihre eigene vorige und ihren eigenen
// Sicherungsstand. localStorage bildet eine Map nach.
import test from 'node:test';
import assert from 'node:assert/strict';

class FakeStorage {
  constructor() { this.map = new Map(); this.full = false; }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) {
    if (this.full) throw Object.assign(new Error('voll'), { name: 'QuotaExceededError' });
    this.map.set(k, String(v));
  }
  removeItem(k) { this.map.delete(k); }
}
globalThis.localStorage = new FakeStorage();

const { ProfileStore, PROFILE_KEY, HANDS_KEY, MAIN, MAX_HANDS, handKey } = await import('../src/store.js');
const { readPrevious, keepPrevious, readBackup, noteBackup, PREV_KEY, BACKUP_KEY, forgetLocal } = await import('../src/backup.js');
const { createProfile, filledCount, parseProfile, cleanName } = await import('../src/profile.js');
const { handoffLink, readHandoff } = await import('../src/handoff.js');

const stroke = (x) => [[[x, 0.1], [x + 0.1, 0.4]]];
const profile = (cells, custom = {}) => ({ ...createProfile(), cells, custom });
const raw = (key) => localStorage.getItem(key);

test('Ohne weitere Handschrift bleibt alles wie vorher: ein Schlüssel, kein Verzeichnis', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  assert.equal(store.activeId, MAIN);
  store.setCell(0, stroke(0.1));
  assert.deepEqual([...localStorage.map.keys()], [PROFILE_KEY]);
  assert.deepEqual(store.hands, [{ id: MAIN, name: '' }]);
  assert.equal(store.main, store.profile);
});

test('Weitere Handschrift: eigener Schlüssel, die Haupt-Handschrift bleibt unberührt', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  store.setCell(0, stroke(0.1));
  store.setCell(1, stroke(0.2));
  const mainRaw = raw(PROFILE_KEY);

  const id = store.addHand('  Oma \n Erna  ');
  assert.ok(id);
  assert.equal(store.nameOf(id), 'Oma Erna', 'Name in einer Zeile, ohne Ränder');
  assert.equal(store.activeId, MAIN, 'angelegt, aber noch nicht gewählt');
  assert.ok(store.switchTo(id));
  assert.equal(filledCount(store.profile), 0, 'neue Handschrift ist leer');
  store.setCell(0, stroke(0.7));
  store.setCell(5, stroke(0.8));
  store.setCell(0, null);
  assert.equal(raw(PROFILE_KEY), mainRaw, 'Striche in der weiteren ändern die Haupt-Handschrift nicht');
  assert.equal(filledCount(store.main), 2, 'main liefert weiter die Haupt-Handschrift');
  assert.deepEqual(Object.keys(JSON.parse(raw(handKey(id))).cells), ['5']);

  // Ein anderer Tab (neu geladen) sieht dieselbe Wahl und dieselben Kästchen
  const other = new ProfileStore();
  assert.equal(other.activeId, id);
  assert.deepEqual(Object.keys(other.profile.cells), ['5']);
  assert.equal(filledCount(other.main), 2);

  // Zurück zur Haupt-Handschrift
  assert.ok(store.switchTo(MAIN));
  assert.equal(filledCount(store.profile), 2);
  assert.equal(JSON.parse(raw(HANDS_KEY)).active, MAIN);
});

test('Ersetzen einer nicht gewählten Handschrift (Google Drive): nur die Haupt-Handschrift ändert sich', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  store.setCell(0, stroke(0.1));
  const id = store.addHand('Oma');
  store.switchTo(id);
  store.setCell(3, stroke(0.3));
  const omaRaw = raw(handKey(id));

  store.replace(MAIN, profile({ 0: stroke(0.1), 1: stroke(0.2), 2: stroke(0.3) }));
  assert.equal(store.activeId, id, 'die gewählte bleibt gewählt');
  assert.deepEqual(Object.keys(store.profile.cells), ['3'], 'die gewählte bleibt, wie sie ist');
  assert.equal(raw(handKey(id)), omaRaw);
  assert.equal(filledCount(store.main), 3);
  assert.equal(filledCount(new ProfileStore().main), 3, 'auch gespeichert');
  assert.equal(filledCount(store.profileOf(MAIN)), 3);
  assert.equal(filledCount(store.profileOf(id)), 1);
});

test('Löschen und Rückgängig: alles unter dem Präfix geht und kommt zurück, die Haupt-Handschrift nie', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  store.setCell(0, stroke(0.1));
  const keep = store.addHand('Emil');
  const id = store.addHand('Oma');
  store.switchTo(id);
  store.setCell(2, stroke(0.2));
  keepPrevious(profile({ 2: stroke(0.9) }), store.profile, 1000, id);
  noteBackup('abc', { hand: id, at: 2000 });
  const before = new Map(localStorage.map);

  assert.equal(store.removeHand(MAIN), null, 'die Haupt-Handschrift lässt sich nicht löschen');
  const removed = store.removeHand(id);
  assert.ok(removed);
  assert.equal(store.activeId, MAIN, 'war sie gewählt, ist es jetzt die Haupt-Handschrift');
  assert.deepEqual(store.hands.map((h) => h.name), ['', 'Emil']);
  assert.ok(![...localStorage.map.keys()].some((k) => k.includes(id)), 'nichts von ihr bleibt');
  assert.equal(readPrevious(id), null);
  assert.equal(readBackup(id).at, null);
  assert.equal(filledCount(store.main), 1);

  assert.ok(store.restoreHand(removed));
  assert.equal(store.activeId, id, 'wieder gewählt');
  assert.deepEqual(store.hands.map((h) => h.name), ['', 'Emil', 'Oma'], 'an ihrer alten Stelle');
  assert.deepEqual(new Map(localStorage.map), before, 'alles wie vorher');
  assert.ok(store.has(keep));
});

test('Vorige und Sicherungsstand je Handschrift: die der Haupt-Handschrift unter den alten Schlüsseln', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  const id = store.addHand('Oma');
  const mine = profile({ 0: stroke(0.1), 1: stroke(0.2) });
  assert.equal(keepPrevious(mine, createProfile(), 10), true);
  assert.equal(keepPrevious(profile({ 4: stroke(0.4) }), createProfile(), 20, id), true);
  assert.equal(readPrevious().count, 2);
  assert.equal(readPrevious(MAIN).count, 2);
  assert.equal(readPrevious(id).count, 1);
  assert.ok(raw(PREV_KEY));

  noteBackup('main', { at: 100 });
  noteBackup('oma', { at: 200, hand: id });
  assert.equal(readBackup().print, 'main');
  assert.equal(readBackup(id).print, 'oma');
  assert.equal(JSON.parse(raw(BACKUP_KEY)).at, 100, 'Sichern einer weiteren ändert den Stand der Haupt-Handschrift nicht');
});

test('Umbenennen, Grenzen, kaputtes Verzeichnis', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  assert.ok(store.renameHand(MAIN, 'Mama'));
  assert.equal(new ProfileStore().nameOf(MAIN), 'Mama');
  const id = store.addHand('x'.repeat(80));
  assert.equal(store.nameOf(id).length, 40);
  assert.equal(cleanName('a\u0000b\u200Bc'), 'a b c', 'keine Steuerzeichen');

  for (let i = store.list.length; i < MAX_HANDS; i++) assert.ok(store.addHand(`H${i}`));
  assert.equal(store.addHand('zu viel'), null, `höchstens ${MAX_HANDS} weitere`);

  // Speicher voll: nichts halb angelegt
  localStorage.map.clear();
  const full = new ProfileStore();
  localStorage.full = true;
  assert.equal(full.addHand('Oma'), null);
  localStorage.full = false;
  assert.deepEqual(full.hands, [{ id: MAIN, name: '' }]);
  assert.equal(localStorage.length, 0);

  // Kaputtes oder fremdes Verzeichnis: die Haupt-Handschrift gilt
  localStorage.setItem(HANDS_KEY, '{kaputt');
  assert.equal(new ProfileStore().activeId, MAIN);
  localStorage.setItem(HANDS_KEY, JSON.stringify({ active: '__proto__', list: [{ id: '__proto__' }, { id: 'main' }, { id: 'ok1', name: 7 }, { id: 'ok1' }] }));
  const odd = new ProfileStore();
  assert.equal(odd.activeId, MAIN);
  assert.deepEqual(odd.list, [{ id: 'ok1', name: '' }]);
});

test('Sichern und Mitnehmen tragen den Namen, alte Dateien und Links haben keinen', async () => {
  const file = parseProfile(JSON.stringify({ ...createProfile(), cells: { 0: stroke(0.1) }, name: ' Oma ' }));
  assert.equal(file.name, 'Oma');
  assert.equal(parseProfile(JSON.stringify({ ...createProfile(), cells: {} })).name, undefined);
  const link = await handoffLink({ cells: { 0: stroke(0.1) }, custom: {}, text: 'Hallo', settings: {}, name: 'Oma' }, 'https://siebwrite.de/app/');
  const data = await readHandoff(link.slice(link.indexOf('#')));
  assert.equal(data.name, 'Oma');
  const plain = await handoffLink({ cells: { 0: stroke(0.1) }, custom: {}, text: 'Hallo', settings: {} }, 'https://siebwrite.de/app/');
  assert.equal((await readHandoff(plain.slice(plain.indexOf('#')))).name, '');
});

test('Alle Daten löschen nimmt jede Handschrift mit', () => {
  localStorage.map.clear();
  const store = new ProfileStore();
  store.setCell(0, stroke(0.1));
  const id = store.addHand('Oma');
  store.switchTo(id);
  store.setCell(0, stroke(0.2));
  noteBackup('x', { hand: id });
  forgetLocal();
  assert.equal(localStorage.length, 0);
  const fresh = new ProfileStore();
  assert.equal(fresh.activeId, MAIN);
  assert.equal(filledCount(fresh.profile), 0);
});
