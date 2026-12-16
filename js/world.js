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
uniform float uExposure;
uniform float uSaturation;
varying vec2 vUv;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloomStrength;
  c = aces(c * uExposure);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSaturation);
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
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uBloomStrength: { value: 0.95 }, uVignette: { value: 0.30 }, uExposure: { value: 1.05 }, uSaturation: { value: 1.18 } },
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
    // ?debug=1 perf overlay (ART-DIRECTION section 9.6): accumulate the
    // counters across every pass of the frame instead of resetting per
    // render() call, and snapshot the main scene pass separately.
    if (DEBUG_PERF) { r.info.autoReset = false; r.info.reset(); }
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    if (DEBUG_PERF) {
      debugPerf.mainCalls = r.info.render.calls;
      debugPerf.mainTriangles = r.info.render.triangles;
    }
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
    if (DEBUG_PERF) {
      debugPerf.calls = r.info.render.calls;
      debugPerf.triangles = r.info.render.triangles;
    }
  }
}

/* ?debug=1 perf overlay (ART-DIRECTION section 9.6): draw calls and
   triangles for the main scene pass and for the full frame (shadow +
   main + post). Updated from the counters PostFX.render snapshots;
   also exposed as window.__DS_PERF for scripted checks. Inert without
   the query flag. */
const DEBUG_PERF = typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('debug') === '1';
const debugPerf = { mainCalls: 0, mainTriangles: 0, calls: 0, triangles: 0 };
function initDebugOverlay() {
  if (!DEBUG_PERF || typeof document === 'undefined') return;
  window.__DS_PERF = debugPerf;
  const el = document.createElement('div');
  el.id = 'debug-perf';
  el.style.cssText = 'position:fixed;top:8px;left:8px;z-index:9999;' +
    'pointer-events:none;background:rgba(0,0,0,.65);color:#fff;' +
    'font:12px/1.5 monospace;padding:6px 8px;border-radius:4px;white-space:pre';
  document.body.appendChild(el);
  setInterval(() => {
    el.textContent =
      'draw calls  main ' + debugPerf.mainCalls + '  frame ' + debugPerf.calls + '\n' +
      'triangles   main ' + debugPerf.mainTriangles + '  frame ' + debugPerf.triangles;
  }, 250);
}

/* ---------------- Three.js scene ---------------- */
let renderer, scene, camera, postFX, sandView, field;
let kgPerM3 = 1; // game kg per m3 of sand (set from the built field)
/* Phase 2 central hub (Issue #19): hopper + shop stall flank the spawn ->
   sand path at the lot centre (0, 10), fronts facing spawn (south, +z),
   so selling and shopping are one short stop instead of two corners. */
let hopperPos = new THREE.Vector3(3.6, 0, 10);
let terminalPos = new THREE.Vector3(-3.6, 0, 10);
/* Integration points for the rest of Phase 2: برين's sell animation streams
   sand to hubFx.hopperMouth and can hook hubFx.onSell(kg, cash); هيرو's hub
   detail can extend hubFx.group. updateHub() (below) drives the scale,
   status lamp and tank fill from game state every frame. */
const hubFx = {
  group: null,
  hopperMouth: new THREE.Vector3(3.6, 3.55, 10), // ART-DIRECTION 4.4 mouth height
  onSell: null // optional callback(kg, cash), set by the sell-animation task
};
const hubState = {
  scaleCanvas: null, scaleCtx: null, scaleTex: null, scaleText: '',
  lampMat: null, tankFill: null, lampOn: null
};
let GATE = { x: 0, z: -28, half: 4.5 }; // stage gate (replaced from stage data by loadStage)
let gateBarrier = null, gateBarrierMat = null, gateArrow = null;
let gateGroup = null, gateSign = null, gateFeeSign = null, duneMat = null, decorGroup = null;
let stormWallGroup = null, stormWallMat = null, stormWallTex = null;
let handTool = null, sandMound = null;
let WORLD_BOUND_X = 33, WORLD_BOUND_Z = 30; // replaced from stage bounds by loadStage
const colliders = []; // circles {x, z, r} — palms, lamps, gate posts
/* Rectangular colliders {x, z, hx, hz} (centre + half extents, axis-aligned):
   every fence panel and both buildings. Player collision pushes out of
   these, and digging is blocked through/under them (Issue #16). */
const boxColliders = [];
const PLAYER_RADIUS = 0.45;
function addBoxCollider(x, z, hx, hz, decor) { boxColliders.push({ x, z, hx, hz, decor: !!decor }); }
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
  grad.addColorStop(0, '#5ea9e6');
  grad.addColorStop(0.55, '#7fb6e8');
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
    new THREE.MeshBasicMaterial({ color: 0xffe0b8 }));
  sunDisc.position.set(17, 11, 6); sunDisc.lookAt(0, 0, 0);
  envScene.add(sunDisc);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return tex;
}

/* ART-DIRECTION 4.6 palms: segmented leaning trunk (5 stacked cylinders,
   3.5-5 deg more lean per segment), 8 flat PlaneGeometry fronds with a
   shared canvas alpha texture in two greens (#3f8f3a upper tier,
   #2f7a2e drooping tier), dark nut cluster under the crown and at the
   base. Like the fence (PR #64), makePalm only collects transformed
   geometries; buildMergedPalms() merges every palm into one mesh per
   material (4 draw calls total, was 10 meshes per palm), all sharing
   one texture and four materials. Sway survives the merge: every
   vertex carries aPalm = (base x, 0, base z, phase), and the vertex
   shader rotates it around its own palm's base by
   amp * sin(time + phase) -- amp 0.03 rad in a storm, a fifth of
   that (0.006) as calm breeze, exactly the pre-merge group sway.
   The shadow depth materials get the same displacement, so shadows
   sway with the palms. Still 4 draw calls. */
let palmAssets = null;
const palmGeos = { trunk: [], leafLight: [], leafDark: [], nut: [] };
/* Shared sway uniforms: updateStormWall writes time/amp here once per
   frame and every palm material (colour + depth) reads the same
   objects, so the four merged meshes stay in step. */
const palmSway = { uPalmTime: { value: 0 }, uPalmAmp: { value: 0.006 } };
function palmSwayGLSL(vec, base) {
  /* Braced block: this snippet is injected twice into the same vertex
     shader (objectNormal + transformed); without its own scope the
     second injection redefines palmAz/palmAx/... and GLSL refuses to
     link the program, so the palms vanish (only their shadow, whose
     depth shader gets one injection, remained). */
  return '{\n' +
    'float palmAz = uPalmAmp * sin(uPalmTime * 1.3 + aPalm.w);\n' +
    'float palmAx = uPalmAmp * 0.5 * sin(uPalmTime * 0.9 + aPalm.w * 1.7);\n' +
    'vec3 palmP = ' + vec + (base ? ' - aPalm.xyz' : '') + ';\n' +
    'float palmCz = cos(palmAz), palmSz = sin(palmAz);\n' +
    'palmP = vec3(palmP.x * palmCz - palmP.y * palmSz,\n' +
    '  palmP.x * palmSz + palmP.y * palmCz, palmP.z);\n' +
    'float palmCx = cos(palmAx), palmSx = sin(palmAx);\n' +
    'palmP = vec3(palmP.x, palmP.y * palmCx - palmP.z * palmSx,\n' +
    '  palmP.y * palmSx + palmP.z * palmCx);\n' +
    vec + ' = palmP' + (base ? ' + aPalm.xyz' : '') + ';\n}';
}
function addPalmSway(mat, key) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, palmSway);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        '#include <common>\nattribute vec4 aPalm;\n' +
        'uniform float uPalmTime;\nuniform float uPalmAmp;')
      .replace('#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\n' + palmSwayGLSL('objectNormal', false))
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n' + palmSwayGLSL('transformed', true));
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
function palmFrondTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  // Near-white leaflets on transparency: the material colour tints them,
  // so one texture serves both greens. u runs base->tip, v across.
  for (let i = 0; i < 30; i++) {
    const t = 0.03 + (i / 30) * 0.95;
    const x = t * 256;
    const len = 58 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.12)), 0.7) + 4;
    g.fillStyle = i % 2 ? '#e9e9e9' : '#ffffff';
    for (const s of [-1, 1]) {
      const ex = x + len * 0.55, ey = 64 + s * len * 0.85;
      g.beginPath();
      g.moveTo(x - 2, 64); g.lineTo(x + 2, 64); g.lineTo(ex, ey);
      g.closePath(); g.fill();
    }
  }
  g.fillStyle = '#f4f4f4'; // centre rib, tapering to the tip
  g.beginPath();
  g.moveTo(0, 61); g.lineTo(256, 63.4); g.lineTo(256, 64.6); g.lineTo(0, 67);
  g.closePath(); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
  return tex;
}
function ensurePalmAssets() {
  if (palmAssets) return palmAssets;
  const frondTex = palmFrondTexture();
  // One bent leaf: base at the origin, tip along +X, arched up then
  // drooping, edges folded down from the rib (cheap V cross-section).
  const leaf = new THREE.PlaneGeometry(2.15, 0.9, 10, 2);
  leaf.rotateX(-Math.PI / 2); // lie flat: length X, width Z, normal +Y
  leaf.translate(1.075, 0, 0);
  const pos = leaf.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) / 2.15;
    pos.setY(i, 0.5 * Math.sin(Math.PI * t) - 0.25 * t * t
      - Math.abs(pos.getZ(i)) * 0.3);
  }
  leaf.computeVertexNormals();
  const leafMat = hex => addPalmSway(std({
    color: hex, map: frondTex, alphaTest: 0.4,
    side: THREE.DoubleSide, roughness: 0.9
  }), 'palm-sway-v1');
  palmAssets = {
    // 5 trunk segments, radii tapering up with a small bulge at each
    // joint so the stacking reads at distance.
    segments: [0, 1, 2, 3, 4].map(i => new THREE.CylinderGeometry(
      0.27 - 0.026 * (i + 1), 0.29 - 0.026 * i, 0.74, 8)),
    leaf,
    nut: new THREE.SphereGeometry(1, 7, 5),
    trunkMat: addPalmSway(std({ color: 0x8a6b45, roughness: 0.95 }),
      'palm-sway-v1'),
    leafLightMat: leafMat(0x3f8f3a),
    leafDarkMat: leafMat(0x2f7a2e),
    nutMat: addPalmSway(std({ color: 0x6b4a2a, roughness: 0.9 }),
      'palm-sway-v1'),
    // Shadow pass: same sway, fronds keep their alpha-tested shape.
    depthMat: addPalmSway(new THREE.MeshDepthMaterial(
      { depthPacking: THREE.RGBADepthPacking }), 'palm-sway-depth-v1'),
    leafDepthMat: addPalmSway(new THREE.MeshDepthMaterial(
      { depthPacking: THREE.RGBADepthPacking, map: frondTex,
        alphaTest: 0.4 }), 'palm-sway-depth-v1')
  };
  return palmAssets;
}
/* Deterministic per-palm variation (stable across stage rebuilds,
   unlike the old Math.random trunk tilt). */
function palmHash(x, z, k) {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}
function makePalm(x, z, scale) {
  const a = ensurePalmAssets();
  const s = scale || 1;
  const palmM = new THREE.Matrix4().compose(
    new THREE.Vector3(x, 0, z), new THREE.Quaternion(),
    new THREE.Vector3(s, s, s));
  const swayPhase = palmHash(x, z, 50) * Math.PI * 2;
  const put = (list, geo, localM) => {
    const g = geo.clone().applyMatrix4(palmM.clone().multiply(localM));
    const n = g.attributes.position.count;
    const palm = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      palm[i * 4] = x; palm[i * 4 + 2] = z; palm[i * 4 + 3] = swayPhase;
    }
    g.setAttribute('aPalm', new THREE.BufferAttribute(palm, 4));
    list.push(g);
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // Trunk: chain of segments, each leaning 3.5-5 deg further toward a
  // per-palm direction, overlapping slightly at the joints.
  const leanA = palmHash(x, z, 1) * Math.PI * 2;
  const leanPer = (3.5 + palmHash(x, z, 2) * 1.5) * Math.PI / 180;
  const base = new THREE.Vector3(0, 0, 0), dir = new THREE.Vector3();
  for (let i = 0; i < 5; i++) {
    const tilt = leanPer * (i + 1);
    dir.set(Math.sin(tilt) * Math.cos(leanA), Math.cos(tilt),
      Math.sin(tilt) * Math.sin(leanA));
    const centre = base.clone().addScaledVector(dir, 0.37);
    q.setFromUnitVectors(up, dir);
    put(palmGeos.trunk, a.segments[i],
      m4.compose(centre, q, new THREE.Vector3(1, 1, 1)));
    base.addScaledVector(dir, 0.66);
  }
  const crown = base.clone().addScaledVector(dir, 0.12);
  // Crown: 8 fronds, alternating light raised / dark drooping tiers.
  const phase = palmHash(x, z, 3) * Math.PI * 2;
  for (let i = 0; i < 8; i++) {
    const yaw = phase + (i / 8) * Math.PI * 2;
    const pitch = (i % 2 ? -0.12 : 0.18)
      + (palmHash(x, z, 10 + i) - 0.5) * 0.08;
    q.setFromEuler(new THREE.Euler(0, yaw, pitch, 'YZX'));
    const ls = 0.92 + palmHash(x, z, 20 + i) * 0.16;
    put(i % 2 ? palmGeos.leafDark : palmGeos.leafLight, a.leaf,
      m4.compose(crown, q, new THREE.Vector3(ls, 1, ls)));
  }
  // Dark clusters: nuts under the crown, squashed rocks at the base.
  for (let i = 0; i < 3; i++) {
    const na = phase + i * 2.1;
    const p = crown.clone(); p.y -= 0.18;
    p.x += Math.cos(na) * 0.17; p.z += Math.sin(na) * 0.17;
    put(palmGeos.nut, a.nut, m4.compose(p, new THREE.Quaternion(),
      new THREE.Vector3(0.16, 0.18, 0.16)));
    const ra = leanA + i * 2.2 + 0.6, rr = 0.34 + palmHash(x, z, 30 + i) * 0.14;
    const rp = new THREE.Vector3(Math.cos(ra) * rr, 0.07, Math.sin(ra) * rr);
    const rs = 0.17 + palmHash(x, z, 40 + i) * 0.1;
    put(palmGeos.nut, a.nut, m4.compose(rp, new THREE.Quaternion(),
      new THREE.Vector3(rs, rs * 0.55, rs)));
  }
  colliders.push({ x, z, r: 0.5, decor: true });
}
/* Merge every collected palm into one mesh per material under the
   decor group, so stage rebuilds remove them with the rest. */
function buildMergedPalms() {
  const a = ensurePalmAssets();
  const parts = [
    [palmGeos.trunk, a.trunkMat, a.depthMat],
    [palmGeos.leafLight, a.leafLightMat, a.leafDepthMat],
    [palmGeos.leafDark, a.leafDarkMat, a.leafDepthMat],
    [palmGeos.nut, a.nutMat, null]
  ];
  for (const [geos, mat, depthMat] of parts) {
    if (!geos.length) continue;
    const geo = mergeGeometries(geos);
    geo.computeBoundingSphere();
    geo.boundingSphere.radius += 0.2; // sway headroom for culling
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !!depthMat;
    if (depthMat) mesh.customDepthMaterial = depthMat;
    (decorGroup || scene).add(mesh);
    geos.length = 0;
  }
}

/* Digital scale readout on the hopper front: live bag kg + value at the
   active stage price. Redrawn by updateHub() only when the text changes. */
function makeScaleDisplay() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  hubState.scaleCanvas = c;
  hubState.scaleCtx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  hubState.scaleTex = tex;
  hubState.scaleText = '';
  return tex;
}
function drawScale(kg, cash) {
  const g = hubState.scaleCtx; if (!g) return;
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#facc15'; g.lineWidth = 6; g.strokeRect(4, 4, 248, 120);
  g.fillStyle = '#4ade80'; g.textAlign = 'center';
  g.font = '900 44px Trebuchet MS, sans-serif';
  g.fillText(kg.toFixed(2) + ' kg', 128, 54);
  g.fillStyle = '#facc15';
  g.fillText('$' + cash.toFixed(2), 128, 106);
  hubState.scaleTex.needsUpdate = true;
}


/* ART-DIRECTION 4.3/4.4 machine plates: wide canvas so lettering is not
   stretched by the plate aspect (signTexture is square). */
function plateTexture(text, bg, fg, sub) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = sub ? 256 : 160; // match plate aspect (2:1 / 3.2:1)
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, c.height);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(6, 6, 500, c.height - 12);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 64px Trebuchet MS, sans-serif';
  g.fillText(text, 256, sub ? 96 : 82);
  if (sub) { g.font = '700 34px Trebuchet MS, sans-serif'; g.fillText(sub, 256, 176); }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
  return tex;
}
/* Diagonal hazard stripes for the hopper skirt (4.4): hazard black
   #1f2937 on yellow #f7c40a per ART-DIRECTION, ~0.5 m stripes. */
function hazardTexture() {
  const c = document.createElement('canvas'); c.width = 384; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f7c40a'; g.fillRect(0, 0, 384, 128);
  g.fillStyle = '#1f2937';
  for (let x = -128; x < 384; x += 128) {
    g.beginPath();
    g.moveTo(x, 128); g.lineTo(x + 64, 128); g.lineTo(x + 192, 0); g.lineTo(x + 128, 0);
    g.closePath(); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
  return tex;
}
/* Kiosk counter screen (4.3): dark glass, one green status line. */
function screenTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = '#0f172a'; g.fillRect(0, 0, 128, 80);
  g.fillStyle = '#4ade80'; g.fillRect(12, 36, 104, 3);
  g.fillRect(12, 52, 64, 3);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

/* Hopper redesign (Issue #19): open funnel with a dark mouth and grate,
   digital kg/$ scale, a tank window that fills as sand is sold, a status
   lamp (green = bag has sand to sell), sacks, and a two-sided sign. */
function makeHopper() {
  const g = new THREE.Group();
  const yellow = std({ color: 0xf7c40a, roughness: 0.5, metalness: 0.35 }); // palette hopper yellow
  const grey = std({ color: 0x6b7280, roughness: 0.55, metalness: 0.55 });
  const dark = std({ color: 0x1f2937, roughness: 0.7, metalness: 0.3 });
  // tank body
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.0, 2.3), yellow);
  body.position.y = 1.45; body.castShadow = true; g.add(body);
  const band = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.22, 2.36), dark);
  band.position.y = 2.32; g.add(band);
  // hazard skirt (4.4): striped band along the bottom, reads from 15 m
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.5, 2.36),
    std({ map: hazardTexture(), roughness: 0.7 }));
  skirt.position.y = 0.35; skirt.castShadow = true; g.add(skirt);
  // open funnel: truncated cone shell, dark mouth disc, grate bars
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 0.55, 1.15, 4, 1, true),
    std({ color: 0xb9bec4, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide })); // palette funnel grey
  funnel.position.y = 3.0; funnel.rotation.y = Math.PI / 4; funnel.castShadow = true; g.add(funnel);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(1.18, 4),
    new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
  mouth.rotation.x = -Math.PI / 2; mouth.rotation.z = Math.PI / 4;
  mouth.position.y = 3.52; g.add(mouth);
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.3 - Math.abs(i) * 0.42, 0.05, 0.09), dark);
    bar.position.set(0, 3.56, i * 0.42); g.add(bar);
  }
  const rim = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.16, 2.62),
    std({ color: 0xfff516, roughness: 0.45, metalness: 0.2 })); // palette rim yellow (4.4)
  rim.position.y = 3.6; rim.castShadow = true; g.add(rim);
  const rimHole = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 2.3),
    new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
  rimHole.position.y = 3.6; g.add(rimHole);
  // legs + chute
  [[-1.25, -0.9], [1.25, -0.9], [-1.25, 0.9], [1.25, 0.9]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.55, 0.24), dark);
    leg.position.set(lx, 0.27, lz); g.add(leg);
  });
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.7), grey);
  chute.position.set(-0.85, 0.85, 1.3); chute.rotation.x = 0.35; g.add(chute);
  // tank fill window (front): frame + sand level driven by updateHub()
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.5, 0.08), dark);
  winFrame.position.set(1.05, 1.35, 1.16); g.add(winFrame);
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.34, 0.05),
    std({ color: 0xe8c37a, roughness: 0.95 }));
  fill.position.set(1.05, 0.68, 1.19); g.add(fill);
  hubState.tankFill = fill;
  // digital scale (front, left of the window)
  const scale = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75),
    new THREE.MeshBasicMaterial({ map: makeScaleDisplay() }));
  scale.position.set(-0.55, 1.95, 1.16); g.add(scale);
  // status lamp on a short pole: green when the bag holds sand
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), dark);
  pole.position.set(1.35, 2.75, 1.0); g.add(pole);
  hubState.lampMat = std({ color: 0x374151, roughness: 0.4, emissive: 0xf59e0b, emissiveIntensity: 1.2 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), hubState.lampMat);
  lamp.position.set(1.35, 3.18, 1.0); g.add(lamp);
  // filled sacks in a loose triangle against the chute side (4.4); centres
  // sit clear of the body collider box (hx 1.65, front edge z 1.55) so the
  // spheres never intersect it, with their own circle collider instead
  const sackMat = std({ color: 0xeca41c, roughness: 0.95 }); // palette sack amber
  [[-2.2, 1.15], [-1.45, 2.1], [-2.35, 2.05]].forEach(([sx, sz]) => {
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), sackMat);
    sack.scale.set(1, 0.75, 1);
    sack.position.set(sx, 0.38, sz);
    sack.castShadow = true;
    g.add(sack);
  });
  colliders.push({ x: hopperPos.x - 1.95, z: hopperPos.z + 1.7, r: 0.8 });
  // two-sided sign (readable from spawn and from the sand)
  const signMat = new THREE.MeshBasicMaterial({
    map: plateTexture('SELL SAND', '#111827', '#facc15', 'DEPOSIT HERE') });
  const signF = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5), signMat);
  // navy front plate (4.4): x -0.33..0.67 sits right of the chute
  // (x -1.3..-0.4) and clear of the tank window (from x 0.74); y
  // 0.83..1.33 is above the skirt top (0.6) and below the scale
  // bottom (1.575), so nothing covers the lettering
  signF.position.set(0.17, 1.08, 1.17); g.add(signF);
  const signB = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), signMat);
  signB.position.set(0, 1.6, -1.16); signB.rotation.y = Math.PI; g.add(signB);
  g.position.set(hopperPos.x, 0.03, hopperPos.z);
  scene.add(g);
  addBoxCollider(hopperPos.x, hopperPos.z + 0.15, 1.65, 1.4); // body + chute footprint
}

