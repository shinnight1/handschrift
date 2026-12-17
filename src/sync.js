// Abgleich der Handschrift mit einer Kopie woanders (Google Drive, siehe drive.js).
// Ohne Zeitstempel: verglichen wird der Inhalt, Kästchen für Kästchen, in drei Wegen.
// Jedes Gerät hebt den Stand des letzten Abgleichs auf (die Basis, cloud.js). Je Kästchen:
//   hier wie in der Basis      → die Kopie gilt (auch wenn es dort gelöscht wurde),
//   Kopie wie in der Basis     → dieses Gerät gilt (auch gelöscht),
//   beide verschieden geändert → dieses Gerät, aber Schreiben schlägt Löschen.
// So kommen Korrekturen und Löschungen auf allen Geräten an: Was in der Basis stand und auf
// einer Seite fehlt, wurde dort gelöscht (die Basis ist die Löschmarke). Das Format in Drive
// bleibt dabei v1; alte Tabs, die noch offen sind, lesen es weiter.
//
// Ohne Basis (erster Abgleich auf diesem Gerät, auch nach Ab- und wieder Anmelden) entscheidet
// niemand still: Liegen hier und in der Kopie zwei verschiedene Handschriften, heißt das Ergebnis
// 'ask', und wer die App bedient, wählt (prefer). Fehlt nur hier etwas, gibt es nichts zu fragen:
// Laden verliert nichts. Fehlt dagegen in der Kopie etwas von hier, oder ist sie leer, kann es
// dort gelöscht worden sein (auf einem anderen Gerät, auch „Handschrift löschen“). Hochladen
// holte es dann auf alle Geräte zurück; darum auch hier fragen. Gibt es noch keine Kopie, wird
// sie angelegt.
//
// Vor dem Schreiben prüft die Kopie, ob sie sich seit dem Lesen geändert hat (drive.js wirft
// dann code 'conflict'). Dann wird neu gelesen und neu zusammengelegt.

import { createProfile, parseProfile } from './profile.js?v=6bf58f73';
import { encodeStrokes, decodeStrokes } from './store.js?v=d533a5b3';
import { tr } from './i18n.js?v=16afc20f';
import { keepFiner } from './handoff.js?v=a4048b19';

const byNumber = (a, b) => Number(a) - Number(b);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const PARTS = ['cells', 'custom'];
const TRIES = 3; // so oft neu lesen, wenn die Kopie sich beim Schreiben geändert hat

// Immer gleich aufgebauter Text zu einem Profil: gleiche Striche, gleicher Text.
function serialize(profile) {
  const cells = {};
  for (const k of Object.keys(profile.cells).sort(byNumber)) cells[k] = encodeStrokes(profile.cells[k]);
  const custom = {};
  for (const c of Object.keys(profile.custom ?? {}).sort(byText)) custom[c] = encodeStrokes(profile.custom[c]);
  return JSON.stringify({ app: 'handschrift', v: 1, cells, custom });
}

// Liest den Text der Kopie. Wirft bei fremden oder kaputten Dateien code 'format', bei einer
// Datei einer späteren Siebwrite-Version code 'newer', jeweils mit Meldung für die Anzeige
// („Google nicht erreichbar“ wäre falsch und hilft niemandem).
function deserialize(text) {
  const fail = (code, message) => Object.assign(new Error(message), { code });
  let data;
  try { data = JSON.parse(text); } catch { throw fail('format', tr('Die Kopie in Google Drive ist nicht lesbar.')); }
  if (data?.app === 'handschrift' && Number(data.v) > 1) {
    throw fail('newer', tr('Die Kopie in Google Drive ist von einer neueren Siebwrite-Version. Seite neu laden.'));
  }
  if (data?.app !== 'handschrift' || data.v !== 1) throw fail('format', tr('Die Kopie in Google Drive ist nicht lesbar.'));
  const decode = (obj) => Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [k, decodeStrokes(v)]));
  return parseProfile({ app: 'handschrift', version: 1, cells: decode(data.cells), custom: decode(data.custom) });
}

// cyrb53: kurzer Fingerabdruck eines Texts, reicht zum Erkennen von Änderungen.
function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// Fingerabdruck eines Profils: gleich, wenn serialize() denselben Text ergibt.
const fingerprint = (profile) => hashText(serialize(profile));

const isEmpty = (profile) => !Object.keys(profile.cells).length && !Object.keys(profile.custom ?? {}).length;
const encoded = (strokes) => (strokes ? encodeStrokes(strokes) : null);

// Beide zusammen; bei Kästchen, die auf beiden Seiten beschrieben sind, gewinnt `keep`.
function mergeProfiles(keep, fill) {
  return {
    ...createProfile(),
    cells: { ...fill.cells, ...keep.cells },
    custom: { ...fill.custom, ...keep.custom },
  };
}

/**
 * Drei Wege je Kästchen (siehe oben). `base` ist der Stand beim letzten Abgleich.
 * @returns {object} neues Profil
 */
