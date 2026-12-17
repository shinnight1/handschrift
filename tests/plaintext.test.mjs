// Text aus Chatbots (src/plaintext.js): Markdown aufräumen wie im Textfeld, im Text-Link, auf
// Arbeitsblättern und in agent/. Dazu der Einzug, den layout.js aus Leerzeichen am Zeilenanfang macht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripMarkdown, plainText } from '../src/plaintext.js';
import { layoutText, FORMATS } from '../src/layout.js';
import { glyphTable } from '../src/profile.js';
import { FIRST_PASS } from '../src/charset.js';
import { readTextLink, textLink } from '../src/textlink.js';
import { makeHandwriting } from '../agent/make.mjs';
import { fileBase } from '../src/compose.js';
import { escapeMarkup, markupPlain } from '../src/markup.js';

const CHAT = [
  '## Zusammenfassung',
  '',
  '**Photosynthese** ist der Prozess, bei dem Pflanzen:',
  '- Licht in *Energie* umwandeln',
  '- CO2 aufnehmen',
  '',
  '### Schritte',
  '1. **Lichtreaktion**: in den [Thylakoiden](https://de.wikipedia.org/wiki/Thylakoid)',
  '   - braucht Licht',
  '2. __Calvin-Zyklus__',
  '',
  '---',
  '',
  '> Merke: `ATP` ist die Währung der Zelle.',
].join('\n');

test('Chat-Text: Überschriften bleiben, fett, kursiv, Listen, Links, Zitat und Trennlinie fallen weg', () => {
  const r = stripMarkdown(CHAT);
  assert.equal(r.changed, true);
  assert.equal(r.text, [
    '## Zusammenfassung',
    '',
    'Photosynthese ist der Prozess, bei dem Pflanzen:',
    '– Licht in Energie umwandeln',
    '– CO2 aufnehmen',
    '',
    '### Schritte',
    '1. Lichtreaktion: in den Thylakoiden',
    '   – braucht Licht',
    '2. Calvin-Zyklus',
    '',
    'Merke: ATP ist die Währung der Zelle.',
  ].join('\n'));
  assert.equal(stripMarkdown(r.text).changed, false, 'zweimal aufräumen ändert nichts mehr');
  // Auf Arbeitsblättern ohne Überschriften
  assert.match(stripMarkdown(CHAT, { headings: false }).text, /^Zusammenfassung\n/);
});

test('Chat-Text: Tabellen, Code, Aufgabenlisten, Aufzählungszeichen aus Word und Emoji', () => {
  assert.equal(plainText('| Begriff | Bedeutung |\n|---|:---:|\n| **ATP** | Energie |\n| a \\| b | c |\n\nDanach'),
    'Begriff – Bedeutung\nATP – Energie\na | b – c\n\nDanach');
  assert.equal(plainText('```python\nprint("**x**")\n# kein Titel\n```\n\nText'), 'print("**x**")\n\\# kein Titel\n\nText', 'Code bleibt, wie er ist, auch kein Titel');
  assert.equal(plainText('Mit `a*b*c` und \\*Stern\\*'), 'Mit a*b*c und *Stern*');
  assert.equal(plainText('- [ ] Milch\n- [x] Brot'), '– Milch\n– Brot');
  assert.equal(plainText('• eins\n◦ zwei\n🔹 drei\n▪️ vier'), '– eins\n– zwei\n– drei\n– vier');
  assert.equal(plainText('Titel\n=====\n\nText<br>neu mit <b>fett</b>'), '# Titel\n\nText\nneu mit fett');
  assert.equal(plainText('Siehe ![Bild](a.png) und <https://siebwrite.de>.\n\n[1]: https://example.org'), 'Siehe Bild und https://siebwrite.de.\n');
  assert.equal(plainText('***beides*** und ~~gestrichen~~ und _schräg_'), 'beides und ~~gestrichen~~ und schräg');
  assert.equal(plainText('\t- Tab-Einzug\n    * vier Leerzeichen'), '\t– Tab-Einzug\n    – vier Leerzeichen', 'Einzug bleibt');
});

test('Chat-Text: Was kein Markdown ist, bleibt stehen', () => {
  for (const text of [
    'Hallo Welt, das ist ein Test meiner Handschrift.',
    'C# und F#, #1 Hit, #hashtag',
    '2 * 3 = 6, 2*3*4 und Größe*Breite*Höhe',
    'snake_case, a_b_c@x.de und die Lücke ____ hier, _ _ _',
    'Datum: __.__.____\nBeginn: __:__ Uhr, Ende __-__, am __/__/____',
    '__init__.py und _config_.yaml, Dateien *.* und *.txt',
    'Pfad \\\\server\\share und C:\\Users\\_alt\\x',
    'LaTeX \\(x^2\\) und \\(a+b\\)',
    'Fußnote* und * * * zwischen zwei Abschnitten',
    '+ Vorteil\n1. Mai\n1) erstens\na) zweitens',
    '[Name]: Max\n[Hinweis] (Seite 3)',
    'Zeile eins\r\nZeile zwei',
    '',
  ]) {
    const r = stripMarkdown(text);
    assert.equal(r.changed, false, text);
    assert.equal(r.text, text.replace(/\r\n/g, '\n'));
  }
});

// Eigene Handschrift zum Testen: jedes Zeichen des ersten Durchgangs ein Strich.
const table = () => glyphTable({ cells: Object.fromEntries(FIRST_PASS.map((_, i) => [i, [[[0.1, -0.05], [0.25, -0.3], [0.4, 0]]]])) });
const firstX = (text, natural = 0) => layoutText(text, table(), { format: FORMATS.a4, natural }).pages[0].strokes[0].points[0][0];

