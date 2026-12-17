# Siebwrite: verbindliche Regeln gegen den KI-Einheitslook

Stand 16.12.2026. Gilt für jede Änderung an Gestaltung und sichtbaren Texten von siebwrite.de, auf Deutsch und Englisch: Landing, App, Ratgeber, /ki/, Rechtstexte, Icons, Vorschaubilder, Texte für Agenten (`agent/SKILL.md`, `llms.txt`).

Grundlage: das Gegengutachten „Siebwrite ohne KI-Look“ (`pruefung.md`, liegt nicht im Repo). Übernommen sind nur bestätigte und abgeschwächte Befunde in der Fassung des Gutachtens (V01–V27, T01–T23) sowie die neuen Befunde X01–X07. Kennzeichnung: **[Beleg]** mit URL (Liste am Ende), **[Einschätzung]** ohne Beleg, **[Messung]** in diesem Lauf gemessen.

Prüfwerkzeug: `.claude/skills/siebwrite-design/pruefen.mjs`. Es liest nur, braucht keine Pakete und meldet jede Regel mit Kennung. `FEHLER` bricht ab (Exit 1), `PRÜFEN` heißt: ein Mensch schaut hin.

```
node .claude/skills/siebwrite-design/pruefen.mjs            # im Repo-Ordner
node .claude/skills/siebwrite-design/pruefen.mjs . --alle   # alle Fundstellen statt der ersten acht
```

Ausgangslage [Messung]: Mondlicht-Kopie (`design/final`, außerhalb des Repos) 20 Regeln mit FEHLER, Live (Repo, Commit 7afeeee) 21. Darauf beziehen sich die Spalten „Stand“ unten.

Stand im Repo seit der Übernahme von Weg A (16.12.2026): 0 Regeln mit FEHLER. Die Prüfung läuft in CI als Pflichtschritt („Gestaltungsregeln“ in `.github/workflows/test.yml`). Ziel bleibt: 0 FEHLER, jeder PRÜFEN-Fall begründet.

---

## 0. Vier Grundsätze

1. **Die Kombination ist das Signal, nicht das Einzelmerkmal.** [Beleg: AV, „Judge combinations, not single hits“] Siebwrite wirkt generiert, weil viele Standardgriffe zusammenkommen: Schein auf Schrift, Lichtkegel, Mono-Eyebrow, gesättigte Display-Serif, Mittelpunkt-Zeile, Daueranimation, Siegel. Die Nacht allein ist kein Signal. Laien nennen ungefragten Glow, Animationen, Verläufe und „sieht alles gleich aus“; „Dark mode itself is fine; the unrequested glow is the tell“ [Beleg: VT].
2. **Der Auftrag des Besitzers gilt.** Er hat die Nacht freigegeben. „The brief's own words always win“ [Beleg: A]. Darum Weg A: Nacht behalten, Beiwerk weglassen. Nicht Weg B (heller Creme-Papier-Look), denn der ist der nächste Cluster: „Dark canvases become cream“ [Beleg: R, Tell 7], Creme mit Serif und Terrakotta [Beleg: A, Cluster 1], und warme, kindbezogene Themen landen bei „cream grounds, serif display with italic accents, and lamplight“ [Beleg: I, new-work.md].
3. **Weglassen vor Neubauen.** Die meisten Maßnahmen streichen etwas. Das schützt die Qualität und spart Ladegewicht.
4. **Keine neue Einheitslösung.** Jede Regel verbietet einen Reflex. Keine Regel schreibt eine bestimmte Schrift, Farbe oder Form für alle Fälle vor. Wer ein Verbot mit dem nächsten Standardgriff füllt (Korn, Creme, Collage, Handschrift als Display-Schrift), macht denselben Fehler zweiter Ordnung [Beleg: AV, Cluster SD1–SD9 und „third order“].

Der eine Satz zum Bild [Einschätzung, als Leitbild]: Nachts am Schreibtisch, das Blatt mit deiner Handschrift ist das Hellste im Raum. Licht entsteht durch Helligkeitsstufen (Himmel, Glas, Papier), nicht durch Verläufe und Schein.

---

## 1. Qualitäts-Leitplanken (nie verletzen)

Keine Regel aus Abschnitt 2 oder 3 rechtfertigt, eine dieser Grenzen zu reißen. Bei Konflikt gewinnt die Leitplanke.

| ID | Leitplanke | Prüfung | Stand Mondlicht / Live |
|---|---|---|---|
| Q01 | Kontrast Text ≥ 4,5:1, große Schrift (≥ 24 px oder ≥ 18,66 px fett) ≥ 3:1, Bedienelemente und Fokusring ≥ 3:1 [Beleg: W4]. Paare aus `ds/README.md` gelten (z. B. Text 12,6:1, gedämpft 6,9:1). Verbotene Paare bleiben verboten (Mondgold auf Papier 1,2:1, Tinte auf Nacht). | `pruefen.mjs` Q01 (statisch messbare Paare), sonst Messung im Screenshot. Zellennummern (2,17:1) und Geisterbuchstaben (1,32:1) sind ungeprüft [Messung, Gutachten Lücke 4] und gehören in jede Abnahme. | 0 / 0 |
| Q02 | Sichtbarer Tastaturfokus überall. `outline: none` nur mit Ersatz (Ring am Regler-Daumen ist Ersatz). Der goldene Fokusring (2 px, Abstand 3 px) bleibt. | Q02 + einmal mit Tab durch Landing, App, Ratgeber | 0 / 0 |
| Q03 | Reduzierte Bewegung: jede Datei mit Animation fragt `prefers-reduced-motion` ab. Zusätzlich WCAG 2.2.2: was sich von selbst länger als 5 s bewegt, braucht einen Schalter zum Anhalten [Beleg: W1]. C39 allein reicht dafür nicht, es betrifft Bewegung durch Nutzeraktionen [Beleg: W3]. | Q03 und G05 | 0 / 0 (Q03), G05 5 / 5 |
| Q04 | Keine fremden Server: Schriften, Bilder, Skripte selbst gehostet. Google nur nach Anmelden in `drive.js`, `cloud.js`, `sync.js`. | Q04, dazu der Browser-Test „Anfrage nach draußen“ in `tests/e2e/harness.mjs` | 0 / 0 |
| Q05 | Gleiche Element-ids in DE und EN für Landing und App (wie `tests/handschrift.test.mjs` Z. 474 f.). Ratgeber-Anker sind absichtlich übersetzt (`#fragen` / `#questions`). | Q05 und `npm test` | 0 / 0 |
| Q06 | `lang` passt zur Sprache. | Q06 | 0 / 0 |
| Q07 | Ladegewicht: Schriften (latin) ≤ 75 KiB, Landing roh (HTML + CSS + JS) ≤ 176 KiB. Keine neue Bibliothek. Eine neue Schrift nur, wenn eine andere dafür geht. | Q07 | 0 / 1 (Live lädt Newsreader, 249 KiB latin) |
| Q08 | Ziele ≥ 44 × 44 px für alles Tippbare (WCAG 2.5.8 verlangt mindestens 24 px [Beleg: W2], 44 px ist Siebwrites eigene Grenze aus dem Markenbuch). | Messung im Browser (Rechteck aller `a, button, input, summary, label`) | im Gutachten geprüft |
| Q09 | Inhalt ohne JavaScript vollständig, Überschriften ohne Lücke [Beleg: H, Floor 7]. | G15 und Screenshot mit abgeschaltetem JS | G15 4 / 4 |
| Q10 | Ruhig laden: CLS ≤ 0,1, LCP ≤ 2,5 s gedrosselt [Beleg: W5]. Platz für Handschrift-SVG und Schrift-Tausch vorher reservieren (Ersatzschrift mit `size-adjust`). | Messung gedrosselt (150 ms, 1,6 Mbit/s, CPU 4×) | H1 gezeichnet 1.496 ms, SVG 1.732 ms [Messung, Gutachten X01] |
| Q11 | Texte zweisprachig vollständig: jedes `tr('…')` hat eine EN-Fassung, FAQ in JSON-LD wörtlich wie sichtbar (`node tools/structured-data.mjs`), keine Personennamen in strukturierten Daten. | `npm test` (u. a. `seo.test.mjs`) | grün im Repo |
| Q12 | Zoom nie sperren (`user-scalable=no`, `maximum-scale=1` verboten), Toasts und Statusmeldungen mit `aria-live="polite"` [Beleg: V]. | grep | |
| Q13 | Datenhaltung schützen: kein Manifest mit `display: standalone` und kein `apple-mobile-web-app-capable`, solange nicht auf einem iPad geprüft ist, ob die Handschrift aus Safari dort sichtbar bleibt [Einschätzung, Gutachten X03; betrifft R17/R23]. | grep | |
| Q14 | Aus `design/final` nur CSS, HTML und Landing-Skripte übernehmen. `design/final/src` ist älter als Live und würde R01, R17, R23 verlieren [Messung, Gutachten Lücke 11]. | `git diff --stat src/` nach der Übernahme | erledigt: Weg A ist übernommen, `src/` behielt den Code aus Live, nur Texte wurden angeglichen |

