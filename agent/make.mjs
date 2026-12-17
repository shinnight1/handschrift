// Siebwrite ohne Browser: Text → .goodnotes-Dateien, PDF oder SVG, für KI-Agenten und die
// Kommandozeile (siebwrite.mjs). Satz und Ausgabe sind dieselben wie in der App
// (src/compose.js, layout.js, render.js); nur das Vorschaubild, das in der App ein
// Canvas malt, kommt aus thumbnail.mjs.

import { layoutText } from '../src/layout.js';
import { glyphTable, parseProfile, filledCount } from '../src/profile.js';
import { pageToGoodNotes, addPdfPage, pageToSvg, inkRgb, RULINGS } from '../src/render.js';
import { PdfDoc } from '../src/pdf.js';
import { PRESETS, presetById, loadFonts, presetProfile } from '../src/presets.js';
import { DEFAULT_SETTINGS, RANGES, SIZE_MAX, settleGrid, cleanSettings, pickSettings, lineSpacing, sizeForPaper, layoutOptions, ownTableOptions, fileBase, docTitle } from '../src/compose.js';
import { textLink, readSeed } from '../src/textlink.js';
import { stripMarkdown } from '../src/plaintext.js';
import { escapeMarkup } from '../src/markup.js';
import { thumbnailJpeg } from './thumbnail.mjs';

const MAX_TEXT = 200000;

const HANDS = ['own', ...PRESETS.map((p) => p.id)];
const CHOICES = {
  hand: HANDS.join(', '),
  paper: 'lined (wide ruled), narrow (narrow ruled), grid, blank',
  ink: 'blau (blue ballpoint), schwarz (black), dunkelblau (ink), grau (pencil), a colour word (rot/red, grün/green, lila/purple, orange, pink, braun/brown, türkis/turquoise) or #rrggbb',
  format: 'a4, a5, a3, letter (US Letter), standard (GoodNotes page size), a6, a6-landscape (postcard), a7-landscape, dl or c6 (envelopes)',
};

// Zahlen wie die Regler der App (compose.js RANGES): Name der Option → Einstellung, Bedeutung
const NUMBERS = {
  size: ['size', 'x-height in mm'],
  pen: ['pen', 'pen width in mm'],
  spacing: ['lines', 'line spacing in mm on grid and blank paper'],
};

class UsageError extends Error {}

// Abgebrochen (MCP: notifications/cancelled). Nicht als Fehler melden: Der Client wartet nicht mehr.
class Cancelled extends Error {
  constructor() { super('Cancelled.'); }
}

// Pause zwischen den Seiten: Node liest derweil stdin weiter und beantwortet ping und Abbruch.
const pause = () => new Promise((resolve) => (globalThis.setImmediate ?? setTimeout)(resolve));

// Zahl von außen ("3.5", "3,5", ".3", "3." oder 3.5) im Bereich des Reglers, sonst ein
// verständlicher Fehler.
function readNumber(o, name) {
  const raw = o[name];
  if (raw === undefined || raw === null || raw === '') return undefined;
  const [key, what] = NUMBERS[name];
  // Die Schrift bis 15 mm gibt es nur auf der Schullineatur der App (R47), hier bis SIZE_MAX
  const [lo, hi] = key === 'size' ? [RANGES.size[0], SIZE_MAX] : RANGES[key];
  const n = typeof raw === 'number' ? raw : /^\s*(?:\d+(?:[.,]\d*)?|[.,]\d+)\s*$/.test(String(raw)) ? Number(String(raw).trim().replace(',', '.')) : NaN;
  if (!(n >= lo && n <= hi)) throw new UsageError(`${name} must be a number from ${lo} to ${hi} (${what}).`);
  return n;
}

