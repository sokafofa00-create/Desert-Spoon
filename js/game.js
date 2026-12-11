/* ============================================================================
   DESERT SPOON — Phase 1 v0.2 (fixes + real sand physics)
   First-person 3D desert digging incremental · HTML5 + Three.js (WebGL)
   ----------------------------------------------------------------------------
   SAVE LAYER: SaveStore is a tiny async key/value adapter. Phase 1 uses
   localStorage. In a later phase the backend is swapped to the CrazyGames
   SDK Data module (same get/set interface) — game code never touches
   localStorage directly. No other cloud save is used anywhere.
   ----------------------------------------------------------------------------
   SAND PHYSICS: the world holds a FINITE amount of sand. Every pile is a
   deforming heightfield (a 22x22 vertex grid). Digging removes real kg from
   the pile, depresses the surface where the player digs (a crater forms and
   stays), and the whole mound subsides as it empties. At 0 kg the pile is
   gone and only flat ground remains. Area % and kg counters track the real
   remaining sand. Particles arc from the dig point toward the tool, and the
   tool bowl visibly fills with the load.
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
    try { localStorage.setItem(this.prefix + key, value); } catch (e) { /* storage unavailable */ }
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
  spoon:  { id: 'spoon',  name: 'Soup Spoon',    icon: 'spoon',  rate: 0.5, price: 0,   desc: 'Where every legend starts. 0.5 kg/s.' },
  trowel: { id: 'trowel', name: 'Garden Trowel', icon: 'trowel', rate: 1.0, price: 15,  desc: 'Twice the scoop. 1.0 kg/s.' },
  shovel: { id: 'shovel', name: 'Dune Shovel',   icon: 'shovel', rate: 2.0, price: 150, desc: 'Four times the spoon. 2.0 kg/s.' }
};
const BAGS = {
  spoonful: { id: 'spoonful', name: 'Spoonful',   icon: 'spoon', capacity: 0.5, price: 0,  desc: 'Holds one scoop. 0.5 kg.' },
  smallBag: { id: 'smallBag', name: 'Small Bag',  icon: 'bag',   capacity: 5,   price: 8,  desc: 'A real bag at last. 5 kg.' },
  medBag:   { id: 'medBag',   name: 'Medium Bag', icon: 'bag',   capacity: 15,  price: 40, desc: 'Haul serious sand. 15 kg.' }
};
const SELL_PRICE = 1.00; // $ per kg

/* ---------------- Game state ---------------- */
const PILE_TOTAL_KG = 1200;
const PILE_SPOTS = [
  [-18, -2], [-12, -10], [-4, -14], [4, -14], [12, -10],
  [18, -2], [-22, -12], [22, -12], [0, -20],
  [-6, 1], [7, 1] // close to the lot edge — digging within seconds of spawn
];
const TOTAL_SAND = PILE_TOTAL_KG * PILE_SPOTS.length; // 10,800 kg

const DEFAULT_STATE = {
  money: 0, xp: 0, level: 1,
  tool: 'spoon', bag: 'spoonful',
  ownedTools: ['spoon'], ownedBags: ['spoonful'],
  loadKg: 0, totalRemoved: 0,
  piles: PILE_SPOTS.map(() => PILE_TOTAL_KG),
  playSeconds: 0
};
let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
let started = false, paused = false, shopOpen = false;
let playStartTs = 0;

/* ---------------- DOM ---------------- */
const $ = id => document.getElementById(id);
const canvas = $('game-canvas');
const hud = $('hud'), promptEl = $('prompt'), toastsEl = $('toasts');
const crosshair = $('crosshair');

/* ---------------- Audio (procedural, no assets) ---------------- */
let audioCtx = null;
function audio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function blip(freq, dur, type, vol, when) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.08, ac.currentTime + (when || 0));
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + (when || 0) + dur);
  o.connect(g).connect(ac.destination);
  o.start(ac.currentTime + (when || 0)); o.stop(ac.currentTime + (when || 0) + dur + 0.02);
}
function digNoise() {
  const ac = audio(); if (!ac) return;
  const len = ac.sampleRate * 0.07;
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  const g = ac.createGain(); g.gain.value = 0.12;
  src.connect(f).connect(g).connect(ac.destination); src.start();
}
const sfx = {
  dig: () => digNoise(),
  sell: () => { blip(660, .09, 'sine', .09); blip(990, .14, 'sine', .09, .08); },
  buy: () => { blip(523, .08, 'triangle', .09); blip(659, .08, 'triangle', .09, .07); blip(784, .16, 'triangle', .09, .14); },
  level: () => { [523, 659, 784, 1046].forEach((f, i) => blip(f, .12, 'triangle', .09, i * .09)); },
  denied: () => blip(160, .18, 'sawtooth', .05)
};

