// Browser-Test: Gestaltungsregeln, die pruefen.mjs im Quelltext nicht sehen kann
// (.claude/skills/siebwrite-design/, Regeln G05, G15, G26, Q09).
// - Ohne JavaScript ist die Überschrift ganz lesbar, auch das Wort in Handschrift („deiner“, „your“),
//   und kein Text bleibt durchsichtig, weil ein Einblenden nie startet.
// - Jede Bewegung, die von selbst startet, endet nach spätestens 5 Sekunden (WCAG 2.2.2), auf allen
//   Seiten. Erst ohne Zutun: Alles, was sich nach dem Laden bewegt (Himmel, Beispiel im Blatt,
//   Einblenden), zusammen höchstens 5 s am Stück. Dann auch, was erst beim Scrollen anläuft: Jeder
//   Lauf von requestAnimationFrame je Datei und jede CSS-Animation dauert höchstens 5 s, keine ist
//   länger oder endlos geplant. Danach läuft nichts mehr, und was die Seite zeichnet (DOM,
//   Inline-Stile, Pixel jedes Canvas) ist 1,5 s später noch genau gleich. Mit reduzierter Bewegung
//   steht die Seite schon 1 s nach dem Scrollen still. Darum braucht es keinen Schalter „Bewegung
//   aus“ (siehe ds/README.md, Entscheidungen).
// Läuft nur mit Playwright (siehe harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSite } from './harness.mjs';

const site = await openSite();

const PAGES = ['', 'en/', 'app/', 'en/app/', 'goodnotes-text-in-handschrift/', 'en/goodnotes-text-to-handwriting/', 'handschrift-als-schriftart/', 'arbeitsblatt-ausfuellen-handschrift/', 'en/fill-in-worksheet-handwriting/', 'text-in-handschrift-umwandeln/', 'en/text-to-handwriting/', 'lernzettel-karteikarten-handschrift/', 'en/study-notes-flashcards-handwriting/', 'handschrift-ohne-schreiben/', 'en/handwriting-when-writing-is-hard/', 'ki/', 'en/ai/', 'datenschutz/', 'impressum/', '404.html'];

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
// sich je Datei (sky.js, sheet.js …) jeden Lauf: vom ersten bis zum letzten Rückruf, ohne Pause
// über 1 s. Nach dem Scrollen je Datei, weil jede Antwort darauf ihre eigenen 5 s hat (das
// Radier-Beispiel startet, wenn es ins Bild scrollt). Dazu alle 200 ms jede Animation und jeder
// Übergang (CSS und Web Animations): wann er laut Zeitleiste begann und endet (Infinity bei
// Endlos-Animationen). Nach der Zeitleiste, nicht danach, wann er zuletzt lief: Unter Last kommt
// manchmal über eine Sekunde kein neues Bild, und ein Übergang von 0,01 ms gälte so lange als
// laufend, obwohl sich nichts bewegt.
const countFrames = () => {
  const f = window.__frames = { n: 0, by: {}, anims: {}, all: [], last: performance.now() };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    f.n++;
    const from = new Error().stack.match(/\/(?:landing|src)\/[\w-]+\.js/)?.[0] ?? 'Seite';
    return raf((t) => {
      const now = performance.now();
      f.all.push(now);
      f.last = now;
      const runs = f.by[from] ??= [];
      const last = runs.at(-1);
      if (last && now - last.last < 1000) last.last = now;
      else runs.push({ first: now, last: now });
      cb(t);
    });
  };
  const names = new WeakMap();
  setInterval(() => {
    for (const a of document.getAnimations()) {
      if (a.playState !== 'running' || a.startTime === null) continue;
      let key = names.get(a);
      if (!key) {
        const el = a.effect?.target;
        key = `${a.animationName ?? a.transitionProperty ?? 'animate()'} an ${el?.id || (typeof el?.className === 'string' && el.className) || el?.tagName}${a.effect?.pseudoElement ?? ''} #${Object.keys(f.anims).length}`;
        names.set(a, key);
      }
      const planned = a.effect?.getComputedTiming().endTime ?? 0;
      const end = Number(a.startTime) + planned / (Math.abs(a.playbackRate) || 1);
      const seen = f.anims[key] ??= { from: Number(a.startTime), to: end, planned };
      seen.from = Math.min(seen.from, Number(a.startTime));
      seen.to = Math.max(seen.to, end); // neu gestartet: läuft weiter
    }
  }, 200);
};

// Längste Bewegung am Stück, gleich aus welcher Datei: Bilder von requestAnimationFrame und
// Animationen nach ihrer Zeitleiste, mit Pausen unter 300 ms zusammengezählt.
const together = () => {
  const f = window.__frames;
  const spans = [...f.all.map((t) => [t, t]), ...Object.values(f.anims).map((a) => [a.from, a.to])].sort((a, b) => a[0] - b[0]);
  let best = 0;
  let run = null;
  for (const [start, end] of spans) {
    if (run && start - run[1] < 300) run[1] = Math.max(run[1], end);
    else run = [start, end];
    best = Math.max(best, run[1] - run[0]);
  }
  return Math.round(best);
};

