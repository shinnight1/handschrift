// Schutz vor Verlust: Wird die Handschrift ersetzt (Datei, Link, Löschen, Google Drive) und
// ginge dabei etwas verloren, bleibt die bisherige als „vorige Handschrift“ im Browser liegen,
// bis sie wieder ersetzt wird. Der Fuß der App holt sie zurück. Dazu: wann zuletzt gesichert
// wurde (Datei oder Google Drive) und ob die App ans Sichern erinnern soll; Browser wie Safari
// dürfen den Speicher einer Seite von selbst löschen. Und das Gegenteil: „Alle Daten löschen“
// entfernt alles, was die App im localStorage hat (Schlüssel handschrift.*).
// Mit mehreren Handschriften (R49) hat jede ihre eigene vorige und ihren eigenen Sicherungsstand:
// die Haupt-Handschrift unter den alten Schlüsseln, jede weitere unter ihrem Präfix (store.js).

import { encodeStrokes, packProfile, unpackProfile, MAIN, handPrefix } from './store.js?v=99c944e2';
import { filledCount } from './profile.js?v=9f8eca4f';
import { sameRounded } from './handoff.js?v=c28e5831';

const PREFIX = 'handschrift.'; // alle Schlüssel der App im localStorage
const PREV_KEY = 'handschrift.profile.prev.v1';
const BACKUP_KEY = 'handschrift.backup.v1'; // {at, print, reminded}
// Nur während „Alle Daten löschen“: Andere Tabs der App sehen daran (Ereignis `storage`), dass sie
// nichts mehr speichern dürfen, und laden neu, sobald der Schlüssel wieder weg ist. {at, google}
const WIPE_KEY = 'handschrift.wipe.v1';
const prevKey = (hand = MAIN) => (hand === MAIN ? PREV_KEY : `${handPrefix(hand)}prev.v1`);
const backupKey = (hand = MAIN) => (hand === MAIN ? BACKUP_KEY : `${handPrefix(hand)}backup.v1`);

/**
 * Ginge etwas verloren, wenn `next` an die Stelle von `before` tritt? (Neue Kästchen allein nicht,
 * Striche, die sich nur unter einem Tausendstel unterscheiden, wie nach einem Mitnehmen-Link, auch nicht.)
 */
function loses(before, next) {
  const gone = (a = {}, b = {}) => Object.entries(a).some(([k, strokes]) => !b[k] || (encodeStrokes(b[k]) !== encodeStrokes(strokes) && !sameRounded(b[k], strokes)));
  return gone(before.cells, next.cells) || gone(before.custom, next.custom);
}

/** Die vorige Handschrift (je Handschrift, hand: Kennung aus store.js): {profile, at, count} oder null. */
function readPrevious(hand = MAIN) {
  try {
    const data = JSON.parse(localStorage.getItem(prevKey(hand)) ?? 'null');
    if (!data) return null;
    const profile = unpackProfile(data);
    const count = filledCount(profile);
    return count ? { profile, at: Number(data.at) || 0, count } : null;
  } catch {
    return null;
  }
}

/**
 * Nach dem Ersetzen: `before` als vorige Handschrift aufheben, wenn dabei etwas verloren ging.
 * Steckt die bisher aufgehobene ganz im neuen Stand (gerade zurückgeholt), fällt sie weg.
 * @returns {boolean} true, wenn `before` jetzt aufgehoben ist
 */
function keepPrevious(before, next, now = Date.now(), hand = MAIN) {
  try {
    if (filledCount(before) && loses(before, next)) {
      localStorage.setItem(prevKey(hand), JSON.stringify({ at: now, ...packProfile(before) }));
      return true;
    }
    const prev = readPrevious(hand);
    if (prev && !loses(prev.profile, next)) localStorage.removeItem(prevKey(hand));
  } catch { /* Speicher voll: dann bleibt nur das Rückgängig in der Meldung */ }
  return false;
}

/** Die vorige Handschrift vergessen (Abmelden auf einem geteilten Gerät: nichts bleibt hier). */
function forgetPrevious(hand = MAIN) {
  try { localStorage.removeItem(prevKey(hand)); } catch { /* gesperrt: dann liegt auch keine da */ }
}

/**
 * Wann zuletzt als Datei gesichert wurde und mit welchem Stand (Fingerabdruck aus sync.js), wann
 * zuletzt mit fertiger Basis, und ob die Erinnerung ans Sichern schon kam. Fehlt etwas: null.
 * @returns {{at: number|null, print: string|null, basisAt: number|null, reminded: number|null}}
 */
