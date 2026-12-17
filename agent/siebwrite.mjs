#!/usr/bin/env node
// Siebwrite für KI-Agenten und die Kommandozeile: Text → Handschrift als .goodnotes, PDF oder SVG.
//
//   node agent/siebwrite.mjs --text "Liebe Oma, …" --hand cursive --out .
//   node agent/siebwrite.mjs --text-file brief.txt --profile Handschrift-Profil.json --json
//   node agent/siebwrite.mjs mcp        MCP-Server über stdin/stdout (Claude Desktop, Cursor …)
//
// Nur Node.js ab Version 18, keine Pakete, kein Netz. Anleitung für Agenten: agent/SKILL.md,
// für Menschen: siebwrite.de/ki/. Texte für Agenten auf Englisch, die verstehen das überall.

import { readFile, writeFile, mkdir, stat, access, unlink } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { homedir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeHandwriting, UsageError, Cancelled, HANDS, CHOICES } from './make.mjs';
import { textLink, readSeed } from '../src/textlink.js';
import { pickSettings } from '../src/compose.js';
import { plainText } from '../src/plaintext.js';

const VERSION = '1.1.0';
globalThis.crypto ??= webcrypto; // Node 18 hat crypto noch nicht global
// Längere Links im JSON kosten Agenten nur Kontext; in Chats und auf dem Handy taugen sie kaum.
const MAX_JSON_LINK = 2000;

const HELP = `Siebwrite: turn text into handwriting as an erasable GoodNotes file or a PDF.

Usage:
  node siebwrite.mjs [options] [text]
  node siebwrite.mjs mcp                 run as an MCP server (stdio)

Text (one of):
  --text, -t "…"            the text
  --text-file, -f file.txt  read the text from a file ("-" = stdin)
  [text]                    or as the last argument

Options:
  --hand cursive            ready-made: cursive (default), elegant, quill, print, playful
  --profile, -p file.json   the user's own handwriting (Handschrift-Profil.json, exported
                            with "Sichern"/"Back up" in the app at https://siebwrite.de/app/).
                            Files from recent app versions also carry the app's settings
                            (paper, ink, size, pen, format …); they are the starting point,
                            options given here win
  --paper lined             lined (wide ruled, default), narrow (narrow ruled), grid, blank
  --ink blau                blau (default), schwarz, dunkelblau, grau, a colour word
                            (rot/red, grün/green, lila/purple …) or #rrggbb
  --format a4               a4 (default), a5, a3, letter (US Letter), standard (GoodNotes'
                            own page size), a6, a6-landscape (postcard), a7-landscape,
                            dl or c6 (envelopes)
  --size 3.2                x-height in mm, 2 to 6 (default 3.2; smaller on narrow paper)
  --pen 0.35                pen width in mm, 0.15 to 0.9
  --spacing 9               line spacing in mm, 5 to 15, on grid and blank paper only
                            (ruled paper has its own; grid snaps to 5, 10 or 15)
  --pdf                     write a PDF instead of .goodnotes files
  --svg                     write one SVG per page for pen plotters (millimetres, one
                            path per stroke, the paper lines in their own group)
  --out, -o folder          where to save (default: current folder)
  --name "…"                file name without extension
  --seed 1                  another number gives other letter variants (also in --link)
  --lang de                 de or en: file names and link language
  --max-pages 30            stop if the text needs more .goodnotes or .svg files than this
  --keep-markdown           write # * | == ~~ !! literally instead of cleaning up Markdown
  --link                    only print a siebwrite.de link that opens the text in the app
  --json                    print the result as JSON (with the link only if it is shorter
                            than 2000 characters; otherwise linkOmitted names the --link
                            options that print it anyway)

GoodNotes gets one .goodnotes file per page. Existing files are never overwritten: a
second run gets " (2)" etc. Markdown from a chat is cleaned up: **bold** loses its stars,
links keep their text, bullets become "–". Drawn as in a notebook: "# " headings (bigger,
underlined), lists with a hanging indent, indentation, ==highlight==, ~~strike~~ and
!!red!! (for corrections), ->centred<- and ->right-aligned-> lines. A "\\" before
# = ~ ! writes it literally. Characters the
handwriting does not have leave a gap of their width and are listed as "missing".`;

