// Prüft, was Suchmaschinen und Chatbots lesen: strukturierte Daten, Canonical, Sitemap, llms.txt.
// Strukturierte Daten, die nicht zum sichtbaren Text passen, wertet Google als Täuschung.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { withFaq, FAQ_PAGES } from '../tools/structured-data.mjs';
import { pageList } from '../tools/version.mjs';

const ORIGIN = 'https://siebwrite.de/';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sitemap = read('sitemap.xml');
const LOCS = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const fileOf = (url) => `${url.slice(ORIGIN.length)}index.html`;
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const ldNodes = (html) => ldBlocks(html).map((b) => JSON.parse(b)).flatMap((b) => b['@graph'] ?? [b]);

test('Sitemap: jede Adresse gibt es als Seite, mit Canonical auf sich selbst und ohne noindex', () => {
  assert.ok(LOCS.length > 0);
  for (const url of LOCS) {
    const file = fileOf(url);
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${url}: ${file} fehlt`);
    const html = read(file);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${file}: Canonical auf ${url}`);
    assert.ok(!/name="robots" content="[^"]*noindex/.test(html), `${file}: steht in der Sitemap, aber auf noindex`);
  }
});

test('Sprachfassungen verweisen gegenseitig aufeinander (hreflang)', () => {
  for (const url of LOCS) {
    const html = read(fileOf(url));
    for (const [, , href] of html.matchAll(/<link rel="alternate" hreflang="(de|en)" href="([^"]+)">/g)) {
      if (href === url) continue;
      assert.ok(LOCS.includes(href), `${fileOf(url)}: ${href} steht nicht in der Sitemap`);
      assert.ok(read(fileOf(href)).includes(`href="${url}"`), `${href} verweist nicht zurück auf ${url}`);
    }
  }
});

test('Strukturierte Daten: gültiges JSON, FAQ wörtlich wie auf der Seite (sonst node tools/structured-data.mjs)', () => {
  for (const url of LOCS) {
    const file = fileOf(url);
    const html = read(file);
    ldNodes(html); // wirft bei kaputtem JSON
    assert.equal(withFaq(html), html, `${file}: FAQ in den strukturierten Daten ist nicht aktuell`);
  }
  for (const page of FAQ_PAGES) {
    const faq = ldNodes(read(page)).find((n) => n['@type'] === 'FAQPage');
    assert.ok(faq?.mainEntity?.length >= 3, `${page}: FAQPage mit mindestens drei Fragen`);
  }
});

test('Strukturierte Daten nennen keinen Personennamen (das Impressum bleibt aus der Suche)', () => {
  for (const url of LOCS) {
    for (const block of ldBlocks(read(fileOf(url)))) {
      assert.ok(!/Siebrecht|"@type":\s*"Person"/.test(block), `${url}: kein Name in den strukturierten Daten`);
    }
  }
});

test('llms.txt verlinkt nur Seiten, die es gibt', () => {
  const llms = read('llms.txt');
  assert.match(llms, /^# Siebwrite/);
  for (const [, url] of llms.matchAll(/\((https:\/\/siebwrite\.de\/[^)]*)\)/g)) {
    assert.ok(LOCS.includes(url), `llms.txt: ${url} steht nicht in der Sitemap`);
  }
});

test('Schule: Startseiten beantworten die Frage samt strukturierter Daten, der Arbeitsblatt-Dialog nennt keinen Chat', () => {
  for (const [page, question] of [['index.html', 'Darf ich das für die Schule nutzen?'], ['en/index.html', 'Can I use it for school?']]) {
    const faq = ldNodes(read(page)).find((n) => n['@type'] === 'FAQPage');
    const entry = faq.mainEntity.find((q) => q.name === question);
    assert.ok(entry, `${page}: Frage „${question}“ fehlt in den strukturierten Daten`);
    // Lernzettel ja, Handschriftpflicht erst fragen, Nachteilsausgleich mit der Schule, keine Unterschriften
    const want = page === 'index.html' ? [/Lernzettel/, /Lehrkraft/, /Nachteilsausgleich/, /Unterschriften/] : [/study notes/, /teacher/, /accommodations/, /sign/];
    for (const re of want) assert.match(entry.acceptedAnswer.text, re, `${page}: ${re}`);
  }
  for (const page of ['app/index.html', 'en/app/index.html']) {
    const dialog = read(page).match(/<dialog[^>]*id="paste-dialog"[\s\S]*?<\/dialog>/)[0];
    assert.doesNotMatch(dialog, /Chat|chat/, `${page}: Antworten einfügen schlägt einen Chat vor`);
  }
});