---

## 2. Gestaltung

Spalte „Stand“: Fundstellen in Mondlicht / Live laut `pruefen.mjs` vor der Übernahme [Messung]; heute 0 FEHLER. „manuell“ heißt: per Screenshot oder Durchsicht prüfen.

### 2.1 Layout

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G17 | Der Hero zeigt das Produkt: Demo-Blatt mit Handschrift auf Lineatur und das Eingabefeld stehen im ersten Bildschirm bei 390 × 844, 820 × 1180, 1024 × 1366 und 1440 × 900. Die H1 wird so begrenzt, dass das gilt (messen, keine Pauschalgröße). | Anthropic: Hero mit „the most characteristic thing in the subject's world“ [Beleg: A]. Auf dem iPad hochkant rutschen Eingabe und Notiz unter die Falz [Messung, Gutachten V18]. | manuell, Screenshots |
| G18 | Keine Karte in einer Karte. Im Ratgeber steht die Kurzantwort als erster, etwas größerer Absatz, nicht als Kasten. | Hallmark Floor 11, Impeccable `nested-cards` [Beleg: H, I]. Auf dem Handy wird die Textspalte enger [Messung]. | manuell; Stand: Ratgeber mit Kasten „Kurz gesagt“ in der Karte (Gutachten V21) |
| G19 | Überschriften nach Gewicht staffeln: nicht jede H2 bis 92 px; „Fragen“ und Hilfsabschnitte kleiner. | Einheits-H2 ist Schablonensignal [Beleg: R]. Große fluide H1 sind dagegen kein Tell an sich [Beleg: AV]. | manuell |
| G20 | Das Papier (die Produktausgabe) ist die hellste Fläche jeder Ansicht. Nichts Dekoratives leuchtet heller. | Folgt aus V01/V20 des Gutachtens; ersetzt den Lichtkegel als Lichtquelle. | manuell, Screenshot |
| G21 | Keine Schlussband-Schablone: nicht auf jeder Seite dieselbe Abfolge aus Zahlen, Schritten und Schlusszeile. | Hallmark Regel 85 [Beleg: H]. | T10 (gleicher Satz auf ≥ 3 Seiten), Stand 2 / 2 |

### 2.2 Schrift

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G11 | Höchstens zwei Satzschrift-Familien. Die Handschrift ist Produktausgabe und zählt als Ausreißer-Rolle, nicht mit. Mono zählt mit. Ein `@font-face` nur aus `local()`-Systemschriften (Ersatz mit `size-adjust`) lädt nichts und zählt nicht. | „use one family or two“ [Beleg: A]; „two families at most (three with one outlier role)“ [Beleg: H]; Krebs-Detektor `hero-font-mix` [Beleg: K]. | G11 FEHLER, 3 Familien / 3 Familien |
| G11a | Keine Display-Schrift von einer Sättigungsliste (u. a. Instrument Serif, Playfair, Fraunces, DM Serif, Cormorant, Newsreader, Space Grotesk) ohne schriftlichen Grund in `ds/README.md`, den keine andere Schrift erfüllt. Themenbezug („Handschrift, also Schreibschrift“, „Schule, also Buchserif“) ist kein Grund. | Hallmark „Saturated … want an argument“, Krebs `slop-fonts`, Impeccable: „a subject association is never that reason“ [Beleg: H-Fonts, K, I]. | G11, Stand: Instrument Serif / Newsreader gemeldet |
| G11b | Schriften wählt man durch Rendern: 2–3 Kandidaten mit echtem Text (H1 DE und EN, Umlaute, ß, Ziffern) bei 390 und 1440 px nebeneinander, dann entscheiden. Nicht nach Name, Ruf oder Liste. | Hallmark und Impeccable entscheiden über Abbildung statt Namen [Beleg: H, I]. | Screenshot-Vergleich im Entscheidungsprotokoll |
| G09 | Monospace nur für Zahlen, Code, Dateinamen, Tasten. Keine Labels, keine Sätze in Mono. | „labels never mono unless mono is the material“ [Beleg: H]; Anthropic nennt Mono für kleine Datenlabels als Schablone [Beleg: A, Cluster 5]. | G09 PRÜFEN, 24 / 25 |
| G08 | Keine Versalien, keine Kapitälchen, keine Sperrung > 0,05 em für Labels, Navigation, Tags, Tabellenköpfe, Bildunterschriften. Satzschreibung in der Textschrift. | Anthropic „Using all caps for labels“ [Beleg: A]; Hallmark Floor 9 [Beleg: H]. | G08 FEHLER, 31 / 31 |
| G14 | Kein Kicker und kein Eyebrow über Überschriften. Was der Kicker sagt, gehört in Überschrift oder Lead. | Impeccable „banned outright … Delete the label and let the heading speak“ [Beleg: I]; Krebs `eyebrow` [Beleg: K]. | G14 FEHLER, 2 / 2 |
| G12 | Höchstens ein hervorgehobenes Wort, nur in der H1 und nur, wenn es Produktausgabe ist (Handschrift). In H2–H6 nie. Kein Kursiv-, Farb- oder Fett-Akzent auf einzelnen Wörtern. | Anthropic nennt das Einzelwort-Akzent als häufigsten Tell [Beleg: A]; avoid-ai-design lässt es zu, wenn es „the thing that matters“ ist [Beleg: AV]. | G12 FEHLER, 2 / 2 (H2 „Radier ruhig.“) |
| G15 | Das Wort in Handschrift steht ohne JS als sichtbarer Text da. JS tauscht es gegen das SVG, wenn das SVG fertig ist, und macht erst dann den Text `sr-only`. Breite vorher reservieren. | X01: ohne JS fehlt „deiner“, der Satz kippt; die Lücke steht gedrosselt etwa 240 ms [Messung]; Hallmark Floor 7, Impeccable `text-occlusion` [Beleg: H, I]. | G15 FEHLER, 4 / 4 |
| G10 | Keine Schrift unter 11 px; Namen von Handschriften und Papieren mindestens 13 px; Fließtext ≥ 16 px. | Impeccable `undersized-ui-text` [Beleg: I]; `.hand-name`, `.paper-name` haben 10,5 px [Messung, Gutachten V06]. | G10 OK (Schwelle 11 px); 13 px manuell |

