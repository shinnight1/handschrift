// Synthetische Handyfotos für die Tests (R02): ein Blatt mit Antwortlinien, gedreht auf einem
// Tisch, mit Licht von der Seite, Schatten, Rauschen. Für tests/worksheet.test.mjs (Graustufen) und
// den Browser-Test (als JPEG, deskJpeg).
import { MM } from '../src/pdf.js';
import { encodeJpeg } from '../agent/thumbnail.mjs';

// Blatt mit sechs Aufgaben (Textzeile, drei Antwortlinien von 20 bis 190 mm, die erste bei 50 mm,
// die letzte bei 273 mm), 150 dpi
export function photoSheet() {
  const scale = 150 / 72;
  const W = Math.round(595.28 * scale);
  const H = Math.round(841.89 * scale);
  const gray = new Uint8Array(W * H).fill(250);
  const px = (mm) => Math.round(mm * MM * scale);
  const rect = (x0, y0, w, h) => {
    for (let y = px(y0); y < Math.max(px(y0) + 1, px(y0 + h)); y++) for (let x = px(x0); x < px(x0 + w); x++) gray[y * W + x] = 25;
  };
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const text = (x0, base, x1) => {
    for (let x = x0; x < x1; x += 2.2) {
      for (let i = 0, n = 2 + Math.floor(rnd() * 6); i < n && x < x1; i++, x += 1.6) {
        rect(x, base - 2, 0.3, 2); rect(x, base - 2, 1.2, 0.3); rect(x + 0.9, base - 2, 0.3, 2);
      }
    }
  };
  text(20, 25, 120);
  let y = 40;
  for (let task = 0; task < 6; task++) {
    text(20, y, 150);
    y += 10;
    for (let k = 0; k < 3; k++, y += 9) rect(20, y, 170, 0.35);
    y += 4;
  }
  return { gray, W, H };
}

/**
 * Foto eines Blatts auf einem Tisch (Grau table mit Maserung), um angle gedreht und auf frac des
 * Bilds verkleinert, oben schmaler (keystone), Licht von hell (light[0]) nach dunkel, auf Wunsch
 * ein Schatten [nx, ny, c, Faktor, Breite der Kante]. Kanten mit 2 × 2 Unterabtastung.
 * Liefert auch die wahren Ecken des Blatts.
 */
export function deskPhoto(paper, { W = 750, H = 1000, angle = 3.2, frac = 0.86, table = 95, light = [1, 0.75], keystone = 0, shadow = null, shift = [0, 0], noise = 6 } = {}) {
  const out = new Uint8Array(W * H);
  const s = Math.min(W / paper.W, H / paper.H) * frac;
  const rad = (angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const sn = Math.sin(rad);
  const cx = W / 2 + shift[0];
  const cy = H / 2 + shift[1];
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  // Blatt → Bild: oben um keystone schmaler, dann gedreht
  const toImage = (u, v) => {
    const k = 1 - keystone * (1 - (v + paper.H / 2) / paper.H);
    const X = u * k * s;
    const Y = v * s;
    return [cx + X * c - Y * sn, cy + X * sn + Y * c];
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const X = x + ox - cx;
        const Y = y + oy - cy;
        const v = (-X * sn + Y * c) / s;
        const u = (X * c + Y * sn) / s / (1 - keystone * (1 - (v + paper.H / 2) / paper.H));
        const pu = Math.round(u + paper.W / 2);
        const pv = Math.round(v + paper.H / 2);
        acc += pu >= 0 && pv >= 0 && pu < paper.W && pv < paper.H ? paper.gray[pv * paper.W + pu] : table + 12 * Math.sin(y * 0.1 + Math.sin(x * 0.02) * 3);
      }
      let g = (acc / 4) * (light[0] + (light[1] - light[0]) * ((x / W + y / H) / 2));
      if (shadow) {
        const t = Math.max(0, Math.min(1, (x * shadow[0] + y * shadow[1] - shadow[2]) / shadow[4] + 0.5));
        g *= 1 - (1 - shadow[3]) * t * t * (3 - 2 * t);
      }
      out[y * W + x] = Math.max(0, Math.min(255, Math.round(g + (rnd() - 0.5) * 2 * noise)));
    }
  }
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => toImage((a * paper.W) / 2, (b * paper.H) / 2));
  return { gray: out, W, H, corners };
}

// Verkleinern wie im Browser vor findSheet (Mittel über f × f Pixel, lange Seite höchstens 400)
export function shrink({ gray, W, H }, max = 400) {
  const f = Math.max(1, Math.ceil(Math.max(W, H) / max));
  const w = Math.floor(W / f);
  const h = Math.floor(H / f);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let v = 0; v < f; v++) for (let u = 0; u < f; u++) sum += gray[(y * f + v) * W + x * f + u];
      out[y * w + x] = Math.round(sum / f / f);
    }
  }
  return { gray: out, w, h, f };
}

// Als JPEG, leicht warm getönt wie ein Foto bei Zimmerlicht
export function deskJpeg(paper, options = {}) {
  const photo = deskPhoto(paper, options);
  const rgb = new Float32Array(photo.W * photo.H * 3); // encodeJpeg will 0 … 1
  for (let i = 0; i < photo.W * photo.H; i++) {
    const g = photo.gray[i] / 255;
    rgb[i * 3] = Math.min(1, g * 1.08);
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = g * 0.9;
  }
  return { ...photo, jpeg: encodeJpeg({ width: photo.W, height: photo.H, rgb }, 85) };
}
