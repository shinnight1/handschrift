#!/usr/bin/env node
// Siebwrite: Prüfung gegen den KI-Einheitslook und gegen den Qualitätsboden.
// Liest nur, schreibt nichts, braucht keine Pakete. Regeln: .claude/skills/siebwrite-design/SKILL.md
// Aufruf (im Repo):  node .claude/skills/siebwrite-design/pruefen.mjs [Wurzel] [--alle]
// Ergebnis: FEHLER bricht ab (Exit-Code 1), PRÜFEN heißt: ein Mensch schaut hin, Exit-Code bleibt 0.
// Ausnahmen: eine CSS-Zeile mit dem Kommentar /* erlaubt: <Grund> */ zählt nicht (nur bei G02, G05, G13).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const ROOT = args.find((a) => !a.startsWith('--')) ?? process.cwd();
const ALLE = args.includes('--alle'); // alle Fundstellen statt der ersten acht zeigen

// ---------- Dateien ----------
const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', 'tests', 'tools', 'agent', 'vendor', 'fonts', 'shots', 'licenses', 'ds']);
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p, out); }
    else if (/\.(html|css|js|mjs|svg)$/.test(name) && st.size < 400_000) out.push(p);
  }
  return out;
}
const files = walk(ROOT).map((p) => ({ path: p, rel: relative(ROOT, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));
const html = files.filter((f) => f.rel.endsWith('.html'));
// CSS steht auch in HTML: in <style>-Blöcken (404, Rechtliches) und in style="…". Beides wird als
// eigenes Stylesheet mitgeprüft, mit den Zeilen der HTML-Datei; alles andere ist dort Leerraum.
const blank = (s) => s.replace(/[^\n]/g, ' ');
function cssInHtml(f) {
  const out = [];
  let text = '', last = 0;
  for (const m of f.text.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/gi)) {
    const start = m.index + m[1].length;
    text += blank(f.text.slice(last, start)) + m[2];
    last = start + m[2].length;
  }
  if (text) out.push({ ...f, rel: f.rel, text: text + blank(f.text.slice(last)), inHtml: 'style' });
  text = ''; last = 0;
  for (const m of f.text.matchAll(/\sstyle="([^"]*)"/g)) {
    const start = m.index + m[0].indexOf('"') + 1;
    text += blank(f.text.slice(last, start - 1)) + `[style]{${m[1]}}`;
    last = start + m[1].length + 1;
  }
  if (text) out.push({ ...f, rel: f.rel, text: text + blank(f.text.slice(last)), inHtml: 'attr' });
  return out;
}
const css = [...files.filter((f) => f.rel.endsWith('.css')), ...html.flatMap(cssInHtml)];
const sheets = css.filter((f) => !f.inHtml); // ganze Stylesheets (Fokus, reduzierte Bewegung)
const js = files.filter((f) => /\.(m?js)$/.test(f.rel));
const landingJs = js.filter((f) => f.rel.startsWith('landing/'));
const textJs = js.filter((f) => f.rel.startsWith('landing/') || /(^|\/)i18n\.js$/.test(f.rel));
// Texte für Agenten (X07): agent/ wird sonst übersprungen, weil dort gebündelter Code liegt.
const agentTexts = ['agent/SKILL.md', 'llms.txt'].filter((r) => existsSync(join(ROOT, r))).map((r) => ({ path: join(ROOT, r), rel: r, text: readFileSync(join(ROOT, r), 'utf8') }));
const isEn = (rel) => rel.startsWith('en/');
const isLegal = (rel) => /^(en\/)?(datenschutz|impressum|privacy|legal)\//.test(rel);