/* ---------------- Three.js scene ---------------- */
let renderer, scene, camera;
let piles = [];        // { mesh, geo, base, dents, remaining, depleted, collider }
let pileMeshes = [];
let hopperPos = new THREE.Vector3(10, 0, 4);
let terminalPos = new THREE.Vector3(-10, 0, 4);
let handTool = null, sandMound = null;
const WORLD_BOUND = 42;
const colliders = []; // {x, z, r}

function canvasTexture(size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat, repeat);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
/* Warm golden sand: mottled blotches + tiny white glint sparkles. */
function sandTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#f0c35e'; g.fillRect(0, 0, s, s);
    // large soft mottled blotches
    for (let i = 0; i < 46; i++) {
      const r = 12 + Math.random() * 34;
      const x = Math.random() * s, y = Math.random() * s;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const c = Math.random() < .5 ? 'rgba(214,164,72,0.35)' : 'rgba(255,226,150,0.35)';
      grad.addColorStop(0, c); grad.addColorStop(1, 'rgba(255,226,150,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // fine grain
    for (let i = 0; i < 5200; i++) {
      const v = Math.random();
      g.fillStyle = v < .5 ? 'rgba(190,148,78,.5)' : (v < .8 ? 'rgba(255,228,165,.55)' : 'rgba(160,120,55,.5)');
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    // white glint sparkles
    for (let i = 0; i < 260; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (0.5 + Math.random() * 0.5) + ')';
      const r = Math.random() * 1.3 + 0.4;
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, r, 0, Math.PI * 2); g.fill();
    }
  }, 30);
}
/* Sand pile texture: same warm sand, edges fade to transparent (soft round patch). */
function pileTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f2cd72'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    const r = 10 + Math.random() * 30;
    const x = Math.random() * 256, y = Math.random() * 256;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const col = Math.random() < .5 ? 'rgba(216,166,74,0.4)' : 'rgba(255,228,155,0.4)';
    grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(255,228,155,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 4200; i++) {
    const v = Math.random();
    g.fillStyle = v < .5 ? 'rgba(190,148,78,.5)' : (v < .8 ? 'rgba(255,228,165,.55)' : 'rgba(160,120,55,.5)');
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  for (let i = 0; i < 320; i++) {
    g.fillStyle = 'rgba(255,255,255,' + (0.55 + Math.random() * 0.45) + ')';
    g.beginPath(); g.arc(Math.random() * 256, Math.random() * 256, Math.random() * 1.2 + 0.4, 0, Math.PI * 2); g.fill();
  }
  // fade edges to transparent so the square patch reads as a round sand stain
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createRadialGradient(128, 128, 70, 128, 128, 128);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.82, 'rgba(0,0,0,1)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  return t;
}
function asphaltTexture() {
  return canvasTexture(512, (g, s) => {
    g.fillStyle = '#565d66'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 3200; i++) {
      g.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.07)';
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    // faint oil stains
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 14 + Math.random() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(20,20,22,0.35)'); grad.addColorStop(1, 'rgba(20,20,22,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // parking bay lines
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

/* ---------------- Sand piles: deforming heightfields ---------------- */
const PILE_SIZE = 9.4, PILE_SEG = 22, PILE_RADIUS = 4.7, PILE_HEIGHT = 3.3;
let pileMat = null;
function makePile(x, z, idx) {
  const geo = new THREE.PlaneGeometry(PILE_SIZE, PILE_SIZE, PILE_SEG, PILE_SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const base = new Float32Array(pos.count);
  const dents = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), pz = pos.getZ(i);
    const r = Math.hypot(px, pz) / PILE_RADIUS;
    const dome = r >= 1 ? 0 : Math.pow(1 - r * r, 1.4) * PILE_HEIGHT;
    const n = 1 + (Math.sin(px * 2.3 + idx * 3.1) + Math.cos(pz * 1.9 + idx * 1.7)) * 0.04;
    base[i] = dome * n;
    pos.setY(i, base[i]);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, pileMat);
  mesh.position.set(x, 0.02, z);
  mesh.receiveShadow = true;
  mesh.userData.pileIndex = idx;
  scene.add(mesh);
  const collider = { x, z, r: 4.2 };
  colliders.push(collider);
  const pile = { mesh, geo, base, dents, remaining: PILE_TOTAL_KG, depleted: false, collider };
  piles.push(pile);
  pileMeshes.push(mesh);
}
/* Recompute one pile's surface from remaining sand + accumulated craters. */
function updatePileGeometry(i) {
  const p = piles[i];
  const pos = p.geo.attributes.position;
  const f = Math.max(0, p.remaining / PILE_TOTAL_KG);
  const s = Math.pow(f, 0.55); // whole mound subsides as sand leaves
  for (let v = 0; v < pos.count; v++) {
    let h = p.base[v] * s * (1 - p.dents[v] * 0.85);
    if (h < 0.02 && p.base[v] > 0) h = 0.02;
    pos.setY(v, h);
  }
  pos.needsUpdate = true;
  p.geo.computeVertexNormals();
  p.geo.computeBoundingSphere();
  // The mound's footprint shrinks with it: a nearly-empty pile stops
  // blocking the player, so the last sand stays reachable on foot.
  p.collider.r = p.depleted ? 0 : 4.2 * Math.max(0.12, s);
}
/* Depress the surface around the dig point (crater that stays). */
function deformPile(i, point, amount) {
  const p = piles[i];
  const lx = point.x - p.mesh.position.x;
  const lz = point.z - p.mesh.position.z;
  const pos = p.geo.attributes.position;
  const R = 1.1;
  const rate = amount * 0.35;
  for (let v = 0; v < pos.count; v++) {
    const dx = pos.getX(v) - lx, dz = pos.getZ(v) - lz;
    const d2 = dx * dx + dz * dz;
    if (d2 < R * R) {
      const fall = Math.exp(-d2 / (R * R * 0.45));
      p.dents[v] = Math.min(1, p.dents[v] + rate * fall);
    }
  }
  updatePileGeometry(i);
}
function refreshPilesVisual() {
  piles.forEach((p, i) => {
    p.remaining = state.piles[i];
    p.depleted = p.remaining <= 0;
    if (p.depleted) p.collider.r = 0;
    // craters are not saved; on load the mound is rebuilt from remaining sand only
    p.dents.fill(0);
    updatePileGeometry(i);
  });
}

function makePalm(x, z, scale) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.26, 3.4, 8),
    new THREE.MeshLambertMaterial({ color: 0x8a6b45 })
  );
  trunk.position.y = 1.7; trunk.rotation.z = (Math.random() - .5) * 0.14;
  trunk.castShadow = true;
  g.add(trunk);
  const frondMat = new THREE.MeshLambertMaterial({ color: 0x46a34a });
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
    new THREE.MeshLambertMaterial({ color: 0x6b4a2a }));
  nut.position.y = 3.45; g.add(nut);
  g.position.set(x, 0, z);
  g.scale.setScalar(scale || 1);
  scene.add(g);
  colliders.push({ x, z, r: 0.5 });
}

