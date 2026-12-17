// Attrappe von Google für die Tests, ohne Netz und ohne Konto: die Drive-API mit dem versteckten
// App-Ordner und das Anmeldeskript (Google Identity Services). Die Node-Tests setzen sie als
// fetch ein (google.fetch), die Browser-Tests über context.route (google.install). Kennt, was
// src/drive.js braucht: Datei suchen, Version und Inhalt lesen, anlegen (multipart), ersetzen
// (PATCH), Name des Kontos. Jede Änderung zählt die Version der Datei hoch, wie bei Google.
// Mehrere Konten: Jedes Token hat sein eigenes Drive.

export const TOKEN = 'test-token';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH' };

// Google Identity Services, so weit drive.js es braucht: Token sofort, alle Rechte erteilt. Das
// Token kommt aus window.__googleToken (anderes Konto), sonst TOKEN, gültig window.__googleExpiresIn
// Sekunden (sonst eine Stunde). Mit window.__googleWaits bleibt das Google-Fenster offen;
// window.__googleFinish() beendet es später. window.__googleWindows zählt die Fenster.
const GIS = `window.google = { accounts: { oauth2: {
  initTokenClient(config) {
    return { requestAccessToken() {
      window.__googleWindows = (window.__googleWindows ?? 0) + 1;
      const answer = () => config.callback({ access_token: window.__googleToken ?? '${TOKEN}', expires_in: window.__googleExpiresIn ?? 3600, scope: config.scope });
      if (window.__googleWaits) { window.__googleFinish = answer; return; }
      setTimeout(answer, 10);
    } };
  },
  hasGrantedAllScopes: () => true,
  revoke: (token, done) => { window.__revoked = token; window.__onRevoke?.(token); done?.(); },
} } };`;

/** Ein Drive (ein Konto): Dateien im App-Ordner {id → {text, version}}. */
function makeDrive(name) {
  let next = 1;
  const drive = {
    name,
    files: new Map(),
    fail: 0, // Status für alle Anfragen dieses Kontos (0: keiner)
    requests: [], // 'GET /drive/v3/files/file-1?fields=version' …
    // Läuft einmal, nachdem jemand das nächste Mal den Inhalt gelesen hat: So schreibt ein
    // anderes Gerät genau zwischen Lesen und Schreiben dieses Geräts.
    afterRead: null,
    // Läuft einmal, bevor das nächste Mal eine Datei ersetzt wird (PATCH), und hält die Antwort so
    // lange auf: So schreibt jemand auf dem Gerät weiter, während dessen Abgleich gerade schreibt.
    beforeWrite: null,
  };
  /** Text der Kopie (die neueste Datei), null ohne Datei. */
  drive.text = () => [...drive.files.values()].at(-1)?.text ?? null;
  /** Kästchen in der Kopie. */
  drive.cells = () => {
    const text = drive.text();
    return text ? Object.keys(JSON.parse(text).cells) : [];
  };
  /** Ein anderes Gerät (oder ein Mensch in Drive) schreibt die Kopie. */
  drive.put = (text) => {
    const id = [...drive.files.keys()].at(-1);
    if (id) {
      const file = drive.files.get(id);
      file.text = text;
      file.version++;
    } else {
      drive.files.set(`file-${next++}`, { text, version: 1 });
    }
  };
  drive.create = (text) => {
    const id = `file-${next++}`;
    drive.files.set(id, { text, version: 1 });
    return id;
  };
  return drive;
}

/**
 * Google mit einem Konto (google.drive, Token TOKEN); weitere über google.account(token).
 */