### 2.3 Farbe

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G22 | Eine Farbe, eine Bedeutung: Gold heißt „jetzt / gewählt“ und erscheint als flache Fläche oder Linie für die eine Hauptaktion, die Auswahl und den Fokusring. Nie als Schein auf Schrift, nie als Waschung. | Das Gold ist kein belegter Cluster-Akzent, der Tell ist Gold als Leuchtfarbe [Beleg: AV via Gutachten V02]. Regel aus dem Markenbuch `ds/README.md`. | manuell (Stellen mit `--moon` durchgehen) |
| G02 | Kein `radial-gradient` und kein `conic-gradient` als Dekor: keine Lichtkegel, Wolken, Waschungen, Glanzkugeln, Cursor-Glanzlichter. Erlaubt: Farbrad im Farbwähler, Linien- und Karo-Papier mit `linear-gradient` (Produktflächen, X06). Ausnahme in der Zeile kennzeichnen: `/* erlaubt: Farbrad */`. | Impeccable `radial-spotlight-glow` „a reflex AI decoration“, avoid-ai-design C11/K10 [Beleg: I, AV]. | G02 FEHLER, 39 / 11 |
| G04 | Keine Korn- oder Rauschebene über der Seite. Fallen die Verläufe, fällt das Korn, denn es diente nur gegen Banding. | Anthropic empfahl 2025 Korn [Beleg: A25]; avoid-ai-design führt es als Reflex dritter Ordnung [Beleg: AV]. | G04 FEHLER, 2 / 2 |
| G23 | Kein Wechsel in den Creme-Cluster. Kommt später ein heller Modus, dann kühles Weiß wie GoodNotes-Papier, nicht `#f3eee3`, Elfenbein oder Pergament. Das Papier in Vorschauen soll so aussehen wie das exportierte Papier [Einschätzung]. | Refero Tell 7, Anthropic Cluster 1, Impeccable „rendition prior“ [Beleg: R, A, I]. | manuell |
| G24 | Tinte `#1e3a9b` nur auf Papier. | Markenbuch, Kontrastpaar verboten (Tinte auf Nacht). | Q01 |

### 2.4 Effekte

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G01 | Kein Schein: kein `text-shadow` mit Unschärfe, kein farbiger oder heller `box-shadow`-Halo, kein `drop-shadow` als Leuchten, kein Token wie `--glow-text`. Erlaubt sind dunkle, physische Schatten (Papier auf dem Tisch, Tastenkante) und der Fokusring als `outline`. | Einziger Look-Tell mit Laien-Beleg: „the unrequested glow is the tell“ [Beleg: VT]; Impeccable-Kalibrierung „near-black with one neon accent and glowing edges“ [Beleg: I]. | G01 FEHLER, 22 / 49 |
| G03 | Glas (`backdrop-filter`) nur für Kopfleiste, Dialoge, Toast und schwebende Leiste. Landing höchstens 1, App höchstens 5. Hero-Eingabe und Tags sind Papier oder Feld, kein Glas. | Schwaches Signal, oft überschätzt [Beleg: VT, AV]; plattformnah im Kopf und in Dialogen. | G03 FEHLER, Landing 2 + App 5 / Landing 8 + App 11 |
| G25 | Keine aus Formen gebauten Siegel, Plaketten oder Illustrationen mit Ringtext. | Impeccable `shape-assembled-illustration` [Beleg: I]; das Mond-Siegel sagt zudem „echt von Hand“ (T11). | manuell |

### 2.5 Bewegung

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G05 | Keine Endlos-Animation außer echtem Warten (`pending`, `loading`, `busy`) mit Statustext. Alles andere stoppt nach höchstens 5 s oder fällt weg (Schimmer, Atmen, Halo, Orbit). Der Hinweis am Weiter-Knopf läuft zwei- bis dreimal und stoppt. | WCAG 2.2.2 Stufe A [Beleg: W1]; Laien nennen Animationen [Beleg: VT]; Emil Kowalski: Bewegung ohne Zweck streichen [Beleg: E]. | G05 FEHLER, 5 / 5 |
| G26 | Der Sternenhimmel ist still: einmal gezeichnet, keine Sternschnuppen, kein Funkeln hinter oder über Text. Funkeln höchstens 5 s nach dem Laden. Läuft etwas länger, gibt es einen sichtbaren Schalter „Bewegung aus“, der sich die Wahl merkt (Roadmap R16, `siebwrite.still`). Buchstaben-Sternbilder nur, wenn man sie als Buchstaben erkennt. | Kein Quellen-Tell, aber X02 (WCAG 2.2.2) und Ablenkung beim Lesen; rAF-Schleife mit ~30 fps kostet Akku auf dem iPad [Messung, Gutachten V10]. | manuell (`landing/sky.js`: keine Schleife ohne Ende) |
| G06 | Höchstens ein Einblenden pro Seite (das Demo-Blatt), Inhalt ohne JS sichtbar. Kein Einblenden pro Abschnitt. | Anthropic: „fade-and-slide-up entrances on each section … read as AI-generated“ [Beleg: A]; Hallmark „one reveal at most“ [Beleg: H]. | G06 FEHLER, 11 Selektoren / 11 |
| G07 | Kein Überschwingen (Feder-`linear()`, `cubic-bezier` mit Wert > 1). Für Antworten auf Handlungen: kurzes Ease-out ≤ 300 ms. | avoid-ai-design M1/M8 [Beleg: AV]; Emil Kowalski [Beleg: E]. | G07 FEHLER, 5 / 5 |
| G27 | Bewegung antwortet nur auf eine Handlung (öffnen, bestätigen, radieren). Kein Heben von Karten beim Hover, kein Rutschen von FAQ-Zeilen, kein `transition: all`. | Anthropic: „hover transitions on every card“ als Standard; „Motion that answers a person's action … is welcome“ [Beleg: A]; Vercel „Never transition: all“ [Beleg: V]. | manuell, grep `transition: all` |

