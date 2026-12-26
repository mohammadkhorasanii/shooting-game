// Arena layout, collision, rays and the enemies' flow field. No rendering here.
export const HALF = 26;
// Kept off the containers' edge planes: a camera exactly on one can shade that face wrongly.
export const START = { x: 0.1, z: 11.4 };
export const SPAWNS = [[-23, -23], [23, -23], [-23, 23], [23, 23], [0, -23], [0, 23], [-23, 0], [23, 0]];
export const SUPPLIES = [[-11, -7], [11, 7], [0, 5], [17, -14], [-17, 14], [0, -17], [16, 2, 2.6], [-16, -2, 2.6]]; // x, z, height

const box = (kind, x, z, w, d, h, extra = {}) => ({
  kind, x, z, w, d, h, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: 0, y1: h, ...extra,
});

export function makeSolids() {
  const s = [];
  const container = (x, z, turned, color, stack = 1) =>
    s.push(box('container', x, z, turned ? 2.5 : 6, turned ? 6 : 2.5, 2.6 * stack, { color, stack, top: stack === 1 }));
  // Hollow: two sides and a roof, with an end wall at -1 or 1, or none for a passage.
  const hollow = (x, z, turned, color, back = 0) => {
    const T = 0.12, side = 1.25 - T / 2, panel = (px, pz, w, d) => s.push(box('panel', px, pz, w, d, 2.48, { color }));
    for (const k of [-1, 1]) if (turned) panel(x + k * side, z, T, 6); else panel(x, z + k * side, 6, T);
    if (back) { if (turned) panel(x, z + back * (3 - T / 2), 2.26, T); else panel(x + back * (3 - T / 2), z, T, 2.26); }
    s.push(box('roof', x, z, turned ? 2.5 : 6, turned ? 6 : 2.5, T, { color, back, turned, y0: 2.48, y1: 2.6, top: true }));
  };
  // A wooden ramp along z, high at the end that `ramp` points to.
  const ramp = (x, z, dir) => s.push(box('ramp', x, z, 1.7, 5, 2.6, { ramp: dir }));
  container(-6, -5, false, 0, 2); container(6, 5, false, 1, 2);
  container(8, -8, true, 2); container(-8, 8, true, 3);
  container(-16, -2, true, 1); container(16, 2, true, 0);
  hollow(0, -17, false, 3); hollow(0, 17, false, 2);
  container(-17, -15, false, 2, 2); container(17, 15, false, 3, 2);
  hollow(17, -14, true, 1, -1); hollow(-17, 14, true, 0, 1);
  ramp(-16, 3.5, -1); ramp(16, -3.5, 1); ramp(8, -13.5, 1); ramp(-8, 13.5, -1);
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

/** Height of a solid's upper surface at a point: only ramps vary. */
export function topAt(b, x, z) {
  return b.ramp ? b.h * Math.max(0, Math.min(1, (b.ramp > 0 ? z - b.z0 : b.z1 - z) / b.d)) : b.y1;
}
export const contains = (b, p, r = 0) => p.x > b.x0 - r && p.x < b.x1 + r && p.z > b.z0 - r && p.z < b.z1 + r && p.y > b.y0 - r && p.y < topAt(b, p.x, p.z) + r;

/** Distance along a unit ray to a box or ramp, or Infinity. */
export function rayBox(o, d, b) {
  let t0 = 0, t1 = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
    let a = (lo - p) / v, c = (hi - p) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  if (b.ramp) { // cut the box with the sloped plane
    const k = b.ramp * b.h / b.d, f = o.y - (b.ramp > 0 ? o.z - b.z0 : b.z1 - o.z) * b.h / b.d, g = d.y - k * d.z;
    if (Math.abs(g) < 1e-9) { if (f > 0) return Infinity; } else if (g > 0) t1 = Math.min(t1, -f / g); else t0 = Math.max(t0, -f / g);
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

/** Push an upright circle out of every solid it overlaps vertically; edges up to `step` high are walked over. */
export function pushOut(p, r, y0, y1, solids, step = 0.001) {
  for (const b of solids) {
    if (y1 <= b.y0) continue;
    const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
    if (y0 >= topAt(b, cx, cz) - (b.ramp ? 0.4 : step)) continue;
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; continue; }
    const e = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z], m = Math.min(...e);
    if (m === e[0]) p.x = b.x0 - r; else if (m === e[1]) p.x = b.x1 + r;
    else if (m === e[2]) p.z = b.z0 - r; else p.z = b.z1 + r;
  }
}

/** Highest floor under a point that feet at height y can stand on. */
export function floorAt(x, z, y, r, solids, step = 0.05) {
  let floor = 0;
  for (const b of solids) if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) {
    const t = topAt(b, x, z); if (t <= y + (b.ramp ? 0.45 : step)) floor = Math.max(floor, t);
  }
  return floor;
}

