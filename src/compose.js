// Satz-Einstellungen, die App und Agenten-Werkzeug (agent/) teilen: Standardwerte,
// Prüfung von außen kommender Einstellungen, Optionen für layoutText(), Dateiname.
// Hier und nicht in app.js, damit eine Datei von einem KI-Agenten genauso aussieht
// wie eine aus der App.

import { FORMATS } from './layout.js?v=658de734';
import { INKS, PAPERS, RULINGS, isCustomInk } from './render.js?v=f90ca12f';
import { PAGE_FORMATS } from './goodnotes/writer.js?v=f16fc91f';
import { presetById } from './presets.js?v=eb2da8f7';
import { CARD_FORMATS } from './cards.js?v=ca60e82e';

// hand: 'own' = eigene Handschrift, sonst die Id einer fertigen (presets.js).
// ink: Name aus INKS oder eine eigene Farbe als "#rrggbb".
// format: a3, a4, a5, letter, standard (GoodNotes' eigene Seitengröße), a6, Karten quer
// (a6-landscape: Postkarte, a7-landscape) oder Umschläge (dl, c6), siehe FORMATS in layout.js.
// paper: lined (liniert breit), narrow (liniert schmal), grid, blank. Bei liniertem Papier
// gibt das Papier den Zeilenabstand vor; lines gilt für kariert und leer.
// card: Format der Karteikarten (cards.js, R31); cardSheet: im PDF je vier A6-Karten auf A4.
const DEFAULT_SETTINGS = {
  format: 'a4', paper: 'lined', ink: 'blau', size: 3.2, lines: 9, letters: 0.18, words: 0.9, natural: 0.5, pen: 0.35, seed: 1, hand: 'own',
  card: 'a6-landscape', cardSheet: false,
};

// Bereiche der Regler in der App (app/index.html). Werte von außen (Link, Speicher) werden
// darauf geklemmt: size 100000 aus einem manipulierten Link legte sonst den Satz lahm. Der
// Zeilenabstand geht von 6 bis 14 mm, bei Karo rastet er auf 5, 10 und 15 mm ein (GRID_SPACINGS).
const RANGES = { size: [2, 6], lines: [5, 15], letters: [0, 0.6], words: [0.4, 2], natural: [0, 1], pen: [0.15, 0.9] };

// Nur eigene Schlüssel: FORMATS['constructor'] o. ä. wäre sonst eine geerbte Funktion.
const has = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);

// Nur bekannte Einstellungen mit passendem Typ übernehmen (aus Speicher oder Link).
function cleanSettings(s) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = s?.[k];
    if (typeof v === typeof def && (typeof def !== 'number' || Number.isFinite(v))) out[k] = v;
  }
  for (const [k, [lo, hi]] of Object.entries(RANGES)) if (k in out) out[k] = Math.min(hi, Math.max(lo, out[k]));
  if ('seed' in out) out.seed = Math.round(out.seed);
  if (typeof out.ink === 'string') out.ink = out.ink.toLowerCase();
  if (!has(INKS, out.ink) && !isCustomInk(out.ink)) delete out.ink;
  if (!has(FORMATS, out.format) || !has(PAGE_FORMATS, out.format)) delete out.format;
  if (!has(PAPERS, out.paper)) delete out.paper;
  if (!CARD_FORMATS.includes(out.card)) delete out.card;
  if (out.hand !== 'own' && !presetById(out.hand)) delete out.hand;
  return out;
}

// Farben, die es nicht als feste gibt, aber jeder beim Namen nennt (etwa Rot zum Korrigieren):
// als eigene Farbe wie aus dem Farbfeld, in kräftigen Tönen wie von einem Stift.
const RED = '#c62828';
const GREEN = '#2e7d32';
const PURPLE = '#6a1b9a';
const ORANGE = '#e65100';
const PINK = '#c2185b';
const BROWN = '#5d4037';
const TEAL = '#00838f';

