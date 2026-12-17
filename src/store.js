// Speichert das Profil im Browser (localStorage). Zwischen Geräten wandert es
// als Profildatei (Sichern/Laden) oder als Mitnehmen-Link (handoff.js).

import { createProfile, cleanStrokes } from './profile.js?v=18aea229';

const LOCAL_KEY = 'handschrift.profile.v1';

// Kompakt als Text: Punkte "x,y" mit Leerzeichen, Striche mit "|" getrennt.
function encodeStrokes(strokes) {
  return strokes.map((s) => s.map(([x, y]) => `${x},${y}`).join(' ')).join('|');
}

function decodeStrokes(text) {
  if (!text) return [];
  // cleanStrokes heilt auch Daten, die vor den Grenzen gespeichert wurden
  return cleanStrokes(text.split('|').map((s) => s.split(' ').map((p) => p.split(',').map(Number)))
    .map((s) => s.filter((p) => p.length === 2)));
}

// Profil als kompakter Text je Kästchen ({cells, custom}), so wie es im localStorage liegt.
function packProfile(profile) {
  const cells = {};
  const custom = {};
  for (const [k, v] of Object.entries(profile.cells)) cells[k] = encodeStrokes(v);
  for (const [c, v] of Object.entries(profile.custom ?? {})) custom[c] = encodeStrokes(v);
  return { cells, custom };
}

function unpackProfile(data) {
  const profile = createProfile();
  for (const [k, v] of Object.entries(data?.cells ?? {})) {
    const strokes = decodeStrokes(v);
    if (strokes.length) profile.cells[k] = strokes;
  }
  for (const [c, v] of Object.entries(data?.custom ?? {})) {
    const strokes = decodeStrokes(v);
    if (strokes.length) profile.custom[c] = strokes;
  }
  return profile;
}

function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? unpackProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

class ProfileStore {
  /** @param {object} hooks  onStatus('saved' | 'error') nach jedem Speichern */
  constructor({ onStatus } = {}) {
    this.profile = readLocal() ?? createProfile();
    this.onStatus = onStatus ?? (() => {});
  }

  // Schlüssel: Zahl = festes Kästchen, Text = eigenes Zeichen.
  slotOf(key) { return typeof key === 'number' ? this.profile.cells : this.profile.custom; }

  getCell(key) { return this.slotOf(key)[key]; }

  setCell(key, strokes) {
    if (strokes?.length) this.slotOf(key)[key] = strokes;
    else delete this.slotOf(key)[key];
    this.save();
  }

  // Ein anderer Tab hat gespeichert: dessen Stand übernehmen, ohne ihn zurückzuschreiben.
  reload() {
    this.profile = readLocal() ?? createProfile();
  }

  replaceAll(profile) {
    this.profile = { ...createProfile(), cells: { ...profile.cells }, custom: { ...profile.custom } };
    this.save();
  }

  save() {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(packProfile(this.profile)));
      this.onStatus('saved');
    } catch {
      // Speicher voll oder gesperrt (privates Fenster): dann hilft nur Sichern.
      this.onStatus('error');
    }
  }
}

export { encodeStrokes, decodeStrokes, packProfile, unpackProfile, ProfileStore, LOCAL_KEY as PROFILE_KEY };
