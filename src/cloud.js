// Geräte verbinden über Google: oben rechts der ruhige Knopf „Geräte verbinden“ oder, angemeldet,
// das Profilbild mit einem Punkt für den Abgleich; ein Fenster zum An- und Abmelden (erst dort
// steht der Google-Knopf, mit einem Satz, wozu und dass es freiwillig ist; erst er lädt Google);
// Abgleich nach jeder
// Änderung. Die Handschrift bleibt zuerst im Browser; Google Drive
// ist eine zusätzliche Kopie (Regeln in sync.js, Google in drive.js).

import { configured, prepare, ready, requestToken, revoke, whoAmI, appFile } from './drive.js?v=d9eb587d';
import { syncProfile, fingerprint, serialize, deserialize, hashText } from './sync.js?v=bf8c0e4a';
import { lang, tr } from './i18n.js?v=32ac0f42';

const KEY = 'handschrift.google.v1';
// Der Stand beim letzten Abgleich als Text (wie in Drive): die Basis, an der sync.js je Kästchen
// sieht, welche Seite etwas geändert oder gelöscht hat. Gilt nur, solange ihr Fingerabdruck zu
// `base` in KEY passt.
const BASE_KEY = 'handschrift.google.base.v1';
const DELAY = 2000; // nach der letzten Änderung, damit nicht jeder Strich hochgeladen wird
// So lange im Hintergrund (andere App, anderer Tab), dann gilt die Rückkehr wie neu öffnen
const AWAY = 15 * 60000;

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
// Eine Kopie des Profils (Kästchen und eigene Zeichen): Striche ändern store.profile an Ort
// und Stelle, ein Abgleich soll aber mit dem Stand rechnen, den er zu Beginn gesehen hat.
const copyOf = (p) => ({ ...p, cells: { ...p.cells }, custom: { ...p.custom } });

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
 * Abgleich in Worten und als Punkt, am Profilbild und im Fenster: 'pending' (läuft gleich oder
 * gerade; nur dann pulsiert der Punkt), 'ask' (die Wahl steht aus), 'stale' (ohne Token, Stand
 * unbekannt), 'error' oder 'cloud'. Pulsieren darf nur echtes Warten, das von selbst endet; ein
 * Ruhezustand steht still (Gestaltungsregel G05, WCAG 2.2.2).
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
  if (asking) return [tr('Wähle, welche Handschrift bleibt'), 'ask'];
  if (token) return dirty ? [tr('Wird abgeglichen …'), 'pending'] : [tr('Auf allen Geräten'), 'cloud'];
  if (dirty || !syncedAt) return [tr('Nicht abgeglichen'), 'stale'];
  return [tr('Zuletzt abgeglichen: {when}', { when: whenLabel(syncedAt, now) }), 'stale'];
}

/**
 * @param {object} hooks
 * @param {() => object} hooks.getProfile  die Handschrift, die abgeglichen wird: immer die Haupt-Handschrift (R49)
 * @param {(profile: object, action: string, theirs: object|null) => boolean} hooks.applyProfile  false:
 *   gerade nicht (Strich läuft). action wie in sync.js, dazu 'choice': gewählt, die Handschrift aus
 *   Google Drive (theirs: die Kopie dort, wie sie gelesen wurde)
 * @param {(message: string, action?: {label: string, run: () => void}) => void} hooks.toast
 * @param {() => void} hooks.onChange  nach An- und Abmelden
 * @param {() => void} [hooks.onSynced]  nach jedem Abgleich (auch einem gescheiterten)
 * @param {(o: {local: object, theirs: object}) => Promise<'remote'|'local'|'merge'|null>} hooks.choose
 *   Erster Abgleich mit zwei verschiedenen Handschriften: welche bleibt? null: später
 * @param {(theirs: object, next: object) => boolean} hooks.keep  die Handschrift aus Drive, die dort
 *   gerade durch `next` ersetzt wurde, als vorige aufheben; true, wenn sie aufgehoben ist
 * @param {() => void} hooks.askSignOut  Abmelden: fragen, ob die Handschrift auch hier weg soll
 * @param {() => string} [hooks.handsNote]  Satz für das Fenster, wenn es weitere Handschriften gibt
 */
