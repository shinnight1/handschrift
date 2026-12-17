// Mitnehmen-Link: Format v2 (binär, Tausendstel) und die alten Links im Format v1, die weiter
// lesbar bleiben müssen (Artifact auf claude.ai, ältere Fassungen der App, iPadOS 15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { CELL_CHARS, BASE_CELLS, FIRST_PASS } from '../src/charset.js';
import { round4 } from '../src/geometry.js';
import { MAX_LINK, handoffLink, readHandoff, packCells, keepFiner, cleanRolls, MAX_ROLL_KEY } from '../src/handoff.js';
import { MAX_LINK_TEXT } from '../src/textlink.js';
import { loses } from '../src/backup.js';
import { createProfile } from '../src/profile.js';
import { fingerprint, serialize, syncProfile } from '../src/sync.js';

// Feste Links, gebaut mit handoff.js vor R54 (Dezember 2026). Nie neu erzeugen: Sie stehen für
// Links, die schon in Chats und Notizen liegen.
const V1 = {
  // App mit CompressionStream: Kästchen 0, 5 und 200 (Zusatz-Durchgang), eigenes Zeichen „*“
  gn1: 'https://siebwrite.de/app/#gn1=RVBLTgJBEL1K-0xcmBpS3TM9n2LnxjsQNxOmlInQkJ5BEoHEeAUP4AU8gjtuwklM44JN1Uvee5V6b483iCXMIWCxLi8o82VlrLWWMlfXjSl9SZkviqkXz0xsirQyz8wHxwlaZjYXg22axuR1k2g7dcxSXBW-rCjzVd2AMELwGE-_p2817XYwD6rDqMGcP76MZTbnzx9zZ1a6iDdPYbbTflQz036pExAGyB7P67hq05nWg7BpNxoheIl9B0IfXiG4nZeudnVy9O8KKSaWsOyDDhCboI6jxgHCE0fYrWOXiCQK7biN7TIxOWGjISFPGFQ7SOEIizZ0EKx3AUfCNn10D4G9xM1T3Es3aRzstYP_wtLE8fgH',
  // iPadOS 15 ohne CompressionStream: dasselbe als JSON ohne Kompression
  gn0: 'https://siebwrite.de/app/#gn0=eyJ2IjoxLCJjIjoiMDoxMjM0LC01NjcgMTExMSwtMjg4OSA2NTYsLTU0NDs1OjUwMCwwIDQ1MDAsLTUwMDB8MjAwMCwtMTAwMCAxMTEsLTE5OTkgMzg5LC01MDE7MjAwOjQwMDAsLTEwMDAgNTY3LC01Nzg5IiwidCI6Ikdyw7zDn2UgYXVzIEJlZXN0ZW4g4oCTIDEwMCDigqwgJiBtZWhyIVxuWndlaXRlIFplaWxlLiIsInMiOnsiZm9ybWF0IjoiYTUiLCJwYXBlciI6ImdyaWQiLCJpbmsiOiIjYzYyODI4Iiwic2l6ZSI6NC4xLCJsaW5lcyI6MTEsImxldHRlcnMiOjAuMiwid29yZHMiOjEuMSwibmF0dXJhbCI6MC4zLCJwZW4iOjAuNSwic2VlZCI6NDIsImhhbmQiOiJvd24ifSwidSI6eyIqIjoiMTAwMCwtMzAwMCAyMDAwLDIwMDB8MTAwMCwtMTAwMCAyMDAwLC0yMDAwIn19',
  // Wie vom Artifact auf claude.ai: ohne eigene Zeichen, wenige Einstellungen
  artifact: 'https://siebwrite.de/app/#gn1=BcFRDkUwEEDRrcj9nn4MbXmzAttokBANwgsJsXfnPJyYCh2GmpaVFxdiXaiqiiub5lfEEMUF7xH-GG3KeUU4sIctbcOOkadl6BGmZcY4uvFK-837fg',
};
const V1_CELLS = {
  0: [[[0.1234, -0.0567], [0.2345, -0.3456], [0.3001, -0.4]]],
  5: [[[0.05, 0], [0.5, -0.5]], [[0.2, -0.1], [0.2111, -0.2999], [0.25, -0.35]]],
  200: [[[0.4, -0.1], [0.4567, -0.6789]]],
};
const V1_CUSTOM = { '*': [[[0.1, -0.3], [0.3, -0.1]], [[0.1, -0.1], [0.3, -0.3]]] };
const V1_TEXT = 'Grüße aus Beesten – 100 € & mehr!\nZweite Zeile.';
const V1_SETTINGS = { format: 'a5', paper: 'grid', ink: '#c62828', size: 4.1, lines: 11, letters: 0.2, words: 1.1, natural: 0.3, pen: 0.5, seed: 42, hand: 'own' };