/* B8: one distinct 3D model per catalog tool, shared by the hand tool
   and the shop-shelf display so what you see in the shop is what you
   hold. Every tool has its own silhouette (not just its own colour):
   rounded-point shovel vs square expedition blade, bucket scoop vs
   flat scraper plate, claw rake, U-channel, hook, bowls...
   Local space: handle end near y=-0.35, blade head near y=+0.55, the
   working face toward +z, the sand heap sits at moundPos with
   full-load shape moundBase. The finished model is normalised so its
   total length is the per-tool target below (max 0.9 m, coordinator
   review 2026-12-16); moundPos/moundBase are returned pre-scaled. */
const TOOL_LENGTH = { spoon: 0.55, goldenSpoon: 0.63, trowel: 0.62,
  shovel: 0.86, wideScoop: 0.72, deepSpade: 0.9, expedition: 0.84,
  excavator: 0.8, yardScraper: 0.86, channelCutter: 0.9, sluiceRake: 0.88,
  crustBreaker: 0.82, beltScoop: 0.76, shardHook: 0.9, kilnScoop: 0.78 };
function buildToolModel(id) {
  const g = new THREE.Group();
  const M = (color, rough, metal) => std({
    color, roughness: rough == null ? 0.5 : rough,
    metalness: metal == null ? 0.15 : metal });
  const silver = M(0xb9c4d0, 0.45, 0.35), steel = M(0xc0c8d0, 0.35, 0.6);
  const darkSteel = M(0x5b6672, 0.45, 0.6), wood = M(0x8a5f36, 0.85, 0);
  const black = M(0x23272e, 0.6, 0.2);
  function part(geo, mat, x, y, z, rx, ry, rz, sx, sy, sz) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    m.rotation.set(rx || 0, ry || 0, rz || 0);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    g.add(m); return m;
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (rt, rb, h, s) => new THREE.CylinderGeometry(rt, rb, h, s || 10);
  function handle(mat, len, y, r, z) {
    part(cyl(r * 0.85, r, len, 10), mat, 0, y, z || 0);
  }
  function ferrule(y) { part(cyl(0.03, 0.03, 0.08, 10), steel, 0, y, 0); }
  /* Socket: tapered collar the shaft ends inside, so no shaft ever
     pokes through or past the head (coordinator fix 3). */
  function socket(mat, y, r) {
    part(cyl(r * 0.72, r, 0.16, 10), mat, 0, y, -0.012);
  }
  function dGrip(mat, y) {
    part(new THREE.TorusGeometry(0.055, 0.016, 8, 18, Math.PI), mat,
      0, y, 0, 0, 0, Math.PI);
    part(box(0.13, 0.028, 0.03), mat, 0, y, 0);
  }
  /* Solid flat blade from a 2D outline (x across, y along), extruded
     thin in z. This is what makes a shovel read as a shovel: one
     solid plate with shoulders, never a fork of walls + ridge. */
  function blade(pts, mat, depth, z) {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]);
      else shape.lineTo(p[0], p[1]);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape,
      { depth: depth || 0.016, bevelEnabled: false });
    return part(geo, mat, 0, 0, (z || 0) - (depth || 0.016) / 2);
  }
  /* Cylinder strut between two points (rake tines, hydraulic links):
     the segment always touches both ends, so nothing floats detached
     beside the head it belongs to. */
  function strut(p1, p2, r, mat) {
    const a = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const b = new THREE.Vector3(p2[0], p2[1], p2[2]);
    const d = b.clone().sub(a);
    const m = new THREE.Mesh(cyl(r * 0.8, r, d.length(), 8), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0),
      d.normalize());
    g.add(m); return m;
  }
  let moundPos = [0, 0.42, 0.035], moundBase = [1.1, 1.8, 0.5];

  if (id === 'spoon' || id === 'goldenSpoon') {
    // Bowl opening faces up-camera, long axis on the handle. The
    // ordinary spoon's bowl is nearly golden-sized now, matte, with a
    // dark non-reflective interior so the hollow reads at gameplay
    // angle instead of a silver mirror disc (coordinator fix 1).
    const gold = id === 'goldenSpoon';
    const metal = gold ? M(0xf2c14e, 0.28, 0.75) : silver;
    const bs = gold ? 1.38 : 1.24; // both big; golden still visibly bigger
    part(cyl(0.015, 0.023, 0.52, 10), metal, 0, -0.07, 0, 0, 0, 0, 1, 1, 0.38);
    part(new THREE.SphereGeometry(0.024, 10, 8), metal, 0, -0.33, 0, 0, 0, 0, 1, 1.3, 0.38);
    part(cyl(0.032, 0.015, 0.1, 10), metal, 0, 0.21, 0, 0, 0, 0, 1, 1, 0.42);
    const shellMat = std({ color: gold ? 0xf2c14e : 0xaeb9c6,
      roughness: gold ? 0.3 : 0.5, metalness: gold ? 0.75 : 0.3,
      side: THREE.DoubleSide });
    // bowl opening turned to the +z working face (like every blade),
    // so the digging pose can show the hollow; long axis stays on y
    part(new THREE.SphereGeometry(0.082 * bs, 22, 12, 0, Math.PI * 2,
      Math.PI * 0.46, Math.PI * 0.54), shellMat, 0, 0.315, 0, Math.PI / 2, 0, 0, 1, 0.85, 1.42);
    // matte interior: slightly smaller shell seen from inside
    const innerMat = std({ color: gold ? 0x9a6b14 : 0x40586e,
      roughness: 0.95, metalness: 0, side: THREE.BackSide });
    part(new THREE.SphereGeometry(0.082 * bs * 0.94, 22, 12, 0, Math.PI * 2,
      Math.PI * 0.46, Math.PI * 0.54), innerMat, 0, 0.315, 0.003, Math.PI / 2, 0, 0, 1, 0.85, 1.42);
    part(new THREE.TorusGeometry(0.081 * bs, 0.009, 8, 32), metal,
      0, 0.315, 0.013, 0, 0, 0, 1, 1.42, 1);
    if (gold) { // ruby set into the handle end + engraved neck ring
      part(new THREE.OctahedronGeometry(0.02), M(0xd7263d, 0.15, 0.3), 0, -0.33, 0.012);
      part(new THREE.TorusGeometry(0.026, 0.005, 8, 20), M(0xb8860b, 0.3, 0.9),
        0, 0.16, 0, Math.PI / 2, 0, 0, 1, 0.45, 1);
    }
    moundPos = [0, 0.315, 0.02]; moundBase = [bs * 1.05, 1.85, 0.55];
  } else if (id === 'trowel') {
    // ONE flat triangular blade with a low raised edge folded up along
    // each side, on an offset crank neck (garden trowel, fix 9).
    handle(M(0x22c55e, 0.5), 0.44, -0.12, 0.028, -0.055);
    part(cyl(0.037, 0.037, 0.14, 10), M(0x16a34a, 0.55), 0, -0.31, -0.055);
    part(cyl(0.016, 0.016, 0.16, 8), steel, 0, 0.13, -0.03, 0.62); // crank bend
    part(cyl(0.032, 0.032, 0.07, 10), steel, 0, 0.06, -0.055);
    blade([[-0.078, 0.24], [0.078, 0.24], [0.055, 0.42, 0, 0.6],
           [-0.055, 0.42, -0.078, 0.24]], steel, 0.014, 0);
    for (const sx of [-1, 1]) { // raised edges, folded toward +z
      part(box(0.014, 0.34, 0.03), steel, sx * 0.052, 0.4, 0.014,
        -0.55, 0, sx * 0.24);
    }
    part(box(0.15, 0.03, 0.035), M(0x16a34a, 0.5), 0, 0.25, 0.012, -0.4);
    moundPos = [0, 0.4, 0.03]; moundBase = [0.85, 1.9, 0.45];
  } else if (id === 'shovel') {
    // Classic dune shovel: SOLID rounded-point blade with shoulders,
    // wood shaft ending in a socket, green D-grip (fixes 2, 4).
    handle(wood, 0.5, -0.06, 0.027, -0.012);
    dGrip(M(0x4d7c0f, 0.55), -0.33); // muted green grip only (fix 10)
    socket(M(0x3f6212, 0.55, 0.2), 0.24, 0.042);
    // blade is warm grey/gold metal like the other tools, not neon green
    blade([[-0.108, 0.28], [0.108, 0.28], [0.112, 0.44, 0.062, 0.545],
           [0.03, 0.6, 0, 0.6], [-0.03, 0.6, -0.062, 0.545],
           [-0.112, 0.44, -0.108, 0.28]], M(0xa39a8a, 0.38, 0.65), 0.018, 0);
    // dished centre + steel cutting edge, both flush with the plate
    part(box(0.09, 0.24, 0.008), M(0xc4bba6, 0.42, 0.6), 0, 0.42, 0.012);
    part(box(0.13, 0.025, 0.02), steel, 0, 0.575, 0, 0, 0, 0);
    part(box(0.216, 0.028, 0.045), M(0x6b6252, 0.45, 0.55), 0, 0.29, 0.008); // shoulders
    moundPos = [0, 0.44, 0.035]; moundBase = [1.25, 1.9, 0.5];
  } else if (id === 'wideScoop') {
    // OPEN-MOUTH bucket scoop (round 2): a wide rectangular mouth the
    // camera looks INTO — dark interior back wall, floor, two side
    // cheeks sloping down to a steel front lip — never a solid brick.
    // No stray stripe: every part is the same orange family or steel.
    handle(black, 0.34, -0.14, 0.03, -0.04);
    part(cyl(0.042, 0.042, 0.13, 10), M(0xf97316, 0.5), 0, -0.29, -0.04);
    socket(M(0xea580c, 0.5, 0.3), 0.08, 0.045); // shaft ends in the socket
    // interior back wall, darker than the shell so the hollow reads
    part(box(0.34, 0.27, 0.02), M(0x9a3412, 0.65, 0.2), 0, 0.37, -0.07);
    // outer back shell, slightly larger, bright orange
    part(box(0.37, 0.3, 0.015), M(0xf97316, 0.45, 0.3), 0, 0.37, -0.085);
    // floor of the bucket, sloping up toward the front lip
    part(box(0.34, 0.018, 0.17), M(0xc2410c, 0.55, 0.3), 0, 0.245, 0.005, -0.12);
    for (const sx of [-1, 1]) { // cheeks: high at back, low at the lip
      const cheek = blade([[0.07, 0.23], [-0.1, 0.23], [-0.1, 0.31],
        [0.07, 0.51]], M(0xea580c, 0.5, 0.3), 0.016, 0);
      cheek.position.set(sx * 0.175, 0, 0);
      cheek.rotation.set(0, Math.PI / 2, 0);
      // rolled rim along the cheek's sloping top edge
      strut([sx * 0.175, 0.51, -0.07], [sx * 0.175, 0.31, 0.1],
        0.011, M(0xfdba74, 0.45, 0.3));
    }
    // top rim + steel digging lip frame the open mouth
    part(box(0.38, 0.032, 0.035), M(0xfdba74, 0.45, 0.3), 0, 0.515, -0.07);
    part(box(0.38, 0.035, 0.03), steel, 0, 0.24, 0.1, -0.15);
    moundPos = [0, 0.36, 0.01]; moundBase = [2.1, 1.25, 0.65];
  } else if (id === 'deepSpade') {
    // Narrow LONG pointed spade; shaft ends inside the socket behind
    // the blade, nothing pokes past the head (fix 3).
    handle(M(0x2563eb, 0.5), 0.52, -0.08, 0.026, -0.014);
    dGrip(M(0x1e40af, 0.5), -0.36);
    socket(M(0x1d4ed8, 0.45, 0.3), 0.22, 0.04);
    blade([[-0.058, 0.26], [0.058, 0.26], [0.052, 0.5, 0, 0.66],
           [-0.052, 0.5, -0.058, 0.26]], M(0x3b82f6, 0.4, 0.4), 0.016, 0);
    part(box(0.17, 0.028, 0.045), darkSteel, 0, 0.275, 0.006); // step shoulders
    part(box(0.045, 0.3, 0.008), M(0x60a5fa, 0.45, 0.35), 0, 0.44, 0.011);
    moundPos = [0, 0.46, 0.03]; moundBase = [0.75, 2.2, 0.45];
  } else if (id === 'expedition') {
    // Heavy SQUARE-blade shovel: straight cutting edge, squared
    // corners, horizontal ribs — a different silhouette from the
    // rounded dune shovel, not a recolour (fixes 2, 4).
    handle(wood, 0.5, -0.06, 0.03, -0.012);
    for (let i = 0; i < 3; i++) {
      part(new THREE.TorusGeometry(0.033, 0.007, 8, 16), black,
        0, -0.14 - i * 0.05, -0.012, Math.PI / 2);
    }
    dGrip(M(0xb91c1c, 0.5), -0.33);
    socket(M(0x991b1b, 0.5), 0.23, 0.045);
    blade([[-0.118, 0.27], [0.118, 0.27], [0.118, 0.52],
           [0.1, 0.545, 0.07, 0.545], [-0.07, 0.545, -0.1, 0.545],
           [-0.118, 0.52, -0.118, 0.27]], M(0xdc2626, 0.45, 0.3), 0.02, 0);
    for (const ry of [0.36, 0.45]) { // pressed horizontal ribs
      part(box(0.2, 0.02, 0.012), M(0x991b1b, 0.5), 0, ry, 0.014);
    }
    part(box(0.236, 0.03, 0.024), steel, 0, 0.545, 0); // straight edge
    part(box(0.236, 0.028, 0.05), M(0x991b1b, 0.5), 0, 0.28, 0.008);
    moundPos = [0, 0.43, 0.04]; moundBase = [1.4, 1.8, 0.55];
  } else if (id === 'excavator') {
    // mini excavator bucket: yellow toothed bucket on a hydraulic arm.
    // Round 2: the grey piston is centred on the arm and pinned at
    // both ends (joint discs on the arm and on the bucket back), so
    // no grey piece floats detached beside the bucket.
    part(box(0.08, 0.44, 0.065), M(0xf7b500, 0.45, 0.3), 0, -0.12, -0.045, 0.12);
    part(box(0.22, 0.18, 0.025), M(0xd99a00, 0.5, 0.3), 0, 0.3, -0.085, 0.2);
    for (const sx of [-1, 1]) { // link plates: arm pivot -> bucket back
      part(box(0.018, 0.2, 0.05), M(0xd99a00, 0.5, 0.3),
        sx * 0.055, 0.19, -0.06, 0.25);
    }
    // hydraulic barrel + piston on the centreline, overlapping, pinned
    strut([0, -0.16, 0.01], [0, 0.02, -0.03], 0.033, black);
    strut([0, -0.02, -0.022], [0, 0.2, -0.065], 0.019, silver);
    for (const [jy, jz] of [[-0.16, 0.01], [0.2, -0.065]]) { // pin joints
      part(cyl(0.04, 0.04, 0.11, 12), darkSteel, 0, jy, jz, 0, 0, Math.PI / 2);
    }
    part(new THREE.CylinderGeometry(0.135, 0.135, 0.22, 14, 1, true,
      Math.PI * 0.15, Math.PI * 0.85),
      std({ color: 0xf7b500, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide }),
      0, 0.34, 0.02, 0, 0, Math.PI / 2);
    for (const sx of [-1, 1]) { // bucket cheeks
      part(new THREE.CircleGeometry(0.135, 14, Math.PI * 0.1, Math.PI * 0.9),
        std({ color: 0xd99a00, roughness: 0.5, side: THREE.DoubleSide }),
        sx * 0.11, 0.34, 0.02, 0, Math.PI / 2, 0);
    }
    for (let i = 0; i < 4; i++) { // teeth
      part(new THREE.ConeGeometry(0.02, 0.09, 6), darkSteel,
        -0.09 + i * 0.06, 0.52, 0.1, 0.9);
    }
    part(box(0.2, 0.035, 0.03), black, 0, 0.24, -0.06, 0.4);
    moundPos = [0, 0.46, 0.07]; moundBase = [1.6, 1.0, 0.85];
  } else if (id === 'yardScraper') {
    // ONE wide flat blade with a sharp steel edge (round 2): a single
    // trapezoid plate, centre rib and socket spine — no twin struts
    // reading as two slanted plates, no walls, no bucket curve.
    handle(wood, 0.42, -0.14, 0.027, -0.025);
    dGrip(M(0x0f766e, 0.5), -0.37);
    socket(M(0x0f766e, 0.5, 0.25), 0.14, 0.045); // shaft ends in the socket
    part(box(0.07, 0.16, 0.04), M(0x0f766e, 0.5, 0.25), 0, 0.24, -0.025);
    blade([[-0.165, 0.27], [0.165, 0.27], [0.2, 0.52], [-0.2, 0.52]],
      M(0x14b8a6, 0.45, 0.3), 0.018, 0);
    // inset face panel + centre rib say "flat scraper plate"
    part(box(0.31, 0.17, 0.008), M(0x2dd4bf, 0.5, 0.25), 0, 0.4, 0.012);
    part(box(0.038, 0.23, 0.016), M(0x0f766e, 0.5, 0.3), 0, 0.4, 0.016);
    part(box(0.34, 0.02, 0.012), M(0x0f766e, 0.5), 0, 0.315, 0.013);
    // sharp steel cutting edge, bevelled toward the sand
    part(box(0.41, 0.045, 0.03), steel, 0, 0.53, 0.004, 0.35);
    moundPos = [0, 0.42, 0.045]; moundBase = [2.5, 0.8, 0.5];
  } else if (id === 'channelCutter') {
    // U-channel cutter: tall purple walls, narrow floor, pointed
    // nose; shaft ends in the socket behind the floor (fix 3).
    handle(black, 0.46, -0.1, 0.027, -0.03);
    part(cyl(0.038, 0.038, 0.13, 10), M(0x7c3aed, 0.5), 0, -0.31, -0.03);
    socket(M(0x6d28d9, 0.45, 0.3), 0.16, 0.042);
    blade([[-0.052, 0.22], [0.052, 0.22], [0.045, 0.52, 0, 0.64],
           [-0.045, 0.52, -0.052, 0.22]], M(0x8b5cf6, 0.4, 0.4), 0.016, -0.02);
    for (const sx of [-1, 1]) {
      part(box(0.016, 0.34, 0.11), M(0x7c3aed, 0.4, 0.4), sx * 0.055, 0.4, 0.03, -0.05);
    }
    moundPos = [0, 0.44, 0.04]; moundBase = [0.7, 2.2, 0.8];
  } else if (id === 'sluiceRake') {
    // Rake with long CLAW teeth (round 2, the priority fix): every
    // tine is the same length, drops well below the bar in the plane
    // of the tool so it reads from the gameplay angle, then curves
    // down and back toward the sand (-z) like a digging fork — never
    // a horizontal comb sticking out sideways.
    handle(wood, 0.52, -0.12, 0.026, -0.01);
    ferrule(0.16);
    part(box(0.36, 0.05, 0.05), M(0x65a30d, 0.5), 0, 0.4, 0);
    part(box(0.36, 0.018, 0.056), M(0x3f6212, 0.5), 0, 0.375, 0);
    for (let i = 0; i < 7; i++) {
      const tx = -0.15 + i * 0.05;
      // root at the bar -> straight drop -> claw bend down/back -> tip
      strut([tx, 0.4, 0], [tx, 0.27, -0.015], 0.0115, steel);
      strut([tx, 0.27, -0.015], [tx, 0.185, -0.075], 0.0095, steel);
      part(new THREE.ConeGeometry(0.0095, 0.055, 6), steel,
        tx, 0.165, -0.095, -2.5);
    }
    moundPos = [0, 0.45, 0.03]; moundBase = [2.1, 0.65, 0.45];
  } else if (id === 'crustBreaker') {
    // wide rust blade with wedge teeth for cracking salt crust
    handle(black, 0.46, -0.1, 0.03);
    part(cyl(0.04, 0.04, 0.13, 10), M(0x9a3412, 0.6), 0, -0.31, 0);
    ferrule(0.15);
    blade([[-0.15, 0.2], [0.15, 0.2], [0.14, 0.42], [-0.14, 0.42]],
      M(0xb45309, 0.6, 0.35), 0.02, 0);
    for (let i = 0; i < 5; i++) {
      part(new THREE.ConeGeometry(0.028, 0.11, 4), darkSteel,
        -0.12 + i * 0.06, 0.47, 0.01, 0, Math.PI / 4, 0, 1, 1, 0.5);
    }
    part(box(0.3, 0.035, 0.03), M(0x7c2d12, 0.6), 0, 0.22, 0.015);
    moundPos = [0, 0.34, 0.04]; moundBase = [2.1, 1.0, 0.55];
  } else if (id === 'beltScoop') {
    // deep wide bowl with a black conveyor belt band and side rollers
    handle(darkSteel, 0.4, -0.14, 0.03);
    dGrip(black, -0.37);
    part(cyl(0.03, 0.045, 0.22, 10), darkSteel, 0, 0.16, 0); // neck to bowl
    const shellMat = std({ color: 0x0ea5e9, roughness: 0.4, metalness: 0.4,
      side: THREE.DoubleSide });
    part(new THREE.SphereGeometry(0.15, 20, 12, 0, Math.PI * 2,
      Math.PI * 0.5, Math.PI * 0.5), shellMat, 0, 0.36, 0, Math.PI / 2, 0, 0, 1.35, 0.75, 1.1);
    part(new THREE.SphereGeometry(0.15 * 0.94, 20, 12, 0, Math.PI * 2,
      Math.PI * 0.5, Math.PI * 0.5),
      std({ color: 0x075985, roughness: 0.95, metalness: 0,
        side: THREE.BackSide }), 0, 0.36, 0.003, Math.PI / 2, 0, 0, 1.35, 0.75, 1.1);
    part(new THREE.TorusGeometry(0.15, 0.014, 8, 30), black,
      0, 0.36, 0, 0, 0, 0, 1.35, 1.1, 1);
    for (const sx of [-1, 1]) {
      part(cyl(0.035, 0.035, 0.03, 12), M(0xf43f5e, 0.5), sx * 0.21, 0.3, 0, 0, 0, Math.PI / 2);
    }
    moundPos = [0, 0.36, 0.02]; moundBase = [2.2, 1.5, 0.6];
  } else if (id === 'shardHook') {
    // long amber hook for working glass slots from the rim
    handle(wood, 0.6, -0.1, 0.024);
    part(cyl(0.034, 0.034, 0.12, 10), M(0xb8792a, 0.5), 0, -0.36, 0);
    ferrule(0.23);
    part(new THREE.TorusGeometry(0.11, 0.02, 10, 24, Math.PI * 1.25),
      M(0xd97706, 0.35, 0.6), 0.02, 0.42, 0, 0, 0, -0.4);
    part(new THREE.ConeGeometry(0.02, 0.1, 8), steel, -0.1, 0.36, 0, 0, 0, 2.2);
    blade([[0.06, 0.26], [0.15, 0.3], [0.13, 0.44], [0.05, 0.4]],
      M(0xf59e0b, 0.4, 0.5), 0.014, 0);
    moundPos = [0.02, 0.42, 0.03]; moundBase = [1.0, 1.4, 0.6];
  } else if (id === 'kilnScoop') {
    // SQUARE kiln mouth (round 2): a rectangular iron hopper with a
    // copper frame and kiln glow inside — a different SHAPE from the
    // Belt Scoop's deep round bowl, not just a different colour, so
    // the two read apart even with the colour stripped away.
    handle(black, 0.42, -0.14, 0.032, -0.03);
    dGrip(M(0x7c2d12, 0.55), -0.37);
    socket(darkSteel, 0.1, 0.048); // shaft ends in the socket
    // angled neck into the hopper back (belt scoop's neck is straight)
    strut([0, 0.12, -0.03], [0, 0.26, -0.075], 0.034, darkSteel);
    const iron = M(0x3f3f46, 0.5, 0.7), ironDark = M(0x27272a, 0.6, 0.6);
    // hopper: back plate + four straight walls = rectangular mouth
    part(box(0.27, 0.35, 0.02), ironDark, 0, 0.38, -0.075);
    for (const sx of [-1, 1]) {
      part(box(0.024, 0.35, 0.15), iron, sx * 0.135, 0.38, 0);
    }
    part(box(0.29, 0.024, 0.15), iron, 0, 0.545, 0); // top wall
    part(box(0.29, 0.024, 0.15), iron, 0, 0.215, 0); // floor wall
    // kiln glow on the inside back, framed by the square mouth
    part(box(0.21, 0.27, 0.012),
      std({ color: 0xff6a00, emissive: 0xcc4400, emissiveIntensity: 0.55,
        roughness: 0.9 }), 0, 0.38, -0.06);
    // copper frame around the mouth + corner rivets
    const copper = M(0xb87333, 0.35, 0.85);
    for (const sx of [-1, 1]) {
      part(box(0.032, 0.37, 0.03), copper, sx * 0.14, 0.38, 0.075);
    }
    part(box(0.31, 0.032, 0.03), copper, 0, 0.555, 0.075);
    part(box(0.31, 0.032, 0.03), copper, 0, 0.205, 0.075);
    for (const sx of [-1, 1]) for (const sy of [0.23, 0.53]) {
      part(new THREE.SphereGeometry(0.013, 8, 6), copper,
        sx * 0.14, sy, 0.092);
    }
    moundPos = [0, 0.38, 0.03]; moundBase = [1.85, 1.95, 0.6];
  } else { // unknown id: plain shovel silhouette, never crash the boot
    handle(wood, 0.52, -0.04, 0.027);
    ferrule(0.24);
    blade([[-0.08, 0.27], [0.08, 0.27], [0.08, 0.57], [-0.08, 0.57]],
      darkSteel, 0.018, 0);
  }
  // Normalise total length to the per-tool target (max 0.9 m).
  const bbox = new THREE.Box3().setFromObject(g);
  const len = Math.max(0.01, bbox.max.y - bbox.min.y);
  const s = (TOOL_LENGTH[id] || 0.85) / len;
  g.scale.setScalar(s);
  return { group: g,
    moundPos: moundPos.map(v => v * s),
    moundBase: moundBase.map(v => v * s) };
}

