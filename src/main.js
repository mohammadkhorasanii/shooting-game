import { Game } from './game.js';
import { View } from './view.js';
import { Sound } from './audio.js';
import { WEAPONS, WEAPON_ORDER, PLAYER, DIFFICULTY, ENEMIES } from './config.js';
import { HALF } from './world.js';

const $ = (id) => document.getElementById(id), body = document.body;
const fa = (n) => Math.round(n).toLocaleString('fa-IR', { useGrouping: false });
const touch = matchMedia('(pointer: coarse)').matches; if (touch) body.classList.add('touch');

// ---- settings
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const opt = { quality: 'auto', level: 'normal', cap: 60, sens: 1, fov: 95, vol: 0.7, shake: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, fps: false, ...store.get('dock.opt', {}) };
if (!DIFFICULTY[opt.level]) opt.level = 'normal';
// Best score per difficulty; the single score from earlier versions was played on normal.
const best = store.get('dock.bests', null) ?? { normal: store.get('dock.best', 0) };
// Integrated graphics (Intel UHD and the like) start in the light mode; "auto" can only step down from there.
function weakGpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl'), x = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /intel|iris|uhd|vega|radeon\(tm\) graphics|mali|adreno|swiftshader|llvmpipe|basic render/i.test(name) && !/\barc\b/i.test(name);
  } catch { return true; }
}
const autoStart = touch || weakGpu() ? 'low' : 'medium';

const game = new Game(), sound = new Sound();
const view = new View($('c'), touch, opt.quality === 'auto' ? autoStart : opt.quality);
view.buildArena(game);
let mode = 'menu', dirty = true; // menu | play | pause | over

function applyOptions() {
  view.hipFov = +opt.fov; view.shakeAmount = +opt.shake; sound.setVolume(+opt.vol); $('fps').hidden = !opt.fps; dirty = true;
}
for (const k of ['quality', 'cap', 'sens', 'fov', 'vol', 'shake', 'fps']) {
  const el = $('s-' + k); if (k === 'fps') el.checked = opt.fps; else el.value = opt[k];
  el.addEventListener('input', () => {
    opt[k] = k === 'fps' ? el.checked : k === 'quality' ? el.value : +el.value; store.set('dock.opt', opt);
    if (k === 'quality') { view.scale = 1; view.setQuality(opt.quality === 'auto' ? autoStart : opt.quality); }
    if (k === 'cap') resetPace();
    applyOptions();
  });
}

// ---- input
const input = { moveX: 0, moveF: 0, jump: false, sprint: false, fire: false, firePressed: false, ads: false, reload: false, grenade: false, weapon: null };
const keys = new Set(); let stick = null, freeLook = false;
const releaseAll = () => { keys.clear(); stick = null; Object.assign(input, { moveX: 0, moveF: 0, jump: false, sprint: false, fire: false, firePressed: false, ads: false, reload: false, grenade: false, weapon: null }); document.querySelectorAll('#touch .on').forEach((b) => b.classList.remove('on')); };
const turn = (dx, dy, k) => { const s = k * opt.sens * view.aimScale(game); game.look(dx * s, dy * s); };
const cycle = (d) => { const n = WEAPON_ORDER.length; input.weapon = WEAPON_ORDER[(WEAPON_ORDER.indexOf(game.weapon) + d + n) % n]; };

