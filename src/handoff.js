// Mitnehmen-Link: Profil (mit Namen, falls die Handschrift einen hat), Text, Einstellungen und neu
// gewürfelte Wörter reisen komprimiert im Teil
// nach "#" zu einem anderen Gerät. Den Teil schickt der Browser nie an den
// Server. Zwei Formate:
//   v1 "#gn1=" (deflate) oder "#gn0=" (ohne): JSON mit Strichen als Text, Koordinaten in
//      Zehntausendsteln. Das Handschrift-Artifact auf claude.ai erzeugt solche Links, ältere
//      Fassungen der App auch: Sie bleiben lesbar. Eigene Zeichen stehen im Feld "u", das
//      ältere Leser übergehen.
//   v2 "#gn2=": binär (Zahlen als Varints, Koordinaten in Tausendsteln), dann deflate. Etwa
//      halb so lang. Ohne CompressionStream (iPadOS 15) stehen die Bytes in Blöcken ohne
//      Kompression; gelesen wird beides gleich.

import { CELL_CHARS, isCustomChar } from './charset.js?v=21abbf36';
import { utf8, fromUtf8, fromBase64 } from './goodnotes/bytes.js?v=62e2da98';
import { tr } from './i18n.js?v=e06db081';
import { cleanStrokes, cleanName } from './profile.js?v=5f5b2b95';
import { capText, MAX_LINK_TEXT } from './textlink.js?v=70851404';
import { inflateRaw } from './inflate.js?v=4b96f3e0';

const Q = 10000; // v1: Koordinaten in Zehntausendsteln, so genau wie gespeichert
// v2: Tausendstel einer Kästchenhöhe, bei 3,2 mm x-Höhe etwa 0,01 mm. Gleich lange Zahlen
// brauchen so etwa 40 % weniger Bytes.
const Q2 = 1000;
// Längere Links kommen in manchen Messengern und Mail-Programmen nicht ganz an. Darüber
// schickt „Mitnehmen“ die Profildatei (app.js).
const MAX_LINK = 30000;
// Ein Link mit allen Zusatz-Durchgängen entpackt zu wenigen hundert KB. Mehr ist kaputt oder
// eine „Deflate-Bombe“ (wenige KB, die zu Hunderten MB aufgehen).
const MAX_UNPACKED = 8 * 1024 * 1024;

// "dx,dy dx,dy|…" — ganze Zahlen, je Punkt der Abstand zum vorigen.
function packStrokes(strokes) {
  return strokes.map((st) => {
    let px = 0;
    let py = 0;
    return st.map(([x, y]) => {
      const X = Math.round(x * Q);
      const Y = Math.round(y * Q);
      const r = `${X - px},${Y - py}`;
      px = X;
      py = Y;
      return r;
    }).join(' ');
  }).join('|');
}

function unpackStrokes(text) {
  if (typeof text !== 'string') return [];
  return text.split('|').map((st) => {
    let x = 0;
    let y = 0;
    return st.split(' ').map((p) => {
      const [dx, dy] = p.split(',').map(Number);
      x += dx;
      y += dy;
      return [x / Q, y / Q];
    }).filter((p) => p.every(Number.isFinite));
  }).filter((st) => st.length);
}

// "index:Striche;index:…"
function packCells(cells) {
  return Object.entries(cells).map(([k, strokes]) => `${k}:${packStrokes(strokes)}`).join(';');
}

function unpackCells(text) {
  const cells = {};
  if (typeof text !== 'string' || !text) return cells;
  for (const part of text.split(';')) {
    const i = part.indexOf(':');
    const k = Number(part.slice(0, i));
    if (!Number.isInteger(k) || k < 0 || k >= CELL_CHARS.length) continue;
    const strokes = cleanStrokes(unpackStrokes(part.slice(i + 1)));
    if (strokes.length) cells[k] = strokes;
  }
  return cells;
}

// Eigene Zeichen als Objekt { Zeichen: Striche }: so stört kein ":" oder ";" im Zeichen.
function packCustom(custom = {}) {
  return Object.fromEntries(Object.entries(custom).map(([c, strokes]) => [c, packStrokes(strokes)]));
}

