// Prüft den Weg für KI-Agenten (Seite /ki/): Text-Link, Erzeugung ohne Browser, Vorschaubild,
// Kommandozeile, MCP-Server und das ZIP zum Herunterladen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextLink, textLink, readSeed } from '../src/textlink.js';
import { pickSettings, cleanSettings, DEFAULT_SETTINGS } from '../src/compose.js';
import { FIRST_PASS } from '../src/charset.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { decodeRecords } from '../src/goodnotes/proto.js';
import { makeHandwriting } from '../agent/make.mjs';
import { encodeJpeg, DC_LUMA, DC_CHROMA, AC_LUMA, AC_CHROMA } from '../agent/thumbnail.mjs';
import { buildAgentZip, ZIP_PATH } from '../tools/build-agent.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'agent/siebwrite.mjs');
const tempDir = () => mkdtempSync(join(tmpdir(), 'siebwrite-'));

// Eigene Handschrift zum Testen: jedes Zeichen des ersten Durchgangs ein Strich.
const PROFILE = JSON.stringify({
  app: 'handschrift',
  version: 1,
  cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]]])),
});

// Größe aus dem SOF0-Abschnitt eines JPEGs
function jpegSize(bytes) {
  for (let i = 2; i < bytes.length - 8; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xc0) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
  }
  return null;
}

// ---------- Text-Link ----------

