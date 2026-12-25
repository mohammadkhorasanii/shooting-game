// Everything drawn with three.js. Reads Game state; never changes it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ENEMIES, WEAPONS, PLAYER } from './config.js';
import { HALF } from './world.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PAINT = [0xc8553d, 0x2f8f8b, 0xe0a13a, 0x6f86ad];
const std = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function speckle(g, w, h, n, a) {
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * a})`; const s = 1 + Math.random() * 3; g.fillRect(Math.random() * w, Math.random() * h, s, s); }
}
const groundTex = () => canvasTexture(512, 512, (g, w, h) => {
  g.fillStyle = '#8d8a86'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, 0.1);
  for (let i = 0; i < 14; i++) { const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 70, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(40,36,40,.22)'); q.addColorStop(1, 'rgba(40,36,40,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); }
  g.strokeStyle = 'rgba(40,38,42,.55)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
}, [9, 9]);
const containerTex = (ribs) => canvasTexture(512, 256, (g, w, h) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < ribs; i++) { const x = i * w / ribs, s = w / ribs, q = g.createLinearGradient(x, 0, x + s, 0); q.addColorStop(0, 'rgba(0,0,0,.42)'); q.addColorStop(0.25, 'rgba(0,0,0,.05)'); q.addColorStop(0.7, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,.34)'); g.fillStyle = q; g.fillRect(x, 0, s, h); }
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 18, w, 18); g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h);
  for (let i = 0; i < 26; i++) { const x = Math.random() * w, y = Math.random() < 0.5 ? 14 : h * 0.6 + Math.random() * h * 0.3; g.fillStyle = `rgba(92,42,18,${0.12 + Math.random() * 0.25})`; g.fillRect(x, y, 2 + Math.random() * 5, 14 + Math.random() * 46); }
  speckle(g, w, h, 1500, 0.08);
});
const crateTex = () => canvasTexture(256, 256, (g, w, h) => {
  g.fillStyle = '#b98a57'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(60,30,10,${Math.random() * 0.2})`; g.fillRect(0, i * h / 6, w, h / 6 - 3); g.fillStyle = 'rgba(30,14,4,.6)'; g.fillRect(0, (i + 1) * h / 6 - 3, w, 3); }
  g.strokeStyle = '#8a6238'; g.lineWidth = 30; g.strokeRect(15, 15, w - 30, h - 30); g.beginPath(); g.moveTo(20, h - 20); g.lineTo(w - 20, 20); g.stroke();
  g.strokeStyle = 'rgba(30,14,4,.5)'; g.lineWidth = 3; g.strokeRect(30, 30, w - 60, h - 60); speckle(g, w, h, 900, 0.12);
});
const stripeTex = () => canvasTexture(256, 64, (g, w, h) => {
  g.fillStyle = '#d8d2c8'; g.fillRect(0, 0, w, h); g.fillStyle = '#c8452f';
  for (let x = -64; x < w; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.fill(); }
  speckle(g, w, h, 500, 0.15);
});
const glowTex = () => canvasTexture(64, 64, (g) => {
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.3, 'rgba(255,255,255,.5)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64);
});

/** One geometry per material from many placed meshes, so they cost one draw call each. */
function mergeByMaterial(meshes) {
  const by = new Map();
  for (const m of meshes) {
    m.updateMatrix();
    const mats = [].concat(m.material), groups = mats.length > 1 ? m.geometry.groups : [null];
    for (const gr of groups) {
      const g = m.geometry.clone(), mat = mats[gr ? gr.materialIndex : 0]; g.clearGroups();
      if (gr) g.setIndex([...m.geometry.index.array.slice(gr.start, gr.start + gr.count)]);
      const key = mat.uuid + m.castShadow; g.applyMatrix4(m.matrixWorld);
      if (!by.has(key)) by.set(key, { mat, cast: m.castShadow, list: [] });
      by.get(key).list.push(g.index ? g.toNonIndexed() : g);
    }
  }
  return [...by.values()].map(({ mat, cast, list }) => { const out = new THREE.Mesh(mergeGeometries(list), mat); out.castShadow = cast; out.receiveShadow = true; out.matrixAutoUpdate = false; return out; });
}

// Pixel ratio cap, shadow mode and shadow map size per quality level.
export const QUALITY = {
  low: { ratio: 0.8, shadow: 'off', map: 512 },
  medium: { ratio: 1, shadow: 'static', map: 1024 },
  high: { ratio: 1.5, shadow: 'live', map: 2048 },
};

