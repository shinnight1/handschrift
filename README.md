# Handschrift

Eigene Buchstaben mit Stift, Finger oder Maus erfassen, Text damit setzen und als echte,
radierbare `.goodnotes`-Datei oder als PDF ausgeben. Reines HTML, CSS und JavaScript: kein
Framework, kein Build-Schritt, keine Abhängigkeiten.

Seite: https://siebwrite.de/ (die alte Adresse https://shinnight1.github.io/handschrift/ leitet dorthin um).
Auf `/` liegt die Startseite, die App selbst unter `/app/`. Links mit `#gn…`, `#schreiben` oder
`#setzen` auf die Startseite leitet sie in die App weiter, damit ältere Links und das Artifact
weiter ankommen. Englisch unter `/en/` (App `/en/app/`, Datenschutz `/en/privacy/`), siehe
„Zwei Sprachen“ unten.

## So geht's

1. **Schreiben:** Jedes Kästchen zeigt ein Zeichen. Auf die Grundlinie schreiben. Nach dem ersten
   Durchgang (87 Zeichen) geht Setzen schon, weitere Varianten machen die Schrift lebendiger.
   Zähler, Balken und Seiten zählen deshalb erst nur die Basis („Seite 1 von 6. Danach ist alles
   freiwillig.“); die Basis endet mit ihrer letzten Seite, die Varianten zählen danach für sich.
   Ist die Basis fertig, heißt der Knopf „Fertig, jetzt Text setzen“ und ist die Hauptaktion.
   Rückgängig: Strg+Z, auf Mac und iPad ⌘Z; auf Touch nennt die Anleitung den Pfeil.
   Bis dahin füllt der Satz leere Varianten-Plätze (2. bis 4. Variante) mit leicht verzogenen
   Kopien der ersten Form, so stark wie der Regler „Schwankung“ (bei 0 % gar nicht); gespeichert
   wird davon nichts, und jede selbst geschriebene Variante geht vor (`glyphTable()` in
   `src/profile.js`, Stärke in `src/compose.js`, im Agenten-Paket genauso).
   Wer noch mehr Abwechslung will, schaltet „+ 5 Durchgänge“ dazu: noch fünfmal alles, freiwillig.
   Daneben steht „+ Akzente“: sieben Kästchen (´ ` ^ ~ ¨ ¸ ˇ) hinter den Varianten.
   Jeden Akzent schreibt man einmal; der Satz setzt é aus e und ´, ñ aus n und ~, ç aus c und ¸,
   auch mehrere übereinander (ǘ), ohne den Punkt des i (í). Wo und wie groß der Akzent im Kästchen
   steht, zählt nicht: Er kommt mittig über den oberen Teil des Buchstabens, zu große werden
   kleiner (`accented()` in `src/layout.js`). Ein eigenes Kästchen für é geht vor. Die Akzente
   liegen wie eigene Zeichen unter `custom` (Sichern, Mitnehmen-Link, Abgleich und Agenten-Paket
   kennen sie so schon). Die Gruppe steht da, sobald darin etwas geschrieben ist; eingeschaltet
   und leer bleibt sie bis zum Neuladen, gespeichert wird dafür nichts. Solange sie leer ist,
   steht ihr Knopf als „Akzente ausblenden“ da, auch wenn „Fehlt“ sie vor dem Ende der Basis
   geholt hat; „Handschrift löschen“ und eine geladene Handschrift ohne fertige Basis nehmen leere
   Gruppen mit. Den fertigen Handschriften fehlt ˇ, dort setzt der Satz ein umgedrehtes ^ (š, č, ž).
   „+ Mathe-Zeichen“ schaltet zehn Kästchen für Formeln dazu (√ π ≈ ≤ ≥ · ÷ ± ∞ Δ),
   genauso freiwillig und gespeichert wie die Akzente. Sie stehen im Satz so hoch und so groß, wie
   sie im Kästchen geschrieben sind, wie eigene Zeichen; den Malpunkt also auf halber Höhe schreiben.
   Für eine unruhige Hand gibt es unter den Kästchen den Regler „Ruhige Hand“ (aus, 25 bis
   100 %): Er glättet jeden neuen Strich beim Loslassen über die Zeit (Gauß mit 10 bis 40 ms, `steady()` in
   `src/geometry.js`) und vereinfacht ihn danach gröber, gegen Zittern von 4 bis 12 Hz. Während
   des Schreibens rechnet er nichts, der Strich folgt dem Stift wie ohne. Aus heißt wie bisher.
   Schon geschriebene Kästchen bleiben, wie sie sind (dafür müsste die App die Rohstriche
   speichern). Die Wahl steht in `handschrift.steady.v1`. Ein Strich in ein Kästchen löst den
   Fokus vom Regler, damit Strg+Z und die Pfeile danach wieder an die Kästchen gehen.
   „Stift erkannt“ steht rechts neben dem Fortschritt; so verschiebt der erste Stiftstrich nichts.
2. **Setzen:** Oben die Handschrift wählen: „Meine“ oder eine der fünf fertigen (Schreibschrift,
   Elegant, Feder, Druckschrift, Verspielt). Text eintippen, Format (Seiten A4, A5, A3, Letter und GoodNotes, Karten A6, A6 quer und A7 quer, Umschläge DL und C6; eine Auswahl statt Knöpfen, R45), Papier
   (liniert breit, liniert schmal, kariert, leer, Schullineatur), Farbe und Abstände einstellen. Liniertes Papier gibt
   den Zeilenabstand vor (breit 8,7 mm, schmal 6,35 mm; Goodnotes nennt keine Maße, das sind die
   amerikanischen Linierungen, die zu Messungen von Nutzern passen, nicht an Goodnotes nachgemessen);
   beim Wechsel wächst oder schrumpft die Schrift im selben Verhältnis mit. Auf Karo rastet der
   Zeilenabstand auf 5, 10 oder 15 mm ein (die Schrift rastet mit, auch am Regler; der Abstand für
   leeres Papier bleibt dabei, wie er war), und das Karo läuft durch die erste Grundlinie: Jede Zeile
   sitzt auf einer Karolinie wie im Heft. **Schullineatur und Nachspuren** (R47): Die Schullineatur
   hat je Zeile vier Linien (zwei und eine x-Höhe über der Grundlinie, die Grundlinie, eine x-Höhe
   darunter), der Zeilenabstand ist fünf x-Höhen, damit die vier Linien als Gruppe zu sehen sind.
   Dort geht die Größe bis 15 mm, sonst bis 6 mm (`RANGES`, `SIZE_MAX` in `src/compose.js`; ein
   größerer Wert aus Link oder Speicher setzt auf anderem Papier mit 6 mm). Auf die Schullineatur
   wechselt die Schrift ohne Umrechnen, heraus bekommt sie das Verhältnis wie auf liniert breit
   (`sizeForPaper`, auch für Text-Link und Agenten). „Zum Nachspuren“ (nur für Text auf dem leeren
   Blatt) macht die Schrift hell (halb zur Papierfarbe) und gestrichelt (Strich 0,14, Lücke 0,07
   x-Höhen, mindestens 0,8 und 0,5 mm), setzt an den Anfang jedes Strichs einen Punkt in voller
   Farbe und lässt unter jeder Zeile mit Text eine leere zum Üben; beide stehen auf derselben Seite.
   Passt nur eine Zeile auf die Seite (etwa die Postkarte ab etwa 9 mm, A7 quer ab gut 6 mm), steht die
   Übungszeile mit ihrer Lineatur allein auf der nächsten Seite.
   Vorschau, PDF und „Mehr Formate“ (SVG, PNG) zeigen das; „Als GoodNotes importieren“ ist dann aus,
   darunter steht, dass es dafür vorerst keine GoodNotes-Datei gibt und das PDF sich in GoodNotes
   importieren lässt. Gliederung und Farbe (R30, `src/markup.js`), so wie
   Chatbots Markdown schreiben: Eine Zeile mit `# ` am Anfang wird eine Überschrift (`#` 1,4-fach,
   `##` 1,2-fach, ab `###` in Textgröße, immer von Hand unterstrichen; passt sie so nicht in eine
   Zeile, wird sie kleiner, bis sie passt, oder bricht in Textgröße um; unter einer Überschrift
   bleibt eine Zeile frei, über einer großen auch, außer oben auf einer Seite), `- ` und `1. ` (auch `–`,
   `•`, `*`, `1)`, `a)`) setzen eine Liste mit hängendem Einzug, Leerzeichen am Zeilenanfang rücken
   ein, `==so==` liegt unter einem gelben Textmarker, `~~so~~` ist durchgestrichen, `!!so!!` steht
   in Rot (dasselbe Rot wie die Farbe „rot“), etwa für Korrekturen. Ein `\` davor schreibt das
   Zeichen wörtlich (`\#`, `\==`, `\~~`, `\!!`; so steht es auch im Hinweis unter dem Textfeld und
   auf /ki/); in einem Pfad wie `C:\temp\!neu` bleibt jeder `\` stehen. „a == b“, „x==y“ und
   „Achtung!!“ bleiben ohnehin, wie sie sind. „Markdown wörtlich“ (`markdown=keep`,
   `--keep-markdown`) schreibt alles Zeichen für Zeichen, auch einen `\`, der schon dasteht. Rot und Gelb stehen je Strich im PDF und in der GoodNotes-Datei (im Farbfeld, das
   jeder Strich hat); der Textmarker liegt unter der Schrift, im PDF und in der Vorschau
   multipliziert, so bleiben Papierlinien darunter sichtbar. Text aus einem Chatbot
   kommt meist als Markdown: Beim Einfügen fallen `**`, Code-Zeichen und Link-Adressen weg,
   Überschriften bleiben als `# ` (auch `Titel` über `===`), `<mark>` wird `==…==`,
   Aufzählungszeichen werden zu „– “, Tabellenzeilen zu „Zelle – Zelle“; Nummern bleiben, und
   Leerzeichen am Zeilenanfang rücken die Zeile ein (Unterpunkte). Was in Code steht, wird
   maskiert und wörtlich geschrieben. „Rückgängig“ in der Meldung setzt
   den Text so ein, wie er kam. Auf Arbeitsblättern gibt es keine Überschriften: „Antworten einfügen“ und Einfügen in ein Feld machen aus `## Titel` eine Zeile, ein getipptes `# ` bleibt im Feld Text. Formeln (R33): `x^{2}` steht hoch, `H_{2}O` tief, `{a + b}/{2}`
   wird ein Bruch mit kleinerem Zähler und Nenner und dem eigenen Bindestrich als Bruchstrich,
   auf die Breite des Bruchs gezogen. Nur mit geschweiften Klammern, damit km/h, und/oder, 24/7,
   12/24/2026, Mail-Adressen, snake_case und x^2 bleiben, wie sie sind; eine Ebene Klammern darf
   drinstehen (`e^{x_{1}}`). Eine Formel bricht nicht um. Ist sie breiter als die Zeile, wird ein
   Bruch kleiner, bis er passt (höchstens auf die Hälfte, sonst steht er als `(Zähler)/(Nenner)` auf
   der Zeile), und lange Hoch- oder Tiefstellung bricht um wie ein Wort; so läuft nichts über den
   Blattrand. Der Hinweis unter dem Textfeld nennt die Schreibweise. LaTeX (`\frac`, `$…$`)
   versteht der Satz nicht, auch nicht im Text-Link.
   Umbruch (R40): Ein Wort bricht nach `-`, `–` und `/` um, wenn davor und danach mindestens zwei
   Zeichen stehen und nicht beides Ziffern sind (km/h, 24/7, 1-2 und Daten bleiben ganz), und am
   weichen Trennstrich (U+00AD, etwa aus Word oder einer Webseite) mit Trennstrich. Ein Wort, das
   allein nicht in die Zeile passt, wird zwischen zwei Buchstaben mit dem eigenen Bindestrich
   geteilt, mindestens drei Buchstaben je Teil; Zahlen und Rechnungen (eine IBAN, „1+2+3“) ohne
   Trennstrich, er läse sich dort als Minus. Hinter der Marke eines Listenpunkts wird das erste Wort
   gleich geteilt, damit „1.“ nicht allein steht. Deutsche Silbentrennung kennt der Satz noch nicht.
   Karten und Briefe (R45, `src/markup.js`, `lineStart()` in `src/layout.js`): `->Frohe Weihnachten<-`
   steht mittig, `->Berlin, 24.12.2026->` rechts, je Absatz; eine lange Zeile bricht um, und jede
   Zeile steht für sich in der Mitte oder am Rand. Mit Schwankung wandert auch hier die Kante ein
   wenig, nie über den Rand. Nur mit beiden Marken, „-> siehe oben“ bleibt Text; `\->` schreibt sie
   wörtlich, `-># Titel<-` und `# ->Titel<-` sind eine mittige Überschrift. Eine Zeile nur aus `---`
   beginnt eine neue Seite. Ist die Seite davor gerade voll, kommt keine leere dazwischen; steht
   `---` ganz am Anfang oder zweimal hintereinander, bleibt eine Seite leer (Vorderseite einer
   Klappkarte). Aus dem Chat eingefügte Trennlinien `---` fallen weiter weg (`src/plaintext.js`),
   sonst bekäme jeder Abschnitt einer Chat-Antwort eine eigene Seite. Würde das Aufräumen beim
   Einfügen außer `---` nichts ändern (ein eigener Brief aus einer Notiz), bleibt der Text, wie er
   kam, und `---` macht die Zeile davor nicht zur Überschrift (`pageBreaks`); im Text-Link und für Agenten
   geht der Seitenumbruch darum nicht, die Ausrichtung schon. In Feldern eines Arbeitsblatts bleibt
   beides Text. Formate: US Letter (612 × 792 pt), A6 (105 × 148 mm), A6 quer als Postkarte und
   Karteikarte (148 × 105 mm), A7 quer (105 × 74 mm), Umschläge DL (220 × 110 mm) und C6
   (162 × 114 mm), alle auch in GoodNotes (Beta) und mit Namen in Link und Agenten-Paket
   (`letter`, `us-letter`, `postkarte`, `a6-quer`, `a7`, `dl`, `umschlag-c6` …, `src/compose.js`).
   Auf der englischen Seite steht Letter vorn, wenn der Browser `en-US` oder `en-CA` meldet und noch
   kein Format gespeichert ist; eine gespeicherte Wahl bleibt.
   Das `+` hinter den Farben öffnet das Farbfeld des Browsers für jede andere Farbe
   (gespeichert werden die letzten sechs). „Mischen“ würfelt die Varianten neu. Ein Tipp auf ein
   Wort in der Vorschau (leeres Blatt, nicht auf Arbeitsblättern) rahmt es ein und bietet „Wort neu
   würfeln“ (nur dieses Wort, gemerkt in `handschrift.rolls.v1`, „Mischen“ vergisst es), mit der
   eigenen Handschrift „Dieses g neu schreiben“ (zum Kästchen der getippten Form, es wird dafür
   geleert, die Meldung holt sie zurück; war es eine verzogene Kopie, zum leeren Platz) und
   „Form nicht mehr verwenden“, wenn es vom Zeichen eine andere Form gibt (ihr Kästchen wird leer,
   beim ersten Kästchen rückt die nächste Form nach, damit die Basis bleibt). Mit der Tastatur ist
   die Vorschau ein Tab-Ziel: Pfeile links und rechts wählen Buchstabe für Buchstabe, Strg oder Alt
   dazu Wort für Wort, hoch und runter die Nachbarzeile; Enter führt ins Menü, Esc zurück, ein
   Screenreader hört Buchstabe und Wort. Ein Wort über 200 Zeichen (etwa eine lange Adresse)
   würfelt nur „Mischen“, die Meldung sagt das. Steht oben
   „Fehlt: *“, führt ein Tipp darauf direkt zum Kästchen für das Zeichen. Zeichen, die nicht in
   der Liste sind (z. B. `*`, `#`, `§`), bekommen dabei ein eigenes Kästchen unter „Eigene Zeichen“.
   „Ohne Akzent: é“ führt zum Kästchen für ´ unter „Akzente“; nur Akzente, die es dort nicht gibt
   (ğ, å), bekommen ein eigenes Kästchen für den ganzen Buchstaben. „Fehlt: ≤“ führt zum Kästchen
   unter „Mathe“.
   Bei fertigen Handschriften lässt sich nichts nachschreiben; dort fehlt aber kaum etwas. Ein
   fehlendes Zeichen lässt eine Lücke in seiner Breite, in der Vorschau ein blasses rotes Kästchen
   (in PDF und GoodNotes bleibt die Stelle frei, zum Nachtragen von Hand). Vor dem Speichern fragt
   die App: „Jetzt schreiben“, „Mit Druckschrift ergänzen“ (die fehlenden Zeichen kommen aus der
   fertigen Druckschrift, auf die eigene Größe gebracht; oben steht dann „Aus der Druckschrift: …“,
   ein Tipp darauf schaltet es wieder ab; gilt bis zum Neuladen) oder „Trotzdem speichern“.
   Dieselben Lücken fragt sie nur einmal.
