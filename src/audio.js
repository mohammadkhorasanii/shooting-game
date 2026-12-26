// Every sound is synthesised, so the game ships no audio files.
export class Sound {
  constructor() { this.volume = 0.7; this.ctx = null; }
  start() { // call from a user gesture
    if (this.ctx) { this.ctx.resume?.().catch(() => {}); return; }
    try {
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = c.createGain(); this.master.gain.value = this.volume;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; this.master.connect(comp).connect(c.destination);
      const n = this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const wind = c.createBufferSource(); wind.buffer = n; wind.loop = true; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; const g = c.createGain(); g.gain.value = 0.07; wind.connect(f).connect(g).connect(this.master); wind.start();
    } catch { this.ctx = null; }
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  out(pan) { const p = this.ctx.createStereoPanner?.(); if (!p) return this.master; p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(this.master); return p; }
  noise(gain, len, from, to, { type = 'lowpass', pan = 0, delay = 0, q = 0.8 } = {}) {
    const c = this.ctx; if (!c || gain < 0.004) return; const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(this.out(pan)); s.start(t, Math.random()); s.stop(t + len);
  }
  tone(gain, len, from, to, { type = 'sine', pan = 0, delay = 0 } = {}) {
    const c = this.ctx; if (!c || gain < 0.004) return; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(this.out(pan)); o.start(t); o.stop(t + len);
  }
  onEvent(e, game) {
    if (!this.ctx) return;
    const p = game.player; let v = 1, pan = 0;
    if (e.x !== undefined) { const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz) || 1; v = 1 / (1 + d * 0.1); pan = (dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw)) / d * 0.8; }
    const at = { pan };
    switch (e.type) {
      case 'fire': { const r = 0.94 + Math.random() * 0.12;
        if (e.weapon === 'rifle') { this.noise(0.5, 0.16, 5200 * r, 500); this.tone(0.5, 0.1, 170 * r, 50, { type: 'triangle' }); }
        else if (e.weapon === 'shotgun') { this.noise(0.9, 0.4, 3600 * r, 180); this.tone(0.9, 0.24, 120, 34, { type: 'triangle' }); this.noise(0.18, 0.07, 2600, 1800, { type: 'bandpass', delay: 0.28 }); this.noise(0.2, 0.07, 1800, 2600, { type: 'bandpass', delay: 0.42 }); }
        else if (e.weapon === 'sniper') { this.noise(1, 0.7, 6500, 120); this.tone(1, 0.3, 150, 30, { type: 'triangle' }); this.noise(0.22, 0.06, 2400, 1500, { type: 'bandpass', delay: 0.45 }); this.noise(0.26, 0.06, 1500, 2700, { type: 'bandpass', delay: 0.75 }); }
        break; }
      case 'hit': if (!e.dead) this.tone(e.head ? 0.3 : 0.16, 0.07, e.head ? 1900 : 1100, e.head ? 1500 : 800, { type: 'square' }); break;
      case 'kill': this.tone(0.22, 0.1, 700, 700, { type: 'triangle' }); this.tone(0.22, 0.16, e.head ? 1400 : 1050, e.head ? 1400 : 1050, { type: 'triangle', delay: 0.07 }); this.noise(0.3, 0.35, 1800, 200); break;
      case 'explode': this.noise(1.1 * Math.min(1, v * 1.6), 1.1, 2400, 60, at); this.tone(1 * Math.min(1, v * 1.6), 0.7, 95, 24, at); break;
      case 'enemyFire': this.noise(0.6 * v, 0.2, e.heavy ? 2600 : 3800, 300, at); this.tone(0.4 * v, 0.1, e.heavy ? 110 : 150, 45, { type: 'triangle', pan }); break;
      case 'boss': [98, 98, 131, 92].forEach((f, i) => this.tone(0.34, 0.7, f, f * 0.98, { type: 'sawtooth', delay: i * 0.32 })); this.noise(0.5, 1.2, 300, 60); break;
      case 'rage': this.tone(0.5, 0.9, 190, 60, { type: 'sawtooth', pan }); this.noise(0.6, 0.8, 1400, 200, at); break;
      case 'charge': this.noise(0.7 * v + 0.1, 0.9, 300, 1500, { pan }); break;
      case 'slam': this.noise(0.9 * v + 0.1, 0.5, 900, 50, at); this.tone(0.7, 0.4, 80, 28, at); break;
      case 'slash': this.noise(0.35, 0.14, 1400, 5200, { type: 'bandpass' }); if (e.hit) this.noise(0.5, 0.1, 900, 200, { delay: 0.05 }); else if (e.wall) this.tone(0.2, 0.12, 2600, 1700, { type: 'triangle', delay: 0.05 }); break;
      case 'launch': this.noise(0.9, 0.9, 900, 3600, { type: 'bandpass', q: 0.5 }); this.tone(0.9, 0.3, 110, 32, { type: 'triangle' }); break;
      case 'snipe': this.noise(0.9 * v + 0.2, 0.6, 5000, 140, at); this.tone(0.5, 0.2, 130, 34, { type: 'triangle', pan }); break;
      case 'throw': this.noise(0.25, 0.16, 700, 1900, { type: 'bandpass' }); this.tone(0.1, 0.05, 2400, 2100, { type: 'square' }); break;
      case 'bounce': this.tone(0.3 * v, 0.06, 900, 500, { type: 'triangle', pan }); break;
      case 'windup': if (e.sniper) this.tone(0.2, 1.2, 420, 1300, { pan }); else if (e.melee) this.noise(0.4 * v, 0.22, 1800, 4200, { type: 'bandpass', pan, q: 4 }); else { this.noise(0.6 * v, 0.05, 2600, 1500, { type: 'bandpass', pan }); this.noise(0.6 * v, 0.06, 1700, 2900, { type: 'bandpass', pan, delay: 0.13 }); } break;
      case 'melee': this.noise(0.5 * v, 0.16, 900, 3800, { type: 'bandpass', pan }); break;
      case 'spawn': this.noise(0.6 * v, 0.16, 420, 80, { pan, delay: 0.55 }); break;
      case 'hurt': this.noise(0.5, 0.18, 900, 120); this.tone(0.4, 0.16, 180, 70, { type: 'square' }); break;
      case 'reload': this.noise(0.25, 0.05, 2500, 1500, { type: 'bandpass', delay: 0.15 }); this.noise(0.3, 0.06, 1600, 2600, { type: 'bandpass', delay: e.time * 0.6 }); this.noise(0.35, 0.06, 3000, 1500, { type: 'bandpass', delay: e.time * 0.88 }); break;
      case 'dry': case 'switch': this.noise(0.22, 0.05, 2800, 1600, { type: 'bandpass' }); break;
      case 'pickup': [520, 780, 1040].forEach((f, i) => this.tone(0.16, 0.12, f, f, { type: 'triangle', delay: i * 0.06 })); break;
      case 'jump': this.noise(0.1, 0.12, 500, 900); break;
      case 'land': this.noise(0.25, 0.12, 500, 90); break;
      case 'wave': [196, 196, 294].forEach((f, i) => this.tone(0.24, 0.35, f, f, { type: 'sawtooth', delay: i * 0.17 })); break;
      case 'cleared': [392, 494, 587, 784].forEach((f, i) => this.tone(0.18, 0.3, f, f, { type: 'triangle', delay: i * 0.1 })); break;
      case 'over': [330, 262, 196, 131].forEach((f, i) => this.tone(0.26, 0.5, f, f * 0.97, { type: 'sawtooth', delay: i * 0.2 })); break;
    }
  }
}