/* Two-tone sand heap (ART-DIRECTION 4.8 colours) with grain bumps. */
function makeSandMound() {
  const mound = new THREE.Group();
  const heapBase = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 9),
    std({ color: 0xc99a5e, roughness: 0.95 }));
  mound.add(heapBase);
  const heapTop = new THREE.Mesh(new THREE.SphereGeometry(0.047, 12, 9),
    std({ color: 0xe8b977, roughness: 0.95 }));
  heapTop.position.set(0, 0.028, 0.004); heapTop.scale.set(0.92, 0.72, 0.92);
  mound.add(heapTop);
  const grainMat = std({ color: 0xf2cd8a, roughness: 0.95 });
  for (const [gx, gy, gz, gr] of [[-0.03, 0.045, 0.02, 0.014], [0.026, 0.052, -0.014, 0.012],
                                  [0.004, 0.062, 0.026, 0.011]]) {
    const grain = new THREE.Mesh(new THREE.SphereGeometry(gr, 8, 6), grainMat);
    grain.position.set(gx, gy, gz); mound.add(grain);
  }
  return mound;
}

/* Shop-shelf display model: the real hand model, heaped with sand,
   turned a touch so its depth reads from the counter. */
function miniTool(id) {
  const built = buildToolModel(id);
  const g = new THREE.Group();
  built.group.position.y = 0.42;
  g.add(built.group);
  // single-mesh heap on the shelf (draw calls: seven full mounds
  // would cost 35 calls for a background prop)
  const heap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 9),
    std({ color: 0xe8b977, roughness: 0.95 }));
  heap.position.set(built.moundPos[0], built.moundPos[1] + 0.42, built.moundPos[2]);
  heap.scale.set(built.moundBase[0] * 0.95, built.moundBase[1] * 0.8,
    built.moundBase[2] * 0.95);
  g.add(heap);
  g.rotation.y = -0.3;
  return g;
}

function miniBag(scale) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10),
    std({ color: 0xd9a066, roughness: 0.95 }));
  body.scale.set(1, 1.1, 0.85); body.position.y = 0.37; g.add(body);
  const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.18, 8),
    std({ color: 0x8a5f36, roughness: 0.9 }));
  tie.position.y = 0.8; g.add(tie);
  g.scale.setScalar(scale || 1);
  return g;
}
/* Price board canvas: the real catalog, so prices can never drift.
   One board, one mesh, one draw call. The row pitch is derived from the
   item count, so every priced item fits however the catalog grows, and
   each name is measured against its own price: the name font shrinks
   (then truncates with an ellipsis) before it can ever touch the price
   or the board edge. Same 4:5 aspect as the board mesh, at 1.5x the old
   resolution so all 13 rows stay legible. */
function priceBoardTexture() {
  const W = 384, H = 480;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#1e293b'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#facc15'; g.lineWidth = 8; g.strokeRect(6, 6, W - 12, H - 12);
  g.fillStyle = '#facc15'; g.textAlign = 'center';
  g.font = '900 44px Trebuchet MS, sans-serif';
  g.fillText('PRICES', W / 2, 60);
  g.strokeStyle = 'rgba(250,204,21,0.45)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(28, 80); g.lineTo(W - 28, 80); g.stroke();
  const items = [...Object.values(TOOLS), ...Object.values(BAGS)].filter(i => i.price > 0);
  const left = 28, right = W - 28, gap = 18;
  const rowsTop = 94, rowsBottom = H - 24;
  const rowH = (rowsBottom - rowsTop) / Math.max(1, items.length);
  const baseFont = Math.min(27, Math.floor(rowH * 0.72));
  items.forEach((it, i) => {
    const rowTop = rowsTop + i * rowH;
    const y = rowTop + rowH * 0.74;
    if (i % 2 === 0) {
      g.fillStyle = 'rgba(241,245,249,0.06)';
      g.fillRect(16, rowTop + 2, W - 32, rowH - 4);
    }
    const price = '$' + it.price;
    g.font = '700 ' + baseFont + 'px Trebuchet MS, sans-serif';
    const nameMaxW = right - left - g.measureText(price).width - gap;
    let nameFont = baseFont;
    g.font = '700 ' + nameFont + 'px Trebuchet MS, sans-serif';
    while (nameFont > 13 && g.measureText(it.name).width > nameMaxW) {
      nameFont -= 1;
      g.font = '700 ' + nameFont + 'px Trebuchet MS, sans-serif';
    }
    let name = it.name;
    while (name.length > 1 && g.measureText(name).width > nameMaxW) {
      name = name.slice(0, -2).trimEnd() + '…';
    }
    g.fillStyle = '#f1f5f9'; g.textAlign = 'left';
    g.fillText(name, left, y);
    g.font = '700 ' + baseFont + 'px Trebuchet MS, sans-serif';
    g.fillStyle = '#4ade80'; g.textAlign = 'right';
    g.fillText(price, right, y);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  // Upload at load, like the dust and the storm wall, not on first view.
  if (renderer && renderer.initTexture) renderer.initTexture(tex);
  return tex;
}

/* Shop redesign (Issue #19): open stall — counter, shelves displaying the
   actual tools and bags, striped canopy that stops below the lit sign,
   and a price board with the real catalog prices. */
function makeTerminal() {
  const g = new THREE.Group();
  const blue = std({ color: 0x147cac, roughness: 0.55, metalness: 0.15 }); // palette kiosk blue (4.3)
  const white = std({ color: 0xf1f5f9, roughness: 0.6 });
  const wood = std({ color: 0x8a5f36, roughness: 0.85 });
  const darkWood = std({ color: 0x6b4423, roughness: 0.9 });
  // back wall + side cheeks (open front)
  const back = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 0.18), blue);
  back.position.set(0, 1.3, -1.05); back.castShadow = true; g.add(back);
  [-1.72, 1.72].forEach(px => {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 2.2), blue);
    cheek.position.set(px, 1.3, 0); cheek.castShadow = true; g.add(cheek);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.3, 0.16), darkWood);
    post.position.set(px, 1.65, 1.15); post.castShadow = true; g.add(post);
  });
  // counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.95, 0.65), white);
  counter.position.set(0, 0.48, 1.0); counter.castShadow = true; g.add(counter);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.66, 0.09, 0.8), wood);
  counterTop.position.set(0, 1.0, 1.0); g.add(counterTop);
  // shelves with the actual catalog on display
  [1.55, 2.15].forEach(sy => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.08, 0.55), wood);
    shelf.position.set(0, sy, -0.72); g.add(shelf);
  });
  // B8: core tools on the shelves as their real models
  // (same builder as the hand tool), heaped with sand, sized to the
  // 0.6 m shelf gap; bags share the top shelf.
  [['spoon', -1.3, 1.59], ['trowel', -0.65, 1.59], ['shovel', 0, 1.59],
   ['wideScoop', 0.65, 1.59]
  ].forEach(([tid, tx, ty]) => {
    const m = miniTool(tid);
    m.scale.setScalar(0.68); m.position.set(tx, ty, -0.72); g.add(m);
  });
  const bagS = miniBag(0.55); bagS.position.set(-0.65, 2.19, -0.72); g.add(bagS);
  const bagL = miniBag(0.62); bagL.position.set(0.1, 2.19, -0.72); g.add(bagL);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.55), wood);
  crate.position.set(1.25, 1.87, -0.72); crate.castShadow = true; g.add(crate);
  // canopy: striped, front edge below the sign so it never hides it
  const awningTex = stripeTexture('#ffffff', '#147cac');
  awningTex.wrapS = THREE.RepeatWrapping; awningTex.repeat.set(2, 1); // ~0.5 m stripes (4.3)
  const awningMat = std({ map: awningTex, roughness: 0.8, side: THREE.DoubleSide });
  const canopy = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 1.7), awningMat);
  canopy.position.set(0, 3.05, 0.55); canopy.rotation.x = -0.42; canopy.castShadow = true; g.add(canopy);
  // awning valance/frieze hanging from the canopy front edge
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.3), awningMat);
  valance.position.set(0, 2.13, 0.91); valance.castShadow = true; g.add(valance);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.14, 2.5), darkWood);
  roof.position.set(0, 3.32, -0.1); roof.castShadow = true; g.add(roof);
  // lit sign above the canopy + price board on the counter front
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.95),
    new THREE.MeshBasicMaterial({ map: plateTexture('DESERT SUPPLY', '#ffffff', '#147cac') }));
  sign.position.set(0, 3.95, 0.35); g.add(sign);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.1), darkWood);
  signBack.position.set(0, 3.95, 0.28); g.add(signBack);
  [-1.4, 1.4].forEach(px => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.75, 0.09), darkWood);
    strut.position.set(px, 3.55, 0.3); g.add(strut);
  });
  // powered counter screen (4.3): dark glass, green status line, on a stand
  const screenStand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.1),
    std({ color: 0x1f2937, roughness: 0.6 }));
  screenStand.position.set(-1.25, 1.16, 0.92); g.add(screenStand);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.05),
    std({ color: 0x0f172a, roughness: 0.35 }));
  screen.position.set(-1.25, 1.48, 0.92); screen.rotation.x = -0.12; g.add(screen);
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.36),
    new THREE.MeshBasicMaterial({ map: screenTexture() }));
  screenFace.position.set(-1.25, 1.48, 0.92); screenFace.rotation.x = -0.12;
  screenFace.translateZ(0.03); g.add(screenFace);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.19),
    new THREE.MeshBasicMaterial({ map: priceBoardTexture() }));
  board.position.set(1.15, 1.62, 1.34); board.rotation.x = -0.08; g.add(board);
  // every kiosk mesh receives shadows so the canopy shadow lands on the
  // counter, wooden top/shelves, back wall and side cheeks (4.3)
  g.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  g.position.set(terminalPos.x, 0.03, terminalPos.z);
  scene.add(g);
  addBoxCollider(terminalPos.x, terminalPos.z + 0.1, 1.85, 1.45); // stall + counter footprint
}

/* Central hub dressing (Issue #19): plaza pad, ground paths with arrows
   from spawn to the hub and on to the sand, a SAND HUB gantry over the
   centre path, and warm lamps. Pure dressing — no gameplay state. */
function arrowTexture(label) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(250,204,21,0.92)';
  g.beginPath();
  g.moveTo(128, 18); g.lineTo(196, 118); g.lineTo(152, 118);
  g.lineTo(152, 196); g.lineTo(104, 196); g.lineTo(104, 118); g.lineTo(60, 118);
  g.closePath(); g.fill();
  g.fillStyle = '#111827'; g.textAlign = 'center';
  g.font = '900 40px Trebuchet MS, sans-serif';
  g.fillText(label, 128, 240);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
function groundArrow(x, z, rotY, label) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7),
    new THREE.MeshBasicMaterial({ map: arrowTexture(label), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = rotY;
  m.position.set(x, 0.09, z);
  scene.add(m);
}
function makeHub() {
  const g = new THREE.Group();
  hubFx.group = g;
  // plaza pad under both buildings + centre path. B6 review: the pad
  // and lot take little sky environment (envMapIntensity below the
  // rig's 0.5) so their cast shadow stays warm grey instead of olive,
  // while the material colour itself stays near-neutral so sunlit
  // asphalt does not go brown-orange and merge with the sand.
  const pad = new THREE.Mesh(new THREE.CircleGeometry(6.4, 36),
    std({ color: 0x7f6f5c, roughness: 0.95, emissive: 0x16100a }));
  pad.material.envMapIntensity = 0.22;
  pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.07, 10);
  pad.receiveShadow = true; g.add(pad);
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.05, 6.4, 36),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.08, 10); g.add(ring);
  const pathMat = std({ color: 0x8a7a5c, roughness: 0.95 });
  const pathS = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.6), pathMat);
  pathS.rotation.x = -Math.PI / 2; pathS.position.set(0, 0.075, 14.6);
  pathS.receiveShadow = true; g.add(pathS);
  const pathN = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 7.6), pathMat);
  pathN.rotation.x = -Math.PI / 2; pathN.position.set(0, 0.075, 5.4);
  pathN.receiveShadow = true; g.add(pathN);
  scene.add(g);
  // ground arrows: spawn -> hub, hub -> sand, and side cues to each front
  groundArrow(0, 13.2, 0, 'HUB');
  groundArrow(0, 6.4, 0, 'DIG');
  groundArrow(1.9, 12.6, -Math.PI / 3.2, 'SELL');
  groundArrow(-1.9, 12.6, Math.PI / 3.2, 'SHOP');
  // gantry sign over the centre path (south entrance)
  const darkWood = std({ color: 0x6b4423, roughness: 0.9 });
  [-1.7, 1.7].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.4, 0.2), darkWood);
    post.position.set(px, 2.2, 12.9); post.castShadow = true; scene.add(post);
    colliders.push({ x: px, z: 12.9, r: 0.32 });
  });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.24, 0.24), darkWood);
  beam.position.set(0, 4.35, 12.9); beam.castShadow = true; scene.add(beam);
  const hubSignMat = new THREE.MeshBasicMaterial({ map: signTexture('SAND HUB', '#111827', '#facc15') });
  const hsF = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.0), hubSignMat);
  hsF.position.set(0, 3.75, 13.03); scene.add(hsF);
  const hsB = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.0), hubSignMat);
  hsB.position.set(0, 3.75, 12.77); hsB.rotation.y = Math.PI; scene.add(hsB);
  // warm lamps flanking the plaza (emissive heads only — no dynamic lights, ART-DIRECTION 4.5/§7)
  [[-6.1, 13.4], [6.1, 13.4]].forEach(([lx, lz]) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.6, 8),
      std({ color: 0x374151, roughness: 0.6, metalness: 0.5 }));
    pole.position.set(lx, 1.8, lz); pole.castShadow = true; scene.add(pole);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10),
      std({ color: 0xfff2cc, emissive: 0xffc766, emissiveIntensity: 1.6, roughness: 0.4 }));
    head.position.set(lx, 3.75, lz); scene.add(head);
    colliders.push({ x: lx, z: lz, r: 0.3 });
  });
  makeHubDetails(); // Phase 2 hub dressing on hubFx.group (below)
}

