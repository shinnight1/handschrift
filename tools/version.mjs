// Versionen für Browser-Caches: node tools/version.mjs        (schreibt)
//                               node tools/version.mjs --check (prüft nur, für CI)
//
// GitHub Pages lässt Browser jede Datei 10 Minuten zwischenspeichern. Ohne eigene Adresse für
// jeden Stand lädt der Browser nach einem Update die neue app.js, aber alte Bausteine dazu, und
// die Seite bleibt leer. Deshalb hängt an jedem Modul und Stylesheet ?v= mit den ersten acht
// Zeichen eines SHA-256 über den Inhalt; bei einem Modul über den Inhalt aller Module, die es
// (auch über Umwege) lädt. Was sich geändert hat, und alles, was es lädt, bekommt eine neue
// Adresse; der Rest bleibt im Cache. Vergessen geht nicht: Der Test schlägt dann fehl.
//
// Die Version steht direkt in jeder import-Anweisung, in den Modulen wie in den Seiten. Browser
// ohne Import Maps (Safari vor 16.4, also iPadOS 15) sehen sonst nur die Version des Einstiegs.
// Die Import Map jeder Seite nennt dieselben Versionen für Importe ohne ?v=.
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MODULE_DIRS = ['src', 'landing'];
const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor']);
const HASH_LENGTH = 8;

// Relative Importe: from '…', import '…', import('…'). Gruppe 3 ist der Pfad ohne ?v=.
const IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?#]+)(\?v=[^'"]*)?\2/g;

const slash = (p) => p.split(sep).join('/');
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, HASH_LENGTH);

async function walk(dir, keep) {
  const out = [];
  for (const entry of await readdir(join(ROOT, dir), { withFileTypes: true })) {
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) out.push(...await walk(path, keep));
    } else if (keep(entry.name)) out.push(path);
  }
  return out;
}

/** Alle Module der Seite, als Pfade ab dem Projektordner mit "/". */
export async function moduleList() {
  return (await Promise.all(MODULE_DIRS.map((d) => walk(d, (n) => n.endsWith('.js'))))).flat().map(slash).sort();
}

/** Alle HTML-Seiten (ohne vendor/ und node_modules/). Neue Seiten kommen von selbst dazu. */
export async function pageList() {
  return (await walk('', (n) => n.endsWith('.html'))).map(slash).sort();
}

/** Code ohne die ?v= an relativen Importen: daraus wird der Hash gerechnet. */
export const stripVersions = (code) => code.replace(IMPORT, (m, pre, q, path) => `${pre}${q}${path}${q}`);

/** Ziele der relativen Importe in `code`, aufgelöst gegen den Ordner `dir`. */
const importsOf = (code, dir) => [...code.matchAll(IMPORT)].map((m) => posix.normalize(posix.join(dir, m[3])));

/**
 * Versionen aller Module aus ihrem Inhalt: Hash über Pfad und Inhalt (ohne ?v=) des Moduls und
 * aller Module, die es direkt oder über Umwege importiert. Ringe stören nicht.
 * @param {Map<string, string>} files  Pfad → Inhalt
 * @returns {Map<string, string>}  Pfad → Version
 */
export function moduleVersions(files) {
  const deps = new Map();
  for (const [path, code] of files) {
    const targets = importsOf(code, posix.dirname(path));
    for (const t of targets) if (!files.has(t)) throw new Error(`${path}: Import ${t} gibt es nicht`);
    deps.set(path, targets);
  }
  const versions = new Map();
  for (const path of files.keys()) {
    const seen = new Set([path]);
    const queue = [path];
    while (queue.length) for (const d of deps.get(queue.pop())) if (!seen.has(d)) { seen.add(d); queue.push(d); }
    versions.set(path, hash([...seen].sort().map((p) => `${p}\n${stripVersions(files.get(p))}\n`).join('')));
  }
  return versions;
}

/** Relative Importe in `code` (Modul oder Skript einer Seite im Ordner `dir`) mit Version. */
export function versionImports(code, dir, versions, where = dir) {
  return code.replace(IMPORT, (m, pre, q, path) => {
    const target = posix.normalize(posix.join(dir, path));
    if (!versions.has(target)) throw new Error(`${where}: Import ${target} gibt es nicht`);
    return `${pre}${q}${path}?v=${versions.get(target)}${q}`;
  });
}

