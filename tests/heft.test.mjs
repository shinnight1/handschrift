// Ein GoodNotes-Heft mit mehreren Seiten (R34, Beta). Ungeprüft an einem echten iPad: Diese Tests
// sichern nur den Aufbau gegen die Ein-Seiten-Vorlage, die an echten Geräten geprüft ist.
// Ohne Browser.
import test from 'node:test';
import assert from 'node:assert/strict';

import { glyphTable } from '../src/profile.js';
import { layoutText } from '../src/layout.js';
import { pagesToGoodNotesBook, pageToGoodNotes, INKS } from '../src/render.js';
import { presetProfile, loadFonts } from '../src/presets.js';
import { DEFAULT_SETTINGS, layoutOptions } from '../src/compose.js';
import { readStoredZip } from '../src/goodnotes/zip.js';
import { decodeRecords, decodeMessage, first, ProtoWriter } from '../src/goodnotes/proto.js';
import {
  writeGoodNotes, writeGoodNotesBook, goodNotesBookPage, orderKey, PAGE_UUID, ATTACHMENT_UUID, BUILTIN_PAPER,
  DOC_UUID, SHEET_UUID, PAPER_UUID, TEMPLATE_KINDS, PAGE_EVENTS, UNITS_PER_POINT,
} from '../src/goodnotes/writer.js';

const fonts = await loadFonts();
const print = glyphTable(presetProfile('print', fonts), { snap: 0 });
const latin1 = (b) => new TextDecoder('latin1').decode(b);
const str = (fields, n) => (first(fields, n) instanceof Uint8Array ? new TextDecoder().decode(first(fields, n)) : undefined);
const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const UUIDS = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g;
const CLOCK = { 6: 15, 2: 16, 104: 18 };

// Ereignisse als [{kind, inner}]
function events(bytes) {
  return decodeRecords(bytes).map((rec) => {
    const top = decodeMessage(rec);
    const f = top.find((x) => x.wire === 2 && x.field !== 1);
    return { key: str(top, 1), kind: f.field, inner: decodeMessage(f.value), rec };
  });
}

function book(text, settings = {}) {
  const s = { ...DEFAULT_SETTINGS, hand: 'print', paper: 'lined', ...settings };
  const layout = layoutText(text, print, layoutOptions(s, null));
  const thumb = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const file = pagesToGoodNotesBook(layout.pages, { paper: s.paper, ink: INKS.blau.rgb, layout, thumbnail: () => thumb });
  return { layout, entries: readStoredZip(file), file };
}

const THREE = 'Erste Seite\n---\nZweite Seite\n---\nDritte Seite';

