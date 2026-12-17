// Prüft die Teile ohne Browser: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { CELL_CHARS, CELL_GROUPS, FIRST_PASS, BASE_CELLS, EXTRA_PASSES, isCustomChar, GROUPS } from '../src/charset.js';
import { round4 } from '../src/geometry.js';
import { glyphTable, parseProfile, createProfile } from '../src/profile.js';
import { serialize, deserialize, fingerprint, mergeProfiles, syncProfile } from '../src/sync.js';
import { layoutText, FORMATS } from '../src/layout.js';
import { pagesToGoodNotes, pagesToPdf, INKS, inkRgb, inkHex, isCustomInk } from '../src/render.js';
import { PRESETS, presetById, loadFonts, presetProfile } from '../src/presets.js';
import { lang, tr, EN } from '../src/i18n.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { appleLz4Compress, appleLz4Decompress } from '../src/goodnotes/lz4.js';
import { encodeBallpoint, ballpointFromTpl } from '../src/goodnotes/tpl.js';
import { decodeRecords, decodeMessage, first, ProtoWriter } from '../src/goodnotes/proto.js';
import { ATTACHMENT_UUID, BUILTIN_PAPER } from '../src/goodnotes/writer.js';
import { TEMPLATE_FILES } from '../src/goodnotes/template-data.js';
import { handoffLink, readHandoff, packCells, unpackCells } from '../src/handoff.js';
import { encodeStrokes, decodeStrokes } from '../src/store.js';
import { swipeOf } from '../src/draw.js';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { moduleList, pageList, plan, moduleVersions, stripVersions } from '../tools/version.mjs';

// Erfundene Handschrift: jedes Kästchen 1–3 krumme Striche mit 4 Nachkommastellen.
function fakeCells(count = CELL_CHARS.length) {
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const cells = {};
  for (let i = 0; i < count; i++) {
    const strokes = [];
    for (let s = 0, n = 1 + Math.floor(rnd() * 3); s < n; s++) {
      const pts = [];
      let x = 0.1 + rnd() * 0.1;
      let y = -0.02 - rnd() * 0.2;
      for (let k = 0; k < 12; k++) {
        x += 0.02 + rnd() * 0.01;
        y += (rnd() - 0.5) * 0.04;
        pts.push([round4(x), round4(Math.min(0, y))]);
      }
      strokes.push(pts);
    }
    cells[i] = strokes;
  }
  return cells;
}

const SETTINGS = { format: 'standard', paper: 'lined', ink: 'blau', size: 3.2, lines: 9, letters: 0.18, words: 0.9, natural: 0.5, pen: 0.35, seed: 5 };

function setText(cells, text, format = 'standard') {
  return layoutText(text, glyphTable({ cells }), { format: FORMATS[format], seed: 5 });
}

// Mitnehmen-Link rundet auf Tausendstel einer Kästchenhöhe (Format v2, tests/handoff.test.mjs).
const toThousandths = (cells) => Object.fromEntries(Object.entries(cells).map(([k, strokes]) => [k, strokes.map((st) => st.map(([x, y]) => [Math.round(x * 1000) / 1000 || 0, Math.round(y * 1000) / 1000 || 0]))]));

