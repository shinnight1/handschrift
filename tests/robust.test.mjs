// Fehler aus der Rundum-Prüfung (Dezember 2026): manipulierte Links und Dateien, kopierter Text,
// Text-Link mit „+“, Akzente, kleinere PDFs, Kommandozeile und MCP. Jeder Test hält einen
// nachgestellten Fehler fest, damit er nicht wiederkommt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIRST_PASS } from '../src/charset.js';
import { cleanSettings, pickSettings, lineSpacing, sizeForSpacing, DEFAULT_SETTINGS } from '../src/compose.js';
import { cleanStrokes, parseProfile, glyphTable } from '../src/profile.js';
import { decodeStrokes } from '../src/store.js';
import { handoffLink, readHandoff } from '../src/handoff.js';
import { readTextLink } from '../src/textlink.js';
import { layoutText, cleanText } from '../src/layout.js';
import { pagesToPdf, inkRgb } from '../src/render.js';
import { appleLz4Compress, appleLz4Decompress } from '../src/goodnotes/lz4.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { makeHandwriting } from '../agent/make.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'agent/siebwrite.mjs');
const tempDir = () => mkdtempSync(join(tmpdir(), 'siebwrite-'));

// Eigene Handschrift ohne Akzente: die Kästchen einer fertigen, ohne deren eigene Zeichen
const ownTable = async () => glyphTable({ ...presetProfile('print', await loadFonts()), custom: {} });

test('Geerbte Namen wie „constructor“ gelten nicht als Format, Papier oder Farbe', () => {
  assert.deepEqual(cleanSettings({ format: 'constructor', paper: 'toString', ink: 'constructor' }), {});
  assert.deepEqual(pickSettings({ format: 'constructor', paper: '__proto__' }).invalid, ['paper', 'format']);
  assert.equal(lineSpacing({ paper: 'toString', lines: 9 }), 9);
  assert.deepEqual(inkRgb('constructor'), inkRgb('schwarz'));
});

test('Zahlen aus Link oder Speicher werden auf die Bereiche der Regler geklemmt', () => {
  const s = cleanSettings({ size: 100000, lines: -5, letters: 9, words: 0, natural: 3, pen: 50, seed: 2.6 });
  assert.deepEqual(s, { size: 6, lines: 5, letters: 0.6, words: 0.4, natural: 1, pen: 0.9, seed: 3 }); // 5 mm: kleinste Stufe auf Karo
});

test('Striche mit riesigen Koordinaten oder zu vielen Punkten werden verworfen bzw. gekürzt', () => {
  const huge = [[[0.1, 0.1], [1e6, 0.2], [0.3, 0.3]]];
  assert.deepEqual(cleanStrokes(huge), [[[0.1, 0.1], [0.3, 0.3]]]);
  const long = [Array.from({ length: 5000 }, (_, i) => [i / 5000, 0])];
  assert.equal(cleanStrokes(long)[0].length, 2000);
  assert.equal(cleanStrokes(Array.from({ length: 200 }, () => [[0, 0]])).length, 60);
  // Schon gespeicherte kaputte Daten heilen beim Lesen
  assert.deepEqual(decodeStrokes('0.1,0.1 1000000,0.2 0.3,0.3'), [[[0.1, 0.1], [0.3, 0.3]]]);
});

test('Manipulierter Mitnehmen-Link: Riesen-Koordinaten und Riesen-Größe kommen nicht an', async () => {
  const cells = Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, 0], [0.3, -0.4]]]]));
  cells[0] = [[[0.1, 0], [100000, 0]]];
  const link = await handoffLink({ cells, text: 'a', settings: { size: 100000, format: 'constructor' } }, 'https://siebwrite.de/app/');
  const data = await readHandoff(link.slice(link.indexOf('#')));
  assert.deepEqual(data.cells[0], [[[0.1, 0]]]);
  assert.deepEqual(cleanSettings(data.settings), { size: 6 });
  // Satz mit dem Ergebnis bleibt schnell und klein
  const table = glyphTable({ cells: data.cells, custom: {} });
  const started = performance.now();
  layoutText('aaaa', table, {});
  assert.ok(performance.now() - started < 1000);
});

