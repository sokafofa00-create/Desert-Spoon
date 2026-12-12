/* ============================================================================
   DESERT SPOON — v0.4 (Phase 0 — CrazyGames publishing fixes)
   First-person 3D desert digging incremental · HTML5 + Three.js r149 (WebGL)
   ----------------------------------------------------------------------------
   v0.3 applies the 2026-12-11 deep-research findings:
   - GRAPHICS: 5-fix rig — ACES tone mapping (in the post composite),
     procedural PMREM environment, warm sun 2.5 + hemisphere, muted 4-5 colour
     palette, sky + same-colour fog, one fitted shadow sun.
   - SAND: Grain by Grain pattern (MIT, three.js forum) — CPU heightfield in
     a float texture + onBeforeCompile vertex displacement + angle-of-repose
     settle (34 deg) with flip-scan. One terrain heightfield for the whole
     diggable yard; finite sand (~13,200 kg); mounds subside and disappear.
   - POST: one cheap merged pass — bloom (threshold 0.85) + vignette + warm
     grade, rendered through a manual fullscreen pipeline. No SSAO/DoF/SSR.
   - AUDIO: real recorded CC0 sounds via vendored Howler.js, 3-5 variants
     per recurring sound with pitch/volume randomisation. Synthesis only for
     tiny UI/coin blips (fallback when files are missing).
   - FEEL: every scoop = sight + sound + number at once (particles, dent,
     floating +kg, tool swing, camera bob); big sell/level-up fanfare.
   ----------------------------------------------------------------------------
   SAVE LAYER: SaveStore is a tiny async key/value adapter. Phase 1 uses
   localStorage. In a later phase the backend is swapped to the CrazyGames
   SDK Data module (same get/set interface) — game code never touches
   localStorage directly. No other cloud save is used anywhere.
   ========================================================================== */
