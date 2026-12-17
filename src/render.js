// Ausgabe der gesetzten Seiten: Vorschau auf Canvas, PDF und .goodnotes.
// Eine Seite ist {width, height, strokes}; Seiten eines Arbeitsblatts tragen dazu image:
// {jpeg} (das Blatt als Bild, worksheet.js), das unter der Handschrift liegt.

import { PdfDoc, MM } from './pdf.js?v=7c6399df';
import { writeGoodNotes } from './goodnotes/writer.js?v=fcb09758';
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

const PAPERS = { lined: 'Liniert breit', narrow: 'Liniert schmal', grid: 'Kariert', blank: 'Leer' };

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
function paperLines(page, paper, layout) {
  const lines = [];
  if (RULINGS[paper]) {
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

const css = ([r, g, b]) => `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;

// Striche in der Reihenfolge, in der sie gezeichnet werden: Textmarker (kind 'mark', layout.js)
// zuerst, damit die Schrift darüber liegt; sonst wie gesetzt.
const drawOrder = (strokes) => (strokes.some((st) => st.kind === 'mark')
  ? [...strokes.filter((st) => st.kind === 'mark'), ...strokes.filter((st) => st.kind !== 'mark')]
  : strokes);

// Zeichnet eine Seite; pxPerPt = Pixel pro PDF-Punkt. background: Bild des Arbeitsblatts
// (alles, was drawImage nimmt), füllt die ganze Seite. blanks: Farbe (CSS), in der Lücken für
// fehlende Zeichen als blasse Kästchen erscheinen; nur in der Vorschau, nicht im Vorschaubild.
function drawPage(ctx, page, pxPerPt, { paper = 'blank', ink = INKS.schwarz.rgb, layout, background = null, blanks = null }) {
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
  for (const st of drawOrder(page.strokes)) {
    ctx.strokeStyle = css(st.color ?? ink);
    ctx.globalCompositeOperation = st.kind === 'mark' ? 'multiply' : 'source-over';
    ctx.lineWidth = st.width;
    ctx.beginPath();
    ctx.moveTo(st.points[0][0], st.points[0][1]);
    if (st.points.length === 1) ctx.lineTo(st.points[0][0] + 0.01, st.points[0][1]);
    for (let i = 1; i < st.points.length; i++) ctx.lineTo(st.points[i][0], st.points[i][1]);
    ctx.stroke();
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

// Eine Seite an das PDF `doc` hängen. Einzeln, damit agent/ zwischen den Seiten anderes
// erledigen kann (Abbruch, ping im MCP-Server). Farbe und Mischmodus wechseln nur, wo ein
// Strich sie ändert (R30: rot, Textmarker).
function addPdfPage(doc, page, { paper = 'blank', ink = INKS.schwarz.rgb, layout }) {
  const p = doc.addPage(page.width, page.height);
  addPaper(doc, p, page, paper, layout);
  p.round();
  let width = null;
  let color = null;
  let mark = false;
  for (const st of drawOrder(page.strokes)) {
    const c = st.color ?? ink;
    if (color === null || c.some((v, i) => v !== color[i])) { p.strokeColor(...c); color = c; }
    if ((st.kind === 'mark') !== mark) { mark = !mark; p.blend(mark ? 'multiply' : 'normal'); }
    if (st.width !== width) { p.lineWidth(st.width); width = st.width; }
    p.polyline(simplify(st.points, PDF_TOLERANCE));
  }
}

function pagesToPdf(pages, options) {
  const doc = new PdfDoc();
  for (const page of pages) addPdfPage(doc, page, options);
  return doc.toBytes();
}

// Ein .goodnotes-Dokument für eine Seite, in der Größe der Seite (A3, A4, A5, GoodNotes-Standard
// oder die des Arbeitsblatts). thumbnail(page) darf ein JPEG liefern. Einzeln, damit die App lange
// Blätter Seite für Seite in eigenen Aufgaben bauen und fertige Seiten behalten kann (R38).
function pageToGoodNotes(page, { paper = 'blank', ink = INKS.schwarz.rgb, layout, thumbnail }) {
  const bg = new PdfDoc();
  addPaper(bg, bg.addPage(page.width, page.height), page, paper, layout);
  // Je Strich die eigene Farbe (rot, Textmarker) über das Farbfeld, das jeder Strich ohnehin
  // trägt; der Textmarker ist ein breiter Kugelschreiber-Strich unter der Schrift.
  return writeGoodNotes({
    strokes: drawOrder(page.strokes).map((st) => (st.color ? { ...st, color: [...st.color, 1] } : st)),
    format: { width: page.width, height: page.height },
    background: bg.toBytes(),
    thumbnail: thumbnail?.(page),
    color: [...ink, 1],
  });
}

// Ein .goodnotes-Dokument pro Seite.
function pagesToGoodNotes(pages, options = {}) {
  return pages.map((page) => pageToGoodNotes(page, options));
}

export { INKS, PAPERS, RULINGS, GRID_STEP, PAPER_LINE, isCustomInk, inkRgb, inkHex, paperLines, drawOrder, drawPage, addPdfPage, pagesToPdf, pageToGoodNotes, pagesToGoodNotes };
