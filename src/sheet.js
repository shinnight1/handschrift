// Arbeitsblatt im Browser: Datei öffnen (PDF über PDF.js, Fotos und Scans direkt), jede Seite
// als JPEG mit ihren gedruckten Linien (worksheet.js), Speichern im Browser (IndexedDB), und
// die Felder über der Vorschau: antippen, aufziehen, verschieben, Größe ändern, Text tippen.
// Nichts davon verlässt das Gerät.

import { MM } from './pdf.js?v=7c6399df';
import { fileKind, estimateSkew, findSheet, insetQuad, fieldAt, freeField, boxAt, orderFields, fillPlan, findLines, inkIn } from './worksheet.js?v=9ef15058';
import {
  validId, readList, isStored, noteSheet, dropSheet, readFields, writeFields, dropOrphanFields, readOldFields, dropOldFields,
} from './sheetlist.js?v=05edd9d8';
import { tr } from './i18n.js?v=4fe448f7';

// PDF.js (Mozilla, Apache 2.0) liegt fest versioniert unter vendor/ und lädt erst, wenn
// jemand ein PDF öffnet. Die Legacy-Fassung läuft auch auf älteren iPads.
const PDFJS = new URL('../vendor/pdfjs-6.4.299/', import.meta.url).href;
const MAX_PAGES = 20;
// Pixel je Seite: größere Canvas bringen ältere iPads ins Straucheln, und bei vielen Seiten
// zählt der Speicher für alle zusammen
const maxPixels = (pages) => (pages > 4 ? 4e6 : 6e6);
const MAX_DPI = 220;
const ANALYSIS_DPI = 150; // für die Linienerkennung reicht weniger
const MIN_W = 6 * MM;
const MIN_H = 4 * MM;

// ---------- Datei → Seiten ----------

