// Text per Link: siebwrite.de/app/#text=…&hand=cursive&paper=lined&ink=blau&format=a4&seed=1
// So schicken Chatbots und KI-Agenten Text in die App (Seite /ki/). Gesetzt wird mit der
// Handschrift, die auf dem Gerät gespeichert ist, oder mit der genannten fertigen. Alles
// steht hinter dem "#": diesen Teil schickt der Browser nie an den Server. seed ist die Mischung
// („Neu mischen“, agent/ --seed): Mit ihr zeigt die App dieselben Varianten wie die Datei des
// Agenten. Ohne seed bleibt die eigene Mischung; ältere Links setzen deshalb anders, gehen aber.
// Werte wie in compose.js pickSettings(), dazu gängige andere Namen (blue, squared …).

import { pickSettings } from './compose.js?v=752b0a4b';
import { stripMarkdown } from './plaintext.js?v=2cc8939a';
import { escapeMarkup } from './markup.js?v=2b9b1444';

const SITE = 'https://siebwrite.de/';

const KEYS = new Set(['text', 'hand', 'paper', 'ink', 'format', 'markdown', 'seed']);

// markdown=keep: # * usw. stehen lassen (agent/ mit keep_markdown). Sonst räumt die App auf.
const KEEP_MARKDOWN = /^(?:keep|behalten|raw|roh|literal|wörtlich|woertlich|1|true|yes|ja|on)$/i;
const STRIP_MARKDOWN = /^(?:strip|clean|entfernen|aufräumen|aufraeumen|0|false|no|nein|off)$/i;

// Prozent-Kodierung lesen. "+" ist nur dann ein Leerzeichen (Formular-Kodierung), wenn der Wert
// sonst keine Leerzeichen kennt; Chatbots kodieren Leerzeichen als %20 und lassen "+" stehen,
// und „2+3=5“ soll nicht als „2 3=5“ ankommen. Kaputte Stellen bleiben stehen, statt den
// ganzen Text zu verwerfen.
function decode(s) {
  const plus = /%20| /i.test(s) ? s : s.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(plus);
  } catch {
    return plus.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
      try { return decodeURIComponent(run); } catch { return run; }
    });
  }
}

// Namen der Teile, wie Chatbots sie auch schreiben: deutsch wie in der App (Handschrift, Papier,
// Farbe, Format) oder mit anderen englischen Wörtern. Leerzeichen und _ zählen als -.
const KEY_ALIASES = {
  handschrift: 'hand', schrift: 'hand', schriftart: 'hand', handwriting: 'hand', font: 'hand',
  papier: 'paper', lineatur: 'paper', ruling: 'paper',
  farbe: 'ink', tinte: 'ink', stiftfarbe: 'ink', color: 'ink', colour: 'ink',
  seitenformat: 'format', papierformat: 'format', 'page-size': 'format', pagesize: 'format',
};

// Mischung als ganze Zahl wie in compose.js (cleanSettings rundet), sonst null
// Mischung (seed): eine Zahl in Ziffern, wie Menschen sie schreiben („42“, „-3“, „1.5“ wird 2).
// Number() verstünde auch „1e3“ oder „0x10“; die gelten hier nicht, auch nicht im Agenten-Paket
// (agent/), damit Datei und Link nie verschiedene Mischungen zeigen.
const readSeed = (v) => {
  const t = String(v ?? '').trim();
  return /^[+-]?\d+(?:\.\d+)?$/.test(t) && Number.isFinite(Number(t)) ? Math.round(Number(t)) : null;
};
const keyOf = (name) => {
  const k = name.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (KEYS.has(k)) return k;
  return Object.hasOwn(KEY_ALIASES, k) ? KEY_ALIASES[k] : null;
};

// Sieht aus wie ein Teil „name=wert“, den die App nicht kennt (etwa „&stift=rot“), und nicht
// wie Text mit einem „&“ darin: ein Wort als Name, ein kurzer Wert in einer Zeile.
const looksLikePart = (name, value) => /^[\p{L}][\p{L}\p{N}_-]{0,19}$/u.test(name) && value.length <= 40 && !/\n/.test(value);

