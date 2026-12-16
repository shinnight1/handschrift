// Abgleich mit Google Drive ohne Browser: Geräte gleichen über die echte drive.js mit einer
// Drive-Attrappe (fake-google.mjs) ab. Jedes Gerät hebt wie cloud.js den abgeglichenen Stand auf
// (Basis). Die Szenarien stammen aus den Funden zum Abgleich: Korrektur zurückgedreht, Gelöschtes
// kommt zurück, fremde oder alte Handschrift beim Anmelden, gleichzeitiger Abgleich, kaputte
// oder neuere Kopie, Anzeige nach Token-Ablauf.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createProfile } from '../src/profile.js';
import { serialize, deserialize, hashText, fingerprint, mergeThree, contains, changes, syncProfile } from '../src/sync.js';
import { appFile } from '../src/drive.js';
import { syncStatus, whenLabel } from '../src/cloud.js';
import { fakeGoogle, TOKEN } from './fake-google.mjs';

// Ein Kästchen mit Kennung: gleiche Kennung, gleiche Striche.
const ink = (tag) => [[[0.1, -0.1], [0.2, -0.2]], [[0.3, -tag / 1000], [0.4, -0.05]]];
const tagOf = (strokes) => (strokes ? Math.round(-strokes[1][0][1] * 1000) : null);

/** Ein Gerät mit eigenem Speicher: Profil, Fingerabdruck und Text des letzten Abgleichs, Datei-ID. */
class Device {
  constructor(google, token = TOKEN) {
    this.google = google;
    this.token = token;
    this.profile = createProfile();
    this.print = null;
    this.baseText = null;
    this.fileId = null;
  }
  set(k, tag) { this.profile = { ...this.profile, cells: { ...this.profile.cells, [k]: ink(tag) } }; }
  clear(k) { const cells = { ...this.profile.cells }; delete cells[k]; this.profile = { ...this.profile, cells }; }
  fill(n, tag) { for (let k = 0; k < n; k++) this.set(k, tag); }
  tag(k) { return tagOf(this.profile.cells[k]); }
  get count() { return Object.keys(this.profile.cells).length; }
  remote() { return appFile(this.token, this.fileId, (id) => { this.fileId = id; }); }
  // Wie cloud.js: Basis nur, wenn sie zum Fingerabdruck passt; nach 'ask' bleibt alles, wie es ist.
  async sync(prefer = null, remote = this.remote()) {
    const base = this.baseText && hashText(this.baseText) === this.print ? deserialize(this.baseText) : null;
    const res = await syncProfile({ local: this.profile, base, basePrint: this.print, prefer, remote });
    if (res.action !== 'ask') {
      if (res.profile) this.profile = res.profile;
      this.print = res.base;
      this.baseText = res.text;
    }
    return res;
  }
}

// Kästchen-Kennungen in Drive
const driveTag = (drive, k) => tagOf(deserialize(drive.text()).cells[k]);

let google;
test.beforeEach(() => {
  google = fakeGoogle();
  globalThis.fetch = google.fetch;
});

test('APP-02: Eine Korrektur auf dem einen Gerät dreht das andere mit altem Stand nicht zurück', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(87, 1);
  assert.equal((await a.sync()).action, 'upload');
  assert.equal((await b.sync()).action, 'download');

  // A schreibt „a“ (Kästchen 0) neu und gleicht ab
  a.set(0, 2);
  assert.equal((await a.sync()).action, 'upload');
  // B hatte kein Token: schreibt auf dem alten Stand eine Variante und gleicht erst dann ab
  b.set(100, 1);
  const res = await b.sync();
  assert.equal(res.action, 'merge');
  assert.equal(b.tag(0), 2, 'B bekommt die Korrektur');
  assert.equal(driveTag(google.drive, 0), 2, 'Drive behält die Korrektur');
  assert.equal(driveTag(google.drive, 100), 1, 'und hat die Variante von B');
  assert.deepEqual(changes(a.profile, res.profile), { added: 1, changed: 0, removed: 0 });

  // A gleicht wieder ab: Korrektur bleibt, Variante kommt dazu
  assert.equal((await a.sync()).action, 'download');
  assert.equal(a.tag(0), 2);
  assert.equal(a.tag(100), 1);
});