test('Mitnehmen-Link, der beim Entpacken explodiert, wird abgelehnt', async () => {
  const big = new TextEncoder().encode(JSON.stringify({ v: 1, c: '', t: 'x'.repeat(9 * 1024 * 1024) }));
  const packed = new Uint8Array(await new Response(new Blob([big]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  let bin = '';
  for (let i = 0; i < packed.length; i += 0x8000) bin += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  const hash = `#gn1=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  assert.ok(hash.length < 30000, 'der Link selbst ist klein');
  await assert.rejects(readHandoff(hash), /beschädigt|damaged/);
});

test('Falsche Datei bei „Laden“: verständliche Meldung statt Browser-Fehlertext', () => {
  assert.throws(() => parseProfile('%PDF-1.7 …'), /keine Handschrift-Profildatei|not a handwriting/);
  assert.throws(() => parseProfile(''), /keine Handschrift-Profildatei|not a handwriting/);
  assert.throws(() => parseProfile({ app: 'handschrift', cells: null }), /keine Handschrift-Profildatei|not a handwriting/);
  assert.throws(() => parseProfile({ app: 'handschrift', cells: [] }), /keine Handschrift-Profildatei|not a handwriting/);
  // Profil mit BOM (unter Windows gespeichert) geht
  assert.equal(Object.keys(parseProfile('﻿{"app":"handschrift","version":1,"cells":{"0":[[[0,0],[0.1,0.1]]]}}').cells).length, 1);
});

test('Text-Link: „+“ bleibt „+“, wenn Leerzeichen als %20 kodiert sind', () => {
  assert.equal(readTextLink('#text=Aufgabe%201:%202+3=5').text, 'Aufgabe 1: 2+3=5');
  assert.equal(readTextLink('#text=C++%20und%20x+1').text, 'C++ und x+1');
  assert.equal(readTextLink('#text=Hallo+Welt').text, 'Hallo Welt'); // Formular-Kodierung
});

test('Kopierter Text: zerlegte Umlaute, geschützte Leerzeichen, Zeilentrenner, unsichtbare Zeichen', async () => {
  assert.equal(cleanText('Grüße aus Köln Zeile​ zwei﻿­'), 'Grüße aus Köln\nZeile zwei\u00ad', 'der weiche Trennstrich bleibt (R40)');
  const table = await ownTable();
  const pasted = layoutText('Grüße aus Köln zwei​', table, {});
  const typed = layoutText('Grüße aus Köln\nzwei', table, {});
  assert.deepEqual(pasted.missing, []);
  assert.deepEqual(pasted.pages, typed.pages);
  // Ein weicher Trennstrich, der nicht gebraucht wird, zeichnet nichts und fehlt nicht
  const shy = layoutText('Grü\u00adße aus Köln\nzwei\u00ad', table, {});
  assert.deepEqual(shy.missing, []);
  assert.deepEqual(shy.pages, typed.pages);
});

test('Akzente ohne eigenes Kästchen werden gemeldet statt still weggelassen', async () => {
  const own = await ownTable();
  const r = layoutText('José año garçon', own, {});
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.approx.sort(), ['ç', 'é', 'ñ']);
  // Fertige Handschriften haben die Akzente selbst
  const preset = glyphTable(presetProfile('print', await loadFonts()));
  assert.deepEqual(layoutText('José año garçon', preset, {}).approx, []);
});

test('Schmal liniert: Schrift schrumpft mit, auch für Agenten', async () => {
  assert.equal(sizeForSpacing(3.2, 8.7, 6.35), 2.3);
  assert.equal(sizeForSpacing(2.3, 6.35, 8.7), 3.2);
  assert.equal(sizeForSpacing(3.2, 9, 9), 3.2);
  assert.equal(sizeForSpacing(6, 6.35, 8.7), 6); // Grenze des Reglers
  const wide = await makeHandwriting({ text: 'Hallo Welt', hand: 'print', paper: 'lined', output: 'pdf' });
  const narrow = await makeHandwriting({ text: 'Hallo Welt', hand: 'print', paper: 'narrow', output: 'pdf' });
  assert.equal(wide.settings.size, 3.2);
  assert.equal(narrow.settings.size, 2.3);
  assert.equal(DEFAULT_SETTINGS.size, 3.2);
});

test('PDF bleibt klein: etwa ein Fünftel der Punkte', async () => {
  const table = glyphTable(presetProfile('cursive', await loadFonts()), { snap: 0 });
  const layout = layoutText('Liebe Oma, vielen Dank für das schöne Paket! '.repeat(60), table, {});
  const pdf = pagesToPdf(layout.pages, { paper: 'lined', ink: inkRgb('blau'), layout });
  assert.ok(pdf.length / layout.pages.length < 400_000, `${Math.round(pdf.length / layout.pages.length / 1000)} KB je Seite`);
});

test('LZ4 mit wiederverwendeter Hashtabelle: viele Aufrufe hintereinander bleiben richtig', () => {
  const inputs = [
    new TextEncoder().encode('abcabcabcabcabcabcabcabcabcabcabc'.repeat(20)),
    new Uint8Array(5000).map((_, i) => (i * 7919) % 251),
    new TextEncoder().encode('abcabcabcabcabcabcabcabcabcabcabc'.repeat(20)),
    new Uint8Array(0),
    new Uint8Array(3).fill(9),
  ];
  for (let round = 0; round < 3; round++) {
    for (const data of inputs) assert.deepEqual(appleLz4Decompress(appleLz4Compress(data)).data, data);
  }
});

const run = (args, opts = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', ...opts });

test('Kommandozeile startet auch über einen Symlink (npm link, macOS /tmp)', () => {
  const dir = tempDir();
  const link = join(dir, 'siebwrite');
  symlinkSync(CLI, link);
  const r = run([link, '--version']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^\d+\.\d+\.\d+/);
});

// Werkzeuge in tools/ über einen Pfad mit Symlink: Früher taten sie still nichts und endeten mit
// Code 0, `version.mjs --check` war damit eine Scheinprüfung.
const linkedRepo = () => {
  const link = join(tempDir(), 'repo');
  symlinkSync(ROOT, link, 'dir');
  return link;
};

test('Werkzeuge laufen auch über einen Symlink: version.mjs --check prüft wirklich', () => {
  const r = run([join(linkedRepo(), 'tools/version.mjs'), '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Versionen aktuell: \d+ Dateien/);
});

test('Werkzeuge laufen auch über einen Symlink: serve.mjs startet den Server', async () => {
  const child = spawn(process.execPath, [join(linkedRepo(), 'tools/serve.mjs'), '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const url = await new Promise((done, fail) => {
      let out = '';
      child.stdout.on('data', (d) => { out += d; const m = /läuft auf (\S+)/.exec(out); if (m) done(m[1]); });
      child.on('exit', (code) => fail(new Error(`Server beendet (Code ${code}) ohne zu starten: ${out}`)));
    });
    const res = await fetch(`${url}app/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<html lang="de"/);
  } finally {
    child.kill();
  }
});

test('Kein Werkzeug vergleicht process.argv[1] ohne echten Pfad (tools/is-main.mjs nehmen)', () => {
  const tools = readdirSync(join(ROOT, 'tools')).filter((f) => f.endsWith('.mjs') && f !== 'is-main.mjs');
  const raw = tools.filter((f) => /process\.argv\[1\]\s*===/.test(readFileSync(join(ROOT, 'tools', f), 'utf8')));
  assert.deepEqual(raw, []);
});

test('Kommandozeile überschreibt nichts und hält Namen im Zielordner', () => {
  const dir = tempDir();
  for (let i = 0; i < 2; i++) assert.equal(run([CLI, '--text', 'Liebe Oma', '--hand', 'print', '--pdf', '--out', dir]).status, 0);
  assert.deepEqual(readdirSync(dir).sort(), ['Handschrift - Liebe Oma (2).pdf', 'Handschrift - Liebe Oma.pdf']);
  const out = join(dir, 'sub');
  const r = run([CLI, '--text', 'x', '--hand', 'print', '--pdf', '--out', out, '--name', '../../Notizen 12/2026']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(out), ['Notizen 12-2026.pdf']);
  assert.ok(!existsSync(join(dir, '..', 'Notizen 12-2026.pdf')));
});

test('Kommandozeile: Grenze für sehr viele GoodNotes-Seiten, Textdatei mit BOM oder ANSI', () => {
  const dir = tempDir();
  const long = run([CLI, '--text', 'Wort '.repeat(3000), '--hand', 'print', '--out', dir, '--max-pages', '2']);
  assert.equal(long.status, 1);
  assert.match(long.stderr, /needs \d+ pages/);
  assert.deepEqual(readdirSync(dir), []);

  const bom = join(dir, 'bom.txt');
  writeFileSync(bom, '﻿Grüße', 'utf8');
  const a = run([CLI, '--text-file', bom, '--hand', 'print', '--pdf', '--out', dir, '--json']);
  assert.deepEqual(JSON.parse(a.stdout).missing, []);
  const ansi = join(dir, 'ansi.txt');
  writeFileSync(ansi, Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65])); // „Grüße“ in Windows-1252
  const b = run([CLI, '--text-file', ansi, '--hand', 'print', '--pdf', '--out', dir, '--json']);
  assert.deepEqual(JSON.parse(b.stdout).missing, []);
});