function makeHopper() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshLambertMaterial({ color: 0xfacc15 });
  const grey = new THREE.MeshLambertMaterial({ color: 0x6b7280 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x374151 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.9, 2.3), yellow);
  body.position.y = 1.55; body.castShadow = true; g.add(body);
  // big grey funnel hopper on top
  const funnel = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.6, 4), grey);
  funnel.position.y = 3.3; funnel.rotation.y = Math.PI / 4; funnel.castShadow = true; g.add(funnel);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.28, 2.6), dark);
  rim.position.y = 2.6; g.add(rim);
  // chute at the front
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.7), grey);
  chute.position.set(0, 1.0, 1.35); chute.rotation.x = 0.3; g.add(chute);
  [[-1.25, -0.9], [1.25, -0.9], [-1.25, 0.9], [1.25, 0.9]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.8, 0.24), dark);
    leg.position.set(lx, 0.4, lz); g.add(leg);
  });
  // sand sacks beside it
  const sackMat = new THREE.MeshLambertMaterial({ color: 0xd9a066 });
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
  g.position.copy(hopperPos);
  scene.add(g);
  colliders.push({ x: hopperPos.x, z: hopperPos.z, r: 2.4 });
}

function makeTerminal() {
  const g = new THREE.Group();
  const blue = new THREE.MeshLambertMaterial({ color: 0x1e6fd9 });
  const white = new THREE.MeshLambertMaterial({ color: 0xf1f5f9 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1e293b });
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.7, 2.4), blue);
  body.position.y = 1.35; body.castShadow = true; g.add(body);
  // white roof slab with overhang
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.22, 2.9), white);
  roof.position.y = 2.85; roof.castShadow = true; g.add(roof);
  // striped awning over the front
  const awning = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.0),
    new THREE.MeshLambertMaterial({ map: stripeTexture('#ffffff', '#1e6fd9') }));
  awning.position.set(0, 2.35, 1.45); awning.rotation.x = -0.5; g.add(awning);
  // counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.9, 0.7), white);
  counter.position.set(0, 0.45, 1.45); counter.castShadow = true; g.add(counter);
  // sign board: DESERT SUPPLY
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.4),
    new THREE.MeshBasicMaterial({ map: signTexture('DESERT SUPPLY', '#ffffff', '#1e6fd9') }));
  sign.position.set(0, 1.75, 1.22); g.add(sign);
  // small side window
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.9),
    new THREE.MeshLambertMaterial({ color: 0x0f172a }));
  win.position.set(1.72, 1.7, 0); win.rotation.y = Math.PI / 2; g.add(win);
  g.position.copy(terminalPos);
  scene.add(g);
  colliders.push({ x: terminalPos.x, z: terminalPos.z, r: 2.2 });
}