/** Ways to walk, on two layers: 0 is the ground and ramps, 1 is the top of containers.
 *  Cells link when their heights are within one step, so ramps join the layers by themselves. */
const LINK = 0.6;
export class FlowField {
  constructor() {
    this.n = HALF * 2; this.size = this.n * this.n;
    this.height = new Float32Array(this.size * 2); // NaN = no floor here
    this.dist = new Int32Array(this.size * 2);
  }
  cell(v) { return Math.max(0, Math.min(this.n - 1, Math.floor(v + HALF))); }
  mid(i) { return i - HALF + 0.5; }
  setSolids(solids, r = 0.6) {
    const low = solids.filter((b) => b.y0 < 2), tops = solids.filter((b) => b.top), ramps = solids.filter((b) => b.ramp);
    const within = (b, x, z) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) {
      const x = this.mid(i), z = this.mid(j), c = j * this.n + i, ramp = ramps.find((b) => within(b, x, z)), top = tops.find((b) => within(b, x, z));
      const blocked = low.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r
        && topAt(b, x, Math.max(b.z0, Math.min(z, b.z1))) > 0.45);
      this.height[c] = ramp ? topAt(ramp, x, z) : blocked ? NaN : 0;
      this.height[c + this.size] = top ? top.y1 : NaN;
    }
  }
  /** The node of cell (i, j) reachable from height h in one step, or -1. */
  link(i, j, h, step = LINK) {
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    const c = j * this.n + i, a = Math.abs(this.height[c] - h), b = Math.abs(this.height[c + this.size] - h);
    if (b <= step && !(a <= b)) return c + this.size;
    return a <= step ? c : -1;
  }
  nearestFree(x, z, y = 0, reached = false) {
    const ci = this.cell(x), cj = this.cell(z);
    let best = -1, bd = Infinity;
    for (let j = Math.max(0, cj - 5); j <= Math.min(this.n - 1, cj + 5); j++)
      for (let i = Math.max(0, ci - 5); i <= Math.min(this.n - 1, ci + 5); i++)
        for (const m of [j * this.n + i, j * this.n + i + this.size]) {
          const h = this.height[m];
          if (h !== h || (reached && this.dist[m] < 0)) continue;
          const d = (this.mid(i) - x) ** 2 + (this.mid(j) - z) ** 2 + 6 * (h - y) ** 2;
          if (d < bd) { bd = d; best = m; }
        }
    return best;
  }
  build(x, z, y = 0) {
    this.dist.fill(-1);
    const start = this.nearestFree(x, z, y);
    if (start < 0) return;
    const q = [start], n = this.n;
    this.dist[start] = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], f = c % this.size, i = f % n, j = (f / n) | 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const m = this.link(i + di, j + dj, this.height[c]);
        if (m >= 0 && this.dist[m] < 0) { this.dist[m] = this.dist[c] + 1; q.push(m); }
      }
    }
  }
  distAt(x, z, y = 0) { const m = this.link(this.cell(x), this.cell(z), y, 1); return m < 0 ? -1 : this.dist[m]; }
  /** Unit direction from (x, z) at height y downhill to the goal, or null when there. */
  direction(x, z, y = 0) {
    const n = this.n, i = this.cell(x), j = this.cell(z);
    const go = (m) => { const f = m % this.size; return toward(x, z, this.mid(f % n), this.mid((f / n) | 0)); };
    const c = this.link(i, j, y, 1);
    if (c < 0 || this.dist[c] < 0) { const m = this.nearestFree(x, z, y, true); return m < 0 ? null : go(m); }
    const h = this.height[c], at = (di, dj) => { const m = this.link(i + di, j + dj, h); return m >= 0 && this.dist[m] >= 0 ? m : -1; };
    let best = c;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const m = at(di, dj);
      if (m < 0 || (di && dj && (at(di, 0) < 0 || at(0, dj) < 0))) continue;
      if (this.dist[m] < this.dist[best]) best = m;
    }
    return best === c ? null : go(best);
  }
}
function toward(x, z, tx, tz) {
  const dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}
