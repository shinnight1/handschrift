// "Mit Google anmelden": oben rechts der Anmeldeknopf oder, angemeldet, das Profilbild
// mit einem Punkt für den Abgleich; ein Fenster zum An- und Abmelden; Abgleich nach jeder
// Änderung. Die Handschrift bleibt zuerst im Browser; Google Drive
// ist eine zusätzliche Kopie (Regeln in sync.js, Google in drive.js).

import { configured, prepare, requestToken, revoke, whoAmI, appFile } from './drive.js?v=c2666ebd';
import { syncProfile, fingerprint } from './sync.js?v=1ca6c536';
import { tr } from './i18n.js?v=ace15803';

const KEY = 'handschrift.google.v1';
const DELAY = 2000; // nach der letzten Änderung, damit nicht jeder Strich hochgeladen wird

const $ = (id) => document.getElementById(id);

function readState() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}; } catch { return {}; }
}

/**
 * @param {object} hooks
 * @param {() => object} hooks.getProfile
 * @param {(profile: object, action: string) => boolean} hooks.applyProfile  false: gerade nicht (Strich läuft)
 * @param {(message: string) => void} hooks.toast
 * @param {() => void} hooks.onChange  nach An- und Abmelden
 * @param {() => void} [hooks.onSynced]  nach jedem Abgleich (auch einem gescheiterten)
 */
function createCloud(hooks) {
  let state = readState(); // {on, email, name, photo, token, expires, base, fileId, syncedAt}
  let local = 'idle'; // Speichern im Browser: 'idle' | 'saved' | 'error'
  let busy = false;
  let again = false;
  let error = null;
  let dirty = false;
  let timer = null;
  let stopped = false; // nach forget(): nichts mehr speichern, auch kein laufender Abgleich

  const save = () => {
    if (stopped) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* egal */ }
  };
  const hasToken = () => Boolean(state.token) && state.expires - 60000 > Date.now();

  // Abgleich in Worten und als Punkt: am Profilbild und im Fenster
  function status() {
    if (busy) return [tr('Gleiche ab'), 'pending'];
    if (error) return [error, 'error'];
    if (dirty) return [hasToken() ? tr('Gleiche gleich ab') : tr('Nicht abgeglichen'), 'pending'];
    return [tr('Auf allen Geräten'), 'cloud'];
  }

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
    if (!state.on) {
      btn.removeAttribute('title');
      btn.setAttribute('aria-label', tr('Mit Google anmelden'));
      return;
    }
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
    if (!state.on) return;
    clearTimeout(timer);
    dirty = true; // bis zum Nachsehen: lieber "gleich" als zu früh "auf allen Geräten"
    render();
    timer = setTimeout(() => {
      dirty = fingerprint(hooks.getProfile()) !== state.base;
      if (dirty && hasToken()) sync();
      else render();
    }, DELAY);
  }

  async function sync() {
    if (busy) { again = true; return; }
    busy = true;
    error = null;
    render();
    let result = null;
    try {
      const before = hooks.getProfile();
      const remote = appFile(state.token, state.fileId ?? null, (id) => { state.fileId = id; });
      result = await syncProfile({ local: before, base: state.base ?? null, remote });
      // Hat sich hier während des Abgleichs etwas getan, kommt erst der nächste Durchgang.
      if (result.profile && (fingerprint(hooks.getProfile()) !== fingerprint(before) || !hooks.applyProfile(result.profile, result.action))) {
        again = true;
      } else {
        state.base = result.base;
        state.syncedAt = Date.now();
      }
      save();
    } catch (e) {
      if (e.code === 'auth') { state.token = null; save(); }
      else if (e.code === 'format') error = e.message;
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
    return result;
  }

  // Abgleich auf Tipp: holt bei Bedarf ein neues Token (Fenster von Google).
  async function syncNow() {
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
    return sync();
  }

  // ---------- Fenster ----------

  function renderDialog() {
    const on = Boolean(state.on);
    $('cloud-title').textContent = on ? tr('Angemeldet') : tr('Mit Google anmelden');
    $('cloud-intro').hidden = on;
    $('cloud-account').hidden = !on;
    $('cloud-connect').hidden = on;
    $('cloud-sync-now').hidden = !on;
    $('cloud-disconnect').hidden = !on;
    $('cloud-sync-now').disabled = busy;
    if (!on) return;
    const [text, dot] = status();
    $('cloud-name').textContent = state.name || state.email || tr('dein Google-Konto');
    $('cloud-email').textContent = state.name ? state.email : '';
    $('cloud-state').textContent = text;
    $('cloud-state').dataset.state = dot;
    face($('cloud-account-pic'), $('cloud-account-initial'));
  }

  function open() {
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
    // Neues Konto: nichts vom vorigen übernehmen, auch nicht den Stand (base).
    state = { on: true, ...token, base: null, fileId: null };
    try { Object.assign(state, await whoAmI(state.token)); } catch { /* Name ist nur Anzeige */ }
    save();
    hooks.onChange();
    const res = await sync();
    if (res?.action === 'upload' || res?.action === 'same') hooks.toast(tr('Angemeldet'));
  }

  function disconnect() {
    revoke(state.token);
    state = {};
    save();
    error = null;
    dirty = false;
    $('cloud-dialog').close();
    render();
    hooks.onChange();
    hooks.toast(tr('Abgemeldet'));
  }

  $('cloud-btn').addEventListener('click', open);
  $('cloud-connect').addEventListener('click', connect);
  $('cloud-sync-now').addEventListener('click', async () => {
    const res = await syncNow();
    if (res) hooks.toast(res.action === 'same' ? tr('Alles schon gleich') : tr('Abgeglichen'));
  });
  $('cloud-disconnect').addEventListener('click', disconnect);
  $('cloud-close').addEventListener('click', () => $('cloud-dialog').close());

  // Zurück in die App: nachsehen, ob ein anderes Gerät etwas geändert hat.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.on && hasToken()) sync();
  });

  return {
    get available() { return configured(); },
    get on() { return Boolean(state.on); },
    // Letzter gelungener Abgleich: {at, print} (print wie fingerprint() in sync.js), sonst null
    get synced() { return state.on && state.syncedAt ? { at: state.syncedAt, print: state.base ?? null } : null; },
    open,
    changed,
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
      state = {};
      try { localStorage.removeItem(KEY); } catch { /* egal */ }
      if (token) await Promise.race([revoke(token), new Promise((r) => setTimeout(r, 3000))]);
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
      } else render();
    },
  };
}

export { createCloud };
