import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { WEAPONS, ENEMIES, PLAYER, waveList } from '../src/config.js';
import { SPAWNS, SUPPLIES, START, FlowField, makeSolids, makeBarrels, canSee } from '../src/world.js';

export function seeded(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const quiet = () => { const g = new Game(seeded(1)); g.breakLeft = 1e9; return g; };
const aim = (g, x, y, z) => { const o = g.eye; g.player.yaw = Math.atan2(o.x - x, o.z - z); g.player.pitch = Math.atan2(y - o.y, Math.hypot(x - o.x, z - o.z)); };

test('fire rate is the same at 30, 60 and 144 FPS', () => {
  for (const fps of [30, 60, 144]) {
    const g = quiet(); g.gun.mag = 1e6;
    for (let i = 0; i < fps * 10; i++) g.update(1 / fps, { fire: true });
    assert.ok(Math.abs(g.fired - WEAPONS.rifle.rate * 10) <= 1, `${fps} FPS fired ${g.fired}`);
  }
});

test('a tap between two frames still fires exactly once', () => {
  const g = quiet(); g.update(1 / 30, { firePressed: true, fire: false }); g.update(1, {});
  assert.equal(g.fired, 1);
});

test('body and head shots do the configured damage; walls block', () => {
  const g = quiet(); g.player.x = 20; g.player.z = 21; g.player.yaw = 0;
  const e = g.spawn('heavy', [11, 21]); e.x = 11; e.z = 21; e.state = 'spawn'; e.t = 1e9;
  aim(g, e.x, 1.1, e.z); g.fire(); assert.ok(Math.abs(e.hp - (340 - 26)) < 0.01, `hp ${e.hp}`);
  g.recoil.up = g.recoil.side = g.bloom = 0;
  aim(g, e.x, ENEMIES.heavy.height - ENEMIES.heavy.headR, e.z); g.fire(); assert.ok(Math.abs(e.hp - (340 - 78)) < 0.01, `hp ${e.hp}`);
  g.recoil.up = g.recoil.side = g.bloom = 0;
  g.player.x = -6; g.player.z = -9; e.x = -6; e.z = -1; aim(g, e.x, 1.1, e.z);
  const hp = e.hp; g.fire(); assert.equal(e.hp, hp);
});

test('jump clears a crate but not a container', () => {
  const g = quiet(); let top = 0; g.update(1 / 60, { jump: true });
  for (let i = 0; i < 60; i++) { g.update(1 / 60, {}); top = Math.max(top, g.player.y); }
  assert.ok(top > 1.15 && top + 1.1 < 2.6, `apex ${top}`);
});

test('player cannot leave the arena or enter a solid', () => {
  const g = quiet(), rng = seeded(7);
  for (let i = 0; i < 6000; i++) {
    if (i % 40 === 0) g.player.yaw = rng() * 7;
    g.update(1 / 60, { moveF: 1, sprint: true, jump: i % 50 === 0 });
    const p = g.player;
    assert.ok(Math.abs(p.x) <= 26 && Math.abs(p.z) <= 26 && p.y >= 0);
    for (const b of g.solids) assert.ok(!(p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1 && p.y < b.y1 - 0.01), `inside ${b.kind}`);
  }
});

test('every spawn and supply point is open and connected to the start', () => {
  const f = new FlowField(); f.setSolids([...makeSolids(), ...makeBarrels()]); f.build(START.x, START.z);
  for (const [x, z] of [...SPAWNS, ...SUPPLIES]) assert.ok(f.dist[f.cell(z) * f.n + f.cell(x)] > 0, `${x},${z}`);
});

test('runners from every spawn reach a still player, even on a crate', () => {
  for (const y of [0, 1.1]) for (const at of SPAWNS) {
    const g = quiet(); if (y) Object.assign(g.player, { x: 0, y, z: 0 });
    g.spawn('runner', at); let t = 0;
    while (g.player.hp === PLAYER.hp && t < 25) { g.update(1 / 60, {}); t += 1 / 60; }
    assert.ok(t < 25, `runner from ${at} stuck (player y=${y})`);
  }
});

test('barrels chain, damage enemies and stop blocking', () => {
  const g = quiet(); const b = g.barrels[0], n = g.barrels.length;
  const e = g.spawn('grunt', [b.x + 1.5, b.z]); b.hp = 0; g.explode(b);
  assert.ok(g.barrels.length < n && !g.solids.includes(b)); assert.ok(e.hp <= 0); assert.equal(g.kills, 1);
});

test('reload moves rounds from reserve; the pistol never runs out', () => {
  const g = quiet(); g.gun.mag = 5; g.update(1 / 60, { reload: true });
  for (let i = 0; i < 130; i++) g.update(1 / 60, {});
  assert.equal(g.gun.mag, 30); assert.equal(g.gun.reserve, 125); assert.equal(g.guns.pistol.reserve, Infinity);
});

test('waves grow', () => { for (let n = 1; n < 12; n++) assert.ok(waveList(n + 1).length > waveList(n).length); });

test('a simple bot clears waves, and an idle player dies', () => {
  const reached = [];
  for (let seed = 1; seed <= 6; seed++) {
    const g = new Game(seeded(seed)), rng = seeded(seed + 99); let t = 0;
    while (!g.over && t < 400) {
      const o = g.eye, seen = g.enemies.filter((e) => canSee(o, { x: e.x, y: 1.1, z: e.z }, g.solids)).sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0];
      const input = { moveX: Math.sin(t * 1.3), moveF: 0 };
      if (seen) { aim(g, seen.x + (rng() - .5) * 1.4, 1 + (rng() - .5) * .8, seen.z + (rng() - .5) * 1.4); input.fire = rng() < 0.6; }
      else { const c = g.pickups[0]; if (c) aim(g, c.x, 1.62, c.z), input.moveF = 1; }
      if (g.gun.mag + g.gun.reserve === 0) input.weapon = 'pistol';
      g.update(1 / 30, input); t += 1 / 30;
    }
    reached.push(g.wave);
  }
  console.log('bot waves:', reached.join(' '));
  assert.ok(reached.every((w) => w >= 2));
  const g = new Game(seeded(3)); for (let i = 0; i < 60 * 180 && !g.over; i++) g.update(1 / 60, {});
  assert.ok(g.over);
});
