/* Desert Spoon — world: post-processing, Three.js scene, environment, hopper/terminal/gate/fences/decorations, floating tool. Step zero split of js/game.js (no behavior change). */
'use strict';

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
