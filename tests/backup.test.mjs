// Daten schützen (src/backup.js), ohne Browser: Wann geht beim Ersetzen etwas verloren, und
// bleibt dann die vorige Handschrift liegen? localStorage bildet eine Map nach.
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

const { loses, readPrevious, keepPrevious, hasLocalData, forgetLocal, PREV_KEY } = await import('../src/backup.js');
const { createProfile } = await import('../src/profile.js');

const stroke = (x) => [[[x, 0.1], [x + 0.1, 0.4]]];
const profile = (cells, custom = {}) => ({ ...createProfile(), cells, custom });

test('Verlust: geänderte oder fehlende Kästchen zählen, neue allein nicht', () => {
  const a = profile({ 0: stroke(0.1), 1: stroke(0.2) }, { '*': stroke(0.3) });
  assert.equal(loses(a, profile({ 0: stroke(0.1), 1: stroke(0.2), 2: stroke(0.5) }, { '*': stroke(0.3) })), false, 'nur dazu');
  assert.equal(loses(a, profile({ 0: stroke(0.1) }, { '*': stroke(0.3) })), true, 'Kästchen 1 fehlt');
  assert.equal(loses(a, profile({ 0: stroke(0.1), 1: stroke(0.9) }, { '*': stroke(0.3) })), true, 'Kästchen 1 anders');
  assert.equal(loses(a, profile({ 0: stroke(0.1), 1: stroke(0.2) })), true, 'eigenes Zeichen fehlt');
  assert.equal(loses(a, createProfile()), true, 'gelöscht');
  assert.equal(loses(createProfile(), a), false, 'leer verliert nichts');
});

test('Vorige Handschrift: bleibt nach dem Ersetzen, Zurückholen tauscht, leer ersetzt nichts', () => {
  localStorage.map.clear();
  const mine = profile({ 0: stroke(0.1), 1: stroke(0.2), 2: stroke(0.3) });
  const theirs = profile({ 0: stroke(0.6), 1: stroke(0.7) });

  // Nur dazu: nichts aufzuheben
  assert.equal(keepPrevious(mine, profile({ ...mine.cells, 5: stroke(0.4) })), false);
  assert.equal(readPrevious(), null);

  // Fremde ersetzt eigene: die eigene bleibt, mit Zeitpunkt und Zahl der Felder
  assert.equal(keepPrevious(mine, theirs, 1234), true);
  const prev = readPrevious();
  assert.equal(prev.count, 3);
  assert.equal(prev.at, 1234);
  assert.equal(loses(prev.profile, mine) || loses(mine, prev.profile), false, 'Striche unverändert');

  // Zurückholen: jetzt ist die fremde die vorige
  assert.equal(keepPrevious(theirs, prev.profile), true);
  assert.equal(readPrevious().count, 2);

  // Aus leerem Stand zurückgeholt (nach „Handschrift löschen“): die vorige steckt im neuen, fällt weg
  keepPrevious(mine, createProfile());
  assert.equal(readPrevious().count, 3);
  assert.equal(keepPrevious(createProfile(), readPrevious().profile), false);
  assert.equal(readPrevious(), null);
  assert.equal(localStorage.getItem(PREV_KEY), null);
});

test('Vorige Handschrift: voller Speicher oder kaputter Eintrag bringt nichts durcheinander', () => {
  localStorage.map.clear();
  localStorage.full = true;
  assert.equal(keepPrevious(profile({ 0: stroke(0.1) }), createProfile()), false);
  localStorage.full = false;
  localStorage.setItem(PREV_KEY, '{kaputt');
  assert.equal(readPrevious(), null);
  localStorage.setItem(PREV_KEY, JSON.stringify({ at: 1, cells: {} }));
  assert.equal(readPrevious(), null, 'leere vorige zählt nicht');
});

test('Alle Daten löschen: alle handschrift.*-Schlüssel, auch künftige, fremde bleiben', () => {
  localStorage.map.clear();
  assert.equal(hasLocalData(), false);
  localStorage.setItem('fremd.v1', 'bleibt');
  assert.equal(hasLocalData(), false, 'fremde Schlüssel zählen nicht');
  for (const k of ['profile.v1', 'profile.prev.v1', 'text.v1', 'settings.v1', 'google.v1', 'sheet.v1', 'irgendwas.v9']) localStorage.setItem(`handschrift.${k}`, '1');
  assert.equal(hasLocalData(), true);
  assert.equal(forgetLocal(), 7);
  assert.deepEqual([...localStorage.map.keys()], ['fremd.v1']);
  assert.equal(hasLocalData(), false);
});