test('Datenschutz DE/EN: Kontakt per E-Mail, Speicherdauer der GitHub-Protokolle, Data Privacy Framework', () => {
  for (const [page, want] of [
    ['datenschutz/index.html', [/<h2>Kontakt per E-Mail<\/h2>/, /Art\. 6 Abs\. 1 lit\. f DSGVO\)\. Die Nachricht wird gelöscht, wenn deine Anfrage erledigt ist/, /feste Speicherdauer nennt GitHub/, /GitHub, Inc\. ist danach zertifiziert/, /Google LLC ist nach dem EU-US Data Privacy Framework zertifiziert/]],
    ['en/privacy/index.html', [/<h2>Contacting us by email<\/h2>/, /Art\. 6\(1\)\(f\) GDPR\)\. The message is deleted once your request is dealt with/, /no fixed retention period/, /GitHub, Inc\. is certified/, /Google LLC is certified under the EU-U\.S\. Data Privacy Framework/]],
  ]) {
    const html = read(page);
    for (const re of want) assert.match(html, re, `${page}: ${re}`);
  }
});

// „Stand: 17. Dezember 2026“, „As of 17 December 2026“, „Updated December 17, 2026“ → 2026-12-17
const MONTHS = [
  ['Januar', 'January'], ['Februar', 'February'], ['März', 'March'], ['April', 'April'], ['Mai', 'May'], ['Juni', 'June'],
  ['Juli', 'July'], ['August', 'August'], ['September', 'September'], ['Oktober', 'October'], ['November', 'November'], ['Dezember', 'December'],
];
function shownDate(html) {
  const text = html.match(/<p class="date">([^<]+)<\/p>/)?.[1];
  if (!text) return null;
  const month = (name) => String(MONTHS.findIndex((m) => m.includes(name)) + 1).padStart(2, '0');
  let m = text.match(/(\d{1,2})\.? (\p{L}+) (\d{4})/u);
  if (m) return `${m[3]}-${month(m[2])}-${m[1].padStart(2, '0')}`;
  m = text.match(/(\p{L}+) (\d{1,2}), (\d{4})/u);
  if (m) return `${m[3]}-${month(m[1])}-${m[2].padStart(2, '0')}`;
  throw new Error(`Datum nicht lesbar: ${text}`);
}

test('Stand auf der Seite, dateModified und lastmod in der Sitemap sind dasselbe Datum', () => {
  for (const url of LOCS) {
    const html = read(fileOf(url));
    const lastmod = sitemap.match(new RegExp(`<loc>${url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}</loc>\\s*<lastmod>([^<]+)</lastmod>`))?.[1];
    const shown = shownDate(html);
    if (shown) assert.equal(lastmod, shown, `${url}: Stand auf der Seite ${shown}, lastmod ${lastmod}`);
    for (const node of ldNodes(html)) {
      if (node.dateModified) assert.equal(node.dateModified, lastmod, `${url}: dateModified ${node.dateModified}, lastmod ${lastmod}`);
    }
  }
});