/* Hub detail dressing (Phase 2, هيرو): crates/barrels flanking both
   buildings, A-frame SELL/SHOP
   signs, potted cacti by the gantry, string lights from the gantry to
   both roofs, a hopper vent pipe, spare bags and sand spills. Everything
   hangs off hubFx.group (identity transform, world coords); solid props
   register circle colliders like the gantry posts/lamps, overhead and
   walk-over dressing does not. Pure dressing — no gameplay state. */
function makeHubDetails() {
  const g = hubFx.group; if (!g) return;
  const wood = std({ color: 0x8a5f36, roughness: 0.85 });
  const darkWood = std({ color: 0x6b4423, roughness: 0.9 });
  const dark = std({ color: 0x1f2937, roughness: 0.7, metalness: 0.3 });
  const grey = std({ color: 0x6b7280, roughness: 0.55, metalness: 0.55 });
  // thin cylinder between two points (awning struts, string-light wire)
  const strut = (a, b, r, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 6), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(m);
  };
  // stacked shipping crates with slat trim, one per building flank
  const crateStack = (x, z, rotY) => {
    const stack = new THREE.Group();
    const crate = (s, y, ry) => {
      const c = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), wood);
      box.castShadow = true; c.add(box);
      [-0.32, 0, 0.32].forEach(f => {
        [1, -1].forEach(side => {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(s + 0.04, s * 0.13, 0.04), darkWood);
          slat.position.set(0, f * s, side * (s / 2 + 0.01)); c.add(slat);
        });
      });
      const lid = new THREE.Mesh(new THREE.BoxGeometry(s + 0.06, 0.07, s + 0.06), darkWood);
      lid.position.y = s / 2 + 0.02; c.add(lid);
      c.position.y = y; c.rotation.y = ry;
      stack.add(c);
    };
    crate(0.95, 0.48, 0);
    crate(0.78, 1.38, 0.38);
    stack.position.set(x, 0.03, z); stack.rotation.y = rotY;
    g.add(stack);
    colliders.push({ x, z, r: 0.62 });
  };
  crateStack(5.85, 10.7, -0.15);  // hopper east flank
  crateStack(-5.85, 10.7, 0.2);   // kiosk west flank
  // oil drums with rim bands at the back corners
  const barrel = (x, z, color) => {
    const b = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14),
      std({ color, roughness: 0.5, metalness: 0.45 }));
    body.position.y = 0.48; body.castShadow = true; b.add(body);
    [0.22, 0.74].forEach(y => {
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.07, 14), dark);
      rim.position.y = y; b.add(rim);
    });
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 14), grey);
    lid.position.y = 0.97; b.add(lid);
    b.position.set(x, 0.03, z);
    g.add(b);
    colliders.push({ x, z, r: 0.42 });
  };
  barrel(5.85, 8.55, 0x6b7280); barrel(6.25, 9.45, 0xeab308);   // hopper NE corner
  barrel(-5.85, 8.55, 0x1e6fd9); barrel(-6.25, 9.45, 0xf1f5f9); // kiosk NW corner
  // hopper vent pipe up the back-east corner, clamp bands + rain cap
  const pipeX = hopperPos.x + 1.4, pipeZ = hopperPos.z - 1.2;
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.5, 10), grey);
  pipe.position.set(pipeX, 2.15, pipeZ); pipe.castShadow = true; g.add(pipe);
  [1.1, 2.7].forEach(y => {
    const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.09, 10), dark);
    clamp.position.set(pipeX, y, pipeZ); g.add(clamp);
  });
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 10), dark);
  cap.position.set(pipeX, 4.02, pipeZ); g.add(cap);
  // A-frame signs pointing spawn traffic at each front
  const aFrame = (x, z, rotY, text, bg, fg) => {
    const side = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.05), darkWood);
    board.position.set(0, 0.52, 0.16); board.rotation.x = -0.28;
    board.castShadow = true; side.add(board);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0),
      new THREE.MeshBasicMaterial({ map: signTexture(text, bg, fg) }));
    face.position.set(0, 0.52, 0.16); face.rotation.x = -0.28;
    face.translateZ(0.035); side.add(face);
    const f = new THREE.Group();
    f.add(side);
    const back = side.clone(); back.rotation.y = Math.PI; f.add(back);
    f.position.set(x, 0.03, z); f.rotation.y = rotY;
    g.add(f);
    colliders.push({ x, z, r: 0.34 });
  };
  aFrame(2.55, 12.55, -0.35, 'SELL', '#111827', '#facc15');
  aFrame(-2.55, 12.55, 0.35, 'SHOP', '#ffffff', '#1e6fd9');
  // potted cacti flanking the gantry entrance
  const cactus = (x, z) => {
    const c = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.48, 12),
      std({ color: 0xa85b2a, roughness: 0.9 }));
    pot.position.y = 0.24; pot.castShadow = true; c.add(pot);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.09, 12),
      std({ color: 0x8f4a20, roughness: 0.9 }));
    rim.position.y = 0.48; c.add(rim);
    const green = std({ color: 0x2f7d3a, roughness: 0.85 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.95, 10), green);
    trunk.position.y = 0.98; trunk.castShadow = true; c.add(trunk);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), green);
    top.position.y = 1.45; c.add(top);
    [[1, 1.05], [-1, 0.85]].forEach(([s, y]) => {
      const out = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 8), green);
      out.rotation.z = Math.PI / 2; out.position.set(s * 0.28, y, 0); c.add(out);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.42, 8), green);
      up.position.set(s * 0.44, y + 0.2, 0); up.castShadow = true; c.add(up);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), green);
      tip.position.set(s * 0.44, y + 0.41, 0); c.add(tip);
    });
    c.position.set(x, 0.03, z);
    g.add(c);
    colliders.push({ x, z, r: 0.36 });
  };
  cactus(2.5, 13.6); cactus(-2.5, 13.6);
  // spare bags by the kiosk counter; a shovel leaning on the hopper crates
  const bagA = miniBag(1.25); bagA.position.set(-5.0, 0.03, 11.85); g.add(bagA);
  const bagB = miniBag(1.0); bagB.position.set(-4.35, 0.03, 11.95); bagB.rotation.y = 0.6; g.add(bagB);
  colliders.push({ x: -4.7, z: 11.85, r: 0.45 });
  const lean = miniTool('shovel'); lean.scale.setScalar(1.35);
  lean.position.set(5.45, 0.03, 11.3); lean.rotation.z = -0.32; lean.rotation.y = -0.4;
  g.add(lean);
  // sand spills by the hopper chute (walk-over dressing, no collider)
  const spillMat = std({ color: 0xe8c37a, roughness: 0.95 });
  [[2.35, 11.95, 0.6], [4.85, 11.8, 0.45], [3.1, 12.35, 0.35]].forEach(([x, z, r]) => {
    const spill = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.38, 14), spillMat);
    spill.position.set(x, 0.07 + r * 0.19, z); spill.receiveShadow = true; g.add(spill);
  });
  // string lights: gantry beam -> each roof, sagging wire + warm bulbs
  const bulbMat = std({ color: 0xfff2cc, emissive: 0xffc766, emissiveIntensity: 1.8, roughness: 0.4 });
  const bulbGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const stringLights = (a, b) => {
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= 0.55;
    let prev = null;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const p = new THREE.Vector3()
        .addScaledVector(a, (1 - t) * (1 - t))
        .addScaledVector(mid, 2 * (1 - t) * t)
        .addScaledVector(b, t * t);
      if (prev) strut(prev, p, 0.015, dark);
      if (i > 0 && i < 10) {
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(p.x, p.y - 0.1, p.z); g.add(bulb);
        strut(p, new THREE.Vector3(p.x, p.y - 0.04, p.z), 0.012, dark);
      }
      prev = p;
    }
  };
  stringLights(new THREE.Vector3(1.7, 4.3, 12.9), new THREE.Vector3(4.85, 3.68, 11.25));  // gantry -> hopper rim
  stringLights(new THREE.Vector3(-1.7, 4.3, 12.9), new THREE.Vector3(-5.3, 3.32, 11.15)); // gantry -> kiosk post
}

/* Per-frame hub readouts: scale text (redrawn on change only), status lamp
   colour, tank fill level (cycles every 500 kg sold, derived from the
   persisted totalRemoved so no save-schema change is needed). */
function updateHub() {
  /* Storm visuals ride this existing per-frame hook (core.js is Dave's);
     they read Dave's stormState absolutely, so a menu pause catches up
     on the next frame instead of drifting. */
  updateStormWall(0, stormState.phase, stormState.t);
  if (!hubState.scaleCtx) return;
  const kg = Math.max(0, state.loadKg);
  const cash = kg * sellPrice();
  const text = kg.toFixed(2) + '|' + cash.toFixed(2);
  if (text !== hubState.scaleText) {
    hubState.scaleText = text;
    drawScale(kg, cash);
  }
  const on = kg > 0.01;
  if (on !== hubState.lampOn && hubState.lampMat) {
    hubState.lampOn = on;
    // 4.4: amber when the bag has sand, dark grey when empty
    hubState.lampMat.emissive.set(on ? 0xf59e0b : 0x374151);
    hubState.lampMat.emissiveIntensity = on ? 1.2 : 0.05;
  }
  if (hubState.tankFill) {
    const frac = ((state.totalRemoved % 500) / 500);
    const h = Math.max(0.02, frac);
    hubState.tankFill.scale.y = h;
    hubState.tankFill.position.y = 0.68 + (h - 1) * 0.67;
  }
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
  // STAGES-3-4 1.4: site-fee plate on the west post, hidden by default.
  // world.js creates the mesh; core.js updateGateSign() sets its map and
  // visibility from stageEntryFee(next) (cross-file hand-off, like gateSign).
  gateFeeSign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55),
    new THREE.MeshBasicMaterial({
      map: plateTexture('SITE FEE', '#111827', '#ffd94d', '$12,000') }));
  gateFeeSign.position.set(-GATE.half + 0.55, 2.15, 0.35);
  gateFeeSign.visible = false;
  g.add(gateFeeSign);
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
let fencePanelGeo = null, fencePostGeo = null, fenceMats = null;
let fencePostMat = null, fencePlinthMat = null, fencePanelCount = 0;
const fencePostKeys = new Set();
// Panels/posts are collected as transforms while the runs are laid out,
// then merged into one mesh per panel colour plus one post mesh (PR #64
// perf fix): 105 panel meshes + 107 post meshes became 5 draw calls.
// All five cast shadows, so the fence shadow costs at most 5 extra
// shadow-pass draw calls. Colliders stay per panel.
const fencePanelTransforms = [[], [], [], []];
const fencePostPositions = [];
// ART-DIRECTION 4.2 colour cycle: rust, teal, silver repeating, with a
// mustard accent every seventh panel. The counter threads through every
// run, so the cycle never restarts at a corner and no two neighbouring
// panels share a colour.
const FENCE_COLOUR_ORDER = [0, 1, 2, 0, 1, 2, 3];
function ensureFenceAssets() {
  if (fencePanelGeo) return;
  fencePanelGeo = new THREE.BoxGeometry(3.0, 2.4, 0.12);
  fencePostGeo = new THREE.BoxGeometry(0.14, 2.55, 0.14);
  fenceMats = [['#c0561f', '#9c4415'], ['#2a7d8c', '#1f5f6b'],
               ['#aeb6bd', '#8d959d'], ['#d9a227', '#b4831c']]
    .map(pair => std({ color: 0xe1eaf5, map: fenceTexture(pair[0], pair[1]), roughness: 0.8 }));
  fencePostMat = std({ color: 0x2a3850, roughness: 0.7 });
  fencePlinthMat = std({ color: 0x6b7280, roughness: 0.95 });
}
function addFencePost(x, z) {
  const key = Math.round(x * 20) + ',' + Math.round(z * 20);
  if (fencePostKeys.has(key)) return; // one post per joint, corners included
  fencePostKeys.add(key);
  fencePostPositions.push([x, z]);
}
function fencePanel(x, z, rotY, len, ci) {
  ensureFenceAssets();
  const colour = FENCE_COLOUR_ORDER[ci % FENCE_COLOUR_ORDER.length];
  fencePanelTransforms[colour].push({ x, z, rotY, len });
  addFencePost(x + (rotY === 0 ? len / 2 : 0), z + (rotY === 0 ? 0 : len / 2));
  // one rectangular collider per panel, exactly the panel footprint
  if (rotY === 0) addBoxCollider(x, z, len / 2, 0.06);
  else addBoxCollider(x, z, 0.06, len / 2);
  fencePanelCount++;
}
/* Merge already-transformed indexed geometries (position/normal/uv,
   plus aPalm when the parts carry it) into one BufferGeometry. No
   BufferGeometryUtils in the vendored THREE r149 build, so this
   stays small. */
function mergeGeometries(geos) {
  let vTotal = 0, iTotal = 0;
  for (const g of geos) { vTotal += g.attributes.position.count; iTotal += g.index.count; }
  const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3);
  const uv = new Float32Array(vTotal * 2), idx = new Uint32Array(iTotal);
  const palm = geos[0].attributes.aPalm ? new Float32Array(vTotal * 4) : null;
  let vOff = 0, iOff = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vOff * 3);
    nor.set(g.attributes.normal.array, vOff * 3);
    uv.set(g.attributes.uv.array, vOff * 2);
    if (palm) palm.set(g.attributes.aPalm.array, vOff * 4);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[iOff + i] = gi[i] + vOff;
    vOff += g.attributes.position.count; iOff += gi.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (palm) out.setAttribute('aPalm', new THREE.BufferAttribute(palm, 4));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
/* Build the merged fence meshes from the collected transforms: one
   mesh per panel colour, one for all posts. Same geometry, materials
   and placement as the per-panel meshes they replace. castShadow on:
   five merged meshes add at most five shadow-pass draw calls (the
   pre-merge fence redrew every panel), panels still receive. */
function buildMergedFence() {
  ensureFenceAssets();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  fencePanelTransforms.forEach((list, colour) => {
    if (!list.length) return;
    const geos = list.map(t => {
      q.setFromEuler(e.set(0, t.rotY, 0));
      m4.compose(v.set(t.x, 1.2, t.z), q, sc.set(t.len / 3.0, 1, 1));
      return fencePanelGeo.clone().applyMatrix4(m4);
    });
    const mesh = new THREE.Mesh(mergeGeometries(geos), fenceMats[colour]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
  if (fencePostPositions.length) {
    const geos = fencePostPositions.map(([x, z]) =>
      fencePostGeo.clone().applyMatrix4(m4.makeTranslation(x, 1.27, z)));
    const posts = new THREE.Mesh(mergeGeometries(geos), fencePostMat);
    posts.castShadow = true;
    scene.add(posts);
  }
}
/* Axis-aligned run of panels from (x0, z0) to (x1, z1), split into equal
   panels of at most 3 m so there are no gaps. A dark cap rail and a
   concrete plinth run the full length so panels never float above
   uneven sand. Returns the next colour index. */
function fenceRun(x0, z0, x1, z1, ci) {
  ensureFenceAssets();
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const n = Math.max(1, Math.ceil(len / 3.0));
  const panelLen = len / n;
  const rotY = Math.abs(dx) >= Math.abs(dz) ? 0 : Math.PI / 2;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.16), fencePostMat);
  cap.position.set((x0 + x1) / 2, 2.44, (z0 + z1) / 2);
  cap.rotation.y = rotY;
  cap.castShadow = true;
  scene.add(cap);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.2), fencePlinthMat);
  plinth.position.set((x0 + x1) / 2, 0.11, (z0 + z1) / 2);
  plinth.rotation.y = rotY;
  plinth.receiveShadow = true;
  scene.add(plinth);
  addFencePost(x0, z0);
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
  // one flat advertising board on the south lot fence, facing into the
  // yard; the fence collider behind it already blocks the player
  const board = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.2, 0.08), fencePostMat);
  board.position.set(10.5, 1.55, LOT.z1 + 0.49);
  board.castShadow = true;
  scene.add(board);
  const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15),
    std({ map: hoardingTexture(), roughness: 0.85 }));
  boardFace.position.set(10.5, 1.55, LOT.z1 + 0.44);
  boardFace.rotation.y = Math.PI;
  scene.add(boardFace);
  buildMergedFence();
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


/* ---------------- Phase 3 world content: sand types, zones, treasures ----
   Owned by هيرو in wave 1 (js/world.js only). This is data + readable
   in-world markers, deliberately not a second economy: stage sellPrice in
   core.js/shop.js stays authoritative today, while priceMult/hardness here
   give Dave's wave-2 economy balancing and Kreet's shop catalog one shared
   table to read (zoneAt / sandTypeAt) instead of inventing their own.
   Zones tile the diggable field (x -33..33, z -30..2) in a 3x2 grid per
   stage, so every scoop position resolves to exactly one zone/sand type.
   Extra treasures are appended to stage.treasures idempotently, so the
   existing checkTreasures()/save flow in core.js collects and persists
   them with no core change; revealDepth is lower (deeper dig) and value
   higher than the Phase 1 treasures in the same stage. */
