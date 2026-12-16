// Browser-Test: Gestaltungsregeln, die pruefen.mjs im Quelltext nicht sehen kann
// (.claude/skills/siebwrite-design/, Regeln G05, G15, G26, Q09).
// - Ohne JavaScript ist die Überschrift ganz lesbar, auch das Wort in Handschrift („deiner“, „your“),
//   und kein Text bleibt durchsichtig, weil ein Einblenden nie startet.
// - Nach 5 Sekunden bewegt sich nichts mehr von selbst: keine laufende Animation, kein
//   requestAnimationFrame, und was die Seite zeichnet (DOM, Inline-Stile, Pixel jedes Canvas) ist
//   1,5 s später noch genau gleich. Mit reduzierter Bewegung steht die Seite schon 1 s nach dem
//   Aufbau still.
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from './harness.mjs';

const site = await openSite();

const PAGES = ['', 'en/', 'app/', 'en/app/', 'goodnotes-text-in-handschrift/', 'en/goodnotes-text-to-handwriting/', 'handschrift-als-schriftart/', 'ki/', 'en/ai/', 'datenschutz/', 'impressum/', '404.html'];

// Sichtbar und deckend: gerendert, alle Vorfahren sichtbar, Deckkraft zusammen ≥ 0,99, Textfarbe deckend.
function readability() {
  const opacity = (el) => {
    let o = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility !== 'visible') return 0;
      o *= Number(cs.opacity);
    }
    return o;
  };
  const alpha = (el) => { const m = getComputedStyle(el).color.match(/rgba?\(([^)]*)\)/); const p = m ? m[1].split(/[ ,/]+/).filter(Boolean) : []; return p.length > 3 ? Number(p[3]) : 1; };
  const rendered = (el) => el.getClientRects().length > 0;
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; };
  const h1 = document.querySelector('h1');
  const word = h1?.querySelector('.plain-word');
  // Jeder sichtbare Text im Inhalt: nichts darf halb durchsichtig auf ein Einblenden warten
  const faint = [...document.querySelectorAll('main *, body > section *')]
    .filter((e) => rendered(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && (opacity(e) < 0.99 || alpha(e) < 0.99))
    .map((e) => `${e.tagName.toLowerCase()}.${e.className}: ${e.textContent.trim().slice(0, 40)}`);
  return {
    h1: h1 && { text: h1.innerText.replace(/\s+/g, ' ').trim(), shown: rendered(h1), opacity: opacity(h1), alpha: alpha(h1), box: box(h1) },
    word: word && { text: word.textContent, shown: rendered(word), opacity: opacity(word), alpha: alpha(word), box: box(word) },
    svgShown: !!h1?.querySelector('svg') && rendered(h1.querySelector('svg')),
    faint,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    width: innerWidth,
  };
}