3. **Als GoodNotes importieren:** auf iPad und Handy öffnet sich das Teilen-Menü, dort GoodNotes
   wählen. Am PC wird die `.goodnotes`-Datei heruntergeladen. Jede Seite wird eine eigene Datei.

Statt auf leeres Papier lässt sich auch auf ein **Arbeitsblatt** schreiben (Schalter oben im
Setzen, siehe unten).

**Karteikarten** (R31, dritte Wahl unter „Worauf schreiben“, `src/cards.js`): je Zeile eine Karte
„Vorderseite = Rückseite“; das erste `=` trennt, `==Textmarker==` und `\=` nicht. Ein Export aus
Anki („Notizen als Text“, mit Kopfzeilen `#separator:tab`, `#html:true`, `#guid column:1` …) oder
Quizlet (Tab zwischen Begriff und Definition) geht auch: Tab trennt, Felder in Anführungszeichen
dürfen Zeilenumbrüche haben, `<br>` und `<div>` werden Zeilen, sonst fällt HTML weg, Lücken
`{{c1::…}}` stehen mit ihrer Lösung (auch ohne HTML, `#html:false`), Ton und Bilder fallen weg.
Ohne Kopfzeilen von Anki dürfen Zeilen mit Tab und Zeilen mit `=` gemischt sein: Jede Zeile trennt
für sich. Nur Kopfzeilen, die Anki schreibt, fallen weg; `#Lektion: 3` bleibt eine Karte. Ein `"`
gilt nur als Anfang eines Felds, wenn das Feld mit `"` vor Tab oder Zeilenende schließt. Beim Einfügen in die Karten räumt
die App kein Markdown auf (sonst würde `<br>` eine neue Karte). Jede Karte wird zwei Seiten, vorn
und hinten, in A6 quer (148 × 105 mm) oder A7 quer (105 × 74 mm), mit `layoutBox` waagrecht und
senkrecht mittig gesetzt; auf liniertem oder kariertem Papier stehen die Zeilen auf den mittleren
Linien, die Schrift ist höchstens so groß wie eingestellt und wird kleiner, wenn der Text nicht
passt. Was auch klein nicht passt, nennt ein Hinweis mit der Nummer der Karte. Der Zufall hängt am
Text der Karte, nicht an ihrer Nummer; gleiche Karten setzt die App beim Tippen nicht neu. Im PDF
auf Wunsch der Druckbogen (nur A6): je vier Karten auf A4 quer, erst die Vorderseiten, auf der
nächsten Seite die Rückseiten mit links und rechts getauscht, dazu Schnittmarken an den Rändern
(4 bis 10 mm vom Rand) und ein Kreuz in der Mitte. Beidseitig gedruckt und an der kurzen Kante
gewendet, liegt jede Rückseite hinter ihrer Vorderseite. In GoodNotes wird jede Seite eine Datei
(Beta). Die Karten liegen für sich im `localStorage` (`handschrift.cards.v1`), „Alle Daten
löschen“ nimmt sie mit; Mitnehmen-Link, Text-Link und Agenten-Paket kennen keine Karten.

**Serienbrief** (R53, Häkchen „Serienbrief mit Namensliste“ unter dem Format, nur auf dem leeren
Blatt, `src/serie.js`): Im Text steht `{Name}` (auch `{name}` und `{{Name}}`, wie Chatbots und
andere Serienbrief-Werkzeuge ihn schreiben), wo der Name hin soll; die Liste darunter nimmt je
Zeile einen Namen oder eine Tabelle. Listenzeichen fallen weg, auch die einer Aufzählung aus Word,
Pages oder Outlook mit Tab dahinter (`•`, `·`, Words U+F0B7); eine Nummer nur, wenn mindestens zwei
Zeilen durchgezählt sind, damit „1. FC Köln“ ganz bleibt. Eine Kopfzeile „Name“ fällt weg. Eine
Tabelle ist es mit einer Kopfzeile aus mindestens zwei Spalten, eine davon für den Namen (Tab, `;`
oder Komma, Felder auch in Anführungszeichen wie im Export aus Outlook), oder ohne Kopfzeile, wenn
in jeder von mindestens zwei Zeilen ein Tab (aus Excel oder Numbers kopiert) oder ein `;` ohne
Leerzeichen dahinter steht; ein einzelnes „Tante Erika; Onkel Hans“ in einer Liste bleibt ganz,
„Müller, Anna“ ohne Kopfzeile auch. Aus der Tabelle kommt die Spalte „Name“ (auch „Empfänger“,
„Full name“), sonst Vor-, weitere Vor- und Nachname zusammen; neben „Vorname“ ist „Name“ der
Nachname, wie in der Mitgliederliste eines Vereins. Ohne Kopfzeile kommt die erste Spalte mit
Buchstaben (eine Spalte mit Nummern davor zählt nicht). Der Satz unter der Liste sagt dann, aus
welchen Spalten die Namen kommen. Höchstens 200 Namen. Jeder Name wird eine Karte, die auf einer neuen Seite beginnt,
gesetzt mit dem Startwert `seed + i` („Neu mischen“ ändert alle): Auch derselbe Name zweimal sieht
verschieden aus. Der Name wird geschrieben, wie er dasteht (`escapeMarkup`). Formate aus R45 (A6
quer als Postkarte, Umschläge) und `---` gelten je Karte. Ein PDF mit allen Karten, im Text je
Seite der Name (R41); GoodNotes, SVG und PNG je Seite eine Datei, die den Namen trägt
(`Handschrift - Liebe vielen Dank - Anna.goodnotes`, gleiche Namen mit Zahl, Karten mit mehreren
Seiten mit „(Seite 1 von 2)“), am Rechner zusammen als ZIP, auf iPad und iPhone in einem
Teilen-Menü wie mehrere Seiten sonst auch; das GoodNotes-Heft (Beta, R34) nimmt alle Karten in
eine Datei. Ohne Namen zeigt die Vorschau „Name“, Speichern führt dann zur Liste. Ein Satz unter
der Liste sagt, wie viele Namen und Seiten es werden, bei wem der Text auf eine weitere Seite
geht und aus welchen Spalten einer Tabelle die Namen kommen. Häkchen und Liste liegen im `localStorage` (`handschrift.series.v1`), „Alle Daten löschen“
nimmt sie mit; nicht in „Sichern“ (dort steht auch der Text nicht) und nicht im Mitnehmen-Link,
denn die Namen gehören anderen Menschen. Text-Link und Agenten-Paket kennen keinen Serienbrief.

## Arbeitsblätter ausfüllen

Ein PDF, Foto oder Scan öffnen (oder aufs Setzen ziehen), dann:

- **Tippen** auf eine Antwortlinie, eine Lücke (`______`) oder in eine Tabellenzelle legt ein Feld an,
  das passt: bei Linien alle gleich langen, leeren Linien im gleichen Abstand darunter und darüber
  (mehrzeilige Antwort) samt Platz zum Schreiben darüber; bei einer Lücke nur die Lücke; in einer
  Tabelle genau die Zelle. Liegt keine Linie in der Nähe, ein Feld für eine Zeile, etwa 40 mm breit;
  liegt dort schon ein Feld oder ein erkanntes Ankreuzkästchen, endet das neue davor (R48,
  `freeField()`). Das geht auch,
  während ein anderes Feld gewählt ist: Ein Tipp je Feld reicht. Gibt es für die Stelle schon ein Feld
  (Tipp knapp unter seine Linie), wird es gewählt statt verdoppelt; ein Tipp neben jede Linie wählt ab.
  Hat nur ein Teil eines Blocks schon ein Feld (etwa das erste, auf Linie 1 verkleinert, weil jede
  Linie eine eigene Antwort bekommt), legt ein Tipp auf eine andere Linie ein Feld nur für sie an.
- **Ankreuzkästchen** (R48): Ein Tipp in ein kleines Kästchen („☐ ja ☐ nein“) setzt ein Kreuz in
  Kästchengröße (zwei Striche, wie von Hand, in der Farbe und Stiftbreite der Handschrift, im PDF
  und in GoodNotes radierbar), ein weiterer Tipp nimmt es weg. Die Trefferfläche misst mindestens
  11 mm auf dem Blatt und mindestens 44 px auf dem Bildschirm (iPad hochkant etwa 22 mm, Handy etwa
  26 mm), so trifft auch ein Tipp auf „ja“ daneben; liegen zwei Kästchen in Reichweite, gilt das
  nähere. Über die 11 mm hinaus nur, wo keine Linie und keine Tabellenzelle ist (`boxAt()`, `tap()`
  in `src/sheet.js`). Mit der Tastatur: Tab bis zum Kästchen, Leertaste.
  Ein Kreuz ist kein Feld: Es hat keine Nummer, steht nicht in der Liste und bekommt keine Antwort.
  Es liegt mit `check: true` bei den Feldern im localStorage. Blätter, die vor dieser Erkennung
  geöffnet wurden, haben keine erkannten Kästchen; einmal neu öffnen hilft.
- **Aufziehen** mit Maus oder Stift (Apple Pencil zeichnet, der Finger scrollt weiter). Felder lassen
  sich verschieben, an den Ecken in der Größe ändern und löschen (Entf, oder der Papierkorb).
