// Browser-Test: Abgleich über Google Drive, gegen eine Attrappe von Google (tests/fake-google.mjs).
// Das Anmeldeskript (accounts.google.com/gsi/client) und die Drive-API beantwortet der Test
// selbst; es geht keine Anfrage nach draußen. Prüft cloud.js, drive.js und sync.js im Browser:
// Anmelden und Hochladen, zweites Gerät bekommt die Handschrift, Abgleich nach einem Strich,
// Korrektur und Löschen über ein Gerät mit abgelaufenem Token, erste Anmeldung mit zwei
// verschiedenen Handschriften, Wieder-Anmelden nach Löschen auf einem anderen Gerät, Abmelden auf
// einem geteilten Gerät, gleichzeitiges Schreiben (auch hier, während der Abgleich schreibt),
// Ablauf des Tokens bei offener Seite, Erinnerung ans Sichern mit Google, Fehler.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite, openApp, reloadApp, writeCells, storedCells, stroke } from './harness.mjs';
import { fakeGoogle, TOKEN } from '../fake-google.mjs';
import { FIRST_PASS } from '../../src/charset.js';
import { packProfile } from '../../src/store.js';

const site = await openSite();

// Google mit einem Konto: drive ist dessen App-Ordner
function fakeDrive() {
  const google = fakeGoogle();
  const drive = google.drive;
  drive.install = (context) => google.install(context);
  drive.google = google;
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
// Animationen ohne Ende, die gerade laufen (etwa der pulsierende Abgleich-Punkt)
const endless = (page) => page.evaluate(() => document.getAnimations()
  .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity)
  .map((a) => `${a.animationName} an ${a.effect.target?.id || a.effect.target?.className}${a.effect.pseudoElement ?? ''}`));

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
  assert.equal(await a.page.getAttribute('#cloud-btn', 'title'), 'Testperson: Auf allen Geräten');
  // Das Profilbild misst 40 px, das Tippziel darum mindestens 44 × 44 px
  const target = async (page) => { const r = await page.locator('#cloud-btn').boundingBox(); return r.width >= 44 && r.height >= 44 ? 'ok' : `${r.width}×${r.height}`; };
  assert.equal(await target(a.page), 'ok', 'Konto-Knopf am Rechner');

  // Gerät B (Handy, leer): bekommt sie beim Anmelden
  const b = await site.newPage('phone');
  await drive.install(b.context);
  await openApp(b.page, `${site.url}app/`);
  assert.equal(await target(b.page), 'ok', 'Anmeldeknopf am Handy');
  await signIn(b.page);
  await b.page.waitForSelector('#toast:has-text("Handschrift geladen")');
  assert.deepEqual((await storedCells(b.page)).sort(), ['0', '1', '2', '3']);
  assert.equal(await target(b.page), 'ok', 'Konto-Knopf am Handy');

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

  // Abmelden fragt, ob die Handschrift auch hier weg soll (geteiltes Gerät). „Abmelden“: Token
  // zurückgegeben, Knopf wieder zum Anmelden, die Handschrift bleibt
  if (!(await a.page.isVisible('#cloud-dialog'))) await a.page.click('#cloud-btn');
  await a.page.click('#cloud-disconnect');
  await a.page.waitForSelector('#ask-dialog[open]');
  assert.equal(await a.page.textContent('#ask-title'), 'Von Google abmelden?');
  assert.match(await a.page.textContent('#ask-text'), /Deine Handschrift bleibt in Google Drive\.Auf einem geteilten Gerät/);
  await a.page.click('#ask-actions button:text-is("Abmelden")');
  await a.page.waitForSelector('#toast:has-text("Abgemeldet")');
  assert.equal(await a.page.evaluate(() => window.__revoked), TOKEN);
  assert.equal(await a.page.locator('#cloud-btn.is-on').count(), 0);
  assert.equal((await storedCells(a.page)).length, 5, 'Handschrift bleibt auf dem Gerät');

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

// Abgemeldet steht im Kopf nur ein ruhiger Knopf „Geräte verbinden“: ohne Fläche, ohne Glas, ohne
// Google-Logo (R16). Den Google-Knopf nach Googles Vorgaben gibt es erst im Fenster, mit einem Satz,
// wozu und dass es freiwillig ist. Angemeldet zeigt der Kopf das Profilbild mit dem Abgleich.
const HEAD_TEXTS = {
  de: { path: 'app/', label: 'Geräte verbinden', google: 'Weiter mit Google', on: 'Angemeldet', why: [/auf allen Geräten ab/, /freiwillig/, /funktioniert auch ohne Konto/] },
  en: { path: 'en/app/', label: 'Connect devices', google: 'Continue with Google', on: 'Signed in', why: [/syncs your handwriting across every device/, /optional/, /works without an account/] },
};
for (const device of ['desktop', 'ipad', 'phone']) {
  for (const [lang, t] of Object.entries(HEAD_TEXTS)) {
    test(`Kopf (${device}, ${lang}): „${t.label}“ statt Google-Knopf, Google erst im Fenster`, { skip: site.skip }, async () => {
      const drive = fakeDrive();
      const { page, errors, context } = await site.newPage(device);
      await drive.install(context);
      // Google erst nach „Weiter mit Google“: Das Öffnen des Fensters fragt Google noch nicht
      const google = [];
      context.on('request', (r) => { if (r.url().startsWith('https://accounts.google.com/')) google.push(r.url()); });
      await openApp(page, `${site.url}${t.path}`);
      const head = await page.evaluate(() => {
        const btn = document.getElementById('cloud-btn');
        const signin = btn.querySelector('.account-signin');
        const label = btn.querySelector('.account-label');
        const cs = (el) => getComputedStyle(el);
        const alpha = (c) => { const m = c.match(/rgba?\(([^)]*)\)/); const p = m ? m[1].split(/[ ,/]+/).filter(Boolean) : []; return p.length > 3 ? Number(p[3]) : 1; };
        const r = btn.getBoundingClientRect();
        return {
          visible: !btn.hidden && r.width > 0,
          name: btn.getAttribute('aria-label'),
          label: cs(label).display === 'none' ? null : label.textContent,
          googleInHead: document.querySelectorAll('.top use[href="#i-google"]').length,
          // Keine Fläche: weder der Knopf noch sein Inhalt hat Farbe, Rand, Schatten oder Glas
          fill: [btn, signin].map((el) => ({ bg: alpha(cs(el).backgroundColor), image: cs(el).backgroundImage, shadow: cs(el).boxShadow, blur: cs(el).backdropFilter, border: cs(el).borderTopWidth })),
          size: [r.width, r.height],
        };
      });
      assert.ok(head.visible, 'Knopf da (Client-ID gesetzt)');
      assert.equal(head.name, t.label);
      assert.equal(head.label, device === 'phone' ? null : t.label, 'am Handy nur das Zeichen, sonst mit Text');
      assert.equal(head.googleInHead, 0, 'kein Google-Logo im Kopf');
      for (const f of head.fill) assert.deepEqual(f, { bg: 0, image: 'none', shadow: 'none', blur: 'none', border: '0px' }, 'kein heller Block, kein Glas');
      assert.ok(head.size[0] >= 44 && head.size[1] >= 44, `Tippziel ${head.size}`);
      assert.equal(await page.getByRole('button', { name: t.label }).count(), 1);

      // Fenster: Titel wie der Knopf, ein Satz zum Wozu, dann erst der Google-Knopf. Mit der
      // Tastatur geöffnet, steht der Fokus gleich auf dem Google-Knopf (vorher fiel er auf die Seite)
      await page.focus('#cloud-btn');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#cloud-dialog[open]');
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'cloud-connect', 'Fokus auf „Weiter mit Google“');
      assert.deepEqual(google, [], 'Öffnen fragt Google nicht');
      assert.equal(await page.textContent('#cloud-title'), t.label);
      const intro = await page.textContent('#cloud-intro');
      for (const re of t.why) assert.match(intro, re);
      assert.equal((intro.trim().match(/[.!?](?=\s|$)/g) ?? []).length, 1, `ein Satz: ${intro}`);
      await page.waitForSelector('#cloud-connect:not([disabled])');
      assert.equal((await page.textContent('#cloud-connect')).trim(), t.google);
      assert.equal(await page.locator('#cloud-connect use[href="#i-google"]').count(), 1, 'das G steht im Google-Knopf');
      assert.equal(await page.isVisible('#cloud-account'), false);

      // Angemeldet: Profilbild mit Abgleich wie bisher, der Knopf „Geräte verbinden“ ist weg
      await page.click('#cloud-connect');
      await page.waitForSelector('#cloud-btn.is-on');
      assert.deepEqual(google, ['https://accounts.google.com/gsi/client'], 'erst „Weiter mit Google“ lädt Google');
      await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
      assert.equal(await page.isVisible('#cloud-btn .account-signin'), false);
      assert.equal(await page.isVisible('#cloud-btn .account-face'), true);
      assert.match(await page.getAttribute('#cloud-btn', 'title'), lang === 'de' ? /^Testperson: Auf allen Geräten$/ : /^Testperson: On all your devices$/);
      await page.click('#cloud-btn');
      await page.waitForSelector('#cloud-dialog[open]');
      assert.equal(await page.textContent('#cloud-title'), t.on);
      assert.equal(await page.isVisible('#cloud-intro'), false);
      assert.equal(await page.isVisible('#cloud-connect'), false);
      assert.deepEqual(errors, []);
      await context.close();
    });
  }
}