let pdfjs = null;
function loadPdfjs() {
  if (!pdfjs) {
    pdfjs = import(`${PDFJS}pdf.min.js`).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.js`;
      return lib;
    });
    pdfjs.catch(() => { pdfjs = null; });
  }
  return pdfjs;
}

const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr('Das Blatt ist zu groß für diesen Browser.')))), type, quality);
});

// Graustufen-Kopie eines Canvas in der Größe w × h. smooth: stark verkleinert mit dem besseren
// Filter (sonst zerfallen Kanten und Rauschen in Treppen).
function grayOf(canvas, w, h, { smooth = false } = {}) {
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (smooth) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  small.width = small.height = 0;
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return gray;
}

// Handyfoto mit Tisch: das Blatt finden (findSheet, auf einer Kopie mit 400 Pixeln Länge) und das
// Foto auf sein Rechteck zuschneiden. Der Tisch in den Ecken bleibt bis straighten(), das alles
// außerhalb des Vierecks weiß macht; so gleicht flatten() die Ränder des Blatts nicht gegen Weiß aus.
// Liefert {canvas, quad} (Ecken im neuen Canvas, ein halbes Pixel der Kopie nach innen) oder null.
function cutSheet(canvas) {
  const k = Math.min(1, 400 / Math.max(canvas.width, canvas.height));
  const w = Math.max(1, Math.round(canvas.width * k));
  const h = Math.max(1, Math.round(canvas.height * k));
  const found = findSheet(grayOf(canvas, w, h, { smooth: true }), w, h);
  if (!found) return null;
  const quad = insetQuad(found, 0.5).map(([x, y]) => [x / k, y / k]);
  const x0 = Math.max(0, Math.floor(Math.min(...quad.map((p) => p[0]))));
  const y0 = Math.max(0, Math.floor(Math.min(...quad.map((p) => p[1]))));
  const x1 = Math.min(canvas.width, Math.ceil(Math.max(...quad.map((p) => p[0]))));
  const y1 = Math.min(canvas.height, Math.ceil(Math.max(...quad.map((p) => p[1]))));
  const out = document.createElement('canvas');
  out.width = Math.max(1, x1 - x0);
  out.height = Math.max(1, y1 - y0);
  out.getContext('2d', { willReadFrequently: true }).drawImage(canvas, -x0, -y0);
  return { canvas: out, quad: quad.map(([x, y]) => [x - x0, y - y0]) };
}

// Schief fotografiertes oder gescanntes Blatt gerade drehen (estimateSkew, auf einer Kopie im
// Maßstab k), damit Linien waagerecht liegen: für die Erkennung und fürs Ergebnis. Mit Viereck
// (Foto mit Tisch, cutSheet) zählt für die Schräglage nur, was darin liegt; danach ist das Bild
// so groß wie das gedrehte Viereck und außerhalb weiß.
function straighten(canvas, k, quad = null) {
  const w = Math.max(1, Math.round(canvas.width * k));
  const h = Math.max(1, Math.round(canvas.height * k));
  const angle = estimateSkew(grayOf(canvas, w, h), w, h, { quad: quad && quad.map(([x, y]) => [x * k, y * k]) });
  if (!angle && !quad) return canvas;
  const rad = (-angle * Math.PI) / 180;
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  let box = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  if (quad) {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const turned = quad.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
    const x0 = Math.floor(Math.min(...turned.map((p) => p[0])));
    const y0 = Math.floor(Math.min(...turned.map((p) => p[1])));
    box = {
      x: x0, y: y0,
      w: Math.max(1, Math.ceil(Math.max(...turned.map((p) => p[0]))) - x0),
      h: Math.max(1, Math.ceil(Math.max(...turned.map((p) => p[1]))) - y0),
    };
  }
  const out = document.createElement('canvas');
  out.width = box.w;
  out.height = box.h;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(cx - box.x, cy - box.y);
  ctx.rotate(rad);
  ctx.translate(-cx, -cy);
  if (quad) {
    ctx.beginPath();
    quad.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(canvas, 0, 0);
  canvas.width = canvas.height = 0;
  return out;
}

// Seite aus einem fertig gemalten Canvas: gerade gerückt (straight: ist es schon), als JPEG zum
// Speichern und Ausgeben, dazu die gedruckten Linien, gesucht auf einer kleineren Graustufen-Kopie.
// Fotos sind schon ausgeglichen (flatten), dort darf die Erkennung blassere Punkte mitnehmen.
async function canvasToPage(source, width, height, { photo = false, straight = false } = {}) {
  const canvas = straight ? source : straighten(source, Math.min(1, 100 / 72 / (source.width / width)));
  const jpeg = new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.85)).arrayBuffer());
  const scale = Math.min(ANALYSIS_DPI / 72, canvas.width / width);
  const aw = Math.max(1, Math.round(width * scale));
  const ah = Math.max(1, Math.round(height * scale));
  const { rules, columns, boxes } = findLines(grayOf(canvas, aw, ah), aw, ah, aw / width, { photo });
  canvas.width = canvas.height = 0;
  return { width, height, jpeg, rules, columns, boxes };
}

// askPassword({again}): fragt nach dem Passwort eines geschützten PDFs (again: das letzte war
// falsch) und liefert es, oder null für Abbrechen. Entschlüsselt wird im Browser (PDF.js).
async function pdfToPages(bytes, onProgress, askPassword) {
  let lib;
  try {
    lib = await loadPdfjs();
  } catch {
    throw new Error(tr('Der PDF-Leser ließ sich nicht laden. Prüf die Internetverbindung und lade die Seite neu.'));
  }
  const task = lib.getDocument({ data: bytes, wasmUrl: `${PDFJS}wasm/`, isEvalSupported: false, enableXfa: false });
  let cancelled = false;
  if (askPassword) {
    task.onPassword = (update, reason) => {
      Promise.resolve(askPassword({ again: reason === lib.PasswordResponses.INCORRECT_PASSWORD })).then((password) => {
        if (typeof password === 'string') { update(password); return; }
        cancelled = true;
        task.destroy();
      });
    };
  }
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    task.destroy();
    if (cancelled) throw new Error(tr('Ohne Passwort lässt sich das PDF nicht öffnen.'));
    throw new Error(e?.name === 'PasswordException' ? tr('Das PDF ist mit einem Passwort geschützt.') : tr('Das PDF ließ sich nicht öffnen.'));
  }
  try {
    const count = Math.min(doc.numPages, MAX_PAGES);
    const pages = [];
    for (let i = 1; i <= count; i++) {
      onProgress?.(i, count);
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 }); // in Punkten, mit Drehung
      const scale = Math.min(MAX_DPI / 72, Math.sqrt(maxPixels(count) / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await page.render({ canvas, viewport }).promise;
      pages.push(await canvasToPage(canvas, base.width, base.height));
      page.cleanup();
      canvas.width = canvas.height = 0; // Speicher gleich frei (iOS)
    }
    return { pages, skipped: doc.numPages - count };
  } finally {
    task.destroy(); // beendet auch den Worker
  }
}

// Fotos wie ein Scan: Schatten, ungleiches Licht und graues Papier ausgleichen. Für jeden
// Bildblock wird das Papierweiß geschätzt (die hellsten Pixel: 90. Perzentil), zwischen den
// Blöcken weich verlaufen, und jedes Pixel so aufgehellt, dass dort Papier weiß wird. Große
// dunkle Flächen (Bilder auf dem Blatt) werden höchstens um gut ein Drittel aufgehellt.
function flatten(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const lum = (i) => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  const B = Math.max(16, Math.round(Math.min(w, h) / 32));
  const bw = Math.ceil(w / B);
  const bh = Math.ceil(h / B);
  const bg = new Float32Array(bw * bh);
  const hist = new Uint32Array(64);
  const all = new Uint32Array(256);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      hist.fill(0);
      let n = 0;
      for (let y = by * B; y < Math.min(h, (by + 1) * B); y += 2) {
        for (let x = bx * B; x < Math.min(w, (bx + 1) * B); x += 2) {
          const v = lum((y * w + x) * 4);
          hist[v >> 2]++;
          all[v]++;
          n++;
        }
      }
      let acc = 0;
      let v = 63;
      while (v > 0 && (acc += hist[v]) < n * 0.1) v--;
      bg[by * bw + bx] = v * 4 + 2;
    }
  }
  // Papierweiß des ganzen Blatts (Median); weiß genug und gleichmäßig: nichts zu tun
  const total = all.reduce((a, b) => a + b, 0);
  let acc = 0;
  let white = 255;
  for (let v = 0; v < 256; v++) if ((acc += all[v]) >= total / 2) { white = v; break; }
  if (white < 90) return;
  let low = 255;
  for (let i = 0; i < bg.length; i++) bg[i] = Math.max(bg[i], white * 0.7), low = Math.min(low, bg[i]);
  if (low >= 242) return;
  const at = (bx, by) => bg[Math.min(bh - 1, Math.max(0, by)) * bw + Math.min(bw - 1, Math.max(0, bx))];
  for (let y = 0; y < h; y++) {
    const fy = y / B - 0.5;
    const by = Math.floor(fy);
    const ty = fy - by;
    for (let x = 0; x < w; x++) {
      const fx = x / B - 0.5;
      const bx = Math.floor(fx);
      const tx = fx - bx;
      const b = (at(bx, by) * (1 - tx) + at(bx + 1, by) * tx) * (1 - ty) + (at(bx, by + 1) * (1 - tx) + at(bx + 1, by + 1) * tx) * ty;
      const f = 250 / b;
      const i = (y * w + x) * 4;
      d[i] = Math.min(255, d[i] * f);
      d[i + 1] = Math.min(255, d[i + 1] * f);
      d[i + 2] = Math.min(255, d[i + 2] * f);
    }
  }
  ctx.putImageData(img, 0, 0);
}

async function imageToPages(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      const kind = fileKind(file.name, file.type)?.kind;
      if (kind === 'heic') throw new Error(tr('Dieser Browser kann HEIC-Fotos nicht öffnen. Speichere oder teile das Foto als JPG und öffne das JPG.'));
      if (kind === 'tiff') throw new Error(tr('Dieser Browser kann TIFF-Bilder nicht öffnen. Speichere den Scan als PDF oder JPG und öffne ihn dann.'));
      throw new Error(tr('Das Bild ließ sich nicht öffnen. PDF, JPG oder PNG gehen.'));
    }
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const k = Math.min(1, Math.sqrt(maxPixels(1) / (w * h)));
    let canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    let ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; // durchsichtige PNGs auf Weiß
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Liegt das Blatt auf einem Tisch, nur das Blatt: zuschneiden, ausgleichen, gerade drehen
    // (perspektivisch entzerrt wird noch nicht; das Blatt behält die Form aus dem Foto)
    const cut = cutSheet(canvas);
    if (cut) {
      canvas.width = canvas.height = 0;
      canvas = cut.canvas;
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    flatten(ctx, canvas.width, canvas.height);
    canvas = straighten(canvas, Math.min(1, 1169 / Math.max(canvas.width, canvas.height)), cut?.quad); // ~100 dpi bei A4
    // Seitengröße: lange Seite wie A4 (297 mm), die kurze im Verhältnis des Blatts
    const long = 841.89;
    const [width, height] = canvas.width >= canvas.height
      ? [long, (long * canvas.height) / canvas.width]
      : [(long * canvas.width) / canvas.height, long];
    const page = await canvasToPage(canvas, width, height, { photo: true, straight: true });
    canvas.width = canvas.height = 0;
    return { pages: [page], skipped: 0 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * Arbeitsblatt aus einer Datei (PDF oder Bild). Word, Pages und Co. öffnet es nicht, sagt aber,
 * wie es geht.
 * @param {File} file
 * @param {(page: number, count: number) => void} [onProgress]
 * @param {({again}: {again: boolean}) => Promise<string|null>} [askPassword]  für geschützte PDFs
 * @returns {Promise<{sheet: {id: string, name: string, pages: Array}, skipped: number}>}
 */
async function openSheetFile(file, onProgress, askPassword) {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const isPdf = String.fromCharCode(...head) === '%PDF-' || /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
  const kind = fileKind(file.name, file.type);
  if (!isPdf && kind?.kind === 'office') {
    throw new Error(tr('{app}-Dateien kann Siebwrite nicht öffnen. Speichere das Blatt in {app} als PDF und öffne das PDF.', { app: kind.app }));
  }
  if (!isPdf && kind?.kind === 'rtf') {
    throw new Error(tr('RTF-Dateien kann Siebwrite nicht öffnen. Speichere oder drucke das Blatt in deinem Textprogramm als PDF und öffne das PDF.'));
  }
  const { pages, skipped } = isPdf
    ? await pdfToPages(new Uint8Array(await file.arrayBuffer()), onProgress, askPassword)
    : await imageToPages(file);
  if (!pages.length) throw new Error(tr('Das PDF hat keine Seiten.'));
  const name = file.name.replace(/\.[^.]+$/, '') || tr('Arbeitsblatt');
  return { sheet: { id: newId(), name, pages }, skipped };
}

// ---------- Speichern im Browser ----------

// Die Blätter (Bilder, einige MB je Blatt) liegen in IndexedDB unter ihrer Id, die Liste und die
// Felder (klein, ändern sich bei jedem Tastendruck) im localStorage (sheetlist.js). Geht
// IndexedDB nicht, bleibt das Blatt bis zum Neuladen.
const DB_NAME = 'siebwrite';
const STORE = 'sheet';
const OLD_KEY = 'current'; // bis Dezember 2026 der eine Platz für das eine Blatt

// Nur zum Lesen wird die Datenbank nicht angelegt: Sonst stünde sie nach jedem Start wieder da,
// auch nach „Alle Daten löschen“ und bei allen, die nie ein Arbeitsblatt öffnen.
function openDb(create) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (create) req.result.createObjectStore(STORE);
      else req.transaction.abort(); // neue, leere Datenbank: wieder weg, open scheitert
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, run) {
  const db = await openDb(mode === 'readwrite');
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Blatt in IndexedDB ablegen und in die Liste aufnehmen (current: als offenes).
 * @returns {Promise<'ok'|'full'|'no'>}  full: kein Platz mehr; no: der Browser speichert nichts
 */
async function storeSheet(sheet, { at, current = true } = {}) {
  try {
    await idb('readwrite', (s) => s.put(sheet, sheet.id));
  } catch (e) {
    return e?.name === 'QuotaExceededError' ? 'full' : 'no';
  }
  if (noteSheet(sheet, at === undefined ? { current } : { at, current })) return 'ok';
  // Ohne Eintrag in der Liste fände es niemand wieder: die Seiten nicht liegen lassen
  await deleteSheet(sheet.id);
  return 'no';
}

/** Blatt aus IndexedDB löschen (die Liste: sheetlist.js, dropSheet). */
async function deleteSheet(id) {
  try {
    await idb('readwrite', (s) => s.delete(id));
    return true;
  } catch {
    return false;
  }
}

/**
 * Ein gespeichertes Blatt laden.
 * @returns {Promise<object|null|undefined>}  undefined: liegt nicht (mehr) da; null: IndexedDB geht nicht
 */
async function loadSheet(id) {
  try {
    const sheet = await idb('readonly', (s) => s.get(id));
    return sheet?.pages?.length ? sheet : undefined;
  } catch {
    return null;
  }
}

// Alle Daten löschen: die ganze Datenbank der App, nicht nur das Blatt. Hält ein anderer Tab sie
// gerade offen, löscht der Browser sie, sobald er sie schließt; so lange wird nicht gewartet.
function forgetSheets() {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 3000);
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => done(true);
      req.onerror = () => done(false);
    } catch {
      done(false);
    }
  });
}

// Beim ersten Start mit mehreren Blättern: Das eine Blatt von früher wandert samt Antworten
// unter seine Id. Erst Liste und Felder (localStorage), dann in einem Schritt in IndexedDB
// umziehen; bricht etwas ab, läuft es beim nächsten Start noch einmal.
async function migrateSheet() {
  let old;
  let known = true; // ob sicher ist, dass es kein Blatt von früher gibt (dann weg mit den Feldern)
  try {
    old = await idb('readonly', (s) => s.get(OLD_KEY));
  } catch (e) {
    old = null;
    known = e?.name === 'AbortError'; // keine Datenbank (openDb legt beim Lesen keine an)
  }
  const oldFields = readOldFields();
  if (old?.pages?.length) {
    if (!validId(old.id)) old.id = newId();
    if (oldFields?.id === old.id && !readFields(old.id)) writeFields(old.id, oldFields.fields);
    const { current } = readList();
    if (!noteSheet(old, { current: !current })) return;
    try {
      await idb('readwrite', (s) => { s.put(old, old.id); return s.delete(OLD_KEY); });
    } catch {
      return;
    }
  }
  if (oldFields && known) dropOldFields();
}

/** Das offene Blatt vom letzten Mal, nach dem Umzug von früher. */
async function restoreSheet() {
  await migrateSheet();
  dropOrphanFields();
  const { current } = readList();
  if (!current) return null;
  const sheet = await loadSheet(current);
  if (sheet === undefined) dropSheet(current); // die Seiten sind weg: Eintrag und Felder auch
  return sheet ?? null;
}

// Felder nur prüfen und runden; was nicht passt, fällt weg. check: ein Kreuz in einem
// Ankreuzkästchen (R48), ohne Text.
function cleanFields(list, sheet) {
  if (!Array.isArray(list) || !sheet) return [];
  const num = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN);
  return list.map((f) => ({
    id: typeof f?.id === 'string' ? f.id : newId(),
    page: Number.isInteger(f?.page) ? f.page : -1,
    x: num(f?.x), y: num(f?.y), w: num(f?.w), h: num(f?.h),
    text: typeof f?.text === 'string' && f?.check !== true ? f.text : '',
    ...(f?.check === true ? { check: true } : {}),
  })).filter((f) => sheet.pages[f.page] && [f.x, f.y, f.w, f.h].every(Number.isFinite) && f.w > 0 && f.h > 0);
}

// Felder je Blatt; nur für Blätter in der Liste (ein anderer Tab kann es gelöscht haben)
function storeFields(sheet, fields) {
  if (!sheet || !isStored(sheet.id)) return;
  writeFields(sheet.id, cleanFields(fields, sheet));
}

function restoreFields(sheet) {
  return sheet ? cleanFields(readFields(sheet.id), sheet) : [];
}

// Bild einer Seite für die Vorschau (und das Vorschaubild der GoodNotes-Datei). Die Adresse
// bleibt gültig, bis das Blatt wechselt (dropImage): Safari wirft dekodierte Bilder bei
// Speichermangel weg und lädt sie dann neu von dort.
async function pageImage(page) {
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([page.jpeg], { type: 'image/jpeg' }));
  try {
    await img.decode();
  } catch (e) {
    dropImage(img);
    throw e;
  }
  return img;
}

function dropImage(img) {
  if (img?.src?.startsWith('blob:')) URL.revokeObjectURL(img.src);
}

// ---------- Felder über der Vorschau ----------

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Handy: die Eingabe wird beim Tippen zur Leiste über der Tastatur (wie „Setzen“ einspaltig)
const BAR = matchMedia('(max-width: 699px)');

// Wie sehr sich zwei Rechtecke decken: Schnittfläche durch die kleinere der beiden Flächen
// (overlap: liegt eins fast ganz im anderen?) oder durch die größere (cover: sind beide fast gleich?)
function shared(a, b, pick) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / pick(a.w * a.h, b.w * b.h) : 0;
}
const overlap = (a, b) => shared(a, b, Math.min);
const cover = (a, b) => shared(a, b, Math.max);
// Lesereihenfolge wie orderFields: von oben nach unten, auf einer Höhe von links
const reading = (a, b) => (Math.abs(a.y - b.y) > 3 * MM ? a.y - b.y : a.x - b.x);
// Gleiche Stelle bis auf Rundung (gespeichert wird auf 0,01 pt); schon 1 mm daneben zählt nicht
const sameBox = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 0.25 * MM);

class SheetEditor {
  /**
   * @param {object} o
   * @param {HTMLElement} o.layer  liegt genau über dem Vorschau-Canvas
   * @param {HTMLElement} o.list   Liste der Felder im Bedienfeld
   * @param {(kind: 'text'|'shape') => void} o.onChange  Text oder Lage eines Felds geändert
   * @param {(page: number) => void} o.onPage  ein Feld auf einer anderen Seite wurde gewählt
   * @param {(field: object, index: number) => void} o.onRemove  Feld gelöscht (für Rückgängig)
   * @param {(page: number) => HTMLImageElement|null} [o.image]  Bild einer Seite, sobald geladen:
   *   Daran sieht die Eingabe, ob unter ihrem Feld etwas gedruckt ist
   * @param {() => HTMLElement|null} [o.home]  wohin der Fokus geht, wenn mit der Tastatur das letzte
   *   Feld der Seite gelöscht wurde („Feld hinzufügen“)
   */
  constructor({ layer, list, onChange, onPage, onRemove, image = () => null, home = () => null }) {
    this.layer = layer;
    this.home = home;
    this.list = list;
    this.onChange = onChange;
    this.onPage = onPage;
    this.onRemove = onRemove;
    this.image = image;
    this.inks = new WeakMap(); // Seite → Graustufen-Kopie ihres Bilds (printedIn)
    this.barView = null; // sichtbarer Ausschnitt, als die Eingabe zuletzt als Leiste stand
    this.sheet = null;
    this.fields = [];
    this.page = 0;
    this.selected = null;
    this.results = new Map();
    this.boxes = new Map(); // Id → Element über der Vorschau
    this.items = new Map(); // Id → Eintrag in der Liste
    this.checks = []; // Elemente über den Ankreuzkästchen der Seite (R48)
    this.checkOf = new WeakMap(); // Element → erkanntes Kästchen
    this.gesture = null;

    // Eingabe direkt am gewählten Feld, eine Zeile hoch (R36): Text, Löschen, Fertig nebeneinander.
    // Sie bleibt bestehen, damit der Fokus beim Neuzeichnen hält. Eine Zeile verdeckt wenig vom
    // Blatt; längerer Text rollt seitlich, das Feld zeigt ihn ganz. Enter heißt Fertig (Taste auf
    // dem iPad: „Fertig“), Umschalt+Enter macht eine neue Zeile. Hat der Text mehrere Zeilen (so,
    // aus der Liste oder aus „Antworten einfügen“), wächst die Eingabe auf bis zu vier (fitEditor).
    // Den Innenabstand hat eine Hülle um das Textfeld: Rollt langer Text bis ans Ende, bleibt so
    // auch rechts Luft bis zum Fokusring (im Textfeld selbst rollte er bis an den Rand).
    this.editor = document.createElement('div');
    this.editor.className = 'sedit';
    this.editor.hidden = true;
    this.editorText = document.createElement('textarea');
    this.editorText.rows = 1;
    this.editorText.setAttribute('wrap', 'off');
    this.editorText.setAttribute('enterkeyhint', 'done');
    this.editorText.spellcheck = true;
    this.editorText.addEventListener('input', () => {
      if (this.fitEditor() && !this.editor.hidden) this.placeEditor();
      this.setText(this.selected, this.editorText.value, this.editorText);
    });
    this.editorText.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.isComposing) { e.preventDefault(); this.select(null, { back: true }); }
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-icon btn-text btn-danger sedit-del';
    del.setAttribute('aria-label', tr('Feld löschen'));
    del.title = tr('Feld löschen');
    del.innerHTML = '<svg width="18" height="18" aria-hidden="true"><use href="#i-trash"/></svg>';
    // Mit der Tastatur (detail 0) geht der Fokus danach zum nächsten Feld, wie mit Entf am Feld
    del.addEventListener('click', (e) => {
      if (e.detail === 0) { this.removeByKey(this.selected); return; }
      this.leaveEditor();
      this.remove(this.selected);
    });
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-quiet sedit-done';
    done.textContent = tr('Fertig');
    // Mit Maus oder Finger geht der Fokus nicht ans Feld (sein Ring bliebe sonst stehen), mit der
    // Tastatur schon (select, back)
    done.addEventListener('click', (e) => this.select(null, { back: e.detail === 0 }));
    // Mit der Maus bleibt der Fokus in der Eingabe, wenn ein Knopf gedrückt wird
    for (const b of [del, done]) b.addEventListener('mousedown', (e) => e.preventDefault());
    const field = document.createElement('label'); // ein Tipp auf den Rand trifft das Textfeld
    field.className = 'sedit-field';
    field.append(this.editorText);
    this.editor.append(field, del, done);
    this.layer.append(this.editor);

    // Am Handy wird die Eingabe beim Tippen zur Leiste über der Bildschirmtastatur (is-bar). Die
    // Tastatur verkleinert dort nur den sichtbaren Ausschnitt (visualViewport): An dessen Unterkante
    // rückt die Leiste, bei jeder Änderung neu. Verliert die Eingabe den Fokus, wartet der Wechsel
    // zurück ans Feld kurz: sonst spränge „Fertig“ unter dem Finger weg, bevor der Tipp ankommt.
    // Ist die Eingabe inzwischen weg (Blatt entfernt, Feld gelöscht), muss die Leiste trotzdem
    // gehen: Sonst bliebe die Speichern-Leiste versteckt (sheet-typing), bis man neu lädt.
    const replace = () => { if (this.sheet && !this.editor.hidden) this.placeEditor(); else this.setBar(false); };
    this.editorText.addEventListener('focus', replace);
    this.editorText.addEventListener('blur', () => setTimeout(replace, 250));
    window.visualViewport?.addEventListener('resize', replace);
    window.visualViewport?.addEventListener('scroll', replace);

    this.band = document.createElement('div');
    this.band.className = 'sbox is-band';
    this.band.hidden = true;
    this.layer.append(this.band);

    // Felder mit der Tastatur (R52): Was die Tasten an einem Feld tun, liest der Screenreader vor
    this.keysHint = document.createElement('p');
    this.keysHint.className = 'sr-only';
    this.keysHint.id = 'sbox-keys';
    this.keysHint.textContent = tr('Mit Enter schreibst du in das Feld. Die Pfeiltasten verschieben es, auf Linien springt es zur nächsten Linie. Mit Umschalt und Pfeiltaste änderst du die Größe, mit Entf löschst du es.');
    this.layer.append(this.keysHint);
    this.lastFocus = null; // Feld, das zuletzt den Fokus hatte („Feld hinzufügen“ macht danach weiter)

    // Die Felder stehen in Prozent und wachsen mit dem Blatt, die Eingabe in Pixeln. Wird das
    // Blatt schmaler oder breiter (Bildschirmtastatur auf dem iPad, Drehen, Fenster), rückt sie
    // neu an ihr Feld; sonst deckte sie es ab und ragte über den Rand des Blatts.
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => { if (this.sheet && !this.editor.hidden) this.placeEditor(); }).observe(this.layer);
    }

    this.bind();
  }

  setSheet(sheet, fields) {
    this.sheet = sheet;
    this.fields = fields;
    this.page = 0;
    this.selected = null;
    this.editorFor = null;
    this.results = new Map();
    for (const el of this.boxes.values()) el.remove();
    this.boxes.clear();
    this.items.clear();
    this.list.replaceChildren();
    this.render();
  }

  setPage(page) {
    if (page === this.page) return;
    this.page = page;
    if (this.field(this.selected)?.page !== page) this.selected = null;
    this.render();
  }

  setResults(results) {
    this.results = results;
    for (const [id, el] of this.boxes) el.classList.toggle('is-over', Boolean(results.get(id)?.overflow));
    for (const [id, li] of this.items) li.classList.toggle('is-over', Boolean(results.get(id)?.overflow));
  }

  field(id) { return this.fields.find((f) => f.id === id) ?? null; }

  // Felder für Text, ohne die Kreuze in Ankreuzkästchen (R48): nur sie haben Nummern, stehen in
  // der Liste und bekommen Antworten.
  get textFields() { return this.fields.filter((f) => !f.check); }

  get pageSize() { return this.sheet?.pages[this.page] ?? null; }

  // Punkte pro CSS-Pixel der Vorschau
  get unit() { return this.pageSize.width / Math.max(1, this.layer.clientWidth); }

  point(e) {
    const r = this.layer.getBoundingClientRect();
    const u = this.pageSize.width / Math.max(1, r.width);
    return [(e.clientX - r.left) * u, (e.clientY - r.top) * u];
  }

  // ----- Ändern -----

  add(box) {
    const page = this.pageSize;
    const w = clamp(box.w, MIN_W, page.width);
    const h = clamp(box.h, MIN_H, page.height);
    const f = {
      id: newId(), page: this.page, text: '',
      x: clamp(box.x, 0, page.width - w), y: clamp(box.y, 0, page.height - h), w, h,
    };
    this.fields.push(f);
    this.selected = f.id;
    this.render();
    this.onChange('shape');
    this.focusEditor();
    return f;
  }

  // quiet: ohne Meldung mit Rückgängig (ein Kreuz nimmt man mit einem weiteren Tipp zurück)
  remove(id, { quiet = false } = {}) {
    const i = this.fields.findIndex((f) => f.id === id);
    if (i < 0) return;
    const [f] = this.fields.splice(i, 1);
    if (this.selected === id) this.selected = null;
    this.render();
    this.onChange('shape');
    if (!quiet) this.onRemove?.(f, i);
  }

  // Kreuz im Ankreuzkästchen box (R48) auf der offenen Seite, oder null
  crossIn(box) {
    return this.fields.find((f) => f.check && f.page === this.page && overlap(f, box) > 0.5) ?? null;
  }

  // Ein Tipp setzt das Kreuz, ein weiterer nimmt es weg. Ein gewähltes Feld ist danach nicht mehr
  // gewählt: Wer ankreuzt, ist mit dem Text fertig.
  toggleCross(box) {
    this.leaveEditor();
    this.selected = null;
    const cross = this.crossIn(box);
    if (cross) { this.remove(cross.id, { quiet: true }); return; }
    this.fields.push({ id: newId(), page: this.page, text: '', check: true, x: box.x, y: box.y, w: box.w, h: box.h });
    this.render();
    this.onChange('shape');
  }

  restore(f, index) {
    this.fields.splice(Math.min(index, this.fields.length), 0, f);
    if (f.page !== this.page) this.onPage(f.page);
    this.select(f.id);
    this.onChange('shape');
  }

  setText(id, text, from = null) {
    const f = this.field(id);
    if (!f || f.text === text) return;
    f.text = text;
    // Die andere Eingabe zum selben Feld nachziehen, ohne der tippenden den Fokus zu nehmen
    if (from !== this.editorText && this.selected === id) {
      this.editorText.value = text;
      this.fitEditor();
    }
    const area = this.items.get(id)?.querySelector('textarea');
    if (area && area !== from) area.value = text;
    this.items.get(id)?.classList.toggle('is-empty', !text.trim());
    this.onChange('text');
  }

  // Antworten aus placeAnswers(): Index = Feld in Lesereihenfolge. onlyEmpty: Felder mit Text
  // behalten ihn. Liefert fillPlan() (worksheet.js): wie viele Felder Text bekamen und mehr.
  fill(answers, { onlyEmpty = false } = {}) {
    const order = orderFields(this.textFields);
    const plan = fillPlan(answers, this.orderedTexts(), { onlyEmpty });
    this.setTexts(new Map(order.flatMap((f, i) => (typeof plan.texts[i] === 'string' ? [[f.id, plan.texts[i]]] : []))));
    return plan;
  }

  // Text der Felder in Lesereihenfolge
  orderedTexts() {
    return orderFields(this.textFields).map((f) => f.text ?? '');
  }

  // Text aller Felder (Id → Text), etwa um „Verteilen“ rückgängig zu machen
  texts() {
    return new Map(this.textFields.map((f) => [f.id, f.text ?? '']));
  }

  // Text mehrerer Felder auf einmal (Id → Text); Felder, die es nicht mehr gibt, fallen weg
  setTexts(texts) {
    for (const f of this.fields) if (texts.has(f.id)) f.text = texts.get(f.id);
    this.render();
    if (this.selected) {
      this.editorText.value = this.field(this.selected)?.text ?? '';
      if (this.fitEditor()) this.placeEditor();
    }
    for (const [id, li] of this.items) li.querySelector('textarea').value = this.field(id)?.text ?? '';
    this.onChange('text');
  }

  // back: Abwählen mit der Tastatur (Enter, Esc, „Fertig“ per Taste). Stand der Fokus in der
  // Eingabe, geht er dann zurück an das Feld (R52), sonst stünde er nirgends, und die Tastatur
  // müsste von vorn anfangen. Mit Maus oder Finger (Tipp daneben, „Fertig“) verlässt er die
  // Eingabe ganz: Am Feld bliebe sonst der Fokusring stehen, und die Pfeiltasten verschöben es,
  // statt die Seite zu rollen.
  select(id, { focus = false, back = false } = {}) {
    const f = this.field(id);
    const before = this.selected;
    const typing = this.editor.contains(document.activeElement);
    if (!f && !back) this.leaveEditor();
    this.selected = f ? f.id : null;
    if (f && f.page !== this.page) {
      this.onPage(f.page); // zeichnet neu
    } else {
      this.render();
    }
    if (f && focus) this.focusEditor();
    if (!f && before && typing && back) this.boxes.get(before)?.focus({ preventScroll: true });
  }

  // Höhe der Eingabe: eine Zeile, bei mehrzeiligem Text bis zu vier, darüber rollt sie.
  // true, wenn sie sich geändert hat (dann muss sie neu ans Feld).
  fitEditor() {
    const lines = Math.min(4, this.editorText.value.split('\n').length);
    const height = `${22 * lines + 22}px`; // style.css: 22 px Zeilenhöhe, 11 px Rand oben und unten
    if (this.editorText.style.height === height) return false;
    this.editorText.style.height = height;
    return true;
  }

  // Fokus aus der Eingabe nehmen, bevor sie verschwindet (Maus, Finger). Safari ließe ihn sonst in
  // der versteckten Eingabe stehen, Chrome setzt ihn auf die Seite.
  leaveEditor() {
    if (this.editor.contains(document.activeElement)) document.activeElement.blur();
  }

  focusEditor() {
    requestAnimationFrame(() => {
      if (this.editor.hidden) return;
      this.editorText.focus({ preventScroll: true });
      // Als Leiste steht sie schon im Bild, und placeEditor hat das Feld darüber gerückt
      if (!this.editor.classList.contains('is-bar')) this.editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  // Leiste über der Tastatur an oder aus. Solange sie steht, tritt die schwebende
  // Speichern-Leiste zurück (style.css, .sheet-typing): Beide wollen an den unteren Rand.
  setBar(on) {
    this.editor.classList.toggle('is-bar', on);
    document.documentElement.classList.toggle('sheet-typing', on);
  }

  // Feld zwischen top und bottom (Fensterkoordinaten) ins Bild scrollen, wenn es dort nicht steht
  reveal(f, top, bottom) {
    const r = this.boxes.get(f.id)?.getBoundingClientRect();
    if (!r) return;
    const room = bottom - top;
    const want = r.height > room || r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
    if (Math.abs(want) > 1) window.scrollBy({ top: want, behavior: 'instant' });
  }

  // Ist im Rechteck (Punkte der Seite) etwas gedruckt? Ohne Bild der Seite (lädt noch): nein.
  printedIn(box, pageIndex = this.page) {
    const img = this.image(pageIndex);
    const page = this.sheet?.pages[pageIndex];
    if (!img?.naturalWidth || !page) return false;
    let ink = this.inks.get(page);
    if (!ink) {
      const scale = Math.min(1, img.naturalWidth / page.width); // ein Pixel je Punkt reicht
      const width = Math.max(1, Math.round(page.width * scale));
      const height = Math.max(1, Math.round(page.height * scale));
      ink = { gray: grayOf(img, width, height), width, height, scale };
      this.inks.set(page, ink);
    }
    return inkIn(ink, box) >= 12;
  }

  // ----- Tastatur (R52) -----

  // Wie ein Tipp aus einer Stelle (fieldAt) ein Feld macht: Hat ein Teil eines Blocks mit mehreren
  // Linien schon ein Feld, nur die angetippte Linie (want); liegt dort schon ein Feld, dieses (twin).
  claim(box, texts) {
    const same = texts.some((f) => cover(f, box) > 0.5);
    const want = box.row && !same && texts.some((f) => overlap(f, box) > 0) ? box.row : box;
    return { want, twin: texts.find((f) => overlap(f, want) > 0.5) ?? null };
  }

  // Freie Stellen an erkannten Linien einer Seite, in Lesereihenfolge: je Linie das Feld, das ein
  // Tipp knapp darüber anlegen würde, ohne doppelte und ohne die mit Feld. In Tabellen jede Zelle
  // über der Linie (ein Tipp in jede Spalte), aber keine mit gedrucktem Text darin: Das ist die
  // Kopfzeile oder eine Vorgabe. Die Oberkante einer Tabelle ist keine Antwortlinie. except:
  // dieses Feld zählt nicht mit (es soll gerade dorthin).
  spots(pageIndex = this.page, except = null) {
    const page = this.sheet.pages[pageIndex];
    const others = this.fields.filter((f) => f.page === pageIndex && f.id !== except);
    const texts = others.filter((f) => !f.check);
    const out = [];
    for (const r of page.rules ?? []) {
      const across = (page.columns ?? []).filter((c) => c.x >= r.x0 - 3 * MM && c.x <= r.x1 + 3 * MM);
      const cols = across.filter((c) => c.y0 <= r.y + MM && c.y1 >= r.y - 10 * MM).map((c) => c.x).sort((a, b) => a - b);
      const xs = [(r.x0 + r.x1) / 2, ...cols.slice(1).map((x, i) => (cols[i] + x) / 2)];
      const tableTop = across.filter((c) => Math.abs(c.y0 - r.y) < 3 * MM && c.y1 > r.y + 4 * MM).length >= 2;
      for (const x of xs) {
        const box = fieldAt(page, x, r.y - 1.5 * MM, others);
        if (!box?.snapped || (box.cell ? this.printedIn(box, pageIndex) : tableTop)) continue;
        const { want, twin } = this.claim(box, texts);
        if (!twin && !out.some((s) => sameBox(s, want))) out.push({ x: want.x, y: want.y, w: want.w, h: want.h });
      }
    }
    return out.sort(reading);
  }

  // „Feld hinzufügen“: ein Feld an der nächsten freien erkannten Linie oder Tabellenzelle. Weiter
  // nach dem gewählten (oder zuletzt fokussierten) Feld, dann auf den folgenden Seiten, dann von
  // vorn. Ohne freie Linie ein Feld für eine Zeile an der nächsten freien Stelle der Seite. Die
  // Eingabe hat danach den Fokus; mit Esc geht er an das Feld, die Pfeiltasten bringen es zur
  // nächsten Linie. null: Auf der Seite ist keine Stelle von 30 × 8 mm ohne Druck und Feld frei.
  addNext() {
    if (!this.sheet) return null;
    const from = this.field(this.selected) ?? this.field(this.lastFocus);
    const after = (s) => !from || reading(s, from) > 0;
    const n = this.sheet.pages.length;
    const start = from?.page ?? this.page;
    const tries = [...Array(n).keys()].map((i) => [(start + i) % n, i === 0 ? after : () => true]);
    if (from) tries.push([start, (s) => !after(s)]);
    for (const [p, ok] of tries) {
      const spot = this.spots(p).find(ok);
      if (!spot) continue;
      if (p !== this.page) this.onPage(p);
      return this.add(spot);
    }
    // Ohne freie Linie: unter dem gewählten Feld, sonst unter dem letzten der Seite, an einer
    // Stelle ohne Druck, ohne Feld und ohne Ankreuzkästchen; Zeile für Zeile von links nach rechts.
    // Findet sich darunter nichts, von oben.
    const page = this.pageSize;
    const mine = this.fields.filter((f) => f.page === this.page);
    const ref = from?.page === this.page ? from : orderFields(mine.filter((f) => !f.check)).at(-1);
    const top = ref ? ref.y + ref.h + 2 * MM : 20 * MM;
    for (const y0 of [top, 20 * MM]) {
      for (let y = y0; y < page.height - 10 * MM; y += 5 * MM) {
        for (let x = 22 * MM; x <= Math.max(22 * MM, page.width - 40 * MM); x += 20 * MM) {
          const box = freeField(page, x, y + 5 * MM, mine);
          if (box && box.w > 30 * MM && box.h > 8 * MM && !this.printedIn(box)) return this.add(box);
        }
      }
    }
    return null;
  }

  // Tasten an einem Feld auf dem Blatt: Enter oder Leertaste schreibt, Entf löscht, Pfeiltasten
  // verschieben um 1 mm, Umschalt+Pfeil ändert die Größe. Steht das Feld genau an einer erkannten
  // Linie, springen Pfeil hoch und runter zur vorigen oder nächsten freien Linie.
  boxKey(e, id) {
    const f = this.field(id);
    if (!f || e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.select(id, { focus: true });
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.removeByKey(id);
      return;
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    this.nudge(f, dir, e.shiftKey);
    this.boxes.get(id)?.focus({ preventScroll: true });
    this.showBox(id); // ein Sprung zur nächsten Linie kann aus dem Fenster führen
  }

  // Löschen mit der Tastatur (Entf am Feld, Papierkorb per Taste): Der Fokus geht zum nächsten
  // Feld der Seite, sonst zum vorigen. War es das letzte, geht er zu „Feld hinzufügen“ (home),
  // sonst zum ersten Ankreuzkästchen: nie ins Leere, sonst finge die Tastatur oben auf der Seite an.
  removeByKey(id) {
    const f = this.field(id);
    if (!f) return;
    const order = orderFields(this.textFields).filter((g) => g.page === f.page);
    const i = order.indexOf(f);
    const next = order[i + 1] ?? order[i - 1] ?? null;
    this.remove(id);
    const box = next && this.boxes.get(next.id);
    if (box) {
      box.focus({ preventScroll: true });
      this.showBox(next.id);
      return;
    }
    const home = this.home();
    if (home?.isConnected && !home.closest('[hidden]')) home.focus();
    else this.checks[0]?.focus();
  }

  // Feld nach einer Taste ins Bild rollen, wenn es außerhalb steht: unter die klebende Kopfleiste
  // (.top), über die Speichern-Leiste, die am Handy unten klebt, und über eine Meldung (#toast).
  // Mit etwas Luft, damit auch der Fokusring zu sehen ist.
  showBox(id) {
    const f = this.field(id);
    if (!f) return;
    const head = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
    let foot = innerHeight;
    const bar = document.querySelector('.export');
    const r = bar?.getBoundingClientRect();
    if (r && getComputedStyle(bar).position === 'sticky' && r.bottom > innerHeight - 80) foot = r.top;
    const toast = document.getElementById('toast');
    if (toast && !toast.hidden) foot = Math.min(foot, toast.getBoundingClientRect().top);
    this.reveal(f, Math.max(0, head) + 16, foot - 16);
  }

  nudge(f, [dx, dy], resize) {
    const page = this.pageSize;
    if (resize) {
      f.w = clamp(f.w + dx * MM, MIN_W, page.width - f.x);
      f.h = clamp(f.h + dy * MM, MIN_H, page.height - f.y);
    } else {
      const spots = dy ? this.spots(this.page, f.id) : [];
      const onLine = spots.some((s) => sameBox(s, f));
      const ahead = spots.filter((s) => (dy > 0 ? s.y > f.y + MM : s.y < f.y - MM));
      const spot = onLine ? (dy > 0 ? ahead[0] : ahead.at(-1)) : null;
      if (spot) {
        Object.assign(f, spot);
      } else {
        f.x = clamp(f.x + dx * MM, 0, page.width - f.w);
        f.y = clamp(f.y + dy * MM, 0, page.height - f.h);
      }
    }
    this.render();
    this.onChange('shape');
  }

  // Felder und Ankreuzkästchen der Seite im DOM in Lesereihenfolge: So geht Tab der Reihe nach
  // durch das Blatt. Nur wenn sie sich geändert hat; der Fokus bleibt, wo er war.
  keepOrder(items) {
    const els = items.sort(reading).map((i) => i.el);
    if (els.every((el, i) => el.nextElementSibling === (els[i + 1] ?? this.band))) return;
    const had = document.activeElement;
    for (const el of els) this.layer.insertBefore(el, this.band);
    if (els.includes(had) && document.activeElement !== had) had.focus({ preventScroll: true });
  }

  // ----- Zeichnen -----

  render() {
    if (!this.sheet) {
      for (const el of this.boxes.values()) el.remove();
      this.boxes.clear();
      this.renderChecks();
      this.editor.hidden = true;
      this.setBar(false);
      this.renderList();
      return;
    }
    const page = this.pageSize;
    const order = orderFields(this.textFields);
    const number = new Map(order.map((f, i) => [f.id, i + 1]));
    const pct = (v, of) => `${((100 * v) / of).toFixed(3)}%`;
    const shown = new Set();
    for (const f of this.fields) {
      if (f.page !== this.page || f.check) continue;
      shown.add(f.id);
      let el = this.boxes.get(f.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'sbox';
        el.dataset.id = f.id;
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-describedby', this.keysHint.id);
        el.addEventListener('keydown', (e) => this.boxKey(e, f.id));
        el.addEventListener('focus', () => { this.lastFocus = f.id; });
        const num = document.createElement('span');
        num.className = 'sbox-num';
        el.append(num);
        for (const h of ['nw', 'ne', 'sw', 'se']) {
          const handle = document.createElement('span');
          handle.className = `sbox-h sbox-${h}`;
          handle.dataset.h = h;
          el.append(handle);
        }
        this.layer.insertBefore(el, this.band);
        this.boxes.set(f.id, el);
      }
      Object.assign(el.style, { left: pct(f.x, page.width), top: pct(f.y, page.height), width: pct(f.w, page.width), height: pct(f.h, page.height) });
      el.querySelector('.sbox-num').textContent = number.get(f.id);
      el.setAttribute('aria-label', tr('Feld {n}', { n: number.get(f.id) }));
      el.classList.toggle('is-selected', f.id === this.selected);
      el.classList.toggle('is-empty', !f.text.trim());
      el.classList.toggle('is-over', Boolean(this.results.get(f.id)?.overflow));
    }
    for (const [id, el] of this.boxes) {
      if (!shown.has(id)) { el.remove(); this.boxes.delete(id); }
    }
    this.renderChecks();
    const boxes = this.pageSize.boxes ?? [];
    this.keepOrder([
      ...[...shown].map((id) => ({ ...this.field(id), el: this.boxes.get(id) })),
      ...this.checks.map((el, i) => ({ ...boxes[i], el })),
    ]);
    this.placeEditor(number);
    this.renderList(order, number);
  }

  // Ankreuzkästchen der Seite (R48): durchsichtige Flächen über den erkannten Kästchen, das Kreuz
  // malt die Vorschau. Mit Tab erreichbar, Leertaste oder Enter kreuzt an; Maus, Finger und Stift
  // gehen über tap() (dort mit größerer Trefferfläche als das Kästchen selbst).
  renderChecks() {
    const page = this.sheet ? this.pageSize : null;
    const boxes = page?.boxes ?? [];
    while (this.checks.length > boxes.length) this.checks.pop().remove();
    const pct = (v, of) => `${((100 * v) / of).toFixed(3)}%`;
    boxes.forEach((b, i) => {
      let el = this.checks[i];
      if (!el) {
        el = document.createElement('div');
        el.className = 'scheck';
        el.tabIndex = 0;
        el.setAttribute('role', 'checkbox');
        el.addEventListener('keydown', (e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          this.toggleCross(this.checkOf.get(el));
          el.focus({ preventScroll: true });
        });
        // Klick ohne Zeiger (Screenreader); mit Zeiger hat tap() schon angekreuzt
        el.addEventListener('click', (e) => { if (e.detail === 0) this.toggleCross(this.checkOf.get(el)); });
        this.layer.insertBefore(el, this.band);
        this.checks.push(el);
      }
      this.checkOf.set(el, b);
      Object.assign(el.style, { left: pct(b.x, page.width), top: pct(b.y, page.height), width: pct(b.w, page.width), height: pct(b.h, page.height) });
      el.setAttribute('aria-checked', String(Boolean(this.crossIn(b))));
      el.setAttribute('aria-label', tr('Ankreuzkästchen {n}', { n: i + 1 }));
    });
  }

  // Eingabe am gewählten Feld (R36): darunter, wenn sie dort ins Blatt passt und nichts Gedrucktes
  // verdeckt; liegt darunter Text (meist die nächste Aufgabe), steht sie über dem Feld. Am Handy
  // ist sie beim Tippen eine Leiste über der Bildschirmtastatur.
  placeEditor(number = new Map(orderFields(this.textFields).map((f, i) => [f.id, i + 1]))) {
    const f = this.field(this.selected);
    if (!f || f.page !== this.page) { this.editor.hidden = true; this.setBar(false); return; }
    const page = this.pageSize;
    const frameW = this.layer.clientWidth || 1;
    const k = frameW / page.width;
    this.editor.hidden = false;
    this.editorText.placeholder = tr('Text für Feld {n}', { n: number.get(f.id) });
    this.editorText.setAttribute('aria-label', tr('Text für Feld {n}', { n: number.get(f.id) }));
    // Beim Wechsel zu einem anderen Feld dessen Text zeigen, auch wenn die Eingabe den Fokus
    // behält (Klick auf ein anderes Feld): sonst überschriebe der nächste Tastendruck es mit dem
    // Text des vorigen Felds. Vor dem Messen: Mehrzeiliger Text macht die Eingabe höher.
    if (this.editorFor !== f.id || document.activeElement !== this.editorText) {
      this.editorText.value = f.text;
      this.editorFor = f.id;
    }
    this.fitEditor();
    const bar = BAR.matches && document.activeElement === this.editorText;
    const was = this.editor.classList.contains('is-bar') ? this.barView : null;
    this.setBar(bar);
    if (bar) {
      const vv = window.visualViewport;
      const view = vv ? { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height } : { left: 0, top: 0, width: innerWidth, height: innerHeight };
      this.barView = view;
      const h = this.editor.offsetHeight || 52;
      const top = view.top + view.height - h - 8;
      Object.assign(this.editor.style, { left: `${view.left + 8}px`, width: `${view.width - 16}px`, top: `${top}px` });
      // Das Feld ins Bild holen, wenn die Leiste erscheint und wenn die Tastatur aufgeht (der
      // Ausschnitt wird niedriger). Rollt man selbst weiter, bleibt es dabei. Oben steht die
      // klebende Kopfleiste der App (.top): Das Feld kommt darunter.
      if (!was || view.height < was.height - 1) {
        const head = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
        this.reveal(f, Math.max(view.top, head) + 8, top - 8);
      }
    } else {
      const frameH = this.layer.clientHeight || 1;
      const width = Math.min(frameW - 8, Math.max(280, f.w * k));
      const left = clamp(f.x * k, 4, frameW - width - 4);
      this.editor.style.width = `${width}px`;
      this.editor.style.left = `${left}px`;
      const h = this.editor.offsetHeight || 52;
      // 10 px Abstand: Die Griffe an den Ecken des Felds bleiben frei
      const below = (f.y + f.h) * k + 10;
      const above = f.y * k - h - 10;
      const fitsBelow = below + h <= frameH - 4;
      const fitsAbove = above >= 4;
      const printed = fitsBelow && fitsAbove && this.printedIn({ x: left / k, y: below / k, w: width / k, h: h / k });
      const top = fitsBelow && !printed ? below : fitsAbove ? above : Math.max(4, Math.min(below, frameH - h - 4));
      this.editor.style.top = `${top}px`;
    }
  }

  renderList(order = orderFields(this.textFields), number = new Map(order.map((f, i) => [f.id, i + 1]))) {
    const keep = new Set(order.map((f) => f.id));
    for (const [id, li] of this.items) {
      if (!keep.has(id)) { li.remove(); this.items.delete(id); }
    }
    const pages = this.sheet?.pages.length ?? 0;
    order.forEach((f, i) => {
      let li = this.items.get(f.id);
      if (!li) {
        li = document.createElement('li');
        li.className = 'sfield';
        const num = document.createElement('button');
        num.type = 'button';
        num.className = 'sfield-num';
        num.addEventListener('click', () => this.select(f.id, { focus: true }));
        const area = document.createElement('textarea');
        area.rows = 1;
        area.spellcheck = true;
        area.addEventListener('input', () => this.setText(f.id, area.value, area));
        area.addEventListener('focus', () => { if (this.selected !== f.id) this.select(f.id); });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-icon btn-quiet sfield-del';
        del.textContent = '×';
        del.addEventListener('click', () => this.remove(f.id));
        li.append(num, area, del);
        this.items.set(f.id, li);
      }
      const n = number.get(f.id);
      const num = li.querySelector('.sfield-num');
      num.textContent = n;
      num.title = pages > 1 ? tr('Feld {n}, Seite {p}', { n, p: f.page + 1 }) : tr('Feld {n}', { n });
      const area = li.querySelector('textarea');
      area.placeholder = tr('Text für Feld {n}', { n });
      area.setAttribute('aria-label', tr('Text für Feld {n}', { n }));
      if (document.activeElement !== area) area.value = f.text;
      li.querySelector('.sfield-del').setAttribute('aria-label', tr('Feld {n} löschen', { n }));
      li.classList.toggle('is-selected', f.id === this.selected);
      li.classList.toggle('is-empty', !f.text.trim());
      li.classList.toggle('is-over', Boolean(this.results.get(f.id)?.overflow));
      if (this.list.children[i] !== li) this.list.insertBefore(li, this.list.children[i] ?? null);
    });
  }

  // ----- Zeiger -----

  bind() {
    const layer = this.layer;
    // Apple Pencil soll aufziehen statt die Seite zu verschieben; Finger scrollen weiter.
    const stylus = (e) => {
      if ([...e.changedTouches].some((t) => t.touchType === 'stylus') && !e.target.closest('.sedit')) e.preventDefault();
    };
    layer.addEventListener('touchstart', stylus, { passive: false });
    layer.addEventListener('touchmove', stylus, { passive: false });
    // Nach einem Fingertipp schickt der Browser noch ein mousedown hinterher. Das nähme der
    // Eingabe den Fokus, den ihr der Tipp gerade gegeben hat (neues Feld): hier nicht.
    layer.addEventListener('mousedown', (e) => { if (!e.target.closest('.sedit')) e.preventDefault(); });

    layer.addEventListener('pointerdown', (e) => {
      if (!this.sheet || (e.pointerType === 'mouse' && e.button !== 0) || this.gesture) return;
      if (e.target.closest('.sedit')) return;
      // Felder lassen sich fokussieren (R52). Chrome lenkt einen Fingertipp deshalb auf ein Feld
      // in der Nähe um (Touch-Anpassung); ein Tipp knapp über einem Feld legte dann kein neues an,
      // sondern wählte das alte. Hier zählt, was wirklich unter dem Finger liegt.
      const under = e.pointerType === 'touch' ? document.elementFromPoint(e.clientX, e.clientY) : e.target;
      const target = under && layer.contains(under) ? under : layer;
      const boxEl = target.closest('.sbox:not(.is-band)');
      const [x, y] = this.point(e);
      if (boxEl) {
        const f = this.field(boxEl.dataset.id);
        if (!f) return;
        e.preventDefault();
        layer.setPointerCapture(e.pointerId);
        const was = this.selected === f.id;
        if (!was) this.select(f.id);
        this.gesture = { kind: target.dataset.h ?? 'move', id: e.pointerId, field: f, start: [x, y], from: { ...f }, moved: false, was, touch: e.pointerType === 'touch' };
        return;
      }
      if (e.pointerType === 'touch') {
        // Finger: Scrollen bleibt möglich, ein Tipp zählt erst beim Loslassen
        this.gesture = { kind: 'tap', id: e.pointerId, start: [x, y], client: [e.clientX, e.clientY], time: e.timeStamp };
        return;
      }
      e.preventDefault();
      layer.setPointerCapture(e.pointerId);
      this.gesture = { kind: 'draw', id: e.pointerId, start: [x, y], now: [x, y] };
    });

    layer.addEventListener('pointermove', (e) => {
      const g = this.gesture;
      if (!g || g.id !== e.pointerId || g.kind === 'tap') return;
      e.preventDefault();
      const [x, y] = this.point(e);
      const page = this.pageSize;
      if (g.kind === 'draw') {
        g.now = [x, y];
        const r = this.rect(g.start, g.now);
        this.band.hidden = false;
        Object.assign(this.band.style, {
          left: `${(100 * r.x) / page.width}%`, top: `${(100 * r.y) / page.height}%`,
          width: `${(100 * r.w) / page.width}%`, height: `${(100 * r.h) / page.height}%`,
        });
        return;
      }
      const dx = x - g.start[0];
      const dy = y - g.start[1];
      if (!g.moved && Math.hypot(dx, dy) < 4 * this.unit) return; // kleines Zittern beim Antippen
      g.moved = true;
      const f = g.field;
      const o = g.from;
      if (g.kind === 'move') {
        f.x = clamp(o.x + dx, 0, page.width - o.w);
        f.y = clamp(o.y + dy, 0, page.height - o.h);
      } else {
        let x0 = o.x;
        let y0 = o.y;
        let x1 = o.x + o.w;
        let y1 = o.y + o.h;
        if (g.kind.includes('w')) x0 = clamp(o.x + dx, 0, x1 - MIN_W);
        if (g.kind.includes('e')) x1 = clamp(o.x + o.w + dx, x0 + MIN_W, page.width);
        if (g.kind.includes('n')) y0 = clamp(o.y + dy, 0, y1 - MIN_H);
        if (g.kind.includes('s')) y1 = clamp(o.y + o.h + dy, y0 + MIN_H, page.height);
        Object.assign(f, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
      this.render();
      this.onChange('shape');
    });

    const finish = (e, cancelled) => {
      const g = this.gesture;
      if (!g || g.id !== e.pointerId) return;
      this.gesture = null;
      this.band.hidden = true;
      if (cancelled) return;
      if (g.kind === 'tap') {
        const moved = Math.hypot(e.clientX - g.client[0], e.clientY - g.client[1]);
        if (moved < 10 && e.timeStamp - g.time < 700) this.tap(...g.start);
      } else if (g.kind === 'draw') {
        const r = this.rect(g.start, this.point(e));
        if (r.w >= MIN_W && r.h >= MIN_H) this.add(r);
        else this.tap(...g.start);
      } else if (!g.moved && (g.was || !g.touch)) {
        // Feld angeklickt oder gewähltes Feld noch einmal angetippt: gleich zum Text. Ein erster
        // Fingertipp wählt nur, damit nicht bei jedem Verschieben die Tastatur aufspringt.
        this.focusEditor();
      }
    };
    layer.addEventListener('pointerup', (e) => finish(e, false));
    layer.addEventListener('pointercancel', (e) => finish(e, true));

    // Tasten: Esc wählt ab, Entf löscht das gewählte Feld (nicht beim Tippen)
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !this.sheet || !this.selected || this.layer.closest('[hidden]')) return;
      if (e.key === 'Escape') {
        this.select(null, { back: true });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.target.closest('input, textarea, [contenteditable]')) {
        e.preventDefault();
        this.remove(this.selected);
      }
    });
  }

  rect([x0, y0], [x1, y1]) {
    const page = this.pageSize;
    const ax = clamp(Math.min(x0, x1), 0, page.width);
    const ay = clamp(Math.min(y0, y1), 0, page.height);
    return { x: ax, y: ay, w: clamp(Math.max(x0, x1), 0, page.width) - ax, h: clamp(Math.max(y0, y1), 0, page.height) - ay };
  }

  // Tipp aufs Blatt außerhalb der Felder: Trifft er ein Ankreuzkästchen (oder knapp daneben), setzt
  // oder nimmt er das Kreuz (R48). In einem Quadrat von 11 mm um seine Mitte gilt das immer;
  // weiter weg, bis die Trefferfläche auf dem Bildschirm 44 px misst (iPad hochkant 22 mm, Handy
  // 26 mm), nur wo keine Linie und keine Zelle ist: Sonst entstünde ein Feld ohne Linie über dem
  // Kästchen, und eine Antwortlinie dicht darunter bekäme keins mehr.
  // Trifft er eine Linie, Lücke oder Tabellenzelle (fieldAt),
  // entsteht dort sofort ein neues Feld, auch wenn gerade eines gewählt ist (R36: vorher wählte
  // der erste Tipp nur ab). Gibt es für diese Stelle schon ein Feld (Tipp knapp unter seine letzte
  // Linie), wird es gewählt statt verdoppelt. Hat nur ein Teil eines Blocks mit mehreren Linien
  // ein Feld (das erste Feld auf Linie 1 verkleinert, weil jede Linie eine eigene Antwort bekommt),
  // bekommt das neue Feld nur die angetippte Linie. Ein Tipp neben jede Linie wählt ab; ist nichts
  // gewählt, legt er ein Feld für eine Zeile an, aber nicht über andere Felder.
  tap(x, y) {
    const page = this.pageSize;
    const hit = boxAt(page, x, y);
    if (hit) { this.toggleCross(hit); return; }
    const mine = this.fields.filter((f) => f.page === this.page);
    const box = fieldAt(page, x, y, mine);
    const near = !box?.snapped && boxAt(page, x, y, 44 * this.unit);
    if (near) { this.toggleCross(near); return; }
    if (!box || (!box.snapped && this.selected)) { if (this.selected) this.select(null); return; }
    const { want, twin } = this.claim(box, mine.filter((f) => !f.check));
    if (twin) { this.select(twin.id, { focus: true }); return; }
    this.add(want);
  }
}

export {
  SheetEditor, openSheetFile, storeSheet, loadSheet, deleteSheet, restoreSheet, forgetSheets, storeFields, restoreFields,
  pageImage, dropImage, MAX_PAGES,
};