function makeFences() {
  // Corrugated fences around the lot (front + sides; the back edge stays
  // open so the sand piles at the lot edge stay reachable).
  const panels = [
    { c: '#f97316', d: '#ea580c' }, { c: '#2563eb', d: '#1d4ed8' }, { c: '#9ca3af', d: '#6b7280' }
  ];
  function panel(x, z, rotY, ci) {
    const p = panels[ci % panels.length];
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 2.0, 0.1),
      new THREE.MeshLambertMaterial({ map: fenceTexture(p.c, p.d) })
    );
    m.position.set(x, 1.0, z);
    m.rotation.y = rotY;
    m.castShadow = true;
    scene.add(m);
    colliders.push({ x, z, r: 1.6 });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.1, 0.14),
      new THREE.MeshLambertMaterial({ color: 0x374151 }));
    post.position.set(x + (rotY === 0 ? 1.55 : 0), 1.05, z + (rotY === 0 ? 0 : 1.55));
    scene.add(post);
  }
  let ci = 0;
  for (let x = -15; x <= 15; x += 3.05) panel(x, 18.6, 0, ci++);          // front
  for (let z = 2.5; z <= 18; z += 3.05) panel(-15.6, z, Math.PI / 2, ci++); // left
  for (let z = 2.5; z <= 18; z += 3.05) panel(15.6, z, Math.PI / 2, ci++);  // right
}

function makeLamp(x, z) {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x374151 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.2, 8), poleMat);
  pole.position.y = 2.6; pole.castShadow = true; g.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.09, 0.09), poleMat);
  arm.position.set(0.5, 5.1, 0); g.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3),
    new THREE.MeshLambertMaterial({ color: 0x1f2937, emissive: 0xffe9a8, emissiveIntensity: 0.9 }));
  head.position.set(1.0, 5.05, 0); g.add(head);
  g.position.set(x, 0, z);
  scene.add(g);
  colliders.push({ x, z, r: 0.3 });
}

function makeDunes() {
  const mat = new THREE.MeshLambertMaterial({ color: 0xe3bd68 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const r = 58 + Math.random() * 26;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(16 + Math.random() * 14, 20, 12), mat);
    dune.scale.y = 0.2 + Math.random() * 0.12;
    dune.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    scene.add(dune);
  }
  // closer dune ridge behind the sand field
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.15 + i * 0.14);
    const r = 44 + Math.random() * 8;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(12 + Math.random() * 6, 18, 10), mat);
    dune.scale.y = 0.24;
    dune.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    scene.add(dune);
  }
}

/* Huge brown sandstorm wall on the horizon. */
function makeSandstorm() {
  const cols = [0xb98a4e, 0xa87a3f, 0xc49a5e, 0x9c713a];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.12;
    const r = 104 + Math.random() * 18;
    const cloud = new THREE.Mesh(
      new THREE.SphereGeometry(11 + Math.random() * 8, 12, 8),
      new THREE.MeshLambertMaterial({ color: cols[i % cols.length] })
    );
    cloud.scale.y = 0.5 + Math.random() * 0.25;
    cloud.position.set(Math.cos(a) * r, 3 + Math.random() * 4, Math.sin(a) * r);
    scene.add(cloud);
  }
}