test('Mitnehmen-Link bringt Striche, Text und Einstellungen zurück', async () => {
  const cells = fakeCells();
  const text = 'Grüße „aus“ Beesten – 100 € & mehr!\nZweite Zeile.';
  const link = await handoffLink({ cells, text, settings: SETTINGS }, 'https://example.org/handschrift/');
  assert.match(link, /^https:\/\/example\.org\/handschrift\/#gn2=[A-Za-z0-9_-]+$/);
  const back = await readHandoff(link.slice(link.indexOf('#')));
  assert.deepEqual(back.cells, toThousandths(cells));
  assert.equal(back.text, text);
  assert.deepEqual(back.settings, SETTINGS);
});

test('Kaputte oder fremde Links werden erkannt', async () => {
  assert.equal(await readHandoff('#setzen'), null);
  assert.equal(await readHandoff('#gn1='), null);
  await assert.rejects(readHandoff('#gn1=AAAA'), /beschädigt/);
  assert.deepEqual(unpackCells('999:1,1;x:2,2'), {});
  assert.deepEqual(unpackCells(packCells({})), {});
});

test('Profil übersteht Speichern und Profildatei', () => {
  const cells = fakeCells(20);
  for (const strokes of Object.values(cells)) assert.deepEqual(decodeStrokes(encodeStrokes(strokes)), strokes);
  const profile = parseProfile(JSON.stringify({ app: 'handschrift', version: 1, cells }));
  assert.deepEqual(profile.cells, cells);
  assert.throws(() => parseProfile('{"app":"anders","cells":{}}'), /keine Handschrift-Profildatei/);
});

test('Satz bricht um, verteilt auf Seiten und meldet fehlende Zeichen', () => {
  const cells = fakeCells(FIRST_PASS.length);
  const layout = setText(cells, 'Hallo Welt '.repeat(400) + '§');
  assert.ok(layout.pages.length > 1, 'mehrere Seiten');
  assert.deepEqual(layout.missing, ['§']);
  for (const page of layout.pages) {
    for (const st of page.strokes) {
      for (const [x, y] of st.points) {
        assert.ok(x >= 0 && x <= page.width && y >= 0 && y <= page.height, 'Punkt liegt auf der Seite');
      }
    }
  }
});

test('Zusatz-Durchgänge hängen hinten an, die alten Kästchen behalten ihre Nummer', () => {
  assert.equal(BASE_CELLS, 196);
  assert.equal(CELL_CHARS.length, BASE_CELLS + EXTRA_PASSES * FIRST_PASS.length);
  assert.deepEqual(CELL_CHARS.slice(0, FIRST_PASS.length), FIRST_PASS);
  assert.deepEqual(CELL_CHARS.slice(BASE_CELLS, BASE_CELLS + FIRST_PASS.length), FIRST_PASS);
  // Mehr Kästchen je Zeichen = mehr Varianten beim Setzen.
  assert.equal(glyphTable({ cells: fakeCells() }).get('b').length, 3 + EXTRA_PASSES);
});

test('Eigene Zeichen: schließen die Lücke und reisen mit Datei und Link', async () => {
  assert.ok(isCustomChar('*') && isCustomChar('§') && isCustomChar('#'));
  assert.ok(!isCustomChar('a') && !isCustomChar(' ') && !isCustomChar('\uFE0F') && !isCustomChar('ab'));
  const cells = fakeCells(FIRST_PASS.length);
  const custom = { '*': fakeCells(1)[0], ':;|': fakeCells(1)[0] };
  assert.deepEqual(setText(cells, 'a * b').missing, ['*']);
  assert.deepEqual(layoutText('a * b', glyphTable({ cells, custom }), { format: FORMATS.a4 }).missing, []);

  const profile = parseProfile(JSON.stringify({ app: 'handschrift', version: 1, cells, custom }));
  assert.deepEqual(profile.custom, { '*': custom['*'] }, 'nur gültige eigene Zeichen');

  const link = await handoffLink({ cells, custom: profile.custom, text: 'a*', settings: SETTINGS }, 'https://example.org/');
  const back = await readHandoff(link.slice(link.indexOf('#')));
  assert.deepEqual(back.custom, toThousandths(profile.custom));
  const old = await handoffLink({ cells, text: 'a', settings: SETTINGS }, 'https://example.org/');
  assert.deepEqual((await readHandoff(old.slice(old.indexOf('#')))).custom, {}, 'Links ohne eigene Zeichen (Artifact) gehen weiter');
});

// Kopie in Google Drive, nur im Speicher.
function fakeRemote(text = null) {
  return {
    text,
    writes: 0,
    async read() { return this.text; },
    async write(t) { this.text = t; this.writes++; },
  };
}
const pick = (cells, keys) => Object.fromEntries(keys.map((k) => [k, cells[k]]));
const prof = (cells, custom = {}) => ({ ...createProfile(), cells, custom });

test('Abgleich: beim ersten Anmelden bleibt alles, was schon auf dem Gerät ist', async () => {
  const all = fakeCells(10);
  const other = fakeCells(10);
  // Leere Kopie: das Gerät wird hochgeladen, lokal ändert sich nichts.
  const empty = fakeRemote();
  const first = await syncProfile({ local: prof(pick(all, [0, 1, 2])), base: null, remote: empty });
  assert.equal(first.action, 'upload');
  assert.equal(first.profile, null);
  assert.deepEqual(deserialize(empty.text).cells, pick(all, [0, 1, 2]));

  // Kopie mit anderem a (0) und zusätzlichem b (1): zwei verschiedene Handschriften. Erst fragen,
  // nichts schreiben; „zusammenlegen“: das a des Geräts bleibt, b kommt dazu.
  const remote = fakeRemote(serialize(prof({ 0: other[0], 1: other[1] }, { '*': other[5] })));
  const asked = await syncProfile({ local: prof({ 0: all[0], 4: all[4] }), base: null, remote });
  assert.equal(asked.action, 'ask');
  assert.equal(remote.writes, 0);
  const res = await syncProfile({ local: prof({ 0: all[0], 4: all[4] }), base: null, prefer: 'merge', remote });
  assert.equal(res.action, 'merge');
  assert.deepEqual(res.profile.cells, { 0: all[0], 1: other[1], 4: all[4] });
  assert.deepEqual(res.profile.custom, { '*': other[5] });
  assert.deepEqual(deserialize(remote.text).cells, res.profile.cells, 'Kopie hat danach dasselbe');
  assert.equal(res.base, fingerprint(res.profile));

  // Neues Gerät ohne Handschrift (oder Safari hat aufgeräumt): alles aus der Kopie.
  const restore = await syncProfile({ local: prof({}), base: null, remote });
  assert.equal(restore.action, 'download');
  assert.deepEqual(restore.profile.cells, res.profile.cells);
});

// Wie eine ältere Fassung der App, die vom letzten Abgleich nur den Fingerabdruck aufhob (basePrint).
test('Abgleich danach: nur die geänderte Seite zählt', async () => {
  const c = fakeCells(10);
  const start = prof(pick(c, [0, 1, 2]));
  const remote = fakeRemote(serialize(start));
  const base = fingerprint(start);

  const same = await syncProfile({ local: start, basePrint: base, remote });
  assert.equal(same.action, 'same');
  assert.equal(remote.writes, 0);

  // Hier weitergeschrieben: hochladen.
  const more = prof(pick(c, [0, 1, 2, 3]));
  const up = await syncProfile({ local: more, basePrint: base, remote });
  assert.equal(up.action, 'upload');
  assert.deepEqual(deserialize(remote.text).cells, more.cells);

  // Auf dem anderen Gerät gelöscht, hier unverändert: Löschen kommt an.
  const cleared = fakeRemote(serialize(prof({})));
  const down = await syncProfile({ local: more, basePrint: up.base, remote: cleared });
  assert.equal(down.action, 'download');
  assert.deepEqual(down.profile.cells, {});

  // Beide geändert, Basis unbekannt: zusammenlegen, dieses Gerät gewinnt.
  const theirs = fakeRemote(serialize(prof({ ...pick(c, [0, 1, 2, 3]), 1: c[9], 5: c[5] })));
  const mine = prof({ ...pick(c, [0, 1, 2, 3]), 1: c[8], 6: c[6] });
  const both = await syncProfile({ local: mine, basePrint: up.base, remote: theirs });
  assert.equal(both.action, 'merge');
  assert.deepEqual(both.profile.cells, { ...pick(c, [0, 2, 3, 5, 6]), 1: c[8] });
});

test('Kopie: gleicher Inhalt gibt gleichen Text, fremde Dateien werden abgelehnt', () => {
  const c = fakeCells(5);
  const a = prof({ 3: c[3], 0: c[0], 12: c[1] }, { '§': c[2], '*': c[4] });
  const b = prof({ 0: c[0], 12: c[1], 3: c[3] }, { '*': c[4], '§': c[2] });
  assert.equal(serialize(a), serialize(b));
  assert.equal(fingerprint(a), fingerprint(b));
  assert.deepEqual(deserialize(serialize(a)).cells, b.cells);
  assert.notEqual(fingerprint(a), fingerprint(prof({ 0: c[0] })));
  assert.deepEqual(mergeProfiles(prof({ 0: c[0] }), prof({ 0: c[1], 1: c[1] })).cells, { 0: c[0], 1: c[1] });
  assert.throws(() => deserialize('{"app":"anders"}'), /nicht lesbar/);
});

test('LZ4 und Kugelschreiber-TPL kommen unverändert zurück', () => {
  const data = new TextEncoder().encode('Handschrift '.repeat(9000));
  assert.deepEqual(appleLz4Decompress(appleLz4Compress(data)).data, data);
  const points = [[1, 2], [3.5, 4.25], [5, 6], [7, 8.5], [9, 10]];
  const back = ballpointFromTpl(encodeBallpoint(1.5, points));
  assert.equal(back.width, 1.5);
  assert.deepEqual(back.points.slice(0, points.length), points);
});

test('.goodnotes-Datei: vollständiges ZIP mit einem Strich-Paar pro Strich', () => {
  const cells = fakeCells();
  for (const format of ['standard', 'a4']) {
    const layout = setText(cells, 'Liebe Oma, vielen Dank!', format);
    const [file] = pagesToGoodNotes(layout.pages, { format, paper: 'grid', ink: INKS.blau.rgb, layout });
    const entries = readStoredZip(file);
    for (const name of ['schema.pb', 'index.events.pb', 'index.notes.pb', 'index.attachments.pb', 'document.info.pb']) {
      assert.ok(entries.has(name), name);
    }
    const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
    // Je Strich ein Kopf- und ein Inhaltsdatensatz.
    assert.equal(decodeRecords(entries.get(notes)).length, layout.pages[0].strokes.length * 2);
    const bg = entries.get([...entries.keys()].find((n) => n.startsWith('attachments/')));
    assert.equal(new TextDecoder().decode(bg.subarray(0, 5)), '%PDF-');
  }
});

test('Protobuf: Ereignisse der Vorlage lassen sich byte-genau neu schreiben', () => {
  const events = new Uint8Array(Buffer.from(TEMPLATE_FILES['index.events.pb'], 'base64'));
  for (const rec of decodeRecords(events)) {
    assert.deepEqual(new ProtoWriter().fields(decodeMessage(rec)).result(), rec);
  }
});

test('.goodnotes-Datei: Papier aus unserem PDF, nicht Goodnotes\' eingebautes Punktraster', () => {
  const latin1 = (b) => new TextDecoder('latin1').decode(b);
  const str = (fields, n) => (first(fields, n) ? new TextDecoder().decode(first(fields, n)) : undefined);
  const layout = setText(fakeCells(), 'Liniert soll liniert bleiben');
  const attachments = new Set();
  for (const format of ['standard', 'a4']) {
    for (const paper of ['lined', 'grid', 'blank']) {
      const [file] = pagesToGoodNotes(layout.pages, { format, paper, ink: INKS.blau.rgb, layout });
      const entries = readStoredZip(file);
      const name = [...entries.keys()].find((n) => n.startsWith('attachments/'));
      const id = name.slice('attachments/'.length);
      const bg = entries.get(name);
      attachments.add(id);
      assert.notEqual(id, ATTACHMENT_UUID, 'eigene Anhang-UUID');
      assert.ok(entries.has(`search/${id}`));
      // Nirgends mehr die alte UUID oder der Name der eingebauten Vorlage
      for (const [entry, bytes] of entries) {
        if (entry.startsWith('attachments/') || entry === 'thumbnail.jpg') continue;
        assert.ok(!latin1(bytes).includes(ATTACHMENT_UUID), `${entry}: alte Anhang-UUID`);
        assert.ok(!latin1(bytes).includes(BUILTIN_PAPER), `${entry}: Name des Punktpapiers`);
      }
      assert.ok(latin1(entries.get('index.attachments.pb')).includes(`attachments/${id}`));
      assert.ok(latin1(entries.get('index.search.pb')).includes(`search/${id}`));
      // Ereignisse: Anhang mit echter Größe, Seitenpapier zeigt auf unseren Anhang
      const events = decodeRecords(entries.get('index.events.pb')).map(decodeMessage);
      const inner = (n) => events.filter((r) => first(r, n)).map((r) => decodeMessage(first(r, n)));
      const added = inner(6).find((m) => str(m, 1) === id);
      assert.equal(first(added, 5), BigInt(bg.length));
      const papers = inner(2).filter((m) => str(m, 4) === id);
      assert.equal(papers.length, 1);
      assert.equal(first(papers[0], 9), undefined);
      // Unser PDF trägt das gewählte Papier: Linien nur bei liniert und kariert
      const lines = (latin1(bg).match(/ l S/g) ?? []).length;
      if (paper === 'blank') assert.equal(lines, 0);
      else assert.ok(lines > 10, `${format}/${paper}: ${lines} Linien`);
    }
  }
  assert.equal(attachments.size, 6, 'jede Datei eine neue Anhang-UUID');
});

test('PDF hat eine Seite pro gesetzter Seite', () => {
  const layout = setText(fakeCells(), 'Wort '.repeat(900));
  const pdf = new TextDecoder('latin1').decode(pagesToPdf(layout.pages, { paper: 'lined', ink: INKS.schwarz.rgb, layout }));
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.includes(`/Count ${layout.pages.length}`));
  assert.ok(pdf.trimEnd().endsWith('%%EOF'));
});

