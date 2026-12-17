// Strich-Geometrie: vereinfachen und glätten beim Erfassen, verdichten und abschneiden.

// Ramer-Douglas-Peucker: entfernt Punkte, die weniger als eps von der Linie abweichen.
function simplify(points, eps) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = eps * eps;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      let d2;
      if (len2 === 0) {
        d2 = (px - ax) ** 2 + (py - ay) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      }
      if (d2 > bestD) { bestD = d2; best = i; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// Unterteilt lange Segmente gerade, sodass kein Abstand größer als `step` ist.
// Erfasste Striche sind schon glatt; ein Spline würde Ecken ausbeulen.
function densify(points, step) {
  if (points.length < 2) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let j = 1; j <= k; j++) out.push([ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k]);
  }
  return out;
}

// Gleitender Mittelwert über drei Punkte gegen Zittern; Endpunkte bleiben.
function smooth(points) {
  if (points.length < 3) return points.slice();
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    const a = points[i - 1];
    const c = points[i + 1];
    return [(a[0] + 2 * p[0] + c[0]) / 4, (a[1] + 2 * p[1] + c[1]) / 4];
  });
}

// „Ruhige Hand“: glättet einen Strich über die Zeit statt über die Punktzahl (ein Stift liefert
// 60 bis 240 Punkte je Sekunde), gegen Zittern von 4 bis 12 Hz. Gauß mit sigma in ms. An Anfang
// und Ende wird der Strich am Endpunkt gespiegelt: Beide bleiben, wo sie waren, der Strich wird
// nicht kürzer, und ein gerades Stück bleibt gerade. times: Zeit je Punkt in ms, aufsteigend.
function steady(points, times, sigma) {
  const n = points.length;
  if (!(sigma > 0) || n < 3 || times?.length !== n) return points.slice();
  const reach = 3 * sigma;
  const k = -1 / (2 * sigma * sigma);
  const [t0, tn] = [times[0], times[n - 1]];
  const [x0, y0] = points[0];
  const [xn, yn] = points[n - 1];
  let lo = 0;
  return points.map((p, i) => {
    if (i === 0 || i === n - 1) return p;
    const t = times[i];
    let sw = 0;
    let sx = 0;
    let sy = 0;
    const add = (dt, x, y) => {
      if (dt > reach || dt < -reach) return;
      const w = Math.exp(k * dt * dt);
      sw += w;
      sx += w * x;
      sy += w * y;
    };
    // Nur Punkte bis 3 sigma weit: die Zeiten steigen, das Fenster wandert mit
    while (times[lo] < t - reach) lo++;
    for (let j = lo; j < n && times[j] <= t + reach; j++) add(times[j] - t, points[j][0], points[j][1]);
    // Gespiegelt am Anfang (Zeit 2·t0 − tj) und am Ende (2·tn − tj), der Endpunkt selbst nicht doppelt
    for (let j = 1; j < n && times[j] <= 2 * t0 - t + reach; j++) add(2 * t0 - times[j] - t, 2 * x0 - points[j][0], 2 * y0 - points[j][1]);
    for (let j = n - 2; j >= 0 && times[j] >= 2 * tn - t - reach; j--) add(2 * tn - times[j] - t, 2 * xn - points[j][0], 2 * yn - points[j][1]);
    return [sx / sw, sy / sw];
  });
}

const round4 = (v) => Math.round(v * 10000) / 10000;

// Schneidet einen Strich am Rechteck [x0, y0]–[x1, y1] ab. Was hinausragt, fällt weg; der Strich
// endet genau am Rand und beginnt dort neu, wenn er zurückkommt. Ergebnis: die Teile im Inneren.
function clipToRect(points, x0, y0, x1, y1) {
  const inside = ([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  // Punkt auf dem Rand zwischen a (innen) und b (außen)
  const edge = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    let t = 1;
    if (b[0] < x0) t = Math.min(t, (x0 - a[0]) / dx);
    if (b[0] > x1) t = Math.min(t, (x1 - a[0]) / dx);
    if (b[1] < y0) t = Math.min(t, (y0 - a[1]) / dy);
    if (b[1] > y1) t = Math.min(t, (y1 - a[1]) / dy);
    return [a[0] + t * dx, a[1] + t * dy];
  };
  const parts = [];
  let part = null;
  points.forEach((p, i) => {
    if (inside(p)) {
      if (!part) part = i > 0 ? [edge(p, points[i - 1])] : [];
      part.push(p);
    } else if (part) {
      part.push(edge(points[i - 1], p));
      parts.push(part);
      part = null;
    }
  });
  if (part) parts.push(part);
  return parts;
}

export { simplify, densify, smooth, steady, round4, clipToRect };
