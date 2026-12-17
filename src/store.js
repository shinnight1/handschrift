// Speichert das Profil im Browser (localStorage). Zwischen Geräten wandert es
// als Profildatei (Sichern/Laden) oder als Mitnehmen-Link (handoff.js).
//
// Mehrere eigene Handschriften auf einem Gerät (R49): Die erste, die Haupt-Handschrift, liegt
// wie immer unter handschrift.profile.v1. Nur sie gleicht cloud.js mit Google Drive ab. Jede
// weitere liegt unter handschrift.hand.<id>.v1, ihre Namen und welche gerade gewählt ist unter
// handschrift.hands.v1. Mit dem Präfix handschrift.hand.<id>. liegen auch ihre vorige Handschrift
// und ihr Sicherungsstand (backup.js); Löschen nimmt alles mit diesem Präfix.

import { createProfile, cleanStrokes, cleanName } from './profile.js?v=6265aa09';

const LOCAL_KEY = 'handschrift.profile.v1';
const HANDS_KEY = 'handschrift.hands.v1'; // {active, mainName, list: [{id, name}]}
const MAIN = 'main'; // Kennung der Haupt-Handschrift
const HAND_PREFIX = 'handschrift.hand.';
const handPrefix = (id) => `${HAND_PREFIX}${id}.`;
const handKey = (id) => (id === MAIN ? LOCAL_KEY : `${handPrefix(id)}v1`);
const MAX_HANDS = 20; // weitere Handschriften je Gerät
const isId = (id) => typeof id === 'string' && /^[a-z0-9]{1,16}$/.test(id) && id !== MAIN;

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

function readLocal(key = LOCAL_KEY) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? unpackProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

// Verzeichnis der Handschriften, geprüft: kaputte Einträge und doppelte Kennungen fallen weg.
function readIndex() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(HANDS_KEY) ?? 'null'); } catch { /* kaputt: wie keins */ }
  const seen = new Set();
  const list = [];
  for (const entry of Array.isArray(data?.list) ? data.list : []) {
    if (!isId(entry?.id) || seen.has(entry.id) || list.length >= MAX_HANDS) continue;
    seen.add(entry.id);
    list.push({ id: entry.id, name: cleanName(entry.name) });
  }
  const active = seen.has(data?.active) ? data.active : MAIN;
  return { active, mainName: cleanName(data?.mainName), list };
}

function newId() {
  const random = globalThis.crypto?.getRandomValues?.(new Uint32Array(1))[0] ?? Math.floor(Math.random() * 2 ** 32);
  return `${Date.now().toString(36)}${random.toString(36)}`.slice(-16);
}

const copyOf = (profile) => ({ ...createProfile(), cells: { ...profile.cells }, custom: { ...profile.custom } });

class ProfileStore {
  /** @param {object} hooks  onStatus('saved' | 'error') nach jedem Speichern */
  constructor({ onStatus } = {}) {
    this.onStatus = onStatus ?? (() => {});
    this.reload();
  }

  // Schlüssel: Zahl = festes Kästchen, Text = eigenes Zeichen. Gilt für die gewählte Handschrift.
  slotOf(key) { return typeof key === 'number' ? this.profile.cells : this.profile.custom; }

  getCell(key) { return this.slotOf(key)[key]; }

  setCell(key, strokes) {
    if (strokes?.length) this.slotOf(key)[key] = strokes;
    else delete this.slotOf(key)[key];
    this.save();
  }

  // Beim Start und wenn ein anderer Tab gespeichert hat: dessen Stand übernehmen, ohne ihn
  // zurückzuschreiben. Hat er eine andere Handschrift gewählt, gilt die auch hier.
  reload() {
    const index = readIndex();
    this.list = index.list;
    this.mainName = index.mainName;
    this.activeId = index.active;
    this.otherMain = null;
    this.profile = readLocal(handKey(this.activeId)) ?? createProfile();
  }

  /** Die Haupt-Handschrift, die einzige, die mit Google abgeglichen wird. */
  get main() {
    if (this.activeId === MAIN) return this.profile;
    this.otherMain ??= readLocal(LOCAL_KEY) ?? createProfile();
    return this.otherMain;
  }

  /** Alle eigenen Handschriften: [{id, name}], die Haupt-Handschrift zuerst (name '' = ohne eigenen Namen). */
  get hands() { return [{ id: MAIN, name: this.mainName }, ...this.list]; }

  has(id) { return id === MAIN || this.list.some((h) => h.id === id); }

  nameOf(id) { return id === MAIN ? this.mainName : this.list.find((h) => h.id === id)?.name ?? ''; }

  /** Profil einer Handschrift, auch einer gerade nicht gewählten. */
  profileOf(id) {
    if (id === this.activeId) return this.profile;
    if (id === MAIN) return this.main;
    return this.has(id) ? readLocal(handKey(id)) ?? createProfile() : null;
  }

