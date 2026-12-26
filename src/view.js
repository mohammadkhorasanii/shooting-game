// Everything drawn with three.js. Reads Game state; never changes it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ENEMIES, WEAPONS, PLAYER } from './config.js';
import { HALF, topAt } from './world.js';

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

// Integrated graphics are limited by pixels, so `pixels` caps the drawn resolution on big screens and
// `cheap` swaps physically based materials for Lambert ones.
// Pixel ratio cap, shadow mode and shadow map size per quality level.
export const QUALITY = {
  low: { ratio: 1, pixels: 0.92e6, shadow: 'off', map: 512, cheap: true },
  medium: { ratio: 1, pixels: 2.1e6, shadow: 'static', map: 1024 },
  high: { ratio: 1.5, pixels: 5e6, shadow: 'live', map: 2048 },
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
    this.enemies = new Map(); this.shots = new Map(); this.pickups = new Map(); this.barrels = new Map(); this.grenades = new Map(); this.rockets = new Map(); this.dying = [];
    this.buildSky(); this.buildLights(); this.buildEffects(); this.buildGuns();
    this.setQuality(quality);
  }

  setQuality(q) {
    this.quality = q; const Q = QUALITY[q], sm = this.renderer.shadowMap;
    // Static shadows are drawn once and reused; enemies then use a cheap blob.
    this.sun.castShadow = Q.shadow !== 'off'; sm.autoUpdate = Q.shadow === 'live'; sm.needsUpdate = true;
    if (this.sun.shadow.mapSize.x !== Q.map) { this.sun.shadow.mapSize.setScalar(Q.map); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.swapMaterials(this.scene); this.swapMaterials(this.gunScene);
    for (const v of this.enemies.values()) this.freeEnemy(v); this.enemies.clear(); // rebuilt next frame in the new mode
    this.resize();
  }
  swapMaterials(root) {
    const cheap = !!QUALITY[this.quality].cheap;
    const swap = (m) => {
      if (cheap && m.isMeshStandardMaterial) {
        const l = m.userData.lambert ||= new THREE.MeshLambertMaterial({ color: m.color, map: m.map, transparent: m.transparent, opacity: m.opacity, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor });
        l.userData = { standard: m }; return l;
      }
      return !cheap && m.userData.standard ? m.userData.standard : m;
    };
    root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material); });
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
    this.sky = sky; this.bakeSky();
  }
  /** The cloud shader is costly per pixel, so it is drawn once into a cube map. */
  bakeSky() {
    this.skyCube ||= new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    const s = new THREE.Scene(); s.add(this.sky); const clear = this.renderer.autoClear; this.renderer.autoClear = true;
    new THREE.CubeCamera(1, 400, this.skyCube).update(this.renderer, s); this.renderer.autoClear = clear; this.scene.background = this.skyCube.texture;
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
      } else if (b.kind === 'panel') {
        const A = once('A' + PAINT[b.color], () => std(PAINT[b.color], 0.7, 0, { map: side })), B = once('B' + PAINT[b.color], () => std(PAINT[b.color], 0.7, 0, { map: end })), m = Math.max(b.w, b.d) > 3 ? A : B;
        add('box', m, b.w, b.h, b.d, b.x, b.h / 2, b.z, S);
      } else if (b.kind === 'roof') {
        const color = PAINT[b.color], T = once('T' + color, () => std(color, 0.75, 0)), door = once('B' + color, () => std(color, 0.7, 0, { map: end })), floor = once('floor', () => std(0x7a5638, 0.95));
        add('box', T, b.w, 0.12, b.d, b.x, 2.54, b.z, S); add('box', floor, b.w - 0.1, 0.04, b.d - 0.1, b.x, 0.02, b.z, S, false);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          for (const y of [0.09, 2.51]) add('box', dark, 0.2, 0.18, 0.2, b.x + sx * (b.w / 2 - 0.09), y, b.z + sz * (b.d / 2 - 0.09), S, false);
          // Door leaves folded back flat against the outside.
          const endSide = b.turned ? sz : sx; if (endSide === b.back) continue;
          if (b.turned) add('box', door, 0.05, 2.3, 1.15, b.x + sx * 1.29, 1.27, b.z + sz * 2.4, S); else add('box', door, 1.15, 2.3, 0.05, b.x + sx * 2.4, 1.27, b.z + sz * 1.29, S);
        }
      } else if (b.kind === 'ramp') {
        const light = once('plank1', () => std(0xc79a63, 0.9)), deep = once('plank2', () => std(0xa87b4a, 0.9)), frame = once('plank3', () => std(0x7a5433, 0.95));
        const tri = new THREE.Shape([new THREE.Vector2(-b.d / 2, 0), new THREE.Vector2(b.d / 2, 0), new THREE.Vector2(b.d / 2, b.h - 0.06)]), wedge = new THREE.ExtrudeGeometry(tri, { depth: b.w - 0.16, bevelEnabled: false });
        const g = new THREE.Group(); g.position.set(b.x, 0, b.z); g.rotation.y = b.ramp > 0 ? -Math.PI / 2 : Math.PI / 2; S.add(g);
        const body = add(wedge, frame, 1, 1, 1, 0, 0, -(b.w - 0.16) / 2, g); body.castShadow = true;
        const deck = new THREE.Group(); deck.position.set(0, b.h / 2 - 0.03, 0); deck.rotation.z = Math.atan2(b.h, b.d); g.add(deck); const len = Math.hypot(b.h, b.d);
        for (let i = 0; i < 5; i++) add('box', i % 2 ? deep : light, len, 0.06, b.w / 5 - 0.015, 0, 0, (i - 2) * b.w / 5, deck);
        for (let i = 1; i < 10; i++) add('box', frame, 0.05, 0.03, b.w - 0.1, -len / 2 + i * len / 10, 0.04, 0, deck, false);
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
    this.scene.add(g); this.swapMaterials(g); return g;
  }

  makeLaser() {
    this.laserMat ||= new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const m = new THREE.Mesh(this.geo.box, this.laserMat); m.visible = false; this.scene.add(m); return m;
  }
  /** A person. Four looks per type; every look is baked once and shared. */
  makeEnemy(e) {
    const D = ENEMIES[e.type], k = D.height / 1.8, boss = !!D.boss, brute = e.type === 'bossBrute', rocketeer = e.type === 'bossRocket', look = boss ? 0 : e.id % 4, heavy = e.type === 'heavy' || (boss && !brute), runner = e.type === 'runner' || brute, sniper = e.type === 'sniper', w = boss ? 1.3 : heavy ? 1.22 : runner ? 0.94 : 1;
    const H = this.human ||= {
      ball: new THREE.SphereGeometry(1, 12, 9), cap: new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.52), limb: new THREE.CylinderGeometry(1, 0.78, 1, 10), tube: new THREE.CylinderGeometry(1, 1, 1, 10),
      torso: new THREE.LatheGeometry([[0, 0], [0.15, 0], [0.158, 0.08], [0.15, 0.2], [0.178, 0.36], [0.185, 0.45], [0.15, 0.53], [0.075, 0.575], [0, 0.58]].map(([x, y]) => new THREE.Vector2(x, y)), 14), tint: {},
    };
    const C = (hex) => (H.tint[hex] ||= new THREE.MeshBasicMaterial({ color: hex }));
    const pick = (...list) => C(list[look % list.length]);
    const skin = pick(0xd9a07a, 0x8d5a3b, 0xe8b893, 0xb67a52), hair = pick(0x2a1c14, 0x14110f, 0x6e4526, 0x3a3330), dark = C(0x24262c), boot = C(0x33271f), metal = C(0x5a5f69), white = C(0xf2ece2);
    const top = brute ? skin : boss ? C(rocketeer ? 0x8a6420 : 0x7d2320) : heavy ? pick(0x4a5140, 0x3f4650) : runner ? pick(0xb8482f, 0xd09a2f, 0x7a3b52, 0x2f7d79) : sniper ? pick(0x5c6338, 0x6a5b3c, 0x4d5a3c, 0x73694a) : pick(0x6b7a4a, 0x8a6a48, 0x4f6478, 0x7a7468), pants = heavy ? C(0x3a3f36) : pick(0x4b4a45, 0x35404f, 0x5a4a38, 0x3d3d42);
    const m = (geo, mat, sx, sy, sz, x, y, z, parent) => this.mesh(H[geo] || this.geo[geo], mat, sx, sy, sz, x, y, z, parent, false);
    const group = (x, y, z, parent) => { const o = new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };
    // Built at 1.8 m, then scaled. The person faces +z, so their right hand is at -x.
    const g = new THREE.Group(), body = group(0, 0, 0, g), HIP = 0.93, SH = 1.42; body.scale.setScalar(k);

    m('torso', top, w, 0.92, 0.66 * w, 0, HIP, 0, body); m('ball', pants, 0.165 * w, 0.12, 0.12 * w, 0, HIP, 0, body); m('tube', dark, 0.17 * w, 0.045, 0.122 * w, 0, HIP + 0.07, 0, body); m('round', metal, 0.05, 0.04, 0.02, 0, HIP + 0.07, 0.124 * w, body);
    m('tube', skin, 0.052, 0.12, 0.052, 0, 1.47, 0, body);
    if (boss) {
      const plate = C(brute ? 0x3a2a22 : rocketeer ? 0x4a4f3a : 0xd0a540);
      for (const x of [-1, 1]) { m('ball', plate, 0.105, 0.07, 0.105, x * 0.215 * w, 1.455, 0, body); if (brute) m('limb', metal, 0.02, 0.09, 0.02, x * 0.24 * w, 1.54, 0, body); }
      if (brute) { const strap = m('round', plate, 0.06, 0.66, 0.02, 0, 1.2, 0.128 * w, body); strap.rotation.z = 0.7; m('round', C(0xb9a88a), 0.3 * w, 0.4, 0.03, 0, 0.8, 0.13 * w, body); }
      else { m('round', C(0x2a2320), 0.4 * w, 0.52, 0.05, 0, 0.72, -0.13 * w, body); for (const x of [-0.12, -0.08, -0.04]) m('round', C(0xe0b84c), 0.028, 0.04, 0.012, x * w, 1.36, 0.155 * w, body); }
    }
    if (brute) { /* bare chest */ } else if (runner) { m('tube', dark, 0.075, 0.05, 0.075, 0, 1.44, 0, body); m('round', white, 0.03, 0.34, 0.015, 0, 1.2, 0.115, body); }
    else {
      const vest = heavy ? C(0x2f332c) : pick(0x4d4636, 0x3b3a34, 0x35393f, 0x54493a);
      m('round', vest, 0.31 * w, 0.36, 0.1, 0, 1.22, 0.095 * w, body); m('round', vest, 0.31 * w, 0.38, 0.1, 0, 1.22, -0.095 * w, body);
      for (const x of [-0.1, 0, 0.1]) m('round', dark, 0.08, 0.12, 0.05, x * w, 1.12, 0.095 * w + 0.055, body);
      for (const x of [-0.11, 0.11]) m('round', vest, 0.06, 0.05, 0.24 * w, x * w, 1.41, 0, body);
      if (!heavy) m('round', pick(0x6d5c3e, 0x4c5540), 0.26, 0.36, 0.14, 0, 1.2, -0.2, body);
    }

    const head = group(0, (D.height - D.headR) / k, 0, body);
    m('ball', skin, 0.112, 0.15, 0.13, 0, 0, 0, head); m('ball', skin, 0.082, 0.07, 0.085, 0, -0.095, 0.035, head); m('ball', skin, 0.019, 0.032, 0.026, 0, -0.018, 0.13, head);
    for (const x of [-1, 1]) {
      m('ball', skin, 0.018, 0.034, 0.025, x * 0.112, -0.01, 0, head); m('ball', white, 0.021, 0.013, 0.012, x * 0.043, 0.022, 0.117, head); m('ball', dark, 0.0095, 0.0115, 0.008, x * 0.043, 0.022, 0.1255, head);
      const brow = m('round', hair, 0.05, 0.013, 0.016, x * 0.045, 0.05, 0.12, head); brow.rotation.z = x * 0.22;
    }
    m('round', C(0x8c4a3e), 0.046, 0.01, 0.012, 0, -0.078, 0.117, head);
    if (brute) {
      m('ball', C(0xe9e4d6), 0.108, 0.142, 0.07, 0, -0.008, 0.082, head); for (const x of [-1, 1]) { m('ball', dark, 0.027, 0.02, 0.014, x * 0.043, 0.024, 0.146, head); m('round', C(0xb02a20), 0.016, 0.07, 0.01, x * 0.043, -0.045, 0.146, head); }
      for (const y of [-0.05, -0.08]) for (const x of [-0.02, 0, 0.02]) m('ball', dark, 0.005, 0.005, 0.006, x, y, 0.148, head); m('tube', dark, 0.116, 0.02, 0.134, 0, 0.03, 0, head);
    } else if (boss && !rocketeer) {
      m('ball', hair, 0.117, 0.13, 0.12, 0, 0.015, -0.03, head); m('round', hair, 0.09, 0.022, 0.022, 0, -0.056, 0.124, head);
      const beret = m('ball', C(0xa3241d), 0.15, 0.055, 0.15, -0.02, 0.115, 0, head); beret.rotation.z = 0.18; m('tube', dark, 0.12, 0.03, 0.137, 0, 0.082, 0, head); m('ball', C(0xe0b84c), 0.022, 0.022, 0.012, 0.05, 0.105, 0.135, head);
    } else if (heavy) {
      if (rocketeer) for (const x of [-1, 1]) { const lens = m('tube', C(0xff9a2a), 0.034, 0.03, 0.034, x * 0.045, 0.022, 0.135, head); lens.rotation.x = Math.PI / 2; }
      m('ball', dark, 0.108, 0.082, 0.115, 0, -0.085, 0.026, head); m('cap', C(0x454b3d), 0.142, 0.155, 0.162, 0, 0.035, -0.008, head); m('tube', C(0x373c31), 0.146, 0.022, 0.166, 0, 0.035, -0.008, head); m('round', dark, 0.2, 0.055, 0.05, 0, 0.1, 0.13, head);
    } else {
      if (look === 1 || look === 3) { m('ball', hair, 0.086, 0.06, 0.082, 0, -0.113, 0.034, head); m('round', hair, 0.062, 0.014, 0.016, 0, -0.058, 0.123, head); }
      if (sniper || (runner && look % 2 === 0)) { const hood = C(top.color.getHex()); m('cap', hood, 0.135, 0.15, 0.15, 0, 0.03, -0.022, head); m('ball', hood, 0.132, 0.17, 0.12, 0, -0.01, -0.045, head); }
      else {
        m('ball', hair, 0.117, 0.135, 0.12, 0, 0.022, -0.026, head); const fringe = m('cap', hair, 0.12, 0.115, 0.138, 0, 0.052, -0.002, head); fringe.rotation.x = -0.14;
        if (runner) m('tube', C(0xc8452f), 0.121, 0.028, 0.137, 0, 0.074, 0, head);
        else if (look === 0) { m('cap', C(0x54593d), 0.128, 0.115, 0.143, 0, 0.062, -0.004, head); m('round', C(0x454a32), 0.17, 0.016, 0.12, 0, 0.066, 0.16, head); }
        else if (look === 1) { m('cap', C(0x7a2f26), 0.127, 0.14, 0.143, 0, 0.05, -0.006, head); m('tube', C(0x64241d), 0.13, 0.04, 0.146, 0, 0.062, -0.006, head); }
        else if (look === 2) m('ball', C(0x9c3b2c), 0.1, 0.07, 0.11, 0, -0.1, 0.032, head);
      }
    }

    const limb = (x, y, z, a, b, r, upper, lower, parent) => {
      const p = group(x, y, z, parent); m('ball', upper, r * 1.08, r * 1.08, r * 1.08, 0, 0, 0, p); m('limb', upper, r, a, r, 0, -a / 2, 0, p);
      const q = group(0, -a, 0, p); m('ball', upper, r * 0.82, r * 0.82, r * 0.82, 0, 0, 0, q); m('limb', lower, r * 0.8, b, r * 0.8, 0, -b / 2, 0, q); return { p, q };
    };
    const legs = [-1, 1].map((x) => {
      const l = limb(x * 0.088 * w, HIP - 0.02, 0, 0.43, 0.4, 0.08 * w, pants, pants, body);
      m('tube', boot, 0.066 * w, 0.17, 0.066 * w, 0, -0.33, 0, l.q); m('round', boot, 0.105 * w, 0.085, 0.26, 0, -0.437, 0.045, l.q); if (!runner) m('round', dark, 0.11 * w, 0.13, 0.05, 0, -0.01, 0.06 * w, l.q); return l;
    });
    // Arms and weapon hang from one shoulder pivot, so aiming is a single rotation.
    const rig = group(0, SH, 0, body), bare = runner || look === 2, A = 0.29, B = 0.27;
    const arms = [-1, 1].map((x) => { const a = limb(x * 0.2 * w, -0.02, 0, A, B, 0.056 * w, top, bare ? skin : top, rig); m('round', bare ? skin : dark, 0.062, 0.09, 0.075, 0, -B - 0.03, 0, a.q); return a; });
    let gun = null, glowAt;
    if (runner) {
      const blade = group(0, -B - 0.04, 0.02, arms[0].q); m('round', C(0x4a3020), 0.034, 0.045, 0.15, 0, 0, 0.01, blade); m('box', C(0xc9d1d8), 0.012, 0.068, 0.42, 0, 0.008, 0.29, blade); m('box', C(0x8a9299), 0.014, 0.018, 0.42, 0, 0.044, 0.29, blade);
      glowAt = this.sprite(0xfff2d0, 0.01, blade, 0, 0, 0.45); if (brute) blade.scale.set(1.7, 1.7, 1.45);
      gun = blade;
    } else {
      gun = group(-0.09, -0.05, 0.1, rig); const L = heavy ? 1.15 : 1, wood = C(0x7a4a2a);
      m('round', dark, 0.055 * L, 0.085 * L, 0.3, 0, 0, 0.17, gun); m('round', heavy ? dark : wood, 0.045, 0.09, 0.19, 0, -0.015, -0.04, gun); m('round', heavy ? metal : wood, 0.05 * L, 0.055 * L, 0.2, 0, 0.005, 0.4, gun);
      const barrel = m('tube', metal, 0.013 * L, 0.26, 0.013 * L, 0, 0.012, 0.6, gun); barrel.rotation.x = Math.PI / 2; m('box', dark, 0.01, 0.04, 0.012, 0, 0.04, 0.68, gun);
      const grip = m('round', dark, 0.036, 0.1, 0.045, 0, -0.08, 0.09, gun); grip.rotation.x = 0.3;
      if (rocketeer) { const T = C(0x59633f); for (const [r, l, z, c] of [[0.062, 0.95, 0.25, T], [0.078, 0.08, -0.24, dark], [0.075, 0.14, 0.78, C(0xb8402c)]]) { const t = m('tube', c, r, l, r, 0, 0.06, z, gun); t.rotation.x = Math.PI / 2; } }
      if (sniper) { const long = m('tube', metal, 0.014, 0.4, 0.014, 0, 0.012, 0.88, gun); long.rotation.x = Math.PI / 2; const scope = m('tube', dark, 0.026, 0.24, 0.026, 0, 0.085, 0.14, gun); scope.rotation.x = Math.PI / 2; }
      if (heavy) { const drum = m('tube', C(0x3c4234), 0.085, 0.07, 0.085, 0, -0.1, 0.22, gun); drum.rotation.z = Math.PI / 2; } else { const mag = m('round', metal, 0.035, 0.17, 0.06, 0, -0.11, 0.23, gun); mag.rotation.x = -0.25; }
      glowAt = this.sprite(0xffc070, 0.01, gun, 0, sniper ? 0.085 : 0.012, sniper ? 0.3 : 0.76);
      // Two-bone reach: put each palm on the weapon with the elbow dropped outward.
      const reach = (arm, side, tx, ty, tz) => {
        const S = arm.p.position, d = V(tx, ty, tz).sub(S), len = Math.min(d.length(), A + B - 0.005), n = d.clone().normalize(), along = (A * A - B * B + len * len) / (2 * len);
        const pole = V(side * 0.6, -1, -0.1); pole.addScaledVector(n, -pole.dot(n)).normalize();
        const elbow = n.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, A * A - along * along))), down = V(0, -1, 0);
        arm.p.quaternion.setFromUnitVectors(down, elbow.clone().normalize());
        arm.q.quaternion.setFromUnitVectors(down, n.clone().multiplyScalar(len).sub(elbow).normalize().applyQuaternion(arm.p.quaternion.clone().invert()));
      };
      reach(arms[0], -1, -0.1, -0.13, 0.17); reach(arms[1], 1, -0.07, -0.08, 0.43);
    }

    // Each moving part becomes one vertex-coloured mesh; its geometry is shared by everyone with this look.
    const parts = [body, head, ...legs.flatMap((l) => [l.p, l.q]), ...arms.flatMap((l) => [l.p, l.q]), gun];
    this.baked ||= {}; const bank = (this.baked[e.type + look] ||= []);
    const paint = QUALITY[this.quality].cheap ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    parts.forEach((part, i) => {
      const solid = part.children.filter((o) => o.isMesh);
      bank[i] ||= mergeGeometries(solid.map((o) => {
        o.updateMatrix(); const q = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix), n = q.attributes.position.count, c = o.material.color, a = new Float32Array(n * 3);
        for (let j = 0; j < n; j++) { a[j * 3] = c.r; a[j * 3 + 1] = c.g; a[j * 3 + 2] = c.b; }
        q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q;
      }));
      part.remove(...solid); const one = new THREE.Mesh(bank[i], paint); one.receiveShadow = true; part.add(one);
    });
    this.blobGeo ||= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.blobMat ||= new THREE.MeshBasicMaterial({ map: this.glow, color: 0x140c10, transparent: true, opacity: 0.6, depthWrite: false });
    const blob = new THREE.Mesh(this.blobGeo, this.blobMat); blob.scale.setScalar(D.radius * 3.6); blob.position.y = 0.02; g.add(blob);
    this.scene.add(g);
    const v = { g, body, head, legs, arms, rig, skin: paint, glow: glowAt, laser: sniper || D.charge ? this.makeLaser() : null, blob, k, walk: Math.random() * 6, aim: 0, type: e.type };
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
    make('knife', [0, 0, -0.3], (m, g) => {
      const edge = std(0xdfe5ea, 0.25, 0.7); m('round', dark, 0.034, 0.042, 0.14, 0, 0, 0.02); m('round', steel, 0.075, 0.03, 0.02, 0, 0, -0.06); m('box', steel, 0.009, 0.046, 0.2, 0, 0.004, -0.17); m('box', edge, 0.005, 0.016, 0.2, 0, -0.024, -0.17);
      const tip = m('box', steel, 0.0088, 0.036, 0.036, 0, 0.0, -0.268); tip.rotation.x = Math.PI / 4; hand(g, 0.004, -0.012, 0.03, 0.15, 0.05);
    });
    make('rpg', [0, 0, -0.75], (m, g) => {
      const olive = std(0x59633f, 0.7), red = std(0xb8402c, 0.5); barrel(m, olive, 0.05, 0.95, 0, 0.02); barrel(m, wood, 0.058, 0.3, 0, 0.12); barrel(m, dark, 0.066, 0.07, 0, 0.5); barrel(m, dark, 0.056, 0.05, 0, -0.45);
      m('round', dark, 0.04, 0.14, 0.055, 0, -0.11, -0.06).rotation.x = -0.25; m('round', dark, 0.04, 0.12, 0.05, 0, -0.1, -0.3); m('box', dark, 0.012, 0.09, 0.014, 0, 0.085, -0.36); m('box', dark, 0.03, 0.05, 0.02, 0, 0.075, -0.05);
      g.round = new THREE.Group(); g.add(g.round); const add = (...a) => this.mesh(...a, g.round, false);
      add('tube', olive, 0.028, 0.14, 0.028, 0, 0, -0.54).rotation.x = Math.PI / 2; add(new THREE.CylinderGeometry(0.02, 1, 1, 14), red, 0.066, 0.17, 0.066, 0, 0, -0.7).rotation.x = -Math.PI / 2; add(new THREE.CylinderGeometry(1, 0.45, 1, 14), olive, 0.066, 0.06, 0.066, 0, 0, -0.59).rotation.x = -Math.PI / 2;
      hand(g, 0.01, -0.12, -0.03, 0.35, 0.1); g.left = hand(g, -0.02, -0.1, -0.29, 0.5, -0.5);
    });
    make('sniper', [0, 0.02, -1.02], (m, g) => {
      const green = std(0x55603f, 0.75);
      m('round', green, 0.065, 0.085, 0.62, 0, -0.01, -0.12); m('round', green, 0.055, 0.11, 0.26, 0, -0.035, 0.27); barrel(m, dark, 0.014, 0.56, 0.02, -0.7); barrel(m, dark, 0.022, 0.09, 0.02, -0.98); m('round', dark, 0.045, 0.09, 0.09, 0, -0.08, -0.06);
      barrel(m, dark, 0.02, 0.26, 0.095, -0.04); barrel(m, dark, 0.03, 0.08, 0.095, -0.19); barrel(m, dark, 0.026, 0.05, 0.095, 0.1); for (const z of [-0.1, 0.03]) m('box', steel, 0.02, 0.04, 0.02, 0, 0.055, z);
      g.bolt = m('round', steel, 0.05, 0.016, 0.016, 0.045, 0.02, 0.05); m('round', green, 0.045, 0.12, 0.06, 0, -0.1, 0.12).rotation.x = -0.35; hand(g, 0.01, -0.11, 0.13, 0.35, 0.1); g.left = hand(g, -0.02, -0.06, -0.36, 0.5, -0.5);
    });
    this.sightY = { sniper: 0.095, rifle: 0.087, shotgun: 0.068, knife: 0, rpg: 0.13 };
    this.current = 'rifle';
  }

  resize() {
    const w = innerWidth || 1, h = innerHeight || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY[this.quality].ratio * (this.touch ? 1.6 : 1), Math.sqrt(QUALITY[this.quality].pixels / (w * h))) * this.scale); this.renderer.setSize(w, h, false); this.camera.aspect = this.gunCam.aspect = w / h; this.gunCam.updateProjectionMatrix();
  }
  vfov(horizontal) { return 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(horizontal) / 2) / (16 / 9)); }
  scoped(game) { return !!game.def.scope && game.player.ads > 0.8; }
  /** Mouse scale while aiming, so targets track at the same on-screen speed. */
  aimScale(game) { return Math.tan(this.fovNow(game) / 2) / Math.tan(this.vfov(this.hipFov) / 2); }
  fovNow(game) {
    const hip = this.vfov(this.hipFov), a = game.player.ads, ads = THREE.MathUtils.degToRad(WEAPONS[game.weapon].adsFov) * 0.85;
    return hip + (Math.min(ads, hip) - hip) * a;
  }

  clear() {
    for (const v of this.enemies.values()) this.freeEnemy(v); this.enemies.clear();
    for (const map of [this.shots, this.pickups, this.barrels, this.grenades, this.rockets]) { for (const v of map.values()) this.free(v); map.clear(); }
    for (const d of this.dying) this.freeEnemy(d); this.dying = []; this.trauma = 0; this.holes.count = 0; this.holeNext = 0; this.current = null;
  }
  free(o) { this.scene.remove(o); o.traverse((m) => { if (m.isSprite) m.material.dispose(); }); }
  freeEnemy(v) { if (v.laser) this.scene.remove(v.laser); v.skin.dispose(); this.free(v.g); }

  onEvent(e, game) {
    const cam = this.camera;
    if (e.type === 'fire') {
      const w = WEAPONS[e.weapon], g = this.guns[e.weapon]; this.kick = Math.min(1.4, this.kick + (e.weapon === 'rifle' ? 0.5 : 1)); this.trauma = Math.min(1, this.trauma + w.shake); this.muzzleT = 0.045;
      g.fire.scale.setScalar((e.weapon === 'shotgun' || e.weapon === 'sniper' ? 0.7 : 0.42) * (0.8 + Math.random() * 0.4)); g.fire.material.rotation = Math.random() * 6;
      const from = V(0.16 * (1 - game.player.ads), -0.12, -0.8).applyEuler(cam.rotation).add(cam.position);
      e.rays.forEach((r, i) => {
        const to = V(r.at.x, r.at.y, r.at.z), len = from.distanceTo(to);
        if (len > 2) this.tracer(from, to, w.scope ? 0.16 : 0.06, 0.018);
        if (r.kind === 'world') {
          this.burst(r.at, e.rays.length > 1 ? 3 : 6, r.solid === 'ground' ? 0xb8a796 : 0xffc777, 3.5, 0.035, 0.4); if (i < 3) this.puff(r.at, 0xc9a58a, 0.35, 0.3, 2, 0.35);
          if (r.solid?.kind !== 'barrel') this.hole(r.at, r.dir, r.solid);
        }
      });
    } else if (e.type === 'hit') { this.burst(e.at, e.head ? 9 : 5, e.head ? 0xffe27a : 0xd8c2a4, 3, 0.03, 0.35); this.puff(e.at, 0xe8c8a0, e.head ? 0.6 : 0.4, 0.15, 1.6, 0.6); }
    else if (e.type === 'kill') {
      const v = this.enemies.get(e.enemy.id), at = { x: e.enemy.x, y: e.enemy.y + ENEMIES[e.enemy.type].height * 0.6, z: e.enemy.z }, big = e.enemy.type === 'heavy' || !!ENEMIES[e.enemy.type].boss;
      this.burst(at, big ? 18 : 10, 0xcdb79c, 3, 0.04, 0.6, 1.5); this.puff(at, 0xd8bb98, big ? 1.8 : 1.2, 0.35, 1.7, 0.4);
      if (v) { this.enemies.delete(e.enemy.id); if (v.laser) v.laser.visible = false; v.t = 0; v.spin = Math.random() < 0.5 ? -1 : 1; v.glow.visible = false; this.dying.push(v); }
      if (big) this.trauma = Math.min(1, this.trauma + 0.35);
    } else if (e.type === 'explode') {
      this.burst(e, 46, 0xff9a3c, 11, 0.12, 0.9, 4); this.burst(e, 24, e.barrel ? 0x5a1c14 : 0x6b6259, 9, 0.14, 1.1, 5);
      this.puff({ ...e, y: 1 }, 0xfff0c0, 5, 0.18, 1.5); this.puff({ ...e, y: 1.2 }, 0xff7a2a, 7, 0.45, 1.5, 0.9); for (let i = 0; i < 5; i++) this.puff({ x: e.x + Math.random() * 3 - 1.5, y: 1 + Math.random() * 2, z: e.z + Math.random() * 3 - 1.5 }, 0xa05038, 3, 0.7 + Math.random() * 0.4, 2, 0.4);
      this.boom.position.set(e.x, 1.6, e.z); this.boomT = 0.4; const d = Math.hypot(e.x - game.player.x, e.z - game.player.z); this.trauma = Math.min(1, this.trauma + Math.max(0.15, 1 - d / 18));
    } else if (e.type === 'hurt') this.trauma = Math.min(1, this.trauma + 0.35);
    else if (e.type === 'slam') { this.trauma = Math.min(1, this.trauma + 0.5); this.burst(e, 24, 0xb8a796, 5, 0.09, 0.8, 2.5); }
    else if (e.type === 'rage') { this.trauma = Math.min(1, this.trauma + 0.4); this.puff({ x: e.x, y: 1.4, z: e.z }, 0xff4a2a, 4, 0.5, 1.6); }
    else if (e.type === 'slash') { if (e.wall) this.burst(e.wall, 5, 0xffd890, 2.5, 0.025, 0.3); if (e.hit) this.trauma = Math.min(1, this.trauma + 0.15); }
    else if (e.type === 'launch') { this.kick = 1.3; this.muzzleT = 0.06; this.trauma = Math.min(1, this.trauma + WEAPONS.rpg.shake); this.guns.rpg.fire.scale.setScalar(0.8); const f = V(0, 0, 0.9).applyEuler(cam.rotation).add(cam.position); this.burst(f, 12, 0xb9aca0, 2.5, 0.1, 0.8, 0.5); }
    else if (e.type === 'throw') this.swap = 0.75;
    else if (e.type === 'snipe') { this.tracer(V(e.x, e.y, e.z), V(e.at.x, e.at.y, e.at.z), 0.14, 0.035); this.puff(e, 0xffd090, 1.4, 0.1, 1.2); this.burst(e.at, 6, 0xffc777, 3, 0.04, 0.4); }
    else if (e.type === 'land') this.landDip = Math.min(0.12, e.speed * 0.012);
    else if (e.type === 'shotHit') { this.burst(e, 5, 0xffa050, 3, 0.04, 0.3); this.puff(e, 0xff8040, 0.6, 0.15); }
    else if (e.type === 'enemyFire') this.puff(e, 0xffa050, e.heavy ? 1.3 : 0.9, 0.09, 1.2);
    else if (e.type === 'spawn') this.burst({ x: e.x, y: 0.1, z: e.z }, 8, 0xb8a796, 2.5, 0.05, 0.9, 1.5);
    else if (e.type === 'pickup') this.burst({ x: game.player.x, y: game.player.y + 0.8, z: game.player.z }, 10, e.kind === 'health' ? 0x7be0a0 : 0xffd34d, 2.5, 0.04, 0.6, 2);
  }
  tracer(from, to, life, width) {
    const t = this.tracers[this.tn = ((this.tn || 0) + 1) % this.tracers.length]; t.life = t.max = life; t.m.visible = true;
    t.m.position.lerpVectors(from, to, 0.5); t.m.lookAt(to); t.m.scale.set(width, width, from.distanceTo(to));
  }
  hole(at, dir, s) {
    const n = V(0, 1, 0);
    if (s !== 'ground' && s) { const d = [[Math.abs(at.x - s.x0), -1, 0, 0], [Math.abs(at.x - s.x1), 1, 0, 0], [Math.abs(at.z - s.z0), 0, 0, -1], [Math.abs(at.z - s.z1), 0, 0, 1], [Math.abs(at.y - topAt(s, at.x, at.z)), 0, 1, s.ramp ? -s.ramp * s.h / s.d : 0], [s.y0 > 0 ? Math.abs(at.y - s.y0) : 9, 0, -1, 0]].sort((a, b) => a[0] - b[0])[0]; n.set(d[1], d[2], d[3]).normalize(); }
    const o = this.dummy; o.position.set(at.x, at.y, at.z).addScaledVector(n, 0.012); o.lookAt(o.position.clone().add(n)); o.scale.setScalar(0.8 + Math.random() * 0.5); o.updateMatrix();
    this.holes.setMatrixAt(this.holeNext, o.matrix); this.holeNext = (this.holeNext + 1) % 90; this.holes.count = Math.max(this.holes.count, this.holeNext || 90); this.holes.instanceMatrix.needsUpdate = true;
  }

  /** dt is 0 while paused; real is always wall time. */
  update(game, dt, menu) {
    this.t += dt; const p = game.player, cam = this.camera, t = this.t;
    this.syncBarrels(game); this.syncEnemies(game, dt); this.syncShots(game); this.syncGrenades(game, t); this.syncRockets(game, dt); this.syncPickups(game, t); this.updateEffects(dt);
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
    cam.updateProjectionMatrix();
    this.updateGun(game, dt);
    this.muzzleT = Math.max(0, (this.muzzleT || 0) - dt); this.flash.position.copy(cam.position); this.flash.intensity = this.gunFlash.intensity = this.muzzleT > 0 ? 9 : 0;
    this.boomT = Math.max(0, (this.boomT || 0) - dt); this.boom.intensity = this.boomT * 700;
    const r = this.renderer; r.info.autoReset = false; r.info.reset(); r.clear(); r.render(this.scene, cam);
    this.calls = r.info.render.calls;
    if (!menu && !game.over && !this.scoped(game)) { r.clearDepth(); r.render(this.gunScene, this.gunCam); }
  }
  /** Compile every shader up front, so the first shot or enemy does not stutter. */
  warm() {
    for (const type in ENEMIES) for (let id = 0; id < 4; id++) this.freeEnemy(this.makeEnemy({ type, id }));
    for (const k in this.guns) this.guns[k].visible = true; this.renderer.compile(this.scene, this.camera); this.renderer.compile(this.gunScene, this.gunCam); for (const k in this.guns) this.guns[k].visible = k === this.current; }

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
    if (g.bolt) { const s = (game.time - game.lastShot - 0.35) / 0.55; g.bolt.position.z = 0.05 + (s > 0 && s < 1 ? Math.sin(s * Math.PI) * 0.08 : 0); }
    if (g.round) g.round.visible = game.gun.mag > 0 || rel > 0.55;
    if (id === 'knife') { // draw back a little, then sweep across the view
      const s = Math.min(1, (game.time - game.lastShot) / 0.34), a = s < 1 ? Math.sin(s * Math.PI) : 0;
      g.position.x += 0.06 - a * 0.26; g.position.y += 0.03 + a * 0.1; g.position.z += 0.06 - a * 0.24; g.rotation.y += 0.25 + a * 0.75; g.rotation.x += 0.35 - a * 0.45; g.rotation.z += -0.25 + a * 1.1;
    }
    g.fire.visible = this.muzzleT > 0;
  }

  syncBarrels(game) {
    for (const b of game.barrels) if (!this.barrels.has(b)) { this.barrels.set(b, this.makeBarrel(b)); this.renderer.shadowMap.needsUpdate = true; }
    for (const [b, g] of this.barrels) if (!game.barrels.includes(b)) { this.free(g); this.barrels.delete(b); this.renderer.shadowMap.needsUpdate = true; }
  }
  syncEnemies(game, dt) {
    for (const e of game.enemies) {
      let v = this.enemies.get(e.id); if (!v) this.enemies.set(e.id, v = this.makeEnemy(e));
      // New arrivals drop in from the top of the wall.
      const rise = e.state === 'spawn' ? 1 - Math.max(0, e.t) / 0.8 : 1, air = rise < 0.75 ? 1 - (rise / 0.75) ** 2 : 0;
      v.g.position.set(e.x, e.y, e.z); v.g.rotation.y = e.yaw; v.blob.scale.setScalar(ENEMIES[e.type].radius * (3.6 - air * 2));
      const D = ENEMIES[e.type], amt = Math.min(1, e.moving / D.speed); v.amt = (v.amt || 0) + (amt - (v.amt || 0)) * Math.min(1, dt * 10); v.walk += e.moving * dt * (D.melee ? 2.3 : 3.1) / v.k;
      const s = Math.sin(v.walk), sw = (D.melee ? 0.95 : 0.6) * v.amt, ease = Math.min(1, dt * 14);
      const crouch = air > 0 ? 0.5 : rise < 1 ? Math.sin((1 - rise) * 4 * Math.PI) * 0.7 : 0;
      v.legs.forEach((l, i) => { const a = i ? -1 : 1; l.p.rotation.x = -s * a * sw - crouch; l.q.rotation.x = 0.08 + Math.max(0, Math.cos(v.walk) * a) * sw * 1.5 + crouch * 1.7; });
      v.body.position.y = air * 4 + Math.abs(Math.cos(v.walk)) * 0.045 * v.amt - crouch * 0.18;
      const wind = e.state === 'windup' ? 1 - Math.max(0, e.t) / e.windup : 0, hot = e.state === 'windup' || e.state === 'burst' || e.state === 'aim' || e.state === 'charge';
      v.body.rotation.y = s * 0.08 * v.amt; v.head.rotation.y = -v.body.rotation.y;
      if (D.melee) {
        const struck = e.state === 'move' && e.cool > 0.55 && e.t <= 0 && v.aim > 0.5; v.body.rotation.x = 0.2 * v.amt - wind * 0.15; v.head.rotation.x = -0.15 * v.amt;
        if (hot) v.aim = 1; else if (e.cool < 0.55) v.aim = 0;
        const R = v.arms[0], L = v.arms[1];
        R.p.rotation.x += ((hot ? -2.7 : struck ? -0.35 : s * sw * 0.9 - 0.15) - R.p.rotation.x) * Math.min(1, dt * (struck ? 28 : 14)); R.q.rotation.x += ((hot ? -0.9 : struck ? -0.15 : -1.1) - R.q.rotation.x) * ease;
        L.p.rotation.x += (-s * sw * 0.9 - 0.15 - L.p.rotation.x) * ease; L.q.rotation.x = -1.2; R.p.rotation.z = -0.12; L.p.rotation.z = 0.12;
        v.glow.scale.setScalar(hot ? 0.15 + Math.sin(wind * Math.PI) * 0.6 : 0.01);
      } else {
        // Low ready while moving; raising the weapon to the eye is the warning before a shot.
        v.aim += ((hot ? 1 : e.seen > 0.2 ? 0.55 : 0) - v.aim) * ease; v.rig.rotation.x = 0.62 * (1 - v.aim) + s * 0.03 * v.amt; v.rig.position.y = 1.42 + v.aim * 0.05; v.body.rotation.x = 0.06 * v.amt + v.aim * 0.05;
        v.head.rotation.x = hot ? 0.08 : 0; v.head.rotation.z = hot ? 0.12 : 0; v.glow.scale.setScalar(hot ? 0.12 + wind * 0.5 : 0.01);
      }
      v.skin.color.setHex(e.rage ? 0xff9c84 : 0xffffff);
      if (e.state === 'stun') { v.body.rotation.x = 0.55 + Math.sin(this.t * 7) * 0.06; v.body.rotation.z = Math.sin(this.t * 5) * 0.1; v.head.rotation.x = 0.3; v.arms.forEach((a) => { a.p.rotation.x = -0.6; a.q.rotation.x = -0.2; }); } else v.body.rotation.z = 0;
      if (v.laser && D.charge) { // the lane it is about to run down
        const on = v.laser.visible = e.state === 'aim';
        if (on) { const L = D.charge.speed * D.charge.time; v.laser.position.set(e.x + Math.sin(e.yaw) * L / 2, e.y + 0.05, e.z + Math.cos(e.yaw) * L / 2); v.laser.rotation.set(0, e.yaw, 0); v.laser.scale.set(e.t < D.charge.lock ? 1.6 : 0.9, 0.02, L); }
      } else if (v.laser) {
        const on = v.laser.visible = e.state === 'windup' && !!e.aimAt;
        if (on) { const locked = e.t < D.lock, a = V(e.x + Math.sin(e.yaw) * 0.6, e.y + 1.44, e.z + Math.cos(e.yaw) * 0.6), b = V(e.aimAt.x, e.aimAt.y, e.aimAt.z), n = b.clone().sub(a).normalize(); const L = a.distanceTo(b) + (locked ? 3 : 0); v.laser.position.copy(a).addScaledVector(n, L / 2); v.laser.lookAt(b.addScaledVector(n, 5)); const w = locked ? 0.035 : 0.014; v.laser.scale.set(w, w, L); v.glow.scale.setScalar(locked ? 1.6 : 0.5 + wind * 0.7); }
      }
      v.skin.emissive.setHex(e.flash > 0 ? 0xff5a3a : 0); v.skin.emissiveIntensity = e.flash * 6;
    }
    this.dying = this.dying.filter((v) => {
      v.t += dt; const f = Math.min(1, v.t / 0.45); v.body.rotation.x = -f * f * 1.5; v.body.rotation.z = f * 0.25 * v.spin; v.body.position.y = 0.12 * f * v.k; v.head.rotation.x = -0.3 * f; v.blob.visible = false;
      v.legs.forEach((l, i) => { l.p.rotation.x = -(i ? 0.5 : 0.15) * Math.sin(f * 2.2); l.q.rotation.x = (i ? 1 : 0.4) * f; }); if (ENEMIES[v.type].melee) v.arms.forEach((a, i) => { a.p.rotation.x = -1.2 * f; a.p.rotation.z = (i ? 1 : -1) * 0.9 * f; }); else v.rig.rotation.x = 0.5 * f;
      v.skin.emissiveIntensity = 0;
      if (v.t > 1.6) v.g.position.y -= dt * 0.8; if (v.t < 2.5) return true;
      this.freeEnemy(v); return false;
    });
  }
  syncShots(game) {
    const live = new Set();
    for (const s of game.shots) { live.add(s.id); let m = this.shots.get(s.id); if (!m) { const h = s.r > 0.12 ? 1 : 0; m = new THREE.Mesh(this.geo.ball, this.shotMat[h]); m.scale.set(s.r * 0.35, s.r * 0.35, s.r * 4.5); m.lookAt(s.vx, s.vy, s.vz); this.sprite(0xff8a3a, 10, m); this.scene.add(m); this.shots.set(s.id, m); } m.position.set(s.x, s.y, s.z); }
    for (const [id, m] of this.shots) if (!live.has(id)) { this.free(m); this.shots.delete(id); }
  }
  syncRockets(game, dt) {
    for (const k of game.rockets) {
      let g = this.rockets.get(k.id);
      if (!g) {
        g = new THREE.Group(); this.rocketMats ||= [std(0x59633f, 0.7), std(0xb8402c, 0.5)]; const m = (...a) => this.mesh(...a, g, false);
        m('tube', this.rocketMats[0], 0.035, 0.4, 0.035, 0, 0, 0).rotation.x = Math.PI / 2; m('ball', this.rocketMats[1], 0.065, 0.065, 0.14, 0, 0, 0.24); m('box', this.rocketMats[0], 0.2, 0.01, 0.09, 0, 0, -0.18); m('box', this.rocketMats[0], 0.01, 0.2, 0.09, 0, 0, -0.18);
        this.sprite(0xffa040, 1.3, g, 0, 0, -0.3); this.swapMaterials(g); g.lookAt(k.dx, k.dy, k.dz); this.scene.add(g); this.rockets.set(k.id, g);
      }
      // Drawn leaving the tube, then easing onto the true line of flight.
      const o = k.foe ? 0 : Math.max(0, 1 - k.age * 5), yaw = game.player.yaw; g.position.set(k.x + Math.cos(yaw) * 0.18 * o, k.y - 0.16 * o, k.z - Math.sin(yaw) * 0.18 * o);
      if (dt > 0) { const tail = { x: g.position.x - k.dx * 0.4, y: g.position.y - k.dy * 0.4, z: g.position.z - k.dz * 0.4 }; this.burst(tail, 2, 0xb9aca0, 0.5, 0.09, 0.8, 0.5); this.burst(tail, 1, 0xffb050, 0.8, 0.06, 0.25, 0); }
    }
    for (const [id, g] of this.rockets) if (!game.rockets.some((k) => k.id === id)) { this.free(g); this.rockets.delete(id); }
  }
  syncGrenades(game, t) {
    for (const n of game.thrown) {
      let g = this.grenades.get(n.id);
      if (!g) {
        g = new THREE.Group(); this.nadeMats ||= [std(0x4c5a34, 0.7), std(0xc9ced4, 0.4)];
        this.mesh('ball', this.nadeMats[0], 0.085, 0.11, 0.085, 0, 0, 0, g, false); this.mesh('tube', this.nadeMats[1], 0.03, 0.05, 0.03, 0, 0.12, 0, g, false); this.mesh('box', this.nadeMats[1], 0.02, 0.11, 0.03, 0.05, 0.08, 0, g, false);
        g.glow = this.sprite(0xff4020, 0.5, g); this.swapMaterials(g); this.scene.add(g); this.grenades.set(n.id, g);
      }
      const v = Math.hypot(n.vx, n.vz); g.position.set(n.x, n.y, n.z); g.rotation.x += v * 0.03; g.rotation.z += v * 0.02; g.glow.visible = Math.sin(t * (n.fuse < 0.8 ? 45 : 18)) > 0;
    }
    for (const [id, g] of this.grenades) if (!game.thrown.some((n) => n.id === id)) { this.free(g); this.grenades.delete(id); }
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
        this.sprite(good ? 0x4fe08f : 0xffc040, 1.8, g, 0, 0, 0, 0.45); this.scene.add(g); this.swapMaterials(g); this.pickups.set(k.id, g);
      }
      g.position.set(k.x, k.y + 0.6 + Math.sin(t * 2.4 + k.id) * 0.08, k.z); g.rotation.y = t * 1.4; g.visible = k.life > 6 || Math.sin(t * 14) > -0.3;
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
    for (const t of this.tracers) if (t.m.visible) { t.life -= dt; t.m.material.opacity = Math.max(0, t.life / t.max) * 0.7; t.m.visible = t.life > 0; }
    for (const p of this.puffs) if (p.life > 0) { p.life -= dt; const k = 1 - Math.max(0, p.life) / p.max; p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * k)); p.s.material.opacity = (1 - k) * p.opacity; p.s.visible = p.life > 0; }
  }
}
