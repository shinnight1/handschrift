// Steuerung der Seite: Schritt 1 (Kästchen ausfüllen) und Schritt 2 (Text setzen, speichern).

import { CELL_CHARS, CELL_GROUPS, FIRST_PASS, BASE_CELLS, EXTRA_PASSES, isCustomChar, GROUPS, groupOf, accentsOf } from './charset.js?v=21abbf36';
import { DrawingGrid } from './draw.js?v=6c738020';
import { ProfileStore, PROFILE_KEY, HANDS_KEY, HAND_PREFIX, MAIN, MAX_HANDS, handKey } from './store.js?v=b5999f12';
import { parseProfile, glyphTable, filledCount, createProfile, cleanName } from './profile.js?v=88619d25';
import { FORMATS, layoutText, missingChars, fillTable } from './layout.js?v=c666dbac';
import { parseCards, cardPages, cardSheetPdf, SHEET_FORMAT } from './cards.js?v=98b3d2d5';
import { hasPlaceholder, withoutName, parseNames, seriesLayout, seriesFileNames, MAX_NAMES } from './serie.js?v=692f28a3';
import { drawPage, pagesToPdf, pagesToSvg, pngWithDpi, pngSize, pageToGoodNotes, pageToGoodNotesBook, writeGoodNotesBook, INKS, RULINGS, inkRgb, inkHex, isCustomInk } from './render.js?v=74c9c64a';
import { PAGE_FORMATS } from './goodnotes/writer.js?v=4106fa73';
import { fromBase64 } from './goodnotes/bytes.js?v=62e2da98';
import { isTouch, canShareFiles, saveFile, saveFiles, readFileText } from './save.js?v=40de4346';
import { MAX_LINK, handoffLink, readHandoff, keepFiner, cleanRolls, MAX_ROLL_KEY } from './handoff.js?v=83ffeafd';
import { readTextLink, MAX_LINK_TEXT } from './textlink.js?v=154e0d92';
import { stripMarkdown } from './plaintext.js?v=57245301';
import { fingerprint, changes, contains } from './sync.js?v=bf8c0e4a';
import { DEFAULT_SETTINGS, GRID_SPACINGS, gridSpacing, settleGrid, cleanSettings, pickSettings, lineSpacing, sizeForSpacing, sizeForPaper, sizeMax, layoutOptions as settingsLayout, ownTableOptions, fileBase as textFileBase, docTitle as textDocTitle } from './compose.js?v=42f3375a';
import { layoutSheet, placeAnswers, fillPlan, orderFields } from './worksheet.js?v=c620b915';
import { SheetEditor, openSheetFile, storeSheet, loadSheet, deleteSheet, restoreSheet, forgetSheets, storeFields, restoreFields, pageImage, dropImage, MAX_PAGES } from './sheet.js?v=47bb2a0c';
import { LIST_KEY, readList, isStored, setCurrent, dropSheet, restoreEntry, fieldStats } from './sheetlist.js?v=05edd9d8';
import { createCloud } from './cloud.js?v=3de4fe06';
import { PRESETS, presetById, loadFonts, presetProfile } from './presets.js?v=eb2da8f7';
import { lang, tr } from './i18n.js?v=32ac0f42';
import {
  loses, readPrevious, keepPrevious, forgetPrevious, hasLocalData, forgetLocal, PREV_KEY,
  BACKUP_KEY, readBackup, noteBackup, noteReminded, backupState, wantsReminder,
  WIPE_KEY, announceWipe,
} from './backup.js?v=569ad2c3';

const $ = (id) => document.getElementById(id);
const SETTINGS_KEY = 'handschrift.settings.v1';
const TEXT_KEY = 'handschrift.text.v1';
const TIPS_KEY = 'handschrift.tips.v1';
const EXTRA_KEY = 'handschrift.extra.v1';
const INKS_KEY = 'handschrift.inks.v1';
const MODE_KEY = 'handschrift.mode.v1';
const BIG_KEY = 'handschrift.big.v1';
const FIT_KEY = 'handschrift.fit.v1';
const STEADY_KEY = 'handschrift.steady.v1';
const CARDS_KEY = 'handschrift.cards.v1';
const BOOK_KEY = 'handschrift.goodnotesBook.v1'; // Beta: alle Seiten in einem GoodNotes-Heft (R34)
const ROLLS_KEY = 'handschrift.rolls.v1'; // neu gewürfelte Wörter (R32): {Wort-Schlüssel: wie oft}
const SERIES_KEY = 'handschrift.series.v1'; // Serienbrief (R53): {on, names}
const EXAMPLE_TEXT = lang === 'en' ? `Dear Grandma,

thank you so much for the lovely parcel! The cookies were gone on the very first evening. I hope you are both well and the garden makes it through the autumn.

See you soon and lots of love
Lena` : `Liebe Oma,

vielen Dank für das schöne Paket! Die Plätzchen waren schon am ersten Abend weg. Ich hoffe, euch geht es gut und der Garten übersteht den Herbst.

Bis bald und ganz liebe Grüße
Lena`;
// Karteikarten wie auf der Startseite: je Zeile vorn = hinten (cards.js)
const EXAMPLE_CARDS = lang === 'en' ? 'la mer = the sea\nle ciel = the sky\nla plage = the beach' : 'la mer = das Meer\nle ciel = der Himmel\nla plage = der Strand';

// Adressen der beiden Schritte; die englische Seite hat eigene Namen dafür.
const HASH = lang === 'en' ? { schreiben: 'write', setzen: 'compose' } : { schreiben: 'schreiben', setzen: 'setzen' };
const VIEW_OF = { schreiben: 'schreiben', setzen: 'setzen', write: 'schreiben', compose: 'setzen' };

// Auf Englisch braucht niemand Umlaute: diese Kästchen sind dort freiwillig und erscheinen
// nur, wenn sie schon beschrieben sind (oder über „Fehlt“).
const OPTIONAL = new Set(lang === 'en' ? [...'äöüßÄÖÜ'] : []);
const REQUIRED = FIRST_PASS.map((_, i) => i).filter((i) => !OPTIONAL.has(FIRST_PASS[i]));

// Kann der Browser nicht speichern, meldet cloud.js das einmal. Ist der Speicher voll, gibt
// zuerst cloud.js die Basis für den Abgleich frei, dann noch ein Versuch.
const store = new ProfileStore({
  onStatus: (state) => {
    if (state === 'error' && cloud.dropBase()) { store.save(); return; }
    cloud.localStatus(state);
    warnStorage(state);
  },
});

// Speichern im Browser schlägt fehl (voll, gesperrt, privates Fenster): Jeder weitere Strich ginge
// beim Neuladen verloren. Darum nicht nur einmal kurz melden, sondern immer wieder, mit Sichern.
let storageWarned = 0;
function warnStorage(state) {
  if (state !== 'error') { storageWarned = 0; return; }
  const now = performance.now();
  if (storageWarned && now - storageWarned < 30000) return;
  storageWarned = now;
  toast(tr('Nicht gespeichert: Der Browser-Speicher ist voll oder gesperrt. Sichere die Handschrift als Datei.'),
    { label: tr('Sichern'), run: () => $('export-profile').click() });
}

// ---------- Hilfen ----------

// action: {label, run} zeigt einen Knopf in der Meldung (z. B. Rückgängig) und lässt sie länger stehen.
// ms: wie lange sie steht. Lange Meldungen stehen länger: etwa 60 ms je Zeichen zum Lesen.
let toastTimer = null;
// action: {label, run} oder eine Liste davon (zwei Wege zurück, siehe receiveTextLink). Bei
// zwei Knöpfen steht der Text in einem eigenen span, die Knöpfe darunter (style.css).
function toast(message, action = null, ms = Math.max(action ? 8000 : 2600, 1200 + 60 * String(message).length)) {
  const actions = [action ?? []].flat();
  // Ein offenes Fenster (showModal) macht alles daneben inert: Die Meldung läge gedimmt unter dem
  // Schleier, am Handy ganz verdeckt, und Screenreader sagten sie nicht an. Hat das Fenster eine
  // Zeile dafür (data-toast, „Mehr Formate“), steht sie dort, bis das Fenster zugeht.
  const note = document.querySelector('dialog[open] [data-toast]');
  if (note) { noteInDialog(note, message, actions); return; }
  const el = $('toast');
  el.replaceChildren(actions.length > 1 ? Object.assign(document.createElement('span'), { textContent: message }) : message);
  for (const a of actions) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-quiet';
    btn.type = 'button';
    btn.textContent = a.label;
    btn.addEventListener('click', () => { el.hidden = true; a.run(); });
    el.append(btn);
  }
  el.hidden = false;
  placeToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// Meldung als Zeile im offenen Fenster. Ein Knopf darin (etwa „Zeigen“ für ein übervolles Feld)
// zeigt auf etwas hinter dem Fenster: erst schließen. Die Zeile steht im Bild, auch wenn das
// Fenster auf einem kleinen Bildschirm scrollt.
function noteInDialog(note, message, actions) {
  note.replaceChildren(message);
  for (const a of actions) {
    const btn = Object.assign(document.createElement('button'), { className: 'btn btn-text', type: 'button', textContent: a.label });
    btn.addEventListener('click', () => { note.closest('dialog').close(); a.run(); });
    note.append(' ', btn);
  }
  note.scrollIntoView({ block: 'nearest' });
}

// Die Meldung liegt nie auf den Knöpfen zum Speichern. Am Handy schwebt die Exportleiste unten,
// kurz vor dem Seitenende steht sie aber an ihrem Platz, höher, genau dort, wo die Meldung liegt:
// Ein Tipp auf „Als GoodNotes importieren“ träfe dann „Rückgängig“. Dann steht die Meldung über
// der Leiste; beim Scrollen geht sie mit.
function placeToast() {
  const el = $('toast');
  Object.assign(el.style, { top: '', bottom: '', right: '', marginInline: '', maxWidth: '' });
  if (el.hidden) return;
  if (!$('view-schreiben').hidden) { besideBigCell(el); return; }
  if ($('view-setzen').hidden) return;
  const bar = document.querySelector('#view-setzen .export')?.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  if (!bar?.height || bar.bottom <= box.top || bar.top >= box.bottom) return;
  el.style.bottom = `${Math.round(innerHeight - bar.top + 10)}px`;
}
// Ein Zeichen groß: Das Kästchen reicht oft bis an den unteren Rand (Rechner, iPad quer, iPhone
// mit den Leisten von Safari), wo die Meldung steht. Sie fängt jeden Tipp ab, Striche in der
// Unterlänge gingen dort verloren. Dann steht sie links neben dem Kästchen, wenn dort Platz ist,
// sonst oben unter dem Kopf, über Titel und Fortschritt. Deckt sie auch dort das Kästchen (die
// Seite ist gescrollt), bleibt sie, wo sie weniger davon deckt.
function besideBigCell(el) {
  const cell = document.querySelector('#grid.is-big .cell')?.getBoundingClientRect();
  if (!cell?.height) return;
  const below = el.getBoundingClientRect();
  if (below.top >= cell.bottom || below.bottom <= cell.top || below.left >= cell.right || below.right <= cell.left) return;
  const room = Math.floor(cell.left) - 32; // 16 px Rand zum Fenster und zum Kästchen
  if (room >= 240) {
    Object.assign(el.style, { right: 'auto', marginInline: '0', maxWidth: `${Math.min(560, room)}px` });
    return;
  }
  const head = Math.max(0, document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0);
  Object.assign(el.style, { top: `${Math.round(head + 8)}px`, bottom: 'auto' });
  const cover = (b) => Math.max(0, Math.min(b.bottom, cell.bottom) - Math.max(b.top, cell.top));
  if (cover(el.getBoundingClientRect()) > cover(below)) Object.assign(el.style, { top: '', bottom: '' });
}
// Auch wenn die Leiste ohne Scrollen wandert: Die Vorschau ist fertig, die Ansicht wechselt
const replaceToast = () => { if (!$('toast').hidden) placeToast(); };
addEventListener('scroll', replaceToast, { passive: true });
addEventListener('resize', replaceToast);
new ResizeObserver(replaceToast).observe(document.body);

function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* egal */ }
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Woraus Dateiname und Titel kommen: die ersten Wörter des Texts, der Name des Arbeitsblatts
// oder die erste Karte, dazu das Wort davor.
function nameSource() {
  if (mode === 'sheet' && sheet) return [sheet.name, tr('Handschrift')];
  if (mode === 'cards' && !guest) return [parseCards($('cards-text').value)[0]?.front ?? '', tr('Karteikarten')];
  // Serienbrief: ohne {Name}, die Dateien je Karte tragen den Namen dahinter (seriesFileNames)
  if (seriesOn()) return [withoutName($('text').value), tr('Handschrift')];
  return [$('text').value, tr('Handschrift')];
}

// Dateiname nur aus ASCII, Titel im PDF mit Umlauten (R41; compose.js).
function fileBase() { return textFileBase(...nameSource()); }
function pdfTitle() { return textDocTitle(...nameSource()); }

// ---------- Schritt 1: Kästchen ----------

const grid = new DrawingGrid($('grid'), {
  getCell: (key) => store.getCell(key),
  setCell: (key, strokes) => store.setCell(key, strokes),
});

// Ganze Handschrift austauschen (Datei, Link, Löschen, Google Drive). hand: welche (store.js),
// sonst die gewählte. Google Drive ersetzt immer die Haupt-Handschrift, auch wenn gerade eine
// andere gewählt ist (R49). Ginge dabei etwas verloren, bleibt die bisherige als vorige
// Handschrift im Browser (backup.js); „Vorige Handschrift zurückholen“ im Fuß bringt sie wieder,
// auch Tage später. Die Meldung bietet kurz Rückgängig an. false, solange gerade ein Strich in
// diese Handschrift läuft oder es sie nicht mehr gibt.
function replaceProfile(profile, message, hand = store.activeId) {
  const active = hand === store.activeId;
  if ((active && grid.active) || !store.has(hand)) return false;
  const before = store.profileOf(hand);
  store.replace(hand, profile);
  keepPrevious(before, store.profileOf(hand), Date.now(), hand);
  if (active) {
    updatePrevious();
    grid.undoStack = [];
    resetSlots();
    updateProgress();
    updatePageInfo();
    ownChanged();
    askPersist();
  } else {
    handsChanged(hand);
  }
  if (hand === MAIN) cloud.changed();
  updateBackup();
  const undo = filledCount(before) ? { label: tr('Rückgängig'), run: () => replaceProfile(before, tr('Zurückgeholt'), hand) } : null;
  if (message) toast(message, undo);
  return true;
}

// Google Drive kennt nur die Haupt-Handschrift (R49): Abgleich, Wahl und vorige gelten nur ihr,
// gleich, welche Handschrift gerade gewählt ist. Weitere Handschriften schreibt er nie nach Drive.
const cloud = createCloud({
  getProfile: () => store.main,
  applyProfile: (profile, action, theirs) => {
    const main = store.main;
    const n = changes(main, profile);
    // Gewählt: die aus Google Drive, oder „Leer, wie in Google Drive“ (dann bleibt höchstens, was
    // seit der Wahl hier geschrieben wurde)
    const fromDrive = theirs ? filledCount(theirs) : filledCount(profile);
    const message = action !== 'choice' && store.activeId !== MAIN
      ? tr('„{name}“ hat einen neuen Stand aus Google Drive.', { name: handName(MAIN) })
      : !filledCount(main) ? tr('Handschrift geladen')
        : action === 'choice' ? (fromDrive ? tr('Handschrift aus Google Drive geladen')
          : filledCount(profile) ? tr('Gelöscht, wie in Google Drive. Was du danach geschrieben hast, bleibt.') : tr('Gelöscht, wie in Google Drive'))
          : !n.changed && !n.removed ? tr('{n} Kästchen von deinen anderen Geräten dazu', { n: n.added })
            : tr('Neuer Stand von einem anderen Gerät');
    return replaceProfile(profile, message, MAIN);
  },
  toast,
  onChange: () => { updateProgress(); updatePageInfo(); updateBackup(); updateHandNote(); },
  onSynced: () => updateBackup(),
  choose: chooseProfile,
  keep: (theirs, next) => {
    const kept = keepPrevious(theirs, next, Date.now(), MAIN);
    updatePrevious();
    return kept;
  },
  askSignOut,
  // Steht im Fenster „Geräte verbinden“: was abgeglichen wird und was nicht
  handsNote: () => onlyMainNote(),
});

// Gibt es weitere Handschriften, sagen Fenster rund um Google, dass nur eine abgeglichen wird.
function onlyMainNote() {
  return store.list.length ? tr('Mit Google abgeglichen wird nur „{name}“. Deine anderen Handschriften liegen nur auf diesem Gerät.', { name: handName(MAIN) }) : '';
}

// Erster Abgleich mit Google, und hier wie in Drive liegt je eine andere Handschrift (etwa ein
// geteiltes iPad oder ein altes Handy): nicht still mischen, sondern fragen. Die andere bleibt
// hier als vorige Handschrift. Esc oder „Später“: Der Abgleich wartet auf die Wahl.
// Fehlt in Drive nur etwas von hier (oder ist die Kopie dort leer), kann es dort gelöscht worden
// sein, etwa auf einem anderen Gerät. Dann sagt die Frage das; zusammenlegen wäre dasselbe wie
// „Die von diesem Gerät“ und fällt weg.
function chooseProfile({ local, theirs }) {
  const n = filledCount(theirs);
  const m = filledCount(local);
  const part = contains(local, theirs);
  return new Promise((resolve) => {
    askDialog({
      title: tr('Welche Handschrift soll bleiben?'),
      text: [
        !n ? tr('Die Handschrift in deinem Google Drive ist leer. Vielleicht wurde sie auf einem anderen Gerät gelöscht. Auf diesem Gerät liegt noch eine mit {m} Kästchen.', { m })
          : part ? tr('In deinem Google Drive liegt dieselbe Handschrift wie hier, aber mit weniger Kästchen: {n} statt {m}.', { n, m })
            : tr('In deinem Google Drive liegt eine Handschrift mit {n} Kästchen, auf diesem Gerät eine andere mit {m}.', { n, m }),
        n && part ? tr('Hast du sie auf einem anderen Gerät gelöscht, nimm die aus Google Drive. Hast du hier nur weitergeschrieben, nimm die von diesem Gerät.') : null,
        tr('Die andere bleibt auf diesem Gerät als vorige Handschrift. „Vorige Handschrift zurückholen“ bringt sie wieder.'),
        part ? null : tr('„Beide zusammenlegen“ nimmt aus Google Drive nur, was hier fehlt.'),
        onlyMainNote(),
      ],
      choices: [
        { label: n ? tr('Die aus Google Drive') : tr('Leer, wie in Google Drive'), kind: 'primary', run: () => resolve('remote') },
        { label: tr('Die von diesem Gerät'), run: () => resolve('local') },
        part ? null : { label: tr('Beide zusammenlegen'), run: () => resolve('merge') },
        { label: tr('Später'), kind: 'text', run: () => resolve(null) },
      ].filter(Boolean),
      onDismiss: () => resolve(null),
    });
  });
}

// Abmelden: Auf einem geteilten Gerät (Schule) soll die Handschrift nicht für die Nächste
// liegen bleiben. Darum anbieten, sie auch hier zu löschen. Fehlt in Drive noch etwas von hier,
// erst abgleichen anbieten; danach fragt das Fenster wieder (synced), denn abgemeldet ist dann
// noch niemand.
function askSignOut(synced = false) {
  const cells = filledCount(store.main);
  const unsynced = cells > 0 && !cloud.current;
  askDialog({
    title: tr('Von Google abmelden?'),
    text: [
      synced && !unsynced ? tr('Abgeglichen. Deine Handschrift bleibt in Google Drive.') : tr('Deine Handschrift bleibt in Google Drive.'),
      unsynced ? tr('Die letzten Änderungen sind aber noch nicht dort. Gleiche erst ab, sonst fehlen sie in Google Drive.') : null,
      cells ? tr('Auf einem geteilten Gerät, etwa in der Schule, lösch die Handschrift auch hier. Sonst kann jemand anderes mit ihr schreiben.') : null,
      cells && store.list.length ? tr('„Abmelden und hier löschen“ löscht nur „{name}“. Deine anderen Handschriften bleiben auf diesem Gerät.', { name: handName(MAIN) }) : null,
    ],
    choices: [
      unsynced ? { label: tr('Erst abgleichen'), kind: 'primary', run: async () => { if (await cloud.syncNow() && cloud.on) askSignOut(true); } } : null,
      { label: tr('Abmelden'), kind: unsynced ? undefined : 'primary', run: () => cloud.disconnect() },
      cells ? { label: tr('Abmelden und hier löschen'), kind: 'danger', run: () => { cloud.disconnect(null); removeHandwriting(); } } : null,
      { label: tr('Abbrechen'), kind: 'text' },
    ].filter(Boolean),
  });
}

// Handschrift von diesem Gerät nehmen, samt voriger, ohne Rückgängig (sonst läge sie ja noch
// da). Text, Einstellungen und Arbeitsblätter bleiben; alles löscht „Alle Daten löschen“. Nur
// die Haupt-Handschrift, die mit Google abgeglichene; weitere bleiben (R49).
function removeHandwriting() {
  store.replace(MAIN, createProfile());
  forgetPrevious(MAIN);
  if (store.activeId === MAIN) {
    grid.undoStack = [];
    resetSlots();
    updateProgress();
    updatePageInfo();
    updatePrevious();
    ownChanged();
    grid.goTo(0);
  } else {
    handsChanged(MAIN);
  }
  updateBackup();
  toast(store.list.length ? tr('Abgemeldet. „{name}“ ist nicht mehr auf diesem Gerät.', { name: handName(MAIN) })
    : tr('Abgemeldet. Deine Handschrift ist nicht mehr auf diesem Gerät.'));
}

// Kästchen in Schreibreihenfolge: die feste Liste, dann freiwillige Gruppen (Akzente, Mathe), eigene
// Zeichen (über „Fehlt“ dazugekommen), dann, wenn eingeschaltet, die Zusatz-Durchgänge. Zwei Abschnitte: die Basis
// (jedes Zeichen einmal) und alles Freiwillige danach. draw.js beginnt dort eine neue Seite.
let extrasOn = false;
let customChars = []; // eigene Zeichen mit Kästchen, auch gerade geleerte
let shownOptional = new Set(); // freiwillige Kästchen (Umlaute auf Englisch), die trotzdem dastehen
// Freiwillige Gruppen (Akzente, Mathe), die im Raster stehen: eingeschaltet, über „Fehlt“ dazugekommen
// oder mit etwas darin. Gespeichert wird nur das Geschriebene: Nach dem Neuladen stehen die Gruppen
// da, in denen etwas steht (resetSlots). Leere stehen nie ohne ihren Knopf zum Ausblenden da.
const groupsOn = new Set();
// Knopf zum Ein- und Ausblenden und der Hinweis beim Einschalten, je Gruppe. Die Knöpfe sind kurz,
// damit alle drei in einer Zeile stehen (style.css, .more-row); was die Gruppe enthält, sagt der Hinweis.
const GROUP_TEXT = {
  accents: [tr('+ Akzente'), tr('Akzente ausblenden')],
  math: [tr('+ Mathe-Zeichen'), tr('Mathe-Zeichen ausblenden')],
};
const GROUP_HINT = {
  accents: tr('Schreib jeden Akzent einmal. Beim Setzen kommt er auf jeden passenden Buchstaben, ´ etwa auf é, á und ó.'),
  math: tr('Schreib jedes Zeichen so hoch und so groß, wie es neben den Buchstaben stehen soll.'),
};

const hasExtraCells = () => Object.keys(store.profile.cells).some((k) => Number(k) >= BASE_CELLS);
const showsCell = (i) => !OPTIONAL.has(CELL_CHARS[i]) || shownOptional.has(i) || Boolean(store.getCell(i));
const groupFilled = (g) => g.chars.some((c) => store.getCell(c)?.length);
const groupShown = (g) => groupsOn.has(g.id) || groupFilled(g);

function buildSlots() {
  const fixed = (from, to) => CELL_CHARS.slice(from, to)
    .map((char, k) => ({ key: from + k, char, group: CELL_GROUPS[from + k], section: from + k < FIRST_PASS.length ? 'basis' : 'more' }))
    .filter(({ key }) => showsCell(key));
  return [
    ...fixed(0, BASE_CELLS),
    ...GROUPS.filter(groupShown).flatMap((g) => g.chars.map((char) => ({ key: char, char, group: g.group, section: 'more' }))),
    ...customChars.map((char) => ({ key: char, char, group: 'Eigene Zeichen', section: 'more' })),
    ...(extrasOn ? fixed(BASE_CELLS, CELL_CHARS.length) : []),
  ];
}