  replaceAll(profile) {
    this.profile = copyOf(profile);
    this.save();
  }

  /** Eine ganze Handschrift ersetzen, die gewählte oder eine andere (Google Drive: die Haupt-Handschrift). */
  replace(id, profile) {
    if (id === this.activeId) { this.replaceAll(profile); return; }
    if (!this.has(id)) return;
    const next = copyOf(profile);
    if (id === MAIN) this.otherMain = next;
    this.write(handKey(id), next);
  }

  /**
   * Eine weitere Handschrift anlegen (leer oder mit Kästchen). Gewählt wird sie erst mit switchTo.
   * @returns {string|null} ihre Kennung; null, wenn es schon MAX_HANDS gibt oder der Speicher voll ist
   */
  addHand(name, profile = createProfile()) {
    if (this.list.length >= MAX_HANDS) return null;
    const id = newId();
    try {
      localStorage.setItem(handKey(id), JSON.stringify(packProfile(profile)));
    } catch {
      this.onStatus('error');
      return null;
    }
    this.list = [...this.list, { id, name: cleanName(name) }];
    if (!this.writeIndex()) {
      this.list = this.list.filter((h) => h.id !== id);
      try { localStorage.removeItem(handKey(id)); } catch { /* egal */ }
      return null;
    }
    return id;
  }

  /** Eine andere Handschrift wählen: Ab jetzt schreibt das Raster in sie. */
  switchTo(id) {
    if (!this.has(id) || id === this.activeId) return false;
    const main = this.activeId === MAIN ? this.profile : this.otherMain;
    this.activeId = id;
    this.profile = id === MAIN ? main ?? readLocal(LOCAL_KEY) ?? createProfile() : readLocal(handKey(id)) ?? createProfile();
    this.otherMain = id === MAIN ? null : main;
    this.writeIndex();
    return true;
  }

  renameHand(id, name) {
    const clean = cleanName(name);
    if (id === MAIN) this.mainName = clean;
    else if (this.has(id)) this.list = this.list.map((h) => (h.id === id ? { ...h, name: clean } : h));
    else return false;
    return this.writeIndex();
  }

  /**
   * Eine weitere Handschrift löschen, samt allem unter ihrem Präfix (vorige, Sicherungsstand). Die
   * Haupt-Handschrift lässt sich nur leeren, nicht löschen. War sie gewählt, ist es danach die
   * Haupt-Handschrift.
   * @returns {object|null} alles, was restoreHand braucht, um sie zurückzuholen
   */
  removeHand(id) {
    if (id === MAIN || !this.has(id)) return null;
    const at = this.list.findIndex((h) => h.id === id);
    const entry = this.list[at];
    const raw = {};
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key?.startsWith(handPrefix(id))) raw[key] = localStorage.getItem(key);
      }
    } catch { /* gesperrt */ }
    if (id === this.activeId) raw[handKey(id)] = JSON.stringify(packProfile(this.profile));
    const wasActive = id === this.activeId;
    if (wasActive) this.switchTo(MAIN);
    this.list = this.list.filter((h) => h.id !== id);
    this.writeIndex();
    for (const key of Object.keys(raw)) {
      try { localStorage.removeItem(key); } catch { /* gesperrt */ }
    }
    return { entry, at, raw, wasActive };
  }

  /** Eine eben gelöschte Handschrift zurückholen (Rückgängig). */
  restoreHand(removed) {
    if (!removed || this.has(removed.entry.id)) return false;
    try {
      for (const [key, value] of Object.entries(removed.raw)) localStorage.setItem(key, value);
    } catch {
      this.onStatus('error');
      return false;
    }
    const list = [...this.list];
    list.splice(Math.min(removed.at, list.length), 0, removed.entry);
    this.list = list;
    this.writeIndex();
    if (removed.wasActive) this.switchTo(removed.entry.id);
    return true;
  }

  writeIndex() {
    try {
      localStorage.setItem(HANDS_KEY, JSON.stringify({ active: this.activeId, mainName: this.mainName, list: this.list }));
      return true;
    } catch {
      this.onStatus('error');
      return false;
    }
  }

  write(key, profile) {
    try {
      localStorage.setItem(key, JSON.stringify(packProfile(profile)));
      this.onStatus('saved');
    } catch {
      // Speicher voll oder gesperrt (privates Fenster): dann hilft nur Sichern.
      this.onStatus('error');
    }
  }

  save() {
    this.write(handKey(this.activeId), this.profile);
  }
}

export {
  encodeStrokes, decodeStrokes, packProfile, unpackProfile, ProfileStore, LOCAL_KEY as PROFILE_KEY,
  HANDS_KEY, HAND_PREFIX, MAIN, MAX_HANDS, handKey, handPrefix,
};