// Lädt Google nicht (kein Netz, Inhaltsblocker, Schulnetz), bleibt das Fenster mit seiner Erklärung
// offen; darunter steht, was zu tun ist, und ein neuer Tipp versucht es noch einmal.
for (const [lang, t] of Object.entries({
  de: { path: 'app/', why: /Siebwrite funktioniert auch ohne Konto/, failed: 'Google ließ sich nicht laden. Prüf die Internetverbindung und tipp noch einmal auf „Weiter mit Google“.' },
  en: { path: 'en/app/', why: /Siebwrite works without an account/, failed: "Google couldn't load. Check your connection and tap “Continue with Google” again." },
})) {
  test(`Google Drive (${lang}): Google gesperrt, das Fenster bleibt mit Erklärung offen, ein neuer Tipp klappt`, { skip: site.skip }, async () => {
    const drive = fakeDrive();
    const { page, errors, context } = await site.newPage('desktop');
    await drive.install(context);
    let blocked = true;
    // Spätere Routen gehen vor: gesperrt, solange blocked, sonst die Attrappe
    await context.route('https://accounts.google.com/gsi/client', (route) => (blocked ? route.abort('internetdisconnected') : route.fallback()));
    await openApp(page, `${site.url}${t.path}`);
    await page.click('#cloud-btn');
    await page.waitForSelector('#cloud-dialog[open]');
    await page.click('#cloud-connect');
    await page.waitForSelector('#cloud-note.is-error');
    assert.equal(await page.textContent('#cloud-note'), t.failed);
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#cloud-dialog'), true, 'Fenster bleibt offen');
    assert.match(await page.textContent('#cloud-intro'), t.why);
    assert.equal(await page.isVisible('#toast'), false, 'keine Meldung statt des Fensters');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'cloud-connect', 'Fokus bleibt am Knopf');
    // Netz wieder da: derselbe Knopf meldet an
    blocked = false;
    await page.click('#cloud-connect');
    await page.waitForSelector('#cloud-btn.is-on');
    assert.equal(await page.isVisible('#cloud-dialog'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Das Google-Fenster darf nur kurz nach einem Tipp aufgehen. Ist der Tipp verbraucht, bis Google
// geladen hat (langsames Netz), bittet das Fenster um einen zweiten; der öffnet es sofort.
test('Google Drive: Google lädt langsam, ein zweiter Tipp auf „Weiter mit Google“ meldet an', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false, hasBeenActive: true } });
  });
  await openApp(page, `${site.url}app/`);
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-dialog[open]');
  await page.click('#cloud-connect');
  await page.waitForFunction(() => document.getElementById('cloud-note').textContent.startsWith('Google ist bereit'));
  assert.equal(await page.textContent('#cloud-note'), 'Google ist bereit. Tipp noch einmal auf „Weiter mit Google“.');
  assert.equal(await page.locator('#cloud-btn.is-on').count(), 0, 'noch nicht angemeldet');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'cloud-connect');
  await page.click('#cloud-connect');
  await page.waitForSelector('#cloud-btn.is-on');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Fehler zeigen eine passende Meldung, eine kaputte Kopie lässt sich ersetzen, nichts geht verloren', { skip: site.skip }, async () => {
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
  assert.equal(await page.isVisible('#cloud-replace'), false);

  // Kaputte Kopie in Drive: eigene Meldung statt „nicht erreichbar“, und der Knopf, sie zu ersetzen
  drive.fail = 0;
  drive.put('kein JSON');
  await syncNow();
  await until(async () => (await page.textContent('#cloud-state')) === 'Die Kopie in Google Drive ist nicht lesbar.', 'Meldung zur kaputten Kopie');
  assert.equal((await storedCells(page)).length, 2, 'Handschrift auf dem Gerät unverändert');
  assert.equal(drive.text(), 'kein JSON', 'ohne Wunsch bleibt die Kopie');
  assert.equal(await page.isVisible('#cloud-reload'), false);
  await page.click('#cloud-replace:visible');
  await page.waitForSelector('#toast:has-text("Kopie in Google Drive ersetzt")');
  assert.deepEqual(drive.cells(), ['0', '1']);
  await until(async () => (await buttonState(page)) === 'cloud', 'wieder abgeglichen');

  // Kopie einer neueren Siebwrite-Version: nicht ersetzen, sondern neu laden
  const newer = JSON.stringify({ app: 'handschrift', v: 2, cells: {} });
  drive.put(newer);
  await syncNow();
  await until(async () => /neueren Siebwrite-Version\. Seite neu laden\./.test(await page.textContent('#cloud-state')), 'Meldung zur neueren Kopie');
  assert.equal(await page.isVisible('#cloud-replace'), false, 'eine neuere Kopie wird nicht ersetzt');
  await Promise.all([page.waitForEvent('load'), page.click('#cloud-reload')]);
  await page.waitForSelector('html[data-ready]', { state: 'attached' });
  assert.equal(drive.text(), newer);

  // Abgelaufenes Token (401): Abgleich wartet auf den nächsten Tipp und sagt ehrlich, wann zuletzt
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  drive.fail = 401;
  await syncNow();
  await until(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.google.v1')).token)) === null, 'Token verworfen');
  await until(async () => /^Zuletzt abgeglichen: heute, \d\d:\d\d$/.test(await page.textContent('#cloud-state')), 'Zuletzt abgeglichen');
  assert.equal(await buttonState(page), 'stale', 'nicht „Auf allen Geräten“');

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

// Kästchen mit dieser Nummer (wie angezeigt, ab 1) und die gespeicherten Striche je Kästchen
const cell = (page, num) => page.locator(`#grid .cell:has(.cell-num:text-is("${num}"))`);
const savedCells = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.profile.v1') ?? '{"cells":{}}').cells);
const toastWith = (page, text) => page.waitForSelector(`#toast:not([hidden]):has-text("${text}")`);
// Token läuft ab (nach einer Stunde, etwa über Nacht)
const expireToken = (page) => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('handschrift.google.v1'));
  localStorage.setItem('handschrift.google.v1', JSON.stringify({ ...s, expires: Date.now() - 1000 }));
});
// Handschrift wie von einem anderen Gerät, als Text für Drive: n Kästchen, Striche je nach seed
const otherHand = (keys, seed = 1) => JSON.stringify({
  app: 'handschrift', v: 1, custom: {},
  cells: Object.fromEntries(keys.map((k) => [k, `0.2,-0.${seed}5 0.6,-0.1|0.3,-0.3 0.4,-0.0${seed}`])),
});

