import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { WEAPONS, ENEMIES, PLAYER, GRENADE, DIFFICULTY, WEAPON_ORDER, BOSSES, bossFor, waveList } from '../src/config.js';
import { SPAWNS, SUPPLIES, START, FlowField, makeSolids, makeBarrels, canSee, contains, rayWorld } from '../src/world.js';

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
    for (const b of g.solids) assert.ok(!contains(b, { x: p.x, y: p.y + 0.02, z: p.z }) && !contains(b, { x: p.x, y: p.y + PLAYER.height - 0.02, z: p.z }), `inside ${b.kind} at ${p.x},${p.y},${p.z}`);
  }
});

test('every spawn and supply point is open and connected to the start', () => {
  const f = new FlowField(); f.setSolids([...makeSolids(), ...makeBarrels()]); f.build(START.x, START.z);
  for (const [x, z, y] of [...SPAWNS, ...SUPPLIES]) assert.ok(f.distAt(x, z, y) > 0, `${x},${z},${y}`);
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

test('reload moves rounds from reserve; the knife never runs out', () => {
  const g = quiet(); g.gun.mag = 5; g.update(1 / 60, { reload: true });
  for (let i = 0; i < 130; i++) g.update(1 / 60, {});
  assert.equal(g.gun.mag, 30); assert.equal(g.gun.reserve, 125); g.weapon = 'knife'; for (let i = 0; i < 300; i++) g.update(1 / 60, { fire: true }); assert.equal(g.gun.mag, Infinity); assert.equal(g.reloadLeft, 0); assert.ok(!WEAPON_ORDER.includes('pistol'));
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
      if (g.gun.mag + g.gun.reserve === 0) input.weapon = 'knife';
      g.update(1 / 30, input); t += 1 / 30;
    }
    reached.push(g.wave);
  }
  console.log('bot waves:', reached.join(' '));
  assert.ok(reached.every((w) => w >= 2));
  const g = new Game(seeded(3)); for (let i = 0; i < 60 * 180 && !g.over; i++) g.update(1 / 60, {});
  assert.ok(g.over);
});

test('a grenade flies, stays in the arena, explodes on its fuse and hits only what it can see', () => {
  const g = quiet(); g.player.x = 20; g.player.z = 21; g.player.yaw = Math.PI / 2;
  g.update(1 / 60, { grenade: true }); assert.equal(g.grenades, GRENADE.start - 1); const n = g.thrown[0]; let t = 0;
  while (g.thrown.length && t < 5) { g.update(1 / 60, {}); t += 1 / 60; assert.ok(n.y >= 0 && Math.abs(n.x) < 26 && Math.abs(n.z) < 26); }
  assert.ok(Math.abs(t - GRENADE.fuse) < 0.05, `fuse ${t}`); assert.ok(n.x < 14, `landed at ${n.x}`);
  const h = quiet(), open = h.spawn('grunt', [-6, -9]), hidden = h.spawn('grunt', [-6, -2]);
  Object.assign(open, { x: -6, z: -9 }); Object.assign(hidden, { x: -6, z: -2.9 });
  h.blast({ x: -6, y: 0.1, z: -6.8 }, GRENADE); assert.ok(open.hp <= 0); assert.equal(hidden.hp, ENEMIES.grunt.hp);
  h.grenades = 0; h.update(1 / 60, { grenade: true }); assert.equal(h.thrown.length, 0);
});

test('grenades bounce off walls from every angle without getting stuck inside', () => {
  const rng = seeded(5), g = quiet();
  for (let i = 0; i < 60; i++) {
    g.grenades = 1; g.throwIn = 0; g.player.hp = 1e9; g.player.yaw = rng() * 7; g.player.pitch = rng() - 0.6; g.update(1 / 60, { grenade: true });
    while (g.thrown.length) { for (const n of g.thrown) assert.ok(!g.solids.some((b) => contains(b, n))); g.update(1 / 60, {}); }
  }
});

