// Entpacker für rohes DEFLATE (RFC 1951). Nur als Ersatz, wo der Browser keinen
// DecompressionStream kennt: Safari vor 16.4, also iPads, die bei iPadOS 15 stehen bleiben
// (iPad Air 2, iPad mini 4). Aufbau wie puff.c aus zlib: klein, nicht schnell; für Links
// von einigen KB reicht das.

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const broken = () => new Error('Daten beschädigt');

// Huffman-Tabelle aus Codelängen: Anzahl je Länge und die Symbole in Code-Reihenfolge.
function huffman(lengths) {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let l = 1; l < 16; l++) offsets[l] = offsets[l - 1] + counts[l - 1];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((l, symbol) => { if (l) symbols[offsets[l]++] = symbol; });
  return { counts, symbols };
}

let fixed = null;
function fixedTables() {
  if (fixed) return fixed;
  const lit = new Array(288);
  for (let s = 0; s < 288; s++) lit[s] = s < 144 ? 8 : s < 256 ? 9 : s < 280 ? 7 : 8;
  fixed = { lit: huffman(lit), dist: huffman(new Array(30).fill(5)) };
  return fixed;
}

/**
 * @param {Uint8Array} data  rohes DEFLATE ohne zlib- oder gzip-Kopf
 * @param {number} max       höchstens so viele Bytes entpacken, sonst Fehler (gegen Entpack-Bomben)
 * @returns {Uint8Array}
 */
function inflateRaw(data, max = Infinity) {
  let pos = 0;
  let buf = 0;
  let cnt = 0;
  const bits = (n) => {
    let v = buf;
    while (cnt < n) {
      if (pos >= data.length) throw broken();
      v |= data[pos++] << cnt;
      cnt += 8;
    }
    buf = v >>> n;
    cnt -= n;
    return v & ((1 << n) - 1);
  };
  const decode = (h) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw broken();
  };

  let out = new Uint8Array(Math.min(max, Math.max(1024, data.length * 4)));
  let at = 0;
  const room = (n) => {
    if (at + n > max) throw new Error('zu groß');
    if (at + n <= out.length) return;
    const next = new Uint8Array(Math.min(max, Math.max(at + n, out.length * 2)));
    next.set(out.subarray(0, at));
    out = next;
  };

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      buf = 0; // Rest des Bytes verwerfen
      cnt = 0;
      if (pos + 4 > data.length) throw broken();
      const len = data[pos] | (data[pos + 1] << 8);
      const nlen = data[pos + 2] | (data[pos + 3] << 8);
      if (len !== (~nlen & 0xffff) || pos + 4 + len > data.length) throw broken();
      pos += 4;
      room(len);
      out.set(data.subarray(pos, pos + len), at);
      at += len;
      pos += len;
      continue;
    }
    let lit;
    let dist;
    if (type === 1) {
      ({ lit, dist } = fixedTables());
    } else if (type === 2) {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      if (nlen > 286 || ndist > 30) throw broken();
      const cl = new Array(19).fill(0);
      for (let i = 0; i < ncode; i++) cl[ORDER[i]] = bits(3);
      const clTable = huffman(cl);
      const lengths = [];
      while (lengths.length < nlen + ndist) {
        const sym = decode(clTable);
        if (sym < 16) { lengths.push(sym); continue; }
        let value = 0;
        let repeat;
        if (sym === 16) {
          if (!lengths.length) throw broken();
          value = lengths[lengths.length - 1];
          repeat = 3 + bits(2);
        } else repeat = sym === 17 ? 3 + bits(3) : 11 + bits(7);
        if (lengths.length + repeat > nlen + ndist) throw broken();
        for (let i = 0; i < repeat; i++) lengths.push(value);
      }
      if (!lengths[256]) throw broken(); // ohne Endezeichen kein gültiger Block
      lit = huffman(lengths.slice(0, nlen));
      dist = huffman(lengths.slice(nlen));
    } else throw broken();

    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        room(1);
        out[at++] = sym;
      } else if (sym === 256) {
        break;
      } else {
        const li = sym - 257;
        if (li >= 29) throw broken();
        const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        const di = decode(dist);
        if (di >= 30) throw broken();
        const back = DIST_BASE[di] + bits(DIST_EXTRA[di]);
        if (back > at) throw broken();
        room(len);
        for (let i = 0; i < len; i++, at++) out[at] = out[at - back];
      }
    }
  }
  return out.slice(0, at);
}

export { inflateRaw };
