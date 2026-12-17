// Mehrere Arbeitsblätter (src/sheetlist.js), ohne Browser: Liste der gespeicherten Blätter, das
// offene, Felder je Blatt, Löschen mit Rückgängig, Aufräumen und das Format von früher.
// localStorage bildet eine Map nach.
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
  LIST_KEY, OLD_FIELDS_KEY, fieldsKey, readList, isStored, noteSheet, setCurrent, dropSheet, restoreEntry,
  readFields, writeFields, fieldStats, dropOrphanFields, readOldFields, dropOldFields,
} = await import('../src/sheetlist.js');
const { forgetLocal } = await import('../src/backup.js');

const sheet = (id, name, pages = 1) => ({ id, name, pages: Array.from({ length: pages }, () => ({})) });

test('Liste: neuestes zuerst, das offene, wieder nach vorn', () => {
  localStorage.map.clear();
  assert.deepEqual(readList(), { current: null, list: [] });
  assert.ok(noteSheet(sheet('mathe', 'Mathe', 2), { now: 100 }));
  assert.ok(noteSheet(sheet('deutsch', 'Deutsch'), { now: 200 }));
  let state = readList();
  assert.equal(state.current, 'deutsch');
  assert.deepEqual(state.list.map((e) => [e.id, e.name, e.pages, e.at]), [['deutsch', 'Deutsch', 1, 200], ['mathe', 'Mathe', 2, 100]]);
  assert.ok(isStored('mathe'));
  assert.equal(isStored('bio'), false);

  setCurrent('mathe', 300);
  state = readList();
  assert.equal(state.current, 'mathe');
  assert.deepEqual(state.list.map((e) => e.id), ['mathe', 'deutsch'], 'das geöffnete rückt nach vorn');
  setCurrent('gibtsnicht', 400);
  assert.equal(readList().current, null, 'unbekannte Id: kein offenes Blatt');

  // Ein Blatt nicht als offenes aufnehmen (Rückgängig beim Löschen aus der Liste), mit altem Platz
  setCurrent('mathe', 500);
  noteSheet(sheet('bio', 'Bio'), { at: 50, current: false });
  state = readList();
  assert.equal(state.current, 'mathe');
  assert.deepEqual(state.list.map((e) => e.id), ['mathe', 'deutsch', 'bio']);
});

test('Liste: Unsinn im Speicher fällt weg', () => {
  localStorage.map.clear();
  localStorage.setItem(LIST_KEY, JSON.stringify({
    current: 'x/../y',
    list: [{ id: 'gut', name: 'Gut', pages: 3, at: 5 }, { id: 'gut', name: 'doppelt' }, { id: 'x/../y' }, null, { id: 'ohne', pages: -1 }],
  }));
  assert.deepEqual(readList(), {
    current: null,
    list: [{ id: 'gut', name: 'Gut', pages: 3, at: 5 }, { id: 'ohne', name: '', pages: 1, at: 0 }],
  });
  localStorage.setItem(LIST_KEY, '{kaputt');
  assert.deepEqual(readList(), { current: null, list: [] });
});

test('Felder je Blatt, Stand für die Liste, Löschen und Rückgängig', () => {
  localStorage.map.clear();
  noteSheet(sheet('mathe', 'Mathe'), { now: 1 });
  noteSheet(sheet('deutsch', 'Deutsch'), { now: 2 });
  writeFields('mathe', [{ id: 'a', text: '42' }, { id: 'b', text: '  ' }, { id: 'c', text: 'x²' }]);
  writeFields('deutsch', [{ id: 'a', text: 'Satz' }]);
  assert.deepEqual(fieldStats('mathe'), { total: 3, filled: 2 });
  assert.deepEqual(fieldStats('bio'), { total: 0, filled: 0 });

  const dropped = dropSheet('deutsch');
  assert.equal(dropped.current, true);
  assert.deepEqual(dropped.fields, [{ id: 'a', text: 'Satz' }]);
  assert.equal(readFields('deutsch'), null, 'die Felder sind mit weg');
  assert.deepEqual(readList(), { current: null, list: [{ id: 'mathe', name: 'Mathe', pages: 1, at: 1 }] });
  assert.ok(restoreEntry(dropped));
  assert.equal(readList().current, 'deutsch');
  assert.deepEqual(readList().list.map((e) => e.id), ['deutsch', 'mathe'], 'alter Platz');
  assert.deepEqual(readFields('deutsch'), [{ id: 'a', text: 'Satz' }]);
  assert.equal(dropSheet('gibtsnicht'), null);
});

test('Aufräumen: Felder ohne Blatt in der Liste fallen weg', () => {
  localStorage.map.clear();
  noteSheet(sheet('mathe', 'Mathe'));
  writeFields('mathe', []);
  writeFields('verwaist', [{ id: 'a', text: 'weg' }]);
  localStorage.setItem('handschrift.profile.v1', '{}');
  assert.equal(dropOrphanFields(), 1);
  assert.deepEqual([...localStorage.map.keys()].sort(), ['handschrift.fields.v1.mathe', 'handschrift.profile.v1', LIST_KEY].sort());
});

test('Format von früher (ein Blatt): Felder lesen, dann weg', () => {
  localStorage.map.clear();
  assert.equal(readOldFields(), null);
  localStorage.setItem(OLD_FIELDS_KEY, JSON.stringify({ id: 'alt12345', fields: [{ id: 'f', text: 'Antwort' }] }));
  assert.deepEqual(readOldFields(), { id: 'alt12345', fields: [{ id: 'f', text: 'Antwort' }] });
  localStorage.setItem(OLD_FIELDS_KEY, JSON.stringify({ id: 'alt', fields: 'kaputt' }));
  assert.equal(readOldFields(), null);
  dropOldFields();
  assert.equal(localStorage.getItem(OLD_FIELDS_KEY), null);
});

test('Alle Daten löschen erfasst Liste und Felder aller Blätter', () => {
  localStorage.map.clear();
  noteSheet(sheet('mathe', 'Mathe'));
  noteSheet(sheet('deutsch', 'Deutsch'));
  writeFields('mathe', [{ id: 'a', text: '42' }]);
  writeFields('deutsch', []);
  assert.ok(fieldsKey('mathe').startsWith('handschrift.') && LIST_KEY.startsWith('handschrift.'));
  assert.equal(forgetLocal(), 3);
  assert.equal(localStorage.length, 0);
});

test('Voller Speicher: noteSheet meldet es, die Liste bleibt, wie sie war', () => {
  localStorage.map.clear();
  noteSheet(sheet('mathe', 'Mathe'));
  localStorage.full = true;
  assert.equal(noteSheet(sheet('deutsch', 'Deutsch')), false);
  assert.equal(writeFields('mathe', []), false);
  localStorage.full = false;
  assert.deepEqual(readList().list.map((e) => e.id), ['mathe']);
});