addEventListener('keydown', (e) => {
  if (mode !== 'play') return;
  if (e.code === 'Escape' || e.code === 'KeyP') { pause(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (!e.repeat) { if (e.code === 'Space') input.jump = true; if (e.code === 'KeyR') input.reload = true; if (e.code === 'KeyG') input.grenade = true; const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code); if (i >= 0) input.weapon = WEAPON_ORDER[i]; if (e.code === 'KeyQ') cycle(1); }
  keys.add(e.code); e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => {
  if (mode !== 'play' || touch) return;
  if (document.pointerLockElement || freeLook) turn(Math.max(-300, Math.min(300, e.movementX)), Math.max(-300, Math.min(300, e.movementY)), 0.0021);
});
$('c').addEventListener('mousedown', (e) => { if (mode !== 'play' || touch) return; if (freeLook) lock(); if (e.button === 0) { input.fire = true; input.firePressed = true; } if (e.button === 2) input.ads = true; });
addEventListener('mouseup', (e) => { if (e.button === 0) input.fire = false; if (e.button === 2) input.ads = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { if (mode === 'play' && Math.abs(e.deltaY) > 10) cycle(e.deltaY > 0 ? 1 : -1); }, { passive: true });
addEventListener('blur', () => pause()); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) freeLook = false; else if (!freeLook) pause(); });
function lock() { // Where the frame refuses pointer lock, plain mouse movement turns the view.
  if (touch) return;
  try { const p = $('c').requestPointerLock(); p?.catch?.(() => { freeLook = true; }); } catch { freeLook = true; }
}

