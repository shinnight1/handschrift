// Google-Anmeldung und eine Datei im versteckten App-Ordner von Google Drive.
// Kein eigener Server: Der Browser holt sich bei Google ein Zugriffstoken (gilt
// etwa eine Stunde) und spricht damit direkt mit der Drive-API. Der Zugriff
// "drive.appdata" sieht nur den eigenen Ordner der App, keine anderen Dateien.
// Neue Tokens gibt Google nur nach einem Tipp heraus (Anmeldefenster).

import { tr } from './i18n.js?v=1e17df0b';

// OAuth-Client-ID aus der Google Cloud Console, Projekt "siebwrite" (öffentlich, kein Geheimnis).
// Erlaubte Adressen dort: https://siebwrite.de, https://www.siebwrite.de, http://localhost:5190.
// Leer: Die Google-Knöpfe bleiben ausgeblendet.
const CLIENT_ID = '537877104088-2en7gnibmhk4t6e7o5pmm07d32s5reiq.apps.googleusercontent.com';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const GIS_URL = 'https://accounts.google.com/gsi/client';
const FILE_NAME = 'handschrift.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

const configured = () => CLIENT_ID !== '';

// Fehler mit Code: 'auth' (Token abgelaufen oder entzogen), 'denied' (Drive-Zugriff
// nicht erlaubt), 'closed' (Fenster zugemacht), 'blocked' (Fenster blockiert),
// 'load' (Google nicht erreichbar), 'conflict' (Datei hat sich seit dem Lesen geändert),
// 'net' (sonstiger Fehler, mit HTTP-Status, falls es eine Antwort gab).
class DriveError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// Google-Skript erst laden, wenn jemand Google nutzen will.
let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_URL;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      s.remove();
      reject(new DriveError('load', tr('Google ließ sich nicht laden. Prüf die Internetverbindung und lade die Seite neu.')));
    };
    document.head.append(s);
  });
  return gisPromise;
}

let tokenClient = null;
let pending = null; // {resolve, reject} der laufenden Anmeldung

function prepare() {
  return loadGis().then(() => {
    tokenClient ??= google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (resp) => {
        const p = pending;
        pending = null;
        if (!p) return;
        if (resp.error) p.reject(new DriveError('denied', tr('Google hat die Anmeldung abgelehnt.')));
        else if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
          p.reject(new DriveError('denied', tr('Ohne den Zugriff geht die Anmeldung nicht.')));
        } else p.resolve({ token: resp.access_token, expires: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
      },
      error_callback: (err) => {
        const p = pending;
        pending = null;
        if (err?.type === 'popup_failed_to_open') p?.reject(new DriveError('blocked', tr('Das Google-Fenster wurde blockiert.')));
        else p?.reject(new DriveError('closed', tr('Anmeldung abgebrochen.')));
      },
    });
  });
}

// Google geladen: requestToken() kann das Fenster sofort öffnen.
const ready = () => Boolean(tokenClient);

/**
 * Neues Token. Muss direkt aus einem Tipp heraus laufen (sonst blockiert der
 * Browser das Fenster), also erst nach prepare().
 * @param {string} [email]  bekanntes Konto: Google fragt dann nicht nach der Auswahl
 */
function requestToken(email) {
  if (!tokenClient) return Promise.reject(new DriveError('load', tr('Google ist noch nicht geladen.')));
  // Ein älteres Google-Fenster ist noch offen: Dessen Anfrage gilt nicht mehr (ohne Meldung)
  pending?.reject(new DriveError('superseded', tr('Anmeldung abgebrochen.')));
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    tokenClient.requestAccessToken(email ? { prompt: '', login_hint: email } : { prompt: 'select_account' });
  });
}

// Zugang zurückgeben (Abmelden, Alle Daten löschen); lädt das Google-Skript, falls nötig.
// Wird erfüllt, sobald Google geantwortet hat, nie mit Fehler.
function revoke(token) {
  if (!token) return Promise.resolve();
  return loadGis()
    .then(() => new Promise((resolve) => google.accounts.oauth2.revoke(token, () => resolve())))
    .catch(() => {});
}

