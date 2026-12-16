// Schutz vor Verlust: Wird die Handschrift ersetzt (Datei, Link, Löschen, Google Drive) und
// ginge dabei etwas verloren, bleibt die bisherige als „vorige Handschrift“ im Browser liegen,
// bis sie wieder ersetzt wird. Der Fuß der App holt sie zurück.

import { encodeStrokes, packProfile, unpackProfile } from './store.js?v=d676bbe1';
import { filledCount } from './profile.js?v=0f7c985a';

const PREV_KEY = 'handschrift.profile.prev.v1';

/** Ginge etwas verloren, wenn `next` an die Stelle von `before` tritt? (Neue Kästchen allein nicht.) */
function loses(before, next) {
  const gone = (a = {}, b = {}) => Object.entries(a).some(([k, strokes]) => !b[k] || encodeStrokes(b[k]) !== encodeStrokes(strokes));
  return gone(before.cells, next.cells) || gone(before.custom, next.custom);
}

/** Die vorige Handschrift: {profile, at, count} oder null. */
function readPrevious() {
  try {
    const data = JSON.parse(localStorage.getItem(PREV_KEY) ?? 'null');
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
function keepPrevious(before, next, now = Date.now()) {
  try {
    if (filledCount(before) && loses(before, next)) {
      localStorage.setItem(PREV_KEY, JSON.stringify({ at: now, ...packProfile(before) }));
      return true;
    }
    const prev = readPrevious();
    if (prev && !loses(prev.profile, next)) localStorage.removeItem(PREV_KEY);
  } catch { /* Speicher voll: dann bleibt nur das Rückgängig in der Meldung */ }
  return false;
}

export { PREV_KEY, loses, readPrevious, keepPrevious };