function makeClouds() {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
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

/* ---- sand particles (pooled) ---- */
let particles, pData;
function initParticles() {
  const N = 160;
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  particles = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xf2cf7e, size: 0.14, transparent: true, opacity: 0.95, sizeAttenuation: true
  }));
  particles.frustumCulled = false;
  scene.add(particles);
  pData = Array.from({ length: N }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  for (let i = 0; i < N; i++) arr[i * 3 + 1] = -10;
}
function spawnParticles(point, n) {
  const arr = particles.geometry.attributes.position.array;
  // sand arcs from the dig point toward the player (into the tool)
  const dx = player.pos.x - point.x, dz = player.pos.z - point.z;
  const dl = Math.hypot(dx, dz) || 1;
  let spawned = 0;
  for (let i = 0; i < pData.length && spawned < n; i++) {
    if (pData[i].life <= 0) {
      pData[i].life = 0.5 + Math.random() * 0.3;
      pData[i].vx = (dx / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
      pData[i].vy = 1.6 + Math.random() * 2.0;
      pData[i].vz = (dz / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
      arr[i * 3] = point.x; arr[i * 3 + 1] = point.y; arr[i * 3 + 2] = point.z;
      spawned++;
    }
  }
}
function updateParticles(dt) {
  const arr = particles.geometry.attributes.position.array;
  for (let i = 0; i < pData.length; i++) {
    if (pData[i].life > 0) {
      pData[i].life -= dt;
      pData[i].vy -= 9.8 * dt;
      arr[i * 3] += pData[i].vx * dt;
      arr[i * 3 + 1] += pData[i].vy * dt;
      arr[i * 3 + 2] += pData[i].vz * dt;
      if (arr[i * 3 + 1] < 0.03 || pData[i].life <= 0) { pData[i].life = 0; arr[i * 3 + 1] = -10; }
    }
  }
  particles.geometry.attributes.position.needsUpdate = true;
}

/* ---- floating tool (NO hand — the reference shows only the tool) ---- */
function buildHandTool() {
  if (handTool) { camera.remove(handTool); }
  handTool = new THREE.Group();
  const silver = new THREE.MeshLambertMaterial({ color: 0xdfe3e8 });
  const white = new THREE.MeshLambertMaterial({ color: 0xf5f5f5 });
  const steel = new THREE.MeshLambertMaterial({ color: 0xc0c8d0 });
  const green = new THREE.MeshLambertMaterial({ color: 0x22c55e });
  const darkGreen = new THREE.MeshLambertMaterial({ color: 0x16a34a });
  if (state.tool === 'spoon') {
    // white/silver spoon, like the reference: long handle, oval bowl
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.55, 8), white);
    handle.position.y = -0.06; handTool.add(handle);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), silver);
    bowl.scale.set(1, 0.42, 1.35); bowl.position.y = 0.27; handTool.add(bowl);
  } else if (state.tool === 'trowel') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.5, 8), green);
    handle.position.y = -0.08; handTool.add(handle);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.13, 8), darkGreen);
    grip.position.y = -0.3; handTool.add(grip);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 0.26), steel);
    blade.position.set(0, 0.24, 0.02); blade.rotation.x = -0.3; handTool.add(blade);
  } else { // shovel
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.55, 8), green);
    handle.position.y = -0.05; handTool.add(handle);
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.06, 0.3, 4), darkGreen);
    blade.scale.set(1, 1, 0.4); blade.position.y = 0.3; blade.rotation.x = -0.28; handTool.add(blade);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.05), steel);
    edge.position.set(0, 0.16, 0.1); edge.rotation.x = -0.28; handTool.add(edge);
  }
  // sand mound in the bowl — grows with the load
  sandMound = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 10, 8),
    new THREE.MeshLambertMaterial({ color: 0xe8c37a })
  );
  sandMound.scale.set(1, 0.45, 1.25);
  sandMound.position.set(0, 0.29, 0.01);
  sandMound.visible = false;
  handTool.add(sandMound);
  handTool.position.set(0.38, -0.36, -0.62);
  handTool.rotation.set(0.45, 0, -0.35);
  handTool.scale.setScalar(0.78);
  camera.add(handTool);
}