test('Google Drive: Token abgelaufen: ehrlicher Stand, und Korrektur und Löschen vom anderen Gerät bleiben', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const a = await site.newPage('desktop');
  await drive.install(a.context);
  await openApp(a.page, `${site.url}app/`);
  await writeCells(a.page, 6);
  await signIn(a.page);
  await until(() => drive.cells().length === 6, 'A hochgeladen');
  const b = await site.newPage('phone');
  await drive.install(b.context);
  await openApp(b.page, `${site.url}app/`);
  await signIn(b.page);
  await toastWith(b.page, 'Handschrift geladen');
  await until(async () => (await buttonState(b.page)) === 'cloud', 'B abgeglichen');

  // Bs Token läuft ab. Inzwischen schreibt A „Kästchen 2“ neu und leert Kästchen 3
  await expireToken(b.page);
  const old = await savedCells(a.page);
  await cell(a.page, 2).locator('.cell-clear').click();
  await stroke(a.page, cell(a.page, 2).locator('canvas'), { k: 7 });
  await cell(a.page, 3).locator('.cell-clear').click();
  const fixed = (await savedCells(a.page))['1'];
  assert.notEqual(fixed, old['1'], 'A hat Kästchen 2 anders geschrieben');
  await until(() => drive.cells().length === 5 && JSON.parse(drive.text()).cells['1'] === fixed, 'Korrektur und Löschen in Drive');

  // B öffnet die App am nächsten Tag: fragt Drive nicht und sagt das auch
  const requests = drive.requests.length;
  await reloadApp(b.page);
  await toastWith(b.page, 'Zuletzt abgeglichen: heute, ');
  assert.equal(await buttonState(b.page), 'stale');
  assert.match(await b.page.getAttribute('#cloud-btn', 'title'), /^Testperson: Zuletzt abgeglichen: heute, \d\d:\d\d$/);
  // Ein Ruhezustand: Der Punkt am Profilbild und im Fenster steht still (G05, WCAG 2.2.2). Sonst
  // pulsierte er nach jedem abgelaufenen Token ohne Ende im Kopf der App.
  assert.deepEqual(await endless(b.page), [], 'Punkt am Profilbild');
  await b.page.click('#cloud-btn');
  await b.page.waitForSelector('#cloud-dialog[open]');
  assert.match(await b.page.textContent('#cloud-state'), /^Zuletzt abgeglichen: heute, /);
  assert.deepEqual(await endless(b.page), [], 'Punkt im Fenster');
  await b.page.keyboard.press('Escape');
  // B schreibt auf dem alten Stand weiter (Kästchen 7); ohne Token bleibt das hier
  await writeCells(b.page, 7, { pointer: 'touch' });
  await until(async () => (await b.page.getAttribute('#cloud-btn', 'title')) === 'Testperson: Nicht abgeglichen', 'B: nicht abgeglichen');
  assert.deepEqual(drive.requests.slice(requests), [], 'ohne Token keine Anfrage an Drive');

  // Ein Tipp auf „Abgleichen“ in der Meldung: B bekommt Korrektur und Löschen, Drive Bs Kästchen
  await b.page.click('#toast button:has-text("Abgleichen")');
  await toastWith(b.page, 'Neuer Stand von einem anderen Gerät');
  const onB = await savedCells(b.page);
  assert.equal(onB['1'], fixed, 'B hat die Korrektur');
  assert.equal(onB['2'], undefined, 'das geleerte Kästchen bleibt leer');
  assert.ok(onB['6'], 'Bs neues Kästchen bleibt');
  assert.equal(JSON.parse(drive.text()).cells['1'], fixed, 'Drive behält die Korrektur');
  assert.deepEqual(drive.cells(), ['0', '1', '3', '4', '5', '6']);
  await until(async () => (await buttonState(b.page)) === 'cloud', 'B abgeglichen');

  // A gleicht ab: Bs Kästchen kommt dazu, die Korrektur bleibt
  await a.page.click('#cloud-btn');
  await a.page.click('#cloud-sync-now');
  await toastWith(a.page, '1 Kästchen von deinen anderen Geräten dazu');
  const onA = await savedCells(a.page);
  assert.deepEqual(Object.keys(onA).sort(), ['0', '1', '3', '4', '5', '6']);
  assert.equal(onA['1'], fixed);

  for (const d of [a, b]) {
    assert.deepEqual(d.errors, []);
    await d.context.close();
  }
});

test('Google Drive: Erstes Anmelden mit einer anderen Handschrift fragt; Abmelden kann sie hier löschen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const mias = otherHand(['0', '1', '2', '3', '4'], 2);
  drive.put(mias); // Mias Handschrift in ihrem Drive (Konto „Testperson“)
  const ben = drive.google.account('ben', 'Ben');
  ben.put(otherHand(['0', '1', '2', '3'], 4));
  const bens = ben.text();

  // Geteiltes iPad: Darauf liegt schon eine andere Handschrift (3 Kästchen, mit dem Stift)
  const { page, errors, context } = await site.newPage('ipad');
  await drive.install(context);
  const revoked = [];
  await context.exposeFunction('__onRevoke', (token) => { revoked.push(token); });
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3, { pointer: 'pen' });
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Welche Handschrift soll bleiben?');
  assert.match(await page.textContent('#ask-text'), /eine Handschrift mit 5 Kästchen, auf diesem Gerät eine andere mit 3\./);
  assert.equal(drive.text(), mias, 'vor der Wahl schreibt nichts nach Drive');

  // Esc: nichts passiert, der Abgleich wartet auf die Wahl
  await page.keyboard.press('Escape');
  await page.waitForSelector('#ask-dialog[open]', { state: 'detached' });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(drive.text(), mias);
  assert.equal((await storedCells(page)).length, 3);
  assert.match(await page.getAttribute('#cloud-btn', 'title'), /Wähle, welche Handschrift bleibt$/);

  // „Jetzt abgleichen“ fragt wieder; die aus Google Drive. Die hiesige bleibt als vorige
  await page.click('#cloud-btn');
  await page.click('#cloud-sync-now');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:has-text("Die aus Google Drive")');
  await toastWith(page, 'Handschrift aus Google Drive geladen');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '4']);
  assert.equal(drive.text(), mias, 'Drive unverändert');
  await page.waitForSelector('#restore-prev:visible');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');

  // Abmelden und hier löschen: Handschrift und vorige sind weg, Drive behält sie
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:has-text("Abmelden und hier löschen")');
  await toastWith(page, 'Abgemeldet. Deine Handschrift ist nicht mehr auf diesem Gerät.');
  assert.deepEqual(await storedCells(page), []);
  assert.equal(await page.isVisible('#restore-prev'), false);
  assert.deepEqual(revoked, [TOKEN]);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => /profile\.prev|google\.base/.test(k)));
  assert.deepEqual(keys, [], 'keine vorige Handschrift, keine Basis');
  assert.equal(drive.text(), mias);

  // Ben meldet sich an: leeres Gerät, nichts zu fragen; Mias Striche landen nicht bei Ben
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await signIn(page);
  await toastWith(page, 'Handschrift geladen');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3']);
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');
  // Nach dem Laden sieht die App noch einmal nach (bis zu 2 s „Wird abgeglichen …“)
  await until(async () => (await buttonState(page)) === 'cloud', 'Ben abgeglichen');
  assert.equal(await page.getAttribute('#cloud-btn', 'title'), 'Ben: Auf allen Geräten');
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');

  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: „Die von diesem Gerät“ ersetzt die Kopie, die aus Drive bleibt als vorige', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['0', '1', '2', '3'], 3));
  const { page, errors, context } = await site.newPage('phone');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'touch' });
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await toastWith(page, 'In Google Drive liegt jetzt die Handschrift von diesem Gerät. Die von dort bleibt hier als vorige.');
  // Die Meldung ist auf dem Handy so breit wie der Bildschirm (bis auf den Rand), nicht eine
  // schmale Säule, und steht lange genug zum Lesen
  const width = await page.$eval('#toast', (el) => el.offsetWidth); // ohne das Hereinfedern (scale)
  assert.ok(width > 340, `Meldung ${width} px breit`);
  await new Promise((r) => setTimeout(r, 3500));
  assert.equal(await page.isVisible('#toast:has-text("Die von dort bleibt hier als vorige.")'), true, 'nach 3,5 s noch zu lesen');
  assert.deepEqual(drive.cells(), ['0', '1']);
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1']);
  await page.waitForSelector('#restore-prev:visible');
  assert.match(await page.getAttribute('#restore-prev', 'title'), /^Handschrift mit 4 Kästchen/);

  // Abmelden, ohne hier zu löschen: die Handschrift bleibt
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.click('#ask-actions button:text-is("Abmelden")');
  await toastWith(page, 'Abgemeldet');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Schreibt ein anderes Gerät mitten im Abgleich, wird neu gelesen und zusammengelegt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');

  // Genau nachdem dieses Gerät gelesen hat, legt ein anderes Kästchen 51 dazu
  drive.afterRead = (d) => {
    const data = JSON.parse(d.text());
    data.cells['50'] = '0.2,-0.3 0.6,-0.1';
    d.put(JSON.stringify(data));
  };
  await writeCells(page, 4);
  await toastWith(page, '1 Kästchen von deinen anderen Geräten dazu');
  assert.deepEqual(drive.cells(), ['0', '1', '2', '3', '50'], 'beide Änderungen in Drive');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '50']);
  assert.equal(drive.requests.filter((r) => r.startsWith('PATCH')).length, 1, 'einmal geschrieben, nach dem neuen Lesen');
  assert.deepEqual(errors, []);
  await context.close();
});