test('Text-Link: Text und Einstellungen kommen unverändert an, auch Sonderzeichen', () => {
  const text = 'Liebe Oma,\n\nGrüße & Küsse: 1+1=2, 100 % #1 „gut“ 😀\r\nEnde';
  const link = textLink({ text, hand: 'print', paper: 'grid', ink: '#C2185B', format: 'standard' });
  assert.match(link, /^https:\/\/siebwrite\.de\/app\/#text=/);
  assert.ok(!link.includes('+'), 'Leerzeichen als %20, damit jeder den Link richtig liest');
  const back = readTextLink(link.slice(link.indexOf('#')));
  assert.equal(back.text, text.replace('\r\n', '\n'));
  assert.deepEqual(back.settings, { hand: 'print', paper: 'grid', ink: '#c2185b', format: 'standard' });
  assert.equal(textLink({ text: 'x', lang: 'en' }), 'https://siebwrite.de/en/app/#text=x');
});

test('Text-Link: von Hand gebaut, mit anderen Namen, und was kein Text-Link ist', () => {
  // So bauen Chatbots Links oft von Hand
  assert.equal(readTextLink('#text=Hallo+Welt%21').text, 'Hallo Welt!');
  assert.equal(readTextLink('#text=Grüße%20aus%20Köln').text, 'Grüße aus Köln');
  assert.equal(readTextLink('#text=100%25%20sicher%').text, '100% sicher%', 'kaputtes % bleibt stehen');
  assert.deepEqual(readTextLink('#text=Grüße%20&%20Küsse,%20Oma&hand=print'), { text: 'Grüße & Küsse, Oma', settings: { hand: 'print' } }, 'vergessenes & im Text');
  assert.equal(readTextLink('#text=').text, '');
  assert.deepEqual(readTextLink('#setzen&text=a&ink=blue&paper=kariert&hand=Print&format=goodnotes').settings,
    { ink: 'blau', paper: 'grid', hand: 'print', format: 'standard' });
  assert.equal(readTextLink('#text=a&ink=c2185b').settings.ink, '#c2185b');
  assert.deepEqual(readTextLink('#text=a&ink=glitzer&hand=comic&paper=').settings, {}, 'Unbrauchbares fällt weg');
  assert.deepEqual(readTextLink('#text=a&ink=glitzer&hand=comic&paper=').invalid, { ink: 'glitzer', hand: 'comic' }, 'und wird gemeldet');
  assert.equal(readTextLink('#text=a&hand=print').invalid, undefined);
  for (const hash of ['', '#', '#setzen', '#schreiben', '#gn1=abc', '#hand=print', 'text=a']) {
    assert.equal(readTextLink(hash), null, hash);
  }
});

test('Text-Link trägt die Mischung (seed); ohne seed oder mit Unsinn darin geht er trotzdem', async () => {
  const link = textLink({ text: 'Hallo', hand: 'print', seed: 42 });
  assert.equal(link, 'https://siebwrite.de/app/#text=Hallo&hand=print&seed=42');
  assert.deepEqual(readTextLink(link.slice(link.indexOf('#'))).settings, { hand: 'print', seed: 42 });
  assert.equal(textLink({ text: 'x', seed: 2.6 }), 'https://siebwrite.de/app/#text=x&seed=3', 'ganze Zahl wie cleanSettings');
  assert.equal(textLink({ text: 'x', seed: 'viel' }), 'https://siebwrite.de/app/#text=x', 'Unsinn fällt weg');
  // Ältere Links ohne seed: die eigene Mischung bleibt
  assert.deepEqual(readTextLink('#text=a&hand=print'), { text: 'a', settings: { hand: 'print' } });
  assert.deepEqual(readTextLink('#text=a&seed=-7').settings, { seed: -7 });
  assert.deepEqual(readTextLink('#text=a&seed=').settings, {});
  const bad = readTextLink('#text=a&seed=abc');
  assert.deepEqual(bad.settings, {});
  assert.deepEqual(bad.invalid, { seed: 'abc' }, 'gemeldet wie andere Werte');
  // Der Agent schreibt die Mischung seiner Datei in den Link
  const r = await makeHandwriting({ text: 'Hallo', hand: 'print', seed: 5, output: 'pdf' });
  assert.equal(readTextLink(r.link.slice(r.link.indexOf('#'))).settings.seed, 5);
  assert.match((await makeHandwriting({ text: 'Hallo', hand: 'print', output: 'pdf' })).link, /&seed=1$/);
  // Was der Link nicht als Mischung liest, nimmt auch die Datei nicht: sonst zeigten Datei und
  // Link verschiedene Varianten (Number() verstünde „1e3“ als 1000 und „0x10“ als 16)
  for (const seed of ['1e3', '0x10', 'Infinity', ' ', 'viel']) {
    assert.equal(readSeed(seed), null, seed);
    if (seed.trim()) await assert.rejects(makeHandwriting({ text: 'Hallo', hand: 'print', seed, output: 'pdf' }), /seed must be a number/, seed);
  }
  assert.equal(readSeed(' 12 '), 12);
  assert.equal(readSeed(-3), -3);
  assert.match((await makeHandwriting({ text: 'Hallo', hand: 'print', seed: '12', output: 'pdf' })).link, /&seed=12$/);
});

test('Einstellungen: pickSettings meldet Unbrauchbares, cleanSettings wie bisher', () => {
  assert.deepEqual(pickSettings({ hand: 'own', ink: 'BLACK', paper: 'lined' }),
    { settings: { hand: 'own', ink: 'schwarz', paper: 'lined' }, invalid: [] });
  assert.deepEqual(pickSettings({ ink: 'magenta-glitzer', format: 'legal', paper: ' ' }).invalid, ['ink', 'format']);
  const { size, hand, ...rest } = DEFAULT_SETTINGS;
  assert.deepEqual(cleanSettings({ ...DEFAULT_SETTINGS, size: 'x', hand: 'gibtsnicht', extra: 1 }), rest);
});

test('Text-Link: deutsche Namen der Handschriften und Farbwörter', () => {
  const pick = (o) => pickSettings(o).settings;
  assert.deepEqual(pick({ hand: 'Schreibschrift' }), { hand: 'cursive' });
  assert.deepEqual(pick({ hand: '„Druckschrift“' }), { hand: 'print' }, 'Anführungszeichen aus dem Chat');
  assert.deepEqual(pick({ hand: 'Feder' }), { hand: 'quill' });
  assert.deepEqual(pick({ hand: 'Füller' }), { hand: 'quill' });
  assert.deepEqual(pick({ hand: 'verspielt' }), { hand: 'playful' });
  assert.deepEqual(pick({ hand: 'Meine Handschrift' }), { hand: 'own' });
  assert.deepEqual(pick({ paper: 'Liniert breit', format: 'DIN A5' }), { paper: 'lined', format: 'a5' }, 'Leerzeichen wie -');
  assert.deepEqual(pick({ paper: 'liniert_schmal' }), { paper: 'narrow' });
  for (const [word, hex] of [['rot', '#c62828'], ['Red', '#c62828'], ['grün', '#2e7d32'], ['gruen', '#2e7d32'], ['lila', '#6a1b9a'], ['purple', '#6a1b9a'], ['orange', '#e65100'], ['rosa', '#c2185b'], ['braun', '#5d4037'], ['türkis', '#00838f']]) {
    assert.deepEqual(pick({ ink: word }), { ink: hex }, word);
  }
  assert.deepEqual(readTextLink('#text=Korrektur&hand=schreibschrift&ink=rot&paper=kariert').settings, { hand: 'cursive', ink: '#c62828', paper: 'grid' });
});

test('Text-Link: deutsche Namen der Teile; unbekannte Teile werden gemeldet, nicht mitgeschrieben', () => {
  // So wirbt die App: Handschrift, Papier, Farbe, Format
  assert.deepEqual(readTextLink('#text=Hi&farbe=rot'), { text: 'Hi', settings: { ink: '#c62828' } });
  assert.deepEqual(readTextLink('#Text=Hallo&Handschrift=Schreibschrift&Papier=Kariert&Farbe=Grün&Format=A5').settings,
    { hand: 'cursive', paper: 'grid', ink: '#2e7d32', format: 'a5' });
  assert.deepEqual(readTextLink('#text=Hi&color=rot&font=print&page_size=a3').settings, { hand: 'print', ink: '#c62828', format: 'a3' });
  // Was die App nicht kennt: nicht aufs Blatt, sondern in unknown für die Meldung
  assert.deepEqual(readTextLink('#text=Hallo&stift=rot&lang=de'), { text: 'Hallo', settings: {}, unknown: { stift: 'rot', lang: 'de' } });
  assert.deepEqual(readTextLink('#groesse=4&text=Hallo').unknown, { groesse: '4' }, 'auch vor dem Text');
  // Ein vergessenes & im Text bleibt Text
  for (const text of ['Tom & Jerry', 'Q&A', 'Fragen&Antworten', 'Grüße & Küsse=Liebe Oma']) {
    const r = readTextLink(`#text=${text.replace(/ /g, '%20')}&hand=print`);
    assert.equal(r.text, text);
    assert.equal(r.unknown, undefined, text);
  }
});

test('Link-Vorlagen für Chatbots nennen die Satzzeichen, die encodeURIComponent am Ende stehen lässt', () => {
  // Chatbots kodieren wie encodeURIComponent: „!“ und „.“ blieben stehen und fielen beim Verlinken weg
  const autolink = (url) => url.replace(/[?!.,:;*_~]+$/, '');
  const byHand = `https://siebwrite.de/app/#text=${encodeURIComponent('Frohe Weihnachten!')}`;
  assert.notEqual(autolink(byHand), byHand);
  for (const file of ['ki/index.html', 'en/ai/index.html', 'llms.txt', 'agent/SKILL.md']) {
    const doc = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const code of ['%2E', '%21', '%3F']) assert.ok(doc.includes(code), `${file}: ${code}`);
  }
  const fixed = byHand.replace(/!$/, '%21');
  assert.equal(autolink(fixed), fixed);
  assert.equal(readTextLink(fixed.slice(fixed.indexOf('#'))).text, 'Frohe Weihnachten!');
});