/**
 * @param {object} o
 * @param {string} o.text
 * @param {object|string} [o.profile]  Inhalt einer Handschrift-Profil.json: die eigene Handschrift
 * @param {string} [o.hand]    'own' oder eine fertige: cursive, elegant, quill, print, playful
 * @param {string} [o.paper]   lined (breit liniert), narrow (schmal liniert), grid, blank
 * @param {string} [o.ink]     blau, schwarz, dunkelblau, grau, rot, grün … oder #rrggbb (auch blue, red …)
 * @param {string} [o.format]  a4, a5, a3, letter, standard, a6, a6-landscape, a7-landscape, dl oder c6
 * @param {'goodnotes'|'pdf'|'svg'} [o.output]  svg: je Seite eine Datei für Stiftplotter (R39)
 * @param {number} [o.seed]    andere Zahl, andere Varianten (wie „Mischen“ in der App)
 * @param {string} [o.name]    Dateiname ohne Endung
 * @param {'de'|'en'} [o.lang] Sprache von Dateinamen und Link
 * @param {number} [o.maxPages] höchstens so viele .goodnotes- oder .svg-Dateien (Standard 30)
 * @param {boolean} [o.keepMarkdown] # * usw. wörtlich schreiben statt Markdown aufzuräumen
 * @param {number|string} [o.size]     x-Höhe in mm (2 bis 6)
 * @param {number|string} [o.pen]      Stiftbreite in mm (0,15 bis 0,9)
 * @param {number|string} [o.spacing]  Zeilenabstand in mm auf kariertem und leerem Papier (5 bis 15;
 *                                     Karo rastet wie in der App auf 5, 10 oder 15 mm ein)
 * @param {AbortSignal} [o.signal]     bricht zwischen den Seiten ab (wirft Cancelled)
 * Grundlage sind die Einstellungen, die die App beim Sichern in die Profildatei schreibt
 * (außer der Handschrift); was hier genannt ist, gilt davor.
 * @returns {Promise<{files: {name: string, bytes: Uint8Array}[], pages: number, missing: string[], approx: string[], markdownRemoved: boolean, settings: object, link: string}>}  settings.size, pen, spacing in mm
 */
