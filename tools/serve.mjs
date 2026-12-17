// Kleiner Server zum lokalen Ausprobieren: node tools/serve.mjs [port]
// ES-Module brauchen http:// statt file://, sonst blockiert der Browser sie.
// Die Browser-Tests (tests/e2e/) starten ihn mit startServer(0) auf einem freien Port.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
};

function handler(root) {
  const inside = root.endsWith(sep) ? root : root + sep;
  return async (req, res) => {
    // Kaputte %-Kodierung beendet sonst den Server (URIError)
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
    // Mit Trenner prüfen: sonst ginge auch ein Nachbarordner wie „handschrift-fix“ durch
    if (file !== root && !file.startsWith(inside)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      // Wie GitHub Pages: Unbekannte Adressen bekommen 404.html, mit Status 404
      const page = await readFile(join(root, '404.html')).catch(() => null);
      if (page) res.writeHead(404, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }).end(page);
      else res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nicht gefunden');
    }
  };
}

/**
 * Startet den Server. Port 0: ein freier, den das System wählt.
 * @returns {Promise<{server: import('node:http').Server, port: number, url: string, close: () => Promise<void>}>}
 */
export function startServer(port = 0, { host, root = ROOT } = {}) {
  const server = createServer(handler(root));
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      const actual = server.address().port;
      done({
        server,
        port: actual,
        url: `http://${host ?? 'localhost'}:${actual}/`,
        close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
      });
    });
  });
}

if (isMain(import.meta.url)) {
  const { url } = await startServer(Number(process.argv[2] ?? process.env.PORT ?? 5190));
  console.log(`Handschrift läuft auf ${url}`);
}