// Teile "name=wert" hinter dem "#": {parts, unknown}. Von Hand gebaute Links (Chatbots)
// vergessen gern, ein "&" im Text zu kodieren: Was nach "text=" kommt und nicht wie ein Teil
// aussieht, gehört deshalb noch zum Text („Tom & Jerry“). Teile, die die App nicht kennt,
// landen in unknown ({stift: 'rot'}), damit sie sie melden kann, statt sie still mitzuschreiben.
function linkParts(query) {
  const raw = {};
  const unknown = {};
  let last = null;
  for (const part of query.split('&')) {
    if (!part) continue; // "&&" oder "&" am Ende
    const eq = part.indexOf('=');
    const name = eq > 0 ? decode(part.slice(0, eq)) : '';
    const key = name && keyOf(name);
    if (key) {
      raw[key] = part.slice(eq + 1);
      last = key;
    } else if (name && looksLikePart(name, decode(part.slice(eq + 1)))) {
      unknown[name] = decode(part.slice(eq + 1));
    } else if (last === 'text') {
      raw.text += `&${part}`;
    }
  }
  return { parts: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, decode(v)])), unknown };
}

// Text aus fremden Links (Text- und Mitnehmen-Link) höchstens so lang, etwa 20 Seiten. Der Text wird
// gespeichert und bei jedem Start neu gesetzt: Ein riesiger Text brächte die App sonst immer
// wieder zum Absturz (der Satz braucht einige MB Speicher je KB Text).
const MAX_LINK_TEXT = 20000;
const capText = (text) => (text.length > MAX_LINK_TEXT ? { text: text.slice(0, MAX_LINK_TEXT), cut: true } : { text });

// { text, settings, cut, raw, invalid, unknown } oder null, wenn kein Text drinsteht. Markdown
// aus dem Chat räumt plaintext.js auf; raw ist dann der Text, wie er im Link stand. Mit
// markdown=keep steht alles wörtlich da: „\“ vor allem, was sonst Auszeichnung wäre (markup.js).
// Unbrauchbare Werte fallen weg und stehen in invalid ({hand: 'Comic'}), Teile mit unbekanntem
// Namen in unknown ({stift: 'rot'}), damit die App beides melden kann.
function readTextLink(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#') || hash.startsWith('#gn')) return null;
  const { parts, unknown } = linkParts(hash.slice(1));
  if (parts.text === undefined) return null;
  const { text, cut } = capText(parts.text.replace(/\r\n?/g, '\n'));
  const mdWish = parts.markdown?.trim() ?? '';
  const md = KEEP_MARKDOWN.test(mdWish) ? { text: escapeMarkup(text), changed: false } : stripMarkdown(text);
  const { settings, invalid } = pickSettings(parts);
  if (mdWish && !KEEP_MARKDOWN.test(mdWish) && !STRIP_MARKDOWN.test(mdWish)) invalid.push('markdown');
  if (parts.seed !== undefined && parts.seed.trim() !== '') {
    const seed = readSeed(parts.seed);
    if (seed === null) invalid.push('seed');
    else settings.seed = seed;
  }
  return {
    text: md.text,
    ...(md.changed ? { raw: text } : {}),
    ...(cut ? { cut } : {}),
    settings,
    ...(invalid.length ? { invalid: Object.fromEntries(invalid.map((k) => [k, parts[k]])) } : {}),
    ...(Object.keys(unknown).length ? { unknown } : {}),
  };
}

// Satzzeichen am Ende eines Links zählen Chat-Programme nicht zur Adresse (GitHub-Markdown, viele
// Messenger): „…Weihnachten.“ käme ohne Punkt an. Kodiert bleibt er dran. Andere Satzzeichen
// kodiert URLSearchParams schon; nur . * _ (und -) lässt es stehen.
const keepEnd = (query) => query.replace(/[.*_]+$/, (m) => [...m].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).join(''));

/**
 * Link auf die App mit Text und Einstellungen.
 * @param {object} o  text, dazu wahlweise hand, paper, ink, format, seed (Mischung, ganze Zahl);
 *   lang 'de' oder 'en'; keepMarkdown: Markdown im Text soll stehen bleiben (sonst räumt die App es auf)
 */
function textLink({ text, lang = 'de', keepMarkdown = false, seed, ...choices }, site = SITE) {
  const params = new URLSearchParams({ text: String(text) });
  for (const [k, v] of Object.entries(pickSettings(choices).settings)) params.set(k, v);
  if (readSeed(seed) !== null) params.set('seed', readSeed(seed));
  if (keepMarkdown && (stripMarkdown(String(text)).changed || escapeMarkup(String(text)) !== String(text))) params.set('markdown', 'keep');
  // Leerzeichen als %20 statt "+": so liest jeder den Link richtig, auch von Hand gebaut.
  return `${site}${lang === 'en' ? 'en/app/' : 'app/'}#${keepEnd(params.toString().replace(/\+/g, '%20'))}`;
}

export { readTextLink, textLink, readSeed, capText, MAX_LINK_TEXT };