// Nach Laden, Löschen oder Mitnehmen-Link: Kästchen neu aus dem Profil. Eine eingeschaltete, leere
// Gruppe bleibt nur, wenn die Basis fertig ist: Nach „Handschrift löschen“ beginnt man von vorn.
function resetSlots() {
  customChars = Object.keys(store.profile.custom).filter((c) => !groupOf(c));
  extrasOn = readJson(EXTRA_KEY) === true || hasExtraCells();
  const basisDone = basisCount() === REQUIRED.length;
  for (const g of GROUPS) {
    if (groupFilled(g) || (basisDone && groupsOn.has(g.id))) groupsOn.add(g.id);
    else groupsOn.delete(g.id);
  }
  grid.setSlots(buildSlots());
}

function applyGridColors() {
  grid.setColors({ guide: cssVar('--guide'), base: cssVar('--guide-strong'), ink: cssVar('--ink'), ghost: cssVar('--ghost') });
}

function layoutGrid() {
  const width = $('grid').clientWidth || window.innerWidth - 64;
  // So viele Reihen, wie unter der Werkzeugleiste ohne Scrollen sichtbar sind.
  const top = $('grid').getBoundingClientRect().top + window.scrollY;
  const height = Math.max(260, window.innerHeight - top - 16);
  grid.layout(width, height);
}

// Zwei Phasen: erst jedes Zeichen einmal (Basis), dann freiwillige Varianten.
// Eigene Zeichen zählen nicht mit, die Zusatz-Durchgänge nur, wenn eingeschaltet.
const basisCount = () => REQUIRED.filter((i) => store.getCell(i)).length;
let basisReady = false; // Stand beim letzten updateProgress(): jedes Zeichen einmal da

function updateProgress() {
  const fixed = grid.slots.filter((s) => typeof s.key === 'number');
  const total = fixed.length;
  const n = fixed.filter((s) => store.getCell(s.key)).length;
  const basisTotal = REQUIRED.length;
  const basis = basisCount();
  const basisDone = basis === basisTotal;
  basisReady = basisDone;
  const extraDone = n - fixed.filter((s) => s.key < FIRST_PASS.length && store.getCell(s.key)).length;
  const extraTotal = total - fixed.filter((s) => s.key < FIRST_PASS.length).length;
  $('pass-label').textContent = basisDone ? tr('Varianten, freiwillig') : tr('Basis');
  $('count').textContent = basisDone ? extraDone : basis;
  $('total').textContent = basisDone ? extraTotal : basisTotal;
  // Der Balken zählt dasselbe wie die Zahl darüber: erst die Basis, danach die Varianten
  $('bar-fill').style.width = `${basisDone ? (100 * extraDone) / Math.max(1, extraTotal) : (100 * basis) / basisTotal}%`;
  // Die Zahl steht schon in der Fortschrittszeile; der Hinweis nennt stattdessen, was fehlt (M11)
  const missing = REQUIRED.filter((i) => !store.getCell(i)).map((i) => FIRST_PASS[i]);
  $('phase-hint').textContent = n === total
    ? tr('Alles ausgefüllt.')
    : basisDone
      ? tr('Alle Zeichen da. Varianten sind freiwillig.')
      : missing.length === 1
        ? tr('Es fehlt noch: {chars}', { chars: missing[0] })
        : missing.length <= 12
          ? tr('Es fehlen noch: {chars}', { chars: missing.join(' ') })
          : tr('Jedes Zeichen einmal.');
  // Basis fertig: Setzen ist jetzt die Hauptaktion, die Varianten bleiben freiwillig
  $('to-compose').classList.toggle('btn-primary', basisDone);
  $('to-compose').textContent = basisDone ? tr('Fertig, jetzt Text setzen') : tr('Weiter zum Setzen');
  $('to-compose').dataset.done = tr('Fertig, jetzt Text setzen'); // hält die Breite dafür frei (style.css)
  // Ausblenden nur, solange in den Zusatz-Durchgängen noch nichts steht.
  $('more-passes').hidden = !basisDone || (extrasOn && hasExtraCells());
  $('more-passes').textContent = extrasOn ? tr('Zusatz-Durchgänge ausblenden') : tr('+ {n} Durchgänge', { n: EXTRA_PASSES });
  // Freiwillige Gruppen ebenso: einschalten nach der Basis, ausblenden, solange darin nichts steht
  // (auch vor dem Ende der Basis, wenn „Fehlt“ eine Gruppe dazugeholt hat)
  for (const g of GROUPS) {
    $(`group-${g.id}`).hidden = groupFilled(g) || (!basisDone && !groupsOn.has(g.id));
    $(`group-${g.id}`).textContent = GROUP_TEXT[g.id][groupsOn.has(g.id) ? 1 : 0];
  }
  $('undo').disabled = grid.undoStack.length === 0;
  updateTips(n);
}

// Überschrift einer Kästchen-Gruppe in der Sprache der Seite (charset.js hat sie auf Deutsch).
function groupLabel(group) {
  const m = /^Zusatz (\d+)\/(\d+)$/.exec(group ?? '');
  return m ? tr('Zusatz {a}/{b}', { a: m[1], b: m[2] }) : tr(group ?? '');
}

// Seitenzähler: Er zählt nur im eigenen Abschnitt. In der Basis sieht man so, nach wie vielen
// Seiten das Nötige geschafft ist; die Varianten danach zählen für sich.
function updatePageInfo() {
  const last = grid.pageEnd - 1;
  const groups = [...new Set([grid.slots[grid.first]?.group, grid.slots[last]?.group])];
  $('page-group').textContent = groups.map(groupLabel).join(', ');
  // Ein Zeichen groß: Jede Seite ist ein Kästchen, die Pfeile gehen eins weiter
  const big = grid.big;
  const part = grid.sectionPage;
  const at = { a: part.at + 1, b: part.of };
  const basis = part.section === 'basis';
  $('page-info').textContent = big
    ? (basis ? tr('Kästchen {a} von {b}. Danach ist alles freiwillig.', at) : tr('Kästchen {a} von {b}. Alles hier ist freiwillig.', at))
    : (basis ? tr('Seite {a} von {b}. Danach ist alles freiwillig.', at) : tr('Seite {a} von {b}. Alles hier ist freiwillig.', at));
  const labels = big ? [tr('Voriges Kästchen'), tr('Nächstes Kästchen')] : [tr('Vorherige Seite'), tr('Nächste Seite')];
  for (const [id, label, key] of [['prev', labels[0], '←'], ['next', labels[1], '→']]) {
    $(id).setAttribute('aria-label', label);
    $(id).title = `${label} (${key})`;
  }
  $('prev').disabled = grid.page === 0;
  $('next').disabled = grid.page >= grid.pageCount - 1;
  // Seite voll: der Pfeil nach rechts wird zur Hauptaktion. Nicht bei einem Zeichen groß, dort
  // kommt das nächste nach der Pause von selbst, und nicht auf der letzten Seite der Basis: Danach
  // kommen nur freiwillige Varianten. Ist die Basis fertig, ist „Fertig, jetzt Text setzen“ die
  // Hauptaktion (Gold), auf jeder Seite; ein zweiter goldener Knopf daneben wäre einer zu viel (G31).
  $('next').classList.toggle('nudge', !big && !$('next').disabled && grid.pageDone && !basisReady && !(basis && part.last));
}

// „Ein Zeichen groß“ (draw.js): ein Kästchen über die ganze Breite, nach einer Pause das nächste,
// mit dem Finger blättert man durch Wischen. Die Wahl bleibt gespeichert.
let bigHint = ''; // Text des Hinweises beim Einschalten, solange er stehen kann
function setBig(on, { announce = false } = {}) {
  grid.setBig(on);
  $('big-mode').setAttribute('aria-pressed', String(grid.big));
  document.documentElement.classList.toggle('is-big', grid.big);
  if (!$('view-schreiben').hidden) layoutGrid();
  updatePageInfo();
  if (announce && grid.big) {
    bigHint = bigHintText();
    toast(bigHint);
  } else {
    dropBigHint();
  }
}
// Der Hinweis beim Einschalten sagt, wie man blättert. Mit Stift blättert der Finger nicht
// (draw.js: Nach dem ersten Stiftstrich ist er die Hand), dann bleiben die Pfeile.
function bigHintText() {
  const how = grid.penSeen ? tr('Zum Blättern tippst du auf die Pfeile.')
    : isTouch() ? tr('Zum Blättern wischst du mit dem Finger seitlich über den Rand des Kästchens.')
      : tr('Mit den Pfeiltasten blätterst du.');
  return `${tr('Nach einer kurzen Pause kommt das nächste Zeichen.')} ${how}`;
}
const bigHintShown = () => Boolean(bigHint) && !$('toast').hidden && $('toast').textContent === bigHint;
// Modus wieder aus oder „Setzen“ offen: Der Hinweis stimmt nicht mehr, er geht gleich weg
function dropBigHint() {
  if (bigHintShown()) $('toast').hidden = true;
  bigHint = '';
}
$('big-mode').addEventListener('click', () => {
  const on = !grid.big;
  writeJson(BIG_KEY, on);
  setBig(on, { announce: true });
});

// „Ruhige Hand“ (draw.js): glättet jeden neuen Strich gegen Zittern, 0 = aus wie bisher. Die Wahl
// bleibt gespeichert. Schon geschriebene Kästchen ändert sie nicht, das sagt die Meldung.
function showSteady() {
  const v = grid.steady;
  const text = v ? `${Math.round(v * 100)} %` : tr('aus');
  $('steady').value = v;
  $('steady-out').textContent = text;
  $('steady').setAttribute('aria-valuetext', text);
  $('steady').style.setProperty('--fill', `${100 * v}%`);
}
grid.setSteady(readJson(STEADY_KEY));
showSteady();
$('steady').addEventListener('input', () => {
  grid.setSteady($('steady').value);
  writeJson(STEADY_KEY, grid.steady);
  showSteady();
});
$('steady').addEventListener('change', () => {
  toast(grid.steady ? tr('Ruhige Hand glättet ab jetzt jeden neuen Strich. Was schon in den Kästchen steht, bleibt, wie es ist.') : tr('Ruhige Hand ist aus.'));
});

// Kurze Anleitung, bis sie weggeklickt wird oder die ersten Felder sitzen.
function updateTips(filled) {
  const was = $('tips').hidden;
  $('tips').hidden = readJson(TIPS_KEY) === 'closed' || filled >= 6;
  if (was !== $('tips').hidden && !$('view-schreiben').hidden) layoutGrid();
}
$('tips-close').addEventListener('click', () => { writeJson(TIPS_KEY, 'closed'); updateTips(0); });
// Auf Mac, iPad und iPhone heißt die Taste für Rückgängig ⌘, nicht Strg (beide gehen, siehe unten).
// Ein iPad meldet sich wie ein Mac. Auf Touch ohne Tastatur nennt die Anleitung stattdessen den
// Rückgängig-Pfeil (style.css, .keys-touch).
if (/mac|iphone|ipad|ipod/i.test(navigator.userAgentData?.platform || navigator.platform || '')) {
  $('mod-key').textContent = '⌘';
  $('undo').title = tr('Rückgängig (⌘Z)');
}

$('grid').addEventListener('pagechange', updatePageInfo);
// Ein Kästchen hat sich geändert (Strich, Löschen, Rückgängig, „Form nicht mehr verwenden“)
function cellsChanged() {
  const wasReady = basisReady;
  updateProgress();
  updatePageInfo();
  ownChanged();
  if (store.activeId === MAIN) cloud.changed(); // weitere Handschriften kommen nie nach Google Drive
  askPersist();
  laterBackup();
  // Gerade das letzte Zeichen der Basis geschrieben: jetzt lohnt sich Sichern.
  if (basisReady && !wasReady) remindBackup();
}
$('grid').addEventListener('change', cellsChanged);
$('grid').addEventListener('pendetected', () => {
  $('pen-chip').hidden = false;
  // Steht der Hinweis zum Wischen noch, stimmt er mit dem Stift nicht mehr
  if (bigHintShown()) {
    bigHint = bigHintText();
    $('toast').textContent = bigHint;
  }
});
$('prev').addEventListener('click', () => grid.goTo(grid.page - 1));
$('next').addEventListener('click', () => grid.goTo(grid.page + 1));
$('undo').addEventListener('click', () => { if (!grid.undo()) toast(tr('Nichts rückgängig zu machen')); });
$('more-passes').addEventListener('click', () => {
  extrasOn = !extrasOn;
  writeJson(EXTRA_KEY, extrasOn);
  grid.setSlots(buildSlots());
  if (extrasOn) {
    grid.goToKey(BASE_CELLS);
    toast(tr('Noch fünfmal alles, freiwillig'));
  }
  updateProgress();
  updatePageInfo();
});
for (const g of GROUPS) {
  $(`group-${g.id}`).addEventListener('click', () => {
    const on = !groupsOn.has(g.id);
    if (on) groupsOn.add(g.id);
    else groupsOn.delete(g.id);
    grid.setSlots(buildSlots());
    if (on) {
      grid.goToKey(g.chars[0]);
      toast(GROUP_HINT[g.id]);
    }
    updateProgress();
    updatePageInfo();
  });
}
// Wer gerade eben selbst geschrieben hat, will beim Setzen die eigene Schrift sehen.
$('to-compose').addEventListener('click', () => {
  if (filledCount(store.profile) && settings.hand !== 'own') chooseHand('own');
});

// Tasten: Strg/Cmd+Z macht rückgängig, Pfeile blättern. Nicht beim Tippen im Textfeld. Auf einem
// Regler („Ruhige Hand“) bleibt Strg+Z das Rückgängig der Kästchen; die Pfeile stellen dort den
// Regler, denn wer ihn mit der Tastatur gewählt hat, will ihn stellen.
document.addEventListener('keydown', (e) => {
  if ($('view-schreiben').hidden || e.target.closest('input:not([type="range"]), textarea, [contenteditable]')) return;
  if (document.querySelector('.app').inert) return; // gerade wird alles gelöscht
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (!grid.undo()) toast(tr('Nichts rückgängig zu machen'));
  } else if (e.target.closest('input')) {
    // Regler: Pfeile gehören ihm
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    e.preventDefault();
    grid.goTo(grid.page + (e.key === 'ArrowRight' ? 1 : -1));
  }
});

// Sichern als Datei. Auch für „Mitnehmen“, wenn der Link zu lang würde (askLongLink). Die
// Einstellungen (Größe, Papier, Stift …) kommen mit: Das Agenten-Paket (agent/make.mjs) nimmt sie
// als Grundlage, damit eine Datei vom KI-Agenten aussieht wie aus der App. „Laden“ übernimmt nur
// die Handschrift. shared: Meldung nach dem Teilen-Menü (Knopf „Als Datei teilen“), sonst „Gesichert“.
// Gesichert wird die gewählte Handschrift, mit ihrem Namen, falls sie einen hat (R49).
async function exportProfile({ shared = tr('Gesichert') } = {}) {
  const hand = store.activeId;
  const name = store.nameOf(hand);
  const json = JSON.stringify({ ...createProfile(), cells: store.profile.cells, custom: store.profile.custom, settings, ...(name ? { name } : {}) });
  const print = fingerprint(store.profile);
  const basisDone = basisReady; // für den Stand in der Datei, nicht den nach dem Teilen-Menü
  const fileName = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  try {
    const how = await saveFile(`${tr('Handschrift-Profil')}${fileName ? ` ${fileName}` : ''}.json`, new TextEncoder().encode(json));
    noteBackup(print, { basisDone, hand });
    updateBackup();
    toast(how === 'shared' ? shared : tr('Gesichert'));
  } catch (e) {
    if (e?.code !== 'declined') toast(e?.message ?? tr('Sichern fehlgeschlagen'));
  }
}
$('export-profile').addEventListener('click', () => exportProfile());

// Laden: Liegt hier schon eine andere Handschrift, erst fragen, wie beim Mitnehmen-Link: als
// neue Handschrift speichern (R49) oder die gewählte ersetzen. Gehört die Datei zu einer anderen
// eigenen Handschrift hier (sie bringt nur dazu), kommt sie dorthin.
$('import-profile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  let profile;
  try {
    profile = parseProfile(await readFileText(file));
  } catch (err) {
    toast(err.message || tr('Datei nicht lesbar'));
    return;
  }
  // Die Handschrift liegt ja schon als Datei: Das zählt als gesichert, mit dem Datum der Datei.
  // Schreibt man danach die Basis fertig, kommt die Erinnerung trotzdem (backup.js).
  const fileAt = file.lastModified > 0 ? Math.min(file.lastModified, Date.now()) : Date.now();
  const n = filledCount(profile);
  const loaded = () => {
    noteBackup(fingerprint(store.profile), { basisDone: basisReady, at: fileAt, hand: store.activeId });
    updateBackup();
    grid.goToFirstEmpty();
  };
  // belongs: Die Datei gehört zu dieser Handschrift (matchingHand), sonst ersetzt sie sie
  const load = (hand = store.activeId, belongs = false) => {
    if (hand !== store.activeId && !switchHand(hand)) return;
    if (!replaceProfile(profile, belongs ? tr('Die Datei gehört zur Handschrift „{name}“: {n} Kästchen geladen.', { name: handName(hand), n }) : tr('{n} Kästchen geladen', { n }))) return;
    loaded();
  };
  const loadNew = async () => {
    const name = await askHandName({
      title: tr('Als neue Handschrift speichern'),
      text: tr('Die Handschrift aus der Datei kommt neben deine. Sie liegt nur auf diesem Gerät.'),
      value: profile.name ?? '',
      ok: tr('Speichern'),
    });
    if (name === null || !addHand(name, profile)) return;
    chooseHand('own');
    toast(tr('„{name}“ ist gespeichert und gewählt ({n} Kästchen).', { name, n }));
    loaded();
  };
  const mine = filledCount(store.profile);
  const fits = !loses(store.profile, profile);
  const match = !fits || !mine ? matchingHand(profile) : null;
  if (match) { load(match, true); return; }
  if (!mine || fits) { load(); return; }
  // Ersetzt wird die Handschrift, die Frage und Knopf nennen, auch wenn ein zweiter Tab
  // inzwischen eine andere gewählt hat
  const target = store.activeId;
  askDialog({
    title: tr('Andere Handschrift laden?'),
    text: [
      store.list.length || store.mainName
        ? tr('Die Datei bringt eine Handschrift mit {n} Kästchen. Gewählt ist hier „{name}“ mit {m}. Willst du sie als neue Handschrift speichern oder „{name}“ ersetzen?', { n, m: mine, name: handName(store.activeId) })
        : tr('Die Datei bringt eine Handschrift mit {n} Kästchen. Auf diesem Gerät gibt es schon eine mit {m}. Willst du sie als neue Handschrift speichern oder deine ersetzen?', { n, m: mine }),
      tr('Ersetzt du, bleibt die bisherige aufgehoben. Unten holt „Vorige Handschrift zurückholen“ sie wieder.'),
    ],
    choices: [
      { label: tr('Als neue Handschrift speichern'), kind: 'primary', run: loadNew },
      { label: replaceLabel(target), run: () => load(target) },
      { label: tr('Meine behalten'), run: () => toast(tr('Deine Handschrift bleibt')) },
    ],
  });
});

// Eine eigene Handschrift außer der gewählten, die in `profile` ganz steckt (Datei oder Link
// bringen nur dazu): Dann gehört es zu ihr, und es braucht keine Frage.
function matchingHand(profile) {
  return store.hands.map((h) => h.id).find((id) => {
    if (id === store.activeId) return false;
    const theirs = store.profileOf(id);
    return filledCount(theirs) && !loses(theirs, profile);
  }) ?? null;
}
// Knopf zum Ersetzen mit demselben Namen wie in der Frage: „Meine ersetzen“ nur, solange die erste
// Handschrift keinen eigenen Namen hat, sonst „„Lena“ ersetzen“
const replaceLabel = (id = store.activeId) => (id === MAIN && !store.mainName ? tr('Meine ersetzen') : tr('„{name}“ ersetzen', { name: handName(id) }));

// Vorige Handschrift (backup.js): nach jedem Ersetzen, bei dem etwas verloren ging. Zurückholen
// tauscht, die gerade aktuelle wird dabei zur vorigen; so geht keine verloren.
function updatePrevious() {
  const prev = readPrevious(store.activeId);
  $('restore-prev').hidden = !prev;
  $('restore-prev').title = prev ? tr('Handschrift mit {n} Kästchen, ersetzt: {date}', { n: prev.count, date: dayLabel(prev.at) }) : '';
}
$('restore-prev').addEventListener('click', () => {
  const prev = readPrevious(store.activeId);
  if (!prev) { updatePrevious(); return; }
  if (replaceProfile(prev.profile, tr('Vorige Handschrift zurückgeholt ({n} Kästchen)', { n: prev.count }))) grid.goToFirstEmpty();
});

// Tag in Worten: heute, gestern, sonst das Datum in der Sprache der Seite.
function dayLabel(time) {
  const day = (t) => new Date(t).toDateString();
  if (day(time) === day(Date.now())) return tr('heute');
  if (day(time) === day(Date.now() - 864e5)) return tr('gestern');
  return new Date(time).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
}