async function makeHandwriting(o) {
  if (o.text !== undefined && o.text !== null && typeof o.text !== 'string') throw new UsageError('text must be a string.');
  const given = String(o.text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  // Der Satz braucht einige MB Speicher je KB Text: ab etwa 1 MB stürzt Node ab
  if (given.length > MAX_TEXT) throw new UsageError(`The text has ${given.length} characters, at most ${MAX_TEXT} fit (about 200 pages). Split it into several calls.`);
  // Markdown aus dem Chat wie in der App aufräumen (src/plaintext.js), außer es soll wörtlich
  // dastehen: dann auch ohne Überschrift, Markieren und Rot (src/markup.js)
  const md = o.keepMarkdown ? { text: escapeMarkup(given), changed: false } : stripMarkdown(given);
  const text = md.text;
  if (!text.trim()) throw new UsageError('The text is empty.');
  const output = o.output ?? 'goodnotes';
  if (!['goodnotes', 'pdf', 'svg'].includes(output)) throw new UsageError(`Unknown output "${output}". Use goodnotes, pdf or svg.`);
  const lang = o.lang === 'en' ? 'en' : 'de';

  const { settings: picked, invalid } = pickSettings(o);
  if (invalid.length) {
    throw new UsageError(invalid.map((k) => `Unknown ${k} "${o[k]}". Use ${CHOICES[k]}.`).join(' '));
  }
  const size = readNumber(o, 'size');
  const pen = readNumber(o, 'pen');
  const spacing = readNumber(o, 'spacing');
  const stop = () => { if (o.signal?.aborted) throw new Cancelled(); };
  let profile = null;
  if (o.profile) {
    try {
      profile = parseProfile(o.profile);
    } catch (e) {
      throw new UsageError(`The profile is not a Siebwrite handwriting file (Handschrift-Profil.json): ${e.message}`);
    }
    if (!filledCount(profile)) throw new UsageError('The handwriting profile is empty. Write the alphabet in the Siebwrite app first.');
  }
  const hand = picked.hand ?? (profile ? 'own' : 'cursive');
  if (hand === 'own' && !profile) {
    throw new UsageError(`hand "own" needs the user's handwriting file (Handschrift-Profil.json, or Handwriting-Profile.json from the English app, saved with "Sichern"/"Back up" in the Siebwrite app). Without it use a ready-made one: ${PRESETS.map((p) => p.id).join(', ')}.`);
  }
  // Grundlage: was die App beim Sichern eingestellt hatte (Papier, Farbe, Größe, Stift, Mischung …).
  // Karo aus einer Datei von vor dem Einrasten (R24) passt sich an wie beim Laden der App.
  const base = settleGrid({ ...DEFAULT_SETTINGS, ...cleanSettings(profile?.settings), hand });
  // Dieselbe Regel wie im Text-Link (readSeed): „1e3“ oder „0x10“ gelten nicht, sonst zeigten
  // Datei und Link verschiedene Mischungen.
  const seed = o.seed === undefined || o.seed === null || o.seed === '' ? base.seed : readSeed(o.seed);
  if (seed === null) throw new UsageError('seed must be a number like 42.');
  const settings = { ...base, ...picked, hand, seed };
  if (spacing !== undefined) {
    if (Object.hasOwn(RULINGS, settings.paper)) throw new UsageError(`spacing only works on grid and blank paper; ${settings.paper} paper has its own line spacing (${RULINGS[settings.paper]} mm). Choose paper grid or blank, or leave spacing out.`);
    settings.lines = spacing;
  }
  if (pen !== undefined) settings.pen = pen;
  // Wie in der App: Anderes Papier, anderer Zeilenabstand, und die Schrift wächst oder schrumpft
  // mit (auf schmal liniertem Papier schreibt man kleiner; aus der Schullineatur heraus wie auf
  // liniert breit). Ein eigener Zeilenabstand nicht.
  settings.size = size ?? sizeForPaper(base.size, base, { ...settings, lines: base.lines });

  stop();
  const preset = presetById(hand);
  const table = preset
    ? glyphTable(presetProfile(preset.id, await loadFonts()), { snap: 0 })
    : glyphTable(profile, ownTableOptions(settings)); // leere Varianten-Plätze wie in der App
  const layout = layoutText(text, table, layoutOptions(settings, preset));
  // Ein ganzes Buchkapitel würde sonst Dutzende Dateien in den Download-Ordner legen
  const maxPages = o.maxPages === undefined || o.maxPages === null || o.maxPages === '' ? 30 : Number(o.maxPages);
  if (!(maxPages >= 1)) throw new UsageError('max_pages must be a number of at least 1.');
  if (output !== 'pdf' && layout.pages.length > maxPages) {
    throw new UsageError(`The text needs ${layout.pages.length} pages, that is ${layout.pages.length} .${output} files (more than ${maxPages}). Shorten it, write a PDF instead, or allow more pages (max_pages / --max-pages).`);
  }
  const ink = inkRgb(settings.ink);

  // Eigener Name: ohne Pfadtrenner und Zeichen, die Windows nicht erlaubt; nicht mit Punkt beginnen
  const own = String(o.name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s-]+|[.\s]+$/g, '').slice(0, 120).trim();
  const name = own || fileBase(text, lang === 'en' ? 'Handwriting' : 'Handschrift');
  // Titel im PDF mit Umlauten (R41): „Köln“, wo der Dateiname „Koeln“ sagt
  const title = own || docTitle(text, lang === 'en' ? 'Handwriting' : 'Handschrift');
  // Seite für Seite, mit einer Pause dazwischen: Ein langer Text braucht Sekunden, und der
  // MCP-Server soll derweil ping beantworten und einen Abbruch bemerken.
  const pageWord = lang === 'en' ? 'Page' : 'Seite';
  let files;
  if (output === 'pdf') {
    const doc = new PdfDoc();
    for (const page of layout.pages) {
      await pause();
      stop();
      addPdfPage(doc, page, { paper: settings.paper, ink, layout });
    }
    files = [{ name: `${name}.pdf`, bytes: doc.toBytes({ title }) }];
  } else if (output === 'svg') {
    // Für Stiftplotter: in Millimetern, ein Pfad je Strich, die Papierlinien als eigene Gruppe
    const labels = lang === 'en' ? { paper: 'Paper', ink: 'Handwriting' } : { paper: 'Papier', ink: 'Handschrift' };
    const all = [];
    for (const page of layout.pages) {
      await pause();
      stop();
      all.push(new TextEncoder().encode(pageToSvg(page, { paper: settings.paper, ink, layout, title, labels })));
    }
    files = all.map((bytes, i) => ({ name: all.length > 1 ? `${name} (${pageWord} ${i + 1}).svg` : `${name}.svg`, bytes }));
  } else {
    const thumbnail = (page) => thumbnailJpeg(page, { paper: settings.paper, ink, layout });
    const all = [];
    for (const page of layout.pages) {
      await pause();
      stop();
      all.push(pageToGoodNotes(page, { paper: settings.paper, ink, layout, thumbnail }));
    }
    files = all.map((bytes, i) => ({ name: all.length > 1 ? `${name} (${pageWord} ${i + 1}).goodnotes` : `${name}.goodnotes`, bytes }));
  }
  stop();
  const { hand: h, paper, ink: inkName, format } = settings;
  return {
    files,
    pages: layout.pages.length,
    missing: layout.missing,
    approx: layout.approx,
    markdownRemoved: md.changed,
    settings: { hand: h, paper, ink: inkName, format, seed, size: settings.size, pen: settings.pen, spacing: lineSpacing(settings) },
    // Mit der Mischung: Die App zeigt dann dieselben Varianten wie die Datei
    link: textLink({ text: o.keepMarkdown ? given : text, hand: h, paper, ink: inkName, format, seed, lang, keepMarkdown: Boolean(o.keepMarkdown) }),
  };
}

export { makeHandwriting, UsageError, Cancelled, HANDS, CHOICES };