(function () {
'use strict';

/* ---------------- Save adapter (swappable backend) ---------------- */
const SaveStore = {
  backend: 'local', // later: 'crazygames-sdk'
  prefix: 'desertspoon.',
  async get(key) {
    try { return localStorage.getItem(this.prefix + key); } catch (e) { return null; }
  },
  async set(key, value) {
    try { localStorage.setItem(this.prefix + key, value); return true; } catch (e) { return false; }
  },
  async remove(key) {
    try { localStorage.removeItem(this.prefix + key); } catch (e) {}
  }
};

/* ---------------- Icons: inline SVG pictograms (no emojis anywhere) ---------------- */
const ICONS = {
  spoon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><ellipse cx="12" cy="5.5" rx="3.6" ry="4.8" fill="currentColor" stroke="none"/><path d="M12 10.5 L12 21"/></svg>',
  trowel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M14.5 2.5 L21 9 L13 17 L8.5 12.5 Z" fill="currentColor" stroke="none"/><path d="M8.5 12.5 L3 18"/></svg>',
  shovel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13.5 3 L18.5 8 L15.5 16.5 L10.5 16.5 L9.5 8 Z" fill="currentColor" stroke="none"/><path d="M12.5 16.5 L12.5 21"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 8 h14 l-1.5 12 h-11 Z" fill="currentColor" stroke="none"/><path d="M9 8 V6 a3 3 0 0 1 6 0 v2"/></svg>'
};

/* ---------------- Catalog: tools & bags (own names/art) ---------------- */
const TOOLS = {
  spoon:  { id: 'spoon',  name: 'Soup Spoon',    icon: 'spoon',  rate: 0.5, radius: 0.6, reach: 4.5, price: 0,   desc: 'Where every legend starts. 0.5 kg/s.' },
  trowel: { id: 'trowel', name: 'Garden Trowel', icon: 'trowel', rate: 1.0, radius: 0.9, reach: 5.0, price: 15,  desc: 'Twice the scoop. 1.0 kg/s.' },
  shovel: { id: 'shovel', name: 'Dune Shovel',   icon: 'shovel', rate: 2.0, radius: 1.3, reach: 5.5, price: 150, desc: 'Four times the spoon. 2.0 kg/s.' }
};
const BAGS = {
  spoonful: { id: 'spoonful', name: 'Spoonful',   icon: 'spoon', capacity: 0.5, price: 0,  desc: 'Holds one scoop. 0.5 kg.' },
  smallBag: { id: 'smallBag', name: 'Small Bag',  icon: 'bag',   capacity: 5,   price: 8,  desc: 'A real bag at last. 5 kg.' },
  medBag:   { id: 'medBag',   name: 'Medium Bag', icon: 'bag',   capacity: 15,  price: 40, desc: 'Haul serious sand. 15 kg.' }
};
/* Sell price ($/kg) and total finite sand (game kg) are per-stage data —
   see STAGES below. sellPrice() reads the active stage. */
function sellPrice() { return currentStage ? currentStage.sellPrice : 1.00; }

/* ---------------- Game state ---------------- */
const DEFAULT_STATE = {
  money: 0, xp: 0, level: 1,
  tool: 'spoon', bag: 'spoonful',
  ownedTools: ['spoon'], ownedBags: ['spoonful'],
  loadKg: 0, totalRemoved: 0,
  muted: false,
  playSeconds: 0,
  stageComplete: false, // current stage's 95% completion (gate open)
  stageId: 'yard',      // active stage (see STAGES)
  stagesCleared: [],    // stage ids completed at least once
  treasuresFound: []    // treasure ids collected (persist across stages)
};
let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
let started = false, paused = false, shopOpen = false;
let playStartTs = 0;
// Phase 0: stage gate + save hygiene
let gateOpen = false, gateAnim = 0, finalShown = false;
let currentStage = null; // active STAGES entry (set by loadStage at boot)
let rawSaveExists = false, loadNote = '', saveFailedShown = false;
let confirmCallback = null;
let cachedProgress = { pct: 0, removedKg: 0 };

/* ---------------- DOM ---------------- */
const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const hud = $('hud'), promptEl = $('prompt'), toastsEl = $('toasts');
const crosshair = $('crosshair');

/* ---------------- Audio ----------------
   Real recorded CC0 sounds via Howler.js (vendored). Every recurring sound
   has several variants; each trigger picks a random variant (never the same
   twice in a row) with ±1-3 semitones pitch and ±10-20% volume.
   If Howler or a file is missing, tiny synth blips are the fallback so the
   game never goes silent and never throws. */
const AUDIO_FILES = {
  dig:     ['audio/dig-1.mp3', 'audio/dig-2.mp3', 'audio/dig-3.mp3', 'audio/dig-4.mp3'],
  stepSand:['audio/step-sand-1.mp3', 'audio/step-sand-2.mp3', 'audio/step-sand-3.mp3'],
  stepHard:['audio/step-hard-1.mp3', 'audio/step-hard-2.mp3', 'audio/step-hard-3.mp3'],
  wind:    ['audio/wind-loop.ogg', 'audio/wind-loop.mp3'], // OGG first: gapless loop
  coin:    ['audio/coin-1.mp3', 'audio/coin-2.mp3'],
  chaching:['audio/cha-ching.mp3'],
  levelup: ['audio/level-up.mp3'],
  uiClick: ['audio/ui-click.mp3'],
  uiBuy:   ['audio/ui-buy.mp3'],
  uiError: ['audio/ui-error.mp3'],
  pour:    ['audio/sand-pour.mp3'],
  thud:    ['audio/thud.mp3']
};
const AudioSys = {
  ready: false, useHowler: false, howls: {}, lastVariant: {}, windStarted: false,
  init() {
    if (typeof window.Howl === 'function') {
      this.useHowler = true;
      for (const key of Object.keys(AUDIO_FILES)) {
        // one Howl per variant file (Howler's src array is format fallback,
        // not a variant list — variants need separate Howls)
        this.howls[key] = AUDIO_FILES[key].map(src => new window.Howl({
          src: [src],
          preload: true,
          loop: key === 'wind',
          volume: key === 'wind' ? 0.22 : 0.9,
          onloaderror: () => { /* marked missing in state() via state check */ },
          onplayerror: () => {}
        }));
      }
      this.ready = true;
    }
    this.applyMute();
  },
  applyMute() {
    if (this.useHowler) {
      try { window.Howler.volume(state.muted ? 0 : 1); } catch (e) {}
    }
  },
  startWind() {
    if (!this.useHowler || this.windStarted || state.muted) return;
    const list = this.howls.wind;
    if (list && list[0]) { try { list[0].play(); this.windStarted = true; } catch (e) {} }
  },
  // pick a random variant index, never the same as last time
  pick(key) {
    const files = AUDIO_FILES[key];
    if (!files || files.length === 0) return -1;
    if (files.length === 1) return 0;
    let idx;
    do { idx = (Math.random() * files.length) | 0; } while (idx === this.lastVariant[key]);
    this.lastVariant[key] = idx;
    return idx;
  },
  play(key, vol) {
    if (state.muted) return;
    if (this.useHowler && this.howls[key]) {
      const idx = this.pick(key);
      const h = this.howls[key][idx];
      if (!h) { this.synth(key); return; }
      try {
        const id = h.play();
        // ±1-3 semitones pitch, ±10-20% volume
        const semitones = (Math.random() * 2 - 1) * 2; // -2..+2
        h.rate(Math.pow(2, semitones / 12), id);
        h.volume((vol || 0.9) * (0.85 + Math.random() * 0.3), id);
      } catch (e) { this.synth(key); }
    } else {
      this.synth(key);
    }
  },
  // ---- tiny synth fallback (ZzFX-style blips, only for UI/coin or when files miss) ----
  _ac: null,
  _ctx() {
    if (!this._ac) { try { this._ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (this._ac && this._ac.state === 'suspended') this._ac.resume();
    return this._ac;
  },
  _blip(freq, dur, type, vol, when) {
    const ac = this._ctx(); if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    const t0 = ac.currentTime + (when || 0);
    g.gain.setValueAtTime(vol || 0.08, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(ac.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },
  _noise(dur, freq, vol) {
    const ac = this._ctx(); if (!ac) return;
    const len = Math.max(1, (ac.sampleRate * dur) | 0);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1600; f.Q.value = 1.1;
    const g = ac.createGain(); g.gain.value = vol || 0.1;
    src.connect(f).connect(g).connect(ac.destination); src.start();
  },
  synth(key) {
    // layered-noise scoop (band-pass hiss + low thud), per the research recipe
    if (key === 'dig') { this._noise(0.09, 800 + Math.random() * 1700, 0.11); this._blip(95 + Math.random() * 25, 0.07, 'triangle', 0.05); }
    else if (key === 'stepSand') this._noise(0.06, 500 + Math.random() * 400, 0.05);
    else if (key === 'stepHard') { this._noise(0.04, 2000, 0.05); this._blip(140, 0.04, 'triangle', 0.03); }
    else if (key === 'coin' || key === 'chaching') { this._blip(1320, 0.07, 'sine', 0.07); this._blip(1760, 0.12, 'sine', 0.06, 0.05); }
    else if (key === 'levelup') [523, 659, 784, 1046].forEach((f, i) => this._blip(f, 0.12, 'triangle', 0.08, i * 0.09));
    else if (key === 'uiBuy') { this._blip(523, 0.08, 'triangle', 0.08); this._blip(659, 0.08, 'triangle', 0.08, 0.07); this._blip(784, 0.16, 'triangle', 0.08, 0.14); }
    else if (key === 'uiClick') this._blip(880, 0.05, 'sine', 0.05);
    else if (key === 'uiError') this._blip(160, 0.18, 'sawtooth', 0.04);
    else if (key === 'pour') this._noise(0.35, 1200, 0.09);
    else if (key === 'thud') this._blip(90, 0.1, 'triangle', 0.09);
  },
  state() {
    const out = { useHowler: this.useHowler, ready: this.ready };
    for (const k of Object.keys(AUDIO_FILES)) {
      const list = this.howls[k];
      if (!this.useHowler) { out[k] = 'synth-fallback'; continue; }
      if (!list) { out[k] = 'error'; continue; }
      out[k] = list.map(h => { try { return h.state(); } catch (e) { return 'error'; } }).join(',');
    }
    return out;
  }
};
const sfx = {
  dig: () => AudioSys.play('dig', 0.85),
  stepSand: () => AudioSys.play('stepSand', 0.4),
  stepHard: () => AudioSys.play('stepHard', 0.35),
  coin: () => AudioSys.play('coin', 0.7),
  sell: () => { AudioSys.play('chaching', 0.9); AudioSys.play('pour', 0.7); },
  buy: () => AudioSys.play('uiBuy', 0.9),
  level: () => AudioSys.play('levelup', 0.9),
  denied: () => AudioSys.play('uiError', 0.8),
  click: () => AudioSys.play('uiClick', 0.6),
  thud: () => AudioSys.play('thud', 0.8)
};

/* ---------------- Seeded RNG + value noise (deterministic terrain) ---------------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeNoise2D(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rand() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  function hash(ix, iy) { return perm[(perm[ix & 255] + iy) & 255] / 255; }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    const u = smooth(fx), v = smooth(fy);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; // -1..1
  }
  // 3-octave fractal, domain-warped for wind-swept dunes
  return function fbm(x, y) {
    const wx = x + 0.35 * noise(x * 0.11 + 7.3, y * 0.11 + 2.9);
    const wy = y + 0.35 * noise(x * 0.11 + 1.7, y * 0.11 + 8.4);
    let s = 0, amp = 0.55, f = 1;
    for (let o = 0; o < 3; o++) { s += amp * noise(wx * f, wy * f); amp *= 0.5; f *= 2.1; }
    return s; // roughly -1..1
  };
}

/* ---------------- SandField: CPU heightfield (Grain by Grain pattern, MIT) ----------------
   top = sand surface, base = solid surface under it, orig = top at build,
   plot = 1 inside the diggable yard. dig() takes a soft bowl; settle()
   slumps slopes steeper than the angle of repose (34 deg), flipping scan
   direction every pass so piles don't lean. */
const NB8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
class SandField {
  constructor(nx, nz, cell, x0, z0, repose) {
    this.nx = nx; this.nz = nz; this.cell = cell; this.x0 = x0; this.z0 = z0;
    const n = nx * nz;
    this.top = new Float32Array(n);
    this.base = new Float32Array(n);
    this.orig = new Float32Array(n);
    this.plot = new Uint8Array(n);
    this.maxStep = Math.tan(((repose || 34) * Math.PI) / 180) * cell;
    this.maxDiag = this.maxStep * Math.SQRT2;
    this.dirty = null; this.active = null; this.flipN = 0;
    this.plotStart = 0;
    this.coreStart = 0; // stage-progress baseline: pile cores only (see coreVolume)
  }
  get width() { return (this.nx - 1) * this.cell; }
  get depth() { return (this.nz - 1) * this.cell; }
  idx(i, j) { return j * this.nx + i; }
  sample(a, x, z) {
    let fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell;
    fx = fx < 0 ? 0 : fx > this.nx - 1.001 ? this.nx - 1.001 : fx;
    fz = fz < 0 ? 0 : fz > this.nz - 1.001 ? this.nz - 1.001 : fz;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * this.nx + i;
    const a0 = a[k], a1 = a[k + 1], a2 = a[k + this.nx], a3 = a[k + this.nx + 1];
    return a0 + (a1 - a0) * u + (a2 - a0) * v + (a0 - a1 - a2 + a3) * u * v;
  }
  height(x, z) { return this.sample(this.top, x, z); }
  baseAt(x, z) { return this.sample(this.base, x, z); }
  depthAt(x, z) { return this.height(x, z) - this.baseAt(x, z); }
  inPlot(x, z) {
    const i = Math.round((x - this.x0) / this.cell), j = Math.round((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return false;
    return this.plot[j * this.nx + i] === 1;
  }
  raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    const step = this.cell * 0.5;
    let prevT = 0;
    for (let t = step; t <= maxDist + step; t += step) {
      const tt = Math.min(t, maxDist);
      const x = ox + dx * tt, y = oy + dy * tt, z = oz + dz * tt;
      if (y <= this.height(x, z)) {
        let a = prevT, b = tt;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) * 0.5;
          if (oy + dy * m <= this.height(ox + dx * m, oz + dz * m)) b = m; else a = m;
        }
        return { t: b, x: ox + dx * b, y: oy + dy * b, z: oz + dz * b };
      }
      prevT = tt;
      if (tt >= maxDist) break;
    }
    return null;
  }
  dig(x, z, r, vol, plotOnly, blocked) { // blocked(cx, cz): cells the bowl must not touch (buildings/fence)
    const c = this.cell, A = c * c;
    const i0 = Math.max(1, Math.floor((x - r - this.x0) / c)), i1 = Math.min(this.nx - 2, Math.ceil((x + r - this.x0) / c));
    const j0 = Math.max(1, Math.floor((z - r - this.z0) / c)), j1 = Math.min(this.nz - 2, Math.ceil((z + r - this.z0) / c));
    if (i0 > i1 || j0 > j1) return 0;
    let sumW = 0;
    const r2 = r * r;
    for (let j = j0; j <= j1; j++) {
      const dz = this.z0 + j * c - z;
      for (let i = i0; i <= i1; i++) {
        const k = j * this.nx + i;
        if (plotOnly && !this.plot[k]) continue;
        const dx = this.x0 + i * c - x, d2 = dx * dx + dz * dz;
        if (d2 >= r2) continue;
        if (blocked && blocked(this.x0 + i * c, this.z0 + j * c)) continue;
        if (this.top[k] - this.base[k] <= 1e-5) continue;
        const w = 1 - d2 / r2;
        sumW += w * w;
      }
    }
    if (sumW <= 0) return 0;
    let kd = Math.min(vol / (sumW * A), r * 0.55);
    let taken = 0;
    for (let pass = 0; pass < 2 && taken < vol * 0.98; pass++) {
      for (let j = j0; j <= j1; j++) {
        const dz = this.z0 + j * c - z;
        for (let i = i0; i <= i1; i++) {
          const k = j * this.nx + i;
          if (plotOnly && !this.plot[k]) continue;
          const dx = this.x0 + i * c - x, d2 = dx * dx + dz * dz;
          if (d2 >= r2) continue;
          if (blocked && blocked(this.x0 + i * c, this.z0 + j * c)) continue;
          const s = this.top[k] - this.base[k];
          if (s <= 1e-5) continue;
          const w = 1 - d2 / r2;
          const want = Math.min(kd * w * w, s, (vol - taken) / A);
          if (want <= 0) continue;
          this.top[k] = this.top[k] - want;
          taken += want * A;
        }
      }
      kd *= 0.6;
    }
    this.touch(i0 - 1, j0 - 1, i1 + 1, j1 + 1);
    return taken;
  }
  touch(i0, j0, i1, j1) {
    i0 = Math.max(0, i0); j0 = Math.max(0, j0);
    i1 = Math.min(this.nx - 1, i1); j1 = Math.min(this.nz - 1, j1);
    const d = this.dirty;
    this.dirty = d ? { i0: Math.min(d.i0, i0), j0: Math.min(d.j0, j0), i1: Math.max(d.i1, i1), j1: Math.max(d.j1, j1) } : { i0, j0, i1, j1 };
    const a = this.active;
    this.active = a ? { i0: Math.min(a.i0, i0), j0: Math.min(a.j0, j0), i1: Math.max(a.i1, i1), j1: Math.max(a.j1, j1) } : { i0, j0, i1, j1 };
  }
  get settling() { return this.active !== null; }
  settle(passes, budget) {
    passes = passes || 2; budget = budget || 60000;
    let moved = 0;
    const nx = this.nx, top = this.top, base = this.base;
    for (let p = 0; p < passes; p++) {
      const a = this.active;
      if (!a) break;
      const area = (a.i1 - a.i0 + 1) * (a.j1 - a.j0 + 1);
      if (area > budget && p > 0) break;
      let ti0 = 1e9, tj0 = 1e9, ti1 = -1, tj1 = -1;
      let pass = 0;
      const ms = this.maxStep, md = this.maxDiag;
      const flip = (this.flipN++ & 1) === 1;
      for (let jj = a.j0; jj <= a.j1; jj++) {
        const j = flip ? a.j1 - (jj - a.j0) : jj;
        if (j < 1 || j > this.nz - 2) continue;
        for (let ii = a.i0; ii <= a.i1; ii++) {
          const i = flip ? a.i1 - (ii - a.i0) : ii;
          if (i < 1 || i > nx - 2) continue;
          const k = j * nx + i;
          if (!this.plot[k]) continue; // settle stays inside the dig plot
          let s = top[k] - base[k];
          if (s <= 1e-6) continue;
          let h = top[k];
          let any = false;
          for (let n = 0; n < 8; n++) {
            const o = NB8[n];
            const kk = k + o[0] + o[1] * nx;
            if (!this.plot[kk]) continue; // never slump sand out of the plot
            const lim = n < 4 ? ms : md;
            const diff = h - top[kk] - lim;
            if (diff <= 1e-5) continue;
            const mv = Math.min(diff * 0.22, s);
            if (mv <= 0) continue;
            top[k] = h - mv;
            top[kk] = top[kk] + mv;
            h -= mv; s -= mv; pass += mv; any = true;
            const ni = i + o[0], nj = j + o[1];
            if (ni < ti0) ti0 = ni; if (ni > ti1) ti1 = ni;
            if (nj < tj0) tj0 = nj; if (nj > tj1) tj1 = nj;
            if (s <= 1e-6) break;
          }
          if (any) {
            if (i < ti0) ti0 = i; if (i > ti1) ti1 = i;
            if (j < tj0) tj0 = j; if (j > tj1) tj1 = j;
          }
        }
      }
      moved += pass;
      if (ti1 < 0 || pass < 1e-5) { this.active = null; break; }
      const r = { i0: Math.max(0, ti0 - 1), j0: Math.max(0, tj0 - 1), i1: Math.min(nx - 1, ti1 + 1), j1: Math.min(this.nz - 1, tj1 + 1) };
      this.active = r;
      const d = this.dirty;
      this.dirty = d ? { i0: Math.min(d.i0, r.i0), j0: Math.min(d.j0, r.j0), i1: Math.max(d.i1, r.i1), j1: Math.max(d.j1, r.j1) } : { i0: r.i0, j0: r.j0, i1: r.i1, j1: r.j1 };
    }
    return moved * this.cell * this.cell;
  }
  settleAll(maxPasses) {
    this.active = { i0: 0, j0: 0, i1: this.nx - 1, j1: this.nz - 1 };
    const t0 = performance.now();
    for (let p = 0; p < (maxPasses || 400) && this.active; p++) {
      this.settle(1, 1e9);
      if (performance.now() - t0 > 600) break; // never block boot for long
    }
    this.active = null;
  }
  plotVolume() {
    let v = 0;
    const n = this.top.length;
    for (let k = 0; k < n; k++) if (this.plot[k]) { const s = this.top[k] - this.base[k] - 0.03; if (s > 0) v += s; }
    return v * this.cell * this.cell;
  }
  // Pile-core volume: only plot cells thicker than 0.3 m. The ambient thin
  // cover (0.06–0.12 m) and the far mound skirts are NOT piles — counting
  // them in the stage denominator would make the last stretch a grind of
  // scraping the flat yard. The core is the 11 mounds' bodies.
  coreVolume() {
    let v = 0;
    const n = this.top.length;
    for (let k = 0; k < n; k++) if (this.plot[k]) { const s = this.top[k] - this.base[k] - 0.3; if (s > 0) v += s; }
    return v * this.cell * this.cell;
  }
  markStart() {
    this.orig.set(this.top);
    this.plotStart = this.plotVolume();
    this.coreStart = this.coreVolume();
    this.dirty = { i0: 0, j0: 0, i1: this.nx - 1, j1: this.nz - 1 };
  }
}

/* ---------------- Terrain generation ----------------
   One heightfield for the yard: domain-warped dune swells outside the lot,
   a flat asphalt lot, and 11 sand mounds (the diggable piles). */
const FIELD = { nx: 140, nz: 128, cell: 0.5, x0: -35, z0: -32 };
const LOT = { x0: -15, x1: 15, z0: 2, z1: 18 }; // the paved hub lot (shared by all stages)

/* ---------------- Stages as data (Issue #15) ----------------
   Every stage is one entry here: identity, bounds, sand layout + amount,
   palette, sell price, gate, decorations, treasures and unlock rule.
   Adding a stage = adding an entry; no new code paths. loadStage()
   builds the world purely from this data.
   fieldGen: bump a stage's value when its terrain generation changes
   (invalidates that stage's saved field data, keeps player progress). */
const STAGES = [
  {
    id: 'yard',
    name: 'SAND YARD',
    fieldGen: 3, // unchanged from v0.4 so Phase 0 saves keep their field
    sellPrice: 1.00, // $ per kg
    totalSandKg: 13200, // finite sand (game kg)
    bounds: { field: FIELD, worldBoundX: 33, worldBoundZ: 30 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 1337, moundSeed: 4242,
      mounds: [
        [-18, -2], [-12, -10], [-4, -14], [4, -14], [12, -10],
        [18, -2], [-22, -12], [22, -12], [0, -20],
        [-6, 1], [7, 1] // close to the lot edge — digging within seconds of spawn
      ],
      moundHMin: 2.4, moundHRange: 0.9, sigma: 2.2, cover: 0.12
    },
    palette: { tintA: '#e8b977', tintB: '#c99a5e', sky: '#bfe3f0', dune: '#d9b380' },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 95, bonusMoney: 200, bonusXp: 200 },
    unlock: null, // first stage: always available
    treasures: [
      { id: 'yard-coin-cache', x: -4, z: -14, revealDepth: 0.3, value: 25, xp: 20, label: 'Coin cache' },
      { id: 'yard-brass-lamp', x: 12, z: -10, revealDepth: 0.3, value: 40, xp: 30, label: 'Brass lamp' },
      { id: 'yard-survey-marker', x: 0, z: -20, revealDepth: 0.3, value: 60, xp: 40, label: 'Survey marker' }
    ],
    decorations: {
      palms: [[-14, 16, 1], [14, 16, 1], [-20, 8, 1], [20, 8, 1],
              [-8, -26, 0.9], [9, -27, 0.9], [-26, -6, 0.9], [27, -7, 0.9], [-30, 10, 0.9], [30, 12, 0.9]],
      lamps: [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]]
    }
  },
  {
    id: 'wadi',
    name: 'DARK WADI',
    fieldGen: 4,
    sellPrice: 1.35, // darker wadi sand sells for more
    totalSandKg: 19000,
    bounds: { field: FIELD, worldBoundX: 33, worldBoundZ: 30 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 90210, moundSeed: 777,
      // two mound walls with a winding channel between them — a wadi
      mounds: [
        [-20, -6], [-14, -16], [-6, -8], [0, -18], [6, -8], [14, -16],
        [20, -6], [-24, -18], [24, -18], [0, -24], [-10, -24], [10, -24]
      ],
      moundHMin: 3.0, moundHRange: 1.3, sigma: 2.6, cover: 0.16
    },
    palette: { tintA: '#c98d54', tintB: '#9c6a38', sky: '#a8c8dc', dune: '#b98a5e' },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 95, bonusMoney: 350, bonusXp: 300 },
    unlock: { requiresStage: 'yard' }, // completing the yard opens the wadi
    treasures: [
      { id: 'wadi-coin-hoard', x: -14, z: -16, revealDepth: 0.3, value: 60, xp: 40, label: 'Coin hoard' },
      { id: 'wadi-copper-pot', x: 14, z: -16, revealDepth: 0.3, value: 70, xp: 45, label: 'Copper pot' },
      { id: 'wadi-ivory-comb', x: -6, z: -8, revealDepth: 0.3, value: 55, xp: 40, label: 'Ivory comb' },
      { id: 'wadi-gold-bracelet', x: 6, z: -8, revealDepth: 0.3, value: 90, xp: 60, label: 'Gold bracelet' },
      { id: 'wadi-amber-chest', x: 0, z: -18, revealDepth: 0.3, value: 120, xp: 80, label: 'Amber chest' },
      { id: 'wadi-silver-dagger', x: -20, z: -6, revealDepth: 0.3, value: 80, xp: 55, label: 'Silver dagger' },
      { id: 'wadi-jade-beads', x: 20, z: -6, revealDepth: 0.3, value: 75, xp: 50, label: 'Jade beads' },
      { id: 'wadi-royal-seal', x: 0, z: -24, revealDepth: 0.3, value: 150, xp: 100, label: 'Royal seal' }
    ],
    decorations: {
      palms: [[-14, 16, 1], [14, 16, 1], [-22, 4, 0.95], [22, 4, 0.95],
              [-16, -22, 0.9], [16, -22, 0.9], [-28, -14, 0.9], [28, -14, 0.9], [-30, 10, 0.9], [30, 12, 0.9]],
      lamps: [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]]
    }
  }
];
function stageById(id) { return STAGES.find(s => s.id === id) || STAGES[0]; }
function nextStageOf(stage) {
  const i = STAGES.indexOf(stage);
  return i >= 0 && i + 1 < STAGES.length ? STAGES[i + 1] : null;
}
function stageUnlocked(stage) {
  if (!stage.unlock) return true;
  return state.stagesCleared.includes(stage.unlock.requiresStage);
}
function lotMask(x, z) {
  // 1 inside the lot (with a soft ~2 m blend), 0 outside
  const dx = Math.max(LOT.x0 - x, 0, x - LOT.x1);
  const dz = Math.max(LOT.z0 - z, 0, z - LOT.z1);
  const d = Math.hypot(dx, dz);
  return 1 - Math.min(1, Math.max(0, (d - 0.5) / 2.5));
}
function buildField(stage) {
  const L = stage.layout, FD = stage.bounds.field;
  const f = new SandField(FD.nx, FD.nz, FD.cell, FD.x0, FD.z0, 34);
  const fbm = makeNoise2D(L.seed);
  const rand = mulberry32(L.moundSeed);
  const moundH = L.mounds.map(() => L.moundHMin + rand() * L.moundHRange);
  for (let j = 0; j < f.nz; j++) {
    for (let i = 0; i < f.nx; i++) {
      const k = j * f.nx + i;
      const x = f.x0 + i * f.cell, z = f.z0 + j * f.cell;
      const m = lotMask(x, z);
      // dune swells: large low-frequency octave, 10-30 m wavelength.
      // Kept gentle (max slope below the 34 deg angle of repose) so the
      // build-time settle finishes fast and dunes don't slump away.
      let dune = 0.55 * fbm(x * 0.045, z * 0.045) + 0.2 * fbm(x * 0.13 + 5, z * 0.13 + 9);
      dune = Math.max(0, dune) * 0.9; // 0..~0.9 m swells
      f.base[k] = 0.02 + dune * (1 - m);
      // sand depth: mound bumps + thin cover over the dunes, none on the lot
      let depth = 0;
      for (let s = 0; s < L.mounds.length; s++) {
        const dx = x - L.mounds[s][0], dz = z - L.mounds[s][1];
        const d2 = dx * dx + dz * dz;
        depth += moundH[s] * Math.exp(-d2 / (2 * L.sigma * L.sigma));
      }
      depth += L.cover * (1 - m) * (0.7 + 0.3 * fbm(x * 0.3, z * 0.3));
      f.top[k] = f.base[k] + depth;
      f.plot[k] = depth > 0.05 ? 1 : 0;
    }
  }
  f.settleAll(80); // mounds slump to the angle of repose, like real sand
  f.markStart();
  return f;
}

/* ---------------- Procedural canvas textures ---------------- */
function canvasTexture(size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat, repeat);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
/* Normal map generated from a height function (encoded RGB, linear data). */
function normalTextureFromHeight(size, heightFn, strength) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = heightFn(x / size, y / size);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = h[y * size + ((x - 1 + size) % size)];
      const xr = h[y * size + ((x + 1) % size)];
      const yu = h[((y - 1 + size) % size) * size + x];
      const yd = h[((y + 1) % size) * size + x];
      let nx = -(xr - xl) * strength, ny = -(yd - yu) * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const o = (y * size + x) * 4;
      img.data[o] = (nx * 0.5 + 0.5) * 255;
      img.data[o + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[o + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/* Wind-ripple sand colour: warm base, wavy ripple bands, mottling, glints. */
function rippleTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#e6c07e'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y++) {
      const wob = Math.sin(y * 0.11) * 6 + Math.sin(y * 0.031 + 2) * 10;
      for (let x = 0; x < s; x += 2) {
        const v = Math.sin((x + wob) * 0.55) * 0.5 + 0.5;
        const a = 0.10 + v * 0.14;
        g.fillStyle = v > 0.5 ? 'rgba(255,232,170,' + a + ')' : 'rgba(190,148,78,' + a + ')';
        g.fillRect(x, y, 2, 1);
      }
    }
    for (let i = 0; i < 40; i++) {
      const r = 12 + Math.random() * 30, x = Math.random() * s, y = Math.random() * s;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const col = Math.random() < .5 ? 'rgba(214,164,72,0.28)' : 'rgba(255,226,150,0.28)';
      grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(255,226,150,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (0.5 + Math.random() * 0.5) + ')';
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, Math.random() * 1.2 + 0.4, 0, Math.PI * 2); g.fill();
    }
  });
}
function rippleNormalTexture() {
  return normalTextureFromHeight(256, (u, v) => {
    const wob = Math.sin(v * 6.9) * 0.12 + Math.sin(v * 1.9 + 2) * 0.2;
    return Math.sin((u + wob) * 34.5) * 0.5 + Math.sin(v * 19.4) * 0.22;
  }, 2.2);
}
/* Loose dug sand: lumpier, damper, darker. */
function looseTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#c99a5e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const r = 3 + Math.random() * 14, x = Math.random() * s, y = Math.random() * s;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const col = Math.random() < .5 ? 'rgba(160,118,58,0.5)' : 'rgba(232,190,120,0.5)';
      grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(232,190,120,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = Math.random() < .5 ? 'rgba(120,88,40,.5)' : 'rgba(240,205,140,.5)';
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  });
}
function looseNormalTexture() {
  const rand = mulberry32(77);
  const blobs = [];
  for (let i = 0; i < 60; i++) blobs.push([rand(), rand(), 0.02 + rand() * 0.05, 0.5 + rand()]);
  return normalTextureFromHeight(256, (u, v) => {
    let h = 0;
    for (const b of blobs) {
      const dx = u - b[0], dy = v - b[1];
      const d2 = dx * dx + dy * dy;
      h += b[3] * Math.exp(-d2 / (b[2] * b[2]));
    }
    return h;
  }, 3.0);
}
function asphaltTexture() {
  return canvasTexture(512, (g, s) => {
    g.fillStyle = '#565d66'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 3200; i++) {
      g.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.07)';
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 14 + Math.random() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(20,20,22,0.35)'); grad.addColorStop(1, 'rgba(20,20,22,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,.88)'; g.lineWidth = 5;
    for (let x = 40; x < s; x += 86) { g.beginPath(); g.moveTo(x, 26); g.lineTo(x, s - 26); g.stroke(); }
    g.beginPath(); g.moveTo(0, 26); g.lineTo(s, 26); g.stroke();
    g.beginPath(); g.moveTo(0, s - 26); g.lineTo(s, s - 26); g.stroke();
  });
}
function fenceTexture(colorA, colorB) {
  return canvasTexture(128, (g, s) => {
    g.fillStyle = colorA; g.fillRect(0, 0, s, s);
    g.fillStyle = colorB;
    for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 8, s);
    g.fillStyle = 'rgba(0,0,0,.18)';
    for (let x = 0; x < s; x += 16) g.fillRect(x + 7, 0, 2, s);
  }, 3);
}
function stripeTexture(colorA, colorB) {
  return canvasTexture(128, (g, s) => {
    for (let x = 0; x < s; x += 32) {
      g.fillStyle = (x / 32) % 2 === 0 ? colorA : colorB;
      g.fillRect(x, 0, 32, s);
    }
  });
}
function signTexture(text, bg, fg) {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = bg; g.fillRect(0, 0, s, s);
    g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(8, 8, s - 16, s - 16);
    g.fillStyle = fg; g.font = '900 40px Trebuchet MS, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const words = text.split(' ');
    words.forEach((w, i) => g.fillText(w, s / 2, s / 2 + (i - (words.length - 1) / 2) * 48));
  });
}

