/* ============================================================================
   DESERT SPOON — Phase 1 (playable vertical slice)
   First-person 3D desert digging incremental · HTML5 + Three.js (WebGL)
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
    try { localStorage.setItem(this.prefix + key, value); } catch (e) { /* storage unavailable */ }
  },
  async remove(key) {
    try { localStorage.removeItem(this.prefix + key); } catch (e) {}
  }
};

/* ---------------- Catalog: tools & bags (own names/art) ---------------- */
const TOOLS = {
  spoon:  { id: 'spoon',  name: 'Soup Spoon',    icon: '🥄', rate: 0.5, price: 0,   desc: 'Where every legend starts. 0.5 kg/s.' },
  trowel: { id: 'trowel', name: 'Garden Trowel', icon: '🪏', rate: 1.0, price: 15,  desc: 'Twice the scoop. 1.0 kg/s.' },
  shovel: { id: 'shovel', name: 'Dune Shovel',   icon: '⛏️', rate: 2.0, price: 150, desc: 'Four times the spoon. 2.0 kg/s.' }
};
const BAGS = {
  spoonful: { id: 'spoonful', name: 'Spoonful',   icon: '🥄', capacity: 0.5, price: 0,  desc: 'Holds one scoop. 0.5 kg.' },
  smallBag: { id: 'smallBag', name: 'Small Bag',  icon: '🎒', capacity: 5,   price: 8,  desc: 'A real bag at last. 5 kg.' },
  medBag:   { id: 'medBag',   name: 'Medium Bag', icon: '🎒', capacity: 15,  price: 40, desc: 'Haul serious sand. 15 kg.' }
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
let pileMeshes = [], pileDiscs = [];
let hopperPos = new THREE.Vector3(10, 0, 4);
let terminalPos = new THREE.Vector3(-10, 0, 4);
let handTool = null;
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
function sandTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#e8c37a'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 5200; i++) {
      const v = Math.random();
      g.fillStyle = v < .5 ? 'rgba(190,150,80,.5)' : (v < .8 ? 'rgba(255,225,160,.55)' : 'rgba(160,120,55,.5)');
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  }, 26);
}
function asphaltTexture() {
  return canvasTexture(512, (g, s) => {
    g.fillStyle = '#3a3f47'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.06)';
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    // parking bay lines
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 5;
    for (let x = 40; x < s; x += 86) { g.beginPath(); g.moveTo(x, 26); g.lineTo(x, s - 26); g.stroke(); }
    g.beginPath(); g.moveTo(0, 26); g.lineTo(s, 26); g.stroke();
    g.beginPath(); g.moveTo(0, s - 26); g.lineTo(s, s - 26); g.stroke();
  });
}
function signTexture(text, bg, fg) {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = bg; g.fillRect(0, 0, s, s);
    g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(8, 8, s - 16, s - 16);
    g.fillStyle = fg; g.font = '900 44px Trebuchet MS, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const words = text.split(' ');
    words.forEach((w, i) => g.fillText(w, s / 2, s / 2 + (i - (words.length - 1) / 2) * 52));
  });
}

function makePile(x, z, idx) {
  const geo = new THREE.ConeGeometry(4.6, 3.4, 20, 4);
  // jitter vertices so piles don't look identical
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const n = 1 + (Math.sin(px * 2.1 + idx * 3.7) + Math.cos(pz * 1.7 + idx)) * 0.03;
    pos.setXYZ(i, px * n, py, pz * n);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xecc978 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, 1.7, z);
  mesh.userData.pileIndex = idx;
  scene.add(mesh);
  // flat sand stain under the pile (stays when pile is gone)
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(5.0, 24),
    new THREE.MeshLambertMaterial({ color: 0xdfb96a })
  );
  disc.rotation.x = -Math.PI / 2; disc.position.set(x, 0.02, z);
  scene.add(disc);
  pileMeshes.push(mesh); pileDiscs.push(disc);
  colliders.push({ x, z, r: 4.2 });
}

function makePalm(x, z) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.34, 4.6, 8),
    new THREE.MeshLambertMaterial({ color: 0x8a6b45 })
  );
  trunk.position.y = 2.3; trunk.rotation.z = (Math.random() - .5) * 0.16;
  g.add(trunk);
  const frondMat = new THREE.MeshLambertMaterial({ color: 0x3f9e4d });
  for (let i = 0; i < 7; i++) {
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3.4, 5), frondMat);
    const a = (i / 7) * Math.PI * 2;
    frond.position.set(Math.cos(a) * 1.3, 4.9, Math.sin(a) * 1.3);
    frond.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
    frond.scale.set(1, 1, 0.28);
    g.add(frond);
  }
  const nut = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6),
    new THREE.MeshLambertMaterial({ color: 0x6b4a2a }));
  nut.position.y = 4.5; g.add(nut);
  g.position.set(x, 0, z);
  scene.add(g);
  colliders.push({ x, z, r: 0.6 });
}