test('APP-02: Beide ändern dasselbe Kästchen: dieses Gerät gewinnt, Schreiben schlägt Löschen', async () => {
  const base = { ...createProfile(), cells: { 0: ink(1), 1: ink(1), 2: ink(1) } };
  const local = { ...createProfile(), cells: { 0: ink(2), 2: ink(1) } }; // 0 neu, 1 gelöscht
  const theirs = { ...createProfile(), cells: { 0: ink(3), 1: ink(3) } }; // 0 und 1 neu, 2 gelöscht
  const merged = mergeThree(base, local, theirs);
  assert.equal(tagOf(merged.cells[0]), 2, 'beide geändert: dieses Gerät');
  assert.equal(tagOf(merged.cells[1]), 3, 'hier gelöscht, dort neu geschrieben: das Geschriebene bleibt');
  assert.equal(merged.cells[2], undefined, 'dort gelöscht, hier unverändert: gelöscht');
  // Eigene Zeichen genauso
  const m2 = mergeThree({ ...createProfile(), custom: { '*': ink(1) } }, { ...createProfile(), custom: { '*': ink(1) } }, createProfile());
  assert.deepEqual(m2.custom, {});
});

test('APP-03: „Handschrift löschen“ auf A kommt auf B an, auch wenn B vorher etwas schreibt', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(87, 1);
  await a.sync();
  await b.sync();
  a.profile = createProfile(); // Handschrift löschen
  assert.equal((await a.sync()).action, 'upload');
  assert.deepEqual(google.drive.cells(), []);

  b.set(5, 3); // B ändert ein Kästchen, bevor es abgleicht
  assert.equal((await b.sync()).action, 'merge');
  assert.equal(b.count, 1, 'nur das neu geschriebene Kästchen bleibt');
  assert.equal(b.tag(5), 3);
  await a.sync();
  assert.equal(a.count, 1, 'auf A kommen die gelöschten Kästchen nicht zurück');
});

test('APP-03: Ein geleertes Kästchen (×) bleibt leer, wenn das andere Gerät woanders schreibt', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(87, 1);
  await a.sync();
  await b.sync();
  a.clear(10);
  await a.sync();
  b.set(90, 1);
  await b.sync();
  assert.equal(b.tag(10), null, 'B übernimmt das Leeren');
  await a.sync();
  assert.equal(a.tag(10), null, 'A: Kästchen 10 bleibt leer');
  assert.equal(a.tag(90), 1);
  // Gegenprobe: B gleicht vor dem Schreiben ab, auch dann bleibt es leer
  a.clear(11);
  await a.sync();
  await b.sync();
  b.set(91, 1);
  await b.sync();
  await a.sync();
  assert.equal(a.tag(11), null);
  assert.equal(b.tag(11), null);
});

test('APP-05: Geteiltes iPad: Bens Anmeldung lädt Mias Striche nicht still in Bens Drive', async () => {
  const benTablet = new Device(google, 'ben');
  google.account('ben', 'Ben');
  benTablet.fill(87, 2); // Bens eigene Handschrift
  await benTablet.sync();
  const before = google.account('ben').text();

  const schoolPad = new Device(google, 'ben'); // Mias Striche liegen noch im Browser
  schoolPad.fill(87, 7);
  const ask = await schoolPad.sync();
  assert.equal(ask.action, 'ask', 'zwei verschiedene Handschriften: fragen');
  assert.equal(ask.profile, null);
  assert.equal(google.account('ben').text(), before, 'nichts hochgeladen');
  assert.equal(schoolPad.print, null, 'noch kein Abgleich');
  assert.equal(Object.keys(ask.theirs.cells).length, 87, 'die Frage kennt Bens Handschrift');

  // Ben wählt die aus Google Drive: Mias Striche gehen nicht in Bens Konto
  const res = await schoolPad.sync('remote');
  assert.equal(res.action, 'download');
  assert.equal(schoolPad.tag(0), 2);
  assert.equal(google.account('ben').text(), before);
  assert.equal((await benTablet.sync()).action, 'same', 'Bens Tablet behält seine Handschrift');
});