test('Einzug: Leerzeichen und Tabs am Zeilenanfang rücken den ganzen Absatz ein', () => {
  const none = firstX('Punkt');
  const two = firstX('  Punkt');
  const four = firstX('    Punkt');
  assert.ok(two > none + 1 && four > two + 1, `0/2/4 Leerzeichen: ${none} ${two} ${four}`);
  assert.equal(firstX('\tPunkt'), four, 'ein Tab zählt vier Leerzeichen');
  // Unterpunkte bleiben eingerückt; die zweite Zeile eines langen Unterpunkts hängt unter seinem
  // Text, nicht unter dem Strich (R30)
  const layout = layoutText(`– oben\n   – ${'unten '.repeat(40)}`, table(), { format: FORMATS.a4, natural: 0 });
  const starts = [];
  for (const st of layout.pages[0].strokes) {
    const [x, y] = st.points[0];
    const line = starts.find((s) => Math.abs(s.y - y) < 10);
    if (!line) starts.push({ x, y });
    else line.x = Math.min(line.x, x);
  }
  assert.ok(starts.length >= 3, `${starts.length} Zeilen`);
  assert.ok(starts[1].x > starts[0].x + 3 && starts[2].x > starts[1].x + 3, JSON.stringify(starts.slice(0, 3)));
  // Ein riesiger Einzug nimmt höchstens 40 % der Zeile
  assert.ok(firstX(`${' '.repeat(500)}x`) < FORMATS.a4.width * 0.6);
});

test('Text-Link und Agent räumen Markdown genauso auf, Rückweg über raw', async () => {
  const link = readTextLink(`#text=${encodeURIComponent('## Titel\n- **eins**')}`);
  assert.equal(link.text, '## Titel\n– eins', 'die Überschrift zeichnet Siebwrite');
  assert.equal(link.raw, '## Titel\n- **eins**', 'so stand es im Link');
  assert.equal(readTextLink('#text=Ohne%20Markdown').raw, undefined);

  const r = await makeHandwriting({ text: CHAT, hand: 'print' });
  assert.equal(r.markdownRemoved, true);
  assert.deepEqual(r.missing.filter((c) => '#*`>|'.includes(c)), [], 'nichts von Markdown fehlt');
  assert.equal(readTextLink(r.link.slice(r.link.indexOf('#'))).text, plainText(CHAT), 'Link trägt den aufgeräumten Text');
  const kept = await makeHandwriting({ text: '## Titel', hand: 'print', keepMarkdown: true });
  assert.equal(kept.markdownRemoved, false);
  const keptText = readTextLink(kept.link.slice(kept.link.indexOf('#'))).text;
  assert.equal(keptText, '\\## Titel', 'auch die App schreibt es wörtlich');
  assert.equal(markupPlain(keptText), '## Titel');
  await assert.rejects(makeHandwriting({ text: '---\n\n```\n```', hand: 'print' }), /empty/);
  assert.equal(textLink({ text: plainText('**fett**') }), 'https://siebwrite.de/app/#text=fett');
});

test('Wörtlich gewollt: keep_markdown kommt auch über den Link an', async () => {
  const text = 'C# ist toll\n# 1 Platz für **Anna**';
  const link = textLink({ text, keepMarkdown: true });
  assert.match(link, /&markdown=keep$/);
  const read = readTextLink(link.slice(link.indexOf('#')));
  assert.equal(read.text, escapeMarkup(text), 'die App räumt nicht auf');
  assert.equal(markupPlain(read.text), text, 'und schreibt das # wörtlich');
  assert.equal(read.raw, undefined);
  assert.equal(textLink({ text: 'Ohne Markdown', keepMarkdown: true }), 'https://siebwrite.de/app/#text=Ohne%20Markdown', 'nur wenn nötig');
  // auch von Hand gebaut, auf Deutsch; ein unbekannter Wert wird gemeldet
  assert.equal(readTextLink('#text=%23%20Titel&markdown=behalten').text, '\\# Titel');
  assert.equal(readTextLink('#text=%23%20Titel&markdown=nein').text, '# Titel');
  assert.deepEqual(readTextLink('#text=%23%20Titel&markdown=vielleicht').invalid, { markdown: 'vielleicht' });

  const kept = await makeHandwriting({ text, hand: 'print', keepMarkdown: true });
  assert.equal(readTextLink(kept.link.slice(kept.link.indexOf('#'))).text, escapeMarkup(text));
});

test('Dateiname aus einer Liste: der Gedankenstrich zählt nicht als Wort, kein doppeltes Leerzeichen', () => {
  assert.equal(fileBase(plainText('## Titel\n\n- **eins**\n- zwei'), 'Handschrift'), 'Handschrift - Titel eins zwei');
  assert.equal(fileBase('🎄 – Frohes Fest', 'Handwriting'), 'Handwriting - Frohes Fest');
  assert.equal(fileBase('– 🎄', 'Handschrift'), 'Handschrift');
  // Marken der Ausrichtung und „---“ (R45) stehen nicht im Namen, Bindestriche im Wort schon
  assert.equal(fileBase('->Frohe Weihnachten<-\nLiebe Oma', 'Handschrift'), 'Handschrift - Frohe Weihnachten Liebe');
  assert.equal(fileBase('---\n->E-Mail an Tom->', 'Handschrift'), 'Handschrift - E-Mail an Tom');
});

test('Antworten einfügen: Lücken für Datum und Uhrzeit bleiben', async () => {
  const { splitAnswers } = await import('../src/worksheet.js');
  assert.deepEqual(splitAnswers('1. Datum: __.__.____\n2. Beginn: __:__ Uhr', 2), ['Datum: __.__.____', 'Beginn: __:__ Uhr']);
  assert.deepEqual(splitAnswers('1. **__init__.py**\n2. __fertig__', 2), ['__init__.py', 'fertig']);
});