test('the sniper rifle is exact when scoped and wild from the hip', () => {
  const g = quiet(); g.weapon = 'sniper'; g.player.ads = 1; assert.equal(g.spread(), 0); g.player.ads = 0; assert.ok(g.spread() > 0.04);
  assert.ok(WEAPONS.sniper.damage * WEAPONS.sniper.head >= ENEMIES.heavy.hp);
});

test('an enemy sniper hits a still player and misses one who moves after the lock', () => {
  for (const dodge of [false, true]) {
    const g = quiet(); Object.assign(g.player, { x: 20, z: 21 }); const e = g.spawn('sniper', [-4, 21]); let t = 0, shot = false;
    while (!shot && t < 12) { g.update(1 / 60, { moveF: dodge && e.state === 'windup' && e.t < ENEMIES.sniper.lock ? 1 : 0 }); shot = g.drain().some((x) => x.type === 'snipe'); t += 1 / 60; }
    assert.ok(shot, 'never fired'); assert.equal(g.player.hp, dodge ? 100 : 100 - ENEMIES.sniper.damage);
  }
});

const RAMPS = makeSolids().filter((b) => b.ramp), ROOFS = [[-16, -2], [16, 2], [8, -8], [-8, 8]];

test('the player walks up every ramp onto the roof, and back down without leaving the plank', () => {
  assert.equal(RAMPS.length, 4);
  for (const r of RAMPS) {
    const g = quiet(), p = g.player; Object.assign(p, { x: r.x, z: r.ramp > 0 ? r.z0 - 0.8 : r.z1 + 0.8, yaw: r.ramp > 0 ? Math.PI : 0 });
    for (let i = 0; i < 100; i++) g.update(1 / 60, { moveF: 1 });
    assert.ok(Math.abs(p.y - 2.6) < 0.01, `ramp ${r.x},${r.z}: y ${p.y}`);
    p.yaw += Math.PI; let air = 0; for (let i = 0; i < 110; i++) { g.update(1 / 60, { moveF: 1 }); if (!p.grounded) air++; }
    assert.ok(p.y < 0.01 && air === 0, `down: y ${p.y}, airborne ${air}`);
  }
});

test('runners climb to a player on any roof and find one inside any open container', () => {
  const inside = [[0, -17], [0, 17], [17, -14], [-17, 14]];
  for (const [list, y] of [[ROOFS, 2.6], [inside, 0]]) for (const [x, z] of list) for (const at of [SPAWNS[0], SPAWNS[3], SPAWNS[5]]) {
    const g = quiet(); Object.assign(g.player, { x, y, z }); g.spawn('runner', at); let t = 0;
    while (g.player.hp === PLAYER.hp && t < 25) { g.update(1 / 60, {}); t += 1 / 60; }
    assert.ok(t < 25, `from ${at} to ${x},${y},${z}`); assert.ok(Math.abs(g.enemies[0].y - y) < 1.6);
  }
});

test('heavies fit through ramps and open containers too', () => {
  for (const [x, y, z] of [[16, 2.6, 2], [17, 0, -14]]) {
    const g = quiet(); Object.assign(g.player, { x, y, z }); g.player.hp = 1e9; const e = g.spawn('heavy', [23, 23]); let best = 1e9;
    for (let i = 0; i < 60 * 40; i++) { const seen = e.seen; e.seen = 0; g.update(1 / 60, {}); e.state = e.state === 'spawn' ? 'spawn' : 'move'; const d = g.field.direction(e.x, e.z, e.y); if (d) { e.x += d.x * 0.02; e.z += d.z * 0.02; } best = Math.min(best, Math.hypot(e.x - x, e.y - y, e.z - z)); }
    assert.ok(best < 1.6, `closest ${best}`);
  }
});