/** Import Map einer Seite: jedes Modul, Pfad relativ zur Seite, mit seiner Version. */
export function importMap(page, versions) {
  const base = posix.dirname(page);
  const imports = {};
  for (const [file, version] of [...versions].sort(([a], [b]) => (a < b ? -1 : 1))) {
    let rel = posix.relative(base, file);
    if (!rel.startsWith('.')) rel = `./${rel}`;
    imports[rel] = `${rel}?v=${version}`;
  }
  return `<script type="importmap">${JSON.stringify({ imports }, null, 2).replace(/\n/g, '\n  ')}</script>`;
}

/**
 * Seite mit Versionen: Import Map, Einstiegs-Skripte, Importe in Skripten der Seite, Stylesheets.
 * @param {(path: string) => string|undefined} fileVersion  Version einer anderen Datei (CSS)
 */
export function versionPage(page, html, versions, fileVersion) {
  const dir = posix.dirname(page);
  const local = (url) => !/^[a-z]+:|^\/\//i.test(url);
  const target = (url) => posix.normalize(posix.join(dir, url));
  let out = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (whole, attrs, body) => {
    if (!/\btype="module"/.test(attrs)) return whole;
    const src = /\bsrc="([^"?#]+)(\?v=[^"]*)?"/.exec(attrs);
    if (!src) return `<script${attrs}>${versionImports(body, dir, versions, page)}</script>`;
    if (!local(src[1])) return whole;
    if (!versions.has(target(src[1]))) throw new Error(`${page}: Skript ${target(src[1])} gibt es nicht`);
    return `<script${attrs.replace(src[0], `src="${src[1]}?v=${versions.get(target(src[1]))}"`)}>${body}</script>`;
  });
  out = out.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) => {
    const href = /\bhref="([^"?#]+)(\?v=[^"]*)?"/.exec(tag);
    if (!href || !local(href[1])) return tag;
    const version = fileVersion(target(href[1]));
    if (!version) throw new Error(`${page}: Stylesheet ${target(href[1])} gibt es nicht`);
    return tag.replace(href[0], `href="${href[1]}?v=${version}"`);
  });
  if (!/<script\b[^>]*\btype="module"/.test(out)) return out; // Seite ohne Module: keine Map
  const map = importMap(page, versions);
  return /<script type="importmap">[\s\S]*?<\/script>/.test(out)
    ? out.replace(/<script type="importmap">[\s\S]*?<\/script>/, () => map)
    : out.replace(/(\n\s*)(<script\b[^>]*\btype="module")/, (m, indent, tag) => `${indent}${map}${indent}${tag}`);
}

/** Was das Werkzeug schreiben würde: {files: [{path, before, after}] je Modul und Seite, versions}. */
export async function plan() {
  const read = (p) => readFile(join(ROOT, p), 'utf8');
  const modules = await moduleList();
  const files = new Map(await Promise.all(modules.map(async (p) => [p, await read(p)])));
  const versions = moduleVersions(files);
  const out = [];
  for (const [path, code] of files) {
    out.push({ path, before: code, after: versionImports(code, posix.dirname(path), versions, path) });
  }
  // Stylesheets: Hash über den Inhalt
  const cache = new Map();
  const fileVersion = (p) => {
    if (!cache.has(p)) cache.set(p, existsSync(join(ROOT, p)) ? hash(readFileSync(join(ROOT, p))) : undefined);
    return cache.get(p);
  };
  for (const page of await pageList()) {
    const html = await read(page);
    out.push({ path: page, before: html, after: versionPage(page, html, versions, fileVersion) });
  }
  return { files: out, versions };
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { files } = await plan();
  const stale = files.filter((f) => f.before !== f.after);
  if (check) {
    if (stale.length) {
      console.error(`Versionen veraltet in ${stale.map((f) => f.path).join(', ')}.\nnode tools/version.mjs ausführen.`);
      process.exit(1);
    }
    console.log(`Versionen aktuell: ${files.length} Dateien`);
  } else {
    for (const f of stale) await writeFile(join(ROOT, f.path), f.after);
    const count = stale.length === 1 ? 'einer Datei' : `${stale.length} Dateien`;
    console.log(stale.length ? `Neue Versionen in ${count}: ${stale.map((f) => f.path).join(', ')}` : 'Versionen waren schon aktuell');
  }
}