### 2.6 Bilder und Zeichen

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G28 | Echte Produktausgabe vor Attrappe. An der stärksten Stelle („Radier ruhig“) ein echtes Beweisbild: kurze Aufnahme, wie in GoodNotes radiert wird. Den Film stilisiert lassen, aber ohne nachgezeichneten Fensterrahmen. | avoid-ai-design SD7 lässt gezeichnete Nachbildungen zu, Hallmark lehnt nachgezeichnete Betriebssystem-Fenster ab [Beleg: AV, H]. Screenshots veralten mit jedem App-Update [Einschätzung]. | manuell |
| G16 | Ein Zeichen für alles: `icon.svg`, Favicon, `apple-touch-icon` (180 × 180 PNG, deckend), `og.png`, `og-en.png` aus demselben, vom Produkt abgeleiteten Zeichen, Farben nur aus den Seiten-Tokens. Eine zweisprachige `404.html` mit `noindex`. | avoid-ai-design X1 (Drift über Berührungspunkte), F3 [Beleg: AV]; leuchtender Punkt als Logo [Beleg: U]; iOS baut sonst das Icon aus einem Bildschirmfoto [Beleg: Lighthouse, laut Suchergebnis, Gutachten X03]. | G16 FEHLER, 14 / 14 |
| G29 | Lineatur, Karo und Heftrand bleiben: Sie sind Produktflächen. Ein Detektor-Fund dazu wird mit Begründung ausgenommen, nicht „aufgeräumt“. | X06: Impeccable `codex-grid-background` nimmt „measurement surfaces“ aus [Beleg: I]. | manuell |
| G30 | Die eigene Hand zeigen, nicht eine fremde: Glyphenvarianten der Engine sichtbar machen (zwei verschiedene „e“ im selben Satz) und das „e“ aus der Notiz übernehmen. Fremde Hände nur mit schriftlicher Freigabe. | [Einschätzung, Gutachten V24] trifft das Kernversprechen „deine Handschrift“. | manuell |

### 2.7 Komponenten

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| G13 | Kapselform (Radius = halbe Höhe) nur für den Hauptknopf, Segmentschalter und Farbfelder. Tags, Eingaben, Kopfleiste, Karten bekommen Radien aus der Skala. | „every element a full pill“ ist der Tell, nicht die Kapseltaste; die Kapsel ist Apples aktuelle Form [Beleg: U, AP]. | G13 PRÜFEN, 15 / 13 |
| G31 | Der Hauptknopf ist flach gefüllt (Gold, Text in `--on-moon`), ohne Verlauf, ohne Glanzlicht, ohne Schein, ≥ 44 px hoch, mit Fokusring. Ein Hauptknopf pro Ansicht. | Gold-Verlauf mit Cursor-Glanzlicht ist der belegte Tell [Beleg: U via Gutachten V13]. | G01, G02, Q08 |
| G32 | Labels und Namen sichtbar, in Satzschreibung und Textschrift, darunter oder darüber die Probe in der jeweiligen Hand. Nicht nur für Screenreader. | Gutachten V06: Wer auswählt, braucht einen sichtbaren Namen [Einschätzung]. | G08, G09, G10 |
| G33 | Fortschritt als Klartext in mittlerer Größe: „Basis: 64 von 87“, fehlende Zeichen zeigen, keine doppelte Zahl, kein Schimmer. Zahlen mit `font-variant-numeric: tabular-nums`. | Gutachten V16; Vercel `tabular-nums` [Beleg: V]. | manuell |
| G34 | Schrittziffern nur bei echter Abfolge, ohne führende Null, ohne Mono-Versalien, ohne Lichtlinie und Goldpunkt. | Anthropic: Nummern nur, „if the content actually is a sequence“ [Beleg: A]. | T05 FEHLER, 4 / 4 (`film.js` „01“, „02“) |
| G35 | FAQ als `details`/`summary` in der Textschrift, ohne Hover-Rutschen. FAQPage-Markup darf bleiben, muss aber wörtlich zum sichtbaren Text passen; Rich Results gibt es dafür seit August 2023 nur noch für Behörden- und Gesundheitsseiten [Beleg: G, laut Suchergebnis]. | Krebs `faq-accordion` zählt das Muster [Beleg: K], die Fragen sind aber echt. | Q11 |

---

## 3. Texte (DE und EN)

### 3.1 Stimme

- Du-Form, kurze ganze Sätze mit Subjekt und Verb. Sagen, was passiert, nicht verkaufen [Beleg: A, „Describe what something is or does in plain terms rather than selling it“].
- Ein Knopf heißt, was er tut, und die Meldung danach benutzt dasselbe Wort (Sichern → Gesichert) [Beleg: A].
- Konkrete, belegte Angaben behalten: 87 Zeichen, etwa fünf Minuten, Stand-Daten, ehrliche Grenzen, Vergleichstabelle.
- Englisch wird aus Sicht englischer Nutzer geschrieben, nicht Wort für Wort übersetzt [Einschätzung, Gutachten T13].
- Fragen als Überschriften sind erlaubt, wo es echte Fragen sind.

### 3.2 Regeln