function initScene() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9d6f2); // pale blue sky
  scene.fog = new THREE.Fog(0xd8e9f2, 60, 165);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 14);
  scene.add(camera);

  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0xf0c35e, 1.0));
  const sun = new THREE.DirectionalLight(0xfff2cc, 1.25);
  sun.position.set(30, 48, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -45; sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 45; sun.shadow.camera.bottom = -45;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 130;
  sun.shadow.bias = -0.0006;
  scene.add(sun);

  // ground — warm golden sand
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260),
    new THREE.MeshLambertMaterial({ map: sandTexture() }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // parking lot — grey asphalt with white bay lines
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(30, 16),
    new THREE.MeshLambertMaterial({ map: asphaltTexture() }));
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(0, 0.02, 10);
  lot.receiveShadow = true;
  scene.add(lot);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(30.6, 0.18, 0.5),
    new THREE.MeshLambertMaterial({ color: 0x9ca3af }));
  curb.position.set(0, 0.09, 1.8); curb.receiveShadow = true; scene.add(curb);

  pileMat = new THREE.MeshLambertMaterial({ map: pileTexture(), transparent: true });
  PILE_SPOTS.forEach(([x, z], i) => makePile(x, z, i));
  makeHopper(); makeTerminal(); makeFences(); makeDunes(); makeSandstorm(); makeClouds();
  [[-14, 16], [14, 16], [-20, 8], [20, 8]].forEach(([x, z]) => makePalm(x, z, 1));
  [[-8, -26], [9, -27], [-26, -6], [27, -7], [-30, 10], [30, 12]].forEach(([x, z]) => makePalm(x, z, 0.9));
  [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]].forEach(([x, z]) => makeLamp(x, z));
  initParticles();
  buildHandTool();
  refreshPilesVisual();
}

/* ---------------- Player controller ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 14), yaw: 0, pitch: 0,
  vel: new THREE.Vector3(), walkTime: 0, moving: false
};
const keys = {};
let pointerLocked = false, hadLock = false;
let lockFailed = false, lockHintShown = false;
let dragging = false, dragLastX = 0, dragLastY = 0;
let digHeld = false; // mouse or touch DIG
/* Touch UI only on real touch devices: a coarse primary pointer, or
   touch events + touch points. Touchscreen laptops keep the desktop UI. */
let isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  (('ontouchstart' in window) && navigator.maxTouchPoints > 0);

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
    if (started && !paused && !shopOpen) showPause();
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
    // click-and-drag look fallback (pointer lock can fail in some browsers)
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
  if (e.key === 'e' || e.key === 'E') {
    if (shopOpen) closeShop();
    else if (nearTerminal()) openShop();
    else if (nearHopper()) sellLoad();
  }
  if (e.key === 'Escape' && shopOpen) closeShop();
  if ([' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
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
const raycaster = new THREE.Raycaster();
const DIG_RANGE = 4.5; // reach along the aim ray (a flattened pile's sand sits low)
function dist2d(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }
function nearHopper() { return dist2d(player.pos.x, player.pos.z, hopperPos.x, hopperPos.z) < 3.4; }
function nearTerminal() { return dist2d(player.pos.x, player.pos.z, terminalPos.x, terminalPos.z) < 3.2; }
function aimPile() {
  // Raycast from the player's eye, computed from player state (not the
  // camera object) so digging never depends on render-loop timing.
  const eye = new THREE.Vector3(player.pos.x, 1.7, player.pos.z);
  const dir = new THREE.Vector3(0, 0, -1)
    .applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
  raycaster.set(eye, dir);
  raycaster.far = DIG_RANGE;
  const targets = pileMeshes.filter(m => {
    const p = piles[m.userData.pileIndex];
    return m.visible && p && !p.depleted;
  });
  const hits = raycaster.intersectObjects(targets, false);
  return hits.length ? hits[0] : null;
}
function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }

function dig(dt, hitOpt) {
  if (state.loadKg >= bagCapacity()) return;
  const hit = hitOpt || aimPile();
  if (!hit) return;
  const idx = hit.object.userData.pileIndex;
  const pile = piles[idx];
  if (!pile || pile.remaining <= 0) return;
  let amount = toolRate() * dt;
  amount = Math.min(amount, pile.remaining, bagCapacity() - state.loadKg);
  if (amount <= 0) return;
  pile.remaining -= amount;
  state.piles[idx] = pile.remaining;
  state.loadKg += amount;
  state.totalRemoved += amount;
  deformPile(idx, hit.point, amount);
  spawnParticles(hit.point, 4);
  if (Math.random() < 0.35) sfx.dig();
  if (pile.remaining <= 0) {
    pile.depleted = true;
    pile.collider.r = 0; // flat ground now — walkable
  }
}

function sellLoad() {
  if (state.loadKg <= 0) { toast('Bag is empty — go dig first!'); sfx.denied(); return; }
  const kg = state.loadKg;
  const cash = kg * SELL_PRICE;
  state.money += cash;
  state.loadKg = 0;
  addXp(kg);
  sfx.sell();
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
  if (state.money < item.price) { sfx.denied(); toast('Not enough money yet!'); return; }
  state.money -= item.price;
  if (isTool) { state.ownedTools.push(id); state.tool = id; }
  else { state.ownedBags.push(id); state.bag = id; state.loadKg = Math.min(state.loadKg, item.capacity); }
  sfx.buy();
  toast('Bought ' + item.name + '!');
  buildHandTool();
  renderShop(); updateHUD();
  saveSoon();
}
function equip(id, isTool) {
  if (isTool) state.tool = id; else { state.bag = id; state.loadKg = Math.min(state.loadKg, BAGS[id].capacity); }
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

/* ---------------- HUD ---------------- */
function updateHUD() {
  $('money-val').textContent = state.money.toFixed(2);
  $('level-badge').textContent = state.level;
  const need = xpForLevel(state.level);
  $('xp-fill').style.width = Math.min(100, state.xp / need * 100) + '%';
  $('xp-text').textContent = Math.floor(state.xp) + ' / ' + need + ' XP';
  const tool = TOOLS[state.tool];
  $('tool-line').textContent = tool.name + ' · ' + tool.rate + ' kg/s';
  const pct = Math.min(100, state.totalRemoved / TOTAL_SAND * 100);
  $('area-fill').style.width = pct + '%';
  $('area-pct').textContent = pct.toFixed(1) + '%';
  $('area-kg').textContent = Math.floor(state.totalRemoved).toLocaleString() + ' kg';
  const bag = BAGS[state.bag];
  $('bag-name').textContent = bag.name.toUpperCase();
  $('bag-kg').textContent = state.loadKg.toFixed(1) + ' / ' + bag.capacity + ' kg';
  $('bag-value').textContent = '$' + (state.loadKg * SELL_PRICE).toFixed(2);
  const frac = state.loadKg / bag.capacity;
  $('bag-fill').style.width = (frac * 100) + '%';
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

/* ---------------- Save / load ---------------- */
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveGame, 400);
}
async function saveGame() {
  const snap = Object.assign({}, state, { playSeconds: state.playSeconds + (started ? (Date.now() - playStartTs) / 1000 : 0) });
  await SaveStore.set('save.v1', JSON.stringify(snap));
}
async function loadGame() {
  const raw = await SaveStore.get('save.v1');
  if (!raw) return false;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data.money !== 'number' || !Array.isArray(data.piles)) return false;
    state = Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), data);
    state.piles = data.piles.slice(0, PILE_SPOTS.length);
    while (state.piles.length < PILE_SPOTS.length) state.piles.push(PILE_TOTAL_KG);
    return true;
  } catch (e) { return false; }
}

