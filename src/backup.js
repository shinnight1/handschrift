// Schutz vor Verlust: Wird die Handschrift ersetzt (Datei, Link, Löschen, Google Drive) und
// ginge dabei etwas verloren, bleibt die bisherige als „vorige Handschrift“ im Browser liegen,
// bis sie wieder ersetzt wird. Der Fuß der App holt sie zurück. Und das Gegenteil: „Alle Daten
// löschen“ entfernt alles, was die App im localStorage hat (Schlüssel handschrift.*).

import { encodeStrokes, packProfile, unpackProfile } from './store.js?v=96e3a5b3';
import { filledCount } from './profile.js?v=ae47d24e';

const PREFIX = 'handschrift.'; // alle Schlüssel der App im localStorage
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

/** Alle Daten der App im localStorage löschen. @returns {number} wie viele Schlüssel es waren */
function forgetLocal() {
  const keys = localKeys();
  for (const key of keys) {
    try { localStorage.removeItem(key); } catch { /* gesperrter Speicher: dann war auch nichts darin */ }
  }
  return keys.length;
}

export { PREV_KEY, loses, readPrevious, keepPrevious, hasLocalData, forgetLocal };