| ID | Regel | Warum | Prüfung, Stand |
|---|---|---|---|
| T01 | Keine Werbe- und Markerwörter (DE), Liste in 3.4. | humanizer-de, Wikipedia „Signs of AI writing“ [Beleg: HD, WP]. | T01 FEHLER, 5 / 5 |
| T02 | Keine Werbe- und Markerwörter (EN), Liste in 3.4. | blader/humanizer, Wikipedia [Beleg: BH, WP]. | T02 FEHLER, 2 / 2 |
| T03 | Kein Gedankenstrich als Satzzeichen („ – “, „ — “). Komma, Punkt oder Doppelpunkt. | Anthropic nennt „WORD — fragment“ als Schablone [Beleg: A]. | T03 OK, 0 / 0 |
| T04 | Keine Mittelpunkt-Ketten im sichtbaren Text („Kostenlos · ohne Konto · …“). Im `<title>` ist „ · Siebwrite“ als Trenner erlaubt. | Anthropic Cluster 5 „meta strings joined with middle dots“, unslop [Beleg: A, U]. | T04 FEHLER, 26 / 26 |
| T05 | Keine Nummern mit führender Null als Etikett. | Anthropic „numbered markers (01 / 02 / 03)“ [Beleg: A]. | T05 FEHLER, 4 / 4 |
| T06 | Kein Pfeil am Anfang oder Ende von Link- und Knopftext. | Anthropic Cluster 5 [Beleg: A]. | T06 OK, 0 / 0 |
| T07 | Sachlich genau, keine Beschönigung (Liste in 3.4): „ein Tipp“, „echt von Hand“, „jede KI“, „one tap“, „any AI can“, „Erase away“, „Basics“, „Write on“, „Just look“, „It has promised“, „Syncing shortly“, „Gleiche gleich ab“. | Gutachten T10, T11, T13, T21, X07. | T07 FEHLER, 12 / 15 |
| T08 | Englische Seiten und Agenten-Texte nennen den englischen Dateinamen `Handwriting-Profile.json` (Agenten-Texte beide Namen). | Gutachten T14, X07: Chatbots geben falsche Anleitungen wortgleich weiter. | T08 FEHLER, 7 / 7 |
| T09 | Höchstens eine Verneinungsreihe je Sprache (≥ 3 „kein/ohne/no“ in einem Satz). | Verneinungsreihen sind ein schwaches Signal [Einschätzung, Gutachten T05]; wiederholt auf jeder Seite werden sie Schablone. | T09 FEHLER, 6 / 6 |
| T10 | Kein gleicher Satz auf drei oder mehr Seiten. Jede Seite hat einen eigenen Schluss oder keinen. | Hallmark Regel 85 [Beleg: H]; Gutachten T07. | T10 PRÜFEN, 2 / 2 |
| T11 | Je Seite höchstens eine H2 als Merksatz mit Punkt und höchstens eine H2 mit Doppelpunkt. | humanizer-de M54 (ab zwei pro Seite auffällig) [Beleg: HD]; Impeccable `aphoristic-cadence` meint nur „X. No Y.“ [Beleg: I]. | T11 PRÜFEN, 4 / 4 |
| T12 | Anführungszeichen: DE „…“, EN “…”, nie gerade "…" (die Prüfung sucht sie im sichtbaren Text beider Sprachen und in `src/i18n.js`). Ellipse als ein Zeichen „…“, Ladezustände enden auf „…“, geschütztes Leerzeichen in „10 MB“. | Vercel [Beleg: V]. | T12 OK, 0 / 0 |
| T13 | Englische H1–H3 in Satzschreibung, auch kurze („Links and backup files“, nicht „Transfer and Save“). Titel dürfen Title Case haben, aber keinen Köder („For GoodNotes, Do This“). | avoid-ai-design CP5 (P2) [Beleg: AV]; Gutachten T22. | T13 OK, 0 / 0 |
| T14 | Kein „nicht X, sondern Y“ / „not X, but Y“ als Pointe, keine konstruierten Gegensätze am Absatzende. | blader §1, humanizer-de M8 [Beleg: BH, HD]. | manuell: `grep -rn "sondern\|, you want\| but " --include=*.html` |
| T15 | Keine inszenierte Betonung und kein Stakkato: „Genau das macht Siebwrite.“, „Ja, wirklich.“, „Radieren? Fehlanzeige.“ | Gutachten T06, T08. | T01/T02 (in der Liste) |
| T16 | Fehlermeldungen sagen, was zu tun ist, ohne rhetorische Frage und ohne Entschuldigung. | Anthropic „Errors don't apologize, and they are never vague“ [Beleg: A]; avoid-ai-design A3 [Beleg: AV]. | manuell: `grep -n "?" src/i18n.js` bei Fehlertexten |
| T17 | Keine vage Autorität („Viele suchen …“, „Experten empfehlen …“), keine erfundenen Personen, Zitate oder Nutzerzahlen. | humanizer-de, Wikipedia [Beleg: HD, WP]; Gutachten T19, T23. | manuell |
| T18 | Ein Begriff pro Sache (Glossar 3.5). | Gutachten T14. | T07 (Teil), manuell |
| T19 | Die /ki/-Seite zeigt Beispiele für eigenes Lernen und Arbeitsblätter, nicht für Aufgaben, die handschriftlich verlangt sind. Ein ehrlicher Satz zum Einsatz; Wortlaut entscheidet der Besitzer. | [Einschätzung, Gutachten X05] Für Eltern und Lehrkräfte wiegt das schwerer als jedes Stilmerkmal. | manuell |
| T20 | Absender: eine Zeile mit Rolle und echtem Grund, nur mit Freigabe des Besitzers, ohne Namen in strukturierten Daten. Keine Pflicht zur KI-Offenlegung auf der Landing; ob und wo, entscheidet der Besitzer. | Google „Who, How, Why“ [Beleg: GH]; vermutete KI-Herkunft senkt Vertrauen [Beleg: KI]; Gutachten T19. | `npm test` (`seo.test.mjs` prüft Personennamen) |
| T21 | Film-Untertitel sind ganze Sätze mit Subjekt, mindestens vier Wörter, ohne rhetorische Frage. Keine Kicker-Zeile darüber („Das Problem“, „Die Lösung“). | Gutachten T06, T08; Nachbesserung M6 (Prüfung lief vorher nicht über die Texte im Film). | T21 FEHLER, 11 / 0 |

### 3.3 Vorher und nachher

| Ort | Vorher | Nachher DE | Nachher EN |
|---|---|---|---|
| Landing, Kicker (G14, T02) | „TEXT IN HANDSCHRIFT UMWANDELN · FÜR GOODNOTES UND PDF“ | streichen; Lead: „Du schreibst einmal das Alphabet. Danach wandelt Siebwrite jeden Text, den du tippst oder einfügst, in deine Handschrift um: als GoodNotes-Datei, in der du radieren kannst, oder als PDF.“ | „Write the alphabet once. After that, Siebwrite turns any text you type or paste into your handwriting: as a GoodNotes file you can erase, or as a PDF.“ |
| Landing, Vertrauenszeile (T04, T09) | „Kostenlos · ohne Konto · ohne Wasserzeichen“ | „Siebwrite ist kostenlos, du brauchst kein Konto, und es gibt kein Wasserzeichen.“ (nur Landing; Ratgeber eigener Satz oder keiner) | „Siebwrite is free, you don't need an account, and there's no watermark.“ |
| Landing, H2 (G12, T11) | „Radier ruhig.“ mit Goldwort | „Radier ruhig“ als normale H2 | „Go ahead, erase it“ (statt „Erase away.“) |
| Landing, Mond-Siegel (T07, G25) | „echt / von Hand“ im Ring | streichen; wenn ein Satz bleibt: „aus deinen Strichen“, ohne Ring | „from your own strokes“ |
| Landing, Teilen (T07) | „ein Tipp“ | „übers Teilen-Menü“ | „via the share sheet“ (statt „one tap“) |
| Landing, FAQ (T15) | „Ja, wirklich. In der Datei stecken …“ | „Ja. In der Datei stecken Kugelschreiber-Striche, keine Bilder. …“ | „Yes. The file contains …“ |
| Landing, FAQ (T15) | „… Genau das macht Siebwrite. So geht's Schritt für Schritt“ | „… (Stand November 2026). Wie du es mit Siebwrite machst, steht Schritt für Schritt in der Anleitung.“ | entsprechend, ohne „That's exactly …“ |
| Landing, FAQ (T01) | „… dann wirkt die Schrift lebendiger.“ | „… dann sehen gleiche Buchstaben öfter verschieden aus. Musst du aber nicht.“ | „… then the same letter looks different more often. You don't have to.“ |
| Landing, Notiz (T07, wahr: nur die e der Vorlage werden ersetzt) | „Steckt jetzt in jedem Wort.“ | „Jedes e auf dem Blatt ist jetzt deins.“ | „Every e on the sheet is now yours.“ |
| Landing, Film (T05, T15) | „01 · Problem“, „Radieren? Fehlanzeige.“ | Bildunterschrift „Eingefügt“ / „Mit Siebwrite“ ohne Nummer; „Der Radierer erwischt ihn nicht.“ | „Pasted“ / „With Siebwrite“; „And it won't erase.“ |
| App, Labels (G08, G09) | „WORAUF SCHREIBEN“ | „Worauf schreiben“ | „Start from“ (statt „Write on“) |
| App, Basis (T07) | EN „Basics“ | bleibt „Basis“ | „Main set“ |
| App, Fehler (T16) | „… ließ sich nicht laden. Ist das Netz da?“ | „… ließ sich nicht laden. Prüf die Internetverbindung und lade die Seite neu.“ | „… couldn't load. Check your connection and reload the page.“ |
| App, Abgleich (T07) | „Gleiche gleich ab“ / „Syncing shortly“ | „Wird abgeglichen …“ | „Syncing…“ |
| App, Vorschau (T07) | „Just look“ / „It has promised to keep it.“ | (DE unverändert) | „Preview only“ / „The browser has agreed to keep it, but …“ |
| Ratgeber, Kasten (G18) | Label „KURZ GESAGT“ in Gold-Mono im Kasten | Label streichen, Antwort als erster Absatz | dasselbe |
| Ratgeber, H2 (T11) | „Probier's aus: Radier ruhig“ | „Probier das Radieren aus“ | „Try erasing it“ |
| Ratgeber, Gegensatz (T14) | „Wer nur in Apple Notizen schreibt, ist damit gut bedient. Wer in GoodNotes lernt, braucht einen anderen Weg.“ | „Schreibst du nur in Apple Notizen, reicht Smart Script. Für GoodNotes brauchst du einen anderen Weg, zum Beispiel Siebwrite.“ | „If you only write in Apple Notes, Smart Script is enough. For GoodNotes you need another way, such as Siebwrite.“ |
| Ratgeber, Schluss (T10) | Schlusszeile wie auf allen Seiten | „Probier es mit einem Lernzettel aus, den du sonst abschreiben würdest.“ | „Try it with a page of notes you'd otherwise copy out.“ |
| /ki/ (T07, T11) | „… danach kann jede KI in deiner Schrift schreiben.“; „Mit jedem Chatbot: per Link“ | „Danach funktioniert der Link mit jedem Chatbot und die Datei mit Claude.“; „Mit jedem Chatbot über einen Link“ | „After that, the link works with any chatbot and the file works with Claude.“; „With any chatbot, via a link“ |
| Schriftart-Ratgeber (T17) | „Viele suchen eine Tastatur, die …“ | „Eine Tastatur, die gleich in deiner Handschrift schreibt, gibt es für GoodNotes nicht. …“ | „There's no keyboard that types straight into your handwriting in GoodNotes. …“ |

