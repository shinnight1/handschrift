// Siebwrite ohne Browser: Text → .goodnotes-Dateien oder PDF, für KI-Agenten und die
// Kommandozeile (siebwrite.mjs). Satz und Ausgabe sind dieselben wie in der App
// (src/compose.js, layout.js, render.js); nur das Vorschaubild, das in der App ein
// Canvas malt, kommt aus thumbnail.mjs.

import { layoutText } from '../src/layout.js';
import { glyphTable, parseProfile, filledCount } from '../src/profile.js';
import { pagesToGoodNotes, pagesToPdf, inkRgb } from '../src/render.js';
import { PRESETS, presetById, loadFonts, presetProfile } from '../src/presets.js';
import { DEFAULT_SETTINGS, pickSettings, lineSpacing, sizeForSpacing, layoutOptions, ownTableOptions, fileBase } from '../src/compose.js';
import { textLink, readSeed } from '../src/textlink.js';
import { stripMarkdown } from '../src/plaintext.js';
import { escapeMarkup } from '../src/markup.js';

const MAX_TEXT = 200000;
import { thumbnailJpeg } from './thumbnail.mjs';

const HANDS = ['own', ...PRESETS.map((p) => p.id)];
const CHOICES = {
  hand: HANDS.join(', '),
  paper: 'lined (wide ruled), narrow (narrow ruled), grid, blank',
  ink: 'blau (blue ballpoint), schwarz (black), dunkelblau (ink), grau (pencil), a colour word (rot/red, grün/green, lila/purple, orange, pink, braun/brown, türkis/turquoise) or #rrggbb',
  format: 'a4, a5, a3, letter (US Letter), standard (GoodNotes page size), a6, a6-landscape (postcard), a7-landscape, dl or c6 (envelopes)',
};

class UsageError extends Error {}

/**
 * @param {object} o
 * @param {string} o.text
 * @param {object|string} [o.profile]  Inhalt einer Handschrift-Profil.json: die eigene Handschrift
 * @param {string} [o.hand]    'own' oder eine fertige: cursive, elegant, quill, print, playful
 * @param {string} [o.paper]   lined (breit liniert), narrow (schmal liniert), grid, blank
 * @param {string} [o.ink]     blau, schwarz, dunkelblau, grau, rot, grün … oder #rrggbb (auch blue, red …)
 * @param {string} [o.format]  a4, a5, a3, letter, standard, a6, a6-landscape, a7-landscape, dl oder c6
 * @param {'goodnotes'|'pdf'} [o.output]
 * @param {number} [o.seed]    andere Zahl, andere Varianten (wie „Mischen“ in der App)
 * @param {string} [o.name]    Dateiname ohne Endung
 * @param {'de'|'en'} [o.lang] Sprache von Dateinamen und Link
 * @param {number} [o.maxPages] höchstens so viele .goodnotes-Dateien (Standard 30)
 * @param {boolean} [o.keepMarkdown] # * usw. wörtlich schreiben statt Markdown aufzuräumen
 * @returns {Promise<{files: {name: string, bytes: Uint8Array}[], pages: number, missing: string[], approx: string[], markdownRemoved: boolean, settings: object, link: string}>}  settings.size: x-Höhe in mm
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
  if (!['goodnotes', 'pdf'].includes(output)) throw new UsageError(`Unknown output "${output}". Use goodnotes or pdf.`);
  const lang = o.lang === 'en' ? 'en' : 'de';

  const { settings: picked, invalid } = pickSettings(o);
  if (invalid.length) {
    throw new UsageError(invalid.map((k) => `Unknown ${k} "${o[k]}". Use ${CHOICES[k]}.`).join(' '));
  }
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
    throw new UsageError(`hand "own" needs the user's handwriting file (Handschrift-Profil.json, or Handwriting-Profile.json from the English app, saved with "Sichern"/"Save" in the Siebwrite app). Without it use a ready-made one: ${PRESETS.map((p) => p.id).join(', ')}.`);
  }
  // Dieselbe Regel wie im Text-Link (readSeed): „1e3“ oder „0x10“ gelten nicht, sonst zeigten
  // Datei und Link verschiedene Mischungen.
  const seed = o.seed === undefined || o.seed === null || o.seed === '' ? DEFAULT_SETTINGS.seed : readSeed(o.seed);
  if (seed === null) throw new UsageError('seed must be a number like 42.');
  const settings = { ...DEFAULT_SETTINGS, ...picked, hand, seed };
  // Wie in der App: auf schmal liniertem Papier schreibt man kleiner, sonst überlappen die Zeilen
  settings.size = sizeForSpacing(DEFAULT_SETTINGS.size, lineSpacing(DEFAULT_SETTINGS), lineSpacing(settings));

  const preset = presetById(hand);
  const table = preset
    ? glyphTable(presetProfile(preset.id, await loadFonts()), { snap: 0 })
    : glyphTable(profile, ownTableOptions(settings)); // leere Varianten-Plätze wie in der App
  const layout = layoutText(text, table, layoutOptions(settings, preset));
  // Ein ganzes Buchkapitel würde sonst Dutzende Dateien in den Download-Ordner legen
  const maxPages = o.maxPages === undefined || o.maxPages === null || o.maxPages === '' ? 30 : Number(o.maxPages);
  if (!(maxPages >= 1)) throw new UsageError('max_pages must be a number of at least 1.');
  if (output === 'goodnotes' && layout.pages.length > maxPages) {
    throw new UsageError(`The text needs ${layout.pages.length} pages, that is ${layout.pages.length} .goodnotes files (more than ${maxPages}). Shorten it, write a PDF instead, or allow more pages (max_pages / --max-pages).`);
  }
  const ink = inkRgb(settings.ink);

  // Eigener Name: ohne Pfadtrenner und Zeichen, die Windows nicht erlaubt; nicht mit Punkt beginnen
  const own = String(o.name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.\s-]+|[.\s]+$/g, '').slice(0, 120).trim();
  const base = own || fileBase(text, lang === 'en' ? 'Handwriting' : 'Handschrift');
  let files;
  if (output === 'pdf') {
    files = [{ name: `${base}.pdf`, bytes: pagesToPdf(layout.pages, { paper: settings.paper, ink, layout }) }];
  } else {
    const pageWord = lang === 'en' ? 'Page' : 'Seite';
    const thumbnail = (page) => thumbnailJpeg(page, { paper: settings.paper, ink, layout });
    const all = pagesToGoodNotes(layout.pages, { paper: settings.paper, ink, layout, thumbnail });
    files = all.map((bytes, i) => ({ name: all.length > 1 ? `${base} (${pageWord} ${i + 1}).goodnotes` : `${base}.goodnotes`, bytes }));
  }
  const { hand: h, paper, ink: inkName, format } = settings;
  return {
    files,
    pages: layout.pages.length,
    missing: layout.missing,
    approx: layout.approx,
    markdownRemoved: md.changed,
    settings: { hand: h, paper, ink: inkName, format, seed, size: settings.size },
    // Mit der Mischung: Die App zeigt dann dieselben Varianten wie die Datei
    link: textLink({ text: o.keepMarkdown ? given : text, hand: h, paper, ink: inkName, format, seed, lang, keepMarkdown: Boolean(o.keepMarkdown) }),
  };
}

export { makeHandwriting, UsageError, HANDS, CHOICES };