test('APP-05: Altes Handy meldet sich an: fragt, und jede Wahl macht, was sie sagt', async () => {
  for (const [prefer, phoneTag0, phoneCount, driveTag0] of [['remote', 2, 87, 2], ['local', 1, 40, 1], ['merge', 1, 87, 1]]) {
    google = fakeGoogle();
    globalThis.fetch = google.fetch;
    const ipad = new Device(google);
    const phone = new Device(google);
    ipad.fill(87, 2); // neue Fassung
    phone.fill(40, 1); // alte, halb fertige
    await ipad.sync();
    assert.equal((await phone.sync()).action, 'ask');
    assert.equal(driveTag(google.drive, 0), 2, 'vor der Wahl unverändert');
    const res = await phone.sync(prefer);
    assert.equal(phone.tag(0), phoneTag0, prefer);
    assert.equal(phone.count, phoneCount, prefer);
    assert.equal(driveTag(google.drive, 0), driveTag0, prefer);
    assert.equal(Object.keys(res.theirs.cells).length, 87, 'die bisherige Kopie kommt mit (für die vorige Handschrift)');
    // Das iPad bekommt danach, was gewählt wurde, ohne Mischung aus alt und neu
    await ipad.sync();
    assert.deepEqual(ipad.profile.cells, phone.profile.cells, prefer);
  }
});

test('APP-05: Fehlt nur hier etwas, fragt der erste Abgleich nicht', async () => {
  // Noch keine Kopie (neues Konto): anlegen
  const a = new Device(google);
  a.fill(10, 1);
  assert.equal((await a.sync()).action, 'upload');
  // Neues Gerät, leer oder mit einem Teil derselben Handschrift: einfach laden, dabei geht nichts verloren
  const empty = new Device(google);
  assert.equal((await empty.sync()).action, 'download');
  const part = new Device(google);
  part.fill(4, 1);
  assert.equal((await part.sync()).action, 'download');
  assert.equal(part.count, 10);
  assert.ok(contains(a.profile, part.profile));
});

test('APP-03/05: Fehlt in Drive etwas von hier oder ist die Kopie leer, fragt der erste Abgleich', async () => {
  // A und B sind abgeglichen. B meldet sich ab (die Handschrift bleibt, die Basis nicht), A löscht
  // 10 Kästchen bzw. alles („Handschrift löschen“). B meldet sich wieder an.
  for (const [variant, left] of [['10 Kästchen gelöscht', 77], ['alles gelöscht', 0]]) {
    google = fakeGoogle();
    globalThis.fetch = google.fetch;
    const a = new Device(google);
    const b = new Device(google);
    a.fill(87, 1);
    await a.sync();
    await b.sync();
    Object.assign(b, { print: null, baseText: null, fileId: null }); // abgemeldet, wie nach connect()
    if (left) for (let k = 0; k < 87 - left; k++) a.clear(k);
    else a.profile = createProfile();
    await a.sync();
    assert.equal(google.drive.cells().length, left, variant);

    // Still hochladen holte das Gelöschte auf alle Geräte zurück. Darum: fragen
    const ask = await b.sync();
    assert.equal(ask.action, 'ask', variant);
    assert.equal(google.drive.cells().length, left, `${variant}: nichts hochgeladen`);
    assert.ok(contains(b.profile, ask.theirs), 'die Kopie ist ein Teil von hier');
    // „Die aus Google Drive“: die Löschung gilt auch auf B, A bleibt, wie es ist
    assert.equal((await b.sync('remote')).action, 'download');
    assert.equal(b.count, left, variant);
    assert.equal((await a.sync()).action, 'same', variant);
    assert.equal(a.count, left, variant);
  }

  // Hat B dagegen nur weitergeschrieben: „Die von diesem Gerät“ bringt das Neue auch auf A
  google = fakeGoogle();
  globalThis.fetch = google.fetch;
  const a = new Device(google);
  const b = new Device(google);
  a.fill(10, 1);
  await a.sync();
  b.fill(12, 1);
  assert.equal((await b.sync()).action, 'ask');
  assert.equal(google.drive.cells().length, 10);
  assert.equal((await b.sync('local')).action, 'upload');
  assert.equal(google.drive.cells().length, 12);
  assert.equal((await a.sync()).action, 'download');
  assert.equal(a.count, 12);
});