Behalten (kein Befund, gut so): H1-Wortlaut „Tippen, und es steht in deiner Handschrift da.“, „Eingefügter Text sieht nach Tastatur aus, und der Radierer kommt nicht ran.“, „Keine Zeit?“ auf der Landing, echte Zahlen und Stand-Daten, ehrliche Grenzen, Vergleichstabelle, Fragen als Überschriften, Mikrotexte der Demo, benannte Hände, Schulbeispiele, Knopftexte der App, Lösch- und Sicherungstexte.

### 3.4 Wortlisten (genau so in `pruefen.mjs`)

Groß und klein geschrieben, denn am Satzanfang stehen solche Wörter am häufigsten. DE (T01): nahtlos, mühelos, im Handumdrehen, kinderleicht, ganz einfach, entdecke, egal ob, revolutionär, nächstes Level, maßgeschneidert, ganzheitlich, lebendig(er), spannend, facettenreich, vielschichtig, eintauchen, unterstreicht, entfesseln, Meilenstein, Zusammenspiel, „In der heutigen …“, „Am Ende des Tages“, „Ehrlich gesagt“, „Spoiler:“, „Ja, wirklich“, „Genau das“, „nicht nur … sondern auch“, Fehlanzeige, „perfekt für“, ultimativ, Magie, magisch.

EN (T02): seamless(ly), effortless(ly), unlock, unleash, elevate, empower, supercharge, game-changer, revolutionize, delve, tapestry, testament to, showcase, underscore, robust, leverage, streamline, cutting-edge, next-gen, world-class, magic(al), „this matters“, „why … matters“, „whether you're“, „say goodbye“, reimagined, „transform your“, crucial, pivotal, „in today's“, „Yes, really“, „That's exactly“.

Fehlformulierungen (T07): siehe Tabelle 3.2. Wer ein Wort mit gutem Grund braucht (etwa „robust“ in einem technischen Satz), ändert die Liste mit Begründung im Commit, nicht die Prüfung abschalten.

### 3.5 Glossar

| Sache | DE | EN |
|---|---|---|
| Zelle im Alphabet | Kästchen | box |
| Eingabefeld im Arbeitsblatt | Feld | field |
| Pflichtzeichen | Basis | main set |
| Datei mit der Handschrift | `Handschrift-Profil.json` | `Handwriting-Profile.json` |
| Sichern der Datei | Sichern | Back up |
| Auf ein anderes Gerät | Mitnehmen | To another device |
| Schritt 2 | Besitzer entscheidet: „Setzen“ in der App und „Text tippen und setzen“ auf der Landing, oder überall „Text“ | entsprechend |

---

## 4. Mondlicht: was bleibt, was geht

| Element | Entscheidung | Ersatz |
|---|---|---|
| Nacht als Grund | bleibt | flaches `--night`, keine Waschungen |
| Sternenhimmel | bleibt, wird still (G26) | einmal gezeichnet, keine Sternschnuppen, Funkeln ≤ 5 s oder Schalter „Bewegung aus“ |
| Lichtkegel, radiale Goldwaschungen, Korn | fallen (G02, G04) | das Demo-Blatt ist der einzige helle Punkt (G20) |
| Gold-Schein auf Schrift, Knöpfen, Mond, Wortmarke | fällt (G01) | Gold als flache Fläche: Hauptaktion, Auswahl, Fokusring (G22) |
| Instrument Serif | fällt (G11a) | App: nur Plex Sans. Landing und Ratgeber: entschieden ist Brygada 1918 500, gewählt durch Rendern von vier Kandidaten (G11b), vom Besitzer gegen Plex Sans 600 verglichen. Grund in `ds/README.md`. |
| Mono-Eyebrow und Mono-Versalien-Labels | fallen (G14, G08, G09) | Suchbegriff in den Lead; Labels in Satzschreibung; Mono nur für Zahlen und Dateinamen; Plex Mono ist entfallen, Code steht in der Systemschrift `ui-monospace` |
| Goldwort „deiner“ | bleibt als Handschrift, ohne Schein, nur in der H1, ohne JS sichtbar (G12, G15) | später mit dem „e“ aus der Notiz (G30) |
| „Radier ruhig.“ in Handschrift | wird normale H2 | „Radier ruhig“ / „Go ahead, erase it“ |
| Mond-Siegel „echt von Hand“ | fällt (G25, T07) | nichts, oder ein wahrer Satz ohne Ring |
| Kapsel-Hauptknopf | bleibt, flach (G31) | Tags, Eingaben, Kopf mit kleineren Radien (G13) |
| Glas | bleibt nur in Kopf, Dialog, Toast, schwebender Leiste (G03) | Hero-Eingabe wird Papierfeld |
| Feder-Überschwingen, Reveal auf 11 Elementen | fallen (G06, G07) | ein Einblenden für das Demo-Blatt, Ease-out |
| Papier, Tinte, Lineatur, Notizzettel, Radier-Vergleich, Film, Pinnwand-Karten, Tastenkante, Fokusring, 44 px, reduzierte Bewegung, selbst gehostete Schriften | bleiben | Film ohne „01/02“ und ohne gezeichneten Fensterrahmen |

---

## 5. Prüfliste vor Veröffentlichung

Abhaken, bevor eine Änderung an Gestaltung oder Text live geht.