for (const device of ['desktop', 'phone']) {
  test(`Ohne JavaScript: Überschrift ganz lesbar, kein Text wartet auf ein Einblenden (${device})`, { skip: site.skip }, async () => {
    const { page, errors, context } = await site.newPage(device, { javaScriptEnabled: false });
    for (const [path, h1, word] of [
      ['', 'Tippen, und es steht in deiner Handschrift da.', 'deiner'],
      ['en/', 'Type, and it appears in your handwriting.', 'your'],
    ]) {
      await page.goto(`${site.url}${path}`, { waitUntil: 'load' });
      const r = await page.evaluate(readability);
      assert.equal(r.h1.text, h1, `/${path}`);
      assert.ok(r.h1.shown && r.h1.opacity >= 0.99 && r.h1.alpha >= 0.99, `/${path}: H1 nicht deckend ${JSON.stringify(r.h1)}`);
      assert.ok(r.h1.box.left >= 0 && r.h1.box.right <= r.width + 1, `/${path}: H1 ragt aus dem Fenster ${JSON.stringify(r.h1.box)}`);
      // Das Wort in Handschrift steht als Text da, nicht weggeschnitten, das leere SVG ist aus
      assert.equal(r.word?.text, word, `/${path}`);
      assert.ok(r.word.shown && r.word.opacity >= 0.99 && r.word.alpha >= 0.99, `/${path}: „${word}“ nicht deckend ${JSON.stringify(r.word)}`);
      assert.ok(r.word.box.width > 20 && r.word.box.height > 20, `/${path}: „${word}“ weggeschnitten ${JSON.stringify(r.word.box)}`);
      assert.equal(r.svgShown, false, `/${path}: leeres SVG neben „${word}“`);
      assert.deepEqual(r.faint, [], `/${path}: Text halb durchsichtig`);
      assert.ok(r.overflow <= 0, `/${path}: Seite ${r.overflow} px zu breit`);
    }
    for (const path of PAGES.filter((p) => p !== '' && p !== 'en/')) {
      await page.goto(`${site.url}${path}`, { waitUntil: 'load' });
      const r = await page.evaluate(readability);
      assert.ok(r.h1?.text.length > 5, `/${path}: keine H1`);
      assert.ok(r.h1.shown && r.h1.opacity >= 0.99 && r.h1.alpha >= 0.99, `/${path}: H1 nicht deckend ${JSON.stringify(r.h1)}`);
      assert.deepEqual(r.faint, [], `/${path}: Text halb durchsichtig`);
      assert.ok(r.overflow <= 0, `/${path}: Seite ${r.overflow} px zu breit`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

// Zählt jeden Aufruf von requestAnimationFrame, bevor die Seite ihre Skripte startet, und merkt
// sich je Datei (sky.js, sheet.js …), wann ihr erster und ihr letzter Rückruf lief. Je Datei, weil
// jede Bewegung ihre eigenen 5 s hat: Der Himmel startet erst, wenn die Schriften da sind.
const countFrames = () => {
  const f = window.__frames = { n: 0, by: {} };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    f.n++;
    const from = new Error().stack.match(/\/(?:landing|src)\/[\w-]+\.js/)?.[0] ?? 'Seite';
    return raf((t) => {
      const span = f.by[from] ??= { first: performance.now(), last: 0 };
      span.last = performance.now();
      cb(t);
    });
  };
};

// Was die Seite zeichnet, als Prüfsumme: DOM samt Inline-Stilen und SVG, dazu die Pixel jedes Canvas.
// Keine Bildschirmfotos: Unter Last rastert Chromium das schräg liegende Blatt mal so, mal so, und
// ein paar Kantenpixel unterscheiden sich, obwohl sich nichts bewegt.
const picture = (page) => page.evaluate(async () => {
  const parts = [document.body.innerHTML, ...[...document.querySelectorAll('canvas')].map((c) => `${c.width}×${c.height} ${c.toDataURL()}`)];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\n')));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
});

// Öffnet eine Seite, wartet, bis sie aufgebaut ist (kein Netz mehr, Schriften da), dann noch
// `after` ms, und schaut 1,5 s zu. Der Aufbau dauert unter Last länger (alle Testdateien laufen
// gleichzeitig); die Bewegung beginnt erst danach, also zählen die 5 s ab dort.
async function watch(device, path, { reducedMotion, after }) {
  const { page, errors, context } = await site.newPage(device, { reducedMotion });
  await context.addInitScript(countFrames);
  await page.goto(`${site.url}${path}`, { waitUntil: 'networkidle' });
  const built = await page.evaluate(async () => { await document.fonts.ready; return performance.now(); });
  await page.waitForFunction((ms) => performance.now() >= ms, built + after, { polling: 100, timeout: after + 10_000 });
  const anims = await page.evaluate(() => document.getAnimations()
    .filter((a) => a.playState === 'running')
    .map((a) => `${a.animationName ?? a.transitionProperty} an ${a.effect?.target?.id || a.effect?.target?.className || a.effect?.target?.tagName}`));
  const frames = await page.evaluate(() => structuredClone(window.__frames));
  const before = await picture(page);
  await page.waitForTimeout(1500);
  const later = await picture(page);
  const framesLater = await page.evaluate(() => window.__frames.n);
  await context.close();
  // Längste Bewegung einer Datei, vom ersten bis zum letzten Bild
  const [file, span] = Object.entries(frames.by).map(([k, v]) => [k, Math.round(v.last - v.first)]).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return { path, anims, span, file, newFrames: framesLater - frames.n, same: before === later, errors };
}

for (const device of ['desktop', 'phone']) {
  test(`Nach 5 s bewegt sich nichts mehr, mit reduzierter Bewegung schon vorher nicht (${device})`, { skip: site.skip, timeout: 60_000 }, async () => {
    const paths = ['', 'en/', 'app/', 'goodnotes-text-in-handschrift/', 'ki/', '404.html'];
    // Alle Seiten gleichzeitig: Die Grenzen hängen an der Uhr, nicht an der Zahl der Bilder.
    // Ohne Einstellung 5,5 s nach dem Aufbau zuschauen und nachrechnen, dass jede Bewegung
    // höchstens 5 s dauerte (plus 400 ms für das letzte Bild unter Last). Mit reduzierter Bewegung
    // schon 1 s nach dem Aufbau, und was dabei ein paar Bilder braucht, ist in 1 s fertig.
    const results = await Promise.all([
      ...paths.map((p) => watch(device, p, { reducedMotion: 'no-preference', after: 5500 })),
      ...paths.map((p) => watch(device, p, { reducedMotion: 'reduce', after: 1000 })),
    ]);
    for (const [i, r] of results.entries()) {
      const label = `/${r.path} (${i < paths.length ? 'ohne Einstellung' : 'reduzierte Bewegung'})`;
      assert.deepEqual(r.anims, [], `${label}: Animation läuft`);
      assert.equal(r.newFrames, 0, `${label}: requestAnimationFrame läuft weiter`);
      assert.ok(r.same, `${label}: das Bild ändert sich noch`);
      assert.ok(r.span <= (i < paths.length ? 5400 : 1000), `${label}: Bewegung in ${r.file} dauerte ${r.span} ms`);
      assert.deepEqual(r.errors, [], label);
    }
  });
}