test('Vergleichstabelle im GoodNotes-Ratgeber: Spalte zum Text auf dem Gerät, Generatoren mit eigener Schrift, radierbare Tinte', () => {
  for (const [page, column, rows] of [
    ['goodnotes-text-in-handschrift/index.html', 'Text bleibt auf dem Gerät', ['Web-Generatoren mit deiner Schrift', 'Apps mit radierbarer Tinte, z. B. Penvy']],
    ['en/goodnotes-text-to-handwriting/index.html', 'Text stays on your device', ['Web generators that use your handwriting', 'Apps with erasable ink, such as Penvy']],
  ]) {
    const table = read(page).match(/<table class="compare">[\s\S]*?<\/table>/)[0];
    const head = [...table.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((m) => m[1]);
    assert.ok(head.includes(column), `${page}: Spalte „${column}“`);
    for (const row of table.match(/<tbody>[\s\S]*?<\/tbody>/)[0].match(/<tr[^>]*>[\s\S]*?<\/tr>/g)) {
      assert.equal((row.match(/<t[hd][ >]/g) ?? []).length, head.length, `${page}: Zeile mit falscher Spaltenzahl: ${row.slice(0, 80)}`);
    }
    for (const name of rows) assert.ok(table.includes(name), `${page}: Zeile „${name}“`);
    assert.match(read(page), /(Stand|As of) Dezember 2026|As of December 2026/, `${page}: Stand der Tabelle`);
  }
});

test('Linkvorschau: App, Startseiten und Ratgeber haben og:title, og:description, og:image und twitter:card', () => {
  const meta = (html, key) => html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`))?.[1];
  // Geteilte Links (Mitnehmen, Text-Link) führen in die App; die Ratgeber teilt man auch
  const pages = LOCS.filter((url) => !/datenschutz|privacy/.test(url));
  assert.ok(pages.includes(`${ORIGIN}app/`) && pages.includes(`${ORIGIN}en/app/`));
  for (const url of pages) {
    const file = fileOf(url);
    const html = read(file);
    for (const key of ['og:title', 'og:description', 'og:image', 'twitter:card']) assert.ok(meta(html, key), `${file}: ${key} fehlt`);
    assert.equal(meta(html, 'og:url'), url, `${file}: og:url`);
    assert.equal(meta(html, 'twitter:card'), 'summary_large_image', `${file}: twitter:card`);
    const image = meta(html, 'og:image');
    assert.ok(image.startsWith(ORIGIN), `${file}: og:image braucht eine volle Adresse`);
    assert.ok(existsSync(new URL(`../${image.slice(ORIGIN.length)}`, import.meta.url)), `${file}: ${image} gibt es nicht`);
    assert.equal(image.endsWith('og-en.png'), file.startsWith('en/'), `${file}: Vorschaubild in der Sprache der Seite`);
  }
});

test('Im Fuß jeder Seite steht der Link zum Quellcode auf GitHub, in der Sprache der Seite', async () => {
  const pages = (await pageList()).filter((p) => p !== '404.html' && !p.startsWith('tools/'));
  assert.ok(pages.length >= 14);
  for (const page of pages) {
    const foot = read(page).match(/<footer class="foot">[\s\S]*?<\/footer>/)?.[0] ?? '';
    const label = page.startsWith('en/') ? 'Source code on GitHub' : 'Quellcode auf GitHub';
    assert.match(foot, new RegExp(`<a (class="link" )?href="https://github\\.com/shinnight1/handschrift">${label}</a>`), `${page}: Link zum Quellcode im Fuß`);
  }
});

// Jeder Verweis einer Seite auf eine eigene Datei (Link, Bild, Stylesheet, Skript) führt zu etwas,
// das es gibt. Abgeschnittene Pfade landeten sonst erst auf der echten Seite in der 404.
test('Interne Links und Bilder jeder Seite zeigen auf Dateien, die es gibt', async () => {
  const pages = (await pageList()).filter((p) => !p.startsWith('tools/'));
  for (const page of pages) {
    const dir = new URL(`../${page}`, import.meta.url);
    for (const [, attr, ref] of read(page).matchAll(/\s(href|src)="([^"]*)"/g)) {
      if (!ref || /^(#|[a-z]+:|\/\/)/i.test(ref)) continue;
      const path = ref.replace(/[?#].*$/, '');
      if (!path) continue;
      const file = path.endsWith('/') ? `${path}index.html` : path;
      const target = file.startsWith('/') ? new URL(`..${file}`, import.meta.url) : new URL(file, dir); // 404.html: ab der Wurzel
      assert.ok(existsSync(target), `${page}: ${attr}="${ref}" zeigt ins Leere`);
    }
  }
});

// Bilder springen nicht beim Nachladen (CLS) und haben einen Alternativtext (leer nur als Schmuck)
test('Bilder auf den Seiten: Breite, Höhe und alt gesetzt', async () => {
  const pages = (await pageList()).filter((p) => !p.startsWith('tools/'));
  for (const page of pages) {
    for (const [tag] of read(page).matchAll(/<img\b[^>]*>/g)) {
      if (!/\ssrc="/.test(tag)) continue; // Kontobild, das erst nach dem Anmelden kommt
      assert.match(tag, /\swidth="\d+"/, `${page}: ${tag} ohne width`);
      assert.match(tag, /\sheight="\d+"/, `${page}: ${tag} ohne height`);
      assert.match(tag, /\salt="/, `${page}: ${tag} ohne alt`);
    }
  }
});

test('Arbeitsblatt: Ratgeber DE/EN mit vier Schritten, Vorher-Nachher-Bild, Beta und Schulfrage; Startseiten mit Abschnitt, Frage und featureList', () => {
  const llms = read('llms.txt');
  for (const [page, landing, guideHref, beta, school, feature] of [
    ['arbeitsblatt-ausfuellen-handschrift/index.html', 'index.html', 'arbeitsblatt-ausfuellen-handschrift/', 'In GoodNotes sind Arbeitsblätter noch Beta.', 'Darf ich ein so ausgefülltes Blatt abgeben?', /^Arbeitsblätter ausfüllen/],
    ['en/fill-in-worksheet-handwriting/index.html', 'en/index.html', 'fill-in-worksheet-handwriting/', 'In GoodNotes, worksheets are still beta.', 'Can I hand in a worksheet filled in like this?', /^Fill in worksheets/],
  ]) {
    const html = read(page);
    const url = `${ORIGIN}${page.replace(/index\.html$/, '')}`;
    assert.equal(html.match(/<ol class="howto">([\s\S]*?)<\/ol>/)[1].match(/<li>/g).length, 4, `${page}: vier Schritte`);
    const shots = html.match(/<div class="shots">[\s\S]*?<\/div>/)?.[0] ?? '';
    assert.equal(shots.match(/<img /g)?.length, 2, `${page}: Vorher und nachher`);
    assert.ok(html.includes(beta), `${page}: Beta-Hinweis`);
    const faq = ldNodes(html).find((n) => n['@type'] === 'FAQPage');
    assert.ok(faq.mainEntity.some((q) => q.name === school), `${page}: Frage zur Schule`);
    assert.ok(FAQ_PAGES.includes(page), `${page}: in FAQ_PAGES`);
    assert.ok(LOCS.includes(url), `${url} in der Sitemap`);
    assert.ok(llms.includes(`(${url})`), `${url} in llms.txt`);

    const home = read(landing);
    const section = home.match(/<section class="worksheet" id="arbeitsblatt"[\s\S]*?<\/section>/)?.[0] ?? '';
    assert.equal(section.match(/<img /g)?.length, 2, `${landing}: Abschnitt mit Vorher und nachher`);
    assert.ok(section.includes(`href="${guideHref}"`), `${landing}: Abschnitt verlinkt den Ratgeber`);
    const app = ldNodes(home).find((n) => n.featureList);
    assert.ok(app.featureList.some((f) => feature.test(f)), `${landing}: featureList nennt Arbeitsblätter`);
    const homeFaq = [...home.matchAll(/<details[^>]*>\s*<summary>([^<]*)<\/summary>\s*<p>([\s\S]*?)<\/p>/g)];
    assert.ok(homeFaq.some(([, , a]) => a.includes(`href="${guideHref}"`)), `${landing}: eine Frage verweist auf den Ratgeber`);
  }
});

// Jeder Ratgeber ist auffindbar: in Sitemap und llms.txt, mit FAQ in den strukturierten Daten und
// von der Startseite seiner Sprache aus verlinkt (Fuß). Die neuen nennen ihre Grenzen.
test('Ratgeber: in Sitemap, llms.txt und FAQ_PAGES, von der Startseite verlinkt; neue nennen ihre Grenzen', async () => {
  const llms = read('llms.txt');
  const guides = (await pageList()).filter((p) => read(p).includes('<main class="guide">'));
  assert.ok(guides.length >= 14, `nur ${guides.length} Ratgeber gefunden`);
  for (const page of guides) {
    const html = read(page);
    const url = `${ORIGIN}${page.replace(/index\.html$/, '')}`;
    assert.ok(LOCS.includes(url), `${url} fehlt in der Sitemap`);
    assert.ok(llms.includes(`(${url})`), `${url} fehlt in llms.txt`);
    if (html.includes('<details')) assert.ok(FAQ_PAGES.includes(page), `${page} fehlt in FAQ_PAGES`);
    const home = page.startsWith('en/') ? 'en/index.html' : 'index.html';
    const href = page.replace(/^en\//, '').replace(/index\.html$/, '');
    assert.ok(read(home).match(/<footer class="foot">[\s\S]*?<\/footer>/)[0].includes(`href="${href}"`), `${home}: Fuß verlinkt ${href} nicht`);
  }
  for (const [page, needles] of [
    ['text-in-handschrift-umwandeln/index.html', ['Word-Dateien, Bilder oder Schriftarten macht es nicht', 'Jeder Strich ist gleich dick']],
    ['en/text-to-handwriting/index.html', ['It doesn’t make Word files, images or fonts', 'Every stroke has the same width']],
    ['lernzettel-karteikarten-handschrift/index.html', ['Ein eigenes Format für Karteikarten hat Siebwrite noch nicht', 'Große Formeln wie Matrizen oder Wurzeln mit Strich über dem ganzen Ausdruck setzt Siebwrite nicht', 'Zählt ein Lernzettel aus Siebwrite als handgeschrieben?']],
    ['en/study-notes-flashcards-handwriting/index.html', ['Siebwrite doesn’t have its own flashcard format yet', 'doesn’t set large formulas such as matrices', 'Does a study sheet from Siebwrite count as handwritten?']],
    ['handschrift-ohne-schreiben/index.html', ['Eine Therapie oder einen Nachteilsausgleich ersetzt Siebwrite aber nicht', 'Ein Text aus Siebwrite ist nicht von Hand geschrieben', 'Ist Siebwrite ein anerkanntes Hilfsmittel?']],
    ['en/handwriting-when-writing-is-hard/index.html', ['Siebwrite doesn’t replace therapy or school accommodations', 'A text from Siebwrite isn’t handwritten', 'Is Siebwrite an approved aid?']],
  ]) {
    const html = read(page);
    for (const needle of needles) assert.ok(html.includes(needle), `${page}: „${needle}“ fehlt`);
  }
});