test('Text-Link: Punkt am Ende übersteht Chat-Programme, die ihn abschneiden', () => {
  // GitHub-Markdown (Autolinks) und viele Messenger zählen . , : ; ! ? * _ ~ am Ende nicht zum Link
  const autolink = (url) => url.replace(/[?!.,:;*_~]+$/, '');
  for (const text of ['Frohe Weihnachten.', 'Ende_', 'Wirklich?!', 'Stern*', 'Fertig...', 'Hallo']) {
    for (const choices of [{}, { hand: 'print' }]) {
      const link = textLink({ text, ...choices });
      assert.equal(autolink(link), link, `${link} endet nicht mit Satzzeichen`);
      assert.equal(readTextLink(link.slice(link.indexOf('#'))).text, text);
    }
  }
  assert.equal(textLink({ text: 'Frohe Weihnachten.' }), 'https://siebwrite.de/app/#text=Frohe%20Weihnachten%2E');
  assert.equal(textLink({ text: 'a.b' }), 'https://siebwrite.de/app/#text=a.b', 'nur am Ende');
});

// ---------- Erzeugung ohne Browser ----------

test('Agent: .goodnotes wie aus der App, mit Vorschaubild, eine Datei pro Seite', async () => {
  const r = await makeHandwriting({ text: 'Liebe Oma, vielen Dank!', hand: 'cursive' });
  assert.equal(r.files.length, 1);
  assert.equal(r.pages, 1);
  assert.deepEqual(r.missing, []);
  assert.equal(r.files[0].name, 'Handschrift - Liebe Oma vielen.goodnotes');
  assert.deepEqual(r.settings, { hand: 'cursive', paper: 'lined', ink: 'blau', format: 'a4', seed: 1, size: 3.2, pen: 0.35, spacing: 8.7 });
  const entries = readStoredZip(r.files[0].bytes);
  for (const name of ['schema.pb', 'index.events.pb', 'index.notes.pb', 'index.attachments.pb', 'document.info.pb', 'thumbnail.jpg']) {
    assert.ok(entries.has(name), name);
  }
  const notes = [...entries.keys()].find((n) => n.startsWith('notes/'));
  assert.ok(decodeRecords(entries.get(notes)).length > 20, 'Striche');
  const jpg = entries.get('thumbnail.jpg');
  assert.deepEqual([...jpg.subarray(0, 2), ...jpg.subarray(-2)], [0xff, 0xd8, 0xff, 0xd9]);
  assert.deepEqual(jpegSize(jpg), { width: 360, height: 509 }, 'A4 wie in der App: 360 px breit');

  const long = await makeHandwriting({ text: 'Wort '.repeat(400), hand: 'print', format: 'standard', lang: 'en' });
  assert.ok(long.files.length > 1);
  assert.equal(long.files.length, long.pages);
  assert.equal(long.files[1].name, 'Handwriting - Wort Wort Wort (Page 2).goodnotes');

  const pdf = await makeHandwriting({ text: 'Hallo', hand: 'print', output: 'pdf', name: 'Brief' });
  assert.equal(pdf.files[0].name, 'Brief.pdf');
  assert.equal(new TextDecoder().decode(pdf.files[0].bytes.subarray(0, 5)), '%PDF-');
});

