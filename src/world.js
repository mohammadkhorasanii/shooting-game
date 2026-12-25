// Arena layout, collision, rays and the enemies' flow field. No rendering here.
export const HALF = 26;
// Kept off the containers' edge planes: a camera exactly on one can shade that face wrongly.
export const START = { x: 0.1, z: 11.4 };
export const SPAWNS = [[-23, -23], [23, -23], [-23, 23], [23, 23], [0, -23], [0, 23], [-23, 0], [23, 0]];
export const SUPPLIES = [[-11, -7], [11, 7], [0, 5], [20, -20], [-20, 20]];

const box = (kind, x, z, w, d, h, extra = {}) => ({
  kind, x, z, w, d, h, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: 0, y1: h, ...extra,
});

export function makeSolids() {
  const s = [];
  const container = (x, z, turned, color, stack = 1) =>
    s.push(box('container', x, z, turned ? 2.5 : 6, turned ? 6 : 2.5, 2.6 * stack, { color, stack }));
  container(-6, -5, false, 0, 2); container(6, 5, false, 1, 2);
  container(8, -8, true, 2); container(-8, 8, true, 3);
  container(-16, -2, true, 1); container(16, 2, true, 0);
  container(0, -17, false, 3); container(0, 17, false, 2);
  container(-17, -15, false, 2, 2); container(17, 15, false, 3, 2);
  container(17, -14, true, 1); container(-17, 14, true, 0);
  for (const [x, z] of [[0, 0], [-11, 3], [11, -3], [2, -11], [-3, 12.5], [11, -20], [-11, 20], [-21, 6], [21, -6]])
    s.push(box('crate', x, z, 1.8, 1.8, 1.1));
  for (const [x, z, t] of [[-10, -12, 0], [10, 12, 0], [-2, -5, 1], [2, 5, 1], [-22, -8, 0], [22, 8, 0]])
    s.push(box('barrier', x, z, t ? 0.6 : 3.6, t ? 3.6 : 0.6, 1));
  for (const [x, z] of [[-13, -9.5], [13, 9.5], [13, -10], [-13, 10]]) s.push(box('lamp', x, z, 0.4, 0.4, 6));
  const L = HALF * 2 + 2;
  s.push(box('wall', 0, -HALF - 0.5, L, 1, 4), box('wall', 0, HALF + 0.5, L, 1, 4),
    box('wall', -HALF - 0.5, 0, 1, L, 4), box('wall', HALF + 0.5, 0, 1, L, 4));
  return s;
}

export const makeBarrels = () => [[-2.4, 1.6], [4, -4], [-12, -3], [12, 1], [5, -19], [-5, 19], [13, -15], [-13, 15]]
  .map(([x, z]) => box('barrel', x, z, 0.75, 0.75, 1.1, { hp: 0 }));

/** Distance along a unit ray to a box, or Infinity. */
export function rayBox(o, d, b) {
  let t0 = 0, t1 = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
    let a = (lo - p) / v, c = (hi - p) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

export function raySphere(o, d, x, y, z, r) {
  const ox = o.x - x, oy = o.y - y, oz = o.z - z;
  const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - c;
  if (h < 0) return Infinity;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : Infinity;
}

/** Upright cylinder side (caps are ignored: heads cover the top). */
export function rayCylinder(o, d, x, z, r, y0, y1) {
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) return Infinity;
  const ox = o.x - x, oz = o.z - z;
  const b = ox * d.x + oz * d.z, h = b * b - a * (ox * ox + oz * oz - r * r);
  if (h < 0) return Infinity;
  const t = (-b - Math.sqrt(h)) / a, y = o.y + d.y * t;
  return t >= 0 && y >= y0 && y <= y1 ? t : Infinity;
}

/** Nearest solid or the ground: { t, solid }. */
export function rayWorld(o, d, solids, max = 120) {
  let t = max, solid = null;
  if (d.y < 0 && -o.y / d.y < t) { t = -o.y / d.y; solid = 'ground'; }
  for (const b of solids) { const h = rayBox(o, d, b); if (h < t) { t = h; solid = b; } }
  return { t, solid };
}

export function canSee(a, b, solids) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d = { x: dx / len, y: dy / len, z: dz / len };
  return !solids.some((s) => rayBox(a, d, s) < len);
}

/** Push an upright circle out of every solid it overlaps vertically. */
export function pushOut(p, r, y0, y1, solids) {
  for (const b of solids) {
    if (y0 >= b.y1 - 0.001 || y1 <= b.y0) continue;
    const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; continue; }
    const e = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z], m = Math.min(...e);
    if (m === e[0]) p.x = b.x0 - r; else if (m === e[1]) p.x = b.x1 + r;
    else if (m === e[2]) p.z = b.z0 - r; else p.z = b.z1 + r;
  }
}

/** Breadth-first distance to a goal over a 1 m grid. Every enemy shares it. */
export class FlowField {
  constructor() {
    this.n = HALF * 2;
    this.blocked = new Uint8Array(this.n * this.n);
    this.dist = new Int32Array(this.n * this.n);
  }
  cell(v) { return Math.max(0, Math.min(this.n - 1, Math.floor(v + HALF))); }
  setSolids(solids, r = 0.7) {
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const x = i - HALF + 0.5, z = j - HALF + 0.5;
      this.blocked[j * this.n + i] = solids.some((b) =>
        x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) ? 1 : 0;
    }
  }
  nearestFree(x, z) {
    const ci = this.cell(x), cj = this.cell(z);
    let best = -1, bd = Infinity;
    for (let j = Math.max(0, cj - 5); j <= Math.min(this.n - 1, cj + 5); j++)
      for (let i = Math.max(0, ci - 5); i <= Math.min(this.n - 1, ci + 5); i++) {
        if (this.blocked[j * this.n + i]) continue;
        const d = (i - HALF + 0.5 - x) ** 2 + (j - HALF + 0.5 - z) ** 2;
        if (d < bd) { bd = d; best = j * this.n + i; }
      }
    return best;
  }
  build(x, z) {
    this.dist.fill(-1);
    const start = this.nearestFree(x, z);
    if (start < 0) return;
    const q = [start], n = this.n;
    this.dist[start] = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], i = c % n, j = (c / n) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= n || b >= n) continue;
        const m = b * n + a;
        if (this.dist[m] >= 0 || this.blocked[m]) continue;
        this.dist[m] = this.dist[c] + 1; q.push(m);
      }
    }
  }
  /** Unit direction from (x, z) downhill to the goal, or null when there. */
  direction(x, z) {
    const n = this.n;
    let i = this.cell(x), j = this.cell(z), c = j * n + i;
    if (this.dist[c] < 0) {
      c = this.nearestFree(x, z);
      if (c < 0) return null;
      return toward(x, z, c % n - HALF + 0.5, ((c / n) | 0) - HALF + 0.5);
    }
    let best = c;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const m = b * n + a;
      if (this.dist[m] < 0 || (di && dj && (this.dist[j * n + a] < 0 || this.dist[b * n + i] < 0))) continue;
      if (this.dist[m] < this.dist[best]) best = m;
    }
    if (best === c) return null;
    return toward(x, z, best % n - HALF + 0.5, ((best / n) | 0) - HALF + 0.5);
  }
}
function toward(x, z, tx, tz) {
  const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}