const hashOf = (link) => link.slice(link.indexOf('#'));

// Krumme Striche wie geschrieben: 4 Nachkommastellen, 20 bis 40 Punkte je Strich.
function writtenCells(count) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const cells = {};
  for (let i = 0; i < count; i++) {
    cells[i] = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
      let x = 0.1 + rnd() * 0.2;
      let y = -0.1 - rnd() * 0.4;
      return Array.from({ length: 20 + Math.floor(rnd() * 20) }, () => {
        x += (rnd() - 0.3) * 0.03;
        y += (rnd() - 0.5) * 0.03;
        return [round4(x), round4(y)];
      });
    });
  }
  return cells;
}

const near = (a, b) => assert.ok(Math.abs(a - b) <= 0.0005 + 1e-9, `${a} statt ${b}`);
function assertNear(back, cells) {
  assert.deepEqual(Object.keys(back).sort(), Object.keys(cells).sort());
  for (const [k, strokes] of Object.entries(cells)) {
    assert.equal(back[k].length, strokes.length);
    strokes.forEach((st, i) => {
      assert.equal(back[k][i].length, st.length);
      st.forEach(([x, y], j) => { near(back[k][i][j][0], x); near(back[k][i][j][1], y); });
    });
  }
}

test('Alte Links (v1) bleiben lesbar: komprimiert, ohne Kompression und vom Artifact', async () => {
  for (const name of ['gn1', 'gn0']) {
    const data = await readHandoff(hashOf(V1[name]));
    assert.deepEqual(data.cells, V1_CELLS, name);
    assert.deepEqual(data.custom, V1_CUSTOM, name);
    assert.equal(data.text, V1_TEXT, name);
    assert.deepEqual(data.settings, V1_SETTINGS, name);
  }
  const artifact = await readHandoff(hashOf(V1.artifact));
  assert.deepEqual(artifact.cells, { 1: V1_CELLS[0] });
  assert.deepEqual(artifact.custom, {});
  assert.equal(artifact.text, 'Hallo');
  assert.deepEqual(artifact.settings, { paper: 'lined', ink: 'schwarz' });
  // Auch ohne DecompressionStream (iPadOS 15 entpackt mit inflate.js)
  const saved = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  try {
    assert.deepEqual((await readHandoff(hashOf(V1.gn1))).cells, V1_CELLS);
  } finally {
    globalThis.DecompressionStream = saved;
  }
});