- [ ] `node .claude/skills/siebwrite-design/pruefen.mjs` meldet 0 FEHLER. Jeder PRÜFEN-Fall ist angesehen; jede Ausnahme steht mit `/* erlaubt: Grund */` in der Zeile oder im Entscheidungsprotokoll.
- [ ] `npm test` grün (ids DE/EN, Übersetzungen, strukturierte Daten, Sitemap). Nach FAQ-Änderungen vorher `node tools/structured-data.mjs`.
- [ ] `npm run test:e2e` grün, keine Anfrage nach draußen.
- [ ] Screenshots angesehen: 390 × 844, 820 × 1180, 1024 × 1366, 1440 × 900, jeweils DE und EN, für Landing, App (Schreiben und Setzen), Ratgeber. Demo-Eingabe im ersten Bildschirm (G17). Das Papier ist das Hellste (G20).
- [ ] Dieselben Seiten ohne JavaScript: H1 und H2 vollständig lesbar (G15, Q09).
- [ ] Mit `prefers-reduced-motion: reduce`: nichts bewegt sich außer Antworten auf Handlungen. Ohne die Einstellung: nach 5 s steht alles still, oder der Schalter „Bewegung aus“ ist sichtbar und wirkt (G05, G26).
- [ ] Einmal mit Tab durch jede Seite: Fokus immer sichtbar (Q02). Alle Ziele ≥ 44 px (Q08).
- [ ] Kontrast der neuen oder geänderten Paare gemessen, auch auf Papierkarten (Q01).
- [ ] Gedrosselt geladen: CLS ≤ 0,1, LCP ≤ 2,5 s, kein Springen beim Tausch Text → Handschrift-SVG (Q10).
- [ ] Schriften: höchstens zwei Familien plus Handschrift; neue Schrift unter OFL, Copyright und Lizenztext in `fonts/LICENSE.txt`, Eintrag in `THIRD_PARTY_NOTICES.md`, Name in beiden Datenschutzseiten, latin ≤ 75 KiB gesamt (G11, Q07).
- [ ] Texte laut gelesen, DE und EN getrennt: keine Wörter aus 3.4, kein Stakkato, keine Pointe „nicht X, sondern Y“, Glossar eingehalten, Knopf und Meldung benutzen dasselbe Wort.
- [ ] Agenten-Texte (`agent/SKILL.md`, `llms.txt`, `/ki/`, `/en/ai/`) stimmen mit der App überein: Dateinamen, Knopfnamen, Schritte (T07, T08).
- [ ] Gegenprobe: Würde ich diese Änderung für jede ähnliche Seite genauso machen? Wenn ja, ist sie ein Standardgriff; ändern oder im Protokoll begründen [Beleg: A, „work through a similar prompt to see if you arrive somewhere similar“].
- [ ] Entscheidung in `ds/README.md` festgehalten: was, warum, welche Regel, welche Ausnahme.
- [ ] Kein Manifest im Standalone-Modus (Q13).

---

## 6. Offene Punkte (nicht durch Regeln lösbar)

1. Kein Test mit der Zielgruppe. Vorschlag aus dem Gutachten: Fünf-Sekunden-Test mit 5–8 Personen je Gruppe (Schüler, Eltern, Lehrkräfte), Live gegen Mondlicht gegen Weg A.
2. Kein vollständiger Detektor-Lauf (Krebs, Impeccable, Hallmark-sloplint). `pruefen.mjs` deckt nur die hier gewählten Regeln ab.
3. Primärquellen von w3.org, developers.google.com, web.dev waren im Gutachten nur über Spiegel oder Suchergebnisse erreichbar.
4. Wortlaut zu Absender (T20) und /ki/ (T19) entscheidet der Besitzer.

---

## Anhang: Maßnahmenliste nach Wirkung

„Vorschau“ = Teil der Vorher/Nachher-Vorschau (Landing, App-Kern, GoodNotes-Ratgeber, DE und EN).