export class View {
  constructor(canvas, touch, quality = 'medium') {
    this.touch = touch;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'default' });
    this.scale = 1;
    r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.autoClear = false;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0xd99a7c, 35, 130);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 300); this.camera.rotation.order = 'YXZ';
    this.hipFov = 95; // horizontal at 16:9
    this.shakeAmount = 1; this.trauma = 0; this.t = 0; this.bob = 0; this.kick = 0; this.landDip = 0; this.swap = 0;
    this.sway = { x: 0, y: 0 }; this.lastLook = { yaw: 0, pitch: 0 };
    this.glow = glowTex();
    this.geo = { box: new THREE.BoxGeometry(1, 1, 1), round: new RoundedBoxGeometry(1, 1, 1, 3, 0.16), ball: new THREE.SphereGeometry(1, 18, 12), tube: new THREE.CylinderGeometry(1, 1, 1, 14) };
    this.enemies = new Map(); this.shots = new Map(); this.pickups = new Map(); this.barrels = new Map(); this.dying = [];
    this.buildSky(); this.buildLights(); this.buildEffects(); this.buildGuns();
    this.setQuality(quality);
  }

  setQuality(q) {
    this.quality = q; const Q = QUALITY[q], sm = this.renderer.shadowMap;
    // Static shadows are drawn once and reused; enemies then use a cheap blob.
    this.sun.castShadow = Q.shadow !== 'off'; sm.autoUpdate = Q.shadow === 'live'; sm.needsUpdate = true;
    if (this.sun.shadow.mapSize.x !== Q.map) { this.sun.shadow.mapSize.setScalar(Q.map); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    for (const v of this.enemies.values()) this.setShadowMode(v);
    this.resize();
  }
  setShadowMode(v) { const live = QUALITY[this.quality].shadow === 'live'; v.blob.visible = !live; v.g.traverse((o) => { if (o.isMesh && o !== v.blob) o.castShadow = live; }); }

  mesh(geo, mat, sx, sy, sz, x, y, z, parent, shadow = true) {
    const m = new THREE.Mesh(this.geo[geo] || geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow; parent.add(m); return m;
  }
  sprite(color, size, parent, x = 0, y = 0, z = 0, opacity = 1) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity, fog: false }));
    s.scale.setScalar(size); s.position.set(x, y, z); parent.add(s); return s;
  }

  buildSky() {
    const sunDir = V(-0.62, 0.3, -0.72).normalize(); this.sunDir = sunDir;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: sunDir } },
      vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 sun;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.);
          vec3 c=mix(vec3(.93,.45,.25),vec3(.62,.32,.38),smoothstep(0.,.22,y)); c=mix(c,vec3(.09,.16,.3),smoothstep(.12,.75,y));
          float s=max(dot(v,sun),0.); c+=vec3(1.,.5,.2)*pow(s,10.)*.45+vec3(1.,.8,.5)*pow(s,500.)*2.5;
          vec2 q=v.xz/(y+.12); float k=n(q*1.3)*.5+n(q*2.7)*.3+n(q*6.)*.2; k=smoothstep(.5,.8,k)*smoothstep(.02,.18,y);
          c=mix(c,mix(vec3(.36,.24,.36),vec3(1.,.55,.36),pow(s,2.)),k*.65); gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.sky = sky; this.scene.add(sky);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xc3cdf0, 0x9a7464, 2.5); this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffb37a, 3.6);
    sun.position.copy(V(-0.62, 0.62, -0.72)).multiplyScalar(45); 
    const c = sun.shadow.camera; c.left = c.bottom = -38; c.right = c.top = 38; c.near = 5; c.far = 95; sun.shadow.normalBias = 0.05; sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    this.flash = new THREE.PointLight(0xffc070, 0, 14, 1.6); this.boom = new THREE.PointLight(0xff8a3c, 0, 26, 1.4); this.scene.add(this.flash, this.boom);
  }

  buildArena(game) {
    const S = new THREE.Group(), cache = {}, once = (k, f) => (cache[k] ||= f()), add = (...a) => this.mesh(...a);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 2, HALF * 2 + 2), std(0xffffff, 0.92, 0, { map: groundTex() }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; S.add(ground);
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), std(0x5d4c4b, 1)); outside.rotation.x = -Math.PI / 2; outside.position.y = -0.05; S.add(outside);
    // Painted yard markings.
    const paint = new THREE.MeshStandardMaterial({ color: 0xe8c15a, roughness: 0.9, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    const line = (x, z, w, d) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paint); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.receiveShadow = true; S.add(m); };
    line(-21.5, 0, 0.18, 46); line(21.5, 0, 0.18, 46); line(0, -21.5, 43, 0.18); line(0, 21.5, 43, 0.18);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.5, 48), paint); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012; S.add(ring);

    const side = containerTex(22), end = containerTex(8), crate = std(0xffffff, 0.85, 0, { map: crateTex() }), stripe = std(0xffffff, 0.85, 0, { map: stripeTex() });
    const wallTex = containerTex(14); wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(9, 1);
    const wall = std(0x8f8780, 0.85, 0.1, { map: wallTex }), dark = std(0x2b2d33, 0.6, 0.5);
    for (const b of game.fixed) {
      if (b.kind === 'container') for (let k = 0; k < b.stack; k++) {
        const color = PAINT[(b.color + k * 2 + k) % 4], h = b.h / b.stack, long = b.w > b.d;
        const A = once('A' + color, () => std(color, 0.7, 0, { map: side })), B = once('B' + color, () => std(color, 0.7, 0, { map: end })), T = once('T' + color, () => std(color, 0.75, 0));
        const m = new THREE.Mesh(this.geo.box, long ? [B, B, T, T, A, A] : [A, A, T, T, B, B]);
        const turn = k ? 0.06 : 0; m.scale.set(b.w - turn, h, b.d - turn); m.position.set(b.x, h * (k + 0.5), b.z); m.castShadow = m.receiveShadow = true; S.add(m);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0.09, h - 0.09]) add('box', dark, 0.2, 0.18, 0.2, b.x + sx * (b.w / 2 - 0.09), h * k + y, b.z + sz * (b.d / 2 - 0.09), S, false);
      } else if (b.kind === 'crate') add('box', crate, b.w, b.h, b.d, b.x, b.h / 2, b.z, S);
      else if (b.kind === 'barrier') { add('round', stripe, b.w, b.h, b.d, b.x, b.h / 2, b.z, S); }
      else if (b.kind === 'wall') { add('box', wall, b.w, b.h, b.d, b.x, b.h / 2, b.z, S); add('box', dark, b.w + 0.1, 0.16, b.d + 0.1, b.x, b.h, b.z, S, false); }
      else if (b.kind === 'lamp') {
        add('tube', dark, 0.09, 6, 0.09, b.x, 3, b.z, S); add('round', once('foot', () => std(0xb0a89c, 0.9)), 0.5, 0.6, 0.5, b.x, 0.3, b.z, S);
        add('round', dark, 1.1, 0.16, 0.4, b.x, 6, b.z, S); add('box', once('bulb', () => new THREE.MeshBasicMaterial({ color: 0xffe2b0 })), 0.9, 0.05, 0.28, b.x, 5.9, b.z, S, false); this.sprite(0xffc27a, 2.6, S, b.x, 5.85, b.z, 0.6);
      }
    }
    // Port skyline: gantry cranes and stacks beyond the wall.
    const far = std(0x5a3f4d, 1), rim = std(0x7d4a48, 1);
    const crane = (x, z, r) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = r; for (const sx of [-5, 5]) for (const sz of [-4, 4]) this.mesh('box', far, 0.9, 24, 0.9, sx, 12, sz, g, false); this.mesh('box', rim, 46, 1.4, 2, 8, 24, 0, g, false); this.mesh('box', far, 11, 1, 9, 0, 16, 0, g, false); this.mesh('box', far, 0.8, 11, 0.8, -4, 29, 0, g, false); const a = this.mesh('box', far, 0.35, 28, 0.35, 8, 29, 0, g, false); a.rotation.z = 1.15; this.sprite(0xff4433, 3, g, -4, 35, 0); S.add(g); };
    crane(-30, -62, 0.3); crane(28, -70, -0.4); crane(66, 12, 1.7); crane(-68, 28, 1.2); crane(10, 66, 2.9);
    for (let i = 0; i < 46; i++) { const a = i / 46 * Math.PI * 2, d = 40 + (i * 37 % 23), h = 2.6 * (1 + i * 7 % 4); this.mesh('box', once('far' + i % 4, () => std(new THREE.Color(PAINT[i % 4]).lerp(new THREE.Color(0x6b4550), 0.55), 1)), 7 + i % 3 * 3, h, 5, Math.cos(a) * d, h / 2, Math.sin(a) * d, S, false).rotation.y = i % 5 * 0.12; }
    // The level never moves: bake it down to one mesh per material.
    S.updateMatrixWorld(true); const meshes = [], sprites = [];
    S.traverse((o) => { if (o.isMesh) meshes.push(o); else if (o.isSprite) sprites.push(o); });
    this.scene.add(...mergeByMaterial(meshes)); for (const o of sprites) this.scene.attach(o);
  }

  makeBarrel(b) {
    const g = new THREE.Group(); g.position.set(b.x, 0, b.z);
    this.barrelMat ||= std(0xd23c2a, 0.45, 0.35); this.ringMat ||= std(0x7a1f16, 0.5, 0.4); this.warnMat ||= std(0xffd34d, 0.6);
    this.mesh('tube', this.barrelMat, 0.36, 1.08, 0.36, 0, 0.54, 0, g);
    for (const y of [0.05, 0.37, 0.72, 1.06]) this.mesh('tube', this.ringMat, 0.385, 0.05, 0.385, 0, y, 0, g, false);
    this.mesh('tube', this.warnMat, 0.368, 0.18, 0.368, 0, 0.55, 0, g, false);
    this.scene.add(g); return g;
  }

  makeEnemy(e) {
    const D = ENEMIES[e.type], k = D.height / 1.8, g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    this.enemyMats ||= { grunt: std(0xe9e2d4, 0.5, 0.15), runner: std(0xf0b429, 0.45, 0.15), heavy: std(0x9c3b34, 0.5, 0.3), joint: std(0x2a2c34, 0.6, 0.5), steel: std(0x6c717d, 0.4, 0.7) };
    const M = this.enemyMats, skin = M[e.type].clone(), eye = new THREE.MeshBasicMaterial({ color: 0xff5a36 });
    const wide = e.type === 'heavy' ? 1.35 : e.type === 'runner' ? 0.82 : 1, m = (...a) => this.mesh(...a);
    const headY = D.height - D.headR;
    m('round', skin, 0.62 * k * wide, 0.56 * k, 0.4 * k * wide, 0, headY - 0.58 * k, 0, body);
    m('round', M.joint, 0.4 * k * wide, 0.24 * k, 0.3 * k, 0, headY - 0.94 * k, 0, body);
    m('round', M.steel, 0.4 * k * wide, 0.4 * k, 0.2 * k, 0, headY - 0.55 * k, -0.26 * k * wide, body);
    m('tube', M.joint, 0.08 * k, 0.2 * k, 0.08 * k, 0, headY - 0.26 * k, 0, body, false);
    const head = new THREE.Group(); head.position.y = headY; body.add(head);
    m('round', skin, D.headR * 1.75, D.headR * 1.6, D.headR * 1.8, 0, 0, 0, head);
    m('round', M.joint, D.headR * 1.5, D.headR * 0.8, 0.12, 0, 0.02, D.headR * 0.86, head, false);
    const eyeMesh = m('box', eye, D.headR * 1.1, D.headR * 0.22, 0.05, 0, 0.03, D.headR * 1.02 + 0.04, head, false);
    m('tube', M.steel, 0.015, 0.26 * k, 0.015, D.headR * 0.7, D.headR, 0, head, false);
    const glow = this.sprite(0xff5a36, 0.7 * k, head, 0, 0.03, D.headR * 1.3 + 0.05, 0.5);
    const limb = (x, y, len, w, mat) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); m('ball', M.joint, w * 0.75, w * 0.75, w * 0.75, 0, 0, 0, p, false); m('round', mat, w, len * 0.52, w, 0, -len * 0.26, 0, p); const q = new THREE.Group(); q.position.y = -len * 0.5; p.add(q); m('round', M.joint, w * 0.8, len * 0.5, w * 0.8, 0, -len * 0.25, 0, q); return { p, q }; };
    const hipY = headY - 1.0 * k, lx = 0.15 * k * wide, ax = 0.4 * k * wide;
    const legs = [limb(-lx, hipY, hipY, 0.18 * k, skin), limb(lx, hipY, hipY, 0.18 * k, skin)];
    for (const l of legs) m('round', M.steel, 0.2 * k, 0.1 * k, 0.32 * k, 0, -hipY * 0.5 + 0.05 * k, 0.05 * k, l.q);
    const arms = [limb(-ax, headY - 0.4 * k, 0.72 * k, 0.15 * k, skin), limb(ax, headY - 0.4 * k, 0.72 * k, 0.15 * k, skin)];
    let gun = null;
    if (D.melee) for (const a of arms) { const b = m('box', new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.25, metalness: 0.8, emissive: 0xff5a36, emissiveIntensity: 0.25 }), 0.04, 0.5, 0.12, 0, -0.45, 0.04, a.q); b.rotation.x = -0.15; }
    else {
      gun = new THREE.Group(); gun.position.set(0.14 * k, headY - 0.62 * k, 0.34 * k); body.add(gun);
      m('round', M.joint, 0.12 * k, 0.16 * k, 0.5 * k, 0, 0, 0.1, gun); m('tube', M.steel, 0.035 * k * wide, 0.4 * k, 0.035 * k * wide, 0, 0.02, 0.44 * k, gun).rotation.x = Math.PI / 2;
      if (e.type === 'heavy') m('tube', M.steel, 0.1, 0.35, 0.1, 0, 0, 0.4 * k, gun).rotation.x = Math.PI / 2;
      gun.glow = this.sprite(0xff7a3a, 0.01, gun, 0, 0.02, 0.68 * k);
    }
    // Each moving part becomes one vertex-coloured mesh; its geometry is shared by the whole type.
    const parts = [body, head, ...legs.flatMap((l) => [l.p, l.q]), ...arms.flatMap((l) => [l.p, l.q]), ...(gun ? [gun] : [])];
    this.baked ||= {}; const bank = (this.baked[e.type] ||= []);
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
    parts.forEach((part, i) => {
      const solid = part.children.filter((o) => o.isMesh && o !== eyeMesh);
      bank[i] ||= mergeGeometries(solid.map((o) => {
        o.updateMatrix(); const q = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix), n = q.attributes.position.count, c = o.material.color, a = new Float32Array(n * 3);
        for (let j = 0; j < n; j++) { a[j * 3] = c.r; a[j * 3 + 1] = c.g; a[j * 3 + 2] = c.b; }
        q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q;
      }));
      part.remove(...solid); const one = new THREE.Mesh(bank[i], paint); one.receiveShadow = true; part.add(one);
    });
    skin.dispose();
    this.blobGeo ||= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.blobMat ||= new THREE.MeshBasicMaterial({ map: this.glow, color: 0x140c10, transparent: true, opacity: 0.6, depthWrite: false });
    const blob = new THREE.Mesh(this.blobGeo, this.blobMat); blob.scale.setScalar(D.radius * 4); blob.position.y = 0.02; g.add(blob);
    this.scene.add(g);
    const v = { g, body, head, legs, arms, gun, skin: paint, eye, glow, blob, k, walk: Math.random() * 6, type: e.type };
    this.setShadowMode(v); return v;
  }

  buildEffects() {
    const N = this.N = 420;
    this.bits = new THREE.InstancedMesh(this.geo.box, new THREE.MeshBasicMaterial(), N); this.bits.frustumCulled = false; this.scene.add(this.bits);
    this.parts = Array.from({ length: N }, () => ({ life: 0, p: V(0, -9, 0), v: V(0, 0, 0), r: Math.random() * 6 }));
    this.next = 0; const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < N; i++) this.bits.setColorAt(i, c);
    this.tracers = Array.from({ length: 24 }, () => { const m = new THREE.Mesh(this.geo.box, new THREE.MeshBasicMaterial({ color: 0xffdf9a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); m.visible = false; this.scene.add(m); return { m, life: 0 }; });
    this.puffs = Array.from({ length: 40 }, () => { const s = this.sprite(0xffffff, 1, this.scene); s.visible = false; return { s, life: 0, max: 1 }; });
    const hole = canvasTexture(32, 32, (g) => { const q = g.createRadialGradient(16, 16, 1, 16, 16, 15); q.addColorStop(0, 'rgba(10,8,8,1)'); q.addColorStop(0.4, 'rgba(20,16,16,.8)'); q.addColorStop(1, 'rgba(20,16,16,0)'); g.fillStyle = q; g.fillRect(0, 0, 32, 32); });
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), 90); this.holes.frustumCulled = false; this.holes.count = 0; this.holeNext = 0; this.scene.add(this.holes);
    this.dummy = new THREE.Object3D();
    this.shotMat = [new THREE.MeshBasicMaterial({ color: 0xffd0a0 }), new THREE.MeshBasicMaterial({ color: 0xffb070 })];
  }
  burst(at, n, color, speed, size, life, up = 1.5) {
    for (let i = 0; i < n; i++) {
      const j = this.next = (this.next + 1) % this.N, p = this.parts[j];
      p.p.set(at.x, at.y, at.z); p.v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + Math.random() * 0.7)); p.v.y += up;
      p.life = p.max = life * (0.5 + Math.random() * 0.5); p.size = size * (0.5 + Math.random());
      this.bits.setColorAt(j, new THREE.Color(color)); this.bits.instanceColor.needsUpdate = true;
    }
  }
  puff(at, color, size, life, grow = 1.5, opacity = 1) {
    const p = this.puffs.reduce((a, b) => (a.life <= b.life ? a : b));
    Object.assign(p, { life, max: life, size, grow, opacity }); p.s.visible = true; p.s.position.set(at.x, at.y, at.z); p.s.material.color.set(color);
  }

  buildGuns() {
    // Drawn in a second pass so the weapon never pokes into walls.
    this.gunScene = new THREE.Scene(); this.gunCam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
    this.gunScene.add(new THREE.HemisphereLight(0xc6d0f0, 0x8a6450, 2)); const l = new THREE.DirectionalLight(0xffc090, 3); l.position.set(-2, 3, 1); this.gunScene.add(l);
    this.gunFlash = new THREE.PointLight(0xffb060, 0, 4); this.gunFlash.position.set(0.1, 0, -0.9); this.gunScene.add(this.gunFlash);
    const dark = std(0x2c2f37, 0.45, 0.5), steel = std(0x8b919d, 0.3, 0.8), paint = std(0xc8553d, 0.5, 0.15), wood = std(0x8f5a34, 0.7), glove = std(0x3a4552, 0.9), sleeve = std(0x7d7a5c, 0.95);
    this.guns = {};
    const hand = (g, x, y, z, rx, rz) => { const h = new THREE.Group(); h.position.set(x, y, z); h.rotation.set(rx, 0, rz); this.mesh('round', glove, 0.085, 0.1, 0.11, 0, 0, 0, h, false); this.mesh('round', sleeve, 0.1, 0.11, 0.4, 0, -0.01, 0.23, h, false); g.add(h); return h; };
    const make = (id, muzzle, build) => { const g = new THREE.Group(); build((...a) => this.mesh(...a.slice(0, 8), g, false), g); g.muzzle = muzzle; g.fire = this.sprite(0xffc46b, 0.4, g, 0, muzzle[1], muzzle[2] - 0.05); g.fire.visible = false; this.guns[id] = g; g.visible = false; this.gunScene.add(g); };
    const barrel = (m, mat, r, len, y, z) => { m('tube', mat, r, len, r, 0, y, z).rotation.x = Math.PI / 2; };
    make('rifle', [0, 0.02, -0.72], (m, g) => {
      m('round', dark, 0.07, 0.11, 0.42, 0, 0, -0.06); m('round', paint, 0.064, 0.075, 0.26, 0, 0.01, -0.36); barrel(m, steel, 0.014, 0.26, 0.02, -0.58); barrel(m, dark, 0.022, 0.07, 0.02, -0.69);
      m('round', dark, 0.055, 0.1, 0.22, 0, -0.01, 0.24); m('round', paint, 0.05, 0.2, 0.08, 0, -0.14, -0.13).rotation.x = 0.2; m('round', dark, 0.045, 0.13, 0.06, 0, -0.11, 0.09).rotation.x = -0.3;
      for (const x of [-0.024, 0.024]) m('box', dark, 0.006, 0.05, 0.05, x, 0.085, -0.04); m('box', dark, 0.054, 0.006, 0.05, 0, 0.112, -0.04); m('box', dark, 0.054, 0.012, 0.09, 0, 0.06, -0.04);
      m('ball', new THREE.MeshBasicMaterial({ color: 0xff4030 }), 0.0022, 0.0022, 0.0022, 0, 0.087, -0.05); hand(g, 0.01, -0.12, 0.11, 0.35, 0.1); g.left = hand(g, -0.02, -0.055, -0.34, 0.5, -0.5);
    });
    make('shotgun', [0, 0.03, -0.74], (m, g) => {
      m('round', dark, 0.07, 0.1, 0.32, 0, 0, 0); barrel(m, steel, 0.02, 0.6, 0.03, -0.44); barrel(m, dark, 0.017, 0.5, -0.015, -0.4); g.pump = m('round', wood, 0.07, 0.07, 0.2, 0, -0.015, -0.4);
      m('round', wood, 0.055, 0.1, 0.3, 0, -0.04, 0.28).rotation.x = 0.12; m('box', paint, 0.012, 0.018, 0.012, 0, 0.058, -0.7); m('round', wood, 0.045, 0.12, 0.06, 0, -0.1, 0.12).rotation.x = -0.4;
      hand(g, 0.01, -0.11, 0.13, 0.35, 0.1); g.left = hand(g, -0.015, -0.06, -0.4, 0.5, -0.5);
    });
    make('pistol', [0, 0.03, -0.3], (m, g) => {
      g.slide = m('round', steel, 0.045, 0.055, 0.3, 0, 0.03, -0.12); m('round', dark, 0.042, 0.04, 0.26, 0, -0.01, -0.11); m('round', dark, 0.042, 0.15, 0.065, 0, -0.08, 0.02).rotation.x = -0.2; m('box', paint, 0.008, 0.014, 0.008, 0, 0.063, -0.25);
      for (const x of [-0.012, 0.012]) m('box', dark, 0.008, 0.014, 0.008, x, 0.063, 0.01); hand(g, 0.005, -0.09, 0.035, 0.35, 0.05); g.left = hand(g, -0.03, -0.1, 0.02, 0.4, -0.5);
    });
    this.sightY = { rifle: 0.087, shotgun: 0.068, pistol: 0.07 };
    this.current = 'rifle';
  }

  resize() {
    const w = innerWidth || 1, h = innerHeight || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY[this.quality].ratio * (this.touch ? 1.6 : 1)) * this.scale); this.renderer.setSize(w, h, false); this.camera.aspect = this.gunCam.aspect = w / h; this.gunCam.updateProjectionMatrix();
  }
  vfov(horizontal) { return 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(horizontal) / 2) / (16 / 9)); }
  /** Mouse scale while aiming, so targets track at the same on-screen speed. */
  aimScale(game) { return Math.tan(this.fovNow(game) / 2) / Math.tan(this.vfov(this.hipFov) / 2); }
  fovNow(game) {
    const hip = this.vfov(this.hipFov), a = game.player.ads, ads = THREE.MathUtils.degToRad(WEAPONS[game.weapon].adsFov) * 0.85;
    return hip + (Math.min(ads, hip) - hip) * a;
  }

  clear() {
    for (const v of this.enemies.values()) this.freeEnemy(v); this.enemies.clear();
    for (const map of [this.shots, this.pickups, this.barrels]) { for (const v of map.values()) this.free(v); map.clear(); }
    for (const d of this.dying) this.freeEnemy(d); this.dying = []; this.trauma = 0; this.holes.count = 0; this.holeNext = 0; this.current = null;
  }
  free(o) { this.scene.remove(o); o.traverse((m) => { if (m.isSprite) m.material.dispose(); }); }
  freeEnemy(v) { v.skin.dispose(); v.eye.dispose(); this.free(v.g); }

  onEvent(e, game) {
    const cam = this.camera;
    if (e.type === 'fire') {
      const w = WEAPONS[e.weapon], g = this.guns[e.weapon]; this.kick = Math.min(1.4, this.kick + (e.weapon === 'rifle' ? 0.5 : 1)); this.trauma = Math.min(1, this.trauma + w.shake); this.muzzleT = 0.045;
      g.fire.scale.setScalar((e.weapon === 'shotgun' ? 0.7 : 0.42) * (0.8 + Math.random() * 0.4)); g.fire.material.rotation = Math.random() * 6;
      const from = V(0.16 * (1 - game.player.ads), -0.12, -0.8).applyEuler(cam.rotation).add(cam.position);
      e.rays.forEach((r, i) => {
        const to = V(r.at.x, r.at.y, r.at.z), len = from.distanceTo(to);
        if (len > 2) { const t = this.tracers[this.tn = ((this.tn || 0) + 1) % this.tracers.length]; t.life = 0.06; t.m.visible = true; t.m.position.lerpVectors(from, to, 0.5); t.m.lookAt(to); t.m.scale.set(0.018, 0.018, len); }
        if (r.kind === 'world') {
          this.burst(r.at, e.rays.length > 1 ? 3 : 6, r.solid === 'ground' ? 0xb8a796 : 0xffc777, 3.5, 0.035, 0.4); if (i < 3) this.puff(r.at, 0xc9a58a, 0.35, 0.3, 2, 0.35);
          if (r.solid?.kind !== 'barrel') this.hole(r.at, r.dir, r.solid);
        }
      });
    } else if (e.type === 'hit') { this.burst(e.at, e.head ? 14 : 7, e.head ? 0xffe27a : 0xffa04d, 4.5, 0.045, 0.45); this.puff(e.at, 0xffb060, e.head ? 0.9 : 0.5, 0.12, 1.4); }
    else if (e.type === 'kill') {
      const v = this.enemies.get(e.enemy.id), at = { x: e.enemy.x, y: ENEMIES[e.enemy.type].height * 0.6, z: e.enemy.z }, big = e.enemy.type === 'heavy';
      this.burst(at, big ? 40 : 20, 0x3a3d47, 6, 0.1, 0.9, 3); this.burst(at, big ? 24 : 12, 0xffa040, 6, 0.05, 0.6, 2); this.puff(at, 0xff9040, big ? 3.4 : 1.8, 0.25, 1.6);
      if (v) { this.enemies.delete(e.enemy.id); v.t = 0; v.spin = Math.random() < 0.5 ? -1 : 1; v.eye.color.set(0x221511); v.glow.visible = false; this.dying.push(v); }
      if (big) this.trauma = Math.min(1, this.trauma + 0.35);
    } else if (e.type === 'explode') {
      this.burst(e, 46, 0xff9a3c, 11, 0.12, 0.9, 4); this.burst(e, 24, 0x5a1c14, 9, 0.14, 1.1, 5);
      this.puff({ ...e, y: 1 }, 0xfff0c0, 5, 0.18, 1.5); this.puff({ ...e, y: 1.2 }, 0xff7a2a, 7, 0.45, 1.5, 0.9); for (let i = 0; i < 5; i++) this.puff({ x: e.x + Math.random() * 3 - 1.5, y: 1 + Math.random() * 2, z: e.z + Math.random() * 3 - 1.5 }, 0xa05038, 3, 0.7 + Math.random() * 0.4, 2, 0.4);
      this.boom.position.set(e.x, 1.6, e.z); this.boomT = 0.4; const d = Math.hypot(e.x - game.player.x, e.z - game.player.z); this.trauma = Math.min(1, this.trauma + Math.max(0.15, 1 - d / 18));
    } else if (e.type === 'hurt') this.trauma = Math.min(1, this.trauma + 0.35);
    else if (e.type === 'land') this.landDip = Math.min(0.12, e.speed * 0.012);
    else if (e.type === 'shotHit') { this.burst(e, 5, 0xffa050, 3, 0.04, 0.3); this.puff(e, 0xff8040, 0.6, 0.15); }
    else if (e.type === 'enemyFire') this.puff(e, 0xffa050, e.heavy ? 1.3 : 0.9, 0.09, 1.2);
    else if (e.type === 'spawn') { this.puff({ x: e.x, y: 1, z: e.z }, 0xff7a4a, 3.2, 0.6, 1.3, 0.7); this.burst({ x: e.x, y: 0.3, z: e.z }, 10, 0xff8a50, 4, 0.05, 0.7, 4); }
    else if (e.type === 'pickup') this.burst({ x: game.player.x, y: game.player.y + 0.8, z: game.player.z }, 10, e.kind === 'health' ? 0x7be0a0 : 0xffd34d, 2.5, 0.04, 0.6, 2);
  }
  hole(at, dir, s) {
    const n = V(0, 1, 0);
    if (s !== 'ground' && s) { const d = [[Math.abs(at.x - s.x0), -1, 0, 0], [Math.abs(at.x - s.x1), 1, 0, 0], [Math.abs(at.z - s.z0), 0, 0, -1], [Math.abs(at.z - s.z1), 0, 0, 1], [Math.abs(at.y - s.y1), 0, 1, 0]].sort((a, b) => a[0] - b[0])[0]; n.set(d[1], d[2], d[3]); }
    const o = this.dummy; o.position.set(at.x, at.y, at.z).addScaledVector(n, 0.012); o.lookAt(o.position.clone().add(n)); o.scale.setScalar(0.8 + Math.random() * 0.5); o.updateMatrix();
    this.holes.setMatrixAt(this.holeNext, o.matrix); this.holeNext = (this.holeNext + 1) % 90; this.holes.count = Math.max(this.holes.count, this.holeNext || 90); this.holes.instanceMatrix.needsUpdate = true;
  }

  /** dt is 0 while paused; real is always wall time. */
  update(game, dt, menu) {
    this.t += dt; const p = game.player, cam = this.camera, t = this.t;
    this.syncBarrels(game); this.syncEnemies(game, dt); this.syncShots(game); this.syncPickups(game, t); this.updateEffects(dt);
    if (menu) {
      this.menuT = (this.menuT || 0) + dt; const a = Math.sin(this.menuT * 0.15) * 1.2; cam.position.set(3.5 + a, 2.3, 14.5); cam.lookAt(2.2, 2.3, 0); cam.fov = THREE.MathUtils.radToDeg(this.vfov(80));
    } else {
      this.trauma = Math.max(0, this.trauma - dt * 1.8); const s = this.trauma ** 2 * this.shakeAmount;
      const speed = Math.hypot(p.vx, p.vz); if (p.grounded) this.bob += speed * dt * 1.55; this.landDip *= Math.exp(-dt * 9);
      const b = p.grounded ? Math.min(1, speed / 7) * (1 - p.ads * 0.8) * this.shakeAmount : 0;
      this.eyeY = this.eyeY === undefined || Math.abs(p.y - this.eyeY) > 1.5 || !p.grounded ? p.y : this.eyeY + (p.y - this.eyeY) * Math.min(1, dt * 18);
      cam.position.set(p.x, this.eyeY + PLAYER.eye - this.landDip + Math.sin(this.bob * 2) * 0.025 * b, p.z);
      cam.rotation.set(p.pitch + game.recoil.up + Math.sin(t * 41) * 0.02 * s, p.yaw + game.recoil.side + Math.sin(t * 53) * 0.02 * s, Math.sin(t * 37) * 0.03 * s + (game.over ? 0.35 : 0));
      if (game.over) cam.position.y = 0.5;
      cam.fov = THREE.MathUtils.radToDeg(this.fovNow(game)) + (p.sprinting ? 4 * this.shakeAmount : 0) * Math.min(1, speed / 7);
    }
    cam.updateProjectionMatrix(); this.sky.position.copy(cam.position);
    this.updateGun(game, dt);
    this.muzzleT = Math.max(0, (this.muzzleT || 0) - dt); this.flash.position.copy(cam.position); this.flash.intensity = this.gunFlash.intensity = this.muzzleT > 0 ? 9 : 0;
    this.boomT = Math.max(0, (this.boomT || 0) - dt); this.boom.intensity = this.boomT * 700;
    const r = this.renderer; r.info.autoReset = false; r.info.reset(); r.clear(); r.render(this.scene, cam);
    this.calls = r.info.render.calls;
    if (!menu && !game.over) { r.clearDepth(); r.render(this.gunScene, this.gunCam); }
  }
  /** Compile every shader up front, so the first shot or enemy does not stutter. */
  warm() { for (const k in this.guns) this.guns[k].visible = true; this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.gunScene, this.gunCam); for (const k in this.guns) this.guns[k].visible = k === this.current; }

  updateGun(game, dt) {
    const p = game.player, id = game.weapon; if (this.current !== id) { this.current = id; this.swap = 1; for (const k in this.guns) this.guns[k].visible = k === id; }
    const g = this.guns[id], a = p.ads * p.ads * (3 - 2 * p.ads);
    this.swap = Math.max(0, this.swap - dt / 0.3); this.kick *= Math.exp(-dt * 13);
    const lx = p.yaw - this.lastLook.yaw, ly = p.pitch - this.lastLook.pitch; this.lastLook = { yaw: p.yaw, pitch: p.pitch };
    const c = (v) => Math.max(-0.05, Math.min(0.05, v)), k = 1 - Math.exp(-dt * 12); this.sway.x += (c(lx * 0.8) - this.sway.x) * k; this.sway.y += (c(-ly * 0.8) - this.sway.y) * k;
    const speed = Math.min(1, Math.hypot(p.vx, p.vz) / 7) * (p.grounded ? 1 : 0) * (1 - a * 0.9), rel = game.reloadLeft > 0 ? 1 - game.reloadLeft / game.def.reload : 0, dip = Math.sin(Math.min(1, rel) * Math.PI) ** 0.6;
    const run = this.run = (this.run || 0) + ((p.sprinting ? 1 : 0) - (this.run || 0)) * (1 - Math.exp(-dt * 10));
    g.position.set(0.19 * (1 - a) + this.sway.x + Math.sin(this.bob) * 0.012 * speed, (-0.2) * (1 - a) - this.sightY[id] * a + this.sway.y - Math.abs(Math.cos(this.bob)) * 0.012 * speed - dip * 0.16 - this.swap * 0.35 - run * 0.05, -0.42 + a * 0.08 + this.kick * 0.055);
    g.rotation.set(this.kick * 0.07 * (1 - a * 0.7) + dip * 0.5 - this.swap * 0.7 - run * 0.25, 0.05 * (1 - a) + this.sway.x * 1.5 + run * 0.7, dip * 0.45 + this.sway.x * 2);
    if (g.left) g.left.position.y = (g.leftY ??= g.left.position.y) - Math.sin(Math.min(1, rel * 1.5) * Math.PI) * 0.16;
    if (g.pump) { const s = (game.time - game.lastShot - 0.2) / 0.4; g.pump.position.z = -0.4 + (s > 0 && s < 1 ? Math.sin(s * Math.PI) * 0.13 : 0); }
    if (g.slide) g.slide.position.z = -0.12 + this.kick * 0.04;
    g.fire.visible = this.muzzleT > 0;
  }

  syncBarrels(game) {
    for (const b of game.barrels) if (!this.barrels.has(b)) { this.barrels.set(b, this.makeBarrel(b)); this.renderer.shadowMap.needsUpdate = true; }
    for (const [b, g] of this.barrels) if (!game.barrels.includes(b)) { this.free(g); this.barrels.delete(b); this.renderer.shadowMap.needsUpdate = true; }
  }
  syncEnemies(game, dt) {
    for (const e of game.enemies) {
      let v = this.enemies.get(e.id); if (!v) this.enemies.set(e.id, v = this.makeEnemy(e));
      const rise = e.state === 'spawn' ? 1 - Math.max(0, e.t) / 0.8 : 1;
      v.g.position.set(e.x, 0, e.z); v.g.rotation.y = e.yaw; v.g.scale.setScalar(0.2 + 0.8 * Math.min(1, rise * 1.1));
      const D = ENEMIES[e.type], amt = Math.min(1, e.moving / D.speed); v.amt = (v.amt || 0) + (amt - (v.amt || 0)) * Math.min(1, dt * 10); v.walk += e.moving * dt * (3.6 / v.k);
      const s = Math.sin(v.walk), sw = 0.75 * v.amt;
      v.legs[0].p.rotation.x = s * sw; v.legs[1].p.rotation.x = -s * sw; v.legs[0].q.rotation.x = Math.max(0, -Math.cos(v.walk)) * sw * 1.3; v.legs[1].q.rotation.x = Math.max(0, Math.cos(v.walk)) * sw * 1.3;
      v.body.position.y = Math.abs(Math.cos(v.walk)) * 0.05 * v.amt; const wind = e.state === 'windup' ? 1 - Math.max(0, e.t) / D.windup : 0, hot = e.state === 'windup' || e.state === 'burst';
      if (D.melee) { v.body.rotation.x = 0.3 * v.amt - wind * 0.25; const up = hot ? -2.6 * Math.min(1, wind * 1.6) : e.cool > 0.6 ? 0.4 : -0.5; v.arms.forEach((a, i) => { a.p.rotation.x += ((hot ? up : up + (i ? s : -s) * 0.6 * v.amt) - a.p.rotation.x) * Math.min(1, dt * 16); a.q.rotation.x = -0.6; }); }
      else { v.arms[0].p.rotation.set(-0.9, 0, 0.5); v.arms[0].q.rotation.x = -0.8; v.arms[1].p.rotation.set(-0.5, 0, -0.1); v.arms[1].q.rotation.x = -1.1; v.gun.glow.scale.setScalar(hot ? 0.2 + wind * 0.8 * v.k : 0.01); }
      v.eye.color.set(hot ? 0xfff2c0 : 0xff5a36); v.glow.scale.setScalar((hot ? 1.5 : 0.7) * v.k); v.glow.material.opacity = hot ? 1 : 0.5;
      v.skin.emissive.setHex(e.flash > 0 ? 0xff7a4a : 0); v.skin.emissiveIntensity = e.flash * 8;
    }
    this.dying = this.dying.filter((v) => {
      v.t += dt; const f = Math.min(1, v.t / 0.45); v.g.rotation.x = -f * f * 1.5; v.g.rotation.z = f * 0.3 * v.spin; v.arms.forEach((a) => { a.p.rotation.x = -2 * f; }); v.skin.emissiveIntensity = 0;
      if (v.t > 1.6) v.g.position.y = -(v.t - 1.6) * 0.8; if (v.t < 2.5) return true;
      this.freeEnemy(v); return false;
    });
  }
  syncShots(game) {
    const live = new Set();
    for (const s of game.shots) { live.add(s.id); let m = this.shots.get(s.id); if (!m) { const h = s.r > 0.12 ? 1 : 0; m = new THREE.Mesh(this.geo.ball, this.shotMat[h]); m.scale.setScalar(s.r); this.sprite(0xff6a2a, 9, m); this.scene.add(m); this.shots.set(s.id, m); } m.position.set(s.x, s.y, s.z); }
    for (const [id, m] of this.shots) if (!live.has(id)) { this.free(m); this.shots.delete(id); }
  }
  syncPickups(game, t) {
    const live = new Set();
    for (const k of game.pickups) {
      live.add(k.id); let g = this.pickups.get(k.id);
      if (!g) {
        g = new THREE.Group(); const good = k.kind === 'health'; this.pickMats ||= { h: std(0xf3f0e8, 0.5), a: std(0x5d6b3c, 0.7), g: new THREE.MeshBasicMaterial({ color: 0x3fcf7f }), y: new THREE.MeshBasicMaterial({ color: 0xffc93c }) };
        const P = this.pickMats; this.mesh('round', good ? P.h : P.a, 0.55, 0.36, 0.36, 0, 0, 0, g, false);
        if (good) for (const z of [0.185, -0.185]) { this.mesh('box', P.g, 0.22, 0.07, 0.02, 0, 0, z, g, false); this.mesh('box', P.g, 0.07, 0.22, 0.02, 0, 0, z, g, false); }
        else for (const x of [-0.14, 0, 0.14]) this.mesh('tube', P.y, 0.04, 0.24, 0.04, x, 0.2, 0, g, false);
        this.sprite(good ? 0x4fe08f : 0xffc040, 1.8, g, 0, 0, 0, 0.45); this.scene.add(g); this.pickups.set(k.id, g);
      }
      g.position.set(k.x, 0.6 + Math.sin(t * 2.4 + k.id) * 0.08, k.z); g.rotation.y = t * 1.4; g.visible = k.life > 6 || Math.sin(t * 14) > -0.3;
    }
    for (const [id, g] of this.pickups) if (!live.has(id)) { this.free(g); this.pickups.delete(id); }
  }
  updateEffects(dt) {
    const o = this.dummy;
    this.parts.forEach((p, i) => {
      if (p.life > 0) { p.life -= dt; p.v.y -= 11 * dt; p.p.addScaledVector(p.v, dt); if (p.p.y < 0.03 && p.v.y < 0) { p.p.y = 0.03; p.v.y *= -0.35; p.v.x *= 0.6; p.v.z *= 0.6; } o.position.copy(p.p); o.rotation.set(p.r + p.life * 9, p.r * 2 + p.life * 7, 0); o.scale.setScalar(Math.max(0, p.size * Math.min(1, p.life / p.max * 2))); } else { o.position.set(0, -9, 0); o.scale.setScalar(0); }
      o.updateMatrix(); this.bits.setMatrixAt(i, o.matrix);
    });
    this.bits.instanceMatrix.needsUpdate = true;
    for (const t of this.tracers) if (t.m.visible) { t.life -= dt; t.m.material.opacity = Math.max(0, t.life / 0.06) * 0.7; t.m.visible = t.life > 0; }
    for (const p of this.puffs) if (p.life > 0) { p.life -= dt; const k = 1 - Math.max(0, p.life) / p.max; p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * k)); p.s.material.opacity = (1 - k) * p.opacity; p.s.visible = p.life > 0; }
  }
}