const dialogTexts = (page) => page.$$eval('#ask-text p', (ps) => ps.map((p) => p.textContent));
const dialogButtons = (page) => page.$$eval('#ask-actions button', (bs) => bs.map((b) => b.textContent));
async function signOut(page, choice = 'Abmelden') {
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click(`#ask-actions button:text-is("${choice}")`);
}

test('Google Drive: Ein Strich, während der Abgleich zusammengelegt hat und schreibt, geht nicht verloren', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');

  // Ein anderes Gerät legt Kästchen 51 dazu, dieses schreibt Kästchen 4: Der Abgleich legt
  // zusammen. Während er das Ergebnis nach Drive schreibt, kommt hier Kästchen 5 dazu.
  const data = JSON.parse(drive.text());
  data.cells['50'] = '0.2,-0.3 0.6,-0.1';
  drive.put(JSON.stringify(data));
  let wrote = false;
  drive.beforeWrite = async () => {
    await stroke(page, cell(page, 5).locator('canvas'), { k: 9 });
    await until(async () => Boolean((await savedCells(page))['4']), 'Kästchen 5 gespeichert');
    wrote = true;
  };
  await writeCells(page, 4);
  await until(() => wrote, 'Kästchen 5 während des Schreibens');

  // Der nächste Durchgang bringt Kästchen 51 her und Kästchen 5 nach Drive
  await toastWith(page, '1 Kästchen von deinen anderen Geräten dazu');
  await until(async () => (await buttonState(page)) === 'cloud', 'wieder abgeglichen');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '4', '50']);
  assert.deepEqual(drive.cells(), ['0', '1', '2', '3', '4', '50']);
  assert.equal(await cell(page, 5).evaluate((el) => el.classList.contains('filled')), true, 'Kästchen 5 zu sehen');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Liegt der Stift auf, wenn die Wahl ankommt, bleibt die aus Drive als vorige und der Abgleich geht weiter', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const theirs = otherHand(['0', '1', '2', '3', '4'], 2);
  drive.put(theirs);
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');

  // Während der Abgleich die Wahl nach Drive schreibt, setzt der Stift auf Kästchen 6 auf
  const box = await cell(page, 6).locator('canvas').boundingBox();
  let down = false;
  drive.beforeWrite = async () => {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 3 });
    down = true;
  };
  await page.click('#ask-actions button:text-is("Beide zusammenlegen")');
  await until(() => down, 'Stift auf');
  // Drive ist schon ersetzt: Die Handschrift von dort liegt hier als vorige, auch wenn dieses
  // Gerät den neuen Stand erst nach dem Strich übernimmt
  await page.waitForSelector('#restore-prev:visible');
  const prev = await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.profile.prev.v1')).cells);
  assert.deepEqual(prev, JSON.parse(theirs).cells);
  await page.mouse.up();

  // Der nächste Durchgang übernimmt die Wahl und den Strich, ohne noch einmal zu fragen
  await toastWith(page, '2 Kästchen von deinen anderen Geräten dazu');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.isVisible('#ask-dialog'), false, 'keine zweite Frage');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2', '3', '4', '5']);
  assert.deepEqual(drive.cells(), ['0', '1', '2', '3', '4', '5']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Wieder anmelden, nachdem anderswo gelöscht wurde: fragt, statt es zurückzuholen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('phone');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 4, { pointer: 'touch' });
  await signIn(page);
  await until(() => drive.cells().length === 4, 'hochgeladen');
  await signOut(page);
  await toastWith(page, 'Abgemeldet');

  // Inzwischen löscht ein anderes Gerät Kästchen 3 und 4. Dieses meldet sich wieder an
  const data = JSON.parse(drive.text());
  delete data.cells['2'];
  delete data.cells['3'];
  drive.put(JSON.stringify(data));
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  const texts = await dialogTexts(page);
  assert.equal(texts[0], 'In deinem Google Drive liegt dieselbe Handschrift wie hier, aber mit weniger Kästchen: 2 statt 4.');
  assert.match(texts[1], /auf einem anderen Gerät gelöscht/);
  assert.deepEqual(await dialogButtons(page), ['Die aus Google Drive', 'Die von diesem Gerät', 'Später'], 'Zusammenlegen wäre dasselbe wie „Die von diesem Gerät“');
  assert.deepEqual(drive.cells(), ['0', '1'], 'vor der Wahl nichts hochgeladen');
  await page.click('#ask-actions button:has-text("Die aus Google Drive")');
  await toastWith(page, 'Handschrift aus Google Drive geladen');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1']);
  assert.deepEqual(drive.cells(), ['0', '1']);
  await page.waitForSelector('#restore-prev:visible');

  // Ein anderes Gerät löscht alles („Handschrift löschen“): Die Kopie ist leer, auch das fragt
  await signOut(page);
  await toastWith(page, 'Abgemeldet');
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  assert.match((await dialogTexts(page))[0], /^Die Handschrift in deinem Google Drive ist leer\. .* noch eine mit 2 Kästchen\.$/);
  assert.deepEqual(await dialogButtons(page), ['Leer, wie in Google Drive', 'Die von diesem Gerät', 'Später']);
  await page.click('#ask-actions button:has-text("Leer, wie in Google Drive")');
  await toastWith(page, 'Gelöscht, wie in Google Drive');
  assert.deepEqual(await storedCells(page), []);
  assert.deepEqual(drive.cells(), []);
  await page.waitForSelector('#restore-prev:visible');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Gleich nach einem Strich ab- und wieder angemeldet: Die Frage beim Anmelden bleibt nicht aus', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await until(() => drive.cells().length === 2, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');

  // Ein Strich, und bevor er hochgeht (2 s nach dem letzten Strich), ab- und wieder anmelden.
  // Ein anderes Gerät hat inzwischen alles gelöscht. Google antwortet langsam: Der Abgleich, der
  // für den Strich anstand, darf nicht unter der neuen Anmeldung laufen und ihre Frage schlucken.
  await writeCells(page, 3);
  await signOut(page);
  await toastWith(page, 'Abgemeldet');
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  await context.route('https://www.googleapis.com/drive/v3/about**', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.fallback();
  });
  drive.afterRead = () => new Promise((r) => setTimeout(r, 3000));
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]', { timeout: 15_000 });
  assert.match((await dialogTexts(page))[0], /^Die Handschrift in deinem Google Drive ist leer\. .* noch eine mit 3 Kästchen\.$/);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 3, 'hochgeladen nach der Wahl');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen nach der Wahl');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2']);
  assert.deepEqual(errors, []);
  await context.close();
});

// Zählt, wie oft die Frage aufgeht (Dialog #ask-dialog)
const countAsks = (context) => context.addInitScript(() => {
  window.asks = 0;
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function showModal() {
    if (this.id === 'ask-dialog') window.asks++;
    return show.call(this);
  };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Google liefert den Namen erst nach ms (whoAmI beim Anmelden)
const slowName = (context, ms) => context.route('https://www.googleapis.com/drive/v3/about**', async (route) => {
  await sleep(ms);
  await route.fallback();
});
// Anmelden, ohne darauf zu warten, dass Google den Namen geliefert hat
async function startSignIn(page) {
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-connect:not([disabled])');
  await page.click('#cloud-connect');
  await page.waitForSelector('#cloud-dialog:not([open])', { state: 'attached' });
}

test('Google Drive: Ein Strich, während Google beim Anmelden noch den Namen holt: Die Frage kommt trotzdem', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  // Der Strich geht 2 s später von selbst in einen Abgleich. Der läuft noch (Drive antwortet
  // langsam), wenn die Anmeldung den Namen hat und selbst abgleichen will: Sie wartet und fragt.
  await slowName(context, 4000);
  drive.afterRead = () => sleep(3000);
  await startSignIn(page);
  await writeCells(page, 3);
  await page.waitForSelector('#ask-dialog[open]', { timeout: 15_000 });
  assert.match((await dialogTexts(page))[0], /^Die Handschrift in deinem Google Drive ist leer\. .* noch eine mit 3 Kästchen\.$/);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 3, 'hochgeladen nach der Wahl');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.evaluate(() => window.asks), 1, 'genau eine Frage');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: „Abgleichen“ getippt, während die Anmeldung noch läuft: eine Frage, und die Wahl gilt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await slowName(context, 3000);
  const slowRead = () => { drive.afterRead = slowRead; return sleep(2000); };
  drive.afterRead = slowRead;
  await startSignIn(page);
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await page.waitForSelector('#ask-dialog[open]', { timeout: 15_000 });
  // Beim Überlegen hat Google den Namen geliefert, die Anmeldung ist durch: Sie fragt nicht
  // noch einmal (eine zweite Frage schlösse die erste, deren Antwort ginge verloren)
  await sleep(4000);
  assert.equal(await page.evaluate(() => window.asks), 1, 'nicht noch einmal gefragt');
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 2, 'hochgeladen nach der Wahl');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.evaluate(() => window.asks), 1, 'auch danach nicht');
  assert.equal(await page.isVisible('#ask-dialog'), false);
  assert.equal(await buttonState(page), 'cloud');
  assert.deepEqual(drive.cells(), ['0', '1']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Die Wahl, während beim Zurückkehren in die App abgeglichen wird, geht nicht verloren', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['0', '1', '2']));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Kurz in einer anderen App nachgesehen (etwa auf dem anderen Gerät), zurück: Das löst einen
  // Abgleich aus, der noch läuft, während man wählt
  drive.afterRead = () => sleep(2000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(300);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 2, 'Wahl angekommen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.isVisible('#ask-dialog'), false);
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1']);
  assert.deepEqual(errors, []);
  await context.close();
});