const SAND_TYPES = {
  golden:    { id: 'golden',    label: 'Golden sand',    tint: '#e8b977', flag: 0xf2c14e, priceMult: 1.00, hardness: 1.00, rarity: 'common' },
  quartz:    { id: 'quartz',    label: 'Pale quartz',    tint: '#ead9b0', flag: 0xf5ead0, priceMult: 1.15, hardness: 1.10, rarity: 'uncommon' },
  rose:      { id: 'rose',      label: 'Rose sand',      tint: '#e0a184', flag: 0xe07a5f, priceMult: 1.30, hardness: 1.05, rarity: 'uncommon' },
  copper:    { id: 'copper',    label: 'Copper sand',    tint: '#c47b4a', flag: 0xb87333, priceMult: 1.45, hardness: 1.20, rarity: 'rare' },
  wadi:      { id: 'wadi',      label: 'Dark wadi sand', tint: '#9c6a38', flag: 0x8a5a2b, priceMult: 1.35, hardness: 1.15, rarity: 'common' },
  magnetite: { id: 'magnetite', label: 'Black magnetite', tint: '#4a4038', flag: 0x2f2a26, priceMult: 1.80, hardness: 1.35, rarity: 'rare' },
  // STAGES-3-4 1.1/1.2: salt pan + glass flats (priceMult stays decorative;
  // the economy reads stage.sellPrice, hardness >= 1.2 crunches in core).
  gypsum:    { id: 'gypsum',    label: 'Salt gypsum',    tint: '#f2ece0', flag: 0xf7f3ea, priceMult: 1.55, hardness: 1.25, rarity: 'common' },
  bittern:   { id: 'bittern',   label: 'Bittern crust',  tint: '#cfd8cf', flag: 0xa9bdb2, priceMult: 1.70, hardness: 1.15, rarity: 'uncommon' },
  fused:     { id: 'fused',     label: 'Fused sand',     tint: '#7a5a42', flag: 0x8a5f3a, priceMult: 2.10, hardness: 1.45, rarity: 'rare' },
  kilnash:   { id: 'kilnash',   label: 'Kiln ash',       tint: '#6a6157', flag: 0x5b544b, priceMult: 1.90, hardness: 1.30, rarity: 'uncommon' }
};
/* Bounds are [x0, x1, z0, z1]; north row first (far from spawn, richer). */
const STAGE_ZONES = {
  yard: [
    { id: 'yard-quartz-flats', name: 'QUARTZ FLATS', sandType: 'quartz', bounds: [-33, -11, -30, -14], treasureTier: 2 },
    { id: 'yard-golden-deep',  name: 'GOLDEN DEEP',  sandType: 'golden', bounds: [-11,  11, -30, -14], treasureTier: 2 },
    { id: 'yard-rose-dunes',   name: 'ROSE DUNES',   sandType: 'rose',   bounds: [ 11,  33, -30, -14], treasureTier: 2 },
    { id: 'yard-west-yard',    name: 'WEST YARD',    sandType: 'golden', bounds: [-33, -11, -14,   2], treasureTier: 1 },
    { id: 'yard-home-sand',    name: 'HOME SAND',    sandType: 'golden', bounds: [-11,  11, -14,   2], treasureTier: 1 },
    { id: 'yard-east-yard',    name: 'EAST YARD',    sandType: 'quartz', bounds: [ 11,  33, -14,   2], treasureTier: 1 }
  ],
  wadi: [
    { id: 'wadi-west-wall',    name: 'WEST WALL',    sandType: 'wadi',      bounds: [-33, -11, -30, -14], treasureTier: 3 },
    { id: 'wadi-black-heart',  name: 'BLACK HEART',  sandType: 'magnetite', bounds: [-11,  11, -30, -14], treasureTier: 3 },
    { id: 'wadi-east-wall',    name: 'EAST WALL',    sandType: 'copper',    bounds: [ 11,  33, -30, -14], treasureTier: 3 },
    { id: 'wadi-rose-mouth',   name: 'ROSE MOUTH',   sandType: 'rose',      bounds: [-33, -11, -14,   2], treasureTier: 2 },
    { id: 'wadi-channel',      name: 'THE CHANNEL',  sandType: 'wadi',      bounds: [-11,  11, -14,   2], treasureTier: 2 },
    { id: 'wadi-copper-mouth', name: 'COPPER MOUTH', sandType: 'copper',    bounds: [ 11,  33, -14,   2], treasureTier: 2 }
  ],
  // STAGES-3-4 1.5: same 3x2 tiling, so zoneAt/sandTypeAt/markers work as-is.
  saltpan: [
    { id: 'salt-drybed',     name: 'DRY BED',        sandType: 'gypsum',  bounds: [-33, -11, -30, -14], treasureTier: 4 },
    { id: 'salt-crustridge', name: 'CRUST RIDGE',    sandType: 'gypsum',  bounds: [-11,  11, -30, -14], treasureTier: 4 },
    { id: 'salt-stacks',     name: 'SALT STACKS',    sandType: 'gypsum',  bounds: [ 11,  33, -30, -14], treasureTier: 4 },
    { id: 'salt-bittern',    name: 'BITTERN HOLLOW', sandType: 'bittern', bounds: [-33, -11, -14,   2], treasureTier: 3 },
    { id: 'salt-works',      name: 'THE WORKS',      sandType: 'gypsum',  bounds: [-11,  11, -14,   2], treasureTier: 3 },
    { id: 'salt-brine',      name: 'BRINE EDGE',     sandType: 'bittern', bounds: [ 11,  33, -14,   2], treasureTier: 3 }
  ],
  glassflat: [
    { id: 'glass-shardline',  name: 'SHARD LINE',  sandType: 'fused',   bounds: [-33, -11, -30, -14], treasureTier: 5 },
    { id: 'glass-fusedheart', name: 'FUSED HEART', sandType: 'fused',   bounds: [-11,  11, -30, -14], treasureTier: 5 },
    { id: 'glass-kilnside',   name: 'KILN SIDE',   sandType: 'kilnash', bounds: [ 11,  33, -30, -14], treasureTier: 5 },
    { id: 'glass-ashrow',     name: 'ASH ROW',     sandType: 'kilnash', bounds: [-33, -11, -14,   2], treasureTier: 4 },
    { id: 'glass-sheetfield', name: 'SHEET FIELD', sandType: 'fused',   bounds: [-11,  11, -14,   2], treasureTier: 4 },
    { id: 'glass-mirrorpan',  name: 'MIRROR PAN',  sandType: 'fused',   bounds: [ 11,  33, -14,   2], treasureTier: 4 }
  ]
};
/* Renamed from PHASE3_TREASURES (STAGES-3-4 1.5): now keyed by every stage.
   Salt/glass finds sit on mound centres (spec 4.3 layouts), two per zone,
   so none collects itself from thin cover between mounds. */
const STAGE_TREASURES = {
  yard: [
    { id: 'yard-turquoise-scarab', x: -18, z: -2,  revealDepth: 0.22, value: 35, xp: 25, label: 'Turquoise scarab' },
    { id: 'yard-copper-key',       x:  18, z: -2,  revealDepth: 0.22, value: 40, xp: 28, label: 'Copper key' },
    { id: 'yard-amber-ring',       x: -12, z: -10, revealDepth: 0.20, value: 50, xp: 32, label: 'Amber ring' },
    { id: 'yard-glass-bead-jar',   x:   4, z: -14, revealDepth: 0.20, value: 45, xp: 30, label: 'Glass bead jar' },
    { id: 'yard-old-compass',      x: -22, z: -12, revealDepth: 0.18, value: 55, xp: 35, label: 'Old compass' },
    { id: 'yard-pearl-shell',      x:  22, z: -12, revealDepth: 0.18, value: 55, xp: 35, label: 'Pearl shell' }
  ],
  wadi: [
    { id: 'wadi-ruby-amulet',    x: -24, z: -18, revealDepth: 0.18, value: 140, xp: 90,  label: 'Ruby amulet' },
    { id: 'wadi-sapphire-ring',  x:  24, z: -18, revealDepth: 0.18, value: 140, xp: 90,  label: 'Sapphire ring' },
    { id: 'wadi-obsidian-knife', x: -10, z: -24, revealDepth: 0.16, value: 160, xp: 105, label: 'Obsidian knife' },
    { id: 'wadi-emerald-brooch', x:  10, z: -24, revealDepth: 0.16, value: 170, xp: 110, label: 'Emerald brooch' }
  ],
  // SALT PAN: 12 finds, $150-$320, total $2,400 (spec 1.5).
  saltpan: [
    { id: 'salt-brine-pearl',    x: -26, z: -16, revealDepth: 0.20, value: 210, xp: 130, label: 'Brine pearl' },
    { id: 'salt-drybed-coin',    x: -16, z: -20, revealDepth: 0.16, value: 260, xp: 160, label: 'Dry-bed coin hoard' },
    { id: 'salt-crust-amber',    x:  -4, z: -16, revealDepth: 0.20, value: 200, xp: 125, label: 'Crust amber' },
    { id: 'salt-ridge-seal',     x:   4, z: -24, revealDepth: 0.16, value: 320, xp: 200, label: 'Ridge seal' },
    { id: 'salt-stack-token',    x:  16, z: -18, revealDepth: 0.20, value: 190, xp: 120, label: 'Salt-stack token' },
    { id: 'salt-weigh-weight',   x:  24, z: -24, revealDepth: 0.16, value: 280, xp: 175, label: 'Brass weigh weight' },
    { id: 'salt-bittern-shell',  x: -22, z:  -4, revealDepth: 0.20, value: 150, xp: 95,  label: 'Bittern shell' },
    { id: 'salt-hollow-ring',    x: -12, z:  -6, revealDepth: 0.20, value: 170, xp: 105, label: 'Hollow ring' },
    { id: 'salt-works-wrench',   x:   0, z:  -4, revealDepth: 0.20, value: 160, xp: 100, label: 'Works wrench' },
    { id: 'salt-pan-locket',     x:  -6, z:   1, revealDepth: 0.20, value: 150, xp: 95,  label: 'Pan locket' },
    { id: 'salt-brine-brooch',   x:  12, z:  -6, revealDepth: 0.20, value: 150, xp: 95,  label: 'Brine brooch' },
    { id: 'salt-edge-coin',      x:  22, z:  -4, revealDepth: 0.20, value: 160, xp: 100, label: 'Brine-edge coin' }
  ],
  // GLASS FLATS: 12 finds, $220-$450, total $3,600 (spec 1.5).
  glassflat: [
    { id: 'glass-shard-pendant', x: -24, z: -18, revealDepth: 0.18, value: 320, xp: 200, label: 'Shard pendant' },
    { id: 'glass-line-coin',     x: -14, z: -22, revealDepth: 0.14, value: 380, xp: 240, label: 'Shard-line coin hoard' },
    { id: 'glass-heart-gem',     x:  -6, z: -18, revealDepth: 0.18, value: 340, xp: 215, label: 'Fused-heart gem' },
    { id: 'glass-heart-seal',    x:   2, z: -26, revealDepth: 0.14, value: 450, xp: 285, label: 'Fused-heart seal' },
    { id: 'glass-kiln-token',    x:  14, z: -18, revealDepth: 0.18, value: 300, xp: 190, label: 'Kiln token' },
    { id: 'glass-kiln-bell',     x:  24, z: -22, revealDepth: 0.14, value: 400, xp: 255, label: 'Kiln bell' },
    { id: 'glass-ash-ring',      x: -22, z:  -4, revealDepth: 0.18, value: 220, xp: 140, label: 'Ash ring' },
    { id: 'glass-ash-locket',    x: -12, z:  -8, revealDepth: 0.18, value: 250, xp: 160, label: 'Ash locket' },
    { id: 'glass-sheet-bead',    x:  -2, z:  -6, revealDepth: 0.18, value: 240, xp: 150, label: 'Sheet bead jar' },
    { id: 'glass-sheet-coin',    x:   8, z:  -6, revealDepth: 0.18, value: 240, xp: 150, label: 'Sheet-field coin' },
    { id: 'glass-mirror-shard',  x:  14, z:  -8, revealDepth: 0.18, value: 220, xp: 140, label: 'Mirror shard' },
    { id: 'glass-pan-amber',     x:  24, z:  -4, revealDepth: 0.18, value: 240, xp: 150, label: 'Mirror-pan amber' }
  ]
};
function zonesForStage(stage) {
  const id = typeof stage === 'string' ? stage : (stage && stage.id);
  return STAGE_ZONES[id] || STAGE_ZONES.yard;
}
function zoneAt(x, z, stage) {
  const zones = zonesForStage(stage || currentStage);
  for (const zone of zones) {
    const b = zone.bounds;
    if (x >= b[0] && x < b[1] && z >= b[2] && z < b[3]) return zone;
  }
  return null; // hub lot / outside the diggable field
}
function sandTypeAt(x, z, stage) {
  const zone = zoneAt(x, z, stage);
  return zone ? SAND_TYPES[zone.sandType] : null;
}
function ensurePhase3Treasures(stage) {
  if (!stage || !Array.isArray(stage.treasures)) return 0;
  const extra = STAGE_TREASURES[stage.id] || [];
  let added = 0;
  for (const t of extra) {
    if (stage.treasures.some(e => e.id === t.id)) continue;
    const zone = zoneAt(t.x, t.z, stage);
    stage.treasures.push(Object.assign({}, t, {
      zoneId: zone ? zone.id : null,
      sandType: zone ? zone.sandType : null
    }));
    added++;
  }
  return added;
}
/* Zone markers: a coloured flag at each south corner of the zone plus a
   small readable sign at its south-east corner, facing spawn (+z). No
   colliders — markers must never block digging or walking (Issue #16
   colliders are for buildings/fences). Rebuilt with decorGroup per stage. */
function makeZoneFlag(x, z, color) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.5, 6),
    std({ color: 0x6b4423, roughness: 0.9 }));
  pole.position.y = 0.75; pole.castShadow = true; g.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.34),
    std({ color, roughness: 0.85, side: THREE.DoubleSide }));
  flag.position.set(0.33, 1.28, 0); g.add(flag);
  g.position.set(x, 0, z);
  decorGroup.add(g);
}
function buildZoneMarkers(stage) {
  for (const zone of zonesForStage(stage)) {
    const b = zone.bounds;
    const sand = SAND_TYPES[zone.sandType];
    makeZoneFlag(b[0] + 0.7, b[3] - 0.7, sand.flag);
    makeZoneFlag(b[1] - 0.7, b[3] - 0.7, sand.flag);
    const sign = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.05, 0.09),
      std({ color: 0x6b4423, roughness: 0.9 }));
    post.position.y = 0.52; post.castShadow = true; sign.add(post);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75),
      new THREE.MeshBasicMaterial({ map: signTexture(zone.name, '#111827', sand.tint) }));
    face.position.y = 1.18; sign.add(face);
    sign.position.set(b[1] - 2.3, 0, b[3] - 1.1);
    decorGroup.add(sign);
  }
}


/* ---------------- STAGES-3-4 props (js/world.js, Hero) ----------------
   Salt pan + glass flats prop sets (spec 1.1/1.2/1.4), built inside
   buildDecorations() so decorGroup teardown removes them per stage.
   Repeated pieces are merged into one mesh per material (same pattern as
   fence/palms). Collider rule: taller than 0.5 m gets one, ground sheets
   get none; decor box colliders are cleaned up with the circle ones, so
   no invisible wall survives into the yard/wadi. Props sit clear of the
   mound centres / treasure spots (spec 4.3) and of the gate span centre. */
