// Prüft die Prüfung: .claude/skills/siebwrite-design/pruefen.mjs (Gestaltungsregeln, in CI Pflicht)
// muss die Griffe finden, die sie verbietet, auch dort, wo sie leicht übersehen werden: in
// <style>-Blöcken und style="…" der HTML-Seiten, am Satzanfang großgeschrieben, als gerade
// Anführungszeichen. Jede Probe ist eine kleine Seite in einem leeren Ordner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, '.claude/skills/siebwrite-design/pruefen.mjs');

const page = (lang, body, head = '') => `<!doctype html><html lang="${lang}"><head><link rel="apple-touch-icon" href="/apple-touch-icon.png">${head}</head><body><main>${body}</main></body></html>`;
// Läuft pruefen.mjs über einen Ordner mit diesen Dateien. Liefert Exit-Code und die Ausgabe.
function check(files) {
  const dir = mkdtempSync(join(tmpdir(), 'siebwrite-regeln-'));
  try {
    const base = {
      '404.html': '<!doctype html><html><head><meta name="robots" content="noindex"></head><body><h1>Seite nicht gefunden</h1></body></html>',
      'index.html': page('de', '<h1>Tippen, und es steht da.</h1>'),
      'en/index.html': page('en', '<h1>Type, and it appears.</h1>'),
    };
    for (const [name, text] of Object.entries({ ...base, ...files })) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const run = spawnSync(process.execPath, [SCRIPT, dir, '--alle'], { encoding: 'utf8' });
    return { code: run.status, out: run.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const fehler = (out, id) => new RegExp(`^\\[FEHLER\\] ${id} `, 'm').test(out);

test('Gestaltungsregeln: das Repo hat 0 FEHLER', () => {
  const run = spawnSync(process.execPath, [SCRIPT, ROOT], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout.split('\n').filter((l) => /FEHLER|^ {11}/.test(l)).join('\n'));
});

test('Gestaltungsregeln: eine saubere Probe hat 0 FEHLER', () => {
  const r = check({ 'index.html': page('de', '<h1>Tippen, und es steht da.</h1><p>Schreib „ganz normal“ weiter.</p>') });
  assert.equal(r.code, 0, r.out);
});

test('Gestaltungsregeln: Schein, Versalien und Sperrung in <style> und style="…" der Seiten', () => {
  const r = check({
    'index.html': page('de', '<h1 style="text-shadow: 0 0 20px gold">Hallo</h1><p style="text-transform: uppercase">Text</p>'),
    'impressum/index.html': page('de', '<h2>Impressum</h2>', '<style>.lost h2 { text-transform: uppercase; letter-spacing: .2em; box-shadow: 0 0 12px rgba(243, 198, 110, 0.8); }</style>'),
  });
  assert.equal(r.code, 1);
  assert.ok(fehler(r.out, 'G01'), r.out);
  assert.match(r.out, /impressum\/index\.html:1 {2}\.lost h2 \{ box-shadow/);
  assert.ok(fehler(r.out, 'G08'), r.out);
  assert.match(r.out, /impressum\/index\.html:1 {2}\.lost h2: letter-spacing/);
  assert.match(r.out, /index\.html:1 {2}\[style\]: uppercase/);
});

test('Gestaltungsregeln: Endlos-Animation nur in Wartezuständen', () => {
  const css = (sel) => ({ 'style.css': `${sel} { animation: pulse 1s infinite; }\n@media (prefers-reduced-motion: reduce) { * { animation: none; } }\n:focus-visible { outline: 2px solid; }` });
  assert.ok(fehler(check(css('.dot')).out, 'G05'));
  assert.equal(fehler(check(css('.dot[data-state="pending"]')).out, 'G05'), false);
});

test('Gestaltungsregeln: Werbewörter auch großgeschrieben am Satzanfang', () => {
  const r = check({
    'index.html': page('de', '<p>Nahtlos und kinderleicht. Kinderleicht.</p>'),
    'en/index.html': page('en', '<p>Seamless. Effortless. Unlock your handwriting.</p>'),
  });
  assert.ok(fehler(r.out, 'T01') && fehler(r.out, 'T02'), r.out);
  for (const w of ['Nahtlos', 'kinderleicht', 'Kinderleicht', 'Seamless', 'Effortless', 'Unlock']) assert.match(r.out, new RegExp(`„${w}“`), w);
  // Ein Wort mit gleichem Stamm, aber ohne Werbung: die Französische Revolution
  assert.equal(check({ 'index.html': page('de', '<p>Die Französische Revolution begann 1789.</p>') }).code, 0);
});

test('Gestaltungsregeln: gerade Anführungszeichen im Text, deutsch und englisch', () => {
  const r = check({
    'index.html': page('de', '<p>Tipp auf "Sichern".</p><pre><code>"so": "bleibt"</code></pre>'),
    'en/privacy/index.html': page('en', '<p>"Transfer" creates a link.</p><p class="x" data-a="b">Fine “quotes”.</p>'),
  });
  assert.ok(fehler(r.out, 'T12'), r.out);
  assert.match(r.out, /index\.html:1 {2}gerade Anführungszeichen: "Sichern"/);
  assert.match(r.out, /en\/privacy\/index\.html:1 {2}gerade Anführungszeichen: "Transfer"/);
  assert.doesNotMatch(r.out, /"so"|"bleibt"|Fine/, 'Code und typografische Zeichen zählen nicht');
});

test('Gestaltungsregeln: kurze englische Überschrift in Title Case', () => {
  const r = check({ 'en/index.html': page('en', '<h1>Type, and it appears.</h1><h2>Transfer and Save</h2><h2>Links and backup files</h2>') });
  assert.match(r.out, /h2 in Title Case: „Transfer and Save“/);
  assert.doesNotMatch(r.out, /Links and backup files/);
});