/* ---------------- Game loop ---------------- */
const clock = new THREE.Clock();
let digPhase = 0, digAnim = 0;
function animate() {
  requestAnimationFrame(animate);
  if (!started || paused || shopOpen) { renderer.render(scene, camera); return; }
  const dt = Math.min(clock.getDelta(), 0.05);

  // movement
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
  }
  // bounds + colliders
  player.pos.x = Math.max(-WORLD_BOUND, Math.min(WORLD_BOUND, player.pos.x));
  player.pos.z = Math.max(-WORLD_BOUND, Math.min(WORLD_BOUND, player.pos.z));
  for (const c of colliders) {
    if (c.r <= 0) continue;
    const d = dist2d(player.pos.x, player.pos.z, c.x, c.z);
    if (d < c.r && d > 0.001) {
      const push = (c.r - d);
      player.pos.x += (player.pos.x - c.x) / d * push;
      player.pos.z += (player.pos.z - c.z) / d * push;
    }
  }
  const bob = player.moving ? Math.sin(player.walkTime) * 0.045 : 0;
  camera.position.set(player.pos.x, 1.7 + bob, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);

  // aiming (once per frame, reused for digging, tool anim, prompt)
  const hit = aimPile();
  const full = state.loadKg >= bagCapacity();

  // floating tool: walk bob + digging dip/push; bowl fills with the load
  if (handTool) {
    const digging = digHeld && hit;
    digAnim += ((digging ? 1 : 0) - digAnim) * Math.min(1, dt * 10);
    if (digging) digPhase += dt * 9;
    const dip = digAnim * (0.5 + 0.5 * Math.sin(digPhase));
    const walkBob = player.moving ? Math.sin(player.walkTime) * 0.012 : 0;
    const idle = Math.sin(performance.now() * 0.0016) * 0.004;
    handTool.position.set(0.38, -0.36 + walkBob + idle - dip * 0.07, -0.62 - dip * 0.05);
    handTool.rotation.set(0.45 + dip * 0.35, 0, -0.35);
    if (sandMound) {
      const fill = state.loadKg / bagCapacity();
      sandMound.visible = fill > 0.02;
      const ms = 0.4 + fill * 0.75;
      sandMound.scale.set(ms, 0.45 * ms + 0.1, ms * 1.25);
    }
  }

  // digging (mouse held, touch DIG, or E held)
  const wantDig = digHeld || keys['e'];
  if (wantDig) dig(dt, hit);

  // context prompt + crosshair
  crosshair.classList.toggle('dig', !!hit && !full);
  if (nearHopper()) {
    setPrompt(state.loadKg > 0 ? 'Press <b>E</b> to sell ' + state.loadKg.toFixed(1) + ' kg — <b>$' + (state.loadKg * SELL_PRICE).toFixed(2) + '</b>' : 'Bag is empty — go dig some sand!');
  } else if (nearTerminal()) {
    setPrompt('Press <b>E</b> to open the <b>Supply Terminal</b>');
  } else if (hit && full) {
    setPrompt('Bag full! Walk to the yellow <b>Hopper</b> to sell.');
  } else if (hit) {
    setPrompt(isTouch ? 'Holding <b>DIG</b>…' : 'Hold <b>mouse / E</b> to dig');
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

  updateParticles(dt);
  updateHUD();
  renderer.render(scene, camera);
}