function readBackup(hand = MAIN) {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(backupKey(hand)) ?? 'null'); } catch { /* kaputt: wie nie */ }
  const time = (v) => (Number.isFinite(v) && v > 0 ? v : null);
  return {
    at: time(data?.at),
    print: typeof data?.print === 'string' ? data.print : null,
    basisAt: time(data?.basisAt),
    reminded: time(data?.reminded),
  };
}

function writeBackup(change, hand = MAIN) {
  try {
    localStorage.setItem(backupKey(hand), JSON.stringify({ ...readBackup(hand), ...change }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Dieser Stand liegt jetzt als Datei vor: gerade gesichert oder aus einer Datei geladen (`at`:
 * dann deren Datum). Erst mit fertiger Basis ist damit auch die Erinnerung erledigt; wer schon
 * mittendrin sichert, bekommt sie trotzdem, sobald die Basis fertig ist.
 * @param {string} print  Fingerabdruck des Stands
 * @param {{basisDone?: boolean, at?: number, hand?: string}} [o]  hand: welche Handschrift (store.js)
 */
function noteBackup(print, { basisDone = false, at = Date.now(), hand = MAIN } = {}) {
  const before = readBackup(hand);
  const later = (t) => Math.max(t ?? 0, at);
  return writeBackup({
    at: later(before.at),
    print,
    basisAt: basisDone ? later(before.basisAt) : before.basisAt,
    reminded: basisDone ? before.reminded ?? at : before.reminded,
  }, hand);
}

/** Die Erinnerung ist erledigt (gezeigt, oder die fertige Basis kam von woanders). */
const noteReminded = (now = Date.now(), hand = MAIN) => writeBackup({ reminded: now }, hand);

/**
 * Wie gut ist die Handschrift gesichert? Zählt die Datei und, wenn angemeldet, Google Drive.
 * @param {object} o
 * @param {{at: number|null, print: string|null, basisAt: number|null}} o.file  aus readBackup()
 * @param {{at: number|null, print: string|null}|null} o.cloud  letzter Abgleich, null ohne Google
 * @param {string} o.print  Fingerabdruck des jetzigen Stands
 * @param {boolean} o.basisDone  jedes Zeichen einmal geschrieben
 * @returns {{at: number|null, current: boolean, state: 'error'|'cloud'|''}}
 *   at: letztes Sichern; current: der jetzige Stand ist gesichert; state für den Punkt im Fuß:
 *   'cloud' gesichert, 'error' (rot) die fertige Basis lag noch nie außerhalb dieses Browsers
 *   (auch wenn vorher eine unfertige gesichert wurde)
 */
function backupState({ file, cloud, print, basisDone }) {
  const at = Math.max(file.at ?? 0, cloud?.at ?? 0) || null;
  const current = Boolean(print) && (file.print === print || (Boolean(cloud?.at) && cloud.print === print));
  const state = current ? 'cloud' : basisDone && !file.basisAt && !cloud?.at ? 'error' : '';
  return { at, current, state };
}

/**
 * Einmal ans Sichern erinnern: Basis fertig, noch nie erinnert, nicht schon als Datei gesichert und
 * nicht in Google Drive. inCloud: Google gleicht gerade ab, oder der Stand liegt schon in Drive.
 * Angemeldet allein reicht nicht: Mit abgelaufenem Token oder offener Wahl kommt nichts dort an.
 */
function wantsReminder({ basisDone, inCloud, file, print }) {
  return basisDone && !inCloud && !file.reminded && file.print !== print;
}

// Alle Schlüssel der App im localStorage (auch künftige: alles mit handschrift. vorn).
function localKeys() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

const hasLocalData = () => localKeys().length > 0;

/** „Alle Daten löschen“ beginnt: den anderen Tabs Bescheid geben (WIPE_KEY). */
function announceWipe(google, now = Date.now()) {
  try { localStorage.setItem(WIPE_KEY, JSON.stringify({ at: now, google: Boolean(google) })); } catch { /* gesperrt: dann speichert auch kein anderer Tab */ }
}

/**
 * Alle Daten der App im localStorage löschen, WIPE_KEY zuletzt: Erst dann laden die anderen Tabs
 * neu und finden nichts mehr. @returns {number} wie viele Schlüssel es waren
 */
function forgetLocal() {
  const keys = localKeys().sort((a, b) => (a === WIPE_KEY) - (b === WIPE_KEY));
  for (const key of keys) {
    try { localStorage.removeItem(key); } catch { /* gesperrter Speicher: dann war auch nichts darin */ }
  }
  return keys.length;
}

export {
  PREV_KEY, BACKUP_KEY, WIPE_KEY, prevKey, backupKey, loses, readPrevious, keepPrevious, forgetPrevious,
  readBackup, noteBackup, noteReminded, backupState, wantsReminder,
  hasLocalData, announceWipe, forgetLocal,
};
