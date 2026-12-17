# Mondlicht · Markenbuch von Siebwrite (Fassung „ohne Schein“, Weg A)

Stand: Dezember 2026 · Werte als Daten: `ds/tokens.json` · Quelle der Wahrheit: `style.css` (App) und `landing/style.css` (Landing, Ratgeber, Rechtliches).

## Die Idee in drei Sätzen

Siebwrite ist ein Schreibtisch bei Nacht. Das Hellste im Raum ist das Blatt mit deiner Handschrift.
Gold markiert nur, was du jetzt tun kannst oder gewählt hast: die Hauptaktion, die Auswahl, den Fokus.
Am Ende bleibt nur das Papier mit blauer Tinte übrig, denn das Ergebnis ist deine Handschrift und nicht die Oberfläche.

## Prinzipien

1. **Helligkeit statt Lichteffekt.** Licht entsteht über Stufen: Himmel (dunkel), Glas und Flächen (etwas heller), Papier (am hellsten). Es gibt keinen Lichtkegel, keine Waschung, keinen Lichtsaum und kein Glanzlicht unter dem Zeiger. Schatten sind dunkel und körperlich und fallen nach unten links.
2. **Eine Farbe, eine Bedeutung.** Mondgold `#f3c66e` ist eine flache Farbe und heißt immer „Hauptaktion, gewählt, Fokus“. Tinte `#1e3a9b` heißt immer „Ergebnis“ und steht nur auf Papier. Beides wird nie zur Dekoration.
3. **Drei Ebenen.** Himmel (Canvas mit Sternen), Rauchglas (Bedienung), Papier (Inhalt). Eine Fläche gehört immer zu genau einer Ebene.
4. **Kein Schein.** Nichts leuchtet: kein `text-shadow` mit Unschärfe, kein farbiger Hof, keine Glanzkugel, kein Korn. Auswahl ist ein klarer Goldrand, Fokus ein Goldring mit Nachtspalt. Das Handschrift-Wort „deiner“ steht in der Farbe der Überschrift; es unterscheidet sich nur durch seine Form.
5. **Papier bleibt Papier.** Die Seitenvorschau ist immer hell, die Zeichenfläche liest `--guide`, `--guide-strong`, `--ghost` und `--ink`. Dunkle Tinte auf hellem Grund, auch im Nachtmodus.
6. **Ruhig bewegen.** Bewegung antwortet auf eine Handlung oder zeigt echtes Warten. Nichts bewegt sich von selbst länger als 5 Sekunden (WCAG 2.2.2). Animiert werden nur `transform` und `opacity`, ohne Überschwingen.

## Farben

Ein Thema: **Nacht** (`dark`). Es gibt keinen hellen Modus der Oberfläche; Papier ist bereits die helle Ebene.

### Rollen

| Rolle | Token | Wert | Wofür |
|---|---|---|---|
| Himmel | `bg` (App), `night` (Landing) | `#040507` | Seitengrund. Nie `#000`. |
| Gehobene Nacht | `night-2`, `raise`, `raise-2` | `#0b0d12`, `#0c0e13`, `#151820` | Deckende Ersatzflächen unter Glas, Kontrastreferenz |
| Haarlinie | `edge`, `edge-hi` | `rgba(245,236,214,.09)`, `.2` | Trenner, Ringe, Ruhezustände |
| Überschrift | `bright` | `#f5f1e8` | Titel, große Zahlen |
| Text | `text` | `#cfcbc2` | Fließtext, Beschriftungen |
| Nebentext | `muted` | `#9a968d` | Labels, Hinweise |
| Rinne | `rail` | `#6b6860` | Leerer Teil der Regler-Spur (Form, kein Text) |
| Gold | `moon` | `#f3c66e` | Hauptknopf (flach gefüllt), Auswahl, nächstes Kästchen, aktiver Schritt, Fokus |
| Schrift auf Gold | `on-moon` | `#1b1406` | Buchstabe im Gold-Chip |
| Tastenkante | `key-edge` | `#9b7631` | 3 px Unterkante der Haupttaste |
| Leeres Papier | `paper-cool`, `paper-dim`, `paper-shade` | `#eef0f2`, `#e7e9ec`, `#dcdfe3` | Leeres Schreibkästchen (kühl, wartet) |
| Beschienenes Papier | `paper-lit`, `paper-warm`, `paper-warm-shade` | `#fffaf0`, `#f5eee0`, `#ebe1cd` | Gefülltes und nächstes Kästchen (warm) |
| Text auf Papier | `paper-text`, `paper-muted` | `#22242c`, `#4a463f` | Buchstabe, Nummer im Kästchen |
| Tinte | `ink`, `paper-ink` | `#1e3a9b` | Ergebnis, Häkchen, Fokus auf Papier |
| Schulheft | `paper-rule`, `rule`, `margin` | `rgba(205,92,80,.42)`, `#bccbe8`, `#e39a90` | Kopflinie, Zeilen, Rand (dekorativ) |
| Zeichenhilfe | `guide`, `guide-strong`, `ghost` | `rgba(30,58,155,.26)`, `.55`, `rgba(34,36,44,.13)` | Hilfslinien und Vorlage im Canvas |
| Fehler | `danger` | `#ff7a7d` | Fehlerpunkt, Löschen-Knopf |
| Google | `google.bg/text/border` | `#131314`, `#e3e3e3`, `#8e918f` | Nur der Google-Knopf, Vorgabe von Google |

### Erlaubte Paare (gemessen, WCAG-Kontrast)

| Vordergrund | Hintergrund | Kontrast | Einsatz |
|---|---|---|---|
| `bright` | `bg` | 18,1:1 | Titel |
| `text` | `bg` / `raise` | 12,6:1 / 11,9:1 | Fließtext |
| `muted` | `bg` / `raise` | 6,9:1 / 6,6:1 | Labels ab 11 px |
| `moon` | `bg` / `raise` | 12,7:1 / 12,1:1 | Ringe, Fokus, Ziffer des aktiven Schritts |
| `danger` | `bg` | 8,1:1 | Fehler |
| `on-moon` | `moon` | 11,4:1 | Hauptknopf, gewähltes Segment, Chip im nächsten Kästchen |
| `ink` | `paper-cool` / `paper-dim` / `paper-shade` | 8,6 / 8,1 / 7,4:1 | Häkchen, Tinte |
| `ink` | `paper-warm` / `paper-warm-shade` | 8,5 / 7,6:1 | Tinte auf warmem Papier |
| `paper-text` | `paper-shade` / `paper-warm-shade` | 11,6 / 11,9:1 | Buchstabe im Kästchen |
| `paper-muted` | `paper-dim` / `paper-shade` / `paper-warm-shade` | 7,7 / 7,0 / 7,2:1 | Nummer im Kästchen |
| `google.text` | `google.bg` | 14,5:1 | Google-Knopf |
| `google.border` | `bg` | 6,1:1 | Rand des Google-Knopfs |
| `key-edge` | `bg` | 4,9:1 | Tastenkante (Form, kein Text) |
| `rail` | `bg` / `raise-2` | 3,7:1 / 3,2:1 | Leere Regler-Spur (Bedienelement, ≥ 3:1) |
| `moon` | `rail` | 3,5:1 | Goldfüllung gegen leere Spur: zeigt den Wert |

### Verbotene Paare

- `moon` auf Papier (1,2:1 auf `paper-shade`): Gold auf Papier nur als Fläche mit `on-moon`-Schrift oder als Rand, nie als Text.
- `ink` auf der Nacht: Tinte gehört aufs Papier.
- `paper-rule`, `rule`, `margin`, `guide` als Textfarbe: sie sind Linien (1,6:1 bis 2,8:1), keine Schrift.
- `muted` unter 11 px oder auf Papier.

## Typografie

Zwei Familien, selbst gehostet unter `fonts/` (woff2, getrennt nach latin und latin-ext, OFL, Lizenz in `fonts/LICENSE.txt`). Die Handschrift ist Produktausgabe und zählt nicht als Schrift der Oberfläche.

| Familie | Rolle | Schnitte | Gewicht latin |
|---|---|---|---|
| **Brygada 1918** | Display, nur Landing und Ratgeber: H1, H2, Schlusssatz | 500 | 14,4 KB |
| **IBM Plex Sans** | Text, Bedienung, Beschriftungen, Zahlen (`tabular-nums`), Wortmarke, alle Titel der App | 400, 500, 600 (eine variable Datei) | 40,2 KB |

Entfallen: Instrument Serif (15 KB, steht auf mehreren Listen gesättigter Display-Schriften) und IBM Plex Mono 400/500 (je 10 KB). Code auf `/ki/` steht in der Systemschrift (`ui-monospace`), ohne eigene Webschrift.

Ersatzschriften: `"Brygada Ersatz"` (Times New Roman, Liberation Serif oder Tinos per `local()`, mit `size-adjust: 116.5%` auf die Breite von Brygada gebracht, damit der Titel beim Tausch nicht springt), dann `Georgia, "Times New Roman", serif` · `"Helvetica Neue", Arial, sans-serif`. Vorgeladen wird auf Landing und Ratgeber nur `brygada-1918-normal-500-latin.woff2`.