test('APP-06: Schreibt ein anderes Gerät zwischen Lesen und Schreiben, wird neu gelesen statt überschrieben', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(87, 1);
  await a.sync();
  await b.sync();
  a.set(100, 7);
  b.set(101, 8);

  // B gleicht genau zwischen A's Lesen und A's Schreiben ab
  const reads = () => google.drive.requests.filter((r) => r.endsWith('?alt=media')).length;
  const before = reads();
  google.drive.afterRead = async () => { assert.equal((await b.sync()).action, 'upload'); };
  const res = await a.sync();
  assert.equal(res.action, 'merge');
  assert.equal(driveTag(google.drive, 100), 7, 'A ist in Drive');
  assert.equal(driveTag(google.drive, 101), 8, 'B ist nicht überschrieben');
  assert.equal(a.tag(101), 8);
  assert.equal(reads() - before, 2 + 1, 'A hat zweimal gelesen (B einmal)');

  // Beide gleichen wieder ab: nichts geht verloren
  await b.sync();
  await a.sync();
  for (const d of [a, b]) assert.deepEqual([d.tag(100), d.tag(101)], [7, 8]);
});

test('APP-06: B liest, A schreibt, B schreibt: Bs Versionsprüfung merkt es', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(87, 1);
  await a.sync();
  await b.sync();
  a.set(100, 7);
  b.set(101, 8);
  // B liest und hält vor dem Schreiben an, bis A fertig ist
  let go;
  const gate = new Promise((r) => { go = r; });
  const inner = b.remote();
  const slow = { read: () => inner.read(), write: async (t) => { await gate; return inner.write(t); } };
  const pending = b.sync(null, slow);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await a.sync()).action, 'upload');
  go();
  assert.equal((await pending).action, 'merge');
  await a.sync();
  for (const d of [a, b]) assert.deepEqual([d.tag(100), d.tag(101)], [7, 8]);
  assert.deepEqual([driveTag(google.drive, 100), driveTag(google.drive, 101)], [7, 8]);
});

test('APP-06: Legt ein anderes Gerät die Datei gerade an, entsteht keine zweite', async () => {
  const a = new Device(google);
  const b = new Device(google);
  a.fill(3, 1);
  b.fill(5, 1);
  b.set(10, 9);
  // Beide finden keine Datei; B legt sie an, während A noch überlegt
  google.drive.afterRead = null;
  const inner = a.remote();
  const slow = { read: () => inner.read(), write: async (t) => { await b.sync(); return inner.write(t); } };
  const res = await a.sync(null, slow);
  assert.equal(google.drive.files.size, 1, 'eine Datei');
  assert.equal(res.action, 'download', 'A hat neu gelesen: B hat alles von A und mehr');
  assert.equal(a.tag(10), 9);
});

test('APP-06: Ändert sich Drive bei jedem Versuch, meldet der Abgleich das, statt zu überschreiben', async () => {
  const a = new Device(google);
  a.fill(3, 1);
  await a.sync();
  a.set(5, 2);
  let n = 0;
  const other = async () => { google.drive.put(serialize({ ...createProfile(), cells: { 0: ink(1), 1: ink(1), 2: ink(1), 7: ink(50 + n++) } })); google.drive.afterRead = other; };
  google.drive.afterRead = other;
  await assert.rejects(a.sync(), (e) => e.code === 'conflict' && /gerade geändert/.test(e.message));
  google.drive.afterRead = null;
  assert.equal(driveTag(google.drive, 5), null, 'nichts überschrieben');
  assert.equal((await a.sync()).action, 'merge', 'später klappt es');
  assert.equal(driveTag(google.drive, 5), 2);
});

test('TECHNIK-06: Kaputte Kopie: eigene Meldung, auf Wunsch durch die von diesem Gerät ersetzt; neuere nie', async () => {
  const a = new Device(google);
  a.fill(3, 1);
  await a.sync();
  for (const bad of ['kein JSON', '{"app":"handschrift","v":1,"cells":', '{"app":"anders"}']) {
    google.drive.put(bad);
    await assert.rejects(a.sync(), (e) => e.code === 'format' && /nicht lesbar/.test(e.message), bad);
    assert.equal(google.drive.text(), bad, 'ohne Wunsch bleibt sie');
    const res = await a.sync('replace');
    assert.equal(res.action, 'upload');
    assert.equal(res.theirs, null);
    assert.equal(google.drive.cells().length, 3, 'ersetzt');
    assert.equal((await a.sync()).action, 'same');
  }
  // Neuere Fassung: eigene Meldung, und auch auf Wunsch nicht überschrieben
  const newer = JSON.stringify({ app: 'handschrift', v: 2, cells: {} });
  google.drive.put(newer);
  await assert.rejects(a.sync(), (e) => e.code === 'newer' && /neueren Siebwrite-Version/.test(e.message));
  await assert.rejects(a.sync('replace'), (e) => e.code === 'newer');
  assert.equal(google.drive.text(), newer);
  // Ist sie inzwischen wieder lesbar, wird normal abgeglichen statt ersetzt
  const fixed = new Device(google);
  fixed.fill(5, 4);
  google.drive.put(serialize(fixed.profile));
  const res = await a.sync('replace');
  assert.notEqual(res.theirs, null);
  assert.equal(google.drive.cells().length, 5);
});