- **Mit der Tastatur** (R52): „Feld hinzufügen“ im Bedienfeld legt ein Feld an der nächsten freien
  erkannten Linie oder leeren Tabellenzelle an (nach dem gewählten oder zuletzt fokussierten Feld,
  dann auf den nächsten Seiten). In Tabellen geht es Zelle für Zelle durch alle Spalten; Zellen mit
  Gedrucktem (Kopfzeile) und die Oberkante der Tabelle zählen nicht. Ohne freie Linie ein Feld für
  eine Zeile unter dem letzten, wo nichts gedruckt ist, Zeile für Zeile über die ganze Breite. Ist
  auf der Seite keine leere Stelle von 30 × 8 mm mehr, sagt eine Meldung, dass man dorthin tippen
  oder ein Feld aufziehen kann. Der Knopf hilft auch am Touch-Gerät. Jedes Feld ist ein Knopf
  (`tabindex=0`, `role=button`, „Feld n“), Tab geht in Lesereihenfolge durchs Blatt. Am Feld: Enter
  schreibt; Esc, Enter und „Fertig“ per Taste bringen den Fokus zurück ans Feld (ein Klick oder Tipp
  daneben nicht: Sonst bliebe der Fokusring stehen, und die Pfeiltasten verschöben das Feld, statt
  die Seite zu rollen). Pfeiltasten verschieben um 1 mm (steht es genau an einer Linie, springen
  hoch und runter zur vorigen oder nächsten freien Linie, und die Seite rollt mit), Umschalt+Pfeil
  ändert die Größe, Entf löscht; danach steht der Fokus am nächsten Feld, beim letzten auf „Feld
  hinzufügen“. Ein Hinweis für Screenreader (`aria-describedby`) nennt die Tasten. Weil Felder jetzt
  fokussierbar sind, lenkt Chrome einen Fingertipp gern auf ein Feld in der Nähe um; die App nimmt
  deshalb beim Finger, was wirklich unter ihm liegt (`elementFromPoint`).
- **Text** tippt man direkt am Feld oder in der Liste im Bedienfeld. Die Eingabe am Feld ist eine
  Zeile hoch (Text, Papierkorb, „Fertig“; Enter heißt Fertig) und wächst mit Umschalt+Enter bis
  vier Zeilen, darüber rollt sie; langer Text hat rechts Luft. Sie steht unter dem Feld, wenn dort
  leeres Papier ist, sonst darüber: Die nächste Frage und ihre Linien bleiben zu sehen und
  antippbar. Ob unter ihr etwas gedruckt ist, zählt `inkIn()` (`src/worksheet.js`) im Bild der
  Seite. Am Handy wird sie beim Tippen zur Leiste über der Bildschirmtastatur (`visualViewport`),
  das Feld rückt darüber ins Bild, die Speichern-Leiste tritt so lange zurück (auch wenn das Blatt
  dabei entfernt wird, kommt sie wieder).
- **Breite einpassen / Seite einpassen** über dem Blatt (ab 700 px, wenn die Spalte breiter ist als
  die ganze Seite im Fenster): Zuerst füllt das Blatt die Spalte, damit sich die gedruckte Schrift
  lesen und genau antippen lässt (Laptop 1366 × 768: 661 statt 331 px), und rollt mit der Seite.
  „Seite einpassen“ zeigt die ganze Seite samt Speichern im Fenster. Die Wahl liegt unter
  `handschrift.fit.v1`; auf dem iPad hochkant und am Handy ist das Blatt ohnehin so breit wie die Spalte.
  Die Leiste über dem Blatt bleibt eine Zeile: Wird sie zu breit (Deutsch im iPad quer), rückt sie
  in Stufen zusammen (`squeezeBar()`, `data-squeeze`): „Neu mischen“ nur als Zeichen, engere
  Segmente, bei einer Seite ohne Pfeile, „Breite“ und „Seite“ ohne „einpassen“. Die Namen bleiben
  für Screenreader. Bricht sie trotzdem um, rechnet „Seite einpassen“ die zweite Zeile ab.
  Die Handschrift setzt sich auf
  die erkannten Linien im Feld; ohne Linien steht sie in niedrigen Feldern mittig, in großen oben.
  Passt der Text nicht, wird die Schrift bis 1,5 mm x-Höhe kleiner, danach wird das Feld rot.
  „Größe“ ist dabei die größte Schrift.
- **Antworten einfügen** verteilt mehrere Antworten auf einmal, etwa aus den eigenen Notizen: „1. … 2. …“
  oder „a) … b) …“ in die Felder mit dieser Nummer (Lesereihenfolge: Seite, dann von oben nach
  unten), sonst der Reihe nach, getrennt durch Leerzeilen. Haben Felder schon Text, gibt es den
  Schalter „Nur leere Felder füllen“. Noch vor dem Verteilen sagt der Dialog, wie viele Antworten
  ohne Feld bleiben und welche Felder mit Text überschrieben würden (`placeAnswers()`,
  `fillPlan()` in `src/worksheet.js`); die Meldung danach hat „Rückgängig“.
- **Mehrere Blätter**: Jedes geöffnete Blatt bleibt samt Antworten im Browser. Unter
  „Weitere Blätter“ stehen die anderen, zuletzt benutzte zuerst, mit Seitenzahl und wie viele
  Felder Text haben; ein Tipp öffnet eins, × löscht es (mit Rückgängig). Ein neues Blatt ersetzt
  nichts mehr; nur wenn der Browser das offene nicht speichern konnte (Speicher voll oder
  gesperrt) und Felder Text haben, fragt die App vorher. „Löschen“ neben dem Namen löscht das
  offene Blatt. Was kurz nacheinander gelöscht wird, holt ein „Rückgängig“ zusammen zurück.
- **Ausgabe** wie sonst: PDF mit dem Blatt als Bild unter den Strichen, GoodNotes eine Datei je
  Seite, das Blatt als Seitenhintergrund, die Handschrift radierbar. Die Seiten haben die Größe des
  Blatts; das ist in GoodNotes ungetestet, deshalb „Beta“.
- **Lange Blätter** (R38): Ein Tastendruck setzt nur die Seite des Felds neu (`layoutSheet()` mit
  Cache: Seiten mit gleichen Feldern, gleicher Handschrift und gleichen Einstellungen kommen als
  dasselbe Objekt zurück). Auf Touch-Geräten baut die App die GoodNotes-Dateien nach einer
  Tipp-Pause Seite für Seite in eigenen Aufgaben vor (`scheduler.yield()`, sonst `setTimeout`) und
  behält Datei und Vorschaubild jeder Seite, die sich nicht geändert hat. Gemessen mit 6 Seiten,
  30 Feldern und vierfach gedrosselter CPU: Skriptzeit je Tastendruck etwa 20 statt 70 ms,
  die längste Aufgabe beim Vorbereiten 260 statt 1040 ms, nach einer Änderung auf einer Seite 130 ms.

Wie es geht: `src/worksheet.js` (ohne Browser, getestet) findet gedruckte Linien in einem
Graustufenbild der Seite (150 dpi). Eine Linie ist eine Pixelzeile, die in Fenstern von 1,5 mm
dunkel genug ist, während 0,8 und 1,2 mm darüber und darunter fast nichts gedruckt ist; daran fällt
Text heraus. Punkt- und Strichlinien halten Lücken bis 3 mm aus, im Foto zerfallene Punktlinien
werden über leere Lücken wieder verbunden. Senkrechte Linien (dieselbe Suche auf dem gedrehten Bild)
grenzen Tabellenzellen ab. Ankreuzkästchen sind zusammenhängende dunkle Flächen von 2,5 bis 8,5 mm,
fast quadratisch, auf allen vier Seiten geschlossen und innen leer (`findBoxes()`); Buchstaben wie O
fallen an den Seiten heraus, Tabellen und Kästchenpapier an der Größe. Gesucht wird einmal je Seite,
Zeile für Zeile über Läufe dunkler Pixel; das Öffnen kostet so je A4-Seite etwa 10 bis 15 ms mehr
(Laptop, vorher mit zwei Durchläufen und Nachbarsuche je Pixel 25 bis 40 ms). Fotos werden vorher wie ein Scan behandelt (`src/sheet.js`): Liegt das
Blatt auf einem Tisch, sucht `findSheet()` es zuerst auf einer Kopie mit 400 Pixeln Länge als
hellste zusammenhängende Fläche (an Kanten springt die Helligkeit, Schatten verlaufen weich), legt
Geraden durch ihre Ränder und schneidet auf dieses Viereck zu; außerhalb wird es weiß. Hebt sich
nichts sicher ab (Scan, weißer Tisch, harter Schatten quer übers Blatt, Helles oder Gedrucktes
außerhalb), bleibt das ganze Bild. Dann Schatten und graues Papier je Bildblock auf Weiß gezogen,
Schräglage geschätzt (Projektionsprofil, ±5°, nur im Viereck: Tischkanten ergäben sonst die
schärfsten Spitzen) und gerade gedreht. Perspektivisch entzerrt wird noch nicht: Ein schräg von
oben fotografiertes Blatt behält seine Trapezform, die Ecken werden weiß. PDFs liest PDF.js (Mozilla) aus `vendor/pdfjs-6.4.299/`; es lädt erst beim ersten
PDF. Höchstens 20 Seiten, je Seite höchstens 6 Megapixel (220 dpi bei A4), ab fünf Seiten 4.
Ein PDF mit Passwort fragt danach (`onPassword` von PDF.js, entschlüsselt im Browser). Für Dateien,
die kein PDF und kein Bild sind, sagt `fileKind()` (`src/worksheet.js`), woher sie kommen: Word,
Pages, Excel und Co. bekommen den Hinweis, das Blatt dort als PDF zu speichern; RTF (oft aus
TextEdit oder WordPad) den Hinweis, es im Textprogramm als PDF zu speichern oder zu drucken;
HEIC-Fotos und TIFF-Scans, die der Browser nicht öffnet, den Hinweis auf JPG.

Die Blätter bleiben im Browser: Seiten als JPEG in IndexedDB (`siebwrite` → `sheet`, Schlüssel ist
die Id des Blatts), im localStorage die Liste (`handschrift.sheets.v1`: welches offen ist, Name,
Seitenzahl, zuletzt geöffnet) und die Felder je Blatt (`handschrift.fields.v1.<Id>`, `src/sheetlist.js`),
der Modus unter `handschrift.mode.v1`. Getrennte Schlüssel je Blatt, damit zwei Tabs mit
verschiedenen Blättern sich nicht die Felder überschreiben; löscht ein Tab das Blatt, das im
anderen offen ist, geht es dort zu. Das eine Blatt von früher (Schlüssel `current`, Felder unter
`handschrift.sheet.v1`) zieht beim ersten Start samt Antworten unter seine Id um: erst Liste und
Felder, dann in einem Schritt in IndexedDB; bricht etwas ab, läuft es beim nächsten Start noch einmal.
„Sichern“ nimmt die Blätter nicht mit (mehrere MB je Blatt). Mitnehmen-Link und
Google Drive nehmen das Blatt nicht mit. Für KI-Agenten (`agent/`) gibt es Arbeitsblätter nicht:
PDFs zu rastern bräuchte in Node Pakete.

## Wo die Handschrift liegt

Im Browser des Geräts (localStorage). Auf ein anderes Gerät kommt sie so:

- **Mit Google anmelden** (freiwillig, in der App oben rechts „Geräte verbinden“; der Google-Knopf steht
  erst im Fenster danach, und erst „Weiter mit Google“ lädt das Skript von Google. Lädt es nicht,
  bleibt das Fenster mit seiner Erklärung offen und sagt darunter, was zu tun ist): Die Handschrift liegt dann zusätzlich als `handschrift.json`
  im versteckten App-Ordner des eigenen Google Drive (Zugriff `drive.appdata`, sieht keine anderen
  Dateien). Kein eigener Server: Der Browser holt sich ein Token (gilt etwa eine Stunde) und spricht
  direkt mit der Drive-API. Abgleich 2 s nach jeder Änderung, solange das Token gilt, danach auf
  einen Tipp. Ohne gültiges Token fragt die App Drive nicht; am Profilbild steht dann „Zuletzt
  abgeglichen: heute, 09:05“ statt „Auf allen Geräten“, und eine Meldung bietet „Abgleichen“ an:
  beim Öffnen, bei der Rückkehr nach mindestens 15 Minuten im Hintergrund (auf dem iPad bleibt der
  Tab wochenlang offen) und einmal, wenn das Token bei offener Seite abläuft. Das Fenster
  „Handschrift sichern“ sagt dann, dass gerade nicht abgeglichen wird, und bietet es an. Regeln in `src/sync.js`, Google in `src/drive.js`, Ablauf und Anzeige in
  `src/cloud.js`. Ohne Client-ID in `src/drive.js` bleibt der Knopf ausgeblendet.
  - **Je Kästchen, in drei Wegen:** Jedes Gerät hebt den Stand des letzten Abgleichs auf
    (`handschrift.google.base.v1`, gilt nur, solange sein Fingerabdruck zu `base` in
    `handschrift.google.v1` passt). Ist ein Kästchen hier wie damals, gilt die Fassung aus Drive,
    auch wenn es dort gelöscht wurde; ist es in Drive wie damals, gilt die von hier. Haben beide es
    verschieden geändert, gewinnt dieses Gerät, Schreiben aber vor Löschen. So kommen Korrekturen
    und Löschungen auf allen Geräten an, auch über ein Gerät, das noch den alten Stand hatte. Die
    Basis ist die Löschmarke; das Format in Drive bleibt `v: 1`, damit alte offene Tabs es weiter
    lesen. Ältere Fassungen der App hoben nur den Fingerabdruck auf: Passt eine Seite dazu, ist sie
    die Basis, sonst wird wie früher zusammengelegt (dieses Gerät gewinnt). Ist der Browser-Speicher
    voll, gibt die App zuerst die Basis frei.
  - **Versionsprüfung:** `src/drive.js` merkt sich beim Lesen die Version der Datei und sieht direkt
    vor dem Schreiben nach. Hat inzwischen ein anderes Gerät (oder ein anderer Tab) geschrieben,
    liest der Abgleich neu und legt neu zusammen, höchstens dreimal, sonst „Google Drive hat sich
    gerade geändert“. Genauso, wenn ein anderes Gerät die Datei gerade erst angelegt hat. Bedingtes
    Schreiben (If-Match) kennt die Drive-API v3 nicht; zwischen Prüfen und Schreiben bleibt das
    Fenster einer Anfrage.
  - **Weiterschreiben während des Abgleichs:** Der Abgleich rechnet mit einer Kopie des Stands von
    seinem Beginn. Kam inzwischen ein Strich dazu oder liegt der Stift noch auf, übernimmt dieses
    Gerät das Ergebnis erst im nächsten Durchgang, 2 s später. Dessen Basis ist der Stand vom
    Beginn (`behind` in `handschrift.google.v1` merkt, dass hier noch etwas aus Drive fehlt): Was
    hier seitdem gleich blieb, kommt aus Drive, was neu ist, von hier. So gehen weder der Strich
    noch eine gerade getroffene Wahl verloren, und wurde Drive dabei schon ersetzt, liegt die
    Handschrift von dort trotzdem als vorige hier.
  - **Erstes Anmelden:** Liegen hier und in Drive zwei verschiedene Handschriften (geteiltes
    Schul-iPad, altes Handy), fragt die App: die aus Google Drive, die von diesem Gerät oder beide
    zusammenlegen. Die andere bleibt als vorige Handschrift. Bis zur Wahl wird nichts geschrieben;
    Esc oder „Später“ lässt sie offen, „Jetzt abgleichen“ fragt wieder. Fehlt nur hier etwas (auch:
    hier leer), lädt sie ohne Frage; dabei geht nichts verloren. Gibt es in Drive noch keine Kopie,
    legt sie eine an. Fehlt dagegen in Drive etwas von hier, oder ist die Kopie dort leer, fragt sie
    auch: Es kann dort gelöscht worden sein, auf einem anderen Gerät oder mit „Handschrift
    löschen“, und Hochladen holte es auf alle Geräte zurück. Das gilt auch nach Ab- und wieder
    Anmelden, denn die Basis gilt nur für eine Anmeldung (sonst hielte der Abgleich „Abmelden und
    hier löschen“ für eine Löschung in Drive). „Beide zusammenlegen“ fällt dann weg, es wäre
    dasselbe wie „Die von diesem Gerät“.
  - **Abmelden** fragt, ob die Handschrift auch von diesem Gerät soll (samt voriger, ohne
    Rückgängig), für geteilte Geräte. Fehlt in Drive noch etwas von hier, steht „Erst abgleichen“
    dabei; danach fragt das Fenster wieder, abgemeldet ist dann noch niemand.
  - **Kopie in Drive kaputt** oder fremd: Die Meldung sagt das, und das Fenster bietet „Kopie in
    Drive durch diese ersetzen“ an (ersetzt nur, wenn sie dann immer noch unlesbar ist). Stammt sie
    von einer neueren Siebwrite-Version, gibt es stattdessen „Seite neu laden“; überschrieben wird
    sie nie.
- **Mitnehmen:** erzeugt einen Link mit der gewählten Handschrift, Text und Einstellungen (samt den
  einzeln neu gewürfelten Wörtern, Feld `r` im Link, und dem Namen der Handschrift, Feld `n`;
  ältere Fassungen übergehen beides). Auf iPad und Handy
  über das Teilen-Menü, am PC in die Zwischenablage. Auf dem anderen Gerät öffnen, fertig. Die
  Daten stehen komprimiert hinter dem `#`; diesen Teil schickt der Browser nie an den Server, und
  die Seite nimmt ihn nach dem Laden aus der Adresszeile. Der Link ersetzt die Handschrift auf
  dem Zielgerät. Liegt dort schon eine andere, fragt die App erst: **als neue Handschrift
  speichern** (mit Namen, siehe unten), die gewählte ersetzen (der Knopf nennt sie, etwa
  „„Oma“ ersetzen“; wählt man eine andere, während die Frage steht, fragt sie neu für diese, und
  jeder Knopf ersetzt nur die Handschrift, die er nennt), die eigene behalten oder **nur
  ansehen** (die Vorschau zeigt den Text in der Schrift aus dem Link, nichts wird gespeichert,
  dazu „Eigene Handschrift schreiben“). Steckt eine andere eigene Handschrift dieses Geräts ganz
  im Link (er bringt nur dazu), kommt er ohne Frage zu ihr, und sie wird gewählt. „Rückgängig“ in der Meldung danach holt
  Handschrift, Text und Einstellungen zurück. Der Fokus folgt der Wahl (aufs Bedienfeld beim
  Ansehen, auf die Antwort danach), damit Tastatur und Screenreader nicht am Seitenanfang landen.
  Vom Text reisen höchstens die ersten 20 000 Zeichen mit (mehr liest das andere Gerät nicht; es
  sagt dann, dass der Text gekürzt ist). Würde der Link länger als 30 000 Zeichen (mit vielen
  Zusatz-Durchgängen), sagt ein Fenster das und bietet die Profildatei an, auf iPad und Handy übers
  Teilen-Menü, dazu den Weg über Google. Ginge der Link ohne den Text, nennt das Fenster den Text
  als Grund: Mit einem kürzeren bleibt der Link der einfachste Weg.
- **Sichern / Laden:** die gewählte Handschrift als Datei `Handschrift-Profil.json` (mit Namen
  `Handschrift-Profil Oma.json` und Feld `name`), dazu die Einstellungen der App (Feld
  `settings`; das Agenten-Paket nimmt sie als Grundlage und übergeht den Namen, „Laden“ übernimmt
  nur die Handschrift). Laden fragt wie der Link, bevor es eine andere Handschrift ersetzt, und
  bietet an, sie als neue zu speichern.

**Mehrere Handschriften auf einem Gerät** (`src/store.js`): Unter „Handschrift“ im Setzen legt
„Neue Handschrift“ eine weitere mit Namen an (etwa für Kind oder Oma), danach schreibt das Raster in
sie. Die Auswahl zeigt alle eigenen vor den fertigen, jede mit ihrem Namen in ihrer Schrift;
darunter „umbenennen“ und, außer bei der ersten, „löschen“ (mit Rückgängig). Die erste, die
Haupt-Handschrift, liegt wie immer unter `handschrift.profile.v1`; jede weitere unter
`handschrift.hand.<id>.v1`, Namen und Wahl unter `handschrift.hands.v1`. Vorige Handschrift und
Sicherungsstand hat jede für sich (`handschrift.hand.<id>.prev.v1`, `….backup.v1`). Andere Tabs
folgen der Wahl. **Mit Google abgeglichen wird nur die Haupt-Handschrift**, gleich, welche gewählt
ist: `getProfile` in `src/cloud.js` liefert immer sie, ein Stand aus Drive ersetzt nur sie, und
Striche in weiteren lösen keinen Abgleich aus. Weitere sind ehrlich als „nur auf diesem Gerät“
gekennzeichnet (unter der Auswahl, beim Schreiben, im Fenster „Geräte verbinden“, beim Sichern).
Mehrere Dateien in Drive abzugleichen ist für später vorgesehen.

Ginge beim Ersetzen etwas verloren (Datei, Link, Löschen, Stand aus Google Drive), bleibt die
bisherige als vorige Handschrift im Browser (`handschrift.profile.prev.v1`, `src/backup.js`), bis
sie wieder ersetzt wird. „Vorige Handschrift zurückholen“ im Fuß tauscht sie zurück, auch nach
dem Neuladen. Kommen nur Kästchen dazu, wird nichts aufgehoben und nicht gefragt.

**Alles löschen** im Fuß fragt, was weg soll, und sagt dabei, was mit Google Drive passiert:

- **Handschrift löschen** leert die Kästchen der gewählten Handschrift. Text, Einstellungen,
  Arbeitsblätter und weitere Handschriften bleiben, die bisherige bleibt als vorige. Mit Google
  angemeldet ist die Haupt-Handschrift danach auch in Drive leer.
- **Alle Daten löschen** entfernt jeden Schlüssel `handschrift.*` aus dem localStorage (samt
  allen Handschriften, voriger und Google-Anmeldung, das Token wird bei Google widerrufen) und die
  IndexedDB `siebwrite` mit allen Arbeitsblättern (Liste und Felder sind `handschrift.*`), dann
  lädt die Seite neu wie beim ersten Besuch. Die
  Datei in Google Drive bleibt; der Dialog nennt den Weg, sie dort zu löschen. Lesen legt die
  IndexedDB nicht an (`src/sheet.js`), sonst stünde sie nach dem Löschen gleich wieder da.
  Andere offene Tabs der App laden ebenfalls neu: Zu Beginn setzt der löschende Tab
  `handschrift.wipe.v1` und entfernt den Schlüssel zuletzt; die anderen sehen das am Ereignis
  `storage`, speichern ab da nichts mehr und laden danach neu. Sonst schriebe ein zweiter Tab
  Anmeldung und Text zurück und hielte beim nächsten Abgleich die leere Handschrift für neu, und
  Drive wäre leer. Dazu übernimmt `src/cloud.js` jede Änderung der Anmeldung aus einem anderen Tab
  und sieht vor jedem Abgleich und Speichern nach, falls ein schlafender Tab das Ereignis verpasst hat.

**Sichern nicht vergessen:** Browser dürfen den Speicher einer Seite von selbst löschen, bei
Platzmangel und Safari auch nach 7 Tagen Safari-Nutzung ohne Besuch der Seite. Darum bittet die App
mit `navigator.storage.persist()` um dauerhaften Speicher, sobald etwas geschrieben ist (einmal je
Sitzung; Chrome und Safari entscheiden still, Firefox fragt nach). Ob das Safaris 7-Tage-Regel
aufhebt, ist an einem echten iPad noch nicht geprüft. Deshalb zusätzlich: Im Fuß steht „Zuletzt
gesichert: nie/heute/Datum“ (Datei oder Google Drive; der Punkt leuchtet, wenn der jetzige Stand
gesichert ist, und ist rot, solange die fertige Basis nur im Browser liegt, auch wenn vorher eine
unfertige gesichert wurde). Antippen erklärt es und bietet Sichern an. Ist die Basis fertig (oder
beim Start schon fertig), erinnert ein Fenster einmal ans Sichern als Datei oder mit Google; der
Text sagt, ob der Browser dauerhaften Speicher zugesagt hat. Nicht, solange mit Google abgeglichen
wird oder der Stand schon in Drive liegt (mit abgelaufenem Token also doch), nicht beim Öffnen
eines Links, nicht nach einem Link mit fertiger Basis (die liegt schon auf dem anderen Gerät) und
nicht, solange der Stand als Datei gesichert ist. Laden einer Datei zählt als gesichert, mit dem
Datum der Datei. Sichern, Laden oder Link mit unfertiger Basis erledigen die Erinnerung nicht: Sie
kommt, sobald die Basis fertig ist. Gemerkt in `handschrift.backup.v1`, Regeln in `src/backup.js`.

Die App erzeugt Links im Format `v2` (`#gn2=`, `src/handoff.js`): Koordinaten in Tausendsteln
einer Kästchenhöhe, alle Zahlen als Varints binär, dann deflate; ohne `CompressionStream`
(iPadOS 15) dieselben Bytes in Deflate-Blöcken ohne Kompression. Das ist etwa halb so lang wie
`v1`: mit allen 631 Kästchen rund 46 000 statt 90 000 Zeichen, mit der Basis rund 15 000. Gerundet
wird auf etwa 0,01 mm; kommt dieselbe Handschrift zurück (Link hin und zurück), behält das Gerät
seine genaueren Striche und fragt nicht (`keepFiner`); auch der erste Abgleich mit Google
(`src/sync.js`) und die vorige Handschrift (`loses` in `src/backup.js`) sehen gerundet gleiche
Striche als dieselben an. Links im Format `v1` (`#gn1=`, `#gn0=`)
bleiben lesbar; `tests/handoff.test.mjs` prüft das an festen alten Links. Das Handschrift-Artifact
auf claude.ai erzeugt `v1`. Darin stehen eigene Zeichen im zusätzlichen Feld `u`, die
Zusatz-Durchgänge hinter den bisherigen Kästchen (ab Index 196); ältere Leser übergehen beides.

Die Handschrift hängt an der Adresse der Seite. Was unter `shinnight1.github.io` gespeichert war,
ist unter `siebwrite.de` nicht zu sehen: dort per „Sichern“ und „Laden“ umziehen.

## Lokal starten und testen

```
node tools/serve.mjs
```

Dann http://localhost:5190/ öffnen (die App: http://localhost:5190/app/). `file://` geht nicht, weil Browser ES-Module von dort
blockieren. Unbekannte Adressen bekommen wie bei GitHub Pages die `404.html` mit Status 404.