### Skala

| Stil | Größe | Zeilenhöhe | Gewicht | Laufweite |
|---|---|---|---|---|
| Hero (Landing) `--fs-hero` | clamp(38px, 5.6vw, 84px), Handy clamp(38px, 9.6vw, 64px) | 1.04 | 500 | −0.012em |
| Abschnitt (Landing) `--fs-h2` | clamp(32px, 4.4vw, 60px) | 1.06 | 500 | −0.012em |
| Nebenabschnitt (Fragen) `--fs-h2-sm` | clamp(28px, 3vw, 42px) | 1.06 | 500 | −0.012em |
| Seitentitel (Ratgeber) | clamp(34px, 4.6vw, 52px) | 1.06 | 500 | −0.012em |
| Abschnitt (Ratgeber) | clamp(26px, 3vw, 34px); Fragen clamp(24px, 2.6vw, 30px) | 1.12 | 500 | −0.01em |
| Schritt-Titel (App) `--fs-title` | clamp(28px, 3.2vw, 40px), Plex Sans | 1.1 | 600 | −0.015em |
| Fortschritt (App) `--fs-num` | 19px, Plex Sans, „Basis: 64 von 87“ | 1.3 | 500, Zahl 600 | Tabellenziffern |
| Fenstertitel (App) `--fs-h2` | 24px, Plex Sans | 1.2 | 600 | −0.01em |
| Einleitung `--fs-lead` | clamp(18px, 1.5vw, 21px) | 1.55 | 400 | 0, max. 32em |
| Text Landing `--fs-body` | 16px | 1.6 | 400 | 0 |
| Text App `--fs-body` | 15px | 1.5 | 400/500 | 0 |
| Klein `--fs-sm` | 14px | 1.4 | 500 | 0 |
| Hinweis, Namen von Händen und Papieren `--fs-xs` | 13px | 1.25–1.4 | 400/500 | 0 |
| Beschriftung (App) `--fs-label` | 14px Plex Sans, Satzschreibung | 1.2 | 600 | 0 |

### Regeln

- Display-Schrift nur auf Landing und Ratgeber, nur Schnitt 500, nie kursiv, nie unter 22 px. Die App hat keine Display-Schrift.
- Kein Akzentwort: H2 bis H6 ohne farbiges, kursives oder leuchtendes Wort. In der H1 der Landing steht genau ein Wort als Handschrift („deiner“ / „your“), in der Farbe der Überschrift. Ohne JavaScript steht es als Text da (`.plain-word`); `scribble()` tauscht erst, wenn das SVG fertig ist (Klasse `is-drawn`), die Breite ist über `--ar` reserviert.
- Keine Versalien, keine Kapitälchen, keine Sperrung über 0,05em bei Labels, Navigation, Tags oder Tabellenköpfen.
- Kein Eyebrow und kein Kicker über Überschriften. Was dort stand, gehört in die Überschrift oder den Lead.
- Titel mit `text-wrap: balance`, Fließtext mit `text-wrap: pretty`.
- Der Hero ist in zwei Zeilen gesetzt (`.hl-1`, `.hl-2`). Die Tipp-Eingabe muss auf 820 × 1180 und 1024 × 1366 im ersten Bild liegen (gemessen: Unterkante 1078 px bzw. 601 px).
- Zahlen stehen in Plex Sans mit `tabular-nums`. Eine Mono-Schrift gibt es nur für Code.

## Abstände und Raster

- **4er-Raster.** `--sp-1` bis `--sp-7`: 4, 8, 12, 16, 24, 32, 48 px. Landing zusätzlich `--sp-8` 72, `--sp-9` 112, `--sp-10` 168 px.
- **Seitenrand** `--gutter`: clamp(18px, 5vw, 64px). **Breite** `--wide`: 1320px (Landing), App bis 1240px.
- **Abschnitte** der Landing: oben clamp(96px, 14vw, 190px).
- **Hero-Spalten** `--hero-gap`: clamp(36px, 5vw, 88px); das Blatt nimmt 84 % seiner Spalte.
- **Schreibkästchen**: Raster mit 12px Lücke, Spaltenzahl aus `--cols`.
- **Fokus-Abstand** `--focus-gap`: 3px.
- **Ziele** sind mindestens 44 × 44 px, auch Mini-Knöpfe (`.btn-mini`), Farbfelder und der Löschen-Knopf im Kästchen (Trefferfläche größer als das Zeichen).

## Radien

Papier ist scharf, Flächen sind sanft gerundet. Die Kapsel gibt es nur für den Hauptknopf, Segmentschalter, runde Farbfelder und runde Symbolknöpfe. Steht ein Grundknopf als Paar neben dem Hauptknopf (Exportleiste, leere Ansicht, Rückfragen, Dialogzeilen), ist er ebenfalls eine Kapsel; der Rang zeigt sich nur an der Füllung.

| Token | App | Landing | Für |
|---|---|---|---|
| `--r-paper` | 10px | — | Schreibkästchen |
| `--r-xs` | 8px | 8px | Chips, Tags |
| `--r-sm` | 12px | 12px | Grundknopf, Kopfleiste-Elemente, Schritte, „Mehr Einstellungen“ |
| `--r-md` | 18px | 20px | Kopfleiste, Karten, Textfeld, Hinweise, Meldung, Exportleiste |
| `--r-lg` | 28px | 30px | Panels, Fenster, Bühne |
| `--r-pill` | 999px | 999px | Hauptknopf, Segmente, runde Farbfelder |

Das Blatt im Hero hat 10px (`rx` in `landing/sheet.js`), das Blatt im Radierer 8px (`landing/eraser.js`).

## Ebenen und Licht

1. **Himmel.** `--bg` bzw. `--night`, flach, ohne Lichtkegel, Waschung, Vignette oder Korn. Darauf der Sternenhimmel (`.sky`, `landing/sky.js`): einmal gezeichnet, keine Sternschnuppen, keine Sternbilder, kein Mitwandern beim Scrollen. Auf Landing und Ratgeber funkeln die Sterne nach dem Laden 4,5 Sekunden, dann steht das Bild; in der App und bei weniger Bewegung steht es sofort.
2. **Glas und Flächen.** Echte Unschärfe (`backdrop-filter`) nur, wo etwas über Inhalt gleitet: App 5 Stellen (Kopfleiste, Fenster, Exportleiste auf dem Handy, Feld-Editor im Arbeitsblatt, Meldung), Landing und Ratgeber 1 (klebende Leiste). Alle anderen Flächen sind flache, fast deckende Nachtflächen (`--surface`, `--glass`, `--glass-hi`) mit einer feinen Haarlinie (`--glass-rim`) und einem dunklen Schatten (`--glass-drop`). Kein Verlauf, kein Lichtsaum.
3. **Papier.** Die hellste Fläche jeder Ansicht. Leeres Kästchen kühl (`paper-cool` → `paper-shade`), gefülltes und nächstes warm (`paper-lit` → `paper-warm-shade`), ohne Lichtfleck und ohne Korn. Schatten `--paper-drop`. Die Hero-Eingabe ist ein Streifen Papier mit Tintenschrift.

**Gold an Elementen**

- Hauptknopf: flache Goldfläche mit `on-moon`-Schrift, Kapselform, dunkle Tastenkante (`--key-edge`, 3 px), dunkler Schatten. Kein Verlauf, kein Glanzlicht, kein Hof.
- Gewählt: `--selected` = `inset 0 0 0 1.5px #f3c66e`. Segmentschalter: gewählte Kapsel flach gold.
- Nächstes Kästchen: fester 2 px Goldrand (atmet nicht), Buchstabe auf Gold-Chip.
- Aktiver Schritt in der App: helle Fläche, Ziffer in Gold. Kein Federstrich, kein Goldpunkt.

**Fokus ist nicht Auswahl.** Fokus ist ein Ring außen mit Nachtspalt (`outline: 2px solid #f3c66e; outline-offset: 3px`), Auswahl ein Rand innen ohne Spalt. Auf Papier wird der Fokus zu Tinte. Am Regler: `0 0 0 3px #040507, 0 0 0 5px #f3c66e`.

## Bewegung

| Token | App | Landing | Für |
|---|---|---|---|
| `--t-1` | 0.16s | 0.16s | Farbe, Hover |
| `--t-2` | 0.3s | 0.32s | Ränder, Schatten |
| `--t-3` | 0.5s | 0.5s | das eine Einblenden |

| Kurve | Wert | Für |
|---|---|---|
| `--ease` | cubic-bezier(0.2, 0.8, 0.2, 1) | alles: schnell los, weich aus, ohne Überschwingen |

Kein `--spring`, kein `linear()`-Federn, kein `transition: all`.

**Bewegungen mit Bedeutung**