{ // touch: left half is a stick, right half looks, buttons can be held and dragged
  const layer = $('touch'), knob = $('stick').firstElementChild, looks = new Map();
  const act = (t, down) => { if (t === 'fire') { input.fire = down; if (down) input.firePressed = true; } else if (down) { if (t === 'ads') input.ads = !input.ads; if (t === 'jump') input.jump = true; if (t === 'reload') input.reload = true; if (t === 'swap') cycle(1); if (t === 'nade') input.grenade = true; if (t === 'pause') pause(); } };
  layer.addEventListener('pointerdown', (e) => {
    e.preventDefault(); try { layer.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const b = e.target.closest('button'), t = b?.dataset.t;
    if (t) { act(t, true); b.classList.toggle('on', t === 'ads' ? input.ads : true); }
    if (!t && e.clientX < innerWidth * 0.45 && !stick) { stick = { id: e.pointerId, x: e.clientX, y: e.clientY }; Object.assign($('stick').style, { left: e.clientX - 60 + 'px', top: e.clientY - 60 + 'px', bottom: 'auto' }); }
    else looks.set(e.pointerId, { x: e.clientX, y: e.clientY, t, b });
  });
  layer.addEventListener('pointermove', (e) => {
    if (stick?.id === e.pointerId) { let x = (e.clientX - stick.x) / 52, y = (e.clientY - stick.y) / 52; const l = Math.hypot(x, y); input.sprint = l > 1.25 && y < -0.8; if (l > 1) { x /= l; y /= l; } input.moveX = Math.abs(x) < 0.12 ? 0 : x; input.moveF = Math.abs(y) < 0.12 ? 0 : -y; knob.style.transform = `translate(${x * 40}px,${y * 40}px)`; }
    const k = looks.get(e.pointerId); if (k) { turn(e.clientX - k.x, e.clientY - k.y, 0.0055); k.x = e.clientX; k.y = e.clientY; }
  });
  const end = (e) => {
    if (stick?.id === e.pointerId) { stick = null; input.moveX = input.moveF = 0; input.sprint = false; knob.style.transform = ''; $('stick').removeAttribute('style'); }
    const k = looks.get(e.pointerId); if (k) { looks.delete(e.pointerId); if (k.t) { act(k.t, false); if (k.t !== 'ads') k.b.classList.remove('on'); } }
  };
  layer.addEventListener('pointerup', end); layer.addEventListener('pointercancel', end);
}

// ---- flow
function play() {
  sound.start(); lock();
  if (mode !== 'pause') { view.clear(); game.reset(opt.level); $('pops').textContent = ''; Object.assign(fx, blank()); }
  releaseAll(); mode = 'play'; body.classList.remove('menu'); $('play').blur(); resetPace();
}
const NOTES = { easy: 'دشمن کمتر و کندتر، ضربه‌ی سبک‌تر', normal: 'تعادل پیش‌فرض بازی', hard: 'دشمن بیشتر و سریع‌تر، امتیاز ۱٫۴ برابر', nightmare: 'بی‌رحم و شلوغ، امتیاز ۲ برابر' };
for (const [id, d] of Object.entries(DIFFICULTY)) {
  const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span');
  Object.assign(i, { type: 'radio', name: 'level', value: id, id: 'level-' + id, checked: id === opt.level }); s.textContent = d.name; l.append(i, s); $('diff').append(l);
  i.addEventListener('change', () => { opt.level = id; store.set('dock.opt', opt); showLevel(); });
}
function showLevel() {
  const later = mode === 'pause' && opt.level !== game.difficulty;
  $('diffnote').textContent = later ? 'با «شروع از اول» اعمال می‌شود.' : NOTES[opt.level];
  $('best').textContent = best[opt.level] ? `بهترین امتیاز (${DIFFICULTY[opt.level].name}): ${fa(best[opt.level])}` : '';
}
function showMenu(title, sub, button) { body.classList.add('menu'); $('title').textContent = title; $('sub').textContent = sub; $('play').textContent = button; $('restart').hidden = mode !== 'pause'; showLevel(); }
function pause() { if (mode !== 'play') return; mode = 'pause'; releaseAll(); $('stats').hidden = true; showMenu('مکث', `موج ${fa(game.wave)}، امتیاز ${fa(game.score)}، سختی ${game.diff.name}`, 'ادامه'); if (document.pointerLockElement) document.exitPointerLock(); dirty = true; }
function finish() {
  mode = 'over'; const record = game.score > (best[game.difficulty] || 0); if (record) { best[game.difficulty] = game.score; store.set('dock.bests', best); } releaseAll(); freeLook = false; if (document.pointerLockElement) document.exitPointerLock();
  const acc = game.fired ? game.landed / game.fired * 100 : 0; $('stats').hidden = false;
  $('stats').innerHTML = [['امتیاز', fa(game.score)], ['موج', fa(game.wave)], ['شکار', fa(game.kills)], ['دقت', fa(acc) + '٪']].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  showMenu(record ? 'رکورد تازه!' : 'از پا افتادی', record ? 'از همه‌ی دفعه‌های قبل بهتر بودی.' : 'پشت کانتینرها پناه بگیر و بشکه‌های قرمز را وسط جمعشان منفجر کن.', 'دوباره');
}
$('play').addEventListener('click', play);
$('restart').addEventListener('click', () => { mode = 'menu'; play(); }); // any mode but pause starts a fresh run

// ---- HUD. DOM is touched only when a value changes.
const blank = () => ({ mark: 0, hurt: 0, dir: 0, dirT: 0, banner: 0, over: 0 }), fx = blank(), shown = {};
const put = (k, v, f) => { if (shown[k] !== v) { shown[k] = v; f(v); } };
const text = (id, v) => put(id, v, () => { $(id).textContent = v; });
function banner(a, b) { $('banner').firstElementChild.textContent = a; $('banner').lastElementChild.textContent = b; $('banner').classList.add('on'); fx.banner = 2.2; }
function onEvent(e) {
  if (e.type === 'hit') { fx.mark = e.dead ? 0.28 : 0.14; $('mark').setAttribute('class', e.dead ? 'dead' : e.head ? 'head' : ''); }
  else if (e.type === 'kill') { const s = document.createElement('span'); s.textContent = `+${fa(e.points)}${e.head ? ' به سر!' : ''}`; $('pops').append(s); setTimeout(() => s.remove(), 900); }
  else if (e.type === 'hurt') { fx.hurt = Math.min(1, fx.hurt + 0.6); fx.dirT = 1; fx.from = e; }
  else if (e.type === 'wave') banner(`موج ${fa(e.n)}`, { 1: 'مهاجم‌های تیرانداز می‌آیند', 2: 'دونده‌ها با قمه می‌آیند', 3: 'تک‌تیرانداز: لیزر قرمز را دیدی، جابه‌جا شو', 4: 'زره‌پوش‌ها رگبار می‌زنند؛ به سرشان بزن' }[e.n] || '');
  else if (e.type === 'boss') { banner(e.name, e.tip); fx.banner = 3.5; }
  else if (e.type === 'rage') banner(`${e.name} خشمگین شد`, 'سریع‌تر شده و نیروی کمکی صدا زد');
  else if (e.type === 'cleared') banner('باس شکست خورد', 'جعبه‌ی درمان و مهمات در محوطه افتاد');
  else if (e.type === 'over') fx.over = 1.4;
}
let mapT = 0; const mapCtx = $('map').getContext('2d');
function drawMap() {
  const g = mapCtx, p = game.player, k = 5.2; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 240, 240); g.save(); g.beginPath(); g.arc(120, 120, 118, 0, 7); g.clip(); g.translate(120, 120); g.rotate(p.yaw); g.scale(k, k); g.translate(-p.x, -p.z);
  g.fillStyle = '#ffffff1c'; g.fillRect(-HALF, -HALF, HALF * 2, HALF * 2); g.fillStyle = '#e2c9b877'; for (const b of game.fixed) if (b.kind !== 'wall') { g.fillStyle = b.kind === 'ramp' ? '#c79a63' : b.kind === 'roof' ? '#e2c9b830' : '#e2c9b888'; g.fillRect(b.x0, b.z0, b.w, b.d); }
  g.fillStyle = '#d23c2a'; for (const b of game.barrels) g.fillRect(b.x - 0.6, b.z - 0.6, 1.2, 1.2);
  for (const q of game.pickups) { g.fillStyle = q.kind === 'health' ? '#5fe39a' : '#ffc857'; g.beginPath(); g.arc(q.x, q.z, 1.1, 0, 7); g.fill(); }
  g.fillStyle = '#ff5a36'; for (const e of game.enemies) { const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz), m = Math.min(1, 20.5 / d); g.beginPath(); g.arc(p.x + dx * m, p.z + dz * m, ENEMIES[e.type].boss ? 2.6 : e.type === 'heavy' ? 1.8 : 1.2, 0, 7); g.fill(); }
  g.restore(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(120, 108); g.lineTo(129, 129); g.lineTo(120, 124); g.lineTo(111, 129); g.fill();
}
function drawHud(dt) {
  const p = game.player, d = game.def, g = game.gun;
  text('wave', fa(Math.max(1, game.wave))); text('left', fa(game.enemiesLeft)); text('score', fa(game.score)); text('hp', fa(Math.ceil(p.hp))); text('gun', d.name); text('mag', d.melee ? '∞' : fa(g.mag)); text('reserve', d.melee ? '' : fa(g.reserve));
  text('nades', `${fa(game.grenades)} × نارنجک`);
  put('scope', view.scoped(game) ? 1 : 0, (v) => { $('scope').style.opacity = v; });
  const boss = game.boss; put('boss', boss ? boss.id : 0, () => { $('boss').hidden = !boss; if (boss) $('bossname').textContent = ENEMIES[boss.type].name; });
  put('bosshp', boss ? Math.ceil(boss.hp / boss.max * 200) / 200 : 1, (v) => { $('bossbar').style.transform = `scaleX(${v})`; }); put('rage', !!boss?.rage, (v) => $('boss').classList.toggle('rage', v));
  text('combo', game.combo > 1 ? `زنجیره ×${fa(game.combo)}` : '');
  put('hpw', Math.ceil(p.hp), (v) => { $('hpbar').style.transform = `scaleX(${v / PLAYER.hp})`; $('life').classList.toggle('low', v <= 30); });
  put('low', !d.melee && g.mag <= d.mag * 0.25, (v) => $('ammo').classList.toggle('low', v));
  put('rel', game.reloadLeft > 0 ? Math.round((1 - game.reloadLeft / d.reload) * 40) / 40 : d.melee ? 1 : Math.round(g.mag / d.mag * 40) / 40, (v) => { $('rel').style.transform = `scaleX(${v})`; });
  fx.mark = Math.max(0, fx.mark - dt); fx.hurt = Math.max(0, fx.hurt - dt * 1.6); fx.dirT = Math.max(0, fx.dirT - dt); if (fx.banner > 0 && (fx.banner -= dt) <= 0) $('banner').classList.remove('on');
  put('mark', fx.mark > 0 ? 1 : 0, (v) => { $('mark').style.opacity = v; });
  put('vig', Math.round(Math.max(fx.hurt, p.hp < 30 ? 0.35 : 0) * 20) / 20, (v) => { $('vignette').style.opacity = v; });
  put('dir', Math.round(fx.dirT * 20) / 20, (v) => { $('hurtdir').style.opacity = v; });
  if (fx.dirT > 0) $('hurtdir').style.transform = `rotate(${p.yaw - Math.atan2(-(fx.from.fromX - p.x), -(fx.from.fromZ - p.z))}rad)`;
  put('gap', Math.round(3 + (game.spread() / Math.tan(view.fovNow(game) / 2)) * innerHeight / 2), (v) => $('cross').style.setProperty('--g', v + 'px'));
  put('cross', p.ads > 0.6 && game.weapon !== 'shotgun' ? 0 : 1, (v) => { $('cross').style.opacity = v; });
  if ((mapT -= dt) <= 0) { mapT = 1 / 15; drawMap(); }
}