function xformGeo(geo, x, y, z, rx, ry, rz, sx, sy, sz) {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rx || 0, ry || 0, rz || 0));
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), q,
    new THREE.Vector3(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz));
  const g = geo.clone(); g.applyMatrix4(m); return g;
}
function mergedMesh(geos, mat, castShadow) {
  if (!geos.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.castShadow = !!castShadow; mesh.receiveShadow = true;
  decorGroup.add(mesh);
  return mesh;
}
/* Baked canvas sheets, drawn once and cached (texture budget, spec 5.4):
   brine sheen, glass fracture, mirror sheen. All opaque. */
let stageSheetTex = null;
function sheetTextures() {
  if (stageSheetTex) return stageSheetTex;
  function make(draw) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  stageSheetTex = {
    brine: make(g => {
      g.fillStyle = '#9fb8ae'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(247,243,234,.55)'; g.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        const y = (i * 37) % 256;
        g.beginPath(); g.moveTo(0, y);
        g.bezierCurveTo(70, y + 8, 170, y - 8, 256, y + 4); g.stroke();
      }
      g.fillStyle = 'rgba(217,208,189,.8)';
      for (let i = 0; i < 90; i++) g.fillRect((i * 53) % 256, (i * 91) % 256, 3, 2);
    }),
    glass: make(g => {
      g.fillStyle = '#3a2a1e'; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#8a6a3a'; g.lineWidth = 1.5;
      for (let i = 0; i < 40; i++) {
        const x = (i * 61) % 256, y = (i * 83) % 256;
        g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + ((i * 29) % 90) - 45, y + ((i * 41) % 90) - 45); g.stroke();
      }
      g.fillStyle = '#c98a2e';
      for (let i = 0; i < 8; i++) g.fillRect((i * 97) % 240, (i * 57) % 240, 7, 4);
    }),
    mirror: make(g => {
      const grad = g.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, '#9aa7b0'); grad.addColorStop(0.5, '#c3ccd2');
      grad.addColorStop(1, '#8b98a2');
      g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = 'rgba(58,42,30,.45)'; g.lineWidth = 1.5;
      for (let i = 0; i < 14; i++) {
        g.beginPath(); g.moveTo((i * 71) % 256, 0);
        g.lineTo((i * 71 + 60) % 256, 256); g.stroke();
      }
    })
  };
  return stageSheetTex;
}
function buildSaltPanProps() {
  const saltMat = std({ color: 0xf7f3ea, roughness: 0.92 });
  const timberMat = std({ color: 0x8a7355, roughness: 0.9 });
  const rustMat = std({ color: 0xa8461c, roughness: 0.75, metalness: 0.25 });
  const steelMat = std({ color: 0x5b6066, roughness: 0.55, metalness: 0.5 });
  // 1. Salt stacks x5, one merged mesh, circle collider r 2.2s each.
  const stackGeos = [];
  [[-29, -24, 1.1], [29, -26, 1.2], [-29, -9, 0.9], [28, -10, 1.0], [-8, -27.5, 0.85]]
    .forEach(([x, z, sc]) => {
      stackGeos.push(xformGeo(new THREE.CylinderGeometry(1.5 * sc, 2.3 * sc, 1.9 * sc, 9),
        x, 0.95 * sc, z));
      stackGeos.push(xformGeo(new THREE.CylinderGeometry(0.05, 1.5 * sc, 0.7 * sc, 9),
        x, (1.9 + 0.35) * sc, z));
      colliders.push({ x, z, r: 2.2 * sc, decor: true });
    });
  mergedMesh(stackGeos, saltMat, true);
  // 2. Conveyor: rails/rungs/drum in rust, legs in timber, length along z
  // rising toward the stacks (east side, clear of mounds at 16,-18/12,-6).
  const cx = 21, cz = -12, tilt = 22 * Math.PI / 180;
  const rustGeos = [], timberGeos = [];
  [-0.45, 0.45].forEach(off => rustGeos.push(xformGeo(
    new THREE.BoxGeometry(0.18, 0.18, 9), cx + off, 2.2, cz, tilt, 0, 0)));
  for (let i = 0; i < 9; i++) {
    const t = -4 + i; // along the belt, low (south) to high (north)
    rustGeos.push(xformGeo(new THREE.BoxGeometry(0.9, 0.14, 0.14),
      cx, 2.2 - Math.sin(tilt) * t, cz + Math.cos(tilt) * t, tilt, 0, 0));
  }
  rustGeos.push(xformGeo(new THREE.CylinderGeometry(0.45, 0.45, 1.0, 12),
    cx, 2.2 + Math.sin(tilt) * 4.5, cz - Math.cos(tilt) * 4.5, 0, 0, Math.PI / 2));
  [[-0.45, 3.4], [0.45, 3.4], [-0.45, -3.4], [0.45, -3.4]].forEach(([ox, oz]) => {
    const topY = 2.2 - Math.sin(tilt) * oz;
    timberGeos.push(xformGeo(new THREE.BoxGeometry(0.16, topY, 0.16),
      cx + ox, topY / 2, cz + oz));
  });
  mergedMesh(rustGeos, rustMat, true);
  mergedMesh(timberGeos, timberMat, true);
  addBoxCollider(cx, cz, 0.85, 3.6, true); // leg/belt footprint, no invisible wall
  // 4. Brine sheets x3, walk-over (metalness 0 so storm fog colours them).
  const brineGeos = [[-24, -10, 0.3], [25, -1, -0.2], [-18, -25, 0.15]].map(([x, z, ry]) =>
    xformGeo(new THREE.PlaneGeometry(6.5, 4.5), x, 0.06, z, -Math.PI / 2, 0, ry));
  mergedMesh(brineGeos, std({ map: sheetTextures().brine, roughness: 0.35, metalness: 0 }), false);
  // 5. Marker poles x8 at zone seams, flag in the zone colour.
  const poleGeos = [], flagGeos = { gypsum: [], bittern: [] };
  [[-11, -14], [11, -14], [-11, -22], [11, -22],
   [-22, -14], [0, -14], [22, -14], [0, -22]].forEach(([x, z]) => {
    poleGeos.push(xformGeo(new THREE.CylinderGeometry(0.03, 0.04, 1.6, 5), x, 0.8, z));
    const zone = zoneAt(x + 0.1, z + 0.1, 'saltpan');
    const key = zone && zone.sandType === 'bittern' ? 'bittern' : 'gypsum';
    flagGeos[key].push(xformGeo(new THREE.PlaneGeometry(0.5, 0.28), x + 0.27, 1.42, z));
  });
  mergedMesh(poleGeos, timberMat, false);
  mergedMesh(flagGeos.gypsum, std({ color: 0xf7f3ea, roughness: 0.85, side: THREE.DoubleSide }), false);
  mergedMesh(flagGeos.bittern, std({ color: 0xa9bdb2, roughness: 0.85, side: THREE.DoubleSide }), false);
  // 6. Salt sacks x3 near the conveyor foot.
  const sackGeos = [[19.2, -7.6], [20.1, -7.0], [19.6, -8.4]].map(([x, z]) => {
    colliders.push({ x, z, r: 0.6, decor: true });
    return xformGeo(new THREE.SphereGeometry(0.5, 10, 8), x, 0.34, z, 0, 0, 0, 1, 0.7, 1);
  });
  mergedMesh(sackGeos, saltMat, true);
  return { steelMat };
}
function buildWeighHut() {
  // STAGES-3-4 1.4 'weighhut': east side of the gate.
  const x = GATE.x + 3.4, z = GATE.z + 1.2;
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.1, 1.8),
    std({ color: 0xece7dc, roughness: 0.9 }));
  body.position.y = 1.05; body.castShadow = true; g.add(body);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6),
    std({ color: 0x9fb8ae, roughness: 0.3, metalness: 0.1 }));
  win.position.set(0, 1.35, 0.92); g.add(win);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 2.1),
    std({ color: 0x5b6066, roughness: 0.7, metalness: 0.3 }));
  roof.position.y = 2.16; roof.castShadow = true; g.add(roof);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45),
    new THREE.MeshBasicMaterial({ map: plateTexture('WEIGHBRIDGE', '#111827', '#ffd94d') }));
  sign.position.set(0, 1.85, 0.92); g.add(sign);
  g.position.set(x, 0, z);
  decorGroup.add(g);
  addBoxCollider(x, z, 1.2, 1.0, true);
}
function buildGlassFlatProps() {
  const brickMat = std({ color: 0x7a3f2a, roughness: 0.95 });
  const steelMat = std({ color: 0x5b6066, roughness: 0.55, metalness: 0.5 });
  // 1. Glass sheets x7, one merged mesh, opaque (no alpha), walk-over.
  const sheetGeos = [
    [-20, -14, 5.5, 3.2, 0.4], [-9, -24, 4.2, 2.6, -0.3], [8, -20, 6.5, 4.0, 0.2],
    [-18, -1, 4.8, 3.0, 0.9], [3, -12, 3.2, 2.2, -0.6], [20, -13, 5.2, 3.4, 0.5],
    [-28, -20, 3.6, 2.4, 0.1]
  ].map(([x, z, w, d, ry], i) => xformGeo(new THREE.BoxGeometry(w, 0.06, d),
    x, 0.09 + (i % 3) * 0.035, z, (1 + i % 3) * Math.PI / 180, ry, 0));
  mergedMesh(sheetGeos, std({ color: 0x3a2a1e, map: sheetTextures().glass,
    roughness: 0.14, metalness: 0.55 }), false);
  // 2. Shard clusters x14, two merged meshes (amber / near black).
  const amberGeos = [], blackGeos = [];
  [[-29, -12], [-19, -26], [-11, -17], [-1, -21], [10, -26], [19, -24],
   [29, -8], [-27, -2], [-16, -11], [-7, -3], [5, -2], [11, -3],
   [18, -2], [29, -20]].forEach(([x, z], ci) => {
    const n = 3 + (ci % 3);
    for (let i = 0; i < n; i++) {
      const a = ci * 1.7 + i * 2.1, rr = 0.22 + (i % 2) * 0.18;
      const h = 0.9 + ((ci + i) % 4) * 0.22;
      const geo = xformGeo(new THREE.ConeGeometry(0.28 + (i % 3) * 0.11, h, 5),
        x + Math.cos(a) * rr, h / 2 - 0.05, z + Math.sin(a) * rr,
        Math.sin(a) * 0.28, a, Math.cos(a) * 0.28);
      (i % 2 ? blackGeos : amberGeos).push(geo);
    }
    colliders.push({ x, z, r: 0.7, decor: true });
  });
  mergedMesh(amberGeos, std({ color: 0xb8792a, roughness: 0.35, metalness: 0.3 }), true);
  mergedMesh(blackGeos, std({ color: 0x2a211a, roughness: 0.4, metalness: 0.3 }), true);
  // 3. Dead furnace: the 7.5 m landmark, kiln side, clear of treasures.
  const fx = 28, fz = -17;
  const brickGeos = [
    xformGeo(new THREE.CylinderGeometry(2.0, 2.5, 7.5, 9), fx, 3.75, fz - 1.2),
    xformGeo(new THREE.BoxGeometry(4.2, 3.0, 4.4), fx, 1.5, fz + 0.6),
    xformGeo(new THREE.BoxGeometry(0.5, 5.0, 0.9), fx - 2.2, 2.5, fz - 0.6),
    xformGeo(new THREE.BoxGeometry(0.5, 5.0, 0.9), fx + 2.2, 2.5, fz - 0.6),
    xformGeo(new THREE.CylinderGeometry(0.35, 0.45, 4.2, 7), fx + 2.6, 2.0, fz + 1.6, 0, 0, 0.22)
  ];
  mergedMesh(brickGeos, brickMat, true);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.9, 8),
    new THREE.MeshBasicMaterial({ color: 0x0a0705 }));
  mouth.position.set(fx, 1.1, fz + 2.82); decorGroup.add(mouth);
  const rungGeos = [];
  for (let i = 0; i < 8; i++) rungGeos.push(xformGeo(
    new THREE.BoxGeometry(0.55, 0.07, 0.07), fx - 1.4, 0.6 + i * 0.62, fz + 2.86));
  mergedMesh(rungGeos, steelMat, false);
  addBoxCollider(fx, fz, 2.6, 2.5, true);
  // 4. Cable spools x3, one merged mesh.
  const spoolGeos = [];
  [[-25, -7, 0.4], [9, -16, 1.2], [26, -1, 2.2]].forEach(([x, z, ry]) => {
    const dx = Math.sin(ry), dz = Math.cos(ry);
    const axisQ = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz));
    const spoolGeo = (geo, ox, oz) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x + ox, 0.85, z + oz),
        axisQ, new THREE.Vector3(1, 1, 1));
      const g = geo.clone(); g.applyMatrix4(m); return g;
    };
    [-0.72, 0.72].forEach(off => spoolGeos.push(spoolGeo(
      new THREE.CylinderGeometry(0.85, 0.85, 0.08, 14), dx * off, dz * off)));
    spoolGeos.push(spoolGeo(new THREE.CylinderGeometry(0.35, 0.35, 1.5, 10), 0, 0));
    colliders.push({ x, z, r: 1.0, decor: true });
  });
  mergedMesh(spoolGeos, std({ color: 0x8a7355, roughness: 0.9 }), true);
  // 5. Mirror pan, walk-over, env reflection kept subtle for the storm.
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(9, 6),
    std({ color: 0x9aa7b0, map: sheetTextures().mirror, roughness: 0.22,
      metalness: 0.75, envMapIntensity: 0.35 }));
  mirror.rotation.x = -Math.PI / 2; mirror.rotation.z = 0.12;
  mirror.position.set(22, 0.07, -9);
  decorGroup.add(mirror);
  // 6. Cairns x3 marking the three richest treasures, offset 1.3 m so the
  // dig spot itself stays clear of the cairn collider.
  const cairnGeos = [];
  [[2, -26], [24, -22], [-14, -22]].forEach(([x, z]) => {
    const cx2 = x + 1.3, cz2 = z + 0.6;
    for (let i = 0; i < 3; i++) cairnGeos.push(xformGeo(
      new THREE.ConeGeometry(0.42 - i * 0.11, 0.34, 7),
      cx2, 0.17 + i * 0.3, cz2, 0, i * 0.8, 0));
    colliders.push({ x: cx2, z: cz2, r: 0.5, decor: true });
  });
  mergedMesh(cairnGeos, std({ color: 0x6a6157, roughness: 1 }), true);
}
function buildSignFrame() {
  // STAGES-3-4 1.4 'signframe': west side of the gate.
  const x = GATE.x - 3.4, z = GATE.z + 1.0;
  const g = new THREE.Group();
  const postMat = std({ color: 0x8a7355, roughness: 0.9 });
  [-0.85, 0.85].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.6, 0.14), postMat);
    post.position.set(px, 1.3, 0); post.rotation.z = px < 0 ? 0.18 : -0.18;
    post.castShadow = true; g.add(post);
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.95),
    new THREE.MeshBasicMaterial({
      map: plateTexture('NO DIGGING', '#111827', '#ffd94d', 'BEYOND') }));
  plate.position.y = 1.7; g.add(plate);
  g.position.set(x, 0, z);
  decorGroup.add(g);
  addBoxCollider(x, z, 1.0, 0.3, true);
}

/* Stage decorations from data: palms + lamps in a group that loadStage
   rebuilds per stage (props with gameplay roles arrive in Issue #18). */
function buildDecorations(stage) {
  if (decorGroup) { scene.remove(decorGroup); }
  decorGroup = new THREE.Group();
  scene.add(decorGroup);
  for (let i = colliders.length - 1; i >= 0; i--) if (colliders[i].decor) colliders.splice(i, 1);
  for (let i = boxColliders.length - 1; i >= 0; i--) if (boxColliders[i].decor) boxColliders.splice(i, 1);
  const decor = stage.decorations || {};
  (decor.palms || []).forEach(([x, z, s]) => makePalm(x, z, s));
  (decor.lamps || []).forEach(([x, z]) => makeLamp(x, z));
  // Issue #18: palms inside the lot's north corners, so the hub yard reads
  // as a planted work lot from spawn (rebuilt with the stage decor, so
  // their colliders are cleaned up with the rest).
  makePalm(-13.8, 3.6, 0.95);
  makePalm(13.8, 3.6, 0.95);
  buildMergedPalms(); // 4.6: one mesh per material for all palms
  // Phase 3 (هيرو): zone flags/signs + extra buried treasures for this stage.
  ensurePhase3Treasures(stage);
  buildZoneMarkers(stage);
  // STAGES-3-4: per-area prop sets + gate dressing. The dressing key comes
  // from stage.decorations.gateDressing (core data); the id fallback keeps
  // the props verifiable before the core stage entries land.
  if (stage.id === 'saltpan') buildSaltPanProps();
  if (stage.id === 'glassflat') buildGlassFlatProps();
  const dressing = decor.gateDressing ||
    (stage.id === 'saltpan' ? 'weighhut' : stage.id === 'glassflat' ? 'signframe' : null);
  if (dressing === 'weighhut') buildWeighHut();
  if (dressing === 'signframe') buildSignFrame();
}

/* ---------------- Lot props (Issue #18) ----------------
   Functional hub-yard props with collision: contracts board, water tank,
   sand carts and rock clusters (palms live in buildDecorations). Built
   once in initScene like the hopper/terminal, so their colliders persist
   across stage loads. Positions keep the spawn -> sand centre line and
   the hopper/terminal fronts clear. */
function makeContractsBoard(x, z) {
  const g = new THREE.Group();
  const wood = std({ color: 0x8a5f36, roughness: 0.9 });
  const darkWood = std({ color: 0x6b4423, roughness: 0.9 });
  [-1.15, 1.15].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), darkWood);
    post.position.set(px, 1.25, 0); post.castShadow = true; g.add(post);
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.6, 0.12), wood);
  board.position.y = 1.55; board.castShadow = true; g.add(board);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.1, 0.7), darkWood);
  roof.position.set(0, 2.48, -0.12); roof.rotation.x = 0.28; roof.castShadow = true; g.add(roof);
  // the readable face looks north, toward spawn and the sand
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.55),
    new THREE.MeshBasicMaterial({ map: signTexture('CONTRACTS', '#111827', '#facc15') }));
  sign.position.set(0, 2.02, -0.07); sign.rotation.y = Math.PI; g.add(sign);
  const noteMats = [0xfff7d6, 0xffffff, 0xffe9a8, 0xe0f2fe].map(c =>
    std({ color: c, roughness: 0.95 }));
  for (let i = 0; i < 8; i++) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.34), noteMats[i % noteMats.length]);
    note.position.set(-0.92 + (i % 4) * 0.61, 1.42 - Math.floor(i / 4) * 0.46, -0.07);
    note.rotation.y = Math.PI;
    note.rotation.z = (i % 3 - 1) * 0.05;
    g.add(note);
  }
  g.position.set(x, 0.03, z);
  scene.add(g);
  addBoxCollider(x, z, 1.4, 0.3);
}
function makeWaterTank(x, z) {
  const g = new THREE.Group();
  const steel = std({ color: 0x7fb3c8, roughness: 0.45, metalness: 0.45 });
  const dark = std({ color: 0x374151, roughness: 0.65, metalness: 0.4 });
  [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), dark);
    leg.position.set(lx, 0.45, lz); g.add(leg);
  });
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.9, 20), steel);
  tank.position.y = 1.85; tank.castShadow = true; g.add(tank);
  const lid = new THREE.Mesh(new THREE.ConeGeometry(1.12, 0.5, 20), dark);
  lid.position.y = 3.05; lid.castShadow = true; g.add(lid);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 8), dark);
  pipe.position.set(-0.95, 0.85, 0); g.add(pipe);
  const tap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.1), dark);
  tap.position.set(-1.08, 0.38, 0); g.add(tap);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.55),
    new THREE.MeshBasicMaterial({ map: signTexture('WATER', '#ffffff', '#1e6fd9') }));
  sign.position.set(-1.06, 1.95, 0); sign.rotation.y = -Math.PI / 2; g.add(sign);
  g.position.set(x, 0.03, z);
  scene.add(g);
  colliders.push({ x, z, r: 1.4 });
}
function makeCart(x, z, color) {
  const g = new THREE.Group();
  const bedMat = std({ color, roughness: 0.6, metalness: 0.3 });
  const dark = std({ color: 0x1f2937, roughness: 0.8 });
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.42, 1.05), bedMat);
  bed.position.y = 0.72; bed.castShadow = true; g.add(bed);
  const sandLoad = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 8),
    std({ color: 0xe8c37a, roughness: 0.95 }));
  sandLoad.scale.set(1.15, 0.42, 0.68); sandLoad.position.y = 0.95; g.add(sandLoad);
  [[-0.62, -0.58], [0.62, -0.58], [-0.62, 0.58], [0.62, 0.58]].forEach(([wx, wz]) => {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 14), dark);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(wx, 0.34, wz); wheel.castShadow = true; g.add(wheel);
  });
  [-0.34, 0.34].forEach(hz => {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.07, 0.07), dark);
    handle.position.set(-1.25, 0.62, hz); handle.rotation.z = 0.18; g.add(handle);
  });
  g.position.set(x, 0.03, z);
  scene.add(g);
  addBoxCollider(x - 0.25, z, 1.35, 0.68); // bed + handles footprint
}
function makeRockCluster(x, z, s) {
  const g = new THREE.Group();
  const mats = [0x9a7b5f, 0x87705c, 0xa89070].map(c => std({ color: c, roughness: 1 }));
  [[0, 0, 0.72], [0.62, 0.28, 0.48], [-0.55, 0.34, 0.42], [0.18, -0.52, 0.38]].forEach(([rx, rz, r], i) => {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mats[i % mats.length]);
    rock.position.set(rx, r * 0.52, rz);
    rock.scale.y = 0.72;
    rock.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    rock.castShadow = true; rock.receiveShadow = true;
    g.add(rock);
  });
  g.position.set(x, 0.03, z);
  g.scale.setScalar(s || 1);
  scene.add(g);
  colliders.push({ x, z, r: 1.05 * (s || 1) });
}
/* B7a: one asphalt apron under the whole yard (66 x 60, fence to
   fence), replacing the old 30 x 16 lot plane. It sits at 0.005,
   under the 0.02 sand base, so wherever sand is dug away inside the
   fence the same dashed-bay asphalt shows, connected, with no seam
   at the old lot edge. No collider: the sand base above it is the
   ground the player walks and digs on. Material is the B6-reviewed
   lot material verbatim (near-neutral tint, low sky-environment
   share so shadowed asphalt stays warm grey, faint warm emissive);
   asphaltTexture() now repeats 9 x 8, same tile density as before. */
function makeYardApron() {
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(66, 60),
    std({ map: asphaltTexture(), color: 0xf6f3e9, roughness: 0.95, emissive: 0x16100a }));
  apron.material.envMapIntensity = 0.22;
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, 0.005, 0);
  apron.receiveShadow = true;
  apron.castShadow = false;
  scene.add(apron);
}
function makeLotProps() {
  makeContractsBoard(-5, 16.6);
  makeWaterTank(12.6, 13.2);
  makeCart(-12.3, 10.5, 0xd97706);
  makeCart(5.8, 16.7, 0x2563eb);
  makeRockCluster(-13.6, 6.4, 1);
  makeRockCluster(13.9, 8.4, 0.9);
  makeRockCluster(-9, 17.1, 0.8);
  makeRockCluster(-3.6, 3.1, 0.75);
}

/* ---------------- Contracts board (Option A) ----------------
   Playable contracts on the existing board at (-5, 16.6), implemented in
   this file only (same pattern as skills.v1 in skills.js): the panel DOM
   is built here, progress derives from the persisted state.totalRemoved
   minus the baseline captured at accept time, and only the contract
   state persists, under its own SaveStore key ('contracts.v1'), so the
   main save format is untouched. A save wipe also wipes contracts
   (wipeSaveAndReset is wrapped below; skills.js wraps the result).
   E opens/closes the board: the board is 6.75 m from the terminal, so
   the 3.0 m board radius never overlaps the terminal (3.2 m) or hopper
   (3.4 m) radii, and the key handler additionally refuses to open while
   hubTarget() resolves to either, so E never conflicts with them. */
const CONTRACT_BOARD = { x: -5, z: 16.6, radius: 3.0 };
const CONTRACTS = [
  { id: 'clear-20',  name: 'First Clearing', goalKg: 20,  reward: 30 },
  { id: 'clear-50',  name: 'Steady Work',    goalKg: 50,  reward: 85 },
  { id: 'clear-120', name: 'Big Haul',       goalKg: 120, reward: 230 }
];
/* STAGES-3-4 3.2/3.4: per-stage lists for the new areas, all three open in
   any order; glass flats pay XP as well as cash. Yard/wadi keep the legacy
   sequential list and its existing progress untouched. */
const STAGE_CONTRACTS = {
  saltpan: [
    { id: 'pan-crust', name: 'Crust Run',         goalKg: 600,  reward: 2100, anyOrder: true },
    { id: 'pan-brine', name: 'Brine Haul',        goalKg: 1400, reward: 4600, anyOrder: true },
    { id: 'pan-weigh', name: 'Weighbridge Ticket', goalKg: 2600, reward: 9400, anyOrder: true }
  ],
  glassflat: [
    { id: 'glass-fused', name: 'Fused Run',  goalKg: 800,  reward: 1900, rewardXp: 900,  anyOrder: true },
    { id: 'glass-sheet', name: 'Sheet Haul', goalKg: 2000, reward: 4400, rewardXp: 2600, anyOrder: true },
    { id: 'glass-kiln',  name: 'Kiln Order', goalKg: 3600, reward: 7600, rewardXp: 5000, anyOrder: true }
  ]
};
function contractList() {
  return (currentStage && STAGE_CONTRACTS[currentStage.id]) || CONTRACTS;
}
function contractKey() {
  return (currentStage && STAGE_CONTRACTS[currentStage.id]) ? currentStage.id : 'legacy';
}
function contractKeyOf(id) {
  for (const key of Object.keys(STAGE_CONTRACTS)) {
    if (STAGE_CONTRACTS[key].some(c => c.id === id)) return key;
  }
  return CONTRACTS.some(c => c.id === id) ? 'legacy' : null;
}
/* completed is keyed by contractKey(): legacy keeps its sequential count,
   any-order lists keep the finished ids (a count cannot say which). */
function emptyContractState() {
  /* actives maps every accepted contract id to its accept-time baseline:
     the any-order stage lists can hold all three at once, while the
     legacy list stays sequential (one at a time). activeId/baseline
     mirror the first active entry so older saves and readers that only
     know the single-active shape keep working. */
  return { activeId: null, baseline: 0, actives: {}, completed: { legacy: 0 } };
}
function contractIsActive(c) {
  return !!c && !!contractState.actives &&
    Object.prototype.hasOwnProperty.call(contractState.actives, c.id);
}
function contractBaseline(c) {
  return contractIsActive(c) ? contractState.actives[c.id] : 0;
}
function syncContractMirror() {
  const ids = Object.keys(contractState.actives || {});
  contractState.activeId = ids.length ? ids[0] : null;
  contractState.baseline = ids.length ? contractState.actives[ids[0]] : 0;
}
function contractDone(c) {
  const done = contractState.completed || {};
  if (c.anyOrder) {
    const list = done[contractKeyOf(c.id)];
    return Array.isArray(list) && list.includes(c.id);
  }
  const i = CONTRACTS.indexOf(c);
  return i >= 0 && i < (done.legacy || 0);
}
function contractRewardText(c) {
  const cash = '$' + c.reward.toLocaleString('en-US');
  return c.rewardXp ? cash + ' + ' + c.rewardXp.toLocaleString('en-US') + ' XP' : cash;
}
let contractState = emptyContractState();
let contractsLoaded = false;
let contractsOpen = false;
let contractClaiming = false;
let contractPanel = null;
let contractRefreshAcc = 0;
let contractRowCache = {}; // last values refreshContractsLive wrote, by contract id