- **Taste:** Hauptknopf sinkt beim Drücken 2 px ein, die Unterkante schrumpft von 3 px auf 1 px (`scaleY(.3333)`, 0.12s).
- **Auswahl gleitet:** Im Segment und in den Schritten gleitet eine Fläche (`.lg-thumb`, 260 ms, `--ease`) unter die gewählte Option, ohne sich zu verformen.
- **Ein Einblenden je Seite:** Landing das Blatt im Hero (`.desk`), App das Blatt beim Öffnen von „Setzen“ (`page-in`, 0.4s). Alles andere steht beim Laden schon da; Abschnitte, Karten und Fragen blenden nicht ein und heben sich nicht.
- **Antwort auf Handlung:** Fenster (`dialog-in` 0.25s), Meldung (`toast-in` 0.25s), aufgeklappte Einstellungen, neues Arbeitsblatt-Feld.
- **Echtes Warten:** Der Statuspunkt pulsiert, solange abgeglichen wird („Wird abgeglichen …“).
- **Hinweis „weiter“:** Ist die Seite voll, stupst der Pfeil dreimal nach rechts und ruht dann.
- **Handschrift** auf der Landing wird Strich für Strich gezeichnet (Demo-Blatt, Radierer, Film). Der Film läuft nur auf Knopfdruck.

**Weniger Bewegung** (`prefers-reduced-motion: reduce`): alle Animationen aus, Übergänge 0.01ms, keine Verzögerungen, kein weiches Scrollen. Film, Radierer, Kritzeleien und Blatt zeigen sofort ihren Endzustand, der Sternenhimmel funkelt nicht. Der Gleiter springt.

## Ikonografie

- Eigene Linien-Icons als SVG-Sprite im HTML (`<symbol id="i-…">`), Raster 20 × 20, Strich 1.5–1.6 px, runde Enden und Ecken, `stroke="currentColor"`, keine Füllung.
- Angezeigt mit 18 × 18 px (im Chip für fehlende Zeichen 15 px). Sie erben die Textfarbe; gewählt werden sie golden, auf Papier Tinte.
- Ausnahmen: das Google-G in Originalfarben (nur im Google-Knopf im Fenster „Geräte verbinden“, nie im Kopf) und das Abwurf-Symbol des Arbeitsblatts (44 px).
- Häkchen im Kästchen ist das Zeichen „✓“ in Tinte. Keine Emoji, keine gefüllten Icon-Sets.
- **Zeichen der Marke:** ein von Hand geschriebenes „e“ (Glyphe aus `landing/hand-font.js`) in `bright` auf einer Grundlinie in `muted`, auf einer Kachel in `night` (`icon.svg`, 64 × 64, Radius 14). Dasselbe Zeichen steht vor dem Namen in der Wortmarke (28 px App, 30 px Landing), als `apple-touch-icon.png` (180 × 180, deckend, ohne Rundung, iOS rundet selbst) und in `og.png`/`og-en.png`. Kein Gold im Zeichen: Gold heißt Aktion.

## Komponenten

Alle Klassen stehen in `style.css` (App) bzw. `landing/style.css` (Landing, Ratgeber, Rechtliches).

### App

| Komponente | Klassen | Kurz |
|---|---|---|
| Kopfleiste | `.top`, `.word`, `.word-name`, `.top-end`, `.sep`, `.lang` | Glasleiste mit `--r-md`, klebt oben; Wortmarke in Plex Sans 600, am Handy nur das Zeichen |
| Schritte | `.steps`, `.step`, `.step-n` (+ `.lg-thumb`) | Aktiver Schritt: helle Fläche, Ziffer in Gold |
| Konto | `.account`, `.account-signin`, `.account-face`, `.account-who`, `.account-card`, `.btn-google` | Abgemeldet ein ruhiger Knopf „Geräte verbinden“ ohne Fläche (Zeichen `i-devices`, am Handy nur das Zeichen), angemeldet das Profilbild mit Abgleich-Punkt; der Google-Knopf in Googles dunkler Variante steht erst im Fenster |
| Knöpfe | `.btn`, `.btn-primary`, `.btn-text`, `.btn-quiet`, `.btn-icon`, `.btn-mini`, `.btn-more`, `.btn-danger`, `.btn-google`, `.btn-toggle` (`aria-pressed`) | Dunkle Fläche mit `--r-sm`; Hauptknopf flach gold, Kapsel, Tastenkante; eingeschalteter Umschalter mit Goldrand wie eine Auswahl |
| Titel und Fortschritt | `.intro`, `.title`, `.sub`, `.progress`, `.progress-head`, `.progress-row`, `.num`, `.of`, `.bar`, `.bar-fill`, `#pen-chip` | „Basis: 0 von 87“ als Satz, flache Goldleiste über dieselbe Zahl; der Hinweis nennt fehlende Zeichen. „Stift erkannt“ steht als kleiner Chip rechts in derselben Zeile |
| Hinweis | `.tips`, `.keys`, `.keys-touch`, `kbd` | Ruhige Fläche, schließbar. Mit Tastatur die Kürzel (auf Apple-Geräten ⌘ statt Strg), auf Touch stattdessen ein Satz zum Rückgängig-Pfeil mit dem Zeichen `i-undo` |
| Ruhige Hand | `.steady`, `.steady-label`, `.steady-hint` | Regler unter den Kästchen auf der Nacht: Name, Spur, Wert („aus“, „25 %“ …) und ein Satz, wofür er ist; ohne Fläche |
| Schreibkästchen | `.grid`, `.cell`, `.cell-head`, `.cell-char`, `.cell-num`, `.cell-clear`, `.cell-canvas`, Zustände `.filled`, `.next`, `.is-writing`, Raster `.grid.is-big` (`--big-w`) | Kühles leeres Papier, warmes gefülltes, nächstes mit Gold-Chip; „Ein Zeichen groß“: ein Kästchen, mittig, so breit wie Platz ist |
| Panel und Felder | `.panel`, `.panel-text`, `.panel-settings`, `.compose`, `.field`, `.field-row`, `.field-actions`, `.label`, `.label-value`, `.settings`, `.more`, `.more-grid`, `.hint`, `.hint-warn` | Dunkle Fläche, Beschriftungen in Plex Sans 600, 14 px, Satzschreibung |
| Segment | `.seg` (+ `.lg-thumb`) | Rinne mit gleitender, flacher Goldkapsel |
| Handschrift-Wahl | `.hands`, `.hand`, `.hand-own`, `.hand-sample`, `.hand-name` | Probe plus sichtbarer Name (13 px); gewählt: Goldrand innen |
| Papier-Wahl | `.papers`, `.paper`, `.paper-sheet`, `.paper-name`, `.paper-lined`, `.paper-grid`, `.paper-narrow` | Miniaturen der Lineaturen, Name 13 px |
| Farben | `.swatches`, `.swatch`, `.swatch-add`, `.swatch-plus` | Runde Felder, 40 px in 48 px Fläche, gewählt mit 2px Goldring |
| Regler und Textfeld | `input[type=range]`, `textarea`, `.input` (eine Zeile, 16 px), `.check` (Ankreuzen, ganze Zeile 44 px) | Spur flach in `rail` mit Goldfüllung bis zum Griff, Feld als Mulde, Fokus golden; Häkchen in Gold, weil es eine Auswahl ist |
| Vorschau und Export | `.sheet`, `.sheet-bar`, `.sheet-layer`, `.page-frame`, `.pager`, `.pager-label`, `.toolbar`, `.export`, `.file-actions`, `.gn-choices`, `.gn-result` | Immer helles Papier, nur dunkler Schatten |
| Arbeitsblatt | `.sheet-drop`, `.sheet-drop-icon`, `.sheet-drop-title`, `.sheet-drop-sub`, `.sheet-drop-status`, `.sbox`, `.sbox-*`, `.sedit` (eine Zeile: Text, `.sedit-del`, `.sedit-done`; am Handy beim Tippen `.is-bar` über der Tastatur), `.seg-fit` (Breite oder Seite einpassen), `.sfields`, `.sfield`, `.sfield-num`, `.sfield-del`, `.ssheets`, `.ssheet-list`, `.ssheet`, `.ssheet-open`, `.ssheet-name`, `.ssheet-meta` (Weitere Blätter) | Felder auf dem Blatt, Bearbeitung in Glas; weitere Blätter als Knopfzeilen mit Name und Stand, daneben × |
| Fenster | `.dialog`, `.dialog-actions`, `.confirm` | Rauchglas mit Unschärfe, blendet kurz ein |
| Meldung | `.toast` | Glasfläche mit `--r-md` unten mittig, auf dem Handy über der Export-Leiste. Ist ein Fenster mit einer Zeile `data-toast` offen („Mehr Formate“), steht die Meldung dort als `.dialog-note`: `showModal` macht alles daneben inert, die Meldung läge gedimmt unter dem Schleier, am Handy verdeckt, und Screenreader sagten sie nicht an |
| Chips | `.chip`, `.chip-warn`, `.chip-action` | Kleine Statusanzeigen, Aktion mit 44px |
| Leerer Zustand | `.empty`, `.empty-actions`, `.boot-fail` | Ruhiger Text mit Taste |
| Fuß | `.foot`, `.foot-end`, `.legal-links`, `.status` | Haarlinie oben, Statuspunkt |

### Landing, Ratgeber, Rechtliches