// Frage in einem Fenster (Laden, Löschen, Sichern): Titel, Absätze und Knöpfe
// ({label, run, kind: 'primary' | 'danger' | 'text'}). Jeder Knopf schließt das Fenster, Esc auch
// (dann passiert nichts außer onDismiss). Leise Knöpfe stehen rechts; bei gefährlichen Wahlen
// liegt der Fokus dort.
let askDismiss = null; // onDismiss der offenen Frage
function dismissAsk() {
  const run = askDismiss;
  askDismiss = null;
  run?.();
}
// Zu ohne Wahl (Esc). Ist das Fenster schon wieder offen, gehörte das Ereignis zur vorigen Frage.
$('ask-dialog').addEventListener('close', () => { if (!$('ask-dialog').open) dismissAsk(); });
function askDialog({ title, text, choices, onDismiss = null }) {
  const dialog = $('ask-dialog');
  if (dialog.open) {
    dialog.close();
    dismissAsk();
  }
  askDismiss = onDismiss;
  $('ask-title').textContent = title;
  $('ask-text').replaceChildren(...text.filter(Boolean).map((t) => Object.assign(document.createElement('p'), { textContent: t })));
  const buttons = choices.map(({ label, run, kind }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = { primary: 'btn btn-primary', danger: 'btn btn-danger', text: 'btn btn-text' }[kind] ?? 'btn';
    btn.textContent = label;
    btn.addEventListener('click', () => { askDismiss = null; dialog.close(); run?.(); });
    return btn;
  });
  const quiet = buttons.filter((b) => b.classList.contains('btn-text'));
  const spacer = Object.assign(document.createElement('span'), { className: 'spacer' });
  $('ask-actions').replaceChildren(...buttons.filter((b) => !quiet.includes(b)), spacer, ...quiet);
  dialog.showModal();
  if (choices.some((c) => c.kind === 'danger')) quiet[0]?.focus();
  // Ist das Fenster höher als der Bildschirm (Handy quer), oben anfangen: Der Browser setzt den
  // Fokus auf den ersten Knopf und scrollt dafür, die Überschrift wäre dann angeschnitten. Tab
  // führt von hier zum ersten Knopf.
  else if (dialog.scrollHeight > dialog.clientHeight + 1) {
    dialog.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
}

// Dauerhafter Speicher: Sonst darf der Browser den Speicher der Seite von selbst löschen, bei
// Platzmangel und Safari auch nach 7 Tagen ohne Besuch. Ob die Bitte davor schützt, entscheidet
// der Browser: Chrome und Safari still, Firefox fragt nach. Einmal je Sitzung, sobald etwas
// geschrieben ist (beim Start, nach einem Strich oder Laden).
let persisted = null; // true, false oder null (unbekannt; ohne navigator.storage)
let persistAsked = false;
function askPersist() {
  if (persisted !== false || persistAsked || !navigator.storage?.persist || !filledCount(store.profile)) return;
  persistAsked = true;
  navigator.storage.persist().then((v) => { persisted = Boolean(v); }, () => {});
}

// Zuletzt gesichert (im Fuß): als Datei oder per Google Drive (backup.js). Der Punkt leuchtet,
// wenn der jetzige Stand gesichert ist, und ist rot, solange die fertige Basis nur hier liegt.
// Mit Google gesichert ist nur die Haupt-Handschrift (R49).
const currentBackup = () => backupState({
  file: readBackup(store.activeId), cloud: store.activeId === MAIN ? cloud.synced : null, print: fingerprint(store.profile), basisDone: basisReady,
});
let backupTimer = null;
function updateBackup() {
  clearTimeout(backupTimer);
  backupTimer = null;
  const btn = $('backup-state');
  btn.hidden = !filledCount(store.profile);
  if (btn.hidden) return;
  const { at, state } = currentBackup();
  const text = $('backup-text');
  text.textContent = tr('Zuletzt gesichert: {when}', { when: at ? dayLabel(at) : tr('nie') });
  if (state) text.dataset.state = state;
  else delete text.dataset.state;
}
// Nach Strichen: nicht bei jedem neu rechnen
function laterBackup() {
  backupTimer ??= setTimeout(updateBackup, 1000);
}

// Sichern erklären und anbieten; auto: die einmalige Erinnerung (remindBackup).
function askBackup(auto = false) {
  const { at, current } = currentBackup();
  // Weitere Handschriften (R49) kommen nie nach Google Drive: für sie zählt nur die Datei
  const main = store.activeId === MAIN;
  const google = main && cloud.available && !cloud.on;
  // Angemeldet, aber es wird gerade nicht abgeglichen (Token abgelaufen, Wahl offen, Fehler)
  const paused = main && cloud.on && !cloud.live;
  const name = handName(store.activeId);
  const where = main && cloud.live
    ? tr('Du bist mit Google angemeldet. Jede Änderung landet nach ein paar Sekunden auch in deinem Google Drive.')
    : paused
      ? tr('Du bist mit Google angemeldet, gerade wird aber nicht abgeglichen. Neues kommt erst mit dem nächsten Abgleich in dein Google Drive.')
      : !main
        ? [cloud.on ? tr('Mit Google abgeglichen wird nur „{name}“.', { name: handName(MAIN) }) : '', tr('„{name}“ liegt nur in diesem Browser.', { name }),
          persisted ? tr('Er hat zugesagt, sie dauerhaft aufzubewahren. Löschst du die Browserdaten oder verlierst du das Gerät, ist sie trotzdem weg.')
            : tr('Der darf sie von selbst löschen. Safari etwa tut das, wenn du Siebwrite 7 Tage lang nicht öffnest.')].filter(Boolean).join(' ')
        : persisted
          ? tr('Deine Handschrift liegt nur in diesem Browser. Er hat zugesagt, sie dauerhaft aufzubewahren. Löschst du die Browserdaten oder verlierst du das Gerät, ist sie trotzdem weg.')
          : tr('Deine Handschrift liegt nur in diesem Browser. Der darf sie von selbst löschen. Safari etwa tut das, wenn du Siebwrite 7 Tage lang nicht öffnest.');
  const when = at
    ? [tr('Zuletzt gesichert: {when}.', { when: dayLabel(at) }), current ? '' : tr('Seitdem hast du weitergeschrieben.')].join(' ').trim()
    : auto ? null : tr('Du hast sie noch nie gesichert.');
  askDialog({
    title: auto ? tr('Alle Zeichen da. Jetzt sichern?') : main ? tr('Handschrift sichern') : tr('„{name}“ sichern', { name }),
    text: [
      where,
      when,
      tr('Sichere sie als Datei. Mit „Laden“ holst du sie jederzeit zurück, auch auf einem anderen Gerät.'),
      store.list.length ? tr('Jede Handschrift sicherst du einzeln: Gesichert wird die gewählte.') : null,
      google ? tr('Oder melde dich mit Google an. Dann liegt sie auch in deinem Google Drive und kommt auf jedes Gerät, auf dem du dich anmeldest.') : null,
    ],
    choices: [
      { label: tr('Als Datei sichern'), kind: 'primary', run: () => $('export-profile').click() },
      paused ? { label: tr('Abgleichen'), run: () => cloud.resume() } : null,
      google ? { label: tr('Mit Google anmelden'), run: () => cloud.open() } : null,
      { label: auto ? tr('Später') : tr('Schließen'), kind: 'text' },
    ].filter(Boolean),
  });
}
$('backup-state').addEventListener('click', () => askBackup());

// Einmal ans Sichern erinnern: wenn die Basis fertig wird, und beim Start, falls das bei
// jemandem schon vorher geschah. Nicht mitten im Strich, nicht über einer anderen Frage und
// nicht, solange fremde Handschrift zu sehen ist.
let remindTimer = null;
function remindBackup(delay = 700) {
  clearTimeout(remindTimer);
  remindTimer = setTimeout(() => {
    if (grid.active) { remindBackup(); return; }
    const asking = $('goodnotes-result').dataset.state === 'ask' && !$('goodnotes-result').hidden;
    if (guest || asking || document.querySelector('dialog[open]')) return;
    // Mit Google genügt es, wenn gerade abgeglichen wird oder der Stand schon in Drive liegt
    const main = store.activeId === MAIN;
    if (!wantsReminder({ basisDone: basisReady, inCloud: main && (cloud.live || cloud.current), file: readBackup(store.activeId), print: fingerprint(store.profile) })) return;
    noteReminded(Date.now(), store.activeId);
    askBackup(true);
  }, delay);
}

// Mitnehmen: Link mit Handschrift, Text und Einstellungen für ein anderes Gerät.
// Der Link liegt schon bereit (scheduleOutput), damit Teilen-Menü bzw.
// Zwischenablage noch als Folge des Tippens gelten.
let shareLink = null;
$('share-profile').addEventListener('click', async () => {
  if (!filledCount(store.profile)) { toast(tr('Noch nichts geschrieben')); return; }
  try {
    const url = shareLink ?? await currentShareLink();
    if (url.length > MAX_LINK) { await askLongLink(url.length); return; }
    if (isTouch() && navigator.share) {
      await navigator.share({ title: tr('Meine Handschrift'), url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast(tr('Link kopiert: auf dem anderen Gerät öffnen'));
  } catch (e) {
    if (e?.name !== 'AbortError') toast(tr('Link ging nicht, „Sichern“ geht immer'));
  }
});

// Mit vielen Kästchen (Zusatz-Durchgänge) wird der Link so lang, dass Messenger und Mail ihn
// kürzen oder ablehnen (MAX_LINK, handoff.js). Dann die Profildatei übers Teilen-Menü (am
// Rechner als Download); mit Google kommt die Handschrift ohne Datei hinüber. Der Knopf im
// Fenster ist ein neuer Tipp: Erst damit öffnet Safari das Teilen-Menü sicher. Ginge der Link
// ohne den Text (bis MAX_LINK_TEXT Zeichen reisen mit), liegt es am Text: Das sagt das Fenster,
// denn mit einem kürzeren Text bleibt der Link der einfachste Weg.
async function askLongLink(length) {
  const touch = isTouch();
  const google = cloud.available && !cloud.on;
  const bare = await handoffLink({ cells: store.profile.cells, custom: store.profile.custom, text: '', settings, name: store.nameOf(store.activeId) });
  const n = length.toLocaleString(lang);
  askDialog({
    title: tr('Der Link wäre zu lang'),
    text: [
      bare.length <= MAX_LINK
        ? tr('Mit dem langen Text hätte der Link {n} Zeichen. So lange Links kommen in manchen Apps nicht ganz an. Mit einem kürzeren Text geht es.', { n })
        : tr('Deine Handschrift hat so viele Kästchen, dass der Link {n} Zeichen hätte. So lange Links kommen in manchen Apps nicht ganz an.', { n }),
      touch
        ? tr('Teile die Handschrift als Datei, etwa per AirDrop oder Nachricht. Auf dem anderen Gerät tippst du unten auf „Laden“ und wählst die Datei.')
        : tr('Sichere die Handschrift als Datei und bring sie auf das andere Gerät. Dort tippst du unten auf „Laden“ und wählst die Datei.'),
      tr('Der Text kommt dabei nicht mit, und das andere Gerät behält seine Einstellungen.'),
      cloud.on
        ? tr('Du bist mit Google angemeldet. Meldest du dich auf dem anderen Gerät auch an, kommt die Handschrift ohne Datei dorthin.')
        : google ? tr('Ohne Datei geht es mit Google: Meldest du dich auf beiden Geräten an, kommt die Handschrift von selbst hinüber, auch jede Änderung.') : null,
    ],
    choices: [
      { label: touch ? tr('Als Datei teilen') : tr('Als Datei sichern'), kind: 'primary', run: () => exportProfile({ shared: tr('Geteilt') }) },
      google ? { label: tr('Mit Google anmelden'), run: () => cloud.open() } : null,
      { label: tr('Abbrechen'), kind: 'text' },
    ].filter(Boolean),
  });
}

// Zweiter Tab (etwa ein Text-Link aus dem Chatbot): Schreibt der andere Tab, dessen Stand
// übernehmen. Sonst überschriebe der nächste Strich hier alles, was dort dazukam.
addEventListener('storage', (e) => {
  if (e.storageArea !== localStorage) return;
  if (e.key === WIPE_KEY) {
    if (e.newValue !== null) wipedElsewhere(e.newValue);
    else if (wipedBy) reloadWiped();
    return;
  }
  if (wipedBy) return;
  const ofHand = e.key?.startsWith(HAND_PREFIX); // weitere Handschriften: Kästchen, vorige, Sicherungsstand
  if (e.key === null || e.key === PREV_KEY || ofHand) updatePrevious();
  if (e.key === null || e.key === BACKUP_KEY || ofHand) updateBackup();
  if (e.key === null || e.key === LIST_KEY) sheetListChanged();
  if (e.key !== null && e.key !== PROFILE_KEY && e.key !== HANDS_KEY && !(ofHand && /\.v1$/.test(e.key) && !/\.(prev|backup)\.v1$/.test(e.key))) return;
  // Hat der andere Tab eine andere Handschrift gewählt, gilt sie auch hier (store.js)
  const before = store.activeId;
  store.reload();
  if (e.key === null || e.key === HANDS_KEY || e.key === handKey(store.activeId) || store.activeId !== before) {
    grid.undoStack = [];
    resetSlots();
    updateProgress();
    updatePageInfo();
    ownChanged();
    updatePrevious();
    updateBackup();
  }
  handsChanged();
  updateHandNote();
});

function currentShareLink() {
  return handoffLink({ cells: store.profile.cells, custom: store.profile.custom, text: $('text').value, settings, rolls, name: store.nameOf(store.activeId) });
}

// „Alles löschen“: zwei Wege. Nur die Handschrift (eine Kopie bleibt als vorige, mit Google
// auch in Drive und auf den anderen Geräten) oder alle Daten auf diesem Gerät. Der Knopf ist
// immer da: Auch Text und Arbeitsblatt allein sollen sich löschen lassen.
// Mit mehreren Handschriften (R49) leert „Handschrift löschen“ die gewählte; nur die
// Haupt-Handschrift ist dann auch in Google Drive leer. „Alle Daten löschen“ nimmt alle mit.
function askClear() {
  const cells = filledCount(store.profile);
  if (!cells && !sheet && !hasLocalData()) {
    askDialog({ title: tr('Nichts zu löschen'), text: [tr('Siebwrite hat in diesem Browser nichts gespeichert.')], choices: [{ label: tr('Schließen'), kind: 'text' }] });
    return;
  }
  const google = cloud.on;
  const many = store.list.length > 0;
  askDialog({
    title: tr('Was soll weg?'),
    text: [
      cells && many ? tr('„Handschrift löschen“ leert alle Kästchen von „{name}“. Deine anderen Handschriften, Text, Einstellungen und Arbeitsblätter bleiben. Eine Kopie bleibt auf diesem Gerät, „Vorige Handschrift zurückholen“ bringt sie wieder.', { name: handName(store.activeId) })
        : cells ? tr('„Handschrift löschen“ leert alle Kästchen. Text, Einstellungen und Arbeitsblätter bleiben. Eine Kopie bleibt auf diesem Gerät, „Vorige Handschrift zurückholen“ bringt sie wieder.') : null,
      cells && google && store.activeId === MAIN ? tr('Du bist mit Google angemeldet. Deshalb ist die Handschrift dann auch in Google Drive und auf deinen anderen Geräten leer.') : null,
      many ? tr('„Alle Daten löschen“ entfernt alles, was Siebwrite in diesem Browser gespeichert hat: alle Handschriften samt Kopien, Text, Einstellungen und alle Arbeitsblätter mit ihren Antworten. Danach ist die Seite wie beim ersten Besuch.')
        : tr('„Alle Daten löschen“ entfernt alles, was Siebwrite in diesem Browser gespeichert hat: Handschrift samt Kopie, Text, Einstellungen und alle Arbeitsblätter mit ihren Antworten. Danach ist die Seite wie beim ersten Besuch.'),
      google ? tr('Dabei meldet Siebwrite dich hier von Google ab. In Google Drive und auf deinen anderen Geräten bleibt die Handschrift. In Drive löschst du sie unter Einstellungen → Apps verwalten → Siebwrite → Optionen → Ausgeblendete App-Daten löschen.') : null,
    ],
    choices: [
      cells ? { label: tr('Handschrift löschen'), kind: 'danger', run: () => { if (replaceProfile(createProfile(), tr('Gelöscht'))) grid.goTo(0); } } : null,
      { label: tr('Alle Daten löschen'), kind: 'danger', run: wipeEverything },
      { label: tr('Abbrechen'), kind: 'text' },
    ].filter(Boolean),
  });
}

// Alle Daten auf diesem Gerät löschen: Anmeldung bei Google (Zugang zurückgeben), Arbeitsblatt
// (IndexedDB), alle handschrift.*-Schlüssel. Dann neu laden: So legt nichts, was die Seite noch im
// Speicher hat, die Daten wieder an. Die Meldung danach kommt über history.state mit.
// Andere offene Tabs der App erfahren es über WIPE_KEY (backup.js): Sie speichern ab da nichts
// mehr und laden neu, sobald hier alles weg ist (wipedElsewhere).
async function wipeEverything() {
  const google = cloud.on;
  document.querySelector('.app').inert = true;
  toast(tr('Lösche …'));
  clearTimeout(fieldsTimer);
  fieldsTimer = null;
  announceWipe(google);
  await cloud.forget();
  await forgetSheets();
  forgetLocal();
  history.replaceState({ wiped: google ? 'google' : 'local' }, '', `${location.pathname}#${HASH.schreiben}`);
  location.reload();
}

// Ein anderer Tab löscht alle Daten: Dieser Tab hat noch Anmeldung, Text und Handschrift im
// Speicher und schriebe sie sonst zurück; mit Google hielte er beim nächsten Abgleich die leere
// Handschrift für neu und leerte Google Drive. Darum: nichts mehr speichern, nicht abgleichen,
// nichts bedienen lassen und neu laden, sobald der andere Tab fertig ist (spätestens nach 15 s).
let wipedBy = null; // {google}, solange ein anderer Tab löscht
function wipedElsewhere(raw) {
  if (wipedBy) return;
  try { wipedBy = { google: Boolean(JSON.parse(raw)?.google) }; } catch { wipedBy = { google: false }; }
  cloud.stop();
  clearTimeout(fieldsTimer);
  fieldsTimer = null;
  document.querySelector('.app').inert = true;
  toast(tr('Lösche …'), null, 15000);
  setTimeout(reloadWiped, 15000);
}
function reloadWiped() {
  history.replaceState({ wiped: wipedBy.google ? 'google' : 'local' }, '', `${location.pathname}#${HASH.schreiben}`);
  location.reload();
}
$('clear-all').addEventListener('click', askClear);

// ---------- Schritt 2: Setzen ----------

// Standardwerte und Prüfung der Einstellungen: compose.js (teilt sich die App mit agent/). Karo
// von vor dem Einrasten mit Schrift, die jetzt überlappte: einmal passend machen (settleGrid).
// In den USA und Kanada ist Letter das Papier: Auf der englischen Seite steht es dort vorn, bis
// jemand selbst ein Format wählt. Eine gespeicherte Wahl bleibt, wie sie ist (R45).
const localDefaults = () => (lang === 'en' && /^en-(us|ca)\b/i.test(navigator.language ?? '') ? { format: 'letter' } : {});
const settings = settleGrid({ ...DEFAULT_SETTINGS, ...localDefaults(), ...cleanSettings(readJson(SETTINGS_KEY)) });
// Neu gewürfelte Wörter (R32, layoutText rolls): gehören zum Text, reisen im Mitnehmen-Link mit
let rolls = cleanRolls(readJson(ROLLS_KEY));
function setRolls(next) {
  rolls = cleanRolls(next);
  if (Object.keys(rolls).length) writeJson(ROLLS_KEY, rolls);
  else try { localStorage.removeItem(ROLLS_KEY); } catch { /* gesperrt: dann liegt auch nichts da */ }
  scheduleOutput(); // der Mitnehmen-Link trägt die Würfe
}
let currentLayout = null;
let sheetPage = 0;
let prepared = null; // fertige .goodnotes-Dateien zum aktuellen Satz
// Beta (R34): mehrere Seiten als ein Heft statt einer Datei je Seite. Nur auf diesem Gerät, nicht
// in „Sichern“: Ob GoodNotes das Heft öffnet, hängt vom Gerät ab, nicht von der Handschrift.
let bookSetting = readJson(BOOK_KEY) === true;
const useBook = (layout = currentLayout) => bookSetting && layout?.pages.length > 1;
// Gesetzte Seiten des Arbeitsblatts (layoutSheet): Beim Tippen wird nur die Seite des Felds neu
// gesetzt, die anderen kommen als dieselben Objekte zurück (R38).
let sheetCache = {};

// Worauf geschrieben wird: 'text' (leeres Blatt, Text aus dem Textfeld), 'sheet'
// (Arbeitsblatt mit Feldern, sheet.js und worksheet.js) oder 'cards' (Karteikarten, cards.js).
const MODES = ['text', 'sheet', 'cards'];
let mode = MODES.includes(readJson(MODE_KEY)) ? readJson(MODE_KEY) : 'text';
let sheet = null; // {id, name, pages}
let sheetStored = false; // liegt das offene Blatt im Speicher (IndexedDB und Liste)?
let sheetImages = []; // Bild je Seite für die Vorschau
let fit = readJson(FIT_KEY) === 'page' ? 'page' : 'width'; // Arbeitsblatt: Breite oder Seite einpassen
let sheetLoading = false;
// Gewählt, während ein Blatt noch aufging (Lesen, Speichern): Es kommt danach dran, statt still
// verloren zu gehen. Von mehreren gilt das zuletzt gewählte.
let sheetQueued = null;

// „Nur ansehen“ (Mitnehmen-Link mit fremder Handschrift): {data, linked, table, text, settings}.
// Die Vorschau zeigt dann den Text aus dem Link in dessen Handschrift; gespeichert wird nichts.
let guest = null;
let linkAsk = null; // Frage zum Mitnehmen-Link (askLink): {data, incoming, cut, hand, name, row}, solange sie steht
const shown = () => guest?.settings ?? settings; // Einstellungen, die die Vorschau gerade zeigt

// ----- Handschrift: eigene oder fertige -----

let presetFonts = null; // Daten der fertigen Handschriften, erst bei Bedarf geladen
let fontsFailed = false;
const presetTables = new Map();
let ownTable = null; // {natural, table}: zwischengespeichert, bis sich die eigene Schrift oder die Schwankung ändert

// Glyphen-Tabelle der eigenen Handschrift. Leere Varianten-Plätze füllt sie mit verzogenen Kopien
// der ersten Form (compose.js), so stark wie die Schwankung: darum je Wert der Schwankung neu.
function ownGlyphs() {
  if (ownTable?.natural !== settings.natural) ownTable = { natural: settings.natural, table: glyphTable(store.profile, ownTableOptions(settings)) };
  return ownTable.table;
}

function needFonts() {
  if (presetFonts || fontsFailed) return;
  loadFonts().then((fonts) => {
    presetFonts = fonts;
    renderHands();
    scheduleCompose();
  }).catch(() => {
    fontsFailed = true;
    if (settings.hand !== 'own') chooseHand('own');
    toast(tr('Fertige Handschriften ließen sich nicht laden. Prüf die Internetverbindung und lade die Seite neu.'));
  });
}

// Im Schritt „Schreiben“ ist der Satz nicht zu sehen: Probe und Satz erst beim Wechsel zum
// Setzen (showView). Sonst setzt jeder Strich im Hintergrund den ganzen Text neu, und der Stift
// hakt bei langen Texten. Nur der Mitnehmen-Link wird gleich erneuert.
let ownStale = false;
function ownChanged() {
  ownTable = null;
  if ($('view-setzen').hidden) {
    ownStale = true;
    scheduleOutput();
    return;
  }
  ownStale = false;
  renderOwnSample();
  scheduleCompose();
}

// Glyphen-Tabelle einer fertigen Handschrift; null, solange die fertigen noch laden.
function presetTable(id) {
  if (!presetFonts) { needFonts(); return null; }
  if (!presetTables.has(id)) presetTables.set(id, glyphTable(presetProfile(id, presetFonts), { snap: 0 }));
  return presetTables.get(id);
}

// „Mit Druckschrift ergänzen“ (Frage beim Speichern): Zeichen, die in der eigenen Handschrift
// fehlen, kommen aus der Druckschrift, auf die eigene Größe gebracht. Gilt, bis die Seite neu
// lädt; schreibt man ein Zeichen nach, nimmt der Satz gleich das eigene.
const FILL_HAND = 'print';
let fillMissing = false;
let filledCache = null; // {own, key, value}

// Glyphen-Tabelle der gewählten Handschrift; null, solange die fertigen noch laden.
// text: was gesetzt wird; daraus die Zeichen, die beim Ergänzen geliehen werden.
// filled: Zeichen, die gerade aus der Druckschrift kommen.
function activeTable(text = '') {
  if (guest) return { table: guest.table, preset: null };
  const preset = presetById(settings.hand);
  if (preset) {
    const table = presetTable(preset.id);
    return table && { table, preset };
  }
  const own = ownGlyphs();
  const fallback = fillMissing ? presetTable(FILL_HAND) : null;
  if (!fallback) return { table: own, preset: null };
  const chars = missingChars(text, own, { headings: mode === 'text' }); // in Feldern und auf Karten bleibt „# “ Text
  const key = chars.join('');
  if (filledCache?.own !== own || filledCache.key !== key) filledCache = { own, key, value: fillTable(own, fallback, chars) };
  return { table: filledCache.value.table, preset: null, filled: filledCache.value.filled };
}

// Satz-Einstellungen; fertige Handschriften setzen nach ihren Vorschüben (presets.js).
function layoutOptions(preset, overrides = {}) {
  return settingsLayout(shown(), preset, overrides);
}

const presetName = (id) => tr({ cursive: 'Schreibschrift', elegant: 'Elegant', quill: 'Feder', print: 'Druckschrift', playful: 'Verspielt' }[id]);

// Ein Wort in einer Handschrift als SVG-Pfad (für die Auswahl). Nutzt denselben Satz wie die Seite.
function drawSample(svg, table, word, preset) {
  const layout = layoutText(word, table, layoutOptions(preset, {
    format: { width: 4000, height: 400, margins: { top: 0, right: 0, bottom: 0, left: 0 } },
    xHeightMm: 3, lineSpacingMm: 30, natural: 0.25, penWidthMm: 0.45, seed: 7, letterSpacing: 0.18 + (preset?.spacing ?? 0),
  }));
  const strokes = layout.pages[0].strokes;
  if (!strokes.length) { svg.replaceChildren(); return false; }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let d = '';
  for (const st of strokes) {
    st.points.forEach(([x, y], i) => {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    if (st.points.length === 1) d += 'l0.1 0';
  }
  const pad = 3;
  svg.setAttribute('viewBox', `${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${(maxX - minX + 2 * pad).toFixed(1)} ${(maxY - minY + 2 * pad).toFixed(1)}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.3');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.replaceChildren(path);
  return true;
}

// Auswahl: die eigenen Handschriften und die fünf fertigen, jede mit ihrem Namen in der eigenen
// Schrift. Eigene gibt es mehrere (R49): die Haupt-Handschrift („Meine“, Wert 'own'), die als
// einzige mit Google abgeglichen wird, und weitere mit Namen (Wert 'own:<id>'), die nur auf
// diesem Gerät liegen. settings.hand ist bei allen eigenen 'own'; welche, weiß store.activeId.
function handValue(id) { return id === MAIN ? 'own' : `own:${id}`; }
function handName(id) { return store.nameOf(id) || (id === MAIN ? tr('Meine') : tr('Ohne Namen')); }
function checkedHand() { return settings.hand === 'own' ? handValue(store.activeId) : settings.hand; }
const drawnHands = new Set(); // eigene Handschriften, deren Probe zum jetzigen Stand passt

function handTile(value) {
  const label = document.createElement('label');
  const own = value === 'own' || value.startsWith('own:');
  label.className = own ? `hand hand-own${value === 'own' ? '' : ' hand-other'}` : 'hand';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'hand';
  input.value = value;
  const sample = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sample.setAttribute('class', 'hand-sample');
  sample.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span');
  name.className = 'hand-name';
  name.textContent = own ? '' : presetName(value);
  label.append(input, sample, name);
  return label;
}

function renderHands() {
  const wrap = $('hands');
  const values = [...store.hands.map((h) => handValue(h.id)), ...PRESETS.map((p) => p.id)];
  if ([...wrap.querySelectorAll('input')].map((i) => i.value).join('|') !== values.join('|')) {
    wrap.replaceChildren(...values.map(handTile));
    drawnHands.clear();
  }
  for (const h of store.hands) wrap.querySelector(`input[value="${handValue(h.id)}"] ~ .hand-name`).textContent = handName(h.id);
  for (const input of wrap.querySelectorAll('input')) input.checked = input.value === checkedHand();
  if (presetFonts) {
    for (const preset of PRESETS) {
      const svg = wrap.querySelector(`input[value="${preset.id}"] ~ .hand-sample`);
      if (!svg.childNodes.length) {
        const table = glyphTable(presetProfile(preset.id, presetFonts), { snap: 0 });
        drawSample(svg, table, presetName(preset.id), preset);
        svg.closest('label').classList.add('has-sample');
      }
    }
  }
  renderOwnSample();
  updateHandNote();
}

// Jede eigene Handschrift zeigt ihren Namen in ihrer Schrift, sobald es dafür genug Zeichen gibt.
// Die gewählte immer neu (ownChanged), die anderen nur, wenn sie sich geändert haben (handsChanged).
function renderOwnSample() {
  for (const { id } of store.hands) {
    if (id !== store.activeId && drawnHands.has(id)) continue;
    const label = $('hands').querySelector(`input[value="${handValue(id)}"]`)?.closest('label');
    if (!label) continue;
    const profile = store.profileOf(id);
    const table = id === store.activeId ? ownGlyphs() : glyphTable(profile, ownTableOptions(settings));
    const word = [...handName(id)].slice(0, 14).join('');
    const ok = [...word].filter((c) => c.trim()).every((c) => table.has(c) || table.has(c.toLowerCase()) || table.has(c.toUpperCase()));
    const drawn = ok && drawSample(label.querySelector('.hand-sample'), table, word, null);
    if (!drawn) label.querySelector('.hand-sample').replaceChildren();
    label.classList.toggle('has-sample', Boolean(drawn));
    label.classList.toggle('is-empty', !filledCount(profile));
    label.title = filledCount(profile) ? '' : tr('Noch nicht geschrieben');
    drawnHands.add(id);
  }
}

// Eine nicht gewählte Handschrift hat sich geändert (Google Drive, anderer Tab): ihre Probe neu.
function handsChanged(id = null) {
  if (id) drawnHands.delete(id);
  else drawnHands.clear();
  if (!$('view-setzen').hidden) renderHands();
}

// id: 'own' (die gewählte eigene), 'own:<id>' (eine bestimmte eigene) oder eine fertige.
function chooseHand(id) {
  if (id.startsWith('own:') && !switchHand(id.slice(4))) { renderHands(); return; }
  settings.hand = presetById(id) ? id : 'own';
  writeJson(SETTINGS_KEY, settings);
  for (const input of $('hands').querySelectorAll('input')) input.checked = input.value === checkedHand();
  if (settings.hand !== 'own') needFonts();
  updateHandNote();
  scheduleCompose();
}

// Eine andere eigene Handschrift wählen: Ab jetzt schreibt das Raster in sie, und der Satz nimmt
// sie. false mitten im Strich.
function switchHand(id) {
  if (id === store.activeId) return true;
  if (grid.active || !store.switchTo(id)) return false;
  handSwitched();
  return true;
}
function handSwitched() {
  grid.undoStack = [];
  resetSlots();
  grid.goToFirstEmpty();
  updateProgress();
  updatePageInfo();
  ownChanged();
  updatePrevious();
  updateBackup();
  renderHands();
  askPersist();
}

// Was mit Google abgeglichen wird und was nur hier liegt, unter der Auswahl und beim Schreiben.
// Nur, wenn es mehr als eine eigene Handschrift gibt.
const emptyTitle = $('empty-title').textContent;
const emptySub = $('empty-sub').textContent;
function updateHandNote() {
  const many = store.list.length > 0;
  const own = settings.hand === 'own';
  const active = store.activeId;
  const name = handName(active);
  const here = active === MAIN
    ? cloud.on ? tr('„{name}“ wird mit Google abgeglichen. Deine anderen Handschriften liegen nur auf diesem Gerät.', { name }) : tr('Deine Handschriften liegen nur auf diesem Gerät. Sichere jede einzeln als Datei.')
    : [tr('„{name}“ liegt nur auf diesem Gerät.', { name }), cloud.on ? tr('Mit Google abgeglichen wird nur „{name}“.', { name: handName(MAIN) }) : ''].filter(Boolean).join(' ');
  $('hand-note').hidden = !many || !own;
  $('hand-note').textContent = many ? here : '';
  $('hand-tools').hidden = !many || !own;
  $('hand-rename').textContent = tr('„{name}“ umbenennen', { name });
  $('hand-delete').textContent = tr('„{name}“ löschen', { name });
  $('hand-delete').hidden = active === MAIN;
  $('hand-now').hidden = !many;
  $('hand-now').textContent = !many ? '' : active === MAIN ? tr('Du schreibst die Handschrift „{name}“.', { name })
    : tr('Du schreibst die Handschrift „{name}“. Sie liegt nur auf diesem Gerät.', { name });
  // Ist die gewählte eigene noch leer, steht statt der Einstellungen die Bitte, sie zu schreiben.
  // Dort geht es auch zurück zu einer, die schon Zeichen hat, oder die leere wieder weg.
  const other = store.hands.find((h) => h.id !== active && filledCount(store.profileOf(h.id)));
  $('empty-title').textContent = many ? tr('„{name}“ ist noch leer', { name }) : emptyTitle;
  $('empty-sub').textContent = many ? tr('Schreib das Alphabet dafür oder nimm eine andere Handschrift.') : emptySub;
  $('empty-other').hidden = !other;
  if (other) {
    $('empty-other').textContent = tr('„{name}“ nehmen', { name: handName(other.id) });
    $('empty-other').dataset.hand = other.id;
  }
  $('empty-delete').hidden = active === MAIN;
  $('empty-delete').textContent = tr('„{name}“ löschen', { name });
  // Frage zum Link und „… ersetzen“ beim Ansehen nennen immer die gewählte
  refreshLinkAsk();
  if (guest) { labelGuestTake(); updateGoodNotesNote(); }
}

// Name für eine Handschrift erfragen (Neu, Umbenennen, Als neue speichern). Leer und doppelt
// geht nicht. Abbrechen oder Esc: null.
function askHandName({ title, text, value = '', ok, except = null }) {
  return new Promise((resolve) => {
    const dialog = $('hand-dialog');
    const input = $('hand-name');
    $('hand-dialog-title').textContent = title;
    $('hand-dialog-text').textContent = text;
    $('hand-dialog-ok').textContent = ok;
    $('hand-dialog-note').textContent = '';
    input.value = value;
    const done = (result) => {
      $('hand-dialog-form').onsubmit = null;
      $('hand-dialog-cancel').onclick = null;
      dialog.oncancel = null;
      if (dialog.open) dialog.close();
      resolve(result);
    };
    $('hand-dialog-form').onsubmit = (e) => {
      e.preventDefault();
      const name = cleanName(input.value);
      const taken = store.hands.some((h) => h.id !== except && handName(h.id).toLocaleLowerCase(lang) === name.toLocaleLowerCase(lang));
      if (!name || taken) {
        $('hand-dialog-note').textContent = name ? tr('So heißt schon eine Handschrift. Nimm einen anderen Namen.') : tr('Gib der Handschrift einen Namen.');
        input.focus();
        return;
      }
      done(name);
    };
    $('hand-dialog-cancel').onclick = () => done(null);
    dialog.oncancel = (e) => { e.preventDefault(); done(null); };
    dialog.showModal();
    input.focus();
    input.select();
  });
}

// Weitere Handschrift anlegen und wählen. null, wenn es nicht ging (zu viele, Speicher voll).
function addHand(name, profile = createProfile()) {
  const id = store.addHand(name, profile);
  if (!id) {
    toast(store.list.length >= MAX_HANDS ? tr('Mehr als {n} weitere Handschriften gehen auf einem Gerät nicht.', { n: MAX_HANDS })
      : tr('Nicht gespeichert: Der Browser-Speicher ist voll oder gesperrt. Sichere die Handschrift als Datei.'));
    return null;
  }
  switchHand(id);
  return id;
}

$('hand-new').addEventListener('click', async () => {
  const name = await askHandName({
    title: tr('Neue Handschrift'),
    text: tr('Leg sie etwa für jemanden aus deiner Familie an. Sie liegt nur auf diesem Gerät, mit Google abgeglichen wird nur „{name}“.', { name: handName(MAIN) }),
    ok: tr('Anlegen'),
  });
  if (name === null) return;
  const before = store.activeId;
  const handBefore = settings.hand;
  const id = addHand(name);
  if (!id) return;
  chooseHand('own');
  location.hash = HASH.schreiben;
  toast(tr('„{name}“ ist angelegt. Schreib jetzt das Alphabet dafür.', { name }), {
    label: tr('Rückgängig'),
    run: () => {
      // Hat sie schon Zeichen, bleibt sie: Löschen geht dann über „löschen“ unter der Auswahl
      if (grid.active || !store.has(id) || filledCount(store.profileOf(id))) return;
      store.removeHand(id);
      store.switchTo(before);
      handSwitched();
      chooseHand(handBefore);
    },
  });
});

$('hand-rename').addEventListener('click', async () => {
  const id = store.activeId;
  const name = await askHandName({ title: tr('Handschrift umbenennen'), text: tr('Der Name steht nur auf diesem Gerät und in Dateien, die du sicherst.'), value: store.nameOf(id), ok: tr('Umbenennen'), except: id });
  if (name === null || !store.renameHand(id, name)) return;
  drawnHands.delete(id);
  renderHands();
  scheduleOutput(); // der Mitnehmen-Link trägt den Namen
});

// Eine weitere Handschrift löschen, samt voriger. Die Haupt-Handschrift leert „Alles löschen“.
function askDeleteHand() {
  const id = store.activeId;
  if (id === MAIN) return;
  const name = handName(id);
  const n = filledCount(store.profile);
  askDialog({
    title: tr('„{name}“ löschen?', { name }),
    text: [
      n ? tr('Die Handschrift „{name}“ hat {n} Kästchen und liegt nur auf diesem Gerät. Hast du sie nicht als Datei gesichert, ist sie danach weg.', { name, n }) : tr('„{name}“ ist noch leer.', { name }),
    ],
    choices: [
      { label: tr('Löschen'), kind: 'danger', run: () => deleteHand(id) },
      { label: tr('Abbrechen'), kind: 'text' },
    ],
  });
}
function deleteHand(id) {
  if (grid.active) return;
  const name = handName(id);
  const removed = store.removeHand(id);
  if (!removed) return;
  handSwitched();
  scheduleCompose();
  toast(tr('„{name}“ gelöscht', { name }), {
    label: tr('Rückgängig'),
    run: () => { if (store.restoreHand(removed)) handSwitched(); },
  });
}
$('hand-delete').addEventListener('click', askDeleteHand);
$('empty-delete').addEventListener('click', askDeleteHand);
$('empty-other').addEventListener('click', () => chooseHand(`own:${$('empty-other').dataset.hand}`));

$('hands').addEventListener('change', (e) => { if (e.target.name === 'hand') chooseHand(e.target.value === 'own' ? `own:${MAIN}` : e.target.value); });
$('empty-preset').addEventListener('click', () => chooseHand(PRESETS[0].id));

// ----- Farben: vier feste, eigene über „+“ -----

// Zuletzt gewählte eigene Farben, neueste zuerst.
const MAX_CUSTOM_INKS = 6;
let customInks = (readJson(INKS_KEY) ?? []).filter(isCustomInk).slice(0, MAX_CUSTOM_INKS);

function inkLabel(ink) {
  return isCustomInk(ink) ? `${tr('Eigene Farbe')} ${ink.toUpperCase()}` : tr(INKS[ink]?.label ?? '');
}

function swatchLabel(value, label, color) {
  const wrap = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'ink';
  input.value = value;
  input.checked = settings.ink === value;
  const dot = document.createElement('span');
  dot.className = 'swatch';
  dot.style.background = color;
  const name = document.createElement('span');
  name.className = 'sr-only';
  name.textContent = label;
  wrap.title = label;
  wrap.append(input, dot, name);
  return wrap;
}

function renderInks() {
  const wrap = $('inks');
  wrap.replaceChildren();
  for (const [key, ink] of Object.entries(INKS)) wrap.append(swatchLabel(key, tr(ink.label), inkHex(key)));
  // Eigene Farben; eine aus einem Link, die hier noch nicht gespeichert ist, steht vorn dazu.
  const mine = isCustomInk(settings.ink) && !customInks.includes(settings.ink) ? [settings.ink, ...customInks] : customInks;
  for (const hex of mine) wrap.append(swatchLabel(hex, inkLabel(hex), hex));
  // „+“: das Farbfeld des Browsers liegt unsichtbar über dem Knopf, ein Tipp öffnet es direkt
  const add = document.createElement('label');
  add.className = 'swatch-add';
  add.title = tr('Eigene Farbe wählen');
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.id = 'ink-picker';
  picker.value = inkHex(settings.ink);
  picker.setAttribute('aria-label', tr('Eigene Farbe wählen'));
  const plus = document.createElement('span');
  plus.className = 'swatch swatch-plus';
  plus.setAttribute('aria-hidden', 'true');
  add.append(picker, plus);
  wrap.append(add);

  // Beim Ziehen im Farbfeld gleich in der Vorschau zeigen, beim Schließen als Farbe merken
  picker.addEventListener('input', (e) => {
    e.stopPropagation(); // sonst liest readControls() die alte Farbe aus den Knöpfen
    setInk(picker.value.toLowerCase());
    for (const input of wrap.querySelectorAll('input[name="ink"]')) input.checked = false;
    add.classList.add('is-picking');
    plus.style.setProperty('--pick', picker.value);
  });
  picker.addEventListener('change', (e) => {
    e.stopPropagation();
    const hex = picker.value.toLowerCase();
    customInks = [hex, ...customInks.filter((c) => c !== hex)].slice(0, MAX_CUSTOM_INKS);
    writeJson(INKS_KEY, customInks);
    setInk(hex);
    renderInks();
    wrap.querySelector(`input[name="ink"][value="${hex}"]`)?.focus({ preventScroll: true });
  });
}

function setInk(ink) {
  settings.ink = ink;
  $('ink-name').textContent = inkLabel(ink);
  writeJson(SETTINGS_KEY, settings);
  scheduleCompose();
}

// Zahlen in der Schreibweise der Seite: „3,2 mm“ auf Deutsch, „3.2 mm“ auf Englisch.
const dec = (v, digits) => v.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const RANGE_FORMAT = {
  size: (v) => `${dec(v, 1)} mm`,
  lines: (v) => `${dec(v, /0$/.test(v.toFixed(2)) ? 1 : 2)} mm`,
  letters: (v) => `${Math.round(v * 100)} %`,
  words: (v) => `${Math.round(v * 100)} %`,
  natural: (v) => `${Math.round(v * 100)} %`,
  pen: (v) => `${dec(v, 2)} mm`,
};

// Wert neben dem Regler und silberne Füllung der Spur bis zum Griff.
function showRange(key) {
  const input = $(key);
  const v = Number(input.value);
  $(`${key}-out`).textContent = RANGE_FORMAT[key](v);
  input.style.setProperty('--fill', `${(100 * (v - input.min)) / (input.max - input.min)}%`);
}

// Liniertes Papier gibt den Zeilenabstand vor (render.js, RULINGS); der Regler zeigt ihn dann
// nur. Auf Arbeitsblättern gilt der eigene Wert, für Felder ohne Linien.
// Auf der Schullineatur (R47) richtet sich der Abstand nach der Schrift: fünf x-Höhen.
const ruledLines = () => (mode === 'sheet' ? null : RULINGS[settings.paper] ?? (settings.paper === 'school' ? lineSpacing(settings) : null));
// Bei Karo rastet der Regler auf 5, 10 und 15 mm ein (R24), sonst geht er von 6 bis 14 mm.
const gridLines = () => mode !== 'sheet' && settings.paper === 'grid';
const linesRange = () => (gridLines() ? [GRID_SPACINGS[0], GRID_SPACINGS[GRID_SPACINGS.length - 1], GRID_SPACINGS[1] - GRID_SPACINGS[0]] : [6, 14, 0.05]);
// 5 oder 15 mm von Karo passen nicht auf den Regler der anderen Papiere: dorthin klemmen
function fitLines() {
  if (gridLines()) return;
  const [min, max] = linesRange();
  settings.lines = Math.min(max, Math.max(min, settings.lines));
}
function syncLines() {
  const ruled = ruledLines();
  const grid = gridLines();
  const input = $('lines');
  const [min, max, step] = linesRange();
  fitLines();
  input.min = min;
  input.max = Math.max(max, ruled ?? 0); // Schullineatur mit großer Schrift: bis 75 mm
  input.step = step;
  input.disabled = Boolean(ruled);
  input.value = ruled ?? (grid ? gridSpacing(settings.lines) : settings.lines);
  $('lines-field').title = !ruled ? '' : settings.paper === 'school' ? tr('Die Schullineatur richtet sich nach der Größe') : tr('Liniertes Papier gibt den Zeilenabstand vor');
}

// Größe bis 15 mm nur auf der Schullineatur (R47); erst die Grenze, dann der Wert, sonst klemmt
// der Regler den Wert auf die alte Grenze.
function syncSize() {
  $('size').max = sizeMax(settings.paper);
  $('size').value = settings.size;
}

function syncControls() {
  syncSize();
  for (const key of Object.keys(RANGE_FORMAT)) $(key).value = settings[key];
  syncLines();
  for (const key of Object.keys(RANGE_FORMAT)) showRange(key);
  $('format').value = settings.format;
  $('trace').checked = settings.trace;
  const paper = document.querySelector(`input[name="paper"][value="${settings.paper}"]`);
  if (paper) paper.checked = true;
  syncCard();
  renderInks();
  renderHands();
  $('ink-name').textContent = inkLabel(settings.ink);
}

// target: das Bedienelement, das sich geändert hat
function readControls(target) {
  const before = { ...settings };
  for (const key of Object.keys(RANGE_FORMAT)) {
    if (key === 'lines' && $('lines').disabled) continue; // zeigt gerade den Linienabstand
    // Bei Karo zeigt der Regler den eingerasteten Abstand. Übernommen wird er nur, wenn man ihn
    // selbst bewegt, sonst stünde nach Farbe oder Format auf Karo zurück auf Leer 10 statt 9 mm.
    if (key === 'lines' && gridLines() && target !== $('lines')) continue;
    settings[key] = Number($(key).value);
  }
  if ($('format').value) settings.format = $('format').value;
  for (const name of ['paper', 'ink', 'card']) {
    const input = document.querySelector(`input[name="${name}"]:checked`);
    if (input) settings[name] = input.value;
  }
  settings.cardSheet = $('card-sheet').checked;
  settings.trace = $('trace').checked;
  fitLines();
  // Anderes Papier, anderer Zeilenabstand: die Schrift wächst oder schrumpft mit, wie man auf
  // schmal liniertem Papier auch kleiner schreibt (sizeForPaper, mit der Schullineatur als
  // Ausnahme). Bei Karo auch am Regler: Ein Schritt sind dort 5 mm, mit gleicher Schrift liefen
  // die Zeilen bei 5 mm ineinander.
  if (settings.paper !== before.paper) settings.size = sizeForPaper(settings.size, before, settings);
  else if (gridLines() && lineSpacing(settings) !== lineSpacing(before)) settings.size = sizeForSpacing(settings.size, lineSpacing(before), lineSpacing(settings));
  syncSize();
  syncLines();
  for (const key of Object.keys(RANGE_FORMAT)) showRange(key);
  $('ink-name').textContent = inkLabel(settings.ink);
  syncCard();
  writeJson(SETTINGS_KEY, settings);
}

// Karteikarten: Größe und Druckbogen. Den Bogen gibt es nur für A6 (vier auf A4).
function syncCard() {
  for (const input of document.querySelectorAll('input[name="card"]')) input.checked = input.value === settings.card;
  $('card-sheet').checked = settings.cardSheet;
  const a6 = settings.card === SHEET_FORMAT;
  $('card-sheet-row').hidden = !a6;
  $('card-sheet-help').hidden = !a6 || !settings.cardSheet;
}

let composeQueued = false;
function scheduleCompose() {
  // Text oder Einstellung hat sich geändert: Der vorbereitete Mitnehmen-Link gilt ab sofort nicht
  // mehr. Sonst nahm ein Tipp auf „Mitnehmen“ vor dem nächsten Bild noch den alten Text mit.
  shareLink = null;
  if (composeQueued) return;
  composeQueued = true;
  requestAnimationFrame(() => { composeQueued = false; compose(); });
}

// Text, der gerade gesetzt wird: aus dem Textfeld, den Feldern des Arbeitsblatts, den Karten
// oder dem Link
function composedText() {
  if (guest) return guest.text;
  if (mode === 'cards') return parseCards($('cards-text').value).map((c) => `${c.front}\n${c.back}`).join('\n');
  if (seriesOn()) return [withoutName($('text').value), ...seriesNames().names].join('\n');
  return mode === 'sheet' ? editor.fields.map((f) => f.text ?? '').join('\n') : $('text').value;
}

// Karteikarten (R31): jede Karte zwei Seiten, vorn und hinten. Ohne Karten eine leere, damit
// die Vorschau das Format zeigt. Karten, deren Text gleich bleibt, setzt cardPages nicht neu.
const cardCache = {};
function composeCards(table, preset) {
  const cards = parseCards($('cards-text').value);
  const res = cardPages(cards.length ? cards : [{ front: '', back: '' }], table, layoutOptions(preset, {
    format: FORMATS[settings.card], ruled: settings.paper !== 'blank',
  }), cardCache);
  const over = [...new Set(res.overflow.map((o) => o.card))];
  $('cards-over').hidden = !over.length;
  $('cards-over').textContent = over.length ? tr('Auf Karte {list} passt nicht alles. Kürze dort den Text.', { list: over.join(', ') }) : '';
  return { ...res, cards: cards.length };
}

// ----- Serienbrief (R53) -----

// Ein Text mit {Name} und eine Liste mit Namen: je Name eine Karte ab einer neuen Seite, mit dem
// Startwert seed + i (serie.js). Häkchen und Liste bleiben im localStorage, bis „Alle Daten
// löschen“ sie entfernt. Nicht in „Sichern“ (dort steht auch der Text nicht) und nicht im
// Mitnehmen-Link: Die Namen gehören anderen Menschen und kämen sonst mit jedem Link mit.
const series = (() => {
  const saved = readJson(SERIES_KEY);
  return { on: saved?.on === true, names: typeof saved?.names === 'string' ? saved.names : '' };
})();
// Ein Serienbrief entsteht nur auf dem leeren Blatt und nur, wenn im Text {Name} steht
const seriesOn = () => mode === 'text' && !guest && series.on && hasPlaceholder($('text').value);
let namesRead = null; // {text, value}: die Liste nur neu lesen, wenn sie sich ändert
function seriesNames() {
  if (namesRead?.text !== series.names) namesRead = { text: series.names, value: parseNames(series.names) };
  return namesRead.value;
}

// Noch keine Namen: eine Karte mit „Name“, damit die Vorschau zeigt, wo er hinkommt. Speichern
// geht dann noch nicht (beforeSave). Neu gewürfelte Wörter (R32) gelten auf jeder Karte, sonst
// zeigte „Wort neu würfeln“ im Serienbrief eine Meldung ohne Wirkung.
const seriesCache = {};
function composeSeries(table, preset) {
  const { names } = seriesNames();
  const layout = seriesLayout($('text').value, names.length ? names : [tr('Name')], table, layoutOptions(preset, { rolls }), seriesCache);
  return names.length ? layout : { ...layout, seriesEmpty: true };
}

// „Anna, Ben, Carl und 4 weiteren“
const nameList = (names) => (names.length <= 3 ? names.join(', ')
  : tr('{names} und {n} weiteren', { names: names.slice(0, 3).join(', '), n: names.length - 3 }));

// Aus einer Tabelle: welche Spalten den Namen geben (parseNames), damit man sieht, was wegfällt
function namesFrom(from) {
  if (!from) return '';
  if (from.column) return tr('Die Namen kommen aus Spalte {n} der Tabelle.', { n: from.column });
  const [a, b, c] = from.head;
  if (c) return tr('Die Namen kommen aus den Spalten „{a}“, „{b}“ und „{c}“.', { a, b, c });
  if (b) return tr('Die Namen kommen aus den Spalten „{a}“ und „{b}“.', { a, b });
  return tr('Die Namen kommen aus der Spalte „{a}“.', { a });
}

// Ein Satz unter der Liste: was fehlt, oder wie viele Namen und Seiten es werden
function updateSeriesNote() {
  if (!series.on || mode !== 'text' || guest) return;
  const { names, more, from } = seriesNames();
  const parts = [];
  let warn = false;
  if (!hasPlaceholder($('text').value)) {
    parts.push(tr('Im Text steht noch kein {Name}.'));
    warn = true;
  } else if (!names.length) {
    parts.push(tr('Noch keine Namen. In der Vorschau steht „Name“.'));
  } else if (currentLayout?.series) {
    const pages = currentLayout.pages.length;
    parts.push(`${names.length === 1 ? tr('1 Name') : tr('{n} Namen', { n: names.length })}, ${pages === 1 ? tr('1 Seite im PDF') : tr('{n} Seiten im PDF', { n: pages })}.`);
    if (from) parts.push(namesFrom(from));
    // Wo ein langer Name den Text auf eine weitere Seite schiebt, sagen, bei wem
    const least = Math.min(...currentLayout.series.map((c) => c.count));
    const longer = currentLayout.series.filter((c) => c.count > least).map((c) => c.name);
    if (longer.length) { parts.push(tr('Bei {list} geht der Text auf eine weitere Seite.', { list: nameList(longer) })); warn = true; }
    if (more) { parts.push(tr('Siebwrite nimmt die ersten {max} Namen.', { max: MAX_NAMES })); warn = true; }
  }
  const note = $('series-note');
  if (note.textContent !== parts.join(' ')) note.textContent = parts.join(' ');
  note.classList.toggle('hint-warn', warn);
}

function syncSeries() {
  $('series').checked = series.on;
  $('series-body').hidden = !series.on;
  if ($('series-names').value !== series.names) $('series-names').value = series.names;
}
// Kein Teil der Einstellungen: Das input-Ereignis geht nicht an readControls() weiter.
$('series').addEventListener('input', (e) => {
  e.stopPropagation();
  series.on = $('series').checked;
  writeJson(SERIES_KEY, series);
  syncSeries();
  sheetPage = 0;
  scheduleCompose();
});
let namesTimer = null;
$('series-names').addEventListener('input', (e) => {
  e.stopPropagation();
  series.names = $('series-names').value;
  writeJson(SERIES_KEY, series);
  clearTimeout(namesTimer);
  // Eine lange Liste erst nach einer kurzen Pause setzen; Karten, deren Name bleibt, setzt
  // seriesLayout nicht neu
  if (series.names.length > 2000) namesTimer = setTimeout(scheduleCompose, 150);
  else scheduleCompose();
});

function compose() {
  const active = activeTable(composedText());
  if (!active) return; // fertige Handschrift lädt noch; danach kommt compose() wieder
  const { table, preset, filled = [] } = active;
  const empty = table.size === 0;
  $('compose-empty').hidden = !empty;
  $('compose').hidden = empty;
  if (empty) { currentLayout = null; shareLink = null; return; }

  if (mode === 'sheet' && !guest) {
    // Felder ohne Linien nehmen den eigenen Zeilenabstand, nicht den des Papiers
    const res = sheet ? layoutSheet(sheet.pages, editor.fields, table, layoutOptions(preset, { lineSpacingMm: settings.lines }), sheetCache) : null;
    editor.setResults(res?.fields ?? new Map());
    updateOverflow();
    currentLayout = res && { pages: res.pages, missing: res.missing, approx: res.approx, sheet: true };
  } else if (mode === 'cards' && !guest) {
    currentLayout = composeCards(table, preset);
  } else if (seriesOn()) {
    currentLayout = composeSeries(table, preset);
  } else {
    currentLayout = layoutText(guest ? guest.text : $('text').value, table, layoutOptions(preset, { rolls: guest ? guest.rolls : rolls }));
  }
  if (currentLayout) {
    currentLayout.filled = filled;
    sheetPage = Math.min(sheetPage, currentLayout.pages.length - 1);
  }
  updateSeriesNote();
  renderSheet();
  placeWordMenu();

  // Fehlende Zeichen lassen sich nur in der eigenen Handschrift nachschreiben.
  // Akzente, die nur als Grundbuchstabe dastehen (é als e), ebenfalls zeigen: sonst stehen
  // Namen ohne Hinweis falsch da, obwohl man é als eigenes Zeichen nachschreiben kann.
  // Was aus der Druckschrift ergänzt ist, steht auch da: Es lässt sich ebenso nachschreiben.
  const missing = currentLayout?.missing ?? [];
  const approx = currentLayout?.approx ?? [];
  // Auch beim Ansehen einer fremden Handschrift: Sonst stünden die roten Lücken ohne Erklärung da
  $('missing').hidden = missing.length + approx.length + filled.length === 0;
  $('missing-chars').textContent = [
    missing.length ? tr('Fehlt: {chars}', { chars: missing.join(' ') }) : '',
    approx.length ? tr('Ohne Akzent: {chars}', { chars: approx.join(' ') }) : '',
    filled.length ? tr('Aus der Druckschrift: {chars}', { chars: filled.join(' ') }) : '',
  ].filter(Boolean).join('\n'); // jede Angabe eine Zeile, keine Mittelpunkt-Kette (T04)
  // Fehlt etwas in der eigenen Handschrift, die Druckschrift schon laden: Beim Speichern lässt
  // sich dann sofort damit ergänzen (das Teilen-Menü muss direkt nach dem Tipp aufgehen).
  if (!preset && !guest && missing.length) needFonts();
  $('missing').classList.toggle('is-static', Boolean(preset || guest));
  $('missing').title = preset || guest ? lacksChars() : tr('Fehlende Zeichen jetzt schreiben');
  updateGoodNotesNote();
  scheduleOutput();
}

// Papier der Ausgabe: auf Arbeitsblättern ist das Blatt selbst der Hintergrund.
const outputPaper = () => (mode === 'sheet' && !guest ? 'blank' : shown().paper);
// Zum Nachspuren (R47): nur Text auf dem leeren Blatt; Vorschau, PDF, SVG und PNG, vorerst ohne GoodNotes
const tracing = () => (guest || mode === 'text') && shown().trace === true;
const backgroundOf = (page) => (page?.image ? sheetImages[currentLayout.pages.indexOf(page)] ?? null : null);

// Breite oder Seite einpassen (R36): Auf einem Arbeitsblatt will man die gedruckte Schrift lesen
// und genau tippen. Ab 700 px füllt das Blatt deshalb zuerst die Spalte (am Laptop mit 1366 × 768
// 661 statt 331 px), man rollt die Seite; „Seite einpassen“ zeigt sie wieder ganz im Fenster. Die
// Wahl steht nur da, wo beides verschieden ist; die Entscheidung bleibt gespeichert.
function applyFit(page) {
  const wide = mode === 'sheet' && !guest && Boolean(sheet && page) && matchMedia('(min-width: 700px)').matches;
  // So breit wäre die ganze Seite im Fenster (style.css, .page-frame: 100svh - 300px durch das
  // Seitenverhältnis), mit einer Leiste über dem Blatt in einer Zeile
  const whole = wide ? ((document.documentElement.clientHeight - 300) * page.width) / page.height : 0;
  const choice = wide && $('page-frame').parentElement.clientWidth > whole + 24;
  $('fit').hidden = !choice;
  $('compose').classList.toggle('is-fit-width', choice && fit === 'width');
}
// Die Leiste über dem Blatt (Seiten, Einpassen, Fehlt, Neu mischen) bleibt eine Zeile, 44 px: Auf
// Deutsch ist „Breite einpassen“ / „Seite einpassen“ breit, und in Spalten unter 590 px brach
// „Neu mischen“ in eine zweite Zeile, das Blatt rückte nach unten. Gemessen statt nach Breiten
// geraten (Schrift und Sprache): Stufe für Stufe enger (style.css, data-squeeze), bis sie in eine
// Zeile passt. Bricht sie trotzdem um (mehrere Seiten und „Fehlt“ in sehr schmaler Spalte), sagt --bar-extra
// der Seite, wie viel Platz fehlt: „Seite einpassen“ zeigt dann trotzdem die ganze Seite samt
// Speichern im Fenster.
function squeezeBar() {
  const bar = document.querySelector('.sheet-bar');
  const pages = currentLayout?.pages.length ?? 0;
  bar.classList.toggle('is-single', pages <= 1);
  const tall = () => bar.getBoundingClientRect().height > 50;
  let level = 0;
  bar.removeAttribute('data-squeeze');
  while (level < 4 && bar.offsetParent && tall()) bar.dataset.squeeze = ++level;
  const extra = bar.offsetParent ? Math.max(0, Math.round(bar.getBoundingClientRect().height) - 44) : 0;
  $('compose').style.setProperty('--bar-extra', `${extra}px`);
}
document.fonts?.ready.then(() => squeezeBar());

for (const input of document.querySelectorAll('input[name="fit"]')) {
  input.checked = input.value === fit;
  input.addEventListener('change', () => {
    fit = input.value === 'page' ? 'page' : 'width';
    writeJson(FIT_KEY, fit);
    renderSheet();
  });
}

function renderSheet() {
  const isSheet = mode === 'sheet' && !guest;
  const waiting = isSheet && !sheet; // Arbeitsblatt-Modus, aber noch kein Blatt
  // Ohne Blatt keine Leiste über der Tastatur, sonst bliebe die Speichern-Leiste versteckt
  if (!isSheet || !sheet) editor.setBar(false);
  applyFit(currentLayout?.pages[sheetPage]);
  $('sheet-drop').hidden = !waiting;
  $('preview').hidden = waiting;
  $('sheet-layer').hidden = !isSheet || !sheet;
  // Der Hinweis nur, wo ein Tipp das Wortmenü öffnet (nicht bei Arbeitsblatt und Karteikarten)
  $('preview-help').hidden = !wordMenuOn();
  // Vorschau antippen (R32): mit der Tastatur erreichbar, solange es das Menü gibt
  if (wordMenuOn()) $('preview').tabIndex = 0;
  else $('preview').removeAttribute('tabindex');
  $('preview-help').textContent = previewHelp();
  // Nur ansehen: nichts speichern, auch keine Datei
  $('save-goodnotes').disabled = !currentLayout || Boolean(guest) || tracing();
  $('save-pdf').disabled = !currentLayout || Boolean(guest);
  $('more-formats').disabled = !currentLayout || Boolean(guest);
  $('reshuffle').disabled = !currentLayout || Boolean(guest);
  if (!currentLayout) {
    $('sheet-info').textContent = '0/0';
    $('page-prev').disabled = true;
    $('page-next').disabled = true;
    $('page-frame').style.removeProperty('--aspect');
    squeezeBar();
    return;
  }
  const pages = currentLayout.pages;
  const page = pages[sheetPage];
  const canvas = $('preview');
  $('page-frame').style.setProperty('--aspect', (page.height / page.width).toFixed(4));
  const cssWidth = canvas.parentElement.clientWidth || 600;
  const dpr = window.devicePixelRatio || 1;
  const pxPerPt = (cssWidth * dpr) / page.width;
  canvas.width = Math.round(page.width * pxPerPt);
  canvas.height = Math.round(page.height * pxPerPt);
  drawPage(canvas.getContext('2d'), page, pxPerPt, {
    paper: outputPaper(), ink: inkRgb(shown().ink), layout: currentLayout, background: backgroundOf(page), blanks: cssVar('--danger'), trace: tracing(),
  });
  if (isSheet) {
    editor.setPage(sheetPage);
    editor.render();
  }
  $('sheet-info').textContent = `${sheetPage + 1}/${pages.length}`;
  $('page-prev').disabled = sheetPage === 0;
  $('page-next').disabled = sheetPage >= pages.length - 1;
  squeezeBar();
}

// Name eines Formats in der Sprache der Seite (PAGE_FORMATS nennt es auf Deutsch)
const formatName = (key) => ({ 'a6-landscape': tr('A6 quer'), 'a7-landscape': tr('A7 quer') })[key] ?? PAGE_FORMATS[key].label;

// Was ein Tipp auf die Vorschau bietet: Mit einer fertigen Handschrift gibt es nur „Wort neu
// würfeln“. Ohne Touch steht dabei, wie es mit der Tastatur geht.
function previewHelp() {
  return [
    settings.hand === 'own' ? tr('Tippst du in der Vorschau auf ein Wort, kannst du es neu würfeln oder einen Buchstaben neu schreiben.')
      : tr('Tippst du in der Vorschau auf ein Wort, kannst du es neu würfeln.'),
    isTouch() ? '' : tr('Mit der Tastatur gehst du mit Tab in die Vorschau und wählst mit den Pfeiltasten einen Buchstaben.'),
  ].filter(Boolean).join(' ');
}

// Ein Satz unter den Knöpfen: wie die Datei in GoodNotes kommt. Ob das Teilen-Menü sie nimmt,
// fragt canShareFiles vorab (R10): Android lädt .goodnotes-Dateien herunter. Mehrere Seiten
// kommen am PC als ein ZIP; zu einem Heft führt man sie in GoodNotes zusammen.
function updateGoodNotesNote() {
  // Dieselben Wörter wie die Knöpfe im Bedienfeld: „Als neue Handschrift speichern“, „… ersetzen“
  if (guest) { $('goodnotes-note').textContent = tr('Nur ansehen: GoodNotes und PDF gehen erst, wenn du die Handschrift als neue speicherst oder „{name}“ damit ersetzt.', { name: handName(store.activeId) }); return; }
  if (tracing()) { $('goodnotes-note').textContent = tr('Zum Nachspuren gibt es vorerst keine GoodNotes-Datei. Das PDF kannst du in GoodNotes importieren.'); return; }
  const book = useBook();
  const many = currentLayout?.pages.length > 1 && !book;
  const share = canShareFiles('goodnotes');
  const parts = [share ? tr('Im Teilen-Menü GoodNotes wählen.')
    : many ? tr('Lädt ein ZIP mit einer .goodnotes-Datei pro Seite herunter.') : tr('Lädt die .goodnotes-Datei herunter.')];
  if (book) parts.push(tr('Alle Seiten kommen in ein Heft (Beta).'));
  if (many && share) parts.push(tr('Eine Datei pro Seite.'));
  // Serienbrief: Jede Karte bleibt eine eigene Datei mit dem Namen, zusammenführen will man sie nicht
  if (many && currentLayout.series) parts.push(tr('Jede Datei trägt den Namen aus der Liste.'));
  else if (many) parts.push(tr('In GoodNotes führst du sie zu einem Heft zusammen: Dokumente markieren, dann „Zusammenführen“.'));
  if (mode === 'sheet') parts.push(tr('Arbeitsblätter sind in GoodNotes noch Beta.'));
  else if (mode === 'cards') parts.push(tr('{format} ist Beta.', { format: formatName(settings.card) }));
  else if (!PAGE_FORMATS[settings.format].tested) parts.push(tr('{format} ist Beta.', { format: formatName(settings.format) }));
  $('goodnotes-note').textContent = parts.join(' ');
}

// Vorschaubild für GoodNotes. Nur Beiwerk: Gibt der Browser keine Leinwand mehr her (iOS hat eine
// Grenze für Canvas-Speicher), geht die Datei ohne Bild raus statt gar nicht.
function thumbnail(page) {
  const canvas = document.createElement('canvas');
  const pxPerPt = 360 / page.width;
  canvas.width = 360;
  canvas.height = Math.round(page.height * pxPerPt);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    drawPage(ctx, page, pxPerPt, {
      paper: outputPaper(), ink: inkRgb(settings.ink), layout: currentLayout, background: backgroundOf(page),
    });
    return fromBase64(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
  } catch {
    return null;
  } finally {
    canvas.width = 0; // Speicher gleich freigeben (Safari hält ihn sonst lange)
  }
}

// Fertige .goodnotes-Datei je gesetzter Seite (R38). Eine Seite, die sich nicht geändert hat
// (dasselbe Objekt aus layoutSheet), behält ihre Datei samt Vorschaubild, solange Papier, Farbe
// und das Bild des Blatts gleich sind. Neue Sätze machen neue Seiten; die alten fallen mit der
// WeakMap weg.
const pageFiles = new WeakMap();
function pageFile(page, layout) {
  const key = `${outputPaper()}|${inkRgb(settings.ink).join(',')}|${backgroundOf(page) ? 1 : 0}`;
  const done = pageFiles.get(page);
  if (done?.key === key) return done.bytes;
  const bytes = pageToGoodNotes(page, { paper: outputPaper(), ink: inkRgb(settings.ink), layout, thumbnail });
  pageFiles.set(page, { key, bytes });
  return bytes;
}

// Mehrere Seiten: „(Seite 01 von 12)“, mit führender Null, damit Ordner und GoodNotes sie der
// Reihe nach sortieren (R10). Auch für SVG und PNG (R39). Im Serienbrief (R53) trägt jede Datei
// den Namen ihrer Karte, „(Seite 1 von 2)“ nur bei Karten mit mehreren Seiten.
const pageLabel = (n, count) => tr('Seite {n} von {count}', { n, count });
function pageFileNames(count, ext, layout = currentLayout) {
  const base = fileBase();
  if (layout?.series) return seriesFileNames(layout.series, base, ext, pageLabel);
  const digits = String(count).length;
  return Array.from({ length: count }, (_, i) => (count > 1
    ? `${base} (${pageLabel(String(i + 1).padStart(digits, '0'), count)}).${ext}`
    : `${base}.${ext}`));
}
const goodNotesNames = (count, layout) => pageFileNames(count, 'goodnotes', layout);

// Fürs Heft (R34): je Seite Strich-Stream und Hintergrund, ebenso behalten wie pageFile. Die
// Stelle im Heft gehört zum Schlüssel, weil jede Seite ihren eigenen Bereich für die Zähler hat.
const bookParts = new WeakMap();
function bookPart(page, index, layout) {
  const key = `${index}|${outputPaper()}|${inkRgb(settings.ink).join(',')}|${backgroundOf(page) ? 1 : 0}`;
  const done = bookParts.get(page);
  if (done?.key === key) return done.part;
  const part = pageToGoodNotesBook(page, index, { paper: outputPaper(), ink: inkRgb(settings.ink), layout });
  bookParts.set(page, { key, part });
  return part;
}
const bookFile = (layout, parts) => ({
  layout, book: true, files: [writeGoodNotesBook(parts, { thumbnail: thumbnail(layout.pages[0]) })], names: [`${fileBase()}.goodnotes`],
});

function buildGoodNotes() {
  const layout = currentLayout;
  if (useBook(layout)) return bookFile(layout, layout.pages.map((page, i) => bookPart(page, i, layout)));
  const files = layout.pages.map((page) => pageFile(page, layout));
  return { layout, book: false, files, names: goodNotesNames(files.length, layout) };
}

// Wie buildGoodNotes, aber jede Seite in einer eigenen Aufgabe: Bei langen Blättern blockiert
// sonst das Vorbereiten (LZ4, ZIP, Vorschaubild je Seite) die nächste Taste für eine Sekunde und
// mehr. Ändert sich der Satz dazwischen, bricht es ab (null).
const nextTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0)));
async function buildGoodNotesInSteps() {
  const layout = currentLayout;
  const book = useBook(layout);
  const files = [];
  for (const [i, page] of layout.pages.entries()) {
    files.push(book ? bookPart(page, i, layout) : pageFile(page, layout));
    await nextTask();
    if (currentLayout !== layout || guest || useBook(layout) !== book) return null;
  }
  return book ? bookFile(layout, files) : { layout, book, files, names: goodNotesNames(files.length, layout) };
}

// Felder, deren Text auch klein nicht hineinpasst, mit ihrer Nummer aus der Liste.
function overfullFields() {
  if (mode !== 'sheet' || !sheet) return [];
  return orderFields(editor.textFields).flatMap((f, i) => (editor.results.get(f.id)?.overflow ? [{ id: f.id, n: i + 1 }] : []));
}

// Übervolle Felder laufen über gedruckte Aufgaben: sagen, welche, und wie es passt.
function updateOverflow() {
  const over = overfullFields();
  $('sheet-over').hidden = !over.length;
  $('sheet-over').textContent = over.length
    ? tr('Zu viel Text in Feld {n}: Er läuft über das Blatt. Kürzer fassen, das Feld größer ziehen oder die Schrift kleiner stellen.', { n: over.map((o) => o.n).join(', ') })
    : '';
}

// Nach dem Speichern: Läuft ein Feld über oder bleiben Lücken (trotzdem gespeichert, oder auch die
// Druckschrift hatte nicht alle Zeichen), nicht einfach „gespeichert“ sagen.
function savedToast(done) {
  const gaps = currentLayout?.missing ?? [];
  const chars = gaps.join(' ');
  const message = !gaps.length ? done
    : /[.!?]$/.test(done) ? tr('{saved} Mit Lücken für {chars}.', { saved: done, chars }) : tr('{saved}, mit Lücken für {chars}', { saved: done, chars });
  const over = overfullFields();
  if (!over.length) { toast(message); return; }
  toast(tr('{saved}, aber Feld {n} läuft über das Blatt', { saved: message, n: over.map((o) => o.n).join(', ') }),
    { label: tr('Zeigen'), run: () => editor.select(over[0].id, { focus: true }) });
}

// Fehler beim Bauen oder Speichern nicht still schlucken: Sonst tut der Knopf scheinbar nichts.
// Eigene Fehler (mit code) haben eine verständliche Meldung, alles andere die allgemeine.
function saveFailed(e) {
  if (e?.code === 'declined') return;
  if (!e?.code) console.error(e);
  toast(e?.code && e.message ? e.message : tr('Speichern fehlgeschlagen'));
}

async function exportGoodNotes() {
  if (!currentLayout || guest || tracing()) return;
  try {
    // Vorbereitete Dateien nehmen: das Teilen-Menü muss kurz nach dem Tippen aufgehen.
    const { files, names } = prepared?.layout === currentLayout && prepared.book === useBook() ? prepared : buildGoodNotes();
    const how = await saveFiles(files.map((bytes, i) => ({ name: names[i], bytes })), { zip: fileBase() });
    $('goodnotes-result').hidden = true;
    // Am PC ein ZIP statt einzelner Downloads (R10): Browser fragten ab der zweiten Datei nach.
    if (how === 'zipped') savedToast(tr('ZIP mit {n} Dateien geladen. Entpacke es und importiere die Dateien in GoodNotes.', { n: files.length }));
    else savedToast(files.length > 1 ? tr('{n} Dateien gespeichert', { n: files.length }) : tr('Gespeichert'));
  } catch (e) {
    saveFailed(e);
  }
}

async function exportPdf() {
  if (!currentLayout || guest) return;
  try {
    const options = { paper: outputPaper(), ink: inkRgb(settings.ink), layout: currentLayout, trace: tracing(), title: pdfTitle() };
    // Karteikarten A6 auf Wunsch je vier auf einem A4-Bogen, mit Schnittmarken (cards.js)
    const sheetOfCards = mode === 'cards' && !guest && settings.cardSheet && settings.card === SHEET_FORMAT;
    const pdf = sheetOfCards ? cardSheetPdf(currentLayout.pages, options) : pagesToPdf(currentLayout.pages, options);
    await saveFile(`${fileBase()}.pdf`, pdf);
    savedToast(tr('PDF gespeichert'));
  } catch (e) {
    saveFailed(e);
  }
}

// ---------- Mehr Formate (R39): SVG für Plotter, PNG, als Bild teilen ----------

// Die Seiten als SVG (in Millimetern, ein Pfad je Strich, Papier als eigene Gruppe, render.js).
// Immer als Datei, auch auf dem iPad; mehrere Seiten als ein ZIP.
async function exportSvg() {
  if (!currentLayout || guest) return;
  try {
    const svgs = pagesToSvg(currentLayout.pages, {
      paper: outputPaper(), ink: inkRgb(settings.ink), layout: currentLayout, trace: tracing(), title: pdfTitle(),
      labels: { paper: tr('Papier'), ink: tr('Handschrift') },
    });
    const names = pageFileNames(svgs.length, 'svg');
    const how = await saveFiles(svgs.map((svg, i) => ({ name: names[i], bytes: new TextEncoder().encode(svg) })), { zip: fileBase(), share: false });
    savedToast(how === 'zipped' ? tr('ZIP mit {n} Dateien geladen.', { n: svgs.length }) : tr('SVG gespeichert'));
  } catch (e) {
    saveFailed(e);
  }
}

// Eine Seite als PNG mit 300 dpi (pngSize: A3 mit 287 dpi, auf jedem Gerät gleich), so gemalt
// wie die Vorschau, mit der Auflösung in der Datei.
async function pagePng(page, layout) {
  const { pxPerPt, dpi, width, height } = pngSize(page);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('keine Leinwand');
    drawPage(ctx, page, pxPerPt, {
      paper: outputPaper(), ink: inkRgb(settings.ink), layout, background: backgroundOf(page), trace: tracing(),
    });
    const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('kein PNG'))), 'image/png'));
    return pngWithDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
  } finally {
    canvas.width = 0; // Speicher gleich freigeben (Safari hält ihn sonst lange)
  }
}

// Alle Seiten als PNG, Seite für Seite in eigenen Aufgaben. Für „Als Bild teilen“ schon beim
// Öffnen des Fensters (pngReady): Das Teilen-Menü muss kurz nach dem Tipp aufgehen.
let pngReady = null;
function pngFiles() {
  const layout = currentLayout;
  if (pngReady?.layout === layout) return pngReady.files;
  const files = (async () => {
    const names = pageFileNames(layout.pages.length, 'png', layout);
    const out = [];
    for (const [i, page] of layout.pages.entries()) {
      out.push({ name: names[i], bytes: await pagePng(page, layout) });
      await nextTask();
    }
    return out;
  })();
  pngReady = { layout, files };
  files.catch(() => { if (pngReady?.files === files) pngReady = null; });
  return files;
}

async function exportPng() {
  if (!currentLayout || guest) return;
  try {
    const files = await pngFiles();
    const how = await saveFiles(files, { zip: fileBase(), share: false });
    savedToast(how === 'zipped' ? tr('ZIP mit {n} Dateien geladen.', { n: files.length }) : tr('PNG gespeichert'));
  } catch (e) {
    saveFailed(e);
  }
}

// Übers Teilen-Menü, auch am Rechner, wo der Browser es kann (Safari am Mac, Chrome unter
// Windows). Ist der Tipp zu lange her, weil die Bilder noch entstanden, lässt der Browser das
// Teilen-Menü nicht auf: dann noch einmal tippen, die Bilder sind fertig.
async function sharePng() {
  if (!currentLayout || guest) return;
  try {
    const files = (await pngFiles()).map(({ name, bytes }) => new File([bytes], name, { type: 'image/png' }));
    await navigator.share({ files });
    toast(tr('Geteilt'));
  } catch (e) {
    if (e?.name === 'AbortError') return;
    if (e?.name === 'NotAllowedError') { toast(tr('Die Bilder sind fertig. Tipp noch einmal auf „Als Bild teilen“.')); return; }
    saveFailed(e);
  }
}

$('more-formats').addEventListener('click', () => {
  if (!currentLayout || guest) return;
  const share = canShareFiles('png', { touch: false });
  $('share-png-row').hidden = !share;
  $('formats-note').replaceChildren();
  $('formats-dialog').showModal();
  if (share) pngFiles().catch(() => {}); // der Tipp auf „Als Bild teilen“ meldet den Fehler
});
$('formats-close').addEventListener('click', () => $('formats-dialog').close());
$('goodnotes-book').checked = bookSetting;
$('goodnotes-book').addEventListener('change', () => {
  bookSetting = $('goodnotes-book').checked;
  writeJson(BOOK_KEY, bookSetting);
  prepared = null;
  updateGoodNotesNote();
  scheduleOutput(); // auf iPad und Handy die Datei neu vorbereiten
});
$('save-svg').addEventListener('click', () => beforeSave(exportSvg));
$('save-png').addEventListener('click', () => beforeSave(exportPng));
$('share-png').addEventListener('click', () => beforeSave(sharePng));

// Kurz nach jeder Änderung: Mitnehmen-Link erneuern und, solange "Setzen"
// offen ist, die .goodnotes-Dateien vorbereiten. Beim Schreiben bleibt das
// aus, sonst ruckelt der Stift. Vorbereitet wird nur auf Touch-Geräten: Dort muss das
// Teilen-Menü direkt nach dem Tippen aufgehen; am PC baut der Klick die Dateien, statt bei
// langen Texten nach jeder Tipp-Pause sekundenlang zu blockieren.
let outputTimer = null;
let prepareTimer = null;
let outputToken = 0;
function scheduleOutput() {
  clearTimeout(outputTimer);
  // Der alte Link gilt nicht mehr; bis der neue bereitliegt, baut „Mitnehmen“ ihn selbst.
  // Den Link immer erneuern, auch ohne Satz (Arbeitsblatt-Modus ohne Blatt).
  shareLink = null;
  // Die Dateien zu bauen blockiert bei mehreren Seiten spürbar (LZ4, ZIP, Vorschaubilder je Seite).
  // Dann erst nach einer längeren Tipp-Pause, sonst hakt nach jedem Wort die nächste Taste.
  clearTimeout(prepareTimer);
  if (currentLayout && !guest && !tracing() && !$('view-setzen').hidden && isTouch()) {
    prepareTimer = setTimeout(async () => {
      try {
        const ready = await buildGoodNotesInSteps();
        if (ready) prepared = ready;
      } catch {
        prepared = null; // der Klick versucht es noch einmal und meldet den Fehler
      }
    }, currentLayout.pages.length > 1 ? 1500 : 300);
  }
  outputTimer = setTimeout(async () => {
    const token = ++outputToken;
    try {
      const link = await currentShareLink();
      if (token === outputToken) shareLink = link;
    } catch {
      shareLink = null;
    }
  }, 300);
}

// Lange Texte erst setzen, wenn kurz nicht getippt wird: Jeder Satz rechnet alle Seiten neu,
// und auf älteren iPads hakt sonst jeder Tastendruck.
let textTimer = null;
$('text').addEventListener('input', () => {
  writeJson(TEXT_KEY, $('text').value);
  clearedText = null; // Wer schon Neues tippt oder einfügt, soll es nicht überschrieben bekommen
  updateTextClear();
  clearTimeout(textTimer);
  // Im Serienbrief setzt jede Taste den Text für jeden Namen neu: 200 Briefe in A4 brauchen am
  // Rechner gut 0,3 s, darum dann eine längere Pause abwarten
  const cost = $('text').value.length * (seriesOn() ? Math.max(1, seriesNames().names.length) : 1);
  if (cost > 3000) textTimer = setTimeout(scheduleCompose, cost > 30000 ? 400 : 150);
  else scheduleCompose();
});

// Karten: wie das Textfeld, gespeichert für sich. Bei vielen Karten (Export aus Anki) erst nach
// einer kurzen Pause setzen; Karten, deren Text gleich bleibt, setzt cardPages nicht neu.
let cardsTimer = null;
$('cards-text').addEventListener('input', () => {
  writeJson(CARDS_KEY, $('cards-text').value);
  clearTimeout(cardsTimer);
  if ($('cards-text').value.length > 3000) cardsTimer = setTimeout(scheduleCompose, 150);
  else scheduleCompose();
});

// Text auf einen Tipp leeren, etwa bevor man den nächsten einfügt. Danach holt derselbe
// Knopf ein paar Sekunden lang den alten Text zurück.
let clearedText = null;
let clearedTimer = null;
function setText(value) {
  $('text').value = value;
  writeJson(TEXT_KEY, value);
  scheduleCompose();
}
function updateTextClear() {
  $('text-clear').hidden = clearedText === null && !$('text').value;
  $('text-clear').textContent = clearedText === null ? tr('Leeren') : tr('Zurückholen');
}
$('text-clear').addEventListener('click', () => {
  clearTimeout(clearedTimer);
  if (clearedText === null) {
    clearedText = $('text').value;
    setText('');
    $('text').focus(); // gleich bereit zum Einfügen
    clearedTimer = setTimeout(() => { clearedText = null; updateTextClear(); }, 8000);
  } else {
    setText(clearedText);
    clearedText = null;
  }
  updateTextClear();
});
// Einfügen aus dem Chat, ins Textfeld oder in ein Feld des Arbeitsblatts: Markdown wird gleich
// aufgeräumt (plaintext.js), „**fett**“ wird „fett“, „- Punkt“ wird „– Punkt“; was der Satz sonst
// zeichnet (markup.js), bleibt. Überschriften bleiben nur im Textfeld, in einem Feld wird
// „## Titel“ zu „Titel“ (dort gehört keine hin, wie bei „Antworten einfügen“). Rückgängig in der
// Meldung setzt den Text wieder so ein, wie er kam, falls * gewollt waren. „Antworten einfügen“
// räumt selbst auf (splitAnswers).
document.addEventListener('paste', (e) => {
  const area = e.target;
  // Karten nicht: Ein Export aus Anki trennt mit Tab und schreibt <br> in ein Feld (cards.js).
  // Die Namensliste auch nicht: eine Tabelle bleibt, wie sie kam, Listenzeichen lässt parseNames weg
  if (!(area instanceof HTMLTextAreaElement) || ['paste-text', 'cards-text', 'series-names'].includes(area.id) || area.readOnly || area.disabled) return;
  const raw = e.clipboardData?.getData('text/plain');
  if (!raw) return;
  const { text, changed } = stripMarkdown(raw, { headings: area.id === 'text' });
  if (!changed) return;
  // Eigener Text mit „---“ für eine neue Seite (R45), etwa ein Brief aus einer Notiz: Ändert das
  // Aufräumen sonst nichts, bleibt er, wie er kam. In Chat-Text mit Markdown fällt „---“ weg.
  if (area.id === 'text' && !stripMarkdown(raw, { pageBreaks: true }).changed) return;
  e.preventDefault();
  const start = area.selectionStart;
  // insertText lässt das Rückgängig des Browsers (Strg+Z) heil; geht das nicht, von Hand
  if (!document.execCommand('insertText', false, text)) {
    area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  toast(tr('Markdown aufgeräumt'), {
    label: tr('Rückgängig'),
    run: () => {
      if (!area.isConnected || area.value.slice(start, start + text.length) !== text) { toast(tr('Nichts rückgängig zu machen')); return; }
      area.setRangeText(raw.replace(/\r\n?/g, '\n'), start, start + text.length, 'end');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    },
  });
});
document.querySelector('.settings').addEventListener('input', (e) => { readControls(e.target); scheduleCompose(); });
// Eine Auswahl meldet in älteren Browsern nur „change“
$('format').addEventListener('change', (e) => { readControls(e.target); scheduleCompose(); });
$('reshuffle').addEventListener('click', () => {
  settings.seed = (settings.seed % 100000) + 1 + Math.floor(Math.random() * 1000);
  writeJson(SETTINGS_KEY, settings);
  setRolls({}); // neu gemischt: einzeln gewürfelte Wörter gelten nicht mehr
  closeWordMenu();
  scheduleCompose();
});
$('page-prev').addEventListener('click', () => { closeWordMenu(); sheetPage = Math.max(0, sheetPage - 1); renderSheet(); });
$('page-next').addEventListener('click', () => { closeWordMenu(); sheetPage = Math.min((currentLayout?.pages.length ?? 1) - 1, sheetPage + 1); renderSheet(); });
// „Fehlt: *“ antippen: gleich zum Schreiben, dorthin, wo das Zeichen hingehört. Zeichen der
// festen Liste haben ihr Kästchen schon, alle anderen bekommen eins unter „Eigene Zeichen“.
// Ist aus der Druckschrift ergänzt, erst fragen: nachschreiben oder nicht mehr ergänzen.
// Fertige oder fremde Handschrift: Was ihr fehlt, lässt sich dort nicht nachschreiben
function lacksChars() {
  const n = (currentLayout?.missing?.length ?? 0) + (currentLayout?.approx?.length ?? 0);
  return n > 1 ? tr('Diese Handschrift hat diese Zeichen nicht') : tr('Diese Handschrift hat das Zeichen nicht');
}
$('missing').addEventListener('click', () => {
  if (guest || presetById(settings.hand)) { toast(lacksChars()); return; }
  const filled = currentLayout?.filled ?? [];
  if (!filled.length) { writeMissing(); return; }
  askDialog({
    title: tr('Aus der Druckschrift ergänzt'),
    text: [tr('Diese Zeichen kommen gerade aus der Druckschrift: {chars}', { chars: filled.join(' ') })],
    choices: [
      { label: tr('Jetzt schreiben'), kind: 'primary', run: writeMissing },
      { label: tr('Nicht mehr ergänzen'), run: () => { fillMissing = false; scheduleCompose(); } },
      { label: tr('Abbrechen'), kind: 'text' },
    ],
  });
});
function writeMissing() {
  if ($('formats-dialog').open) $('formats-dialog').close(); // „Mehr Formate“ läge sonst über den Kästchen
  const targets = [];
  const approx = new Set(currentLayout?.approx ?? []);
  for (const char of [...(currentLayout?.missing ?? []), ...approx, ...(currentLayout?.filled ?? [])]) {
    // Ohne Akzent gesetzt (é als e): Es reicht, den Akzent einmal zu schreiben (R44)
    const accents = approx.has(char) ? accentsOf(char)?.filter((a) => !store.getCell(a)?.length) : null;
    if (accents?.length) {
      groupsOn.add(groupOf(accents[0]).id);
      targets.push(...accents);
    } else if (CELL_CHARS.includes(char)) {
      const i = CELL_CHARS.indexOf(char);
      shownOptional.add(i); // auch ein freiwilliges Kästchen (Umlaut auf Englisch) bekommt Platz
      targets.push(i);
    } else if (groupOf(char)) {
      groupsOn.add(groupOf(char).id);
      targets.push(char);
    } else if (isCustomChar(char)) {
      if (!customChars.includes(char)) customChars.push(char);
      targets.push(char);
    }
  }
  if (!targets.length) { toast(tr('Dieses Zeichen lässt sich nicht schreiben')); return; }
  grid.setSlots(buildSlots());
  updateProgress(); // Knöpfe der Gruppen: eine dazugeholte lässt sich wieder ausblenden
  location.hash = `#${HASH.schreiben}`;
  showView();
  grid.goToKey(targets[0]);
  // Auf schmalen Bildschirmen liegt das Kästchen sonst unten unter der Meldung.
  setTimeout(() => $('grid').querySelector('.cell.next')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  toast(tr('Hier schreiben, dann zurück zum Setzen'));
}

// ---------- Vorschau antippen (R32) ----------
// Ein Tipp auf ein Wort der Vorschau zeigt, was sich dort ändern lässt: das Wort neu würfeln (nur
// dieses, wandert im Mitnehmen-Link mit), die Form eines Zeichens neu schreiben (springt zu ihrem
// Kästchen) oder sie nicht mehr verwenden. layoutText nennt je Wort Rahmen und Schlüssel, je
// Glyphe ihr Kästchen. Nur auf dem leeren Blatt: Auf einem Arbeitsblatt legt ein Tipp Felder an.
let picked = null; // {key, glyph, at: [x, y]} (Punkte), solange das Menü offen ist
const wordMenuOn = () => mode === 'text' && !guest && Boolean(currentLayout) && !currentLayout.sheet;

// Wort an der Stelle (Punkte) auf der gezeigten Seite: drinnen oder bis zu reach daneben, das nächste
function wordAt(page, x, y, reach) {
  let best = null;
  let bestD = reach;
  for (const w of page.words ?? []) {
    const d = Math.hypot(Math.max(w.x - x, 0, x - (w.x + w.w)), Math.max(w.y - y, 0, y - (w.y + w.h)));
    if (d <= bestD) { best = w; bestD = d; }
  }
  return best;
}
// Die Glyphe im Wort, die der Stelle waagerecht am nächsten liegt
const glyphAt = (word, x) => word.glyphs.reduce((a, g) => {
  const d = (g) => Math.max(g.x - x, 0, x - (g.x + g.w));
  return d(g) < d(a) ? g : a;
});
const formChar = (cell) => (typeof cell === 'number' ? CELL_CHARS[cell] : cell);
// Andere geschriebene Kästchen mit demselben Zeichen (Varianten)
const otherForms = (cell) => (typeof cell === 'number'
  ? CELL_CHARS.flatMap((c, i) => (c === CELL_CHARS[cell] && i !== cell && store.getCell(i)?.length ? [i] : []))
  : []);

$('preview').addEventListener('click', (e) => {
  if (!wordMenuOn()) return;
  const page = currentLayout.pages[sheetPage];
  const rect = $('preview').getBoundingClientRect();
  const k = page.width / rect.width; // Punkte je CSS-Pixel
  const x = (e.clientX - rect.left) * k;
  const y = (e.clientY - rect.top) * k;
  const word = wordAt(page, x, y, 22 * k); // ein Finger trifft selten genau
  if (!word) { closeWordMenu(); return; }
  picked = { key: word.key, cell: glyphAt(word, x), at: [x, y] };
  openWordMenu(word);
});

function openWordMenu(word) {
  const g = picked.cell;
  const own = settings.hand === 'own' && !guest;
  const form = own && !g.blank && !g.borrowed && g.cell !== undefined && g.cell !== null;
  const char = form ? formChar(g.cell) : '';
  $('word-rewrite').hidden = !form;
  // Satzzeichen in Anführungszeichen: „Dieses „,“ neu schreiben“ statt „Dieses , neu schreiben“
  $('word-rewrite-label').textContent = tr('Dieses {char} neu schreiben', { char: /[\p{L}\p{N}]/u.test(char) ? char : tr('„{char}“', { char }) });
  // Nicht mehr verwenden geht nur, wenn eine andere Form desselben Zeichens bleibt
  $('word-drop').hidden = !form || Boolean(g.auto) || !otherForms(g.cell).length;
  $('word-menu').setAttribute('aria-label', tr('Wort „{word}“', { word: word.key.split('\u00ad')[0] }));
  $('word-menu').hidden = false;
  $('word-mark').hidden = false;
  placeWordMenu(word);
}

function closeWordMenu() {
  if ($('word-menu').hidden) { picked = null; return; }
  const inside = $('word-menu').contains(document.activeElement);
  picked = null;
  $('word-menu').hidden = true;
  $('word-mark').hidden = true;
  $('word-live').textContent = '';
  // Zurück an die Vorschau, von der das Menü kam (ist sie gerade nicht erreichbar: Neu mischen)
  if (inside) focusQuietly($('preview').tabIndex >= 0 ? $('preview') : $('reshuffle'));
}

// Rahmen und Menü an das Wort; nach dem Neusetzen (gewürfelt, anderer Umbruch) dort, wo es jetzt
// steht. Steht es nicht mehr auf dieser Seite, geht das Menü zu.
function placeWordMenu(word = null) {
  if (!picked) return;
  const page = currentLayout?.pages[sheetPage];
  if (!word) {
    const pieces = wordMenuOn() ? (page?.words ?? []).filter((w) => w.key === picked.key) : [];
    const [px, py] = picked.at;
    word = pieces.sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0];
    if (!word) { closeWordMenu(); return; }
    // Die Glyphe an derselben Stelle im Wort: dasselbe Zeichen, wenn es noch da ist
    picked.cell = word.glyphs.find((g) => g.char === picked.cell.char && Math.abs(g.x - picked.cell.x) < 2 * g.w) ?? glyphAt(word, picked.cell.x);
    openWordMenu(word);
    return;
  }
  const frame = $('page-frame');
  const scale = frame.clientWidth / page.width;
  const pad = 3;
  Object.assign($('word-mark').style, {
    left: `${word.x * scale - pad}px`, top: `${word.y * scale - pad}px`,
    width: `${word.w * scale + 2 * pad}px`, height: `${word.h * scale + 2 * pad}px`,
  });
  const menu = $('word-menu');
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const below = (word.y + word.h) * scale + pad + 8;
  const above = word.y * scale - pad - 8 - h;
  const top = below + h <= frame.clientHeight - 8 || above < 8 ? below : above;
  const left = Math.max(8, Math.min(frame.clientWidth - w - 8, word.x * scale));
  Object.assign(menu.style, { left: `${left}px`, top: `${Math.max(8, Math.min(frame.clientHeight - h - 8, top))}px` });
}

$('word-roll').addEventListener('click', () => {
  if (!picked) return;
  const before = rolls;
  const key = picked.key;
  setRolls({ ...rolls, [key]: (rolls[key] ?? 0) + 1 });
  // Sehr lange Wörter (etwa eine Adresse) und mehr als 500 gewürfelte Wörter hebt handoff.js nicht
  // auf: dann ehrlich sagen, dass sich nichts geändert hat
  if (rolls[key] !== (before[key] ?? 0) + 1) {
    toast(key.length > MAX_ROLL_KEY ? tr('Dieses Wort ist zu lang, um es allein neu zu würfeln. „Neu mischen“ würfelt alle Wörter neu.')
      : tr('Dieses Wort lässt sich nicht allein neu würfeln. „Neu mischen“ würfelt alle Wörter neu.'));
    return;
  }
  scheduleCompose();
  toast(tr('Wort neu gewürfelt'), { label: tr('Rückgängig'), run: () => { setRolls(before); scheduleCompose(); } });
});

// Zum Kästchen der Form: Steht dort etwas, ist es gleich leer (Rückgängig holt es wieder); war es
// leer, kam die Form als verzogene Kopie der ersten (profile.js), und hier entsteht eine eigene.
$('word-rewrite').addEventListener('click', () => {
  if (!picked) return;
  const key = picked.cell.cell;
  const char = formChar(key);
  closeWordMenu();
  if (typeof key === 'number') shownOptional.add(key); // auch ein freiwilliges Kästchen (Umlaut auf Englisch)
  grid.setSlots(buildSlots());
  location.hash = `#${HASH.schreiben}`;
  showView();
  if (!grid.goToKey(key)) { toast(tr('Dieses Zeichen lässt sich nicht schreiben')); return; }
  const before = store.getCell(key);
  if (before?.length) {
    grid.clearCell(key);
    toast(tr('Schreib das {char} hier neu.', { char }), {
      label: tr('Rückgängig'),
      run: () => {
        const step = grid.undoStack.at(-1);
        if (step?.key === key && step.before === before) grid.undo();
        else toast(tr('Nichts rückgängig zu machen'));
      },
    });
  } else {
    toast(tr('Schreib hier eine eigene Form für {char}. Bisher stand dafür eine leicht veränderte Kopie deiner ersten.', { char }));
  }
  setTimeout(() => $('grid').querySelector('.cell.next')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
});

// Form nicht mehr verwenden: Ihr Kästchen wird leer. War es das erste Kästchen des Zeichens (die
// Basis), rückt die nächste Form dorthin, damit die Basis vollständig bleibt.
$('word-drop').addEventListener('click', () => {
  const key = picked?.cell.cell;
  const others = otherForms(key);
  if (!others.length || grid.active) return;
  const char = formChar(key);
  const before = { [key]: store.getCell(key) };
  if (key < FIRST_PASS.length) {
    before[others[0]] = store.getCell(others[0]);
    store.setCell(key, before[others[0]]);
    store.setCell(others[0], null);
  } else {
    store.setCell(key, null);
  }
  formsReplaced();
  toast(tr('Diese Form von {char} kommt nicht mehr vor.', { char }), {
    label: tr('Rückgängig'),
    run: () => {
      for (const [k, strokes] of Object.entries(before)) store.setCell(Number(k), strokes);
      formsReplaced();
    },
  });
});
// Kästchen von außerhalb des Rasters geändert: Rückgängig im Raster kennt den Stand nicht mehr
function formsReplaced() {
  grid.undoStack = [];
  grid.render();
  cellsChanged();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && picked && !document.querySelector('dialog[open]')) { e.preventDefault(); closeWordMenu(); }
});
// Tipp daneben, anderer Schritt, andere Seite: Das Menü geht zu. Ebenso, wenn der Fokus woandershin
// geht (Tab aus dem Menü hinaus).
document.addEventListener('pointerdown', (e) => {
  if (picked && !e.target.closest('#word-menu, #preview, #toast')) closeWordMenu();
});
document.addEventListener('focusin', (e) => {
  if (picked && !e.target.closest('#word-menu, #preview, #toast')) closeWordMenu();
});

// Mit der Tastatur: Ist die Vorschau fokussiert, wählen die Pfeile links und rechts Buchstabe für
// Buchstabe, mit Strg oder Alt Wort für Wort, hoch und runter die Zeile darüber oder darunter, Pos1
// und Ende den ersten und letzten Buchstaben der Seite. Rahmen und Menü kommen mit wie nach einem
// Tipp, ein Screenreader hört Buchstabe und Wort (#word-live). Enter oder Leertaste führt ins
// Menü, Esc wieder heraus.
$('preview').addEventListener('keydown', (e) => {
  if (!wordMenuOn() || e.metaKey) return;
  const page = currentLayout.pages[sheetPage];
  const spots = (page.words ?? []).flatMap((word) => word.glyphs.map((glyph) => ({ word, glyph })));
  if (!spots.length) return;
  let i = picked ? spots.findIndex((s) => s.glyph === picked.cell) : -1;
  if (picked && i < 0) i = 0;
  const jump = e.ctrlKey || e.altKey;
  const firstOf = (k) => spots.findIndex((s) => s.word === spots[k].word);
  let next;
  if (e.key === 'ArrowRight') next = i < 0 ? 0 : jump ? spots.findIndex((s, k) => k > i && s.word !== spots[i].word) : i + 1;
  else if (e.key === 'ArrowLeft') next = i < 0 ? 0 : !jump ? i - 1 : firstOf(i) < i ? firstOf(i) : i > 0 ? firstOf(i - 1) : 0;
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') next = i < 0 ? 0 : lineStep(spots, i, e.key === 'ArrowDown' ? 1 : -1);
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = spots.length - 1;
  else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (i < 0) pickSpot(spots[0]);
    $('word-menu').querySelector('.btn:not([hidden])')?.focus();
    return;
  } else return;
  e.preventDefault(); // nicht scrollen
  if (next < 0 || next >= spots.length) return; // am Rand bleibt es stehen
  pickSpot(spots[next]);
});
function pickSpot({ word, glyph }) {
  picked = { key: word.key, cell: glyph, at: [glyph.x + glyph.w / 2, glyph.y + glyph.h / 2] };
  openWordMenu(word);
  const char = /[\p{L}\p{N}]/u.test(glyph.char) ? glyph.char : tr('„{char}“', { char: glyph.char });
  $('word-live').textContent = tr('{char} im Wort „{word}“', { char, word: word.key.split('\u00ad')[0] });
}
// Zeilen der Seite: Ein Wort beginnt eine neue, wenn es links vom vorigen steht oder unter ihm.
// Gewählt wird in der Nachbarzeile das Wort und darin der Buchstabe, der waagerecht am nächsten ist.
function lineStep(spots, i, dir) {
  const words = [...new Set(spots.map((s) => s.word))];
  const lines = [];
  words.forEach((w, k) => {
    const prev = words[k - 1];
    if (!prev || w.x < prev.x || w.y + w.h / 2 > prev.y + prev.h) lines.push([]);
    lines.at(-1).push(w);
  });
  const { word, glyph } = spots[i];
  const target = lines[lines.findIndex((line) => line.includes(word)) + dir];
  if (!target) return i;
  const x = glyph.x + glyph.w / 2;
  const dist = (w) => Math.max(w.x - x, 0, x - (w.x + w.w));
  const near = target.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const g = glyphAt(near, x);
  return spots.findIndex((s) => s.glyph === g);
}

// Fehlen Zeichen, stehen auf der Seite Lücken. Vor dem Speichern einmal fragen, damit niemand aus
// Versehen eine lückenhafte Seite abgibt: jetzt schreiben, aus der Druckschrift ergänzen oder
// trotzdem speichern. Dieselben Lücken fragt die App bis zum Neuladen nur einmal.
let gapsOk = '';
const gapKey = () => `${settings.hand}|${mode}|${(currentLayout?.missing ?? []).join('')}`;
function beforeSave(save) {
  // Serienbrief ohne Namen: Die Vorschau zeigt „Name“, eine Datei damit wäre nutzlos
  if (currentLayout?.seriesEmpty && !guest) {
    toast(tr('Schreib zuerst die Namen in die Liste.'), { label: tr('Zur Liste'), run: () => $('series-names').focus() });
    return;
  }
  const missing = currentLayout?.missing ?? [];
  if (!currentLayout || guest || !missing.length || gapKey() === gapsOk) { save(); return; }
  const preset = presetById(settings.hand);
  const fallback = !preset && presetFonts ? presetTable(FILL_HAND) : null;
  const fillable = fallback ? missing.some((c) => fallback.has(c)) : false;
  // Hat auch die Druckschrift nicht alle, gleich sagen, welche Lücken bleiben
  const rest = fillable ? missing.filter((c) => !fallback.has(c)) : [];
  const gaps = currentLayout.pages.reduce((n, p) => n + (p.blanks?.length ?? 0), 0);
  const accept = () => { gapsOk = gapKey(); save(); };
  const chars = missing.join(' ');
  const one = missing.length === 1;
  askDialog({
    title: one ? tr('1 Zeichen fehlt') : tr('{n} Zeichen fehlen', { n: missing.length }),
    text: [
      preset
        ? (one ? tr('Diese Handschrift hat es nicht: {chars}', { chars }) : tr('Diese Handschrift hat sie nicht: {chars}', { chars }))
        : (one ? tr('Deine Handschrift hat es noch nicht: {chars}', { chars }) : tr('Deine Handschrift hat sie noch nicht: {chars}', { chars })),
      gaps === 1 ? tr('Auf der Seite bleibt dort eine Lücke.') : tr('Auf der Seite bleiben dort Lücken.'),
      rest.length ? tr('Die Druckschrift ergänzt alle außer: {chars}', { chars: rest.join(' ') }) : '',
    ],
    choices: [
      preset ? null : { label: tr('Jetzt schreiben'), kind: 'primary', run: writeMissing },
      fillable ? { label: tr('Mit Druckschrift ergänzen'), run: () => { fillMissing = true; compose(); accept(); } } : null,
      { label: tr('Trotzdem speichern'), kind: preset ? 'primary' : undefined, run: accept },
      { label: tr('Abbrechen'), kind: 'text' },
    ].filter(Boolean),
  });
}
$('save-goodnotes').addEventListener('click', () => beforeSave(exportGoodNotes));
$('save-pdf').addEventListener('click', () => beforeSave(exportPdf));

// ---------- Arbeitsblatt ----------

// Felder über der Vorschau (sheet.js). Jede Änderung setzt neu und landet gleich im Speicher.
let fieldsTimer = null;
const editor = new SheetEditor({
  layer: $('sheet-layer'),
  list: $('sheet-fields'),
  onChange: () => {
    clearTimeout(fieldsTimer);
    fieldsTimer = setTimeout(() => { fieldsTimer = null; storeFields(sheet, editor.fields); }, 400);
    updateSheetPanel();
    scheduleCompose();
  },
  onPage: (page) => { sheetPage = page; renderSheet(); },
  onRemove: (field, index) => toast(tr('Feld gelöscht'), { label: tr('Rückgängig'), run: () => editor.restore(field, index) }),
  image: (page) => sheetImages[page] ?? null,
  home: () => $('sheet-add'),
});
// Wer gleich nach dem Verschieben die Seite schließt oder die App wechselt,
// soll das Feld nicht verlieren: den wartenden Speicherauftrag sofort ausführen.
function flushFields() {
  if (!fieldsTimer) return;
  clearTimeout(fieldsTimer);
  fieldsTimer = null;
  storeFields(sheet, editor.fields);
}
addEventListener('pagehide', flushFields);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushFields(); });

function applyMode() {
  const isSheet = mode === 'sheet';
  for (const input of document.querySelectorAll('input[name="mode"]')) input.checked = input.value === mode;
  $('text-field').hidden = mode !== 'text' || Boolean(guest);
  $('sheet-field').hidden = !isSheet || Boolean(guest);
  $('cards-field').hidden = mode !== 'cards' || Boolean(guest);
  $('format-field').hidden = mode !== 'text'; // das Blatt bringt Format und Papier mit, Karten ihre Größe
  $('card-field').hidden = mode !== 'cards';
  $('trace-field').hidden = mode !== 'text'; // Nachspuren gibt es für Text auf dem leeren Blatt
  $('series-field').hidden = mode !== 'text' || Boolean(guest); // Serienbrief ebenso (R53)
  $('paper-field').hidden = isSheet;
  syncLines();
  showRange('lines');
  updateSheetPanel();
}

function setMode(next) {
  mode = MODES.includes(next) ? next : 'text';
  writeJson(MODE_KEY, mode);
  sheetPage = 0;
  closeWordMenu();
  applyMode();
  scheduleCompose();
}
for (const input of document.querySelectorAll('input[name="mode"]')) input.addEventListener('change', () => setMode(input.value));

function updateSheetPanel() {
  const count = editor.textFields.length;
  $('sheet-name').textContent = sheet?.name ?? '';
  $('sheet-pick').textContent = sheet ? tr('Anderes') : tr('Öffnen');
  $('sheet-remove').hidden = !sheet;
  $('sheet-add').hidden = !sheet;
  $('sheet-help').hidden = Boolean(sheet && count);
  $('sheet-paste').hidden = !count;
}

// Fortschritt beim Öffnen: auf der Ablage und im Bedienfeld, wo sonst der Name steht.
function setSheetStatus(text) {
  $('sheet-status').textContent = text;
  if (text) $('sheet-name').textContent = text;
  else updateSheetPanel();
}

// Blatt wechseln: Felder dazu, Bilder der Seiten für die Vorschau nach und nach. stored: Das
// Blatt liegt im Speicher (sonst nur bis zum Neuladen).
async function useSheet(next, fields, stored = false) {
  sheet = next;
  sheetStored = Boolean(next && stored);
  sheetImages.forEach(dropImage);
  sheetImages = [];
  sheetCache = {};
  sheetPage = 0;
  editor.setSheet(next, fields);
  updateSheetPanel();
  scheduleCompose();
  if (!next) return;
  for (let i = 0; i < next.pages.length; i++) {
    const img = await pageImage(next.pages[i]).catch(() => null);
    if (sheet !== next) { dropImage(img); return; } // inzwischen ein anderes Blatt
    sheetImages[i] = img;
    if (i === sheetPage) renderSheet();
  }
  scheduleCompose(); // Vorschaubilder für GoodNotes mit Blatt
}

// Passwort eines geschützten PDFs (R27): PDF.js fragt über onPassword, auch noch einmal, wenn es
// falsch war. Abbrechen oder Esc liefert null.
function askPdfPassword(name) {
  return ({ again }) => new Promise((resolve) => {
    const dialog = $('pdf-password');
    const input = $('pdf-password-input');
    $('pdf-password-text').textContent = tr('„{name}“ ist mit einem Passwort geschützt. Dein Browser öffnet es hier, das Passwort bleibt auf deinem Gerät.', { name });
    $('pdf-password-note').textContent = again ? tr('Das Passwort stimmt nicht. Versuch es noch einmal.') : '';
    input.value = '';
    const done = (value) => {
      $('pdf-password-form').onsubmit = null;
      $('pdf-password-cancel').onclick = null;
      dialog.oncancel = null;
      if (dialog.open) dialog.close();
      resolve(value);
    };
    $('pdf-password-form').onsubmit = (e) => { e.preventDefault(); done(input.value); };
    $('pdf-password-cancel').onclick = () => done(null);
    dialog.oncancel = (e) => { e.preventDefault(); done(null); };
    dialog.showModal();
    input.focus();
  });
}

// Ein anderes Blatt öffnen, ohne dass Antworten verloren gehen: Das offene liegt im Speicher und
// bleibt unter „Weitere Blätter“. Nur wenn es dort nicht liegt (der Browser speichert nichts oder
// ist voll) und Felder Text haben, fragt die App vorher.
function confirmReplace() {
  if (!sheet || sheetStored || !editor.fields.some((f) => f.text?.trim() || f.check)) return Promise.resolve(true);
  return new Promise((resolve) => askDialog({
    title: tr('Anderes Blatt öffnen?'),
    text: [tr('„{name}“ ist nicht gespeichert und bleibt nur bis zum Neuladen. Öffnest du ein anderes Blatt, sind die Antworten darin weg.', { name: sheet.name })],
    choices: [
      { label: tr('Anderes Blatt öffnen'), kind: 'danger', run: () => resolve(true) },
      { label: tr('Abbrechen'), kind: 'text', run: () => resolve(false) },
    ],
    onDismiss: () => resolve(false),
  }));
}

// Bei vollem Speicher hilft Löschen nur, wenn es andere Blätter gibt; sonst gibt es die Liste nicht.
const storeFailed = (kept) => (kept !== 'full' ? tr('Der Browser speichert das Blatt nicht: Es bleibt nur bis zum Neuladen.')
  : $('sheet-saved').hidden ? tr('Der Speicher im Browser ist voll, das Blatt bleibt nur bis zum Neuladen.')
    : tr('Der Speicher im Browser ist voll, das Blatt bleibt nur bis zum Neuladen. Lösch unter „Weitere Blätter“, was du nicht mehr brauchst.'));

async function loadSheetFile(file) {
  if (sheetLoading) {
    sheetQueued = file;
    return;
  }
  sheetLoading = true;
  if (mode !== 'sheet') setMode('sheet');
  setSheetStatus(tr('Öffne {name} …', { name: file.name }));
  try {
    const { sheet: next, skipped } = await openSheetFile(file, (i, n) => setSheetStatus(tr('Seite {a} von {b} …', { a: i, b: n })), askPdfPassword(file.name));
    if (!(await confirmReplace())) return;
    flushFields();
    const before = sheet ? { sheet, fields: editor.fields, stored: sheetStored } : null;
    useSheet(next, []); // Seitenbilder kommen nach und nach
    const kept = await storeSheet(next);
    if (sheet === next) sheetStored = kept === 'ok';
    updateSheetList();
    const undo = before ? {
      label: tr('Rückgängig'),
      run: () => {
        if (kept === 'ok') { dropSheet(next.id); deleteSheet(next.id); }
        if (before.stored) setCurrent(before.sheet.id);
        useSheet(before.sheet, before.fields, before.stored);
        updateSheetList();
      },
    } : null;
    const hint = tr('Tippe auf eine Linie, und es entsteht ein Feld');
    if (skipped) toast(tr('Nur die ersten {n} Seiten', { n: MAX_PAGES }), undo);
    else if (kept !== 'ok') toast(storeFailed(kept), undo);
    else if (before?.stored) toast(`${hint}. ${tr('„{name}“ findest du unter „Weitere Blätter“.', { name: before.sheet.name })}`, undo);
    else toast(hint, undo);
  } catch (err) {
    toast(err?.message || tr('Das Blatt ließ sich nicht öffnen.'));
  } finally {
    sheetLoading = false;
    setSheetStatus('');
    openQueuedSheet();
  }
}

function openQueuedSheet() {
  const file = sheetQueued;
  sheetQueued = null;
  if (file) loadSheetFile(file);
}

$('sheet-file').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) loadSheetFile(file);
});