test('Strich über den Kästchenrand: nur der sichtbare Teil wird gespeichert', async () => {
  const { clipToRect } = await import('../src/geometry.js');
  // ganz innen: bleibt
  assert.deepEqual(clipToRect([[0.1, 0.1], [0.5, 0.2]], 0, 0, 1, 1), [[[0.1, 0.1], [0.5, 0.2]]]);
  // rechts hinaus: endet am Rand
  assert.deepEqual(clipToRect([[0.5, 0.5], [1.5, 0.5]], 0, 0, 1, 1), [[[0.5, 0.5], [1, 0.5]]]);
  // hinaus und wieder hinein: zwei Teile, beide am Rand abgeschnitten
  const parts = clipToRect([[0.5, 0.5], [1.5, 0.5], [1.5, 0.7], [0.5, 0.7]], 0, 0, 1, 1);
  assert.deepEqual(parts, [[[0.5, 0.5], [1, 0.5]], [[1, 0.7], [0.5, 0.7]]]);
  // ganz draußen: nichts
  assert.deepEqual(clipToRect([[2, 2], [3, 3]], 0, 0, 1, 1), []);
  // Kästchenmaße wie in draw.js: Breite 1,15, oben -0,7, unten 0,3 (Grundlinie bei 0)
  const wide = clipToRect([[0.2, 0], [3, 0]], 0, -0.7, 1.15, 0.3);
  assert.equal(Math.max(...wide.flat().map(([x]) => x)), 1.15, 'der Buchstabe wird nicht breiter als das Kästchen');
});