export function fakeGoogle() {
  const drives = new Map();
  const google = {
    account(token, name = 'Testperson') {
      if (!drives.has(token)) drives.set(token, makeDrive(name));
      return drives.get(token);
    },
  };
  google.drive = google.account(TOKEN);

  /**
   * Eine Anfrage an die Drive-API beantworten.
   * @param {{method: string, url: string, authorization?: string, body?: string|null, meta?: object|null}} req
   *   meta: Metadaten eines multipart-Uploads, body dann dessen Inhalt
   * @returns {Promise<{status: number, body: string, type: string}>}
   */
  google.handle = async ({ method, url, authorization = '', body = null, meta = null }) => {
    const u = new URL(url);
    const json = (status, data) => ({ status, body: JSON.stringify(data), type: 'application/json' });
    const drive = drives.get(authorization.replace(/^Bearer /, ''));
    if (!drive) return json(401, { error: { code: 401 } });
    const query = ['fields', 'alt'].filter((k) => u.searchParams.has(k)).map((k) => `${k}=${u.searchParams.get(k)}`).join('&');
    drive.requests.push(`${method} ${u.pathname}${query ? `?${query}` : ''}`);
    if (drive.fail) return json(drive.fail, { error: { code: drive.fail } });
    const fields = (id, file) => Object.fromEntries((u.searchParams.get('fields') ?? 'id').split(',')
      .map((f) => [f, f === 'version' ? String(file.version) : id]));

    // permissionId bleibt, auch wenn das Konto umbenannt wird (drive.name, drive.email)
    if (u.pathname === '/drive/v3/about') return json(200, { user: { displayName: drive.name, emailAddress: drive.email ?? `${drive.name.toLowerCase()}@example.com`, permissionId: `p-${authorization.replace(/^Bearer /, '')}` } });
    if (u.pathname === '/drive/v3/files' && u.searchParams.get('spaces') === 'appDataFolder') {
      const id = [...drive.files.keys()].at(-1);
      return json(200, { files: id ? [{ id }] : [] });
    }
    let m = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (m && method === 'GET') {
      const file = drive.files.get(m[1]);
      if (!file) return json(404, { error: { code: 404 } });
      if (u.searchParams.get('alt') !== 'media') return json(200, fields(m[1], file));
      const reply = { status: 200, body: file.text, type: 'application/json' };
      const after = drive.afterRead;
      drive.afterRead = null;
      await after?.(drive);
      return reply;
    }
    m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (m && method === 'PATCH') {
      const before = drive.beforeWrite;
      drive.beforeWrite = null;
      await before?.(drive);
      const file = drive.files.get(m[1]);
      if (!file) return json(404, { error: { code: 404 } });
      file.text = body;
      file.version++;
      return json(200, fields(m[1], file));
    }
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      if (meta?.name !== 'handschrift.json' || meta.parents?.[0] !== 'appDataFolder') return json(400, {});
      const id = drive.create(body);
      return json(200, fields(id, drive.files.get(id)));
    }
    return json(400, {});
  };

  /** Für Node: als globalThis.fetch einsetzen (FormData wie im Browser). */
  google.fetch = async (url, init = {}) => {
    let body = init.body ?? null;
    let meta = null;
    if (body instanceof FormData) {
      meta = JSON.parse(await body.get('metadata').text());
      body = await body.get('file').text();
    }
    const r = await google.handle({ method: init.method ?? 'GET', url: String(url), authorization: init.headers?.Authorization, body, meta });
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.type } });
  };

  /** Für den Browser: Anmeldeskript und Drive-API in einem Playwright-Kontext. */
  google.install = async (context) => {
    await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: GIS }));
    await context.route('https://www.googleapis.com/**', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      let body = req.postData();
      let meta = null;
      const boundary = /multipart\/form-data; boundary=(.+)$/.exec(req.headers()['content-type'] ?? '')?.[1];
      if (boundary) {
        // erst die Metadaten, dann der Inhalt
        const parts = req.postDataBuffer().toString('utf8').split(`--${boundary}`).slice(1, -1)
          .map((p) => p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, ''));
        meta = JSON.parse(parts[0]);
        body = parts[1];
      }
      const r = await google.handle({ method: req.method(), url: req.url(), authorization: req.headers().authorization, body, meta });
      return route.fulfill({ status: r.status, headers: CORS, contentType: r.type, body: r.body });
    });
  };
  return google;
}