test('Heft: drei Seiten, je Seite Ereignisse, Indizes, Strich-Stream und Hintergrund mit eigenen UUIDs', () => {
  const { layout, entries } = book(THREE);
  assert.equal(layout.pages.length, 3);
  const all = events(entries.get('index.events.pb'));
  // Vorlage wie in der Ein-Seiten-Datei, dann je weitere Seite acht Ereignisse
  assert.deepEqual(all.map((e) => e.kind), [...TEMPLATE_KINDS, ...[1, 2].flatMap(() => PAGE_EVENTS.map((i) => TEMPLATE_KINDS[i]))]);

  const pages = all.filter((e) => e.kind === 54);
  const layers = all.filter((e) => e.kind === 102);
  const attachments = all.filter((e) => e.kind === 6);
  const papers = all.filter((e) => e.kind === 2);
  assert.equal(pages.length, 3);
  // Seite 1 wie in der Vorlage, die anderen neu; Ebene = Seite mit 1 statt 0 am Ende
  assert.equal(pages[0].key, SHEET_UUID);
  assert.equal(layers[0].key, PAGE_UUID);
  pages.forEach((p, i) => {
    assert.match(p.key, UUID);
    assert.ok(p.key.endsWith('0'));
    assert.equal(layers[i].key, `${p.key.slice(0, -1)}1`);
    // Die Seite verweist auf ihr Papier, das Papier auf ihren Anhang, alle aufs selbe Heft
    const paperId = str(decodeMessage(first(p.inner, 3)), 1);
    const paper = papers.find((x) => str(x.inner, 2) === paperId);
    assert.ok(paper, `Seite ${i + 1}: Papier`);
    assert.equal(str(paper.inner, 4), attachments[i].key, `Seite ${i + 1}: Anhang`);
    assert.equal(first(paper.inner, 9), undefined, 'ohne Goodnotes-Punktpapier');
    for (const e of [p, paper, layers[i]]) assert.equal(str(e.inner, 1) === DOC_UUID || str(e.inner, 16) === DOC_UUID, true);
    // Anhang mit der Größe seines PDFs
    const pdf = entries.get(`attachments/${attachments[i].key}`);
    assert.equal(latin1(pdf.subarray(0, 5)), '%PDF-');
    assert.equal(first(attachments[i].inner, 5), BigInt(pdf.length));
    // Strich-Stream der Ebene: zwei Datensätze je Strich
    assert.equal(decodeRecords(entries.get(`notes/${layers[i].key}`)).length, layout.pages[i].strokes.length * 2);
    assert.ok(entries.has(`search/${layers[i].key}`));
    assert.ok(entries.has(`search/${attachments[i].key}`));
  });
  assert.equal(new Set([...pages, ...layers, ...attachments, ...papers].map((e) => e.key)).size, 12, 'keine UUID doppelt');
  assert.ok(!new Set(papers.map((p) => str(p.inner, 2))).has(undefined));
  assert.equal(papers[0].key, PAPER_UUID, 'Seite 1: Papier der Vorlage');

  // Suchindex und Notizen der Ebene zeigen auf die richtige Ebene (Felder 4 und 2)
  for (const [i, layer] of layers.entries()) {
    const index = all.filter((e) => e.kind === 105 && str(e.inner, 4) === layer.key);
    const search = all.filter((e) => e.kind === 104 && str(e.inner, 2) === layer.key);
    const strokes = all.filter((e) => e.kind === 106 && e.key === layer.key);
    assert.deepEqual([index.length, search.length, strokes.length], [1, 1, 1], `Seite ${i + 1}`);
    const attIndex = all.filter((e) => e.kind === 105 && str(e.inner, 3) === attachments[i].key);
    assert.equal(attIndex.length, 1);
  }
  // Zuletzt angesehen: Seite 1, wie in der Vorlage
  assert.equal(str(all.find((e) => e.kind === 10).inner, 2), SHEET_UUID);

  // Indizes: je Seite ein Eintrag, in der Reihenfolge der Seiten
  const index = (name) => decodeRecords(entries.get(name)).map((r) => [str(decodeMessage(r), 1), str(decodeMessage(r), 2)]);
  assert.deepEqual(index('index.notes.pb'), layers.map((l) => [l.key, `notes/${l.key}`]));
  assert.deepEqual(index('index.attachments.pb'), attachments.map((a) => [a.key, `attachments/${a.key}`]));
  assert.deepEqual(index('index.search.pb'), layers.flatMap((l, i) => [[l.key, `search/${l.key}`], [attachments[i].key, `search/${attachments[i].key}`]]));
  // Nirgends die alte Anhang-UUID oder das Punktpapier der Vorlage
  for (const [name, bytes] of entries) {
    if (name.startsWith('attachments/') || name === 'thumbnail.jpg') continue;
    assert.ok(!latin1(bytes).includes(ATTACHMENT_UUID), name);
    assert.ok(!latin1(bytes).includes(BUILTIN_PAPER), name);
  }
  assert.deepEqual([...entries.get('thumbnail.jpg')], [0xff, 0xd8, 0xff, 0xd9]);
});

test('Heft: jede UUID gehört zu genau einer Seite, Ereignis-IDs und Uhr sind eindeutig und steigen', () => {
  const { entries } = book(THREE);
  const all = events(entries.get('index.events.pb'));
  const extra = all.slice(TEMPLATE_KINDS.length);
  // Ereignis-ID (Feld 11) überall verschieden
  const ids = all.map((e) => str(e.inner, 11));
  assert.equal(new Set(ids).size, ids.length);
  // Uhr und Zeit: neu nach dem Ende der Vorlage, streng steigend
  const clock = (e) => first(e.inner, CLOCK[e.kind] ?? 14);
  const base = all.slice(0, TEMPLATE_KINDS.length);
  const maxClock = base.reduce((m, e) => (clock(e) > m ? clock(e) : m), 0n);
  const maxTime = Math.max(...base.map((e) => first(e.inner, 10)));
  extra.forEach((e, i) => {
    assert.equal(clock(e), maxClock + 1n + BigInt(i), `Uhr ${e.kind}`);
    assert.equal(first(e.inner, 10), maxTime + 1 + i, `Zeit ${e.kind}`);
    // Gerät (das Feld vor der Uhr) wie in der Vorlage
    assert.equal(first(e.inner, (CLOCK[e.kind] ?? 14) - 1), 1184897455800006800n);
  });
  // UUIDs der weiteren Seiten: außer dem Heft keine aus der Vorlage, keine zwischen zwei Seiten geteilt
  const template = new Set(base.flatMap((e) => latin1(e.rec).match(UUIDS)));
  const perPage = [extra.slice(0, 8), extra.slice(8)].map((list) => new Set(list.flatMap((e) => latin1(e.rec).match(UUIDS))));
  for (const set of perPage) {
    for (const id of set) if (id !== DOC_UUID) assert.ok(!template.has(id), `${id} aus der Vorlage`);
  }
  for (const id of perPage[0]) if (id !== DOC_UUID) assert.ok(!perPage[1].has(id), `${id} auf zwei Seiten`);
  // Striche der Ebene (106): so viele Einträge wie in der Vorlage, mit neuen UUIDs
  const strokes = all.filter((e) => e.kind === 106);
  assert.equal(new Set(strokes.map((e) => e.inner.filter((f) => f.field === 2).length)).size, 1);
});