// ---- pacing: a frame cap keeps the GPU cool; if frames still run late, resolution drops first, then quality.
let next = 0, last = 0, slowT = 0, winT = 0, winN = 0, fpsT = 0, fpsN = 0;
function resetPace() { next = last = 0; winT = winN = 0; slowT = 0; }
function adapt(ms) {
  winT += ms; winN++; if (winT < 1000) return;
  const fps = winN * 1000 / winT; winT = winN = 0;
  slowT = fps < Math.min(opt.cap, 60) * 0.86 ? slowT + 1 : 0;
  if (slowT < 2 || opt.quality !== 'auto') return;
  slowT = 0;
  if (view.scale > 0.61) { view.scale -= 0.15; view.resize(); } else if (view.quality === 'medium') { view.scale = 0.85; view.setQuality('low'); }
}
function frame(now) {
  const cap = mode === 'menu' || mode === 'over' ? 30 : opt.cap;
  if (mode === 'pause' && !dirty) return;          // paused: the GPU does nothing
  if (now < next - 1.5) return;
  next = Math.max(now, next + 1000 / cap); if (next - now > 1000 / cap) next = now + 1000 / cap;
  const ms = last ? now - last : 1000 / cap; last = now;
  const dt = Math.min(ms / 1000, 0.1);
  if (mode === 'play') {
    if (!touch) { input.moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0); input.moveF = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0); input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight'); }
    game.update(dt, input);
    for (const e of game.drain()) { onEvent(e); view.onEvent(e, game); sound.onEvent(e, game); }
    drawHud(dt); adapt(ms);
    if (game.over && (fx.over -= dt) <= 0) finish();
  }
  view.update(game, mode === 'pause' ? 0 : dt, mode === 'menu'); dirty = false;
  fpsT += ms; fpsN++; if (fpsT > 500) { if (opt.fps) $('fps').textContent = `${Math.round(fpsN * 1000 / fpsT)} FPS`; fpsT = fpsN = 0; }
}
addEventListener('resize', () => { view.resize(); dirty = true; });
view.renderer.domElement.addEventListener('webglcontextrestored', () => { view.renderer.shadowMap.needsUpdate = true; view.bakeSky(); dirty = true; });

// The menu shows a posed squad; it also gets every enemy shader compiled before play.
for (const [type, x, z] of [['grunt', 0.6, 9.5], ['heavy', 2.6, 7.6], ['runner', 4, 10.4]]) { const e = game.spawn(type, [x, z]); e.state = 'move'; e.yaw = 0.1; }
game.drain(); game.player.z = 24; applyOptions(); view.clear(); view.syncEnemies(game, 0); view.syncBarrels(game); view.warm(); showMenu($('title').textContent, $('sub').textContent, 'شروع بازی');
view.renderer.setAnimationLoop(frame);

if (new URLSearchParams(location.search).has('test')) window.__t = { game, view, sound, opt, get mode() { return mode; } };