function makeHopper() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshLambertMaterial({ color: 0xfacc15 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x374151 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.0), yellow);
  body.position.y = 1.5; g.add(body);
  const funnel = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.2, 4), dark);
  funnel.position.y = 2.9; funnel.rotation.y = Math.PI / 4; g.add(funnel);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.25, 2.4), dark);
  rim.position.y = 2.35; g.add(rim);
  // legs
  [[-1.1, -0.8], [1.1, -0.8], [-1.1, 0.8], [1.1, 0.8]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.8, 0.22), dark);
    leg.position.set(lx, 0.4, lz); g.add(leg);
  });
  // sand sacks beside it
  const sackMat = new THREE.MeshLambertMaterial({ color: 0xd9a066 });
  for (let i = 0; i < 3; i++) {
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), sackMat);
    sack.scale.set(1, 0.75, 1);
    sack.position.set(1.9 + (i % 2) * 0.7, 0.38, -0.6 + i * 0.7);
    g.add(sack);
  }
  // sign
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1),
    new THREE.MeshBasicMaterial({ map: signTexture('SELL SAND', '#111827', '#facc15') }));
  sign.position.set(0, 2.0, 1.06); g.add(sign);
  g.position.copy(hopperPos);
  scene.add(g);
  colliders.push({ x: hopperPos.x, z: hopperPos.z, r: 2.3 });
}

function makeTerminal() {
  const g = new THREE.Group();
  const blue = new THREE.MeshLambertMaterial({ color: 0x2563eb });
  const dark = new THREE.MeshLambertMaterial({ color: 0x1e293b });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 0.9), blue);
  body.position.y = 1.2; g.add(body);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0),
    new THREE.MeshBasicMaterial({ map: signTexture('SHOP', '#0ea5e9', '#ffffff') }));
  screen.position.set(0, 1.7, 0.46); g.add(screen);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 1.2), dark);
  roof.position.y = 2.5; g.add(roof);
  g.position.copy(terminalPos);
  scene.add(g);
  colliders.push({ x: terminalPos.x, z: terminalPos.z, r: 1.7 });
}

function makeDunes() {
  const mat = new THREE.MeshLambertMaterial({ color: 0xdbb264 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    const r = 58 + Math.random() * 26;
    const dune = new THREE.Mesh(new THREE.SphereGeometry(16 + Math.random() * 14, 16, 10), mat);
    dune.scale.y = 0.22 + Math.random() * 0.12;
    dune.position.set(Math.cos(a) * r, -1, Math.sin(a) * r);
    scene.add(dune);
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
  // park all particles below ground
  for (let i = 0; i < N; i++) arr[i * 3 + 1] = -10;
}
function spawnParticles(point, n) {
  const arr = particles.geometry.attributes.position.array;
  let spawned = 0;
  for (let i = 0; i < pData.length && spawned < n; i++) {
    if (pData[i].life <= 0) {
      pData[i].life = 0.5 + Math.random() * 0.3;
      pData[i].vx = (Math.random() - .5) * 2.4;
      pData[i].vy = 1.2 + Math.random() * 2.2;
      pData[i].vz = (Math.random() - .5) * 2.4;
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

/* ---- tool in hand ---- */
function buildHandTool() {
  if (handTool) { camera.remove(handTool); }
  handTool = new THREE.Group();
  const tool = TOOLS[state.tool];
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a2b });
  const metal = new THREE.MeshLambertMaterial({ color: 0xc0c8d0 });
  const green = new THREE.MeshLambertMaterial({ color: 0x22c55e });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.55, 8), wood);
  handle.position.y = -0.05; handTool.add(handle);
  if (state.tool === 'spoon') {
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), metal);
    bowl.scale.set(1, 0.45, 1.35); bowl.position.y = 0.28; handTool.add(bowl);
  } else if (state.tool === 'trowel') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 8), green);
    grip.position.y = -0.28; handTool.add(grip);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.24), metal);
    blade.position.set(0, 0.26, 0.02); blade.rotation.x = -0.35; handTool.add(blade);
  } else { // shovel
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.055, 0.3, 4), green);
    blade.scale.set(1, 1, 0.35); blade.position.y = 0.32; blade.rotation.x = -0.3; handTool.add(blade);
  }
  handTool.position.set(0.36, -0.34, -0.6);
  handTool.rotation.set(0.5, 0, -0.25);
  handTool.scale.setScalar(0.72);
  camera.add(handTool);
}

