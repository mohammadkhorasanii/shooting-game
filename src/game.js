// The whole simulation. It knows nothing about three.js or the DOM; the view
// reads its state and drains `events` every frame.
import {
  PLAYER, WEAPONS, WEAPON_ORDER, ENEMIES, REACTION, DIFFICULTY, MAX_ALIVE, WAVE_BREAK, BARREL, GRENADE,
  COMBO_TIME, BOSS_DELAY, bossFor, bossScale, waveList, damageAt,
} from './config.js';
import {
  START, SPAWNS, SUPPLIES, HALF, makeSolids, makeBarrels, rayWorld, raySphere, rayCylinder, canSee, pushOut, floorAt, contains, FlowField,
} from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MAX_STEP = 1 / 60;
const STEP = 0.35; // ledges this low are walked over, which also joins ramps to roofs

export class Game {
  constructor(rng = Math.random) { this.rng = rng; this.difficulty = 'normal'; this.field = new FlowField(); this.reset(); }

  /** A new run. The difficulty stays fixed until the next one. */
  reset(difficulty = this.difficulty) {
    this.difficulty = DIFFICULTY[difficulty] ? difficulty : 'normal'; this.diff = DIFFICULTY[this.difficulty]; this.rockets = [];
    this.time = 0; this.over = false; this.events = [];
    this.player = { x: START.x, y: 0, z: START.z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: PLAYER.hp, grounded: true, ads: 0, sprinting: false };
    this.recoil = { up: 0, side: 0 };
    this.guns = Object.fromEntries(WEAPON_ORDER.map((id) => [id, { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve }]));
    this.weapon = 'rifle'; this.nextShot = 0; this.shotIndex = 0; this.lastShot = -9;
    this.bloom = 0; this.reloadLeft = 0; this.fireBuffer = 0;
    this.grenades = GRENADE.start; this.thrown = []; this.throwIn = 0;
    this.enemies = []; this.shots = []; this.pickups = []; this.queue = [];
    this.boss = null; this.bossIn = 0; this.wave = 0; this.breakLeft = 2.5; this.spawnIn = 0; this.nextId = 1; this.fieldIn = 0;
    this.score = 0; this.kills = 0; this.headshots = 0; this.fired = 0; this.landed = 0;
    this.combo = 0; this.comboLeft = 0;
    this.barrels = []; this.fixed = makeSolids(); this.placeBarrels();
  }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }

  placeBarrels() {
    const p = this.player;
    this.barrels = makeBarrels().filter((b) => Math.hypot(b.x - p.x, b.z - p.z) > 1.2
      && !this.enemies.some((e) => Math.hypot(b.x - e.x, b.z - e.z) < 1.3));
    for (const b of this.barrels) b.hp = BARREL.hp;
    this.refreshSolids();
  }
  refreshSolids() {
    this.solids = [...this.fixed, ...this.barrels];
    this.field.setSolids(this.solids);
    this.fieldIn = 0;
  }

  get def() { return WEAPONS[this.weapon]; }
  get gun() { return this.guns[this.weapon]; }
  get eye() { const p = this.player; return { x: p.x, y: p.y + PLAYER.eye, z: p.z }; }
  get enemiesLeft() { return this.enemies.length + this.queue.length + (this.bossIn > 0 ? 1 : 0); }

  look(dx, dy) {
    const p = this.player;
    p.yaw -= dx; p.pitch = clamp(p.pitch - dy, -1.553, 1.553);
  }

  update(dt, input) {
    for (let left = dt; left > 1e-6 && !this.over; left -= MAX_STEP) {
      this.step(Math.min(left, MAX_STEP), input);
      input.jump = input.firePressed = input.reload = input.grenade = false; input.weapon = null;
    }
  }

  step(dt, input) {
    this.time += dt;
    this.movePlayer(dt, input);
    this.updateWeapon(dt, input);
    this.updateGrenades(dt, input);
    this.updateRockets(dt);
    this.updateWaves(dt);
    this.updateEnemies(dt);
    this.updateShots(dt);
    this.updatePickups(dt);
    if (this.comboLeft > 0 && (this.comboLeft -= dt) <= 0) this.combo = 0;
  }

  movePlayer(dt, input) {
    const p = this.player;
    p.ads = clamp(p.ads + (input.ads && !this.def.melee && this.reloadLeft <= 0 ? dt : -dt) / 0.16, 0, 1);
    let mx = input.moveX || 0, mf = input.moveF || 0;
    const len = Math.hypot(mx, mf); if (len > 1) { mx /= len; mf /= len; }
    p.sprinting = !!input.sprint && mf > 0.3 && !input.ads && !input.fire;
    const speed = p.sprinting ? PLAYER.sprint : p.ads > 0.5 ? PLAYER.adsSpeed : PLAYER.walk, boost = this.def.moveBonus || 1;
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    const tx = (-s * mf + c * mx) * speed * boost, tz = (-c * mf - s * mx) * speed * boost;
    const dvx = tx - p.vx, dvz = tz - p.vz, dv = Math.hypot(dvx, dvz);
    const max = (p.grounded ? PLAYER.accel : PLAYER.airAccel) * dt, k = dv > max ? max / dv : 1;
    p.vx += dvx * k; p.vz += dvz * k;
    if (input.jump && p.grounded) { p.vy = PLAYER.jump; p.grounded = false; this.emit('jump'); }

    p.x += p.vx * dt; p.z += p.vz * dt;
    pushOut(p, PLAYER.radius, p.y, p.y + PLAYER.height, this.solids, p.grounded ? STEP : 0.001);
    p.x = clamp(p.x, -HALF + PLAYER.radius, HALF - PLAYER.radius);
    p.z = clamp(p.z, -HALF + PLAYER.radius, HALF - PLAYER.radius);

    p.vy -= PLAYER.gravity * dt;
    const oldY = p.y; p.y += p.vy * dt;
    const r = PLAYER.radius * 0.7, floor = floorAt(p.x, p.z, oldY, r, this.solids, p.grounded ? STEP : 0.05);
    for (const b of this.solids) // ceilings
      if (b.y0 > 0 && oldY + PLAYER.height <= b.y0 && p.y + PLAYER.height > b.y0 && p.x > b.x0 - r && p.x < b.x1 + r && p.z > b.z0 - r && p.z < b.z1 + r) { p.y = b.y0 - PLAYER.height; p.vy = Math.min(0, p.vy); }
    // Walking down a ramp keeps the feet on it.
    if (p.y <= floor || (p.grounded && p.vy <= 0 && p.y - floor < 0.3)) {
      if (!p.grounded && p.vy < -4) this.emit('land', { speed: -p.vy });
      p.y = floor; p.vy = 0; p.grounded = true;
    } else p.grounded = false;
  }

  switchTo(id) {
    if (!WEAPONS[id] || id === this.weapon) return;
    this.weapon = id; this.reloadLeft = 0; this.bloom = 0; this.shotIndex = 0;
    this.nextShot = this.time + 0.35;
    this.emit('switch');
  }
  startReload() {
    const g = this.gun;
    if (this.reloadLeft > 0 || g.mag >= this.def.mag || g.reserve <= 0) return;
    this.reloadLeft = this.def.reload; this.emit('reload', { time: this.def.reload });
  }

  updateWeapon(dt, input) {
    if (input.weapon) this.switchTo(input.weapon);
    if (input.reload) this.startReload();
    if (input.firePressed) this.fireBuffer = 0.15;
    if (this.reloadLeft > 0 && (this.reloadLeft -= dt) <= 0) {
      const g = this.gun, n = Math.min(this.def.mag - g.mag, g.reserve);
      g.mag += n; g.reserve -= n; this.reloadLeft = 0; this.emit('reloaded');
    }
    const d = this.def, g = this.gun, wants = input.fire || this.fireBuffer > 0;
    if (wants && this.reloadLeft <= 0) {
      const interval = 1 / d.rate;
      if (g.mag <= 0) {
        if (g.reserve > 0) this.startReload();
        else if (input.firePressed) this.emit('dry');
      } else {
        // Scheduled clock: the fire rate does not depend on the frame rate.
        if (this.nextShot < this.time - interval) this.nextShot = this.time;
        while (this.nextShot <= this.time && g.mag > 0) {
          this.fire(); g.mag--; this.fireBuffer = 0; this.nextShot += interval;
        }
        if (g.mag <= 0) this.startReload();
      }
    }
    this.fireBuffer = Math.max(0, this.fireBuffer - dt);
    // Recoil is an offset on the view that settles back; it never edits the aim angle.
    const idle = this.time - this.lastShot;
    const settle = Math.exp(-dt * (idle > 0.12 ? 9 : 2.5));
    this.recoil.up *= settle; this.recoil.side *= settle;
    if (idle > 0.15) this.bloom = Math.max(0, this.bloom - dt * 0.12);
    if (idle > 0.4) this.shotIndex = 0;
  }

  spread() {
    const d = this.def, p = this.player;
    const move = clamp(Math.hypot(p.vx, p.vz) / PLAYER.walk, 0, 1.4) + (p.grounded ? 0 : 1);
    return (d.spread + this.bloom + move * d.moveSpread) * (1 - p.ads * (d.adsSteady ?? (d.pellets > 1 ? 0.35 : 0.7)));
  }

  aimDir(yaw = this.player.yaw + this.recoil.side, pitch = this.player.pitch + this.recoil.up) {
    pitch = clamp(pitch, -1.56, 1.56);
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
  }

  stab() {
    const d = this.def, o = this.eye, dir = this.aimDir(); let best = null, bd = d.cone;
    for (const e of this.enemies) {
      const D = ENEMIES[e.type], dx = e.x - o.x, dz = e.z - o.z, flat = Math.hypot(dx, dz) || 1e-3;
      if (flat > d.reach + D.radius || Math.abs(e.y - this.player.y) > 1.7) continue;
      const off = Math.acos(clamp((dx * -Math.sin(this.player.yaw) + dz * -Math.cos(this.player.yaw)) / flat, -1, 1));
      if (off < bd && canSee(o, { x: e.x, y: e.y + D.height * 0.65, z: e.z }, this.solids)) { bd = off; best = e; }
    }
    const wall = rayWorld(o, dir, this.solids, d.reach);
    this.emit('slash', { hit: !!best, wall: !best && wall.solid ? { x: o.x + dir.x * wall.t, y: o.y + dir.y * wall.t, z: o.z + dir.z * wall.t } : null });
    this.lastShot = this.time;
    if (!best) return;
    // Behind means the victim faces away from the player.
    const dx = this.player.x - best.x, dz = this.player.z - best.z, back = (Math.sin(best.yaw) * dx + Math.cos(best.yaw) * dz) / (Math.hypot(dx, dz) || 1) < -0.35;
    this.hurtEnemy(best, back ? (ENEMIES[best.type].boss ? d.damage * 3 : d.backstab) : d.damage, back, { x: best.x, y: best.y + ENEMIES[best.type].height * 0.65, z: best.z });
  }

  launch() {
    const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * this.spread(), d = this.aimDir(this.player.yaw + this.recoil.side + Math.cos(a) * r, this.player.pitch + this.recoil.up + Math.sin(a) * r);
    this.rockets.push({ id: this.nextId++, ...this.eye, dx: d.x, dy: d.y, dz: d.z, age: 0 });
    this.fired++; this.emit('launch');
  }
  updateRockets(dt) {
    const W = WEAPONS.rpg, going = [], bangs = [];
    for (const k of this.rockets) {
      const d = { x: k.dx, y: k.dy, z: k.dz }, step = (k.foe ? k.speed : W.rocket) * dt, p = this.player; let t = rayWorld(k, d, this.solids, step).t, hit = t < step;
      if (k.foe) { const h = rayCylinder(k, d, p.x, p.z, PLAYER.radius + 0.12, p.y, p.y + PLAYER.height); if (h <= t) { t = h; hit = true; } }
      else for (const e of this.enemies) { const D = ENEMIES[e.type], h = rayCylinder(k, d, e.x, e.z, D.radius + 0.12, e.y, e.y + D.height); if (h <= t) { t = h; hit = true; } }
      const go = hit ? Math.max(0, t - 0.15) : step; k.x += d.x * go; k.y += d.y * go; k.z += d.z * go; k.age += dt;
      if (hit || k.age > 4) bangs.push(k); else going.push(k);
    }
    this.rockets = going;
    for (const k of bangs) { if (k.foe) { this.blast(k, k.foe); continue; } const n = this.kills; this.blast(k, W); if (this.kills > n) this.landed++; }
  }

  /** Recoil and rhythm shared by everything that shoots. */
  kickBack() {
    const d = this.def, [up, side] = d.recoil[this.shotIndex % d.recoil.length], k = 1 - this.player.ads * 0.3;
    this.recoil.up = Math.min(this.recoil.up + up * k, 0.16); this.recoil.side += side * k;
    this.bloom = Math.min(this.bloom + d.bloom, d.maxBloom);
    this.shotIndex++; this.lastShot = this.time;
  }

  fire() {
    if (this.def.melee) { this.stab(); return; }
    if (this.def.rocket) { this.launch(); this.kickBack(); return; }
    const d = this.def, p = this.player, o = this.eye, spread = this.spread(), rays = [];
    const hits = new Map(); let landed = false;
    for (let i = 0; i < d.pellets; i++) {
      const a = this.rng() * Math.PI * 2, r = Math.sqrt(this.rng()) * spread; // uniform disc
      const dir = this.aimDir(p.yaw + this.recoil.side + Math.cos(a) * r, p.pitch + this.recoil.up + Math.sin(a) * r);
      const w = rayWorld(o, dir, this.solids);
      let t = w.t, enemy = null, head = false;
      for (const e of this.enemies) {
        const D = ENEMIES[e.type], hy = e.y + D.height - D.headR;
        const th = raySphere(o, dir, e.x, hy, e.z, D.headR), tb = rayCylinder(o, dir, e.x, e.z, D.radius, e.y, hy - D.headR * 0.6);
        if (th < t) { t = th; enemy = e; head = true; }
        if (tb < t) { t = tb; enemy = e; head = false; }
      }
      const at = { x: o.x + dir.x * t, y: o.y + dir.y * t, z: o.z + dir.z * t };
      rays.push({ at, dir, kind: enemy ? 'enemy' : w.solid ? 'world' : 'sky', solid: enemy ? null : w.solid });
      if (enemy) {
        landed = true;
        const h = hits.get(enemy) || { dmg: 0, head: false, at };
        h.dmg += damageAt(d, t) * (head ? d.head : 1); h.head ||= head; hits.set(enemy, h);
      } else if (w.solid?.kind === 'barrel') { w.solid.hp -= damageAt(d, t); landed = true; }
    }
    this.fired++; if (landed) this.landed++;
    this.emit('fire', { weapon: this.weapon, rays });
    for (const [e, h] of hits) this.hurtEnemy(e, h.dmg, h.head, h.at);
    for (const b of [...this.barrels]) if (b.hp <= 0) this.explode(b);
    this.kickBack();
  }

  hurtEnemy(e, dmg, head, at) {
    if (e.hp <= 0) return;
    if (e.state === 'stun') dmg *= ENEMIES[e.type].charge.stunBonus;
    e.hp -= dmg; e.flash = 0.1; e.seen = Math.max(e.seen, REACTION * 0.5);
    const dead = e.hp <= 0;
    this.emit('hit', { id: e.id, dmg: Math.round(dmg), head, dead, at });
    if (!dead) {
      const D = ENEMIES[e.type];
      if (D.boss && !e.rage && e.hp < e.max / 2) { e.rage = true; this.emit('rage', { x: e.x, z: e.z, name: D.name }); for (let i = 0; i < 2; i++) this.spawn(D.adds); }
      return;
    }
    if (e === this.boss) this.boss = null;
    this.enemies.splice(this.enemies.indexOf(e), 1);
    this.kills++; if (head) this.headshots++;
    this.combo++; this.comboLeft = COMBO_TIME;
    const pts = Math.round((ENEMIES[e.type].score + (head ? 50 : 0)) * Math.min(3, 1 + (this.combo - 1) * 0.25) * this.diff.score);
    this.score += pts;
    this.emit('kill', { enemy: e, head, points: pts, combo: this.combo });
    const roll = this.rng();
    if (ENEMIES[e.type].boss) { this.drop('ammo', e.x + 0.6, e.z, e.y); this.drop('health', e.x - 0.6, e.z, e.y); }
    else if (e.type === 'heavy') this.drop('ammo', e.x, e.z, e.y);
    else if (roll < 0.16) this.drop('health', e.x, e.z, e.y);
    else if (roll < 0.38) this.drop('ammo', e.x, e.z, e.y);
  }

  explode(b) {
    const i = this.barrels.indexOf(b);
    if (i < 0) return;
    this.barrels.splice(i, 1); this.refreshSolids();
    this.blast({ x: b.x, y: 1.2, z: b.z }, BARREL, true);
  }

  /** Damage around a point. Cover protects everyone behind it. */
  blast(at, { radius, damage, playerDamage }, barrel = false) {
    this.emit('explode', { x: at.x, y: at.y, z: at.z, barrel });
    const near = (o) => 1 - Math.hypot(o.x - at.x, (o.y || 0) + 1 - at.y, o.z - at.z) / radius, from = { x: at.x, y: at.y + 0.25, z: at.z };
    const open = (x, y, z) => canSee(from, { x, y, z }, this.fixed);
    if (damage) for (const e of [...this.enemies]) { const k = near(e); if (k > 0 && (open(e.x, e.y + 0.5, e.z) || open(e.x, e.y + 1.5, e.z))) this.hurtEnemy(e, damage * (0.4 + 0.6 * k), false, { x: e.x, y: e.y + 1, z: e.z }); }
    const p = this.player, k = near(p); if (k > 0 && (open(p.x, p.y + 0.5, p.z) || open(p.x, p.y + 1.5, p.z))) this.hurtPlayer(playerDamage * k, at.x, at.z);
    for (const o of [...this.barrels]) if (near(o) > 0.2) this.explode(o);
  }

  updateGrenades(dt, input) {
    const p = this.player, G = GRENADE;
    this.throwIn = Math.max(0, this.throwIn - dt);
    if (input.grenade && this.grenades > 0 && this.throwIn <= 0) {
      const c = Math.cos(p.pitch), o = this.eye;
      this.grenades--; this.throwIn = G.cooldown;
      this.thrown.push({ id: this.nextId++, x: o.x, y: o.y - 0.1, z: o.z, fuse: G.fuse, vx: -Math.sin(p.yaw) * c * G.speed + p.vx * 0.5, vy: Math.sin(p.pitch) * G.speed + G.lift, vz: -Math.cos(p.yaw) * c * G.speed + p.vz * 0.5 });
      this.emit('throw');
    } else if (input.grenade && this.grenades <= 0) this.emit('dry');
    const R = 0.1, inside = (g) => this.solids.some((b) => contains(b, g, R));
    const done = [];
    for (const g of this.thrown) {
      g.vy -= G.gravity * dt; let speed = 0;
      for (const [a, v, u, w] of [['x', 'vx', 'vy', 'vz'], ['y', 'vy', 'vx', 'vz'], ['z', 'vz', 'vx', 'vy']]) {
        const old = g[a]; g[a] += g[v] * dt;
        if (inside(g) || g.y < R) { g[a] = old; speed = Math.max(speed, Math.abs(g[v])); g[v] *= -0.4; g[u] *= a === 'y' ? 0.75 : 0.9; g[w] *= a === 'y' ? 0.75 : 0.9; }
      }
      if (speed > 1.5) this.emit('bounce', { x: g.x, y: g.y, z: g.z });
      if ((g.fuse -= dt) <= 0) done.push(g);
    }
    if (done.length) { this.thrown = this.thrown.filter((g) => g.fuse > 0); for (const g of done) this.blast(g, G); }
  }

  hurtPlayer(dmg, fromX, fromZ) {
    const p = this.player;
    if (this.over) return;
    p.hp = Math.max(0, p.hp - dmg);
    this.emit('hurt', { dmg, fromX, fromZ });
    if (p.hp <= 0) { this.over = true; this.emit('over'); }
  }

  updateWaves(dt) {
    if (this.breakLeft > 0) {
      if ((this.breakLeft -= dt) > 0) return;
      this.wave++; this.queue = waveList(this.wave, this.diff.count);
      for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]]; }
      this.spawnIn = 0; this.bossDone = false; this.emit('wave', { n: this.wave });
      return;
    }
    if (this.queue.length) {
      if ((this.spawnIn -= dt) <= 0 && this.enemies.length < MAX_ALIVE) { this.spawn(this.queue.pop()); this.spawnIn = Math.max(0.45, 1.3 - this.wave * 0.06); }
    } else if (this.bossIn > 0) {
      if ((this.bossIn -= dt) > 0) return;
      const type = bossFor(this.wave), D = ENEMIES[type];
      this.boss = this.spawn(type); this.emit('boss', { name: D.name, tip: D.tip });
    } else if (!this.enemies.length && !this.bossDone) {
      this.bossDone = true; this.bossIn = BOSS_DELAY;
      this.drop('ammo', ...SUPPLIES[Math.floor(this.rng() * 3)]); // enough rounds for the fight
    } else if (!this.enemies.length) {
      this.breakLeft = WAVE_BREAK; this.grenades = Math.min(GRENADE.max, this.grenades + 1); this.score += Math.round(this.wave * 100 * this.diff.score);
      this.emit('cleared', { n: this.wave });
      this.placeBarrels();
      const spots = [...SUPPLIES].sort(() => this.rng() - 0.5);
      this.drop('health', ...spots[0]); this.drop('ammo', ...spots[1]);
    }
  }

  spawn(type, at) {
    const p = this.player, D = ENEMIES[type];
    if (!at) {
      const far = SPAWNS.filter(([x, z]) => Math.hypot(x - p.x, z - p.z) > 14);
      at = far[Math.floor(this.rng() * far.length)];
    }
    const e = {
      id: this.nextId++, type, x: at[0] + this.rng() - 0.5, z: at[1] + this.rng() - 0.5, y: 0, vy: 0, yaw: 0, hp: D.hp * this.diff.hp, windup: D.windup * this.diff.windup, state: 'spawn', t: 0.8,
      seen: 0, cool: 0.4 + this.rng(), burst: 0, shotsFired: 0, flash: 0, strafe: this.rng() < 0.5 ? -1 : 1, strafeT: 1, moving: 0,
    };
    if (D.boss) { e.hp *= bossScale(Math.max(1, this.wave)); e.dash = 3; }
    e.max = e.hp; e.yaw = Math.atan2(p.x - e.x, p.z - e.z);
    this.enemies.push(e); this.emit('spawn', { id: e.id, x: e.x, z: e.z });
    return e;
  }

  updateEnemies(dt) {
    const p = this.player, chest = { x: p.x, y: p.y + 1.2, z: p.z };
    if ((this.fieldIn -= dt) <= 0) { this.field.build(p.x, p.z, p.y); this.fieldIn = 0.2; }
    let shooters = this.enemies.filter((e) => !ENEMIES[e.type].melee && !ENEMIES[e.type].boss && (e.state === 'windup' || e.state === 'burst')).length;
    for (const e of this.enemies) {
      const D = ENEMIES[e.type];
      e.flash = Math.max(0, e.flash - dt); e.moving = 0;
      if (e.state === 'spawn') { if ((e.t -= dt) <= 0) e.state = 'move'; continue; }
      const dx = p.x - e.x, dz = p.z - e.z, dist = Math.hypot(dx, dz) || 1e-3, rise = p.y - e.y, level = Math.abs(rise) < 1.6;
      const sees = canSee({ x: e.x, y: e.y + D.height * 0.75, z: e.z }, chest, this.solids);
      e.seen = sees ? e.seen + dt : Math.max(0, e.seen - dt * 2);
      e.cool -= dt;
      let vx = 0, vz = 0, face = Math.atan2(dx, dz);

      const pace = D.speed * this.diff.speed * (e.rage ? 1.25 : 1), hurry = this.diff.cooldown * (e.rage ? 0.65 : 1), C = D.charge;
      if (C) e.dash -= dt * (e.rage ? 1.6 : 1);
      if (e.state === 'aim') {
        if ((e.t -= dt) <= C.lock) face = e.yaw; // the line is fixed: time to sidestep
        if (e.t <= 0) { e.state = 'charge'; e.t = C.time; e.dash = C.every; this.emit('charge', { x: e.x, z: e.z }); }
      } else if (e.state === 'charge') {
        face = e.yaw; vx = Math.sin(e.yaw) * C.speed; vz = Math.cos(e.yaw) * C.speed;
        if ((e.t -= dt) <= 0) { e.state = 'move'; e.cool = 0.8; }
        else if (dist < D.radius + PLAYER.radius + 0.35 && level) { this.hurtPlayer(C.damage * this.diff.damage, e.x, e.z); p.vx += vx * 0.9; p.vz += vz * 0.9; e.state = 'move'; e.cool = 1.3; }
      } else if (e.state === 'stun') {
        face = e.yaw; if ((e.t -= dt) <= 0) { e.state = 'move'; e.cool = 0.4; }
      } else if (e.state === 'windup') {
        if (D.lock && e.t > D.lock) e.aimAt = chest;
        if ((e.t -= dt) <= 0) {
          if (D.melee) {
            this.emit('melee', { x: e.x, z: e.z });
            if (dist < D.range + 0.45 && level) this.hurtPlayer(D.damage * this.diff.damage, e.x, e.z);
            e.state = 'move'; e.cool = this.range(D.cooldown) * hurry;
          } else { e.state = 'burst'; e.burst = D.burst + (e.rage ? D.rageBurst || 0 : 0); e.t = 0; }
        }
      } else if (e.state === 'burst') {
        if ((e.t -= dt) <= 0) {
          this.enemyShoot(e, D, chest); e.t = D.gap || 0.16;
          if (--e.burst <= 0) { e.state = 'move'; e.cool = this.range(D.cooldown) * hurry; }
        }
      } else {
        const inRange = dist < D.range && (D.melee ? level && (sees || rise > 0.5) : sees);
        if (C && e.dash <= 0 && sees && Math.abs(rise) < 0.6 && dist > 5 && dist < 17) {
          e.state = 'aim'; e.t = C.windup * this.diff.windup; this.emit('windup', { id: e.id, x: e.x, z: e.z, melee: true });
        } else if (inRange && e.cool <= 0 && (D.melee || (e.seen > REACTION && (D.boss || shooters < this.diff.shooters)))) {
          e.state = 'windup'; e.t = e.windup; if (!D.melee && !D.boss) shooters++;
          this.emit('windup', { id: e.id, x: e.x, z: e.z, melee: !!D.melee, sniper: !!D.lock });
        } else if (D.melee ? dist > 1.15 || !level : !(inRange && dist < D.range * 0.75)) {
          // The grid ends a step short of a crate, so melee closes the last metres directly.
          const close = D.melee && dist < 3.4 && level && (sees || rise > 0.5) ? { x: dx / dist, z: dz / dist } : null;
          const dir = close || this.field.direction(e.x, e.z, e.y) || (sees && level ? { x: dx / dist, z: dz / dist } : null);
          if (dir) { vx = dir.x * pace; vz = dir.z * pace; if (!sees) face = Math.atan2(dir.x, dir.z); }
        } else if (!D.melee) {
          if ((e.strafeT -= dt) <= 0) { e.strafe *= -1; e.strafeT = 1 + this.rng() * 1.5; }
          vx = dz / dist * e.strafe * D.speed * 0.55; vz = -dx / dist * e.strafe * D.speed * 0.55;
        }
      }
      for (const o of this.enemies) {
        if (o === e || Math.abs(o.y - e.y) > 1.8) continue;
        const ox = e.x - o.x, oz = e.z - o.z, d = Math.hypot(ox, oz), min = D.radius + ENEMIES[o.type].radius + 0.25;
        if (d < min && d > 1e-4) { const k = (min - d) * 5 / d; vx += ox * k; vz += oz * k; }
      }
      const ox = e.x, oz = e.z;
      e.x += vx * dt; e.z += vz * dt;
      pushOut(e, D.radius, e.y, e.y + D.height, this.solids, STEP);
      e.vy -= PLAYER.gravity * dt; const ground = floorAt(e.x, e.z, e.y, 0.1, this.solids, STEP); e.y += e.vy * dt;
      if (e.y <= ground || e.y - ground < 0.3) { e.y = ground; e.vy = 0; }
      // Enemies never stand inside the player.
      const px = e.x - p.x, pz = e.z - p.z, pd = Math.hypot(px, pz), pm = D.radius + PLAYER.radius;
      if (pd < pm && pd > 1e-4 && rise < D.height && rise > -PLAYER.height) { e.x = p.x + px / pd * pm; e.z = p.z + pz / pd * pm; pushOut(e, D.radius, e.y, e.y + D.height, this.solids, STEP); }
      e.moving = Math.hypot(e.x - ox, e.z - oz) / dt;
      if (e.state === 'charge' && e.moving < C.speed * 0.45) {
        e.state = 'stun'; e.t = C.stun; this.emit('slam', { x: e.x, y: e.y + 1, z: e.z });
        for (const b of [...this.barrels]) if (Math.hypot(b.x - e.x, b.z - e.z) < D.radius + 0.9) this.explode(b);
      }
      let dy = face - e.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      e.yaw += clamp(dy, -7 * dt, 7 * dt);
    }
  }
  range([a, b]) { return a + this.rng() * (b - a); }

  snipe(e, D) {
    const p = this.player, o = { x: e.x + Math.sin(e.yaw) * 0.5, y: e.y + 1.42, z: e.z + Math.cos(e.yaw) * 0.5 }, a = e.aimAt;
    const dx = a.x - o.x, dy = a.y - o.y, dz = a.z - o.z, l = Math.hypot(dx, dy, dz) || 1, d = { x: dx / l, y: dy / l, z: dz / l };
    const wall = rayWorld(o, d, this.solids).t, hit = rayCylinder(o, d, p.x, p.z, PLAYER.radius, p.y, p.y + PLAYER.height), t = Math.min(wall, hit);
    this.emit('snipe', { ...o, at: { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t } });
    if (hit < wall) this.hurtPlayer(D.damage * this.diff.damage, e.x, e.z);
  }

  enemyShoot(e, D, chest) {
    if (D.lock) { this.snipe(e, D); return; }
    if (D.rocket) { // aimed at the feet for the blast, or at the chest over low cover
      const p = this.player, o = { x: e.x + Math.sin(e.yaw) * 0.7, y: e.y + 1.75, z: e.z + Math.cos(e.yaw) * 0.7 }, side = e.shotsFired % 3 - 1, miss = e.rage ? side * 2 : 0;
      const dx = p.x + Math.cos(e.yaw) * miss - o.x, low = canSee(o, { x: p.x, y: p.y + 0.15, z: p.z }, this.solids), dy = p.y + (low ? 0.15 : 1.2) - o.y, dz = p.z - Math.sin(e.yaw) * miss - o.z, l = Math.hypot(dx, dy, dz) || 1;
      this.rockets.push({ id: this.nextId++, ...o, dx: dx / l, dy: dy / l, dz: dz / l, age: 0, speed: D.rocket, foe: { radius: D.blast, damage: 0, playerDamage: D.damage * this.diff.damage } });
      e.shotsFired++; this.emit('enemyFire', { ...o, heavy: true, rocket: true }); return;
    }
    const o = { x: e.x + Math.sin(e.yaw) * (D.radius + 0.25), y: e.y + D.height * 0.62, z: e.z + Math.cos(e.yaw) * (D.radius + 0.25) };
    const dx = chest.x - o.x, dy = chest.y - o.y, dz = chest.z - o.z, l = Math.hypot(dx, dy, dz) || 1;
    // The first volleys miss on purpose, then the aim tightens.
    const err = e.shotsFired < D.burst ? 0.09 : 0.03, a = (this.rng() < 0.5 ? -1 : 1) * err * (0.5 + this.rng() * 0.5);
    const c = Math.cos(a), s = Math.sin(a), v = D.shotSpeed;
    this.shots.push({ id: this.nextId++, x: o.x, y: o.y, z: o.z, vx: (dx * c - dz * s) / l * v, vy: dy / l * v, vz: (dx * s + dz * c) / l * v, r: D.shotR, dmg: D.damage * this.diff.damage, life: 4, fx: e.x, fz: e.z });
    e.shotsFired++; this.emit('enemyFire', { ...o, heavy: e.type === 'heavy' });
  }

  updateShots(dt) {
    const p = this.player;
    this.shots = this.shots.filter((s) => {
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.life -= dt;
      if (s.life <= 0) return false;
      if (s.y > p.y && s.y < p.y + PLAYER.height && Math.hypot(s.x - p.x, s.z - p.z) < PLAYER.radius + s.r) { this.hurtPlayer(s.dmg, s.fx, s.fz); return false; }
      if (s.y < 0 || this.solids.some((b) => contains(b, s))) { this.emit('shotHit', { x: s.x, y: s.y, z: s.z }); return false; }
      return true;
    });
  }

  drop(kind, x, z, y = 0) { this.pickups.push({ id: this.nextId++, kind, x, y, z, life: 30 }); }
  updatePickups(dt) {
    const p = this.player;
    this.pickups = this.pickups.filter((k) => {
      if ((k.life -= dt) <= 0) return false;
      if (Math.abs(p.y - k.y) > 1.4 || Math.hypot(k.x - p.x, k.z - p.z) > 1.2) return true;
      if (k.kind === 'health') { if (p.hp >= PLAYER.hp) return true; p.hp = Math.min(PLAYER.hp, p.hp + 30); }
      else {
        let took = this.grenades < GRENADE.max;
        this.grenades = Math.min(GRENADE.max, this.grenades + 1);
        for (const [id, n] of [['rifle', 60], ['shotgun', 12], ['sniper', 5], ['rpg', 1]]) {
          const g = this.guns[id], full = WEAPONS[id].reserve; took ||= g.reserve < full; g.reserve = Math.min(full, g.reserve + n);
        }
        if (!took) return true;
      }
      this.emit('pickup', { kind: k.kind }); return false;
    });
  }
}