test('Versionen sind aktuell: jede Datei trägt den Hash ihres Inhalts (sonst node tools/version.mjs)', async () => {
  const { files } = await plan();
  const stale = files.filter((f) => f.before !== f.after).map((f) => f.path);
  assert.deepEqual(stale, [], `veraltet: ${stale.join(', ')}. node tools/version.mjs ausführen`);
});

test('Import Map und Datei stimmen überein, jeder Import und jedes Stylesheet hat seine Version', async () => {
  const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8);
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const modules = await moduleList();
  const files = new Map(modules.map((p) => [p, read(p)]));
  const versions = moduleVersions(files);
  const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g;
  // Ein Modul ohne Importe: Hash über Pfad und Inhalt, unabhängig vom Werkzeug nachgerechnet
  const leaf = [...files].find(([, code]) => ![...code.matchAll(IMPORT)].length);
  assert.equal(versions.get(leaf[0]), sha(`${leaf[0]}\n${leaf[1]}\n`), leaf[0]);
  const check = (code, dir, where) => {
    for (const [, spec] of code.matchAll(IMPORT)) {
      const [path, query] = spec.split('?');
      const target = posix.normalize(posix.join(dir, path));
      assert.equal(query, `v=${versions.get(target)}`, `${where}: Import ${spec}`);
    }
  };
  for (const [path, code] of files) check(code, posix.dirname(path), path);
  for (const page of await pageList()) {
    const html = read(page);
    const dir = posix.dirname(page);
    for (const [, href, v] of html.matchAll(/<link rel="stylesheet" href="([^"?]+)\?v=([^"]+)">/g)) {
      assert.equal(v, sha(readFileSync(new URL(`../${posix.join(dir, href)}`, import.meta.url))), `${page}: ${href}`);
    }
    assert.ok(!/<link rel="stylesheet" href="(?![a-z]+:)[^"?]+">/.test(html), `${page}: Stylesheet ohne Version`);
    if (!/<script\b[^>]*type="module"/.test(html)) continue;
    const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports;
    assert.deepEqual(Object.keys(map).map((k) => posix.normalize(posix.join(dir, k))).sort(), modules, `${page}: alle Module in der Import Map`);
    for (const [key, value] of Object.entries(map)) assert.equal(value, `${key}?v=${versions.get(posix.normalize(posix.join(dir, key)))}`, `${page}: ${key}`);
    for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!/type="module"/.test(attrs)) continue;
      const src = /src="([^"]+)"/.exec(attrs)?.[1];
      if (src) {
        const [path, query] = src.split('?');
        assert.equal(query, `v=${versions.get(posix.normalize(posix.join(dir, path)))}`, `${page}: ${src}`);
      } else check(body, dir, page);
    }
  }
});