test('Neue Links (v2): Striche auf Tausendstel, Text, Einstellungen und eigene Zeichen kommen an', async () => {
  const cells = { ...writtenCells(30), [BASE_CELLS + 3]: writtenCells(1)[0], [CELL_CHARS.length - 1]: writtenCells(2)[1] };
  const custom = { '*': writtenCells(1)[0], '§': writtenCells(2)[1] };
  const link = await handoffLink({ cells, custom, text: V1_TEXT, settings: V1_SETTINGS }, 'https://siebwrite.de/app/');
  assert.match(link, /^https:\/\/siebwrite\.de\/app\/#gn2=[A-Za-z0-9_-]+$/);
  const back = await readHandoff(hashOf(link));
  assertNear(back.cells, cells);
  assertNear(back.custom, custom);
  assert.equal(back.text, V1_TEXT);
  assert.deepEqual(back.settings, V1_SETTINGS);
  // Leer: nur Text
  const empty = await readHandoff(hashOf(await handoffLink({ cells: {}, text: 'Nur Text', settings: {} }, 'https://x/')));
  assert.deepEqual([empty.cells, empty.custom, empty.text, empty.settings], [{}, {}, 'Nur Text', {}]);
});

test('v2 ist etwa halb so lang wie v1; ab MAX_LINK schickt die App die Datei', async () => {
  const cells = writtenCells(FIRST_PASS.length);
  const v2 = await handoffLink({ cells, text: 'Hallo', settings: {} }, 'https://siebwrite.de/app/');
  // v1 wie früher gebaut: JSON mit Strichen als Text, deflate
  const v1 = deflateRawSync(Buffer.from(JSON.stringify({ v: 1, c: packCells(cells), t: 'Hallo', s: {} })));
  const v1Length = 'https://siebwrite.de/app/#gn1='.length + Math.ceil((v1.length * 4) / 3);
  assert.ok(v2.length < v1Length * 0.7, `v2 ${v2.length}, v1 ${v1Length}`);
  assert.equal(MAX_LINK, 30000);
});

test('v2 ohne CompressionStream (iPadOS 15): Blöcke ohne Kompression, lesbar wie gepackte', async () => {
  const cells = writtenCells(CELL_CHARS.length); // mehr als 64 KB: mehrere Blöcke
  const text = 'Text '.repeat(3000);
  const saved = [globalThis.CompressionStream, globalThis.DecompressionStream];
  globalThis.CompressionStream = undefined;
  let link;
  try {
    link = await handoffLink({ cells, text, settings: { ink: 'rot' } }, 'https://siebwrite.de/app/');
  } finally {
    globalThis.CompressionStream = saved[0];
  }
  const raw = Buffer.from(link.slice(link.indexOf('=') + 1), 'base64url');
  assert.ok(inflateRawSync(raw).length > 65535, `zlib liest es (${inflateRawSync(raw).length} Bytes)`);
  assertNear((await readHandoff(hashOf(link))).cells, cells);
  globalThis.DecompressionStream = undefined;
  try {
    const back = await readHandoff(hashOf(link));
    assertNear(back.cells, cells);
    assert.equal(back.text, text.slice(0, back.text.length));
    assert.deepEqual(back.settings, { ink: 'rot' });
  } finally {
    globalThis.DecompressionStream = saved[1];
  }
});

test('Langer Text: Der Link nimmt nur, was das andere Gerät liest, und es sagt, dass er gekürzt ist', async () => {
  const cells = writtenCells(4);
  const text = 'Grüße aus Beesten, Zeile für Zeile. '.repeat(2000); // 72 000 Zeichen
  assert.ok(text.length > 3 * MAX_LINK_TEXT);
  const link = await handoffLink({ cells, text, settings: {} }, 'https://siebwrite.de/app/');
  const capped = await handoffLink({ cells, text: text.slice(0, MAX_LINK_TEXT + 1), settings: {} }, 'https://siebwrite.de/app/');
  assert.equal(link, capped);
  assert.ok(link.length < MAX_LINK / 2, `${link.length} Zeichen`);
  const back = await readHandoff(hashOf(link));
  assert.equal(back.text, text.slice(0, MAX_LINK_TEXT));
  assert.equal(back.cut, true, 'das andere Gerät zeigt den Hinweis');
  // Genau so lang wie erlaubt: nichts gekürzt, kein Hinweis
  const exact = await readHandoff(hashOf(await handoffLink({ cells, text: text.slice(0, MAX_LINK_TEXT), settings: {} }, 'https://x/')));
  assert.equal(exact.text.length, MAX_LINK_TEXT);
  assert.equal(exact.cut, undefined);
});

test('Kaputte v2-Links und unbekannte Versionen geben eine verständliche Meldung', async () => {
  const pack = (bytes) => `#gn2=${deflateRawSync(Buffer.from(bytes)).toString('base64url')}`;
  await assert.rejects(readHandoff('#gn2=AAAA'), /beschädigt/);
  await assert.rejects(readHandoff(pack([0xff, 0xff, 0xff])), /beschädigt/, 'Längenangabe größer als die Daten');
  // Meta {} , dann eine erfundene Riesenzahl an Kästchen: abgelehnt, ohne Speicher zu füllen
  await assert.rejects(readHandoff(pack([2, 0x7b, 0x7d, 0xff, 0xff, 0xff, 0xff, 0x0f])), /beschädigt/);
  await assert.rejects(readHandoff(pack([2, 0x7b, 0x7d, 1, 0, 1, 0xff, 0x7f])), /beschädigt/, 'mehr Punkte als Bytes');
  await assert.rejects(readHandoff('#gn7=AAAA'), /anderen Version/);
  assert.equal(await readHandoff('#gn2='), null);
  // Riesen-Koordinaten fallen wie bei v1 weg
  const link = await handoffLink({ cells: { 0: [[[0.1, 0], [100000, 0]]] }, text: '', settings: {} }, 'https://x/');
  assert.deepEqual((await readHandoff(hashOf(link))).cells, { 0: [[[0.1, 0]]] });
});

test('Hin und zurück: dieselbe Handschrift fragt nicht und bleibt so genau wie hier', async () => {
  const mine = { ...createProfile(), cells: writtenCells(12), custom: { '*': writtenCells(1)[0] } };
  const link = await handoffLink({ cells: mine.cells, custom: mine.custom, text: 'a', settings: {} }, 'https://x/');
  const back = await readHandoff(hashOf(link));
  const linked = { ...createProfile(), cells: back.cells, custom: back.custom };
  assert.notEqual(fingerprint(linked), fingerprint(mine), 'gerundet ist jedes Kästchen ein anderes');
  assert.equal(loses(mine, linked), false, 'mit bloßem Auge gleich: nichts ginge verloren');
  const finer = keepFiner(linked, mine);
  assert.equal(fingerprint(finer), fingerprint(mine), 'die genaueren Striche von hier bleiben');
  // Ein wirklich anderes Kästchen bleibt das aus dem Link, und das zählt als Verlust
  const other = { ...mine, cells: { ...mine.cells, 3: [[[0.5, -0.5], [0.6, -0.1]]] } };
  assert.deepEqual(keepFiner(linked, other).cells[3], linked.cells[3]);
  assert.equal(loses(other, linked), true);
});

test('Google nach einem Link: dieselbe, nur gerundete Handschrift fragt beim ersten Abgleich nicht', async () => {
  const precise = { ...createProfile(), cells: writtenCells(20), custom: {} };
  const back = await readHandoff(hashOf(await handoffLink({ cells: precise.cells, text: '', settings: {} }, 'https://x/')));
  const viaLink = { ...createProfile(), cells: back.cells, custom: {} };
  const remote = (profile) => {
    let text = serialize(profile);
    return { read: async () => text, write: async (t) => { text = t; } };
  };
  // Das Gerät mit dem Link meldet sich an, in Drive liegt schon die genaue: die aus Drive, ohne Frage
  const a = await syncProfile({ local: viaLink, remote: remote(precise) });
  assert.equal(a.action, 'download');
  assert.equal(fingerprint(a.profile), fingerprint(precise));
  // Umgekehrt: Drive hat die gerundete, hier liegt die genaue
  const b = await syncProfile({ local: precise, remote: remote(viaLink) });
  assert.notEqual(b.action, 'ask');
  // Eine andere Handschrift fragt weiter
  const other = { ...createProfile(), cells: writtenCells(25), custom: {} };
  other.cells[0] = [[[0.5, -0.5], [0.6, -0.1]]];
  assert.equal((await syncProfile({ local: other, remote: remote(precise) })).action, 'ask');
});

test('Neu gewürfelte Wörter: Ein Wort über MAX_ROLL_KEY Zeichen fällt weg (die App sagt das beim Würfeln)', () => {
  const long = `${'a'.repeat(MAX_ROLL_KEY)}\u00ad0`;
  const ok = `${'a'.repeat(MAX_ROLL_KEY - 2)}\u00ad0`;
  assert.deepEqual(cleanRolls({ [long]: 1, [ok]: 2, 'Tee\u00ad0': 3 }), { [ok]: 2, 'Tee\u00ad0': 3 });
  assert.deepEqual(cleanRolls({ x: 0, y: 1.5, z: -1, __proto__: { w: 1 } }), {});
});