for (const pick of ['Die aus Google Drive', 'Die von diesem Gerät']) {
  test(`Google Drive: „${pick}“ gewählt, während ein Abgleich läuft, gleich danach ein Strich: Der Strich bleibt`, { skip: site.skip }, async () => {
    const drive = fakeDrive();
    drive.put(otherHand(['5', '6', '7']));
    const { page, errors, context } = await site.newPage('desktop');
    await drive.install(context);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 2);
    await signIn(page);
    await page.waitForSelector('#ask-dialog[open]');
    // Zurück in die App: Ein Abgleich läuft an (Drive langsam), die Wahl muss auf ihn warten.
    // In der Zeit wird schon geschrieben.
    const slowRead = () => { drive.afterRead = slowRead; return sleep(3000); };
    drive.afterRead = slowRead;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await sleep(300);
    await page.click(`#ask-actions button:has-text("${pick}")`);
    await writeCells(page, 3);
    drive.afterRead = null;
    const want = pick === 'Die aus Google Drive' ? ['2', '5', '6', '7'] : ['0', '1', '2'];
    await until(async () => JSON.stringify((await storedCells(page)).sort()) === JSON.stringify(want) && JSON.stringify(drive.cells().sort()) === JSON.stringify(want), `hier und in Drive ${want}`);
    await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
    assert.equal(await page.isVisible('#ask-dialog'), false);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Google Drive: „Erst abgleichen“ beim Abmelden, während die Anmeldung noch auf einen Abgleich wartet: nur eine Frage', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await slowName(context, 3000);
  const slowRead = () => { drive.afterRead = slowRead; return sleep(5000); };
  drive.afterRead = slowRead;
  await startSignIn(page);
  await writeCells(page, 3); // 2 s danach ein Abgleich ohne Frage, Drive antwortet langsam
  // Der Name ist da, die Anmeldung wartet auf diesen Abgleich: jetzt abmelden wollen
  await page.waitForSelector('#cloud-btn[title^="Testperson"]', { timeout: 10_000 });
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:text-is("Erst abgleichen")');
  await page.waitForSelector('#ask-title:text-is("Welche Handschrift soll bleiben?")', { timeout: 20_000 });
  assert.equal(await page.evaluate(() => window.asks), 2, 'Abmelden, dann eine Frage nach der Handschrift');
  drive.afterRead = null;
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  // Abgeglichen: Erst jetzt fragt das Abmelden wieder, nach der Handschrift fragt keiner mehr
  await page.waitForSelector('#ask-title:text-is("Von Google abmelden?")', { timeout: 15_000 });
  assert.equal(await page.evaluate(() => window.asks), 3);
  assert.deepEqual(drive.cells(), ['0', '1', '2']);
  await page.click('#ask-actions button:text-is("Abbrechen")');
  await sleep(1500);
  assert.equal(await page.evaluate(() => window.asks), 3, 'keine Frage mehr');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Ein zweiter Tab gleicht ab, während dieser sich anmeldet: Die Frage kommt trotzdem', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page: a, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(a, `${site.url}app/`);
  const b = await site.newTab(context, errors);
  await openApp(b, `${site.url}app/`);
  await writeCells(a, 2);
  await slowName(context, 3000);
  await startSignIn(a);
  await sleep(500);
  // Tab B übernimmt die Anmeldung, kommt nach vorn und gleicht ab: Er speichert die Anmeldung
  // neu (Datei in Drive), bleibt aber dieselbe Anmeldung
  await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await a.waitForSelector('#ask-dialog[open]', { timeout: 15_000 });
  assert.equal(await a.evaluate(() => window.asks), 1);
  await a.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 2, 'hochgeladen nach der Wahl');
  await until(async () => (await buttonState(a)) === 'cloud', 'abgeglichen');
  assert.equal(await a.getAttribute('#cloud-btn', 'title'), 'Testperson: Auf allen Geräten');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Die Wahl, nachdem Google den Zugang zurückgezogen hat, geht nicht verloren', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Beim Zurückkehren in die App antwortet Google mit 401: Das Token gilt nicht mehr
  drive.fail = 401;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  drive.fail = 0;
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => drive.cells().length === 2, 'Wahl angekommen (mit neuem Token)');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

test('Google Drive: Abgeglichen, bevor Google den Namen liefert: Knopf zeigt gleich die Anmeldung, dann den Namen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await slowName(context, 3000);
  await startSignIn(page);
  // Das Google-Fenster ist zu: angemeldet, auch ohne Namen, und nicht schon „auf allen Geräten“
  await page.waitForSelector('#cloud-btn.is-on', { timeout: 1000 });
  assert.notEqual(await buttonState(page), 'cloud');
  // Zurück in die App: Ein Abgleich lädt hoch, bevor der Name da ist
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await until(() => drive.cells().length === 2, 'hochgeladen');
  await toastWith(page, 'Angemeldet');
  assert.equal(await page.getAttribute('#cloud-btn', 'title'), 'Testperson: Auf allen Geräten');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Ein Abgleich auf Tipp während der Anmeldung scheitert: Die Anmeldung fragt danach selbst', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await slowName(context, 3000);
  await startSignIn(page);
  drive.fail = 500; // kein Netz zu Google Drive
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await page.waitForSelector('#cloud-state:has-text("Google nicht erreichbar")');
  drive.fail = 0;
  await page.click('#cloud-close');
  // Der Name kommt, die Anmeldung gleicht selbst ab und fragt
  await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(await page.evaluate(() => window.asks), 1);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => JSON.stringify(drive.cells()) === '["0","1"]', 'Wahl angekommen');
  assert.deepEqual(errors.filter((e) => !/500/.test(e)), []);
  await context.close();
});