function createCloud(hooks) {
  let seen = readRaw(); // so stand die Anmeldung zuletzt im localStorage (gelesen oder gespeichert)
  // {on, email, name, photo, token, expires, base, fileId, syncedAt, behind}. behind: Der letzte
  // Abgleich ergab einen neuen Stand, den dieses Gerät noch nicht übernommen hat (Strich lief).
  let state = parseState(seen);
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
  let running = null; // Ende des laufenden Abgleichs (Promise), solange busy
  let chosen = false; // „Die aus Google Drive“ gewählt, kommt aber erst im nächsten Durchgang an
  let unasked = false; // nach dem Anmelden: noch kein Abgleich mit Frage kam zu einem Ergebnis (sonst fragt connect)
  let last = null; // Ergebnis des letzten gültigen Abgleichs (für die Meldung nach dem Anmelden)
  const taps = new Set(); // laufende Abgleiche auf Tipp (syncNow), samt ihrer Frage
  let choosing = null; // die offene Frage nach der Handschrift (Promise ihres Ergebnisses)
  let nudged = false; // Hinweis „Abgleichen“ seit dem Ablauf des Tokens schon gezeigt
  let hiddenAt = 0; // seit wann die Seite im Hintergrund ist
  let stopped = false; // nach forget() und stop(): nichts mehr speichern, kein Abgleich mehr
  let syncs = 0; // zählt angefangene Abgleiche (Meldung nach einem Tipp nur zu einem Abgleich, der lief)
  let question = 0; // zählt die Fragen nach der Handschrift: Eine Wahl gilt nur, solange keine neuere offen ist
  let checking = false; // nach dem Google-Fenster: Google sagt gerade, welches Konto gewählt wurde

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
    chosen = false;
    dirty = Boolean(state.on) && unsynced();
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
  // Welches Google-Konto: feste Kennung, sonst Adresse (Anmeldungen von früher)
  const accountOf = (s) => s.uid || s.email || '';
  const status = () => syncStatus({ busy: busy || checking, error, asking, dirty, token: hasToken(), syncedAt: state.syncedAt ?? null });
  // Fehlt in Drive etwas von hier, oder hier etwas aus Drive?
  const unsynced = () => Boolean(state.behind) || fingerprint(hooks.getProfile()) !== state.base;
  // Gleicht gerade von selbst ab: Jede Änderung landet nach ein paar Sekunden in Drive.
  const live = () => Boolean(state.on) && !stopped && hasToken() && !asking && !error;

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
      btn.setAttribute('aria-label', tr('Geräte verbinden'));
      return;
    }
    // Läuft das Token ab, während die Seite offen ist: dann nicht mehr „Auf allen Geräten“, und
    // einmal der Hinweis, dass ab jetzt nur noch auf Tipp abgeglichen wird
    if (hasToken()) {
      nudged = false;
      expiryTimer = setTimeout(() => { render(); if (!nudged) nudge(); }, state.expires - 60000 - Date.now() + 500);
    }
    const [text, dot] = status();
    const who = state.name || state.email || tr('dein Google-Konto');
    btn.dataset.state = dot;
    btn.title = `${who}: ${text}`;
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
      dirty = unsynced();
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
  async function sync({ prefer = null, ask = false, local = null } = {}) {
    if (stopped) return null;
    follow();
    if (!state.on || !state.token) { render(); return null; }
    if (busy) { again = true; return null; }
    busy = true;
    syncs++;
    error = null;
    fix = null;
    render();
    let result = null;
    let finish;
    running = new Promise((r) => { finish = r; });
    const run = epoch;
    // Während des Abgleichs von einem anderen Tab ersetzt (abgemeldet, alles gelöscht)?
    const gone = () => { follow(); return stopped || run !== epoch; };
    try {
      // Ausgangsstand: jetzt, oder bei einer Wahl der beim Wählen (local). Hat inzwischen ein
      // Abgleich entschieden (Basis da), zählt die Wahl nicht mehr (sync.js legt zusammen): jetzt.
      const before = local && !state.base ? local : copyOf(hooks.getProfile());
      const remote = appFile(state.token, state.fileId ?? null, (id) => { if (run === epoch) state.fileId = id; });
      result = await syncProfile({ local: before, base: readBase(state.base), basePrint: state.base ?? null, prefer, remote });
      if (!gone() && ask) unasked = false;
      if (gone()) {
        result = null; // nichts übernehmen und nichts speichern: der andere Tab hat entschieden
      } else if (result.action === 'ask') {
        asking = true; // nichts geschrieben; wer die App bedient, wählt (choose)
        save();
      } else {
        asking = false;
        // Gewählt: Die Handschrift in Drive ist ersetzt. Sie bleibt hier als vorige, gleich, ob
        // dieses Gerät den neuen Stand jetzt oder erst im nächsten Durchgang übernimmt.
        if ((prefer === 'local' || prefer === 'merge') && result.theirs) result.kept = hooks.keep(result.theirs, result.profile ?? before);
        const choice = prefer === 'remote' || chosen;
        if (result.profile && (fingerprint(hooks.getProfile()) !== fingerprint(before)
          || !hooks.applyProfile(result.profile, choice ? 'choice' : result.action, result.theirs))) {
          // Hier kam während des Abgleichs ein Strich dazu, oder einer läuft noch: Den neuen Stand
          // übernimmt der nächste Durchgang. Seine Basis ist der Stand von vorhin. Was hier seitdem
          // gleich blieb, nimmt er aus Drive, was neu ist, von hier. So bleiben Strich und Wahl.
          again = true;
          chosen = choice;
          const text = serialize(before);
          state.base = hashText(text);
          state.behind = true;
          writeBase(text);
        } else {
          chosen = false;
          state.base = result.base;
          state.behind = false;
          writeBase(result.text);
          // Seit dem Ausgangsstand kam hier etwas dazu (etwa während auf die Wahl gewartet wurde,
          // da gleicht der Timer nicht ab): Das lädt der nächste Durchgang hoch.
          if (!result.profile && fingerprint(hooks.getProfile()) !== fingerprint(before)) again = true;
        }
        state.syncedAt = Date.now();
        save();
      }
      if (result) last = result;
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
      running = null;
      finish();
      dirty = unsynced();
      render();
      renderDialog();
      hooks.onSynced?.();
      if (again) { again = false; changed(); }
    }
    // Steht die Frage schon offen (ein zweiter Abgleich mit Frage, etwa „Erst abgleichen“ beim
    // Abmelden während der Anmeldung), gilt deren Antwort: nicht zweimal fragen.
    if (ask && result?.action === 'ask') return choosing ?? choose(result.theirs);
    return result;
  }

  // Zwei verschiedene Handschriften beim ersten Abgleich: fragen, welche bleibt, und dann mit
  // der Wahl neu abgleichen (Drive kann sich beim Überlegen geändert haben).
  function choose(theirs) {
    const mine = ++question;
    const asked = (async () => {
      $('cloud-dialog').close();
      const login = state.login;
      const account = accountOf(state);
      const pick = await hooks.choose({ local: hooks.getProfile(), theirs });
      // Der Stand beim Wählen gilt als Ausgangsstand: Was danach dazukommt, bleibt auch, wenn die
      // Wahl noch auf einen laufenden Abgleich warten muss (etwa nach dem Zurückkehren in die App).
      const at = copyOf(hooks.getProfile());
      follow();
      // Inzwischen (in einem anderen Tab) abgemeldet oder neu angemeldet: Die Wahl galt der
      // vorigen Anmeldung.
      if (!pick || stopped || !state.on || state.login !== login) return null;
      // Muss die Wahl erst auf das Google-Fenster warten, ist die Frage beantwortet: Wer jetzt
      // abgleicht (mit einem Token aus einem anderen Tab), bekommt sie neu, statt still zu warten.
      if (!hasToken() && choosing === asked) choosing = null;
      // Wie ein Abgleich auf Tipp: holt bei Bedarf ein neues Token und wartet einen laufenden ab.
      // Die Wahl gilt nur für die Anmeldung, bei der gefragt wurde.
      return syncNow({ prefer: pick, local: at, login, account, valid: () => mine === question });
    })();
    choosing = asked;
    asked.finally(() => { if (choosing === asked) choosing = null; }).catch(() => {});
    return asked;
  }

  // Nach einem Abgleich auf Tipp sagen, was passiert ist. Kam ein neuer Stand, meldet app.js
  // das selbst (mit Rückgängig).
  function report(res, first = false) {
    if (!res || res.profile || res.action === 'ask') return;
    if (res.kept) hooks.toast(tr('In Google Drive liegt jetzt die Handschrift von diesem Gerät. Die von dort bleibt hier als vorige.'));
    else if (first) hooks.toast(tr('Angemeldet'));
    else hooks.toast(res.action === 'same' ? tr('Alles schon gleich') : tr('Abgeglichen'));
  }

  // Abgleich auf Tipp: holt bei Bedarf ein neues Token (Fenster von Google). Läuft gerade einer
  // (etwa nach einem Strich), erst dessen Ende abwarten, sonst käme nichts zurück.
  async function syncNow(o = {}) {
    follow();
    if (stopped || !state.on) { renderDialog(); return null; }
    // Der Abgleich gilt dieser Anmeldung (bei einer Wahl: der, bei der gefragt wurde). Meldet
    // sich hier oder in einem anderen Tab inzwischen jemand ab und ein anderes Konto an, landet
    // er nicht in dessen Drive.
    const login = 'login' in o ? o.login : state.login;
    // Anmeldungen von vor der Kennung (login) erkennt nur ihr Konto. Eine Wahl gilt außerdem nur,
    // solange keine neuere Frage offen ist (o.valid).
    let account = 'login' in o ? o.account : accountOf(state);
    const same = () => {
      follow();
      return !stopped && Boolean(state.on) && state.login === login
        && (login !== undefined || accountOf(state) === account) && (!o.valid || o.valid());
    };
    if (!same()) return null;
    if (!hasToken()) {
      const { email, uid } = state;
      let fresh;
      try {
        fresh = await requestToken(email);
      } catch (e) {
        if (e.code === 'superseded') return null; // ein neuerer Versuch läuft schon
        $('cloud-dialog').close(); // sonst liegt die Meldung hinter dem Fenster
        hooks.toast(e.code === 'blocked' ? tr('Das Google-Fenster wurde blockiert. Pop-ups erlauben.') : e.message);
        return null;
      }
      // Im Google-Fenster lässt sich ein anderes Konto wählen (die Adresse ist nur ein Vorschlag).
      // Dessen Token gleicht nicht ab: Sonst landete die Handschrift in dessen Drive. Es wird nur
      // verworfen (läuft nach einer Stunde ab): revoke() nähme dem Konto den Zugang auch auf
      // seinen anderen Geräten.
      // Solange Google das Konto nennt, zeigt der Knopf „Gleiche ab“ und ist gesperrt: Ein zweiter
      // Tipp öffnete sonst ein zweites Google-Fenster.
      let who = null;
      checking = true;
      render();
      renderDialog();
      try { who = await whoAmI(fresh.token); } catch { /* nicht prüfbar (kein Netz): Der Abgleich sagt es dann */ }
      checking = false;
      render();
      renderDialog();
      if (!same()) return null;
      // Das Konto an seiner festen Kennung erkennen (die Adresse kann sich ändern, etwa wenn die
      // Schule das Konto umbenennt), ohne Kennung (Anmeldung von früher) an der Adresse.
      if (uid && who?.uid ? who.uid !== uid : Boolean(email && who?.email && who.email !== email)) {
        $('cloud-dialog').close();
        const text = o.prefer
          ? tr('Im Google-Fenster war ein anderes Konto gewählt. Deine Wahl kam nicht an. Tippe auf Abgleichen und wähle dort {email}. Für ein anderes Konto melde dich vorher ab.', { email })
          : tr('Im Google-Fenster war ein anderes Konto gewählt. Nichts wurde abgeglichen. Tippe auf Abgleichen und wähle dort {email}. Für ein anderes Konto melde dich vorher ab.', { email });
        hooks.toast(text, { label: tr('Abgleichen'), run: resume });
        return null;
      }
      // War kein Konto bekannt (Google nannte beim Anmelden keins), lässt sich nicht sagen, ob es
      // dasselbe ist: dann wie nach einer neuen Anmeldung fragen, statt still zu ersetzen.
      if (!uid && !email && (state.base || state.fileId)) {
        state.base = null;
        state.fileId = null;
        writeBase(null);
      }
      Object.assign(state, fresh, who?.email ? who : {}); // Name, Bild und neue Adresse gleich mit
      account = accountOf(state);
      save();
      render();
    }
    // Die Anmeldung wartet auf diesen Abgleich samt Frage, statt selbst zu fragen
    const run = (async () => {
      while (busy) await running;
      if (!same()) return null; // inzwischen ab- oder anders angemeldet: nichts abgleichen
      // Der Abgleich, auf den gewartet wurde, hat das Token verloren (Google hat den Zugang
      // zurückgezogen): Ohne Tipp darf kein Google-Fenster aufgehen. Also sagen, und „Abgleichen“
      // fragt dann neu, statt dass die Wahl still verloren geht.
      if (!hasToken()) {
        $('cloud-dialog').close(); // sonst liegt die Meldung hinter dem Fenster
        if (o.prefer) hooks.toast(tr('Anmeldung abgelaufen, deine Wahl kam nicht an. Tippe auf Abgleichen und wähle noch einmal.'), { label: tr('Abgleichen'), run: resume });
        else nudge();
        return null;
      }
      return sync({ ask: true, ...o });
    })();
    taps.add(run);
    try {
      return await run;
    } finally {
      taps.delete(run);
    }
  }
  // Abgleich auf Tipp mit Meldung danach. Scheitert er, sagt die Meldung warum (außer das Fenster
  // ist offen: Dort steht es schon). Ergebnis wie sync(), null wenn nichts abgeglichen wurde.
  async function tap() {
    const n = syncs;
    const res = await syncNow();
    if (res) report(res);
    // Nur den Fehler eines Abgleichs, der auf diesen Tipp hin lief: Hat syncNow selbst etwas gesagt
    // (anderes Konto, Fenster blockiert), bliebe sonst ein alter Fehler stehen.
    else if (error && syncs !== n && !$('cloud-dialog').open) hooks.toast(error);
    return res;
  }
  // Abgleich wieder aufnehmen (Hinweis, Fenster „Handschrift sichern“): Ist Google geladen, gleich
  // abgleichen. Sonst, oder wenn die Kopie in Drive erst ersetzt werden muss, das Fenster öffnen.
  const resume = () => (ready() && !fix ? tap() : open());

  // Ohne gültiges Token fragt die App Drive nicht. Darum beim Öffnen, bei der Rückkehr nach einer
  // Weile im Hintergrund (auf dem iPad bleibt der Tab wochenlang offen) und einmal, wenn das Token
  // bei offener Seite abläuft: sagen, wann zuletzt abgeglichen wurde, und den Abgleich anbieten,
  // bevor jemand auf einem alten Stand weiterschreibt.
  function nudge() {
    if (stopped || !state.on || hasToken() || document.visibilityState !== 'visible') return;
    nudged = true;
    hooks.toast(status()[0], { label: tr('Abgleichen'), run: resume });
  }

  // ---------- Fenster ----------

  function renderDialog() {
    const on = Boolean(state.on);
    // Mehrere Handschriften auf diesem Gerät (R49): Abgeglichen wird nur die Haupt-Handschrift
    const hands = hooks.handsNote?.() ?? '';
    $('cloud-hands').textContent = hands;
    $('cloud-hands').hidden = !hands;
    $('cloud-title').textContent = on ? tr('Angemeldet') : tr('Geräte verbinden');
    $('cloud-intro').hidden = on;
    $('cloud-account').hidden = !on;
    $('cloud-connect').hidden = on;
    $('cloud-sync-now').hidden = !on;
    $('cloud-replace').hidden = !on || fix !== 'replace';
    $('cloud-reload').hidden = !on || fix !== 'reload';
    $('cloud-disconnect').hidden = !on;
    $('cloud-sync-now').disabled = busy || checking;
    $('cloud-replace').disabled = busy;
    if (!on) return;
    const [text, dot] = status();
    $('cloud-name').textContent = state.name || state.email || tr('dein Google-Konto');
    $('cloud-email').textContent = state.name ? state.email : '';
    $('cloud-state').textContent = text;
    $('cloud-state').dataset.state = dot;
    face($('cloud-account-pic'), $('cloud-account-initial'));
  }

  // Zeile unter den Knöpfen: Google lädt, ließ sich nicht laden, oder bitte noch einmal tippen.
  // Leer, solange es nichts zu sagen gibt (role="status": wer nicht sieht, hört es).
  function note(text = '', failed = false) {
    $('cloud-note').textContent = text;
    $('cloud-note').classList.toggle('is-error', failed);
  }

  function open() {
    follow();
    renderDialog();
    note();
    const dialog = $('cloud-dialog');
    dialog.showModal();
    // Abgemeldet lädt hier nichts von Google: erst „Weiter mit Google“ (connect). Angemeldet ohne
    // gültiges Token das Google-Skript jetzt laden (beim Start war vielleicht kein Netz); „Jetzt
    // abgleichen“ wartet darauf, denn das Fenster von Google geht nur direkt aus einem Tipp heraus
    // auf. So lange hält das Fenster selbst den Fokus, danach der Knopf: Ein gesperrter Knopf
    // verliert ihn sonst an die Seite, und Tab sprang erst über die Browserleiste zurück.
    if (!state.on || hasToken()) return;
    const btn = $('cloud-sync-now');
    btn.disabled = true;
    if (!dialog.contains(document.activeElement)) dialog.focus();
    prepare()
      .then(() => {
        btn.disabled = busy;
        if (dialog.open && (document.activeElement === dialog || !dialog.contains(document.activeElement))) btn.focus();
      })
      .catch((e) => note(e.message, true));
  }

  // Erst hier, mit „Weiter mit Google“, lädt der Browser das Google-Skript (Datenschutz: vorher
  // geht keine Anfrage an Google). Das Google-Fenster darf nur kurz nach einem Tipp aufgehen: Ist
  // das Skript schnell genug da, geht es gleich weiter, sonst bittet die Zeile unter den Knöpfen um
  // einen zweiten Tipp, der es dann sofort öffnet. Scheitert das Laden, bleibt das Fenster mit
  // seiner Erklärung offen, und ein neuer Tipp versucht es noch einmal.
  let loading = false;
  async function connect() {
    if (loading) return;
    const btn = $('cloud-connect');
    let late = false;
    if (!ready()) {
      loading = true;
      btn.setAttribute('aria-disabled', 'true'); // nicht disabled: Der Fokus bleibt am Knopf
      note(tr('Google wird geladen …'));
      try {
        await prepare();
      } catch {
        note(tr('Google ließ sich nicht laden. Prüf die Internetverbindung und tipp noch einmal auf „Weiter mit Google“.'), true);
        return;
      } finally {
        loading = false;
        btn.removeAttribute('aria-disabled');
      }
      if (!$('cloud-dialog').open) return;
      if (navigator.userActivation && !navigator.userActivation.isActive) {
        note(tr('Google ist bereit. Tipp noch einmal auf „Weiter mit Google“.'));
        return;
      }
      late = true;
    }
    note();
    let token;
    try {
      token = await requestToken();
    } catch (e) {
      if (e.code === 'superseded') return; // ein neuerer Versuch läuft schon
      // Das erste Mal nach dem Laden kann der Browser das Fenster sperren (älteres Safari ohne
      // navigator.userActivation): Der zweite Tipp öffnet es sofort.
      if (e.code === 'blocked' && late) {
        note(tr('Das Google-Fenster ging nicht auf. Tipp noch einmal auf „Weiter mit Google“.'));
        return;
      }
      $('cloud-dialog').close(); // sonst liegt die Meldung hinter dem Fenster
      hooks.toast(e.code === 'blocked' ? tr('Das Google-Fenster wurde blockiert. Pop-ups erlauben.') : e.message);
      return;
    }
    $('cloud-dialog').close();
    // Neues Konto: nichts vom vorigen übernehmen, auch nicht den Stand (base). Der erste Abgleich
    // fragt, wenn hier und in Drive zwei verschiedene Handschriften liegen.
    clearTimeout(timer);
    // login: kennt diese Anmeldung, auch wenn ein anderer Tab sie neu speichert oder das Token erneuert
    const login = globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2);
    state = { on: true, ...token, base: null, fileId: null, login };
    writeBase(null);
    asking = false;
    chosen = false;
    unasked = true;
    last = null;
    epoch++;
    save(true);
    dirty = true; // noch nicht abgeglichen: nicht „auf allen Geräten“
    render(); // angemeldet, auch solange Google den Namen holt
    // Noch dieselbe Anmeldung? Ein anderer Tab, der sie nur neu speichert, ändert daran nichts.
    const same = () => !stopped && state.on && state.login === login;
    let who = {};
    try { who = await whoAmI(token.token); } catch { /* Name ist nur Anzeige */ }
    follow();
    if (!same()) return; // inzwischen ab- oder anders angemeldet, auch in einem anderen Tab
    Object.assign(state, who);
    save();
    render();
    hooks.onChange();
    // Lief inzwischen schon ein Abgleich (etwa nach einem Strich, während Google den Namen
    // lieferte) oder einer auf Tipp samt Frage, dessen Ende abwarten: Sonst käme nichts zurück,
    // oder es käme eine zweite Frage.
    for (;;) {
      if (busy) await running;
      else if (taps.size) await Promise.allSettled([...taps]);
      else break;
    }
    // Hat inzwischen ein Abgleich mit Frage ein Ergebnis gehabt, fragt die Anmeldung nicht noch
    // einmal. Scheiterte er (kein Netz), fragt sie selbst.
    if (!same() || !unasked) return;
    // Ist schon abgeglichen (dann war keine Frage nötig), dessen Meldung: Eine Meldung mit
    // „Rückgängig“ bleibt stehen.
    if (state.base) { report(last, true); return; }
    clearTimeout(timer);
    report(await sync({ ask: true }), true);
  }

  // Abmelden. message: Meldung danach (null: die macht, wer abmeldet).
  function disconnect(message = tr('Abgemeldet')) {
    clearTimeout(timer); // ein anstehender Abgleich gehört zur alten Anmeldung
    revoke(state.token);
    state = {};
    unasked = false;
    writeBase(null);
    epoch++;
    save(true);
    error = null;
    fix = null;
    asking = false;
    chosen = false;
    dirty = false;
    $('cloud-dialog').close();
    render();
    hooks.onChange();
    if (message) hooks.toast(message);
  }

  $('cloud-btn').addEventListener('click', open);
  $('cloud-connect').addEventListener('click', connect);
  $('cloud-sync-now').addEventListener('click', () => tap());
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
  // anderer Tab die Anmeldung geändert hat: follow() in sync()). Ohne Token die Anzeige und, nach
  // einer Weile im Hintergrund, der Hinweis wie beim Öffnen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (document.visibilityState !== 'visible' || !state.on) return;
    if (hasToken()) { sync(); return; }
    render();
    if (!nudged || Date.now() - hiddenAt >= AWAY) nudge();
  });
  addEventListener('storage', (e) => {
    if (e.storageArea === localStorage && (e.key === KEY || e.key === null)) follow();
  });

  return {
    get available() { return configured(); },
    get on() { return Boolean(state.on); },
    // Der Stand hier ist der vom letzten Abgleich (nichts Neues, das noch nicht in Drive wäre)
    get current() { return Boolean(state.on) && !unsynced(); },
    // Gleicht gerade von selbst ab (gültiges Token, keine offene Wahl, kein Fehler)
    get live() { return live(); },
    // Letzter gelungener Abgleich: {at, print} (print wie fingerprint() in sync.js, null, solange
    // dieses Gerät dessen Ergebnis noch nicht übernommen hat), sonst null
    get synced() { return state.on && state.syncedAt ? { at: state.syncedAt, print: state.behind ? null : state.base ?? null } : null; },
    open,
    changed,
    syncNow: tap,
    resume,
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
      // Anmeldung von vor der Kennung (login): jetzt eine geben. Speichert ein anderer Tab
      // gleichzeitig seine, gilt dessen (save() folgt ihm).
      if (!state.login) {
        state.login = globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2);
        save();
      }
      // Schon verbunden: Google vorladen, damit "Abgleichen" das Fenster sofort öffnen kann.
      prepare().catch(() => {});
      dirty = unsynced();
      if (hasToken()) {
        sync();
        if (!state.photo) refreshWho();
        return;
      }
      render();
      // Token abgelaufen: Drive wurde nicht gefragt (siehe nudge)
      nudge();
    },
  };
}

export { createCloud, syncStatus, whenLabel, BASE_KEY };
