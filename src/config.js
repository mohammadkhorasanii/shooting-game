// All balance numbers live here.
export const PLAYER = {
  hp: 100, radius: 0.4, height: 1.8, eye: 1.62,
  walk: 5.2, sprint: 7.8, adsSpeed: 3.2, accel: 60, airAccel: 16,
  gravity: 20, jump: 7.2,
};

// recoil: [up, side] in radians per shot, looped after the last entry.
export const WEAPONS = {
  rifle: {
    name: 'مسلسل', damage: 26, head: 2, rate: 10, pellets: 1, mag: 30, reserve: 150, reload: 1.7,
    falloff: [22, 50, 0.6], spread: 0.002, bloom: 0.0045, maxBloom: 0.035, moveSpread: 0.012,
    recoil: [[.011, 0], [.012, .002], [.013, -.002], [.012, .005], [.01, .007], [.008, .006], [.008, -.006], [.008, -.009]],
    adsFov: 50, shake: 0.1,
  },
  shotgun: {
    name: 'شاتگان', damage: 15, head: 1.5, rate: 1.3, pellets: 9, mag: 6, reserve: 30, reload: 2.1,
    falloff: [8, 24, 0.25], spread: 0.05, bloom: 0, maxBloom: 0, moveSpread: 0.008,
    recoil: [[.06, .01], [.06, -.01]], adsFov: 60, shake: 0.35,
  },
  pistol: {
    name: 'کلت', damage: 36, head: 2.5, rate: 4.5, pellets: 1, mag: 12, reserve: Infinity, reload: 1.1,
    falloff: [18, 40, 0.6], spread: 0.0015, bloom: 0.008, maxBloom: 0.03, moveSpread: 0.006,
    recoil: [[.022, .004], [.022, -.004]], adsFov: 55, shake: 0.14,
  },
  // Useless from the hip, exact through the scope: 140 kills everyone but a heavy, who needs a headshot.
  sniper: {
    name: 'تک‌تیرانداز', damage: 140, head: 2.5, rate: 0.8, pellets: 1, mag: 5, reserve: 20, reload: 2.6,
    falloff: [100, 200, 1], spread: 0.045, bloom: 0, maxBloom: 0, moveSpread: 0.03, adsSteady: 1, scope: true,
    recoil: [[.035, .003], [.035, -.003]], adsFov: 15, shake: 0.3,
  },
};
export const WEAPON_ORDER = ['rifle', 'shotgun', 'pistol', 'sniper'];
export const GRENADE = { start: 3, max: 5, fuse: 2, cooldown: 0.8, speed: 15, lift: 3.5, gravity: 16, radius: 6.5, damage: 230, playerDamage: 60 };

export const ENEMIES = {
  grunt: { hp: 100, speed: 2.8, radius: 0.42, height: 1.8, headR: 0.19, score: 100, range: 15,
    damage: 9, burst: 1, cooldown: [1.5, 2.6], windup: 0.45, shotSpeed: 21, shotR: 0.1 },
  runner: { hp: 60, speed: 5.6, radius: 0.38, height: 1.74, headR: 0.19, score: 120, melee: true, range: 1.9,
    damage: 14, cooldown: [0.8, 1.0], windup: 0.32 },
  heavy: { hp: 340, speed: 1.7, radius: 0.52, height: 2, headR: 0.21, score: 350, range: 18,
    damage: 13, burst: 4, cooldown: [2.4, 3.4], windup: 0.8, shotSpeed: 16, shotR: 0.18 },
  // Fires a straight line at where its laser stopped `lock` seconds earlier: keep moving or break sight.
  sniper: { hp: 80, speed: 2.4, radius: 0.42, height: 1.8, headR: 0.19, score: 200, range: 62,
    damage: 36, burst: 1, cooldown: [2.4, 3.6], windup: 1.5, lock: 0.35 },
};
export const REACTION = 0.45;       // seconds of sight before the first attack
export const MAX_SHOOTERS = 3;      // ranged enemies allowed to attack at once
export const MAX_ALIVE = 12;
export const WAVE_BREAK = 4;
export const BARREL = { hp: 40, radius: 5, damage: 180, playerDamage: 45 };
export const COMBO_TIME = 4;

export function waveList(n) {
  const out = [];
  const add = (type, c) => { for (let i = 0; i < c; i++) out.push(type); };
  add('grunt', 3 + Math.floor(n * 1.3));
  if (n >= 2) add('runner', 1 + Math.floor(n * 1.1));
  if (n >= 3) add('sniper', Math.min(3, Math.floor(n / 3)));
  if (n >= 4) add('heavy', Math.floor((n - 2) / 2));
  return out;
}

export function damageAt(w, dist) {
  const [a, b, min] = w.falloff;
  const t = Math.min(1, Math.max(0, (dist - a) / (b - a)));
  return w.damage * (1 - t * (1 - min));
}
