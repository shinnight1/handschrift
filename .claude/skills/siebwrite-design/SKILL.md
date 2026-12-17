---
name: siebwrite-design
description: Regeln gegen den KI-Einheitslook und Qualitätsboden für Siebwrite. Laden bei jeder Änderung an Gestaltung oder sichtbaren Texten von Siebwrite (HTML, CSS, Landing-Skripte, i18n-Texte, Icons, Vorschaubilder, 404, Texte für Agenten wie agent/SKILL.md und llms.txt), auf Deutsch und Englisch, auch bei kleinen Korrekturen.
---

# Siebwrite gestalten und texten, ohne nach KI auszusehen

Siebwrite (siebwrite.de) setzt getippten Text in der eigenen Handschrift und exportiert radierbare Striche für GoodNotes und PDF. Zielgruppe: Schüler und Studierende mit iPad und GoodNotes, dazu Eltern und Lehrkräfte. Reines HTML, CSS und ES-Module, kein Build, GitHub Pages, keine fremden Server.

Die Seite wird von KI gebaut. Ohne Gegensteuer landet sie bei den Standardgriffen, die Besucher als „generiert“ erkennen. Diese Datei sagt, welche Griffe verboten sind, was die Qualität schützt und wie du prüfst. Ausführliche Fassung mit Belegen, Vorher/Nachher-Texten und Maßnahmenliste: `regeln.md` im selben Ordner.

## Vorrang

1. Was der Besitzer ausdrücklich festgelegt hat (Mondlicht: Nacht, Papier, Tinte, Gold als „jetzt / gewählt“). Anthropic: „the brief's own words always win“ (Quelle 1).
2. Die Qualitäts-Leitplanken unten.
3. Die Regeln dieser Datei.
4. Geschmack.

Kollidiert eine Regel mit 1 oder 2, gewinnt 1 oder 2. Halte die Abweichung in `ds/README.md` fest.

## Haltung

- **Die Kombination ist das Signal.** Ein einzelnes Merkmal ist selten schlimm, fünf zusammen sind eine Vorlage („Judge combinations, not single hits“, Quelle 6).
- **Weglassen vor Neubauen.** Fast jede Verbesserung hier streicht etwas.
- **Kein neuer Standard.** Ersetze ein verbotenes Muster nie durch den nächsten Reflex: kein Creme-Papier-Look statt Nacht, kein Korn, keine Collage, keine Handschrift als Display-Schrift, keine „geschmackvolle“ Lieblingsschrift für alles (Quellen 6, 7).
- **Eine kühne Sache pro Seite.** „Spend your boldness in one place.“ (Quelle 1) Bei Siebwrite ist das die Handschrift auf dem Papier. Alles drumherum bleibt ruhig.
- Leitbild: Nachts am Schreibtisch, das Blatt mit deiner Handschrift ist das Hellste im Raum. Licht entsteht durch Helligkeitsstufen (Himmel, Glas, Papier), nicht durch Verläufe und Schein.

## Ablauf bei jeder Änderung

1. `ds/README.md` (Markenbuch) und diese Datei lesen. Betroffene Regel-Kennungen notieren.
2. Plan in wenigen Zeilen: was sich ändert, welche Tokens, welche Texte (DE und EN).
3. Gegenprobe: Würdest du das für jede ähnliche Seite genauso machen? Wenn ja, ist es ein Standardgriff. Ändern oder begründen (Quelle 1: „work through a similar prompt to see if you arrive somewhere similar“).
4. Bauen. DE und EN zusammen ändern, Element-ids gleich lassen. Jeder sichtbare Text der App läuft über `tr()` mit englischem Eintrag in `src/i18n.js`. Nach Änderungen an Modulen oder Stylesheets `node tools/version.mjs` (Inhalts-Hashes `?v=`), nach Änderungen an Modulen, die `agent/` nutzt, `node tools/build-agent.mjs`.
5. Prüfen:
   ```
   node .claude/skills/siebwrite-design/pruefen.mjs        # 0 FEHLER, PRÜFEN ansehen
   node --test                                              # ids, Übersetzungen, FAQ-JSON-LD, mit Playwright auch die Browser-Tests
   npm run test:e2e                                         # nur die Browser-Tests, u. a. keine Anfrage nach draußen
   ```
   Nach FAQ-Änderungen vorher `node tools/structured-data.mjs`. Die Prüfung läuft auch in CI (`.github/workflows/test.yml`, Schritt „Gestaltungsregeln“ im Job `node --test`) und bricht bei einem FEHLER ab.