// Andere Namen, die Menschen und KI-Agenten für dieselben Werte benutzen, auch die deutschen
// Namen der fertigen Handschriften, wie die App sie zeigt. Leerzeichen und _ zählen als -.
const ALIASES = {
  paper: {
    liniert: 'lined', ruled: 'lined', breit: 'lined', wide: 'lined', 'liniert-breit': 'lined', 'wide-ruled': 'lined', 'ruled-wide': 'lined',
    schmal: 'narrow', eng: 'narrow', 'liniert-schmal': 'narrow', 'narrow-ruled': 'narrow', 'ruled-narrow': 'narrow',
    kariert: 'grid', squared: 'grid', karo: 'grid', kästchen: 'grid', kaestchen: 'grid',
    blanko: 'blank', plain: 'blank', leer: 'blank', weiß: 'blank', weiss: 'blank', white: 'blank',
  },
  ink: {
    black: 'schwarz', blue: 'blau', ballpoint: 'blau', kuli: 'blau', 'kuli-blau': 'blau',
    darkblue: 'dunkelblau', 'dark-blue': 'dunkelblau', navy: 'dunkelblau', ink: 'dunkelblau', tinte: 'dunkelblau',
    pencil: 'grau', bleistift: 'grau', gray: 'grau', grey: 'grau',
    rot: RED, red: RED, korrektur: RED,
    grün: GREEN, gruen: GREEN, green: GREEN,
    lila: PURPLE, violett: PURPLE, purple: PURPLE, violet: PURPLE,
    orange: ORANGE,
    pink: PINK, rosa: PINK,
    braun: BROWN, brown: BROWN,
    türkis: TEAL, tuerkis: TEAL, turquoise: TEAL, petrol: TEAL, teal: TEAL,
  },
  format: {
    goodnotes: 'standard', 'din-a3': 'a3', 'din-a4': 'a4', 'din-a5': 'a5', dina3: 'a3', dina4: 'a4', dina5: 'a5', 'din-a6': 'a6', dina6: 'a6',
    'us-letter': 'letter', 'letter-size': 'letter', '8.5x11': 'letter', '8.5-x-11': 'letter', '8,5x11': 'letter', '8,5-x-11': 'letter',
    postkarte: 'a6-landscape', postcard: 'a6-landscape', 'a6-quer': 'a6-landscape', 'a6-querformat': 'a6-landscape', 'din-a6-quer': 'a6-landscape', a6q: 'a6-landscape', karteikarte: 'a6-landscape', flashcard: 'a6-landscape',
    a7: 'a7-landscape', 'a7-quer': 'a7-landscape', 'a7-querformat': 'a7-landscape', 'din-a7': 'a7-landscape', 'din-a7-quer': 'a7-landscape', a7q: 'a7-landscape',
    'umschlag-dl': 'dl', 'dl-umschlag': 'dl', 'envelope-dl': 'dl', 'dl-envelope': 'dl', 'din-lang': 'dl',
    'umschlag-c6': 'c6', 'c6-umschlag': 'c6', 'envelope-c6': 'c6', 'c6-envelope': 'c6',
  },
  hand: {
    mine: 'own', meine: 'own', eigene: 'own', my: 'own', 'my-handwriting': 'own', 'own-handwriting': 'own', 'meine-handschrift': 'own', 'eigene-handschrift': 'own',
    schreibschrift: 'cursive', script: 'cursive', kursiv: 'cursive',
    feder: 'quill', füller: 'quill', fueller: 'quill', füllfeder: 'quill', fuellfeder: 'quill', fountain: 'quill', 'fountain-pen': 'quill',
    druckschrift: 'print', druck: 'print', printed: 'print', block: 'print', blockschrift: 'print', 'block-letters': 'print',
    verspielt: 'playful', fun: 'playful',
  },
};

/**
 * Wählbare Einstellungen aus Text-Werten, wie sie in Links und Werkzeug-Aufrufen ankommen:
 * hand, paper, ink, format. Leere Werte zählen als nicht angegeben.
 * @returns {{settings: object, invalid: string[]}} invalid: Namen mit unbrauchbarem Wert
 */