// Blätter löschen: das offene mit „Löschen“, die anderen mit × in der Liste. Die Meldung danach
// holt mit „Rückgängig“ alles zurück, was gelöscht wurde, solange sie steht: Jede neue Meldung
// ersetzt die vorige, sonst wären früher gelöschte Blätter samt Antworten endgültig weg.
let undoDeletes = null; // {note: Textknoten der Meldung, items: [{sheet, dropped, open}]}
// Nach dem Löschen rückt die nächste Zeile unter Finger oder Maus. So lange nimmt die Liste
// keinen Tipp an, sonst löschte ein Doppeltipp auch das nächste Blatt.
const DELETE_PAUSE = 700;
let deletePause = 0;

function toastDeleted(item) {
  const el = $('toast');
  const items = [...(undoDeletes && !el.hidden && el.firstChild === undoDeletes.note ? undoDeletes.items : []), item];
  const name = (i) => i.dropped?.entry.name || i.sheet?.name || tr('Arbeitsblatt');
  const restorable = items.filter((i) => i.sheet);
  toast(items.length === 1 ? tr('„{name}“ gelöscht', { name: name(item) }) : tr('{n} Blätter gelöscht', { n: items.length }), restorable.length ? {
    label: tr('Rückgängig'),
    run: async () => {
      undoDeletes = null;
      deletePause = 0; // Rückgängig ist gewollt; die Zeilen danach nehmen gleich wieder Tipps an
      // Erst die aus der Liste, zuletzt das offene: Es ist danach wieder offen.
      for (const { sheet: back, dropped, open } of [...restorable].sort((a, b) => Boolean(a.open) - Boolean(b.open))) {
        if (open) {
          const kept = open.stored ? await storeSheet(back, { at: dropped?.entry.at }) : 'no';
          useSheet(back, open.fields, kept === 'ok');
          storeFields(back, open.fields);
        } else if ((await storeSheet(back, { at: dropped.entry.at, current: false })) === 'ok') {
          restoreEntry({ ...dropped, current: false });
        }
      }
      updateSheetList();
    },
  } : null);
  undoDeletes = { note: el.firstChild, items };
}