test('Agent: SVG für Stiftplotter (R39), je Seite eine Datei, Gruppen in der Sprache, Grenze der Seitenzahl', async () => {
  const one = await makeHandwriting({ text: 'Grüße aus Köln', hand: 'print', output: 'svg' });
  assert.deepEqual(one.files.map((f) => f.name), ['Handschrift - Gruesse aus Koeln.svg']);
  const svg = new TextDecoder().decode(one.files[0].bytes);
  assert.match(svg, /width="210mm" height="297mm"/);
  assert.match(svg, /<title>Handschrift - Grüße aus Köln<\/title>/);
  assert.match(svg, /<g id="paper" [^>]*>\n<title>Papier<\/title>/);
  assert.match(svg, /<g id="handwriting" [^>]*>\n<title>Handschrift<\/title>/);
  const two = await makeHandwriting({ text: 'Wort '.repeat(400), hand: 'print', output: 'svg', lang: 'en', paper: 'blank', format: 'standard' });
  assert.ok(two.pages > 1);
  assert.deepEqual(two.files.map((f) => f.name), Array.from({ length: two.pages }, (_, i) => `Handwriting - Wort Wort Wort (Page ${i + 1}).svg`));
  const en = new TextDecoder().decode(two.files[1].bytes);
  assert.doesNotMatch(en, /id="paper"/, 'leeres Papier: keine Linien');
  assert.match(en, /<title>Handwriting<\/title>/);
  await assert.rejects(makeHandwriting({ text: 'Wort '.repeat(400), hand: 'print', output: 'svg', maxPages: 1 }), /that is \d+ \.svg files \(more than 1\)/);
});

test('Agent: eigene Handschrift aus der Profildatei, fehlende Zeichen werden gemeldet, Fehler verständlich', async () => {
  const r = await makeHandwriting({ text: 'Hallo ✓ Welt', profile: PROFILE });
  assert.equal(r.settings.hand, 'own');
  assert.deepEqual(r.missing, ['✓']);
  assert.equal((await makeHandwriting({ text: 'Hallo', profile: PROFILE, hand: 'quill' })).settings.hand, 'quill', 'genannte fertige Handschrift gewinnt');
  await assert.rejects(makeHandwriting({ text: 'x', hand: 'own' }), /Handschrift-Profil\.json/);
  await assert.rejects(makeHandwriting({ text: 'x', profile: '{"app":"anders"}' }), /not a Siebwrite handwriting file/);
  await assert.rejects(makeHandwriting({ text: 'x', profile: { app: 'handschrift', version: 1, cells: {} } }), /empty/);
  await assert.rejects(makeHandwriting({ text: '  \n' }), /empty/);
  await assert.rejects(makeHandwriting({ text: 'x', ink: 'glitzer', format: 'legal' }), /Unknown ink "glitzer".*Unknown format "legal"/);
  await assert.rejects(makeHandwriting({ text: 'x', output: 'docx' }), /goodnotes, pdf or svg/);
});