function pickSettings(input = {}) {
  const settings = {};
  const invalid = [];
  for (const key of ['hand', 'paper', 'ink', 'format']) {
    const raw = input[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') continue;
    // „Schreibschrift“, "Liniert breit", din_a4: Anführungszeichen weg, Leerzeichen und _ als -
    let v = String(raw).trim().replace(/^["'„“”‚‘’«»]+|["'„“”‚‘’«»]+$/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-');
    if (has(ALIASES[key], v)) v = ALIASES[key][v];
    if (key === 'ink' && /^[0-9a-f]{6}$/.test(v)) v = `#${v}`;
    const clean = cleanSettings({ [key]: v });
    if (key in clean) settings[key] = clean[key];
    else invalid.push(key);
  }
  return { settings, invalid };
}

// Zeilenabstand bei Karo: rastet auf 5, 10 oder 15 mm ein, damit jede Zeile auf einer
// Karolinie sitzt (render.js richtet das Karo an der ersten Grundlinie aus, R24).
const GRID_SPACINGS = [5, 10, 15];
const gridSpacing = (lines) => GRID_SPACINGS.reduce((best, v) => (Math.abs(v - lines) < Math.abs(best - lines) ? v : best));

// Zeilenabstand: bei liniertem Papier der Linienabstand, bei Karo eingerastet, sonst der eingestellte.
function lineSpacing(settings) {
  if (has(RULINGS, settings.paper)) return RULINGS[settings.paper];
  return settings.paper === 'grid' ? gridSpacing(settings.lines) : settings.lines;
}

// Schriftgröße beim Wechsel des Zeilenabstands: wächst oder schrumpft im selben Verhältnis mit,
// wie man auf schmal liniertem Papier kleiner schreibt. Für App, Text-Link und agent/.
function sizeForSpacing(size, fromSpacing, toSpacing) {
  if (!(fromSpacing > 0) || !(toSpacing > 0) || fromSpacing === toSpacing) return size;
  const [lo, hi] = RANGES.size;
  return Math.round(Math.max(lo, Math.min(hi, (size * toSpacing) / fromSpacing)) * 10) / 10;
}

// Vor dem Einrasten galt auf Karo jeder Abstand von 6 bis 14 mm, die gespeicherte Schrift passte
// dazu. Rastet so ein Abstand jetzt so viel enger ein, dass die Zeilen ineinanderlaufen (7 mm mit
// 3,2 mm Schrift → 5 mm, weniger als 2,2 x-Höhen wie in layoutBox), schrumpft die Schrift einmal
// mit, und der Abstand steht danach auf dem eingerasteten Wert. Für Einstellungen aus dem Speicher.
function settleGrid(settings) {
  if (settings.paper !== 'grid') return settings;
  const spacing = gridSpacing(settings.lines);
  if (spacing >= settings.lines || spacing >= 2.2 * settings.size) return settings;
  return { ...settings, lines: spacing, size: sizeForSpacing(settings.size, settings.lines, spacing) };
}

// Satz-Optionen; fertige Handschriften setzen nach ihren Vorschüben (presets.js).
function layoutOptions(settings, preset, overrides = {}) {
  return {
    format: FORMATS[settings.format],
    xHeightMm: settings.size,
    lineSpacingMm: lineSpacing(settings),
    letterSpacing: settings.letters + (preset?.spacing ?? 0),
    minGap: preset ? -0.06 : 0.02,
    wordSpacing: settings.words,
    natural: settings.natural,
    penWidthMm: settings.pen,
    seed: settings.seed,
    ...overrides,
  };
}

// Glyphen-Tabelle der eigenen Handschrift (profile.js glyphTable): Leere Varianten-Plätze füllt
// sie mit verzogenen Kopien der ersten Form, so stark wie die Schwankung. Beim Standard (50 %)
// etwa wie die fertige Druckschrift, ohne Schwankung gar nicht.
const ownTableOptions = (settings) => ({ variety: 2 * settings.natural });

// Dateiname aus den ersten Wörtern, nur ASCII: manche Browser verwerfen
// Download-Namen mit Sonderzeichen und nennen die Datei dann "download". Was dabei ganz
// wegfällt („– “ vor einem Listenpunkt, ein Emoji), zählt nicht als Wort.
function fileBase(text, name) {
  const words = String(text).trim().split(/\s+/)
    .map((w) => w.replace(/[äöüÄÖÜß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' })[c])
      .normalize('NFD').replace(/[^A-Za-z0-9_-]/g, ''))
    .filter((w) => /[A-Za-z0-9]/.test(w)).slice(0, 3).join(' ');
  return words ? `${name} - ${words}` : name;
}

export { DEFAULT_SETTINGS, RANGES, GRID_SPACINGS, gridSpacing, settleGrid, cleanSettings, pickSettings, lineSpacing, sizeForSpacing, layoutOptions, ownTableOptions, fileBase };