function initScene() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7ec3ee);
  scene.fog = new THREE.Fog(0x9fd4f0, 55, 150);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 300);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 14);
  scene.add(camera);

  scene.add(new THREE.HemisphereLight(0xbfd9ff, 0xe8c37a, 0.95));
  const sun = new THREE.DirectionalLight(0xfff2cc, 1.05);
  sun.position.set(30, 48, 18);
  scene.add(sun);

  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240),
    new THREE.MeshLambertMaterial({ map: sandTexture() }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // parking lot
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(30, 16),
    new THREE.MeshLambertMaterial({ map: asphaltTexture() }));
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(0, 0.02, 10);
  scene.add(lot);
  // lot curb
  const curb = new THREE.Mesh(new THREE.BoxGeometry(30.6, 0.18, 0.5),
    new THREE.MeshLambertMaterial({ color: 0x9ca3af }));
  curb.position.set(0, 0.09, 1.8); scene.add(curb);

  PILE_SPOTS.forEach(([x, z], i) => makePile(x, z, i));
  makeHopper(); makeTerminal(); makeDunes(); makeClouds();
  [[-14, 16], [14, 16], [-20, 8], [20, 8], [-8, -18], [9, -19], [-26, -4], [26, -4]]
    .forEach(([x, z]) => makePalm(x, z));
  initParticles();
  buildHandTool();
  refreshPilesVisual();
}

function refreshPilesVisual() {
  pileMeshes.forEach((mesh, i) => {
    const frac = Math.max(0, state.piles[i] / PILE_TOTAL_KG);
    if (frac <= 0) { mesh.visible = false; return; }
    mesh.visible = true;
    const s = 0.3 + 0.7 * frac;
    mesh.scale.set(s, 0.15 + 0.85 * frac, s);
  });
}

/* ---------------- Player controller ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 14), yaw: 0, pitch: 0,
  vel: new THREE.Vector3(), walkTime: 0, moving: false
};
const keys = {};
let pointerLocked = false;
let digHeld = false; // mouse or touch DIG
let isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

function lockPointer() {
  if (isTouch) return;
  try { canvas.requestPointerLock(); } catch (e) {}
}
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (!pointerLocked && started && !paused && !shopOpen) showPause();
});
document.addEventListener('mousemove', e => {
  if (!pointerLocked || !started || paused) return;
  player.yaw -= e.movementX * 0.0023;
  player.pitch -= e.movementY * 0.0023;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
});
document.addEventListener('mousedown', e => {
  if (e.target === canvas && started && !paused && !shopOpen) {
    if (!pointerLocked && !isTouch) lockPointer();
    if (e.button === 0) digHeld = true;
  }
});
document.addEventListener('mouseup', e => { if (e.button === 0) digHeld = false; });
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

/* ---- touch controls ---- */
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
      player.yaw -= (t.clientX - lookTouch.lx) * 0.005;
      player.pitch -= (t.clientY - lookTouch.ly) * 0.005;
      player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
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
const DIG_RANGE = 3.8;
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
  const hits = raycaster.intersectObjects(pileMeshes.filter(m => m.visible), false);
  return hits.length ? hits[0] : null;
}
function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }

function dig(dt) {
  if (state.loadKg >= bagCapacity()) return;
  const hit = aimPile();
  if (!hit) return;
  const idx = hit.object.userData.pileIndex;
  if (state.piles[idx] <= 0) return;
  let amount = toolRate() * dt;
  amount = Math.min(amount, state.piles[idx], bagCapacity() - state.loadKg);
  if (amount <= 0) return;
  state.piles[idx] -= amount;
  state.loadKg += amount;
  state.totalRemoved += amount;
  spawnParticles(hit.point, 4);
  if (Math.random() < 0.35) sfx.dig();
  refreshPilesVisual();
}

function sellLoad() {
  if (state.loadKg <= 0) { toast('Bag is empty — go dig first!'); sfx.denied(); return; }
  const kg = state.loadKg;
  const cash = kg * SELL_PRICE;
  state.money += cash;
  state.loadKg = 0;
  addXp(kg);
  sfx.sell();
  toast(`Sold ${kg.toFixed(1)} kg for $${cash.toFixed(2)}`);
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
    toast(`🎉 LEVEL ${state.level}! Bonus $${bonus}`);
  }
}