// Das offene Blatt löschen
$('sheet-remove').addEventListener('click', () => {
  if (!sheet) return;
  clearTimeout(fieldsTimer);
  fieldsTimer = null;
  const open = { fields: editor.fields, stored: sheetStored };
  const gone = sheet;
  useSheet(null, []);
  const dropped = dropSheet(gone.id);
  deleteSheet(gone.id);
  updateSheetList();
  toastDeleted({ sheet: gone, dropped, open });
});

// Ein Blatt aus der Liste löschen. Erst raus aus der Liste (sofort, damit ein zweiter Tipp es
// nicht noch einmal trifft), dann die Seiten fürs Rückgängigmachen lesen und aus IndexedDB löschen.
async function deleteStored(id) {
  if (performance.now() < deletePause || !isStored(id)) return;
  deletePause = performance.now() + DELETE_PAUSE;
  const dropped = dropSheet(id);
  updateSheetList();
  const record = await loadSheet(id);
  await deleteSheet(id);
  // Jetzt ist vielleicht Platz für das offene Blatt, das nicht gespeichert werden konnte
  if (sheet && !sheetStored && (await storeSheet(sheet)) === 'ok') {
    sheetStored = true;
    storeFields(sheet, editor.fields);
  }
  toastDeleted({ sheet: record || null, dropped, open: null });
}