test('Heft: Reihenfolge der Seiten steigt, als Text gleich lang', () => {
  assert.equal(orderKey(0), '4ES6R');
  assert.deepEqual([1, 2, 8, 9, 34, 35].map(orderKey), ['4ES6S', '4ES6T', '4ES6Z', '4ES6a', '4ES6z', '4ES70']);
  const keys = Array.from({ length: 300 }, (_, i) => orderKey(i));
  assert.deepEqual([...keys].sort(), keys, 'als Text sortiert wie die Seiten');
  assert.ok(keys.every((k) => k.length === 5));
  assert.throws(() => orderKey(62 * 62), /zu viele Seiten/);

  const { entries } = book(THREE);
  const pages = events(entries.get('index.events.pb')).filter((e) => e.kind === 54);
  assert.deepEqual(pages.map((p) => str(decodeMessage(first(p.inner, 4)), 1)), ['4ES6R', '4ES6S', '4ES6T']);
});

test('Heft: Seite 1 ist die Ein-Seiten-Datei, ein Heft mit einer Seite ist genau sie', () => {
  const { layout, entries } = book(THREE);
  const single = readStoredZip(pageToGoodNotes(layout.pages[0], { paper: 'lined', ink: INKS.blau.rgb, layout, thumbnail: () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }));
  // Bis auf die Anhang-UUID und Zeitstempel der Striche dieselben Ereignisse für Seite 1
  const own = (e) => [...e].find(([n]) => n.startsWith('attachments/'))[0].slice(12);
  const norm = (bytes, id) => latin1(bytes).replaceAll(id, 'ANHANG');
  const head = decodeRecords(entries.get('index.events.pb')).slice(0, TEMPLATE_KINDS.length);
  assert.deepEqual(head.map((r) => norm(r, own(entries))), decodeRecords(single.get('index.events.pb')).map((r) => norm(r, own(single))));
  assert.deepEqual([...entries.keys()].filter((n) => !/^(search|notes|attachments)\//.test(n)), [...single.keys()].filter((n) => !/^(search|notes|attachments)\//.test(n)));

  const page = { strokes: [{ points: [[10, 10], [20, 20]], width: 1 }], format: 'a4', background: new Uint8Array([37, 80, 68, 70]), color: [0, 0, 0, 1] };
  const one = readStoredZip(writeGoodNotesBook([goodNotesBookPage(page, 0)]));
  const ref = readStoredZip(writeGoodNotes(page));
  assert.deepEqual([...one.keys()].map((n) => n.replace(UUIDS, 'U')), [...ref.keys()].map((n) => n.replace(UUIDS, 'U')));
  assert.equal(events(one.get('index.events.pb')).length, TEMPLATE_KINDS.length);
  assert.throws(() => writeGoodNotesBook([]), /eine Seite/);
});

test('Heft: Seiten verschiedener Größe (Arbeitsblatt), Zähler der Striche je Seite eigen, neu schreibbar', () => {
  const a4 = { width: 595.28, height: 841.89 };
  const a5 = { width: 419.53, height: 595.28 };
  const stroke = { points: [[10, 10], [20, 20]], width: 1 };
  const file = writeGoodNotesBook([
    goodNotesBookPage({ strokes: [stroke, stroke], format: a4, background: new Uint8Array(100), color: [0, 0, 0, 1] }, 0),
    goodNotesBookPage({ strokes: [stroke], format: a5, background: new Uint8Array(200), color: [0, 0, 0, 1] }, 1),
  ]);
  const entries = readStoredZip(file);
  const all = events(entries.get('index.events.pb'));
  const sizes = all.filter((e) => e.kind === 2).map((e) => decodeMessage(first(e.inner, 8)).map((f) => f.value));
  const f32 = (v) => Math.fround(v * UNITS_PER_POINT);
  assert.deepEqual(sizes, [[f32(a4.width), f32(a4.height)], [f32(a5.width), f32(a5.height)]]);
  assert.deepEqual(all.filter((e) => e.kind === 6).map((e) => first(e.inner, 5)), [100n, 200n]);
  // Zähler je Strich (Kopf, Feld 9): Seite 2 beginnt in ihrem eigenen Bereich
  const counters = (layer) => decodeRecords(entries.get(`notes/${layer}`)).filter((_, i) => i % 2 === 0).map((r) => first(decodeMessage(r), 9));
  const layers = all.filter((e) => e.kind === 102).map((e) => e.key);
  assert.deepEqual(counters(layers[0]), [3653601n, 3653602n]);
  assert.deepEqual(counters(layers[1]), [3753601n]);
  // Jedes neue Ereignis lässt sich wie die Vorlage byte-genau neu schreiben
  for (const e of all) assert.deepEqual(new ProtoWriter().fields(decodeMessage(e.rec)).result(), e.rec);
});