const expandHome = (p) => (typeof p === 'string' && /^~(?=$|[\\/])/.test(p) ? join(homedir(), p.slice(1)) : p);

async function readProfile(path) {
  const file = resolve(expandHome(path));
  let text;
  try {
    text = decodeText(await readFile(file));
  } catch {
    throw new UsageError(`Cannot read the handwriting file ${file}.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError(`${file} is not a Siebwrite handwriting file (Handschrift-Profil.json).`);
  }
}

// Textdateien von Windows: UTF-8 mit BOM, UTF-16 oder ANSI (Windows-1252). Ohne das würden
// aus ü und ß Ersatzzeichen, die dann als „fehlend“ gemeldet werden.
function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const exists = (path) => access(path).then(() => true, () => false);

// Freie Namen für den ganzen Lauf: nie überschreiben, und die Seiten eines Laufs tragen alle
// denselben Zusatz (2), (3) …, damit sie nicht mit älteren gemischt werden.
async function freeNames(dir, names) {
  for (let n = 1; n < 1000; n++) {
    const candidates = n === 1 ? names : names.map((name) => {
      const ext = extname(name);
      return `${name.slice(0, name.length - ext.length)} (${n})${ext}`;
    });
    const taken = await Promise.all(candidates.map((c) => exists(join(dir, c))));
    if (!taken.some(Boolean)) return candidates;
  }
  throw new UsageError(`Too many files with this name in ${dir}. Use another name.`);
}

// Erzeugen und speichern; Pfade absolut, damit Agenten sie weiterreichen können. Kommt der
// Abbruch (options.signal) mitten im Schreiben, verschwinden die Dateien dieses Laufs wieder.
async function create(options, outDir) {
  const result = await makeHandwriting(options);
  const dir = resolve(expandHome(outDir));
  const paths = [];
  try {
    await mkdir(dir, { recursive: true });
    const names = await freeNames(dir, result.files.map((f) => f.name));
    for (const [i, f] of result.files.entries()) {
      if (options.signal?.aborted) throw new Cancelled();
      const path = join(dir, names[i]);
      await writeFile(path, f.bytes, { flag: 'wx' });
      paths.push(path);
    }
    if (options.signal?.aborted) throw new Cancelled();
  } catch (e) {
    if (e instanceof Cancelled) {
      await Promise.all(paths.map((p) => unlink(p).catch(() => {})));
      throw e;
    }
    if (e instanceof UsageError || !e?.code) throw e;
    throw new UsageError(`Cannot save into ${dir} (${e.code}). Check that the folder exists and is writable, and that the name is not too long.`);
  }
  return { ...result, files: paths };
}

function summary(r, output) {
  const kind = output === 'pdf' ? 'PDF' : output === 'svg' ? `SVG file${r.files.length > 1 ? 's' : ''}` : `GoodNotes file${r.files.length > 1 ? 's' : ''}`;
  const lines = [
    `Saved ${r.files.length} ${kind} (${r.pages} page${r.pages > 1 ? 's' : ''}), handwriting ${r.settings.hand}, paper ${r.settings.paper}, ink ${r.settings.ink}, format ${r.settings.format}, size ${r.settings.size} mm, pen ${r.settings.pen} mm:`,
    ...r.files,
  ];
  if (r.markdownRemoved) lines.push('Markdown cleaned up (bold, links and tables removed, bullets as "–"; headings, lists, ==highlight==, ~~strike~~ and !!red!! are drawn). To write # and * literally, set keep_markdown / --keep-markdown.');
  if (r.missing.length) lines.push(`Not in this handwriting, left as a gap: ${r.missing.join(' ')}`);
  if (r.approx?.length) lines.push(`Written without accent, not in this handwriting: ${r.approx.join(' ')} (the user can add them in the app)`);
  if (output === 'goodnotes') {
    lines.push('Into GoodNotes: on a Mac open the file with GoodNotes; on iPad or iPhone tap the file, then the share button, then GoodNotes.');
  }
  if (output === 'svg') {
    lines.push('For a pen plotter: sizes are in millimetres, one path per stroke. Hide or delete the group "paper" to plot only the handwriting.');
  }
  return lines.join('\n');
}

// ---------- Kommandozeile ----------

// Im JSON nur kurze Links: Bei langen Texten wäre der Link fast die ganze Ausgabe. Wer ihn doch
// will, bekommt die Schalter, mit denen --link genau diesen Link ausgibt: --link allein nimmt nur
// genannte Einstellungen, nicht die aus der Profildatei und keine Standardwerte. Immer mit „=“,
// damit „--seed=-3“ und „--ink=#1e3a9b“ auch in der Shell heil bleiben.
function linkOptions(r, { lang, keepMarkdown }) {
  const { hand, paper, ink, format, seed } = r.settings;
  const options = ['--link', `--hand=${hand}`, `--paper=${paper}`, `--ink=${ink}`, `--format=${format}`, `--seed=${seed}`];
  if (lang === 'en') options.push('--lang=en');
  if (keepMarkdown) options.push('--keep-markdown');
  return options.join(' ');
}

function withShortLink(r, how) {
  if (r.link.length <= MAX_JSON_LINK) return r;
  return { ...r, link: null, linkOmitted: `The link would have ${r.link.length} characters, too long to be useful. To get it anyway, run with the same text and only these options: ${linkOptions(r, how)}` };
}

const CLI_OPTIONS = {
  text: { type: 'string', short: 't' },
  'text-file': { type: 'string', short: 'f' },
  hand: { type: 'string' },
  profile: { type: 'string', short: 'p' },
  paper: { type: 'string' },
  ink: { type: 'string' },
  format: { type: 'string' },
  size: { type: 'string' },
  pen: { type: 'string' },
  spacing: { type: 'string' },
  pdf: { type: 'boolean' },
  svg: { type: 'boolean' },
  out: { type: 'string', short: 'o' },
  name: { type: 'string' },
  seed: { type: 'string' },
  lang: { type: 'string' },
  'max-pages': { type: 'string' },
  'keep-markdown': { type: 'boolean' },
  link: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
};

// Text, der mit „-“ beginnt („->Frohe Weihnachten<-“, „- Milch“, „---“), hält parseArgs für eine
// Option. Was keine sein kann (nach dem Strich kein Buchstabe), wird hier zum Wert: hinter einer
// Option, die einen Wert nimmt, als „--text=…“, sonst als Text hinter „--“. „--text --pdf“ ohne
// Text meldet parseArgs weiter.
const optionLike = (arg) => /^--?[A-Za-z]/.test(arg);
function cliArgs(argv) {
  const takesValue = new Map();
  for (const [name, o] of Object.entries(CLI_OPTIONS)) {
    if (o.type !== 'string') continue;
    takesValue.set(`--${name}`, name);
    if (o.short) takesValue.set(`-${o.short}`, name);
  }
  const args = [];
  const texts = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { texts.push(...argv.slice(i + 1)); break; }
    const name = takesValue.get(arg);
    if (name && i + 1 < argv.length && !optionLike(argv[i + 1])) args.push(`--${name}=${argv[++i]}`);
    else if (optionLike(arg)) args.push(arg);
    else texts.push(arg);
  }
  return texts.length ? [...args, '--', ...texts] : args;
}

async function cli(argv) {
  const { values: v, positionals } = parseArgs({ args: cliArgs(argv), allowPositionals: true, options: CLI_OPTIONS });
  if (v.help) { console.log(HELP); return; }
  if (v.version) { console.log(VERSION); return; }

  let text = v.text;
  if (text === undefined && v['text-file'] !== undefined) {
    if (v['text-file'] === '-') {
      const chunks = [];
      for await (const c of process.stdin) chunks.push(c);
      text = decodeText(Buffer.concat(chunks));
    } else {
      try {
        text = decodeText(await readFile(resolve(expandHome(v['text-file']))));
      } catch {
        throw new UsageError(`Cannot read the text file ${v['text-file']}.`);
      }
    }
  }
  if (text === undefined && positionals.length) text = positionals.join(' ');
  if (text === undefined) throw new UsageError('No text. Use --text "…", --text-file file.txt or see --help.');

  if (v.link) {
    const { invalid } = pickSettings(v);
    if (invalid.length) throw new UsageError(invalid.map((k) => `Unknown ${k} "${v[k]}". Use ${CHOICES[k]}.`).join(' '));
    if (v.seed !== undefined && v.seed !== '' && readSeed(v.seed) === null) throw new UsageError('seed must be a number like 42.');
    const keepMarkdown = Boolean(v['keep-markdown']);
    // Wie beim Erzeugen (make.mjs): Zeilenenden vereinheitlichen, dann derselbe Link
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const link = textLink({ text: keepMarkdown ? text : plainText(text), hand: v.hand, paper: v.paper, ink: v.ink, format: v.format, seed: v.seed, lang: v.lang, keepMarkdown });
    console.log(v.json ? JSON.stringify({ ok: true, link }) : link);
    return;
  }

  if (v.pdf && v.svg) throw new UsageError('Choose either --pdf or --svg.');
  const output = v.pdf ? 'pdf' : v.svg ? 'svg' : 'goodnotes';
  const profile = v.profile ? await readProfile(v.profile) : undefined;
  const r = await create({ ...v, text, profile, output, maxPages: v['max-pages'], keepMarkdown: v['keep-markdown'] }, v.out ?? '.');
  if (v.json) console.log(JSON.stringify({ ok: true, ...withShortLink(r, { lang: v.lang, keepMarkdown: v['keep-markdown'] }) }, null, 2));
  else console.log(summary(r, output));
}

// ---------- MCP-Server (stdio, JSON-RPC 2.0, eine Nachricht pro Zeile) ----------

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const HAND_PROP = {
  type: 'string',
  enum: HANDS,
  description: "Ready-made handwriting: cursive, elegant, quill, print, playful. 'own' = the user's own handwriting (needs profile_path or the SIEBWRITE_PROFILE setting). Default: own if a profile is set, else cursive.",
};
const STYLE_PROPS = {
  paper: { type: 'string', enum: ['lined', 'narrow', 'grid', 'blank'], description: 'Paper: lined (wide ruled, default), narrow (narrow ruled), grid (squared), blank. Ruled paper sets the line spacing.' },
  ink: { type: 'string', description: 'blau (blue ballpoint, default), schwarz (black), dunkelblau (ink), grau (pencil), a colour word (rot/red, grün/green, lila/purple, orange, pink, braun/brown, türkis/turquoise), or a colour as #rrggbb.' },
  format: { type: 'string', enum: ['a4', 'a5', 'a3', 'letter', 'standard', 'a6', 'a6-landscape', 'a7-landscape', 'dl', 'c6'], description: "Page size: a4 (default), a5, a3, letter (US Letter), standard (GoodNotes' own page size), a6, a6-landscape (A6 postcard, 148 × 105 mm), a7-landscape (105 × 74 mm), dl (envelope 220 × 110 mm) or c6 (envelope 162 × 114 mm)." },
};
const TEXT_PROP = {
  type: 'string',
  description: 'Text to write by hand. Line breaks and blank lines are kept. Markdown is cleaned up: **bold** loses its stars, bullets become "–", links keep their text, table rows become "cell – cell". Drawn like in a notebook: "# " headings (bigger, underlined; ## and ### smaller), "- " and "1. " lists with a hanging indent, leading spaces indent, ==highlight== in yellow, ~~strike through~~, !!red!! for corrections. A line written as ->text<- is centred, ->text-> aligned right. A backslash before # = ~ ! writes it literally.',
};
const KEEP_MD_PROP = { type: 'boolean', description: 'Write # * | == ~~ !! and other Markdown characters literally instead of cleaning them up or drawing them. Default: false.' };

const TOOLS = [
  {
    name: 'create_handwriting',
    title: 'Write text by hand (GoodNotes / PDF)',
    description: 'Writes text in handwriting with Siebwrite and saves it as an erasable GoodNotes file (.goodnotes with real ballpoint strokes, one file per page; the GoodNotes eraser and lasso work on it) or as a vector PDF, or as SVG for pen plotters. Uses the user\'s own handwriting (Handschrift-Profil.json) or one of five ready-made ones. Returns the paths of the saved files and any characters the handwriting does not have (they leave a gap).',
    inputSchema: {
      type: 'object',
      properties: {
        text: TEXT_PROP,
        hand: HAND_PROP,
        profile_path: { type: 'string', description: 'Path to the user\'s Handschrift-Profil.json (exported with "Sichern"/"Back up" in the Siebwrite app). Implies hand "own". Files from recent app versions also carry the app\'s settings (paper, ink, size, pen …); they are the starting point, arguments given here win.' },
        ...STYLE_PROPS,
        size: { type: 'number', minimum: 2, maximum: 6, description: 'x-height in mm. Default 3.2, smaller on narrow paper, or what the user set in the app (from the profile).' },
        pen: { type: 'number', minimum: 0.15, maximum: 0.9, description: 'Pen width in mm. Default 0.35, or what the user set in the app.' },
        spacing: { type: 'number', minimum: 5, maximum: 15, description: 'Line spacing in mm, only on grid and blank paper (ruled paper has its own). On grid it snaps to 5, 10 or 15 like the app. Default 9, or what the user set in the app.' },
        output: { type: 'string', enum: ['goodnotes', 'pdf', 'svg'], description: 'goodnotes (default), pdf, or svg: one SVG per page for pen plotters (millimetres, one path per stroke, the paper lines in their own group).' },
        out_dir: { type: 'string', description: 'Folder to save into. Default: the SIEBWRITE_OUT setting, else the Downloads folder.' },
        name: { type: 'string', description: 'File name without extension. Default: from the first words of the text.' },
        seed: { type: 'number', description: 'Another number gives other letter variants.' },
        lang: { type: 'string', enum: ['de', 'en'], description: 'Language of the file names. Default: de.' },
        max_pages: { type: 'number', description: 'Refuse texts that need more .goodnotes or .svg files (one per page) than this. Default 30. Use output pdf for long texts.' },
        keep_markdown: KEEP_MD_PROP,
      },
      required: ['text'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'handwriting_link',
    title: 'Siebwrite link for the browser',
    description: 'Makes a siebwrite.de link that opens the text in the Siebwrite web app, set in the handwriting saved in that browser (or a ready-made one). The user taps "GoodNotes" there to import it. Good on iPad and iPhone, and when the user has no handwriting file. Nothing is sent to a server: the text sits behind the "#" of the link.',
    inputSchema: {
      type: 'object',
      properties: {
        text: TEXT_PROP,
        hand: { ...HAND_PROP, description: "Ready-made handwriting (cursive, elegant, quill, print, playful) or 'own' for the handwriting saved in the user's browser. Default: whatever the user picked last in the app." },
        ...STYLE_PROPS,
        seed: { type: 'number', description: 'Another number gives other letter variants. Same number as in create_handwriting gives the same variants. Default: the user\'s last choice in the app.' },
        lang: { type: 'string', enum: ['de', 'en'], description: 'Language of the app page. Default: de.' },
        keep_markdown: KEEP_MD_PROP,
      },
      required: ['text'],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const INSTRUCTIONS = 'Siebwrite turns text into handwriting for GoodNotes. create_handwriting saves erasable .goodnotes files (or a PDF) and returns their paths; Markdown in the text is cleaned up (bold, links, bullets); headings, lists, ==highlight==, ~~strike~~ and !!red!! are drawn. handwriting_link returns a siebwrite.de link instead, which opens the text in the user\'s browser with the handwriting saved there.';

async function defaultOutDir() {
  if (process.env.SIEBWRITE_OUT) return process.env.SIEBWRITE_OUT;
  const downloads = join(homedir(), 'Downloads');
  try {
    if ((await stat(downloads)).isDirectory()) return downloads;
  } catch { /* kein Downloads-Ordner */ }
  return homedir();
}

async function callTool(name, args = {}, signal = undefined) {
  if (name === 'handwriting_link') {
    if (typeof args.text !== 'string' || !args.text.trim()) throw new UsageError('The text is empty.');
    const { invalid } = pickSettings(args);
    if (invalid.length) throw new UsageError(invalid.map((k) => `Unknown ${k} "${args[k]}". Use ${CHOICES[k]}.`).join(' '));
    if (args.seed !== undefined && args.seed !== null && args.seed !== '' && readSeed(args.seed) === null) throw new UsageError('seed must be a number like 42.');
    const keepMarkdown = args.keep_markdown === true;
    return textLink({ ...args, text: keepMarkdown ? args.text : plainText(args.text), keepMarkdown });
  }
  if (name === 'create_handwriting') {
    const output = args.output ?? 'goodnotes';
    const profilePath = args.profile_path ?? (args.hand === undefined || args.hand === 'own' ? process.env.SIEBWRITE_PROFILE : undefined);
    const profile = profilePath ? await readProfile(profilePath) : undefined;
    const r = await create({ ...args, profile, output, maxPages: args.max_pages, keepMarkdown: args.keep_markdown === true, signal }, args.out_dir ?? await defaultOutDir());
    return summary(r, output);
  }
  throw Object.assign(new Error(`Unknown tool: ${name}`), { rpc: -32602 });
}

// Laufende und wartende Werkzeug-Aufrufe: id → AbortController. notifications/cancelled bricht
// einen ab; er schreibt dann keine Dateien (mehr) und bekommt keine Antwort, wie MCP es will.
// Die Aufrufe laufen nacheinander (nie zwei große im Speicher, keine zwei um denselben
// Dateinamen); ping, Abbruch und alles andere kommen sofort dran.
const running = new Map();
let toolQueue = Promise.resolve();
const idKey = (id) => JSON.stringify(id ?? null);

function runTool(msg) {
  const abort = new AbortController();
  const key = idKey(msg.id);
  if (msg.id !== undefined && msg.id !== null) running.set(key, abort);
  const job = toolQueue.then(() => {
    if (abort.signal.aborted) throw new Cancelled();
    return callTool(msg.params?.name, msg.params?.arguments ?? {}, abort.signal);
  });
  toolQueue = job.catch(() => {});
  return job.finally(() => { if (running.get(key) === abort) running.delete(key); });
}

async function handle(msg) {
  if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') return null; // Antworten: wir fragen nichts
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  const isRequest = msg.id !== undefined && msg.id !== null;

  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'siebwrite', title: 'Siebwrite', version: VERSION },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return isRequest ? reply({}) : null;
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      try {
        const text = await runTool(msg);
        return reply({ content: [{ type: 'text', text }] });
      } catch (e) {
        if (e instanceof Cancelled) return null;
        if (e.rpc) return fail(e.rpc, e.message);
        // Fehler beim Ausführen gehören ins Ergebnis, damit das Modell sie sieht und korrigiert.
        const message = e instanceof UsageError ? e.message : `Siebwrite failed: ${e?.message ?? e}`;
        return reply({ content: [{ type: 'text', text: message }], isError: true });
      }
    }
    case 'notifications/cancelled':
      running.get(idKey(msg.params?.requestId))?.abort();
      return null;
    default:
      if (!isRequest || msg.method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

// Jede Nachricht sofort annehmen, die Antwort kommt, wenn sie fertig ist: So beantwortet der
// Server ping und bemerkt einen Abbruch, während ein Werkzeug noch Seiten erzeugt.
async function serveMcp() {
  const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set();
  const track = (p) => {
    const done = p.catch((e) => process.stderr.write(`Siebwrite failed: ${e?.stack ?? e}\n`)).finally(() => pending.delete(done));
    pending.add(done);
  };
  for await (const line of lines) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      continue;
    }
    if (Array.isArray(msg)) { // Stapel aus älteren Protokollversionen: Antworten zusammen
      track(Promise.all(msg.map(handle)).then((rs) => {
        const replies = rs.filter(Boolean);
        if (replies.length) send(replies);
      }));
    } else {
      track(handle(msg).then((r) => { if (r) send(r); }));
    }
  }
  await Promise.all(pending);
}

// ---------- Start ----------

// Als Programm gestartet (nicht importiert)? Über echte Pfade vergleichen: npm link und
// macOS (/tmp → /private/tmp) starten über Symlinks, import.meta.url zeigt aber auf das Ziel.
function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (process.argv[1] && isMain()) {
  const args = process.argv.slice(2);
  try {
    if (args[0] === 'mcp') await serveMcp();
    else await cli(args);
  } catch (e) {
    const json = args.includes('--json');
    const message = e instanceof UsageError || e?.code?.startsWith?.('ERR_PARSE_ARGS') ? e.message : `Siebwrite failed: ${e?.stack ?? e}`;
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    process.exitCode = 1;
  }
}

export { handle, TOOLS, VERSION };