function unpackCustom(data) {
  const custom = {};
  if (!data || typeof data !== 'object') return custom;
  for (const [c, text] of Object.entries(data)) {
    const strokes = isCustomChar(c) ? cleanStrokes(unpackStrokes(text)) : [];
    if (strokes.length) custom[c] = strokes;
  }
  return custom;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

// Entpackt höchstens MAX_UNPACKED Bytes und bricht dann ab, statt alles in den Speicher zu holen.
// Ohne DecompressionStream (Safari vor 16.4, iPadOS 15) entpackt inflate.js.
async function inflate(bytes) {
  if (typeof DecompressionStream !== 'function') return inflateRaw(bytes, MAX_UNPACKED);
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNPACKED) { reader.cancel().catch(() => {}); throw new Error('zu groß'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---------- v2: binär ----------

class ByteWriter {
  constructor() {
    this.buf = new Uint8Array(4096);
    this.length = 0;
  }

  room(n) {
    if (this.length + n <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.length + n));
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }

  // Varint: 7 Bit je Byte, das oberste Bit sagt „es geht weiter“.
  uint(n) {
    this.room(8);
    while (n > 127) {
      this.buf[this.length++] = (n % 128) | 128;
      n = Math.floor(n / 128);
    }
    this.buf[this.length++] = n;
  }

  // Vorzeichen im untersten Bit (zigzag): kleine negative Zahlen bleiben kurz.
  int(n) { this.uint(n < 0 ? -2 * n - 1 : 2 * n); }

  bytes(b) {
    this.uint(b.length);
    this.room(b.length);
    this.buf.set(b, this.length);
    this.length += b.length;
  }

  done() { return this.buf.subarray(0, this.length); }
}

const broken = () => new Error('beschädigt');

class ByteReader {
  constructor(bytes) {
    this.b = bytes;
    this.at = 0;
  }

  uint() {
    let n = 0;
    let f = 1;
    for (let i = 0; i < 7; i++) {
      if (this.at >= this.b.length) throw broken();
      const byte = this.b[this.at++];
      n += (byte & 127) * f;
      if (byte < 128) return n;
      f *= 128;
    }
    throw broken();
  }

  int() {
    const n = this.uint();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }

  // Anzahl von Dingen, die je mindestens `size` Bytes brauchen: Mehr, als noch Bytes da sind,
  // ist kaputt. So legt keine erfundene Riesenzahl den Speicher voll.
  count(size = 1) {
    const n = this.uint();
    if (n * size > this.b.length - this.at) throw broken();
    return n;
  }

  bytes() {
    const n = this.count();
    this.at += n;
    return this.b.subarray(this.at - n, this.at);
  }
}

// Striche eines Kästchens: Anzahl, je Strich Anzahl der Punkte, je Punkt der Abstand zum
// vorigen (über die Striche hinweg, Beginn bei 0,0).
function writeStrokes(w, strokes) {
  w.uint(strokes.length);
  let px = 0;
  let py = 0;
  for (const st of strokes) {
    w.uint(st.length);
    for (const [x, y] of st) {
      const X = Math.round(x * Q2);
      const Y = Math.round(y * Q2);
      w.int(X - px);
      w.int(Y - py);
      px = X;
      py = Y;
    }
  }
}

function readStrokes(r) {
  const strokes = [];
  let x = 0;
  let y = 0;
  for (let s = r.count(); s > 0; s--) {
    const st = [];
    for (let p = r.count(2); p > 0; p--) {
      x += r.int();
      y += r.int();
      st.push([x / Q2, y / Q2]);
    }
    strokes.push(st);
  }
  return cleanStrokes(strokes);
}

// Neu gewürfelte Wörter (R32): {Wort-Schlüssel: wie oft}, wie layoutText sie als rolls nimmt.
// Was von außen kommt (Link, Speicher), nur mit ganzen Zahlen von 1 bis MAX_ROLL und höchstens
// MAX_ROLLS Wörtern; Schlüssel sind Text.
const MAX_ROLLS = 500;
const MAX_ROLL = 9999;
const MAX_ROLL_KEY = 200; // Zeichen je Wort (samt Nummer); längere Wörter würfelt nur „Neu mischen“
function cleanRolls(rolls) {
  const out = {};
  if (!rolls || typeof rolls !== 'object' || Array.isArray(rolls)) return out;
  for (const [key, n] of Object.entries(rolls)) {
    if (Object.keys(out).length >= MAX_ROLLS) break;
    if (key.length <= MAX_ROLL_KEY && key !== '__proto__' && Number.isInteger(n) && n > 0 && n <= MAX_ROLL) out[key] = n;
  }
  return out;
}

// Aufbau: Text, Einstellungen und neu gewürfelte Wörter als JSON, dann die Kästchen (aufsteigend,
// je Kästchen der Abstand zur vorigen Nummer), dann die eigenen Zeichen. Ältere Leser übergehen
// die Felder r und n (Name der Handschrift, R49).
function packV2({ cells, custom, text, settings, rolls, name }) {
  const w = new ByteWriter();
  const r = cleanRolls(rolls);
  const n = cleanName(name);
  w.bytes(utf8(JSON.stringify({ t: text, s: settings, ...(Object.keys(r).length ? { r } : {}), ...(n ? { n } : {}) })));
  const keys = Object.keys(cells).map(Number).filter((k) => cells[k]?.length).sort((a, b) => a - b);
  w.uint(keys.length);
  let prev = -1;
  for (const k of keys) {
    w.uint(k - prev - 1);
    prev = k;
    writeStrokes(w, cells[k]);
  }
  const own = Object.entries(custom ?? {}).filter(([, strokes]) => strokes?.length);
  w.uint(own.length);
  for (const [c, strokes] of own) {
    w.bytes(utf8(c));
    writeStrokes(w, strokes);
  }
  return w.done();
}

function unpackV2(bytes) {
  const r = new ByteReader(bytes);
  const meta = JSON.parse(fromUtf8(r.bytes()));
  const cells = {};
  let k = -1;
  for (let n = r.count(); n > 0; n--) {
    k += r.uint() + 1;
    const strokes = readStrokes(r);
    if (k < CELL_CHARS.length && strokes.length) cells[k] = strokes;
  }
  const custom = {};
  for (let n = r.count(); n > 0; n--) {
    const c = fromUtf8(r.bytes());
    const strokes = readStrokes(r);
    if (isCustomChar(c) && strokes.length) custom[c] = strokes;
  }
  return { t: meta?.t, s: meta?.s, r: meta?.r, n: meta?.n, cells, custom };
}

// Deflate ohne Kompression (Blöcke „stored“, RFC 1951 3.2.4): für Browser ohne
// CompressionStream. Jeder Entpacker liest das wie gepackte Daten.
function storedDeflate(bytes) {
  const blocks = Math.max(1, Math.ceil(bytes.length / 65535));
  const out = new Uint8Array(bytes.length + blocks * 5);
  let at = 0;
  for (let i = 0; i < blocks; i++) {
    const part = bytes.subarray(i * 65535, (i + 1) * 65535);
    out[at++] = i === blocks - 1 ? 1 : 0;
    out[at++] = part.length & 255;
    out[at++] = part.length >> 8;
    out[at++] = ~part.length & 255;
    out[at++] = (~part.length >> 8) & 255;
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function deflate(bytes) {
  if (typeof CompressionStream === 'function') {
    try {
      return await pipe(bytes, new CompressionStream('deflate-raw'));
    } catch { /* Browser kennt deflate-raw nicht: dann ungepackt */ }
  }
  return storedDeflate(bytes);
}

/**
 * Link auf diese Seite mit allem, was ein anderes Gerät zum Setzen braucht (Format v2).
 * @param {string} [base]  Adresse der Seite; im Browser die aktuelle.
 */
async function handoffLink({ cells, custom, text, settings, rolls, name }, base = new URL('./', location.href).href) {
  // Mehr als MAX_LINK_TEXT Zeichen liest das andere Gerät nicht (capText). Ein Zeichen mehr
  // reist mit, damit es sagt, dass der Text gekürzt ist. Sonst machte ein langer Text allein den
  // Link zu lang für „Mitnehmen“ (MAX_LINK).
  const t = typeof text === 'string' && text.length > MAX_LINK_TEXT ? text.slice(0, MAX_LINK_TEXT + 1) : text;
  return `${base}#gn2=${toBase64Url(await deflate(packV2({ cells, custom, text: t, settings, rolls, name })))}`;
}

// Liest "#gn2=…", "#gn1=…" (komprimiert) oder "#gn0=…". null, wenn der Teil fehlt.
async function readHandoff(hash) {
  const m = /^#gn(\d+)=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!m) return null;
  if (!['0', '1', '2'].includes(m[1])) throw new Error(tr('Dieser Link ist von einer anderen Version.'));
  let data;
  try {
    let bytes = fromBase64Url(m[2]);
    if (m[1] !== '0') bytes = await inflate(bytes);
    if (bytes.length > MAX_UNPACKED) throw new Error('zu groß');
    data = m[1] === '2' ? unpackV2(bytes) : JSON.parse(fromUtf8(bytes));
  } catch {
    throw new Error(tr('Der Link ist beschädigt. Am besten neu erzeugen und ganz kopieren.'));
  }
  if (m[1] !== '2' && data?.v !== 1) throw new Error(tr('Dieser Link ist von einer anderen Version.'));
  return {
    cells: m[1] === '2' ? data.cells : unpackCells(data.c),
    custom: m[1] === '2' ? data.custom : unpackCustom(data.u),
    ...capText(typeof data.t === 'string' ? data.t : ''),
    settings: data.s && typeof data.s === 'object' ? data.s : {},
    rolls: cleanRolls(data.r),
    name: cleanName(data.n),
  };
}

// v2 rundet auf Tausendstel. Kommt dieselbe Handschrift zurück (Link hin und zurück, ein Link
// zweimal geöffnet, Google Drive nach einem Link), sähe jedes Kästchen sonst anders aus als hier,
// und die App fragte, welche bleiben soll, oder hielte die bisherige als vorige auf.
const rounded = (strokes) => strokes.map((st) => st.map(([x, y]) => `${Math.round(x * Q2)},${Math.round(y * Q2)}`).join(' ')).join('|');

/** Dieselben Striche, auf Tausendstel gerundet (also mit bloßem Auge gleich)? */
const sameRounded = (a, b) => a.length === b.length && rounded(a) === rounded(b);

/** `incoming` mit den Strichen aus `local`, wo beide auf Tausendstel gerundet gleich sind. */
function keepFiner(incoming, local) {
  const part = (a = {}, b = {}) => Object.fromEntries(Object.entries(a).map(([k, strokes]) => [k, b[k] && sameRounded(b[k], strokes) ? b[k] : strokes]));
  return { ...incoming, cells: part(incoming.cells, local.cells), custom: part(incoming.custom, local.custom) };
}

export { MAX_LINK, packCells, unpackCells, handoffLink, readHandoff, sameRounded, keepFiner, cleanRolls, MAX_ROLL_KEY };