```
node --test
```

prüft Mitnehmen-Link, Profil, mehrere Handschriften auf einem Gerät (`tests/handschriften.test.mjs`), Abgleich mit Google Drive, Satz (samt Einzug; Rahmen je Wort und einzeln neu gewürfelte Wörter in `tests/wuerfeln.test.mjs`), Text aus Chatbots
(Markdown), Gliederung und Farbe (`tests/gliederung.test.mjs`), Lücken für fehlende Zeichen und Ergänzen aus der Druckschrift, LZ4, TPL, die `.goodnotes`-Datei,
das PDF (durchsuchbar, mit Titel: `tests/pdftext.test.mjs` liest es mit PDF.js aus `vendor/`), SVG in Millimetern und PNG mit 300 dpi (`tests/bildformate.test.mjs`), den Aufbau eines GoodNotes-Hefts mit mehreren Seiten gegen die Vorlage (`tests/heft.test.mjs`), die fertigen Handschriften, eigene Farben, Formate und Linierungen (auf Karo jede Grundlinie auf einer Karolinie, `tests/karo.test.mjs`), den Umbruch langer Wörter (`tests/umbruch.test.mjs`), Ausrichtung, Seitenumbruch und die Formate für Karten und Briefe (`tests/ausrichtung.test.mjs`), Karteikarten aus „vorn = hinten“, Anki und Quizlet, mittig gesetzt, und der Druckbogen (`tests/karteikarten.test.mjs`), Schullineatur, Größe bis 15 mm, Übungszeilen und das PDF zum Nachspuren (`tests/nachspuren.test.mjs`), den Serienbrief (Namen je Zeile und aus Tabellen, Aufzählungen aus Word, Komma-CSV in Anführungszeichen, „Vorname“ und „Name“, `{{Name}}`, je Name eine Karte mit `seed + i`, ein langer Name mit zwei Seiten, Cache, PDF mit den Namen, Dateinamen; `tests/serie.test.mjs`), Arbeitsblätter
(Linien finden, Felder, Satz in Feldern, PDF und GoodNotes mit Blatt; das Blatt in Handyfotos mit
Tischrand, Licht und Schatten aus `tests/desk-photo.mjs`; die Liste mehrerer Blätter in
`tests/sheetlist.test.mjs`), die englische Fassung und
den Weg für KI-Agenten (Text-Link, Kommandozeile mit Einstellungen aus der Profildatei, MCP-Server
samt ping und Abbruch während eines langen Aufrufs, ZIP) ohne Browser. Den Abgleich
spielt `tests/sync.test.mjs` mit mehreren Geräten über die echte `src/drive.js` durch; Google bildet
`tests/fake-google.mjs` nach (Drive-API mit Versionen, Anmeldeskript, mehrere Konten), dieselbe
Attrappe nehmen die Browser-Tests.

Die Browser-Tests in `tests/e2e/` spielen die wichtigsten Abläufe in Chromium durch: Alphabet mit
Maus, Stift und Finger schreiben, Text-Link (auch mit deutschen Namen und Farbwörtern, Unbekanntes
wird gemeldet), Text aus dem Chat einfügen (Markdown wird aufgeräumt,
Rückgängig holt ihn), ein Tipp auf ein Wort der Vorschau (`wuerfeln.test.mjs`: neu würfeln samt
Rückgängig und Mitnehmen-Link, Form neu schreiben, Form nicht mehr verwenden; dasselbe mit der
Tastatur, Rahmen und Menü nach dem Drehen am Wort, ein zu langes Wort meldet das ehrlich), mehrere
Handschriften (`handschriften.test.mjs`: anlegen, wechseln, umbenennen, löschen, aus Link und
Datei als neue speichern; mit der Google-Attrappe, auch mitten im Abgleich, kommt nie eine weitere
nach Drive; die Frage zum Link folgt der Wahl, und „„Oma“ ersetzen“ ersetzt nie die
Haupt-Handschrift; beim Ansehen zieht der Knopf mit, wenn ein zweiter Tab wechselt; ein Name mit
40 Zeichen passt aufs Handy), Überschrift, Textmarker und Rot in Vorschau, PDF und GoodNotes
(`gliederung.test.mjs`), Setzen und Speichern als GoodNotes und PDF (Download
abgefangen), auf Karo rastet der Zeilenabstand auf 5, 10 und 15 mm ein (`papier.test.mjs`), Format-Auswahl mit Karten und Umschlägen, ->mittig<- und ->rechts-> in der Vorschau, `---` als neue Seite, Letter in den USA vorgewählt, ohne eine gespeicherte Wahl zu ändern, die Hilfe dazu bricht nicht mitten in `->Titel<-` oder `---` um (`karten.test.mjs`), Karteikarten als dritte Wahl, je Karte vorn und hinten, PDF als Kartenpaare oder Druckbogen, Anki-Export unverändert eingefügt, gespeichert bis „Alle Daten löschen“ (`karteikarten.test.mjs`), Schullineatur und Nachspuren in Vorschau und PDF, GoodNotes dabei aus (`nachspuren.test.mjs`), Serienbrief: Häkchen, je Name eine Seite, ohne Namen kein Speichern, PDF mit den Namen in der Textebene, GoodNotes und SVG je Karte mit dem Namen (am Rechner als ZIP, auf dem iPad in einem Teilen-Menü), Tabelle aus der Tabellenkalkulation unverändert eingefügt, Aufzählung aus Word, Mitgliederliste mit „Vorname“ und „Name“, Komma-CSV in Anführungszeichen, `{{Name}}`, Satz zu den Spalten, Hinweis bei einem langen Namen, gespeichert bis „Alle Daten löschen“ (`serie.test.mjs`), fehlende Zeichen (Frage vor dem Speichern, Ergänzen aus der Druckschrift; `gaps.test.mjs`), Speichern über das Teilen-Menü auf iPad und Handy (Chromium hat kein
`navigator.share`, eine Attrappe nimmt die Dateien: alle GoodNotes-Seiten in einem Aufruf, Abbrechen
ohne Meldung, bei anderen Fehlern Download; mehrere Seiten heißen „(Seite 01 von 12)“, am Rechner kommen sie als ein ZIP, Android ohne Teilen-Menü für `.goodnotes` bekommt den passenden Hinweis und ebenfalls das ZIP), „Mehr Formate“: SVG mit zwei Gruppen, PNG mit 300 dpi, mehrere Seiten als ZIP, „Als Bild teilen“ nur, wo der Browser Bilder teilen kann, ein zweiter Tipp nach `NotAllowedError`, Meldungen als Zeile im Fenster (sichtbar, nicht verdeckt, für Screenreader nicht inert; Rechner, iPad, Handy), der Beta-Schalter fürs GoodNotes-Heft (`formate.test.mjs`), Mitnehmen-Link hin und zurück samt Rückfrage (mit allen
Kästchen statt Link die Datei, am Handy übers Teilen-Menü, danach „Geteilt“; ein langer Text allein
macht den Link nicht zu lang, liegt es am Text, sagt das Fenster es; auf dem Handy quer beginnt das
hohe Fenster oben), Sichern
und Laden, fremde Handschrift nur ansehen, vorige Handschrift zurückholen, Laden mit Rückfrage,
beide Arten zu löschen, „Zuletzt gesichert“ und die Erinnerung ans Sichern samt dauerhaftem
Speicher (Attrappe; `data.test.mjs`, mit Google in `cloud.test.mjs`), ein Arbeitsblatt aus einem
im Test erzeugten PDF mit Feld per Tipp (ein Tipp je Feld, auch wenn eines gewählt ist, kein
doppeltes Feld, nach dem Verkleinern auf eine Linie je Linie ein Feld, Eingabe eine Zeile über oder
unter dem Feld, am Handy als Leiste über der Tastatur, die Speichern-Leiste kommt nach dem Löschen
des Blatts wieder, mehrzeiliger Text bleibt ganz zu sehen; am Laptop 1366 × 768 das Blatt so breit wie die Spalte, „Seite einpassen“ bleibt nach dem
Neuladen; mit zwei Seiten bleibt die Leiste über dem Blatt von 1133 bis 700 px eine Zeile, und
„Speichern“ steht mit „Seite einpassen“ im Fenster; ein Handyfoto mit Tisch wird aufs Blatt
zugeschnitten und gerade gedreht, alle Linien sind gefunden; Word-Datei, RTF und HEIC-Foto bekommen
einen Hinweis, ein PDF mit Passwort aus `tests/locked-pdf.mjs` fragt danach, auch noch einmal nach
einem falschen, ein langer Dateiname bleibt im Fenster; Felder mit der Tastatur („Feld hinzufügen“
an der nächsten freien Linie, ohne Linie an einer freien Stelle, Pfeiltasten, Umschalt+Pfeil, Enter,
Esc, Tab-Reihenfolge, Entf); „Antworten einfügen“ mit „Nur leere Felder füllen“, Antworten ohne Feld und
Rückgängig; mehrere Blätter: zweites Blatt ohne Verlust, Liste, Wechseln, Löschen mit Rückgängig,
ein Doppelklick oder Doppeltipp auf × löscht nur ein Blatt, „Rückgängig“ holt alles kurz
nacheinander Gelöschte samt Antworten, der Fokus bleibt nach Öffnen und Löschen in der Liste, die
Liste steht beim Start schon vor dem Blatt da, lange Namen stehen ganz darin,
Umzug des Blatts von früher, Rückfrage bei vollem Speicher (die Meldung nennt „Weitere Blätter“
nur, wenn es die Liste gibt), zwei Tabs, „Alle Daten löschen“),
Handschrift und
Arbeitsblatt nach echtem Neuladen (`reloadApp()`; `openApp()` scheitert, wenn sich nur das `#`
ändert und der Browser darum nichts neu lädt), die englische App, den Abgleich mit Google Drive
gegen eine Attrappe (kein Netz, kein Konto; im Kopf nur „Geräte verbinden“, der Google-Knopf erst
im Fenster, das Öffnen fragt Google noch nicht, der Fokus steht auf dem Google-Knopf; ist Google
gesperrt, bleibt das Fenster offen, und ein neuer Tipp meldet an; ist der Tipp verbraucht, bis Google
geladen hat, öffnet ein zweiter das Fenster von Google; Korrektur und Löschen über ein Gerät mit abgelaufenem Token, erste Anmeldung mit einer
anderen Handschrift, Abmelden auf einem geteilten Gerät, ein anderes Gerät schreibt mitten im
Abgleich, hier kommt ein Strich dazu, während der Abgleich schreibt, der Stift liegt auf, wenn die
Wahl ankommt, wieder anmelden nach Löschen auf einem anderen Gerät, Token läuft bei offener Seite
ab (Uhr der Seite vorgespult), Erinnerung ans Sichern mit Google, kaputte und neuere Kopie), das
Laden ohne Import Map wie auf iPadOS 15 (jedes
Modul mit Version, keins doppelt) und iPad hochkant und Handy (`mobile.test.mjs`): „Setzen“ ab
700 px zweispaltig, die Vorschau bleibt beim Tippen sichtbar, auch mit Bildschirmtastatur (eine
Attrappe für `visualViewport`), die Eingabe eines Arbeitsblatt-Felds bleibt dabei an ihrem Feld
(iPad quer mit Breite und mit Seite eingepasst),
am Handy steht die Vorschau gleich nach dem Text, ihre Speichern-Leiste liegt nie auf den Knöpfen
über dem Blatt; Segmentschalter passen auch in schmale Spalten; das × eines Kästchens
nimmt erst nach einer Pause Tipps an und hat 44 px Fläche, die nicht in die Schreibfläche reicht;
der Kopf bleibt bis 352 px Breite eine Zeile; Farbfelder und Segmente sind groß genug, die
Farbfelder stehen auch auf dem iPad quer in einer Zeile; am Handy
zwei Spalten im ersten Bildschirm; ein schneller, gerader Fingerwisch über den Rand scrollt statt zu
zeichnen, ein langsamer Strich im Kästchen bleibt ein Strich, ein schneller Abstrich knapp unter
das Kästchen und ein Wisch, für den die Seite nicht scrollen kann, auch; gleitet die Seite nach einem
Wisch noch, hält der nächste Finger sie an (mit reduzierter Bewegung gleitet sie gar nicht); „Ein Zeichen groß“ (ein Kästchen über
die Breite, nach der Pause das nächste, Wischen über den Rand blättert, ein schneller Strich in der
Schreibfläche nicht, die Wahl bleibt nach dem Neuladen; der Hinweis beim Einschalten liegt nicht auf
dem Kästchen, nennt mit Stift die Pfeile und geht weg, wenn der Modus aus ist); mit
dem Stift bleiben auch schnelle gerade Striche Striche, und die Hand zeichnet, scrollt und blättert
nicht; der erste Stiftstrich verschiebt auf iPad hochkant und quer, iPad Pro und Handy nichts
(`write.test.mjs`, auch mit fertiger Basis), nach „Ruhige Hand“ mit der Maus gehen Strg+Z und
die Pfeile wieder an die Kästchen, und die leere Spur der Regler hebt sich mit mindestens 3:1 ab;
beim Blättern entstehen keine neuen Leinwände, und ein Strich landet danach im richtigen Kästchen.
Ein Blatt mit zwei Seiten auf dem iPad: Nach einer Änderung auf Seite 1 bleibt die GoodNotes-Datei
von Seite 2 Byte für Byte dieselbe. Jede Testdatei startet den Server selbst auf einem freien Port
(`startServer(0)` aus `tools/serve.mjs`). Die Geräte stehen in `DEVICES` in `tests/e2e/harness.mjs`:
Rechner, iPad hochkant, Handy. Schreiben, Teilen und Download, Arbeitsblatt und Mitnehmen-Link
laufen auf allen dreien, der Abgleich und die englische App auf Rechner und Handy, die Prüfung der
Cache-Versionen (hängt nicht vom Gerät ab) nur auf dem Rechner.
Sie brauchen Playwright und Node ab 20; Playwright gehört nicht zum Projekt:

```
npm install --no-save --no-package-lock playwright && npx playwright install chromium
npm run test:e2e
```

`node --test` nimmt sie mit, wenn Playwright da ist (dann dauert es etwa 40 s statt 2 s), und
überspringt sie sonst. `SIEBWRITE_E2E=0` schaltet sie ab, `SIEBWRITE_E2E=1` lässt den Lauf
scheitern, wenn Playwright fehlt. Hilfen zum Schreiben, für Downloads und kopierte Links stehen in
`tests/e2e/harness.mjs`. Jede Ausnahme auf der Seite, jeder Fehler in der Konsole, jede eigene Datei,
die nicht lädt, und jede Anfrage nach draußen (etwa an Google Fonts) lässt den Test scheitern;
fremde Dienste bildet ein Test mit `context.route()` selbst nach.

Für die Google-Anmeldung lokal muss `http://localhost:5190` in der Google Cloud Console beim
OAuth-Client unter „Autorisierte JavaScript-Quellen“ stehen.

Nach jeder Änderung an einem Modul (`src/`, `landing/`), einem Stylesheet oder einer Seite:

```
node tools/version.mjs
```

Das hängt an jedes Modul und Stylesheet `?v=` mit den ersten acht Zeichen eines SHA-256 über den
Inhalt, bei einem Modul über den Inhalt aller Module, die es (auch über Umwege) lädt. GitHub Pages
lässt Browser Dateien 10 Minuten zwischenspeichern; ohne neue Adresse mischt der Browser neue und
alte Module, und die App bleibt leer. So bekommt jede geänderte Datei und alles, was sie lädt, eine
neue Adresse, der Rest bleibt im Cache. Die Version steht direkt in den `import`-Anweisungen der
Module und der Seiten und zusätzlich in der Import Map jeder Seite: Browser ohne Import Maps
(Safari vor 16.4, also iPadOS 15) laden so ebenfalls jedes Modul mit Version. Hochgezählt wird
nichts mehr, und vergessen geht nicht: `node --test` schlägt fehl, solange eine Version nicht zum
Inhalt passt (`node tools/version.mjs --check` prüft nur). Neue Seiten und Module findet das
Werkzeug selbst. Im ZIP für Agenten (`agent/siebwrite-skill.zip`) fallen die `?v=` weg; Node
braucht sie nicht, und das ZIP ändert sich so nur mit dem Code.

Bei GitHub prüft `.github/workflows/test.yml` jeden Push und jeden Pull Request: die Versionen
(`node tools/version.mjs --check`), die Gestaltungsregeln (`pruefen.mjs`, siehe „Gestaltung und
Texte“) und `node --test` unter Node 22 und 24, die Browser-Tests in
Chromium und die Kommandozeile aus dem ZIP unter Node 18, dem kleinsten Node, das die Anleitung für
Agenten nennt. Die Tests selbst laufen dort nicht: Unter Node 18 fehlen ihnen `crypto` als globales
Objekt und `CompressionStream('deflate-raw')`. GitHub Pages veröffentlicht `main` trotzdem sofort.
Damit dort nur Geprüftes ankommt, in den Einstellungen des Repos unter „Rules“ bzw. „Branches“ für
`main` Pull Requests verlangen und die vier Checks „node --test (Node 22)“, „node --test (Node 24)“,
„Browser-Tests (Chromium)“ und „Agenten-Paket unter Node 18“ als Pflicht eintragen.

## Gestaltung und Texte

Die Regeln für Aussehen und sichtbare Texte, deutsch und englisch, stehen in
`.claude/skills/siebwrite-design/`: `SKILL.md` ist die Kurzfassung (Claude Code lädt sie bei
Änderungen an Gestaltung oder Text), `regeln.md` die ausführliche Fassung mit Belegen,
Vorher-nachher-Texten und einer Prüfliste vor dem Veröffentlichen. Farben, Schriften, Bausteine und
die getroffenen Entscheidungen stehen im Markenbuch `ds/README.md`. Prüfen:

```
node .claude/skills/siebwrite-design/pruefen.mjs          # --alle zeigt jede Fundstelle
```

Das Skript liest nur und braucht keine Pakete. Ein FEHLER (etwa farbiger Schein, Endlos-Animation,
Versalien, Werbewörter, Pfeil am Linktext) beendet es mit Exit-Code 1, PRÜFEN heißt: Ein Mensch
schaut hin. In CI ist es Pflicht (Schritt „Gestaltungsregeln“ im Job „node --test“). Eine Ausnahme
steht mit `/* erlaubt: Grund */` in der CSS-Zeile und im Markenbuch. Es liest auch CSS in
`<style>` und `style="…"` der Seiten; ob es findet, was es soll, prüft `tests/design-rules.test.mjs`
an kleinen Proben. Was das Skript nicht sieht, prüfen die Browser-Tests
(`tests/e2e/design.test.mjs`: Überschrift ohne JavaScript, Stillstand nach 5 s auf allen Seiten,
alle Bewegungen einer Seite zusammen gerechnet, auch was erst beim Scrollen anläuft und wenn die
Schriften spät kommen, keine Anfrage nach draußen) oder die Prüfliste in `regeln.md` (Kontrast im Bild, 44-px-Ziele).

## KI-Assistenten und Agenten

Erklärt für alle unter `/ki/` (englisch `/en/ai/`), für Crawler in `llms.txt`. Drei Wege, alle ohne
eigenen Server:

- **Text-Link:** `https://siebwrite.de/app/#text=…&hand=cursive&paper=lined&ink=blau&format=a4`
  öffnet die App mit dem Text, gesetzt in der Handschrift auf diesem Gerät (oder der genannten
  fertigen). Den Link kann jeder Chatbot bauen. Alles steht hinter dem `#`; die App nimmt es nach
  dem Lesen aus der Adresszeile, „Rückgängig“ in der Meldung holt den vorigen Text zurück. Leser und
  Bauer: `src/textlink.js`; er verzeiht vergessene `&`-Kodierung und Namen wie `blue`, `kariert`,
  `schreibschrift` oder Farbwörter wie `rot` und `grün` (`src/compose.js`, als eigene Farbe), auch die
  Teile selbst deutsch (`handschrift=`, `papier=`, `farbe=`, `format=`). `&seed=42` ist die Mischung
  („Neu mischen“, `--seed` im Agenten-Paket, dessen `link` sie immer trägt): Die App setzt dann
  dieselben Varianten wie die Datei des Agenten. Ohne `seed` bleibt die Mischung des Geräts; ältere
  Links und Mitnehmen-Links von vor dem Zufall je Wort setzen deshalb anders, gehen aber. Was er nicht kennt, meldet
  die App („Unbekannt im Link: …“) und lässt die eigene Einstellung; ein unbekannter Teil wie
  `&stift=rot` landet dabei nicht im Text. Ein Satzzeichen
  am Ende des Texts steht kodiert im Link (`%2E`, `%21` …), sonst schneiden Chat-Programme es ab;
  die Vorlagen für Chatbots nennen . ! und ?, denn `encodeURIComponent` lässt . und ! stehen. Markdown
  im Text räumt er auf wie das Textfeld (`src/plaintext.js`), außer mit `&markdown=keep`: Dann
  steht alles wörtlich da, auch `#`, `==`, `~~` und `!!` (die App maskiert sie). Ersetzt
  der Link einen Text und räumt Markdown auf, bietet die Meldung zwei Wege zurück: „Rückgängig“
  (Text von vorher) und „Mit Markdown“ (Text, wie er im Link stand).
  Die Startseite leitet `#text=` an die App weiter.
- **Skill / Kommandozeile:** `agent/siebwrite.mjs` macht ohne Browser dieselben `.goodnotes`-Dateien,
  PDFs und SVGs (`--svg`, MCP: `output: "svg"`, eine Datei je Seite) wie die App (gemeinsame Einstellungen in `src/compose.js`; das Vorschaubild, das in der App
  ein Canvas malt, rastert `agent/thumbnail.mjs` selbst und speichert es als JPEG). Nur Node.js ab 18,
  keine Pakete: `node agent/siebwrite.mjs --help`. Anleitung für Agenten: `agent/SKILL.md`. Markdown
  räumt es auf wie die App, Überschriften, Listen, `==`, `~~` und `!!` zeichnet es wie die App;
  `--keep-markdown` (MCP: `keep_markdown`) schreibt `#`, `*`, `==` und `!!` wörtlich, im Link dann
  mit `&markdown=keep`. Eine Profildatei aus „Sichern“ bringt die Einstellungen der App
  mit (Papier, Farbe, Format, Größe, Stift, Mischung): Sie sind die Grundlage, genannte Schalter
  gelten davor, dazu `--size`, `--pen` und `--spacing` (Zeilenabstand, nur kariert und leer) mit den
  Grenzen der Regler (auch als `.3`, `3.` oder `3,5`; auf Karo rastet der Abstand wie in der App auf
  5, 10 oder 15 mm ein). Ältere Dateien ohne Einstellungen nehmen
  die Standardwerte. `--json` gibt den Text-Link nur bis 2000 Zeichen aus, sonst `link: null` und
  `linkOmitted` mit den Schaltern, mit denen `--link` genau diesen Link ausgibt (`--link` allein
  liest die Profildatei nicht und setzt nur genannte Einstellungen in den Link).
  Text, der mit einem Strich beginnt (`->Frohe Weihnachten<-`, `- Milch`),
  geht nach `--text` und `-t` und als letztes Argument (`cliArgs()`); `--text --pdf` ohne Text
  bleibt ein Fehler. Im Dateinamen fallen Striche am Rand eines Worts weg (`fileBase()`).
- **MCP-Server:** `node agent/siebwrite.mjs mcp` (stdio) mit den Werkzeugen `create_handwriting`
  und `handwriting_link`. `SIEBWRITE_PROFILE` zeigt auf eine `Handschrift-Profil.json`,
  `SIEBWRITE_OUT` auf den Zielordner (sonst Downloads). Werkzeug-Aufrufe laufen nacheinander und
  Seite für Seite mit einer Pause (`setImmediate`): Derweil beantwortet der Server `ping`, und
  `notifications/cancelled` bricht ab, ohne Antwort und ohne Dateien (schon geschriebene dieses
  Aufrufs löscht er wieder).

Zum Herunterladen liegt alles als `agent/siebwrite-skill.zip` bereit (Claude-Skill, entpackt auch
Kommandozeile und MCP). Nach jeder Änderung an `agent/` oder an einem Modul, das es nutzt:

```
node tools/build-agent.mjs
```

