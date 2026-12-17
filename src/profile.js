// Handschrift-Profil: die gezeichneten Striche je Kästchen, plus abgeleitete
// Glyphen-Tabelle mit Maßen. Zeichen außerhalb der festen Liste (z. B. "*")
// liegen unter `custom`, mit dem Zeichen selbst als Schlüssel.

import { CELL_CHARS, BASE_CELLS, SITS_ON_BASELINE, X_HEIGHT_CHARS, GUIDES, isCustomChar } from './charset.js?v=21abbf36';
import { tr } from './i18n.js?v=e06db081';
import { vary } from './presets.js?v=eb2da8f7';

const PROFILE_VERSION = 1;

function createProfile() {
  return { version: PROFILE_VERSION, app: 'handschrift', created: new Date().toISOString(), cells: {}, custom: {} };
}

// Grenzen für Striche von außen (Datei, Link, Speicher): Ein Kästchen ist etwa eine Einheit
// breit, echte Striche bleiben weit darunter. Ohne Grenze legt ein einziger Punkt bei x = 10⁶
// den Satz lahm (densify macht daraus Millionen Punkte), und das bei jedem Start.
const MAX_COORD = 10;
const MAX_POINTS = 2000; // je Strich
const MAX_STROKES = 60; // je Kästchen

function cleanStrokes(strokes) {
  if (!Array.isArray(strokes)) return [];
  return strokes
    .filter((s) => Array.isArray(s))
    .slice(0, MAX_STROKES)
    .map((s) => s
      .filter((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= MAX_COORD && Math.abs(p[1]) <= MAX_COORD)
      .slice(0, MAX_POINTS)
      .map(([x, y]) => [x, y]))
    .filter((s) => s.length > 0);
}

// Name einer Handschrift (R49, „Oma“): eine Zeile ohne Steuerzeichen, höchstens 40 Zeichen.
const MAX_NAME = 40;
function cleanName(name) {
  if (typeof name !== 'string') return '';
  return [...name.replace(/[\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME).join('').trim();
}

// Prüft eine geladene Profil-Datei und gibt ein sauberes Profil zurück.
function parseProfile(json) {
  let data;
  try {
    data = typeof json === 'string' ? JSON.parse(json.replace(/^\uFEFF/, '')) : json;
  } catch {
    throw new Error(tr('Das ist keine Handschrift-Profildatei.'));
  }
  if (!data || data.app !== 'handschrift' || !data.cells || typeof data.cells !== 'object' || Array.isArray(data.cells)) {
    throw new Error(tr('Das ist keine Handschrift-Profildatei.'));
  }
  if (data.version > PROFILE_VERSION) throw new Error(tr('Die Profildatei ist von einer neueren Version.'));
  const cells = {};
  for (const [key, strokes] of Object.entries(data.cells)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= CELL_CHARS.length) continue;
    const clean = cleanStrokes(strokes);
    if (clean.length) cells[index] = clean;
  }
  const custom = {};
  for (const [char, strokes] of Object.entries(data.custom ?? {})) {
    const clean = isCustomChar(char) ? cleanStrokes(strokes) : [];
    if (clean.length) custom[char] = clean;
  }
  // Einstellungen der App beim Sichern (Größe, Papier, Stift …). Geprüft wird beim Benutzen
  // (cleanSettings in compose.js, agent/make.mjs); ältere Dateien haben keine.
  const settings = data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? { ...data.settings } : null;
  // Name der Handschrift, falls sie einen hatte (Sichern einer weiteren Handschrift, R49)
  const name = cleanName(data.name);
  return { ...createProfile(), created: data.created ?? null, cells, custom, ...(settings ? { settings } : {}), ...(name ? { name } : {}) };
}

const filledCount = (profile) => Object.keys(profile.cells).length + Object.keys(profile.custom ?? {}).length;

function bbox(strokes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

function median(values) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Breite einer Glyphe: Umriss der Striche, oder, wenn das Profil Vorschübe kennt (fertige
// Handschriften, presets.js), vom Ursprung bis zum Vorschub wie bei einer Schrift.
function boxOf(strokes, advance) {
  const box = bbox(strokes);
  return advance == null ? box : { ...box, minX: 0, maxX: advance };
}

// Automatische Varianten: Wer nur die Basis schreibt, hat je Zeichen eine Form, und jedes „e“
// sähe gleich aus. Leere Varianten-Plätze der Basis (2. bis 4. Variante, charset.js) bekommen
// beim Setzen eine leicht verzogene Kopie der ersten geschriebenen Form, wie die fertigen
// Handschriften (presets.js). Gespeichert wird davon nichts, geschriebene Varianten haben
// Vorrang. Jeder Platz hat seinen festen Startwert: dieselbe Handschrift sieht immer gleich aus.
// amount: Stärke wie bei vary(), 0 = keine.
function autoCells(cells, amount) {
  const auto = {};
  if (!(amount > 0)) return auto;
  const first = new Map(); // Zeichen → erste geschriebene Form (Schlüssel aufsteigend)
  for (const [key, strokes] of Object.entries(cells)) {
    const char = CELL_CHARS[Number(key)];
    if (strokes?.length && !first.has(char)) first.set(char, strokes);
  }
  for (let i = 0; i < BASE_CELLS; i++) {
    const form = first.get(CELL_CHARS[i]);
    if (form && !cells[i]?.length) auto[i] = vary({ adv: 0, strokes: form }, 0x2545f491 + i * 104729, amount).strokes;
  }
  return auto;
}

// Zeichen → Liste von Varianten {strokes, minX, maxX, minY, maxY, shift}.
// shift verschiebt die Glyphe senkrecht, damit sie auf der Grundlinie sitzt.
// variety: Stärke der automatischen Varianten (autoCells) für die eigene Handschrift.
function glyphTable(profile, { snap = 0.8, variety = 0 } = {}) {
  const table = new Map();
  const auto = autoCells(profile.cells, variety);
  for (const [key, strokes] of Object.entries({ ...profile.cells, ...auto })) {
    if (!strokes.length) continue;
    const char = CELL_CHARS[Number(key)];
    const box = boxOf(strokes, profile.advance?.cells?.[key]);
    const shift = SITS_ON_BASELINE.has(char) ? -box.maxY * snap : 0;
    const variant = { char, cell: Number(key), strokes, ...box, shift, ...(key in auto ? { auto: true } : {}) };
    if (!table.has(char)) table.set(char, []);
    table.get(char).push(variant);
  }
  // Eigene Zeichen stehen so, wie sie im Kästchen geschrieben wurden.
  for (const [char, strokes] of Object.entries(profile.custom ?? {})) {
    if (strokes.length) table.set(char, [{ char, cell: char, strokes, ...boxOf(strokes, profile.advance?.custom?.[char]), shift: 0 }]);
  }
  return table;
}

// Gemessene x-Höhe in Glyphen-Einheiten (Höhe über der Grundlinie nach dem Ausrichten).
function measureXHeight(table) {
  const heights = [];
  for (const [char, variants] of table) {
    if (!X_HEIGHT_CHARS.has(char)) continue;
    for (const v of variants) heights.push(-(v.minY + v.shift));
  }
  const m = median(heights.filter((h) => h > 0.02));
  return m ?? GUIDES.baseline - GUIDES.xline;
}

export { PROFILE_VERSION, createProfile, cleanStrokes, cleanName, parseProfile, filledCount, glyphTable, measureXHeight };
