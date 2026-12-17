// Gemeinsames für die Browser-Tests (tests/e2e/*.test.mjs): Playwright laden oder sauber
// überspringen, die Seite über tools/serve.mjs auf einem freien Port, Geräte, Schreiben mit
// Maus, Stift und Finger, Downloads und kopierte Links abfangen.
//
// Playwright ist keine Abhängigkeit des Projekts. Fehlt es, überspringt `node --test` diese Tests.
// SIEBWRITE_E2E=0 schaltet sie ab, SIEBWRITE_E2E=1 verlangt sie (CI: fehlt Playwright, schlägt
// der Lauf fehl, statt still zu überspringen).
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { after } from 'node:test';
import { startServer } from '../../tools/serve.mjs';

const require = createRequire(import.meta.url);
const INSTALL = 'npm install --no-save playwright && npx playwright install chromium';

// Die drei Größen, auf denen die App laufen muss: Rechner, iPad hochkant, Handy.
export const DEVICES = {
  desktop: { viewport: { width: 1280, height: 800 } },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};

function playwright() {
  try {
    return require('playwright');
  } catch {
    try { return require('playwright-core'); } catch { return null; }
  }
}

/**
 * Browser und Server für eine Testdatei. Ohne Playwright oder Chromium: {skip: Grund}, die Tests
 * geben das als `{ skip }` weiter. Aufräumen übernimmt ein after-Hook.
 */
export async function openSite() {
  const want = process.env.SIEBWRITE_E2E;
  if (want === '0') return { skip: 'SIEBWRITE_E2E=0' };
  // Playwright beendet unter Node 18 den ganzen Prozess, statt einen Fehler zu werfen
  if (Number(process.versions.node.split('.')[0]) < 20) {
    if (want === '1') throw new Error('Playwright braucht Node 20 oder neuer');
    return { skip: 'Playwright braucht Node 20 oder neuer' };
  }
  const pw = playwright();
  if (!pw) {
    if (want === '1') throw new Error(`Playwright fehlt: ${INSTALL}`);
    return { skip: `Playwright fehlt (${INSTALL})` };
  }
  let browser;
  try {
    // Schrift überall gleich breit: Chromium ohne Fenster rechnet von sich aus mit vollem Hinting
    // und rundet jede Zeichenbreite auf (so auf GitHub). Manche Umgebungen starten es mit
    // --font-render-hinting=none; dort lief Text 4 bis 9 % schmaler, und Zeilen, die nur knapp
    // passten, blieben lokal grün und brachen in CI um. Der letzte Schalter gilt.
    browser = await pw.chromium.launch({ args: ['--font-render-hinting=full'] });
  } catch (e) {
    if (want === '1') throw e;
    return { skip: `Chromium startet nicht (npx playwright install chromium): ${String(e.message).split('\n')[0]}` };
  }
  const server = await startServer(0, { host: '127.0.0.1' });
  after(async () => {
    await browser.close();
    await server.close();
  });
  const origin = server.url.slice(0, -1);

  /**
   * Neuer, leerer Browser (eigener Speicher) mit einer Seite.
   * Alles außer dem eigenen Server ist gesperrt: Die Tests brauchen kein Netz. Eine Anfrage nach
   * draußen (etwa Schriften von Google Fonts) landet in `errors` und lässt den Test scheitern.
   * Fremde Dienste (Google) bilden Tests mit context.route() nach; diese Regeln kommen später
   * dazu und gehen deshalb vor. In `errors` landen auch Ausnahmen und Fehler in der Konsole.
   */
  async function newPage(device = 'desktop', options = {}) {
    const context = await browser.newContext({ ...DEVICES[device], locale: 'de-DE', ...options });
    const errors = [];
    await context.route((url) => !url.href.startsWith(origin), (route) => {
      errors.push(`Anfrage nach draußen: ${route.request().url()}`);
      return route.abort('blockedbyclient');
    });
    // Zwischenablage: was „Mitnehmen“ kopiert, landet in window.__copied
    await context.addInitScript(() => {
      window.__copied = [];
      if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { window.__copied.push(String(text)); };
    });
    const page = await newTab(context, errors);
    return { context, page, errors };
  }

  /**
   * Noch ein Tab im selben Browser (gemeinsamer Speicher), etwa für zwei offene Tabs der App.
   * Fehler landen in `errors` wie beim ersten Tab.
   */
  async function newTab(context, errors) {
    const page = await context.newPage();
    // Ausnahmen, Konsolenfehler und eigene Dateien, die nicht laden (etwa ein Modul mit falschem Pfad).
    // „Failed to load resource“ meldet der Browser zu jeder Antwort mit Fehler, auch zu den
    // gewollten der Google-Attrappe; eigene Dateien und Anfragen nach draußen zählen schon oben.
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`Konsole: ${m.text()}`);
    });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(origin)) errors.push(`${r.status()} ${r.url()}`); });
    // ERR_ABORTED: Seite wechselt, bevor alles geladen ist (Weiterleitung der Startseite); kein Fehler
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText ?? '';
      if (r.url().startsWith(origin) && !why.includes('ERR_ABORTED')) errors.push(`${why} ${r.url()}`);
    });
    pageErrors.set(page, errors);
    return page;
  }

  return { browser, url: server.url, origin, newPage, newTab };
}