function contractById(id) {
  const key = contractKeyOf(id);
  if (!key) return null;
  const list = key === 'legacy' ? CONTRACTS : STAGE_CONTRACTS[key];
  return list.find(c => c.id === id) || null;
}
function contractActives() {
  return Object.keys(contractState.actives || {})
    .map(id => contractById(id)).filter(Boolean);
}
/* The headline active contract: the first active one on the current
   board's list, else any active contract (saveHasProgress in core.js
   only needs existence). With several any-order contracts accepted at
   once this is just the first of them; per-contract state goes through
   contractIsActive / contractProgressKg(c) / contractReady(c). */
function contractActive() {
  const actives = contractActives();
  return contractList().find(c => contractIsActive(c)) || actives[0] || null;
}
function contractNext() {
  const list = contractList();
  if (list[0] && list[0].anyOrder) {
    return list.find(c => !contractDone(c) && !contractIsActive(c)) || null;
  }
  const n = (contractState.completed && contractState.completed.legacy) || 0;
  return n < CONTRACTS.length ? CONTRACTS[n] : null;
}
function contractAvailable(c) {
  if (!c || contractDone(c) || contractIsActive(c)) return false;
  /* Any-order contracts stay acceptable while siblings are active: all
     three can be held at once. The legacy list stays one-at-a-time and
     strictly in order. */
  if (c.anyOrder) return contractList().includes(c);
  if (CONTRACTS.some(x => contractIsActive(x))) return false;
  const next = contractNext();
  return !!next && next.id === c.id;
}
function contractProgressKg(c) {
  const target = c || contractActive();
  if (!target || !contractIsActive(target)) return 0;
  return Math.max(0, (state.totalRemoved || 0) - contractBaseline(target));
}
function contractReady(c) {
  if (c) return contractIsActive(c) && contractProgressKg(c) >= c.goalKg;
  return contractList().some(x => contractReady(x));
}
function contractReadyOne() {
  return contractList().find(c => contractReady(c)) ||
    contractActives().find(c => contractReady(c)) || null;
}
function nearContractsBoard() {
  return dist2d(player.pos.x, player.pos.z, CONTRACT_BOARD.x, CONTRACT_BOARD.z) <
    CONTRACT_BOARD.radius;
}
function saveContracts() {
  try {
    SaveStore.set('contracts.v1', JSON.stringify(contractState));
  } catch (e) { /* storage unavailable: state still holds for the session */ }
}
/* Keep only a sane sequential state: completed is a count of finished
   contracts, the active contract (if any) must be the next one in line,
   and the baseline must be a finite, non-negative totalRemoved value.
   Anything else (hand-edited, outdated, corrupt) resets to no active
   contract rather than granting progress or a reward for free. */
function sanitizeContracts(raw) {
  const out = emptyContractState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  /* Old shape: numeric completed becomes { legacy: n } (spec 3.4). New
     shape: legacy count plus finished-id arrays filtered to known ids. */
  if (typeof raw.completed === 'number' && Number.isFinite(raw.completed)) {
    out.completed.legacy = Math.min(CONTRACTS.length,
      Math.max(0, Math.floor(raw.completed)));
  } else if (raw.completed && typeof raw.completed === 'object' &&
      !Array.isArray(raw.completed)) {
    if (typeof raw.completed.legacy === 'number' &&
        Number.isFinite(raw.completed.legacy)) {
      out.completed.legacy = Math.min(CONTRACTS.length,
        Math.max(0, Math.floor(raw.completed.legacy)));
    }
    for (const key of Object.keys(STAGE_CONTRACTS)) {
      const list = raw.completed[key];
      if (Array.isArray(list)) {
        out.completed[key] = STAGE_CONTRACTS[key]
          .filter(c => list.includes(c.id)).map(c => c.id);
      }
    }
  }
  const legacyNext = out.completed.legacy < CONTRACTS.length
    ? CONTRACTS[out.completed.legacy] : null;
  /* Candidates: the actives map (any-order lists hold several at once)
     plus the old single activeId/baseline pair, which older saves carry
     and the mirror still writes. Each entry must be a known, unfinished
     contract with a sane baseline; a legacy entry must be the next one
     in line, which also caps legacy at one active. */
  const candidates = [];
  if (raw.actives && typeof raw.actives === 'object' &&
      !Array.isArray(raw.actives)) {
    for (const id of Object.keys(raw.actives)) {
      candidates.push([id, raw.actives[id]]);
    }
  }
  if (raw.activeId &&
      !candidates.some(([id]) => id === raw.activeId)) {
    candidates.push([raw.activeId, raw.baseline]);
  }
  for (const [id, baseline] of candidates) {
    const c = contractById(id);
    if (!c || typeof baseline !== 'number' || !Number.isFinite(baseline) ||
        baseline < 0 || baseline > 1e12) continue;
    const sane = c.anyOrder
      ? !(out.completed[contractKeyOf(c.id)] || []).includes(c.id)
      : !!legacyNext && legacyNext.id === c.id;
    if (sane) out.actives[c.id] = baseline;
  }
  const ids = Object.keys(out.actives);
  out.activeId = ids.length ? ids[0] : null;
  out.baseline = ids.length ? out.actives[ids[0]] : 0;
  return out;
}
async function loadContracts() {
  try {
    const raw = await SaveStore.get('contracts.v1');
    if (raw) contractState = sanitizeContracts(JSON.parse(raw));
  } catch (e) {
    contractState = emptyContractState();
  }
  contractsLoaded = true;
  if (contractsOpen) renderContracts();
}
function acceptContract(id) {
  if (!contractsLoaded) return false;
  const c = contractList().find(x => x.id === id) || null;
  if (!c || !contractAvailable(c)) return false;
  if (!contractState.actives) contractState.actives = {};
  contractState.actives[c.id] = state.totalRemoved || 0;
  syncContractMirror();
  saveContracts();
  sfx.click();
  toast('Contract accepted: remove ' + c.goalKg.toLocaleString('en-US') +
    ' kg for ' + contractRewardText(c));
  renderContracts();
  return true;
}
function claimContract(id) {
  /* No id claims the first ready contract (the old single-active call);
     the board passes the row's id so each ready contract claims alone
     and its active siblings keep their progress. */
  const c = id ? contractById(id) : contractReadyOne();
  /* The guard plus clearing the claimed contract synchronously, before
     any reward is paid, makes a double click / double E pay once only. */
  if (!contractsLoaded || contractClaiming || !c || !contractReady(c)) {
    return false;
  }
  contractClaiming = true;
  try {
    delete contractState.actives[c.id];
    syncContractMirror();
    if (c.anyOrder) {
      const key = contractKeyOf(c.id);
      if (!Array.isArray(contractState.completed[key])) {
        contractState.completed[key] = [];
      }
      if (!contractState.completed[key].includes(c.id)) {
        contractState.completed[key].push(c.id);
      }
    } else {
      contractState.completed.legacy = Math.min(CONTRACTS.length,
        (contractState.completed.legacy || 0) + 1);
    }
    state.money += c.reward;
    if (c.rewardXp && typeof addXp === 'function') addXp(c.rewardXp);
    saveContracts();
    /* Persist the reward in the main save immediately, not via the
       400 ms saveSoon debounce: closing the tab in that window would
       lose the money. saveGame snapshots state synchronously on call. */
    if (typeof saveGame === 'function') saveGame();
    if (typeof updateHUD === 'function') updateHUD();
    sfx.buy();
    toast('Contract complete: +' + contractRewardText(c));
  } finally {
    contractClaiming = false; // never leave the guard stuck on a throw
  }
  renderContracts();
  return true;
}
/* A wiped save must not keep the old contracts: wrap core's reset.
   (Distinct name: skills.js declares baseWipeSaveAndReset and wraps
   whatever wipeSaveAndReset is when it loads, i.e. this wrapper.) */
const contractsBaseWipe = wipeSaveAndReset;
wipeSaveAndReset = async function () {
  await contractsBaseWipe();
  contractState = emptyContractState();
  try { await SaveStore.remove('contracts.v1'); } catch (e) {}
  if (contractsOpen) renderContracts();
};

/* ---- Contracts panel (DOM built here so index.html stays untouched,
   same pattern as the skill tree panel). The proximity prompt goes
   through ui.js setPrompt from core's animate loop, like every other
   context prompt — no hand-rolled pill, no second rAF loop. ---- */
function buildContractsUI() {
  if (contractPanel) return;
  contractPanel = document.createElement('div');
  contractPanel.id = 'ds-contracts-panel';
  contractPanel.style.cssText = 'position:fixed;inset:0;z-index:60;display:none;' +
    'align-items:center;justify-content:center;background:rgba(15,23,42,.55);' +
    'pointer-events:auto;';
  contractPanel.innerHTML =
    '<div style="background:#18263d;border:1px solid rgba(250,204,21,.5);' +
    'border-radius:16px;padding:20px;width:min(440px,92vw);max-height:88vh;' +
    'overflow-y:auto;color:#e2e8f0;font-family:system-ui,sans-serif;' +
    'box-shadow:0 18px 50px rgba(0,0,0,.45);">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;">' +
    '<b style="font-size:20px;letter-spacing:.06em;color:#facc15;">CONTRACTS</b>' +
    '<button id="ds-contracts-close" style="pointer-events:auto;border:0;' +
    'border-radius:8px;background:#374151;color:#fff;width:32px;height:32px;' +
    'font:800 15px system-ui,sans-serif;cursor:pointer;">×</button></div>' +
    '<div style="font-size:12px;color:#93a4bd;margin:4px 0 14px;">' +
    'Accept a contract, remove the sand, then claim the reward here. ' +
    'Progress counts sand removed after you accept.</div>' +
    '<div id="ds-contracts-list"></div>' +
    '<div style="font-size:11px;color:#93a4bd;margin-top:12px;text-align:center;">' +
    (isTouch ? 'Tap × or outside the board to close' : 'E or Esc closes the contracts board') +
    '</div></div>';
  contractPanel.addEventListener('click', e => {
    if (e.target === contractPanel) closeContracts();
  });
  document.body.appendChild(contractPanel);
  document.getElementById('ds-contracts-close')
    .addEventListener('click', closeContracts);
}
function contractStatusText(c, done, active, available, progress) {
  return done ? 'Completed'
    : active ? 'Progress: ' + progress.toFixed(1) + ' / ' +
        c.goalKg.toLocaleString('en-US') + ' kg'
    : available ? 'Available'
    : CONTRACTS.some(x => contractIsActive(x))
      ? 'Finish the active contract first'
      : 'Complete the previous contract first';
}
function contractButtonText(c, done, active, available, ready) {
  return done ? 'DONE'
    : ready ? 'CLAIM ' + contractRewardText(c)
    : active ? 'IN PROGRESS'
    : available ? 'ACCEPT CONTRACT' : 'LOCKED';
}
function contractButtonBackground(available, ready) {
  return ready ? 'linear-gradient(180deg,#22c55e,#16a34a)'
    : available ? 'linear-gradient(180deg,#eab308,#ca8a04)' : '#374151';
}
function renderContracts() {
  buildContractsUI();
  const wrap = document.getElementById('ds-contracts-list');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!contractsLoaded) {
    wrap.innerHTML = '<div style="font-size:13px;color:#93a4bd;">Loading contracts…</div>';
    return;
  }
  contractList().forEach(c => {
    const done = contractDone(c);
    const active = contractIsActive(c);
    const available = !active && contractAvailable(c);
    const progress = active ? Math.min(contractProgressKg(c), c.goalKg) : 0;
    const ready = active && contractReady(c);
    const row = document.createElement('div');
    row.dataset.contractId = c.id;
    row.style.cssText = 'background:rgba(255,255,255,.06);border:1px solid ' +
      (ready ? 'rgba(74,222,128,.8)' : active ? 'rgba(250,204,21,.65)'
        : 'rgba(148,163,184,.3)') +
      ';border-radius:12px;padding:12px 14px;margin-bottom:10px;' +
      (done ? 'opacity:.6;' : '');
    const status = contractStatusText(c, done, active, available, progress);
    row.innerHTML =
      '<div style="display:flex;justify-content:space-between;gap:8px;">' +
      '<b style="font-size:15px;">' + c.name + '</b>' +
      '<span style="color:#facc15;font-weight:800;">' + contractRewardText(c) +
      '</span></div>' +
      '<div style="font-size:12px;color:#c7cbe0;margin:3px 0;">Remove ' +
      c.goalKg.toLocaleString('en-US') + ' kg of sand</div>' +
      '<div class="ds-contract-status" style="font-size:12px;color:#93a4bd;">' +
      status + '</div>' +
      (active
        ? '<div style="height:8px;border-radius:999px;background:rgba(15,23,42,.7);' +
          'margin-top:8px;overflow:hidden;">' +
          '<div class="ds-contract-bar-fill" style="height:100%;width:' +
          Math.round(progress / c.goalKg * 100) + '%;background:' +
          (ready ? '#4ade80' : '#facc15') + ';"></div></div>'
        : '');
    const btn = document.createElement('button');
    btn.className = 'ds-contract-btn';
    btn.style.cssText = 'margin-top:10px;width:100%;pointer-events:auto;border:0;' +
      'border-radius:9px;padding:9px 0;font:800 13px system-ui,sans-serif;' +
      'letter-spacing:.04em;color:#fff;background:' +
      contractButtonBackground(available, ready) +
      ';cursor:' + (ready || available ? 'pointer' : 'default') + ';';
    btn.textContent = contractButtonText(c, done, active, available, ready);
    btn.disabled = !(ready || available);
    /* One handler for the row's whole life: the live refresh below can
       turn IN PROGRESS into CLAIM while the board stays open, and the
       button must already know how to claim this contract then. */
    btn.addEventListener('click', () => {
      if (contractReady(c)) claimContract(c.id);
      else if (contractAvailable(c)) acceptContract(c.id);
    });
    row.appendChild(btn);
    wrap.appendChild(row);
  });
}
/* The board freezes the world (paused), but progress can still move
   under it (a claim-ready total reached as it opened, debug/test hooks,
   another system crediting removed sand), so while it is open the rows
   refresh in place: progress text, bar, and the CLAIM button appear
   without closing and reopening. Nodes are updated, never replaced, so
   a click already landing on a button is not lost to a re-render.
   Driven from core's animate() loop (ART-DIRECTION: no interval timer
   for moving/updating things), throttled here to ~10 refreshes a second. */
function tickContractsLive(dt) {
  if (!contractsOpen) { contractRefreshAcc = 0; return; }
  contractRefreshAcc += dt;
  if (contractRefreshAcc < 0.1) return;
  contractRefreshAcc = 0;
  refreshContractsLive();
}
function refreshContractsLive() {
  if (!contractsOpen || !contractPanel) return;
  const rows = contractPanel.querySelectorAll('[data-contract-id]');
  if (!rows.length || rows.length !== contractList().length) {
    renderContracts();
    return;
  }
  rows.forEach(row => {
    const c = contractById(row.dataset.contractId);
    if (!c) return;
    const done = contractDone(c);
    const active = contractIsActive(c);
    const available = !active && contractAvailable(c);
    const progress = active ? Math.min(contractProgressKg(c), c.goalKg) : 0;
    const ready = active && contractReady(c);
    /* The world is paused while the board is open, so most refreshes
       recompute the exact values already on screen. Compare against
       the last values written for this contract and touch the DOM
       only for a field that actually changed: a steady board costs
       zero writes, and a fresh renderContracts() row already carries
       any unchanged value, so skipping it stays correct. */
    const prev = contractRowCache[c.id] || {};
    const next = { ready: ready, active: active };
    const borderColor = ready ? 'rgba(74,222,128,.8)'
      : active ? 'rgba(250,204,21,.65)' : 'rgba(148,163,184,.3)';
    if (prev.borderColor !== borderColor) row.style.borderColor = borderColor;
    next.borderColor = borderColor;
    const statusEl = row.querySelector('.ds-contract-status');
    if (statusEl) {
      const statusText =
        contractStatusText(c, done, active, available, progress);
      if (prev.statusText !== statusText) statusEl.textContent = statusText;
      next.statusText = statusText;
    }
    const fill = row.querySelector('.ds-contract-bar-fill');
    if (fill) {
      const barWidth = Math.round(progress / c.goalKg * 100) + '%';
      if (prev.barWidth !== barWidth) fill.style.width = barWidth;
      next.barWidth = barWidth;
      const barBackground = ready ? '#4ade80' : '#facc15';
      if (prev.barBackground !== barBackground) {
        fill.style.background = barBackground;
      }
      next.barBackground = barBackground;
    }
    const btn = row.querySelector('.ds-contract-btn');
    if (btn) {
      const buttonText =
        contractButtonText(c, done, active, available, ready);
      if (prev.buttonText !== buttonText) btn.textContent = buttonText;
      next.buttonText = buttonText;
      const disabled = !(ready || available);
      if (prev.disabled !== disabled) btn.disabled = disabled;
      next.disabled = disabled;
      const buttonBackground = contractButtonBackground(available, ready);
      if (prev.buttonBackground !== buttonBackground) {
        btn.style.background = buttonBackground;
      }
      next.buttonBackground = buttonBackground;
      const cursor = ready || available ? 'pointer' : 'default';
      if (prev.cursor !== cursor) btn.style.cursor = cursor;
      next.cursor = cursor;
    }
    contractRowCache[c.id] = next;
  });
}
function openContracts() {
  if (!started || paused || shopOpen || contractsOpen) return;
  if (typeof hubTarget === 'function' && hubTarget()) return; // hopper/terminal win E
  buildContractsUI();
  contractsOpen = true;
  paused = true; // freeze the world while choosing, like the skill tree
  if (typeof setPrompt === 'function') setPrompt('');
  contractPanel.style.display = 'flex';
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.click();
  renderContracts();
  contractRefreshAcc = 0;
}
function closeContracts() {
  if (!contractsOpen) return;
  contractsOpen = false;
  contractRefreshAcc = 0;
  if (contractPanel) contractPanel.style.display = 'none';
  paused = false;
  playStartTs = Date.now();
  if (started && !isTouch) lockPointer();
  sfx.click();
}
document.addEventListener('keydown', e => {
  if (e.repeat) return;
  if (contractsOpen) {
    /* E/Esc close, like the shop. K cannot open the skill tree over
       this panel: openSkillTree in skills.js refuses while paused. */
    if (e.key === 'e' || e.key === 'E' || e.key === 'Escape') closeContracts();
    return;
  }
  if ((e.key === 'e' || e.key === 'E') && started && !paused && !shopOpen &&
      nearContractsBoard()) {
    openContracts(); // no-op if hubTarget() resolves to hopper/terminal
  }
});
/* Proximity prompt HTML for core's animate loop, which feeds it to
   ui.js setPrompt in the same priority chain as the hopper/terminal
   prompts (those win: hubTarget() non-null returns ''). No own rAF
   loop and no own pill, so the board prompt looks like the rest of
   the game. Touch opens the board via the CONTRACTS action button
   core shows while this returns non-empty. */