/* ---------------- Shop ---------------- */
function renderShop() {
  $('shop-money').textContent = `Your money: $${state.money.toFixed(2)}`;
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
    row.innerHTML = `<div class="shop-icon">${item.icon}</div>
      <div class="shop-info"><b>${item.name}</b><p>${item.desc}</p></div>`;
    const btn = document.createElement('button');
    btn.className = 'shop-buy';
    if (equipped) { btn.textContent = 'EQUIPPED ✓'; btn.disabled = true; }
    else if (owned) { btn.textContent = 'EQUIP'; btn.onclick = () => equip(item.id, isTool); }
    else {
      btn.textContent = `BUY $${item.price}`;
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
  toast(`Bought ${item.name}!`);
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
  $('xp-text').textContent = `${Math.floor(state.xp)} / ${need} XP`;
  const tool = TOOLS[state.tool];
  $('tool-line').textContent = `${tool.icon} ${tool.name} · ${tool.rate} kg/s`;
  const pct = Math.min(100, state.totalRemoved / TOTAL_SAND * 100);
  $('area-fill').style.width = pct + '%';
  $('area-pct').textContent = pct.toFixed(1) + '%';
  $('area-kg').textContent = Math.floor(state.totalRemoved).toLocaleString() + ' kg';
  const bag = BAGS[state.bag];
  $('bag-name').textContent = bag.name.toUpperCase();
  $('bag-kg').textContent = `${state.loadKg.toFixed(1)} / ${bag.capacity} kg`;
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
let lastDigSound = 0;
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
    const sprint = (keys['shift'] || stick.active && false) ? 1.7 : 1;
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

  // hand tool sway
  if (handTool) {
    handTool.position.y = -0.34 + (player.moving ? Math.sin(player.walkTime) * 0.012 : 0);
    handTool.rotation.x = 0.5 + (digHeld && aimPile() ? Math.sin(performance.now() * 0.03) * 0.12 : 0);
  }

  // digging (mouse held, touch DIG, or E held)
  const wantDig = digHeld || keys['e'];
  if (wantDig) dig(dt);

  // context prompt + crosshair
  const hit = aimPile();
  const full = state.loadKg >= bagCapacity();
  crosshair.classList.toggle('dig', !!hit && !full);
  if (nearHopper()) {
    setPrompt(state.loadKg > 0 ? `Press <b>E</b> to sell ${state.loadKg.toFixed(1)} kg — <b>$${(state.loadKg * SELL_PRICE).toFixed(2)}</b>` : 'Bag is empty — go dig some sand!');
    $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SELL';
  } else if (nearTerminal()) {
    setPrompt('Press <b>E</b> to open the <b>Shop Terminal</b>');
    $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SHOP';
    $('btn-shop').style.display = 'flex';
  } else if (hit && full) {
    setPrompt('Bag full! Walk to the yellow <b>Hopper</b> to sell.');
    $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
  } else if (hit) {
    setPrompt(isTouch ? 'Holding <b>DIG</b>…' : 'Hold <b>mouse / E</b> to dig');
    $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
  } else {
    setPrompt('');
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
      $('continue-info').textContent = `Level ${state.level} · $${state.money.toFixed(2)}`;
    }
    updateHUD();
    animate();
    $('loading-note').textContent = '';
    window.__DS = {
      version: '0.1-phase1',
      get state() { return state; },
      get started() { return started; },
      get playerPos() { return { x: player.pos.x, z: player.pos.z, yaw: player.yaw }; },
      get digHeld() { return digHeld; },
      aim: () => { const h = aimPile(); return h ? { dist: h.distance, pile: h.object.userData.pileIndex } : null; },
      start: startGame,
      teleport: (x, z) => { player.pos.x = x; player.pos.z = z; },
      lookAt: (x, z) => { player.yaw = Math.atan2(-(x - player.pos.x), -(z - player.pos.z)); player.pitch = -0.1; },
      setDig: v => { digHeld = v; },
      sell: sellLoad,
      buy: id => buyItem(id, !!TOOLS[id]),
      grant: n => { state.money += n; updateHUD(); },
      // simulate digging for N seconds of game-time (test/debug helper)
      digFor: sec => { const steps = Math.round(sec * 60); for (let i = 0; i < steps; i++) dig(1 / 60); updateHUD(); },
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