test('Agent: Einstellungen aus der Profildatei sind die Grundlage, Größe, Stift und Abstand lassen sich setzen', async () => {
  // So schreibt die App beim Sichern (src/app.js exportProfile)
  const saved = { ...JSON.parse(PROFILE), settings: { format: 'a5', paper: 'grid', ink: '#c62828', size: 4.1, lines: 11, letters: 0.2, words: 1.1, natural: 0.3, pen: 0.5, seed: 42, hand: 'cursive' } };
  const r = await makeHandwriting({ text: 'Hallo', profile: saved, output: 'pdf' });
  // Karo rastet wie in der App ein (R24): 11 mm aus der Datei werden 10 mm
  assert.deepEqual(r.settings, { hand: 'own', paper: 'grid', ink: '#c62828', format: 'a5', seed: 42, size: 4.1, pen: 0.5, spacing: 10 }, 'die Profildatei bringt die eigene Handschrift, nicht die zuletzt gewählte');
  assert.match(r.link, /&paper=grid&ink=%23c62828&format=a5&seed=42$/);
  // Genanntes gilt davor; anderes Papier nimmt die Größe mit wie in der App
  const narrow = await makeHandwriting({ text: 'Hallo', profile: saved, paper: 'narrow', seed: 3, output: 'pdf' });
  assert.deepEqual([narrow.settings.paper, narrow.settings.seed, narrow.settings.size, narrow.settings.spacing], ['narrow', 3, 2.6, 6.35]);
  const set = await makeHandwriting({ text: 'Hallo', profile: saved, size: '3,5', pen: 0.2, spacing: '13', output: 'pdf' });
  assert.deepEqual([set.settings.size, set.settings.pen, set.settings.spacing], [3.5, 0.2, 15], 'auf Karo rastet 13 mm auf 15 mm ein');
  assert.equal((await makeHandwriting({ text: 'Hallo', profile: saved, paper: 'blank', spacing: '13', output: 'pdf' })).settings.spacing, 13, 'leeres Papier nimmt den Abstand genau');
  // Ältere Dateien ohne Einstellungen und Unsinn darin: Standardwerte
  assert.equal((await makeHandwriting({ text: 'Hallo', profile: PROFILE, output: 'pdf' })).settings.size, 3.2);
  const junk = await makeHandwriting({ text: 'Hallo', profile: { ...saved, settings: { size: 'riesig', paper: 'gold', pen: 99 } }, output: 'pdf' });
  assert.deepEqual([junk.settings.size, junk.settings.paper, junk.settings.pen], [3.2, 'lined', 0.9]);
  // Die Datei wird anders, wenn sich die Größe ändert
  const big = await makeHandwriting({ text: 'Hallo Welt', hand: 'print', size: 6, output: 'pdf' });
  const small = await makeHandwriting({ text: 'Hallo Welt', hand: 'print', size: 2, output: 'pdf' });
  assert.ok(!Buffer.from(big.files[0].bytes).equals(Buffer.from(small.files[0].bytes)));
  // Fehler verständlich
  await assert.rejects(makeHandwriting({ text: 'x', hand: 'print', size: 9 }), /size must be a number from 2 to 6/);
  await assert.rejects(makeHandwriting({ text: 'x', hand: 'print', pen: 'dick' }), /pen must be a number from 0\.15 to 0\.9/);
  // Zahlen, wie Menschen sie tippen: ohne Null vorn, mit Punkt hinten, mit Komma
  const typed = await makeHandwriting({ text: 'x', hand: 'print', pen: '.3', size: '3.', output: 'pdf' });
  assert.deepEqual([typed.settings.pen, typed.settings.size], [0.3, 3]);
  assert.equal((await makeHandwriting({ text: 'x', hand: 'print', pen: ',5', output: 'pdf' })).settings.pen, 0.5);
  for (const pen of ['.', ',', '1e-1', '0x1', '-0.3']) {
    await assert.rejects(makeHandwriting({ text: 'x', hand: 'print', pen }), /pen must be a number from 0\.15 to 0\.9/, pen);
  }
  await assert.rejects(makeHandwriting({ text: 'x', hand: 'print', spacing: 10 }), /spacing only works on grid and blank paper; lined paper/);
  assert.equal((await makeHandwriting({ text: 'x', hand: 'print', paper: 'blank', spacing: 10, output: 'pdf' })).settings.spacing, 10);
});

test('Agent: Abbruch zwischen den Seiten', async () => {
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(makeHandwriting({ text: 'Hallo', hand: 'print', signal: stop.signal }), (e) => e.constructor.name === 'Cancelled');
  // Mitten im Erzeugen: nach der ersten Seite
  const later = new AbortController();
  const run = makeHandwriting({ text: 'Wort '.repeat(1500), hand: 'print', signal: later.signal });
  setImmediate(() => setImmediate(() => later.abort()));
  await assert.rejects(run, (e) => e.constructor.name === 'Cancelled');
});

test('Vorschaubild: JPEG mit den Standard-Tabellen der Norm', () => {
  for (const t of [DC_LUMA, DC_CHROMA, AC_LUMA, AC_CHROMA]) {
    assert.equal(t.bits.reduce((a, b) => a + b, 0), t.vals.length);
    assert.equal(new Set(t.vals).size, t.vals.length);
  }
  const jpg = encodeJpeg({ width: 13, height: 9, rgb: new Float32Array(13 * 9 * 3).fill(0.5) });
  assert.deepEqual([...jpg.subarray(0, 2), ...jpg.subarray(-2)], [0xff, 0xd8, 0xff, 0xd9]);
  assert.deepEqual(jpegSize(jpg), { width: 13, height: 9 });
});

// ---------- Kommandozeile und MCP ----------

