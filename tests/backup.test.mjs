// Daten schützen (src/backup.js), ohne Browser: Wann geht beim Ersetzen etwas verloren, und
// bleibt dann die vorige Handschrift liegen? Wann gilt sie als gesichert, und wann erinnert die
// App ans Sichern? localStorage bildet eine Map nach.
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

const {
  loses, readPrevious, keepPrevious, hasLocalData, forgetLocal, PREV_KEY,
  BACKUP_KEY, readBackup, noteBackup, noteReminded, backupState, wantsReminder,
  WIPE_KEY, announceWipe,
} = await import('../src/backup.js');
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

test('Alle Daten löschen: der Hinweis an die anderen Tabs geht als Letztes', () => {
  localStorage.map.clear();
  // Zuerst gesetzt: Andere Tabs speichern ab da nichts mehr
  announceWipe(true, 42);
  assert.deepEqual(JSON.parse(localStorage.getItem(WIPE_KEY)), { at: 42, google: true });
  assert.ok(WIPE_KEY.startsWith('handschrift.'), 'zählt zu den Daten der App');
  for (const k of ['profile.v1', 'google.v1', 'text.v1']) localStorage.setItem(`handschrift.${k}`, '1');
  // Zuletzt entfernt: Erst dann laden die anderen Tabs neu, und es ist schon alles weg
  const removed = [];
  localStorage.removeItem = function removeItem(k) { removed.push(k); this.map.delete(k); };
  try {
    assert.equal(forgetLocal(), 4);
  } finally {
    delete localStorage.removeItem;
  }
  assert.equal(removed.at(-1), WIPE_KEY);
  assert.equal(hasLocalData(), false);
});

test('Zuletzt gesichert: Datei und Google Drive zählen, der jüngere Zeitpunkt gilt', () => {
  localStorage.map.clear();
  assert.deepEqual(readBackup(), { at: null, print: null, basisAt: null, reminded: null }, 'nie gesichert');
  const never = backupState({ file: readBackup(), cloud: null, print: 'abc', basisDone: false });
  assert.deepEqual(never, { at: null, current: false, state: '' }, 'unfertige Basis: kein Alarm');
  assert.equal(backupState({ file: readBackup(), cloud: null, print: 'abc', basisDone: true }).state, 'error', 'fertige Basis nur hier: rot');

  assert.equal(noteBackup('abc', { basisDone: true, at: 5000 }), true);
  assert.deepEqual(readBackup(), { at: 5000, print: 'abc', basisAt: 5000, reminded: 5000 }, 'Sichern erledigt auch die Erinnerung');
  assert.deepEqual(backupState({ file: readBackup(), cloud: null, print: 'abc', basisDone: true }), { at: 5000, current: true, state: 'cloud' });
  // Danach weitergeschrieben: Zeitpunkt bleibt, aber nicht mehr aktuell und nicht rot
  assert.deepEqual(backupState({ file: readBackup(), cloud: null, print: 'xyz', basisDone: true }), { at: 5000, current: false, state: '' });
  // Google Drive später und mit dem jetzigen Stand
  assert.deepEqual(backupState({ file: readBackup(), cloud: { at: 9000, print: 'xyz' }, print: 'xyz', basisDone: true }), { at: 9000, current: true, state: 'cloud' });
  // Google ohne gelungenen Abgleich zählt nicht
  assert.deepEqual(backupState({ file: { at: null, print: null }, cloud: { at: null, print: 'xyz' }, print: 'xyz', basisDone: true }), { at: null, current: false, state: 'error' });
  // Ein zweites Sichern behält den Zeitpunkt der ersten Erinnerung
  noteBackup('xyz', { basisDone: true, at: 7000 });
  assert.deepEqual(readBackup(), { at: 7000, print: 'xyz', basisAt: 7000, reminded: 5000 });
  // Eine ältere Datei geladen: der Stand gilt als gesichert, das spätere Datum bleibt
  noteBackup('alt', { basisDone: true, at: 3000 });
  assert.deepEqual(readBackup(), { at: 7000, print: 'alt', basisAt: 7000, reminded: 5000 });
});

test('Zuletzt gesichert: mittendrin gesichert, dann die Basis fertig geschrieben: rot und eine Erinnerung', () => {
  localStorage.map.clear();
  // 86 von 87 Zeichen als Datei gesichert: das zählt als gesichert, aber nicht als Erinnerung
  noteBackup('fast', { basisDone: false, at: 1000 });
  assert.deepEqual(readBackup(), { at: 1000, print: 'fast', basisAt: null, reminded: null });
  assert.deepEqual(backupState({ file: readBackup(), cloud: null, print: 'fast', basisDone: false }), { at: 1000, current: true, state: 'cloud' });
  // Das letzte Zeichen: die fertige Basis liegt nur hier. Rot, und die Erinnerung kommt
  assert.deepEqual(backupState({ file: readBackup(), cloud: null, print: 'fertig', basisDone: true }), { at: 1000, current: false, state: 'error' });
  assert.equal(wantsReminder({ basisDone: true, inCloud: false, file: readBackup(), print: 'fertig' }), true);
  // Fertig gesichert: nicht mehr rot, auch nicht nach weiteren Varianten
  noteBackup('fertig', { basisDone: true, at: 2000 });
  assert.equal(backupState({ file: readBackup(), cloud: null, print: 'fertig', basisDone: true }).state, 'cloud');
  assert.equal(backupState({ file: readBackup(), cloud: null, print: 'mehr', basisDone: true }).state, '');
  assert.equal(wantsReminder({ basisDone: true, inCloud: false, file: readBackup(), print: 'mehr' }), false);
  // Mit Google abgeglichen zählt wie gesichert
  localStorage.map.clear();
  assert.equal(backupState({ file: readBackup(), cloud: { at: 500, print: 'x' }, print: 'y', basisDone: true }).state, '');
});

test('Erinnerung ans Sichern: einmal, nur mit fertiger Basis, nicht schon in Google Drive, nicht schon gesichert', () => {
  localStorage.map.clear();
  const ask = (o) => wantsReminder({ basisDone: true, inCloud: false, file: readBackup(), print: 'abc', ...o });
  assert.equal(ask(), true);
  assert.equal(ask({ basisDone: false }), false, 'Basis noch nicht fertig');
  assert.equal(ask({ inCloud: true }), false, 'mit Google: gleicht gerade ab oder liegt schon in Drive');
  noteReminded(100);
  assert.equal(ask(), false, 'schon erinnert');
  localStorage.map.clear();
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: 1, print: 'abc' }));
  assert.equal(ask(), false, 'genau dieser Stand ist gesichert');
  assert.equal(ask({ print: 'neu' }), true, 'älterer Stand gesichert, noch nicht erinnert');
  // Kaputter Eintrag oder voller Speicher: wie nie gesichert, kein Fehler
  localStorage.setItem(BACKUP_KEY, '{kaputt');
  assert.deepEqual(readBackup(), { at: null, print: null, basisAt: null, reminded: null });
  localStorage.full = true;
  assert.equal(noteReminded(), false);
  localStorage.full = false;
  // „Alle Daten löschen“ nimmt den Eintrag mit
  noteBackup('abc');
  forgetLocal();
  assert.equal(localStorage.getItem(BACKUP_KEY), null);
});
