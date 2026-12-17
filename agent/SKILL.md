---
name: siebwrite
description: Turns text into handwriting with Siebwrite (siebwrite.de) and saves it as an erasable GoodNotes file (.goodnotes with real pen strokes) or a PDF. Use when the user wants notes, a letter, a summary, flashcards or any text handwritten, "in my handwriting", "in Handschrift", "handgeschrieben" or "for GoodNotes", or uploads a Handschrift-Profil.json (English app: Handwriting-Profile.json).
---

# Siebwrite: text to handwriting for GoodNotes

Siebwrite writes text letter by letter in a handwriting, with small natural variations, and saves it as

- `.goodnotes` files: real ballpoint strokes; the GoodNotes eraser and lasso work on them like on the user's own writing. One file per page.
- a PDF with vector strokes, for any other app or for printing.
- SVG files for pen plotters (`--svg`): one file per page, sizes in millimetres, one path per stroke. The paper lines sit in their own group with the id `paper`; hide it to plot only the handwriting.

Needs Node.js 18 or newer. Nothing to install, no network.

## Run it

Write the text to a file first (keeps quotes and line breaks intact), then run, from the folder this SKILL.md is in:

```bash
node agent/siebwrite.mjs --text-file /tmp/text.txt --hand cursive --out <output-folder> --json
```

The JSON lists the saved `files`, the number of `pages`, the characters the handwriting does not have (`missing`, each leaves a gap), whether Markdown was cleaned up (`markdownRemoved`), the `settings` used and a `link` (see below). For long texts the link would be thousands of characters; then `link` is `null`, and `linkOmitted` says why and lists the `--link` options that print exactly this link anyway (with the settings from the profile file; `--link` on its own does not read it). Save into the folder your environment hands to the user (on claude.ai that is `/mnt/user-data/outputs/`) and give the user the files.