test('Version eines Moduls folgt seinem Inhalt und dem aller Module, die es lädt', () => {
  const tree = (c = 'export const c = 1;', a = "import { b } from './b.js';") => new Map([
    ['src/a.js', a], ['src/b.js', "export { c as b } from './c.js?v=alt';"], ['src/c.js', c],
    ['src/x.js', "import './y.js'; export const x = 1;"], ['src/y.js', "import('./x.js'); export const y = 2;"],
  ]);
  const before = moduleVersions(tree());
  const changedLeaf = moduleVersions(tree('export const c = 2;'));
  for (const f of ['src/a.js', 'src/b.js', 'src/c.js']) assert.notEqual(changedLeaf.get(f), before.get(f), `${f} lädt c.js mit`);
  assert.equal(changedLeaf.get('src/x.js'), before.get('src/x.js'), 'unabhängige Module bleiben im Cache');
  const changedTop = moduleVersions(tree(undefined, "import { b } from './b.js'; // neu"));
  assert.notEqual(changedTop.get('src/a.js'), before.get('src/a.js'));
  assert.equal(changedTop.get('src/b.js'), before.get('src/b.js'), 'wer a.js nicht lädt, behält seine Version');
  // Alte ?v= im Code ändern nichts (sonst liefe das Werkzeug nie auf einen festen Stand)
  assert.equal(stripVersions("import x from './b.js?v=1234abcd';"), "import x from './b.js';");
  const versioned = new Map([...tree()].map(([p, code]) => [p, code.replace(/(\.\/\w+\.js)(?=['"])/g, '$1?v=deadbeef')]));
  assert.deepEqual(moduleVersions(versioned), before);
  // Ringe (x ↔ y) gehen, beide ändern sich mit
  assert.match(before.get('src/x.js'), /^[0-9a-f]{8}$/);
  const ring = tree();
  ring.set('src/y.js', "import('./x.js'); export const y = 3;");
  assert.notEqual(moduleVersions(ring).get('src/x.js'), before.get('src/x.js'));
  assert.throws(() => moduleVersions(new Map([['src/a.js', "import './fehlt.js';"]])), /fehlt\.js gibt es nicht/);
});

// ---------- Fertige Handschriften, Farben, Englisch ----------

test('Fertige Handschriften: jede hat alle Zeichen, mehrere Varianten und setzt ohne Lücken', async () => {
  const fonts = await loadFonts();
  assert.deepEqual(PRESETS.map((p) => p.id), ['cursive', 'elegant', 'quill', 'print', 'playful']);
  for (const preset of PRESETS) {
    const profile = presetProfile(preset.id, fonts);
    for (let i = 0; i < FIRST_PASS.length; i++) assert.ok(profile.cells[i]?.length, `${preset.id}: ${FIRST_PASS[i]}`);
    const table = glyphTable(profile, { snap: 0 });
    // Varianten unterscheiden sich, sonst sähe jedes e gleich aus
    const [a, b] = table.get('e');
    assert.notDeepEqual(a.strokes, b.strokes, `${preset.id}: Varianten verschieden`);
    assert.equal(table.get('e').length, 4, 'häufige Buchstaben vierfach');
    // Akzente und Zeichen außerhalb der festen Liste kommen aus der Schrift selbst
    const text = 'Liebe Oma, Grüße! Café, señor, garçon: 100 $ + 5 € (ca. 37 %) #1 * § @ & ?';
    const layout = layoutText(text, table, { format: FORMATS.a4, letterSpacing: 0.18 + preset.spacing, minGap: -0.06 });
    assert.deepEqual(layout.missing, [], `${preset.id}: nichts fehlt`);
    // Wie die eigene Schrift: echte Striche in der .goodnotes-Datei
    const [file] = pagesToGoodNotes(layout.pages, { format: 'standard', paper: 'lined', ink: inkRgb('#c2185b'), layout });
    const entries = readStoredZip(file);
    const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
    assert.equal(decodeRecords(entries.get(notes)).length, layout.pages[0].strokes.length * 2);
  }
  // Gleiche Eingabe, gleiche Handschrift (zwischengespeichert und reproduzierbar)
  assert.equal(presetProfile('quill', fonts), presetProfile('quill', fonts));
  assert.equal(presetProfile('gibtsnicht', fonts), null);
  assert.equal(presetById('print').id, 'print');
  assert.equal(presetById('own'), null);
});

test('Fertige Handschriften setzen nach Vorschub: Schreibschrift berührt sich, Druckschrift nicht', async () => {
  const fonts = await loadFonts();
  const width = (id, word) => {
    const preset = presetById(id);
    const table = glyphTable(presetProfile(id, fonts), { snap: 0 });
    const layout = layoutText(word, table, { format: FORMATS.a4, natural: 0, letterSpacing: 0.18 + preset.spacing, minGap: -0.06 });
    const xs = layout.pages[0].strokes.flatMap((s) => s.points.map(([x]) => x));
    return Math.max(...xs) - Math.min(...xs);
  };
  // Doppelt so viele Buchstaben sind etwa doppelt so breit: Abstand kommt aus der Schrift
  for (const preset of PRESETS) {
    const ratio = width(preset.id, 'mmmmmmmm') / width(preset.id, 'mmmm');
    assert.ok(ratio > 1.8 && ratio < 2.2, `${preset.id}: ${ratio.toFixed(2)}`);
  }
});

test('Zeilen beginnen nicht alle bündig: Einzug wandert mit der Schwankung, bleibt in den Rändern', async () => {
  const fonts = await loadFonts();
  const preset = presetById('print');
  const table = glyphTable(presetProfile('print', fonts), { snap: 0 });
  const o = (natural) => ({ format: FORMATS.a4, natural, letterSpacing: 0.18 + preset.spacing, minGap: -0.06 });
  const MM = 72 / 25.4;
  // Jede Zeile beginnt mit demselben Wort; linke Kante je Zeile in mm ab dem Rand
  const starts = (natural) => {
    const layout = layoutText(Array.from({ length: 20 }, () => 'll').join('\n'), table, o(natural));
    const lines = new Map();
    for (const st of layout.pages[0].strokes) {
      const k = Math.round((Math.min(...st.points.map(([, y]) => y)) - layout.top) / layout.lineHeight);
      lines.set(k, Math.min(lines.get(k) ?? Infinity, ...st.points.map(([x]) => x)));
    }
    return [...lines.values()].map((x) => x / MM - FORMATS.a4.margins.left);
  };
  const spread = (xs) => Math.max(...xs) - Math.min(...xs);
  assert.ok(spread(starts(0)) < 0.05, 'ohne Schwankung bündig');
  const half = starts(0.5);
  assert.ok(spread(half) > 2 && spread(half) < 6, `Standard: sichtbar versetzt (${spread(half).toFixed(1)} mm)`);
  assert.ok(spread(starts(1)) > spread(half), 'mehr Schwankung, mehr Versatz');
  assert.deepEqual(starts(0.5), half, 'gleicher Startwert, gleiche Zeilenanfänge');

  // Eingerückte Zeilen werden kürzer umbrochen: rechts nie über den Rand
  for (const natural of [0, 0.5, 1]) {
    const layout = layoutText('Ein Satz mit vielen Wörtern, der weit über die Zeile läuft. '.repeat(30), table, o(natural));
    const xs = layout.pages.flatMap((p) => p.strokes.flatMap((s) => s.points.map(([x]) => x / MM)));
    assert.ok(Math.max(...xs) <= 210 - FORMATS.a4.margins.right + 0.5, `${natural}: rechter Rand`);
    assert.ok(Math.min(...xs) >= FORMATS.a4.margins.left - 0.5, `${natural}: linker Rand`);
  }
});

test('Finger auf dem Kästchen: schnell und gerade über den Rand ist ein Wischer, sonst ein Strich', () => {
  // Schreibfläche wie am Handy mit zwei Spalten (157 × 137 px) und ein Kästchen groß (342 × 297 px)
  const small = { left: 24, top: 400, right: 181, bottom: 537 };
  const big = { left: 24, top: 400, right: 366, bottom: 697 };
  // Bahn von a nach b in n Schritten über ms Millisekunden, mit Bogen (Ausschlag quer in px)
  const path = ([x0, y0], [x1, y1], ms, bow = 0, n = 12) => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const bend = bow * Math.sin(Math.PI * t);
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    return [x0 + (x1 - x0) * t - ((y1 - y0) / len) * bend, y0 + (y1 - y0) * t + ((x1 - x0) / len) * bend, 1000 + ms * t];
  });
  // Scrollen: schnell nach oben oder unten über den Rand
  assert.equal(swipeOf(path([100, 500], [104, 330], 160), small), 'scroll');
  assert.equal(swipeOf(path([100, 450], [96, 600], 200), small), 'scroll');
  assert.equal(swipeOf(path([200, 600], [206, 330], 250), big), 'scroll');
  // Langsam, aber weit über den Rand hinaus: auch Scrollen
  assert.equal(swipeOf(path([100, 500], [100, 300], 900), small), 'scroll');
  // Strich: im Kästchen, knapp über den Rand, langsam, krumm, schräg oder zu kurz
  assert.equal(swipeOf(path([100, 420], [100, 530], 120), small), null, 'schnelles l im Kästchen');
  assert.equal(swipeOf(path([100, 430], [100, 542], 150), small), null, '5 px über den Rand');
  assert.equal(swipeOf(path([100, 463], [100, 547], 120), small), null, 'schneller p-Stamm, 10 px unter das Kästchen');
  assert.equal(swipeOf(path([100, 430], [100, 560], 150), small), 'scroll', 'schnell 23 px über den Rand');
  assert.equal(swipeOf(path([100, 430], [100, 555], 700), small), null, 'langsam, 18 px über den Rand');
  assert.equal(swipeOf(path([100, 520], [100, 360], 150, 40), small), null, 'Bogen');
  assert.equal(swipeOf(path([40, 520], [170, 380], 150), small), null, 'schräg');
  assert.equal(swipeOf(path([100, 410], [100, 390], 50), small), null, 'zu kurz');
  // Ein Bogen wie in den Browser-Tests (harness.mjs, strokePoints) ist nie ein Wischer
  const arc = Array.from({ length: 9 }, (_, i) => [big.left + (0.2 + 0.5 * i / 8) * 342, big.top + (0.58 + 0.2 * Math.sin(Math.PI * i / 8)) * 297, 1000 + i]);
  assert.equal(swipeOf(arc, big), null);
  assert.equal(swipeOf(arc, big, { sides: true }), null);
  // Waagerecht blättert nur mit sides (ein Kästchen groß): schnell nach links über den Rand. Am
  // Handy sind daneben 24 px bis zum Bildschirmrand, 8 px darüber hinaus reichen.
  const left = path([330, 550], [10, 560], 180);
  assert.equal(swipeOf(left, big), null);
  assert.equal(swipeOf(left, big, { sides: true }), 'next');
  assert.equal(swipeOf(path([60, 550], [380, 550], 200), big, { sides: true }), 'prev');
  assert.equal(swipeOf(path([300, 550], [20, 550], 160), big, { sides: true }), null, 'nur 4 px über den Rand');
  // Querstrich eines T mitten im Kästchen, auch schnell: ein Strich
  assert.equal(swipeOf(path([110, 500], [280, 500], 120), big, { sides: true }), null);
  assert.equal(swipeOf(path([280, 500], [110, 500], 120), big, { sides: true }), null);
  // Schnell bis nah an den Rand, aber in der Schreibfläche (Bindestrich, Gleichheitszeichen): ein Strich
  assert.equal(swipeOf(path([300, 550], [60, 545], 160), big, { sides: true }), null, 'bis nah an den linken Rand');
  assert.equal(swipeOf(path([92, 560], [322, 562], 380), big, { sides: true }), null, 'von 20 % bis 87 % der Breite');
  assert.equal(swipeOf(path([75, 560], [360, 560], 250), big, { sides: true }), null, 'von 15 % bis 2 px vor den rechten Rand');
  // Langsam über den Rand: ein Strich (abgeschnitten)
  assert.equal(swipeOf(path([300, 550], [10, 545], 900), big, { sides: true }), null);
});

test('Eigene Farben: #rrggbb geht in Vorschau, PDF und GoodNotes, Unsinn fällt auf Schwarz', () => {
  assert.ok(isCustomInk('#C2185B') && isCustomInk('#000000'));
  assert.ok(!isCustomInk('blau') && !isCustomInk('#fff') && !isCustomInk('red') && !isCustomInk(null));
  assert.deepEqual(inkRgb('#ff8000'), [1, 128 / 255, 0]);
  assert.deepEqual(inkRgb('blau'), INKS.blau.rgb);
  assert.deepEqual(inkRgb('quatsch'), INKS.schwarz.rgb);
  assert.equal(inkHex('#c2185b'), '#c2185b');
  assert.equal(inkHex('schwarz'), '#1a1a1f');
  const layout = setText(fakeCells(FIRST_PASS.length), 'Farbe');
  const pdf = new TextDecoder('latin1').decode(pagesToPdf(layout.pages, { paper: 'blank', ink: inkRgb('#ff8000'), layout }));
  assert.match(pdf, /1 0\.50* 0 RG/, 'Strichfarbe im PDF');
});

test('Englisch: jeder übersetzbare Text hat eine Übersetzung', () => {
  assert.equal(lang, 'de', 'ohne Browser deutsch');
  assert.equal(tr('Seite {a} von {b}', { a: 2, b: 5 }), 'Seite 2 von 5');
  const keys = new Set();
  for (const dir of ['src', 'landing']) {
    for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
      if (!name.endsWith('.js') || name === 'i18n.js') continue;
      const code = readFileSync(new URL(`../${dir}/${name}`, import.meta.url), 'utf8');
      for (const m of code.matchAll(/\btr\(\s*(['"])((?:(?!\1)[^\\]|\\.)*)\1/g)) keys.add(m[2]);
      for (const m of code.matchAll(/\btr\(\s*\w+ === 1 \? '([^']+)' : '([^']+)'/g)) { keys.add(m[1]); keys.add(m[2]); }
    }
  }
  // Texte, die erst zur Laufzeit gewählt werden
  for (const g of CELL_GROUPS) if (!/^Zusatz /.test(g)) keys.add(g);
  for (const g of GROUPS) keys.add(g.group);
  for (const ink of Object.values(INKS)) keys.add(ink.label);
  for (const k of ['Schreibschrift', 'Elegant', 'Feder', 'Druckschrift', 'Verspielt', 'Eigene Zeichen']) keys.add(k);
  const missing = [...keys].filter((k) => !(k in EN));
  assert.deepEqual(missing, [], 'fehlende Übersetzungen in src/i18n.js');
  const unused = Object.keys(EN).filter((k) => !keys.has(k));
  assert.deepEqual(unused, [], 'Übersetzungen, die niemand mehr braucht');
  assert.ok(keys.size > 100, `${keys.size} Texte gefunden`);
});

test('Englische Seiten haben dieselben Elemente wie die deutschen (sonst findet app.js sie nicht)', () => {
  const ids = (page) => [...readFileSync(new URL(`../${page}`, import.meta.url), 'utf8').matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(ids('en/app/index.html'), ids('app/index.html'));
  assert.deepEqual(ids('en/index.html'), ids('index.html'));
  for (const page of ['en/index.html', 'en/app/index.html', 'en/privacy/index.html']) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
    assert.match(html, /<html lang="en">/, page);
  }
});

test('Impressum: von jeder Seite aus verlinkt, vollständig und nicht in Suchmaschinen', () => {
  const read = (page) => readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
  const links = {
    'index.html': 'href="impressum/"', 'app/index.html': 'href="../impressum/"', 'datenschutz/index.html': 'href="../impressum/"',
    'impressum/index.html': '<h1>Impressum</h1>', 'en/index.html': 'href="legal/"', 'en/app/index.html': 'href="../legal/"',
    'en/privacy/index.html': 'href="../legal/"', 'en/legal/index.html': '<h1>Legal notice</h1>',
    'goodnotes-text-in-handschrift/index.html': 'href="../impressum/"', 'handschrift-als-schriftart/index.html': 'href="../impressum/"',
    'en/goodnotes-text-to-handwriting/index.html': 'href="../legal/"', 'en/handwriting-font/index.html': 'href="../legal/"',
    'ki/index.html': 'href="../impressum/"', 'en/ai/index.html': 'href="../legal/"',
    'arbeitsblatt-ausfuellen-handschrift/index.html': 'href="../impressum/"', 'en/fill-in-worksheet-handwriting/index.html': 'href="../legal/"',
    'text-in-handschrift-umwandeln/index.html': 'href="../impressum/"', 'en/text-to-handwriting/index.html': 'href="../legal/"',
    'lernzettel-karteikarten-handschrift/index.html': 'href="../impressum/"', 'en/study-notes-flashcards-handwriting/index.html': 'href="../legal/"',
    'handschrift-ohne-schreiben/index.html': 'href="../impressum/"', 'en/handwriting-when-writing-is-hard/index.html': 'href="../legal/"',
  };
  for (const [page, needle] of Object.entries(links)) assert.ok(read(page).includes(needle), `${page}: Link zum Impressum`);
  for (const page of ['impressum/index.html', 'en/legal/index.html']) {
    const html = read(page);
    assert.match(html, /Louis Siebrecht<br>Auf dem Harenkamp 62<br>49586 Neuenkirchen/, `${page}: Name und ladungsfähige Anschrift`);
    assert.match(html, /mailto:siebwrite\.kontakt@gmail\.com/, `${page}: E-Mail`);
    assert.match(html, /<meta name="robots" content="noindex">/, `${page}: nicht in Suchergebnissen`);
  }
  assert.ok(!read('sitemap.xml').includes('impressum') && !read('sitemap.xml').includes('legal'), 'Impressum nicht in der Sitemap');
});