6. Ansehen: Screenshots 390 × 844, 820 × 1180, 1024 × 1366, 1440 × 900, DE und EN; einmal ohne JavaScript, einmal mit `prefers-reduced-motion: reduce`; einmal mit Tab durch die Seite.
7. Entscheidung in `ds/README.md` festhalten: was, warum, welche Regel, welche Ausnahme.

## Qualitäts-Leitplanken (nie verletzen)

- Kontrast Text ≥ 4,5:1, große Schrift und Bedienelemente ≥ 3:1. Verbotene Paare aus dem Markenbuch bleiben verboten (Mondgold auf Papier, Tinte auf Nacht).
- Ziele ≥ 44 × 44 px. Fokus immer sichtbar; der goldene Fokusring bleibt.
- Reduzierte Bewegung in jeder animierenden Datei. Was sich von selbst länger als 5 s bewegt, braucht einen Schalter zum Anhalten (WCAG 2.2.2, Stufe A).
- Keine fremden Server. Schriften selbst gehostet. Google nur nach Anmelden (`drive.js`, `cloud.js`, `sync.js`).
- Gleiche Element-ids in DE und EN (Landing, App). Ratgeber-Anker sind absichtlich übersetzt.
- Ladegewicht: Schriften latin ≤ 75 KiB, Landing roh ≤ 176 KiB. Neue Schrift nur, wenn eine andere dafür geht; Lizenz OFL, Copyright-Vermerk und Lizenztext in `fonts/LICENSE.txt`, Eintrag in `THIRD_PARTY_NOTICES.md` (Abschnitt „Schriften der Seite“), Name in beiden Datenschutzseiten.
- Inhalt ohne JavaScript vollständig; CLS ≤ 0,1 und LCP ≤ 2,5 s gedrosselt.
- Zoom nie sperren; Toasts mit `aria-live="polite"`.
- Kein Manifest im Standalone-Modus und kein `apple-mobile-web-app-capable`, bevor auf dem iPad geprüft ist, dass die Handschrift aus Safari dort sichtbar bleibt.

## Gestaltung: nicht so, sondern so

Kennungen wie in `pruefen.mjs` und `regeln.md`.

| Nicht | Stattdessen | ID |
|---|---|---|
| Schein: `text-shadow` mit Unschärfe, farbiger oder heller Halo, `--glow-*`-Tokens | dunkle, physische Schatten (Papier, Tastenkante); Fokus als `outline` | G01 |
| `radial-` und `conic-gradient` als Lichtkegel, Waschung, Glanzkugel, Cursor-Glanzlicht | flache Flächen; Helligkeit über Stufen Himmel, Glas, Papier. Erlaubt: Farbrad, Linien- und Karo-Papier (`/* erlaubt: Grund */`) | G02 |
| Glas auf Hero-Eingabe, Tags, Karten | Glas nur Kopfleiste, Dialog, Toast, schwebende Leiste (Landing ≤ 1, App ≤ 5) | G03 |
| Korn- oder Rauschebene über der Seite | nichts | G04 |
| Endlos-Animation (Schimmer, Atmen, Halo, Orbit, Sternschnuppen) | Bewegung nur als Antwort auf Handlung; echtes Warten mit Statustext darf pulsieren; alles andere stoppt nach ≤ 5 s | G05, G26 |
| Einblenden auf jedem Abschnitt, Karten heben sich beim Hover | höchstens ein Einblenden pro Seite (Demo-Blatt), Inhalt ohne JS sichtbar | G06, G27 |
| Feder mit Überschwingen | Ease-out ≤ 300 ms; nie `transition: all` | G07 |
| Versalien, Kapitälchen, Sperrung > 0,05 em bei Labels, Navi, Tags, Tabellenköpfen | Satzschreibung in der Textschrift | G08 |
| Mono für Labels oder Sätze | Mono nur für Zahlen, Code, Dateinamen, Tasten | G09 |
| Schrift unter 11 px; Namen von Händen und Papieren klein | Namen ≥ 13 px, Fließtext ≥ 16 px | G10 |
| drei oder mehr Satzschriften; Display-Schrift von einer Sättigungsliste (Instrument Serif, Playfair, Fraunces, DM Serif, Cormorant, Newsreader, Space Grotesk …) | höchstens zwei Familien, die Handschrift zählt als Produktausgabe nicht mit. Display-Schrift durch Rendern von 2–3 Kandidaten mit echtem Text wählen, Grund aufschreiben. Name, Ruf oder Themenbezug sind kein Grund. | G11 |
| ein farbiges, kursives oder leuchtendes Akzentwort in H2–H6, mehrere in der H1 | höchstens ein Wort in der H1, und nur als Handschrift (Produktausgabe), ohne Schein | G12 |
| Kapsel für alles | Kapsel nur für Hauptknopf, Segmentschalter, Farbfelder; sonst Radien aus der Skala | G13 |
| Kicker oder Eyebrow über Überschriften | streichen; Inhalt in Überschrift oder Lead | G14 |
| Handschrift-Wort nur als `sr-only` plus SVG per JS | sichtbarer Text, JS tauscht erst, wenn das SVG fertig ist; Breite reservieren | G15 |
| Icon, Favicon, Vorschaubild in verschiedenen Farben und Zeichen; Standard-404 | ein Zeichen aus dem Produkt für alles, `apple-touch-icon` 180 px deckend, zweisprachige `404.html` mit `noindex` | G16 |
| H1 so groß, dass auf dem iPad hochkant die Demo-Eingabe unter die Falz rutscht; jede H2 riesig | H1 messen und begrenzen; H2 nach Gewicht staffeln | G17, G19 |
| Karte in Karte, Kasten mit Label „Kurz gesagt“ | erster, etwas größerer Absatz | G18 |
| etwas Dekoratives heller als das Papier | das Papier ist die hellste Fläche | G20 |
| Creme, Elfenbein, Pergament, Lampenlicht als „warmer“ Ausweg | Nacht bleibt; ein späterer heller Modus in kühlem Weiß wie GoodNotes-Papier | G23 |
| Siegel, Plaketten, aus Formen gebaute Illustrationen mit Ringtext | nichts, oder ein echtes Bild vom Produkt | G25, G28 |
| Hauptknopf mit Verlauf und Glanzlicht | flache Goldfläche, ≥ 44 px, Fokusring | G31 |
| große Zahl mit kleinem Label, doppelt, mit Schimmer | „Basis: 64 von 87“, fehlende Zeichen zeigen, `tabular-nums` | G33 |
| `01 / 02 / 03` in Mono-Versalien | Ziffern nur bei echter Abfolge, ohne führende Null | G34, T05 |