const pageErrors = new WeakMap();

// Markiert das Dokument, das gerade offen ist. Steht die Marke nach einem Seitenwechsel noch da,
// hat der Browser nichts neu geladen: Bei gleicher Adresse bis auf das # wechselt nur der Hash.
const markDocument = (page) => page.evaluate(() => { window.__oldDocument = true; });
const sameDocument = (page) => page.evaluate(() => window.__oldDocument === true);

/**
 * Seite öffnen und warten, bis app.js durchgelaufen ist. Lädt ein Modul nicht, gleich scheitern.
 * Unterscheidet sich `url` von der offenen Seite nur hinter dem #, lädt der Browser nichts neu;
 * dann scheitert openApp, statt still die alte Seite zu prüfen. Zum Neuladen: reloadApp().
 */
export async function openApp(page, url) {
  await markDocument(page);
  await page.goto(url);
  if (await sameDocument(page)) throw new Error(`openApp(${url}) lädt nicht neu, nur das # wechselt: reloadApp() nehmen`);
  await appReady(page);
}

/**
 * Die offene Seite wirklich neu laden (wie der Knopf im Browser) und warten, bis app.js
 * durchgelaufen ist. Prüft, ob Gespeichertes (localStorage, IndexedDB) einen Neustart übersteht.
 */
export async function reloadApp(page) {
  await markDocument(page);
  await page.reload();
  if (await sameDocument(page)) throw new Error('Seite nicht neu geladen');
  await appReady(page);
}

async function appReady(page) {
  const ready = page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 15000 });
  ready.catch(() => {}); // scheitert der Test vorher, ist das Warten egal
  const errors = pageErrors.get(page) ?? [];
  for (;;) {
    if (await Promise.race([ready.then(() => true), new Promise((r) => setTimeout(r, 200, false))])) return;
    if (errors.length) throw new Error(`App startet nicht: ${errors.join('; ')}`);
  }
}

// Ein Strich als Punktfolge in Anteilen des Kästchens: ein kleiner Bogen zwischen Mittellinie
// und Grundlinie (Hilfslinien bei 46 % und 70 % der Höhe, charset.js), je Kästchen etwas anders.
function strokePoints(box, k = 0) {
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const x = 0.2 + 0.5 * t + 0.02 * (k % 5);
    const y = 0.48 + 0.2 * Math.sin(Math.PI * t) * (k % 2 ? 1 : -0.6) + 0.1;
    pts.push([box.x + x * box.width, box.y + y * box.height]);
  }
  return pts;
}

// Ein Chrome-Protokoll-Zugang je Seite: Eingaben gehen darüber wie von echter Hardware.
const sessions = new WeakMap();
async function cdpOf(page) {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  return sessions.get(page);
}

/**
 * Ein Strich in ein Element (Schreibkästchen), als echte Eingabe über das Chrome-Protokoll:
 * pointer 'mouse' (Maus), 'pen' (Apple Pencil) oder 'touch' (Finger, braucht hasTouch).
 * Die Ereignisse eines Strichs gehen ohne Warten nacheinander raus; der Browser fasst
 * Bewegungen pro Bild zusammen (getCoalescedEvents), so geht ein Strich in etwa 20 ms.
 */