| Komponente | Klassen | Kurz |
|---|---|---|
| Leiste | `.bar`, `.word`, `.nav`, `.nav-app` | Klebt oben, wird beim Scrollen zu Glas |
| Taste | `.btn`, `.btn-small`, `.cta`, `.cta-more`, `.link` | Flaches Gold, Kapsel, Tastenkante |
| Texte | `.lead`, `.section-head`, `.hw`, `.plain-word` | Einleitung mit Suchbegriff, „geschriebenes“ Wort mit Textfassung |
| Hero | `.hero`, `.hero-text`, `.hl`, `.desk`, `.sheet`, `.sheet-svg`, `.type`, `.type-label`, `.note` | Zweizeilige Überschrift, Blatt mit Tipp-Feld und Haftnotiz |
| Radierer | `.erase-pair`, `.erase-panel`, `.erase-typed`, `.erase-hand`, `.erase-rubber`, `.erase-restore`, `.erase-status`, `.tag`, `.tag-ink` | Getippt gegen geschrieben |
| Ablauf | `.road`, `.road-stop`, `.road-time` | Drei Schritte mit schlichten Ziffern |
| Film | `.player`, `.stage`, `.stage-svg`, `.big-play`, `.controls`, `.ctl-play`, `.ctl-rail`, `.ctl-track`, `.ctl-fill`, `.ctl-mark`, `.ctl-time`, `.ctl-chapters`, `.film-caption` | Bühne auf der Nacht, Kapitel „Eingefügt“ und „Mit Siebwrite“ |
| Einsatzorte | `.board`, `.card`, `.card-a` … `.card-d` | Papierkarten auf der Nacht |
| Datenschutz-Abschnitt | `.mine`, `.mine-text` | Text ohne Siegel |
| Fragen | `.faq`, `.faq-list`, `details` | Haarlinien-Liste |
| Ratgeber | `.guide`, `.crumbs`, `.answer`, `.howto`, `.compare`, `.compare-wrap`, `.copy-box`, `.more-guides`, `.guide-cta`, `.aside` | Lesespalte ohne Karte; Antwort als erster, größerer Absatz; eigener Schluss je Seite |
| Abschluss | `.end` | Ein Satz und der Knopf |
| Fuß | `.foot` | Links mit 44px Trefferfläche |

## Ton der Texte

- Kurze deutsche Sätze. Ein Gedanke pro Satz.
- Wir sagen **du**. Nie „Sie“, nie „man“.
- Verben vorn: „Schreib dein Alphabet.“ „Fehlende Zeichen jetzt schreiben.“
- Sagen, was ist, ohne Vorwurf und ohne Ausrufezeichen: „Noch nichts geschrieben“, „Feld gelöscht“. Wenn es weitergeht, den nächsten Schritt nennen.
- Keine Werbesprache, keine Ausrufezeichen-Ketten, keine Fachwörter ohne Not. „Handschrift“ statt „Font“, „Kästchen“ statt „Zelle“.
- Zahlen als Ziffern: „1 von 11“.

## Do und Don't

**Do**

- Gold nur als flache Farbe für Hauptaktion, Auswahl, nächstes Kästchen, aktiven Schritt und Fokus.
- Tinte nur auf Papier.
- Schatten dunkel und nach unten links. Helligkeit über Ebenen, nicht über Effekte.
- Auswahl als klarer Rand, Fokus als Ring mit Nachtspalt.
- Neue Flächen einer der drei Ebenen zuordnen und deren Tokens nutzen.
- Neue Bewegung nur mit `transform`/`opacity` und mit Abschaltung bei weniger Bewegung.
- Trefferflächen ab 44px, Text ab 4,5:1.

**Don't**

- Kein Schein: kein `text-shadow` mit Unschärfe, kein farbiger Hof, kein Lichtkegel, keine Glanzkugel, kein Korn, kein Glanzlicht unter dem Zeiger.
- Keine Versalien-Labels, kein Eyebrow, keine Mittelpunkt-Ketten, kein Siegel mit Ringtext.
- Keine Endlos-Animation; nichts bewegt sich länger als 5 Sekunden von selbst.
- Keine blau-violetten Verläufe, keine bunten Akzente, keine Emoji.
- Keine Karten mit farbigem Rand links.
- Kein Glas mit Unschärfe als Dekoration. Neue `backdrop-filter` nur, wenn etwas über Inhalt gleitet.
- Gold nicht als Schrift auf Papier, Tinte nicht auf der Nacht.
- Keine zweite Display-Schrift, keine Display-Schrift in der App, kein Kursiv-Akzent. Keine Schrift von einer Sättigungsliste (Instrument Serif, Playfair, Fraunces, DM Serif, Cormorant, Newsreader, Space Grotesk …).
- Kein „warmer“ Ausweg über Creme, Pergament, Korn oder Handschrift als Display-Schrift.
- Keine Schriften von fremden Servern.

## Entscheidungen (Dezember 2026, Weg A „ohne Schein“)

Prüfung: `node .claude/skills/siebwrite-design/pruefen.mjs`. Regeln und Belege: `.claude/skills/siebwrite-design/regeln.md`.