Bleibt ausdrücklich: Nacht als Grund, stiller Sternenhimmel, Papier mit Lineatur und Karo, Tinte `#1e3a9b` nur auf Papier, Notizzettel, Radier-Vergleich, Film (ohne Nummern und gezeichneten Fensterrahmen), Pinnwand-Karten, Kapsel-Hauptknopf, Fokusring. Ein Detektor-Fund an Lineatur oder Karo ist ein Fehlalarm: Das sind Produktflächen.

## Texte: nicht so, sondern so

Stimme: Du-Form, kurze ganze Sätze mit Subjekt und Verb. Beschreiben, was passiert, nicht verkaufen. Ein Knopf heißt, was er tut, und die Meldung danach benutzt dasselbe Wort. Echte Zahlen und Stand-Daten behalten. Englisch aus Sicht englischer Nutzer schreiben, nicht übersetzen.

| Nicht | Stattdessen | ID |
|---|---|---|
| Werbe- und Markerwörter: nahtlos, mühelos, kinderleicht, lebendiger, Magie, „Genau das“, „Ja, wirklich“, Fehlanzeige; seamless, effortless, unlock, elevate, robust, crucial, magic, „Yes, really“ (volle Liste in `pruefen.mjs`) | das konkrete Verb, die konkrete Zahl | T01, T02 |
| Gedankenstrich als Satzzeichen | Komma, Punkt, Doppelpunkt | T03 |
| „Kostenlos · ohne Konto · ohne Wasserzeichen“ | „Siebwrite ist kostenlos, du brauchst kein Konto, und es gibt kein Wasserzeichen.“ | T04 |
| Pfeil an Link- oder Knopftext | nichts | T06 |
| Beschönigung: „ein Tipp“, „echt von Hand“, „jede KI“, „one tap“ | „übers Teilen-Menü“, „aus deinen Strichen“, „Chatbots und KI-Agenten“, „via the share sheet“ | T07 |
| deutscher Dateiname in englischen Texten | `Handwriting-Profile.json`; in Agenten-Texten beide Namen | T08 |
| Verneinungsreihe auf jeder Seite („Kein Abo, keine Werbung, kein …“) | höchstens eine je Sprache; sonst ein ganzer Satz mit einer Aussage | T09 |
| derselbe Schlusssatz auf drei oder mehr Seiten | eigener Schluss je Seite oder keiner | T10 |
| mehrere Merksatz-H2 mit Punkt oder Doppelpunkt-H2 auf einer Seite | höchstens je eine; sonst beschreibende Überschriften | T11 |
| gerade Anführungszeichen, „...“ | DE „…“, EN “…”, Ellipse als ein Zeichen, „Wird abgeglichen …“ | T12 |
| englische H1–H3 in Title Case, Köder-Titel | Satzschreibung | T13 |
| Pointe „nicht X, sondern Y“, konstruierter Gegensatz | die Aussage direkt | T14 |
| Stakkato und inszenierte Betonung („Radieren? Fehlanzeige.“) | ein normaler Satz („Der Radierer erwischt ihn nicht.“) | T15 |
| Fehler als rhetorische Frage („Ist das Netz da?“) | was zu tun ist („Prüf die Internetverbindung und lade die Seite neu.“) | T16 |
| vage Autorität („Viele suchen …“), erfundene Personen, Zitate, Zahlen | die Tatsache selbst | T17 |
| wechselnde Begriffe | Glossar: Kästchen/box (Alphabet), Feld/field (Arbeitsblatt), Basis/main set, Sichern/Back up | T18 |
| /ki/-Beispiele, die nach Hausaufgaben-Abschreiben klingen | Beispiele für eigenes Lernen und Arbeitsblätter; ein ehrlicher Satz zum Einsatz (Wortlaut: Besitzer) | T19 |
| erfundener Absender, Pflicht-KI-Hinweis auf der Landing | nur, was der Besitzer freigibt; kein Name in strukturierten Daten | T20 |
| Untertitel im Film mit Kicker darüber oder als Stakkato („Radieren? Fehlanzeige.“) | ganze Sätze mit Subjekt, ohne Etikett darüber | T21 |