export async function stroke(page, locator, { pointer = 'mouse', k = 0 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  await strokeAt(page, await locator.boundingBox(), { pointer, k });
}

/** Wie stroke(), aber in ein Rechteck im Fenster ({x, y, width, height}, CSS-Pixel). */
export async function strokeAt(page, box, { pointer = 'mouse', k = 0 } = {}) {
  const pts = strokePoints(box, k);
  const cdp = await cdpOf(page);
  if (pointer === 'touch') {
    const touch = (type, [x, y]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await Promise.all([touch('touchStart', pts[0]), ...pts.slice(1).map((p) => touch('touchMove', p)), touch('touchEnd', pts.at(-1))]);
    return;
  }
  const extra = pointer === 'pen' ? { pointerType: 'pen', force: 0.5 } : {};
  const mouse = (type, [x, y], buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, ...extra });
  await Promise.all([mouse('mousePressed', pts[0], 1), ...pts.slice(1).map((p) => mouse('mouseMoved', p, 1)), mouse('mouseReleased', pts.at(-1), 0)]);
}

/**
 * Schreibt die ersten `count` Kästchen, Seite für Seite (pointer wie bei stroke()).
 * Liefert, wie viele Seiten es waren. Die Kästchen werden nach jedem Strich neu gelesen: Geht
 * die Anleitung weg, passen mehr Kästchen auf die Seite.
 *
 * shape: andere Form der Striche. Gleiche Striche können auf zwei Geräten gleich gespeichert
 * werden (die App rundet und zieht auf die Grundlinie); soll ein Gerät eine *andere*
 * Handschrift haben als ein anderes (Rückfrage beim Ersetzen), shape: 1 nehmen.
 */
export async function writeCells(page, count, { pointer = 'mouse', shape = 0 } = {}) {
  let pages = 1;
  const tries = new Map();
  const moves = new Map();
  for (;;) {
    // Nummer, Zustand und Lage jedes Kästchens. Frei heißt: ganz im Fenster, und nichts liegt
    // darüber. Eine Meldung am unteren Rand fängt Striche ab wie jeden Tipp; wer schreibt, holt
    // das Kästchen erst darunter hervor.
    const cells = await page.$$eval('#grid .cell', (els) => els.map((el) => {
      const canvas = el.querySelector('canvas');
      const r = canvas.getBoundingClientRect();
      const free = r.top >= 0 && r.bottom <= innerHeight
        && [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]].every(([fx, fy]) => document.elementFromPoint(r.x + fx * r.width, r.y + fy * r.height) === canvas);
      return { num: Number(el.querySelector('.cell-num').textContent), filled: el.classList.contains('filled'), free, box: { x: r.x, y: r.y, width: r.width, height: r.height } };
    }));
    const todo = cells.findIndex((c) => c.num <= count && !c.filled);
    if (todo >= 0) {
      const { num, free, box } = cells[todo];
      if (!free) {
        // Unter dem Rand oder verdeckt: in die Mitte scrollen; liegt es dort auch unter der
        // Meldung (Seitenende), warten, bis sie weg ist
        moves.set(num, (moves.get(num) ?? 0) + 1);
        if (moves.get(num) > 3) throw new Error(`Kästchen ${num} bleibt verdeckt`);
        if (moves.get(num) === 1) await page.locator('#grid .cell canvas').nth(todo).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        else await page.waitForSelector('#toast', { state: 'hidden', timeout: 15_000 });
        continue;
      }
      tries.set(num, (tries.get(num) ?? 0) + 1);
      if (tries.get(num) > 3) throw new Error(`Kästchen ${num} nimmt keinen Strich an`);
      await strokeAt(page, box, { pointer, k: num + shape });
      continue;
    }
    if (cells.at(-1).num >= count) return pages;
    if (await page.locator('#next').isDisabled()) throw new Error(`nur ${cells.at(-1).num} von ${count} Kästchen gefunden`);
    await page.click('#next');
    pages++;
  }
}

/**
 * Text eines Elements, sobald er `expected` ist (Text oder RegExp), spätestens nach 5 s.
 * Ein Tipp oder Strich ist beim Browser angekommen, aber vielleicht noch nicht verarbeitet.
 */
export async function textOf(page, selector, expected) {
  const pattern = expected instanceof RegExp ? [expected.source, expected.flags] : null;
  await page.waitForFunction(([sel, plain, re]) => {
    const text = document.querySelector(sel)?.textContent ?? '';
    return re ? new RegExp(...re).test(text) : text === plain;
  }, [selector, pattern ? null : expected, pattern], { timeout: 5000 }).catch(() => {}); // sonst meldet assert den echten Text
  return page.textContent(selector);
}

// Bildschirmtastatur nachbilden: Safari verkleinert nur window.visualViewport. Chromium hat
// keine Bildschirmtastatur; die Attrappe ersetzt das Objekt, bevor app.js es liest.
export async function fakeViewport(context) {
  // Breite und Höhe ohne Tastatur erst beim Lesen: Beim Start des Skripts kennt das Handy seine
  // Breite noch nicht (innerWidth ist dann 980)
  await context.addInitScript(() => {
    const vv = new EventTarget();
    let height = null;
    let offsetTop = 0;
    Object.defineProperties(vv, {
      offsetLeft: { value: 0 }, pageTop: { value: 0 }, scale: { value: 1 },
      offsetTop: { get: () => offsetTop },
      width: { get: () => innerWidth },
      height: { get: () => height ?? innerHeight },
    });
    window.visualViewport = vv;
    window.__keyboard = (h, top = 0) => {
      height = h;
      offsetTop = top;
      vv.dispatchEvent(new Event('resize'));
    };
  });
}

/** Zwei Bilder abwarten: Eingaben davor sind verarbeitet. */
export const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** Klick, der einen Download auslöst: Name und Inhalt der Datei. */
export async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile(await file.path())) };
}

/** Zuletzt kopierter Text (Mitnehmen-Link). */
export async function lastCopied(page) {
  await page.waitForFunction(() => window.__copied.length > 0);
  return page.evaluate(() => window.__copied.at(-1));
}

/** Gespeichertes Profil im localStorage der Seite: Kästchen-Schlüssel. */
export async function storedCells(page) {
  return page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('handschrift.profile.v1') ?? '{"cells":{}}').cells));
}

export const latin1 = (bytes) => new TextDecoder('latin1').decode(bytes);

/** PDF als Text ohne die Uhrzeit in /CreationDate (R41): Zwei Dateien, die in verschiedenen
 *  Sekunden entstehen, sind sonst nie gleich. Fehlt das Datum, bleibt der Text, wie er ist. */
export const undated = (bytes) => latin1(bytes).replace(/\/CreationDate \(D:\d{14}[^)]*\)/, '/CreationDate ()');