/* ---------------- SandView: the sand on the GPU (Grain by Grain pattern) ----------------
   Render mesh is subdivided 2x over the field cells (0.25 m render verts,
   CPU field stays 0.5 m) and lifted by a float texture (R = sand top,
   G = solid base, B = top at start, A = inside the dig plot). Heights use
   Catmull-Rom bicubic interpolation over the texels with analytic normals,
   so mound faces shade as one organic surface instead of square cell
   facets; a small world-space noise relief breaks any remaining grid
   regularity. The fragment shader feathers thin sand into the asphalt
   with a noise-warped edge (no rectangular plot cut, no see-through
   holes where sand is scraped to the base). Untouched sand shows wind
   ripples; dug sand is looser/damper. customDepthMaterial reuses the
   vertex code so shadows follow the holes. */
const SAND_VERT_HEAD = `
uniform sampler2D uH;
uniform vec4 uGrid;
attribute vec2 aCell;
varying float vDepth;
varying float vDug;
varying float vPlot;
varying vec3 vW;
varying vec3 vNW;
varying float vCliff;
float cliffAt(ivec2 cc, float b, ivec2 tsz) {
  float bL = texelFetch(uH, ivec2(max(cc.x - 1, 0), cc.y), 0).g;
  float bR = texelFetch(uH, ivec2(min(cc.x + 1, tsz.x - 1), cc.y), 0).g;
  float bD = texelFetch(uH, ivec2(cc.x, max(cc.y - 1, 0)), 0).g;
  float bU = texelFetch(uH, ivec2(cc.x, min(cc.y + 1, tsz.y - 1)), 0).g;
  float m = max(max(abs(b - bL), abs(b - bR)), max(abs(b - bD), abs(b - bU)));
  return step(0.3, m);
}
float sandHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float sandNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = sandHash(i), b = sandHash(i + vec2(1.0, 0.0));
  float c = sandHash(i + vec2(0.0, 1.0)), d = sandHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// Catmull-Rom spline through p.y..p.z (p.x/p.w are the outer neighbours):
// C1-continuous height + analytic derivative, so normals have no seams
// at cell borders.
float crVal(vec4 p, float t) {
  float t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2.0 * p.y) + (-p.x + p.z) * t
    + (2.0 * p.x - 5.0 * p.y + 4.0 * p.z - p.w) * t2
    + (-p.x + 3.0 * p.y - 3.0 * p.z + p.w) * t3);
}
float crDer(vec4 p, float t) {
  return 0.5 * ((-p.x + p.z)
    + 2.0 * (2.0 * p.x - 5.0 * p.y + 4.0 * p.z - p.w) * t
    + 3.0 * (-p.x + 3.0 * p.y - 3.0 * p.z + p.w) * t * t);
}
`;
const SAND_VERT_NORMAL = `
ivec2 tsz = textureSize(uH, 0);
vec2 cp = clamp(aCell, vec2(0.0), vec2(tsz) - 1.0);
ivec2 i0 = ivec2(min(floor(cp), vec2(tsz) - 2.0));
vec2 ft = cp - vec2(i0);
int xm = max(i0.x - 1, 0), x2 = min(i0.x + 2, tsz.x - 1);
int ym = max(i0.y - 1, 0), y2 = min(i0.y + 2, tsz.y - 1);
vec4 c00 = texelFetch(uH, i0, 0);
vec4 c10 = texelFetch(uH, ivec2(i0.x + 1, i0.y), 0);
vec4 c01 = texelFetch(uH, ivec2(i0.x, i0.y + 1), 0);
vec4 c11 = texelFetch(uH, ivec2(i0.x + 1, i0.y + 1), 0);
vec4 r0 = vec4(texelFetch(uH, ivec2(xm, ym), 0).r, texelFetch(uH, ivec2(i0.x, ym), 0).r,
               texelFetch(uH, ivec2(i0.x + 1, ym), 0).r, texelFetch(uH, ivec2(x2, ym), 0).r);
vec4 r1 = vec4(texelFetch(uH, ivec2(xm, i0.y), 0).r, c00.r, c10.r,
               texelFetch(uH, ivec2(x2, i0.y), 0).r);
vec4 r2 = vec4(texelFetch(uH, ivec2(xm, i0.y + 1), 0).r, c01.r, c11.r,
               texelFetch(uH, ivec2(x2, i0.y + 1), 0).r);
vec4 r3 = vec4(texelFetch(uH, ivec2(xm, y2), 0).r, texelFetch(uH, ivec2(i0.x, y2), 0).r,
               texelFetch(uH, ivec2(i0.x + 1, y2), 0).r, texelFetch(uH, ivec2(x2, y2), 0).r);
vec4 rowVals = vec4(crVal(r0, ft.x), crVal(r1, ft.x), crVal(r2, ft.x), crVal(r3, ft.x));
vec4 rowDers = vec4(crDer(r0, ft.x), crDer(r1, ft.x), crDer(r2, ft.x), crDer(r3, ft.x));
float hCR = crVal(rowVals, ft.y);
float dhdx = crVal(rowDers, ft.y) / uGrid.z;
float dhdz = crDer(rowVals, ft.y) / uGrid.z;
vec2 bf = ft * ft * (3.0 - 2.0 * ft);
vec4 sH = mix(mix(c00, c10, bf.x), mix(c01, c11, bf.x), bf.y);
float hMin = min(min(c00.r, c10.r), min(c01.r, c11.r));
float hMax = max(max(c00.r, c10.r), max(c01.r, c11.r));
// Clamp spline overshoot, keep the surface on/above the solid base, then
// add +-1.5 cm of organic micro-relief where the sand is deep enough to
// carry it (visual only; CPU heightfield and digging are unchanged).
float sandY = clamp(hCR, hMin - 0.03, hMax + 0.03);
sandY = max(sandY, sH.g - 0.015);
float micro = (sandNoise(position.xz * 1.35 + 4.7) - 0.5) * 0.03
            + (sandNoise(position.xz * 3.1 + 9.2) - 0.5) * 0.012;
sandY += micro * clamp((sH.r - sH.g) / 0.25, 0.0, 1.0);
vec3 objectNormal = normalize(vec3(-dhdx, 1.0, -dhdz));
vNW = objectNormal;
vDepth = sH.r - sH.g;
vCliff = cliffAt(ivec2(round(cp)), sH.g, tsz);
vPlot = sH.a;
vDug = clamp((sH.b - sH.r) * 6.0, 0.0, 1.0);
`;
const SAND_VERT_BEGIN = `
vec3 transformed = vec3(position.x, sandY, position.z);
vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const SAND_VERT_HEAD_DEPTH = `
uniform sampler2D uH;
uniform vec4 uGrid;
attribute vec2 aCell;
varying float vDepth;
varying float vCliff;
varying vec3 vW;
float cliffAt(ivec2 cc, float b, ivec2 tsz) {
  float bL = texelFetch(uH, ivec2(max(cc.x - 1, 0), cc.y), 0).g;
  float bR = texelFetch(uH, ivec2(min(cc.x + 1, tsz.x - 1), cc.y), 0).g;
  float bD = texelFetch(uH, ivec2(cc.x, max(cc.y - 1, 0)), 0).g;
  float bU = texelFetch(uH, ivec2(cc.x, min(cc.y + 1, tsz.y - 1)), 0).g;
  float m = max(max(abs(b - bL), abs(b - bR)), max(abs(b - bD), abs(b - bU)));
  return step(0.3, m);
}
float sandHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float sandNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = sandHash(i), b = sandHash(i + vec2(1.0, 0.0));
  float c = sandHash(i + vec2(0.0, 1.0)), d = sandHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec4 sandBilinear(vec2 cp, ivec2 tsz) {
  cp = clamp(cp, vec2(0.0), vec2(tsz) - 1.0);
  ivec2 i0 = ivec2(min(floor(cp), vec2(tsz) - 2.0));
  vec2 ft = cp - vec2(i0);
  vec2 bf = ft * ft * (3.0 - 2.0 * ft);
  vec4 c00 = texelFetch(uH, i0, 0);
  vec4 c10 = texelFetch(uH, ivec2(i0.x + 1, i0.y), 0);
  vec4 c01 = texelFetch(uH, ivec2(i0.x, i0.y + 1), 0);
  vec4 c11 = texelFetch(uH, ivec2(i0.x + 1, i0.y + 1), 0);
  return mix(mix(c00, c10, bf.x), mix(c01, c11, bf.x), bf.y);
}
`;
const SAND_VERT_BEGIN_DEPTH = `
ivec2 tsz = textureSize(uH, 0);
vec4 sH = sandBilinear(aCell, tsz);
vDepth = sH.r - sH.g;
vCliff = cliffAt(ivec2(round(clamp(aCell, vec2(0.0), vec2(tsz) - 1.0))), sH.g, tsz);
float sandY = max(sH.r, sH.g - 0.015);
float micro = (sandNoise(position.xz * 1.35 + 4.7) - 0.5) * 0.03
            + (sandNoise(position.xz * 3.1 + 9.2) - 0.5) * 0.012;
sandY += micro * clamp((sH.r - sH.g) / 0.25, 0.0, 1.0);
vec3 transformed = vec3(position.x, sandY, position.z);
vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const SAND_FRAG_HEAD = `
uniform sampler2D uRipple;
uniform sampler2D uRippleN;
uniform sampler2D uLoose;
uniform sampler2D uLooseN;
uniform vec3 uTintA;
uniform vec3 uTintB;
uniform vec4 uRing;
uniform vec3 uRingCol;
uniform float uRingY;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uSparkle;
varying float vDepth;
varying float vDug;
varying float vPlot;
varying vec3 vW;
varying vec3 vNW;
varying float vCliff;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sandNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = h21(i), b = h21(i + vec2(1.0, 0.0));
  float c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;
const SAND_FRAG_DISCARD = `
if (vCliff > 0.001) {
  vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
  if (abs(fn.y) < 0.5) discard;
}
// Organic edge feather (#17): thin sand does not end on the rectangular
// plot contour or on a fixed depth line where it meets the asphalt. The
// effective depth is perturbed by two scales of world-space noise, so
// spilled sand thins out in irregular tongues over roughly 1-3 m, and
// the lot boundary itself is noise-warped by about +-1.3 m. Inside the
// lot the feather is a screen-door blend into the asphalt below;
// outside the lot nothing is discarded (the mesh is the ground there),
// thin/scraped areas shade as packed earth instead of see-through holes.
float nBig = sandNoise(vW.xz * 0.42 + 1.3);
float nMid = sandNoise(vW.xz * 1.9 + 7.1);
float nGx = sandNoise(vW.xz * 1.9 + vec2(0.45, 0.0) + 7.1) - nMid;
float nGz = sandNoise(vW.xz * 1.9 + vec2(0.0, 0.45) + 7.1) - nMid;
float featherDepth = vDepth + (nBig - 0.5) * 0.075 + (nMid - 0.5) * 0.03;
float thinK = smoothstep(0.0, 0.09, featherDepth);
vec2 lotQ = abs(vW.xz - vec2(${((LOT.x0 + LOT.x1) / 2).toFixed(1)}, ${((LOT.z0 + LOT.z1) / 2).toFixed(1)}))
          - vec2(${((LOT.x1 - LOT.x0) / 2).toFixed(1)}, ${((LOT.z1 - LOT.z0) / 2).toFixed(1)});
float lotD = length(max(lotQ, vec2(0.0))) + min(max(lotQ.x, lotQ.y), 0.0)
           + (nBig - 0.5) * 2.6;
float inLotK = 1.0 - smoothstep(-0.5, 1.8, lotD);
float coverK = mix(1.0, thinK, inLotK);
if (coverK < ign(gl_FragCoord.xy)) discard;
`;
const SAND_FRAG_ALBEDO = `
vec2 suv = vec2(vW.x, -vW.z) + (vec2(nBig, nMid) - 0.5) * 0.55;
vec3 rip = texture2D(uRipple, suv * 0.22).rgb;
vec3 rip2 = texture2D(uRipple, suv * 0.053 + 0.37).rgb;
vec3 loo = texture2D(uLoose, suv * 0.45).rgb;
float lum = dot(rip, vec3(0.333));
vec3 dune = uTintA * (0.42 + 0.42 * lum) * (0.88 + 0.24 * dot(rip2, vec3(0.333)));
vec3 dug = uTintB * (0.5 + 0.7 * dot(loo, vec3(0.333))) * 0.85;
float dugK = smoothstep(0.0, 1.0, vDug);
vec3 sandCol = mix(dune, dug, dugK);
sandCol *= 1.0 - 0.12 * dugK * smoothstep(0.1, 1.2, vDepth);
sandCol *= (0.93 + 0.14 * nBig) * (0.96 + 0.08 * nMid);
vec3 earth = uTintB * 0.52 * (0.75 + 0.5 * nMid);
float groundK = mix(thinK, 1.0, inLotK);
sandCol = mix(earth, sandCol, groundK);
float rd = length(vW.xz - uRing.xy);
float near = (1.0 - smoothstep(0.12, 0.4, abs(vW.y - uRingY))) * smoothstep(0.35, 0.7, normalize(vNW).y);
float ring = (1.0 - smoothstep(0.012, 0.03, abs(rd - uRing.z))) * uRing.w * near;
float inside = (1.0 - smoothstep(uRing.z * 0.5, uRing.z, rd)) * uRing.w * near;
sandCol = mix(sandCol, sandCol * 1.1 + 0.03, inside * 0.45);
diffuseColor.rgb = sandCol;
`;
const SAND_FRAG_NORMAL = `
{
  vec3 Nw = normalize(vNW);
  vec3 T = normalize(vec3(1.0, 0.0, 0.0) - Nw * Nw.x);
  vec3 B = normalize(cross(Nw, T));
  // Mid-scale organic normal perturbation, stronger on mound faces:
  // breaks any straight cell-aligned shading lines left by the grid.
  float slopeK = clamp(1.0 - Nw.y, 0.0, 1.0);
  Nw = normalize(Nw + (T * nGx + B * nGz) * (0.55 + 1.15 * slopeK)
                     * (0.35 + 0.65 * groundK));
  vec3 nR = texture2D(uRippleN, suv * 0.22).xyz * 2.0 - 1.0;
  vec3 nL = texture2D(uLooseN, suv * 0.45).xyz * 2.0 - 1.0;
  vec3 nt = normalize(mix(nR * vec3(1.15, 1.15, 1.0), nL * vec3(0.9, 0.9, 1.0), dugK));
  vec3 nW = normalize(T * nt.x + B * nt.y + Nw * nt.z);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}