// „Weitere Blätter“: alle gespeicherten außer dem offenen, zuletzt benutzte zuerst. Ein Tipp
// öffnet das Blatt mit seinen Antworten, × löscht es (mit Rückgängig).
function sheetMeta({ id, pages }) {
  const { total, filled } = fieldStats(id);
  const size = pages === 1 ? tr('1 Seite') : tr('{n} Seiten', { n: pages });
  const answers = !total ? tr('noch keine Felder')
    : total === 1 ? tr('{a} von 1 Feld ausgefüllt', { a: filled })
      : tr('{a} von {b} Feldern ausgefüllt', { a: filled, b: total });
  return `${size}, ${answers}`;
}

// open: das offene Blatt. Beim Start steht die Liste schon da, bevor IndexedDB das Blatt liefert
// (sonst schöbe sie danach die Einstellungen nach unten); dann gilt, was die Liste als offen kennt.
function updateSheetList(open = sheet?.id) {
  const others = readList().list.filter((e) => e.id !== open);
  const list = $('sheet-saved-list');
  // Die Zeilen entstehen neu. Stand der Fokus in der Liste, kommt er wieder hin: auf dieselbe
  // Zeile, sonst auf die, die an ihren Platz rückt (Öffnen, Löschen), sonst auf „Öffnen“.
  const focused = list.contains(document.activeElement) ? document.activeElement.closest('li') : null;
  const was = focused && { id: focused.dataset.id, index: [...list.children].indexOf(focused), del: document.activeElement.classList.contains('sfield-del') };
  $('sheet-saved').hidden = !others.length;
  $('sheet-saved-title').textContent = open ? tr('Weitere Blätter') : tr('Deine Blätter');
  list.replaceChildren(...others.map((entry) => {
    const name = entry.name || tr('Arbeitsblatt');
    const li = document.createElement('li');
    li.className = 'ssheet';
    li.dataset.id = entry.id;
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'btn ssheet-open';
    const title = Object.assign(document.createElement('span'), { className: 'ssheet-name', textContent: name });
    const meta = Object.assign(document.createElement('span'), { className: 'ssheet-meta', textContent: sheetMeta(entry) });
    pick.append(title, meta);
    pick.addEventListener('click', () => openStored(entry.id));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-icon btn-quiet sfield-del';
    del.textContent = '×';
    del.title = tr('„{name}“ löschen', { name });
    del.setAttribute('aria-label', del.title);
    del.addEventListener('click', () => deleteStored(entry.id));
    li.append(pick, del);
    return li;
  }));
  if (!was) return;
  const same = [...list.children].find((li) => li.dataset.id === was.id);
  const row = same ?? list.children[Math.min(was.index, list.children.length - 1)];
  (row?.querySelector(same && was.del ? '.sfield-del' : '.ssheet-open') ?? $('sheet-file')).focus();
}