| Was | Warum | Regel |
|---|---|---|
| Lichtkegel, Goldwaschungen, Glanzkugeln, Cursor-Glanzlicht, Lichtsaum (`--rim`), `--glow-text` und das Korn sind entfernt. | Ungefragter Glow ist das Merkmal, das Laien am häufigsten als „KI“ nennen; der Lichtkegel steht bei Impeccable als `radial-spotlight-glow`. Das Korn war nur gegen Banding der Verläufe da. | G01, G02, G04 |
| Display-Schrift ist Brygada 1918 500 statt Instrument Serif. | Instrument Serif steht auf mehreren Sättigungslisten. Gewählt durch Rendern von vier Kandidaten mit echtem DE/EN-Text (Brygada 1918 500, Castoro 400, Rethink Sans 600, IBM Plex Sans 600): Nach den Probebildern (eigene Einschätzung) trägt Brygada die langen deutschen Wörter („Handschrift“, „abschreibst“) ruhig, hat klare Umlaute und ß und wirkt in 500 nicht modisch schmal; mit 14,4 KB ist sie leichter als Instrument Serif (15 KB). Sie steht auf keiner geprüften Liste. Name, Ruf oder Themenbezug waren kein Grund. | G11 |
| Titelschrift entschieden: Brygada 1918 500 (Besitzer, 16. Dezember 2026). Der Vorschau-Schalter `?schrift=plex` (Titel in IBM Plex Sans 600) und sein CSS (`html[data-schrift="plex"]`) sind entfernt. | Der Besitzer hat beide Wege an den Bildern verglichen (`echt-shots/nachher/x-landing-desk-weg1-plex.png` gegen die Startseite mit Brygada) und Brygada gewählt. Damit trägt die Handschrift auf dem Papier die Kühnheit, die Titel haben eine ruhige eigene Stimme daneben. Plex Sans 600 hätte eine schriftliche Begründung gebraucht, weil Impeccable IBM Plex für werbende Flächen als Standardgriff führt. | G11 |
| `@font-face "Brygada Ersatz"` (nur `local()`, `size-adjust`). | Verhindert den Sprung des Titels beim Schrifttausch. Lädt keine Datei. Die Fassung von `pruefen.mjs` in `.claude/skills/siebwrite-design/` zählt `@font-face` ohne `url()` nicht mehr mit. | Q07, CLS |
| Zeichen: handgeschriebenes „e“ auf der Linie (Nachbesserung M1). | Vorher war die Wortmarke nur gesetzter Name, das Favicon ein anderes Motiv und `og.png` noch in Instrument Serif auf cremefarbenem Papier. Das „e“ ist der Buchstabe, den Besucher auf der Startseite zuerst selbst schreiben; es kommt aus dem Produkt, nicht aus einer Bildsprache für Schreib-Apps (Feder, Stift). | G16, G22, G24 |
| Papier der Landing kühles Weiß (`#f8f9fa`) statt Creme; keine Lochung, kein Füller, kein Klebeband. | Exportiert wird eine GoodNotes-Seite mit Kugelschreiber-Strichen; Creme, Lochung und Füller waren Schulrequisiten, die auf vielen generierten Seiten zum Thema „Schreiben“ stehen (eigene Einschätzung). | M8 |
| IBM Plex Mono entfällt ganz. | Mono war nur für Labels, Kicker und Zahlen im Einsatz; Zahlen stehen jetzt in Plex Sans mit `tabular-nums`. Spart 20 KB je Seite. | G09 |
| Goldenes Farbrad (`conic-gradient`) im „+“-Farbfeld bleibt. | Es ist ein Bedienelement für die Farbwahl, kein Dekor. Markiert mit `/* erlaubt: Farbrad */`. | G02 |
| Leeres liniertes Blatt ohne JavaScript (`.sheet:empty`). | Ohne JS lag die Haftnotiz sonst im Kopf der Seite; zugleich ist die Größe des Blatts ab dem ersten Bild reserviert. Die Lineatur ist ein linearer Verlauf und braucht keine Ausnahme in `pruefen.mjs`. | Inhalt ohne JS, CLS |
| IBM Plex Sans 400 (latin) wird auf jeder Seite vorgeladen, die Vorschau der App hat vor dem ersten Satz schon A4-Format (`width="595" height="842"`). | Gemessen (Dezember 2026): Ohne Vorladen kam die Textschrift nach dem ersten Bild, Absätze brachen neu um und schoben die Seite (CLS bis 0,34 auf /ki/ bei 834 px); die leere Vorschau war 2:1 und sprang beim ersten Satz auf A4 (CLS 0,11 in „Setzen“ bei 1180 × 820). Danach höchstens 0,05. | Q10, CLS |
| Abgleich-Punkt am Profilbild und im Konto-Fenster: pulsiert nur, solange ein Abgleich läuft oder gleich kommt (`pending`). Ohne Token („Zuletzt abgeglichen“, „Nicht abgeglichen“) steht ein stiller Ring (`stale`), bei offener Wahl ein stiller Goldpunkt (`ask`). | `pending` ist eine Ausnahme in `pruefen.mjs` und darf nur echtes Warten heißen, das von selbst endet. Vorher pulsierte der Punkt nach jedem abgelaufenen Token ohne Ende. `tests/sync.test.mjs` prüft jeden Zustand. | G05, WCAG 2.2.2 |
| Antwort und Frage unter der Exportleiste (`.gn-result`) haben einen hellen Rand statt eines goldenen. Solange die Frage zum Link offen ist, ist „Als neue Handschrift speichern“ der einzige Goldknopf; „Als GoodNotes importieren“ tritt so lange zurück. | Gold heißt Hauptaktion, Auswahl oder Fokus, und je Ansicht gibt es einen Hauptknopf. | G22, G31 |
| Die Meldung fängt jeden Tipp auf ihrer Fläche ab und liegt nie auf der Exportleiste (sie rückt darüber). | Ließ sie Tipps durch, öffnete ein Tipp auf ihren Text den Knopf darunter; am Handy traf „Als GoodNotes importieren“ kurz vor dem Seitenende ihr „Rückgängig“. | Q-Leitplanke Tippziele |
| Mond-Siegel „echt von Hand“ gestrichen. | Irreführend (die Schrift ist gesetzt, nicht von Hand geschrieben) und eine Endlos-Drehung. Die Angaben aus dem Ring stehen schon in FAQ und Datenschutz-Abschnitt. | G25, G05 |
| „Setzen“ ab 700 px zweispaltig (vorher 900 px); das Bedienfeld ist in Text (`.panel-text`) und Einstellungen (`.panel-settings`) geteilt, die Vorschau steht dazwischen. Schmaler: Handschrift, Text, Vorschau mit Fehlt-Hinweis und Speichern, danach Format, Papier, Farbe. Mit Bildschirmtastatur rücken Kopf und Vorschau an den sichtbaren Ausschnitt (`--kb-top`, `--kb-h` aus `visualViewport`). | Auf dem iPad hochkant begann die Vorschau bei 1098 von 1194 px und war beim Tippen verdeckt, am Handy lag sie zwei Bildschirme tief (Roadmap R09, gemessen). Die Reihenfolge im HTML ist die schmale; zweispaltig stellt das Raster die Vorschau rechts daneben. Schmal folgt die Tab-Reihenfolge dem Bild. Zweispaltig nicht ganz: Nach dem Text springt der Fokus in die rechte Spalte (Fehlt-Hinweis, Neu mischen, Speichern) und dann zurück nach links unten zu Format, Papier und Farbe. Das ist die Reihenfolge der Arbeit (Text, ansehen und speichern, feinstellen) und Zeile für Zeile die des Rasters, aber nicht Spalte für Spalte; vorher lief der Fokus am Rechner erst durch die ganze linke Spalte. Eine Reihenfolge je Breite ginge nur mit Umhängen im DOM per Skript oder mit `reading-flow`, das Safari nicht kennt. Die Handschrift-Karten stehen dort zu zweit, sonst würde „Schreibschrift“ abgeschnitten. | Q-Leitplanke Tippziele, CLS |
| Handy: Der Kopf bleibt bis 352 px Breite eine Zeile (52 statt 98 px); dort steht nur das Zeichen, der Name bleibt im Link für Screenreader, unter 390 px fallen die Ziffern vor den Schritten weg. Das × eines Kästchens nimmt erst 1,2 s nach dem letzten Strich Tipps an und ist so lange weg; seine 44-px-Fläche reicht nach oben in den Rand und endet an der Schreibfläche. Farbfelder 40 px in 48 px Fläche. | Auf dem iPhone nahm der zweizeilige Kopf mit Tastatur fast den ganzen Ausschnitt; das × war nur 22 px groß (der Kopf schnitt seine Fläche ab) und lag direkt über der Schreibfläche, ein Finger für den nächsten Strich löschte das Kästchen (Roadmap R26, gemessen). Das Zeichen ist überall dasselbe „e“ und trägt den Namen allein. | Q-Leitplanke Tippziele, G16 |
| Schmaler als 500 px zwei statt drei Spalten (Kästchen 157 statt 95 px breit), dazu der Umschalter „Ein Zeichen groß“: ein Kästchen über die Breite, nach 1,5 s Pause kommt das nächste leere, mit dem Finger blättert ein Wisch seitlich über den Rand des Kästchens (ein Strich, der in der Schreibfläche bleibt, blättert nie, auch schnell und gerade nicht). Ein schneller, gerader Fingerwisch mindestens 20 px über den oberen oder unteren Rand eines Kästchens scrollt statt zu zeichnen; kann die Seite in diese Richtung nicht scrollen, bleibt er ein Strich. Unter 560 px rückt die Einleitung zusammen. | Am Handy lagen die Kästchen erst bei 560 px und waren zu klein für den Finger, ein Wisch über die Kästchen zeichnete statt zu scrollen (Roadmap R20, gemessen). Wischer gelten nur für den Finger und nur, solange kein Stift erkannt ist: Stift und Handballen-Sperre bleiben wie vorher. Der Umschalter ist eine Auswahl, kein Hauptknopf, deshalb Goldrand statt Goldfläche. | Q-Leitplanke Tippziele, Bewegung nur als Rückmeldung |
| Bei „Ein Zeichen groß“ liegt die Meldung nie auf dem Kästchen: Reicht es bis an den unteren Rand, steht sie links daneben (Rechner, iPad quer), ohne Platz daneben oben unter dem Kopf (iPhone mit den Leisten von Safari, iPad 768 px hochkant). Der Hinweis beim Einschalten nennt den Weg zum Blättern, den es gerade gibt (Finger über den Rand, mit Stift die Pfeile, ohne Touch die Pfeiltasten), und geht weg, sobald der Modus aus ist oder „Setzen“ offen ist. | Die Meldung fängt Tipps ab (siehe oben); 6 bis 9 s lang gingen Striche in der Unterlänge dort ohne Rückmeldung verloren (gemessen am Rechner 1440 × 900 und auf dem iPad quer). Mit Stift blättert der Finger absichtlich nicht, der alte Text war dann falsch. | Texte wahr, Q-Leitplanke Tippziele |
| Am Handy klebt die Speichern-Leiste nur innerhalb von Blatt und Leiste (`.sheet-page`), nicht in der ganzen Vorschau. Segmentschalter: jede Wahl mindestens 44 px breit; unter 360 px und in „Setzen“ zweispaltig bis 759 px 11 statt 16 px Innenabstand. | Die Leiste stieg im ersten Bildschirm von „Setzen“ bis über „Neu mischen“ und „1/1“ (bei 390 × 844 halb verdeckt, bei 412 × 780 ganz). „A3 A4 A5 GoodNotes“ ragte zwischen 700 und 743 px bis zu 21 px über das Bedienfeld, bei 320 px 24 px (gemessen). | Q-Leitplanke Tippziele |
| Kopf der App: abgemeldet „Geräte verbinden“ / „Connect devices“ als ruhiger Knopf ohne Fläche, Rand und Glas (Schrift wie der Sprachlink, Zeichen zwei Geräte, am Handy nur das Zeichen). Der Google-Knopf nach Googles Vorgaben (dunkle Variante, buntes G, „Weiter mit Google“) steht erst im Fenster, darüber ein Satz: wozu (Handschrift auf allen Geräten abgleichen), dass es freiwillig ist und dass Siebwrite ohne Konto funktioniert. Angemeldet bleibt das Profilbild mit dem Abgleich-Punkt. | Im Kopf war das Google-Feld mit dem bunten G das auffälligste Element, obwohl Siebwrite ohne Konto auskommt. So sieht die Anmeldung wie eine Pflicht aus (Roadmap R16, Befund UX-16). Der Knopf heißt nach dem, was er tut, das Fenster trägt denselben Titel. `tests/e2e/cloud.test.mjs` prüft Kopf und Fenster auf Rechner, iPad und Handy, DE und EN. | G03, G22, T07, Texte wahr |
| Kein Schalter „Bewegung aus“. Stattdessen gemessen: Auf allen Seiten (Startseite, App, Ratgeber, /ki/, Rechtliches, je DE und EN, 404) endet jede Bewegung, die von selbst startet, nach höchstens 5 s, auch was erst beim Scrollen anläuft. Alles, was von selbst startet (Himmel, Beispiel im Blatt, Radierer, Einblenden), teilt sich ein Fenster von 4,5 s (`landing/motion.js`): Wer später anfängt, bekommt nur den Rest, unter 1 bis 1,6 s steht er gleich fertig da. Erst eine Handlung (Scrollen, Tippen, Taste) öffnet ein neues Fenster. Keine CSS-Animation ist länger oder endlos geplant. Der Film läuft nur auf Knopfdruck und hat Pause. | WCAG 2.2.2 verlangt einen Schalter nur für Bewegung, die von selbst startet und länger als 5 s läuft, und zählt, was man sieht, nicht die Datei. Weglassen vor Neubauen: Ein Schalter für nichts wäre ein weiteres Bedienelement im Fuß. Vorher hatte jede Datei ihre eigenen 4,5 s; im Hero liefen Himmel und Beispiel versetzt, zusammen 5,1 s, mit spät geladenen Schriften 6,9 s. Jetzt gemessen 4,5 s, auch mit späten Schriften, vierfach gedrosselter CPU und langsamem Netz. `tests/e2e/design.test.mjs` legt alle Läufe von requestAnimationFrame und alle Web-Animationen einer Seite (mit ihrer echten Start- und Endzeit) zusammen, vor dem Scrollen und danach, dazu ein Lauf mit 2,5 s späten Schriften; kommt eine Bewegung über 5 s dazu, schlägt er fehl, und dann braucht es den Schalter (`localStorage` `siebwrite.still`, `sky({ still })`, Film ohne Autoplay). | G05, G26, WCAG 2.2.2 |
| Arbeitsblatt: Ein Tipp auf eine Linie legt sofort ein Feld an, auch wenn gerade eines gewählt ist; gibt es für die Stelle schon eins, wird es gewählt. Die Eingabe am Feld ist eine Zeile (52 statt 124 bis 137 px): Text, Papierkorb (44 px, Name „Feld löschen“), „Fertig“, Enter heißt Fertig. Sie steht unter dem Feld nur über leerem Papier, sonst darüber. Am Handy ist sie beim Tippen eine Leiste über der Bildschirmtastatur, die Speichern-Leiste tritt so lange zurück. | Vorher wählte der erste Tipp neben ein gewähltes Feld nur ab, für jede Antwort brauchte es zwei Tipps; die zweizeilige Eingabe darunter verdeckte die nächste Frage (Roadmap R36). Über dem Feld liegt, was man schon gelesen hat; darunter liegen die nächste Frage und die Linie, die man als Nächstes antippt. Die Leiste folgt `visualViewport`, weil Safari bei offener Tastatur nur den sichtbaren Ausschnitt verkleinert. Das Blatt blendet nur noch rückwärts gefüllt ein (`page-in … backwards`), sonst hinge die feste Leiste am Blatt statt am Fenster. | G03, G07, Ziele ≥ 44 px |
| Arbeitsblatt ab 700 px: Segmentschalter „Breite einpassen“ / „Seite einpassen“ („Fit width“ / „Fit page“) über dem Blatt, voreingestellt Breite. Mit Breite füllt das Blatt die Spalte und klebt nicht (`.compose.is-fit-width`), mit Seite gilt die Regel von R09 (ganze Seite samt Speichern im Fenster). Der Schalter steht nur da, wo beides mehr als 24 px auseinanderliegt (iPad quer, Rechner), und die Wahl bleibt gespeichert. | Am Laptop mit 1366 × 768 war das Blatt 331 px breit, gedruckte 11-Punkt-Schrift darauf 6 px groß (Roadmap R36). Jetzt 661 px, die Schrift 12 px. Die ganze Seite im Blick bleibt als Wahl, weil man beim Prüfen vor dem Speichern das Blatt als Ganzes sehen will. Gold nur als flache Wahl im Segment, wie bei „Leeres Blatt / Arbeitsblatt“. | G13, G31, Ziele ≥ 44 px |
| Arbeitsblatt: Die Eingabe am Feld wächst mit Umschalt+Enter bis vier Zeilen (44 bis 110 px), darüber rollt sie. Textfeld und Rand sind ein Stück (`.sedit-field`, 12 px Luft links und rechts, der goldene Ring liegt um beides). | Die einzeilige Eingabe schnitt mehrzeiligen Text ab, und langer Text lief bis an den Rand (Prüfung R36). Ein Feld auf dem Blatt kann mehrere Zeilen haben; man soll sehen, was man getippt hat. Bei vier Zeilen ist Schluss, damit die Eingabe die nächste Frage nicht zudeckt. | Ziele ≥ 44 px, Fokus sichtbar |
| Die Leiste über dem Arbeitsblatt (Seiten, Einpassen, Neu mischen) bleibt eine Zeile: Sie misst sich (`squeezeBar()`) und rückt in Stufen zusammen, „Neu mischen“ als Zeichen mit Namen für Screenreader und Tooltip, engere Segmente, bei einer Seite ohne Pfeile, zuletzt „Breite“ / „Seite“. Bricht sie trotzdem um (Englisch, 700 px, zwei Seiten), zieht „Seite einpassen“ die zweite Zeile ab (`--bar-extra`). | Auf Deutsch brach die Leiste im iPad quer (1024 bis 1133 px) und in Spalten unter 590 px um; das Blatt sprang beim Erscheinen der Wahl 52 px nach unten, und mit „Seite einpassen“ stand „Speichern“ bei 760 × 600 unter dem Fensterrand. Gemessen statt nach Breiten geraten, weil Schrift und Sprache die Breite bestimmen. | Ziele ≥ 44 px, CLS |
| Google lädt erst nach „Weiter mit Google“ im Fenster, nicht schon beim Öffnen von „Geräte verbinden“. Eine Zeile unter den Knöpfen (`#cloud-note`, `role="status"`) sagt „Google wird geladen …“, ob es nicht lud (rot, Fenster bleibt offen) oder dass ein zweiter Tipp nötig ist, weil der Browser das Google-Fenster nur direkt nach einem Tipp öffnet. Solange der Knopf wartet, ist er nur gedimmt (`aria-disabled`), damit der Fokus bleibt. | Der Name „Geräte verbinden“ nennt Google nicht; trotzdem ging beim Öffnen eine Anfrage an accounts.google.com, und die Datenschutzerklärung stimmte nicht mehr. War Google gesperrt, schloss sich das Fenster sofort, und die Erklärung war nie zu sehen. Ein gesperrter Knopf verlor den Fokus an die Seite. | Keine fremden Server vor der Einwilligung, Texte wahr, Fokus sichtbar |
| Arbeitsblätter auf Startseite und im Ratgeber (R14): zwei echte Vorschauen aus der App als JPEG (740 × 580, 20 bis 37 KB), nebeneinander, unter 560 px untereinander, mit Breite und Höhe im HTML und `loading="lazy"`. Papierschatten wie bei den Karten (`--paper-drop`); nebeneinander liegt das Vorher-Bild über dem Nachher-Bild, untereinander umgekehrt. Auf der Startseite höchstens 940 px breit. | Das Ausfüllen von Arbeitsblättern stand auf keiner Seite. Ein echtes Bild vom Produkt zeigt es ehrlicher als eine gebaute Illustration. Der Schatten fällt nach links unten und lag sonst auf dem anderen Bild. Schmaler als die Spalte, damit die Handschrift im Hero das Größte auf der Seite bleibt. | G25, G28, CLS ≤ 0,1 |
| Vergleichstabelle im GoodNotes-Ratgeber mit sieben Spalten (R12, neu „Text bleibt auf dem Gerät“): Tabellen mit sieben Spalten sind mindestens 720 px breit, darunter wischt man sie seitlich wie die mit fünf. Zellen in kurzen ganzen Satzteilen, Quellen und Stand unter der Tabelle. | In der 760-px-Spalte brachen die Zellen bei 1440 × 900 Wort für Wort um. Fremde Angebote stehen nur mit dem, was ihre Anbieter selbst angeben. | Q01, T17 |
| Fuß jeder Seite mit „Quellcode auf GitHub“ als gewöhnlichem Link (R25), ohne Logo und ohne Zähler. Die App-Seiten haben dieselbe Linkvorschau wie die Startseite (`og.png`, `og-en.png`). Die 404 bleibt eine Seite ohne Fuß; Adressen mit `#gn…` oder `#text=` leitet sie in die App. | Der Code ist offen, das soll man finden, ohne dass eine Plakette oder ein Knopf von GitHub lädt. Geteilte Links führen in die App und sahen in Chats ohne Vorschau aus. „Unterstützen“ und Search Console brauchen Konten des Besitzers und fehlen deshalb. | G16, G25, keine fremden Server |
| „Ruhige Hand“ steht als Regler unter den Kästchen, mit einem Satz, wofür er ist; „Stift erkannt“ steht rechts neben dem Fortschritt statt in der Werkzeugleiste. Die leere Spur aller Regler ist flaches Grau (`rail`, #6b6860) statt Mulde. | In der Werkzeugleiste kostete der Regler am Handy allen eine Zeile (die Kästchen begannen 77 px tiefer), unter 1100 px stimmte die Tab-Folge nicht mit dem Bild, und auf dem iPad quer brach „Weiter zum Setzen“ um, sobald „Stift erkannt“ erschien: Die Kästchen sprangen unter dem Stift 52 px nach unten. Der Regler ist freiwillig und für wenige (Roadmap R29, Reichweite 1); unter den Kästchen verschiebt er nichts. Wie die Fußleiste ist er unsichtbar, bis app.js die Kästchen eingefügt hat, sonst rutschte er beim Start nach unten (CLS am Handy gemessen 0,20 statt 0,03). Der Chip im Fortschritt ist nicht höher als die Zeile, sein Erscheinen verschiebt nichts mehr (außer bei sehr langer Zeile „Varianten, freiwillig: …“ auf schmalen Geräten). Die Mulde (`rgba(0,0,0,.55)`) hob sich mit 1,1:1 von Nacht und Panel ab; bei Wert 0 sah man nur den goldenen Griff. | Q01 (Bedienelemente ≥ 3:1), WCAG 2.4.3, CLS |
| Mehrere Arbeitsblätter (R19): unter „Arbeitsblatt“ die Liste „Weitere Blätter“ (ohne offenes Blatt „Deine Blätter“), je Blatt eine Knopfzeile mit Name und „1 Seite, 2 von 5 Feldern ausgefüllt“, daneben ein × wie bei den Feldern; Löschen mit Rückgängig. Der Name steht ganz da und bricht um, auch mitten im Wort (Unterstriche aus Downloads), nie mit „…“. Das offene Blatt löscht „Löschen“ (vorher „Entfernen“), die Meldung heißt in beiden Fällen „„Name“ gelöscht“; was kurz nacheinander gelöscht wird, holt ein „Rückgängig“ zusammen zurück („2 Blätter gelöscht“). Nach dem Löschen nimmt die Liste 0,7 s lang keinen Tipp an. Die Liste steht beim Start sofort da (aus dem localStorage), nicht erst, wenn das Blatt geladen ist. Keine Rückfrage beim Öffnen eines weiteren Blatts, die Meldung danach sagt, wo das vorige liegt. Gefragt wird nur, wenn das offene Blatt nicht gespeichert werden konnte und Felder Text haben. | Ein zweites Blatt überschrieb das erste samt Antworten (Roadmap R19). Seit jedes Blatt bleibt, geht beim Öffnen nichts verloren; eine Frage, die nichts schützt, wäre ein Tipp mehr. Der Stand je Blatt zeigt, wo noch Antworten fehlen. Kein Gold in der Liste: Sie ist keine Auswahl, das offene Blatt steht oben im Namen. Prüfung: Abgeschnitten sahen „Arbeitsblatt Biologie Klasse 7b Fotosynthese“ und „… Zellatmung“ am Handy und iPad hochkant gleich aus. Ein Doppeltipp auf × löschte auch das Blatt, das danach unter den Finger rückte, und nur das letzte ließ sich zurückholen. „Entfernen“ klang nach Schließen, löschte aber samt Antworten (ein Knopf heißt, was er tut). Die Liste kam erst nach IndexedDB und schob am Rechner die Einstellungen nach unten (CLS mit acht Blättern 0,171). | Texte wahr, Ziele ≥ 44 px, G22, T18, CLS ≤ 0,1 |
| „Antworten einfügen“ (R15): Ankreuzen „Nur leere Felder füllen“ nur, wenn ein Feld schon Text hat; darunter eine Zeile (`role="status"`), die beim Tippen sagt, wie viele Antworten ohne Feld bleiben, wegfallen oder Text überschreiben. Die Meldung danach hat „Rückgängig“. PDF mit Passwort (R27): eigenes Fenster mit einer Zeile Passwort, Fehler in Rot darunter. | Vorher überschrieb „Verteilen“ eigene Antworten ohne Rückgängig, und überzählige Antworten fielen still weg. Das Häkchen ist eine Auswahl und darf golden sein; das Eingabefeld hat 16 px, sonst zoomt Safari auf dem iPhone hinein. Lange Dateinamen ohne Leerzeichen brechen in allen Fenstern (`.dialog`, `overflow-wrap: break-word`) und im Namen des offenen Blatts um; vorher liefen sie über den Rand, und am Handy wurde die Seite bis 782 px breit. RTF hat einen eigenen Hinweis ohne Word: Es kommt oft aus TextEdit oder WordPad. | G22, Ziele ≥ 44 px, Fokus sichtbar, Texte wahr |
| Nach der Basis stehen die freiwilligen Erweiterungen als kurze Textknöpfe in einer Zeile unter dem Hinweis („+ 5 Durchgänge“, „+ Akzente“, „+ Mathe-Zeichen“; englisch „+ 5 more rounds“, „+ Accents“, „+ Maths symbols“, `.more-row`). Was eine Gruppe enthält, sagt der Hinweis nach dem Tipp. Den Abstand darüber tragen die Knöpfe, nicht die Reihe. Akzente und Mathe-Zeichen sind eigene Kästchen hinter den Varianten; ihr Knopf geht weg, sobald darin etwas steht, wie bei den Durchgängen. | Akzente brauchen wenige, aber wer sie braucht, spart Dutzende Kästchen für é, á, ñ … (Roadmap R44). Ein Textknopf ohne Fläche wie der vorhandene lässt Gold bei „Fertig, jetzt Text setzen“. Die Knöpfe erscheinen mit dem letzten Strich der Basis, wenn der Stift schon über dem nächsten Kästchen ist. Mit den langen Namen („+ 5 Durchgänge für mehr Abwechslung“, „+ Akzente für é, ñ, ç“ …) brachen sie am Rechner und auf dem iPad hochkant in zwei Zeilen um, und die Kästchen sprangen 88 statt 50 px nach unten; die leere Reihe schob sie vorher schon 6 px tiefer. Kurz passen alle drei bei 1440, 1180, 820 und 390 px in eine Zeile, deutsch und englisch. | G31, Ziele ≥ 44 px, CLS |
| Ankreuzkästchen auf Arbeitsblättern (R48): über jedem erkannten Kästchen eine durchsichtige Fläche (`.scheck`), das Kreuz malt die Vorschau in der Tinte der Handschrift. Fokus als Ring in Tinte (`--paper-ink`) mit 2 px Abstand, mit der Maus ein leiser blauer Rand. Die Trefferfläche für Maus, Finger und Stift misst mindestens 11 mm auf dem Blatt und mindestens 44 px auf dem Bildschirm (iPad hochkant etwa 22 mm, Handy etwa 26 mm); bei zwei Kästchen in Reichweite gewinnt das nähere. Sie liegt nicht im DOM, sondern in `boxAt()` und `tap()`. Über die 11 mm hinaus gilt sie nur, wo keine Linie und keine Tabellenzelle ist. Ein Feld ohne Linie endet vor erkannten Kästchen. | Ein 4-mm-Kästchen ist auf dem iPad hochkant nur 8 px groß, quer 12 px, am Handy 7 px. Mit fest 11 mm war die Trefferfläche am Handy 19 px, auf dem iPad hochkant 22 px: Ein Fingertipp knapp daneben legte ein Feld von 40 mm über beide Optionen. Ein eigenes Element mit 44 px hätte über die Beschriftung und das Nachbarkästchen gereicht, deshalb rechnet `tap()` die Fläche aus der Ansicht. An Linien hat das Feld Vorrang, sonst bekäme eine Antwortlinie dicht unter einer Ankreuzzeile kein Feld mehr. Gold auf Papier ist verboten, auf Papier wird der Fokus zu Tinte. Das Kreuz soll aussehen wie das, was man exportiert. | Ziele ≥ 44 px, Fokus sichtbar, verbotene Paare |
| Felder auf Arbeitsblättern mit der Tastatur (R52): `.sbox` ist fokussierbar, der Fokus ist derselbe Ring in Tinte wie bei `.scheck` (2 px, 2 px Abstand). Den Fokus bekommt das Feld nur von der Tastatur (Tab, Esc, Enter, „Fertig“ per Taste); nach einem Klick oder Tipp daneben steht er nirgends. Springt ein Feld per Pfeil außer Sicht, rollt die Seite mit; nach dem Löschen des letzten Felds steht der Fokus auf „Feld hinzufügen“. „Feld hinzufügen“ ist ein gewöhnlicher Knopf (`.btn`) neben „Antworten einfügen“, kein Hauptknopf. Findet er keine leere Stelle, sagt die Meldung, was geht: dorthin tippen oder ein Feld aufziehen. | Gold auf Papier ist verboten; das gewählte Feld trägt schon einen Rand in Tinte, der Fokusring liegt außen und bleibt davon zu unterscheiden. Der Knopf ist eine Nebenaktion, die Hauptaktion bleibt Speichern. Prüfung: Nach einem Klick daneben blieb der Ring am abgewählten Feld stehen und sah aus wie eine Auswahl, die Pfeiltasten verschoben das Feld auf die nächste Aufgabe. Ein Sprung per Pfeil führte das fokussierte Feld unter den Fensterrand (WCAG 2.4.11), und nach dem Löschen des einzigen Felds fing die Tastatur oben auf der Seite an (WCAG 2.4.3). „Kein Platz mehr“ kam, obwohl rechts die halbe Seite frei war. | Fokus sichtbar, Ziele ≥ 44 px, verbotene Paare, WCAG 2.4.3, 2.4.11, T16 |
| Format als Auswahl (`.select`, R45) statt Segmentschalter: Seiten (A4, A5, A3, Letter, GoodNotes), Karten (A6, A6 quer, A7 quer) und Umschläge (DL, C6) als Gruppen in einem `<select>`, 48 px hoch, 16 px Schrift, höchstens 320 px breit, rechts ein Pfeil nach unten (`#i-down`). Darunter der Hinweis, wie man im Text mittig und rechts setzt und eine neue Seite beginnt. | Zehn Formate passen in keinen Segmentschalter, am Handy nicht einmal vier ohne engeren Innenabstand. Die Liste malt das Betriebssystem (am iPad ein Popover), dunkel wie die Seite (`color-scheme: dark`); sie ist ohne eigenes Skript mit Tastatur und Screenreader bedienbar. 16 px, sonst zoomt Safari beim Antippen hinein. Kein Gold: Eine Auswahl im Feld ist keine Hauptaktion; der Fokus ist derselbe Ring wie bei den Eingabefeldern. Der Hinweis steht beim Format, nicht unter dem Textfeld: Dort schob eine dritte Zeile die Vorschau am Handy unter die erste Bildschirmhöhe. | Ziele ≥ 44 px, Fokus sichtbar, G31 |
| Karteikarten als dritte Wahl unter „Worauf schreiben“ (R31). Die Rinne dieses Schalters darf umbrechen (`.seg-wrap`): Bis 439 px Fensterbreite haben die Wahlen 8 px Innenabstand. Passen sie trotzdem nicht in eine Zeile (Handy unter 375 px, schmale Spalte ab 700 px), steht „Karteikarten“ allein in der zweiten Zeile über die ganze Breite, die Rinne hat dann runde Ecken (25 px) statt Kapselform. Im Bedienfeld statt des Formats „Kartengröße“ (Segmentschalter A6 quer, A7 quer) und ein Häkchen für den Druckbogen; die Anleitung zum beidseitigen Druck steht erst da, wenn das Häkchen gesetzt ist. Ein Hinweis in Gelb (`hint-warn`, `role="status"`) nennt Karten, auf die der Text nicht passt. | Drei deutsche Wahlen brauchen mit 8 px Innenabstand 292 px. Am Handy mit 390 px (Spalte 310 px) bleibt so die Vorschau, wo sie war, auch wo die Schrift ein paar Prozent breiter läuft. Mit 10 px (304 px) blieben 6 px frei; im Browser-Test auf GitHub brach die Rinne um, und die Vorschau rückte 46 px tiefer (siehe Werkzeugleiste unten); gekürzte Namen („Blatt“, „Karten“) wären unklar. Umbrechen hält jede Wahl bei 44 px und ihren vollen Namen. Die Karten sind ein eigener Text: Wer zwischen Brief und Karten wechselt, verliert keinen. | G13, Q08 |
| Schullineatur als fünftes Papier (R47): Vorschaubild mit vier Linien je Zeile, Name „Schullineatur“ mit weichem Trennstrich nach „Schul“ (`&shy;`; englisch „Primary ruled“). Fünf Papiere stehen in einer Reihe, wo das Feld gut 380 px breit ist; am Handy und in der zweispaltigen Ansicht bis 999 px in zwei Reihen zu drei und zwei. „Zum Nachspuren“ ist ein Häkchen (`.check`) mit einem Satz darunter, was es tut, dass es dafür vorerst keine GoodNotes-Datei gibt (bis R39 hieß es „nur als PDF“; seitdem gehen auch SVG und PNG) und dass die Größe auf der Schullineatur bis 15 mm reicht. Mit dem Häkchen ist „Als GoodNotes importieren“ aus (wie bei „Nur ansehen“), der Satz unter den Knöpfen sagt warum. | Vier Papiere passten mit 59 px Text je Kachel; fünf in einer Reihe wären am Handy 43 px schmal, unter der Zielgröße. Das Nachspuren ist eine Eigenschaft der Ausgabe, keine Farbe; als Farbfeld wäre es mit den Tinten verwechselt worden. | Q08, G22 |
| Die Werkzeugleiste beim Schreiben hält Platz für den Namen nach der Basis frei: „Weiter zum Setzen“ ist von Anfang an so breit wie „Fertig, jetzt Text setzen“ (`#to-compose::after` aus `data-done`, unsichtbar und ohne Höhe). Am Handy haben ihre Knöpfe Schrift und Innenabstand der Speichern-Leiste (14 px, 12 px statt 15 px, 14 px); „Ein Zeichen groß“ und „Fertig, jetzt Text setzen“ stehen ab 360 px in einer Zeile. | Mit dem letzten Strich der Basis wurde der Knopf gut 30 px breiter. Am Handy brach die Leiste dann um, auf dem iPad hochkant der Seitenzähler (englisch schon vorher), und die Kästchen sprangen unter dem Stift 50 und 13 px nach unten, wo der Platz knapp war. Bei 390 px blieben in der Zeile 16 px frei. Chromium ohne Fenster, wie Playwright es auf GitHub startet, rechnet Schrift mit vollem Hinting und rundet jede Zeichenbreite auf: Deutsche Knöpfe liefen dort 4 bis 9 % breiter, die Zeile brach um (lokal lief Chromium mit `--font-render-hinting=none` und blieb grün). Jetzt bleiben 43 px frei, im Browser-Test auf GitHub 31 px (gemessen). Gekürzte Namen wären unklar. | Ziele ≥ 44 px, CLS |
| Vorschau antippen mit der Tastatur (R32): Die Vorschau ist ein Tab-Ziel, solange es das Wortmenü gibt. Der Fokusring liegt in Gold um das Blatt (`.page-frame:has(#preview:focus-visible)`), nicht auf dem Canvas; ein Tipp lässt die Seite nicht aufblitzen (`-webkit-tap-highlight-color: transparent` am `#preview`). Rahmen um das Wort bleibt in Tinte. | Gold auf dem Papier ist ein verbotenes Paar, und `.page-frame` schneidet einen Ring am Canvas ab (`overflow: hidden`). Um das Blatt steht der Ring auf der Nacht wie jeder andere Fokus. Ohne die Tipp-Hervorhebung färbte Chromium bei jedem Tipp das ganze Blatt hellblau, auch auf leerem Papier. | Q-Leitplanke Fokus, G22 |
| Knöpfe mit dem Namen einer Handschrift (R49: umbenennen, löschen, nehmen, „„Name“ ersetzen“ in Frage, Fenster und beim Ansehen) brechen um (`white-space: normal`, `overflow-wrap: anywhere`), alle anderen Knöpfe bleiben einzeilig. | Namen dürfen 40 Zeichen haben; einzeilig machten sie die Seite auf dem Handy bis 454 px breit. Abkürzen hätte den Namen im Knopf anders geschrieben als in der Frage darüber. | Q-Leitplanke Tippziele, T18 |
| Serienbrief (R53) als Häkchen „Serienbrief mit Namensliste“ (`.check`) direkt unter dem Format, nicht im Textfeld. Erst mit dem Häkchen erscheinen die Liste der Namen (Textfeld, 132 px hoch, ohne Rechtschreibprüfung, Großschreibung je Wort), ein Satz, wie man sie füllt, und ein Satz mit `role="status"`, wie viele Namen und Seiten es werden; was fehlt oder wo ein langer Name den Text auf eine weitere Seite schiebt, steht dort in Gelb (`hint-warn`). Ohne Namen steht in der Vorschau „Name“, und Speichern sagt in einer Meldung mit „Zur Liste“, was fehlt, statt die Knöpfe stumm auszuschalten. | Im Textfeld der linken Spalte hätte schon die Häkchen-Zeile die Vorschau am Handy mit 390 px unter 1000 px geschoben (sie beginnt bei 985 px, `mobile.test.mjs`). Unter dem Format gehört der Serienbrief zu dem, was entsteht (Postkarte, Umschlag), und eine Schülerin, die nur einen Text setzt, sieht eine Zeile statt eines zweiten Textfelds. „Serienbrief“ kennt man aus Word; „mit Namensliste“ sagt, was dazukommt. | Q08, G13 |

## Dateien

- `style.css` – App, alle Tokens im `:root`-Block oben.
- `landing/style.css` – Landing, Ratgeber, Rechtliches.
- `ds/tokens.json` – Werte als Daten. Namen entsprechen den CSS-Variablen ohne `--`. Werte, die in beiden Stylesheets verschieden sind, tragen in der Landing das Präfix `landing.` (z. B. `landing.paper` für `--paper` in `landing/style.css`). Namen mit Punkt ohne Präfix (`metal.top`, `google.bg`) sind Teilwerte ohne eigene Variable. Schatten sind mit festen Farben aufgelöst.
- `fonts/` – Schriften und `LICENSE.txt`.