`;
const SAND_FRAG_EMISSIVE = `
#include <emissivemap_fragment>
{
  vec2 gp = floor(vW.xz * 70.0);
  float g = h21(gp);
  if (g > 0.986) {
    vec3 gn = normalize(vec3(h21(gp + 1.7) - 0.5, 0.6, h21(gp + 3.1) - 0.5));
    vec3 V = normalize(cameraPosition - vW);
    vec3 Hh = normalize(V + uSunDir);
    float sp = pow(max(dot(gn, Hh), 0.0), 60.0);
    float dist = length(cameraPosition - vW);
    totalEmissiveRadiance += vec3(1.0, 0.93, 0.75) * sp * 2.2 * uSparkle * (1.0 - smoothstep(4.0, 16.0, dist)) * (1.0 - dugK * 0.6);
  }
  totalEmissiveRadiance += uRingCol * ring * 0.45;
}
`;

class SandView {
  constructor(field) {
    this.field = field;
    const { nx, nz } = field;
    this.data = new Float32Array(nx * nz * 4);
    this.tex = new THREE.DataTexture(this.data, nx, nz, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.syncAll();
    this.uniforms = {
      uH: { value: this.tex },
      uGrid: { value: new THREE.Vector4(field.x0, field.z0, field.cell, nx) },
      uRipple: { value: rippleTexture() },
      uRippleN: { value: rippleNormalTexture() },
      uLoose: { value: looseTexture() },
      uLooseN: { value: looseNormalTexture() },
      uTintA: { value: new THREE.Color('#e8b977') },
      uTintB: { value: new THREE.Color('#c99a5e') },
      uRing: { value: new THREE.Vector4(0, 0, 0, 0) },
      uRingCol: { value: new THREE.Color(1, 0.62, 0.1) },
      uRingY: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      uTime: { value: 0 },
      uSparkle: { value: 1 }
    };
    const u = this.uniforms;
    // 2x render subdivision (0.25 m verts over the 0.5 m CPU cells):
    // ~71k verts / ~141k tris, same fragment cost, no smaller CPU cells.
    const SUB = 2, rx = (nx - 1) * SUB + 1, rz = (nz - 1) * SUB + 1;
    const pos = new Float32Array(rx * rz * 3);
    const cellA = new Float32Array(rx * rz * 2);
    for (let j = 0; j < rz; j++) for (let i = 0; i < rx; i++) {
      const k = j * rx + i;
      pos[k * 3] = field.x0 + (i / SUB) * field.cell;
      pos[k * 3 + 1] = 0;
      pos[k * 3 + 2] = field.z0 + (j / SUB) * field.cell;
      cellA[k * 2] = i / SUB; cellA[k * 2 + 1] = j / SUB;
    }
    const idx = new Uint32Array((rx - 1) * (rz - 1) * 6);
    let t = 0;
    for (let j = 0; j < rz - 1; j++) for (let i = 0; i < rx - 1; i++) {
      const a = j * rx + i, b = a + 1, c = a + rx, d = c + 1;
      if ((i + j) & 1) { idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d; }
      else { idx[t++] = a; idx[t++] = c; idx[t++] = d; idx[t++] = a; idx[t++] = d; idx[t++] = b; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aCell', new THREE.BufferAttribute(cellA, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(field.x0 + field.width / 2, 0, field.z0 + field.depth / 2),
      Math.hypot(field.width, field.depth));
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 });
    this.material.envMapIntensity = 0.5;
    this.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = SAND_VERT_HEAD + s.vertexShader
        .replace('#include <beginnormal_vertex>', SAND_VERT_NORMAL)
        .replace('#include <begin_vertex>', SAND_VERT_BEGIN);
      s.fragmentShader = SAND_FRAG_HEAD + s.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + SAND_FRAG_DISCARD)
        .replace('#include <map_fragment>', SAND_FRAG_ALBEDO)
        .replace('#include <normal_fragment_maps>', SAND_FRAG_NORMAL)
        .replace('#include <emissivemap_fragment>', SAND_FRAG_EMISSIVE);
    };
    this.material.customProgramCacheKey = () => 'sand-v4';
    const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depthMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uH: u.uH, uGrid: u.uGrid });
      s.vertexShader = SAND_VERT_HEAD_DEPTH + s.vertexShader.replace('#include <begin_vertex>', SAND_VERT_BEGIN_DEPTH);
      s.fragmentShader = 'varying float vDepth;\n' + s.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\nif (vDepth < 0.01) discard;');
    };
    depthMat.customProgramCacheKey = () => 'sand-depth-v4';
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.customDepthMaterial = depthMat;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }
  sync() {
    const f = this.field, d = f.dirty;
    if (!d) return;
    const nx = f.nx;
    for (let j = d.j0; j <= d.j1; j++) {
      for (let i = d.i0; i <= d.i1; i++) {
        const k = j * nx + i;
        this.data[k * 4] = f.top[k];
        this.data[k * 4 + 1] = f.base[k];
        this.data[k * 4 + 2] = f.orig[k];
        this.data[k * 4 + 3] = f.plot[k];
      }
    }
    this.tex.needsUpdate = true;
    f.dirty = null;
  }
  syncAll() {
    const f = this.field;
    for (let k = 0; k < f.top.length; k++) {
      this.data[k * 4] = f.top[k];
      this.data[k * 4 + 1] = f.base[k];
      this.data[k * 4 + 2] = f.orig[k];
      this.data[k * 4 + 3] = f.plot[k];
    }
    this.tex.needsUpdate = true;
    f.dirty = null;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    if (this.mesh.customDepthMaterial) this.mesh.customDepthMaterial.dispose();
    this.tex.dispose();
  }
  setRing(x, z, y, radius, strength) {
    this.uniforms.uRing.value.set(x, z, radius, strength);
    this.uniforms.uRingY.value = y;
  }
}

/* ---------------- Post-processing: one cheap merged pass ----------------
   Manual fullscreen pipeline (global THREE r149, no addons):
   scene -> HalfFloat MSAA target -> bright pass (threshold 0.85) -> 2-pass
   gaussian blur at half res -> composite (bloom add + ACES + warm grade +
   vignette + sRGB encode). No SSAO / DoF / SSR. */
const POST_QUAD_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const POST_BRIGHT_FRAG = `
uniform sampler2D tDiffuse;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  gl_FragColor = vec4(max(c - vec3(uThreshold), 0.0), 1.0);
}
`;
const POST_BLUR_FRAG = `
uniform sampler2D tDiffuse;
uniform vec2 uDir;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227027;
  vec2 o1 = uDir * uTexel * 1.384615;
  vec2 o2 = uDir * uTexel * 3.230769;
  c += texture2D(tDiffuse, vUv + o1).rgb * 0.3162162;
  c += texture2D(tDiffuse, vUv - o1).rgb * 0.3162162;
  c += texture2D(tDiffuse, vUv + o2).rgb * 0.0702703;
  c += texture2D(tDiffuse, vUv - o2).rgb * 0.0702703;
  gl_FragColor = vec4(c, 1.0);
}
`;
const POST_COMPOSITE_FRAG = `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uVignette;
varying vec2 vUv;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloomStrength;
  c = aces(c);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.14);
  c *= vec3(1.05, 1.0, 0.96);
  c = pow(c, vec3(1.0 / 2.2));
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * dot(d, d) * 2.2;
  gl_FragColor = vec4(c, 1.0);
}
`;
class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.bloomOn = true;
    this.cam = new THREE.Camera();
    this.scene = new THREE.Scene();
    const geo = new THREE.PlaneGeometry(2, 2);
    this.brightMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.85 } },
      vertexShader: POST_QUAD_VERT, fragmentShader: POST_BRIGHT_FRAG, depthTest: false, depthWrite: false
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uTexel: { value: new THREE.Vector2(0.002, 0.002) } },
      vertexShader: POST_QUAD_VERT, fragmentShader: POST_BLUR_FRAG, depthTest: false, depthWrite: false
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uBloomStrength: { value: 0.5 }, uVignette: { value: 0.32 } },
      vertexShader: POST_QUAD_VERT, fragmentShader: POST_COMPOSITE_FRAG, depthTest: false, depthWrite: false
    });
    this.quad = new THREE.Mesh(geo, this.compMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.rtScene = null; this.rtBloomA = null; this.rtBloomB = null;
    this.resize();
  }
  makeRT(w, h, samples) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      samples: samples || 0, depthBuffer: true, stencilBuffer: false
    });
  }
  resize() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(2, size.x | 0), h = Math.max(2, size.y | 0);
    if (this.rtScene) { this.rtScene.dispose(); this.rtBloomA.dispose(); this.rtBloomB.dispose(); }
    this.rtScene = this.makeRT(w, h, 4);
    this.rtBloomA = this.makeRT(w >> 1, h >> 1, 0);
    this.rtBloomB = this.makeRT(w >> 1, h >> 1, 0);
    this.blurMat.uniforms.uTexel.value.set(1 / (w >> 1), 1 / (h >> 1));
  }
  render(scene, camera) {
    const r = this.renderer;
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    if (this.bloomOn) {
      this.quad.material = this.brightMat;
      this.brightMat.uniforms.tDiffuse.value = this.rtScene.texture;
      r.setRenderTarget(this.rtBloomA);
      r.render(this.scene, this.cam);
      this.quad.material = this.blurMat;
      this.blurMat.uniforms.tDiffuse.value = this.rtBloomA.texture;
      this.blurMat.uniforms.uDir.value.set(1, 0);
      r.setRenderTarget(this.rtBloomB);
      r.render(this.scene, this.cam);
      this.blurMat.uniforms.tDiffuse.value = this.rtBloomB.texture;
      this.blurMat.uniforms.uDir.value.set(0, 1);
      r.setRenderTarget(this.rtBloomA);
      r.render(this.scene, this.cam);
      this.compMat.uniforms.tBloom.value = this.rtBloomA.texture;
    } else {
      this.compMat.uniforms.tBloom.value = this.rtBloomA.texture; // stale/empty, strength 0
      this.compMat.uniforms.uBloomStrength.value = 0;
    }
    this.quad.material = this.compMat;
    this.compMat.uniforms.tScene.value = this.rtScene.texture;
    r.setRenderTarget(null);
    r.render(this.scene, this.cam);
  }
}

/* ---------------- Three.js scene ---------------- */
let renderer, scene, camera, postFX, sandView, field;
let kgPerM3 = 1; // game kg per m3 of sand (set from the built field)
let hopperPos = new THREE.Vector3(10, 0, 4);
let terminalPos = new THREE.Vector3(-10, 0, 4);
let GATE = { x: 0, z: -28, half: 4.5 }; // stage gate (replaced from stage data by loadStage)
let gateBarrier = null, gateBarrierMat = null, gateArrow = null;
let gateGroup = null, gateSign = null, duneMat = null, decorGroup = null;
let handTool = null, sandMound = null;
let WORLD_BOUND_X = 33, WORLD_BOUND_Z = 30; // replaced from stage bounds by loadStage
const colliders = []; // circles {x, z, r} — palms, lamps, gate posts
/* Rectangular colliders {x, z, hx, hz} (centre + half extents, axis-aligned):
   every fence panel and both buildings. Player collision pushes out of
   these, and digging is blocked through/under them (Issue #16). */
const boxColliders = [];
const PLAYER_RADIUS = 0.45;
function addBoxCollider(x, z, hx, hz) { boxColliders.push({ x, z, hx, hz }); }
let sun = null;

/* MeshStandardMaterial with the rig's env intensity. */
function std(params) {
  const m = new THREE.MeshStandardMaterial(params);
  m.envMapIntensity = 0.5;
  return m;
}

/* Procedural environment map: gradient sky + warm ground + bright sun disc.
   No file to download; PMREM gives every standard material soft IBL. */
function makeEnvironment() {
  const envScene = new THREE.Scene();
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#7ec8f0');
  grad.addColorStop(0.55, '#bfe3f0');
  grad.addColorStop(0.62, '#e8d9a8');
  grad.addColorStop(1, '#caa26a');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const skyTex = new THREE.CanvasTexture(c);
  skyTex.encoding = THREE.sRGBEncoding;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide }));
  envScene.add(sky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(50, 24),
    new THREE.MeshBasicMaterial({ color: 0xcaa26a }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -2;
  envScene.add(ground);
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(6, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff6d8 }));
  sunDisc.position.set(18, 26, 10); sunDisc.lookAt(0, 0, 0);
  envScene.add(sunDisc);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return tex;
}

function makePalm(x, z, scale) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.26, 3.4, 8),
    std({ color: 0x8a6b45, roughness: 0.95 })
  );
  trunk.position.y = 1.7; trunk.rotation.z = (Math.random() - .5) * 0.14;
  trunk.castShadow = true;
  g.add(trunk);
  const frondMat = std({ color: 0x3f8f43, roughness: 0.9 });
  for (let i = 0; i < 8; i++) {
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.8, 5), frondMat);
    const a = (i / 8) * Math.PI * 2;
    frond.position.set(Math.cos(a) * 1.05, 3.7, Math.sin(a) * 1.05);
    frond.rotation.set(Math.sin(a) * 1.05, 0, -Math.cos(a) * 1.05);
    frond.scale.set(1, 1, 0.26);
    frond.castShadow = true;
    g.add(frond);
  }
  const nut = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6),
    std({ color: 0x6b4a2a, roughness: 0.9 }));
  nut.position.y = 3.45; g.add(nut);
  g.position.set(x, 0, z);
  g.scale.setScalar(scale || 1);
  (decorGroup || scene).add(g);
  colliders.push({ x, z, r: 0.5, decor: true });
}

function makeHopper() {
  const g = new THREE.Group();
  const yellow = std({ color: 0xeab308, roughness: 0.5, metalness: 0.35 });
  const grey = std({ color: 0x6b7280, roughness: 0.6, metalness: 0.5 });
  const dark = std({ color: 0x374151, roughness: 0.7, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.9, 2.3), yellow);
  body.position.y = 1.55; body.castShadow = true; g.add(body);
  const funnel = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.6, 4), grey);
  funnel.position.y = 3.3; funnel.rotation.y = Math.PI / 4; funnel.castShadow = true; g.add(funnel);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.28, 2.6), dark);
  rim.position.y = 2.6; g.add(rim);
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.7), grey);
  chute.position.set(0, 1.0, 1.35); chute.rotation.x = 0.3; g.add(chute);
  [[-1.25, -0.9], [1.25, -0.9], [-1.25, 0.9], [1.25, 0.9]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.8, 0.24), dark);
    leg.position.set(lx, 0.4, lz); g.add(leg);
  });
  const sackMat = std({ color: 0xd9a066, roughness: 0.95 });
  for (let i = 0; i < 3; i++) {
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), sackMat);
    sack.scale.set(1, 0.75, 1);
    sack.position.set(2.1 + (i % 2) * 0.7, 0.38, -0.6 + i * 0.7);
    sack.castShadow = true;
    g.add(sack);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2),
    new THREE.MeshBasicMaterial({ map: signTexture('SAND DEPOSIT', '#111827', '#facc15') }));
  sign.position.set(0, 2.0, 1.16); g.add(sign);
  g.position.set(hopperPos.x, 0.03, hopperPos.z);
  scene.add(g);
  addBoxCollider(hopperPos.x, hopperPos.z + 0.15, 1.65, 1.35); // body + chute footprint
}

function makeTerminal() {
  const g = new THREE.Group();
  const blue = std({ color: 0x1e6fd9, roughness: 0.55, metalness: 0.15 });
  const white = std({ color: 0xf1f5f9, roughness: 0.6 });
  const dark = std({ color: 0x1e293b, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.7, 2.4), blue);
  body.position.y = 1.35; body.castShadow = true; g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.22, 2.9), white);
  roof.position.y = 2.85; roof.castShadow = true; g.add(roof);
  const awning = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.0),
    std({ map: stripeTexture('#ffffff', '#1e6fd9'), roughness: 0.8 }));
  awning.position.set(0, 2.35, 1.45); awning.rotation.x = -0.5; g.add(awning);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.9, 0.7), white);
  counter.position.set(0, 0.45, 1.45); counter.castShadow = true; g.add(counter);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.4),
    new THREE.MeshBasicMaterial({ map: signTexture('DESERT SUPPLY', '#ffffff', '#1e6fd9') }));
  sign.position.set(0, 1.75, 1.22); g.add(sign);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.9),
    std({ color: 0x0f172a, roughness: 0.25, metalness: 0.6 }));
  win.position.set(1.72, 1.7, 0); win.rotation.y = Math.PI / 2; g.add(win);
  g.position.set(terminalPos.x, 0.03, terminalPos.z);
  scene.add(g);
  addBoxCollider(terminalPos.x, terminalPos.z + 0.3, 1.75, 1.55); // body + counter footprint
}

function makeGate() {
  const g = new THREE.Group();
  const postMat = std({ color: 0x8b5e3c, roughness: 0.8 });
  [-GATE.half, GATE.half].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.6, 0.6), postMat);
    post.position.set(px, 1.8, 0); post.castShadow = true; g.add(post);
    addBoxCollider(GATE.x + px, GATE.z, 0.35, 0.35);
  });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(GATE.half * 2 + 1.2, 0.7, 0.7),
    std({ color: 0x6b4423, roughness: 0.8 }));
  beam.position.y = 3.8; beam.castShadow = true; g.add(beam);
  gateSign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1),
    new THREE.MeshBasicMaterial({ map: signTexture('STAGE 2', '#111827', '#facc15') }));
  gateSign.position.set(0, 3.8, 0.42); g.add(gateSign);
  // the locked barrier: a visible glowing plane across the gate span
  gateBarrierMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b, transparent: true, opacity: 0.55, side: THREE.DoubleSide
  });
  gateBarrier = new THREE.Mesh(new THREE.PlaneGeometry(GATE.half * 2 - 0.6, 3.1), gateBarrierMat);
  gateBarrier.position.set(0, 1.7, 0);
  g.add(gateBarrier);
  // guidance arrow (hidden until the stage is complete)
  gateArrow = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd94d }));
  cone.rotation.x = Math.PI; // tip points down
  gateArrow.add(cone);
  gateArrow.position.set(0, 5.6, 0);
  gateArrow.visible = false;
  g.add(gateArrow);
  g.position.set(GATE.x, 0, GATE.z);
  gateGroup = g;
  scene.add(g);
  // the fence runs either side of the gate are part of makeFences()
}

/* Full perimeter fence (Issue #16): panels around the whole arena with a
   rectangular collider per panel, plus the lot fence. The north run sits on
   the gate line and leaves the gate span open — the only way out, and only
   once the stage gate opens. Geometries/materials are shared by all panels. */
let fencePanelGeo = null, fencePostGeo = null, fenceMats = null, fencePostMat = null, fencePanelCount = 0;
function fencePanel(x, z, rotY, len, ci) {
  if (!fencePanelGeo) {
    fencePanelGeo = new THREE.BoxGeometry(3.0, 2.4, 0.12);
    fencePostGeo = new THREE.BoxGeometry(0.14, 2.55, 0.14);
    fenceMats = [['#f97316', '#ea580c'], ['#2563eb', '#1d4ed8'], ['#9ca3af', '#6b7280']]
      .map(p => std({ map: fenceTexture(p[0], p[1]), roughness: 0.8 }));
    fencePostMat = std({ color: 0x374151, roughness: 0.7 });
  }
  const m = new THREE.Mesh(fencePanelGeo, fenceMats[ci % fenceMats.length]);
  m.position.set(x, 1.2, z);
  m.rotation.y = rotY;
  m.scale.x = len / 3.0;
  m.castShadow = true;
  scene.add(m);
  const post = new THREE.Mesh(fencePostGeo, fencePostMat);
  post.position.set(x + (rotY === 0 ? len / 2 : 0), 1.27, z + (rotY === 0 ? 0 : len / 2));
  scene.add(post);
  // rectangular collider matching the panel footprint
  if (rotY === 0) addBoxCollider(x, z, len / 2, 0.09);
  else addBoxCollider(x, z, 0.09, len / 2);
  fencePanelCount++;
}
/* Axis-aligned run of panels from (x0, z0) to (x1, z1), split into equal
   panels of at most 3 m so there are no gaps. Returns the next colour index. */
function fenceRun(x0, z0, x1, z1, ci) {
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(len / 3.0));
  const panelLen = len / n;
  const rotY = Math.abs(dx) >= Math.abs(dz) ? 0 : Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    fencePanel(x0 + dx * t, z0 + dz * t, rotY, panelLen, ci++);
  }
  return ci;
}
function makeFences() {
  const bx = WORLD_BOUND_X, bz = WORLD_BOUND_Z;
  let ci = 0;
  // arena perimeter: north run on the gate line, gate span left open
  ci = fenceRun(-bx, GATE.z, GATE.x - GATE.half, GATE.z, ci);
  ci = fenceRun(GATE.x + GATE.half, GATE.z, bx, GATE.z, ci);
  ci = fenceRun(-bx, GATE.z, -bx, bz, ci);   // west
  ci = fenceRun(bx, GATE.z, bx, bz, ci);     // east
  ci = fenceRun(-bx, bz, bx, bz, ci);        // south
  // lot fence (hub yard): south + sides, open to the sand at the north end
  ci = fenceRun(LOT.x0 - 0.6, LOT.z1 + 0.6, LOT.x1 + 0.6, LOT.z1 + 0.6, ci);
  ci = fenceRun(LOT.x0 - 0.6, LOT.z0, LOT.x0 - 0.6, LOT.z1 + 0.6, ci);
  ci = fenceRun(LOT.x1 + 0.6, LOT.z0, LOT.x1 + 0.6, LOT.z1 + 0.6, ci);
}

/* Push the player (a circle of PLAYER_RADIUS) out of every rectangular
   collider along the shallowest axis, so panels/buildings block movement
   but the player can still slide along them. Two passes settle corners. */
function resolveBoxColliders() {
  for (let pass = 0; pass < 2; pass++) {
    for (const b of boxColliders) {
      const dx = player.pos.x - b.x, dz = player.pos.z - b.z;
      const px = b.hx + PLAYER_RADIUS - Math.abs(dx);
      if (px <= 0) continue;
      const pz = b.hz + PLAYER_RADIUS - Math.abs(dz);
      if (pz <= 0) continue;
      if (px < pz) player.pos.x = b.x + (dx >= 0 ? 1 : -1) * (b.hx + PLAYER_RADIUS);
      else player.pos.z = b.z + (dz >= 0 ? 1 : -1) * (b.hz + PLAYER_RADIUS);
    }
    // the closed stage gate blocks its span like a fence panel
    if (!gateOpen) {
      const dx = player.pos.x - GATE.x, dz = player.pos.z - GATE.z;
      const px = GATE.half + PLAYER_RADIUS - Math.abs(dx);
      const pz = 0.15 + PLAYER_RADIUS - Math.abs(dz);
      if (px > 0 && pz > 0) {
        if (px < pz) player.pos.x = GATE.x + (dx >= 0 ? 1 : -1) * (GATE.half + PLAYER_RADIUS);
        else player.pos.z = GATE.z + (dz >= 0 ? 1 : -1) * (0.15 + PLAYER_RADIUS);
      }
    }
  }
}
function makeLamp(x, z) {
  const g = new THREE.Group();
  const poleMat = std({ color: 0x374151, roughness: 0.6, metalness: 0.5 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.2, 8), poleMat);
  pole.position.y = 2.6; pole.castShadow = true; g.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.09, 0.09), poleMat);
  arm.position.set(0.5, 5.1, 0); g.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3),
    std({ color: 0x1f2937, roughness: 0.5, emissive: 0xffe9a8, emissiveIntensity: 0.9 }));
  head.position.set(1.0, 5.05, 0); g.add(head);
  g.position.set(x, 0, z);
  (decorGroup || scene).add(g);
  colliders.push({ x, z, r: 0.3, decor: true });
}

/* Stage decorations from data: palms + lamps in a group that loadStage
   rebuilds per stage (props with gameplay roles arrive in Issue #18). */
function buildDecorations(stage) {
  if (decorGroup) { scene.remove(decorGroup); }
  decorGroup = new THREE.Group();
  scene.add(decorGroup);
  for (let i = colliders.length - 1; i >= 0; i--) if (colliders[i].decor) colliders.splice(i, 1);
  (stage.decorations.palms || []).forEach(([x, z, s]) => makePalm(x, z, s));
  (stage.decorations.lamps || []).forEach(([x, z]) => makeLamp(x, z));
}

function makeDunes() {
  const mat = std({ color: 0xd9b380, roughness: 0.95 });
  duneMat = mat;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const r = 58 + Math.random() * 26;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(16 + Math.random() * 14, 20, 12), mat);
    dune.scale.y = 0.2 + Math.random() * 0.12;
    dune.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    scene.add(dune);
  }
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.15 + i * 0.14);
    const r = 44 + Math.random() * 8;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(12 + Math.random() * 6, 18, 10), mat);
    dune.scale.y = 0.24;
    dune.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    scene.add(dune);
  }
}

function makeSandstorm() {
  const cols = [0xb98a4e, 0xa87a3f, 0xc49a5e, 0x9c713a];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.12;
    const r = 104 + Math.random() * 18;
    const cloud = new THREE.Mesh(
      new THREE.SphereGeometry(11 + Math.random() * 8, 12, 8),
      std({ color: cols[i % cols.length], roughness: 1 })
    );
    cloud.scale.y = 0.5 + Math.random() * 0.25;
    cloud.position.set(Math.cos(a) * r, 3 + Math.random() * 4, Math.sin(a) * r);
    scene.add(cloud);
  }
}

function makeClouds() {
  const mat = std({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.9 });
  for (let i = 0; i < 7; i++) {
    const cl = new THREE.Group();
    for (let j = 0; j < 3; j++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(2.4 + Math.random() * 1.6, 10, 8), mat);
      s.scale.y = 0.45; s.position.set(j * 3 - 3, Math.random(), 0);
      cl.add(s);
    }
    cl.position.set((Math.random() - .5) * 140, 26 + Math.random() * 10, (Math.random() - .5) * 140);
    scene.add(cl);
  }
}

function initScene() {
  // Colour pipeline (r149): proper sRGB working space + physical lights,
  // tone mapping + sRGB encode happen in the post composite shader.
  THREE.ColorManagement.legacyMode = false;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.physicallyCorrectLights = true;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputEncoding = THREE.LinearEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(currentStage.palette.sky); // stage sky
  scene.fog = new THREE.Fog(currentStage.palette.sky, 65, 190); // same colour as the sky
  scene.environment = makeEnvironment();

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 14);
  scene.add(camera);

  // 5-fix lighting rig: hemisphere fill + ONE warm shadow sun, fitted frustum
  scene.add(new THREE.HemisphereLight(0xbbddff, 0xcc9966, 0.6));
  sun = new THREE.DirectionalLight(0xfff2dd, 2.5);
  sun.castShadow = true;
  const isMobile = (window.devicePixelRatio || 1) > 1.5 || (window.innerWidth < 820);
  sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  sun.shadow.camera.left = -14; sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14; sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  // the sand terrain (heightfield) — the ground itself
  sandView = new SandView(field);
  sandView.uniforms.uTintA.value.set(currentStage.palette.tintA);
  sandView.uniforms.uTintB.value.set(currentStage.palette.tintB);
  scene.add(sandView.mesh);

  // parking lot — grey asphalt with white bay lines, over the flat lot base
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(30, 16),
    std({ map: asphaltTexture(), roughness: 0.95 }));
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(0, 0.05, 10);
  lot.receiveShadow = true;
  scene.add(lot);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(30.6, 0.18, 0.5),
    std({ color: 0x9ca3af, roughness: 0.9 }));
  curb.position.set(0, 0.09, 1.8); curb.receiveShadow = true; scene.add(curb);

  makeHopper(); makeTerminal(); makeGate(); makeFences(); makeDunes(); makeSandstorm(); makeClouds();
  buildDecorations(currentStage);
  initParticles();
  buildHandTool();
  postFX = new PostFX(renderer);
  postFX.bloomOn = !isTouch; // bloom on desktop, composite-only on phones
}

/* ---- sand + gold particles (pooled, zero per-frame allocation) ---- */
function makeParticleSystem(color, size) {
  const N = 240;
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    color, size, transparent: true, opacity: 0.95, sizeAttenuation: true
  }));
  points.frustumCulled = false;
  scene.add(points);
  const data = Array.from({ length: N }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  for (let i = 0; i < N; i++) arr[i * 3 + 1] = -10;
  return { points, data };
}
let sandParticles = null, goldParticles = null;
function initParticles() {
  sandParticles = makeParticleSystem(0xf2cf7e, 0.14);
  goldParticles = makeParticleSystem(0xffd94d, 0.2);
}
function spawnInto(sys, point, n, toward) {
  const arr = sys.points.geometry.attributes.position.array;
  let spawned = 0;
  for (let i = 0; i < sys.data.length && spawned < n; i++) {
    if (sys.data[i].life <= 0) {
      sys.data[i].life = 0.5 + Math.random() * 0.3;
      if (toward) {
        const dx = toward.x - point.x, dz = toward.z - point.z;
        const dl = Math.hypot(dx, dz) || 1;
        sys.data[i].vx = (dx / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
        sys.data[i].vy = 1.6 + Math.random() * 2.0;
        sys.data[i].vz = (dz / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
      } else {
        sys.data[i].vx = (Math.random() - .5) * 2.4;
        sys.data[i].vy = 2.0 + Math.random() * 2.6;
        sys.data[i].vz = (Math.random() - .5) * 2.4;
      }
      arr[i * 3] = point.x; arr[i * 3 + 1] = point.y; arr[i * 3 + 2] = point.z;
      spawned++;
    }
  }
}
function spawnParticles(point, n) { if (sandParticles) spawnInto(sandParticles, point, n, player.pos); }
function spawnGold(point, n) { if (goldParticles) spawnInto(goldParticles, point, n, null); }
function updateParticles(dt) {
  for (const sys of [sandParticles, goldParticles]) {
    if (!sys) continue;
    const arr = sys.points.geometry.attributes.position.array;
    for (let i = 0; i < sys.data.length; i++) {
      if (sys.data[i].life > 0) {
        sys.data[i].life -= dt;
        sys.data[i].vy -= 9.8 * dt;
        arr[i * 3] += sys.data[i].vx * dt;
        arr[i * 3 + 1] += sys.data[i].vy * dt;
        arr[i * 3 + 2] += sys.data[i].vz * dt;
        if (arr[i * 3 + 1] < 0.03 || sys.data[i].life <= 0) { sys.data[i].life = 0; arr[i * 3 + 1] = -10; }
      }
    }
    sys.points.geometry.attributes.position.needsUpdate = true;
  }
}

/* ---- floating +kg / +$ text (pooled DOM) ---- */
function spawnFloater(text, cls) {
  const el = document.createElement('div');
  el.className = 'floater ' + (cls || '');
  el.textContent = text;
  el.style.left = (50 + (Math.random() * 10 - 5)) + '%';
  el.style.top = (42 + Math.random() * 6) + '%';
  $('floaters').appendChild(el);
  setTimeout(() => el.remove(), 700);
}

/* ---- floating tool (NO hand — the reference shows only the tool) ---- */
function buildHandTool() {
  if (handTool) { camera.remove(handTool); }
  handTool = new THREE.Group();
  const silver = std({ color: 0xdfe3e8, roughness: 0.3, metalness: 0.8 });
  const white = std({ color: 0xf5f5f5, roughness: 0.4, metalness: 0.1 });
  const steel = std({ color: 0xc0c8d0, roughness: 0.3, metalness: 0.8 });
  const green = std({ color: 0x22c55e, roughness: 0.5, metalness: 0.1 });
  const darkGreen = std({ color: 0x16a34a, roughness: 0.5, metalness: 0.1 });
  if (state.tool === 'spoon') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.55, 8), white);
    handle.position.y = -0.06; handTool.add(handle);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), silver);
    bowl.scale.set(1, 0.42, 1.35); bowl.position.y = 0.27; handTool.add(bowl);
    // neck connecting handle to bowl
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.08, 8), silver);
    neck.position.y = 0.22; handTool.add(neck);
  } else if (state.tool === 'trowel') {
    // one connected tool: grip -> handle -> ferrule -> flat blade, all on one axis
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.5, 8), green);
    handle.position.y = -0.08; handTool.add(handle);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.13, 8), darkGreen);
    grip.position.y = -0.3; handTool.add(grip);
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.07, 8), steel);
    ferrule.position.y = 0.19; handTool.add(ferrule);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.018), steel);
    blade.position.set(0, 0.35, 0); blade.rotation.x = -0.12; handTool.add(blade);
  } else { // shovel
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.55, 8), green);
    handle.position.y = -0.05; handTool.add(handle);
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.08, 8), steel);
    ferrule.position.y = 0.24; handTool.add(ferrule);
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.1, 0.3, 4), darkGreen);
    blade.scale.set(1, 1, 0.45); blade.position.y = 0.42; blade.rotation.x = -0.1; handTool.add(blade);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.02, 0.05), steel);
    edge.position.set(0, 0.28, 0.03); edge.rotation.x = -0.1; handTool.add(edge);
  }
  sandMound = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    std({ color: 0xe8c37a, roughness: 0.95 })
  );
  sandMound.scale.set(1, 0.45, 1.25);
  sandMound.position.set(0, 0.29, 0.01);
  sandMound.visible = false;
  handTool.add(sandMound);
  handTool.position.set(0.38, -0.36, -0.62);
  handTool.rotation.set(0.35, 0, -0.25);
  handTool.scale.setScalar(0.78);
  camera.add(handTool);
}

/* ---------------- Player controller ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 14), yaw: 0, pitch: 0,
  walkTime: 0, moving: false
};
const keys = {};
let pointerLocked = false, hadLock = false;
let lockFailed = false, lockHintShown = false;
let dragging = false, dragLastX = 0, dragLastY = 0;
let digHeld = false;
let isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  (('ontouchstart' in window) && navigator.maxTouchPoints > 0);
let swing = 1; // tool swing progress 0..1 (1 = at rest)
let shakeT = 0;
let stepAcc = 0;
let displayedMoney = 0;
let scoopAcc = 0;

function groundY(x, z) { return field ? field.height(x, z) : 0; }
function eyeY() { return groundY(player.pos.x, player.pos.z) + 1.7; }
function applyLook(dx, dy) {
  player.yaw -= dx * 0.0023;
  player.pitch -= dy * 0.0023;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
}
function lockPointer() {
  if (isTouch) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => { lockFailed = true; });
  } catch (e) { lockFailed = true; }
}
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (pointerLocked) { hadLock = true; }
  else if (hadLock) {
    hadLock = false;
    if (started && !paused && !overlayOpen()) showPause();
  }
});
document.addEventListener('pointerlockerror', () => {
  lockFailed = true;
  if (!lockHintShown) {
    lockHintShown = true;
    toast('Pointer lock is not available here — click and drag to look around');
  }
});
document.addEventListener('mousemove', e => {
  if (!started || paused || shopOpen) return;
  if (pointerLocked) {
    applyLook(e.movementX || 0, e.movementY || 0);
  } else if (dragging) {
    applyLook(e.clientX - dragLastX, e.clientY - dragLastY);
    dragLastX = e.clientX; dragLastY = e.clientY;
  }
});
canvas.addEventListener('mousedown', e => {
  if (!started || paused || shopOpen) return;
  if (e.button === 0) {
    if (!isTouch) {
      if (!pointerLocked) lockPointer();
      dragging = true; dragLastX = e.clientX; dragLastY = e.clientY;
    }
    digHeld = true;
  }
});
document.addEventListener('mouseup', e => {
  if (e.button === 0) { dragging = false; digHeld = false; }
});
canvas.addEventListener('mouseleave', () => { dragging = false; });
document.addEventListener('contextmenu', e => { if (e.target === canvas) e.preventDefault(); });
document.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if ([' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
  if (e.repeat) return; // holding E must never repeat an interaction
  if (!started || paused) return; // no interaction before starting or while paused
  if (e.key === 'e' || e.key === 'E') {
    if (shopOpen) closeShop();
    else if (nearTerminal()) openShop();
    else if (nearHopper()) sellLoad();
  }
  if (e.key === 'm' || e.key === 'M') toggleMute();
  if (e.key === 'Escape' && shopOpen) closeShop();
});
document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

/* ---- touch controls (touch devices only) ---- */
const stick = { active: false, id: null, dx: 0, dy: 0 };
let lookTouch = { active: false, id: null, lx: 0, ly: 0 };
function initTouch() {
  if (!isTouch) return;
  $('touch-ui').classList.add('on');
  const zone = $('stick-zone'), knob = $('stick-knob');
  zone.addEventListener('touchstart', e => {
    e.preventDefault();
    const t = e.changedTouches[0];
    stick.active = true; stick.id = t.identifier; moveStick(t, zone, knob);
  }, { passive: false });
  zone.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === stick.id) moveStick(t, zone, knob);
  }, { passive: false });
  const endStick = e => {
    for (const t of e.changedTouches) if (t.identifier === stick.id) {
      stick.active = false; stick.dx = stick.dy = 0;
      knob.style.left = '38px'; knob.style.top = '38px';
    }
  };
  zone.addEventListener('touchend', endStick); zone.addEventListener('touchcancel', endStick);
  canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    const t = e.changedTouches[0];
    lookTouch.active = true; lookTouch.id = t.identifier; lookTouch.lx = t.clientX; lookTouch.ly = t.clientY;
  }, { passive: false });
  canvas.addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === lookTouch.id) {
      applyLook((t.clientX - lookTouch.lx) * 2.2, (t.clientY - lookTouch.ly) * 2.2);
      lookTouch.lx = t.clientX; lookTouch.ly = t.clientY;
    }
  }, { passive: false });
  const endLook = e => { for (const t of e.changedTouches) if (t.identifier === lookTouch.id) lookTouch.active = false; };
  canvas.addEventListener('touchend', endLook); canvas.addEventListener('touchcancel', endLook);
  $('btn-dig').addEventListener('touchstart', e => { e.preventDefault(); digHeld = true; }, { passive: false });
  $('btn-dig').addEventListener('touchend', e => { e.preventDefault(); digHeld = false; }, { passive: false });
  $('btn-act').addEventListener('touchstart', e => {
    e.preventDefault();
    if (nearHopper()) sellLoad(); else if (nearTerminal()) openShop();
  }, { passive: false });
  $('btn-shop').addEventListener('touchstart', e => { e.preventDefault(); openShop(); }, { passive: false });
}
function moveStick(t, zone, knob) {
  const r = zone.getBoundingClientRect();
  let dx = (t.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let dy = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  stick.dx = dx; stick.dy = dy;
  knob.style.left = (38 + dx * 34) + 'px';
  knob.style.top = (38 + dy * 34) + 'px';
}

/* ---------------- Interaction helpers ---------------- */
function dist2d(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }
function nearHopper() { return dist2d(player.pos.x, player.pos.z, hopperPos.x, hopperPos.z) < 3.4; }
function nearTerminal() { return dist2d(player.pos.x, player.pos.z, terminalPos.x, terminalPos.z) < 3.2; }
function onLot(x, z) { return lotMask(x, z) > 0.5; }
function aimField() {
  const eye = new THREE.Vector3(player.pos.x, eyeY(), player.pos.z);
  const dir = new THREE.Vector3(0, 0, -1)
    .applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
  const reach = TOOLS[state.tool].reach;
  const hit = field.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, reach);
  if (!hit) return null;
  if (!field.inPlot(hit.x, hit.z)) return null;
  if (field.depthAt(hit.x, hit.z) < 0.03) return null;
  // no digging through buildings or the fence: both are solid boxes
  if (segmentBlocked(eye.x, eye.z, hit.x, hit.z)) return null;
  return hit;
}
/* 2D slab test: does the eye->hit segment cross a building or fence
   panel footprint? The eye is always below their tops, so a crossing means
   the dig ray passes through the solid — digging there is refused. The
   closed gate span counts as a panel too. */
function segmentHitsBox(x0, z0, dx, dz, b) {
  let tmin = 0, tmax = 1;
  if (Math.abs(dx) < 1e-9) {
    if (x0 < b.x - b.hx || x0 > b.x + b.hx) return false;
  } else {
    let t1 = (b.x - b.hx - x0) / dx, t2 = (b.x + b.hx - x0) / dx;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }
  if (Math.abs(dz) < 1e-9) {
    if (z0 < b.z - b.hz || z0 > b.z + b.hz) return false;
  } else {
    let t1 = (b.z - b.hz - z0) / dz, t2 = (b.z + b.hz - z0) / dz;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }
  return true;
}
const GATE_BOX = { x: 0, z: -28, hx: 4.5, hz: 0.15 }; // synced from GATE in segmentBlocked
function segmentBlocked(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  for (const b of boxColliders) if (segmentHitsBox(x0, z0, dx, dz, b)) return true;
  if (!gateOpen) {
    GATE_BOX.x = GATE.x; GATE_BOX.z = GATE.z; GATE_BOX.hx = GATE.half;
    if (segmentHitsBox(x0, z0, dx, dz, GATE_BOX)) return true;
  }
  return false;
}
function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }

function scoopEvent(hit) {
  sfx.dig();
  spawnParticles(hit, 12);
  spawnFloater('+0.5 kg', '');
  swing = 0; // tool swing arc starts
}
const digBlockers = []; // box colliders near the current dig hit (reused)
function digCellBlocked(cx, cz) {
  for (const b of digBlockers) {
    if (Math.abs(cx - b.x) <= b.hx + 0.05 && Math.abs(cz - b.z) <= b.hz + 0.05) return true;
  }
  return false;
}
function dig(dt, hitOpt) {
  if (state.loadKg >= bagCapacity()) return;
  const hit = hitOpt || aimField();
  if (!hit) return;
  const tool = TOOLS[state.tool];
  const roomKg = bagCapacity() - state.loadKg;
  const vol = Math.min(tool.rate * dt, roomKg) / kgPerM3;
  // the dig bowl must not eat sand out from under a building or fence panel,
  // even when its centre is on the player's side of the line
  digBlockers.length = 0;
  for (const b of boxColliders) {
    if (Math.abs(hit.x - b.x) < b.hx + tool.radius && Math.abs(hit.z - b.z) < b.hz + tool.radius) digBlockers.push(b);
  }
  const takenVol = field.dig(hit.x, hit.z, tool.radius, vol, true,
    digBlockers.length ? digCellBlocked : null);
  if (takenVol <= 0) return;
  const gained = takenVol * kgPerM3;
  state.loadKg += gained;
  state.totalRemoved += gained;
  scoopAcc += gained;
  while (scoopAcc >= 0.5) { scoopAcc -= 0.5; scoopEvent(hit); }
  field.settle(2, 60000); // slump right away, budget-capped
  sandView.sync();
  checkTreasures(hit);
}

/* Buried treasures (stage data): digging the sand above a treasure spot
   down to its reveal depth collects it — money + XP, persisted in the save. */
function checkTreasures(hit) {
  if (!currentStage || !hit) return;
  for (const t of currentStage.treasures) {
    if (state.treasuresFound.includes(t.id)) continue;
    if (dist2d(hit.x, hit.z, t.x, t.z) > TOOLS[state.tool].radius + 1.2) continue;
    if (field.depthAt(t.x, t.z) > t.revealDepth) continue;
    state.treasuresFound.push(t.id);
    state.money += t.value;
    addXp(t.xp);
    sfx.coin();
    spawnGold(new THREE.Vector3(t.x, field.height(t.x, t.z) + 0.4, t.z), 26);
    toast('Treasure found: ' + t.label + '! +$' + t.value + ' +' + t.xp + ' XP', 3400);
    saveSoon();
  }
}

function sellLoad() {
  if (state.loadKg <= 0) { toast('Bag is empty — go dig first!'); sfx.denied(); return; }
  const kg = state.loadKg;
  const cash = kg * sellPrice();
  state.money += cash;
  state.loadKg = 0;
  addXp(kg);
  sfx.sell();
  spawnGold(new THREE.Vector3(hopperPos.x, 1.6, hopperPos.z + 1.6), 22);
  spawnFloater('+$' + cash.toFixed(2), 'big');
  shakeT = Math.max(shakeT, 0.4);
  toast('Sold ' + kg.toFixed(1) + ' kg for $' + cash.toFixed(2));
  saveSoon();
}

function xpForLevel(lvl) { return 100 * lvl; }
function addXp(amount) {
  state.xp += amount;
  while (state.xp >= xpForLevel(state.level)) {
    state.xp -= xpForLevel(state.level);
    state.level++;
    const bonus = 10 * state.level;
    state.money += bonus;
    sfx.level();
    spawnGold(new THREE.Vector3(player.pos.x, eyeY() - 0.5, player.pos.z), 30);
    shakeT = Math.max(shakeT, 0.8);
    toast('LEVEL ' + state.level + '! Bonus $' + bonus);
  }
}

/* ---------------- Shop ---------------- */
function renderShop() {
  $('shop-money').textContent = 'Your money: $' + state.money.toFixed(2);
  const wrap = $('shop-items');
  wrap.innerHTML = '';
  const items = [
    ...Object.values(TOOLS).filter(t => t.id !== 'spoon'),
    ...Object.values(BAGS).filter(b => b.id !== 'spoonful')
  ];
  items.forEach(item => {
    const isTool = !!TOOLS[item.id];
    const owned = isTool ? state.ownedTools.includes(item.id) : state.ownedBags.includes(item.id);
    const equipped = isTool ? state.tool === item.id : state.bag === item.id;
    const row = document.createElement('div');
    row.className = 'shop-item';
    row.innerHTML = '<div class="shop-icon">' + ICONS[item.icon] + '</div>' +
      '<div class="shop-info"><b>' + item.name + '</b><p>' + item.desc + '</p></div>';
    const btn = document.createElement('button');
    btn.className = 'shop-buy';
    if (equipped) { btn.textContent = 'EQUIPPED'; btn.disabled = true; }
    else if (owned) { btn.textContent = 'EQUIP'; btn.onclick = () => equip(item.id, isTool); }
    else {
      btn.textContent = 'BUY $' + item.price;
      btn.disabled = state.money < item.price;
      btn.onclick = () => buyItem(item.id, isTool);
    }
    row.appendChild(btn);
    wrap.appendChild(row);
  });
}
function buyItem(id, isTool) {
  const item = isTool ? TOOLS[id] : BAGS[id];
  if (!item) { sfx.denied(); return false; }
  const ownedList = isTool ? state.ownedTools : state.ownedBags;
  if (ownedList.includes(id)) { sfx.denied(); toast('Already owned!'); return false; }
  if (state.money < item.price) { sfx.denied(); toast('Not enough money yet!'); return false; }
  state.money -= item.price;
  if (isTool) {
    state.ownedTools.push(id);
    state.tool = id;
  } else {
    state.ownedBags.push(id);
    equipBag(id);
  }
  sfx.buy();
  toast('Bought ' + item.name + '!');
  buildHandTool();
  renderShop(); updateHUD();
  saveSoon();
  return true;
}
/* Equipping a smaller bag never deletes sand silently: the excess is
   auto-sold at the normal price with a clear message. */
function equipBag(id) {
  const cap = BAGS[id].capacity;
  if (state.loadKg > cap) {
    const excess = state.loadKg - cap;
    const cash = excess * sellPrice();
    state.money += cash;
    addXp(excess);
    sfx.sell();
    toast('Auto-sold ' + excess.toFixed(1) + ' kg for $' + cash.toFixed(2) + ' to fit the ' + BAGS[id].name);
  }
  state.bag = id;
  state.loadKg = Math.min(state.loadKg, cap);
}
function equip(id, isTool) {
  if (isTool) {
    if (!state.ownedTools.includes(id)) { sfx.denied(); return; }
    state.tool = id;
  } else {
    if (!state.ownedBags.includes(id)) { sfx.denied(); return; }
    equipBag(id);
  }
  sfx.click();
  buildHandTool();
  renderShop(); updateHUD();
  saveSoon();
}
function openShop() {
  shopOpen = true;
  renderShop();
  $('shop').classList.add('on');
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeShop() {
  shopOpen = false;
  $('shop').classList.remove('on');
  if (started && !paused && !isTouch) lockPointer();
}
$('shop-close').addEventListener('click', closeShop);

/* ---------------- Mute ---------------- */
function toggleMute() {
  state.muted = !state.muted;
  AudioSys.applyMute();
  if (!state.muted) AudioSys.startWind();
  updateMuteBtn();
  saveSoon();
}
function updateMuteBtn() {
  const b = $('mute-btn');
  if (b) b.textContent = state.muted ? 'SOUND: OFF' : 'SOUND: ON';
}
$('mute-btn').addEventListener('click', () => { toggleMute(); });

/* ---------------- Stage progress (field-based, not dug-kg) ----------------
   Stage progress measures the PILE CORES only: plot cells thicker than
   0.3 m at build (coreStart). The ambient thin cover (0.06–0.12 m) and the
   far mound skirts are not piles — counting them would make the last stretch
   a grind of scraping the flat yard. Progress is (coreStart - coreVolume) /
   coreStart, so settle inside the plot cannot inflate it and the thin
   residual layer never counts. (plotVolume/plotStart still measure ALL plot
   sand for the economy/kgPerM3 and the HUD.) */
function computeProgress() {
  const cv = field.coreVolume();
  const removed = Math.max(0, (field.coreStart - cv) * kgPerM3);
  const pct = field.coreStart > 0 ? Math.min(100, (field.coreStart - cv) / field.coreStart * 100) : 0;
  return { pct, removedKg: removed };
}
function refreshProgress() { cachedProgress = computeProgress(); }
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + String(s).padStart(2, '0');
}

/* ---------------- Stage completion (95% of removable sand) ---------------- */
function openGate(instant) {
  gateOpen = true;
  if (instant) {
    gateAnim = 1;
    if (gateBarrier) gateBarrier.position.y = -0.3;
    if (gateBarrierMat) gateBarrierMat.opacity = 0;
  }
  if (gateArrow) gateArrow.visible = true;
  if (gateBarrierMat) gateBarrierMat.color.set(0x4ade80);
}
function closeGate() {
  gateOpen = false; gateAnim = 0;
  if (gateBarrier) gateBarrier.position.y = 1.7;
  if (gateBarrierMat) { gateBarrierMat.opacity = 0.55; gateBarrierMat.color.set(0xf59e0b); }
  if (gateArrow) gateArrow.visible = false;
}
/* Build the world for a stage purely from its STAGES entry: sand field,
   palette, gate, decorations, bounds and spawn. Player money, tools, bags,
   XP/level, load and found treasures live in `state` and carry over.
   opts.restoreData: a validated save whose field heights should be restored. */
function loadStage(stage, opts) {
  opts = opts || {};
  currentStage = stage;
  state.stageId = stage.id;
  GATE = { x: stage.gate.x, z: stage.gate.z, half: stage.gate.half };
  WORLD_BOUND_X = stage.bounds.worldBoundX;
  WORLD_BOUND_Z = stage.bounds.worldBoundZ;
  field = buildField(stage);
  kgPerM3 = stage.totalSandKg / field.plotStart;
  if (sandView && sandView.mesh) {
    scene.remove(sandView.mesh);
    if (sandView.dispose) sandView.dispose();
  }
  sandView = new SandView(field);
  sandView.uniforms.uTintA.value.set(stage.palette.tintA);
  sandView.uniforms.uTintB.value.set(stage.palette.tintB);
  scene.add(sandView.mesh);
  scene.background.set(stage.palette.sky);
  if (scene.fog) scene.fog.color.set(stage.palette.sky);
  if (duneMat) duneMat.color.set(stage.palette.dune);
  if (gateGroup) gateGroup.position.set(GATE.x, 0, GATE.z);
  updateGateSign();
  buildDecorations(stage);
  if (opts.restoreData) restoreField(opts.restoreData);
  sandView.syncAll();
  if (state.stageComplete) openGate(true); else closeGate();
  finalShown = false;
  player.pos.set(stage.spawn.x, 0, stage.spawn.z);
  player.yaw = 0; player.pitch = 0;
  refreshProgress();
  updateHUD();
}
function updateGateSign() {
  if (!gateSign || !currentStage) return;
  const next = nextStageOf(currentStage);
  const label = next ? next.name : 'COMING SOON';
  gateSign.material.map = signTexture(label, '#111827', '#facc15');
  gateSign.material.needsUpdate = true;
}
/* Panel shown when walking through the gate into a freshly loaded stage. */
function showStageIntro(stage) {
  const n = STAGES.indexOf(stage) + 1;
  const left = stage.treasures.filter(t => !state.treasuresFound.includes(t.id)).length;
  $('stage2-title-a').textContent = 'STAGE ' + n;
  $('stage2-title-b').textContent = stage.name;
  $('stage2-tagline').textContent = 'New sand, new price: $' + stage.sellPrice.toFixed(2) + ' per kg.';
  $('stage2-line1').innerHTML = '<b>' + left + ' treasures</b> are buried in these mounds — dig deep to find them.';
  $('stage2-line2').innerHTML = 'Your money, tools, bags and skills came with you. Clear <b>' +
    stage.completion.pct + '%</b> to open the next gate.';
  $('stage2-continue-btn').textContent = 'START DIGGING';
  paused = true;
  $('stage2-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
/* Panel shown at the gate when the last defined stage is already cleared. */
function showFinalPanel() {
  $('stage2-title-a').textContent = 'ALL STAGES';
  $('stage2-title-b').textContent = 'CLEARED';
  $('stage2-tagline').textContent = 'You cleared every stage there is — for now.';
  $('stage2-line1').innerHTML = 'Your money, tools and skills are <b>saved</b>.';
  $('stage2-line2').innerHTML = 'Keep digging for treasure, or come back when a new stage opens.';
  $('stage2-continue-btn').textContent = 'KEEP DIGGING';
  paused = true;
  $('stage2-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function completeStage() {
  if (state.stageComplete) return;
  state.stageComplete = true;
  if (!state.stagesCleared.includes(currentStage.id)) state.stagesCleared.push(currentStage.id);
  const bonusMoney = currentStage.completion.bonusMoney, bonusXp = currentStage.completion.bonusXp;
  state.money += bonusMoney;
  addXp(bonusXp);
  openGate(false);
  sfx.level(); sfx.coin();
  $('stage-tagline').textContent = 'You cleared ' + currentStage.completion.pct + '% of the ' + currentStage.name + '.';
  $('stage-time').textContent = fmtTime(state.playSeconds + (started ? (Date.now() - playStartTs) / 1000 : 0));
  $('stage-sand').textContent = cachedProgress.removedKg.toFixed(0) + ' kg';
  $('stage-reward').textContent = '$' + bonusMoney + ' + ' + bonusXp + ' XP';
  const next = nextStageOf(currentStage);
  $('stage-next-hint').innerHTML = next
    ? 'The gate to the north is open — <b>' + next.name + '</b> awaits. Follow the <b>golden arrow</b>.'
    : 'The gate to the north is open — follow the <b>golden arrow</b>.';
  paused = true;
  $('stage-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  saveGame();
}

/* ---------------- HUD ---------------- */
function nextGoalText() {
  const items = [
    ...Object.values(TOOLS).filter(t => t.id !== 'spoon' && !state.ownedTools.includes(t.id)),
    ...Object.values(BAGS).filter(b => b.id !== 'spoonful' && !state.ownedBags.includes(b.id))
  ].sort((a, b) => a.price - b.price);
  if (!items.length) return 'All gear owned — clear the yard!';
  const it = items[0];
  return 'Next: ' + it.name + ' — $' + it.price + (state.money >= it.price ? ' (you can buy it!)' : '');
}
function updateHUD() {
  $('money-val').textContent = displayedMoney.toFixed(2);
  $('level-badge').textContent = state.level;
  const need = xpForLevel(state.level);
  $('xp-fill').style.width = Math.min(100, state.xp / need * 100) + '%';
  $('xp-text').textContent = Math.floor(state.xp) + ' / ' + need + ' XP';
  const tool = TOOLS[state.tool];
  $('tool-line').textContent = tool.name + ' · ' + tool.rate + ' kg/s';
  const pct = cachedProgress.pct;
  if (currentStage) {
    $('area-name').textContent = 'STAGE ' + (STAGES.indexOf(currentStage) + 1) + ' · ' + currentStage.name;
    const priceEl = $('area-price');
    if (priceEl) priceEl.textContent = '$' + sellPrice().toFixed(2) + '/kg';
  }
  $('area-fill').style.width = pct + '%';
  $('area-pct').textContent = pct.toFixed(1) + '%';
  $('area-kg').textContent = cachedProgress.removedKg.toFixed(1) + ' kg';
  const bag = BAGS[state.bag];
  const load = Math.max(0, Math.min(state.loadKg, bag.capacity));
  $('bag-name').textContent = bag.name.toUpperCase();
  $('bag-kg').textContent = load.toFixed(1) + ' / ' + bag.capacity + ' kg';
  $('bag-value').textContent = '$' + (load * sellPrice()).toFixed(2);
  const frac = load / bag.capacity;
  $('bag-fill').style.width = (frac * 100) + '%';
  const ng = $('next-goal');
  if (ng) ng.textContent = nextGoalText();
}
function setPrompt(html) {
  if (html) { promptEl.innerHTML = html; promptEl.style.display = 'block'; }
  else promptEl.style.display = 'none';
}
function toast(msg, ms) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  toastsEl.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 550); }, ms || 2600);
}

/* ---------------- Save / load (v2: field heights + state) ---------------- */
const SAVE_VERSION = 1;
function b64encode(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 8192) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
  }
  return btoa(s);
}
function b64decode(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function isValidId(map, id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(map, id); }
function clampNum(v, min, max, dflt) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return dflt;
  return Math.min(max, Math.max(min, v));
}
/* Validate a parsed save object field by field. Returns null when the save
   is unusable, { versionMismatch: true } for a wrong schema version, or
   { state, field: rawData } with every field repaired to a safe value. */
function validateSave(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.v !== undefined && data.v !== SAVE_VERSION) return { versionMismatch: true };
  const s = JSON.parse(JSON.stringify(DEFAULT_STATE));
  s.money = clampNum(data.money, 0, 1e9, 0);
  s.level = Math.floor(clampNum(data.level, 1, 999, 1));
  s.xp = clampNum(data.xp, 0, xpForLevel(s.level) - 1, 0);
  s.tool = isValidId(TOOLS, data.tool) ? data.tool : 'spoon';
  s.bag = isValidId(BAGS, data.bag) ? data.bag : 'spoonful';
  s.ownedTools = Array.isArray(data.ownedTools) ? [...new Set(data.ownedTools.filter(id => isValidId(TOOLS, id)))] : ['spoon'];
  if (!s.ownedTools.includes('spoon')) s.ownedTools.push('spoon');
  if (!s.ownedTools.includes(s.tool)) s.ownedTools.push(s.tool);
  s.ownedBags = Array.isArray(data.ownedBags) ? [...new Set(data.ownedBags.filter(id => isValidId(BAGS, id)))] : ['spoonful'];
  if (!s.ownedBags.includes('spoonful')) s.ownedBags.push('spoonful');
  if (!s.ownedBags.includes(s.bag)) s.ownedBags.push(s.bag);
  s.loadKg = Math.min(clampNum(data.loadKg, 0, 1e6, 0), BAGS[s.bag].capacity);
  s.totalRemoved = clampNum(data.totalRemoved, 0, 1e12, 0);
  s.muted = data.muted === true;
  s.playSeconds = clampNum(data.playSeconds, 0, 1e9, 0);
  s.stageComplete = data.stageComplete === true;
  // Stage fields (Issue #15): absent in v0.4 saves — default to the yard,
  // and a v0.4 save that had completed the yard keeps the wadi unlocked.
  s.stageId = STAGES.some(st => st.id === data.stageId) ? data.stageId : 'yard';
  s.stagesCleared = Array.isArray(data.stagesCleared)
    ? [...new Set(data.stagesCleared.filter(id => STAGES.some(st => st.id === id)))] : [];
  if (s.stageComplete && !s.stagesCleared.includes(s.stageId)) s.stagesCleared.push(s.stageId);
  s.treasuresFound = Array.isArray(data.treasuresFound)
    ? [...new Set(data.treasuresFound.filter(id => typeof id === 'string'))] : [];
  return { state: s, field: data };
}
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveGame, 400);
}
async function saveGame() {
  const top16 = new Uint16Array(field.top.length);
  for (let i = 0; i < field.top.length; i++) {
    top16[i] = Math.max(0, Math.min(65535, Math.round(field.top[i] / 8 * 65535)));
  }
  const snap = Object.assign({}, state, {
    v: SAVE_VERSION,
    playSeconds: state.playSeconds + (started ? (Date.now() - playStartTs) / 1000 : 0),
    fieldGen: currentStage.fieldGen,
    plotStart: field.plotStart,
    fieldTop: b64encode(new Uint8Array(top16.buffer))
  });
  let ok = false;
  try {
    const prev = await SaveStore.get('save.v2');
    if (prev) await SaveStore.set('save.v2.bak', prev); // keep the previous save
    ok = await SaveStore.set('save.v2', JSON.stringify(snap));
  } catch (e) { ok = false; }
  if (!ok && !saveFailedShown) {
    saveFailedShown = true;
    toast('Could not save progress — storage is unavailable');
  }
  return ok;
}
function restoreField(data) {
  if (data.fieldGen !== currentStage.fieldGen || typeof data.plotStart !== 'number' ||
      !Number.isFinite(data.plotStart) || data.plotStart <= 0 ||
      typeof data.fieldTop !== 'string') return; // terrain changed: fresh field, keep progress
  try {
    const u8 = b64decode(data.fieldTop);
    const top16 = new Uint16Array(u8.buffer, u8.byteOffset, u8.length / 2);
    if (top16.length !== field.top.length) return;
    for (let i = 0; i < field.top.length; i++) field.top[i] = top16[i] / 65535 * 8;
    field.dirty = { i0: 0, j0: 0, i1: field.nx - 1, j1: field.nz - 1 };
    kgPerM3 = currentStage.totalSandKg / data.plotStart;
  } catch (e) { /* bad field data: keep the fresh field */ }
}
async function loadGame() {
  const raw2 = await SaveStore.get('save.v2');
  if (raw2) {
    let data;
    try { data = JSON.parse(raw2); } catch (e) {
      loadNote = 'Your saved game was damaged, so a fresh game was started.';
      return false;
    }
    const v = validateSave(data);
    if (!v) {
      loadNote = 'Your saved game was damaged, so a fresh game was started.';
      return false;
    }
    if (v.versionMismatch) {
      loadNote = 'Your save is from an incompatible version, so a fresh game was started.';
      return false;
    }
    state = v.state;
    const target = stageById(state.stageId);
    if (target !== currentStage) loadStage(target, { restoreData: data });
    else restoreField(data);
    return true;
  }
  // v1 migration: same validation, fresh field
  const raw1 = await SaveStore.get('save.v1');
  if (!raw1) return false;
  try {
    const data = JSON.parse(raw1);
    const v = validateSave(data);
    if (!v || v.versionMismatch) return false;
    state = v.state;
    return true;
  } catch (e) { return false; }
}

/* ---------------- Game loop ---------------- */
const clock = new THREE.Clock();
let fpsAcc = 0, fpsFrames = 0, fpsAvg = 60, lastFpsCheck = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!started || paused || shopOpen) {
    if (postFX) postFX.render(scene, camera);
    else renderer.render(scene, camera);
    return;
  }
  // FPS monitor -> auto-degrade bloom if the device struggles
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 2) {
    fpsAvg = fpsFrames / fpsAcc;
    fpsAcc = 0; fpsFrames = 0;
    if (fpsAvg < 45 && postFX.bloomOn) { postFX.bloomOn = false; postFX.compMat.uniforms.uBloomStrength.value = 0; }
    else if (fpsAvg > 55 && !postFX.bloomOn && !isTouch) { postFX.bloomOn = true; postFX.compMat.uniforms.uBloomStrength.value = 0.5; }
  }

  // movement (walk on the heightfield)
  let fwd = 0, str = 0;
  if (keys['w'] || keys['arrowup']) fwd += 1;
  if (keys['s'] || keys['arrowdown']) fwd -= 1;
  if (keys['a'] || keys['arrowleft']) str -= 1;
  if (keys['d'] || keys['arrowright']) str += 1;
  if (stick.active) { fwd -= stick.dy; str += stick.dx; }
  const len = Math.hypot(fwd, str);
  player.moving = len > 0.01;
  if (player.moving) {
    fwd /= Math.max(1, len); str /= Math.max(1, len);
    const sprint = keys['shift'] ? 1.7 : 1;
    const speed = 4.4 * sprint;
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    const mx = (-sin * fwd + cos * str) * speed * dt;
    const mz = (-cos * fwd - sin * str) * speed * dt;
    player.pos.x += mx; player.pos.z += mz;
    player.walkTime += dt * (sprint > 1 ? 11 : 8);
    // footsteps, surface-matched (sand vs asphalt)
    stepAcc += dt * (sprint > 1 ? 3.1 : 2.2);
    if (stepAcc > 1) {
      stepAcc = 0;
      if (onLot(player.pos.x, player.pos.z)) sfx.stepHard(); else sfx.stepSand();
    }
  }
  // bounds + colliders
  player.pos.x = Math.max(-WORLD_BOUND_X, Math.min(WORLD_BOUND_X, player.pos.x));
  player.pos.z = Math.max(-WORLD_BOUND_Z, Math.min(WORLD_BOUND_Z, player.pos.z));
  for (const c of colliders) {
    if (c.r <= 0) continue;
    const d = dist2d(player.pos.x, player.pos.z, c.x, c.z);
    if (d < c.r && d > 0.001) {
      const push = (c.r - d);
      player.pos.x += (player.pos.x - c.x) / d * push;
      player.pos.z += (player.pos.z - c.z) / d * push;
    }
  }
  // rectangular colliders: fence panels, buildings, closed gate span
  resolveBoxColliders();
  player.pos.x = Math.max(-WORLD_BOUND_X, Math.min(WORLD_BOUND_X, player.pos.x));
  player.pos.z = Math.max(-WORLD_BOUND_Z, Math.min(WORLD_BOUND_Z, player.pos.z));
  const bob = player.moving ? Math.sin(player.walkTime) * 0.045 : 0;
  if (shakeT > 0) shakeT = Math.max(0, shakeT - dt);
  const shX = shakeT > 0 ? (Math.random() - 0.5) * 0.02 * shakeT : 0;
  const shY = shakeT > 0 ? (Math.random() - 0.5) * 0.02 * shakeT : 0;
  camera.position.set(player.pos.x, groundY(player.pos.x, player.pos.z) + 1.7 + bob, player.pos.z);
  camera.rotation.set(player.pitch + shY, player.yaw + shX, 0);
  // sun follows the player so the shadow frustum stays fitted
  if (sun) {
    sun.position.set(player.pos.x + 30, 48, player.pos.z + 18);
    sun.target.position.set(player.pos.x, 0, player.pos.z);
    sun.target.updateMatrixWorld();
  }

  // aiming (once per frame, reused for digging, tool anim, prompt, ring)
  const hit = aimField();
  const full = state.loadKg >= bagCapacity();
  if (hit) sandView.setRing(hit.x, hit.z, hit.y, TOOLS[state.tool].radius, 1);
  else sandView.setRing(0, 0, 0, 0, 0);

  // floating tool: walk bob + digging dip + swing arc; bowl fills with load
  if (handTool) {
    if (swing < 1) swing = Math.min(1, swing + dt / 0.45);
    const swingDip = Math.sin(swing * Math.PI);
    const digging = digHeld && hit;
    const dip = digging ? (0.5 + 0.5 * Math.sin(performance.now() * 0.02)) : 0;
    const walkBob = player.moving ? Math.sin(player.walkTime) * 0.012 : 0;
    const idle = Math.sin(performance.now() * 0.0016) * 0.004;
    handTool.position.set(0.38, -0.36 + walkBob + idle - (dip * 0.05 + swingDip * 0.06), -0.62 - dip * 0.04 - swingDip * 0.05);
    handTool.rotation.set(0.45 + dip * 0.3 + swingDip * 0.4, 0, -0.35);
    const squash = 1 - 0.1 * swingDip;
    handTool.scale.set(0.78, 0.78 * squash, 0.78);
    if (sandMound) {
      const fill = Math.max(0, Math.min(1, state.loadKg / bagCapacity()));
      sandMound.visible = fill > 0.02;
      const ms = 0.4 + fill * 0.75;
      sandMound.scale.set(ms, 0.45 * ms + 0.1, ms * 1.25);
    }
  }

  // digging (mouse held or touch DIG button only — E is interaction)
  const wantDig = digHeld;
  if (wantDig) dig(dt, hit);
  // sand keeps slumping after the dig stops
  if (field.settling) { field.settle(1, 60000); sandView.sync(); }

  // stage progress + completion (field-based, stage's % of removable sand)
  refreshProgress();
  if (!state.stageComplete && cachedProgress.pct >= currentStage.completion.pct) completeStage();
  // gate animation + guidance arrow
  if (gateOpen && gateAnim < 1) {
    gateAnim = Math.min(1, gateAnim + dt * 0.8);
    if (gateBarrier) gateBarrier.position.y = 1.7 - gateAnim * 2.0;
    if (gateBarrierMat) gateBarrierMat.opacity = 0.55 * (1 - gateAnim);
  }
  if (gateArrow && gateArrow.visible) {
    gateArrow.position.y = 5.6 + Math.sin(performance.now() * 0.003) * 0.25;
  }
  // walking through the open gate loads the next stage (Issue #15);
  // at the last defined stage it shows the all-cleared panel instead
  if (gateOpen && player.pos.z < GATE.z - 0.5 &&
      Math.abs(player.pos.x - GATE.x) < GATE.half) {
    const next = nextStageOf(currentStage);
    if (next && stageUnlocked(next)) {
      state.stageComplete = false;
      loadStage(next);
      showStageIntro(next);
      saveGame();
    } else if (!next && !finalShown) {
      finalShown = true;
      showFinalPanel();
      saveGame();
    }
  }

  // context prompt + crosshair
  crosshair.classList.toggle('dig', !!hit && !full);
  if (nearHopper()) {
    setPrompt(state.loadKg > 0
      ? (isTouch ? 'Tap <b>SELL</b> to sell ' : 'Press <b>E</b> to sell ') + state.loadKg.toFixed(1) + ' kg — <b>$' + (state.loadKg * sellPrice()).toFixed(2) + '</b>'
      : 'Bag is empty — go dig some sand!');
  } else if (nearTerminal()) {
    setPrompt(isTouch ? 'Tap <b>SHOP</b> to open the <b>Supply Terminal</b>' : 'Press <b>E</b> to open the <b>Supply Terminal</b>');
  } else if (hit && full) {
    setPrompt('Bag full! Walk to the yellow <b>Hopper</b> to sell.');
  } else if (hit) {
    setPrompt(isTouch ? 'Hold <b>DIG</b> to dig' : 'Hold <b>mouse</b> to dig');
  } else if (onLot(player.pos.x, player.pos.z)) {
    setPrompt('Walk to the sand piles at the lot edge to dig');
  } else {
    setPrompt('');
  }
  // touch action buttons — touch devices only, never on desktop
  if (isTouch) {
    if (nearHopper()) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SELL';
      $('btn-shop').style.display = 'none';
    } else if (nearTerminal()) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SHOP';
      $('btn-shop').style.display = 'flex';
    } else {
      $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
    }
  } else {
    $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
  }

  // money counter ticks up toward the real value
  displayedMoney += (state.money - displayedMoney) * Math.min(1, dt * 6);
  if (Math.abs(state.money - displayedMoney) < 0.01) displayedMoney = state.money;

  updateParticles(dt);
  updateHUD();
  if (sandView) sandView.uniforms.uTime.value = performance.now() * 0.001;
  if (postFX) postFX.render(scene, camera);
  else renderer.render(scene, camera);
}

/* ---------------- Flow: start / pause ---------------- */
function startGame() {
  started = true; paused = false;
  playStartTs = Date.now();
  $('start-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  hud.classList.add('on');
  AudioSys.init();
  AudioSys.startWind();
  lockPointer();
  updateHUD();
  updateMuteBtn();
  clock.getDelta();
  toast('Dig a sand pile — hold mouse to dig');
}
function showPause() {
  if (!started || overlayOpen()) return;
  paused = true;
  saveGame();
  $('pause-screen').classList.remove('hidden');
}
function resumeGame() {
  paused = false;
  playStartTs = Date.now();
  $('pause-screen').classList.add('hidden');
  AudioSys.startWind();
  lockPointer();
  clock.getDelta();
}
/* ---------------- Flow: start / pause / reset ---------------- */
function overlayOpen() {
  return shopOpen ||
    !$('stage-screen').classList.contains('hidden') ||
    !$('stage2-screen').classList.contains('hidden') ||
    !$('confirm-screen').classList.contains('hidden');
}
function showConfirm(title, text, onConfirm) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  confirmCallback = onConfirm;
  $('confirm-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
/* Wipe the save and rebuild a fresh desert in place (no reload). */
async function wipeSaveAndReset() {
  clearTimeout(saveTimer);
  await SaveStore.remove('save.v2');
  await SaveStore.remove('save.v2.bak');
  await SaveStore.remove('save.v1');
  rawSaveExists = false;
  state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  loadStage(STAGES[0]); // fresh first stage: field, gate, spawn, HUD
  buildHandTool();
  loadNote = '';
  displayedMoney = 0;
  scoopAcc = 0; swing = 1; shakeT = 0;
  refreshProgress();
  updateHUD();
}
$('play-btn').addEventListener('click', () => {
  sfx.click();
  if (rawSaveExists) {
    showConfirm('Start a new game?',
      'Your saved progress will be erased and the desert will be restored.',
      async () => { await wipeSaveAndReset(); startGame(); });
  } else {
    startGame();
  }
});
$('continue-btn').addEventListener('click', () => { sfx.click(); startGame(); });
$('resume-btn').addEventListener('click', resumeGame);
$('restart-btn').addEventListener('click', () => { location.reload(); });
$('reset-save-btn').addEventListener('click', () => {
  showConfirm('Reset your save?',
    'This erases all progress, money, tools and dug sand.',
    async () => {
      await wipeSaveAndReset();
      started = false; paused = false;
      $('pause-screen').classList.add('hidden');
      $('start-screen').classList.remove('hidden');
      hud.classList.remove('on');
      $('continue-btn').style.display = 'none';
      if (document.pointerLockElement) document.exitPointerLock();
      updateHUD();
    });
});
$('stage-continue-btn').addEventListener('click', () => {
  $('stage-screen').classList.add('hidden');
  resumeGame();
});
$('stage2-continue-btn').addEventListener('click', () => {
  $('stage2-screen').classList.add('hidden');
  resumeGame();
});
$('confirm-yes-btn').addEventListener('click', async () => {
  $('confirm-screen').classList.add('hidden');
  const cb = confirmCallback; confirmCallback = null;
  if (cb) await cb();
});
$('confirm-no-btn').addEventListener('click', () => {
  $('confirm-screen').classList.add('hidden');
  confirmCallback = null;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !paused) showPause();
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (postFX) postFX.resize();
});
setInterval(() => { if (started && !paused) saveGame(); }, 5000);

/* ---------------- Boot ---------------- */
async function boot() {
  try {
    currentStage = STAGES[0];
    GATE = { x: currentStage.gate.x, z: currentStage.gate.z, half: currentStage.gate.half };
    WORLD_BOUND_X = currentStage.bounds.worldBoundX;
    WORLD_BOUND_Z = currentStage.bounds.worldBoundZ;
    field = buildField(currentStage);
    kgPerM3 = currentStage.totalSandKg / field.plotStart;
    initScene();
    updateGateSign();
    initTouch();
    rawSaveExists = (await SaveStore.get('save.v2')) !== null || (await SaveStore.get('save.v1')) !== null;
    const hasSave = await loadGame();
    if (hasSave) {
      sandView.syncAll();
      buildHandTool();
      $('continue-btn').style.display = 'inline-block';
      $('continue-info').textContent = 'Level ' + state.level + ' · $' + state.money.toFixed(2);
    }
    if (state.stageComplete) openGate(true);
    refreshProgress();
    displayedMoney = state.money;
    updateHUD();
    updateMuteBtn();
    if (loadNote) $('loading-note').textContent = loadNote;
    animate();
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
    window.__DS = {
      version: '0.5-phase1-stages',
      get state() { return state; },
      get started() { return started; },
      get isTouch() { return isTouch; },
      get pointerLocked() { return pointerLocked; },
      get dragging() { return dragging; },
      get playerPos() { return { x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, groundY: groundY(player.pos.x, player.pos.z) }; },
      get digHeld() { return digHeld; },
      get kgPerM3() { return kgPerM3; },
      aim: () => { const h = aimField(); return h ? { x: h.x, y: h.y, z: h.z, t: h.t, depth: field.depthAt(h.x, h.z) } : null; },
      start: startGame,
      teleport: (x, z) => { player.pos.x = x; player.pos.z = z; },
      lookAt: (x, z) => { player.yaw = Math.atan2(-(x - player.pos.x), -(z - player.pos.z)); player.pitch = -0.1; },
      look: (dx, dy) => applyLook(dx, dy),
      setLocked: v => { pointerLocked = v; },
      unlock: () => { hadLock = false; if (document.pointerLockElement) document.exitPointerLock(); },
      setDig: v => { digHeld = v; },
      sell: sellLoad,
      buy: id => buyItem(id, !!TOOLS[id]),
      grant: n => { state.money += n; updateHUD(); },
      heightAt: (x, z) => field.height(x, z),
      depthAt: (x, z) => field.depthAt(x, z),
      fieldVolumeKg: () => field.plotVolume() * kgPerM3,
      fieldStartKg: () => currentStage.totalSandKg,
      settling: () => field.settling,
      settle: () => { const m = field.settle(2, 60000); sandView.sync(); return m; },
      moundKg: i => {
        const mx = currentStage.layout.mounds[i][0], mz = currentStage.layout.mounds[i][1];
        let v = 0;
        const c = field.cell;
        for (let j = 0; j < field.nz; j++) for (let k = 0; k < field.nx; k++) {
          const x = field.x0 + k * c, z = field.z0 + j * c;
          if ((x - mx) * (x - mx) + (z - mz) * (z - mz) < 36) {
            const idx = j * field.nx + k;
            if (field.plot[idx]) v += Math.max(0, field.top[idx] - field.base[idx] - 0.03);
          }
        }
        return v * c * c * kgPerM3;
      },
      digFor: sec => { const steps = Math.round(sec * 60); const h = aimField(); for (let i = 0; i < steps; i++) dig(1 / 60, h); updateHUD(); },
      // dig WITHOUT settling (test/debug): returns kg actually removed
      rawDig: (x, z, r, volKg) => { const v = field.dig(x, z, r, volKg / kgPerM3, true); sandView.sync(); return v * kgPerM3; },
      audioState: () => AudioSys.state(),
      playSound: n => AudioSys.play(n),
      postInfo: () => ({ bloomOn: postFX ? postFX.bloomOn : false, bloomStrength: postFX ? postFX.compMat.uniforms.uBloomStrength.value : 0, fpsAvg }),
      save: saveGame,
      load: loadGame,
      get stageComplete() { return state.stageComplete; },
      get gateOpen() { return gateOpen; },
      colliders: () => ({ circles: colliders.length, boxes: boxColliders.length, fencePanels: fencePanelCount }),
      get progress() { return { pct: cachedProgress.pct, removedKg: cachedProgress.removedKg }; },
      plotStats: () => {
        let nonPlot = 0;
        for (let k = 0; k < field.top.length; k++) {
          if (!field.plot[k]) nonPlot += Math.max(0, field.top[k] - field.base[k]);
        }
        return { plotVolumeKg: field.plotVolume() * kgPerM3, nonPlotSandKg: nonPlot * field.cell * field.cell * kgPerM3 };
      },
      completeStage,
      get stage() { return { id: currentStage.id, name: currentStage.name, sellPrice: sellPrice(), totalSandKg: currentStage.totalSandKg, treasuresLeft: currentStage.treasures.filter(t => !state.treasuresFound.includes(t.id)).length }; },
      gotoStage: id => { const s = stageById(id); state.stageComplete = false; loadStage(s); saveGame(); },
      wipeSave: wipeSaveAndReset,
      get saveExists() { return rawSaveExists; },
      get loadNote() { return loadNote; }
    };
    }
  } catch (err) {
    $('loading-note').textContent = 'Failed to start WebGL: ' + err.message;
    console.error(err);
  }
}
boot();
})();