// ---------- Hilfen ----------
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const decode = (s) => s
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;|&rsquo;/g, '’')
  .replace(/&bdquo;/g, '„').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&middot;/g, '·').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&rarr;/g, '→')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const strip = (s, tags) => tags.reduce((acc, t) => acc.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}>`, 'gi'), (m) => m.replace(/[^\n]/g, ' ')), s);
// Sichtbarer Text mit Zeilenbezug: Tags werden zu Leerzeichen, Zeilenumbrüche bleiben
function visible(f, { dropChrome = false, dropCode = true } = {}) {
  let s = f.text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  s = strip(s, ['head', 'script', 'style', 'template', 'noscript']);
  if (dropCode) s = strip(s, ['pre', 'code']);
  if (dropChrome) s = strip(s, ['nav', 'header', 'footer']);
  return decode(s.replace(/<[^>]*>/g, (m) => m.replace(/[^\n]/g, ' ')));
}
// Texte aus String-Literalen in JS (für Untertitel, Meldungen, i18n)
function jsStrings(f) {
  const out = [];
  const src = f.text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a + ' '.repeat(m.length - a.length));
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(src))) out.push({ text: m[1] ?? m[2] ?? m[3], line: lineOf(src, m.index) });
  return out;
}
function cssRules(f) {
  const src = f.text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const sel = m[1].trim();
    const body = m[2];
    const bodyStart = m.index + m[1].length + 1;
    const decls = [];
    const dre = /([-\w]+)\s*:\s*([^;]+)/g;
    let d;
    while ((d = dre.exec(body))) decls.push({ prop: d[1].toLowerCase(), value: d[2].trim(), line: lineOf(src, bodyStart + d.index) });
    rules.push({ sel, decls, line: lineOf(src, m.index + (m[1].length - m[1].trimStart().length)) });
  }
  return rules;
}
const rawLines = (f) => f.text.split('\n');
const allowed = (f, line) => /erlaubt:/.test(rawLines(f)[line - 1] ?? '');
function rootVars() {
  const vars = {};
  for (const f of css) for (const r of cssRules(f)) if (/(^|,)\s*:root\b/.test(r.sel)) for (const d of r.decls) if (d.prop.startsWith('--') && !(d.prop in vars)) vars[d.prop] = d.value;
  return vars;
}
const VARS = rootVars();
const resolve = (v, depth = 0) => depth > 6 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, n, fb) => resolve(VARS[n] ?? fb ?? '', depth + 1));
function splitTop(s, ch = ',') {
  const out = []; let depth = 0; let cur = '';
  for (const c of s) { if (c === '(') depth++; if (c === ')') depth--; if (c === ch && depth === 0) { out.push(cur); cur = ''; } else cur += c; }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim());
}
function parseColor(s) {
  s = s.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map((c) => c + c).join(''); return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 }; }
  m = s.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4] };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  return null;
}
const lum = ({ r, g, b }) => { const c = [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const isDarkNeutral = (c) => c && Math.max(c.r, c.g, c.b) < 48 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 24;
// Schein = weichgezeichnet und hell oder farbig. Außen: jede helle/farbige Unschärfe (auf dunklem Grund ein Leuchten).
// Innen (inset): nur ohne Versatz, denn eine versetzte innere Schattierung ist Material (Tastenkante), kein Licht.
const isGlow = (s) => s.blur > 0 && s.color && s.color.a > 0.02 && lum(s.color) > 0.03 && (!/\binset\b/.test(s.raw) || (s.x === 0 && s.y === 0));
const px = (v) => { const m = String(v).match(/(-?[\d.]+)(px|em|rem)?/); if (!m) return 0; const n = parseFloat(m[1]); return m[2] === 'em' || m[2] === 'rem' ? n * 16 : n; };
function shadows(value) {
  const res = [];
  const v = resolve(value);
  const parts = [];
  if (/drop-shadow\(/.test(v)) { const re = /drop-shadow\(/g; let m; while ((m = re.exec(v))) { let depth = 1, i = m.index + m[0].length, s = ''; while (i < v.length && depth) { const c = v[i++]; if (c === '(') depth++; if (c === ')') depth--; if (depth) s += c; } parts.push(s); } }
  else parts.push(...splitTop(v));
  for (const p of parts) {
    const colorM = p.match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b|\b(black|white|transparent|currentcolor)\b/);
    const color = colorM ? parseColor(colorM[0]) : null;
    const rest = (colorM ? p.replace(colorM[0], ' ') : p).replace(/\binset\b/, ' ');
    const nums = (rest.match(/-?[\d.]+(px|em|rem)?/g) ?? []).map(px);
    if (nums.length < 2) continue;
    res.push({ x: nums[0], y: nums[1], blur: nums[2] ?? 0, spread: nums[3] ?? 0, color, raw: p });
  }
  return res;
}

// ---------- Ergebnisse ----------
const results = [];
function report(id, level, title, finds, ziel) { results.push({ id, level, title, finds, ziel }); }
const loc = (f, line, what = '') => `${f.rel}:${line}${what ? `  ${what}` : ''}`;
const cut = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s).replace(/\s+/g, ' ').trim();

// ===== G: Gestaltung =====
{ // G01 farbiger Schein (Glow): jeder weichgezeichnete Schatten in Farbe oder Weiß, auch mit Versatz
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) {
    if (!/^(box-shadow|text-shadow|filter|-webkit-filter)$/.test(d.prop)) continue;
    for (const s of shadows(d.value)) if (isGlow(s)) finds.push(loc(f, d.line, `${r.sel.split('\n').pop().trim()} { ${d.prop}: ${cut(s.raw, 50)} }`));
  }
  for (const f of html) for (const m of f.text.matchAll(/drop-shadow\([^;"]*rgba?\((?!0, ?0, ?0)[^)]*\)/g)) finds.push(loc(f, lineOf(f.text, m.index), 'Inline-Stil mit farbigem Schein'));
  report('G01', 'FEHLER', 'Farbiger oder heller Schein (Glow)', finds, 0);
}
{ // G02 Lichtkegel, Farbwolken, Kugel-Verläufe
  const finds = [];
  for (const f of css) rawLines(f).forEach((l, i) => { if (/(radial|conic)-gradient\(/.test(l.replace(/\/\*.*?\*\//g, '')) && !/erlaubt:/.test(l)) finds.push(loc(f, i + 1, cut(l.trim(), 70))); });
  report('G02', 'FEHLER', 'radial-/conic-gradient als Dekor (Lichtkegel, Wolke, Kugel)', finds, 0);
}
{ // G03 Glas nur, wo etwas über Inhalt gleitet
  const finds = []; let land = 0, app = 0;
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) if (d.prop === 'backdrop-filter') {
    if (f.rel.startsWith('landing/')) land++; else app++;
    finds.push(loc(f, d.line, r.sel.split('\n').pop().trim()));
  }
  report('G03', land > 1 || app > 5 ? 'FEHLER' : 'OK', `backdrop-filter (Landing ${land}, Ziel ≤ 1; App ${app}, Ziel ≤ 5)`, land > 1 || app > 5 ? finds : [], '≤ 1 / ≤ 5');
}
{ // G04 Korn oder Rauschen fest über der ganzen Seite
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) {
    const fixed = r.decls.some((d) => d.prop === 'position' && /fixed/.test(d.value));
    const noise = r.decls.some((d) => /^background/.test(d.prop) && /feTurbulence|noise|grain/i.test(d.value + resolve(d.value)));
    if (fixed && noise) finds.push(loc(f, r.line, r.sel.split('\n').pop().trim()));
  }
  report('G04', 'FEHLER', 'Korn-/Rausch-Ebene fest über der Seite', finds, 0);
}
{ // G05 Dauerbewegung ohne Datenbezug
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) if (/^animation(-iteration-count)?$/.test(d.prop) && /infinite/.test(d.value) && !/pending|loading|busy/.test(r.sel) && !allowed(f, d.line)) finds.push(loc(f, d.line, `${r.sel.split('\n').pop().trim()} { ${cut(d.value, 40)} }`));
  report('G05', 'FEHLER', 'Endlos-Animation ohne Wartezustand', finds, 0);
}
{ // G06 Scroll-Reveal auf vielen Blöcken
  const finds = [];
  for (const f of html) for (const m of f.text.matchAll(/reveal\s*:\s*['"`]([^'"`]+)['"`]/g)) { const n = m[1].split(',').length; if (n > 1) finds.push(loc(f, lineOf(f.text, m.index), `${n} Selektoren im Reveal`)); }
  for (const f of html) for (const m of f.text.matchAll(/class="[^"]*\breveal\b/g)) finds.push(loc(f, lineOf(f.text, m.index), 'class="reveal"'));
  report('G06', finds.length > 1 ? 'FEHLER' : 'OK', 'Einblenden beim Scrollen auf mehr als einem Element', finds.length > 1 ? finds : [], '≤ 1 Element');
}
{ // G07 Überschwingen (Feder, Bounce)
  const finds = [];
  for (const f of css) rawLines(f).forEach((l, i) => {
    for (const m of l.matchAll(/cubic-bezier\(([^)]*)\)/g)) { const v = m[1].split(',').map(Number); if (v[1] > 1 || v[1] < 0 || v[3] > 1 || v[3] < 0) finds.push(loc(f, i + 1, m[0])); }
    for (const m of l.matchAll(/linear\(([^)]*)\)/g)) { const over = m[1].split(',').map((p) => parseFloat(p)).some((n) => n > 1.0001); if (over) finds.push(loc(f, i + 1, 'linear() mit Überschwingen')); }
  });
  for (const f of landingJs) for (const m of f.text.matchAll(/cubic-bezier\(([^)]*)\)/g)) { const v = m[1].split(',').map(Number); if (v[1] > 1 || v[3] > 1) finds.push(loc(f, lineOf(f.text, m.index), m[0])); }
  report('G07', 'FEHLER', 'Easing mit Überschwingen', finds, 0);
}
{ // G08 Versalien und Sperrung
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) {
    if (d.prop === 'text-transform' && /uppercase/.test(d.value)) finds.push(loc(f, d.line, `${r.sel.split('\n').pop().trim()}: uppercase`));
    if (d.prop === 'font-variant' && /small-caps/.test(d.value)) finds.push(loc(f, d.line, 'small-caps'));
    if (d.prop === 'letter-spacing') { const v = resolve(d.value); const n = parseFloat(v); const unit = (v.match(/[a-z]+/) ?? ['px'])[0]; const em = unit === 'em' ? n : n / 16; if (em > 0.05) finds.push(loc(f, d.line, `${r.sel.split('\n').pop().trim()}: letter-spacing ${v}`)); if (em < -0.04) finds.push(loc(f, d.line, `Laufweite enger als -0.04em: ${v}`)); }
  }
  for (const f of html) for (const m of f.text.matchAll(/letter-spacing="([\d.]+)"/g)) if (+m[1] > 0.5) finds.push(loc(f, lineOf(f.text, m.index), `SVG letter-spacing=${m[1]}`));
  for (const f of landingJs) for (const m of f.text.matchAll(/\.toUpperCase\(\)/g)) finds.push(loc(f, lineOf(f.text, m.index), 'toUpperCase() für Anzeige'));
  report('G08', 'FEHLER', 'Versalien, Kapitälchen, Sperrung > 0,05em', finds, 0);
}
{ // G09 Mono nur für Code, Zahlen, Maße, Dateinamen
  const finds = [];
  const ok = /(^|[\s.#-])(kbd|code|pre|samp|copy|mcp|cmd|file|num|count|time|tabular|cell-num)/i;
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) if ((d.prop === 'font-family' || d.prop === 'font') && /mono/i.test(resolve(d.value)) && !ok.test(r.sel) && !/@font-face/.test(r.sel)) finds.push(loc(f, d.line, r.sel.split('\n').pop().trim().replace(/\s+/g, ' ')));
  report('G09', 'PRÜFEN', 'Monospace außerhalb von Code/Zahl/Maß/Dateiname', finds, 0);
}
{ // G10 Funktionstext unter 11 px
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) if (d.prop === 'font-size' || d.prop === 'font') {
    const v = resolve(d.value);
    const first = v.match(/clamp\(\s*([\d.]+(?:px|rem|em))/) ?? v.match(/(^|\s)([\d.]+(?:px|rem))(\s|\/|$)/);
    if (!first) continue;
    const size = px(first[1] ?? first[2]);
    if (size > 0 && size < 11 && !/sr-only|sup|sub/.test(r.sel)) finds.push(loc(f, d.line, `${r.sel.split('\n').pop().trim()}: ${size}px`));
  }
  report('G10', 'FEHLER', 'Schrift unter 11 px', finds, 0);
}
{ // G11 Schriftfamilien und gesättigte Display-Schriften
  const fams = new Map();
  // Gezählt werden nur geladene Schriften: ein @font-face nur aus local()-Systemschriften (etwa ein
  // Ersatz mit size-adjust gegen Springen beim Schrifttausch) lädt nichts und zählt nicht mit.
  for (const f of css) for (const m of f.text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    if (!/url\(/.test(m[1])) continue;
    const fam = /font-family:\s*["']?([^"';]+)["']?/.exec(m[1]);
    if (fam && !fams.has(fam[1])) fams.set(fam[1], loc(f, lineOf(f.text, m.index)));
  }
  const SATT = ['Instrument Serif', 'Instrument Sans', 'Playfair Display', 'Cormorant', 'DM Serif', 'DM Sans', 'Fraunces', 'Recoleta', 'Space Grotesk', 'Space Mono', 'Hubot Sans', 'Mona Sans', 'Bebas Neue', 'Unbounded', 'Bricolage Grotesque', 'Sora', 'Young Serif', 'Syne', 'Geist', 'Inter', 'Newsreader', 'Lora', 'Crimson', 'Outfit', 'Plus Jakarta Sans', 'Bodoni'];
  const finds = [];
  if (fams.size > 2) finds.push(`${fams.size} Familien: ${[...fams.keys()].join(', ')} (Ziel ≤ 2; Mono zählt mit, die Handschrift als Produktausgabe nicht)`);
  for (const [name, where] of fams) if (SATT.some((s) => name === s || name.startsWith(s + ' '))) finds.push(`${where}  "${name}" steht auf einer Liste gesättigter Schriften (Begründung nötig, siehe SKILL.md)`);
  report('G11', finds.length ? 'FEHLER' : 'OK', 'Höchstens zwei Schriftfamilien, keine gesättigte Display-Schrift', finds, 0);
}
{ // G12 Akzentwort: hervorgehobene Wörter nur in der H1 und dort höchstens eins
  const finds = [];
  for (const f of html) for (const m of f.text.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)) {
    const n = (m[2].match(/class="[^"]*\b(hw|accent|highlight|em-word)\b/g) ?? []).length + (m[2].match(/<(em|i)\b/g) ?? []).length;
    if ((m[1] !== '1' && n > 0) || n > 1) finds.push(loc(f, lineOf(f.text, m.index), `h${m[1]} mit ${n} hervorgehobenem Wort`));
  }
  report('G12', 'FEHLER', 'Hervorgehobenes Wort in H2–H6 oder mehrere in der H1', finds, 0);
}
{ // G13 Pillen nur für Knöpfe, Segmente und runde Farbfelder
  const finds = [];
  const ok = /(btn|button|seg|step|swatch|dot|thumb|avatar|face|switch|toggle|range|knob|nav-app|cta|lg-thumb|ctl-)/i;
  for (const f of css) for (const r of cssRules(f)) for (const d of r.decls) if (d.prop === 'border-radius' && /999|var\(--r-pill\)|9999|50vh/.test(d.value) && !ok.test(r.sel) && !allowed(f, d.line)) finds.push(loc(f, d.line, r.sel.split('\n').pop().trim().replace(/\s+/g, ' ')));
  report('G13', 'PRÜFEN', 'Pillenform außerhalb von Knopf/Segment/Farbfeld', finds, 0);
}
{ // G14 Kicker / Eyebrow über Überschriften
  const finds = [];
  for (const f of html) for (const m of f.text.matchAll(/class="[^"]*\b(kicker|eyebrow|overline|pretitle)\b[^"]*"/g)) finds.push(loc(f, lineOf(f.text, m.index), m[1]));
  report('G14', 'FEHLER', 'Kicker/Eyebrow-Zeile', finds, 0);
}
{ // G15 Inhalt ohne JavaScript: kein Überschriftenwort nur für Screenreader
  const finds = [];
  for (const f of html) for (const m of f.text.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/g)) if (/sr-only/.test(m[2]) && /aria-hidden="true"/.test(m[2])) finds.push(loc(f, lineOf(f.text, m.index), `h${m[1]}: Wort nur als sr-only, sichtbar erst per JS`));
  report('G15', 'FEHLER', 'Überschrift ohne JS unvollständig (X01)', finds, 0);
}
{ // G16 Zeichen und Symbole: Home-Bildschirm-Icon, 404, Icon-Farben aus den Tokens
  const finds = [];
  for (const f of html.filter((x) => /(^|\/)index\.html$/.test(x.rel) && !isLegal(x.rel))) if (!/rel="apple-touch-icon"/.test(f.text)) finds.push(`${f.rel}  kein apple-touch-icon`);
  const p404 = join(ROOT, '404.html');
  if (!existsSync(p404)) finds.push('404.html fehlt'); else if (!/noindex/.test(readFileSync(p404, 'utf8'))) finds.push('404.html ohne noindex');
  const icon = join(ROOT, 'icon.svg');
  if (existsSync(icon)) { const palette = new Set(Object.values(VARS).flatMap((v) => (v.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((x) => x.toLowerCase()))); for (const c of readFileSync(icon, 'utf8').match(/#[0-9a-fA-F]{6}\b/g) ?? []) if (!palette.has(c.toLowerCase())) finds.push(`icon.svg  Farbe ${c} ist kein Token der Seite`); }
  report('G16', finds.length ? 'FEHLER' : 'OK', 'apple-touch-icon, 404-Seite, Icon in Seitenfarben', finds, 0);
}

// ===== T: Texte =====
const pagesDe = html.filter((f) => !isEn(f.rel));
const pagesEn = html.filter((f) => isEn(f.rel));
function textScan(id, level, title, list, re, { legal = true, chrome = false } = {}) {
  const finds = [];
  for (const f of list) {
    if (!legal && isLegal(f.rel)) continue;
    const v = f.rel.endsWith('.html') ? visible(f, { dropChrome: chrome }) : null;
    if (v !== null) v.split('\n').forEach((l, i) => { for (const m of l.matchAll(re)) finds.push(loc(f, i + 1, `„${cut(m[0], 60)}“`)); });
    else if (/\.(md|txt)$/.test(f.rel)) f.text.split('\n').forEach((l, i) => { for (const m of l.matchAll(re)) finds.push(loc(f, i + 1, `„${cut(m[0], 60)}“`)); });
    else for (const s of jsStrings(f)) for (const m of s.text.matchAll(re)) finds.push(loc(f, s.line, `„${cut(m[0], 60)}“`));
  }
  report(id, level, title, finds, 0);
}
const DE_WORDS = /\b(nahtlos\w*|mühelos\w*|im Handumdrehen|kinderleicht|ganz einfach|[Ee]ntdecke\b|[Ee]gal ob|revolution(är|ier)\w*|nächste[ns]? Level|maßgeschneidert\w*|ganzheitlich\w*|lebendig(er)?|spannend\w*|facettenreich\w*|vielschichtig\w*|eintauchen|unterstreicht|entfessel\w*|[Mm]eilenstein|[Zz]usammenspiel|In der heutigen|Am Ende des Tages|Ehrlich gesagt|Spoiler:|Ja, wirklich|Genau das|nicht nur\b[^.]{1,60}\bsondern auch|Fehlanzeige|perfekt für|ultimativ\w*|[Mm]agie|magisch\w*)/gi;
const EN_WORDS = /\b(seamless(ly)?|effortless(ly)?|unlock\w*|unleash\w*|elevate[sd]?|empower\w*|supercharge\w*|game-?changer|revolutioni[sz]\w*|delve\w*|tapestry|testament to|showcas\w*|underscore[sd]?|robust|leverag\w*|streamlin\w*|cutting-edge|next-gen\w*|world-class|magic(al)?|this matters|why [\w\s]{1,30} matters|[Ww]hether you'?re|[Ss]ay goodbye|reimagined|[Tt]ransform your|crucial|pivotal|in today's|Yes, really|That's exactly)\b/gi;
// Groß und klein: Am Satzanfang („Nahtlos …“, „Seamless.“) stehen solche Wörter am häufigsten
textScan('T01', 'FEHLER', 'Werbe- und Markerwörter (DE)', [...pagesDe, ...textJs], DE_WORDS);
textScan('T02', 'FEHLER', 'Werbe- und Markerwörter (EN)', [...pagesEn, ...textJs], EN_WORDS);
textScan('T03', 'FEHLER', 'Gedankenstrich als Satzzeichen ( – / — )', [...html, ...textJs], / [–—] /g);
textScan('T04', 'FEHLER', 'Mittelpunkt-Kette im sichtbaren Text', [...html, ...textJs], /[^\s·]+ · [^\s·]+/g);
textScan('T05', 'FEHLER', 'Nummer mit führender Null als Etikett (01, 02 …)', [...html, ...textJs], /(^|\s)0[1-9](?= ·|\s*$|\s+[A-ZÄÖÜ])/g);
{ // T06 Pfeil am Link- oder Knopftext (Pfeile in Tastenkürzeln und Menüpfaden sind erlaubt)
  const finds = [];
  for (const f of html) for (const m of f.text.matchAll(/<(a|button)\b[^>]*>([^<]*)<\/\1>/g)) if (/(^\s*(→|&rarr;|->))|((→|&rarr;|->)\s*$)/.test(m[2])) finds.push(loc(f, lineOf(f.text, m.index), `„${cut(decode(m[2]), 50)}“`));
  for (const f of textJs) for (const s of jsStrings(f)) if (/(^\s*→\s*\S)|(\S\s*→\s*$)/.test(s.text)) finds.push(loc(f, s.line, `„${cut(s.text, 50)}“`));
  report('T06', 'FEHLER', 'Pfeil am Link- oder Knopftext', finds, 0);
}
textScan('T07', 'FEHLER', 'Bekannte Fehlformulierungen (Glossar, Befunde T10/T13/T14/T21/X07)', [...html, ...textJs, ...agentTexts], /\b(ein Tipp\b(?! für)|mit einem Tipp|echt von Hand|jede KI|Gleiche gleich ab|one tap|Erase away|Just look(ing)?\b|It has promised|Syncing shortly|Write on\b|\bBasics\b|any AI can)/g);
{ // T08 deutscher Dateiname in englischen Texten
  const finds = [];
  for (const f of [...pagesEn, ...agentTexts]) if (!/Handwriting-Profile\.json/i.test(f.text)) for (const m of f.text.matchAll(/Handschrift-Profil\.json/g)) finds.push(loc(f, lineOf(f.text, m.index)));
  report('T08', 'FEHLER', 'Nur deutscher Dateiname in englischen Texten und Agenten-Texten (T14/X07)', finds, 0);
}
{ // T21 Film-Untertitel: ganze Sätze ohne Kicker darüber (Nachbesserung M6, Gutachten T06/T08)
  const finds = [];
  for (const f of textJs.filter((x) => /(^|\/)film\.js$/.test(x.rel))) {
    const src = f.text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a + ' '.repeat(m.length - a.length));
    // Kicker: eine kleine Zeile über dem Untertitel („Das Problem“, „01 · Lösung“)
    for (const m of src.matchAll(/\b(kicker|eyebrow|overline|problem|solution)\s*:/gi)) finds.push(loc(f, lineOf(src, m.index), `Feld „${m[1]}“ (Kicker über dem Untertitel)`));
    const cap = /function caption\s*\(([^)]*)\)/.exec(src);
    if (cap && /\b(kicker|label|eyebrow|tag)\b/i.test(cap[1])) finds.push(loc(f, lineOf(src, cap.index), `caption(${cap[1].trim()}) nimmt einen Kicker`));
    // Stakkato: Fragmente unter vier Wörtern, rhetorische Frage mit Antwort, kein Satzende
    for (const m of src.matchAll(/captions:\s*\[([^\]]*)\]/g)) for (const q of m[1].matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) {
      const t = (q[1] ?? q[2]).replace(/\\'/g, "'");
      const why = t.split(/\s+/).filter(Boolean).length < 4 ? 'unter vier Wörtern' : /\?\s*\S/.test(t) ? 'Frage mit Antwort' : !/[.!]$/.test(t) ? 'ohne Satzende' : /\.\s+\S/.test(t) && t.split(/[.!?]\s+/).some((x) => x.split(/\s+/).length < 4) ? 'Satzfetzen' : '';
      if (why) finds.push(loc(f, lineOf(src, m.index), `„${cut(t, 60)}“ ${why}`));
    }
  }
  report('T21', finds.length ? 'FEHLER' : 'OK', 'Film-Untertitel als ganze Sätze, kein Kicker darüber', finds, 0);
}
{ // T09 Verneinungsketten (drei oder mehr in einem Satz), außer Datenschutz und Impressum
  const finds = [];
  for (const f of html) { if (isLegal(f.rel)) continue; const v = visible(f, { dropChrome: true }); v.split('\n').forEach((l, i) => { for (const sent of l.split(/(?<=[.!?])\s+|\s{2,}/)) { const n = (sent.match(/\b(kein\w*|ohne|no|without)\b/gi) ?? []).length; if (n >= 3) finds.push(loc(f, i + 1, `„${cut(sent, 70)}“`)); } }); }
  report('T09', finds.length > 2 ? 'FEHLER' : finds.length ? 'PRÜFEN' : 'OK', 'Verneinungsreihe (≥ 3 „kein/ohne/no“ in einem Satz), Ziel ≤ 1 je Sprache', finds, '≤ 1 je Sprache');
}
{ // T10 Gleicher Satz auf drei oder mehr Seiten (Schlussformel, Vertrauenszeile)
  const seen = new Map();
  for (const f of html) { if (isLegal(f.rel)) continue; const v = visible(f, { dropChrome: true }); const set = new Set(v.split(/(?<=[.!?])\s+|\n/).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.split(' ').length >= 4)); for (const s of set) { if (!seen.has(s)) seen.set(s, []); seen.get(s).push(f.rel); } }
  const finds = [...seen].filter(([, p]) => p.length >= 3).map(([s, p]) => `„${cut(s, 70)}“ auf ${p.length} Seiten`);
  report('T10', finds.length ? 'PRÜFEN' : 'OK', 'Gleicher Satz auf ≥ 3 Seiten', finds, 0);
}
{ // T11 Überschriften-Kadenz: H2 mit Schlusspunkt und Doppelpunkt-H2 je Seite
  const finds = [];
  for (const f of html) {
    const hs = [...f.text.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => ({ t: decode(m[1].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim(), line: lineOf(f.text, m.index) }));
    const dots = hs.filter((h) => /\.$/.test(h.t)); const colons = hs.filter((h) => /:/.test(h.t));
    if (dots.length > 1) finds.push(`${f.rel}  ${dots.length} H2 enden mit Punkt: ${dots.map((h) => `„${cut(h.t, 30)}“`).join(', ')}`);
    if (colons.length > 1) finds.push(`${f.rel}  ${colons.length} H2 mit Doppelpunkt: ${colons.map((h) => `„${cut(h.t, 30)}“`).join(', ')}`);
  }
  report('T11', finds.length ? 'PRÜFEN' : 'OK', 'Je Seite höchstens eine H2 mit Punkt und eine mit Doppelpunkt', finds, 0);
}
{ // T12 Anführungszeichen
  const finds = [];
  for (const f of pagesDe) { const v = visible(f); v.split('\n').forEach((l, i) => { for (const m of l.matchAll(/„[^“”"\n]{0,80}[”"]/g)) finds.push(loc(f, i + 1, `falsches Schlusszeichen: ${cut(m[0], 40)}`)); }); }
  for (const f of pagesEn) { const v = visible(f); v.split('\n').forEach((l, i) => { if (/„/.test(l)) finds.push(loc(f, i + 1, 'deutsches „ im englischen Text')); }); }
  // Gerade Anführungszeichen um Wörter, in beiden Sprachen (Code steht in <code> und zählt nicht)
  const straight = /(^|[\s(\[„“])"[^"\n]{1,80}"(?=[\s.,:;!?)\]]|$)/g;
  for (const f of html) { const v = visible(f); v.split('\n').forEach((l, i) => { for (const m of l.matchAll(straight)) finds.push(loc(f, i + 1, `gerade Anführungszeichen: ${cut(m[0].trim(), 40)}`)); }); }
  for (const f of textJs.filter((x) => /(^|\/)i18n\.js$/.test(x.rel))) for (const st of jsStrings(f)) for (const m of st.text.matchAll(straight)) finds.push(loc(f, st.line, `gerade Anführungszeichen: ${cut(m[0].trim(), 40)}`));
  report('T12', 'FEHLER', 'Anführungszeichen: DE „…“, EN “…”, keine geraden', finds, 0);
}
{ // T13 Title Case in englischen Überschriften
  const finds = [];
  const keep = /^(GoodNotes|Goodnotes|Siebwrite|Claude|ChatGPT|Gemini|Apple|Notes|Smart|Script|PDF|iPad|iPhone|Google|Drive|MCP|AI|A4|A5|A3|I|Word|Canva|Calligraphr|Procreate|Notability|OneNote)$/;
  for (const f of pagesEn) for (const m of f.text.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/g)) {
    const words = decode(m[2].replace(/<[^>]*>/g, ' ')).replace(/[^\p{L}\s'-]/gu, ' ').split(/\s+/).filter(Boolean).slice(1).filter((w) => w.length > 3 && !keep.test(w));
    const caps = words.filter((w) => /^\p{Lu}/u.test(w));
    // Auch kurze Überschriften („Transfer and Save“): jedes längere Wort nach dem ersten groß
    if ((words.length >= 3 && caps.length / words.length > 0.5) || (words.length && caps.length === words.length)) finds.push(loc(f, lineOf(f.text, m.index), `h${m[1]} in Title Case: „${cut(decode(m[2].replace(/<[^>]*>/g, ' ')), 40)}“`));
  }
  report('T13', finds.length ? 'PRÜFEN' : 'OK', 'Englische Überschriften in Satzschreibung', finds, 0);
}

// ===== Q: Qualitätsboden =====
{ // Q01 Kontrast für Regeln mit Text- und Hintergrundfarbe (nur deckende Farben)
  const finds = [];
  for (const f of css) for (const r of cssRules(f)) {
    const col = r.decls.find((d) => d.prop === 'color'); const bg = r.decls.find((d) => d.prop === 'background-color' || (d.prop === 'background' && /^(#|rgb|var\()/.test(d.value.trim()) && !/gradient|url\(/.test(resolve(d.value))));
    if (!col || !bg) continue;
    const a = parseColor(resolve(col.value)); const b = parseColor(resolve(bg.value).split(/\s+/)[0]);
    if (!a || !b || a.a < 1 || b.a < 1) continue;
    const fs = r.decls.find((d) => d.prop === 'font-size'); const big = fs && px(resolve(fs.value).match(/[\d.]+(px|rem|em)/)?.[0] ?? 0) >= 24;
    const c = contrast(a, b); if (c < (big ? 3 : 4.5)) finds.push(loc(f, col.line, `${r.sel.split('\n').pop().trim()}: ${c.toFixed(2)}:1`));
  }
  report('Q01', finds.length ? 'FEHLER' : 'OK', 'Kontrast Text ≥ 4,5:1 (groß ≥ 3:1), soweit statisch messbar', finds, 0);
}
{ // Q02 Fokus sichtbar
  const finds = [];
  for (const f of css) {
    if (!f.inHtml && !/:focus-visible/.test(f.text)) finds.push(`${f.rel}  keine :focus-visible-Regel`);
    for (const r of cssRules(f)) { const off = r.decls.find((d) => d.prop === 'outline' && /^(none|0|0px)\s*(!important)?$/.test(d.value)); const base = r.sel.split(':focus')[0].trim(); const replaced = r.decls.some((d) => /box-shadow|border/.test(d.prop)) || cssRules(f).some((o) => o !== r && o.sel.includes(base) && /focus/.test(o.sel) && o.decls.some((d) => (d.prop === 'box-shadow' || d.prop === 'outline') && !/^(none|0|0px)\s*(!important)?$/.test(d.value)));
      if (off && /:focus(?!-within)/.test(r.sel) && !replaced) finds.push(loc(f, off.line, `${r.sel.split('\n').pop().trim()}: outline ohne Ersatz`)); }
  }
  report('Q02', finds.length ? 'FEHLER' : 'OK', 'Sichtbarer Tastaturfokus', finds, 0);
}
{ // Q03 Reduzierte Bewegung
  const finds = [];
  for (const f of css) if (/@keyframes|animation\s*:|transition\s*:/.test(f.text) && !/prefers-reduced-motion/.test(f.text)) finds.push(`${f.rel}${f.inHtml ? ' (<style> bzw. style="")' : ''}  Bewegung ohne prefers-reduced-motion`);
  for (const f of landingJs) if (/requestAnimationFrame|\.animate\(|setInterval/.test(f.text) && !/reduced-motion|reduceMotion|reducedMotion|prefersReduced|\bstill\b/.test(f.text)) finds.push(`${f.rel}  animiert, prüft aber keine reduzierte Bewegung`);
  report('Q03', finds.length ? 'FEHLER' : 'OK', 'prefers-reduced-motion in jeder animierenden Datei', finds, 0);
}
{ // Q04 Keine fremden Server beim Laden
  const finds = [];
  const OWN = /^https?:\/\/(www\.)?siebwrite\.de\b/;
  for (const f of html) for (const m of f.text.matchAll(/<(script|link|img|iframe|source|video|audio|embed)\b[^>]*\b(?:src|href)="(https?:\/\/[^"]+)"/g)) if (!OWN.test(m[2]) && !/rel="(canonical|alternate)"/.test(m[0])) finds.push(loc(f, lineOf(f.text, m.index), `<${m[1]}> lädt ${m[2]}`));
  for (const f of css) for (const m of f.text.matchAll(/(url\(\s*['"]?|@import\s+['"])(https?:\/\/[^'")\s]+)/g)) if (!OWN.test(m[2])) finds.push(loc(f, lineOf(f.text, m.index), m[2]));
  for (const f of js) for (const s of jsStrings(f)) for (const m of s.text.matchAll(/https?:\/\/([\w.-]+)/g)) {
    const host = m[1];
    if (/^(www\.)?siebwrite\.de$|^www\.w3\.org$|^localhost$/.test(host)) continue;
    if (/(^|\/)(drive|cloud|sync)\.js$/.test(f.rel) && /(^|\.)google(apis)?\.com$/.test(host)) continue; // Google erst nach Anmelden (bestehende Ausnahme)
    finds.push(loc(f, s.line, host));
  }
  report('Q04', finds.length ? 'FEHLER' : 'OK', 'Keine Anfragen an fremde Hosts (Google nur nach Anmelden)', finds, 0);
}
{ // Q05 Gleiche ids in DE und EN
  // wie tests/handschrift.test.mjs: Landing und App. Ratgeber-Anker sind absichtlich übersetzt (#fragen / #questions).
  const PAIRS = [['index.html', 'en/index.html'], ['app/index.html', 'en/app/index.html']];
  const ids = (rel) => { const f = html.find((x) => x.rel === rel); return f ? new Set([...f.text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])) : null; };
  const finds = [];
  for (const [de, en] of PAIRS) { const a = ids(de), b = ids(en); if (!a || !b) { if (a || b) finds.push(`${a ? en : de} fehlt`); continue; } const onlyDe = [...a].filter((x) => !b.has(x)), onlyEn = [...b].filter((x) => !a.has(x)); if (onlyDe.length || onlyEn.length) finds.push(`${de} ↔ ${en}: nur DE [${onlyDe.join(', ')}], nur EN [${onlyEn.join(', ')}]`); }
  report('Q05', finds.length ? 'FEHLER' : 'OK', 'Gleiche ids in DE und EN', finds, 0);
}
{ // Q06 Sprache im html-Element
  const finds = [];
  for (const f of html) { const lang = f.text.match(/<html[^>]*\blang="([^"]+)"/)?.[1]; const want = isEn(f.rel) ? 'en' : 'de'; if (f.rel === '404.html') continue; if (!lang || !lang.startsWith(want)) finds.push(`${f.rel}  lang="${lang ?? ''}" statt ${want}`); }
  report('Q06', finds.length ? 'FEHLER' : 'OK', 'lang-Attribut passt zur Sprache', finds, 0);
}
{ // Q07 Ladegewicht
  const finds = [];
  const fontDir = join(ROOT, 'fonts');
  if (existsSync(fontDir)) { const woff = readdirSync(fontDir).filter((n) => n.endsWith('.woff2')); const latin = woff.filter((n) => /latin/.test(n) && !/latin-ext/.test(n)); const sum = (latin.length ? latin : woff).reduce((s, n) => s + statSync(join(fontDir, n)).size, 0); if (sum > 76_800) finds.push(`Schriften (latin) ${Math.round(sum / 1024)} KiB > 75 KiB`); }
  const land = ['index.html', 'landing/style.css', ...landingJs.map((f) => f.rel)].filter((r) => existsSync(join(ROOT, r))).reduce((s, r) => s + statSync(join(ROOT, r)).size, 0);
  if (land > 180_000) finds.push(`Landing HTML+CSS+JS ${Math.round(land / 1024)} KiB > 176 KiB (Stand Mondlicht)`);
  report('Q07', finds.length ? 'FEHLER' : 'OK', 'Ladegewicht: Schriften ≤ 75 KiB, Landing roh ≤ 176 KiB', finds, 0);
}

// ---------- Ausgabe ----------
const order = { FEHLER: 0, 'PRÜFEN': 1, OK: 2 };
let fail = 0;
console.log(`Siebwrite-Prüfung für ${ROOT}\n`);
for (const r of results.sort((a, b) => order[a.level] - order[b.level] || a.id.localeCompare(b.id))) {
  const level = r.finds.length === 0 ? 'OK' : r.level;
  if (level === 'FEHLER') fail++;
  console.log(`[${level.padEnd(6)}] ${r.id} ${r.title}: ${r.finds.length}`);
  for (const x of (ALLE ? r.finds : r.finds.slice(0, 8))) console.log(`           ${x}`);
  if (!ALLE && r.finds.length > 8) console.log(`           … ${r.finds.length - 8} weitere (--alle)`);
}
console.log(`\n${fail} Regel(n) mit FEHLER.`);
process.exit(fail ? 1 : 0);