async function call(token, url, init = {}) {
  let res;
  try {
    res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError('net', tr('Google Drive nicht erreichbar.'));
  }
  if (res.status === 401) throw new DriveError('auth', tr('Anmeldung abgelaufen.'));
  if (res.status === 403) throw new DriveError('denied', tr('Google Drive verweigert den Zugriff.'));
  if (!res.ok) throw new DriveError('net', tr('Google Drive meldet Fehler {status}.', { status: res.status }), res.status);
  return res;
}

// Name, Adresse und Profilbild des Kontos, für die Anzeige oben rechts und als Hinweis bei
// der nächsten Anmeldung. Das Bild kommt klein (s64), für scharfe Ränder doppelt so groß.
async function whoAmI(token) {
  const res = await call(token, `${API}/about?fields=user(displayName,emailAddress,photoLink,permissionId)`);
  const { user } = await res.json();
  const photo = (user?.photoLink ?? '').replace(/=sd+(-c)?$/, '=s128-c');
  // uid: feste Kennung des Kontos bei Drive; bleibt, auch wenn sich die Adresse ändert
  return { email: user?.emailAddress ?? '', name: user?.displayName ?? '', photo, uid: user?.permissionId ?? '' };
}

/**
 * Die eine Datei im App-Ordner als {read, write} für syncProfile().
 * Beim Lesen merkt sie sich die Version der Datei (Drive zählt sie bei jeder Änderung hoch).
 * Vor dem Schreiben sieht sie nach, ob die Version noch dieselbe ist; hat ein anderes Gerät
 * (oder ein anderer Tab) inzwischen geschrieben, wirft sie code 'conflict', statt dessen Stand
 * zu überschreiben. Bedingte Uploads (If-Match) kennt die Drive-API v3 nicht; zwischen Prüfen
 * und Schreiben bleibt deshalb ein Fenster von einer Anfrage.
 * @param {string} token
 * @param {string|null} fileId  bekannte Datei-ID, spart die Suche
 * @param {(id: string|null) => void} onId  neue oder gefundene ID merken (null: keine Datei)
 */
function appFile(token, fileId, onId) {
  let id = fileId;
  let version = null; // Version beim letzten read()
  const conflict = () => new DriveError('conflict', tr('Google Drive hat sich gerade geändert. Versuch es gleich noch einmal.'));
  const find = async () => {
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const res = await call(token, `${API}/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime desc&pageSize=1&fields=files(id)`);
    return (await res.json()).files?.[0]?.id ?? null;
  };
  const versionOf = async () => String((await (await call(token, `${API}/files/${id}?fields=version`)).json()).version ?? '');
  // Erst die Version, dann der Inhalt: Ändert sich die Datei dazwischen, ist die Version zu
  // alt, und das Schreiben danach gibt 'conflict' (neu lesen) statt etwas zu überschreiben.
  const fetchText = async () => {
    version = await versionOf();
    return (await call(token, `${API}/files/${id}?alt=media`)).text();
  };
  return {
    async read() {
      version = null;
      id ??= await find();
      if (!id) return null;
      try {
        return await fetchText();
      } catch (e) {
        if (e.code !== 'net') throw e;
        // Gemerkte Datei weg (z. B. in Drive gelöscht): neu suchen.
        id = await find();
        return id ? await fetchText() : null;
      } finally {
        onId(id);
      }
    },
    async write(text) {
      if (id) {
        if (await versionOf() !== version) throw conflict();
        const res = await call(token, `${UPLOAD}/files/${id}?uploadType=media&fields=version`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text,
        });
        version = String((await res.json()).version ?? '');
        return;
      }
      // Beim Lesen gab es keine Datei. Hat inzwischen ein anderes Gerät eine angelegt? Dann
      // nicht eine zweite daneben legen (die ältere fände keiner mehr), sondern neu lesen.
      const other = await find();
      if (other) {
        id = other;
        onId(id);
        throw conflict();
      }
      const meta = { name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
      const body = new FormData();
      body.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      body.append('file', new Blob([text], { type: 'application/json' }));
      const res = await call(token, `${UPLOAD}/files?uploadType=multipart&fields=id,version`, { method: 'POST', body });
      const made = await res.json();
      id = made.id;
      version = String(made.version ?? '');
      onId(id);
    },
  };
}

export { configured, prepare, ready, requestToken, revoke, whoAmI, appFile, DriveError };