// Was die Seite zeichnet, als Prüfsumme: DOM samt Inline-Stilen und SVG, dazu die Pixel jedes Canvas.
// Keine Bildschirmfotos: Unter Last rastert Chromium das schräg liegende Blatt mal so, mal so, und
// ein paar Kantenpixel unterscheiden sich, obwohl sich nichts bewegt.
const picture = (page) => page.evaluate(async () => {
  const parts = [document.body.innerHTML, ...[...document.querySelectorAll('canvas')].map((c) => `${c.width}×${c.height} ${c.toDataURL()}`)];
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\n')));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
});

// Scrollt in Schritten von 60 % der Fensterhöhe bis ans Ende, alle 300 ms einen: So startet alles,
// was erst beim Hinsehen anläuft (Beispiel im Blatt, Radierer, Kopf mit Fläche).
const scrollThrough = (page) => page.evaluate(async () => {
  const root = document.documentElement;
  for (let y = 0; y + innerHeight < root.scrollHeight - 2;) {
    y = Math.min(y + Math.round(innerHeight * 0.6), root.scrollHeight - innerHeight);
    scrollTo({ top: y, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 300));
  }
  return performance.now();
});

// Öffnet eine Seite, wartet, bis sie aufgebaut ist (kein Netz mehr, Schriften da) und ohne Zutun
// wieder steht (1 s kein Bild, keine Animation; höchstens 15 s), misst, wie lange sich bis dahin
// etwas am Stück bewegt hat, scrollt sie dann einmal ganz durch, wartet noch `after` ms und schaut
// 1,5 s zu. Der Aufbau dauert unter Last länger (viele Seiten laufen gleichzeitig); die Bewegung
// beginnt erst danach, also zählen die 5 s ab dort.
async function watch(device, path, { reducedMotion, after, fontsLate = 0 }) {
  const { page, errors, context } = await site.newPage(device, { reducedMotion });
  await context.addInitScript(countFrames);
  // Langsames Netz für die Schriften: Der Himmel wartet auf sie, das Blatt nicht
  if (fontsLate) await context.route(/\/fonts\//, async (route) => { await new Promise((r) => setTimeout(r, fontsLate)); return route.fallback(); });
  await page.goto(`${site.url}${path}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const quiet = await page.waitForFunction(() => performance.now() - window.__frames.last >= 1000 && !document.getAnimations().some((a) => a.playState === 'running'), null, { polling: 100, timeout: 15_000 })
    .then(() => true, () => false);
  const alone = await page.evaluate(together);
  const scrolled = await scrollThrough(page);
  await page.waitForFunction((ms) => performance.now() >= ms, scrolled + after, { polling: 100, timeout: after + 10_000 });
  const anims = await page.evaluate(() => document.getAnimations()
    .filter((a) => a.playState === 'running')
    .map((a) => `${a.animationName ?? a.transitionProperty} an ${a.effect?.target?.id || a.effect?.target?.className || a.effect?.target?.tagName}`));
  const frames = await page.evaluate(() => structuredClone(window.__frames));
  const before = await picture(page);
  await page.waitForTimeout(1500);
  const later = await picture(page);
  const framesLater = await page.evaluate(() => window.__frames.n);
  await context.close();
  // Längster Lauf einer Datei, vom ersten bis zum letzten Bild
  const runs = Object.entries(frames.by).flatMap(([file, list]) => list.map((r) => [file, Math.round(r.last - r.first)]));
  const [file, span] = runs.sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  // Animationen und Übergänge: geplant (Zeitplan) und wirklich gelaufen
  const planned = Object.entries(frames.anims).filter(([, a]) => !(a.planned <= 5000)).map(([k, a]) => `${k}: ${a.planned} ms geplant`);
  const ran = Object.entries(frames.anims).map(([k, a]) => [k, Math.round(a.to - a.from)]).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return { path, quiet, alone, anims, span, file, planned, ran, files: Object.keys(frames.by), newFrames: framesLater - frames.n, same: before === later, errors };
}

// Höchstens n Seiten gleichzeitig: Die Grenzen hängen an der Uhr, nicht an der Zahl der Bilder,
// aber zu viele Browser auf einmal verzögern jedes Bild so, dass der Aufbau nicht mehr fertig wird.
async function pool(tasks, n) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); }
  }));
  return out;
}

// Alle Seiten: Startseite, App, Ratgeber, /ki/, Rechtliches, je deutsch und englisch, und die 404.
const STILL_PAGES = ['', 'en/', 'app/', 'en/app/', 'goodnotes-text-in-handschrift/', 'en/goodnotes-text-to-handwriting/', 'handschrift-als-schriftart/', 'en/handwriting-font/', 'arbeitsblatt-ausfuellen-handschrift/', 'en/fill-in-worksheet-handwriting/', 'text-in-handschrift-umwandeln/', 'en/text-to-handwriting/', 'lernzettel-karteikarten-handschrift/', 'en/study-notes-flashcards-handwriting/', 'handschrift-ohne-schreiben/', 'en/handwriting-when-writing-is-hard/', 'ki/', 'en/ai/', 'datenschutz/', 'en/privacy/', 'impressum/', 'en/legal/', '404.html'];

for (const device of ['desktop', 'phone']) {
  test(`Nach 5 s bewegt sich nichts mehr, auch nach dem Scrollen, mit reduzierter Bewegung schon vorher nicht (${device})`, { skip: site.skip, timeout: 180_000 }, async () => {
    // Ohne Einstellung: Was nach dem Laden von selbst startet, steht zusammen nach höchstens 5 s
    // (Himmel und Beispiel im Blatt teilen sich 4,5 s, landing/motion.js; der Rest ist Platz für
    // Bilder, die unter Last später kommen). Dann 5,5 s nach dem Scrollen zuschauen und
    // nachrechnen, dass jede Bewegung höchstens 5 s dauerte, gemessen vom ersten bis zum letzten
    // Bild, und keine Animation länger geplant war. Mit reduzierter Bewegung schon 1 s nach dem
    // Scrollen, und was dabei ein paar Bilder braucht, ist in 1 s fertig.
    const results = await pool([
      ...STILL_PAGES.map((p) => () => watch(device, p, { reducedMotion: 'no-preference', after: 5500 })),
      ...STILL_PAGES.map((p) => () => watch(device, p, { reducedMotion: 'reduce', after: 1000 })),
    ], 10);
    for (const [i, r] of results.entries()) {
      const calm = i >= STILL_PAGES.length;
      const label = `/${r.path} (${calm ? 'reduzierte Bewegung' : 'ohne Einstellung'})`;
      assert.ok(r.quiet, `${label}: steht 15 s nach dem Laden noch nicht still`);
      if (!calm) assert.ok(r.alone <= 5000, `${label}: bewegt sich nach dem Laden ${r.alone} ms am Stück`);
      assert.deepEqual(r.anims, [], `${label}: Animation läuft`);
      assert.equal(r.newFrames, 0, `${label}: requestAnimationFrame läuft weiter`);
      assert.ok(r.same, `${label}: das Bild ändert sich noch`);
      assert.ok(r.span <= (calm ? 1000 : 5000), `${label}: Bewegung in ${r.file} dauerte ${r.span} ms`);
      assert.deepEqual(r.planned, [], `${label}: Animation länger als 5 s geplant`);
      assert.ok(r.ran[1] <= (calm ? 1000 : 5000), `${label}: ${r.ran[0]} lief ${r.ran[1]} ms`);
      assert.deepEqual(r.errors, [], label);
    }
    // Der Test misst auch etwas: Auf der Startseite funkelt der Himmel, das Blatt schreibt sein
    // Beispiel und der Radierer schreibt, sobald er ins Bild kommt
    for (const path of ['', 'en/']) {
      const r = results[STILL_PAGES.indexOf(path)];
      assert.ok(r.alone >= 3000, `/${path}: nach dem Laden nur ${r.alone} ms Bewegung gesehen`);
      for (const file of ['/landing/sky.js', '/landing/sheet.js', '/landing/eraser.js']) assert.ok(r.files.includes(file), `/${path}: keine Bewegung aus ${file} gesehen (${r.files})`);
    }
  });
}

// Der Himmel wartet auf die Schriften, das Beispiel im Blatt nicht. Kommen die Schriften spät,
// liefen beide früher nacheinander, fast 7 s Bewegung am Stück. Jetzt teilen sie sich ein Fenster.
test('Startseite: Kommen die Schriften spät, bewegt sich der Hero trotzdem höchstens 5 s am Stück', { skip: site.skip, timeout: 120_000 }, async () => {
  const results = await pool(['', 'en/'].map((p) => () => watch('desktop', p, { reducedMotion: 'no-preference', after: 5500, fontsLate: 2500 })), 2);
  for (const r of results) {
    assert.ok(r.quiet, `/${r.path}: steht 15 s nach dem Laden noch nicht still`);
    assert.ok(r.alone <= 5000 && r.alone >= 3000, `/${r.path}: bewegt sich nach dem Laden ${r.alone} ms am Stück`);
    assert.ok(r.files.includes('/landing/sheet.js'), `/${r.path}: Beispiel im Blatt nicht gesehen`);
    assert.deepEqual(r.errors, [], `/${r.path}`);
  }
});