Der Test schlägt fehl, wenn das ZIP nicht mehr zum Code passt.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `index.html`, `landing/style.css` | Startseite, Farbwelt „Mondlicht“: flache Nacht, das Papier ist die hellste Fläche, Gold nur für Hauptaktion, Auswahl und Fokus, kein Schein. Titel in Brygada 1918, Text in IBM Plex Sans (Regeln: „Gestaltung und Texte“) |
| `landing/glass.js` | Ruhige Bewegung für alle Seiten: Schieber hinter der Wahl in Segmentschaltern und Schritten, Kopf bekommt beim Scrollen eine Fläche, ein einziges Element blendet ein (auf der Startseite der Schreibtisch). Ohne das Modul ist alles da |
| `landing/motion.js` | Ein gemeinsames Zeitfenster von 4,5 s für alles, was sich auf einer Seite von selbst bewegt (Himmel, Beispiel im Blatt, Radierer, Einblenden): Wer später startet, bekommt nur den Rest; nach einer Handlung (Scrollen, Tippen, Taste) beginnt ein neues Fenster |
| `landing/sky.js` | Sternenhimmel hinter allen Seiten: steht still, funkelt nach dem Laden 4,5 s (im gemeinsamen Fenster aus `landing/motion.js`), dann läuft keine Schleife mehr. Hinter Text stehen keine Sterne (Startseite: nur hinter dem Hero, Zeilen ausgespart; sonst bleibt die Textspalte frei); in der App ohne Funkeln (`calm`) |
| `landing/sheet.js` | Blatt im Hero, wie die exportierte Seite (kühles Weiß, Linien, Kugelschreiber-Striche): Getipptes steht sofort in Handschrift da, sonst schreibt es einmal ein Beispiel, im Rest des gemeinsamen Fensters |
| `landing/note.js` | Haftnotiz: Buchstaben des Getippten selbst schreiben; landen auf dem Blatt und beim Weg in die App als Kästchen |
| `landing/eraser.js` | „Radier ruhig“: eingefügter Text gegen Handschrift, die sich wegradieren lässt |
| `landing/scribble.js` | Handgeschriebene Wörter und kleine Zettel, sofort fertig, ohne Schreib-Animation |
| `landing/film.js`, `landing/hand-font.js` | Film auf der Startseite: SVG-Szene, für jede Zeit berechnet; `Hand` schreibt Text in der Handschrift aus EMS Felix (`tools/build-hand-font.mjs`) |
| `datenschutz/index.html` | Datenschutzerklärung (auch für den Google-Zustimmungsbildschirm) |
| `404.html` | Seite für unbekannte Adressen, deutsch und englisch auf einer Seite, `noindex`. Ein abgeschnittener Pfad mit `#gn…` oder `#text=` geht weiter in die App (unter `/en/` in die englische); den Teil hinter `#` sieht nur die Seite, nie der Server. `tools/serve.mjs` liefert sie wie GitHub Pages für jede unbekannte Adresse aus |
| `fonts/` | Schriften der Seite (Brygada 1918 500, IBM Plex Sans), selbst gehostet, mit `LICENSE.txt` |
| `icon.svg`, `apple-touch-icon.png` | Zeichen: ein handgeschriebenes „e“ auf der Linie |
| `ds/README.md`, `ds/tokens.json` | Markenbuch: Farben, Schriften, Bausteine, Kontraste, verbotene Paare und das Protokoll der Gestaltungsentscheidungen; Tokens als Daten |
| `.claude/skills/siebwrite-design/` | Regeln gegen den KI-Einheitslook (`SKILL.md`, `regeln.md`) und die Prüfung `pruefen.mjs` |
| `goodnotes-text-in-handschrift/`, `handschrift-als-schriftart/` (englisch unter `en/goodnotes-text-to-handwriting/`, `en/handwriting-font/`) | Ratgeber für die häufigsten Suchanfragen: Anleitung mit Vergleich der Wege, Schriftart oder echte Striche. Fakten zu fremden Angeboten mit Stand und Quelle |
| `arbeitsblatt-ausfuellen-handschrift/` (englisch `en/fill-in-worksheet-handwriting/`) | Ratgeber Arbeitsblatt: vier Schritte, Vorher und nachher, Grenzen (GoodNotes Beta, 20 Seiten, nur Zeichen aus dem Alphabet), Schulfrage. Die Bilder (`vorher.jpg`, `nachher.jpg`, englisch `before.jpg`, `after.jpg`, je 740 × 580) sind die Vorschau `#preview` der App: ein mit `PdfDoc` (`src/pdf.js`) gebautes Übungsblatt, vier Felder per Tipp, Schreibschrift, oben 1122 × 880 Pixel ausgeschnitten. Die Startseiten zeigen dieselben Bilder im Abschnitt `#arbeitsblatt` |
| `text-in-handschrift-umwandeln/`, `lernzettel-karteikarten-handschrift/`, `handschrift-ohne-schreiben/` (englisch `en/text-to-handwriting/`, `en/study-notes-flashcards-handwriting/`, `en/handwriting-when-writing-is-hard/`) | Ratgeber ohne GoodNotes-Bezug: Text zu Handschrift mit PDF und Druck; Lernzettel und Karteikarten (Karten in A6 und A7 quer, auch aus Anki und Quizlet, Druckbogen nur für A6; Formeln nur als x^{2}, H_{2}O und {1}/{2}; die Seite sagt das); Handschrift bei Dysgrafie, Tremor oder verletzter Hand (Alphabet in Etappen, „Ein Zeichen groß“, Nachteilsausgleich klärt die Schule). Jede Seite nennt ihre Grenzen. Ändert sich, was Karteikarten können, oder kommen mehr Formeln dazu, die Lernzettel-Seite samt Stand, `dateModified` und `lastmod` nachziehen |
| `llms.txt`, `sitemap.xml`, `robots.txt` | Für Suchmaschinen und KI-Crawler. Neue Seiten in die Sitemap (mit `hreflang`) eintragen; `tools/version.mjs` findet sie selbst |
| `tools/structured-data.mjs` | Zieht die FAQ in den strukturierten Daten (JSON-LD) aus den sichtbaren Fragen nach: nach jeder geänderten Frage `node tools/structured-data.mjs`. `tests/seo.test.mjs` prüft das, dazu Canonical, Sitemap und hreflang |
| `impressum/index.html`, `en/legal/index.html` | Impressum nach § 5 DDG und § 18 Abs. 1 MStV; von jeder Seite klein im Footer verlinkt (Pflicht: „leicht erkennbar“), `noindex` und nicht in der Sitemap, damit die Anschrift nicht in Suchergebnissen steht. Der Test prüft die Links. |
| `en/index.html`, `en/app/index.html`, `en/privacy/index.html`, `en/legal/index.html` | Englische Fassung der Seiten (siehe „Zwei Sprachen“) |
| `og.png`, `og-en.png`, `tools/og.html`, `tools/build-og-image.mjs` | Vorschaubilder für geteilte Links (1200 × 630). `tools/og.html` setzt sie aus den Bausteinen der Startseite zusammen (Zeichen, Titel in Brygada 1918, Blatt aus `landing/sheet.js`); `node tools/build-og-image.mjs [Server-Adresse]` fotografiert beide Sprachen mit Playwright (nur zum Bauen nötig) |
| `sitemap.xml`, `robots.txt` | Für Suchmaschinen: alle Seiten mit ihrer Fassung in der anderen Sprache |
| `app/index.html`, `style.css` | App und Aussehen |
| `src/app.js` | Steuerung beider Schritte |
| `src/charset.js` | welche Zeichen in welcher Reihenfolge erfasst werden, freiwillige Gruppen (Akzente, Mathe) und welche Akzente ein Buchstabe braucht |
| `src/draw.js` | Schreibkästchen, Seiten (neue Seite, wo der Abschnitt wechselt: Basis, Varianten), Stift-Erkennung, Rückgängig, „Ein Zeichen groß“, „Ruhige Hand“, Wischen mit dem Finger (`swipeOf`); beim Blättern nehmen die Kästchen die Leinwände der vorigen Seite, übrige werden 0 × 0 (R38: zehnmal Blättern machte 176 neue Canvas, jetzt keine) |
| `src/profile.js`, `src/store.js` | Profil, Glyphen-Maße, Speichern im Browser, mehrere Handschriften mit Namen |
| `src/layout.js`, `src/random.js` | Text setzen (ganze Seiten und einzelne Felder; Umbruch nach -, – und /, am weichen Trennstrich und mit Trennstrich bei Zwangsteilung zwischen Buchstaben, `breakText` zeigt die Zeilen als Text), gebaute Zeichen (², ₂, •, °, →, ½), Formeln (`x^{2}`, `H_{2}O`, `{1}/{2}`), Varianten und Schwankungen (Zufall je Wort aus Startwert, Wort und wievieltem Vorkommen im Absatz, je Zeile aus der Zeilennummer für Welle und Einzug: eine Korrektur ändert nur ihr Wort, solange der Umbruch bleibt; einzeln neu gewürfelte Wörter über `rolls`, je Wort Rahmen und Schlüssel und je Glyphe ihr Kästchen in `pages[].words` für die Vorschau), Einzug, Überschriften, Listen mit hängendem Einzug, Unterstreichen, Durchstreichen, Textmarker und Rot von Hand gezogen, Lücken für fehlende Zeichen (ein Emoji aus mehreren Teilen oder eine Flagge ist ein Zeichen, eine Lücke), Ergänzen aus einer anderen Handschrift, Ausrichtung je Absatz und Seitenumbruch (R45), Formate A3/A4/A5/Letter/GoodNotes, A6, Karten quer, Umschläge DL und C6 |
| `src/render.js`, `src/pdf.js` | Vorschau, PDF (auch mit JPEG als Seitenhintergrund; durchsuchbar über eine unsichtbare Textebene je Zeile in Textmodus 3, per `Tz` auf die Breite der Handschrift gestaucht, Klartext aus `placeLine` in `src/layout.js`; `/Info` mit Titel in UTF-16BE, `/Producer` und `/CreationDate`, R41), Papierlinien (breit/schmal liniert, kariert; das Karo an der ersten Grundlinie ausgerichtet), Farben (feste und eigene `#rrggbb`; Rot und Textmarker je Strich, der Textmarker multipliziert); „Mehr Formate“ (R39): `pagesToSvg` in Millimetern, ein `<path>` je Strich, Papier und Schrift als zwei Gruppen (`paper`, `handwriting`, je mit `<title>` in der Sprache der Seite), ohne weißen Hintergrund, den ein Plotter mitzeichnen würde; `pngWithDpi` schreibt 300 dpi als `pHYs` ins PNG aus `drawPage`, `pngSize` hält eine Seite unter 16 Millionen Pixeln (Safari auf iPad und iPhone malt keine größere Leinwand; A3 bekommt 287 dpi) |
| `src/worksheet.js` | Arbeitsblatt ohne Browser: Linien und Tabellenzellen finden, das Blatt im Foto finden, Schräglage schätzen, Feld aus einem Tipp, Felder setzen, Antworten verteilen |
| `src/sheet.js` | Arbeitsblatt im Browser: PDF (über PDF.js) und Fotos öffnen, Fotos aufs Blatt zuschneiden, ausgleichen und gerade drehen, Speichern in IndexedDB (je Blatt, Umzug vom einen Blatt von früher), Felder über der Vorschau |
| `src/sheetlist.js` | Liste der gespeicherten Blätter und Felder je Blatt im localStorage (ohne Browser getestet) |
| `vendor/pdfjs-6.4.299/` | PDF.js von Mozilla (Apache 2.0), unverändert aus `pdfjs-dist`; neue Fassung: Ordner mit neuer Nummer, Pfad in `src/sheet.js` |
| `src/presets.js`, `src/presets-data.js` | Fertige Handschriften: Daten aus `tools/build-presets.mjs`, Varianten, Profil wie das eigene |
| `src/i18n.js` | Sprache der Seite und Übersetzungen (`tr()`) |
| `src/handoff.js` | Mitnehmen-Link: schreibt Format v2 (binär), liest v2 und v1 |
| `src/backup.js` | Schutz vor Verlust: vorige Handschrift nach jedem Ersetzen, Vergleich „ginge etwas verloren?“, zuletzt gesichert und Erinnerung ans Sichern, alle Daten im localStorage löschen |
| `src/textlink.js` | Text-Link für Chatbots und Agenten (`#text=…`) |
| `src/plaintext.js` | Text aus Chatbots aufräumen (Markdown, Aufzählungszeichen): beim Einfügen, im Text-Link, auf Arbeitsblättern und in `agent/` dieselben Regeln; was `src/markup.js` zeichnet, bleibt stehen |
| `src/markup.js` | Gliederung und Farbe im Text lesen (`# ` Überschrift, Listen, Einzug, `==markiert==`, `~~gestrichen~~`, `!!rot!!`, `\` für wörtlich); gesetzt wird in `src/layout.js` |
| `src/cards.js` | Karteikarten (R31): Karten aus „vorn = hinten“ oder aus Exporten von Anki und Quizlet lesen (`parseCards`), je Karte Vorder- und Rückseite mittig setzen (`cardPages`, mit `layoutBox`), Druckbogen A4 mit vier A6-Karten und Schnittmarken (`cardSheetPdf`) |
| `src/serie.js` | Serienbrief (R53): `{Name}` erkennen und einsetzen, Namen je Zeile oder aus einer Tabelle lesen (`parseNames`), je Name eine Karte mit dem Startwert `seed + i` setzen (`seriesLayout`, behält gleiche Karten), Dateinamen je Karte (`seriesFileNames`) |
| `src/compose.js` | Satz-Einstellungen, die App und `agent/` teilen: Standardwerte, Prüfung, Optionen für den Satz, Einrasten auf Karo (`settleGrid` passt gespeicherte Karo-Einstellungen von vor dem Einrasten einmal an), Dateiname |
| `agent/*`, `tools/build-agent.mjs` | Siebwrite für KI-Agenten: Kommandozeile, MCP-Server, Skill, Vorschaubild ohne Canvas; das ZIP zum Herunterladen |
| `ki/index.html`, `en/ai/index.html` | Seite „Mit KI“: Link-Vorlage für Chatbots, Skill zum Herunterladen, MCP |
| `src/sync.js` | Abgleich-Regeln: drei Wege je Kästchen, wann gefragt wird, was hoch- und was runterkommt, neu lesen bei Konflikt |
| `src/drive.js` | Google-Anmeldung (Token) und die Datei im App-Ordner von Google Drive, Versionsprüfung vor dem Schreiben |
| `src/cloud.js` | Konto oben rechts (ruhiger Knopf „Geräte verbinden“ oder Profilbild mit Punkt für den Abgleich), Fenster zum An- und Abmelden mit dem Google-Knopf (Google lädt erst nach dem Tipp darauf), Abgleich nach Änderungen, Basis des letzten Abgleichs, ehrlicher Stand ohne Token |
| `tests/fake-google.mjs` | Attrappe von Google für Node- und Browser-Tests: Drive-API mit Versionen, Anmeldeskript, mehrere Konten |
| `src/save.js` | Teilen-Menü oder Download; mehrere Dateien zum Herunterladen als ein ZIP (`src/goodnotes/zip.js`), damit der Browser nicht ab der zweiten nachfragt; `canShareFiles()` fragt vorab, ob das Teilen-Menü die Dateiart nimmt (Android nimmt keine `.goodnotes`), der Hinweis unter dem Knopf richtet sich danach (R10) |
| `src/goodnotes/*` | `.goodnotes`-Writer; `writeGoodNotesBook` legt mehrere Seiten in ein Heft (Beta-Schalter unter „Mehr Formate“, R34, siehe „Das .goodnotes-Format“) |
| `tests/*.test.mjs` | Tests ohne Browser (`node --test`) |
| `.github/workflows/test.yml` | Prüfung bei jedem Push und Pull Request (Versionen, Gestaltungsregeln, Tests, Browser-Tests, Agenten-Paket unter Node 18) |
| `tools/version.mjs` | Cache-Versionen: Inhalts-Hash an jedem Modul und Stylesheet, auch in den Importen |
| `tools/is-main.mjs` | Für die Werkzeuge in `tools/`: als Programm gestartet oder nur importiert? Vergleicht echte Pfade, so laufen sie auch über einen Symlink |
| `tests/e2e/*.test.mjs`, `tests/e2e/harness.mjs` | Browser-Tests mit Playwright, siehe „Lokal starten und testen“ |

## Was Konten des Besitzers braucht

Im Fuß jeder Seite steht „Quellcode auf GitHub“ (https://github.com/shinnight1/handschrift, englisch
„Source code on GitHub“; `tests/seo.test.mjs` prüft das). Die App-Seiten haben wie Startseite und
Ratgeber eine Linkvorschau (`og:title`, `og:description`, `og:image`, `twitter:card`), denn geteilte
Links (Mitnehmen, Text-Link) führen nach `/app/`. Zwei Dinge gehen nur mit Konten des Besitzers und
sind deshalb nicht eingebaut:

- **Search Console und Bing Webmaster Tools:** In der Google Search Console die Domain `siebwrite.de`
  als Domain-Property anlegen und über den TXT-Eintrag bestätigen, den Google beim Domain-Anbieter
  verlangt; dann `https://siebwrite.de/sitemap.xml` einreichen. Bing Webmaster Tools kann die
  bestätigte Seite aus der Search Console übernehmen. Auf der Seite selbst ändert sich dafür nichts:
  kein Skript, kein Meta-Tag. Danach zeigen beide, mit welchen Suchbegriffen Besucher kommen; nach
  diesen Daten richtet sich, welche Ratgeber ausgebaut, weiter oben verlinkt oder neu geschrieben
  werden. Die drei Ratgeber vom Dezember 2026 (Text umwandeln, Lernzettel, Schreiben fällt schwer)
  sind ohne diese Daten entstanden.
- **Unterstützen:** Ein Link „Unterstützen“ (GitHub Sponsors oder Ko-fi) braucht ein Konto des
  Besitzers. Ist es eingerichtet, kommt er neben „Quellcode auf GitHub“ in den Fuß aller Seiten (DE
  und EN), als einfacher Link ohne Skript oder Knopf des Dienstes. Verarbeitet der Dienst Daten von
  Besuchern der Seite, gehört er in beide Datenschutzseiten.

## Fertige Handschriften

Fünf Handschriften aus freien Einstrich-Schriften (Plotter-Schriften: jede Linie ein Strich, keine
Umrisse), deshalb in GoodNotes genauso radierbar wie die eigene. Erzeugt mit

```
npm pack hersheytext && tar xzf hersheytext-*.tgz
node tools/build-presets.mjs package/svg_fonts
```

Das Werkzeug skaliert jede Schrift auf die x-Höhe der Kästchen, zerlegt Kurven, staucht bei den
Schreibschriften Ober- und Unterlängen (sonst berühren sich die Zeilen) und kürzt Tabellenränder
von Ziffern. Die App (`src/presets.js`) lädt die Daten erst, wenn jemand „Setzen“ öffnet (ca. 33 KB
gzip), macht aus jedem Zeichen 2–4 leicht verzogene Varianten und setzt nach den Vorschüben der
Schrift statt nach dem Umriss: so bleibt Schreibschrift verbunden. Akzente (é, ñ, ç …) und
Sonderzeichen kommen aus der Schrift, das fehlende „§“ wird aus zwei S gebaut. Was einer
Handschrift fehlt, baut der Satz aus ihren Strichen (`built` in `src/layout.js`, für eigene und
fertige): ² und ₂ aus Ziffern (0,6-fach, höher oder tiefer, gemessen an Ziffern und
Großbuchstaben), • als kleine Spirale an der Stelle des „.“, ° aus „o“, → aus „-“ mit Spitze, ½
aus 1 / 2. Eigene Kästchen für diese Zeichen haben Vorrang. Die Ids
(`cursive`, `elegant`, `quill`, `print`, `playful`) stehen in Einstellungen und Links: nicht ändern.
`app/?hand=cursive#setzen` öffnet die App gleich mit einer fertigen Handschrift. Lizenzen:
`THIRD_PARTY_NOTICES.md`, Texte in `licenses/`.

## Zwei Sprachen

Deutsch unter `/`, Englisch unter `/en/`. Die Sprache kommt aus `<html lang>`; dieselben Module
laufen auf beiden Seiten. Im Code stehen die Texte auf Deutsch in `tr('…')`, die englischen in `EN`
in `src/i18n.js`. Der Test sucht alle `tr('…')` in `src/` und `landing/` und schlägt fehl, wenn eine
Übersetzung fehlt. Die englischen HTML-Seiten sind übersetzte Kopien der deutschen; ein Test prüft,
dass beide dieselben Element-Ids haben. Wer also die deutsche Seite ändert, ändert die englische
mit. Auf Englisch sind die Umlaut-Kästchen (ä ö ü ß Ä Ö Ü) freiwillig: 80 statt 87 Zeichen, die
Schritte heißen `#write` und `#compose`, und bei `en-US` und `en-CA` steht Letter vorn (R45). Beide Seiten verweisen per `hreflang` aufeinander.

## Das .goodnotes-Format

Nicht dokumentiert; der Aufbau folgt InkLift (siehe `THIRD_PARTY_NOTICES.md`).

- Die Datei ist ein ZIP mit unkomprimierten Einträgen.
- `notes/<Seiten-UUID>` ist der Strich-Stream der Seite: varint-längenpräfixierte
  Protobuf-Datensätze, pro Strich ein Kopf- und ein Inhaltsdatensatz.
- Die Punkte eines Strichs stecken als TPL-Abbild (`vuA(v)A(S(uu))A(S(uuuu))vA(f)`, Kugelschreiber)
  in einem Apple-LZ4-Rahmen (`bv41` … `bv4$`).
- Indizes und Ereignisprotokoll kommen aus einer geprüften Ein-Seiten-Vorlage. Für A3, A4, A5 und
  Arbeitsblätter wird die Seitengröße im Ereignisprotokoll umgeschrieben; das ist ungetestet,
  deshalb „Beta“.
- Der Seitenhintergrund ist ein eigenes PDF mit den Papierlinien (liniert, kariert, blanko) oder dem
  Arbeitsblatt als JPEG. Die
  Vorlage stammt aus einem Heft auf Goodnotes' eingebautem Punktpapier; mit dessen Namen an der Seite
  zeigt Goodnotes sein Punktraster statt unseres PDFs. Deshalb fällt der Vorlagenname weg, der Anhang
  bekommt pro Datei eine eigene UUID und seine echte Größe im Ereignisprotokoll.
- **Ein Heft mit mehreren Seiten (R34, Beta, aus bis man es einschaltet):** Seite 1 ist genau die
  Ein-Seiten-Datei. Jede weitere Seite wiederholt die acht Ereignisse der Vorlage, die eine Seite
  anlegen (Anhang, Papier, Seite, Ebene, Striche der Ebene, Suchindex von Anhang und Ebene), mit
  neuen UUIDs: Seite und Ebene wie in der Vorlage gleich bis aufs letzte Zeichen (`…0` und `…1`),
  dazu eigenes Papier, eigener Anhang und neue Ereignis-IDs. Sie hängen hinter dem letzten Ereignis
  der Vorlage, mit Zeit und Uhr (das steigende Feld 14, 15, 16 oder 18 je Art) danach. Die Reihenfolge
  der Seiten zählt die letzten beiden Zeichen von „4ES6R“ in Base62 hoch (`orderKey`). Indizes,
  Strich-Stream und Hintergrund-PDF gibt es je Seite; die Zähler der Striche bekommt jede Seite in
  einem eigenen Bereich. Den Aufbau prüft `tests/heft.test.mjs` gegen die Vorlage; ob GoodNotes das
  Heft öffnet, ist nicht geprüft (unten, Schritt 6). Der Schalter liegt nur im Browser
  (`handschrift.goodnotesBook.v1`), nicht in „Sichern“: Ob das Heft geht, hängt vom Gerät ab.

### Am echten iPad prüfen (offen)

Geprüft ist nur „GoodNotes-Standard“. A3, A4 (voreingestellt), A5, Letter, A6, A6 quer, A7 quer, DL und C6 stehen in `PAGE_FORMATS`
(`src/goodnotes/writer.js`) auf `tested: false` und heißen in der App „Beta“. Außerdem tragen alle
erzeugten Dateien dieselbe Seiten-UUID (`PAGE_UUID`). Ob GoodNotes daran beim Zusammenführen oder
beim Abgleich über iCloud scheitert, ist offen. Stand 17.12.2026: noch nicht geprüft, es stand kein
iPad zur Verfügung. Ablauf für die Prüfung:

1. **Vorbereiten:** iPad mit aktuellem GoodNotes, iCloud-Abgleich in GoodNotes an, dazu ein zweites
   Gerät mit GoodNotes und derselben Apple-ID (iPhone, zweites iPad oder Mac). GoodNotes- und
   iPadOS-Version notieren. In Safari `siebwrite.de/app/?hand=cursive#setzen` öffnen, zwei Absätze
   Text, Papier „Liniert breit“.
2. **A4, A3, A5 einzeln:** Format wählen, „Als GoodNotes importieren“, im Teilen-Menü GoodNotes.
   Zur Gegenprobe dasselbe mit „GoodNotes“. Je Format prüfen:
   - Die Datei öffnet sich ohne Fehlermeldung.
   - Die Seite hat das richtige Format (A4 hochkant 210 × 297 mm, A3 und A5 entsprechend), nichts ist
     abgeschnitten oder verzerrt. Für die Querformate (A6 und A7 quer, DL, C6) zusätzlich: Die Seite
     liegt quer, und GoodNotes dreht sie nicht.
   - Unter der Schrift liegen unsere Linien, nicht das Punktraster von GoodNotes.
   - Die Schrift steht auf den Linien und an derselben Stelle wie in der Vorschau.
   - Der Radierer nimmt einzelne Striche weg, das Lasso verschiebt Wörter, mit dem Stift lässt sich
     weiterschreiben. Nach Schließen und erneutem Öffnen ist alles noch da.
3. **Zwei Dateien zusammenführen:** zwei Importe (A4 und A4, dann A4 und A5) in ein Notizbuch
   bringen, etwa indem du die Seite der zweiten Datei in die erste kopierst oder verschiebst. Prüfen:
   Beide Seiten sind da, keine ersetzt die andere, beide bleiben radierbar.
4. **Gerät wechseln:** warten, bis der Abgleich auf dem zweiten Gerät angekommen ist. Prüfen: Dateien
   und Seiten sind da, die Striche sehen gleich aus, es gibt keine doppelten Seiten und keine
   Konfliktmeldung. Auf dem zweiten Gerät etwas radieren und prüfen, dass es auf dem iPad ankommt.
5. **Arbeitsblatt (auch Beta):** ein A4-PDF mit zwei ausgefüllten Feldern importieren und Schritt 2
   und 4 dafür wiederholen.
6. **Ein Heft mit mehreren Seiten (R34):** unter „Mehr Formate“ „Alle Seiten in einem
   GoodNotes-Heft (Beta)“ einschalten, einen Text mit drei Seiten (zweimal `---`) als GoodNotes
   importieren. Prüfen: GoodNotes öffnet ein Notizbuch mit drei Seiten in der richtigen Reihenfolge,
   jede mit ihren Linien und ihrer Schrift, alle radierbar. Eine Seite in GoodNotes dazulegen,
   eine löschen, eine verschieben; schließen und wieder öffnen; Abgleich wie in Schritt 4. Dasselbe
   mit einem Arbeitsblatt aus zwei Seiten. Scheitert es, sagt die Fehlermeldung oder das Verhalten,
   wo der Aufbau abweicht (Reihenfolge: `orderKey`; fehlende Seiten: Ereignisse oder Indizes).

Ergebnis hier eintragen (Datum, GoodNotes- und iPadOS-Version, je Format bestanden oder Fehler).
Erst danach bei bestandenen Formaten `tested: true` setzen; dann verschwindet „Beta“ in der App.
Scheitern Zusammenführen oder Abgleich, bekommt jede Datei eine eigene Seiten-UUID (wie schon der
Anhang über `replaceAscii` in `src/goodnotes/writer.js`), oder `format` in `DEFAULT_SETTINGS`
(`src/compose.js`) geht bis dahin auf `'standard'`.
