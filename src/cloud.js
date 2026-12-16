// "Mit Google anmelden": oben rechts der Anmeldeknopf oder, angemeldet, das Profilbild
// mit einem Punkt für den Abgleich; ein Fenster zum An- und Abmelden; Abgleich nach jeder
// Änderung. Die Handschrift bleibt zuerst im Browser; Google Drive
// ist eine zusätzliche Kopie (Regeln in sync.js, Google in drive.js).

import { configured, prepare, ready, requestToken, revoke, whoAmI, appFile } from './drive.js?v=bbe3a709';
import { syncProfile, fingerprint, deserialize, hashText } from './sync.js?v=c0374b43';
import { lang, tr } from './i18n.js?v=23979804';

const KEY = 'handschrift.google.v1';
// Der Stand beim letzten Abgleich als Text (wie in Drive): die Basis, an der sync.js je Kästchen
// sieht, welche Seite etwas geändert oder gelöscht hat. Gilt nur, solange ihr Fingerabdruck zu
// `base` in KEY passt.
const BASE_KEY = 'handschrift.google.base.v1';
const DELAY = 2000; // nach der letzten Änderung, damit nicht jeder Strich hochgeladen wird

const $ = (id) => document.getElementById(id);

// Die Anmeldung, wie sie gerade im localStorage steht: Text, null (keine) oder undefined
// (Speicher gesperrt).
function readRaw() {
  try { return localStorage.getItem(KEY); } catch { return undefined; }
}
function parseState(raw) {
  try { return JSON.parse(raw ?? 'null') ?? {}; } catch { return {}; }
}

// Die Basis, wenn sie zum letzten Abgleich passt. Sonst null: Dann hat etwa ein anderer Tab
// inzwischen abgeglichen, der Speicher war beim Schreiben voll, oder eine ältere Fassung der
// App hat abgeglichen (die hob nur den Fingerabdruck auf; sync.js kommt damit zurecht).
function readBase(print) {
  if (!print) return null;
  try {
    const text = localStorage.getItem(BASE_KEY);
    return text && hashText(text) === print ? deserialize(text) : null;
  } catch {
    return null;
  }
}
function writeBase(text) {
  try {
    if (text) localStorage.setItem(BASE_KEY, text);
    else localStorage.removeItem(BASE_KEY);
  } catch {
    try { localStorage.removeItem(BASE_KEY); } catch { /* gesperrt: dann gibt es auch keine alte */ }
  }
}

// Zeitpunkt in Worten: heute oder gestern mit Uhrzeit, sonst Datum mit Uhrzeit.
function whenLabel(at, now = Date.now()) {
  const time = new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const day = (t) => new Date(t).toDateString();
  if (day(at) === day(now)) return tr('heute, {time}', { time });
  if (day(at) === day(now - 864e5)) return tr('gestern, {time}', { time });
  return `${new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'long' })}, ${time}`;
}

/**
 * Abgleich in Worten und als Punkt ('pending' | 'error' | 'cloud'), am Profilbild und im Fenster.
 * Ohne gültiges Token fragt die App Drive nicht. Dann steht nie „Auf allen Geräten“, sondern
 * wann zuletzt abgeglichen wurde: In Drive kann längst ein neuerer Stand liegen.
 * @param {object} s
 * @param {boolean} [s.busy]  Abgleich läuft
 * @param {string|null} [s.error]  Meldung des letzten Abgleichs
 * @param {boolean} [s.asking]  zwei verschiedene Handschriften, die Wahl steht aus
 * @param {boolean} [s.dirty]  hier geändert seit dem letzten Abgleich
 * @param {boolean} [s.token]  gültiges Token
 * @param {number|null} [s.syncedAt]  letzter gelungener Abgleich
 * @returns {[string, string]}
 */
function syncStatus({ busy = false, error = null, asking = false, dirty = false, token = false, syncedAt = null }, now = Date.now()) {
  if (busy) return [tr('Gleiche ab'), 'pending'];
  if (error) return [error, 'error'];
  if (asking) return [tr('Wähle, welche Handschrift bleibt'), 'pending'];
  if (token) return dirty ? [tr('Gleiche gleich ab'), 'pending'] : [tr('Auf allen Geräten'), 'cloud'];
  if (dirty || !syncedAt) return [tr('Nicht abgeglichen'), 'pending'];
  return [tr('Zuletzt abgeglichen: {when}', { when: whenLabel(syncedAt, now) }), 'pending'];
}