function contractsPromptHtml() {
  if (!started || paused || shopOpen || contractsOpen || !nearContractsBoard() ||
      (typeof hubTarget === 'function' && hubTarget())) return '';
  const open = isTouch ? 'Tap <b>CONTRACTS</b>' : 'Press <b>E</b>';
  const readyOne = contractList().find(c => contractReady(c));
  if (readyOne) {
    return open + ' — contract ready: claim <b>' +
      contractRewardText(readyOne) + '</b> at the <b>CONTRACTS</b> board';
  }
  const activesHere = contractList().filter(c => contractIsActive(c));
  if (activesHere.length > 1) {
    return 'Contracts: ' + activesHere.length + ' active · ' + open +
      ' for the <b>CONTRACTS</b> board';
  }
  if (activesHere.length === 1) {
    const c = activesHere[0];
    return 'Contract: ' +
      Math.min(contractProgressKg(c), c.goalKg).toFixed(1) +
      ' / ' + c.goalKg.toLocaleString('en-US') + ' kg · ' + open +
      ' for the <b>CONTRACTS</b> board';
  }
  if (contractNext()) {
    return open + ' — <b>CONTRACTS</b> board: remove ' +
      contractNext().goalKg.toLocaleString('en-US') + ' kg for <b>' +
      contractRewardText(contractNext()) + '</b>';
  }
  return open + ' — <b>CONTRACTS</b> board: all contracts done';
}
/* SaveStore is defined in save.js, which loads after world.js, so the
   first load waits until every script has run. */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadContracts);
} else {
  loadContracts();
}
/* Public surface for tests and the other agents' waves. */
window.Contracts = {
  defs: CONTRACTS,
  stageDefs: STAGE_CONTRACTS,
  list: contractList,
  key: contractKey,
  state: () => Object.assign({}, contractState,
    { actives: Object.assign({}, contractState.actives) }),
  actives: () => contractActives().map(c => c.id),
  isActive: id => contractIsActive(contractById(id)),
  available: id => contractAvailable(contractById(id)),
  progressKg: contractProgressKg,
  ready: contractReady,
  accept: acceptContract,
  claim: claimContract,
  open: openContracts,
  close: closeContracts,
  promptHtml: contractsPromptHtml,
  get loaded() { return contractsLoaded; },
  get open_() { return contractsOpen; }
};

/* Horizon closure (Issue #18): an extended desert floor under and beyond
   the sand field, plus two overlapping dune rings, so no sky-coloured
   void or world edge shows behind the field from any reachable point.
   The floor disc reaches past the fog far plane (190 m), so its own edge
   is fully fogged out; it shares duneMat so stage palettes recolour it
   with the dunes. Ring placement is seeded — the old Math.random dunes
   could leave a gap on the horizon. */
function makeDunes() {
  const mat = std({ color: 0xd9b380, roughness: 0.95 });
  duneMat = mat;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(260, 64), mat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.08; // just under the field base (0.02), no z-fight
  scene.add(floor);
  const rand = mulberry32(1818);
  /* Height (b, the vertical semi-axis) is drawn independently of the
     footprint radius s, and s is narrower than the old 16-23 / 20-30 for
     the same heights. The old wide, flat ellipsoids (scale.y 0.26-0.40)
     met their neighbours at a grazing angle, so the two surfaces ran
     near-coincident along the crossing and showed a thin broken line on
     the dune face. Steeper flanks cross at a clear angle instead: sampled
     over the whole annulus, crossings with a normal angle under 22 degrees
     go from 272 sample cells to 0, while the skyline stays put (min/mean/
     max crest 3.7/6.5/9.9 m before, 3.2/6.4/9.7 m after). */
  const ring = (count, rMin, rMax, sMin, sMax, bMin, bMax, y) => {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand() * 0.08;
      const r = rMin + rand() * (rMax - rMin);
      const s = sMin + rand() * (sMax - sMin);
      const b = bMin + rand() * (bMax - bMin);
      const dune = new THREE.Mesh(new THREE.SphereGeometry(s, 20, 12), mat);
      dune.scale.y = b / s;
      dune.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      scene.add(dune);
    }
  };
  ring(24, 56, 66, 13, 17, 5.0, 8.3, -1.2);   // near ridge
  ring(16, 88, 102, 19, 26, 6.3, 11.5, -1.6); // far ridge, into the fog
}

/* ---------------- Phase 4 storm wall (Hero, PHASE4-STORMS s.3.1 + s.8) ----
   29 billboard plumes on the north arc (bearing 300..060, radius 100..115,
   north is -z), merged into ONE geometry/material/draw call (s.1.7, s.6:
   at most 3 extra draw calls in pass). The old makeSandstorm horizon ring
   is folded into the same group as a low base layer, so the north horizon
   never shows two dust layers in different colours, and nothing dust-like
   is left standing in the south. Built at load, hidden until watch.
   updateStormWall reads Dave's stormState (phase/phaseT/intensity/clock)
   absolutely and owns no timing of its own: no timer, no accumulator,
   so pausing behind a menu cannot drift it. */
function stormDustTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  let seed = 987654321; // deterministic layout, same wall every load
  const rand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let z = seed;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  // Vertical gradient baked in: #bc843c high, #8a5a28 low (s.3.1).
  // Opaque well up the plume so the wall reads heavy at 60 m; the actual
  // top dissolve is the vertex-alpha profile in pushStormQuad, so this
  // gradient only has to reach zero at the very top, smoothly.
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(188,132,60,0)');
  grad.addColorStop(0.12, 'rgba(188,132,60,0.28)');
  grad.addColorStop(0.35, 'rgba(182,126,56,0.68)');
  grad.addColorStop(0.7, 'rgba(168,116,52,0.92)');
  grad.addColorStop(1, 'rgba(138,90,40,0.97)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  // Soft dust blobs, drawn wrapped in x so the texture scroll tiles.
  for (let i = 0; i < 110; i++) {
    const x = rand() * 256, y = 26 + rand() * 230, r = 18 + rand() * 46;
    const light = rand() > 0.45;
    for (const ox of [-256, 0, 256]) {
      const rg = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
      rg.addColorStop(0, light ? 'rgba(216,168,102,0.20)' : 'rgba(116,76,34,0.20)');
      rg.addColorStop(1, 'rgba(160,110,55,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  // Ragged top edge: bite soft notches out of the silhouette.
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 46; i++) {
    const x = rand() * 256, y = rand() * 46, r = 14 + rand() * 34;
    for (const ox of [-256, 0, 256]) {
      const rg = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
      rg.addColorStop(0, 'rgba(0,0,0,0.85)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping; // texture scroll (0.02/s) must tile
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
/* One plume on the north arc, tangent-facing the lot (billboard for a
   player near the origin), bottom edge at y=-2 so it meets the dunes.
   It is a small grid, not a single quad, because the silhouette has to
   dissolve in the vertex alpha (4-component colour): alpha is zero at
   both side edges and at the top row, so overlapping plumes blend into
   one wall instead of reading as flat cardboard cards with straight
   ribs and separator lines (the s.3.1 risk). The texture cannot carry
   the side fade itself: its x scroll would drag the fade across the
   quad. Adjacent plumes sit ~8 m apart along the arc against 46..68 m
   widths, so they overlap far beyond the 30 percent the spec asks. */
function pushStormQuad(arrays, bearingDeg, radius, width, height, tint, u0) {
  const b = bearingDeg * Math.PI / 180;
  const cx = radius * Math.sin(b), cz = -radius * Math.cos(b);
  const tx = Math.cos(b), tz = Math.sin(b);
  const fx = [-0.5, -0.25, 0, 0.25, 0.5]; // across the plume
  const ax = [0, 0.55, 1, 0.55, 0];       // side edges fully dissolved
  const fy = [0, 0.45, 0.75, 1];          // up the plume
  const ay = [1, 0.95, 0.55, 0];          // top row fully dissolved
  const base = arrays.pos.length / 3;
  for (let r = 0; r < fy.length; r++) {
    for (let c = 0; c < fx.length; c++) {
      const off = fx[c] * width;
      arrays.pos.push(cx + tx * off, -2 + height * fy[r], cz + tz * off);
      arrays.uv.push(u0 + fx[c] + 0.5, fy[r]);
      const k = 1 + 0.06 * fy[r]; // slightly lighter toward the top
      arrays.col.push(
        Math.min(1, tint[0] * k), Math.min(1, tint[1] * k),
        Math.min(1, tint[2] * k), ax[c] * ay[r]);
    }
  }
  for (let r = 0; r < fy.length - 1; r++) {
    for (let c = 0; c < fx.length - 1; c++) {
      const a = base + r * fx.length + c, bq = a + 1, d = a + fx.length;
      arrays.idx.push(a, bq, d + 1, a, d + 1, d);
    }
  }
}
/* The old horizon dust (was a static full ring of spheres), folded into
   the wall group as its low base layer on the north arc only, tinted with
   its original colours relative to the shared texture. */
function makeSandstorm(arrays, rand) {
  const tints = [[1, 0.94, 0.82], [0.92, 0.84, 0.7], [1, 0.97, 0.88], [0.88, 0.79, 0.64]];
  for (let i = 0; i < 13; i++) {
    const bearing = -66 + (i / 12) * 132;
    pushStormQuad(arrays, bearing, 112 + rand() * 6,
      58 + rand() * 12, 15 + rand() * 7, tints[i % tints.length], rand());
  }
}
function makeStormWall() {
  if (!stormState.enabled) return; // ?storm=off rollback: no geometry (s.5)
  let seed = 123456789;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let z = seed;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const arrays = { pos: [], uv: [], col: [], idx: [] };
  makeSandstorm(arrays, rand); // horizon base layer, same group/material
  const PLUMES = 29; // s.3.1: 26..32, overlapping far beyond 30 percent
  for (let i = 0; i < PLUMES; i++) {
    const bearing = -60 + (i / (PLUMES - 1)) * 120; // 300..060 degrees
    const t = 0.92 + rand() * 0.08;
    // 30..44 m tall (above the doc's 22..34 on the coordinator's review:
    // at 60 m the old plumes read as a thin strip under the sky).
    pushStormQuad(arrays, bearing, 100 + rand() * 15,
      46 + rand() * 22, 30 + rand() * 14, [t, t * 0.97, t * 0.92], rand());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arrays.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(arrays.uv, 2));
  // 4-component colour: rgb tint plus the silhouette alpha profile.
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arrays.col, 4));
  geo.setIndex(arrays.idx);
  stormWallTex = stormDustTexture();
  // Upload at load, not inside the first storm (zero texture uploads
  // during a storm). initScene builds the renderer before this runs.
  if (renderer && renderer.initTexture) renderer.initTexture(stormWallTex);
  stormWallMat = new THREE.MeshBasicMaterial({
    map: stormWallTex, transparent: true, opacity: 0,
    depthWrite: false, fog: false, vertexColors: true,
    side: THREE.DoubleSide // still readable as it passes overhead
  });
  // Near-camera fade, per fragment: a plume that reaches the camera
  // thins to 12 percent instead of swallowing it, so pass stays
  // readable (ground and machines visible, dust streaming past) and
  // Dave's fog does the inside-the-storm work. Without this the wall
  // crossing the lot is the flat orange wash s.9 puts out of scope.
  // Full strength from 34 m out, so the wall at 60 m is untouched.
  stormWallMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',
        '#include <common>\nvarying vec3 vStormWorldPos;')
      .replace('#include <project_vertex>',
        '#include <project_vertex>\n' +
        'vStormWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',
        '#include <common>\nvarying vec3 vStormWorldPos;')
      .replace('#include <map_fragment>',
        '#include <map_fragment>\n' +
        'diffuseColor.a *= mix(0.12, 1.0, smoothstep(8.0, 34.0, ' +
        'distance(vStormWorldPos, cameraPosition)));');
  };
  const mesh = new THREE.Mesh(geo, stormWallMat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  stormWallGroup = new THREE.Group();
  stormWallGroup.add(mesh);
  stormWallGroup.visible = false; // hidden until watch (s.8)
  scene.add(stormWallGroup);
}
function stormSmooth(a, b, x) {
  const p = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return p * p * (3 - 2 * p);
}
/* Reads Dave's state only. dt/t are the s.8 signature; position, opacity
   and scroll are absolute functions of phase/phaseT/clock, so this owns
   no timing and a menu pause leaves nothing to catch up wrongly. */
function updateStormWall(dt, phase, t) {
  const st = stormState;
  const p = Math.max(0, Math.min(1, st.phaseT));
  const intensity = Math.max(0, Math.min(1, st.intensity));
  // Palm sway: up to 0.03 rad on a sine, amplitude follows the phase;
  // a fifth of it remains as ordinary breeze in calm (living world).
  palmSway.uPalmTime.value = st.clock;
  palmSway.uPalmAmp.value = 0.03 * (0.2 + 0.8 * intensity);
  if (!stormWallGroup) return;
  if (!st.enabled || phase === 'calm' || phase === 'clear') {
    stormWallGroup.visible = false; // clear: wall has passed and faded
    return;
  }
  stormWallGroup.visible = true;
  // Travel south: still on the horizon in watch, ~115 m across the lot
  // during wall (5 m/s over its 22..28 s), then beyond in pass while
  // fading out, so looking south in pass shows clean dunes (s.3.1).
  const travel = phase === 'watch' ? 0
    : phase === 'wall' ? 115 * p
    : 115 + 25 * p;
  const wobble = Math.sin(st.clock * 0.45) * 0.6 * (0.3 + 0.7 * intensity);
  const scaleY = 1 + 0.05 * Math.sin(st.clock * 0.6) * intensity;
  stormWallGroup.position.set(wobble, -2 * (scaleY - 1), travel);
  stormWallGroup.scale.y = scaleY; // height breathing, bottom stays buried
  stormWallMat.opacity = phase === 'watch' ? 0.6 * stormEase(p)
    : phase === 'wall' ? 0.6 + 0.35 * stormEase(p)
    : 0.95 * (1 - stormSmooth(0, 0.65, p)); // pass: gone before it is south
  stormWallTex.offset.x = (st.clock * 0.02) % 1; // 0.02/s scroll (s.3.1)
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

  // B6 lighting: one strong low warm sun (long soft shadows) and a weak
  // hemisphere with a warm-brown ground bounce so shadowed sand stays
  // warm brown (not grey, not green). No cool fill: blue fill over the
  // warm ground bounce turned the shadows olive/green (coordinator
  // review), so the hemisphere alone carries the shadow side.
  scene.add(new THREE.HemisphereLight(0xe8dcca, 0xa4703f, 0.65));
  sun = new THREE.DirectionalLight(0xffe0b8, 3.2);
  sun.castShadow = true;
  const isMobile = (window.devicePixelRatio || 1) > 1.5 || (window.innerWidth < 820);
  sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  sun.shadow.camera.left = -11; sun.shadow.camera.right = 11;
  sun.shadow.camera.top = 11; sun.shadow.camera.bottom = -11;
  sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 120;
  sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(sun.target);

  // the sand terrain (heightfield) — the ground itself
  sandView = new SandView(field);
  sandView.uniforms.uTintA.value.set(currentStage.palette.tintA);
  sandView.uniforms.uTintB.value.set(currentStage.palette.tintB);
  scene.add(sandView.mesh);

  // Issue #18: the old plain grey curb slab on the lot's north edge read
  // as a mysterious flat slab from the sand valley. It is now a wooden
  // boardwalk threshold — segmented planks with a centre step down to
  // the sand — so the lot/sand boundary is a readable element.
  const plankMats = [0x9a6b3f, 0x8a5f36, 0xa87948].map(c =>
    std({ color: c, roughness: 0.9 }));
  for (let i = 0; i < 15; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.14, 0.95),
      plankMats[i % plankMats.length]);
    plank.position.set(-14 + i * 2, 0.1, 1.75);
    plank.receiveShadow = true; plank.castShadow = true;
    scene.add(plank);
  }
  const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 0.7),
    std({ color: 0x6b4423, roughness: 0.9 }));
  step.position.set(0, 0.05, 1.02); step.receiveShadow = true; scene.add(step);
  // ART-DIRECTION 4.1: light concrete edge strip on the west, east and
  // south sides of the lot (the north edge is the boardwalk). Flush
  // enough to walk over, so it deliberately gets no collider.
  const edgeMat = std({ color: 0xb7ab97, roughness: 0.95 });
  for (const sx of [-14.94, 14.94]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 16), edgeMat);
    strip.position.set(sx, 0.06, 10);
    strip.receiveShadow = true;
    scene.add(strip);
  }
  const southStrip = new THREE.Mesh(new THREE.BoxGeometry(29.76, 0.02, 0.12), edgeMat);
  southStrip.position.set(0, 0.06, 17.94);
  southStrip.receiveShadow = true;
  scene.add(southStrip);

  makeYardApron();
  makeHopper(); makeTerminal(); makeHub(); makeGate(); makeFences(); makeLotProps();
  makeDunes(); makeStormWall(); makeClouds();
  buildDecorations(currentStage);
  initParticles();
  buildHandTool();
  postFX = new PostFX(renderer);
  postFX.bloomOn = !isTouch; // bloom on desktop, composite-only on phones
  initDebugOverlay();
}


/* ---- floating tool (NO hand — the reference shows only the tool) ----
   B8: every catalog tool has its own model (buildToolModel), the spoon
   bowl opens up-camera with its long axis on the handle, and the sand
   heap is sized to each tool. Scale from TOOLS[].modelScale. */
function buildHandTool() {
  if (handTool) { camera.remove(handTool); }
  handTool = new THREE.Group();
  const tool = (typeof TOOLS !== 'undefined' && TOOLS[state.tool]) || null;
  // B8: distinct model per tool id (buildToolModel above); the heap
  // sits in that tool's bowl/blade and grows with the load (driven
  // from animate() in core.js via baseScale).
  const built = buildToolModel(state.tool);
  // B8 review pose (coordinator fix 7): the tool is tilted DOWN toward
  // the sand as if digging — head forward-down-left, grip exiting the
  // right side, nothing crossing the centre crosshair — while the
  // working face stays readable from the gameplay angle. core.js owns
  // handTool's own transform every frame, so the pose lives on this
  // inner wrapper (model + heap together). Bowl tools keep their
  // opening tipped up toward the camera so the hollow reads; blade
  // tools roll further forward so the face looks up at the player
  // with the tip down in the sand.
  const pose = new THREE.Group();
  const bowlTool = ['spoon', 'goldenSpoon', 'beltScoop', 'kilnScoop']
    .includes(state.tool);
  // Desired orientation in CAMERA space, built as a basis so both
  // halves of fix 7 hold at once: model +y (grip->head) points
  // down-left-forward into the sand, model +z (working face / bowl
  // opening) turns up toward the camera so the face stays readable.
  // core.js overwrites handTool with its nominal rotation (+ dip /
  // swing / pour animation) every frame, so pre-cancel the nominal
  // part here; the animation still rides on top.
  const toolScale0 = (tool && tool.modelScale) || 0.78;
  const over0 = Math.max(0, toolScale0 - 0.78);
  const axis = new THREE.Vector3(-0.70, -0.30, -0.36).normalize();
  const faceWanted = bowlTool
    ? new THREE.Vector3(-0.10, 0.62, 0.78)
    : new THREE.Vector3(-0.15, 0.52, 0.84);
  const face = faceWanted
    .addScaledVector(axis, -faceWanted.dot(axis)).normalize();
  const side = new THREE.Vector3().crossVectors(axis, face);
  const desired = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(side, axis, face));
  const nominal = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    0.40 - over0 * 0.10, 0, -0.28 + over0 * 0.18));
  pose.quaternion.copy(nominal.invert().multiply(desired));
  // Shift right/down so the grip exits the right side and the head
  // stays right of / below the centre crosshair; small tools get a
  // pose scale-up (effective length stays well under 0.9 m).
  const poseScale = state.tool === 'spoon' ? 1.32
    : state.tool === 'goldenSpoon' ? 1.16
    : state.tool === 'trowel' ? 1.2 : 1.0;
  pose.scale.setScalar(poseScale);
  // up/left enough that the head clears the HUD and the scenery at
  // the right edge, while the grip still exits the right side
  pose.position.set(-0.02, 0.18, 0.02);
  pose.add(built.group);
  sandMound = makeSandMound();
  // heap sits IN the bowl/blade, never burying the working face
  sandMound.userData.baseScale = built.moundBase.map(v => v * 0.62);
  sandMound.position.set(built.moundPos[0], built.moundPos[1], built.moundPos[2]);
  sandMound.visible = false;
  pose.add(sandMound);
  handTool.add(pose);
  // Same B3 framing as animate() in core.js (which overwrites this every
  // frame): bigger tools sit farther back, higher, a touch left and
  // straighter, so the whole tool stays inside a 16:9 frame.
  const toolScale = (tool && tool.modelScale) || 0.78;
  const over = Math.max(0, toolScale - 0.78);
  handTool.position.set(0.34 - over * 0.14, -0.27 + over * 0.14, -0.72 - over * 0.85);
  handTool.rotation.set(0.40 - over * 0.10, 0, -0.28 + over * 0.18);
  handTool.scale.setScalar(toolScale);
  camera.add(handTool);
}