## Ausnahmen

Eine Ausnahme ist erlaubt, wenn sie einen Inhalt trägt. Kennzeichne sie in der CSS-Zeile mit `/* erlaubt: <Grund> */` (wirkt bei G02, G05, G13) und schreib sie ins Entscheidungsprotokoll in `ds/README.md` (Abschnitt „Entscheidungen“). Der Grund ist ein echter Satz, kein Platzhalter. Wortlisten änderst du mit Begründung im Commit; die Prüfung schaltest du nicht ab.

Ausnahmen im Repo (Stand 16.12.2026): nur das Farbrad im „+“-Farbfeld der App (`style.css`, `conic-gradient`, G02). Weitere Ausnahmen, die nicht über das Zeichen laufen: Pfeile in Tastenkürzeln und Menüpfaden (T06), Endlos-Animationen in Wartezuständen mit `pending`, `loading` oder `busy` im Selektor (G05). Diese Namen stehen nur für echtes Warten, das von selbst endet; ein Ruhezustand bekommt einen eigenen Namen und steht still (Abgleich: `stale`, `ask`).

`pruefen.mjs` liest HTML, CSS, JS und SVG der Seite, CSS auch aus `<style>`-Blöcken und `style="…"` der HTML-Seiten. Die Wortlisten gelten groß und klein geschrieben (am Satzanfang stehen solche Wörter am häufigsten). `tests/design-rules.test.mjs` prüft die Prüfung an kleinen Proben. Es überspringt `.claude/`, `agent/`, `ds/`, `fonts/`, `licenses/`, `tests/`, `tools/` und `vendor/`, prüft aber `agent/SKILL.md` und `llms.txt` auf die Textregeln für Agenten.

## Übernommene Regeln und Herkunft

Wörtliche Zitate stehen in Anführungszeichen und auf Englisch. Alles andere ist in eigenen Worten zusammengefasst und auf Siebwrite angepasst.