test('Google Drive: „Erst abgleichen“ beim Abmelden, während die Anmeldung schon selbst abgleicht: nur eine Frage', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('phone');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'touch' });
  const slowRead = () => { drive.afterRead = slowRead; return sleep(4000); };
  drive.afterRead = slowRead;
  await startSignIn(page);
  await page.waitForSelector('#cloud-btn[title="Testperson: Gleiche ab"]', { timeout: 10_000 });
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.waitForSelector('#ask-dialog[open]');
  await page.click('#ask-actions button:text-is("Erst abgleichen")');
  await page.waitForSelector('#ask-title:text-is("Welche Handschrift soll bleiben?")', { timeout: 20_000 });
  drive.afterRead = null;
  // Beide Abgleiche (Anmeldung und „Erst abgleichen“) warten auf diese eine Antwort
  await sleep(5000);
  assert.equal(await page.evaluate(() => window.asks), 2, 'Abmelden, dann eine Frage nach der Handschrift');
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await page.waitForSelector('#ask-title:text-is("Von Google abmelden?")', { timeout: 15_000 });
  assert.deepEqual(drive.cells(), ['0', '1']);
  await page.click('#ask-actions button:text-is("Abbrechen")');
  await sleep(1500);
  assert.equal(await page.evaluate(() => window.asks), 3, 'keine zweite Frage nach der Handschrift');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Google zieht den Zugang zurück, während die Wahl auf einen Abgleich wartet: Hinweis, und „Abgleichen“ fragt neu', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Zurück in die App: Die erste Anfrage hängt 1,5 s und kommt dann mit 401 zurück
  let armed = true;
  await context.route('https://www.googleapis.com/drive/v3/files**', async (route) => {
    if (!armed || route.request().method() === 'OPTIONS') return route.fallback();
    armed = false;
    await sleep(1500);
    drive.fail = 401;
    await route.fallback();
    setTimeout(() => { drive.fail = 0; }, 400);
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(300);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  // Ohne Tipp darf kein Google-Fenster aufgehen: Die Wahl kommt nicht an, das wird gesagt
  await toastWith(page, 'Anmeldung abgelaufen, deine Wahl kam nicht an.');
  assert.deepEqual(drive.cells(), ['5', '6', '7']);
  await until(() => !drive.fail, 'Google antwortet wieder');
  await page.click('#toast button:has-text("Abgleichen")');
  await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(await page.evaluate(() => window.asks), 2);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => JSON.stringify(drive.cells()) === '["0","1"]', 'Wahl angekommen');
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

test('Google Drive: Wahl, während ein Abgleich das Zusammengelegte holt: In Drive fehlt zwischendurch nichts', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  const writes = [];
  await context.route((url) => url.pathname.startsWith('/upload/drive/v3/files/'), async (route) => {
    if (route.request().method() === 'PATCH') writes.push(Object.keys(JSON.parse(route.request().postData()).cells).sort().join(','));
    return route.fallback();
  });
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Ein anderes Gerät hat beide zusammengelegt; der Abgleich beim Zurückkehren holt das
  const mine = await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.profile.v1')).cells);
  const data = JSON.parse(drive.text());
  drive.put(JSON.stringify({ ...data, cells: { ...data.cells, ...mine } }));
  drive.afterRead = () => sleep(2000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(400);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(async () => (await storedCells(page)).length === 5 && (await buttonState(page)) === 'cloud', 'abgeglichen');
  await sleep(3000); // ein Nachlauf hätte jetzt geschrieben
  assert.deepEqual(writes.filter((w) => w !== '0,1,5,6,7'), [], `nichts Veraltetes nach Drive: ${writes}`);
  assert.deepEqual(drive.cells(), ['0', '1', '5', '6', '7']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Ein anderer Tab meldet mit einem anderen Konto an, während hier die Frage offen ist: Die Wahl gilt nicht für das neue Konto', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const ben = drive.google.account('ben', 'Ben');
  ben.put(otherHand(['8', '9'], 3));
  const bens = ben.text();
  const { page: a, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(a, `${site.url}app/`);
  const b = await site.newTab(context, errors);
  await openApp(b, `${site.url}app/`);
  await writeCells(a, 2);
  await signIn(a);
  await a.waitForSelector('#ask-dialog[open]');
  // Tab B: abmelden und mit Ben anmelden; Bens Name kommt spät (die Adresse fehlt noch)
  await signOut(b);
  await slowName(context, 6000);
  await b.evaluate(() => { window.__googleToken = 'ben'; });
  await startSignIn(b);
  await sleep(500);
  // Zurück in Tab A: die Frage galt Testpersons Drive
  await a.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await sleep(3000);
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');
  assert.deepEqual(drive.cells(), ['5', '6', '7'], 'Testpersons Drive unverändert (dort ist abgemeldet)');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: „Leer, wie in Google Drive“ gewählt, gleich danach ein Strich: Meldung sagt, dass er bleibt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(JSON.stringify({ app: 'handschrift', v: 1, cells: {}, custom: {} }));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  const slowRead = () => { drive.afterRead = slowRead; return sleep(3000); };
  drive.afterRead = slowRead;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(300);
  await page.click('#ask-actions button:has-text("Leer, wie in Google Drive")');
  await writeCells(page, 3);
  drive.afterRead = null;
  await toastWith(page, 'Gelöscht, wie in Google Drive. Was du danach geschrieben hast, bleibt.');
  await until(async () => JSON.stringify(await storedCells(page)) === '["2"]' && JSON.stringify(drive.cells()) === '["2"]', 'nur der neue Strich, hier und in Drive');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Das Google-Fenster der Wahl bleibt offen, dann „Abgleichen“: keine Meldung „abgebrochen“', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Das Token gilt nicht mehr (401 beim Zurückkehren): Die Wahl öffnet das Google-Fenster, das offen bleibt
  drive.fail = 401;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  drive.fail = 0;
  await page.evaluate(() => { window.__googleWaits = true; });
  await page.click('#ask-actions button:has-text("Die aus Google Drive")');
  await sleep(500);
  // Lieber neu abgleichen: Der erste Versuch gilt nicht mehr, und das ohne Meldung
  await page.evaluate(() => { window.__googleWaits = false; });
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(await page.isVisible('#toast:has-text("abgebrochen")'), false);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => JSON.stringify(drive.cells()) === '["0","1"]', 'Wahl angekommen');
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

for (const out of ['Abmelden', 'Abmelden und hier löschen']) {
  test(`Google Drive: Die Wahl wartet auf einen Abgleich, dann „${out}“ und ein anderes Konto meldet sich an: Dessen Drive bleibt`, { skip: site.skip }, async () => {
    const drive = fakeDrive();
    drive.put(otherHand(['5', '6', '7']));
    const ben = drive.google.account('ben', 'Ben');
    ben.put(otherHand(['8', '9'], 3));
    const bens = ben.text();
    const { page, errors, context } = await site.newPage('desktop');
    await drive.install(context);
    await openApp(page, `${site.url}app/`);
    await writeCells(page, 2);
    await signIn(page);
    await page.waitForSelector('#ask-dialog[open]');
    // Zurück in die App: Drive antwortet erst nach 3 s, die Wahl wartet auf diesen Abgleich
    drive.afterRead = () => sleep(3000);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await sleep(300);
    await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
    await sleep(300);
    // Sichtbar passiert nichts: abmelden, und Ben meldet sich an
    await signOut(page, out);
    await page.evaluate(() => { window.__googleToken = 'ben'; });
    await signIn(page);
    if (out === 'Abmelden') {
      // Hier und in Bens Drive liegen zwei verschiedene Handschriften: Ben wird gefragt
      await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
      assert.ok((await dialogButtons(page)).some((b) => b.includes('Die aus Google Drive')), 'Frage nach der Handschrift');
    } else {
      // Hier ist nichts mehr: Bens Handschrift kommt her
      await until(async () => JSON.stringify((await storedCells(page)).sort()) === '["8","9"]', 'Bens Handschrift geladen');
    }
    await sleep(1000);
    assert.equal(ben.text(), bens, 'Bens Drive unverändert');
    assert.deepEqual(drive.cells(), ['5', '6', '7'], 'die Wahl kam auch bei Testperson nicht mehr an (abgemeldet)');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('Google Drive: Im Google-Fenster ein anderes Konto gewählt: Nichts wird abgeglichen, die Meldung sagt, welches Konto', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const ben = drive.google.account('ben', 'Ben');
  ben.put(otherHand(['8', '9'], 3));
  const bens = ben.text();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  // Über Nacht abgelaufen; am Morgen wählt jemand im Google-Fenster das Konto von Ben
  await expireToken(page);
  await reloadApp(page);
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await page.waitForSelector('#toast:not([hidden]) button:has-text("Abgleichen")');
  await page.click('#toast button:has-text("Abgleichen")');
  await toastWith(page, 'Im Google-Fenster war ein anderes Konto gewählt. Nichts wurde abgeglichen. Tippe auf Abgleichen und wähle dort testperson@example.com.');
  await sleep(1000);
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2'], 'Bens Handschrift kam nicht her');
  assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.google.v1')).token), 'ben', 'Bens Token nicht gespeichert');
  // Noch einmal, diesmal mit dem richtigen Konto
  await page.evaluate(() => { delete window.__googleToken; });
  await page.click('#toast button:has-text("Abgleichen")');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.deepEqual(drive.cells(), ['0', '1', '2']);
  assert.equal(ben.text(), bens);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Die Wahl braucht ein neues Token, im Google-Fenster ist ein anderes Konto gewählt: Dessen Drive bleibt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const ben = drive.google.account('ben', 'Ben');
  ben.put(otherHand(['8', '9'], 3));
  const bens = ben.text();
  const { page, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  // Das Token gilt nicht mehr (401 beim Zurückkehren); die Wahl holt ein neues
  drive.fail = 401;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  drive.fail = 0;
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await toastWith(page, 'Im Google-Fenster war ein anderes Konto gewählt. Deine Wahl kam nicht an.');
  await sleep(1000);
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');
  assert.deepEqual(drive.cells(), ['5', '6', '7']);
  // Mit dem richtigen Konto fragt „Abgleichen“ noch einmal
  await page.evaluate(() => { delete window.__googleToken; });
  await page.click('#toast button:has-text("Abgleichen")');
  await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(await page.evaluate(() => window.asks), 2);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => JSON.stringify(drive.cells()) === '["0","1"]', 'Wahl angekommen');
  assert.equal(ben.text(), bens);
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

test('Google Drive: Die Wahl wartet auf das Google-Fenster, ein anderer Tab bringt ein Token: „Abgleichen“ fragt neu', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page: a, errors, context } = await site.newPage('desktop');
  await countAsks(context);
  await drive.install(context);
  await openApp(a, `${site.url}app/`);
  const b = await site.newTab(context, errors);
  await openApp(b, `${site.url}app/`);
  await writeCells(a, 2);
  await signIn(a);
  await a.waitForSelector('#ask-dialog[open]');
  drive.fail = 401;
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  drive.fail = 0;
  // Tab A: Die Wahl öffnet das Google-Fenster, das offen bleibt
  await a.evaluate(() => { window.__googleWaits = true; });
  await a.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await sleep(500);
  // Tab B gleicht ab (neues Token) und lässt die Frage dort offen
  await b.click('#cloud-btn');
  await b.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await b.click('#cloud-sync-now');
  await b.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  await b.keyboard.press('Escape');
  // Zurück in Tab A: „Abgleichen“ fragt, statt still auf das Google-Fenster zu warten
  await a.bringToFront();
  await a.click('#cloud-btn');
  await a.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await a.click('#cloud-sync-now');
  await a.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(await a.evaluate(() => window.asks), 2);
  await a.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await until(() => JSON.stringify(drive.cells()) === '["0","1"]', 'Wahl angekommen');
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

// Konto nach dem Google-Fenster: Token abgelaufen (über Nacht), Seite neu geöffnet
async function staleToken(page) {
  await expireToken(page);
  await reloadApp(page);
}
const savedGoogle = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.google.v1')));

test('Google Drive: Nach einem alten Fehler bleibt die Meldung „anderes Konto“ samt Knopf stehen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.google.account('ben', 'Ben');
  const { page, errors, context } = await site.newPage('ipad');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'pen' });
  await page.evaluate(() => { window.__googleExpiresIn = 72; }); // gilt noch 12 s
  await signIn(page);
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  // Kein Netz: Der Abgleich nach einem Strich scheitert, dann läuft das Token bei offener Seite ab
  drive.fail = 503;
  await writeCells(page, 3, { pointer: 'pen' });
  await until(async () => (await buttonState(page)) === 'error', 'Fehler beim Abgleich');
  drive.fail = 0;
  await page.waitForSelector('#toast:not([hidden]) button:has-text("Abgleichen")', { timeout: 20_000 });
  await until(() => page.evaluate(() => JSON.parse(localStorage.getItem('handschrift.google.v1')).expires - 60000 < Date.now()), 'Token abgelaufen');
  // Im Google-Fenster ein anderes Konto
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await page.click('#toast button:has-text("Abgleichen")');
  await toastWith(page, 'Im Google-Fenster war ein anderes Konto gewählt. Nichts wurde abgeglichen.');
  await sleep(800);
  assert.match(await page.textContent('#toast'), /anderes Konto/, 'kein alter Fehler darüber');
  assert.equal(await page.isVisible('#toast button:has-text("Abgleichen")'), true);
  assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
  await context.close();
});

test('Google Drive: Das Konto hat eine neue Adresse bekommen: Der Abgleich geht weiter', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await until(() => drive.cells().length === 2, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  // Die Schule benennt das Konto um (dieselbe Kennung bei Drive); über Nacht läuft das Token ab
  drive.email = 'testperson.neu@example.com';
  await staleToken(page);
  await writeCells(page, 3);
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await until(() => drive.cells().length === 3, 'abgeglichen');
  assert.equal(await page.isVisible('#toast:has-text("anderes Konto")'), false);
  assert.equal((await savedGoogle(page)).email, 'testperson.neu@example.com', 'neue Adresse übernommen');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Am Handy bleibt die Meldung „anderes Konto“ mit langer Schul-Adresse ganz im Bild', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.email = 'konstantin.schwarzenberger@gymnasiumamstadtpark.de';
  drive.google.account('ben', 'Ben');
  const { page, errors, context } = await site.newPage('phone');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'touch' });
  await signIn(page);
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  await staleToken(page);
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await page.waitForSelector('#toast:not([hidden]) button:has-text("Abgleichen")');
  await page.click('#toast button:has-text("Abgleichen")');
  await toastWith(page, 'Im Google-Fenster war ein anderes Konto gewählt.');
  const fit = await page.evaluate(() => {
    const t = document.getElementById('toast').getBoundingClientRect();
    const b = document.querySelector('#toast button').getBoundingClientRect();
    return { toast: t.right <= innerWidth && t.left >= 0, button: b.right <= innerWidth && b.bottom <= innerHeight && b.left >= 0, width: innerWidth };
  });
  assert.deepEqual(fit, { toast: true, button: true, width: fit.width });
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Während Google nach dem Fenster das Konto nennt, ist „Jetzt abgleichen“ gesperrt: ein Google-Fenster', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('ipad');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'pen' });
  await signIn(page);
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  await staleToken(page);
  await slowName(context, 2500);
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await sleep(600);
  assert.equal(await page.isDisabled('#cloud-sync-now'), true, 'Knopf gesperrt');
  assert.equal(await buttonState(page), 'pending');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.evaluate(() => window.__googleWindows), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Nennt Google nach dem Fenster kein Konto (Fehler), gilt das Token und es wird abgeglichen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await until(() => drive.cells().length === 2, 'hochgeladen');
  await staleToken(page);
  await context.route('https://www.googleapis.com/drive/v3/about**', (route) => route.fulfill({ status: 503, body: '{}' }));
  await writeCells(page, 3);
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await until(() => drive.cells().length === 3, 'abgeglichen');
  assert.deepEqual(errors.filter((e) => !/503/.test(e)), []);
  await context.close();
});

test('Google Drive: Kannte die App das Konto nicht (kein Name beim Anmelden), fragt ein Abgleich mit anderem Konto, statt zu ersetzen', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const ben = drive.google.account('ben', 'Ben');
  ben.put(otherHand(['8', '9'], 3));
  const bens = ben.text();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  const noName = (route) => route.fulfill({ status: 500, body: '{}' });
  await context.route('https://www.googleapis.com/drive/v3/about**', noName);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 3);
  await signIn(page);
  await until(() => drive.cells().length === 3, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal((await savedGoogle(page)).email ?? '', '', 'Adresse unbekannt');
  await context.unroute('https://www.googleapis.com/drive/v3/about**', noName);
  await staleToken(page);
  await page.evaluate(() => { window.__googleToken = 'ben'; });
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await page.click('#cloud-sync-now');
  await page.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  assert.equal(ben.text(), bens, 'Bens Drive unverändert');
  assert.deepEqual((await storedCells(page)).sort(), ['0', '1', '2'], 'hier unverändert');
  assert.deepEqual(errors.filter((e) => !/500/.test(e)), []);
  await context.close();
});

test('Google Drive: Eine Anmeldung von früher (ohne Kennung) bekommt beim Start eine', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('handschrift.google.v1'));
    delete s.login;
    delete s.uid;
    localStorage.setItem('handschrift.google.v1', JSON.stringify(s));
  });
  await reloadApp(page);
  await until(async () => Boolean((await savedGoogle(page)).login), 'Kennung gespeichert');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Das alte Google-Fenster der ersten Wahl kommt an, während die neue Frage offen ist: Es gilt die neue Wahl', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page: a, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(a, `${site.url}app/`);
  const b = await site.newTab(context, errors);
  await openApp(b, `${site.url}app/`);
  await writeCells(a, 2);
  await signIn(a);
  await a.waitForSelector('#ask-dialog[open]');
  drive.fail = 401;
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  drive.fail = 0;
  // Erste Wahl: Das Google-Fenster bleibt offen
  await a.evaluate(() => { window.__googleWaits = true; });
  await a.click('#ask-actions button:has-text("Die von diesem Gerät")');
  await sleep(500);
  // Tab B bringt ein Token, Tab A fragt neu
  await b.click('#cloud-btn');
  await b.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await b.click('#cloud-sync-now');
  await b.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  await b.keyboard.press('Escape');
  await a.bringToFront();
  await a.click('#cloud-btn');
  await a.waitForSelector('#cloud-sync-now:visible:not([disabled])');
  await a.click('#cloud-sync-now');
  await a.waitForSelector('#ask-dialog[open]', { timeout: 10_000 });
  // Jetzt kommt das alte Google-Fenster doch noch an: Die erste Wahl gilt nicht mehr
  await a.evaluate(() => window.__googleFinish());
  await sleep(1500);
  assert.deepEqual(drive.cells(), ['5', '6', '7'], 'die alte Wahl kam nicht an');
  assert.equal(await a.isVisible('#ask-dialog'), true, 'die neue Frage bleibt');
  await a.click('#ask-actions button:has-text("Die aus Google Drive")');
  await until(async () => JSON.stringify((await storedCells(a)).sort()) === '["5","6","7"]', 'die neue Wahl gilt');
  assert.deepEqual(drive.cells(), ['5', '6', '7']);
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

