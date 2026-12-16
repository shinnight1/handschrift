// Vorschaubilder für geteilte Links (og.png und og-en.png, je 1200 × 630).
// Fotografiert tools/og.html im Browser: Zeichen aus icon.svg, Titel der Startseite in Brygada 1918
// mit dem Wort in Handschrift, das kühle Blatt aus landing/sheet.js. So stimmen Schrift, Farben und
// Zeichen mit der Seite überein, statt in einem eigenen Zeichenprogramm nachgebaut zu werden
// (Nachbesserung M1).
//
// Braucht Playwright mit Chromium (nur auf dem Rechner, der die Bilder baut; die Seite selbst lädt nichts davon):
//   npm i --no-save playwright && npx playwright install chromium
// Aufruf:
//   node tools/build-og-image.mjs                       startet einen eigenen Server auf einem freien Port
//   node tools/build-og-image.mjs http://localhost:5190/   nimmt einen laufenden Server (z. B. npm start)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright fehlt. Einmal installieren: npm i --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

// Ohne Adresse: kleiner Server nur für die Dauer des Aufrufs, nur auf 127.0.0.1
let base = process.argv[2];
let server = null;
if (!base) {
  server = createServer(async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/`;
}
if (!base.endsWith('/')) base += '/';

const browser = await chromium.launch();
try {
  for (const [query, out] of [['', 'og.png'], ['?lang=en', 'og-en.png']]) {
    // Reduzierte Bewegung: das Blatt steht sofort fertig beschrieben da
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}tools/og.html${query}`, { waitUntil: 'load' });
    await page.waitForSelector('html[data-ready="1"]');
    await page.waitForTimeout(1200);
    if (errors.length) throw new Error(`${out}: ${errors.join('; ')}`);
    await page.screenshot({ path: join(ROOT, out), clip: { x: 0, y: 0, width: 1200, height: 630 } });
    console.log(`${out} geschrieben`);
    await page.close();
  }
} finally {
  await browser.close();
  server?.close();
}
