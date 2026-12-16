// Text per Link: siebwrite.de/app/#text=…&hand=cursive&paper=lined&ink=blau&format=a4
// So schicken Chatbots und KI-Agenten Text in die App (Seite /ki/). Gesetzt wird mit der
// Handschrift, die auf dem Gerät gespeichert ist, oder mit der genannten fertigen. Alles
// steht hinter dem "#": diesen Teil schickt der Browser nie an den Server.
// Werte wie in compose.js pickSettings(), dazu gängige andere Namen (blue, squared …).

import { pickSettings } from './compose.js?v=4320bd74';
import { stripMarkdown } from './plaintext.js?v=57467da8';

const SITE = 'https://siebwrite.de/';

const KEYS = new Set(['text', 'hand', 'paper', 'ink', 'format', 'markdown']);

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

// Teile "name=wert" hinter dem "#". Von Hand gebaute Links (Chatbots) vergessen gern, ein "&"
// im Text zu kodieren: Was nach "text=" kommt und nicht wie ein bekannter Teil aussieht,
// gehört deshalb noch zum Text.
function linkParts(query) {
  const raw = {};
  let last = null;
  for (const part of query.split('&')) {
    if (!part) continue; // "&&" oder "&" am Ende
    const eq = part.indexOf('=');
    const key = eq > 0 ? decode(part.slice(0, eq)).trim().toLowerCase() : '';
    if (KEYS.has(key)) {
      raw[key] = part.slice(eq + 1);
      last = key;
    } else if (last === 'text') {
      raw.text += `&${part}`;
    }
  }
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, decode(v)]));
}

// Text aus fremden Links (Text- und Mitnehmen-Link) höchstens so lang, etwa 20 Seiten. Der Text wird
// gespeichert und bei jedem Start neu gesetzt: Ein riesiger Text brächte die App sonst immer
// wieder zum Absturz (der Satz braucht einige MB Speicher je KB Text).
const MAX_LINK_TEXT = 20000;
const capText = (text) => (text.length > MAX_LINK_TEXT ? { text: text.slice(0, MAX_LINK_TEXT), cut: true } : { text });

// { text, settings, cut, raw, invalid } oder null, wenn kein Text drinsteht. Markdown aus dem
// Chat räumt plaintext.js auf (außer bei markdown=keep); raw ist dann der Text, wie er im Link
// stand. Unbrauchbare Werte fallen weg und stehen in invalid ({hand: 'Comic'}), damit die App
// sie melden kann.
function readTextLink(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#') || hash.startsWith('#gn')) return null;
  const parts = linkParts(hash.slice(1));
  if (parts.text === undefined) return null;
  const { text, cut } = capText(parts.text.replace(/\r\n?/g, '\n'));
  const mdWish = parts.markdown?.trim() ?? '';
  const md = KEEP_MARKDOWN.test(mdWish) ? { text, changed: false } : stripMarkdown(text);
  const { settings, invalid } = pickSettings(parts);
  if (mdWish && !KEEP_MARKDOWN.test(mdWish) && !STRIP_MARKDOWN.test(mdWish)) invalid.push('markdown');
  return {
    text: md.text,
    ...(md.changed ? { raw: text } : {}),
    ...(cut ? { cut } : {}),
    settings,
    ...(invalid.length ? { invalid: Object.fromEntries(invalid.map((k) => [k, parts[k]])) } : {}),
  };
}

// Satzzeichen am Ende eines Links zählen Chat-Programme nicht zur Adresse (GitHub-Markdown, viele
// Messenger): „…Weihnachten.“ käme ohne Punkt an. Kodiert bleibt er dran. Andere Satzzeichen
// kodiert URLSearchParams schon; nur . * _ (und -) lässt es stehen.
const keepEnd = (query) => query.replace(/[.*_]+$/, (m) => [...m].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).join(''));

/**
 * Link auf die App mit Text und Einstellungen.
 * @param {object} o  text, dazu wahlweise hand, paper, ink, format; lang 'de' oder 'en';
 *   keepMarkdown: Markdown im Text soll stehen bleiben (sonst räumt die App es auf)
 */
function textLink({ text, lang = 'de', keepMarkdown = false, ...choices }, site = SITE) {
  const params = new URLSearchParams({ text: String(text) });
  for (const [k, v] of Object.entries(pickSettings(choices).settings)) params.set(k, v);
  if (keepMarkdown && stripMarkdown(String(text)).changed) params.set('markdown', 'keep');
  // Leerzeichen als %20 statt "+": so liest jeder den Link richtig, auch von Hand gebaut.
  return `${site}${lang === 'en' ? 'en/app/' : 'app/'}#${keepEnd(params.toString().replace(/\+/g, '%20'))}`;
}

export { readTextLink, textLink, capText, MAX_LINK_TEXT };