| Nr. | Maßnahme | Befunde | Bereich | Qualitätsschutz | Aufwand | Vorschau |
|---|---|---|---|---|---|---|
| M01 | Mond-Siegel „echt von Hand“ samt Ring und Drehung streichen (oder wahrer Satz ohne Ring) | V15, T11, X02 (Orbit), X05 (Teil) | Landing DE/EN | Angaben stehen schon in FAQ und Datenschutz; eine Endlos-Animation weniger | klein | ja |
| M02 | Schein, Lichtkegel, Waschungen, Glanzkugeln, Cursor-Glanzlicht und Korn entfernen; Gold nur als flache Fläche; Kinobild (Abspann-Schein) fällt; Papier wird hellste Fläche | V01, V02, V08, V09, V19, V20 | Landing, App, Ratgeber | Fokusring bleibt; Kontraste unverändert oder besser; weniger Zeichenlast | mittel | ja |
| M03 | Eyebrow streichen, Suchbegriff in den Lead; Vertrauenszeile als ein Satz nur auf der Landing; alle Mono-Versalien-Labels in Satzschreibung und Textschrift, Namen ≥ 13 px; Mono nur für Zahlen | V04, V05, V06, V25, T01, T02, T09 | Landing, App, Ratgeber | Suchbegriff bleibt in Titel, Meta, Lead, FAQ; Lesbarkeit steigt; ids unverändert | mittel | ja |
| M04 | Bewegung beruhigen: Himmel still, keine Sternschnuppen, Funkeln ≤ 5 s oder Schalter „Bewegung aus“; Halo, Schimmer, Atmen weg; Nudge 2–3 × dann Stopp; ein Einblenden (Demo-Blatt); kein Überschwingen, kein Karten-Heben | V10, V11, V12, X02 | Landing, App | erfüllt WCAG 2.2.2; reduzierte Bewegung bleibt; weniger Akku auf dem iPad | mittel | ja |
| M05 | Handschrift-Wort „deiner“ ohne Schein, nur in der H1, ohne JS als Text sichtbar, Breite reserviert; H2 „Radier ruhig“ als normale Schrift | V03, T03, X01 | Landing DE/EN | CLS gedrosselt messen; Screenreader liest genau einmal „deiner“ | klein | ja |
| M06 | Instrument Serif ersetzen: App nur Plex Sans; Landing und Ratgeber H1 in Plex Sans 600 oder einer Display-Schrift außerhalb der Listen, gewählt durch Rendern von 2–3 Kandidaten; höchstens zwei Familien | V07, X04 | Landing, App, Ratgeber | Schriftbudget ≤ 75 KiB latin; Ersatzschrift mit `size-adjust`; OFL-Lizenz; selbst gehostet | mittel | ja |
| M07 | Textkorrekturen Landing und App, DE und EN (Tabelle 3.3) | T04, T06, T08, T10, T13, T14, T16, T17, T20, T21, T22 | Landing, App | `npm test` (Übersetzungen, ids, FAQ-JSON-LD wörtlich); Import nimmt beide Dateinamen an | mittel | ja |
| M08 | Kapsel nur für Hauptknopf, Segmente, Farbfelder; Hauptknopf flach; Glas nur Kopf, Dialog, Toast, schwebende Leiste; Hero-Eingabe als Papierfeld | V13, V14 | Landing, App | 44 px und Fokusring bleiben; Glas plattformnah im Kopf | mittel | ja |
| M09 | H1 so begrenzen, dass die Demo-Eingabe auf 820 × 1180 und 1024 × 1366 im ersten Bildschirm steht; H2 nach Gewicht staffeln | V18 | Landing, Ratgeber | gemessen statt geschätzt; große H1 bleibt auf Desktop | klein | ja |
| M10 | Ratgeber ohne Schablone: keine Karte in Karte, Label „Kurz gesagt“ weg, eigener Schluss, H2 ohne Doppelpunkt-Schema, Gegensatz-Pointe umschreiben, Vertrauenszeile weg, FAQ ruhig | V21, V26, T05, T07, T12, T15, T18 | GoodNotes-Ratgeber (Vorschau), Schriftart-Ratgeber | Antwort-Absatz bleibt oben (gut für Leser und Suche); FAQ-JSON-LD mitziehen | klein | ja |
| M11 | App: Fortschritt als „Basis: 64 von 87“ mit fehlenden Zeichen, ohne Schimmer; sichtbare Namen der Hände und Papiere; Schrittziffern ohne Deko; Film-Etiketten ohne Nummer | V06, V16, V17, T08 | App, Landing-Film | Zahl mit `tabular-nums`; Status für Screenreader unverändert | klein | ja |
| M12 | /ki/ und Agenten-Texte: Lern-Beispiele, ehrlicher Satz zum Einsatz, „Chatbots und KI-Agenten“, H2 ohne Doppelpunkt-Schema, Listenpunkte einheitlich, beide Dateinamen, Knopfnamen aus i18n, echte Schritte statt „one tap“ | X05, X07, T07, T10, T12, T14, T16 | /ki/, /en/ai/, `agent/SKILL.md`, `llms.txt` | Suchbegriffe bleiben; Wortlaut zum Einsatz entscheidet der Besitzer; `--profile` mit beiden Namen testen | klein | nein |
| M13 | Ein Zeichen für Wortmarke, `icon.svg`, Favicon, `apple-touch-icon` (180 px, deckend), `og.png`/`og-en.png`; zweisprachige `404.html` mit `noindex` | V23, X03, V27 | alle Seiten | kein Standalone-Modus (Datenhaltung R17/R23); Farben aus Tokens | mittel | nein |
| M14 | Ein echtes Beweisbild: kurze Aufnahme vom Radieren in GoodNotes am Abschnitt „Radier ruhig“; Film ohne gezeichneten Fensterrahmen | V22 | Landing DE/EN | Video mit Standbild, `prefers-reduced-motion`, ohne Ton, selbst gehostet, Größe prüfen (Q07) | gross | nein |
| M15 | Die eigene Hand zeigen: zwei verschiedene „e“ der Engine im Demo-Satz, H1 schreibt „deiner“ mit dem „e“ aus der Notiz | V24, V03 | Landing | nur lokale Daten; kein Layout-Sprung | mittel | nein |
| M16 | Absenderzeile mit Rolle und Grund (Platzhalter, Besitzer entscheidet) | T19 | Landing oder Über-Seite | kein Name in strukturierten Daten (Test); nichts erfinden | klein | nein |
| M17 | Regeln verankern: Skill und `pruefen.mjs` nach `.claude/skills/siebwrite-design/`, Lauf in CI erst als Hinweis, nach M01–M11 als Pflicht; Entscheidungsprotokoll in `ds/README.md`; Zielgruppentest | Gutachten Lücken 1, 2 | Repo | liest nur, keine Pakete. Stand: in CI als Pflicht (0 FEHLER), Zielgruppentest offen | klein | nein |

---

## Quellen

| Kürzel | Quelle | Lizenz |
|---|---|---|
| A | Anthropic, frontend-design SKILL.md, Commit 41bbe19 (03.09.2026): https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md | Apache-2.0 |
| A25 | dieselbe Datei, Fassung 2025: https://github.com/anthropics/skills/blob/0075614/skills/frontend-design/SKILL.md | Apache-2.0 |
| I | Impeccable (Paul Bakaus), craft-floor.md, antipatterns.json, new-work.md: https://github.com/pbakaus/impeccable, https://raw.githubusercontent.com/pbakaus/impeccable/main/.claude/skills/impeccable/reference/new-work.md | Apache-2.0, NOTICE.md |
| H | Hallmark SKILL.md v2.0.0: https://github.com/Nutlope/hallmark/blob/main/skills/hallmark/SKILL.md | MIT |
| H-Fonts | Hallmark fonts.md: https://raw.githubusercontent.com/Nutlope/hallmark/main/skills/hallmark/references/fonts.md | MIT |
| U | unslop, signs.md: https://github.com/heydamir/unslop/blob/main/skills/unslop/references/signs.md | CC BY 4.0, „unslop by Damir Sokolovsky (@heydamir), CC BY 4.0“ |
| AV | avoid-ai-design, ai-tells-catalog.md: https://github.com/funboy322/avoid-ai-design/blob/main/references/ai-tells-catalog.md | MIT |
| K | Adrian Krebs, design-slop-cop: https://github.com/AdrianKrebs/design-slop-cop, Blog: https://adriankrebs.ch/blog/design-slop/ | siehe Repo |
| R | Refero, anti-ai-slop.md: https://raw.githubusercontent.com/referodesign/refero_skill/f78b4eccf112d7a179b92afeafdd7e8684560ac2/references/anti-ai-slop.md | nur sinngemäß verwendet |
| VT | vibecoded-design-tells (Reddit-Auswertung): https://github.com/jcarterjohnson/vibecoded-design-tells | nur sinngemäß und kurz zitiert |
| E | Emil Kowalski, remove-animations: https://raw.githubusercontent.com/emilkowalski/skills/main/skills/remove-animations/SKILL.md | MIT |
| V | Vercel Labs, web-interface-guidelines: https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md | MIT |
| HD | humanizer-de, patterns.md: https://github.com/marmbiz/humanizer-de/blob/main/references/patterns.md | MIT |
| BH | blader/humanizer: https://github.com/blader/humanizer | MIT |
| WP | Wikipedia, Signs of AI writing (über TechCrunch): https://techcrunch.com/2025/11/20/the-best-guide-to-spotting-ai-writing-comes-from-wikipedia/ | |
| W1 | WCAG 2.2.2 Pause, Stop, Hide: https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html | |
| W2 | WCAG 2.2, Neuerungen (2.5.8 Target Size Minimum): https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ | |
| W3 | WCAG Technik C39: https://www.w3.org/WAI/WCAG22/Techniques/css/C39 | |
| W4 | WCAG 1.4.3 und 1.4.11 Kontrast: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html | |
| W5 | Core Web Vitals (CLS, LCP): https://web.dev/articles/vitals | |
| G | Google, FAQ-Rich-Results ab August 2023: https://developers.google.com/search/blog/2023/08/howto-faq-changes | |
| GH | Google, hilfreiche Inhalte (Who, How, Why): https://developers.google.com/search/docs/fundamentals/creating-helpful-content | |
| KI | Kinsta, Vertrauen und KI-Inhalte: https://kinsta.com/blog/ai-discovery-trust/ | |
| AP | Apple WWDC25, Liquid Glass: https://developer.apple.com/videos/play/wwdc2025/356/ | |