/**
 * @param {object} hooks
 * @param {() => object} hooks.getProfile
 * @param {(profile: object, action: string) => boolean} hooks.applyProfile  false: gerade nicht (Strich
 *   läuft). action wie in sync.js, dazu 'choice': gewählt, die Handschrift aus Google Drive
 * @param {(message: string, action?: {label: string, run: () => void}) => void} hooks.toast
 * @param {() => void} hooks.onChange  nach An- und Abmelden
 * @param {() => void} [hooks.onSynced]  nach jedem Abgleich (auch einem gescheiterten)
 * @param {(o: {local: object, theirs: object}) => Promise<'remote'|'local'|'merge'|null>} hooks.choose
 *   Erster Abgleich mit zwei verschiedenen Handschriften: welche bleibt? null: später
 * @param {(theirs: object) => boolean} hooks.keep  die Handschrift aus Drive, die gleich ersetzt
 *   wird, als vorige aufheben; true, wenn sie aufgehoben ist
 * @param {() => void} hooks.askSignOut  Abmelden: fragen, ob die Handschrift auch hier weg soll
 */
function createCloud(hooks) {
  let seen = readRaw(); // so stand die Anmeldung zuletzt im localStorage (gelesen oder gespeichert)
  let state = parseState(seen); // {on, email, name, photo, token, expires, base, fileId, syncedAt}
  let epoch = 0; // zählt hoch, wenn `state` von außen ersetzt wird: laufende Abgleiche gelten nicht mehr
  let local = 'idle'; // Speichern im Browser: 'idle' | 'saved' | 'error'
  let busy = false;
  let again = false;
  let error = null;
  let fix = null; // was gegen `error` hilft: 'replace' (Kopie ersetzen) oder 'reload' (Seite neu laden)
  let asking = false; // zwei verschiedene Handschriften beim ersten Abgleich: Wahl steht aus
  let dirty = false;
  let timer = null;
  let expiryTimer = null;
  let stopped = false; // nach forget() und stop(): nichts mehr speichern, kein Abgleich mehr

  // Ein anderer Tab hat sich an- oder abgemeldet, abgeglichen oder alle Daten gelöscht: dessen
  // Stand gilt. Sonst schriebe dieser Tab seine veraltete Anmeldung zurück, und ein Abgleich mit
  // altem `base` und inzwischen leerem Profil hielte das Leere für neu und leerte Google Drive.
  // Nachgesehen wird beim Ereignis `storage` und vor jedem Abgleich und Speichern (falls ein
  // schlafender Tab das Ereignis verpasst hat). true, wenn sich etwas geändert hat.
  function follow() {
    const raw = readRaw();
    if (stopped || raw === undefined || raw === seen) return false;
    seen = raw;
    state = parseState(raw);
    epoch++;
    clearTimeout(timer);
    error = null;
    fix = null;
    asking = false;
    dirty = Boolean(state.on) && fingerprint(hooks.getProfile()) !== state.base;
    render();
    hooks.onChange();
    return true;
  }

  // Speichern. Hat ein anderer Tab die Anmeldung inzwischen geändert, gilt dessen Stand (follow).
  // force: An- und Abmelden auf diesem Tab gehen vor.
  const save = (force = false) => {
    if (stopped || (!force && follow())) return;
    try {
      const raw = JSON.stringify(state);
      localStorage.setItem(KEY, raw);
      seen = raw;
    } catch { /* egal */ }
  };
  const hasToken = () => Boolean(state.token) && state.expires - 60000 > Date.now();
  const status = () => syncStatus({ busy, error, asking, dirty, token: hasToken(), syncedAt: state.syncedAt ?? null });

  // Profilbild von Google, sonst der erste Buchstabe des Namens
  function face(img, initial) {
    const who = state.name || state.email || 'G';
    initial.textContent = who.trim()[0]?.toUpperCase() ?? 'G';
    if (!state.photo) { img.hidden = true; return; }
    if (img.getAttribute('src') !== state.photo) {
      img.hidden = true;
      img.onload = () => { img.hidden = false; };
      img.onerror = () => { img.hidden = true; };
      img.src = state.photo;
    }
  }

  function render() {
    const btn = $('cloud-btn');
    btn.hidden = !configured();
    btn.classList.toggle('is-on', Boolean(state.on));
    clearTimeout(expiryTimer);
    if (!state.on) {
      btn.removeAttribute('title');
      btn.setAttribute('aria-label', tr('Mit Google anmelden'));
      return;
    }
    // Läuft das Token ab, während die Seite offen ist: dann nicht mehr „Auf allen Geräten“
    if (hasToken()) expiryTimer = setTimeout(render, state.expires - 60000 - Date.now() + 500);
    const [text, dot] = status();
    const who = state.name || state.email || tr('dein Google-Konto');
    btn.dataset.state = dot;
    btn.title = `${who} · ${text}`;
    btn.setAttribute('aria-label', `${who}: ${text}`);
    face($('cloud-pic'), $('cloud-initial'));
    if ($('cloud-dialog').open) renderDialog();
  }

  // Name, Adresse und Bild des Kontos; fehlt bei Anmeldungen von vor dem Profilbild
  async function refreshWho() {
    try { Object.assign(state, await whoAmI(state.token)); save(); render(); } catch { /* nur Anzeige */ }
  }

  // Nach jeder Änderung am Profil (Strich, Laden, Löschen, Link).
  function changed() {
    if (stopped || !state.on) return;
    clearTimeout(timer);
    dirty = true; // bis zum Nachsehen: lieber "gleich" als zu früh "auf allen Geräten"
    render();
    timer = setTimeout(() => {
      dirty = fingerprint(hooks.getProfile()) !== state.base;
      // Steht die Wahl zwischen zwei Handschriften aus, wartet der Abgleich auf sie.
      if (dirty && hasToken() && !asking) sync();
      else render();
    }, DELAY);
  }

  /**
   * Ein Abgleich mit Google Drive.
   * @param {object} [o]
   * @param {'remote'|'local'|'merge'|'replace'|null} [o.prefer]  Wahl, siehe syncProfile()
   * @param {boolean} [o.ask]  auf Tipp: bei zwei verschiedenen Handschriften gleich fragen
   */
  async function sync({ prefer = null, ask = false } = {}) {
    if (stopped) return null;
    follow();
    if (!state.on || !state.token) { render(); return null; }
    if (busy) { again = true; return null; }
    busy = true;
    error = null;
    fix = null;
    render();
    let result = null;
    const run = epoch;
    // Während des Abgleichs von einem anderen Tab ersetzt (abgemeldet, alles gelöscht)?
    const gone = () => { follow(); return stopped || run !== epoch; };
    try {
      const before = hooks.getProfile();
      const remote = appFile(state.token, state.fileId ?? null, (id) => { if (run === epoch) state.fileId = id; });
      result = await syncProfile({ local: before, base: readBase(state.base), basePrint: state.base ?? null, prefer, remote });
      if (gone()) {
        result = null; // nichts übernehmen und nichts speichern: der andere Tab hat entschieden
      } else if (result.action === 'ask') {
        asking = true; // nichts geschrieben; wer die App bedient, wählt (choose)
        save();
      } else if (result.profile && (fingerprint(hooks.getProfile()) !== fingerprint(before)
        || !hooks.applyProfile(result.profile, prefer === 'remote' ? 'choice' : result.action))) {
        // Hat sich hier während des Abgleichs etwas getan, kommt erst der nächste Durchgang.
        again = true;
        save();
      } else {
        asking = false;
        // Gewählt: Die Handschrift in Drive wird ersetzt. Sie bleibt hier als vorige.
        if ((prefer === 'local' || prefer === 'merge') && result.theirs) result.kept = hooks.keep(result.theirs);
        state.base = result.base;
        state.syncedAt = Date.now();
        writeBase(result.text);
        save();
      }
    } catch (e) {
      if (gone()) { /* Fehler eines Abgleichs, der nicht mehr gilt */ }
      else if (e.code === 'auth') { state.token = null; save(); }
      else if (e.code === 'format') { error = e.message; fix = 'replace'; }
      else if (e.code === 'newer') { error = e.message; fix = 'reload'; }
      else if (e.code === 'conflict') error = e.message;
      else error = e.code === 'denied' ? tr('Kein Zugriff bei Google') : tr('Google nicht erreichbar');
      result = null;
    } finally {
      busy = false;
      dirty = fingerprint(hooks.getProfile()) !== state.base;
      render();
      renderDialog();
      hooks.onSynced?.();
      if (again) { again = false; changed(); }
    }
    if (ask && result?.action === 'ask') return choose(result.theirs);
    return result;
  }

  // Zwei verschiedene Handschriften beim ersten Abgleich: fragen, welche bleibt, und dann mit
  // der Wahl neu abgleichen (Drive kann sich beim Überlegen geändert haben).
  async function choose(theirs) {
    $('cloud-dialog').close();
    const pick = await hooks.choose({ local: hooks.getProfile(), theirs });
    if (!pick || stopped || !state.on) return null;
    return sync({ prefer: pick });
  }

  // Nach einem Abgleich auf Tipp sagen, was passiert ist. Kam ein neuer Stand, meldet app.js
  // das selbst (mit Rückgängig).
  function report(res, first = false) {
    if (!res || res.profile || res.action === 'ask') return;
    if (res.kept) hooks.toast(tr('In Google Drive liegt jetzt die Handschrift von diesem Gerät. Die von dort bleibt hier als vorige.'));
    else if (first) hooks.toast(tr('Angemeldet'));
    else hooks.toast(res.action === 'same' ? tr('Alles schon gleich') : tr('Abgeglichen'));
  }

  // Abgleich auf Tipp: holt bei Bedarf ein neues Token (Fenster von Google).
  async function syncNow(o = {}) {
    follow();
    if (stopped || !state.on) { renderDialog(); return null; }
    if (!hasToken()) {
      try {
        Object.assign(state, await requestToken(state.email));
        save();
        if (!state.photo) refreshWho();
      } catch (e) {
        $('cloud-dialog').close(); // sonst liegt die Meldung hinter dem Fenster
        hooks.toast(e.code === 'blocked' ? tr('Das Google-Fenster wurde blockiert. Pop-ups erlauben.') : e.message);
        return null;
      }
    }
    return sync({ ask: true, ...o });
  }
  const tap = async () => report(await syncNow());

  // ---------- Fenster ----------

  function renderDialog() {
    const on = Boolean(state.on);
    $('cloud-title').textContent = on ? tr('Angemeldet') : tr('Mit Google anmelden');
    $('cloud-intro').hidden = on;
    $('cloud-account').hidden = !on;
    $('cloud-connect').hidden = on;
    $('cloud-sync-now').hidden = !on;
    $('cloud-replace').hidden = !on || fix !== 'replace';
    $('cloud-reload').hidden = !on || fix !== 'reload';
    $('cloud-disconnect').hidden = !on;
    $('cloud-sync-now').disabled = busy;
    $('cloud-replace').disabled = busy;
    if (!on) return;
    const [text, dot] = status();
    $('cloud-name').textContent = state.name || state.email || tr('dein Google-Konto');
    $('cloud-email').textContent = state.name ? state.email : '';
    $('cloud-state').textContent = text;
    $('cloud-state').dataset.state = dot;
    face($('cloud-account-pic'), $('cloud-account-initial'));
  }

  function open() {
    follow();
    renderDialog();
    $('cloud-dialog').showModal();
    // Mit gültigem Token braucht der Abgleich Google nicht. Sonst das Google-Skript jetzt laden
    // (auch angemeldet: beim Start war vielleicht kein Netz); der Knopf wartet darauf, denn das
    // Fenster von Google geht nur direkt aus einem Tipp heraus auf.
    if (state.on && hasToken()) return;
    const btn = state.on ? $('cloud-sync-now') : $('cloud-connect');
    btn.disabled = true;
    prepare()
      .then(() => { btn.disabled = busy && state.on; })
      .catch((e) => { $('cloud-dialog').close(); hooks.toast(e.message); });
  }

  async function connect() {
    let token;
    try {
      token = await requestToken();
    } catch (e) {
      $('cloud-dialog').close(); // sonst liegt die Meldung hinter dem Fenster
      hooks.toast(e.code === 'blocked' ? tr('Das Google-Fenster wurde blockiert. Pop-ups erlauben.') : e.message);
      return;
    }
    $('cloud-dialog').close();
    // Neues Konto: nichts vom vorigen übernehmen, auch nicht den Stand (base). Der erste Abgleich
    // fragt, wenn hier und in Drive zwei verschiedene Handschriften liegen.
    state = { on: true, ...token, base: null, fileId: null };
    writeBase(null);
    asking = false;
    epoch++;
    save(true);
    try { Object.assign(state, await whoAmI(state.token)); } catch { /* Name ist nur Anzeige */ }
    save();
    hooks.onChange();
    report(await sync({ ask: true }), true);
  }

  // Abmelden. message: Meldung danach (null: die macht, wer abmeldet).
  function disconnect(message = tr('Abgemeldet')) {
    revoke(state.token);
    state = {};
    writeBase(null);
    epoch++;
    save(true);
    error = null;
    fix = null;
    asking = false;
    dirty = false;
    $('cloud-dialog').close();
    render();
    hooks.onChange();
    if (message) hooks.toast(message);
  }

  $('cloud-btn').addEventListener('click', open);
  $('cloud-connect').addEventListener('click', connect);
  $('cloud-sync-now').addEventListener('click', tap);
  // Unlesbare Kopie in Drive: durch die von diesem Gerät ersetzen (sync.js ersetzt nur, wenn sie
  // dann immer noch unlesbar ist).
  $('cloud-replace').addEventListener('click', async () => {
    const res = await syncNow({ prefer: 'replace' });
    if (res?.action === 'upload' && !res.theirs) hooks.toast(tr('Kopie in Google Drive ersetzt'));
    else report(res);
  });
  $('cloud-reload').addEventListener('click', () => location.reload());
  // Abmelden: erst fragen (app.js), ob die Handschrift auch von diesem Gerät soll.
  $('cloud-disconnect').addEventListener('click', () => {
    $('cloud-dialog').close();
    hooks.askSignOut();
  });
  $('cloud-close').addEventListener('click', () => $('cloud-dialog').close());

  // Zurück in die App: nachsehen, ob ein anderes Gerät etwas geändert hat (und vorher, ob ein
  // anderer Tab die Anmeldung geändert hat: follow() in sync()). Ohne Token nur die Anzeige.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.on) return;
    if (hasToken()) sync();
    else render();
  });
  addEventListener('storage', (e) => {
    if (e.storageArea === localStorage && (e.key === KEY || e.key === null)) follow();
  });

  return {
    get available() { return configured(); },
    get on() { return Boolean(state.on); },
    // Der Stand hier ist der vom letzten Abgleich (nichts Neues, das noch nicht in Drive wäre)
    get current() { return Boolean(state.on) && fingerprint(hooks.getProfile()) === state.base; },
    // Letzter gelungener Abgleich: {at, print} (print wie fingerprint() in sync.js), sonst null
    get synced() { return state.on && state.syncedAt ? { at: state.syncedAt, print: state.base ?? null } : null; },
    open,
    changed,
    syncNow: tap,
    disconnect,
    // Browser-Speicher voll: Die Basis ist nur eine Hilfe für den Abgleich (ohne sie legt er bei
    // Änderungen auf beiden Seiten wie früher zusammen). true, wenn es eine freizugeben gab.
    dropBase() {
      try { if (localStorage.getItem(BASE_KEY) === null) return false; } catch { return false; }
      writeBase(null);
      return true;
    },
    // Ergebnis vom Speichern im Browser (store.js); die Warnung zeigt app.js
    localStatus(s) {
      local = s;
    },
    // Alle Daten löschen: Zugang bei Google zurückgeben, solange er gilt (höchstens 3 s warten),
    // und alles vergessen. Die Kopie in Google Drive bleibt.
    async forget() {
      const token = hasToken() ? state.token : null;
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiryTimer);
      epoch++;
      state = {};
      try { localStorage.removeItem(KEY); } catch { /* egal */ }
      writeBase(null);
      if (token) await Promise.race([revoke(token), new Promise((r) => setTimeout(r, 3000))]);
    },
    // Ein anderer Tab löscht gerade alle Daten (und meldet dort ab): hier nichts mehr speichern
    // und nicht mehr abgleichen, bis die Seite neu lädt. Anfassen muss dieser Tab nichts.
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiryTimer);
      epoch++;
    },
    start() {
      render();
      if (!configured() || !state.on) return;
      // Schon verbunden: Google vorladen, damit "Abgleichen" das Fenster sofort öffnen kann.
      prepare().catch(() => {});
      dirty = fingerprint(hooks.getProfile()) !== state.base;
      if (hasToken()) {
        sync();
        if (!state.photo) refreshWho();
        return;
      }
      render();
      // Token abgelaufen: Drive wurde nicht gefragt. Sagen, wann zuletzt abgeglichen wurde, und
      // den Abgleich anbieten, bevor jemand auf einem alten Stand weiterschreibt.
      hooks.toast(status()[0], { label: tr('Abgleichen'), run: () => (ready() ? tap() : open()) });
    },
  };
}

export { createCloud, syncStatus, whenLabel, BASE_KEY };
