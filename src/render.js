// Ausgabe der gesetzten Seiten: Vorschau auf Canvas, PDF und .goodnotes.
// Eine Seite ist {width, height, strokes}; Seiten eines Arbeitsblatts tragen dazu image:
// {jpeg} (das Blatt als Bild, worksheet.js), das unter der Handschrift liegt.

import { PdfDoc, MM } from './pdf.js?v=aac2d992';
import { writeGoodNotes, writeGoodNotesBook, goodNotesBookPage } from './goodnotes/writer.js?v=4106fa73';
import { crc32 } from './goodnotes/zip.js?v=16c5f55f';
import { toBase64 } from './goodnotes/bytes.js?v=62e2da98';
import { simplify } from './geometry.js?v=fb287a83';

// Der Satz verdichtet Striche auf 0,5-pt-Schritte (für GoodNotes' Glättung). Im PDF liegen die
// meisten dieser Punkte auf einer Geraden: 0,02 pt (7 µm, weit unter der Strichbreite) Toleranz
// macht die Datei etwa fünfmal kleiner, ohne sichtbaren Unterschied.
const PDF_TOLERANCE = 0.02;

const INKS = {
  schwarz: { label: 'Schwarz', rgb: [0.1, 0.1, 0.12] },
  blau: { label: 'Kuli-Blau', rgb: [0.08, 0.2, 0.58] },
  dunkelblau: { label: 'Tinte', rgb: [0.05, 0.12, 0.38] },
  grau: { label: 'Bleistift', rgb: [0.33, 0.33, 0.36] },
};

// Farbe: Name aus INKS oder eine eigene als "#rrggbb" (Farbwähler „+“ in der App).
const isCustomInk = (ink) => typeof ink === 'string' && /^#[0-9a-f]{6}$/i.test(ink);

// Farbe als [r, g, b] von 0 bis 1, wie PDF und GoodNotes sie wollen.
function inkRgb(ink) {
  if (typeof ink === 'string' && Object.hasOwn(INKS, ink)) return INKS[ink].rgb;
  if (isCustomInk(ink)) return [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16) / 255);
  return INKS.schwarz.rgb;
}

const inkHex = (ink) => `#${inkRgb(ink).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

const PAPERS = { lined: 'Liniert breit', narrow: 'Liniert schmal', grid: 'Kariert', blank: 'Leer', school: 'Schullineatur' };

// Linienabstand der linierten Papiere in mm, nach GoodNotes' „breit“ und „schmal“ liniert.
// Goodnotes nennt keine Maße; Nutzer messen schmal 6,2–6,4 mm und breit 8,5–8,8 mm. Genommen
// ist die amerikanische Linierung, die in beiden Spannen liegt (narrow ruled 1/4 Zoll, wide
// ruled 11/32 Zoll). Geschätzt, nicht an einer Goodnotes-Seite nachgemessen.
const RULINGS = { lined: 8.7, narrow: 6.35 };

const PAPER_LINE = [0.72, 0.8, 0.9];
const GRID_STEP = 5 * MM;

// Linien des Papiers. Liniert: die Grundlinien der Schrift, über die ganze Seite (der Satz
// nimmt bei liniertem Papier dessen Linienabstand als Zeilenabstand, compose.js). Kariert: die
// waagrechten Linien laufen durch die erste Grundlinie; der Zeilenabstand ist bei Karo ein
// Vielfaches von 5 mm (compose.js, lineSpacing), so sitzt jede Zeile auf einer Karolinie (R24).
// Schullineatur (R47): je Zeile vier Linien, eine und zwei x-Höhen über der Grundlinie, die
// Grundlinie und eine x-Höhe darunter, für jede Zeile, die der Satz füllen kann.
function paperLines(page, paper, layout) {
  const lines = [];
  if (paper === 'school' && layout?.xHeight) {
    const xh = layout.xHeight;
    const rows = layout.linesPerPage ?? Math.floor((page.height - layout.top - 4 * MM) / layout.lineHeight);
    for (let k = 1; k <= rows; k++) {
      const base = layout.top + k * layout.lineHeight;
      for (const y of [base - 2 * xh, base - xh, base, base + xh]) if (y > 0 && y < page.height - 2 * MM) lines.push([0, y, page.width, y]);
    }
  } else if (RULINGS[paper]) {
    for (let y = layout.top + layout.lineHeight; y < page.height - 4 * MM; y += layout.lineHeight) {
      lines.push([0, y, page.width, y]);
    }
  } else if (paper === 'grid') {
    const first = layout ? (layout.top + layout.lineHeight) % GRID_STEP : 0;
    for (let y = first > 1e-6 ? first : GRID_STEP; y < page.height; y += GRID_STEP) lines.push([0, y, page.width, y]);
    for (let x = GRID_STEP; x < page.width; x += GRID_STEP) lines.push([x, 0, x, page.height]);
  }
  return lines;
}

// Nachspuren (R47): Die Schrift ist hell und gestrichelt, am Anfang jedes Strichs sitzt ein Punkt
// in voller Farbe. Der Textmarker bleibt, wie er ist. Die Maße wachsen mit der x-Höhe (Punkte,
// layout.xHeight): große Schrift für Erstklässler bekommt lange Striche und große Punkte. Bei
// runden Enden wird jeder Strich um die Strichbreite länger, die Lücke darum um sie größer.
const TRACE_LIGHT = 0.5;
const lighter = (c) => c.map((v) => v + (1 - v) * TRACE_LIGHT);
function traceLook(layout) {
  const xh = layout?.xHeight ?? 3.2 * MM;
  return { on: Math.max(0.8 * MM, 0.14 * xh), gap: Math.max(0.5 * MM, 0.07 * xh), dot: Math.max(0.45 * MM, 0.065 * xh) };
}
const traced = (st) => st.kind !== 'mark';

const css = ([r, g, b]) => `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;