/* ---------------- Flow: start / pause ---------------- */
function startGame() {
  started = true; paused = false;
  playStartTs = Date.now();
  $('start-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  hud.classList.add('on');
  lockPointer();
  updateHUD();
  clock.getDelta();
  toast('Dig a sand pile — hold mouse / E');
}
function showPause() {
  if (!started || shopOpen) return;
  paused = true;
  saveGame();
  $('pause-screen').classList.remove('hidden');
}
function resumeGame() {
  paused = false;
  playStartTs = Date.now();
  $('pause-screen').classList.add('hidden');
  lockPointer();
  clock.getDelta();
}
$('play-btn').addEventListener('click', () => { audio(); startGame(); });
$('continue-btn').addEventListener('click', () => { audio(); startGame(); });
$('resume-btn').addEventListener('click', resumeGame);
$('restart-btn').addEventListener('click', () => {
  location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !paused) showPause();
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
setInterval(() => { if (started && !paused) saveGame(); }, 5000);

/* ---------------- Boot ---------------- */
async function boot() {
  try {
    initScene();
    initTouch();
    const hasSave = await loadGame();
    if (hasSave) {
      refreshPilesVisual();
      buildHandTool();
      $('continue-btn').style.display = 'inline-block';
      $('continue-info').textContent = 'Level ' + state.level + ' · $' + state.money.toFixed(2);
    }
    updateHUD();
    animate();
    $('loading-note').textContent = '';
    window.__DS = {
      version: '0.2-phase1-sandphysics',
      get state() { return state; },
      get started() { return started; },
      get isTouch() { return isTouch; },
      get pointerLocked() { return pointerLocked; },
      get dragging() { return dragging; },
      get playerPos() { return { x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch }; },
      get digHeld() { return digHeld; },
      aim: () => { const h = aimPile(); return h ? { dist: h.distance, pile: h.object.userData.pileIndex } : null; },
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
      pile: i => ({ remaining: piles[i].remaining, depleted: piles[i].depleted, max: PILE_TOTAL_KG }),
      pileInfo: i => {
        const p = piles[i], pos = p.geo.attributes.position;
        let minH = 1e9, maxH = -1e9, sum = 0;
        for (let v = 0; v < pos.count; v++) { const h = pos.getY(v); if (h < minH) minH = h; if (h > maxH) maxH = h; sum += h; }
        return { remaining: p.remaining, depleted: p.depleted, minH, maxH, meanH: sum / pos.count };
      },
      // simulate digging for N seconds of game-time (test/debug helper).
      // One aim raycast is reused for the whole burst: the crater spot is
      // the same, and per-step raycasts would only re-hit the same pile.
      digFor: sec => { const steps = Math.round(sec * 60); const h = aimPile(); for (let i = 0; i < steps; i++) dig(1 / 60, h); updateHUD(); },
      save: saveGame,
      load: loadGame
    };
  } catch (err) {
    $('loading-note').textContent = 'Failed to start WebGL: ' + err.message;
    console.error(err);
  }
}
boot();
})();