test('open containers have a ceiling, stop bullets from above and let them pass end to end', () => {
  const g = quiet(); Object.assign(g.player, { x: 0, z: -17 }); let top = 0;
  g.update(1 / 60, { jump: true }); for (let i = 0; i < 60; i++) { g.update(1 / 60, {}); top = Math.max(top, g.player.y); }
  assert.ok(top + PLAYER.height <= 2.481 && Math.abs(g.player.z + 17) < 0.01, `top ${top}`);
  assert.ok(Math.abs(rayWorld({ x: 0, y: 10, z: -17 }, { x: 0, y: -1, z: 0 }, g.solids).t - 7.4) < 1e-6);
  assert.ok(rayWorld({ x: -5, y: 1.2, z: -17 }, { x: 1, y: 0, z: 0 }, g.solids).t > 12);
});

test('the knife hits only close, in front and not through walls; a back stab kills', () => {
  const at = (x, z, yaw, type = 'grunt') => { const g = quiet(); g.weapon = 'knife'; Object.assign(g.player, { x: 20, z: 21, yaw: Math.PI / 2 }); const e = g.spawn(type, [0, 0]); Object.assign(e, { x, z, yaw, state: 'spawn', t: 1e9 }); g.fire(); return ENEMIES[type].hp - e.hp; };
  const facing = Math.PI / 2; // looks toward +x, where the player stands
  assert.equal(at(18.2, 21, facing), WEAPONS.knife.damage); assert.ok(at(18.2, 21, -facing, 'heavy') >= ENEMIES.heavy.hp);
  assert.equal(at(16.5, 21, facing), 0); assert.equal(at(21.8, 21, facing), 0);
  const g = quiet(); g.weapon = 'knife'; Object.assign(g.player, { x: 0, z: -15.2, yaw: 0 }); const e = g.spawn('grunt', [0, 0]); Object.assign(e, { x: 0, z: -16.7 }); g.fire(); assert.equal(e.hp, ENEMIES.grunt.hp);
});

test('a rocket kills a group, never tunnels through a thin wall, and reloads one at a time', () => {
  const g = quiet(); g.weapon = 'rpg'; Object.assign(g.player, { x: 20, z: 21, yaw: Math.PI / 2 });
  for (const [x, z] of [[8, 21], [7, 22.5], [6.5, 20.5]]) Object.assign(g.spawn('grunt', [0, 0]), { x, z, state: 'spawn', t: 1e9 });
  aim(g, 8, 1.2, 21); g.update(1 / 60, { firePressed: true }); assert.equal(g.gun.mag, 0); for (let i = 0; i < 60; i++) g.update(1 / 60, {}); assert.equal(g.kills, 3); assert.equal(g.player.hp, 100);
  for (let i = 0; i < 150; i++) g.update(1 / 60, {}); assert.equal(g.gun.mag, 1); assert.equal(g.gun.reserve, WEAPONS.rpg.reserve - 1);
  for (const fps of [20, 60]) { const w = quiet(); w.weapon = 'rpg'; Object.assign(w.player, { x: 0, z: -9, yaw: 0 }); w.update(1 / fps, { firePressed: true }); let at; for (let i = 0; i < fps * 2 && !at; i++) { at = w.drain().find((x) => x.type === 'explode'); w.update(1 / fps, {}); } assert.ok(at && at.z > -15.75, `exploded at ${at?.z}`); }
});

test('difficulty scales enemies, waves, score and damage taken in order', () => {
  const ids = Object.keys(DIFFICULTY), taken = [], hp = [], count = [], score = [];
  for (const id of ids) {
    const g = quiet(); g.reset(id); g.breakLeft = 1e9; assert.equal(g.difficulty, id); count.push(waveList(6, g.diff.count).length);
    const e = g.spawn('heavy', [0, 0]); hp.push(e.hp); g.hurtEnemy(e, 1e9, false, e); score.push(g.score);
    Object.assign(g.player, { x: 20, z: 21 }); Object.assign(g.spawn('sniper', [0, 0]), { x: -4, z: 21, t: 0 }); for (let i = 0; i < 900 && g.player.hp === 100; i++) g.update(1 / 60, {}); taken.push(100 - g.player.hp);
  }
  for (const list of [taken, hp, count, score]) for (let i = 1; i < list.length; i++) assert.ok(list[i] > list[i - 1], `${list}`);
  const g = new Game(seeded(1)); g.reset('hard'); g.reset(); assert.equal(g.difficulty, 'hard');
});

