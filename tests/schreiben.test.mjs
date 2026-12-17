// Schreiben ohne Browser: „Ruhige Hand“ glättet Zittern über die Zeit (R29).
import test from 'node:test';
import assert from 'node:assert/strict';

import { steady, smooth } from '../src/geometry.js';

// Ein Bogen wie ein „c“, 600 ms lang, mit Zittern (hz, Ausschlag amp in Kästchenhöhen), abgetastet
// mit rate Punkten je Sekunde wie ein Stift
function arc(hz, rate, amp = 0.015, ms = 600) {
  const points = [];
  const clean = [];
  const times = [];
  for (let t = 0; t <= ms; t += 1000 / rate) {
    const a = Math.PI * 0.25 + (t / ms) * Math.PI * 1.5;
    const [x, y] = [0.5 + 0.12 * Math.cos(a), -0.12 + 0.12 * Math.sin(a)];
    const w = 2 * Math.PI * hz * (t / 1000);
    points.push([x + amp * Math.sin(w), y + amp * Math.cos(1.1 * w)]);
    clean.push([x, y]);
    times.push(t);
  }
  return { points, clean, times };
}
const rms = (a, b) => Math.sqrt(a.reduce((sum, p, i) => sum + (p[0] - b[i][0]) ** 2 + (p[1] - b[i][1]) ** 2, 0) / a.length);

test('Ruhige Hand: Zittern von 5 bis 12 Hz wird deutlich kleiner, das 1-2-1-Mittel allein hilft kaum', () => {
  for (const [hz, rate] of [[5, 120], [9, 240], [9, 60], [12, 120]]) {
    const { points, clean, times } = arc(hz, rate);
    const before = rms(points, clean);
    assert.ok(rms(smooth(points), clean) > 0.75 * before, `${hz} Hz: smooth() lässt das meiste durch`);
    const after = rms(steady(points, times, 40), clean);
    assert.ok(after < (hz < 8 ? 0.65 : 0.5) * before, `${hz} Hz @ ${rate}: ${(100 * after / before).toFixed(0)} % übrig`);
    // stärker glättet mehr, bis die Glättung den Bogen selbst merklich rundet
    assert.ok(rms(steady(points, times, 25), clean) < rms(steady(points, times, 10), clean));
  }
});

test('Ruhige Hand: Anfang und Ende bleiben, gerade bleibt gerade, die Form bleibt erkennbar', () => {
  const { points, times } = arc(9, 120);
  const out = steady(points, times, 40);
  assert.equal(out.length, points.length);
  assert.deepEqual(out[0], points[0]);
  assert.deepEqual(out.at(-1), points.at(-1));
  // Gerader Strich mit gleichmäßigem Tempo: liegt danach noch auf der Linie, nicht kürzer
  const line = Array.from({ length: 40 }, (_, i) => [0.1 + 0.02 * i, -0.3 + 0.01 * i]);
  const lineTimes = line.map((_, i) => i * 8);
  for (const [x, y] of steady(line, lineTimes, 40)) assert.ok(Math.abs((y + 0.3) - 0.5 * (x - 0.1)) < 1e-9);
  // Ohne Zittern verformt sich der Bogen kaum (unter 0,6 % der Kästchenhöhe)
  const calm = arc(9, 120, 0);
  assert.ok(rms(steady(calm.points, calm.times, 40), calm.clean) < 0.006);
});

test('Ruhige Hand aus: Striche bleiben genau, wie sie sind', () => {
  const { points, times } = arc(9, 120);
  assert.deepEqual(steady(points, times, 0), points);
  assert.notEqual(steady(points, times, 0), points, 'eine Kopie');
  assert.deepEqual(steady(points, null, 30), points, 'ohne Zeiten nichts');
  assert.deepEqual(steady(points.slice(0, 2), times.slice(0, 2), 30), points.slice(0, 2), 'ein Punkt oder zwei bleiben');
});
