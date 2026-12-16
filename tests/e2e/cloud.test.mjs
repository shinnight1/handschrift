// Browser-Test: Abgleich über Google Drive, gegen eine Attrappe von Google. Das Anmeldeskript
// (accounts.google.com/gsi/client) und die Drive-API beantwortet der Test selbst; es geht
// keine Anfrage nach draußen. Prüft cloud.js, drive.js und sync.js im Browser: Anmelden und
// Hochladen, zweites Gerät bekommt die Handschrift, Abgleich nach einem Strich, Fehler.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, storedCells } from './harness.mjs';

const site = await openSite();
const TOKEN = 'test-token';

// Google Identity Services, so weit drive.js es braucht: Token sofort, alle Rechte erteilt.
const GIS = `window.google = { accounts: { oauth2: {
  initTokenClient(config) {
    return { requestAccessToken() { setTimeout(() => config.callback({ access_token: '${TOKEN}', expires_in: 3600, scope: config.scope }), 10); } };
  },
  hasGrantedAllScopes: () => true,
  revoke: (token, done) => { window.__revoked = token; window.__onRevoke?.(token); done?.(); },
} } };`;

// Drive-Attrappe: der versteckte App-Ordner mit Dateien {id → Inhalt}. fail: Status für alle Anfragen.
function fakeDrive() {
  const drive = { files: new Map(), fail: 0, requests: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH' };
  drive.install = async (context) => {
    await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: GIS }));
    await context.route('https://www.googleapis.com/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const reply = (status, body = '', type = 'application/json') => route.fulfill({ status, headers: cors, contentType: type, body: typeof body === 'string' ? body : JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return reply(204);
      drive.requests.push(`${req.method()} ${url.pathname}`);
      if (req.headers().authorization !== `Bearer ${TOKEN}`) return reply(401);
      if (drive.fail) return reply(drive.fail, { error: { code: drive.fail } });
      if (url.pathname === '/drive/v3/about') return reply(200, { user: { displayName: 'Testperson', emailAddress: 'test@example.com' } });
      if (url.pathname === '/drive/v3/files' && url.searchParams.get('spaces') === 'appDataFolder') {
        return reply(200, { files: [...drive.files.keys()].slice(-1).map((id) => ({ id })) });
      }
      let m = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (m && url.searchParams.get('alt') === 'media') return drive.files.has(m[1]) ? reply(200, drive.files.get(m[1])) : reply(404);
      m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (m && req.method() === 'PATCH') {
        if (!drive.files.has(m[1])) return reply(404);
        drive.files.set(m[1], req.postData());
        return reply(200, { id: m[1] });
      }
      if (url.pathname === '/upload/drive/v3/files' && req.method() === 'POST') {
        // multipart/form-data: erst die Metadaten, dann der Inhalt
        const boundary = /boundary=(.+)$/.exec(req.headers()['content-type'])[1];
        const parts = req.postDataBuffer().toString('utf8').split(`--${boundary}`).slice(1, -1)
          .map((p) => p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, ''));
        const meta = JSON.parse(parts[0]);
        if (meta.name !== 'handschrift.json' || meta.parents?.[0] !== 'appDataFolder') return reply(400);
        const id = `file-${drive.files.size + 1}`;
        drive.files.set(id, parts[1]);
        return reply(200, { id });
      }
      return reply(400);
    });
  };
  // Kästchen in der Kopie
  drive.cells = () => {
    const text = [...drive.files.values()].at(-1);
    return text ? Object.keys(JSON.parse(text).cells) : [];
  };
  return drive;
}

async function signIn(page) {
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-dialog[open]');
  await page.waitForSelector('#cloud-connect:not([disabled])');
  await page.click('#cloud-connect');
  await page.waitForSelector('#cloud-btn.is-on');
}

const until = async (check, what) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`nicht eingetreten: ${what}`);
};
const buttonState = (page) => page.getAttribute('#cloud-btn', 'data-state');