// Striche in der Reihenfolge, in der sie gezeichnet werden: Textmarker (kind 'mark', layout.js)
// zuerst, damit die Schrift darüber liegt; sonst wie gesetzt.
const drawOrder = (strokes) => (strokes.some((st) => st.kind === 'mark')
  ? [...strokes.filter((st) => st.kind === 'mark'), ...strokes.filter((st) => st.kind !== 'mark')]
  : strokes);

// Zeichnet eine Seite; pxPerPt = Pixel pro PDF-Punkt. background: Bild des Arbeitsblatts
// (alles, was drawImage nimmt), füllt die ganze Seite. blanks: Farbe (CSS), in der Lücken für
// fehlende Zeichen als blasse Kästchen erscheinen; nur in der Vorschau, nicht im Vorschaubild.
function drawPage(ctx, page, pxPerPt, { paper = 'blank', ink = INKS.schwarz.rgb, layout, background = null, blanks = null, trace = false }) {
  ctx.save();
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width * pxPerPt, page.height * pxPerPt);
  ctx.scale(pxPerPt, pxPerPt);
  if (background) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(background, 0, 0, page.width, page.height);
  }
  ctx.strokeStyle = css(PAPER_LINE);
  ctx.lineWidth = Math.max(0.4, 0.6 / pxPerPt);
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of paperLines(page, paper, layout)) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  if (blanks && page.blanks?.length) {
    ctx.fillStyle = blanks;
    ctx.strokeStyle = blanks;
    ctx.lineWidth = Math.max(0.3, 1 / pxPerPt);
    for (const b of page.blanks) {
      ctx.globalAlpha = 0.14;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.globalAlpha = 0.6;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
    ctx.globalAlpha = 1;
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Eine Farbe am Strich (rot, Textmarker) geht vor die Farbe der Datei; der Textmarker
  // multipliziert wie im PDF, die Linien des Papiers bleiben darunter zu sehen.
  const look = trace ? traceLook(layout) : null;
  for (const st of drawOrder(page.strokes)) {
    const dashed = look && traced(st);
    ctx.strokeStyle = css(dashed ? lighter(st.color ?? ink) : st.color ?? ink);
    ctx.globalCompositeOperation = st.kind === 'mark' ? 'multiply' : 'source-over';
    ctx.lineWidth = st.width;
    ctx.setLineDash(dashed ? [look.on, look.gap + st.width] : []);
    ctx.beginPath();
    ctx.moveTo(st.points[0][0], st.points[0][1]);
    if (st.points.length === 1) ctx.lineTo(st.points[0][0] + 0.01, st.points[0][1]);
    for (let i = 1; i < st.points.length; i++) ctx.lineTo(st.points[i][0], st.points[i][1]);
    ctx.stroke();
  }
  if (look) {
    ctx.globalCompositeOperation = 'source-over';
    for (const st of page.strokes.filter(traced)) {
      ctx.fillStyle = css(st.color ?? ink);
      ctx.beginPath();
      ctx.arc(st.points[0][0], st.points[0][1], look.dot, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Seitenhintergrund: das Arbeitsblatt oder die Papierlinien.
function addPaper(doc, pdfPage, page, paper, layout) {
  if (page.image) {
    pdfPage.image(doc.addImage(page.image.jpeg), 0, 0, page.width, page.height);
    return;
  }
  const lines = paperLines(page, paper, layout);
  if (!lines.length) return;
  pdfPage.strokeColor(...PAPER_LINE).lineWidth(0.5);
  for (const l of lines) pdfPage.line(...l);
}

// Eine Seite ins PDF: Papier, dann die Striche. Farbe, Mischmodus und Strichelung wechseln nur, wo
// ein Strich sie ändert (R30: rot, Textmarker; R47: Nachspuren). Auch für Karten auf dem
// Druckbogen (cards.js).
function drawPdfPage(doc, p, page, { paper = 'blank', ink = INKS.schwarz.rgb, layout, trace = false }) {
  addPaper(doc, p, page, paper, layout);
  p.round();
  const look = trace ? traceLook(layout) : null;
  let width = null;
  let color = null;
  let mark = false;
  let dash = '';
  const same = (a, b) => b !== null && a.every((v, i) => v === b[i]);
  for (const st of drawOrder(page.strokes)) {
    const dashed = look && traced(st);
    const c = dashed ? lighter(st.color ?? ink) : st.color ?? ink;
    if (!same(c, color)) { p.strokeColor(...c); color = c; }
    if ((st.kind === 'mark') !== mark) { mark = !mark; p.blend(mark ? 'multiply' : 'normal'); }
    if (st.width !== width) { p.lineWidth(st.width); width = st.width; }
    const want = dashed ? `${look.on} ${look.gap + st.width}` : '';
    if (want !== dash) { p.dash(...(dashed ? [look.on, look.gap + st.width] : [0])); dash = want; }
    p.polyline(simplify(st.points, PDF_TOLERANCE));
  }
  if (look) {
    if (dash) p.dash(0);
    if (mark) p.blend('normal');
    let fill = null;
    for (const st of page.strokes.filter(traced)) {
      const c = st.color ?? ink;
      if (!same(c, fill)) { p.fillColor(...c); fill = c; }
      p.circle(st.points[0][0], st.points[0][1], look.dot);
    }
  }
  // Der Text jeder Zeile unsichtbar über der Schrift (R41): Suche, Kopieren und Vorlesen
  for (const t of page.texts ?? []) p.hiddenText(t.x, t.y, t.xHeight, t.text, t.width);
}

// Eine Seite an das PDF `doc` hängen. Einzeln, damit agent/ zwischen den Seiten anderes
// erledigen kann (Abbruch, ping im MCP-Server).
function addPdfPage(doc, page, options = {}) {
  drawPdfPage(doc, doc.addPage(page.width, page.height), page, options);
}

// options.title: Titel des Dokuments (R41), den PDF-Programme in Listen und im Fenster zeigen.
function pagesToPdf(pages, options = {}) {
  const doc = new PdfDoc();
  for (const page of pages) addPdfPage(doc, page, options);
  return doc.toBytes({ title: options.title, date: options.date });
}

// ---------- SVG und PNG (R39) ----------

const PT_MM = 25.4 / 72;
// Punkte in Millimeter, auf 0,01 mm (10 µm, weit unter jeder Strichbreite)
const mm = (v) => {
  const r = Math.round(v * PT_MM * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
const hex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
const xml = (str) => String(str).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Ein Strich als Pfad: wie im PDF vereinfacht, ein einzelner Punkt als winziger Strich
function svgPath(points) {
  const pts = simplify(points, PDF_TOLERANCE);
  if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${mm(x)} ${mm(y)}`).join('');
}

// Eine Seite als SVG in Millimetern, für Stiftplotter, Schneideplotter mit Stift und Canva. Das
// Papier (Linien oder das Arbeitsblatt) ist eine eigene Gruppe (id "paper"), die man in Inkscape,
// Illustrator oder dem Programm des Plotters ausblendet; die Schrift ist eine zweite Gruppe
// ("handwriting") mit einem <path> je Strich, in der Reihenfolge des PDFs (Textmarker zuerst).
// labels: ein <title> je Gruppe in der Sprache der Seite. Ohne Hintergrund: Ein weißes Rechteck
// würde der Plotter mitzeichnen. Keine Ebenen von Inkscape: Deren Namensraum ist eine fremde
// Adresse, die die Prüfung (Q04) nicht zulässt; eine Gruppe blendet man überall ebenso aus.
function pageToSvg(page, { paper = 'blank', ink = INKS.schwarz.rgb, layout, trace = false, title = '', labels = { paper: 'Papier', ink: 'Schrift' } } = {}) {
  const w = mm(page.width);
  const h = mm(page.height);
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">`,
  ];
  if (title) out.push(`<title>${xml(title)}</title>`);
  const lines = page.image ? [] : paperLines(page, paper, layout);
  if (page.image || lines.length) {
    out.push(`<g id="paper" fill="none" stroke="${hex(PAPER_LINE)}" stroke-width="${mm(0.5)}">`, `<title>${xml(labels.paper)}</title>`);
    if (page.image) out.push(`<image width="${w}" height="${h}" preserveAspectRatio="none" href="data:image/jpeg;base64,${toBase64(page.image.jpeg)}"/>`);
    for (const [x1, y1, x2, y2] of lines) out.push(`<path d="M${mm(x1)} ${mm(y1)}L${mm(x2)} ${mm(y2)}"/>`);
    out.push('</g>');
  }
  const look = trace ? traceLook(layout) : null;
  const strokes = drawOrder(page.strokes);
  const pen = strokes.find((st) => st.kind !== 'mark')?.width ?? strokes[0]?.width ?? 1;
  out.push(`<g id="handwriting" fill="none" stroke="${hex(look ? lighter(ink) : ink)}" stroke-width="${mm(pen)}" stroke-linecap="round" stroke-linejoin="round">`, `<title>${xml(labels.ink)}</title>`);
  for (const st of strokes) {
    const dashed = look && traced(st);
    const attrs = [`d="${svgPath(st.points)}"`];
    if (st.color) attrs.push(`stroke="${hex(dashed ? lighter(st.color) : st.color)}"`);
    if (st.width !== pen) attrs.push(`stroke-width="${mm(st.width)}"`);
    if (dashed) attrs.push(`stroke-dasharray="${mm(look.on)} ${mm(look.gap + st.width)}"`);
    if (st.kind === 'mark') attrs.push('style="mix-blend-mode:multiply"');
    out.push(`<path ${attrs.join(' ')}/>`);
  }
  if (look) {
    for (const st of page.strokes.filter(traced)) {
      out.push(`<circle cx="${mm(st.points[0][0])}" cy="${mm(st.points[0][1])}" r="${mm(look.dot)}" fill="${hex(st.color ?? ink)}" stroke="none"/>`);
    }
  }
  out.push('</g>', '</svg>', '');
  return out.join('\n');
}

// Je Seite ein SVG (Text).
function pagesToSvg(pages, options = {}) {
  return pages.map((page) => pageToSvg(page, options));
}

// Auflösung ins PNG schreiben (pHYs, Pixel je Meter), damit Druck- und Grafikprogramme die Seite
// in ihrer echten Größe öffnen: Canvas schreibt keine. Ein vorhandenes pHYs wird ersetzt.
function pngWithDpi(png, dpi) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => png[i] === b)) throw new Error('kein PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks = [];
  for (let at = 8; at + 12 <= png.length;) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    chunks.push({ type, bytes: png.subarray(at, at + 12 + len) });
    at += 12 + len;
  }
  const ppm = Math.round(dpi / 0.0254);
  const phys = new Uint8Array(21);
  const pv = new DataView(phys.buffer);
  pv.setUint32(0, 9);
  phys.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  pv.setUint32(8, ppm);
  pv.setUint32(12, ppm);
  phys[16] = 1; // Einheit: Meter
  pv.setUint32(17, crc32(phys.subarray(4, 17)));
  const parts = [png.subarray(0, 8)];
  for (const c of chunks) {
    if (c.type === 'pHYs') continue;
    parts.push(c.bytes);
    if (c.type === 'IHDR') parts.push(phys);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// Pixel je Punkt für ein PNG mit dpi Punkten je Zoll, höchstens maxPixels groß: Safari auf iPad und
// iPhone malt keine Leinwand über 16,7 Millionen Pixel (4096 × 4096). A4 hat bei 300 dpi 8,7
// Millionen, A3 bekommt 287 dpi, auf jedem Gerät, damit die Datei nicht vom Gerät abhängt.
// Liefert {pxPerPt, dpi, width, height}.
function pngSize(page, dpi = 300, maxPixels = 16000000) {
  const area = (page.width / 72) * (page.height / 72); // Quadratzoll
  const fit = Math.min(dpi, Math.floor(Math.sqrt(maxPixels / area)));
  const pxPerPt = fit / 72;
  return { pxPerPt, dpi: fit, width: Math.round(page.width * pxPerPt), height: Math.round(page.height * pxPerPt) };
}

// Ein .goodnotes-Dokument für eine Seite, in der Größe der Seite (A3, A4, A5, GoodNotes-Standard
// oder die des Arbeitsblatts). thumbnail(page) darf ein JPEG liefern. Einzeln, damit die App lange
// Blätter Seite für Seite in eigenen Aufgaben bauen und fertige Seiten behalten kann (R38).
function pageToGoodNotes(page, { paper = 'blank', ink = INKS.schwarz.rgb, layout, thumbnail }) {
  return writeGoodNotes({ ...goodNotesInput(page, { paper, ink, layout }), thumbnail: thumbnail?.(page) });
}

// Striche, Größe, Hintergrund und Farbe einer Seite, wie der GoodNotes-Writer sie nimmt. Je Strich
// die eigene Farbe (rot, Textmarker) über das Farbfeld, das jeder Strich ohnehin trägt; der
// Textmarker ist ein breiter Kugelschreiber-Strich unter der Schrift.
function goodNotesInput(page, { paper = 'blank', ink = INKS.schwarz.rgb, layout }) {
  const bg = new PdfDoc();
  addPaper(bg, bg.addPage(page.width, page.height), page, paper, layout);
  return {
    strokes: drawOrder(page.strokes).map((st) => (st.color ? { ...st, color: [...st.color, 1] } : st)),
    format: { width: page.width, height: page.height },
    background: bg.toBytes(),
    color: [...ink, 1],
  };
}

// Ein .goodnotes-Dokument pro Seite.
function pagesToGoodNotes(pages, options = {}) {
  return pages.map((page) => pageToGoodNotes(page, options));
}

// Ein Heft mit allen Seiten (Beta, R34): Seite i vorbereiten, dann alle zusammensetzen. Getrennt,
// damit die App lange Texte Seite für Seite in eigenen Aufgaben baut.
function pageToGoodNotesBook(page, index, options = {}) {
  return goodNotesBookPage(goodNotesInput(page, options), index);
}
function pagesToGoodNotesBook(pages, options = {}) {
  return writeGoodNotesBook(pages.map((page, i) => pageToGoodNotesBook(page, i, options)), { thumbnail: options.thumbnail?.(pages[0]) });
}

export { INKS, PAPERS, RULINGS, GRID_STEP, PAPER_LINE, isCustomInk, inkRgb, inkHex, paperLines, drawOrder, drawPage, drawPdfPage, addPdfPage, pagesToPdf, pageToSvg, pagesToSvg, pngWithDpi, pngSize, pageToGoodNotes, pagesToGoodNotes, pageToGoodNotesBook, pagesToGoodNotesBook, writeGoodNotesBook };