// Ein anderer Tab hat die Liste geändert. Hat er das Blatt gelöscht, das hier offen ist, geht es
// auch hier zu; sonst schriebe dieser Tab dessen Felder weiter.
function sheetListChanged() {
  if (sheet && sheetStored && !isStored(sheet.id)) {
    clearTimeout(fieldsTimer);
    fieldsTimer = null;
    useSheet(null, []);
    toast(tr('Das Blatt wurde in einem anderen Tab gelöscht.'));
  }
  updateSheetList();
}

async function openStored(id) {
  if (sheetLoading || sheet?.id === id) return;
  if (!(await confirmReplace())) return;
  sheetLoading = true;
  try {
    flushFields();
    const next = await loadSheet(id);
    if (!next) {
      if (next === undefined) dropSheet(id); // die Seiten sind weg
      updateSheetList();
      toast(next === undefined ? tr('Das Blatt ist nicht mehr da.') : tr('Das Blatt ließ sich nicht öffnen.'));
      return;
    }
    if (mode !== 'sheet') setMode('sheet');
    setCurrent(id);
    useSheet(next, restoreFields(next), true);
    updateSheetList();
    toast(tr('„{name}“ ist offen.', { name: next.name }));
  } finally {
    sheetLoading = false;
    openQueuedSheet();
  }
}

// Datei aufs Setzen ziehen: wird zum Arbeitsblatt.
const dragged = (e) => [...(e.dataTransfer?.items ?? [])].some((item) => item.kind === 'file');
$('compose').addEventListener('dragover', (e) => {
  if (!dragged(e)) return;
  e.preventDefault();
  $('page-frame').classList.add('is-drop');
});
$('compose').addEventListener('dragleave', (e) => {
  if (!e.relatedTarget || !$('compose').contains(e.relatedTarget)) $('page-frame').classList.remove('is-drop');
});
$('compose').addEventListener('drop', (e) => {
  $('page-frame').classList.remove('is-drop');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  e.preventDefault();
  loadSheetFile(file);
});

// Alle Antworten auf einmal (worksheet.js, placeAnswers). Haben schon Felder Text, lässt sich
// wählen, nur die leeren zu füllen; der Dialog sagt vorher, was wegfällt oder überschrieben wird.
// Rückgängig holt den Text von vorher.
const onlyEmpty = () => !$('paste-only-empty-row').hidden && $('paste-only-empty').checked;

function pasteNotes({ unplaced, kept, replaced = 0 }) {
  const out = [];
  if (unplaced) out.push(unplaced === 1 ? tr('Eine Antwort bleibt ohne Feld.') : tr('{n} Antworten bleiben ohne Feld.', { n: unplaced }));
  if (kept) out.push(kept === 1 ? tr('Eine Antwort fällt weg, weil ihr Feld schon Text hat.') : tr('{n} Antworten fallen weg, weil ihre Felder schon Text haben.', { n: kept }));
  if (replaced) out.push(replaced === 1 ? tr('Ein Feld mit Text wird überschrieben.') : tr('{n} Felder mit Text werden überschrieben.', { n: replaced }));
  return out.join(' ');
}

function updatePasteNote() {
  const { answers, unplaced } = placeAnswers($('paste-text').value, editor.textFields.length);
  $('paste-note').textContent = pasteNotes({ unplaced, ...fillPlan(answers, editor.orderedTexts(), { onlyEmpty: onlyEmpty() }) });
}

// „Feld hinzufügen“ (R52): ohne Maus und Finger, auch für Screenreader
$('sheet-add').addEventListener('click', () => {
  if (!editor.addNext()) toast(tr('Auf dieser Seite ist keine leere Stelle mehr für ein Feld. Tippe dorthin, wo du schreiben willst, oder zieh dort ein Feld auf.'));
});

$('sheet-paste').addEventListener('click', () => {
  $('paste-text').value = '';
  $('paste-only-empty-row').hidden = !editor.orderedTexts().some((t) => t.trim());
  updatePasteNote();
  $('paste-dialog').showModal();
  $('paste-text').focus();
});
$('paste-text').addEventListener('input', updatePasteNote);
$('paste-only-empty').addEventListener('change', updatePasteNote);
$('paste-close').addEventListener('click', () => $('paste-dialog').close());
$('paste-apply').addEventListener('click', () => {
  const { answers, unplaced } = placeAnswers($('paste-text').value, editor.textFields.length);
  const before = { sheet, texts: editor.texts() };
  const { filled, kept } = editor.fill(answers, { onlyEmpty: onlyEmpty() });
  $('paste-dialog').close();
  const notes = pasteNotes({ unplaced, kept });
  if (!filled) {
    toast(notes ? `${tr('Kein Feld ausgefüllt.')} ${notes}` : tr('Nichts zum Verteilen gefunden.'));
    return;
  }
  const done = filled === 1 ? tr('Ein Feld ausgefüllt.') : tr('{n} Felder ausgefüllt.', { n: filled });
  toast(notes ? `${done} ${notes}` : done, {
    label: tr('Rückgängig'),
    run: () => { if (sheet === before.sheet) editor.setTexts(before.texts); },
  });
});

// ---------- Ankommender Link ----------