test('Kommandozeile: speichert Dateien, gibt Links aus, meldet Fehler mit Exit-Code 1', async () => {
  const dir = tempDir();
  try {
    const r = JSON.parse(execFileSync(process.execPath, [CLI, '--text', 'Hallo Welt', '--hand', 'quill', '--out', dir, '--json'], { encoding: 'utf8' }));
    assert.equal(r.ok, true);
    assert.ok(existsSync(r.files[0]) && r.files[0].startsWith(dir));
    assert.equal(r.link, 'https://siebwrite.de/app/#text=Hallo%20Welt&hand=quill&paper=lined&ink=blau&format=a4&seed=1');
    // Größe, Stift, Abstand; ein langer Text bekommt im JSON keinen Link (der kostet nur Kontext)
    const long = JSON.parse(execFileSync(process.execPath, [CLI, '-t', 'Langer Text '.repeat(300), '--hand', 'print', '--paper', 'grid', '--size', '4', '--pen', '0.5', '--spacing', '12', '--pdf', '-o', dir, '--json'], { encoding: 'utf8' }));
    assert.deepEqual([long.settings.size, long.settings.pen, long.settings.spacing], [4, 0.5, 10], 'Karo rastet ein');
    assert.equal(long.link, null);
    // linkOmitted nennt die Schalter, mit denen --link genau diesen Link ausgibt
    const linkFor = (omitted, text) => {
      const [, length, options] = /^The link would have (\d+) characters, too long to be useful\. To get it anyway, run with the same text and only these options: (--link .+)$/.exec(omitted);
      const link = execFileSync(process.execPath, [CLI, '-t', text, ...options.split(' ')], { encoding: 'utf8' }).trim();
      assert.equal(link.length, Number(length));
      return { link, options };
    };
    const longText = 'Langer Text '.repeat(300);
    const again = linkFor(long.linkOmitted, longText);
    assert.equal(again.options, '--link --hand=print --paper=grid --ink=blau --format=a4 --seed=1');
    assert.equal(again.link, (await makeHandwriting({ text: longText, hand: 'print', paper: 'grid', output: 'pdf' })).link);
    // Mit Profildatei: Papier, Farbe, Format und Mischung aus der Datei; englisch, Zeilenenden von Windows
    const saved = { ...JSON.parse(PROFILE), settings: { format: 'a5', paper: 'grid', ink: '#1e3a9b', seed: -3 } };
    writeFileSync(join(dir, 'saved.json'), JSON.stringify(saved));
    const crlf = 'Zeile mit Windows-Ende\r\n'.repeat(120);
    const fromFile = JSON.parse(execFileSync(process.execPath, [CLI, '-t', crlf, '-p', join(dir, 'saved.json'), '--lang', 'en', '--pdf', '-o', dir, '--json'], { encoding: 'utf8' }));
    const same = linkFor(fromFile.linkOmitted, crlf);
    assert.equal(same.options, '--link --hand=own --paper=grid --ink=#1e3a9b --format=a5 --seed=-3 --lang=en');
    assert.equal(same.link, (await makeHandwriting({ text: crlf, profile: saved, lang: 'en', output: 'pdf' })).link);
    assert.throws(() => execFileSync(process.execPath, [CLI, '-t', 'Hallo', '--size', '1', '-o', dir], { encoding: 'utf8', stdio: 'pipe' }), (e) => {
      assert.equal(e.status, 1);
      assert.match(e.stderr, /size must be a number from 2 to 6 \(x-height in mm\)/);
      return true;
    });
    assert.equal(execFileSync(process.execPath, [CLI, '--link', '-t', 'Hallo Welt', '--hand', 'print'], { encoding: 'utf8' }).trim(),
      'https://siebwrite.de/app/#text=Hallo%20Welt&hand=print');
    assert.equal(execFileSync(process.execPath, [CLI, '--link', '-t', 'Hallo', '--seed', '9'], { encoding: 'utf8' }).trim(),
      'https://siebwrite.de/app/#text=Hallo&seed=9');
    assert.match(execFileSync(process.execPath, [CLI, '--text-file', '-', '--link'], { encoding: 'utf8', input: 'Von stdin' }), /#text=Von%20stdin/);
    for (const args of [['--link', '-t', 'Hallo'], ['-t', 'Hallo', '--hand', 'print', '--pdf', '-o', dir]]) {
      assert.throws(() => execFileSync(process.execPath, [CLI, ...args, '--seed', '1e3', '--json'], { encoding: 'utf8', stdio: 'pipe' }), (e) => {
        assert.equal(e.status, 1, args.join(' '));
        assert.match(JSON.parse(e.stdout).error, /seed must be a number/);
        return true;
      });
    }
    writeFileSync(join(dir, 'p.json'), PROFILE);
    const own = JSON.parse(execFileSync(process.execPath, [CLI, '-t', 'Hallo', '-p', join(dir, 'p.json'), '--pdf', '-o', dir, '--json'], { encoding: 'utf8' }));
    assert.equal(own.settings.hand, 'own');
    assert.match(own.files[0], /\.pdf$/);
    // --svg (R39): Dateien je Seite, die Zusammenfassung nennt die Gruppe des Papiers
    const plot = execFileSync(process.execPath, [CLI, '-t', 'Hallo', '--hand', 'print', '--svg', '-o', dir], { encoding: 'utf8' });
    assert.match(plot, /^Saved 1 SVG file \(1 page\)/);
    assert.match(plot, /Handschrift - Hallo\.svg\n/);
    assert.match(plot, /Hide or delete the group "paper"/);
    assert.doesNotMatch(plot, /Into GoodNotes/);
    assert.throws(() => execFileSync(process.execPath, [CLI, '-t', 'x', '--pdf', '--svg', '--json'], { encoding: 'utf8', stdio: 'pipe' }), (e) => {
      assert.match(JSON.parse(e.stdout).error, /either --pdf or --svg/);
      return true;
    });
    assert.throws(() => execFileSync(process.execPath, [CLI, '-t', 'x', '--ink', 'glitzer', '--json'], { encoding: 'utf8', stdio: 'pipe' }), (e) => {
      assert.equal(e.status, 1);
      assert.match(JSON.parse(e.stdout).error, /Unknown ink "glitzer"/);
      return true;
    });
    // Text, der mit einem Strich beginnt (R45: ->mittig<-), nach --text, -t oder als letztes Argument
    const card = '->Frohe Weihnachten<-\nLiebe Oma';
    for (const args of [['--text', card], ['-t', card], [card], ['--', card]]) {
      const res = JSON.parse(execFileSync(process.execPath, [CLI, '--hand', 'print', '--pdf', '-o', dir, '--json', ...args], { encoding: 'utf8' }));
      assert.equal(res.ok, true, args[0]);
      assert.match(res.files[0], /Handschrift - Frohe Weihnachten Liebe( \(\d\))?\.pdf$/, args[0]);
    }
    assert.match(execFileSync(process.execPath, [CLI, '--link', '-t', '- Milch'], { encoding: 'utf8' }), /#text=%E2%80%93%20Milch/);
    // Vergessener Text bleibt ein Fehler
    assert.throws(() => execFileSync(process.execPath, [CLI, '--text', '--pdf', '--json'], { encoding: 'utf8', stdio: 'pipe' }), (e) => {
      assert.equal(e.status, 1);
      assert.match(JSON.parse(e.stdout).error, /ambiguous/);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Startet den MCP-Server, schickt Nachrichten (eine pro Zeile) und sammelt die Antworten.
async function mcp(messages, env = {}) {
  const child = spawn(process.execPath, [CLI, 'mcp'], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
  child.stdin.end();
  await new Promise((res) => child.on('close', res));
  return out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

test('MCP-Server: Handshake, Werkzeuge, Aufrufe und Fehler nach Protokoll', async () => {
  const dir = tempDir();
  try {
    writeFileSync(join(dir, 'p.json'), PROFILE);
    const call = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
    const replies = await mcp([
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      call(3, 'handwriting_link', { text: 'Hallo Welt', hand: 'print', lang: 'en', seed: 4 }),
      call(4, 'create_handwriting', { text: 'Hallo Welt', hand: 'elegant', out_dir: dir }),
      call(5, 'create_handwriting', { text: 'Hallo', out_dir: dir }),
      call(6, 'create_handwriting', { text: 'x', ink: 'glitzer', out_dir: dir }),
      { jsonrpc: '2.0', id: 7, method: 'ping' },
      { jsonrpc: '2.0', id: 8, method: 'resources/list' },
      call(9, 'gibtsnicht', {}),
      call(11, 'handwriting_link', { text: 'Hi', seed: '0x10' }),
      call(12, 'create_handwriting', { text: 'Hi', hand: 'print', seed: '1e3', out_dir: dir }),
      { jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
    ], { SIEBWRITE_PROFILE: join(dir, 'p.json') });
    const r = Object.fromEntries(replies.map((m) => [m.id, m]));
    assert.equal(replies.length, 12, 'auf Benachrichtigungen keine Antwort');
    assert.equal(r[1].result.protocolVersion, '2025-06-18');
    assert.equal(r[1].result.serverInfo.name, 'siebwrite');
    assert.ok(r[1].result.capabilities.tools);
    assert.deepEqual(r[2].result.tools.map((t) => t.name), ['create_handwriting', 'handwriting_link']);
    for (const t of r[2].result.tools) assert.deepEqual(t.inputSchema.required, ['text']);
    assert.equal(r[3].result.content[0].text, 'https://siebwrite.de/en/app/#text=Hallo%20Welt&hand=print&seed=4');
    const saved = r[4].result.content[0].text.split('\n').find((l) => l.endsWith('.goodnotes'));
    assert.ok(saved.startsWith(dir) && existsSync(saved), saved);
    assert.match(r[5].result.content[0].text, /handwriting own/, 'SIEBWRITE_PROFILE gilt, wenn keine Handschrift genannt ist');
    assert.equal(r[6].result.isError, true);
    assert.match(r[6].result.content[0].text, /Unknown ink "glitzer"/);
    assert.deepEqual(r[7].result, {});
    assert.equal(r[8].error.code, -32601);
    assert.equal(r[9].error.code, -32602);
    assert.equal(r[10].result.protocolVersion, '2025-11-25', 'unbekannte Version: unsere neueste');
    for (const id of [11, 12]) {
      assert.equal(r[id].result.isError, true, `Mischung „0x10“ bzw. „1e3“ wird gemeldet (${id})`);
      assert.match(r[id].result.content[0].text, /seed must be a number/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP-Server: beantwortet ping, während ein Werkzeug läuft; Abbruch schreibt keine Dateien', async () => {
  const dir = tempDir();
  const child = spawn(process.execPath, [CLI, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = [];
  let buffer = '';
  const waiters = [];
  child.stdout.on('data', (d) => {
    buffer += d;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const l of lines.filter(Boolean)) replies.push(JSON.parse(l));
    for (const w of waiters.splice(0)) w();
  });
  const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
  const replyTo = async (id) => {
    while (!replies.some((r) => r.id === id)) await new Promise((res) => waiters.push(res));
    return replies.find((r) => r.id === id);
  };
  try {
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
    await replyTo(1);
    // Ein langer Text: viele Seiten, jede braucht ihre Zeit
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_handwriting', arguments: { text: 'Liebe Oma, danke für alles. '.repeat(1200), hand: 'print', out_dir: dir, max_pages: 100 } } });
    send({ jsonrpc: '2.0', id: 3, method: 'ping' });
    assert.deepEqual((await replyTo(3)).result, {}, 'ping kommt, bevor das Werkzeug fertig ist');
    assert.equal(replies.some((r) => r.id === 2), false, 'das Werkzeug läuft noch');
    send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2, reason: 'Nutzer hat abgebrochen' } });
    // Danach geht es normal weiter: ein kurzer Aufruf bekommt seine Antwort
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'handwriting_link', arguments: { text: 'Hallo' } } });
    assert.equal((await replyTo(4)).result.content[0].text, 'https://siebwrite.de/app/#text=Hallo');
    child.stdin.end();
    await new Promise((res) => child.on('close', res));
    assert.equal(replies.some((r) => r.id === 2), false, 'auf einen abgebrochenen Aufruf keine Antwort');
    assert.deepEqual(readdirSync(dir), [], 'keine Dateien');
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Paket zum Herunterladen ----------

test('Die Seiten „Mit KI“ nennen die Größe des ZIPs, auf 10 % genau', () => {
  const kb = readFileSync(join(ROOT, ZIP_PATH)).length / 1024;
  for (const page of ['ki/index.html', 'en/ai/index.html']) {
    const said = Number(/siebwrite-skill\.zip<\/a> \((\d+) KB\)/.exec(readFileSync(join(ROOT, page), 'utf8'))?.[1]);
    assert.ok(Math.abs(said - kb) <= kb * 0.1, `${page}: ${said} KB, das ZIP hat ${Math.round(kb)} KB`);
  }
});

test('ZIP zum Herunterladen ist aktuell (sonst node tools/build-agent.mjs) und läuft entpackt', async () => {
  // Ohne .nojekyll macht GitHub Pages aus agent/SKILL.md (Kopfzeilen!) eine HTML-Seite, und der Link auf /ki/ geht ins Leere.
  assert.ok(existsSync(join(ROOT, '.nojekyll')), '.nojekyll fehlt');
  const built = await buildAgentZip();
  assert.ok(Buffer.from(built).equals(readFileSync(join(ROOT, ZIP_PATH))), `${ZIP_PATH} ist veraltet: node tools/build-agent.mjs`);
  const dir = tempDir();
  try {
    for (const [name, bytes] of readStoredZip(built)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), bytes);
    }
    const skill = readFileSync(join(dir, 'siebwrite/SKILL.md'), 'utf8');
    const [, front] = /^---\n([\s\S]*?)\n---\n/.exec(skill);
    assert.match(front, /^name: siebwrite$/m);
    const description = /^description: (.+)$/m.exec(front)[1];
    assert.ok(description.length <= 1024, 'Beschreibung eines Skills: höchstens 1024 Zeichen');
    const out = execFileSync(process.execPath, [join(dir, 'siebwrite/agent/siebwrite.mjs'), '-t', 'Aus dem ZIP', '--json', '-o', join(dir, 'out')], { encoding: 'utf8', cwd: dir });
    assert.equal(JSON.parse(out).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
