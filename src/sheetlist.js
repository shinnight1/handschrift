// Welche Arbeitsblätter im Browser liegen (ohne Browser getestet). Die Seiten liegen in IndexedDB
// unter der Id des Blatts (sheet.js); hier steht im localStorage nur, was die Liste „Deine
// Blätter“ braucht, und je Blatt seine Felder unter einem eigenen Schlüssel. So überschreiben sich
// zwei Tabs mit verschiedenen Blättern nicht gegenseitig die Felder. Alle Schlüssel beginnen mit
// handschrift. und fallen so unter „Alle Daten löschen“ (backup.js).

const LIST_KEY = 'handschrift.sheets.v1'; // {current, list: [{id, name, pages, at}]}, neuestes zuerst
const FIELDS_PREFIX = 'handschrift.fields.v1.'; // + Id: Felder dieses Blatts (Array)
const OLD_FIELDS_KEY = 'handschrift.sheet.v1'; // bis Dezember 2026: {id, fields} des einen Blatts

const fieldsKey = (id) => FIELDS_PREFIX + id;
const validId = (id) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id);

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Die Liste, geprüft: Einträge ohne gültige Id fallen weg, neuestes zuerst. */
function readList() {
  const raw = readJson(LIST_KEY);
  const seen = new Set();
  const list = (Array.isArray(raw?.list) ? raw.list : []).flatMap((e) => {
    if (!validId(e?.id) || seen.has(e.id)) return [];
    seen.add(e.id);
    return [{
      id: e.id,
      name: typeof e.name === 'string' && e.name ? e.name.slice(0, 200) : '',
      pages: Number.isInteger(e.pages) && e.pages > 0 ? e.pages : 1,
      at: Number.isFinite(e.at) ? e.at : 0,
    }];
  }).sort((a, b) => b.at - a.at);
  const current = seen.has(raw?.current) ? raw.current : null;
  return { current, list };
}

function writeList({ current, list }) {
  const sorted = [...list].sort((a, b) => b.at - a.at);
  return writeJson(LIST_KEY, { current: sorted.some((e) => e.id === current) ? current : null, list: sorted });
}

const isStored = (id) => readList().list.some((e) => e.id === id);

/**
 * Ein Blatt aufnehmen oder wieder nach vorn holen und zum offenen machen. `at` behält beim
 * Rückgängigmachen den alten Platz in der Liste.
 */
function noteSheet(sheet, { now = Date.now(), at = now, current = true } = {}) {
  const state = readList();
  const entry = { id: sheet.id, name: sheet.name ?? '', pages: sheet.pages?.length || 1, at };
  state.list = [entry, ...state.list.filter((e) => e.id !== sheet.id)];
  if (current) state.current = sheet.id;
  return writeList(state);
}

/** Welches Blatt offen ist (null: keins); es rückt in der Liste nach vorn. */
function setCurrent(id, now = Date.now()) {
  const state = readList();
  const entry = state.list.find((e) => e.id === id);
  if (entry) entry.at = now;
  state.current = entry ? id : null;
  return writeList(state);
}

/**
 * Ein Blatt aus der Liste nehmen, samt seinen Feldern.
 * @returns {{entry: object, fields: any[]|null, current: boolean} | null}  was es war, fürs Rückgängigmachen
 */
function dropSheet(id) {
  const state = readList();
  const entry = state.list.find((e) => e.id === id);
  const fields = readFields(id);
  try { localStorage.removeItem(fieldsKey(id)); } catch { /* gesperrt */ }
  if (!entry) return null;
  const current = state.current === id;
  state.list = state.list.filter((e) => e.id !== id);
  if (current) state.current = null;
  writeList(state);
  return { entry, fields, current };
}

/** Was dropSheet() geliefert hat, wieder in die Liste (Rückgängig). */
function restoreEntry({ entry, fields, current }) {
  const state = readList();
  state.list = [entry, ...state.list.filter((e) => e.id !== entry.id)];
  if (current) state.current = entry.id;
  if (fields) writeFields(entry.id, fields);
  return writeList(state);
}

/** Felder eines Blatts, wie gespeichert (ungeprüft; sheet.js prüft sie gegen die Seiten). */
function readFields(id) {
  const raw = readJson(fieldsKey(id));
  return Array.isArray(raw) ? raw : null;
}

function writeFields(id, fields) {
  return writeJson(fieldsKey(id), fields);
}

/** Für die Liste: wie viele Felder ein Blatt hat und wie viele davon Text. Kreuze (R48) sind keine Felder. */
function fieldStats(id) {
  const fields = (readFields(id) ?? []).filter((f) => !f?.check);
  return { total: fields.length, filled: fields.filter((f) => typeof f?.text === 'string' && f.text.trim()).length };
}

/** Felder von Blättern, die nicht mehr in der Liste stehen (etwa nach einem Absturz beim Löschen). */
function dropOrphanFields() {
  const ids = new Set(readList().list.map((e) => e.id));
  const orphans = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(FIELDS_PREFIX) && !ids.has(key.slice(FIELDS_PREFIX.length))) orphans.push(key);
    }
    for (const key of orphans) localStorage.removeItem(key);
  } catch { /* gesperrt */ }
  return orphans.length;
}

/** Felder aus der Zeit mit nur einem Blatt: {id, fields} oder null. */
function readOldFields() {
  const raw = readJson(OLD_FIELDS_KEY);
  return validId(raw?.id) && Array.isArray(raw.fields) ? raw : null;
}

function dropOldFields() {
  try { localStorage.removeItem(OLD_FIELDS_KEY); } catch { /* gesperrt */ }
}

export {
  LIST_KEY, FIELDS_PREFIX, OLD_FIELDS_KEY, fieldsKey, validId, readList, isStored, noteSheet, setCurrent,
  dropSheet, restoreEntry, readFields, writeFields, fieldStats, dropOrphanFields, readOldFields, dropOldFields,
};