| Option | Values |
| --- | --- |
| `--hand` | ready-made: `cursive` (default), `elegant`, `quill`, `print`, `playful` |
| `--profile <file>` | the user's own handwriting, a `Handschrift-Profil.json` (English app: `Handwriting-Profile.json`) |
| `--paper` | `lined` wide ruled (default), `narrow` narrow ruled, `grid`, `blank` |
| `--ink` | `blau` blue ballpoint (default), `schwarz` black, `dunkelblau` ink, `grau` pencil, a colour word (`rot`/`red`, `grün`/`green`, `lila`/`purple`, `orange`, `pink`, `braun`, `türkis`), or `#rrggbb` |
| `--format` | `a4` (default), `a5`, `a3`, `letter` (US Letter), `standard` (GoodNotes' own page size), `a6`, `a6-landscape` (postcard, 148 × 105 mm), `a7-landscape` (105 × 74 mm), envelopes `dl` (220 × 110 mm) and `c6` (162 × 114 mm) |
| `--size <mm>` | x-height in mm, 2 to 6 (default 3.2, smaller on `narrow` paper) |
| `--pen <mm>` | pen width in mm, 0.15 to 0.9 (default 0.35) |
| `--spacing <mm>` | line spacing in mm, 5 to 15, only on `grid` and `blank` paper (ruled paper has its own). On `grid` it snaps to 5, 10 or 15 like the app |
| `--pdf` | a PDF instead of `.goodnotes` files |
| `--svg` | one SVG per page for a pen plotter instead of `.goodnotes` files (MCP: `output: "svg"`) |
| `--seed <n>` | other letter variants, if the user wants it to look different. The `link` carries it as `&seed=<n>`, so the app shows the same variants |
| `--lang en` | English file names and link (default `de`) |
| `--keep-markdown` | write `#`, `*`, `==`, `~~` and `!!` literally instead of cleaning up Markdown and drawing headings, highlights and red (with `--link`, the link gets `&markdown=keep`) |

## Whose handwriting

- **The user's own:** they write each character once at https://siebwrite.de/app/ (about five minutes), then save it with "Sichern" (English app: "Back up"). That gives `Handschrift-Profil.json` (English app: `Handwriting-Profile.json`); both are the same format. If they upload it, pass `--profile <path>`. Files saved by recent versions of the app also carry the user's settings from the app (paper, ink, size, pen, format, letter variants). They are the starting point; options you pass win, so only pass what the user asked for.
- **Ready-made:** without a profile, pick one of the five. Ask if the user cares; `cursive` is a good default.
- **Handwriting only in their browser:** use the link instead of a file (below).

## Text that works

- Plain text works best: line breaks, an empty line between paragraphs, `- ` or `1.` for lists. Markdown from a chat is cleaned up the same way the app does it: `**bold**` and `*italic*` lose their stars, `-`/`*`/`•` bullets become `–`, links keep their text, table rows become `cell – cell`.
- Structure is drawn like in a notebook: a line starting with `# ` is a heading (1.4 times as big and underlined; `## ` 1.2 times, `### ` normal size, both underlined; a heading too long for one line gets smaller, down to text size, and an empty line follows it), list items (`- `, `1. `) get a hanging indent, leading spaces indent the line (nested bullets stay nested). A line written as `->text<-` is centred and `->text->` aligned right, for cards and letters (`->Merry Christmas!<-`, `->Berlin, 24 December->`). In the text, `==this==` is highlighted in yellow, `~~this~~` struck through and `!!this!!` written in red, for example a teacher's correction. Only at word boundaries: `a == b`, `x==y` and `Wow!!` stay as typed. A backslash writes the character literally (`\# 1`, `\!!`). `--keep-markdown` writes all of `#`, `*`, `==`, `~~` and `!!` literally.
- The user's own handwriting has letters (with ä ö ü ß), digits and `. , ! ? : ; - ' " ( ) / & + = % € @`. From these Siebwrite also builds ² ₂ ° • → ½. Anything else (emoji, many symbols) leaves a gap of its width and is reported in `missing`. Rephrase with words or allowed characters, or tell the user.
- Formulas: `x^{2}` is raised, `H_{2}O` lowered, `{1}/{2}` becomes a fraction with a drawn bar. Only with braces: `x^2`, `km/h` and `24/7` stay as typed. LaTeX (`\frac{1}{2}`, `$…$`) is not understood: rewrite it in this notation first.
- An A4 page holds about 150 words in `cursive` and up to about 280 in `quill`; A5 and the `standard` page about half of that, A3 about twice. `narrow` paper fits more lines. Longer texts become several pages and files.

## Getting it into GoodNotes

- iPad or iPhone: open the file, tap the share button, choose GoodNotes.
- Mac: open the file with GoodNotes.

## Link instead of a file

```bash
node agent/siebwrite.mjs --text-file /tmp/text.txt --link
```

prints `https://siebwrite.de/app/#text=…`. Opening it shows the text in the Siebwrite app, set in the handwriting saved in that browser; the user taps "Als GoodNotes importieren" (English app: "Import into GoodNotes") and opens the file in GoodNotes via the share sheet. The text sits behind `#` and is never sent to a server. Without Node, build it by hand: `https://siebwrite.de/app/#text=` plus the URL-encoded text (`encodeURIComponent`, and a final `.` as `%2E`, `!` as `%21`, `?` as `%3F`: chat apps cut trailing punctuation off links, and `encodeURIComponent` leaves `.` and `!` as they are), optionally `&hand=cursive&paper=lined&ink=blau&format=a4`. German names work too (`hand=schreibschrift`, `ink=rot`); the app says when it does not understand a value. English app: `https://siebwrite.de/en/app/#text=…`.

## As an MCP server

`node agent/siebwrite.mjs mcp` serves the same over MCP (stdio) with the tools `create_handwriting` (also takes `size`, `pen` and `spacing`) and `handwriting_link`. A long text takes a few seconds; the server answers `ping` meanwhile, and `notifications/cancelled` stops it without saving files. Optional environment: `SIEBWRITE_PROFILE` (path to the user's Handschrift-Profil.json or Handwriting-Profile.json) and `SIEBWRITE_OUT` (output folder, default Downloads).