function mergeThree(base, local, theirs) {
  const out = createProfile();
  for (const part of PARTS) {
    const b = base[part] ?? {};
    const l = local[part] ?? {};
    const r = theirs[part] ?? {};
    for (const k of new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)])) {
      const [eb, el, er] = [encoded(b[k]), encoded(l[k]), encoded(r[k])];
      // Nur die Kopie hat sich geändert, oder beide verschieden und hier gelöscht: die Kopie gilt.
      const remote = (el === eb && er !== eb) || (el !== er && el !== eb && er !== eb && el === null);
      const strokes = remote ? r[k] : l[k];
      if (strokes) out[part][k] = strokes;
    }
  }
  return out;
}

/** Steckt `small` ganz in `big` (jedes Kästchen dort mit denselben Strichen)? */
function contains(big, small) {
  return PARTS.every((part) => Object.entries(small[part] ?? {})
    .every(([k, strokes]) => encoded(big[part]?.[k]) === encodeStrokes(strokes)));
}

/** Was sich von `from` zu `to` ändert, in Kästchen: {added, changed, removed}. */
function changes(from, to) {
  const n = { added: 0, changed: 0, removed: 0 };
  for (const part of PARTS) {
    const a = from[part] ?? {};
    const b = to[part] ?? {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!a[k]) n.added++;
      else if (!b[k]) n.removed++;
      else if (encodeStrokes(a[k]) !== encodeStrokes(b[k])) n.changed++;
    }
  }
  return n;
}

/**
 * Ein Abgleich.
 * @param {object} o
 * @param {object} o.local   Profil auf diesem Gerät
 * @param {object|null} [o.base]  Profil beim letzten Abgleich (Basis); null = unbekannt
 * @param {string|null} [o.basePrint]  Fingerabdruck beim letzten Abgleich, null = noch nie.
 *   Ältere Fassungen der App hoben nur ihn auf; stimmt eine Seite damit überein, ist sie die Basis.
 * @param {'remote'|'local'|'merge'|'replace'|null} [o.prefer]  Wahl nach 'ask': die aus der Kopie,
 *   die von diesem Gerät oder beide zusammen (dieses Gerät gewinnt). 'replace': eine unlesbare
 *   Kopie durch die von diesem Gerät ersetzen (eine lesbare wird normal abgeglichen).
 * @param {{read: () => Promise<string|null>, write: (text: string) => Promise<void>}} o.remote
 *   write wirft code 'conflict', wenn sich die Kopie seit dem letzten read() geändert hat.
 * @returns {Promise<{action: string, profile: object|null, base: string|null, text: string|null, theirs: object|null}>}
 *   action: 'same' | 'upload' | 'download' | 'merge' | 'ask'.
 *   profile: neues Profil für dieses Gerät oder null, wenn es bleibt, wie es ist.
 *   base, text: Fingerabdruck und Text des abgeglichenen Stands (neue Basis); bei 'ask' null.
 *   theirs: die Kopie, wie sie gelesen wurde (null: keine oder unlesbar).
 */
async function syncProfile(o) {
  for (let tries = 1; ; tries++) {
    try {
      return await syncOnce(o);
    } catch (e) {
      if (e?.code !== 'conflict' || tries >= TRIES) throw e;
    }
  }
}

async function syncOnce({ local, base = null, basePrint = null, prefer = null, remote }) {
  const text = await remote.read();
  let theirs = null;
  let broken = false;
  if (text !== null) {
    try {
      theirs = deserialize(text);
    } catch (e) {
      // Unlesbare Kopie: nur auf ausdrücklichen Wunsch ersetzen, eine neuere nie.
      if (prefer !== 'replace' || e.code !== 'format') throw e;
      broken = true;
    }
  }
  const mine = fingerprint(local);
  const result = async (profile, action) => {
    const next = serialize(profile ?? local);
    if (action === 'upload' || action === 'merge') await remote.write(next);
    return { action, profile, base: hashText(next), text: next, theirs };
  };

  if (broken) return result(null, 'upload');
  if (!theirs) {
    // Noch keine Kopie: anlegen, sobald es etwas zu sichern gibt.
    return result(null, isEmpty(local) ? 'same' : 'upload');
  }
  const their = fingerprint(theirs);
  if (their === mine) return result(null, 'same');

  // Die Basis: aufgehoben, oder (ältere Fassung) die Seite, die zum Fingerabdruck passt.
  const known = base ?? (basePrint === mine ? local : basePrint === their ? theirs : null);
  let merged;
  if (known) merged = mergeThree(known, local, theirs);
  else if (basePrint) merged = mergeProfiles(local, theirs); // abgeglichen, aber Basis unbekannt (alte Fassung)
  else if (prefer === 'remote') merged = theirs;
  else if (prefer === 'local') merged = local;
  else if (prefer === 'merge') merged = mergeProfiles(local, theirs);
  // Hier leer oder nur ein Teil der Kopie. Auch, wenn die Handschrift per Mitnehmen-Link herkam
  // (auf Tausendstel gerundet, handoff.js): Dann ist es dieselbe wie in der Kopie, nur ungenauer.
  else if (contains(theirs, keepFiner(local, theirs))) merged = theirs;
  else return { action: 'ask', profile: null, base: null, text: null, theirs }; // auch: Kopie leer oder ein Teil von hier

  const both = fingerprint(merged);
  if (both === mine) return result(null, 'upload');
  return result(merged, both === their ? 'download' : 'merge');
}

export { serialize, deserialize, hashText, fingerprint, mergeProfiles, mergeThree, contains, changes, syncProfile };