test('Ältere Fassung hob nur den Fingerabdruck auf: der erste Abgleich danach geht trotzdem', async () => {
  const a = new Device(google);
  a.fill(5, 1);
  await a.sync();
  a.baseText = null; // wie nach dem Update: nur state.base
  google.drive.put(serialize({ ...createProfile(), cells: {} })); // anderes Gerät hat gelöscht
  assert.equal((await a.sync()).action, 'download', 'hier unverändert: die Kopie gilt');
  assert.equal(a.count, 0);
  assert.ok(a.baseText, 'ab jetzt mit Basis');
});

test('APP-04: Ohne gültiges Token nie „Auf allen Geräten“, sondern wann zuletzt abgeglichen wurde', () => {
  const now = new Date(2026, 11, 16, 15, 0).getTime();
  const at = new Date(2026, 11, 16, 9, 5).getTime();
  assert.deepEqual(syncStatus({ token: true, syncedAt: at }, now), ['Auf allen Geräten', 'cloud']);
  assert.deepEqual(syncStatus({ token: false, syncedAt: at }, now), ['Zuletzt abgeglichen: heute, 09:05', 'stale']);
  assert.deepEqual(syncStatus({ token: false, syncedAt: at, dirty: true }, now), ['Nicht abgeglichen', 'stale']);
  assert.deepEqual(syncStatus({ token: false, syncedAt: null }, now), ['Nicht abgeglichen', 'stale']);
  assert.deepEqual(syncStatus({ token: true, dirty: true }, now), ['Wird abgeglichen …', 'pending']);
  assert.deepEqual(syncStatus({ token: true, asking: true }, now), ['Wähle, welche Handschrift bleibt', 'ask']);
  assert.deepEqual(syncStatus({ token: true, error: 'Kein Zugriff bei Google' }, now), ['Kein Zugriff bei Google', 'error']);
  assert.equal(whenLabel(at - 864e5, now), 'gestern, 09:05');
  assert.equal(whenLabel(new Date(2026, 11, 3, 18, 30).getTime(), now), '3. Dezember, 18:30');
  for (const token of [false]) {
    for (const dirty of [false, true]) {
      for (const syncedAt of [null, at]) assert.notEqual(syncStatus({ token, dirty, syncedAt }, now)[1], 'cloud');
    }
  }
});

test('Abgleich-Punkt pulsiert nur bei echtem Warten: Abgleich läuft oder kommt gleich (G05)', () => {
  // 'pending' pulsiert (style.css). Ohne Token, mit offener Wahl oder nach einem Fehler läuft von
  // selbst nichts weiter: Dann pulsierte der Punkt ohne Ende, bei fast jedem späteren Besuch.
  const at = Date.now() - 3600e3;
  for (const busy of [false, true]) {
    for (const token of [false, true]) {
      for (const dirty of [false, true]) {
        for (const asking of [false, true]) {
          for (const error of [null, 'Kein Zugriff bei Google']) {
            for (const syncedAt of [null, at]) {
              const dot = syncStatus({ busy, token, dirty, asking, error, syncedAt })[1];
              const waiting = busy || (!error && !asking && token && dirty);
              assert.equal(dot === 'pending', waiting, JSON.stringify({ busy, token, dirty, asking, error, syncedAt, dot }));
            }
          }
        }
      }
    }
  }
});

test('Fingerabdruck und Basis passen zusammen: Text des Abgleichs ergibt denselben Abdruck', async () => {
  const a = new Device(google);
  a.fill(20, 3);
  a.profile.custom = { '*': ink(4) };
  const res = await a.sync();
  assert.equal(res.base, fingerprint(a.profile));
  assert.equal(hashText(res.text), res.base);
  assert.equal(fingerprint(deserialize(res.text)), res.base);
});