test('a boss follows the last enemy, blocks the end of the wave, and they take turns', () => {
  const g = new Game(seeded(4)), seen = [];
  for (let n = 1; n <= 4; n++) {
    let cleared = false, helpers = 0;
    for (let i = 0; i < 60 * 90 && !cleared; i++) {
      g.player.hp = 100; g.update(1 / 60, {});
      const events = g.drain(); cleared = events.some((e) => e.type === 'cleared'); helpers += events.filter((e) => e.type === 'rage').length;
      if (events.some((e) => e.type === 'boss')) { assert.equal(g.queue.length, 0); assert.equal(g.enemies.length, 1); seen.push(g.boss.type); }
      if (g.boss && i % 60 === 0) g.hurtEnemy(g.boss, g.boss.max * 0.3, false, g.boss); else for (const e of [...g.enemies]) if (e !== g.boss && e.state === 'move') g.hurtEnemy(e, 1e9, false, e);
    }
    assert.ok(cleared, `wave ${n} never ended`); assert.equal(g.boss, null); assert.equal(helpers, 1);
  }
  assert.deepEqual(seen, [...BOSSES, BOSSES[0]]);
});

test('every boss can reach and hurt a still player from every spawn', () => {
  for (const type of BOSSES) for (const at of SPAWNS) {
    const g = quiet(); g.spawn(type, at); let t = 0; while (g.player.hp === 100 && t < 40) { g.update(1 / 60, {}); t += 1 / 60; }
    assert.ok(t < 40, `${type} from ${at}`);
  }
});

test('the brute charges, a sidestep makes it hit the wall, and a stunned boss takes more damage', () => {
  const g = quiet(); Object.assign(g.player, { x: 24, z: 21 }); const e = g.spawn('bossBrute', [0, 0]); Object.assign(e, { x: 12, z: 21, state: 'move', dash: 0 }); let stunned = false, aimed = false;
  for (let i = 0; i < 240 && !stunned; i++) { if (e.state === 'aim') aimed = true; g.update(1 / 60, { moveF: aimed && (e.state === 'charge' || (e.state === 'aim' && e.t < 0.25)) ? 1 : 0, sprint: true }); stunned = e.state === 'stun'; }
  assert.ok(aimed && stunned, `aimed ${aimed}, state ${e.state}`); assert.equal(g.player.hp, 100);
  const hp = e.hp; g.hurtEnemy(e, 100, false, e); assert.ok(Math.abs(hp - e.hp - 160) < 1e-6);
});

test('boss rockets can be dodged, hurt when they are not, and spare other enemies', () => {
  for (const dodge of [false, true]) {
    const g = quiet(); Object.assign(g.player, { x: 20, z: 21 }); Object.assign(g.spawn('bossRocket', [0, 0]), { x: 0, z: 21, state: 'move', cool: 0 }); const friend = Object.assign(g.spawn('grunt', [0, 0]), { x: 21.5, z: 22, state: 'spawn', t: 1e9 }); let boom = false;
    for (let i = 0; i < 400 && !boom; i++) { g.update(1 / 60, { moveF: dodge && g.rockets.length ? 1 : 0, sprint: true }); boom = g.drain().some((x) => x.type === 'explode'); }
    assert.ok(boom); assert.equal(friend.hp, 100); if (dodge) assert.equal(g.player.hp, 100); else assert.ok(g.player.hp < 80);
  }
});
