// Karteikarten (R31): Text in Karten zerlegen, jede Karte als Paar aus Vorder- und Rückseite
// setzen und auf Wunsch je vier A6-Karten auf einen A4-Druckbogen mit Schnittmarken legen.
//
// Eingabe: je Zeile eine Karte, „Vorderseite = Rückseite“. Ein Export aus Anki oder Quizlet
// (Felder mit Tab getrennt) geht auch: Anki schreibt Kopfzeilen wie „#separator:tab“, setzt
// Felder mit Zeilenumbruch in Anführungszeichen und Formatierung als HTML.

import { FORMATS, layoutBox } from './layout.js?v=8ba59e4a';
import { PdfDoc, MM } from './pdf.js?v=15f902c0';
import { drawPdfPage } from './render.js?v=b13d2768';
import { hash } from './random.js?v=100ea841';

// Formate für Karten; den Druckbogen gibt es für A6 (vier passen genau auf A4 quer).
const CARD_FORMATS = ['a6-landscape', 'a7-landscape'];
const SHEET_FORMAT = 'a6-landscape';
const SHEET = { width: 841.89, height: 595.28 }; // A4 quer

// Stelle des ersten „=“, das trennt: nicht Teil von „==“ (Textmarker, markup.js) und nicht mit \
// davor; -1 ohne. Ohne Lookbehind: Safari vor 16.4 lädt sonst das ganze Modul nicht.
function splitAt(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] !== '=') continue;
    if (line[i + 1] === '=') { while (line[i + 1] === '=') i++; continue; }
    return i;
  }
  return -1;
}

// Kopfzeilen, die Anki (ab 2.1.55) über einen Export schreibt: „#separator:tab“, „#html:true“,
// „#notetype column:1“ … Nur diese Namen: Eigene Zeilen wie „#Lektion: 3“ bleiben Karten.
const HEADER = /^#(?:separator|html|tags|columns|notetype|deck|(?:guid|notetype|deck|tags) column):/i;
// Ein Feld mit HTML (Anki mit „HTML einschließen“, Quizlet selten)
const HTML = /<[a-z/][^>]*>|&[a-z#0-9]+;/i;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// Ein Feld aus Anki oder Quizlet. Mit HTML: Zeilenumbrüche aus <br> und <div>, sonst ohne
// Tags, Entitäten als Zeichen. Immer: Lücken {{c1::…}} mit ihrer Lösung, Tonspuren [sound:…]
// fallen weg; beides schreibt Anki auch ohne HTML.
function ankiField(field, html) {
  let s = field;
  if (html) {
    s = s.replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li)>\s*/gi, '\n')
      .replace(/<[^>]*>/g, '');
  }
  s = s.replace(/\{\{c\d+::(.*?)(?:::[^}]*)?\}\}/g, '$1').replace(/\[sound:[^\]]*\]/g, '');
  if (html) {
    s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all;
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
  }
  return s.replace(/[ \t]+\n/g, '\n').trim();
}

// Ende eines Felds in "…", das bei at beginnt: das schließende ", nach dem ein Tab, ein
// Zeilenende oder das Ende des Texts kommt ("" ist ein " im Feld). -1 ohne: Dann ist das " ein
// Zeichen wie jedes andere („"to be" or not“).
function closingQuote(text, at) {
  for (let i = text.indexOf('"', at + 1); i >= 0; i = text.indexOf('"', i + 1)) {
    if (text[i + 1] === '"') { i++; continue; }
    return i + 1 >= text.length || text[i + 1] === '\t' || text[i + 1] === '\n' ? i : -1;
  }
  return -1;
}

// Zeilen mit Tab-getrennten Feldern; ein Feld in "…" darf Tab, Zeilenumbruch und "" enthalten.
// raw: die Zeile(n), wie sie dastehen.
function tsvRows(text) {
  const rows = [];
  let i = 0;
  while (i < text.length) {
    const start = i;
    const fields = [];
    for (;;) {
      let field = '';
      const close = text[i] === '"' ? closingQuote(text, i) : -1;
      if (close >= 0) {
        field = text.slice(i + 1, close).replaceAll('""', '"');
        i = close + 1;
      } else {
        while (i < text.length && text[i] !== '\t' && text[i] !== '\n') field += text[i++];
      }
      fields.push(field);
      if (text[i] !== '\t') break;
      i++;
    }
    rows.push({ fields, raw: text.slice(start, i) });
    i++; // Zeilenende
  }
  return rows;
}