test('Google Drive: anmelden, hochladen, zweites Gerät bekommt die Handschrift, Abgleich nach Strich', { skip: site.skip }, async () => {
  const drive = fakeDrive();

  // Gerät A: vier Kästchen, anmelden: die Handschrift geht in den App-Ordner
  const a = await site.newPage('desktop');
  await drive.install(a.context);
  await openApp(a.page, `${site.url}app/`);
  assert.equal(await a.page.isVisible('#cloud-btn'), true, 'Anmeldeknopf da (Client-ID gesetzt)');
  await writeCells(a.page, 4);
  await signIn(a.page);
  await a.page.waitForSelector('#toast:has-text("Angemeldet")');
  assert.deepEqual(drive.cells(), ['0', '1', '2', '3']);
  await until(async () => (await buttonState(a.page)) === 'cloud', 'Punkt „Auf allen Geräten“');
  assert.equal(await a.page.getAttribute('#cloud-btn', 'title'), 'Testperson · Auf allen Geräten');

  // Gerät B (Handy, leer): bekommt sie beim Anmelden
  const b = await site.newPage('phone');
  await drive.install(b.context);
  await openApp(b.page, `${site.url}app/`);
  await signIn(b.page);
  await b.page.waitForSelector('#toast:has-text("Handschrift geladen")');
  assert.deepEqual((await storedCells(b.page)).sort(), ['0', '1', '2', '3']);

  // B schreibt ein Kästchen dazu: 2 s später ist es in Drive
  await writeCells(b.page, 5, { pointer: 'touch' });
  await until(() => drive.cells().length === 5, 'fünftes Kästchen hochgeladen');
  await until(async () => (await buttonState(b.page)) === 'cloud', 'B abgeglichen');
  // Im Fuß: per Google gesichert, mit dem jetzigen Stand; die Erklärung nennt Google Drive
  await b.page.waitForSelector('#backup-text[data-state="cloud"]');
  assert.equal(await b.page.textContent('#backup-text'), 'Zuletzt gesichert: heute');
  await b.page.click('#backup-state');
  await b.page.waitForSelector('#ask-dialog[open]');
  assert.match(await b.page.textContent('#ask-text'), /Du bist mit Google angemeldet\. Jede Änderung landet nach ein paar Sekunden auch in deinem Google Drive\./);
  assert.equal(await b.page.locator('#ask-actions button:has-text("Mit Google anmelden")').count(), 0);
  await b.page.keyboard.press('Escape');

  // A gleicht auf Tipp ab und bekommt es
  await a.page.click('#cloud-btn');
  await a.page.waitForSelector('#cloud-sync-now:not([hidden]):not([disabled])');
  await a.page.click('#cloud-sync-now');
  await until(async () => (await storedCells(a.page)).length === 5, 'A hat fünf Kästchen');

  // Abmelden: Token zurückgegeben, Knopf wieder zum Anmelden
  if (!(await a.page.isVisible('#cloud-dialog'))) await a.page.click('#cloud-btn');
  await a.page.click('#cloud-disconnect');
  await a.page.waitForSelector('#toast:has-text("Abgemeldet")');
  assert.equal(await a.page.evaluate(() => window.__revoked), TOKEN);
  assert.equal(await a.page.locator('#cloud-btn.is-on').count(), 0);
  assert.equal((await storedCells(a.page)).length, 5, 'Handschrift bleibt auf dem Gerät');

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

test('Google Drive: Fehler zeigen eine passende Meldung, nichts geht verloren', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await until(() => drive.cells().length === 2, 'hochgeladen');

  const syncNow = async () => {
    if (!(await page.isVisible('#cloud-dialog'))) await page.click('#cloud-btn');
    await page.waitForSelector('#cloud-sync-now:not([disabled])');
    await page.click('#cloud-sync-now');
  };

  // Kein Zugriff (403)
  drive.fail = 403;
  await syncNow();
  await until(async () => (await buttonState(page)) === 'error', 'Fehlerpunkt');
  assert.equal(await page.textContent('#cloud-state'), 'Kein Zugriff bei Google');

  // Kaputte Kopie in Drive: eigene Meldung statt „nicht erreichbar“
  drive.fail = 0;
  drive.files.set([...drive.files.keys()].at(-1), 'kein JSON');
  await syncNow();
  await until(async () => (await page.textContent('#cloud-state')) === 'Die Kopie in Google Drive ist nicht lesbar.', 'Meldung zur kaputten Kopie');
  assert.equal((await storedCells(page)).length, 2, 'Handschrift auf dem Gerät unverändert');

  // Abgelaufenes Token (401): Abgleich wartet auf den nächsten Tipp
  drive.files.clear();
  drive.fail = 401;
  await syncNow();
  await until(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.google.v1')).token)) === null, 'Token verworfen');

  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: „Handschrift löschen“ leert auch Drive, „Alle Daten löschen“ meldet ab und sagt, was in Drive bleibt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('phone');
  await drive.install(context);
  const revoked = [];
  await context.exposeFunction('__onRevoke', (token) => { revoked.push(token); });
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3, { pointer: 'touch' });
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');

  // Die Frage nennt Google Drive und die anderen Geräte
  await page.click('#clear-all');
  await page.waitForSelector('#ask-dialog[open]');
  const text = await page.textContent('#ask-text');
  assert.match(text, /auch in Google Drive und auf deinen anderen Geräten leer/);
  assert.match(text, /In Google Drive und auf deinen anderen Geräten bleibt die Handschrift\. In Drive löschst du sie unter Einstellungen/);
  await page.click('#ask-actions button:has-text("Handschrift löschen")');
  await until(() => drive.cells().length === 0, 'Drive leer');

  // Zurückholen geht auch wieder nach Drive
  await page.click('#restore-prev');
  await until(() => drive.cells().length === 3, 'wieder in Drive');

  // Alle Daten löschen: Zugang zurückgegeben, nichts mehr im Browser, Drive behält die Kopie
  await page.click('#clear-all');
  await Promise.all([page.waitForEvent('load'), page.click('#ask-actions button:has-text("Alle Daten löschen")')]);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  await page.waitForSelector('#toast:not([hidden]):has-text("In Google Drive liegt die Handschrift noch.")');
  assert.deepEqual(revoked, [TOKEN]);
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('handschrift.'))), []);
  assert.equal(await page.locator('#cloud-btn.is-on').count(), 0, 'abgemeldet');
  assert.equal(drive.cells().length, 3, 'Kopie in Drive bleibt, wie angekündigt');
  assert.equal((await storedCells(page)).length, 0);

  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: „Alle Daten löschen“ gilt auch für andere offene Tabs; keiner leert Drive oder meldet wieder an', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page: a, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(a, `${site.url}app/`);
  await writeCells(a, 3);
  await signIn(a);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  const isOn = (page) => page.evaluate(() => document.getElementById('cloud-btn').classList.contains('is-on'));
  const appKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('handschrift.')));

  // Tab B: dieselbe App im selben Browser, über den gemeinsamen Speicher angemeldet, mit Text
  const b = await site.newTab(context, errors);
  await openApp(b, `${site.url}app/#setzen`);
  await b.fill('#text', 'Privater Brief');
  assert.equal(await isOn(b), true);
  await b.evaluate(() => { window.__before = true; });

  // Tab C hat die Ereignisse zur Anmeldung und zum Löschen verpasst (etwa ein schlafender Tab auf
  // dem iPad), die zur Handschrift nicht: Er hat noch die alte Anmeldung, aber schon das leere Profil.
  const c = await site.newTab(context, errors);
  await c.addInitScript(() => {
    addEventListener('storage', (e) => {
      if (e.key === 'handschrift.google.v1' || e.key === 'handschrift.wipe.v1') e.stopImmediatePropagation();
    }, true);
  });
  await openApp(c, `${site.url}app/#schreiben`);
  assert.equal(await isOn(c), true);

  // A löscht alle Daten
  await a.bringToFront();
  await a.click('#clear-all');
  await Promise.all([a.waitForEvent('load'), a.click('#ask-actions button:has-text("Alle Daten löschen")')]);
  await a.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.deepEqual(await appKeys(a), []);

  // B lädt von selbst neu, sagt dasselbe wie A und ist wie beim ersten Besuch
  await b.waitForFunction(() => !window.__before && document.documentElement.dataset.ready, null, { timeout: 20000 });
  await b.waitForSelector('#toast:not([hidden]):has-text("In Google Drive liegt die Handschrift noch.")');
  assert.equal(await isOn(b), false, 'B abgemeldet');
  await b.click('a.step[data-view="setzen"]');
  assert.match(await b.inputValue('#text'), /^Liebe Oma/, 'der private Text ist auch in B weg');

  // B und C kommen wieder nach vorn: Abgleich wäre jetzt „nur dieses Gerät hat sich geändert“
  // (lokal leer, Drive wie beim letzten Abgleich) und leerte Drive. Keiner darf es tun.
  const requests = drive.requests.length;
  for (const tab of [b, c]) {
    await tab.bringToFront();
    await tab.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }
  await new Promise((r) => setTimeout(r, 2500));
  assert.deepEqual(drive.requests.slice(requests), [], 'keine Anfrage an Drive mehr');
  assert.equal(drive.cells().length, 3, 'Kopie in Drive bleibt, wie angekündigt');
  assert.equal(await isOn(c), false, 'C merkt die Abmeldung spätestens beim Abgleich');
  assert.deepEqual(await appKeys(a), [], 'keine Anmeldung zurückgeschrieben');

  // Nach dem Neuladen ist A abgemeldet; ein neues Anmelden holt die Handschrift aus Drive zurück
  await reloadApp(a);
  assert.equal(await isOn(a), false);
  await signIn(a);
  await a.waitForSelector('#toast:has-text("Handschrift geladen")');
  assert.equal(drive.cells().length, 3);
  assert.equal((await storedCells(a)).length, 3);

  assert.deepEqual(errors, []);
  await context.close();
});