test('Google Drive: Steht das Fenster offen, während die Wahl ihr Token verliert, liegt die Meldung nicht dahinter', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  drive.put(otherHand(['5', '6', '7']));
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2);
  await signIn(page);
  await page.waitForSelector('#ask-dialog[open]');
  let armed = true;
  await context.route('https://www.googleapis.com/drive/v3/files**', async (route) => {
    if (!armed || route.request().method() === 'OPTIONS') return route.fallback();
    armed = false;
    await sleep(2000);
    drive.fail = 401;
    await route.fallback();
    setTimeout(() => { drive.fail = 0; }, 400);
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(300);
  await page.click('#ask-actions button:has-text("Die von diesem Gerät")');
  // Wer wartet, öffnet das Fenster „Geräte verbinden“
  await page.click('#cloud-btn');
  await page.waitForSelector('#cloud-dialog[open]');
  await toastWith(page, 'Anmeldung abgelaufen, deine Wahl kam nicht an.');
  assert.equal(await page.isVisible('#cloud-dialog'), false, 'Fenster zu');
  await page.click('#toast button:has-text("Abgleichen")', { trial: true });
  assert.deepEqual(errors.filter((e) => !/401/.test(e)), []);
  await context.close();
});

test('Google Drive: Token läuft bei offener Seite ab, Rückkehr nach einer Weile bietet den Abgleich an; „Erst abgleichen“ fragt danach wieder', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('ipad');
  await context.clock.install({ time: new Date('2026-12-16T09:00:00') });
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  await writeCells(page, 2, { pointer: 'pen' });
  await signIn(page);
  await until(() => drive.cells().length === 2, 'hochgeladen');
  await until(async () => (await buttonState(page)) === 'cloud', 'abgeglichen');
  assert.equal(await page.getAttribute('#cloud-btn', 'title'), 'Testperson: Auf allen Geräten');

  // Eine Stunde später, die Seite ist offen: nicht mehr „Auf allen Geräten“, und einmal der Hinweis
  await context.clock.fastForward('01:00:00');
  await toastWith(page, 'Zuletzt abgeglichen: heute, 09:00');
  assert.equal(await page.isVisible('#toast button:text-is("Abgleichen")'), true);
  assert.equal(await buttonState(page), 'stale');
  assert.equal(await page.getAttribute('#cloud-btn', 'title'), 'Testperson: Zuletzt abgeglichen: heute, 09:00');
  await context.clock.fastForward('00:10'); // Meldung ist weg

  // Kurz in eine andere App und zurück: kein neuer Hinweis. Am nächsten Morgen zurück: wie neu geöffnet
  const show = (state) => page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await show('hidden');
  await context.clock.fastForward('02:00');
  await show('visible');
  assert.equal(await page.isVisible('#toast'), false, 'nach zwei Minuten kein neuer Hinweis');
  await show('hidden');
  await context.clock.fastForward('20:00:00');
  const requests = drive.requests.length;
  await show('visible');
  await toastWith(page, 'Zuletzt abgeglichen: gestern, 09:00');
  assert.deepEqual(drive.requests.slice(requests), [], 'ohne Token keine Anfrage an Drive');

  // Weitergeschrieben, ohne abzugleichen: Das Fenster „Handschrift sichern“ verspricht nichts,
  // was nicht passiert, und bietet den Abgleich an
  await writeCells(page, 3, { pointer: 'pen' });
  await page.click('#backup-state');
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal((await dialogTexts(page))[0], 'Du bist mit Google angemeldet, gerade wird aber nicht abgeglichen. Neues kommt erst mit dem nächsten Abgleich in dein Google Drive.');
  assert.ok((await dialogButtons(page)).includes('Abgleichen'));
  await page.keyboard.press('Escape');

  // Abmelden: „Erst abgleichen“ gleicht ab und fragt dann wieder; abgemeldet ist noch niemand
  await page.click('#cloud-btn');
  await page.click('#cloud-disconnect');
  await page.waitForSelector('#ask-dialog[open]');
  assert.match(await page.textContent('#ask-text'), /noch nicht dort/);
  await page.click('#ask-actions button:text-is("Erst abgleichen")');
  await page.waitForSelector('#ask-dialog[open] #ask-text:has-text("Abgeglichen. Deine Handschrift bleibt in Google Drive.")');
  assert.equal(drive.cells().length, 3);
  assert.equal(await page.locator('#cloud-btn.is-on').count(), 1);
  assert.deepEqual(await dialogButtons(page), ['Abmelden', 'Abmelden und hier löschen', 'Abbrechen']);
  await page.click('#ask-actions button:text-is("Abmelden und hier löschen")');
  await toastWith(page, 'Abgemeldet. Deine Handschrift ist nicht mehr auf diesem Gerät.');
  assert.deepEqual(await storedCells(page), []);
  assert.equal(drive.cells().length, 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Google Drive: Erinnerung ans Sichern nur, wenn der Stand nicht in Drive ankommt', { skip: site.skip }, async () => {
  const drive = fakeDrive();
  const { page, errors, context } = await site.newPage('desktop');
  await drive.install(context);
  await openApp(page, `${site.url}app/`);
  // Alles bis aufs letzte Zeichen der Basis schon da, mit Google abgeglichen
  const cells = Object.fromEntries(Array.from({ length: FIRST_PASS.length - 1 }, (_, i) => [i, [[[0.2, 0.3], [0.5, 0.6], [0.7, 0.4]]]]));
  await page.evaluate((v) => localStorage.setItem('handschrift.profile.v1', v), JSON.stringify(packProfile({ cells, custom: {} })));
  await reloadApp(page);
  await signIn(page);
  await until(() => drive.cells().length === FIRST_PASS.length - 1, 'hochgeladen');
  const last = page.locator('#grid .cell:not(.filled) canvas').first();
  const noReminder = async () => {
    await new Promise((r) => setTimeout(r, 1500));
    return !(await page.isVisible('#ask-dialog'));
  };

  // Das letzte Zeichen mit gültigem Token: Es landet gleich in Drive, keine Erinnerung
  await page.waitForSelector('#view-schreiben:not([hidden])');
  await stroke(page, last);
  assert.ok(await noReminder(), 'keine Erinnerung, solange abgeglichen wird');
  await until(() => drive.cells().length === FIRST_PASS.length, 'fertige Basis in Drive');

  // Token abgelaufen und die Basis neu fertig geschrieben: Jetzt liegt sie nur hier, also Erinnerung
  await expireToken(page);
  await reloadApp(page);
  assert.ok(await noReminder(), 'beim Öffnen keine Erinnerung: der Stand liegt in Drive');
  await page.click('.step[data-view="schreiben"]');
  await page.waitForSelector('#view-schreiben:not([hidden])');
  // Die Basis ist fertig: Schreiben beginnt bei den Varianten, eine Seite davor endet die Basis
  assert.equal(await page.textContent('#page-group'), '2. Variante');
  await page.click('#prev');
  const num = Number(await page.locator('#grid .cell.filled .cell-num').first().textContent());
  await cell(page, num).locator('.cell-clear').click();
  await stroke(page, cell(page, num).locator('canvas'), { k: 5 });
  await page.waitForSelector('#ask-dialog[open]');
  assert.equal(await page.textContent('#ask-title'), 'Alle Zeichen da. Jetzt sichern?');
  assert.match((await dialogTexts(page))[0], /gerade wird aber nicht abgeglichen/);
  await page.click('#ask-actions button:text-is("Abgleichen")');
  await page.waitForSelector('#toast:not([hidden]):text-is("Abgeglichen")');
  const key = String(num - 1);
  assert.equal(JSON.parse(drive.text()).cells[key], (await savedCells(page))[key], 'neu geschriebenes Kästchen in Drive');
  assert.deepEqual(errors, []);
  await context.close();
});