test('Text aus Links ist begrenzt: ein riesiger Text bringt die App nicht bei jedem Start zum Absturz', async () => {
  const { MAX_LINK_TEXT } = await import('../src/textlink.js');
  const long = 'a'.repeat(MAX_LINK_TEXT + 500);
  const viaText = readTextLink(`#text=${long}`);
  assert.equal(viaText.text.length, MAX_LINK_TEXT);
  assert.equal(viaText.cut, true);
  assert.equal(readTextLink('#text=kurz').cut, undefined, 'kurze Texte bleiben unberührt');
  const link = await handoffLink({ cells: {}, text: long, settings: {} }, 'https://siebwrite.de/app/');
  const viaHandoff = await readHandoff(new URL(link).hash);
  assert.equal(viaHandoff.text.length, MAX_LINK_TEXT);
  assert.equal(viaHandoff.cut, true);
});

test('Agent: zu langer Text bricht mit Hinweis ab statt Node abstürzen zu lassen', async () => {
  await assert.rejects(() => makeHandwriting({ text: 'Hallo Welt '.repeat(20000), hand: 'print', output: 'pdf' }), /at most 200000/);
});

test('Google-Kopie unlesbar oder neuer: eigene Meldung statt „Google nicht erreichbar“', async () => {
  const { deserialize } = await import('../src/sync.js');
  assert.throws(() => deserialize('kein json'), (e) => e.code === 'format' && /nicht lesbar/.test(e.message));
  assert.throws(() => deserialize('{"app":"handschrift","v":2}'), (e) => e.code === 'newer' && /neueren/.test(e.message));
});

test('Kein Regex-Lookbehind in Modulen der Seiten: Safari vor 16.4 (iPadOS 15) lädt sonst gar nichts', () => {
  // „(?<!“ und „(?<=“ sind dort ein Syntaxfehler beim Laden; benannte Gruppen „(?<name>“ gehen.
  const found = [];
  for (const dir of ['src', 'src/goodnotes', 'landing']) {
    for (const name of readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.js'))) {
      readFileSync(join(ROOT, dir, name), 'utf8').split('\n').forEach((line, i) => {
        if (/\(\?<[!=]/.test(line) && !/^\s*\/\//.test(line)) found.push(`${dir}/${name}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(found, []);
});

test('Mitnehmen-Link öffnet sich auch ohne DecompressionStream (iPadOS 15)', async () => {
  const { inflateRaw } = await import('../src/inflate.js');
  const zlib = await import('node:zlib');
  const text = 'Liebe Oma, danke für das Paket! '.repeat(200);
  for (const opts of [{ level: 0 }, { level: 9 }, { strategy: zlib.constants.Z_FIXED }]) {
    const out = inflateRaw(new Uint8Array(zlib.deflateRawSync(Buffer.from(text), opts)));
    assert.equal(Buffer.from(out).toString(), text);
  }
  assert.throws(() => inflateRaw(new Uint8Array(zlib.deflateRawSync(Buffer.alloc(50000, 65))), 1000), /zu groß/);
  // ganzer Weg: Link mit Kompression bauen, ohne DecompressionStream lesen
  const st = [[[0.2, -0.1], [0.5, -0.4]]];
  const link = await handoffLink({ cells: { 0: st, 5: st }, text, settings: {} }, 'https://siebwrite.de/app/');
  assert.match(link, /#gn1=/);
  const saved = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  try {
    const data = await readHandoff(new URL(link).hash);
    assert.equal(data.text, text);
    assert.deepEqual(Object.keys(data.cells), ['0', '5']);
  } finally {
    globalThis.DecompressionStream = saved;
  }
});