/**
 * Karten aus dem Text: je Zeile „Vorderseite = Rückseite“, oder Tab-getrennt wie aus Anki und
 * Quizlet. Beides darf gemischt sein: Eine Zeile mit Tab trennt am Tab, eine ohne am „=“. Mit
 * Kopfzeilen von Anki ist der ganze Text ein Export, dort trennt nur der Tab. Leere Zeilen zählen
 * nicht; eine Zeile ohne „=“ ist eine Karte mit leerer Rückseite.
 * @param {string} text
 * @returns {{front: string, back: string}[]}
 */
function parseCards(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  // Spalten, die Anki dazuschreibt (#guid column:1 …), gehören nicht auf die Karte
  const skip = new Set();
  const body = [];
  let anki = false;
  let html = false;
  for (const line of lines) {
    if (!HEADER.test(line)) { body.push(line); continue; }
    anki = true;
    const m = line.match(/^#(guid|notetype|deck|tags) column:\s*(\d+)\s*$/i);
    if (m) skip.add(Number(m[2]) - 1);
    if (/^#html:\s*true\s*$/i.test(line)) html = true;
  }
  const cards = [];
  const byEquals = (line) => {
    if (!line.trim()) return;
    const at = splitAt(line);
    cards.push(at < 0 ? { front: line.trim(), back: '' } : { front: line.slice(0, at).trim(), back: line.slice(at + 1).trim() });
  };
  if (!anki && !body.some((line) => line.includes('\t'))) {
    body.forEach(byEquals);
    return cards;
  }
  for (const { fields, raw } of tsvRows(body.join('\n'))) {
    if (!anki && fields.length < 2) { raw.split('\n').forEach(byEquals); continue; }
    const cells = fields.filter((f, i) => !skip.has(i)).map((f) => ankiField(f, html || HTML.test(f)));
    if (!cells.some(Boolean)) continue;
    cards.push({ front: cells[0] ?? '', back: cells[1] ?? '' });
  }
  return cards;
}

// Wo auf einer Karte geschrieben wird: innerhalb der Ränder des Formats. Auf Papier mit Linien
// liegen die Grundlinien wie auf einer Seite (layoutText: erste eine Zeilenhöhe unter dem oberen
// Rand), damit render.js die Linien des Papiers an dieselbe Stelle zeichnet.
function cardBox(format, lineHeight, ruled) {
  const m = format.margins;
  const box = { x: m.left * MM, y: m.top * MM, w: format.width - (m.left + m.right) * MM, h: format.height - (m.top + m.bottom) * MM };
  if (ruled) {
    box.rules = [];
    for (let y = box.y + lineHeight; y <= box.y + box.h + 1e-6; y += lineHeight) box.rules.push({ y, x0: box.x, x1: box.x + box.w });
  }
  return box;
}

/**
 * Jede Karte als zwei Seiten (vorn, hinten), Text mittig und so groß, wie er passt (layoutBox).
 * @param {{front: string, back: string}[]} cards
 * @param {Map} table  Glyphen-Tabelle
 * @param {object} options  wie layoutText (format: eines aus CARD_FORMATS); ruled: Papier mit
 *   Linien, auf denen der Text steht
 * @param {object} [cache]  leeres Objekt, das zwischen zwei Aufrufen bleibt: Karten, deren Text
 *   gleich ist, werden dann nicht neu gesetzt
 * @returns {{pages: object[], missing: string[], approx: string[], overflow: {card: number, side: string}[],
 *   top: number, lineHeight: number, linesPerPage: number, xHeight: number}}
 */
function cardPages(cards, table, options, cache = null) {
  const { ruled = false, ...o } = options;
  const format = o.format ?? FORMATS[SHEET_FORMAT];
  const lineHeight = o.lineSpacingMm * MM;
  const box = cardBox(format, lineHeight, ruled);
  const key = JSON.stringify([options, format]);
  const memo = cache ? (cache.table === table && cache.key === key ? cache.memo : new Map()) : null;
  if (cache) Object.assign(cache, { table, key, memo });
  const pages = [];
  const missing = new Set();
  const approx = new Set();
  const overflow = [];
  cards.forEach((card, i) => {
    for (const side of ['front', 'back']) {
      const text = card[side];
      // Der Zufall hängt am Text, nicht an der Nummer: Eine Karte davor ändert diese nicht
      let res = memo?.get(`${side}\u0000${text}`);
      if (!res) {
        res = layoutBox(text, table, box, { ...o, align: 'center', middle: true, seed: hash(o.seed, side, text) });
        memo?.set(`${side}\u0000${text}`, res);
      }
      res.missing.forEach((c) => missing.add(c));
      res.approx.forEach((c) => approx.add(c));
      if (res.overflow) overflow.push({ card: i + 1, side });
      pages.push({ width: format.width, height: format.height, strokes: res.strokes, blanks: res.blanks, texts: res.texts, card: i + 1, side });
    }
  });
  // Wie layoutText: Linien des Papiers (render.js), auch die vier der Schullineatur
  return { pages, missing: [...missing], approx: [...approx], overflow, top: box.y, lineHeight, linesPerPage: box.rules?.length ?? 0, xHeight: o.xHeightMm * MM };
}

// Schnittmarken: kurze Striche an den Schnittlinien, außen am Rand und in der Mitte ein Kreuz.
// Mit 4 bis 10 mm Abstand vom Rand, damit sie auch Drucker mit breitem Rand noch drucken.
function cutMarks(p, x, y, w, h) {
  const cx = x + w;
  const cy = y + h;
  p.strokeColor(0.45, 0.45, 0.48).lineWidth(0.4);
  p.line(cx, 4 * MM, cx, 10 * MM);
  p.line(cx, SHEET.height - 10 * MM, cx, SHEET.height - 4 * MM);
  p.line(4 * MM, cy, 10 * MM, cy);
  p.line(SHEET.width - 10 * MM, cy, SHEET.width - 4 * MM, cy);
  p.line(cx - 3 * MM, cy, cx + 3 * MM, cy);
  p.line(cx, cy - 3 * MM, cx, cy + 3 * MM);
}

/**
 * Druckbogen: je vier A6-Karten auf einer A4-Seite (quer), erst die Vorderseiten, dann auf der
 * nächsten Seite die Rückseiten. Diese stehen spiegelverkehrt angeordnet (links und rechts
 * getauscht): Beidseitig gedruckt und an der kurzen Kante gewendet, liegt jede Rückseite hinter
 * ihrer Vorderseite.
 * @param {object[]} pages  aus cardPages, A6 quer: vorn, hinten, vorn, hinten …
 * @param {object} options  wie pagesToPdf (paper, ink, layout, title)
 * @returns {Uint8Array}
 */
function cardSheetPdf(pages, options = {}) {
  const doc = new PdfDoc();
  const w = FORMATS[SHEET_FORMAT].width;
  const h = FORMATS[SHEET_FORMAT].height;
  const x = (SHEET.width - 2 * w) / 2;
  const y = (SHEET.height - 2 * h) / 2;
  for (let start = 0; start < pages.length; start += 8) {
    for (const side of [0, 1]) {
      const p = doc.addPage(SHEET.width, SHEET.height);
      for (let k = 0; k < 4; k++) {
        const page = pages[start + 2 * k + side];
        if (!page) continue;
        const col = side ? 1 - (k % 2) : k % 2;
        p.shifted(x + col * w, y + Math.floor(k / 2) * h, (q) => drawPdfPage(doc, q, page, options));
      }
      cutMarks(p, x, y, w, h);
    }
  }
  return doc.toBytes({ title: options.title, date: options.date });
}

export { CARD_FORMATS, SHEET_FORMAT, SHEET, parseCards, cardPages, cardSheetPdf };