function showResult(state, message) {
  const el = $('goodnotes-result');
  el.dataset.state = state;
  el.textContent = message;
  el.hidden = false;
}

// Fokus auf ein Element, das sonst keinen bekommt (tabindex="-1"), ohne zu scrollen: Wird das
// fokussierte Element ausgeblendet, landen Tastatur und Screenreader sonst am Seitenanfang.
function focusQuietly(el) {
  el?.focus({ preventScroll: true });
}

// Ein Hauptknopf je Ansicht (G31): Steht die Frage zum Link offen, ist ihre Antwort der
// Hauptknopf, und „Als GoodNotes importieren“ tritt so lange zurück. Wer die Frage beantwortet
// oder wegnimmt, ist egal: Es zählt, was im Element steht.
new MutationObserver(() => {
  const el = $('goodnotes-result');
  $('save-goodnotes').classList.toggle('btn-primary', el.hidden || el.dataset.state !== 'ask');
}).observe($('goodnotes-result'), { attributes: true, attributeFilter: ['hidden', 'data-state'] });

// Frage mit Knöpfen an derselben Stelle; bleibt stehen, bis gewählt ist (anders als eine Meldung).
// Gibt die Zeile mit den Knöpfen zurück; scroll: false stellt die Frage neu, ohne hinzuscrollen.
function showChoice(message, choices, { scroll = true } = {}) {
  const el = $('goodnotes-result');
  el.dataset.state = 'ask';
  el.replaceChildren(message);
  const row = document.createElement('span');
  row.className = 'gn-choices';
  for (const { label, run, primary } of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'btn btn-primary' : 'btn';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      run();
      // Die Antwort ersetzt die Knöpfe: Fokus auf die Antwort statt an den Seitenanfang
      if (!el.hidden && !btn.isConnected) focusQuietly(el);
    });
    row.append(btn);
  }
  el.append(row);
  el.hidden = false;
  if (scroll) requestAnimationFrame(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  return row;
}

// Kommt die Seite über einen Mitnehmen-Link (von hier oder aus dem
// claude.ai-Artifact), Profil, Text und Einstellungen übernehmen.
const cutNote = () => tr('Der Text im Link war zu lang und endet nach {n} Zeichen.', { n: MAX_LINK_TEXT.toLocaleString(lang) });

async function receiveHandoff() {
  const hash = location.hash;
  if (!hash.startsWith('#gn')) return;
  // Den langen Link aus Adresszeile und Verlauf nehmen.
  history.replaceState(null, '', `${location.pathname}${location.search}#${HASH.setzen}`);
  endGuest();
  try {
    const data = await readHandoff(hash);
    if (!data) throw new Error(tr('Der Link ist unvollständig. Am besten neu erzeugen und ganz kopieren.'));
    // Ein Link ohne Kästchen (leer, neuere Version, nur Text) lässt die Handschrift stehen.
    const strokes = Object.keys(data.cells).length + Object.keys(data.custom).length > 0;
    // Gerundet gleiche Kästchen behalten die genaueren Striche von hier (Format v2, handoff.js)
    const incoming = { ...createProfile(), cells: data.cells, custom: data.custom };
    let linked = keepFiner(incoming, store.profile);
    const mine = filledCount(store.profile);
    const cut = data.cut ? ` ${cutNote()}` : '';
    // Gehört der Link zu einer anderen eigenen Handschrift hier (er bringt nur dazu, R49), kommt
    // er zu ihr, ohne Frage. Etwa wenn Mama ihren Link schickt und hier gerade Emil gewählt ist.
    const fits = !loses(store.profile, linked);
    const handBefore = store.activeId;
    const match = strokes && (!fits || !mine) ? matchingHand(incoming) : null;
    if (match && switchHand(match)) {
      linked = keepFiner(incoming, store.profile);
      takeLink(data, linked, 'match', cut, { handBefore });
      return;
    }
    // Gibt es hier schon eine andere Handschrift, erst fragen: als neue Handschrift dazu oder die
    // gewählte ersetzen. Ein alter oder fremder Link würde sie sonst ersetzen, mit Google auf
    // allen Geräten. Bis zur Antwort bleibt alles, wie es ist.
    if (strokes && mine && !fits) {
      showView();
      askLink(data, incoming, cut);
      return;
    }
    takeLink(data, linked, strokes ? 'replace' : 'text', cut);
  } catch (e) {
    showView();
    showResult('error', e?.message || tr('Der Link ließ sich nicht lesen.'));
  }
}

// Die Frage zum Link gilt immer der gewählten eigenen Handschrift (R49). Sie hält die Seite nicht
// an: Wählt man eine andere, während sie steht (Kachel, „Neue Handschrift“, ein zweiter Tab), fragt
// sie neu für diese (refreshLinkAsk). Jeder Knopf ersetzt genau die Handschrift, die er nennt,
// nie eine andere, also auch nie die Haupt-Handschrift, wenn „„Oma“ ersetzen“ dasteht.
function askLink(data, incoming, cut, { scroll = true } = {}) {
  const hand = store.activeId;
  const name = handName(hand);
  const linked = keepFiner(incoming, store.profile);
  const n = filledCount(linked);
  const m = filledCount(store.profile);
  const text = !m ? tr('Der Link bringt eine Handschrift mit {n} Kästchen. Gewählt ist hier „{name}“, sie ist noch leer. Willst du sie als neue Handschrift speichern oder „{name}“ ersetzen? Du kannst sie auch erst nur ansehen.', { n, name })
    : store.list.length || store.mainName
      ? tr('Der Link bringt eine Handschrift mit {n} Kästchen. Gewählt ist hier „{name}“ mit {m}. Willst du sie als neue Handschrift speichern oder „{name}“ ersetzen? Du kannst sie auch erst nur ansehen.', { n, m, name })
      : tr('Der Link bringt eine Handschrift mit {n} Kästchen. Auf diesem Gerät gibt es schon eine mit {m}. Willst du sie als neue Handschrift speichern oder deine ersetzen? Du kannst sie auch erst nur ansehen.', { n, m });
  const ask = { data, incoming, cut, hand, name, row: null };
  // Während einer Antwort nicht neu fragen (sie wählt vielleicht selbst eine Handschrift). Geht
  // sie nicht durch (Name abgebrochen, gerade ein Strich), steht die Frage wieder für die gewählte.
  const answer = (run) => () => {
    linkAsk = null;
    Promise.resolve(run()).then((done) => {
      if (done !== false || !ask.row.isConnected) return;
      linkAsk = ask;
      refreshLinkAsk();
    });
  };
  ask.row = showChoice(text + cut, [
    { label: tr('Als neue Handschrift speichern'), primary: true, run: answer(() => takeLinkAsNew(data, linked, cut)) },
    { label: replaceLabel(hand), run: answer(() => takeLink(data, linked, 'replace', '', { target: hand })) },
    { label: tr('Meine behalten'), run: answer(() => takeLink(data, linked, 'keep')) },
    { label: tr('Nur ansehen'), run: answer(() => viewGuest(data, linked)) },
  ], { scroll });
  linkAsk = ask;
}
// Nach jedem Wechsel der gewählten Handschrift (updateHandNote): Steht die Frage noch und nennt sie
// eine andere oder einen alten Namen, neu stellen. Der Fokus bleibt auf demselben Knopf.
function refreshLinkAsk() {
  if (!linkAsk) return;
  const el = $('goodnotes-result');
  if (!linkAsk.row.isConnected || el.hidden) { linkAsk = null; return; }
  if (linkAsk.hand === store.activeId && linkAsk.name === handName(store.activeId)) return;
  const focused = [...linkAsk.row.children].indexOf(document.activeElement);
  askLink(linkAsk.data, linkAsk.incoming, linkAsk.cut, { scroll: false });
  if (focused >= 0) linkAsk.row.children[focused]?.focus({ preventScroll: true });
}

// Als neue Handschrift speichern (R49): erst den Namen erfragen (der Link bringt vielleicht
// einen mit), dann anlegen, wählen und Text und Einstellungen übernehmen. Abbrechen: nichts.
function askLinkName(data) {
  return askHandName({
    title: tr('Als neue Handschrift speichern'),
    text: tr('Die Handschrift aus dem Link kommt neben deine. Sie liegt nur auf diesem Gerät.'),
    value: data.name ?? '',
    ok: tr('Speichern'),
  });
}
function takeLinkNew(data, linked, name, cut = '') {
  const handBefore = store.activeId;
  if (!addHand(name, linked)) return false;
  return takeLink(data, linked, 'new', cut, { handBefore, added: store.activeId });
}
async function takeLinkAsNew(data, linked, cut = '') {
  const name = await askLinkName(data);
  if (name === null || !takeLinkNew(data, linked, name, cut)) return false;
  focusQuietly($('goodnotes-result'));
  return true;
}

// Link übernehmen: Text und Einstellungen; how 'replace' auch die Handschrift, 'keep' behält die
// eigene trotz anderer im Link, 'text' (Link ohne Kästchen) ebenso. 'match': Der Link gehört zu
// einer anderen eigenen Handschrift, die eben gewählt wurde (handBefore war es vorher); 'new': Er
// liegt schon als neue Handschrift `added` da. Die Meldung holt Text, Handschrift und die vorher
// gewählte kurz zurück; die bisherige Handschrift bleibt außerdem als vorige aufgehoben.
// target: die Handschrift, die der Knopf zum Ersetzen nannte. Ist inzwischen eine andere gewählt,
// wird target wieder gewählt und ersetzt, nie die gerade gewählte (R49). false: nichts geschehen.
function takeLink(data, linked, how, cut = '', { handBefore = null, added = null, target = null } = {}) {
  if (target !== null && target !== store.activeId) {
    const before = store.activeId;
    if (!switchHand(target)) return false; // gelöscht oder gerade ein Strich
    handBefore ??= before;
  }
  const hand = store.activeId;
  const profileBefore = store.profile;
  const textBefore = $('text').value;
  const settingsBefore = { ...settings };
  const rollsBefore = rolls;
  const swap = (how === 'replace' || how === 'match') && fingerprint(linked) !== fingerprint(profileBefore);
  if (swap && !replaceProfile(linked, null)) return false; // gerade läuft ein Strich: die Frage bleibt stehen
  // Die fertige Basis liegt schon auf dem Gerät, von dem der Link kommt: dort kam die Erinnerung.
  // Ist sie noch nicht fertig, erinnert die App hier, sobald sie es ist.
  if (swap && basisReady) noteReminded(Date.now(), store.activeId);
  Object.assign(settings, cleanSettings(data.settings));
  writeJson(SETTINGS_KEY, settings);
  setRolls(data.rolls ?? {}); // neu gewürfelte Wörter gehören zum Text aus dem Link
  setText(data.text);
  clearedText = null;
  updateTextClear();
  syncControls();
  if (settings.hand !== 'own') needFonts();
  showView();
  updateProgress();
  const n = filledCount(store.profile);
  showResult('ok', {
    replace: tr('Handschrift übernommen ({n} Kästchen). Sie ersetzt die bisherige auf diesem Gerät.', { n }),
    keep: tr('Deine Handschrift bleibt. Text und Einstellungen kommen aus dem Link.'),
    text: tr('Text aus dem Link übernommen. Die Handschrift auf diesem Gerät bleibt.'),
    match: tr('Der Link gehört zur Handschrift „{name}“. Sie ist jetzt gewählt und hat {n} Kästchen.', { name: handName(hand), n }),
    new: tr('„{name}“ ist als neue Handschrift gespeichert und gewählt ({n} Kästchen). Deine bisherige bleibt.', { name: handName(hand), n }),
  }[how] + cut);
  // Ein Rückgängig für alles: bisherige Handschrift, bisherigen Text und Einstellungen, die vorher
  // gewählte Handschrift; eine eben angelegte ist dann wieder weg
  const oldText = textBefore.trim() && textBefore !== data.text && textBefore !== EXAMPLE_TEXT ? textBefore : null;
  const oldProfile = swap && filledCount(profileBefore) ? profileBefore : null;
  const oldSettings = JSON.stringify(settingsBefore) !== JSON.stringify(settings) ? settingsBefore : null;
  const switched = handBefore !== null && handBefore !== hand;
  if (oldText !== null || oldProfile || oldSettings || switched) {
    const what = added ? tr('Neue Handschrift gespeichert') : oldProfile ? tr('Bisherige Handschrift ersetzt')
      : switched ? tr('Handschrift aus dem Link gewählt')
        : oldText !== null ? tr('Text aus dem Link übernommen') : tr('Einstellungen aus dem Link übernommen');
    toast(what, {
      label: tr('Rückgängig'),
      run: () => {
        if (oldProfile) replaceProfile(oldProfile, tr('Zurückgeholt'), hand);
        if (switched && !grid.active) {
          if (added) store.removeHand(added);
          if (store.has(handBefore)) store.switchTo(handBefore);
          handSwitched();
        }
        if ($('text').value !== textBefore) { setText(textBefore); updateTextClear(); }
        setRolls(rollsBefore);
        if (oldSettings) {
          Object.assign(settings, oldSettings);
          writeJson(SETTINGS_KEY, settings);
          syncControls();
          if (settings.hand !== 'own') needFonts();
          scheduleCompose();
        }
      },
    });
  }
  return true;
}

// Nur ansehen: die Vorschau zeigt den Text aus dem Link in dessen Handschrift und mit dessen
// Einstellungen. Bedienfeld statt Einstellungen: was los ist, eigene schreiben, übernehmen.
function viewGuest(data, linked) {
  const shownSettings = { ...DEFAULT_SETTINGS, ...cleanSettings(data.settings), hand: 'own' };
  guest = { data, linked, table: glyphTable(linked, ownTableOptions(shownSettings)), text: data.text, settings: shownSettings, rolls: data.rolls ?? {} };
  $('goodnotes-result').hidden = true;
  sheetPage = 0;
  applyGuest();
  scheduleCompose();
  // Die Erklärung steht oben im Setzen; die Frage stand unten (auf dem Handy weit unten). Der
  // Fokus geht mit: Das Bedienfeld hat Namen und Beschreibung, ein Screenreader liest beides vor.
  focusQuietly($('guest-field'));
  requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
}

function endGuest() {
  if (!guest) return false;
  guest = null;
  sheetPage = 0;
  applyGuest();
  scheduleCompose();
  return true;
}

function applyGuest() {
  const on = Boolean(guest);
  $('guest-field').hidden = !on;
  if (on) labelGuestTake();
  $('mode-text').closest('.field').hidden = on;
  $('hands').closest('.field').hidden = on;
  $('settings-panel').hidden = on;
  // Sofort, nicht erst mit dem nächsten Satz: beim Ansehen wird nichts gespeichert
  for (const id of ['save-goodnotes', 'save-pdf', 'more-formats', 'reshuffle']) $(id).disabled = on || !currentLayout;
  if (on && $('formats-dialog').open) $('formats-dialog').close();
  updateGoodNotesNote();
  applyMode();
}

// Ersetzt würde die gewählte eigene Handschrift. Der Knopf nennt sie und ersetzt genau sie; wählt
// ein zweiter Tab inzwischen eine andere, ändert er sich mit (updateHandNote).
function labelGuestTake() {
  $('guest-take').textContent = replaceLabel(store.activeId);
  $('guest-take').dataset.hand = store.activeId;
}
$('guest-take').addEventListener('click', () => {
  const { data, linked } = guest ?? {};
  if (!data) return;
  const target = $('guest-take').dataset.hand ?? store.activeId;
  endGuest();
  takeLink(data, linked, 'replace', '', { target });
  // Das Bedienfeld ist weg; unten steht, was passiert ist
  focusQuietly($('goodnotes-result').hidden ? document.querySelector('input[name="mode"]:checked') : $('goodnotes-result'));
});
// Als neue Handschrift speichern (R49): erst der Name, dann endet das Ansehen
$('guest-new').addEventListener('click', async () => {
  const { data, linked } = guest ?? {};
  if (!data) return;
  const name = await askLinkName(data);
  if (name === null || guest?.data !== data) return;
  endGuest();
  takeLinkNew(data, linked, name);
  focusQuietly($('goodnotes-result').hidden ? document.querySelector('input[name="mode"]:checked') : $('goodnotes-result'));
});
$('guest-close').addEventListener('click', () => {
  if (!endGuest()) return;
  toast(tr('Nichts aus dem Link gespeichert'));
  // An derselben Stelle stehen jetzt wieder die eigenen Einstellungen: dort weiter
  focusQuietly(document.querySelector('input[name="mode"]:checked'));
});

// Text aus einem Link (textlink.js): siebwrite.de/app/#text=…&hand=cursive. So schicken
// Chatbots und KI-Agenten Text her. Gesetzt wird mit der Handschrift auf diesem Gerät oder
// der genannten fertigen. Den bisherigen Text holt „Rückgängig“ in der Meldung zurück.
function receiveTextLink() {
  const link = readTextLink(location.hash) ?? readTextLink(`#${location.search.slice(1)}`);
  if (!link) return false;
  endGuest();
  // Text aus Adresszeile und Verlauf nehmen, wie beim Mitnehmen-Link.
  history.replaceState(null, '', `${location.pathname}#${HASH.setzen}`);
  const before = $('text').value;
  const rollsBefore = rolls;
  const settingsBefore = { ...settings };
  Object.assign(settings, link.settings);
  // Papier aus dem Link mit anderem Linienabstand: Schrift mitnehmen, sonst überlappen auf
  // schmal liniertem Papier die Zeilen (wie beim Antippen des Papiers in readControls)
  if (settings.paper !== settingsBefore.paper) settings.size = sizeForPaper(settings.size, settingsBefore, settings);
  writeJson(SETTINGS_KEY, settings);
  if (mode !== 'text') setMode('text'); // der Text soll zu sehen sein
  if (link.text !== before) setRolls({}); // anderer Text: einzeln gewürfelte Wörter gelten nicht mehr
  setText(link.text);
  clearedText = null;
  updateTextClear();
  syncControls();
  if (settings.hand !== 'own') needFonts();
  showView();
  // Eine Meldung für alles: übernommen (Rückgängig holt den Text von vorher), Markdown aufgeräumt
  // (gab es vorher keinen Text, holt Rückgängig den Text, wie er im Link stand; sonst tut das ein
  // zweiter Knopf „Mit Markdown“), zu lang, und was der Link wollte, die App aber nicht kennt
  // (hand=Comic): sonst wunderte man sich still.
  const replaced = before.trim() && before !== link.text && before !== EXAMPLE_TEXT;
  const said = [replaced ? tr('Text aus dem Link übernommen') : '', link.raw ? tr('Markdown aufgeräumt') : ''].filter(Boolean).join(', ');
  const unknown = [
    ...Object.entries(link.invalid ?? {}).map(([key, value]) => tr('{name} „{value}“', { name: SETTING_NAMES[key](), value })),
    ...Object.entries(link.unknown ?? {}).map(([name, value]) => tr('„{part}“', { part: `${name}=${value}` })),
  ];
  const sentences = [
    said,
    link.cut ? cutNote() : '',
    unknown.length ? tr('Unbekannt im Link: {what}. Es bleibt bei deiner Einstellung.', { what: unknown.join(', ') }) : '',
  ].filter(Boolean);
  const message = sentences.length > 1 && said ? `${said}. ${sentences.slice(1).join(' ')}` : sentences.join(' ');
  const back = (text) => () => { setText(text); updateTextClear(); if (text === before) setRolls(rollsBefore); };
  const actions = [
    replaced || link.raw !== undefined ? { label: tr('Rückgängig'), run: back(replaced ? before : link.raw) } : null,
    replaced && link.raw !== undefined ? { label: tr('Mit Markdown'), run: back(link.raw) } : null,
  ].filter(Boolean);
  if (message) toast(message, actions.length ? actions : null);
  return true;
}
const SETTING_NAMES = {
  hand: () => tr('Handschrift'), paper: () => tr('Papier'), ink: () => tr('Farbe'), format: () => tr('Format'), markdown: () => 'Markdown',
  seed: () => tr('Mischung'),
};

// ---------- Ansichten ----------

function showView() {
  let view = VIEW_OF[location.hash.slice(1)] ?? location.hash.slice(1);
  if (view.startsWith('gn')) view = 'setzen';
  if (view !== 'schreiben' && view !== 'setzen') view = basisCount() >= REQUIRED.length ? 'setzen' : 'schreiben';
  if (view === 'schreiben') endGuest(); // etwa „Eigene Handschrift schreiben“
  else dropBigHint();
  closeWordMenu();
  $('view-schreiben').hidden = view !== 'schreiben';
  $('view-setzen').hidden = view !== 'setzen';
  for (const a of document.querySelectorAll('.step')) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (view === 'schreiben') { layoutGrid(); grid.render(); }
  else {
    if (ownStale) { ownStale = false; renderOwnSample(); }
    needFonts();
    scheduleCompose();
  }
}

window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#gn')) receiveHandoff();
  else if (!receiveTextLink()) showView();
});
// Bildschirmtastatur (iPad, Handy): Safari verkleinert nur den sichtbaren Ausschnitt
// (visualViewport); die Seite darunter behält ihre Höhe, und der Ausschnitt kann in ihr nach
// unten gerückt sein. Kopf und Vorschau klebten dann oben an der Seite, hinter dem Rand des
// Ausschnitts. Solange die Tastatur offen ist, rücken sie an seinen oberen Rand (--kb-top), und
// die Vorschau nimmt die sichtbare Höhe als Maß (--kb-h, style.css). Zoomen mit zwei Fingern
// verkleinert den Ausschnitt auch, ist aber keine Tastatur (scale ≠ 1).
function watchKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const update = () => {
    const open = Math.abs(vv.scale - 1) < 0.01 && vv.height < root.clientHeight - 120;
    root.classList.toggle('has-keyboard', open);
    if (open) {
      root.style.setProperty('--kb-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      root.style.setProperty('--kb-h', `${Math.round(vv.height)}px`);
    } else {
      root.style.removeProperty('--kb-top');
      root.style.removeProperty('--kb-h');
    }
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();
}
watchKeyboard();

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!$('view-schreiben').hidden) layoutGrid();
    else {
      renderSheet();
      placeWordMenu(); // iPad gedreht: Rahmen und Menü an die neue Stelle des Worts
    }
  }, 120);
});

// ---------- Start ----------

// ?hand=cursive (z. B. von der Startseite): gleich mit einer fertigen Handschrift setzen.
const wanted = new URLSearchParams(location.search).get('hand');
if (wanted) {
  const hand = pickSettings({ hand: wanted }).settings.hand; // auch „schreibschrift“, „meine“
  if (hand) {
    settings.hand = hand;
    writeJson(SETTINGS_KEY, settings);
  }
  // Mit ?text=… räumt receiveTextLink() die Adresse auf, nachdem es den Text gelesen hat.
  if (!new URLSearchParams(location.search).has('text')) {
    history.replaceState(null, '', `${location.pathname}${location.hash || `#${HASH.setzen}`}`);
  }
}

$('text').value = readJson(TEXT_KEY) ?? EXAMPLE_TEXT;
$('cards-text').value = readJson(CARDS_KEY) ?? EXAMPLE_CARDS;
syncSeries();
updateTextClear();
syncControls();
applyMode();
updateSheetList(readList().current); // gleich, aus dem localStorage
restoreSheet().then((saved) => {
  if (saved && !sheet) useSheet(saved, restoreFields(saved), true);
  updateSheetList();
});
applyGridColors();
document.fonts.ready.then(applyGridColors); // Vorlagen-Zeichen erst mit geladener Schrift richtig
resetSlots();
updateHandNote(); // mehrere Handschriften: welche gerade geschrieben wird
setBig(readJson(BIG_KEY) === true);
grid.goToFirstEmpty();
showView();
updateProgress();
updatePageInfo();
updatePrevious();
updateBackup();
cloud.start();
const handedOver = location.hash.startsWith('#gn');
receiveHandoff();
const textLinked = receiveTextLink();
if (settings.hand !== 'own') needFonts();
// Dauerhafter Speicher: erst nachsehen, dann (falls schon geschrieben) bitten.
navigator.storage?.persisted?.().then((v) => { persisted = Boolean(v); askPersist(); }, () => {});
// Wer mit einem Link kommt, will etwas Bestimmtes; die Erinnerung wartet bis zum nächsten Mal.
if (!handedOver && !textLinked) remindBackup(1500);
// Gerade alles gelöscht (wipeEverything): sagen, was passiert ist und was noch woanders liegt.
if (history.state?.wiped) {
  toast(history.state.wiped === 'google'
    ? tr('Alle Daten auf diesem Gerät gelöscht. In Google Drive liegt die Handschrift noch.')
    : tr('Alle Daten auf diesem Gerät gelöscht.'), null, 8000);
  history.replaceState(null, '', location.href);
}
document.documentElement.dataset.ready = '1'; // sonst zeigt die Seite nach kurzer Zeit „Neu laden“