| Nr. | Quelle | Was übernommen ist | Lizenz |
|---|---|---|---|
| 1 | Anthropic, frontend-design SKILL.md (Commit 41bbe19, 2026-09-03), https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md | Vorrang des Auftrags, Gegenprobe vor dem Bauen, Einzelwort-Akzent, Versalien-Labels, Mittelpunkt-Ketten, Mono-Labels, Pfeil an Links, Nummern nur bei Abfolge, ein Bewegungsmoment, Texte aus Nutzersicht, Fehler ohne Entschuldigung; Zitate „the brief's own words always win“, „Spend your boldness in one place.“, „work through a similar prompt to see if you arrive somewhere similar“ | Apache-2.0, © Anthropic |
| 2 | Impeccable (Paul Bakaus), craft-floor.md, antipatterns.json, new-work.md, https://github.com/pbakaus/impeccable | Kicker-Verbot, `radial-spotlight-glow`, `nested-cards`, `shape-assembled-illustration`, `undersized-ui-text`, `text-occlusion`, Themenbezug ist kein Schriftgrund, warme Themen kippen in Creme und Lampenlicht, Raster-Fehlalarm bei Messflächen; Zitate „Delete the label and let the heading speak“, „a subject association is never that reason“ | Apache-2.0, © Paul Bakaus, NOTICE.md des Repos beachten |
| 3 | Hallmark v2.0.0, https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/SKILL.md | zwei Familien plus Ausreißer, Sättigungsliste, Inhalt ohne JS, kein Eyebrow, keine Karte in Karte, ein Einblenden, Schrift durch Rendern wählen; Zitate „two families at most (three with one outlier role)“, „labels never mono unless mono is the material“ | MIT, Copyright (c) 2026 Hallmark contributors |
| 4 | unslop (Damir Sokolovsky), signs.md, https://github.com/heydamir/unslop/blob/main/skills/unslop/references/signs.md | Kapsel überall, Mittelpunkt-Kurzlisten, leuchtender Punkt als Logo, Hype-Texte (sinngemäß) | „unslop by Damir Sokolovsky (@heydamir), CC BY 4.0“, https://creativecommons.org/licenses/by/4.0/; verändert: übersetzt und gekürzt |
| 5 | Adrian Krebs, design-slop-cop, https://github.com/AdrianKrebs/design-slop-cop | Detektoren `eyebrow`, `hero-font-mix`, `slop-fonts`, `faq-accordion` (sinngemäß) | siehe Repo; nichts wörtlich übernommen |
| 6 | avoid-ai-design, ai-tells-catalog.md, https://github.com/funboy322/avoid-ai-design/blob/main/references/ai-tells-catalog.md | Kombination statt Einzelmerkmal, Fehler zweiter und dritter Ordnung, Drift über Berührungspunkte, Standard-404, Fehlermeldungen; Zitat „Judge combinations, not single hits“ | MIT, Copyright (c) 2026 ungspirit |
| 7 | Refero, anti-ai-slop.md, https://raw.githubusercontent.com/referodesign/refero_skill/f78b4eccf112d7a179b92afeafdd7e8684560ac2/references/anti-ai-slop.md | dunkel wird Creme als nächster Reflex, Einheits-H2 (sinngemäß) | nur sinngemäß |
| 8 | Vercel Labs, web-interface-guidelines, https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md | Ellipse, typografische Anführungszeichen, `tabular-nums`, `aria-live`, Zoom nicht sperren, kein `transition: all` | MIT, Copyright (c) 2025 Vercel Labs |
| 9 | Emil Kowalski, remove-animations, https://raw.githubusercontent.com/emilkowalski/skills/main/skills/remove-animations/SKILL.md | Bewegung ohne Zweck streichen (sinngemäß) | MIT; nichts wörtlich übernommen |
| 10 | humanizer-de (Martin Moeller), patterns.md, https://github.com/marmbiz/humanizer-de/blob/main/references/patterns.md, und blader/humanizer, https://github.com/blader/humanizer | Gegensatz-Pointe, Doppelpunkt-Titel, rhetorische Fragen, Fragmente, Markerwörter (sinngemäß, Wortliste eigene Auswahl) | MIT, Copyright (c) 2026 Martin Moeller, Teile Copyright (c) 2025 Siqi Chen; NOTICE des Repos beachten |
| 11 | jcarterjohnson, vibecoded-design-tells (Reddit-Auswertung), https://github.com/jcarterjohnson/vibecoded-design-tells | Laien nennen ungefragten Glow, Animationen, Verläufe; dunkel allein ist kein Signal (sinngemäß) | nur sinngemäß |
| 12 | W3C, WCAG 2.2.2 Pause, Stop, Hide, https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html | 5-Sekunden-Grenze und Schalter | W3C-Dokument, sinngemäß |

Lizenzhinweise: Die Zitate aus Quelle 1 und 2 stehen unter der Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0), unverändert und mit Quellenangabe. Die Zitate aus Quelle 3, 6 und 8 stehen unter der MIT-Lizenz; der jeweilige Copyright-Vermerk steht in der Tabelle. Quelle 4 verlangt die Namensnennung oben. Wer größere Teile einer Quelle übernehmen will, kopiert deren Lizenzdatei nach `licenses/` und trägt sie in `THIRD_PARTY_NOTICES.md` ein.

## Dateien in diesem Ordner

- `SKILL.md`: diese Kurzfassung.
- `pruefen.mjs`: Prüfung, liest nur, ohne Pakete. `node .claude/skills/siebwrite-design/pruefen.mjs [Wurzel] [--alle]`. FEHLER beendet mit Exit 1, PRÜFEN heißt hinschauen.
- `regeln.md`: ausführliche Regeln mit Belegen, Vorher/Nachher-Texten DE und EN, Prüfliste vor Veröffentlichung und Maßnahmenliste.
