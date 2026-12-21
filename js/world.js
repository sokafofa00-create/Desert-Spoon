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
  // Vibrance + saturation lift that keeps highlights crisp without washing out
  float satBoost = mix(uSaturation, 1.0 + (uSaturation - 1.0) * 0.55, smoothstep(0.65, 0.98, l));
  c = clamp(mix(vec3(l), c, satBoost), 0.0, 1.0);
  // Warm sunlight grade on warm tones while keeping deep sky blues clean
  float skyMask = clamp((c.b - max(c.r, c.g * 0.85)) * 2.2, 0.0, 1.0);
  c *= mix(vec3(1.035, 1.005, 0.968), vec3(0.98, 1.0, 1.02), skyMask);
  c = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  vec2 d = vUv - 0.5;
  c *= 1.0 - uVignette * dot(d, d) * 2.0;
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
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.92 } },
      vertexShader: POST_QUAD_VERT, fragmentShader: POST_BRIGHT_FRAG, depthTest: false, depthWrite: false
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uTexel: { value: new THREE.Vector2(0.002, 0.002) } },
      vertexShader: POST_QUAD_VERT, fragmentShader: POST_BLUR_FRAG, depthTest: false, depthWrite: false
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uBloomStrength: { value: 0.38 }, uVignette: { value: 0.18 }, uExposure: { value: 1.02 }, uSaturation: { value: 1.16 } },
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
const HUB_DX = 0; // the hub sits at the lot centre again: the lot is inside the yard
let hopperPos = new THREE.Vector3(3.6 + HUB_DX, 0, 10);
let terminalPos = new THREE.Vector3(-10.4 + HUB_DX, 0, 13); // two bays left and 3 m south of the hopper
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
  lampMat: null, tankFills: null, lampOn: null
};
let GATE = { x: 0, z: -28, half: 4.5 }; // stage gate (replaced from stage data by loadStage)
let gateBarrier = null, gateBarrierMat = null, gateArrow = null;
let gateGroup = null, gateSign = null, gateFeeSign = null, duneMat = null, decorGroup = null;
let stormWallGroup = null, stormWallMat = null, stormWallTex = null;
let handTool = null, sandMound = null, toolRig = null;
let WORLD_BOUND_X = 15, WORLD_BOUND_Z = 28; // replaced from stage bounds by loadStage
const colliders = []; // circles {x, z, r} — palms, lamps, gate posts
/* Rectangular colliders {x, z, hx, hz} (centre + half extents, axis-aligned):
   every fence panel and both buildings. Player collision pushes out of
   these, and digging is blocked through/under them (Issue #16). */
const boxColliders = [];
const PLAYER_RADIUS = 0.45;
function addBoxCollider(x, z, hx, hz, decor, kind) { boxColliders.push({ x, z, hx, hz, decor: !!decor, kind: kind || null }); }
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
  grad.addColorStop(0, '#1c4fa6');
  grad.addColorStop(0.38, '#548cd1');
  grad.addColorStop(0.50, '#dfd7c5');
  grad.addColorStop(0.58, '#e3a558');
  grad.addColorStop(1, '#b87638');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const skyTex = new THREE.CanvasTexture(c);
  skyTex.encoding = THREE.sRGBEncoding;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide }));
  envScene.add(sky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(50, 24),
    new THREE.MeshBasicMaterial({ color: 0xd49654 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -2;
  envScene.add(ground);
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(6, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff0d4 }));
  sunDisc.position.set(16, 13, 7); sunDisc.lookAt(0, 0, 0);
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
const palmGeos = { trunk: [], leafLight: [], leafDark: [], dry: [], nut: [] };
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
let _propTex = null;
function propTextures() {
  if (_propTex) return _propTex;
  const make = (size, draw, repeatX, repeatY, srgb) => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) t.repeat.set(repeatX || 1, repeatY || 1);
    if (srgb !== false) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  };
  const rand = mulberry32(39175);
  // 1. Palm bark (fibrous diamond/ringed leaf scars) + normal map
  const palmBark = make(256, (g, s) => {
    g.fillStyle = '#8b653e'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) {
      g.fillStyle = 'rgba(52,34,18,0.55)';
      g.fillRect(0, y, s, 6);
      g.fillStyle = 'rgba(196,154,104,0.42)';
      g.fillRect(0, y + 6, s, 5);
      for (let x = (y % 64 === 0 ? 0 : 24); x < s; x += 48) {
        // diamond leaf-base scar: dark body, lit upper edge, shadow below
        g.fillStyle = 'rgba(70,46,24,0.72)';
        g.beginPath();
        g.moveTo(x, y + 7); g.lineTo(x + 23, y + 19); g.lineTo(x, y + 31); g.lineTo(x - 23, y + 19);
        g.closePath(); g.fill();
        g.fillStyle = 'rgba(214,172,118,0.55)';
        g.beginPath();
        g.moveTo(x, y + 7); g.lineTo(x + 23, y + 19); g.lineTo(x, y + 16); g.lineTo(x - 23, y + 19);
        g.closePath(); g.fill();
        g.fillStyle = 'rgba(40,25,12,0.5)';
        g.beginPath();
        g.moveTo(x - 23, y + 19); g.lineTo(x, y + 31); g.lineTo(x + 23, y + 19); g.lineTo(x, y + 23);
        g.closePath(); g.fill();
      }
    }
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(50,30,14,0.25)' : 'rgba(205,164,112,0.20)';
      g.fillRect(rand() * s, rand() * s, 2, 7);
    }
  }, 2, 2, true);
  const palmBarkN = typeof normalTextureFromHeight === 'function'
    ? normalTextureFromHeight(128, (u, v) => {
        const ring = Math.sin(v * Math.PI * 16) * 0.5;
        const diag = Math.sin((u * 6 + v * 8) * Math.PI * 2) * 0.25;
        return ring + diag;
      }, 2.2)
    : null;
  if (palmBarkN) { palmBarkN.wrapS = palmBarkN.wrapT = THREE.RepeatWrapping; palmBarkN.repeat.set(2, 2); }

  // 2. Woven burlap fabric for sandbags + normal map
  const burlap = make(128, (g, s) => {
    g.fillStyle = '#c9a36a'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 4) {
      g.fillStyle = (y % 8 === 0) ? 'rgba(138,100,52,0.24)' : 'rgba(232,202,150,0.20)';
      g.fillRect(0, y, s, 2);
    }
    for (let x = 0; x < s; x += 4) {
      g.fillStyle = (x % 8 === 0) ? 'rgba(126,90,44,0.22)' : 'rgba(240,214,168,0.16)';
      g.fillRect(x, 0, 2, s);
    }
    for (let i = 0; i < 360; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(104,72,34,0.20)' : 'rgba(245,222,178,0.20)';
      g.fillRect(rand() * s, rand() * s, 2, 2);
    }
  }, 3, 3, true);
  const burlapN = typeof normalTextureFromHeight === 'function'
    ? normalTextureFromHeight(128, (u, v) => Math.sin(u * Math.PI * 64) * 0.5 + Math.sin(v * Math.PI * 64) * 0.5, 1.8)
    : null;
  if (burlapN) { burlapN.wrapS = burlapN.wrapT = THREE.RepeatWrapping; burlapN.repeat.set(3, 3); }

  // 3. Wood-plank crate texture
  const crateWood = make(128, (g, s) => {
    g.fillStyle = '#9b6b3b'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) {
      g.fillStyle = (y % 64 === 0) ? 'rgba(176,128,76,0.22)' : 'rgba(116,74,38,0.18)';
      g.fillRect(0, y, s, 30);
      g.fillStyle = 'rgba(48,28,12,0.55)';
      g.fillRect(0, y + 30, s, 2);
    }
    for (let i = 0; i < 70; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(72,44,20,0.16)' : 'rgba(205,158,104,0.14)';
      g.fillRect(0, rand() * s, s, 1.2);
    }
    g.strokeStyle = 'rgba(54,32,14,0.65)'; g.lineWidth = 6;
    g.strokeRect(3, 3, s - 6, s - 6);
  }, 1, 1, true);

  // 4. Weathered painted metal for barrels & carts
  const drumMetal = make(128, (g, s) => {
    g.fillStyle = '#d8dde3'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 240; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.10)';
      g.fillRect(rand() * s, rand() * s, 3 + rand() * 14, 1.5);
    }
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(0, s * 0.44, s, s * 0.12);
  }, 1, 1, true);

  // 5. Ribbed saguaro cactus skin with spine dots
  const cactusSkin = make(128, (g, s) => {
    g.fillStyle = '#2d7a36'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) {
      g.fillStyle = 'rgba(22,66,26,0.45)'; g.fillRect(x, 0, 5, s);
      g.fillStyle = 'rgba(92,172,82,0.32)'; g.fillRect(x + 6, 0, 5, s);
      for (let y = 6; y < s; y += 16) {
        g.fillStyle = '#e7dec2';
        g.fillRect(x + 8, y, 2, 2);
      }
    }
  }, 2, 2, true);

  // 6. Terracotta clay pot texture
  const terracotta = make(128, (g, s) => {
    g.fillStyle = '#b46230'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 380; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(84,40,16,0.18)' : 'rgba(214,142,92,0.16)';
      g.fillRect(rand() * s, rand() * s, 2, 2);
    }
    g.fillStyle = 'rgba(226,188,150,0.15)';
    g.fillRect(0, s * 0.72, s, s * 0.12);
  }, 2, 1, true);

  // 7. Layered desert sandstone texture + normal map for lot rocks
  const stone = make(128, (g, s) => {
    g.fillStyle = '#9c7856'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 14) {
      g.fillStyle = (y % 28 === 0) ? 'rgba(68,46,28,0.22)' : 'rgba(204,166,120,0.20)';
      g.fillRect(0, y, s, 6 + (y % 5));
    }
    for (let i = 0; i < 420; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(54,36,20,0.22)' : 'rgba(222,190,148,0.22)';
      g.fillRect(rand() * s, rand() * s, 2, 2);
    }
  }, 2, 2, true);
  const stoneN = typeof normalTextureFromHeight === 'function'
    ? normalTextureFromHeight(128, (u, v) => Math.sin(v * Math.PI * 12) * 0.4 + Math.sin(u * Math.PI * 8 + v * 5) * 0.25, 2.4)
    : null;
  if (stoneN) { stoneN.wrapS = stoneN.wrapT = THREE.RepeatWrapping; stoneN.repeat.set(2, 2); }

  // 8. Woven fabric pennant texture for zone flags
  const flagCloth = make(128, (g, s) => {
    g.fillStyle = '#f8f8f8'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 4) {
      g.fillStyle = (y % 8 === 0) ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)';
      g.fillRect(0, y, s, 2);
    }
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, 0, s, 8); g.fillRect(0, s - 8, s, 8);
    g.fillRect(0, 0, 12, s);
  }, 1, 1, true);

  _propTex = { palmBark, palmBarkN, burlap, burlapN, crateWood, drumMetal, cactusSkin, terracotta, stone, stoneN, flagCloth };
  return _propTex;
}
function palmFrondTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  // 64 narrow, curved, tapered leaflets per frond with per-leaflet green
  // variation and a darker base -> sunlit tip gradient, like a real date
  // palm pinnate leaf. Drawn in near-white greens; material colour tints.
  for (let i = 0; i < 64; i++) {
    const t = 0.02 + (i / 64) * 0.97;
    const x = t * 512;
    const len = 112 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.68) + 6;
    for (const sd of [-1, 1]) {
      const bend = len * (0.34 + 0.10 * Math.sin(i * 2.7));
      const ex = x + bend, ey = 128 + sd * len * 0.94;
      const mx = x + bend * 0.42, my = 128 + sd * len * 0.55;
      const w = 3.4 * (1 - t * 0.45);
      const grad = g.createLinearGradient(x, 128, ex, ey);
      grad.addColorStop(0, i % 3 ? '#b9c9a8' : '#a8bd94');
      grad.addColorStop(0.55, '#eef3e2');
      grad.addColorStop(1, '#ffffff');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x - w, 128);
      g.quadraticCurveTo(mx - w * 0.5, my, ex, ey);
      g.quadraticCurveTo(mx + w * 0.5, my, x + w, 128);
      g.closePath(); g.fill();
      // leaflet centre crease
      g.strokeStyle = 'rgba(90,110,70,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, 128);
      g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
    }
  }
  // Tapered midrib (rachis), woody at the base, green at the tip.
  const rib = g.createLinearGradient(0, 0, 512, 0);
  rib.addColorStop(0, '#cbb98d'); rib.addColorStop(0.35, '#d9dcb4');
  rib.addColorStop(1, '#eef0d8');
  g.fillStyle = rib;
  g.beginPath();
  g.moveTo(0, 121); g.lineTo(512, 126.8); g.lineTo(512, 129.2); g.lineTo(0, 135);
  g.closePath(); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
  return tex;
}
function ensurePalmAssets() {
  if (palmAssets) return palmAssets;
  const frondTex = palmFrondTexture();
  const pt = propTextures();
  // Gracefully arched frond: rises out of the crown then curves downward
  // toward the tip with a V-folded rib so palms read crisp and organic.
  const leaf = new THREE.PlaneGeometry(3.1, 1.22, 18, 4);
  leaf.rotateX(-Math.PI / 2); // lie flat: length X, width Z, normal +Y
  leaf.translate(1.55, 0, 0);
  const pos = leaf.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) / 3.1;
    const z = pos.getZ(i);
    // Arch up out of the crown, droop at the tip, V-fold along the rib,
    // and a slight lengthwise twist so no two silhouettes read flat.
    pos.setY(i, 0.78 * Math.sin(Math.PI * Math.pow(t, 0.8)) - 0.62 * t * t * t
      - Math.abs(z) * (0.34 - 0.16 * t) + z * 0.10 * Math.sin(t * 4.2));
  }
  leaf.computeVertexNormals();
  const leafMat = hex => addPalmSway(std({
    color: hex, map: frondTex, alphaTest: 0.38,
    side: THREE.DoubleSide, roughness: 0.78
  }), 'palm-sway-v1');
  palmAssets = {
    // 6 curved trunk segments, tapering gracefully toward the crown
    segments: [0, 1, 2, 3, 4, 5, 6, 7].map(i => {
      const geo = new THREE.CylinderGeometry(
        0.265 - 0.014 * (i + 1), 0.285 - 0.014 * i, 0.56, 14, 3);
      // Ringed date-palm trunk: bulge each old leaf-base ring.
      const pp = geo.attributes.position;
      for (let v = 0; v < pp.count; v++) {
        const y = pp.getY(v);
        const ring = 1 + 0.038 * Math.sin((y + 0.28) * Math.PI * 7.2);
        pp.setX(v, pp.getX(v) * ring); pp.setZ(v, pp.getZ(v) * ring);
      }
      geo.computeVertexNormals();
      return geo;
    }),
    leaf,
    nut: new THREE.SphereGeometry(1, 8, 6),
    // Tapered fibrous crown base (no ball): trunk narrows into the crown.
    crownBase: new THREE.CylinderGeometry(0.13, 0.24, 0.62, 14, 3),
    frondBase: new THREE.CylinderGeometry(0.028, 0.055, 0.42, 7),
    trunkMat: addPalmSway(std({
      color: 0xffffff, map: pt.palmBark,
      normalMap: pt.palmBarkN, normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.95
    }), 'palm-sway-v1'),
    leafLightMat: leafMat(0x74b544),
    leafDarkMat: leafMat(0x447f2c),
    dryMat: leafMat(0xa8843e),
    nutMat: addPalmSway(std({ color: 0xa85a1c, roughness: 0.62 }),
      'palm-sway-v1'),
    // Shadow pass: same sway, fronds keep their alpha-tested shape.
    depthMat: addPalmSway(new THREE.MeshDepthMaterial(
      { depthPacking: THREE.RGBADepthPacking }), 'palm-sway-depth-v1'),
    leafDepthMat: addPalmSway(new THREE.MeshDepthMaterial(
      { depthPacking: THREE.RGBADepthPacking, map: frondTex,
        alphaTest: 0.38 }), 'palm-sway-depth-v1')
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
  // Palms outside the yard sit directly on the desert dune surface (slightly
  // socketed so trunks never float on steep slopes and never bury underground).
  const outside = typeof backdropDist === 'function' && backdropDist(x, z) > 0.4;
  const baseY = outside && typeof backdropHeightAt === 'function'
    ? Math.min(
        backdropHeightAt(x, z),
        backdropHeightAt(x - 0.45 * s, z), backdropHeightAt(x + 0.45 * s, z),
        backdropHeightAt(x, z - 0.45 * s), backdropHeightAt(x, z + 0.45 * s)
      ) - 0.22 * s : -0.04;
  const palmM = new THREE.Matrix4().compose(
    new THREE.Vector3(x, baseY, z), new THREE.Quaternion(),
    new THREE.Vector3(s, s, s));
  const swayPhase = palmHash(x, z, 50) * Math.PI * 2;
  const put = (list, geo, localM) => {
    const g = geo.clone().applyMatrix4(palmM.clone().multiply(localM));
    const n = g.attributes.position.count;
    const palm = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      palm[i * 4] = x; palm[i * 4 + 1] = baseY; palm[i * 4 + 2] = z; palm[i * 4 + 3] = swayPhase;
    }
    g.setAttribute('aPalm', new THREE.BufferAttribute(palm, 4));
    list.push(g);
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // Trunk: 6 segments curving naturally toward a per-palm lean direction.
  const leanA = palmHash(x, z, 1) * Math.PI * 2;
  const leanPer = (3.2 + palmHash(x, z, 2) * 1.8) * Math.PI / 180;
  const base = new THREE.Vector3(0, 0, 0), dir = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    const tilt = leanPer * (i + 1);
    dir.set(Math.sin(tilt) * Math.cos(leanA), Math.cos(tilt),
      Math.sin(tilt) * Math.sin(leanA));
    const centre = base.clone().addScaledVector(dir, 0.28);
    q.setFromUnitVectors(up, dir);
    put(palmGeos.trunk, a.segments[i],
      m4.compose(centre, q, new THREE.Vector3(1, 1, 1)));
    base.addScaledVector(dir, 0.50);
  }
  const phase0 = palmHash(x, z, 3) * Math.PI * 2;
  const crown = base.clone().addScaledVector(dir, 0.08);
  // Tapered fibrous crown base the fronds grow out of — a smooth
  // continuation of the trunk, never a ball.
  q.setFromUnitVectors(up, dir);
  put(palmGeos.trunk, a.crownBase, m4.compose(
    crown.clone().addScaledVector(dir, 0.10), q, new THREE.Vector3(1, 1, 1)));
  // Angled frond-base stubs ringing the crown, like cut leaf bases.
  for (let i = 0; i < 10; i++) {
    const sa = phase0 + (i / 10) * Math.PI * 2;
    const sd = new THREE.Vector3(Math.cos(sa) * 0.72, 0.70, Math.sin(sa) * 0.72).normalize();
    const sp = crown.clone().addScaledVector(sd, 0.20); sp.y += 0.16;
    q.setFromUnitVectors(up, sd);
    put(palmGeos.trunk, a.frondBase, m4.compose(sp, q, new THREE.Vector3(1, 1, 1)));
  }
  // Root flare where the trunk meets the sand.
  put(palmGeos.trunk, a.crownBase, m4.compose(
    new THREE.Vector3(0, 0.10, 0), new THREE.Quaternion(),
    new THREE.Vector3(1.45, 0.55, 1.45)));
  // Crown: 16 fronds in three tiers — upright spears, horizontal
  // mid-tier, drooping lower tier — plus a skirt of dry hanging fronds.
  const phase = palmHash(x, z, 3) * Math.PI * 2;
  for (let i = 0; i < 16; i++) {
    const tier = i % 3;
    const yaw = phase + (i / 16) * Math.PI * 2 + (palmHash(x, z, 5 + i) - 0.5) * 0.22;
    const pitch = [0.42, 0.10, -0.28][tier]
      + (palmHash(x, z, 10 + i) - 0.5) * 0.12;
    q.setFromEuler(new THREE.Euler(0, yaw, pitch, 'YZX'));
    const ls = [0.82, 1.0, 1.06][tier] * (0.92 + palmHash(x, z, 20 + i) * 0.16);
    put(tier === 2 ? palmGeos.leafDark : palmGeos.leafLight, a.leaf,
      m4.compose(crown, q, new THREE.Vector3(ls, 1, ls)));
  }
  for (let i = 0; i < 6; i++) {
    const yaw = phase + 0.4 + (i / 6) * Math.PI * 2;
    q.setFromEuler(new THREE.Euler(0, yaw, -0.95 - palmHash(x, z, 60 + i) * 0.25, 'YZX'));
    put(palmGeos.dry, a.leaf, m4.compose(
      crown.clone().add(new THREE.Vector3(0, -0.14, 0)), q,
      new THREE.Vector3(0.62, 1, 0.62)));
  }
  // Two hanging date clusters: many small elongated ripe dates on a
  // short stem — no big brown balls. Plus small stones at the base.
  for (let ci = 0; ci < 2; ci++) {
    const ca = phase + 0.9 + ci * 2.6;
    const top = crown.clone();
    top.x += Math.cos(ca) * 0.24; top.z += Math.sin(ca) * 0.24; top.y -= 0.22;
    for (let di = 0; di < 30; di++) {
      const row = Math.floor(di / 6), col = di % 6;
      const da = col * 1.047 + row * 0.5;
      const dr = 0.055 + row * 0.012;
      const dp = top.clone();
      dp.x += Math.cos(da) * dr; dp.z += Math.sin(da) * dr;
      dp.y -= 0.05 + row * 0.085;
      put(palmGeos.nut, a.nut, m4.compose(dp, new THREE.Quaternion(),
        new THREE.Vector3(0.034, 0.056, 0.034)));
    }
  }
  for (let i = 0; i < 3; i++) {
    const ra = leanA + i * 2.2 + 0.6, rr = 0.36 + palmHash(x, z, 30 + i) * 0.14;
    const rp = new THREE.Vector3(Math.cos(ra) * rr, 0.045, Math.sin(ra) * rr);
    const rs = 0.11 + palmHash(x, z, 40 + i) * 0.07;
    put(palmGeos.trunk, a.nut, m4.compose(rp, new THREE.Quaternion(),
      new THREE.Vector3(rs, rs * 0.55, rs)));
  }
  if (!outside) colliders.push({ x, z, r: 0.5, decor: true });
}
/* Merge every collected palm into one mesh per material under the
   decor group, so stage rebuilds remove them with the rest. */
function buildMergedPalms() {
  const a = ensurePalmAssets();
  const parts = [
    [palmGeos.trunk, a.trunkMat, a.depthMat],
    [palmGeos.leafLight, a.leafLightMat, a.leafDepthMat],
    [palmGeos.leafDark, a.leafDarkMat, a.leafDepthMat],
    [palmGeos.dry, a.dryMat, a.leafDepthMat],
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
  const pt = propTextures();
  const yellow = std({ color: 0xf7c40a, map: pt.drumMetal, roughness: 0.46, metalness: 0.35 }); // palette hopper yellow
  const grey = std({ color: 0x6b7280, map: pt.drumMetal, roughness: 0.50, metalness: 0.58 });
  const dark = std({ color: 0x1f2937, roughness: 0.65, metalness: 0.35 });
  const chrome = std({ color: 0xd1d5db, roughness: 0.25, metalness: 0.82 });
  // tank body + corner armor pillars + rivet accents
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.0, 2.3), yellow);
  body.position.y = 1.45; body.castShadow = true; body.receiveShadow = true; g.add(body);
  [[-1.48, -1.13], [1.48, -1.13], [-1.48, 1.13], [1.48, 1.13]].forEach(([cx, cz]) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.04, 0.16), dark);
    col.position.set(cx, 1.45, cz); col.castShadow = true; g.add(col);
  });
  const band = new THREE.Mesh(new THREE.BoxGeometry(3.08, 0.22, 2.38), dark);
  band.position.y = 2.32; g.add(band);
  // side inspection ladder + pressure gauge on the east flank
  [-0.24, 0.24].forEach(lz => {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 6), dark);
    rail.position.set(1.56, 1.85, lz); g.add(rail);
  });
  for (let r = 0; r < 6; r++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.48, 6), chrome);
    rung.rotation.x = Math.PI / 2; rung.position.set(1.56, 0.75 + r * 0.42, 0); g.add(rung);
  }
  const gaugeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 14), chrome);
  gaugeBody.rotation.z = Math.PI / 2; gaugeBody.position.set(-1.54, 1.85, 0.45); g.add(gaugeBody);
  const gaugeFace = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14),
    new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  gaugeFace.rotation.y = -Math.PI / 2; gaugeFace.position.set(-1.585, 1.85, 0.45); g.add(gaugeFace);
  // hazard skirt (4.4): striped band along the bottom, reads from 15 m
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.5, 2.36),
    std({ map: hazardTexture(), roughness: 0.7 }));
  skirt.position.y = 0.35; skirt.castShadow = true; g.add(skirt);
  // open funnel: truncated cone shell, dark mouth disc, grate bars, rim bolts
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 0.55, 1.15, 4, 1, true),
    std({ color: 0xb9bec4, map: pt.drumMetal, roughness: 0.42, metalness: 0.62, side: THREE.DoubleSide }));
  funnel.position.y = 3.0; funnel.rotation.y = Math.PI / 4; funnel.castShadow = true; g.add(funnel);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 1.25), dark);
  collar.position.y = 2.48; g.add(collar);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(1.18, 4),
    new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
  mouth.rotation.x = -Math.PI / 2; mouth.rotation.z = Math.PI / 4;
  mouth.position.y = 3.52; g.add(mouth);
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.3 - Math.abs(i) * 0.42, 0.05, 0.09), dark);
    bar.position.set(0, 3.56, i * 0.42); g.add(bar);
  }
  const rim = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.16, 2.62),
    std({ color: 0xfff516, roughness: 0.42, metalness: 0.22 }));
  rim.position.y = 3.6; rim.castShadow = true; g.add(rim);
  for (const bx of [-1.18, 0, 1.18]) {
    for (const bz of [-1.18, 1.18]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 6), dark);
      bolt.position.set(bx, 3.69, bz); g.add(bolt);
    }
  }
  const rimHole = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 2.3),
    new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
  rimHole.position.y = 3.6; g.add(rimHole);
  // legs + reinforced chute with side wings
  [[-1.25, -0.9], [1.25, -0.9], [-1.25, 0.9], [1.25, 0.9]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.55, 0.26), dark);
    leg.position.set(lx, 0.27, lz); g.add(leg);
  });
  const chute = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.72), grey);
  chute.position.set(-0.85, 0.85, 1.3); chute.rotation.x = 0.35; chute.castShadow = true; g.add(chute);
  [-0.46, 0.46].forEach(wx => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 0.74), dark);
    wing.position.set(-0.85 + wx, 0.90, 1.3); wing.rotation.x = 0.35; g.add(wing);
  });
  // tank fill window (front): frame + sand level driven by updateHub()
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.5, 0.08), dark);
  winFrame.position.set(1.05, 1.35, 1.16); g.add(winFrame);
  const fill = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.34, 0.05),
    std({ color: 0xe8c37a, roughness: 0.95 }));
  fill.position.set(1.05, 0.68, 1.19); g.add(fill);
  hubState.tankFills = [fill];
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
  // Woven burlap sandbags stacked beside the chute (4.4): pinched necks,
  // rope ties, ruffled tops, and woven burlap texture instead of plain spheres.
  const ptSack = propTextures();
  const sackMat = std({
    color: 0xe6be82, map: ptSack.burlap,
    normalMap: ptSack.burlapN, normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.95
  });
  const ropeMat = std({ color: 0x6b4a2b, roughness: 0.92 });
  const sackGeo = new THREE.SphereGeometry(0.46, 14, 10);
  const sp = sackGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    let x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
    if (y < 0) y *= 0.56; // flatten bottom resting on the asphalt
    else y *= 1.04;
    const bulge = 1 + 0.06 * Math.sin(x * 11 + z * 9);
    sp.setXYZ(i, x * bulge, y, z * bulge);
  }
  sackGeo.computeVertexNormals();
  [[-2.2, 1.15, 0.25], [-1.45, 2.1, -0.5], [-2.35, 2.05, 1.1]].forEach(([sx, sz, ry]) => {
    const sack = new THREE.Group();
    const body = new THREE.Mesh(sackGeo, sackMat);
    body.scale.set(1.02, 0.82, 0.88);
    body.position.y = 0.26;
    body.castShadow = true; body.receiveShadow = true;
    sack.add(body);
    const neck = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 7, 14), ropeMat);
    neck.rotation.x = Math.PI / 2;
    neck.position.y = 0.63;
    sack.add(neck);
    const ruffle = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.09, 0.14, 10, 1, true),
      std({ color: 0xe6be82, map: ptSack.burlap, roughness: 0.95, side: THREE.DoubleSide }));
    ruffle.position.y = 0.70;
    ruffle.castShadow = true;
    sack.add(ruffle);
    sack.position.set(sx, 0, sz);
    sack.rotation.y = ry;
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
  /* Rear face (Ahmed): the hopper is on show from the sand side too, so the
     back repeats the front - the same tank window, scale, status lamp, navy
     plate and chute mirrored through the body - instead of a blank yellow
     slab with one oversized sign. */
  const winFrameB = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.5, 0.08), dark);
  winFrameB.position.set(1.05, 1.35, -1.16); g.add(winFrameB);
  const fillB = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.34, 0.05),
    std({ color: 0xe8c37a, roughness: 0.95 }));
  fillB.position.set(1.05, 0.68, -1.19); g.add(fillB);
  const scaleB = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), scale.material);
  scaleB.position.set(-0.55, 1.95, -1.16); scaleB.rotation.y = Math.PI; g.add(scaleB);
  const poleB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), dark);
  poleB.position.set(1.35, 2.75, -1.0); g.add(poleB);
  const lampB = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), hubState.lampMat);
  lampB.position.set(1.35, 3.18, -1.0); g.add(lampB);
  const plateB = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5), signMat);
  plateB.position.set(0.17, 1.08, -1.17); plateB.rotation.y = Math.PI; g.add(plateB);
  const chuteB = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.7), grey);
  chuteB.position.set(-0.85, 0.85, -1.3); chuteB.rotation.x = -0.35; g.add(chuteB);
  hubState.tankFills.push(fillB);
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

/* Additive suction cone + intake ring, parented to the nozzle tip and hidden
   by default (core.js fades it in while digging). Sized in model units so it
   scales with the tool. */
/* One intake look for every vacuum: a neutral, low-opacity funnel of the same
   size relative to the tool. The effect never borrows a tier's colour, so no
   cone can flare into a bright sheet over the pile. */
const SUCTION_COLOR = 0x9fb6c8, SUCTION_RADIUS = 0.085, SUCTION_LENGTH = 0.25;
function makeSuction(color, radius, length) {
  const group = new THREE.Group();
  group.visible = false;
  const r = radius || 0.1, len = length || 0.28;
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const coneMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.85, r * 0.1, 8, 28), ringMat);
  ring.rotation.x = Math.PI / 2; // encircles the +y nozzle axis
  ring.renderOrder = 6;
  group.add(ring);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.9, r * 0.8, len, 20, 1, true), coneMat);
  cone.position.y = len * 0.5; // opens out along +y, away from the nozzle
  cone.renderOrder = 5;
  group.add(cone);
  return { group, ring, cone, ringMat, coneMat };
}

/* Set a built vacuum's sand fill (0..1): every tank fill mesh is anchored at
   its bottom and squashes/stretches on y, so the sand level rises with load. */
function setToolFill(built, frac) {
  if (!built || !built.tankFills) return;
  const f = Math.max(0, Math.min(1, frac));
  for (const t of built.tankFills) {
    t.mesh.visible = f > 0.004;
    t.mesh.scale.y = Math.max(0.001, f);
  }
}

/* World-space points on the held tool (after the camera-attached rig has been
   posed this frame): the nozzle tip for suction/pour streams and the tank
   window for the catch stream. Fall back to the camera origin if no rig. */
const _toolWorldTmp = new THREE.Vector3();
/* World position of the held tool's blade rim (dig tools), the point the
   pour stream starts from. Falls back to false for a vacuum, which pours
   from its nozzle instead. */
const _pourEdge = new THREE.Vector3();
function toolPourEdgeWorld(out) {
  if (!toolRig || toolRig.kind === 'vacuum' || !toolRig.built || !toolRig.pourEdge) return false;
  _pourEdge.copy(toolRig.pourEdge);
  toolRig.built.group.localToWorld(_pourEdge);
  out.copy(_pourEdge);
  return true;
}
function toolNozzleWorld(out) {
  const v = out || _toolWorldTmp;
  if (toolRig && toolRig.built && toolRig.built.nozzle) return toolRig.built.nozzle.getWorldPosition(v);
  if (handTool) return handTool.getWorldPosition(v);
  return v.set(0, 0, 0);
}
function toolTankWorld(out) {
  const v = out || _toolWorldTmp;
  if (toolRig && toolRig.built && toolRig.built.tank) return toolRig.built.tank.getWorldPosition(v);
  return toolNozzleWorld(v);
}
function toolCatchWorld(out) {
  const v = out || _toolWorldTmp;
  if (typeof sandMound !== 'undefined' && sandMound) {
    if (typeof handTool !== 'undefined' && handTool) handTool.updateMatrixWorld(true);
    return sandMound.getWorldPosition(v);
  }
  return toolNozzleWorld(v);
}

/* Free geometries/materials of a discarded tool model (called on re-equip). */
function disposeObject(obj) {
  if (!obj) return;
  obj.traverse(o => {
    if (o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.map && typeof m.map.dispose === 'function') { try { m.map.dispose(); } catch (e) {} }
        try { m.dispose(); } catch (e) {}
      }
    }
  });
  alertMarkers.push(makeFloatingAlertMarker({
    x: terminalPos.x, y: 4.35, z: terminalPos.z,
    coreColor: 0xfde047, emissive: 0xf59e0b, ringColor: 0x38bdf8, glowHex: '#fbbf24',
    check: () => typeof shopAffordableTabs === 'function' && shopAffordableTabs().any
  }));
}

function buildToolModel(id) {
  const g = new THREE.Group();
  const M = (color, rough, metal) => std({
    color, roughness: rough == null ? 0.5 : rough,
    metalness: metal == null ? 0.15 : metal });
  const silver = M(0xb9c4d0, 0.45, 0.35), steel = M(0xc0c8d0, 0.35, 0.6);
  const darkSteel = M(0x5b6672, 0.45, 0.6), wood = M(0x8a5f36, 0.85, 0);
  const black = M(0x23272e, 0.6, 0.2);
  const rubber = M(0x14181f, 0.88, 0.05);
  const chrome = M(0xdfe6ee, 0.22, 0.85);
  const whiteMat = M(0xf0f9ff, 0.35, 0.2);
  const sandFillMat = (col) => std({ color: col == null ? 0xecac4c : col,
    roughness: 0.85, metalness: 0.05, emissive: 0x8a4b12, emissiveIntensity: 0.35 });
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
  /* ---------- vacuum rig parts (tanks, rotors, glows, hoses) ---------- */
  const tankFills = [], spinners = [], glows = [];
  let nozzlePos = null, tankPoint = null;
  /* Mesh add into a spinner group (same signature as part, different parent). */
  function sm(grp, geo, mat, px, py, pz, rx, ry, rz, sx, sy, sz) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px || 0, py || 0, pz || 0);
    m.rotation.set(rx || 0, ry || 0, rz || 0);
    if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz);
    grp.add(m); return m;
  }
  /* Spinning assembly: a group pivoted at (x,y,z) with a base tilt (rx,ry,rz);
     core.js adds dt*speed to the group's y rotation, so build the rotor in
     its local xz plane (rx = Math.PI/2 turns it to face the +z camera). */
  function addSpinner(x, y, z, rx, ry, rz, speed, build) {
    const grp = new THREE.Group();
    grp.position.set(x, y, z); grp.rotation.set(rx || 0, ry || 0, rz || 0);
    build(grp);
    g.add(grp);
    spinners.push({ o: grp, s: speed == null ? 5 : speed });
    return grp;
  }
  function fanBlades(grp, r, n, mat, hubMat, hubH) {
    sm(grp, cyl(0.016, 0.016, hubH || 0.03, 10), hubMat || mat, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n;
      sm(grp, box(r * 0.94, 0.01, Math.max(0.018, r * 0.46)), mat,
        Math.cos(a) * r * 0.52, 0, -Math.sin(a) * r * 0.52, 0.32, a, 0);
    }
  }
  function gear(grp, r, n, mat, hubMat) {
    sm(grp, cyl(r, r, 0.026, 12), mat, 0, 0, 0);
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n;
      sm(grp, box(r * 0.42, 0.028, r * 0.34), mat,
        Math.cos(a) * r * 1.02, 0, -Math.sin(a) * r * 1.02, 0, a, 0);
    }
    sm(grp, cyl(r * 0.36, r * 0.36, 0.034, 10), hubMat || mat, 0, 0, 0);
  }
  /* Glass tank window bolted onto the tank's +z face: dark frame, bright
     sand fill that rises with the load (bottom-anchored, scale.y = frac),
     glass sheen and frame bars so the level reads from the gameplay angle. */
  function windowTank(w, h, x, yb, z, fillCol, frameCol) {
    const tg = new THREE.Group();
    tg.position.set(x, yb, z); g.add(tg);
    const frameMat = M(frameCol == null ? 0x1f2937 : frameCol, 0.5, 0.5);
    const back = new THREE.Mesh(box(w + 0.035, h + 0.035, 0.02), frameMat);
    back.position.set(0, h / 2, -0.008); tg.add(back);
    const inner = new THREE.Mesh(box(w - 0.02, h - 0.02, 0.008), M(0x0b1220, 0.9, 0));
    inner.position.set(0, h / 2, 0.006); tg.add(inner);
    const fh = h - 0.03;
    const geo = box(w - 0.038, fh, 0.012); geo.translate(0, fh / 2, 0);
    const fill = new THREE.Mesh(geo, sandFillMat(fillCol));
    fill.position.set(0, 0.015, 0.012); tg.add(fill);
    tankFills.push({ mesh: fill });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.015, h + 0.015),
      new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.15, depthWrite: false }));
    glass.position.set(0, h / 2, 0.026); tg.add(glass);
    for (const sy of [-1, 1]) {
      const bar = new THREE.Mesh(box(w + 0.055, 0.018, 0.036), frameMat);
      bar.position.set(0, h / 2 + sy * (h / 2 + 0.002), 0.012); tg.add(bar);
    }
    for (const sx of [-1, 1]) {
      const bar = new THREE.Mesh(box(0.018, h + 0.02, 0.036), frameMat);
      bar.position.set(sx * (w / 2 + 0.006), h / 2, 0.012); tg.add(bar);
    }
    if (!tankPoint) tankPoint = [x, yb + h * 0.55, z];
    return fill;
  }
  /* Round glass sight-tube tank (twin-tank rigs): dark caps, bright sand
     fill rising from the bottom, see-through glass sleeve and four ribs. */
  function tubeTank(r, h, x, yb, z, capCol, fillCol) {
    const tg = new THREE.Group();
    tg.position.set(x, yb, z); g.add(tg);
    const capMat = M(capCol == null ? 0x1f2937 : capCol, 0.45, 0.55);
    const base = new THREE.Mesh(cyl(r + 0.012, r + 0.022, 0.03, 16), capMat);
    base.position.set(0, 0.015, 0); tg.add(base);
    const cap = new THREE.Mesh(cyl(r + 0.022, r + 0.012, 0.03, 16), capMat);
    cap.position.set(0, h - 0.015, 0); tg.add(cap);
    const fh = h - 0.07;
    const geo = cyl(r * 0.86, r * 0.86, fh, 16); geo.translate(0, fh / 2, 0);
    const fill = new THREE.Mesh(geo, sandFillMat(fillCol));
    fill.position.set(0, 0.035, 0); tg.add(fill);
    tankFills.push({ mesh: fill });
    const glass = new THREE.Mesh(cyl(r, r, h - 0.06, 16),
      new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.16, depthWrite: false }));
    glass.position.set(0, h / 2, 0); tg.add(glass);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const rib = new THREE.Mesh(box(0.012, h - 0.055, 0.012), capMat);
      rib.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r); tg.add(rib);
    }
    if (!tankPoint) tankPoint = [x, yb + h * 0.55, z];
    return fill;
  }
  /* Glow accent: registers its own material for the pulsing emissive. */
  function glowPart(geo, color, emissive, base, x, y, z, rx, ry, rz, sx, sy, sz) {
    const mat = std({ color, emissive, emissiveIntensity: base == null ? 1.2 : base,
      roughness: 0.4, metalness: 0.2 });
    const m = part(geo, mat, x, y, z, rx, ry, rz, sx, sy, sz);
    glows.push({ mat, base: mat.emissiveIntensity });
    return m;
  }
  /* Flexible ribbed hose through an array of [x,y,z] points (Catmull-Rom). */
  function hose(points, r, mat, ribMat, segs) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2])));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, segs || 22, r, 8, false), mat);
    g.add(tube);
    if (ribMat) {
      const n = 7;
      for (let i = 1; i <= n; i++) {
        const p = curve.getPoint(i / (n + 1));
        const t = curve.getTangent(i / (n + 1));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.08, r * 0.16, 6, 12), ribMat);
        ring.position.copy(p);
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), t);
        g.add(ring);
      }
    }
    return tube;
  }
  /* ---------- dig-tool craft helpers (wood grain, lathes, forged blades) ---------- */
  /* Procedural wood-grain material: long wavy streaks along the handle. */
  function woodMat(base, dark, light, rough) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = base; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) {
      const gx = Math.random() * 128, amp = 1 + Math.random() * 3.5, ph = Math.random() * 6.3;
      x.strokeStyle = Math.random() < 0.6 ? dark : light;
      x.globalAlpha = 0.08 + Math.random() * 0.22;
      x.lineWidth = 0.5 + Math.random() * 1.7;
      x.beginPath();
      for (let y = 0; y <= 128; y += 8) {
        const xx = gx + Math.sin(y * 0.05 + ph) * amp;
        if (y === 0) x.moveTo(xx, y); else x.lineTo(xx, y);
      }
      x.stroke();
    }
    x.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return std({ map: tex, roughness: rough == null ? 0.62 : rough, metalness: 0.03 });
  }
  /* Lathe profile helper: [[radius, y], ...] -> LatheGeometry. */
  function lathe(pts, seg) {
    return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(0.0001, p[0]), p[1])), seg || 18);
  }
  /* Smooth parametric sheet: fn(u, v) -> [x, y, z], u across [-1, 1], v along [0, 1].
     Used for genuinely dished blades and the wide scoop trough. */
  function sheet(nu, nv, fn, mat) {
    const pos = [], idx = [], row = nu + 1;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      for (let i = 0; i <= nu; i++) {
        const p = fn(i / nu * 2 - 1, v);
        pos.push(p[0], p[1], p[2]);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    g.add(m); return m;
  }
  /* Small dome rivet facing +z. */
  function rivet(x, y, z, mat, r) {
    return part(new THREE.SphereGeometry(r || 0.0075, 8, 6), mat, x, y, z, 0, 0, 0, 1, 1, 0.55);
  }
  /* Rolled edge / rim tube hugging a [x,y,z] chain. */
  function rim(pts, r, mat, segs) { return hose(pts, r, mat, null, segs); }
  let moundPos = [0, 0.42, 0.035], moundBase = [1.1, 1.8, 0.5];

  if (id === 'spoon') {
    // Soup Spoon, rebuilt from scratch: a real steel soup spoon — deep
    // oval bowl turned to the +z working face with a polished rolled
    // rim and an engraved inner contour, slim curved steel neck swept
    // up to the bowl's rear, brass bolster with two rings, and a
    // flattened walnut handle finished with a brass pommel.
    const bowlSteel = std({ color: 0xc3ccd6, roughness: 0.28, metalness: 0.72, side: THREE.DoubleSide });
    const bowlInner = std({ color: 0x7f8d9c, roughness: 0.5, metalness: 0.45, side: THREE.BackSide });
    const brass = M(0xd9a441, 0.32, 0.78);
    const brassLight = M(0xf0c060, 0.25, 0.82);
    const bowlPts = [[0.002, -0.062], [0.03, -0.0595], [0.055, -0.05], [0.075, -0.033],
      [0.086, -0.014], [0.091, 0.0]];
    const bx = 0.8, by = 1.36, bowlY = 0.36, bowlZ = 0.012;
    part(lathe(bowlPts, 30), bowlSteel, 0, bowlY, bowlZ, Math.PI / 2, 0, 0, bx, 1, by);
    part(lathe(bowlPts, 30), bowlInner, 0, bowlY, bowlZ + 0.004, Math.PI / 2, 0, 0, bx * 0.91, 0.9, by * 0.91);
    // polished rolled rim around the oval mouth + engraved inner contour
    part(new THREE.TorusGeometry(0.091, 0.0085, 10, 44), M(0xe9eef3, 0.16, 0.88),
      0, bowlY, bowlZ, 0, 0, 0, bx, by, 1);
    // slim neck sweeping from the bolster up to the bowl's rear shell
    hose([[0, 0.05, -0.003], [0, 0.1, -0.012], [0, 0.16, -0.026], [0, 0.22, -0.038],
      [0, 0.275, -0.04], [0, 0.3, -0.038]], 0.0155, bowlSteel);
    // bowl collar where the neck meets the shell + twin brass rivets
    part(new THREE.SphereGeometry(0.021, 12, 10), bowlSteel, 0, 0.288, -0.036, 0, 0, 0, 1, 1.3, 0.7);
    part(new THREE.TorusGeometry(0.017, 0.0036, 8, 18), brassLight, 0, 0.272, -0.038, Math.PI / 2 - 0.15, 0, 0);
    rivet(-0.013, 0.288, -0.042, brassLight, 0.0045);
    rivet(0.013, 0.288, -0.042, brassLight, 0.0045);
    // polished inner highlight ring & brass bolster with twin rings + front crest stud
    part(cyl(0.019, 0.023, 0.07, 16), brass, 0, 0.058, -0.004, -0.22, 0, 0);
    part(new THREE.TorusGeometry(0.0195, 0.0045, 8, 20), brassLight, 0, 0.0307, 0.0021, Math.PI / 2 + 0.22, 0, 0);
    part(new THREE.TorusGeometry(0.021, 0.0045, 8, 20), brass, 0, 0.086, -0.0106, Math.PI / 2 + 0.22, 0, 0);
    rivet(0, 0.058, 0.017, brassLight, 0.006);
    // flattened walnut handle with wood grain, twin brass collars and pommel bezel
    const walnut = woodMat('#6f4526', '#3c2210', '#a87344', 0.55);
    const handlePts = [[0.015, 0.095], [0.02, 0.07], [0.025, 0.02], [0.031, -0.06],
      [0.036, -0.15], [0.038, -0.22], [0.034, -0.275], [0.025, -0.315],
      [0.014, -0.335], [0.002, -0.34]];
    part(lathe(handlePts, 20), walnut, 0, 0, 0, 0, 0, 0, 0.95, 1, 0.62);
    // smooth rounded brass pommel cap, flush with the handle end
    part(new THREE.SphereGeometry(0.016, 14, 10), brass, 0, -0.336, 0, 0, 0, 0, 0.9, 0.75, 0.58);
    moundPos = [0, bowlY, 0.012]; moundBase = [1.25, 1.85, 0.62];
  } else if (id === 'trowel') {
    // Garden Trowel, rebuilt from scratch: emerald teardrop grip with
    // end rings and a leather lanyard loop, steel ferrule and collar,
    // cranked neck swept into a forged socket, and a dished pointed
    // blade built as a parametric sheet with a pressed spine rib and
    // a chrome rim hugging the full outline.
    const emerald = std({ color: 0x147a5b, roughness: 0.42, metalness: 0.08 });
    const emeraldDark = std({ color: 0x0d5640, roughness: 0.55, metalness: 0.05 });
    const steelB = M(0xc4cdd7, 0.3, 0.74);
    const steelL = M(0xe6edf3, 0.2, 0.84);
    const leatherT = M(0x6b4a2c, 0.8, 0.05);
    // emerald grip: teardrop lathe, slightly flattened, with dark grip ribs & guard
    const gripPts = [[0.002, -0.34], [0.016, -0.332], [0.024, -0.3], [0.029, -0.24],
      [0.031, -0.15], [0.029, -0.07], [0.023, -0.01], [0.018, 0.02]];
    part(lathe(gripPts, 20), emerald, 0, 0, 0, 0, 0, 0, 1, 1, 0.74);
    for (const gy of [-0.315, -0.255, -0.195, -0.135, -0.075]) {
      part(new THREE.TorusGeometry(gy < -0.28 ? 0.024 : 0.0295, 0.0042, 8, 22), emeraldDark, 0, gy, 0, Math.PI / 2, 0, 0, 1, 0.74, 1);
    }
    part(new THREE.TorusGeometry(0.025, 0.006, 8, 22), emeraldDark, 0, 0.01, 0, Math.PI / 2, 0, 0, 1.05, 0.78, 1);
    // leather lanyard loop hanging below the grip end with brass grommet
    part(new THREE.TorusGeometry(0.026, 0.006, 8, 22), leatherT, 0, -0.372, 0, 0, 0, 0, 1, 1.15, 1);
    part(new THREE.SphereGeometry(0.011, 10, 8), steelB, 0, -0.343, 0);
    part(new THREE.TorusGeometry(0.012, 0.003, 6, 16), M(0xd9a441, 0.32, 0.78), 0, -0.343, 0, 0, Math.PI / 2, 0);
    // steel ferrule and stepped collar with rivets
    part(cyl(0.021, 0.019, 0.065, 16), steelB, 0, 0.048, 0);
    part(new THREE.TorusGeometry(0.0205, 0.004, 8, 20), steelL, 0, 0.08, 0, Math.PI / 2, 0, 0);
    rivet(0.018, 0.048, 0, steelL, 0.0045);
    rivet(-0.018, 0.048, 0, steelL, 0.0045);
    part(cyl(0.016, 0.014, 0.03, 14), steelB, 0, 0.095, 0);
    // cranked neck swept from the ferrule up behind the blade heel
    hose([[0, 0.1, -0.004], [0, 0.126, -0.02], [0, 0.158, -0.026],
      [0, 0.185, -0.02], [0, 0.205, -0.012]], 0.0145, steelB);
    // forged socket nose rising out of the blade heel
    part(cyl(0.021, 0.011, 0.08, 14), steelB, 0, 0.225, -0.004, 0.16, 0, 0);
    // dished pointed blade: shoulders swell at 34% then taper to a slim
    // (non-degenerate) tip; cross-section is a scoop cupped toward +z
    const LT = 0.33, yT = 0.205;
    const halfWT = (v) => {
      if (v < 0.34) return 0.064 + 0.028 * Math.sin((v / 0.34) * Math.PI / 2);
      return Math.max(0.008, 0.092 * Math.pow(Math.cos(((v - 0.34) / 0.66) * Math.PI / 2), 0.78));
    };
    const bzT = (u, v) => -0.006 + 0.04 * u * u + 0.012 * u * u * v + 0.03 * v * v;
    const bladeT = std({ color: 0xc2ccd6, roughness: 0.32, metalness: 0.7, side: THREE.DoubleSide });
    sheet(18, 24, (u, v) => [u * halfWT(v), yT + v * LT, bzT(u, v)], bladeT);
    // pressed spine rib running from the socket toward the tip + depth gauge marks + polished tip bevel
    const ribT = [];
    for (let i = 0; i <= 6; i++) { const v = 0.04 + i * 0.13; ribT.push([0, yT + v * LT, bzT(0, v) + 0.0035]); }
    hose(ribT, 0.0055, steelL, null, 18);
    const gaugeMat = M(0x4b5563, 0.4, 0.65);
    for (const gv of [0.36, 0.50, 0.64, 0.78]) {
      const gw = halfWT(gv) * 0.42;
      part(box(gw, 0.004, 0.003), gaugeMat, 0, yT + gv * LT, bzT(0, gv) + 0.0045);
    }
    sheet(14, 4, (u, v) => {
      const vv = 0.78 + 0.22 * v;
      return [u * halfWT(vv) * 0.985, yT + vv * LT, bzT(u, vv) + 0.0018];
    }, steelL);
    // chrome rim around the full outline: heel, right, tip, left
    const rimT = [];
    for (let i = 0; i <= 8; i++) { const u = -1 + i * 0.25; rimT.push([u * halfWT(0), yT, bzT(u, 0)]); }
    for (let i = 1; i <= 12; i++) { const v = i / 12, w = halfWT(v); rimT.push([w, yT + v * LT, bzT(1, v)]); }
    for (let i = 1; i < 8; i++) { const u = 1 - i * 0.25, w = halfWT(1); rimT.push([u * w, yT + LT, bzT(u, 1)]); }
    for (let i = 0; i <= 12; i++) { const v = 1 - i / 12, w = halfWT(v); rimT.push([-w, yT + v * LT, bzT(-1, v)]); }
    rim(rimT, 0.0055, steelL, 46);
    moundPos = [0, 0.375, 0.008]; moundBase = [0.85, 1.95, 0.45];
  } else if (id === 'shovel') {
    // Dune Shovel, rebuilt from scratch: long walnut shaft with brass
    // ferrules, steel D-handle with a walnut crossbar and end caps,
    // tapered steel socket rising onto the blade face with a brass
    // rivet, and a deep round-point blade built as a parametric sheet
    // with a rolled shoulder rib, polished cutting edge and chrome rim.
    const walnutS = woodMat('#7a4f2c', '#432712', '#b07c4a', 0.55);
    const brassS = M(0xd9a441, 0.32, 0.78);
    const brassL = M(0xf0c060, 0.25, 0.82);
    const steelB = M(0xbfc9d4, 0.32, 0.72);
    const steelD = M(0x8e99a6, 0.4, 0.62);
    const steelL = M(0xe9eef3, 0.18, 0.86);
    // long walnut shaft with brass ferrules near both ends
    const shaftPts = [[0.02, 0.475], [0.03, 0.45], [0.028, 0.40], [0.0275, 0.2],
      [0.0275, 0.0], [0.028, -0.25], [0.0285, -0.42], [0.027, -0.452],
      [0.02, -0.468], [0.002, -0.472]];
    part(lathe(shaftPts, 16), walnutS);
    part(new THREE.TorusGeometry(0.0305, 0.0055, 8, 22), brassS, 0, 0.395, 0, Math.PI / 2, 0, 0);
    part(new THREE.TorusGeometry(0.0305, 0.0055, 8, 22), brassL, 0, 0.352, 0, Math.PI / 2, 0, 0);
    part(cyl(0.0325, 0.0325, 0.03, 16), brassS, 0, -0.405, 0);
    // D-handle: steel yoke and arms, walnut crossbar with brass bands
    part(new THREE.SphereGeometry(0.033, 14, 10), steelB, 0, -0.44, 0, 0, 0, 0, 1.3, 0.8, 0.85);
    for (const s of [-1, 1]) {
      hose([[s * 0.02, -0.445, 0], [s * 0.058, -0.452, 0], [s * 0.082, -0.478, 0],
        [s * 0.084, -0.525, 0], [s * 0.078, -0.565, 0]], 0.0135, steelB, null, 20);
      part(new THREE.SphereGeometry(0.0205, 12, 10), steelL, s * 0.088, -0.572, 0, 0, 0, 0, 0.55, 1, 1);
    }
    part(cyl(0.018, 0.018, 0.17, 16), walnutS, 0, -0.572, 0, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      part(new THREE.TorusGeometry(0.019, 0.004, 8, 18), brassS, s * 0.046, -0.572, 0, 0, Math.PI / 2, 0);
    }
    // tapered steel socket rising onto the blade face, twin brass rivets + shaft collar
    part(cyl(0.0305, 0.0305, 0.022, 16), brassS, 0, 0.05, 0);
    const sockPts = [[0.03, 0.295], [0.031, 0.33], [0.034, 0.40], [0.043, 0.455],
      [0.052, 0.475], [0.048, 0.49], [0.03, 0.497], [0.002, 0.50]];
    part(lathe(sockPts, 24), steelB, 0, 0, -0.002, 0, 0, 0, 1, 1, 0.6);
    part(new THREE.TorusGeometry(0.031, 0.0045, 8, 22), steelD, 0, 0.297, -0.002, Math.PI / 2, 0, 0, 1, 0.6, 1);
    rivet(0, 0.468, 0.029, brassL, 0.012);
    rivet(0, 0.415, 0.022, brassL, 0.009);
    // deep round-point blade: shoulders swell at 35% then taper to a
    // rounded point; scoops forward toward the cutting edge
    const LS = 0.31, yS = 0.405;
    const halfWS = (v) => {
      if (v < 0.35) return 0.088 + 0.024 * Math.sin((v / 0.35) * Math.PI / 2);
      return Math.max(0.008, 0.112 * Math.pow(Math.cos(((v - 0.35) / 0.65) * Math.PI / 2), 0.62));
    };
    const bzS = (u, v) => -0.006 + 0.032 * u * u * (1 + 0.25 * v) + 0.036 * v * v + 0.012 * v * v * v;
    const bladeS = std({ color: 0xc2cbd5, roughness: 0.34, metalness: 0.7, side: THREE.DoubleSide });
    sheet(22, 24, (u, v) => [u * halfWS(v), yS + v * LS, bzS(u, v)], bladeS);
    // polished ground cutting edge
    sheet(20, 4, (u, v) => {
      const vv = 0.88 + 0.12 * v;
      return [u * halfWS(vv) * 0.985, yS + vv * LS, bzS(u, vv) + 0.0022];
    }, steelL);
    // rolled shoulder rib pressed across the face and a step tube behind the heel
    const shRib = [], heelStep = [];
    for (let i = 0; i <= 10; i++) {
      const u = -0.86 + i * 0.172;
      shRib.push([u * halfWS(0.2), yS + 0.2 * LS, bzS(u, 0.2) + 0.004]);
      const u2 = -0.95 + i * 0.19;
      heelStep.push([u2 * halfWS(0.035), yS + 0.035 * LS, bzS(u2, 0.035) - 0.012]);
    }
    hose(shRib, 0.0065, steelD, null, 18);
    hose(heelStep, 0.012, steelD, null, 18);
    // boot-step tread plates + twin forged gusset ribs + shoulder rivets
    for (const s of [-1, 1]) {
      const hx = s * halfWS(0.035) * 0.62, hz = bzS(s * 0.62, 0.035) - 0.004;
      part(box(0.048, 0.012, 0.022), steelB, hx, yS + 0.035 * LS, hz);
      for (const tx of [-0.014, 0, 0.014]) {
        part(box(0.004, 0.015, 0.024), steelD, hx + tx, yS + 0.035 * LS, hz);
      }
      hose([[s * 0.024, yS + 0.06 * LS, bzS(s * 0.22, 0.06) + 0.004],
        [s * halfWS(0.2) * 0.58, yS + 0.2 * LS, bzS(s * 0.58, 0.2) + 0.005]], 0.005, steelB, null, 10);
      rivet(s * halfWS(0.2) * 0.72, yS + 0.2 * LS, bzS(s * 0.72, 0.2) + 0.006, brassL, 0.0075);
    }
    // chrome rim around the full outline: heel, right, tip, left
    const rimS = [];
    for (let i = 0; i <= 8; i++) { const u = -1 + i * 0.25; rimS.push([u * halfWS(0), yS, bzS(u, 0)]); }
    for (let i = 1; i <= 14; i++) { const v = i / 14, w = halfWS(v); rimS.push([w, yS + v * LS, bzS(1, v)]); }
    rimS.push([0.004, yS + LS, bzS(0.5, 1)]);
    rimS.push([-0.004, yS + LS, bzS(-0.5, 1)]);
    for (let i = 0; i <= 14; i++) { const v = 1 - i / 14, w = halfWS(v); rimS.push([-w, yS + v * LS, bzS(-1, v)]); }
    rim(rimS, 0.006, steelL, 52);
    moundPos = [0, 0.545, 0.022]; moundBase = [1.9, 1.6, 0.62];
  } else if (id === 'wideScoop') {
    // Wide Scoop, rebuilt from scratch: an open grain-scoop trough in
    // orange HDPE swept along a J-profile spine with curved sides, a
    // chrome rolled lip all around the mouth, a steel under-spine and
    // bolted saddle, black shaft with ribbed rubber grip, orange
    // collar and chrome pommel. The mouth opens toward +z and up.
    const hdpe = std({ color: 0xf97316, roughness: 0.46, metalness: 0.04, side: THREE.DoubleSide });
    const orangeB = M(0xea580c, 0.48, 0.1);
    const steelB = M(0xbfc9d4, 0.32, 0.72);
    const steelD = M(0x8e99a6, 0.4, 0.62);
    const chromeW = M(0xe3e9f0, 0.2, 0.86);
    // spine control points [halfWidth, y, z]: rear wall top -> rear
    // bottom corner -> floor -> front lip curling up toward the camera
    const cP = [
      [0.102, 0.225, 0.05],
      [0.148, 0.236, -0.03],
      [0.176, 0.27, -0.084],
      [0.194, 0.355, -0.1],
      [0.206, 0.455, -0.09],
      [0.21, 0.54, -0.058],
      [0.21, 0.575, -0.02]
    ];
    const spineC = new THREE.CatmullRomCurve3(cP.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const scoopPt = (u, v) => {
      const vv = Math.min(1, Math.max(0, v));
      const p = spineC.getPoint(vv);
      const lift = 0.008 + 0.062 * Math.pow(vv, 1.7);
      return [u * p.x, p.y, p.z + lift * u * u];
    };
    sheet(20, 30, (u, v) => scoopPt(u, v), hdpe);
    // chrome rolled lip around the entire mouth
    const rimW = [];
    for (let i = 0; i <= 10; i++) rimW.push(scoopPt(-1 + i * 0.2, 0));
    for (let i = 1; i <= 16; i++) rimW.push(scoopPt(1, i / 16));
    for (let i = 1; i <= 10; i++) rimW.push(scoopPt(1 - i * 0.2, 1));
    for (let i = 1; i <= 16; i++) rimW.push(scoopPt(-1, 1 - i / 16));
    rim(rimW, 0.009, chromeW, 72);
    // steel under-spine following the belly behind the shell
    const underPts = [];
    for (let i = 0; i <= 8; i++) {
      const p = scoopPt(0, 0.17 + i * 0.083);
      underPts.push([0, p[1], p[2] - 0.014]);
    }
    hose(underPts, 0.015, steelD, null, 24);
    // black shaft tucked behind the rear wall, clamp collar + saddle
    const shaftZ = -0.068;
    part(lathe([[0.022, 0.26], [0.028, 0.245], [0.03, 0.2], [0.029, 0.05],
      [0.028, -0.08], [0.028, -0.14]], 16), black, 0, 0, shaftZ);
    part(cyl(0.036, 0.036, 0.05, 16), steelB, 0, 0.225, shaftZ);
    part(new THREE.TorusGeometry(0.0365, 0.004, 8, 20), steelD, 0, 0.252, shaftZ, Math.PI / 2, 0, 0);
    part(box(0.16, 0.022, 0.085), steelB, 0, 0.262, -0.092, -0.42);
    // bolt heads inside the rear wall + floor wear-skids + side reinforcement plates
    for (const [ru, rv] of [[-0.4, 0.1], [0.4, 0.1], [-0.4, 0.21], [0.4, 0.21]]) {
      const p = scoopPt(ru, rv);
      rivet(p[0], p[1], p[2] + 0.004, chromeW, 0.011);
    }
    for (const su of [-0.48, 0, 0.48]) {
      const skid = [];
      for (let i = 0; i <= 8; i++) {
        const p = scoopPt(su, 0.26 + i * 0.075);
        skid.push([p[0], p[1], p[2] + 0.0045]);
      }
      hose(skid, 0.0055, steelB, null, 16);
    }
    for (const s of [-1, 1]) {
      const sideRib = [];
      for (let i = 0; i <= 8; i++) {
        const p = scoopPt(s * 0.99, 0.15 + i * 0.08);
        sideRib.push([p[0] + s * 0.004, p[1], p[2]]);
      }
      hose(sideRib, 0.0075, steelD, null, 16);
    }
    sheet(18, 3, (u, v) => {
      const vv = 0.91 + 0.09 * v;
      const p = scoopPt(u, vv);
      return [p[0] * 0.99, p[1], p[2] + 0.003];
    }, chromeW);
    part(new THREE.TorusGeometry(0.031, 0.005, 8, 20), orangeB, 0, 0.12, shaftZ, Math.PI / 2, 0, 0);
    // ribbed rubber grip, orange collar, chrome pommel
    part(lathe([[0.002, -0.36], [0.024, -0.352], [0.032, -0.335], [0.035, -0.3],
      [0.036, -0.24], [0.036, -0.17], [0.034, -0.135], [0.03, -0.125]], 20), rubber, 0, 0, shaftZ);
    for (const gy of [-0.315, -0.28, -0.245, -0.21, -0.175]) {
      part(new THREE.TorusGeometry(0.0345, 0.0048, 8, 22), M(0x1f242b, 0.8, 0.05), 0, gy, shaftZ, Math.PI / 2, 0, 0);
    }
    part(new THREE.TorusGeometry(0.0345, 0.0065, 8, 24), orangeB, 0, -0.128, shaftZ, Math.PI / 2, 0, 0);
    part(new THREE.SphereGeometry(0.025, 14, 10), chromeW, 0, -0.362, shaftZ, 0, 0, 0, 1, 0.55, 1);
    moundPos = [0, 0.415, -0.078]; moundBase = [3.0, 1.45, 1.1];
  } else if (id === 'deepSpade') {
    // Deep Spade, rebuilt from scratch: slim navy shaft with a ribbed
    // cobalt EVA sleeve, chrome T-bar with foam sleeves, flange and
    // caps, long cobalt socket with a chrome ring and rivet, and a
    // narrow cupped drain-spade blade with a raised centre rib, a
    // chrome step bar across the front shoulders and a slim rounded tip.
    const navy = std({ color: 0x1c2f5e, roughness: 0.42, metalness: 0.25 });
    const cobalt = std({ color: 0x1d4ed8, roughness: 0.34, metalness: 0.6 });
    const eva = std({ color: 0x2563eb, roughness: 0.82, metalness: 0.02 });
    const evaD = std({ color: 0x1e40af, roughness: 0.88, metalness: 0.02 });
    const steelB = M(0xc4cdd7, 0.3, 0.74);
    const chromeS = M(0xe6ecf2, 0.18, 0.88);
    // slim navy shaft
    const shaftPts = [[0.002, 0.5], [0.02, 0.49], [0.026, 0.46], [0.024, 0.4],
      [0.022, 0.2], [0.022, 0.0], [0.023, -0.25], [0.025, -0.45], [0.027, -0.5],
      [0.02, -0.52], [0.002, -0.525]];
    part(lathe(shaftPts, 16), navy);
    // ribbed cobalt EVA sleeve on the lower shaft
    part(lathe([[0.029, -0.47], [0.033, -0.458], [0.034, -0.42], [0.034, -0.34],
      [0.032, -0.31], [0.029, -0.3]], 18), eva);
    for (const ry of [-0.435, -0.4, -0.365, -0.33]) {
      part(new THREE.TorusGeometry(0.034, 0.004, 8, 22), evaD, 0, ry, 0, Math.PI / 2, 0, 0);
    }
    // T-handle: cobalt flange, chrome crossbar, EVA sleeves, chrome caps
    part(cyl(0.028, 0.036, 0.04, 16), cobalt, 0, -0.51, 0);
    part(new THREE.TorusGeometry(0.033, 0.004, 8, 22), chromeS, 0, -0.492, 0, Math.PI / 2, 0, 0);
    part(cyl(0.0165, 0.0165, 0.2, 16), steelB, 0, -0.542, 0, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      part(cyl(0.025, 0.025, 0.066, 16), eva, s * 0.062, -0.542, 0, 0, 0, Math.PI / 2);
      part(new THREE.TorusGeometry(0.025, 0.003, 8, 20), evaD, s * 0.032, -0.542, 0, 0, Math.PI / 2, 0);
      part(new THREE.TorusGeometry(0.025, 0.003, 8, 20), evaD, s * 0.092, -0.542, 0, 0, Math.PI / 2, 0);
      part(new THREE.SphereGeometry(0.021, 14, 10), chromeS, s * 0.108, -0.542, 0, 0, 0, 0, 0.5, 1, 1);
    }
    // long cobalt socket with chrome rings and twin rivets, rising onto the blade heel
    part(new THREE.TorusGeometry(0.025, 0.004, 8, 20), chromeS, 0, 0.16, 0, Math.PI / 2, 0, 0);
    part(new THREE.TorusGeometry(0.0255, 0.004, 8, 20), chromeS, 0, 0.28, 0, Math.PI / 2, 0, 0);
    const sockPts = [[0.03, 0.36], [0.031, 0.395], [0.033, 0.44], [0.038, 0.475],
      [0.044, 0.5], [0.042, 0.515], [0.03, 0.522], [0.002, 0.525]];
    part(lathe(sockPts, 24), cobalt, 0, 0, -0.002, 0, 0, 0, 1, 1, 0.78);
    part(new THREE.TorusGeometry(0.0315, 0.0045, 8, 22), chromeS, 0, 0.375, -0.002, Math.PI / 2, 0, 0, 1, 0.78, 1);
    rivet(0, 0.49, 0.035, chromeS, 0.012);
    rivet(0, 0.435, 0.027, chromeS, 0.0095);
    // narrow drain-spade blade: parallel-ish sides then a long taper
    // to a slim rounded tip; cupped toward +z with a raised centre rib
    const LD = 0.46, yD = 0.455;
    const halfWD = (v) => {
      if (v < 0.32) return 0.052 + 0.022 * Math.sin((v / 0.32) * Math.PI / 2);
      return Math.max(0.008, 0.074 * Math.pow(Math.cos(((v - 0.32) / 0.68) * Math.PI / 2), 0.8));
    };
    const bzD = (u, v) => {
      const au = Math.min(1, Math.abs(u));
      const cup = 0.04 * Math.pow(au, 1.6) * (1 + 0.2 * v);
      const rib = 0.015 * Math.pow(Math.max(0, 1 - v * 0.85), 1.4) * Math.pow(Math.cos(u * Math.PI / 2), 2);
      const curl = 0.028 * v * v - 0.022 * Math.pow(Math.max(0, (v - 0.8) / 0.2), 2);
      return -0.012 + cup + rib + curl;
    };
    const bladeD = std({ color: 0x2c63c9, roughness: 0.36, metalness: 0.6, side: THREE.DoubleSide });
    sheet(18, 30, (u, v) => [u * halfWD(v), yD + v * LD, bzD(u, v)], bladeD);
    // bright polished cutting edge
    sheet(16, 4, (u, v) => {
      const vv = 0.93 + 0.07 * v;
      return [u * halfWD(vv) * 0.98, yD + vv * LD, bzD(u, vv) + 0.0022];
    }, chromeS);
    // chrome step bar welded across the front shoulders
    const stepPts = [];
    for (let i = 0; i <= 12; i++) {
      const u = -0.95 + i * (1.9 / 12), v = 0.115;
      stepPts.push([u * halfWD(v), yD + v * LD, bzD(u, v) + 0.0095]);
    }
    hose(stepPts, 0.01, chromeS, null, 26);
    // depth scale tick bars & twin side flute ribs & step bar knurls
    for (const dv of [0.25, 0.42, 0.59, 0.76]) {
      part(box(0.026, 0.005, 0.004), chromeS, 0, yD + dv * LD, bzD(0, dv) + 0.004);
    }
    for (const s of [-1, 1]) {
      const flute = [];
      for (let i = 0; i <= 6; i++) {
        const vv = 0.16 + i * 0.1;
        flute.push([s * halfWD(vv) * 0.48, yD + vv * LD, bzD(s * 0.48, vv) + 0.003]);
      }
      hose(flute, 0.0045, steelB, null, 14);
      for (const ku of [0.55, 0.75]) {
        part(box(0.005, 0.014, 0.018), steelB, s * halfWD(0.115) * ku, yD + 0.115 * LD, bzD(s * ku, 0.115) + 0.0095);
      }
    }
    // chrome rim around the outline: heel, right, tip, left
    const rimD = [];
    for (let i = 0; i <= 8; i++) { const u = -1 + i * 0.25; rimD.push([u * halfWD(0), yD, bzD(u, 0)]); }
    for (let i = 1; i <= 16; i++) { const v = i / 16, w = halfWD(v); rimD.push([w, yD + v * LD, bzD(1, v)]); }
    rimD.push([0.0035, yD + LD, bzD(0.5, 1)]);
    rimD.push([-0.0035, yD + LD, bzD(-0.5, 1)]);
    for (let i = 0; i <= 16; i++) { const v = 1 - i / 16, w = halfWD(v); rimD.push([-w, yD + v * LD, bzD(-1, v)]); }
    rim(rimD, 0.0055, chromeS, 58);
    moundPos = [0, 0.67, 0.018]; moundBase = [1.15, 1.9, 0.8];
  } else if (id === 'expedition') {
    // Expedition Shovel, rebuilt from scratch: pale ash shaft with a
    // leather grip wrap and cream whip stitching, red anodized D-handle
    // with a rubber crossbar, gunmetal socket with a red band and
    // rivet, and a heavy square gunmetal blade with rounded corners,
    // two pressed horizontal grooves, a bright ground edge and bolted
    // shoulders.
    const ash = woodMat('#c79f6f', '#8a623e', '#e8cda1', 0.6);
    const leatherE = std({ color: 0x5b3a22, roughness: 0.78, metalness: 0.04 });
    const leatherD = std({ color: 0x3b2414, roughness: 0.82, metalness: 0.04 });
    const thread = M(0xd9c7a3, 0.85, 0.02);
    const anod = std({ color: 0xb91c1c, roughness: 0.32, metalness: 0.65 });
    const anodD = M(0x7f1d1d, 0.42, 0.6);
    const gun = std({ color: 0x6b7480, roughness: 0.34, metalness: 0.72 });
    const gunD = std({ color: 0x4b5563, roughness: 0.42, metalness: 0.66 });
    const steelL = M(0xeef2f6, 0.16, 0.9);
    // ash shaft with expedition brass nameplate & red mid-collar
    const shaftPts = [[0.02, 0.5], [0.03, 0.475], [0.029, 0.42], [0.0275, 0.2],
      [0.0275, 0.0], [0.028, -0.2], [0.029, -0.4], [0.028, -0.43],
      [0.02, -0.445], [0.002, -0.45]];
    part(lathe(shaftPts, 16), ash);
    part(new THREE.TorusGeometry(0.0295, 0.0045, 8, 22), anod, 0, 0.02, 0, Math.PI / 2, 0, 0);
    part(box(0.024, 0.056, 0.006), M(0xd9a441, 0.3, 0.8), 0, 0.22, 0.027);
    rivet(0, 0.242, 0.031, steelL, 0.004);
    rivet(0, 0.198, 0.031, steelL, 0.004);
    // leather grip wrap with dark end collars and cream whip stitching
    part(lathe([[0.027, -0.115], [0.034, -0.125], [0.035, -0.15], [0.035, -0.27],
      [0.034, -0.3], [0.03, -0.325], [0.027, -0.33]], 18), leatherE);
    part(new THREE.TorusGeometry(0.0345, 0.005, 8, 22), leatherD, 0, -0.128, 0, Math.PI / 2, 0, 0);
    part(new THREE.TorusGeometry(0.0345, 0.005, 8, 22), leatherD, 0, -0.322, 0, Math.PI / 2, 0, 0);
    const stitchPts = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48, a = t * Math.PI * 6;
      stitchPts.push([Math.cos(a) * 0.036, -0.315 + t * 0.18, Math.sin(a) * 0.036]);
    }
    hose(stitchPts, 0.0024, thread, null, 100);
    // red anodized D-handle with rubber crossbar and dark red caps
    part(new THREE.SphereGeometry(0.034, 14, 10), anod, 0, -0.43, 0, 0, 0, 0, 1.3, 0.75, 0.85);
    for (const s of [-1, 1]) {
      hose([[s * 0.02, -0.435, 0], [s * 0.068, -0.443, 0], [s * 0.102, -0.472, 0],
        [s * 0.106, -0.515, 0], [s * 0.098, -0.555, 0]], 0.0145, anod, null, 20);
      part(new THREE.SphereGeometry(0.0225, 12, 10), anodD, s * 0.104, -0.558, 0, 0, 0, 0, 0.5, 1, 1);
    }
    part(cyl(0.019, 0.019, 0.2, 16), rubber, 0, -0.558, 0, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      part(new THREE.TorusGeometry(0.0195, 0.004, 8, 18), M(0x1f242b, 0.8, 0.05), s * 0.04, -0.558, 0, 0, Math.PI / 2, 0);
    }
    // gunmetal socket with red anodized band and chrome rivet
    const sockPts = [[0.03, 0.3], [0.032, 0.34], [0.035, 0.405], [0.042, 0.45],
      [0.051, 0.472], [0.049, 0.49], [0.032, 0.498], [0.002, 0.502]];
    part(lathe(sockPts, 24), gun, 0, 0, -0.002, 0, 0, 0, 1, 1, 0.72);
    part(new THREE.TorusGeometry(0.0325, 0.0045, 8, 22), gunD, 0, 0.303, -0.002, Math.PI / 2, 0, 0, 1, 0.72, 1);
    part(new THREE.TorusGeometry(0.0342, 0.0055, 8, 22), anod, 0, 0.352, -0.002, Math.PI / 2, 0, 0, 1, 0.72, 1);
    rivet(0, 0.466, 0.034, steelL, 0.012);
    // square gunmetal blade with rounded bottom corners (radius 0.03)
    const LE = 0.32, yE = 0.435, cr = 0.03, vc = 1 - cr / LE;
    const halfWE = (v) => {
      if (v <= vc) return 0.122 - 0.006 * v * v;
      const t = (v - vc) * LE;
      return Math.max(0.02, 0.122 - 0.006 * vc * vc - cr + Math.sqrt(Math.max(0, cr * cr - t * t)));
    };
    const ribE = (u, v, vr) => -0.014 * Math.exp(-Math.pow((v - vr) / 0.05, 2)) * (0.45 + 0.55 * Math.cos(u * Math.PI / 2));
    const bzE = (u, v) => -0.012 + 0.032 * u * u * (1 - 0.15 * v) + 0.01 * v * v
      - 0.02 * Math.pow(Math.max(0, (v - 0.78) / 0.22), 2) + ribE(u, v, 0.36) + ribE(u, v, 0.6);
    const bladeE = std({ color: 0x6b7480, roughness: 0.34, metalness: 0.72, side: THREE.DoubleSide });
    sheet(24, 30, (u, v) => [u * halfWE(v), yE + v * LE, bzE(u, v)], bladeE);
    // bright ground cutting edge along the bottom
    sheet(22, 4, (u, v) => {
      const vv = 0.9 + 0.1 * v;
      return [u * halfWE(vv) * 0.985, yE + vv * LE, bzE(u, vv) + 0.0024];
    }, steelL);
    // chrome bolts on the shoulders + forged centre spine plate + side gusset flanges & boot steps
    for (const [ru, rv] of [[-0.78, 0.085], [0.78, 0.085], [-0.5, 0.14], [0.5, 0.14]]) {
      rivet(ru * halfWE(rv), yE + rv * LE, bzE(ru, rv) + 0.004, steelL, 0.0115);
    }
    part(box(0.034, 0.1, 0.009), gunD, 0, yE + 0.17 * LE, bzE(0, 0.17) + 0.003);
    rivet(0, yE + 0.11 * LE, bzE(0, 0.11) + 0.009, steelL, 0.009);
    rivet(0, yE + 0.24 * LE, bzE(0, 0.24) + 0.009, steelL, 0.009);
    for (const s of [-1, 1]) {
      part(box(0.055, 0.012, 0.026), gunD, s * halfWE(0.02) * 0.56, yE + 0.02 * LE, bzE(s * 0.56, 0.02) - 0.004);
      part(box(0.01, 0.08, 0.022), anod, s * halfWE(0.14) * 0.96, yE + 0.14 * LE, bzE(s * 0.96, 0.14) + 0.006);
    }
    // chrome rim around the outline: heel, right, bottom, left
    const rimE = [];
    for (let i = 0; i <= 10; i++) { const u = -1 + i * 0.2; rimE.push([u * halfWE(0), yE, bzE(u, 0)]); }
    for (let i = 1; i <= 20; i++) { const v = i / 20, w = halfWE(v); rimE.push([w, yE + v * LE, bzE(1, v)]); }
    for (let i = 1; i <= 10; i++) { const u = 1 - i * 0.2, w = halfWE(1); rimE.push([u * w, yE + LE, bzE(u, 1)]); }
    for (let i = 0; i <= 20; i++) { const v = 1 - i / 20, w = halfWE(v); rimE.push([-w, yE + v * LE, bzE(-1, v)]); }
    rim(rimE, 0.0062, steelL, 64);
    moundPos = [0, 0.6, 0.014]; moundBase = [2.3, 1.5, 0.75];
  } else if (id === 'goldenSpoon') {
    // Dust Devil: handheld stick vac — teal capsule on a rubber grip,
    // orange collars, glass tank on its face, exposed fan rotor in the
    // neck and a tapered chrome nozzle with an orange lip.
    part(cyl(0.028, 0.034, 0.22, 12), M(0x0f766e, 0.7, 0.08), 0, -0.115, 0, 0, 0, 0, 1, 1, 0.74);
    part(cyl(0.034, 0.038, 0.11, 12), rubber, 0, -0.27, 0, 0, 0, 0, 1, 1, 0.76);
    part(new THREE.SphereGeometry(0.032, 10, 8), M(0x134e4a, 0.6, 0.15), 0, -0.33, 0, 0, 0, 0, 1, 0.8, 0.76);
    part(box(0.022, 0.07, 0.026), M(0xf97316, 0.45, 0.2), 0, -0.245, 0.04);
    part(cyl(0.05, 0.062, 0.055, 14), M(0xf97316, 0.45, 0.25), 0, 0.005, 0, 0, 0, 0, 1, 1, 0.8);
    part(new THREE.CapsuleGeometry(0.086, 0.16, 8, 18), M(0x14b8a6, 0.38, 0.28), 0, 0.15, 0, 0, 0, 0, 1, 1, 0.8);
    part(new THREE.TorusGeometry(0.088, 0.01, 8, 24), M(0x0f766e, 0.5, 0.3), 0, 0.035, 0, Math.PI / 2, 0, 0, 1, 0.8, 1);
    part(cyl(0.07, 0.088, 0.04, 16), M(0xf97316, 0.4, 0.25), 0, 0.308, 0, 0, 0, 0, 1, 1, 0.8);
    windowTank(0.072, 0.145, 0, 0.075, 0.067, 0xecac4c, 0x9a3412);
    glowPart(new THREE.SphereGeometry(0.013, 8, 6), 0x7dd3fc, 0x38bdf8, 1.4, 0, 0.308, 0.066);
    part(new THREE.TorusGeometry(0.064, 0.009, 8, 22), M(0x0f766e, 0.5, 0.4), 0, 0.352, 0, Math.PI / 2);
    addSpinner(0, 0.352, 0, 0, 0, 0, 9, grp => fanBlades(grp, 0.058, 7, chrome, darkSteel, 0.024));
    part(cyl(0.044, 0.052, 0.06, 14), M(0x1f2937, 0.5, 0.4), 0, 0.392, 0.003, 0, 0, 0, 1, 1, 0.8);
    part(cyl(0.036, 0.046, 0.095, 14), chrome, 0, 0.468, 0.011, 0.1, 0, 0, 1, 1, 0.8);
    part(cyl(0.044, 0.036, 0.032, 14), M(0xf97316, 0.4, 0.2), 0, 0.528, 0.017, 0.1, 0, 0, 1, 1, 0.8);
    part(box(0.094, 0.012, 0.05), rubber, 0, 0.546, 0.019, 0.1, 0, 0, 1, 1, 0.8);
    nozzlePos = [0, 0.556, 0.022];
  } else if (id === 'excavator') {
    // Cyclone Canister: red drum vac with glass sight window, top
    // turbine grille under an arched carry handle, and a ribbed chrome
    // hose rising to a wide black floor nozzle held up top.
    part(cyl(0.124, 0.132, 0.05, 22), M(0x7f1d1d, 0.6, 0.3), 0, -0.135, 0);
    for (const sx of [-1, 1]) {
      part(cyl(0.042, 0.042, 0.032, 14), rubber, sx * 0.122, -0.14, -0.03, 0, 0, Math.PI / 2);
    }
    part(cyl(0.112, 0.118, 0.3, 24), M(0xdc2626, 0.35, 0.3), 0, 0.04, 0);
    part(new THREE.TorusGeometry(0.118, 0.012, 8, 28), chrome, 0, 0.168, 0, Math.PI / 2);
    part(cyl(0.122, 0.122, 0.046, 24), M(0x7f1d1d, 0.45, 0.35), 0, 0.2, 0);
    part(cyl(0.094, 0.1, 0.02, 20), darkSteel, 0, 0.231, 0);
    addSpinner(0, 0.246, 0, 0, 0, 0, 10, grp => fanBlades(grp, 0.07, 8, chrome, darkSteel, 0.024));
    part(new THREE.TorusGeometry(0.088, 0.017, 8, 22, Math.PI), black, 0, 0.25, 0);
    for (const sx of [-1, 1]) {
      part(cyl(0.014, 0.016, 0.03, 8), black, sx * 0.088, 0.237, 0);
    }
    windowTank(0.082, 0.21, 0, -0.015, 0.115, 0xecac4c, 0x450a0a);
    glowPart(new THREE.SphereGeometry(0.012, 8, 6), 0x7dd3fc, 0x38bdf8, 1.4, -0.066, 0.13, 0.093);
    part(cyl(0.044, 0.05, 0.06, 14), M(0x7f1d1d, 0.45, 0.4), 0.112, 0.155, 0.01, 0, 0, -1.15);
    hose([[0.13, 0.168, 0.01], [0.21, 0.24, 0.03], [0.245, 0.36, 0.045], [0.2, 0.46, 0.045], [0.11, 0.51, 0.035], [0.03, 0.52, 0.03]],
      0.03, M(0x9aa7b5, 0.3, 0.8), darkSteel);
    part(cyl(0.04, 0.052, 0.075, 14), M(0x23272e, 0.55, 0.3), 0, 0.53, 0.03, 0.12, 0, 0, 1, 1, 0.8);
    part(cyl(0.078, 0.046, 0.075, 16), M(0x1f2937, 0.55, 0.3), 0, 0.585, 0.03, 0, 0, 0, 1.05, 1, 0.6);
    part(cyl(0.086, 0.086, 0.018, 16), chrome, 0, 0.622, 0.03, 0, 0, 0, 1.05, 1, 0.6);
    nozzlePos = [0, 0.632, 0.03];
  } else if (id === 'yardScraper') {
    // Dune Crawler: wheeled yellow drum vac — dark bumper bands, glass
    // window, fan dome, black ribbed hose and a wide T-head floor
    // nozzle held up top with twin cyan LEDs.
    for (const sx of [-1, 1]) {
      part(new THREE.TorusGeometry(0.062, 0.024, 10, 20), rubber, sx * 0.15, -0.095, 0, 0, Math.PI / 2, 0);
      part(cyl(0.036, 0.036, 0.034, 12), M(0xf97316, 0.5, 0.3), sx * 0.152, -0.095, 0, 0, 0, Math.PI / 2);
      part(cyl(0.014, 0.014, 0.04, 8), darkSteel, sx * 0.152, -0.095, 0, 0, 0, Math.PI / 2);
    }
    part(cyl(0.112, 0.12, 0.28, 22), M(0xfacc15, 0.42, 0.3), 0, 0.02, 0);
    part(cyl(0.124, 0.124, 0.042, 22), M(0x1f2937, 0.55, 0.35), 0, 0.172, 0);
    part(cyl(0.124, 0.124, 0.046, 22), M(0x1f2937, 0.55, 0.35), 0, -0.124, 0);
    part(new THREE.TorusGeometry(0.121, 0.012, 8, 26), M(0xfde68a, 0.45, 0.35), 0, 0.098, 0, Math.PI / 2);
    part(new THREE.SphereGeometry(0.095, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0xeab308, 0.42, 0.3), 0, 0.19, 0, 0, 0, 0, 1, 0.6, 1);
    part(new THREE.TorusGeometry(0.074, 0.011, 8, 22), darkSteel, 0, 0.248, 0, Math.PI / 2);
    addSpinner(0, 0.253, 0, 0, 0, 0, 9, grp => fanBlades(grp, 0.064, 7, chrome, darkSteel, 0.022));
    windowTank(0.1, 0.18, 0, -0.02, 0.115, 0xecac4c, 0x713f12);
    hose([[0.085, 0.21, -0.025], [0.16, 0.29, -0.03], [0.18, 0.41, -0.005], [0.105, 0.5, 0.012], [0.03, 0.518, 0.015]],
      0.028, rubber, M(0x3f3f46, 0.6, 0.3));
    part(box(0.24, 0.07, 0.085), M(0xfacc15, 0.42, 0.3), 0, 0.545, 0.015);
    part(box(0.262, 0.03, 0.1), black, 0, 0.507, 0.015);
    part(box(0.21, 0.018, 0.014), chrome, 0, 0.552, 0.06);
    part(box(0.13, 0.026, 0.062), rubber, 0, 0.586, 0.015);
    part(box(0.145, 0.014, 0.074), chrome, 0, 0.602, 0.015);
    glowPart(new THREE.SphereGeometry(0.012, 8, 6), 0x7dd3fc, 0x38bdf8, 1.4, -0.105, 0.548, 0.06);
    glowPart(new THREE.SphereGeometry(0.012, 8, 6), 0x7dd3fc, 0x38bdf8, 1.4, 0.105, 0.548, 0.06);
    nozzlePos = [0, 0.612, 0.015];
  } else if (id === 'channelCutter') {
    // Wadi Viper: violet capsule vac with gold rattle rings, a flared
    // cobra hood (lathe, flattened front-to-back), glowing yellow eyes
    // under slanted gold brows, and an open bell mouth with chrome fangs.
    part(cyl(0.028, 0.034, 0.26, 12), M(0x1f2937, 0.75, 0.05), 0, -0.2, 0, 0, 0, 0, 1, 1, 0.8);
    part(new THREE.SphereGeometry(0.036, 12, 8), M(0xfbbf24, 0.35, 0.6), 0, -0.335, 0, 0, 0, 0, 1, 0.8, 0.8);
    for (const ry of [-0.29, -0.245]) {
      part(new THREE.TorusGeometry(0.035, 0.008, 6, 16), M(0xfbbf24, 0.35, 0.6), 0, ry, 0, Math.PI / 2, 0, 0, 1, 0.8, 1);
    }
    part(new THREE.CapsuleGeometry(0.088, 0.16, 8, 18), M(0x8b5cf6, 0.35, 0.3), 0, 0.1, 0, 0, 0, 0, 1, 1, 0.82);
    windowTank(0.072, 0.15, 0, 0.03, 0.07, 0xecac4c, 0x4c1d95);
    part(cyl(0.086, 0.096, 0.05, 18), M(0xb45309, 0.35, 0.7), 0, 0.22, 0, 0, 0, 0, 1, 1, 0.84);
    part(new THREE.TorusGeometry(0.09, 0.014, 8, 24), M(0xfbbf24, 0.3, 0.75), 0, 0.245, 0, Math.PI / 2, 0, 0, 1, 0.84, 1);
    const hoodMat = std({ color: 0x7c3aed, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide });
    const hoodPts = [[0.05, 0.225], [0.1, 0.255], [0.135, 0.3], [0.14, 0.33],
      [0.118, 0.36], [0.078, 0.388], [0.048, 0.405]].map(p => new THREE.Vector2(p[0], p[1]));
    part(new THREE.LatheGeometry(hoodPts, 22), hoodMat, 0, 0, 0, 0, 0, 0, 1, 1, 0.5);
    for (const sx of [-1, 1]) {
      glowPart(new THREE.SphereGeometry(0.015, 8, 6), 0xfde047, 0xfacc15, 1.6, sx * 0.05, 0.318, 0.062, 0, 0, 0, 1, 0.7, 0.55);
      part(box(0.044, 0.012, 0.024), M(0xfbbf24, 0.3, 0.7), sx * 0.052, 0.342, 0.06, 0, 0, sx * 0.38);
    }
    part(cyl(0.046, 0.052, 0.06, 14), M(0x6d28d9, 0.4, 0.35), 0, 0.425, 0, 0, 0, 0, 1, 1, 0.62);
    part(cyl(0.058, 0.04, 0.07, 14), M(0x8b5cf6, 0.35, 0.3), 0, 0.48, 0, 0, 0, 0, 1.15, 1, 0.62);
    part(new THREE.CylinderGeometry(0.072, 0.036, 0.07, 16, 1, true),
      std({ color: 0x1f2937, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
      0, 0.54, 0.008, 0, 0, 0, 1.1, 1, 0.6);
    glowPart(cyl(0.032, 0.032, 0.02, 12), 0xa855f7, 0x8b5cf6, 1.2, 0, 0.514, 0.008);
    glowPart(new THREE.TorusGeometry(0.072, 0.011, 8, 24), 0xc084fc, 0xa855f7, 1.3, 0, 0.573, 0.008, Math.PI / 2, 0, 0, 1.1, 0.6, 1);
    for (const sx of [-1, 1]) {
      part(new THREE.ConeGeometry(0.013, 0.075, 8), chrome, sx * 0.045, 0.544, 0.052, 2.55, 0, 0);
    }
    nozzlePos = [0, 0.585, 0.008];
  } else if (id === 'sluiceRake') {
    // Sluice Storm: twin sight-tube tanks strapped either side of a
    // glowing violet core, ribbed hoses merging in a chrome Y coupling
    // and a wide open funnel mouth with a spinning impeller inside.
    handle(black, 0.16, -0.255, 0.03, -0.01);
    part(cyl(0.036, 0.042, 0.06, 12), M(0x312e81, 0.5, 0.4), 0, -0.35, -0.01);
    part(box(0.34, 0.045, 0.1), M(0x4c1d95, 0.45, 0.35), 0, -0.15, 0);
    part(cyl(0.045, 0.055, 0.05, 12), M(0x4c1d95, 0.45, 0.35), 0, -0.165, 0);
    tubeTank(0.066, 0.3, -0.082, -0.125, 0, 0x312e81, 0xecac4c);
    tubeTank(0.066, 0.3, 0.082, -0.125, 0, 0x312e81, 0xecac4c);
    tankPoint = [0, 0.05, 0.075];
    for (const sx of [-1, 1]) {
      part(new THREE.TorusGeometry(0.07, 0.011, 8, 22), M(0x4c1d95, 0.4, 0.45), sx * 0.082, 0.04, 0, Math.PI / 2);
    }
    glowPart(box(0.026, 0.22, 0.036), 0xc4b5fd, 0x8b5cf6, 1.25, 0, 0.02, 0.015);
    part(box(0.34, 0.055, 0.1), M(0x5b21b6, 0.45, 0.35), 0, 0.2, 0);
    part(cyl(0.048, 0.06, 0.07, 16), chrome, 0, 0.3, 0.015);
    for (const sx of [-1, 1]) {
      hose([[sx * 0.08, 0.235, 0], [sx * 0.108, 0.27, 0.02], [sx * 0.062, 0.305, 0.028], [sx * 0.022, 0.298, 0.02]],
        0.024, M(0x1f2937, 0.6, 0.25), M(0x4c1d95, 0.5, 0.4));
    }
    const funnelMat = std({ color: 0x4c1d95, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide });
    part(new THREE.CylinderGeometry(0.112, 0.05, 0.11, 20, 1, true), funnelMat, 0, 0.395, 0.015, 0, 0, 0, 1.35, 1, 0.62);
    glowPart(cyl(0.05, 0.04, 0.02, 14), 0xc4b5fd, 0x8b5cf6, 1.2, 0, 0.352, 0.015);
    glowPart(new THREE.TorusGeometry(0.084, 0.011, 8, 26), 0xc084fc, 0xa855f7, 1.3, 0, 0.402, 0.015, Math.PI / 2, 0, 0, 1.35, 0.62, 1);
    part(new THREE.TorusGeometry(0.114, 0.015, 8, 30), M(0x8b5cf6, 0.35, 0.45), 0, 0.452, 0.015, Math.PI / 2, 0, 0, 1.35, 0.62, 1);
    addSpinner(0, 0.425, 0.045, Math.PI / 2, 0, 0, 8, grp => {
      sm(grp, new THREE.TorusGeometry(0.056, 0.006, 6, 20), M(0x4c1d95, 0.4, 0.45), 0, 0, 0, Math.PI / 2, 0, 0);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5;
        sm(grp, box(0.052, 0.008, 0.022), chrome, Math.cos(a) * 0.03, 0, -Math.sin(a) * 0.03, 0.3, a, 0);
      }
    });
    nozzlePos = [0, 0.465, 0.018];
  } else if (id === 'crustBreaker') {
    // Salt Shredder: orange drum vac with glass window, flanking glow
    // slots, a dark gearbox carrying two counter-rotating steel gears
    // and a flared shredder throat bristling with salt-crystal teeth.
    part(new THREE.SphereGeometry(0.038, 10, 8), M(0x9a3412, 0.5, 0.4), 0, -0.335, -0.01, 0, 0, 0, 1, 0.8, 0.8);
    part(cyl(0.03, 0.036, 0.16, 12), black, 0, -0.25, -0.01, 0, 0, 0, 1, 1, 0.8);
    part(cyl(0.045, 0.055, 0.06, 14), M(0x7c2d12, 0.5, 0.4), 0, -0.165, 0);
    part(cyl(0.11, 0.12, 0.24, 22), M(0xf97316, 0.42, 0.3), 0, -0.02, 0);
    part(cyl(0.126, 0.126, 0.045, 22), M(0x7c2d12, 0.55, 0.35), 0, -0.135, 0);
    part(cyl(0.124, 0.124, 0.045, 22), M(0x7c2d12, 0.55, 0.35), 0, 0.088, 0);
    windowTank(0.085, 0.15, 0, -0.095, 0.112, 0xecac4c, 0x7c2d12);
    for (const sx of [-1, 1]) {
      glowPart(box(0.012, 0.1, 0.02), 0xfdba74, 0xf97316, 1.3, sx * 0.08, -0.02, 0.081, 0, sx * 0.35, 0);
    }
    part(box(0.155, 0.105, 0.06), M(0x3f3f46, 0.55, 0.5), 0, 0.13, 0.058);
    addSpinner(-0.047, 0.132, 0.094, Math.PI / 2, 0, 0, 5, grp => gear(grp, 0.036, 8, M(0x94a3b8, 0.35, 0.7), M(0x334155, 0.5, 0.5)));
    addSpinner(0.047, 0.132, 0.094, Math.PI / 2, 0, 0, -5, grp => gear(grp, 0.036, 8, M(0xcbd5e1, 0.35, 0.65), M(0x334155, 0.5, 0.5)));
    part(cyl(0.108, 0.078, 0.11, 18), M(0x27272a, 0.6, 0.45), 0, 0.165, 0.01, 0, 0, 0, 1.1, 1, 0.72);
    part(new THREE.TorusGeometry(0.1, 0.012, 8, 24), M(0xf97316, 0.45, 0.3), 0, 0.185, 0.01, Math.PI / 2, 0, 0, 1.1, 0.72, 1);
    part(new THREE.TorusGeometry(0.11, 0.012, 8, 26), chrome, 0, 0.221, 0.01, Math.PI / 2, 0, 0, 1.1, 0.72, 1);
    glowPart(cyl(0.084, 0.06, 0.012, 16), 0xfdba74, 0xf97316, 1.1, 0, 0.206, 0.01, 0, 0, 0, 1.1, 1, 0.72);
    for (const [yy, zz, xs] of [[0.245, 0.012, [-0.075, -0.025, 0.025, 0.075]], [0.262, -0.008, [-0.05, 0, 0.05]]]) {
      for (const tx of xs) part(new THREE.ConeGeometry(0.017, 0.07, 5), whiteMat, tx, yy, zz, 0, tx * 4, 0);
    }
    nozzlePos = [0, 0.302, 0.01];
  } else if (id === 'beltScoop') {
    // Mirage Maelstrom: twin sky-blue sight-tube tanks clamped around a
    // glowing vortex core, a translucent funnel and three orbiting
    // comet rings swirling above a central fan.
    handle(black, 0.16, -0.25, 0.03, -0.01);
    part(new THREE.SphereGeometry(0.036, 10, 8), M(0x0c4a6e, 0.5, 0.4), 0, -0.345, -0.01, 0, 0, 0, 1, 0.8, 0.8);
    part(box(0.3, 0.045, 0.1), M(0x0369a1, 0.45, 0.35), 0, -0.145, 0);
    part(cyl(0.045, 0.055, 0.05, 12), M(0x0369a1, 0.45, 0.35), 0, -0.16, 0);
    tubeTank(0.06, 0.31, -0.115, -0.13, 0, 0x0c4a6e, 0xecac4c);
    tubeTank(0.06, 0.31, 0.115, -0.13, 0, 0x0c4a6e, 0xecac4c);
    tankPoint = [0, 0.07, 0.07];
    for (const sx of [-1, 1]) {
      part(new THREE.TorusGeometry(0.064, 0.01, 8, 20), M(0x38bdf8, 0.4, 0.5), sx * 0.115, 0.03, 0, Math.PI / 2);
    }
    part(box(0.31, 0.045, 0.1), M(0x0369a1, 0.45, 0.35), 0, 0.185, 0);
    glowPart(cyl(0.03, 0.04, 0.28, 12), 0x67e8f9, 0x22d3ee, 1.3, 0, 0.06, 0);
    glowPart(cyl(0.014, 0.02, 0.26, 10), 0xe0f2fe, 0x67e8f9, 1.6, 0, 0.06, 0);
    part(new THREE.TorusGeometry(0.064, 0.01, 8, 22), darkSteel, 0, 0.222, 0, Math.PI / 2);
    addSpinner(0, 0.228, 0, 0, 0, 0, 9, grp => fanBlades(grp, 0.058, 8, chrome, darkSteel, 0.022));
    const funnelMat = std({ color: 0x38bdf8, roughness: 0.2, metalness: 0.1,
      transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    part(new THREE.CylinderGeometry(0.105, 0.05, 0.2, 22, 1, true), funnelMat, 0, 0.34, 0);
    glowPart(new THREE.TorusGeometry(0.105, 0.008, 8, 28), 0x67e8f9, 0x22d3ee, 1.25, 0, 0.44, 0, Math.PI / 2);
    const beadMat = std({ color: 0xe0f2fe, emissive: 0x67e8f9, emissiveIntensity: 1.5, roughness: 0.3 });
    glows.push({ mat: beadMat, base: 1.5 });
    const swirlRing = (y, r, speed, mat, beadA) => {
      addSpinner(0, y, 0, 0, 0, 0, speed, grp => {
        sm(grp, new THREE.TorusGeometry(r, 0.006, 6, 26), mat, 0, 0, 0, Math.PI / 2);
        sm(grp, new THREE.SphereGeometry(0.014, 8, 6), beadMat, Math.cos(beadA) * r, 0, -Math.sin(beadA) * r);
      });
    };
    swirlRing(0.28, 0.064, 5.5, M(0x7dd3fc, 0.3, 0.45), 0);
    swirlRing(0.335, 0.082, -4.2, M(0x38bdf8, 0.3, 0.45), 0.9);
    swirlRing(0.395, 0.099, 3.4, M(0xbae6fd, 0.3, 0.45), 2);
    nozzlePos = [0, 0.45, 0];
  } else if (id === 'shardHook') {
    // Glass Phantom: translucent hexagonal ice crystal filled with a
    // sand core, floating halo ring with three orbiting glass shards,
    // side crystal fins and a faceted nozzle with a glowing tip.
    part(cyl(0.026, 0.032, 0.26, 8), M(0xcbd5e1, 0.35, 0.35), 0, -0.23, 0, 0, 0, 0, 1, 1, 0.8);
    part(new THREE.TorusGeometry(0.032, 0.008, 6, 14), M(0x7dd3fc, 0.3, 0.45), 0, -0.31, 0, Math.PI / 2, 0, 0, 1, 0.8, 1);
    glowPart(new THREE.OctahedronGeometry(0.032, 0), 0x7dd3fc, 0x38bdf8, 1.3, 0, -0.36, 0, 0, 0, 0, 0.8, 1, 0.8);
    const bodyPts = [[0.034, -0.12], [0.088, -0.04], [0.112, 0.06], [0.092, 0.17], [0.046, 0.26]]
      .map(p => new THREE.Vector2(p[0], p[1]));
    const bodyMat = std({ color: 0x7dd3fc, roughness: 0.15, metalness: 0.25,
      transparent: true, opacity: 0.55, flatShading: true, side: THREE.DoubleSide, depthWrite: false });
    part(new THREE.LatheGeometry(bodyPts, 6), bodyMat, 0, 0.02, 0);
    const coreGeo = cyl(0.032, 0.062, 0.25, 6);
    coreGeo.translate(0, 0.125, 0);
    const coreFill = new THREE.Mesh(coreGeo, sandFillMat(0xecac4c));
    coreFill.position.set(0, -0.075, 0);
    g.add(coreFill);
    tankFills.push({ mesh: coreFill });
    const haloMat = std({ color: 0x7dd3fc, emissive: 0x38bdf8, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.2 });
    part(new THREE.TorusGeometry(0.14, 0.008, 8, 32), haloMat, 0, 0.29, 0, Math.PI / 2);
    glows.push({ mat: haloMat, base: 1.4 });
    const shardMat = std({ color: 0xbae6fd, roughness: 0.1, metalness: 0.3, emissive: 0x38bdf8,
      emissiveIntensity: 0.5, flatShading: true, transparent: true, opacity: 0.85 });
    glows.push({ mat: shardMat, base: 0.5 });
    addSpinner(0, 0.29, 0, 0, 0, 0, 2.6, grp => {
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI * 2 / 3;
        const shard = sm(grp, new THREE.OctahedronGeometry(0.03, 0), shardMat,
          Math.cos(a) * 0.14, (i - 1) * 0.025, -Math.sin(a) * 0.14);
        shard.scale.set(0.65, 1.25, 0.65);
        shard.rotation.z = a + 0.4;
      }
    });
    const crystalMat = std({ color: 0xbae6fd, roughness: 0.16, metalness: 0.35, flatShading: true });
    const crystalLight = std({ color: 0xe0f2fe, roughness: 0.14, metalness: 0.4, flatShading: true });
    for (const sx of [-1, 1]) {
      part(new THREE.ConeGeometry(0.026, 0.11, 5), crystalLight, sx * 0.105, 0.235, 0, 0, 0, sx * -0.55);
    }
    part(cyl(0.042, 0.05, 0.06, 6), crystalLight, 0, 0.3, 0);
    part(cyl(0.036, 0.052, 0.16, 6), crystalMat, 0, 0.42, 0);
    part(cyl(0.07, 0.036, 0.075, 6), crystalLight, 0, 0.535, 0, 0, 0, 0, 1, 1, 0.75);
    glowPart(new THREE.TorusGeometry(0.066, 0.008, 8, 24), 0xffffff, 0x7dd3fc, 1.5, 0, 0.568, 0, Math.PI / 2, 0, 0, 1, 0.75, 1);
    nozzlePos = [0, 0.582, 0];
    tankPoint = [0, 0.07, 0];
  } else if (id === 'kilnScoop') {
    // Solar Pharaoh: obsidian octagonal canister with gold and lapis
    // collars, a sand-filled gold window, spread gilded wings behind,
    // a glowing sun held in a spinning armillary cage and a lotus-petal
    // funnel mouth with a glowing rim.
    const obsidian = std({ color: 0x1c1917, roughness: 0.35, metalness: 0.45, flatShading: true });
    const gold = M(0xfbbf24, 0.3, 0.8), goldLight = M(0xfde68a, 0.25, 0.75);
    const lapis = M(0x1d4ed8, 0.3, 0.35);
    part(cyl(0.03, 0.036, 0.2, 10), M(0x1c1917, 0.6, 0.2), 0, -0.215, 0, 0, 0, 0, 1, 1, 0.8);
    part(new THREE.SphereGeometry(0.038, 10, 8), gold, 0, -0.33, 0, 0, 0, 0, 1, 0.8, 0.8);
    part(new THREE.TorusGeometry(0.04, 0.009, 6, 16), gold, 0, -0.285, 0, Math.PI / 2, 0, 0, 1, 0.8, 1);
    part(cyl(0.098, 0.104, 0.28, 8), obsidian, 0, 0.02, 0, 0, Math.PI / 8, 0);
    part(cyl(0.11, 0.108, 0.05, 8), gold, 0, -0.115, 0, 0, Math.PI / 8, 0);
    part(cyl(0.107, 0.107, 0.026, 20), lapis, 0, -0.085, 0);
    part(cyl(0.104, 0.1, 0.05, 8), gold, 0, 0.165, 0, 0, Math.PI / 8, 0);
    part(cyl(0.106, 0.106, 0.026, 20), lapis, 0, 0.14, 0);
    windowTank(0.08, 0.14, 0, -0.03, 0.098, 0xf5c542, 0xb45309);
    /* Gilded wing: a tapered blade swept along a curved spine, with an
       elliptical cross-section (chord down the span, real thickness across
       it), so it reads as a wing from any angle instead of a flat sheet
       seen edge-on. */
    function wing(sgn, mat) {
      const SP = 14, AR = 12;
      const pos = [], idx = [];
      for (let i = 0; i <= SP; i++) {
        const t = i / SP;
        const px = sgn * (0.05 + 0.31 * t - 0.04 * t * t);
        const py = 0.055 + 0.30 * Math.pow(t, 0.9) - 0.06 * t * t;
        const pz = -0.118 - 0.05 * Math.sin(Math.PI * t);
        const chord = 0.15 * Math.pow(1 - t, 0.75) + 0.012;
        const thick = 0.032 * Math.pow(1 - t, 0.7) + 0.005;
        const sweep = 0.085 * t * t; // trailing edge lags behind the leading edge
        for (let k = 0; k <= AR; k++) {
          const a = (k / AR) * Math.PI * 2;
          pos.push(px, py + Math.cos(a) * chord * 0.5 - sweep, pz + Math.sin(a) * thick * 0.5);
        }
      }
      const row = AR + 1;
      for (let i = 0; i < SP; i++) for (let k = 0; k < AR; k++) {
        const a = i * row + k, b = a + 1, c = a + row, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return part(geo, mat, 0, 0, 0);
    }
    for (const sgn of [-1, 1]) {
      wing(sgn, gold);
      // bright leading-edge rib so the sweep reads even in silhouette
      const rib = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        rib.push([sgn * (0.05 + 0.31 * t - 0.04 * t * t),
          0.055 + 0.30 * Math.pow(t, 0.9) - 0.06 * t * t + (0.15 * Math.pow(1 - t, 0.75) + 0.012) * 0.5,
          -0.118 - 0.05 * Math.sin(Math.PI * t)]);
      }
      hose(rib, 0.007, goldLight, null, 18);
    }
    part(cyl(0.045, 0.062, 0.08, 10), M(0xb45309, 0.35, 0.7), 0, 0.215, 0);
    part(cyl(0.07, 0.04, 0.05, 12), gold, 0, 0.28, 0);
    glowPart(new THREE.SphereGeometry(0.062, 18, 12), 0xffe066, 0xf59e0b, 1.5, 0, 0.34, 0.01);
    addSpinner(0, 0.34, 0.01, 0, 0, 0, 2.8, grp => {
      sm(grp, new THREE.TorusGeometry(0.088, 0.006, 6, 26), gold, 0, 0, 0, 0.5, 0, 0);
      sm(grp, new THREE.TorusGeometry(0.088, 0.006, 6, 26), goldLight, 0, 0, 0, -0.6, 0, Math.PI / 2);
      sm(grp, new THREE.TorusGeometry(0.092, 0.005, 6, 26), M(0xb45309, 0.35, 0.7), 0, 0, 0, Math.PI / 2, 0, 0);
    });
    const goldDS = std({ color: 0xfbbf24, roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide });
    part(cyl(0.046, 0.05, 0.02, 12), M(0x1c1917, 0.5, 0.4), 0, 0.425, 0.005);
    part(new THREE.CylinderGeometry(0.094, 0.044, 0.13, 16, 1, true), goldDS, 0, 0.49, 0.005);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + Math.PI / 8;
      part(new THREE.ConeGeometry(0.024, 0.08, 6), goldLight,
        Math.cos(a) * 0.098, 0.565, 0.005 + Math.sin(a) * 0.098,
        Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 1, 1, 0.7);
    }
    part(cyl(0.066, 0.07, 0.016, 16), M(0x1c1917, 0.55, 0.4), 0, 0.55, 0.005);
    glowPart(new THREE.TorusGeometry(0.082, 0.008, 8, 28), 0xffe066, 0xfbbf24, 1.4, 0, 0.56, 0.005, Math.PI / 2);
    nozzlePos = [0, 0.606, 0.005];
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
  // Vacuum rig anchors are parented pre-scale so they follow the model:
  // the nozzle tip drives the suction cone/pour stream, the tank window
  // is the catch-stream target.
  const def = (typeof TOOLS !== 'undefined' && TOOLS[id]) || {};
  const kind = def.kind || 'dig';
  let nozzle = null, tank = null, suction = null;
  if (kind === 'vacuum') {
    nozzle = new THREE.Object3D();
    nozzle.position.set(nozzlePos ? nozzlePos[0] : 0,
      nozzlePos ? nozzlePos[1] : 0.5, nozzlePos ? nozzlePos[2] : 0);
    g.add(nozzle);
    tank = new THREE.Object3D();
    const tp = tankPoint || nozzlePos || [0, 0.2, 0];
    tank.position.set(tp[0], tp[1], tp[2]);
    g.add(tank);
    suction = makeSuction(SUCTION_COLOR, SUCTION_RADIUS, SUCTION_LENGTH);
    suction.group.position.copy(nozzle.position);
    g.add(suction.group);
  }
  return { group: g, kind, tankFills, spinners, glows, suction, nozzle, tank,
    moundPos: moundPos.map(v => v * s),
    moundBase: moundBase.map(v => v * s) };
}

/* Textured, grainy multi-tone sand heap inside the held tool: uses
   organic displaced spheres with sand grain colour + normal maps plus
   dense surface granules so it reads as real sand, not a smooth blob. */
let _moundMap = null, _moundNorm = null;
function makeSandMound() {
  const mound = new THREE.Group();
  if (!_moundMap && typeof looseTexture === 'function') {
    _moundMap = looseTexture().clone();
    _moundMap.repeat.set(2.2, 2.2);
    _moundMap.needsUpdate = true;
  }
  if (!_moundNorm && typeof looseNormalTexture === 'function') {
    _moundNorm = looseNormalTexture().clone();
    _moundNorm.repeat.set(2.2, 2.2);
    _moundNorm.needsUpdate = true;
  }
  const sandMat = (hex) => std({
    color: hex,
    map: _moundMap || null,
    normalMap: _moundNorm || null,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.96,
    metalness: 0,
    emissive: 0xd99b38,
    emissiveIntensity: 0
  });
  const baseMat = sandMat(0xd6a662);
  const midMat = sandMat(0xf0c980);
  const topMat = sandMat(0xfbe09c);
  const lumpySphere = (r, wSeg, hSeg, seed) => {
    const geo = new THREE.SphereGeometry(r, wSeg, hSeg);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = Math.sin(x * 75 + seed) * Math.cos(y * 82 + seed * 1.3) * Math.sin(z * 78 + seed * 0.7);
      const k = 1 + n * 0.10;
      p.setXYZ(i, x * k, y * k, z * k);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const heapBase = new THREE.Mesh(lumpySphere(0.062, 16, 12, 1.7), baseMat);
  heapBase.scale.set(1.05, 0.84, 1.05);
  mound.add(heapBase);
  const heapMid = new THREE.Mesh(lumpySphere(0.052, 16, 12, 4.3), midMat);
  heapMid.position.set(0, 0.022, 0.004); heapMid.scale.set(0.95, 0.76, 0.95);
  mound.add(heapMid);
  const heapTop = new THREE.Mesh(lumpySphere(0.036, 14, 10, 7.9), topMat);
  heapTop.position.set(-0.004, 0.041, 0.006); heapTop.scale.set(0.88, 0.62, 0.88);
  mound.add(heapTop);
  const grainGeo = new THREE.DodecahedronGeometry(1, 0);
  const mats = [baseMat, midMat, topMat];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996;
    const rad = 0.012 + (i % 5) * 0.0085;
    const gx = Math.cos(a) * rad;
    const gz = Math.sin(a) * rad;
    const gy = 0.056 - rad * 0.58 + ((i % 3) - 1) * 0.004;
    const gr = 0.0055 + (i % 4) * 0.0022;
    const grain = new THREE.Mesh(grainGeo, mats[i % 3]);
    grain.position.set(gx, gy, gz);
    grain.rotation.set(i * 0.8, i * 1.4, i * 0.5);
    grain.scale.set(gr, gr * 0.72, gr * 0.9);
    mound.add(grain);
  }
  mound.userData.mats = mats;
  return mound;
}

/* Shop-shelf display model: the real hand model, heaped with sand,
   turned a touch so its depth reads from the counter. */
function miniTool(id) {
  const built = buildToolModel(id);
  const g = new THREE.Group();
  built.group.position.y = 0.42;
  g.add(built.group);
  if (built.kind === 'vacuum') {
    setToolFill(built, 0.7);
    for (const sp of built.spinners) sp.o.rotation.y = 0.6;
  } else {
    // single-mesh heap on the shelf (draw calls: seven full mounds
    // would cost 35 calls for a background prop)
    const heap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 9),
      std({ color: 0xe8b977, roughness: 0.95 }));
    heap.position.set(built.moundPos[0], built.moundPos[1] + 0.42, built.moundPos[2]);
    heap.scale.set(built.moundBase[0] * 0.95, built.moundBase[1] * 0.8,
      built.moundBase[2] * 0.95);
    g.add(heap);
  }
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
    const price = '$' + formatMoneyWhole(it.price);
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
  const pt = propTextures();
  const blue = std({ color: 0x1686b8, map: pt.drumMetal, roughness: 0.52, metalness: 0.18 });
  const white = std({ color: 0xf1f5f9, roughness: 0.58 });
  const wood = std({ color: 0xb6814b, map: pt.crateWood, roughness: 0.82 });
  const darkWood = std({ color: 0x734924, map: pt.crateWood, roughness: 0.88 });
  const metalTrim = std({ color: 0x334155, roughness: 0.5, metalness: 0.55 });
  // back wall + side cheeks (open front) + corner trim
  const back = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 0.18), blue);
  back.position.set(0, 1.3, 0); back.castShadow = true; g.add(back);
  [-1.72, 1.72].forEach(px => {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 2.2), blue);
    cheek.position.set(px, 1.3, 0); cheek.castShadow = true; g.add(cheek);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.64, 0.18), darkWood);
    post.position.set(px, 1.32, 1.5); post.castShadow = true; g.add(post);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.24), metalTrim);
    plinth.position.set(px, 0.08, 1.5); g.add(plinth);
    // diagonal awning support bracket
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.65, 0.07), metalTrim);
    brace.position.set(px, 2.15, 1.72); brace.rotation.x = 0.78; g.add(brace);
  });
  // counter with panelled front kick + timber top
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.95, 0.65), white);
  counter.position.set(0, 0.48, 1.0); counter.castShadow = true; g.add(counter);
  const counterKick = new THREE.Mesh(new THREE.BoxGeometry(3.54, 0.14, 0.68), metalTrim);
  counterKick.position.set(0, 0.07, 1.0); g.add(counterKick);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.66, 0.09, 0.8), wood);
  counterTop.position.set(0, 1.0, 1.0); g.add(counterTop);
  // small till/keypad box on the counter beside the screen
  const till = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.28), metalTrim);
  till.position.set(-0.55, 1.10, 1.02); g.add(till);
  // shelves with the actual catalog on display
  [1.55, 2.15].forEach(sy => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.08, 0.55), wood);
    shelf.position.set(0, sy, 0.72); g.add(shelf);
  });
  // B8: the catalog tools are real models (same builder as the hand tool),
  // The five catalog tools used to be fanned across the stall mouth on the
  // shop floor. They now stand on the display table outside the stall (see
  // makeDisplayTable), so the floor stays clear for the walk-up and the
  // display reads from the walkway on both faces.
  const bagS = miniBag(0.55); bagS.position.set(-1.25, 2.19, 0.72); g.add(bagS);
  const bagL = miniBag(0.62); bagL.position.set(-0.72, 2.19, 0.72); g.add(bagL);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.55, 0.55), wood);
  crate.position.set(1.25, 1.87, 0.72); crate.castShadow = true; g.add(crate);
  // canopy: striped, front edge below the sign so it never hides it
  const awningTex = stripeTexture('#ffffff', '#147cac');
  awningTex.wrapS = THREE.RepeatWrapping; awningTex.repeat.set(2, 1); // ~0.5 m stripes (4.3)
  const awningMat = std({ map: awningTex, roughness: 0.8, side: THREE.DoubleSide });
  const canopy = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.25), awningMat);
  canopy.position.set(0, 2.26, 2.05); canopy.rotation.x = -0.5; canopy.castShadow = true; g.add(canopy);
  // awning valance/frieze hanging from the canopy front edge
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.3), awningMat);
  valance.position.set(0, 1.84, 2.55); valance.castShadow = true; g.add(valance);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.14, 3.2), darkWood);
  roof.position.set(0, 2.67, 0); roof.castShadow = true; g.add(roof);
  // lit sign above the canopy + price board on the counter front
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.95),
    new THREE.MeshBasicMaterial({ map: plateTexture('DESERT SUPPLY', '#ffffff', '#147cac') }));
  sign.position.set(0, 2.99, 1.52); sign.userData.flipText = true; g.add(sign);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.1), darkWood);
  signBack.position.set(0, 2.99, 1.45); g.add(signBack);
  [-1.4, 1.4].forEach(px => {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.4, 0.09), darkWood);
    strut.position.set(px, 2.82, 1.46); g.add(strut);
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
  board.position.set(1.15, 1.62, 1.34); board.rotation.x = -0.08;
  board.userData.flipText = true; g.add(board);
  // string lights hanging under the awning's front edge
  const bulbMat = std({ color: 0xfff2cc, emissive: 0xffc766, emissiveIntensity: 1.8, roughness: 0.4 });
  const bulbGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const wireMat = std({ color: 0x1f2937, roughness: 0.7, metalness: 0.3 });
  const a = new THREE.Vector3(-1.72, 2.24, 2.5), b = new THREE.Vector3(1.72, 2.24, 2.5);
  const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= 0.38;
  const wire = (p, q) => {
    const d = new THREE.Vector3().subVectors(q, p);
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, d.length(), 6), wireMat);
    seg.position.copy(p).addScaledVector(d, 0.5);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(seg);
  };
  let prevP = null;
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const p = new THREE.Vector3()
      .addScaledVector(a, (1 - t) * (1 - t))
      .addScaledVector(mid, 2 * (1 - t) * t)
      .addScaledVector(b, t * t);
    if (prevP) wire(prevP, p);
    if (i > 0 && i < 10) {
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(p.x, p.y - 0.1, p.z); g.add(bulb);
      wire(p, new THREE.Vector3(p.x, p.y - 0.04, p.z));
    }
    prevP = p;
  }
  // every kiosk mesh receives shadows so the canopy shadow lands on the
  // counter, wooden top/shelves, back wall and side cheeks (4.3)
  g.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  g.position.set(terminalPos.x, 0.03, terminalPos.z);
  scene.add(g);
  addBoxCollider(terminalPos.x, terminalPos.z, 1.95, 1.75); // both faces + counters
  /* One shop, two faces: the finished kiosk is mirrored through z = 0, so
     whichever face the player stands at shows the same roof, awning,
     counter, sign, price board and lights. Materials are cloned once per
     original and made double-sided, because the negative scale reverses
     the face winding. */
  const backFace = g.clone(true);
  backFace.scale.z = -1;
  const sideCache = new Map();
  backFace.traverse(o => {
    if (!o.isMesh || !o.material) return;
    let m = sideCache.get(o.material.uuid);
    if (!m) {
      m = o.material.clone();
      m.side = THREE.DoubleSide;
      if (o.userData.flipText && m.map) {
        // a mirrored face also mirrors its lettering, so flip the map back
        m.map = m.map.clone();
        m.map.wrapS = THREE.RepeatWrapping;
        m.map.repeat.x = -1;
        m.map.offset.x = 1;
        m.map.needsUpdate = true;
      }
      sideCache.set(o.material.uuid, m);
    }
    o.material = m;
  });
  backFace.position.copy(g.position);
  scene.add(backFace);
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
  // Keep the asphalt parking lot underneath clean and uninterrupted (no
  // overlapping brown disc, yellow ring, or floor arrow stickers).
  scene.add(g);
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
  [[-6.4, 7.4], [6.4, 7.4]].forEach(([lx, lz]) => {
    const poleMat = std({ color: 0x374151, roughness: 0.55, metalness: 0.55 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.36, 10), poleMat);
    base.position.set(lx, 0.18, lz); base.castShadow = true; scene.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.1, 3.55, 10), poleMat);
    pole.position.set(lx, 1.82, lz); pole.castShadow = true; scene.add(pole);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.12, 10), poleMat);
    collar.position.set(lx, 3.45, lz); scene.add(collar);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10),
      std({ color: 0xfff2cc, emissive: 0xffc766, emissiveIntensity: 1.6, roughness: 0.35 }));
    head.position.set(lx, 3.74, lz); scene.add(head);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.14, 12), poleMat);
    cap.position.set(lx, 3.96, lz); scene.add(cap);
    colliders.push({ x: lx, z: lz, r: 0.3 });
  });
  makeHubDetails(); // Phase 2 hub dressing on hubFx.group (below)
  g.position.x = HUB_DX; // lot centre (0 now: the lot is inside the yard)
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
  const pt = propTextures();
  const wood = std({ color: 0xd9a870, map: pt.crateWood, roughness: 0.85 });
  const darkWood = std({ color: 0x734924, map: pt.crateWood, roughness: 0.9 });
  const dark = std({ color: 0x1f2937, roughness: 0.6, metalness: 0.4 });
  const grey = std({ color: 0x6b7280, roughness: 0.5, metalness: 0.6 });
  // thin cylinder between two points (awning struts, string-light wire)
  const strut = (a, b, r, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 6), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(m);
  };
  // stacked wooden shipping crates with plank texture, cross-braces & corner trim
  const crateStack = (x, z, rotY) => {
    const stack = new THREE.Group();
    const crate = (s, y, ry) => {
      const c = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), wood);
      box.castShadow = true; box.receiveShadow = true; c.add(box);
      [-0.34, 0, 0.34].forEach(f => {
        [1, -1].forEach(side => {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(s + 0.03, s * 0.11, 0.035), darkWood);
          slat.position.set(0, f * s, side * (s / 2 + 0.01)); c.add(slat);
        });
      });
      [1, -1].forEach(side => {
        const diag = new THREE.Mesh(new THREE.BoxGeometry(s * 1.12, s * 0.09, 0.03), darkWood);
        diag.position.set(0, 0, side * (s / 2 + 0.012));
        diag.rotation.z = side * 0.76;
        c.add(diag);
      });
      const lid = new THREE.Mesh(new THREE.BoxGeometry(s + 0.05, 0.06, s + 0.05), darkWood);
      lid.position.y = s / 2 + 0.02; lid.castShadow = true; c.add(lid);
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
  // weathered steel oil drums with rolled ribs, rim rings & top bung cap
  const barrel = (x, z, color) => {
    const b = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 18),
      std({ color, map: pt.drumMetal, roughness: 0.45, metalness: 0.48 }));
    body.position.y = 0.48; body.castShadow = true; body.receiveShadow = true; b.add(body);
    [0.04, 0.30, 0.64, 0.92].forEach(y => {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.342, 0.022, 6, 20), dark);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = y; b.add(rib);
    });
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.03, 18), grey);
    lid.position.y = 0.96; b.add(lid);
    const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 10), dark);
    bung.position.set(0.14, 0.985, 0.08); b.add(bung);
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
  /* The SHOP sign stood out on the plaza asphalt by the cactus, a long way
     from the shop. It now stands beside the crate stack on the display
     table's north run, where it marks the walk to the stall, clear of the
     walkway and of the table itself. */
  aFrame(-11.6, 9.0, -0.55, 'SHOP', '#ffffff', '#1e6fd9');
  // potted ribbed saguaro cacti with terracotta texture, soil & flower bud
  const cactus = (x, z) => {
    const c = new THREE.Group();
    const potMat = std({ color: 0xffffff, map: pt.terracotta, roughness: 0.88 });
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.24, 0.48, 16), potMat);
    pot.position.y = 0.24; pot.castShadow = true; pot.receiveShadow = true; c.add(pot);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.35, 0.09, 16),
      std({ color: 0xe6d4c2, map: pt.terracotta, roughness: 0.9 }));
    rim.position.y = 0.48; rim.castShadow = true; c.add(rim);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.02, 14),
      std({ color: 0x5c3e26, roughness: 0.98 }));
    soil.position.y = 0.47; c.add(soil);
    const green = std({ color: 0xffffff, map: pt.cactusSkin, roughness: 0.82 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.19, 0.95, 14), green);
    trunk.position.y = 0.98; trunk.castShadow = true; c.add(trunk);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 10), green);
    top.position.y = 1.45; c.add(top);
    const flower = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.09, 7),
      std({ color: 0xf43f5e, roughness: 0.7 }));
    flower.position.y = 1.63; flower.rotation.x = Math.PI; c.add(flower);
    [[1, 1.05], [-1, 0.85]].forEach(([s, y]) => {
      const out = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.095, 0.32, 12), green);
      out.rotation.z = Math.PI / 2; out.position.set(s * 0.27, y, 0); out.castShadow = true; c.add(out);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), green);
      elbow.position.set(s * 0.43, y, 0); c.add(elbow);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.095, 0.42, 12), green);
      up.position.set(s * 0.43, y + 0.21, 0); up.castShadow = true; c.add(up);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), green);
      tip.position.set(s * 0.43, y + 0.42, 0); c.add(tip);
    });
    c.position.set(x, 0.03, z);
    g.add(c);
    colliders.push({ x, z, r: 0.36 });
  };
  cactus(2.5, 13.6); cactus(-2.5, 13.6);
  // spare bags by the kiosk counter; a shovel leaning on the hopper crates
  // spare bags kept left of the shop, clear of the stall mouth so the tool
  // display reads from the walkway on both faces
  const bagA = miniBag(1.25); bagA.position.set(-13.5, 0.03, 12.4); g.add(bagA);
  const bagB = miniBag(1.0); bagB.position.set(-13.4, 0.03, 13.5); bagB.rotation.y = 0.6; g.add(bagB);
  colliders.push({ x: -11.7, z: 9.9, r: 0.45 });
  const lean = miniTool('shovel'); lean.scale.setScalar(1.35);
  lean.position.set(5.45, 0.03, 11.3); lean.rotation.z = -0.32; lean.rotation.y = -0.4;
  g.add(lean);
  // sand spills by the hopper chute (walk-over dressing, no collider)
  const spillMat = std({ color: 0xe8c37a, roughness: 0.95 });
  [[2.35, 11.95, 0.6], [4.85, 11.8, 0.45], [3.1, 12.35, 0.35]].forEach(([x, z, r]) => {
    const spill = new THREE.Mesh(new THREE.ConeGeometry(r, r * 0.38, 14), spillMat);
    spill.position.set(x, 0.07 + r * 0.19, z); spill.receiveShadow = true; g.add(spill);
  });
  // string lights: gantry beam -> each roof, sagging wire + socketed warm bulbs
  const bulbMat = std({ color: 0xfff6d6, emissive: 0xffc766, emissiveIntensity: 1.9, roughness: 0.3 });
  const socketMat = std({ color: 0x2b3038, roughness: 0.55, metalness: 0.5 });
  const brassMat = std({ color: 0xb48a3e, roughness: 0.4, metalness: 0.7 });
  const bulbGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const sockGeo = new THREE.CylinderGeometry(0.032, 0.044, 0.055, 8);
  const capRingGeo = new THREE.TorusGeometry(0.042, 0.010, 6, 12);
  // skipBulbs: the string from the gantry's east anchor to the shop roof
  // corner crosses the SAND HUB sign, and its first two bulbs land right
  // over the lettering; those two bulbs (and their drop wires) are
  // omitted, the sagging wire itself stays.
  const stringLights = (a, b, skipBulbs) => {
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= 0.55;
    let prev = null;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const p = new THREE.Vector3()
        .addScaledVector(a, (1 - t) * (1 - t))
        .addScaledVector(mid, 2 * (1 - t) * t)
        .addScaledVector(b, t * t);
      if (prev) strut(prev, p, 0.015, dark);
      if (i > 0 && i < 10 && i > (skipBulbs || 0)) {
        const sock = new THREE.Mesh(sockGeo, socketMat);
        sock.position.set(p.x, p.y - 0.055, p.z); g.add(sock);
        const collar = new THREE.Mesh(capRingGeo, brassMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(p.x, p.y - 0.082, p.z); g.add(collar);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.scale.set(0.95, 1.18, 0.95);
        bulb.position.set(p.x, p.y - 0.135, p.z); g.add(bulb);
        strut(p, new THREE.Vector3(p.x, p.y - 0.035, p.z), 0.012, dark);
      }
      prev = p;
    }
  };
  const roofEdgeE = new THREE.Vector3(terminalPos.x + 2.0, 2.74, terminalPos.z);
  const roofEdgeN = new THREE.Vector3(terminalPos.x, 2.74, terminalPos.z - 1.6);
  const anchorPost = (x, y, z) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.28, 0.10), dark);
    post.position.set(x, y - 0.14, z); g.add(post);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 6, 12), brassMat);
    ring.position.set(x, y, z); g.add(ring);
  };
  anchorPost(1.7, 4.3, 12.9); anchorPost(-1.7, 4.3, 12.9);
  anchorPost(roofEdgeE.x, 2.74, roofEdgeE.z);
  anchorPost(roofEdgeN.x, 2.74, roofEdgeN.z);
  stringLights(new THREE.Vector3(1.7, 4.3, 12.9), new THREE.Vector3(4.85, 3.68, 11.25));  // gantry -> hopper rim
  stringLights(new THREE.Vector3(-1.7, 4.3, 12.9), roofEdgeE);                            // gantry -> shop roof edge
  stringLights(new THREE.Vector3(1.7, 4.3, 12.9), roofEdgeN, 2);                          // gantry -> shop roof corner
}

/* Per-frame hub readouts: scale text (redrawn on change only), status lamp
   colour, tank fill level (cycles every 500 kg sold, derived from the
   persisted totalRemoved so no save-schema change is needed). */
function updateHub() {
  if (window.TreasureModels) TreasureModels.update(performance.now());
  if (skyDomeMat && typeof stormState !== 'undefined') {
    skyDomeMat.uniforms.uStormMix.value = stormState.cur.mix;
    skyDomeMat.uniforms.uStorm.value.copy(stormState.dustColor);
  }
  if (backdropUniforms && typeof stormState !== 'undefined') {
    backdropUniforms.uStormMix.value = stormState.cur.mix;
    backdropUniforms.uStormColor.value.copy(stormState.dustColor);
    backdropUniforms.uFogNear.value = stormState.cur.near;
    backdropUniforms.uFogFar.value = stormState.cur.far;
  }
  if (backdropDustTex && typeof stormState !== 'undefined') {
    backdropDustTex.offset.x = (performance.now() * 0.0000038) % 1;
    if (backdropDustMat) backdropDustMat.opacity = 0.96 * (1 - stormState.cur.mix * 0.75);
  }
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
  if (hubState.tankFills) {
    const frac = ((state.totalRemoved % 500) / 500);
    const h = Math.max(0.02, frac);
    for (const f of hubState.tankFills) {
      f.scale.y = h;
      f.position.y = 0.68 + (h - 1) * 0.67;
    }
  }
}


function makeGate() {
  const g = new THREE.Group();
  const postMat = std({ color: 0x8b5e3c, roughness: 0.8 });
  [-GATE.half, GATE.half].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.6, 0.6), postMat);
    post.position.set(px, 1.8, 0); post.castShadow = true; g.add(post);
    addBoxCollider(GATE.x + px, GATE.z, 0.35, 0.35, false, 'wall');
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
/* Container wall (Ahmed's reference photo): the yard is enclosed by one
   continuous wall of shipping-container panels. Panels abut edge to edge
   with only a thin seam between them, every panel is the same height so the
   top line runs unbroken around the corners, the corrugation and the door
   hardware are drawn into the panel texture, and the container colours
   (red / blue / teal / grey / orange) cycle so no two neighbours match.
   The wall stands on the yard line (YARD_WALL, js/core.js) with the gate
   span left open on the north run. */
const WALL_H = 2.6;      // one 20-ft container: every panel the same height
const WALL_T = 0.24;     // panel thickness
const WALL_BURY = 0.6;   // foot buried under the sand, so no gap on any slope
let wallPanelGeo = null, wallMats = null, wallTrimMat = null;
let fencePanelCount = 0;
// Panels are collected as transforms while the runs are laid out, then
// merged into one mesh per colour plus one trim mesh and one door mesh
// (PR #64 perf fix, kept): the whole wall is a handful of draw calls.
const wallPanelTransforms = [[], [], [], [], []];
const wallDoorTransforms = [];
const wallRunTrims = [];      // continuous cap + kick plate, one pair per run
const fencePostPositions = []; // corner posts only
/* Container paint, base and shaded rib (from Ahmed's reference photo). */
const WALL_COLOURS = [
  ['#bf3b2c', '#93291d'],  // container red
  ['#35618c', '#26486b'],  // container blue
  ['#1f6f74', '#155055'],  // teal
  ['#9ba4a9', '#7b8489'],  // weathered grey
  ['#bf6a2b', '#8f4b1c']   // container orange
];
// The cycle runs through every run and every corner, so two neighbouring
// panels never share a colour and the pattern does not restart at a corner.
const WALL_COLOUR_ORDER = [0, 2, 1, 4, 3, 0, 3, 1, 4, 2];
/* Panel texture: vertical container corrugation (8 ribs per metre, lit edge
   and shaded face), a thin dark seam down both edges so neighbouring panels
   read as separate boxes, and on door panels the two leaves with their
   locking bars, hinges and the horizontal door header. */
function containerTexture(a, b, door) {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = a; g.fillRect(0, 0, s, s);
    const ribs = 8, w = s / ribs;
    for (let i = 0; i < ribs; i++) {
      const x = i * w;
      g.fillStyle = b; g.fillRect(x + w * 0.5, 0, w * 0.5, s);
      g.fillStyle = 'rgba(255,255,255,.13)'; g.fillRect(x, 0, 2, s);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + w * 0.5 - 2, 0, 2, s);
    }
    if (door) {
      // two leaves: centre split, 4 locking bars per leaf, hinge plates
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(s / 2 - 2, 0, 4, s);
      const bar = (x) => {
        g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(x - 4, 0, 8, s);
        g.fillStyle = 'rgba(255,255,255,.30)'; g.fillRect(x - 2, 0, 3, s);
      };
      [0.09, 0.2, 0.8, 0.91].forEach(f => bar(s * f));
      g.fillStyle = 'rgba(0,0,0,.30)';
      g.fillRect(0, s * 0.06, s, 3); g.fillRect(0, s * 0.94, s, 3);
      g.fillStyle = 'rgba(255,255,255,.10)';
      g.fillRect(0, s * 0.06 + 3, s, 2); g.fillRect(0, s * 0.94 + 3, s, 2);
      [0.22, 0.44, 0.66, 0.88].forEach(f => {
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(s * 0.03, s * f, 10, 6);
        g.fillRect(s * 0.97 - 10, s * f, 10, 6);
      });
    }
    // seam: a thin dark line at both panel edges, nothing else
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.fillRect(0, 0, 3, s); g.fillRect(s - 3, 0, 3, s);
  }, 1);
}
function ensureFenceAssets() {
  if (wallPanelGeo) return;
  wallPanelGeo = new THREE.BoxGeometry(1, WALL_H + WALL_BURY, WALL_T);
  wallMats = WALL_COLOURS.map(pair => std({
    color: 0xffffff, map: containerTexture(pair[0], pair[1], false),
    roughness: 0.72, emissive: new THREE.Color(pair[0]), emissiveIntensity: 0.10
  }));
  wallMats.door = WALL_COLOURS.map(pair => std({
    color: 0xffffff, map: containerTexture(pair[0], pair[1], true),
    roughness: 0.72, emissive: new THREE.Color(pair[0]), emissiveIntensity: 0.10
  }));
  wallTrimMat = std({ color: 0x39424b, roughness: 0.75 }); // cap + kick plate
}
function wallPanel(x, z, rotY, len, ci, door) {
  ensureFenceAssets();
  const colour = WALL_COLOUR_ORDER[ci % WALL_COLOUR_ORDER.length];
  wallPanelTransforms[colour].push({ x, z, rotY, len, door });
  // One rectangular collider per panel, exactly the panel footprint.
  // Tagged 'wall' so digging can clear the sand strip against its inner
  // face (SandField.canDig still forbids every cell beyond the wall line),
  // while buildings/decor keep blocking the bowl underneath them.
  if (rotY === 0) addBoxCollider(x, z, len / 2, WALL_T / 2, false, 'wall');
  else addBoxCollider(x, z, WALL_T / 2, len / 2, false, 'wall');
  fencePanelCount++;
}
/* Merge already-transformed indexed geometries (position/normal/uv,
   plus aPalm when the parts carry it) into one BufferGeometry. No
   BufferGeometryUtils in the vendored THREE r149 build, so this
   stays small. */
function mergeGeometries(geos) {
  let vTotal = 0, iTotal = 0;
  for (const g of geos) {
    const vc = g.attributes.position.count;
    vTotal += vc;
    iTotal += g.index ? g.index.count : vc;
  }
  const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3);
  const uv = new Float32Array(vTotal * 2), idx = new Uint32Array(iTotal);
  const palm = geos[0].attributes.aPalm ? new Float32Array(vTotal * 4) : null;
  let vOff = 0, iOff = 0;
  for (const g of geos) {
    const vc = g.attributes.position.count;
    pos.set(g.attributes.position.array, vOff * 3);
    nor.set(g.attributes.normal.array, vOff * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, vOff * 2);
    if (palm) palm.set(g.attributes.aPalm.array, vOff * 4);
    if (g.index) {
      const gi = g.index.array;
      for (let i = 0; i < gi.length; i++) idx[iOff + i] = gi[i] + vOff;
      iOff += gi.length;
    } else {
      for (let i = 0; i < vc; i++) idx[iOff + i] = vOff + i;
      iOff += vc;
    }
    vOff += vc;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (palm) out.setAttribute('aPalm', new THREE.BufferAttribute(palm, 4));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
/* Build the merged wall: one mesh per panel colour (plain and door
   faces), one trim mesh for every run's cap and kick plate, one mesh for
   the corner posts. */
function buildMergedFence() {
  ensureFenceAssets();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const addMerged = (list, mats, key) => {
    if (!list.length) return;
    const geos = list.map(t => {
      q.setFromEuler(e.set(0, t.rotY, 0));
      m4.compose(v.set(t.x, (WALL_H - WALL_BURY) / 2, t.z), q, sc.set(t.len, 1, 1));
      return wallPanelGeo.clone().applyMatrix4(m4);
    });
    const mesh = new THREE.Mesh(mergeGeometries(geos), mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  wallPanelTransforms.forEach((list, colour) => {
    addMerged(list.filter(t => !t.door), wallMats[colour]);
    addMerged(list.filter(t => t.door), wallMats.door[colour]);
  });
  // one unbroken top line and one kick plate per run
  const trims = [];
  for (const r of wallRunTrims) {
    const cap = new THREE.BoxGeometry(r.len + WALL_T, 0.14, WALL_T + 0.06);
    q.setFromEuler(e.set(0, r.rotY, 0));
    m4.compose(v.set((r.x0 + r.x1) / 2, WALL_H + 0.07, (r.z0 + r.z1) / 2), q, sc.set(1, 1, 1));
    trims.push(cap.applyMatrix4(m4));
    const kick = new THREE.BoxGeometry(r.len + WALL_T, 0.34, WALL_T + 0.04);
    m4.compose(v.set((r.x0 + r.x1) / 2, 0.17, (r.z0 + r.z1) / 2), q, sc.set(1, 1, 1));
    trims.push(kick.applyMatrix4(m4));
  }
  if (trims.length) {
    const mesh = new THREE.Mesh(mergeGeometries(trims), wallTrimMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  if (fencePostPositions.length) {
    const geo = new THREE.BoxGeometry(0.34, WALL_H + 0.2, 0.34);
    const geos = fencePostPositions.map(([x, z]) =>
      geo.clone().applyMatrix4(m4.makeTranslation(x, (WALL_H + 0.2) / 2 - 0.05, z)));
    const posts = new THREE.Mesh(mergeGeometries(geos), wallTrimMat);
    posts.castShadow = true;
    posts.receiveShadow = true;
    scene.add(posts);
  }
}
/* One axis-aligned run of container panels from (x0, z0) to (x1, z1).
   Panels are equal length and abut exactly, so the run reads as one wall
   with thin seams; a continuous cap rail and kick plate run its whole
   length, so the top line never steps. Returns the next colour index. */
function fenceRun(x0, z0, x1, z1, ci) {
  ensureFenceAssets();
  const dx = x1 - x0, dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const n = Math.max(1, Math.round(len / 3.0));
  const panelLen = len / n;
  const rotY = Math.abs(dx) >= Math.abs(dz) ? 0 : Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    wallPanel(x0 + dx * t, z0 + dz * t, rotY, panelLen, ci++, (ci % 4) === 0);
  }
  wallRunTrims.push({ x0, z0, x1, z1, rotY, len });
  return ci;
}
function makeFences() {
  const W = YARD_WALL.x, ZN = YARD_WALL.zNorth, ZS = YARD_WALL.zSouth;
  let ci = 0;
  // north run on the gate line, the 9 m gate span left open
  ci = fenceRun(-W, ZN, GATE.x - GATE.half, ZN, ci);
  ci = fenceRun(GATE.x + GATE.half, ZN, W, ZN, ci);
  ci = fenceRun(-W, ZN, -W, ZS, ci);   // west
  ci = fenceRun(W, ZN, W, ZS, ci);     // east
  ci = fenceRun(-W, ZS, W, ZS, ci);    // south, closes the box behind the lot
  // corner posts close the four joints, so no gap shows through a corner
  for (const [x, z] of [[-W, ZN], [W, ZN], [-W, ZS], [W, ZS]]) fencePostPositions.push([x, z]);
  // the advertising board hangs on the inside face of the north wall, west
  // of the gate, where it reads from the yard and from the lot
  const boardX = -10.5, boardZ = ZN + WALL_T / 2 + 0.02;
  const board = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.2, 0.08), wallTrimMat);
  board.position.set(boardX, 1.75, boardZ + 0.04);
  board.castShadow = true;
  scene.add(board);
  const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15),
    std({ map: hoardingTexture(), roughness: 0.85 }));
  boardFace.position.set(boardX, 1.75, boardZ + 0.09);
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
  const poleMat = std({ color: 0x374151, roughness: 0.55, metalness: 0.55 });
  const trimMat = std({ color: 0x1f2937, roughness: 0.5, metalness: 0.6 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.25, 0.42, 10), trimMat);
  base.position.y = 0.21; base.castShadow = true; g.add(base);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.125, 5.15, 10), poleMat);
  pole.position.y = 2.65; pole.castShadow = true; g.add(pole);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 10), trimMat);
  collar.position.y = 2.6; g.add(collar);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.09, 0.09), poleMat);
  arm.position.set(0.52, 5.12, 0); arm.castShadow = true; g.add(arm);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.06, 0.06), trimMat);
  brace.position.set(0.32, 4.88, 0); brace.rotation.z = 0.65; g.add(brace);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.34), trimMat);
  hood.position.set(1.02, 5.10, 0); hood.castShadow = true; g.add(hood);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.24),
    std({ color: 0xfff6d6, emissive: 0xffe29a, emissiveIntensity: 1.2, roughness: 0.3 }));
  lens.position.set(1.02, 5.02, 0); g.add(lens);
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
    { id: 'yard-pearl-shell',      x:  22, z: -12, revealDepth: 0.18, value: 55, xp: 35, label: 'Pearl shell' },
    { id: 'yard-desert-rose',      x: -8,  z: -24, revealDepth: 0.16, value: 70, xp: 45, label: 'Desert rose' },
    { id: 'yard-copper-bell',      x:  8,  z: -24, revealDepth: 0.16, value: 65, xp: 42, label: 'Copper bell' },
    { id: 'yard-old-map-tube',     x:  0,  z: -6,  revealDepth: 0.20, value: 60, xp: 40, label: 'Old map tube' }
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
    { id: 'salt-giant-pearl',    x:   0, z: -26, revealDepth: 0.12, value: 1500, xp: 800, label: 'Giant Salt Pearl', signature: true },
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
    { id: 'glass-pan-amber',     x:  24, z:  -4, revealDepth: 0.18, value: 240, xp: 150, label: 'Mirror-pan amber' },
    { id: 'glass-heart',         x:   0, z: -27, revealDepth: 0.12, value: 2500, xp: 1200, label: 'Heart of Glass', signature: true }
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
    // authored for the old 66 x 60 yard: fit it inside the walled sand
    const fx = yardFitX(t.x), fz = yardFitZ(t.z);
    const zone = zoneAt(fx, fz, stage);
    stage.treasures.push(Object.assign({}, t, {
      x: fx, z: fz,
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
  const pt = propTextures();
  const poleMat = std({ color: 0x6b4423, map: pt.crateWood, roughness: 0.88 });
  const brassMat = std({ color: 0xfacc15, roughness: 0.32, metalness: 0.72 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 1.56, 8), poleMat);
  pole.position.y = 0.78; pole.castShadow = true; g.add(pole);
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), brassMat);
  finial.position.y = 1.59; g.add(finial);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.06, 8), brassMat);
  collar.position.y = 1.46; g.add(collar);
  // Gently rippling fabric pennant
  const flagGeo = new THREE.PlaneGeometry(0.68, 0.36, 8, 2);
  const fp = flagGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const u = (fp.getX(i) + 0.34) / 0.68;
    fp.setZ(i, Math.sin(u * Math.PI * 2.2) * 0.045 * u);
  }
  flagGeo.computeVertexNormals();
  const flag = new THREE.Mesh(flagGeo,
    std({ color, map: pt.flagCloth, roughness: 0.85, side: THREE.DoubleSide }));
  flag.position.set(0.36, 1.30, 0); flag.castShadow = true; g.add(flag);
  g.position.set(x, 0, z);
  decorGroup.add(g);
}
function buildZoneMarkers(stage) {
  const pt = propTextures();
  const postMat = std({ color: 0x6b4423, map: pt.crateWood, roughness: 0.88 });
  const frameMat = std({ color: 0x374151, roughness: 0.65, metalness: 0.4 });
  for (const zone of zonesForStage(stage)) {
    const b = zone.bounds;
    const sand = SAND_TYPES[zone.sandType];
    makeZoneFlag(b[0] + 0.7, b[3] - 0.7, sand.flag);
    makeZoneFlag(b[1] - 0.7, b[3] - 0.7, sand.flag);
    const sign = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.15, 0.11), postMat);
    post.position.y = 0.57; post.castShadow = true; sign.add(post);
    const backing = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 0.07), frameMat);
    backing.position.set(0, 1.22, -0.02); backing.castShadow = true; sign.add(backing);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.07, 0.12), postMat);
    cap.position.set(0, 1.54, -0.01); sign.add(cap);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.52),
      new THREE.MeshBasicMaterial({ map: plateTexture(zone.name, '#111827', sand.tint) }));
    face.position.set(0, 1.22, 0.02); sign.add(face);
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
let _contractNoteTex = null;
function contractNoteTexture(idx) {
  if (_contractNoteTex && _contractNoteTex[idx]) return _contractNoteTex[idx];
  if (!_contractNoteTex) _contractNoteTex = [];
  const bgs = ['#fff7d6', '#ffffff', '#ffe9a8', '#e0f2fe'];
  const c = document.createElement('canvas'); c.width = 96; c.height = 80;
  const g = c.getContext('2d');
  g.fillStyle = bgs[idx % bgs.length]; g.fillRect(0, 0, 96, 80);
  g.strokeStyle = 'rgba(0,0,0,0.14)'; g.lineWidth = 2; g.strokeRect(1, 1, 94, 78);
  g.fillStyle = '#dc2626'; g.beginPath(); g.arc(48, 9, 4.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#1e293b'; g.fillRect(14, 20, 44, 5);
  g.fillStyle = '#64748b';
  g.fillRect(14, 32, 68, 3); g.fillRect(14, 41, 56, 3);
  g.fillRect(14, 50, 62, 3); g.fillRect(14, 59, 38, 3);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  _contractNoteTex[idx] = t;
  return t;
}
function makeContractsBoard(x, z) {
  const g = new THREE.Group();
  const pt = propTextures();
  const wood = std({ color: 0xc28a52, map: pt.crateWood, roughness: 0.86 });
  const darkWood = std({ color: 0x734924, map: pt.crateWood, roughness: 0.9 });
  const iron = std({ color: 0x374151, roughness: 0.55, metalness: 0.55 });
  [-1.22, 1.22].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.55, 0.18), darkWood);
    post.position.set(px, 1.27, 0); post.castShadow = true; g.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.26), iron);
    foot.position.set(px, 0.06, 0); g.add(foot);
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.75, 1.65, 0.12), wood);
  board.position.y = 1.55; board.castShadow = true; g.add(board);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(2.86, 1.76, 0.08), darkWood);
  trim.position.y = 1.55; g.add(trim);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.08, 0.11, 0.78), darkWood);
  roof.position.set(0, 2.50, -0.14); roof.rotation.x = 0.28; roof.castShadow = true; g.add(roof);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.07, 0.12), iron);
  ridge.position.set(0, 2.56, -0.02); g.add(ridge);
  // Crisp aspect-matched CONTRACTS header plate
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 0.65),
    new THREE.MeshBasicMaterial({ map: plateTexture('CONTRACTS', '#111827', '#facc15') }));
  sign.position.set(0, 2.04, -0.075); sign.rotation.y = Math.PI; g.add(sign);
  for (let i = 0; i < 8; i++) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.36),
      std({ map: contractNoteTexture(i % 4), roughness: 0.92 }));
    note.position.set(-0.92 + (i % 4) * 0.61, 1.38 - Math.floor(i / 4) * 0.45, -0.072);
    note.rotation.y = Math.PI;
    note.rotation.z = (i % 3 - 1) * 0.06;
    g.add(note);
  }
  g.position.set(x, 0.03, z);
  scene.add(g);
  addBoxCollider(x, z, 1.4, 0.3);
  alertMarkers.push(makeFloatingAlertMarker({
    x: x, y: 3.45, z: z,
    coreColor: 0xfacc15, emissive: 0xf59e0b, ringColor: 0xfef08a, glowHex: '#f59e0b',
    check: () => typeof hasContractsAlert === 'function' && hasContractsAlert()
  }));
}
function makeWaterTank(x, z) {
  const g = new THREE.Group();
  const pt = propTextures();
  const steel = std({ color: 0x8bc0d4, map: pt.drumMetal, roughness: 0.42, metalness: 0.48 });
  const dark = std({ color: 0x374151, roughness: 0.6, metalness: 0.45 });
  const brass = std({ color: 0xd97706, roughness: 0.35, metalness: 0.7 });
  [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.95, 0.15), dark);
    leg.position.set(lx, 0.47, lz); leg.castShadow = true; g.add(leg);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.24), dark);
    pad.position.set(lx, 0.03, lz); g.add(pad);
  });
  // cross-braces between legs
  [0.75, -0.75].forEach(zPos => {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.06), dark);
    brace.position.set(0, 0.45, zPos); g.add(brace);
  });
  [0.75, -0.75].forEach(xPos => {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.5), dark);
    brace.position.set(xPos, 0.45, 0); g.add(brace);
  });
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.9, 24), steel);
  tank.position.y = 1.85; tank.castShadow = true; tank.receiveShadow = true; g.add(tank);
  // reinforcing steel rib rings around the cylinder
  [1.02, 1.60, 2.20, 2.76].forEach(ry => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.028, 6, 24), dark);
    ring.rotation.x = Math.PI / 2; ring.position.y = ry; g.add(ring);
  });
  const lid = new THREE.Mesh(new THREE.ConeGeometry(1.14, 0.52, 24), dark);
  lid.position.y = 3.05; lid.castShadow = true; g.add(lid);
  const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 12), dark);
  vent.position.y = 3.36; g.add(vent);
  const ventCap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.14, 12), brass);
  ventCap.position.y = 3.53; g.add(ventCap);
  // water level sight-gauge tube + outlet pipe + valve wheel
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.15, 10), dark);
  pipe.position.set(-0.98, 0.85, 0.18); g.add(pipe);
  const tap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.1), dark);
  tap.position.set(-1.12, 0.38, 0.18); g.add(tap);
  const valve = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.022, 6, 12),
    std({ color: 0xdc2626, roughness: 0.45, metalness: 0.3 }));
  valve.rotation.y = Math.PI / 2; valve.position.set(-1.28, 0.46, 0.18); g.add(valve);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.42),
    new THREE.MeshBasicMaterial({ map: plateTexture('WATER', '#ffffff', '#1e6fd9') }));
  sign.position.set(-1.06, 1.92, 0); sign.rotation.y = -Math.PI / 2; g.add(sign);
  g.position.set(x, 0.03, z);
  scene.add(g);
  colliders.push({ x, z, r: 1.4 });
}
function makeCart(x, z, color) {
  const g = new THREE.Group();
  const pt = propTextures();
  const bedMat = std({ color, map: pt.drumMetal, roughness: 0.52, metalness: 0.35 });
  const rimMat = std({ color: 0x2b333e, roughness: 0.65, metalness: 0.45 });
  const tireMat = std({ color: 0x181b20, roughness: 0.88, metalness: 0.05 });
  const hubMat = std({ color: 0x9ca3af, roughness: 0.35, metalness: 0.72 });
  // Painted steel cart bed with top rim lip & corner ribs
  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.42, 1.05), bedMat);
  bed.position.y = 0.72; bed.castShadow = true; bed.receiveShadow = true; g.add(bed);
  const topLip = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.06, 1.13), rimMat);
  topLip.position.y = 0.93; topLip.castShadow = true; g.add(topLip);
  [-0.86, 0, 0.86].forEach(rx => {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 1.10), rimMat);
    rib.position.set(rx, 0.72, 0); g.add(rib);
  });
  // Grainy textured sand mound inside the cart
  const sandMap = typeof looseTexture === 'function' ? looseTexture() : null;
  const sandNorm = typeof looseNormalTexture === 'function' ? looseNormalTexture() : null;
  const sandLoad = new THREE.Mesh(new THREE.SphereGeometry(0.72, 16, 10),
    std({ color: 0xf0c980, map: sandMap, normalMap: sandNorm, roughness: 0.95 }));
  sandLoad.scale.set(1.14, 0.42, 0.66); sandLoad.position.y = 0.96;
  sandLoad.castShadow = true; sandLoad.receiveShadow = true; g.add(sandLoad);
  // Axles + rubber-tired wheels with metallic rims & hubcaps
  [-0.62, 0.62].forEach(wx => {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.24, 8), rimMat);
    axle.rotation.x = Math.PI / 2; axle.position.set(wx, 0.34, 0); g.add(axle);
  });
  [[-0.62, -0.58], [0.62, -0.58], [-0.62, 0.58], [0.62, 0.58]].forEach(([wx, wz]) => {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.095, 10, 18), tireMat);
    tire.position.set(wx, 0.335, wz); tire.castShadow = true; g.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.11, 14), hubMat);
    rim.rotation.x = Math.PI / 2; rim.position.set(wx, 0.335, wz); g.add(rim);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 10), rimMat);
    cap.rotation.x = Math.PI / 2; cap.position.set(wx, 0.335, wz); g.add(cap);
  });
  // Angled handles with rubber grips
  [-0.34, 0.34].forEach(hz => {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.9, 8), rimMat);
    handle.rotation.z = Math.PI / 2 + 0.18;
    handle.position.set(-1.26, 0.62, hz); handle.castShadow = true; g.add(handle);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.28, 10), tireMat);
    grip.rotation.z = Math.PI / 2 + 0.18;
    grip.position.set(-1.58, 0.56, hz); g.add(grip);
  });
  g.position.set(x, 0.03, z);
  scene.add(g);
  addBoxCollider(x - 0.25, z, 1.35, 0.68); // bed + handles footprint
}
function makeRockCluster(x, z, s) {
  const g = new THREE.Group();
  const pt = propTextures();
  const mats = [0xc2986c, 0xa8825c, 0xd1aa7c].map(c => std({
    color: c, map: pt.stone, normalMap: pt.stoneN,
    normalScale: new THREE.Vector2(0.95, 0.95), roughness: 0.96
  }));
  const rockGeo = (r, seed) => {
    const geo = new THREE.DodecahedronGeometry(r, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = Math.sin(vx * 5.2 + seed) * Math.cos(vy * 6.4 - seed) * Math.sin(vz * 4.8 + seed * 0.7);
      const k = 1 + n * 0.18;
      p.setXYZ(i, vx * k, vy * k, vz * k);
    }
    geo.computeVertexNormals();
    return geo;
  };
  [[0, 0, 0.72], [0.62, 0.28, 0.48], [-0.55, 0.34, 0.42], [0.18, -0.52, 0.38],
   [-0.36, -0.45, 0.24], [0.58, -0.32, 0.21]].forEach(([rx, rz, r], i) => {
    const rock = new THREE.Mesh(rockGeo(r, i * 2.1 + x), mats[i % mats.length]);
    rock.position.set(rx, r * 0.46, rz);
    rock.scale.y = 0.68;
    rock.rotation.set(i * 0.7, i * 1.3, i * 0.4);
    rock.castShadow = true; rock.receiveShadow = true;
    g.add(rock);
  });
  g.position.set(x, -0.05, z);
  g.scale.setScalar(s || 1);
  scene.add(g);
  colliders.push({ x, z, r: 1.05 * (s || 1) });
}
/* B7a: one asphalt apron under the walled yard (34 x 46, wall to wall),
   replacing the old 66 x 60 plane that covered the old yard. It sits at
   0.005, under the 0.02 sand base, so wherever sand is dug away inside the
   wall the same dashed-bay asphalt shows, connected, with no seam at the
   lot edge. No collider: the sand base above it is the ground the player
   walks and digs on. Material is the B6-reviewed lot material verbatim
   (near-neutral tint, low sky-environment share so shadowed asphalt stays
   warm grey, faint warm emissive); asphaltTexture() repeats 9 x 8. */
function makeYardApron() {
  const w = YARD_WALL.x * 2;
  const d = YARD_WALL.zSouth - YARD_WALL.zNorth;
  const mat = std({ map: asphaltTexture(), color: 0xf2eee6, roughness: 0.94, emissive: 0x100c08 });
  mat.envMapIntensity = 0.20;
  // Crisp, anti-aliased world-space parking bay lines + warm blown-sand
  // perimeter dusting so the asphalt lot is clean, true-to-scale, and
  // harmonizes naturally with the surrounding desert sand.
  mat.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vLotW;\n' + s.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLotW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    s.fragmentShader = 'varying vec3 vLotW;\n' + s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        float wx = vLotW.x;
        float wz = vLotW.z;
        float grain = dot(diffuseColor.rgb, vec3(0.333));
        // 8 clean 3.4 m parking bays across the 30 m lot (-13.6 .. +13.6)
        float bx = abs(fract((wx + 13.6) / 3.4 + 0.5) - 0.5) * 3.4;
        float fwX = max(fwidth(wx), 0.008);
        float fwZ = max(fwidth(wz), 0.008);
        float inSpanX = (1.0 - smoothstep(13.62, 13.72, abs(wx)));
        float stallLine = (1.0 - smoothstep(0.065 - fwX * 0.5, 0.065 + fwX * 0.8, bx)) * inSpanX;

        // Neat parking rows along Z with open driving lanes between them
        float rowSouth = smoothstep(18.1 - fwZ, 18.1 + fwZ, wz) * (1.0 - smoothstep(23.1 - fwZ, 23.1 + fwZ, wz));
        float rowMidA  = smoothstep(8.2 - fwZ, 8.2 + fwZ, wz)   * (1.0 - smoothstep(12.8 - fwZ, 12.8 + fwZ, wz));
        float rowMidB  = smoothstep(1.2 - fwZ, 1.2 + fwZ, wz)   * (1.0 - smoothstep(5.6 - fwZ, 5.6 + fwZ, wz));
        float rowNorthA = smoothstep(-9.2 - fwZ, -9.2 + fwZ, wz) * (1.0 - smoothstep(-4.6 - fwZ, -4.6 + fwZ, wz));
        float rowNorthB = smoothstep(-19.8 - fwZ, -19.8 + fwZ, wz) * (1.0 - smoothstep(-15.2 - fwZ, -15.2 + fwZ, wz));
        float rows = clamp(rowSouth + rowMidA + rowMidB + rowNorthA + rowNorthB, 0.0, 1.0);

        // Subtle end-cap T-ticks at the front of the middle rows
        float capMid = (1.0 - smoothstep(0.055 - fwZ * 0.5, 0.055 + fwZ * 0.8,
                        min(abs(wz - 5.6), abs(wz - 12.8))))
                     * (1.0 - smoothstep(0.32, 0.40, bx)) * inSpanX;
        float paintMask = clamp(stallLine * rows + capMid, 0.0, 1.0);
        // Worn off-white paint modulated gently by the asphalt aggregate
        float wear = clamp(0.76 + (grain - 0.14) * 1.4, 0.58, 0.96);
        vec3 paintCol = vec3(0.76, 0.72, 0.63);
        diffuseColor.rgb = mix(diffuseColor.rgb, paintCol, paintMask * wear * 0.86);

        // Warm blown-sand dust along the container wall perimeter so the
        // asphalt edges blend naturally into the sand and fence plinth.
        float wallEdge = max(smoothstep(11.8, 15.0, abs(wx)),
                         max(smoothstep(20.8, 24.0, wz), smoothstep(-24.5, -28.0, wz)));
        vec3 dustTint = vec3(0.245, 0.205, 0.155);
        diffuseColor.rgb = mix(diffuseColor.rgb, dustTint, wallEdge * 0.34);
      }`
    );
  };
  mat.customProgramCacheKey = () => 'yard-apron-v2';
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, 0.012, (YARD_WALL.zNorth + YARD_WALL.zSouth) / 2);
  apron.receiveShadow = true;
  apron.castShadow = false;
  scene.add(apron);
}
/* The lot's asphalt. The ground shader paints the lot only inside the
   70 x 64 heightfield, and the lot now sits beyond the yard's boundary, so
   the pad is laid as its own surface: asphalt slab plus the parking lines.
   The terrain under the footprint is levelled to the yard base (0.02, see
   buildField in js/sand.js), so the slab's top sits just above it and the
   asphalt is what the player stands on across the whole pad. */
const LOT_GROUND = 0.02; // flat terrain under the lot footprint (buildField)
function makeLotPad() {
  const w = LOT.x1 - LOT.x0, d = LOT.z1 - LOT.z0;
  const cx = (LOT.x0 + LOT.x1) / 2, cz = (LOT.z0 + LOT.z1) / 2;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d),
    std({ color: 0x6f7276, roughness: 0.95 }));
  slab.position.set(cx, LOT_GROUND - 0.01, cz); // top at 0.05, 3 cm over the ground
  slab.receiveShadow = true;
  scene.add(slab);
  const paint = std({ color: 0xe8eaec, roughness: 0.9 });
  for (let i = 0; i < 5; i++) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, d * 0.8), paint);
    line.position.set(LOT.x0 + 4 + i * 5.5, LOT_GROUND + 0.035, cz);
    line.receiveShadow = true;
    scene.add(line);
  }
}
function makeLotProps() {
  makeDisplayTable();
  makeContractsBoard(-2.0, 21.2);
  makeWaterTank(12.4, 21.0);
  makeCart(-13.0, 7.6, 0xd97706);
  makeCart(6.4, 19.4, 0x2563eb);
  makeRockCluster(-13.6, 4.6, 1);
  makeRockCluster(13.8, 8.2, 0.9);
  makeRockCluster(-13.4, 19.6, 0.8);
  makeRockCluster(-3.6, 3.4, 0.75);
}
/* Tool display table (Ahmed): a shop display, not a workbench. A light
   warm-wood top on dark legs with a visible edge band, a front lip and a low
   back kick, standing along the shop's east side facing the walkway and
   continuing across its north face. The five catalog tools stand on the
   east run at display size, one clean line, equal gaps, every head up and
   turned to the walkway, each with its name and price card on the lip. The
   north run carries the spare bags and a crate so it is not bare. Two
   colliders, one per run; the walkway and both stall faces stay walkable. */
function priceCardTexture(name, price) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f1e3'; g.fillRect(0, 0, 512, 192);
  g.strokeStyle = '#3a2b1c'; g.lineWidth = 10; g.strokeRect(6, 6, 500, 180);
  g.fillStyle = '#3a2b1c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 54px Trebuchet MS, sans-serif';
  g.fillText(name, 256, 62);
  g.fillStyle = '#147cac';
  g.font = '900 66px Trebuchet MS, sans-serif';
  g.fillText('$' + price, 256, 138);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 8;
  return t;
}
function makeDisplayTable() {
  const topWood = std({ color: 0xdcb478, roughness: 0.68 });  // light warm wood
  const trim = std({ color: 0x5a3f26, roughness: 0.8 });      // dark edge band
  const TOP = 0.92, D = 0.9, TH = 0.1;
  const run = (cx, cz, len, alongX, faceSign) => {
    const g = new THREE.Group();
    const sx = alongX ? len : D, sz = alongX ? D : len;
    const top = new THREE.Mesh(new THREE.BoxGeometry(sx, TH, sz), topWood);
    top.position.y = TOP - TH / 2;
    top.castShadow = true; top.receiveShadow = true;
    g.add(top);
    // dark edge band proud of the top, so the top reads as a built piece
    const band = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.06, 0.07, sz + 0.06), trim);
    band.position.y = TOP - TH - 0.02;
    g.add(band);
    // front lip and back kick: the tools stand in a shallow tray
    const lip = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.07, 0.09, alongX ? 0.07 : len), trim);
    lip.position.set(alongX ? 0 : faceSign * (D / 2 - 0.035), TOP + 0.045,
                     alongX ? faceSign * (D / 2 - 0.035) : 0);
    lip.castShadow = true; g.add(lip);
    const kick = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.06, 0.24, alongX ? 0.06 : len), trim);
    kick.position.set(alongX ? 0 : -faceSign * (D / 2 - 0.03), TOP + 0.12,
                      alongX ? -faceSign * (D / 2 - 0.03) : 0);
    kick.castShadow = true; g.add(kick);
    const legAt = (ox, oz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, TOP - TH, 0.1), trim);
      leg.position.set(ox, (TOP - TH) / 2, oz);
      leg.castShadow = true;
      g.add(leg);
    };
    const hx = (alongX ? len : D) / 2 - 0.16, hz = (alongX ? D : len) / 2 - 0.16;
    [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].forEach(([ox, oz]) => legAt(ox, oz));
    const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len - 0.34 : 0.08, 0.07, alongX ? 0.08 : len - 0.34), trim);
    rail.position.y = 0.26;
    g.add(rail);
    g.position.set(cx, 0, cz);
    scene.add(g);
    if (alongX) addBoxCollider(cx, cz, len / 2 + 0.04, D / 2 + 0.04);
    else addBoxCollider(cx, cz, D / 2 + 0.04, len / 2 + 0.04);
  };
  // east run faces the walkway; north run runs across the shop's north face
  const east = { x: -7.85, z: 13.2, len: 4.6 };
  const north = { x: -10.7, z: 9.95, len: 4.2 }; // leaves a walkable gap to the shop's north face
  run(east.x, east.z, east.len, false, 1);
  run(north.x, north.z, north.len, true, 1);
  // five tools on the east run, display size, heads up and turned out
  const ids = ['shovel', 'spoon', 'goldenSpoon', 'kilnScoop', 'excavator'];
  ids.forEach((id, i) => {
    const z = east.z - east.len / 2 + 0.55 + i * ((east.len - 1.1) / (ids.length - 1));
    const outer = new THREE.Group();
    outer.position.set(east.x, TOP + 0.02, z);
    outer.rotation.y = Math.PI / 2;   // face the walkway
    const m = miniTool(id);
    m.scale.setScalar(1.7);           // ~1.5 m tall on the table
    m.rotation.x = -0.1;              // a slight lean back, so it is not pasted
    outer.add(m);
    scene.add(outer);
    const info = TOOLS[id];
    // name and price card standing on the top in front of its tool
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.19),
      new THREE.MeshBasicMaterial({ map: priceCardTexture(info.name, info.price) }));
    card.position.set(east.x + 0.3, TOP + 0.115, z);
    card.rotation.y = Math.PI / 2;
    scene.add(card);
    const cardBack = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.52), trim);
    cardBack.position.set(east.x + 0.285, TOP + 0.115, z);
    scene.add(cardBack);
  });
  // Daylight hemisphere fill lights the display table cleanly without
  // adding an extra per-pixel dynamic PointLight across the terrain.
  // north run: a neat line of crates and a small barrel, so it is not a
  // bare bench without turning into a heap
  const crateWood = std({ color: 0x8a6234, roughness: 0.82 });
  [[-1.25, 0.62, 0.52], [-0.55, 0.5, 0.44], [0.12, 0.4, 0.36]].forEach(([dx, w, h]) => {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.86), crateWood);
    crate.position.set(north.x + dx, TOP + h / 2, north.z);
    crate.castShadow = true; crate.receiveShadow = true;
    scene.add(crate);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.05, w * 0.86 + 0.04), trim);
    lid.position.set(north.x + dx, TOP + h + 0.02, north.z);
    scene.add(lid);
  });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.56, 16),
    std({ color: 0x243b6b, roughness: 0.6, metalness: 0.2 }));
  barrel.position.set(north.x + 1.35, TOP + 0.28, north.z);
  barrel.castShadow = true; scene.add(barrel);
}


/* ---------------- Treasure models ----------------
   Each buried find gets a small distinct model when uncovered, shaped
   from its label (coins, lamp, key, ring, scarab, chest, dagger...),
   gently bobbing and turning with a gold glow ring so the player sees
   exactly what they found before pressing E to collect it. */
const treasureModelGroup = new THREE.Group();
const treasureModels = {};
function treasureTexture(base, line, dots) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = line; x.globalAlpha = 0.35; x.lineWidth = 2;
  for (let i = -128; i < 256; i += 14) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 128); x.stroke(); }
  x.globalAlpha = 0.5; x.fillStyle = dots;
  for (let i = 0; i < 260; i++) x.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function treasureMats(label) {
  const l = label.toLowerCase();
  const gold = std({ color: 0xf6c453, map: treasureTexture('#e9b949', '#fff3c4', '#8a5a00'), metalness: 0.92, roughness: 0.22, emissive: 0x6b4a00, emissiveIntensity: 0.3 }); gold.envMapIntensity = 1.1;
  const silver = std({ color: 0xd8dee9, metalness: 0.9, roughness: 0.25 });
  const copper = std({ color: 0xc47b42, map: treasureTexture('#b87333', '#ffd9b0', '#5f3418'), metalness: 0.9, roughness: 0.3 }); copper.envMapIntensity = 1.0;
  const brass = std({ color: 0xd4af37, map: treasureTexture('#c9a227', '#fff0b3', '#6e5410'), metalness: 0.92, roughness: 0.26 }); brass.envMapIntensity = 1.1;
  const gemColor = l.includes('turquoise') ? 0x2ec4b6 : l.includes('ruby') ? 0xd7263d
    : l.includes('sapphire') ? 0x2563eb : l.includes('emerald') || l.includes('jade') ? 0x16a34a
    : l.includes('amber') ? 0xf59e0b : l.includes('pearl') ? 0xf8f4e8 : 0x8b5cf6;
  const gem = std({ color: gemColor, metalness: 0.2, roughness: 0.15, emissive: gemColor, emissiveIntensity: 0.45 });
  const wood = std({ color: 0x8a5a2b, map: treasureTexture('#7c4a21', '#4a2c10', '#c89b62'), roughness: 0.8 });
  const ivory = std({ color: 0xf3ead3, roughness: 0.6 });
  return { gold, silver, copper, brass, gem, wood, ivory };
}
function buildTreasureModel(t) {
  const l = t.label.toLowerCase();
  const m = treasureMats(t.label);
  const g = new THREE.Group();
  const add = (geo, mat, x=0, y=0, z=0, rx=0, ry=0, rz=0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true; g.add(mesh); return mesh;
  };
  if (l.includes('spoon')) {
    add(new THREE.SphereGeometry(0.16, 22, 14), m.gold, 0, 0.3, 0).scale.set(0.8, 1.25, 0.35);
    add(new THREE.CylinderGeometry(0.028, 0.04, 0.42, 12), m.gold, 0, 0.02, 0);
    add(new THREE.OctahedronGeometry(0.05, 0), m.gem, 0, -0.2, 0);
  } else if (l.includes('heart')) {
    add(new THREE.SphereGeometry(0.13, 20, 14), m.gem, -0.1, 0.34, 0);
    add(new THREE.SphereGeometry(0.13, 20, 14), m.gem, 0.1, 0.34, 0);
    add(new THREE.ConeGeometry(0.19, 0.34, 20), m.gem, 0, 0.14, 0, Math.PI, 0, 0).scale.set(1, 1, 0.6);
    add(new THREE.TorusGeometry(0.2, 0.025, 10, 28), m.gold, 0, 0.26, 0, Math.PI / 2.4);
  } else if (l.includes('coin')) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = i < 6 ? 0.16 : 0.05;
      add(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 18), m.gold,
        Math.cos(a) * r, 0.03 + Math.floor(i / 3) * 0.035, Math.sin(a) * r);
    }
  } else if (l.includes('lamp')) {
    add(new THREE.SphereGeometry(0.17, 20, 14), m.brass, 0, 0.12, 0).scale.set(1.25, 0.72, 0.9);
    add(new THREE.ConeGeometry(0.07, 0.3, 12), m.brass, 0.3, 0.16, 0, 0, 0, -1.25);
    add(new THREE.TorusGeometry(0.09, 0.022, 8, 18), m.brass, -0.24, 0.18, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.05, 0.07, 0.07, 12), m.brass, 0, 0.27, 0);
  } else if (l.includes('key')) {
    add(new THREE.TorusGeometry(0.11, 0.03, 10, 22), m.copper, -0.18, 0.1, 0);
    add(new THREE.CylinderGeometry(0.032, 0.032, 0.42, 10), m.copper, 0.08, 0.1, 0, 0, 0, Math.PI / 2);
    add(new THREE.BoxGeometry(0.05, 0.12, 0.04), m.copper, 0.24, 0.03, 0);
    add(new THREE.BoxGeometry(0.05, 0.09, 0.04), m.copper, 0.14, 0.045, 0);
  } else if (l.includes('ring') || l.includes('bracelet')) {
    add(new THREE.TorusGeometry(0.16, 0.035, 12, 28), m.gold, 0, 0.18, 0, Math.PI / 2.6);
    add(new THREE.OctahedronGeometry(0.075, 0), m.gem, 0, 0.36, 0.05);
  } else if (l.includes('scarab')) {
    add(new THREE.SphereGeometry(0.16, 18, 12), m.gem, 0, 0.12, 0).scale.set(1, 0.62, 1.3);
    add(new THREE.SphereGeometry(0.08, 14, 10), m.gold, 0, 0.13, 0.24);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++)
      add(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 6), m.gold,
        sx * 0.2, 0.06, -0.12 + i * 0.12, 0, 0, sx * 1.15);
  } else if (l.includes('chest')) {
    add(new THREE.BoxGeometry(0.44, 0.24, 0.3), m.wood, 0, 0.13, 0);
    add(new THREE.CylinderGeometry(0.16, 0.16, 0.44, 14, 1, false, 0, Math.PI), m.wood, 0, 0.25, 0, 0, 0, Math.PI / 2);
    add(new THREE.BoxGeometry(0.07, 0.3, 0.32), m.gold, 0, 0.2, 0);
    add(new THREE.SphereGeometry(0.05, 10, 8), m.gem, 0, 0.24, 0.17);
  } else if (l.includes('dagger') || l.includes('knife')) {
    add(new THREE.ConeGeometry(0.055, 0.44, 4), m.silver, 0.12, 0.1, 0, 0, Math.PI / 4, -Math.PI / 2).scale.set(1, 1, 0.35);
    add(new THREE.CylinderGeometry(0.035, 0.04, 0.2, 10), m.wood, -0.18, 0.1, 0, 0, 0, Math.PI / 2);
    add(new THREE.SphereGeometry(0.05, 10, 8), m.gem, -0.3, 0.1, 0);
  } else if (l.includes('pot') || l.includes('jar')) {
    add(new THREE.SphereGeometry(0.19, 20, 14), m.copper, 0, 0.17, 0).scale.set(1, 1.05, 1);
    add(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 16), m.copper, 0, 0.38, 0);
    add(new THREE.TorusGeometry(0.105, 0.022, 8, 20), m.gold, 0, 0.44, 0, Math.PI / 2);
  } else if (l.includes('beads')) {
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      add(new THREE.SphereGeometry(0.05, 12, 10), m.gem, Math.cos(a) * 0.17, 0.07, Math.sin(a) * 0.17);
    }
  } else if (l.includes('comb')) {
    add(new THREE.BoxGeometry(0.4, 0.07, 0.05), m.ivory, 0, 0.16, 0);
    for (let i = 0; i < 7; i++)
      add(new THREE.BoxGeometry(0.03, 0.16, 0.035), m.ivory, -0.17 + i * 0.057, 0.05, 0);
  } else if (l.includes('shell')) {
    add(new THREE.SphereGeometry(0.19, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.ivory, 0, 0.05, 0)
      .scale.set(1, 0.75, 1.25);
    add(new THREE.SphereGeometry(0.07, 14, 10), m.gem, 0, 0.12, 0.05);
  } else if (l.includes('bell')) {
    add(new THREE.ConeGeometry(0.17, 0.3, 18), m.brass, 0, 0.2, 0);
    add(new THREE.SphereGeometry(0.05, 10, 8), m.gold, 0, 0.4, 0);
    add(new THREE.SphereGeometry(0.045, 10, 8), m.wood, 0, 0.04, 0);
  } else if (l.includes('marker')) {
    add(new THREE.ConeGeometry(0.13, 0.42, 4), m.silver, 0, 0.21, 0, 0, Math.PI / 4);
    add(new THREE.OctahedronGeometry(0.06, 0), m.gem, 0, 0.48, 0);
  } else if (l.includes('seal') || l.includes('token') || l.includes('compass') || l.includes('weight')) {
    add(new THREE.CylinderGeometry(0.17, 0.19, 0.07, 24), m.gold, 0, 0.06, 0);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 24), m.gem, 0, 0.12, 0);
    add(new THREE.OctahedronGeometry(0.055, 0), m.gold, 0, 0.2, 0);
  } else if (l.includes('desert rose')) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.5;
      add(new THREE.ConeGeometry(0.09, 0.3, 6), m.gem,
        Math.cos(a) * 0.13, 0.16, Math.sin(a) * 0.13, Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5);
    }
    add(new THREE.OctahedronGeometry(0.11, 0), m.gold, 0, 0.3, 0);
  } else if (l.includes('map')) {
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 18), m.wood, 0, 0.14, 0, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.105, 0.105, 0.07, 18), m.brass, -0.24, 0.14, 0, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.105, 0.105, 0.07, 18), m.brass, 0.24, 0.14, 0, 0, 0, Math.PI / 2);
    add(new THREE.TorusGeometry(0.095, 0.018, 8, 20), m.gold, 0, 0.14, 0, 0, Math.PI / 2);
    add(new THREE.SphereGeometry(0.045, 12, 10), m.gem, 0, 0.26, 0);
  } else if (l.includes('pearl')) {
    add(new THREE.SphereGeometry(0.16, 24, 18), m.gem, 0, 0.2, 0);
    add(new THREE.TorusGeometry(0.17, 0.028, 10, 28), m.gold, 0, 0.08, 0, Math.PI / 2);
  } else if (l.includes('amber')) {
    add(new THREE.SphereGeometry(0.16, 20, 14), m.gem, 0, 0.22, 0).scale.set(0.85, 1.25, 0.85);
    add(new THREE.CylinderGeometry(0.05, 0.07, 0.08, 12), m.gold, 0, 0.44, 0);
  } else if (l.includes('brooch')) {
    add(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 28), m.gold, 0, 0.14, 0, Math.PI / 2.4);
    add(new THREE.OctahedronGeometry(0.1, 0), m.gem, 0, 0.2, 0.06);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2;
      add(new THREE.SphereGeometry(0.032, 10, 8), m.gold, Math.cos(a) * 0.17, 0.14 + Math.sin(a) * 0.15, 0.03); }
  } else if (l.includes('locket') || l.includes('pendant') || l.includes('amulet')) {
    add(new THREE.SphereGeometry(0.15, 20, 14), m.gold, 0, 0.2, 0).scale.set(0.9, 1.15, 0.55);
    add(new THREE.OctahedronGeometry(0.07, 0), m.gem, 0, 0.22, 0.09);
    add(new THREE.TorusGeometry(0.06, 0.018, 8, 18), m.gold, 0, 0.42, 0);
  } else if (l.includes('wrench')) {
    add(new THREE.CylinderGeometry(0.035, 0.045, 0.44, 10), m.silver, 0, 0.14, 0, 0, 0, 0.7);
    add(new THREE.TorusGeometry(0.09, 0.035, 8, 18, Math.PI * 1.5), m.silver, 0.16, 0.32, 0, 0, 0, 2.2);
  } else if (l.includes('shard')) {
    add(new THREE.ConeGeometry(0.13, 0.44, 5), m.gem, 0, 0.26, 0, 0.25, 0, 0.15);
    add(new THREE.ConeGeometry(0.08, 0.3, 5), m.gold, 0.14, 0.18, 0.05, -0.3, 0, -0.4);
  } else { // gem and anything else
    add(new THREE.OctahedronGeometry(0.17, 0), m.gem, 0, 0.24, 0).scale.set(1, 1.35, 1);
    add(new THREE.TorusGeometry(0.15, 0.025, 8, 24), m.gold, 0, 0.24, 0, Math.PI / 2.4);
  }
  // Extra engraved detail pass, per shape family.
  if (l.includes('coin')) {
    add(new THREE.TorusGeometry(0.13, 0.016, 8, 24), m.brass, 0, 0.16, 0, Math.PI / 2);
    add(new THREE.OctahedronGeometry(0.05, 0), m.gem, 0, 0.2, 0);
  } else if (l.includes('lamp')) {
    add(new THREE.SphereGeometry(0.045, 12, 10),
      std({ color: 0xffb703, emissive: 0xff8500, emissiveIntensity: 1.6, roughness: 0.3 }), 0.42, 0.24, 0);
    add(new THREE.TorusGeometry(0.14, 0.014, 8, 24), m.gold, 0, 0.13, 0, Math.PI / 2.3);
  } else if (l.includes('chest')) {
    for (const bx of [-0.18, 0.18]) add(new THREE.BoxGeometry(0.045, 0.28, 0.32), m.brass, bx, 0.18, 0);
    for (let i = 0; i < 6; i++) add(new THREE.SphereGeometry(0.02, 8, 6), m.gold, -0.19 + i * 0.076, 0.3, 0.16);
    add(new THREE.BoxGeometry(0.09, 0.11, 0.04), m.gold, 0, 0.16, 0.17);
  } else if (l.includes('scarab')) {
    add(new THREE.TorusGeometry(0.13, 0.014, 8, 24), m.gold, 0, 0.2, -0.02, Math.PI / 2.2);
    add(new THREE.BoxGeometry(0.018, 0.03, 0.3), m.gold, 0, 0.21, -0.02);
    add(new THREE.SphereGeometry(0.055, 12, 10), m.gem, 0, 0.34, 0.18);
  } else if (l.includes('ring') || l.includes('bracelet')) {
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2;
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 6), m.gold,
        Math.cos(a) * 0.055, 0.34, 0.05 + Math.sin(a) * 0.055); }
  } else if (l.includes('dagger') || l.includes('knife')) {
    add(new THREE.BoxGeometry(0.04, 0.2, 0.06), m.gold, -0.07, 0.1, 0);
    add(new THREE.TorusGeometry(0.045, 0.014, 8, 16), m.gold, -0.18, 0.1, 0, 0, Math.PI / 2);
  } else if (l.includes('pot') || l.includes('jar')) {
    for (const sx of [-1, 1])
      add(new THREE.TorusGeometry(0.09, 0.022, 8, 18, Math.PI), m.brass, sx * 0.2, 0.26, 0, 0, 0, sx > 0 ? -1.2 : 1.2);
    add(new THREE.TorusGeometry(0.185, 0.016, 8, 28), m.gold, 0, 0.2, 0, Math.PI / 2);
  } else if (l.includes('bell')) {
    add(new THREE.TorusGeometry(0.145, 0.016, 8, 26), m.gold, 0, 0.12, 0, Math.PI / 2);
    add(new THREE.TorusGeometry(0.1, 0.014, 8, 22), m.gold, 0, 0.26, 0, Math.PI / 2);
  } else if (l.includes('key')) {
    add(new THREE.OctahedronGeometry(0.045, 0), m.gem, -0.18, 0.1, 0);
  }
  // Sand pedestal + warm glow sprite under every find.
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.09, 24),
    std({ color: 0xd9a95c, map: treasureTexture('#d9a95c', '#b9853f', '#f7e3b0'), roughness: 1 }));
  pedestal.position.y = 0.015; pedestal.receiveShadow = true; g.add(pedestal);
  const glowC = document.createElement('canvas'); glowC.width = glowC.height = 128;
  const gx = glowC.getContext('2d');
  const grad = gx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,230,150,0.85)');
  grad.addColorStop(0.45, 'rgba(250,204,21,0.32)');
  grad.addColorStop(1, 'rgba(250,204,21,0)');
  gx.fillStyle = grad; gx.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glowC); glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, transparent: true, opacity: 0.8,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.set(1.05, 1.05, 1); glow.position.y = 0.28; g.add(glow);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.018, 8, 36),
    std({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 0.9, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.03; g.add(ring);
  const sparkGeo = new THREE.BufferGeometry();
  const pts = [];
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.18 + Math.random() * 0.3;
    pts.push(Math.cos(a) * r, 0.08 + Math.random() * 0.55, Math.sin(a) * r);
  }
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
    color: 0xffe9a3, size: 0.035, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(sparks);
  return g;
}
window.TreasureModels = {
  show(t) {
    if (treasureModels[t.id]) return;
    if (!treasureModelGroup.parent) scene.add(treasureModelGroup);
    const model = buildTreasureModel(t);
    const y = typeof field !== 'undefined' ? field.height(t.x, t.z) : 0;
    if (t.signature) model.scale.setScalar(1.6);
    model.position.set(t.x, y + 0.05, t.z);
    model.userData.baseY = y + 0.05;
    treasureModelGroup.add(model);
    treasureModels[t.id] = model;
  },
  hide(id) {
    const model = treasureModels[id];
    if (model) { treasureModelGroup.remove(model); delete treasureModels[id]; }
  },
  clear() {
    for (const id of Object.keys(treasureModels)) this.hide(id);
  },
  update(now) {
    for (const id of Object.keys(treasureModels)) {
      const model = treasureModels[id];
      model.rotation.y = now * 0.0012;
      model.position.y = model.userData.baseY + Math.sin(now * 0.003) * 0.045;
    }
  }
};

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
const CONTRACT_BOARD = { x: -2.0 + HUB_DX, z: 21.2, radius: 3.0 }; // where makeLotProps puts the board
const CONTRACTS = [
  { id: 'clear-20', name: 'First Clearing', type: 'remove', goal: 20, reward: 30,
    desc: 'Remove 20 kg of sand. Every legend starts with one pile.' },
  { id: 'shiny-1', name: 'Something Shiny', type: 'finds', goal: 1, reward: 45,
    desc: 'Find 1 buried treasure. Dig where the sand looks old.' },
  { id: 'full-loads', name: 'Full Loads', type: 'wealth', goal: 60, reward: 70,
    desc: 'Hold $60 at once. Sell full bags — they pay a bonus.' },
  { id: 'deep-down', name: 'Deep Down', type: 'remove', goal: 90, reward: 130,
    desc: 'Remove 90 kg. Go deeper: the good finds sleep below.' },
  { id: 'treasure-hunter', name: 'Treasure Hunter', type: 'finds', goal: 3, reward: 180,
    desc: 'Find 3 buried treasures across the yard.' },
  { id: 'big-haul', name: 'The Big Haul', type: 'clear', goal: 25, reward: 300,
    desc: 'Clear 25% of this stage. The yard is starting to breathe.' }
];
/* Per-stage lists, any order, each with its own flavour: salt pan is
   crust, brine and weighbridge work; glass flats pay XP as well. */
const STAGE_CONTRACTS = {
  wadi: [
    { id: 'wadi-channel', name: 'Channel Work', type: 'remove', goal: 250, reward: 500, anyOrder: true,
      desc: 'Remove 250 kg of dark wadi sand from the channel.' },
    { id: 'wadi-relics', name: 'Wadi Relics', type: 'finds', goal: 2, reward: 650, anyOrder: true,
      desc: 'Find 2 buried treasures in the wadi.' },
    { id: 'wadi-fortune', name: 'Copper Fortune', type: 'wealth', goal: 1500, reward: 900, anyOrder: true,
      desc: 'Hold $1,500 at once. Copper sand pays well.' },
    { id: 'wadi-clear', name: 'Open the Wadi', type: 'clear', goal: 35, reward: 1600, anyOrder: true,
      desc: 'Clear 35% of the Dark Wadi.' },
    { id: 'wadi-deep', name: 'Black Heart', type: 'remove', goal: 600, reward: 2200, anyOrder: true,
      desc: 'Remove 600 kg from the magnetite heart of the wadi.' },
    { id: 'wadi-royal', name: 'Royal Relics', type: 'finds', goal: 4, reward: 3000, anyOrder: true,
      desc: 'Find 4 buried treasures. The royal seal is out there.' }
  ],
  saltpan: [
    { id: 'pan-crust', name: 'Crust Run', type: 'remove', goal: 600, reward: 2100, anyOrder: true,
      desc: 'Break 600 kg of salt crust for the works.' },
    { id: 'pan-pearls', name: 'Brine Pearls', type: 'finds', goal: 2, reward: 2600, anyOrder: true,
      desc: 'Find 2 buried treasures in the pan.' },
    { id: 'pan-weigh', name: 'Weighbridge Ticket', type: 'wealth', goal: 6000, reward: 4200, anyOrder: true,
      desc: 'Hold $6,000 at once for the weighbridge deposit.' },
    { id: 'pan-clear', name: 'Open the Pan', type: 'clear', goal: 40, reward: 6000, anyOrder: true,
      desc: 'Clear 40% of the Salt Pan.' },
    { id: 'pan-brine', name: 'Brine Haul', type: 'remove', goal: 1600, reward: 8200, anyOrder: true,
      desc: 'Haul 1,600 kg of brine sand for the salt works.' },
    { id: 'pan-seals', name: 'Pan Treasures', type: 'finds', goal: 4, reward: 10500, anyOrder: true,
      desc: 'Find 4 buried treasures in the crust.' }
  ],
  glassflat: [
    { id: 'glass-fused', name: 'Fused Run', type: 'remove', goal: 800, reward: 1900, rewardXp: 900, anyOrder: true,
      desc: 'Remove 800 kg of fused sand for the kiln.' },
    { id: 'glass-gems', name: 'Heart Gems', type: 'finds', goal: 2, reward: 2800, rewardXp: 1400, anyOrder: true,
      desc: 'Find 2 buried treasures in the glass.' },
    { id: 'glass-level', name: 'Kiln Master', type: 'level', goal: 12, reward: 3800, rewardXp: 2200, anyOrder: true,
      desc: 'Reach level 12. The kiln crew respects experience.' },
    { id: 'glass-clear', name: 'Mirror Pan', type: 'clear', goal: 40, reward: 6500, rewardXp: 3600, anyOrder: true,
      desc: 'Clear 40% of the Glass Flats.' },
    { id: 'glass-kiln', name: 'Kiln Order', type: 'remove', goal: 2400, reward: 9800, rewardXp: 5200, anyOrder: true,
      desc: 'Remove 2,400 kg of fused sand for the kiln order.' },
    { id: 'glass-fortune', name: 'Glass Fortune', type: 'wealth', goal: 20000, reward: 13000, rewardXp: 7000, anyOrder: true,
      desc: 'Hold $20,000 at once. Glass money, real money.' }
  ]
};
function contractBaseList(key) {
  return key === 'legacy' ? CONTRACTS : STAGE_CONTRACTS[key];
}
function contractCycle(key) {
  const cycles = (typeof contractState !== 'undefined' && contractState.cycles) || {};
  const n = cycles[key || contractKey()];
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}
const contractListCache = {};
function contractListForKey(key) {
  const cycle = contractCycle(key);
  const cacheKey = key + ':' + cycle;
  if (contractListCache[cacheKey]) return contractListCache[cacheKey];
  /* Renewal: each finished group is replaced by a harder one. Goals
     grow faster than rewards (+60% vs +35% per cycle), so repeat
     contracts stay useful without becoming an inflation fountain. */
  const list = contractBaseList(key).map(base => Object.assign({}, base, {
    id: cycle ? base.id + '-r' + cycle : base.id,
    baseId: base.id,
    cycle,
    name: cycle ? base.name + ' ' + (cycle + 1) : base.name,
    goal: base.type === 'clear' ? Math.min(90, base.goal + cycle * 10)
      : base.type === 'finds' ? base.goal + cycle
      : base.type === 'level' ? base.goal + cycle * 2
      : Math.round(base.goal * (1 + 0.6 * cycle)),
    reward: Math.round(base.reward * (1 + 0.35 * cycle)),
    rewardXp: base.rewardXp ? Math.round(base.rewardXp * (1 + 0.35 * cycle)) : base.rewardXp
  }));
  contractListCache[cacheKey] = list;
  return list;
}
function contractList() {
  return contractListForKey(contractKey());
}
function contractKey() {
  return (currentStage && STAGE_CONTRACTS[currentStage.id]) ? currentStage.id : 'legacy';
}
function contractBaseId(id) {
  return typeof id === 'string' ? id.replace(/-r\d+$/, '') : id;
}
function contractKeyOf(id) {
  const baseId = contractBaseId(id);
  for (const key of Object.keys(STAGE_CONTRACTS)) {
    if (STAGE_CONTRACTS[key].some(c => c.id === baseId)) return key;
  }
  return CONTRACTS.some(c => c.id === baseId) ? 'legacy' : null;
}
function contractGroupComplete(key) {
  const list = contractListForKey(key);
  if (list.some(c => contractIsActive(c))) return false;
  if (key === 'legacy') {
    return ((contractState.completed && contractState.completed.legacy) || 0) >= list.length;
  }
  const done = (contractState.completed && contractState.completed[key]) || [];
  return list.every(c => done.includes(c.id));
}
function advanceContractCycle(key) {
  if (!contractState.cycles) contractState.cycles = { legacy: 0, saltpan: 0, glassflat: 0 };
  contractState.cycles[key] = contractCycle(key) + 1;
  if (key === 'legacy') contractState.completed.legacy = 0;
  else contractState.completed[key] = [];
  contractRowCache = {};
  return contractState.cycles[key];
}
function renewFinishedContractGroups() {
  let renewed = false;
  for (const key of ['legacy', ...Object.keys(STAGE_CONTRACTS)]) {
    if (contractGroupComplete(key)) {
      advanceContractCycle(key);
      renewed = true;
    }
  }
  return renewed;
}
/* completed is keyed by contractKey(): legacy keeps its sequential count,
   any-order lists keep the finished ids (a count cannot say which). */
function emptyContractState() {
  /* actives maps every accepted contract id to its accept-time baseline:
     the any-order stage lists can hold all three at once, while the
     legacy list stays sequential (one at a time). activeId/baseline
     mirror the first active entry so older saves and readers that only
     know the single-active shape keep working. */
  return { activeId: null, baseline: 0, actives: {}, completed: { legacy: 0 }, cycles: { legacy: 0, wadi: 0, saltpan: 0, glassflat: 0 } };
}
function contractIsActive(c) {
  return !!c && !!contractState.actives &&
    Object.prototype.hasOwnProperty.call(contractState.actives, c.id);
}
function contractBaseline(c) {
  const b = contractIsActive(c) ? contractState.actives[c.id] : 0;
  // Older saves stored a bare totalRemoved number; new ones store a snapshot.
  return typeof b === 'number' ? { removed: b, finds: 0 } : (b || { removed: 0, finds: 0 });
}
function contractSnapshot() {
  return {
    removed: state.totalRemoved || 0,
    finds: (state.treasuresFound || []).length
  };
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
  const i = contractListForKey('legacy').findIndex(x => x.id === c.id);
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
const contractReadyNotified = new Set();
let contractRenewalNoticePending = false;

function contractById(id) {
  const key = contractKeyOf(id);
  if (!key) return null;
  return contractListForKey(key).find(c => c.id === id) || null;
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
  return n < list.length ? list[n] : null;
}
function contractAvailable(c) {
  if (!c || contractDone(c) || contractIsActive(c)) return false;
  /* Any-order contracts stay acceptable while siblings are active: all
     three can be held at once. The legacy list stays one-at-a-time and
     strictly in order. */
  if (c.anyOrder) return contractList().includes(c);
  if (contractListForKey('legacy').some(x => contractIsActive(x))) return false;
  const next = contractNext();
  return !!next && next.id === c.id;
}
function contractProgress(c) {
  const target = c || contractActive();
  if (!target || !contractIsActive(target)) return 0;
  const base = contractBaseline(target);
  switch (target.type) {
    case 'finds': return Math.max(0, (state.treasuresFound || []).length - (base.finds || 0));
    case 'clear': return typeof cachedProgress !== 'undefined' ? cachedProgress.pct : 0;
    case 'level': return state.level || 1;
    case 'wealth': return state.money || 0;
    default: return Math.max(0, (state.totalRemoved || 0) - (base.removed || 0));
  }
}
function contractProgressText(c, progress) {
  const goal = c.goal.toLocaleString('en-US');
  switch (c.type) {
    case 'finds': return Math.floor(progress) + ' / ' + goal + ' treasures';
    case 'clear': return progress.toFixed(1) + '% / ' + goal + '% cleared';
    case 'level': return 'Level ' + Math.floor(progress) + ' / ' + goal;
    case 'wealth': return '$' + Math.floor(progress).toLocaleString('en-US') + ' / $' + goal;
    default: return progress.toFixed(1) + ' / ' + goal + ' kg';
  }
}
function contractProgressKg(c) { return contractProgress(c); }
function contractReady(c) {
  if (c) return contractIsActive(c) && contractProgress(c) >= c.goal;
  return contractList().some(x => contractReady(x));
}
function contractReadyOne() {
  return contractList().find(c => contractReady(c)) ||
    contractActives().find(c => contractReady(c)) || null;
}
function hasContractsAlert() {
  /* Same '!' as the shop terminal: shown when a contract can be
     accepted, and when a finished one is ready to claim. */
  return contractsLoaded &&
    (contractReady() || contractList().some(c => contractAvailable(c)));
}
const alertMarkers = [];
function alertGlowTexture(hex) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,252,220,0.95)');
  g.addColorStop(0.28, hex + 'cc');
  g.addColorStop(0.6, hex + '44');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeFloatingAlertMarker(opts) {
  const root = new THREE.Group();
  root.position.set(opts.x, opts.y, opts.z);
  const core = new THREE.Group();
  const mainMat = std({
    color: opts.coreColor, emissive: opts.emissive, emissiveIntensity: 1.4,
    roughness: 0.22, metalness: 0.65
  });
  const trimMat = std({
    color: 0xfffbeb, emissive: opts.emissive, emissiveIntensity: 0.9,
    roughness: 0.18, metalness: 0.85
  });
  const ringMat = std({
    color: opts.ringColor, emissive: opts.ringColor, emissiveIntensity: 1.15,
    roughness: 0.25, metalness: 0.7
  });
  // Tapered octagonal crystal stem of the '!'
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.06, 0.54, 8), mainMat);
  stem.position.y = 0.14; core.add(stem);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, 0.07, 8), trimMat);
  cap.position.y = 0.44; core.add(cap);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.014, 8, 20), trimMat);
  collar.rotation.x = Math.PI / 2; collar.position.y = 0.16; core.add(collar);
  // Faceted diamond dot of the '!'
  const dot = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 1), mainMat);
  dot.position.y = -0.25; core.add(dot);
  const dotRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 20), trimMat);
  dotRing.rotation.x = Math.PI / 2; dotRing.position.y = -0.25; core.add(dotRing);
  root.add(core);
  // Twin tilted luminous halo rings + 4 orbiting spark diamonds
  const halo = new THREE.Group();
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.018, 8, 36), ringMat);
  r1.rotation.set(0.55, 0.2, 0); halo.add(r1);
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.012, 8, 36), trimMat);
  r2.rotation.set(-0.65, -0.3, 0.4); halo.add(r2);
  const sparkGeo = new THREE.OctahedronGeometry(0.036, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const sp = new THREE.Mesh(sparkGeo, trimMat);
    sp.position.set(Math.cos(a) * 0.47, Math.sin(a * 2) * 0.12, Math.sin(a) * 0.47);
    halo.add(sp);
  }
  root.add(halo);
  // Soft additive luminous aura sprite
  const spriteMat = new THREE.SpriteMaterial({
    map: alertGlowTexture(opts.glowHex), transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const glow = new THREE.Sprite(spriteMat);
  glow.scale.set(1.65, 1.65, 1);
  glow.position.y = 0.04;
  root.add(glow);
  root.visible = false;
  scene.add(root);
  return { root, baseY: opts.y, core, halo, glow, mainMat, ringMat, check: opts.check };
}
function updateAlertMarkers(t) {
  for (const m of alertMarkers) {
    const show = !!m.check();
    m.root.visible = show;
    if (!show) continue;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
    m.root.position.y = m.baseY + Math.sin(t * 2.5) * 0.13;
    m.core.rotation.y = t * 1.45;
    m.halo.rotation.y = -t * 1.1;
    m.halo.rotation.z = Math.sin(t * 1.6) * 0.16;
    m.mainMat.emissiveIntensity = 1.2 + pulse * 0.7;
    m.ringMat.emissiveIntensity = 0.95 + pulse * 0.65;
    const gs = 1.55 + pulse * 0.28;
    m.glow.scale.set(gs, gs, 1);
    m.glow.material.opacity = 0.68 + pulse * 0.26;
  }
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
  if (raw.cycles && typeof raw.cycles === 'object' && !Array.isArray(raw.cycles)) {
    for (const key of Object.keys(out.cycles)) {
      const n = Number(raw.cycles[key]);
      if (Number.isFinite(n)) out.cycles[key] = Math.min(999, Math.max(0, Math.floor(n)));
    }
  }
  const previousContractState = contractState;
  contractState = out;
  try {
    return sanitizeContractsWithState(raw, out);
  } finally {
    contractState = previousContractState;
  }
}
function sanitizeContractsWithState(raw, out) {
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
        out.completed[key] = contractListForKey(key)
          .filter(c => list.includes(c.id)).map(c => c.id);
      }
    }
  }
  const legacyList = contractListForKey('legacy');
  const legacyNext = out.completed.legacy < legacyList.length
    ? legacyList[out.completed.legacy] : null;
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
    const baseOk = (typeof baseline === 'number' && Number.isFinite(baseline) &&
        baseline >= 0 && baseline <= 1e12) ||
      (baseline && typeof baseline === 'object' &&
        Number.isFinite(baseline.removed) && baseline.removed >= 0);
    if (!c || !baseOk) continue;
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
  contractReadyNotified.clear();
  /* Old saves that had finished a whole group renew on first load
     instead of leaving an empty board forever. */
  if (renewFinishedContractGroups()) {
    contractRenewalNoticePending = true;
    saveContracts();
  }
  if (contractsOpen) renderContracts();
}
function acceptContract(id) {
  if (!contractsLoaded) return false;
  const c = contractList().find(x => x.id === id) || null;
  if (!c || !contractAvailable(c)) return false;
  if (!contractState.actives) contractState.actives = {};
  contractState.actives[c.id] = contractSnapshot();
  contractReadyNotified.delete(c.id);
  syncContractMirror();
  saveContracts();
  sfx.click();
  toast('Contract accepted: ' + c.name + ' — ' + contractRewardText(c));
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
    contractReadyNotified.delete(c.id);
    const claimedKey = contractKeyOf(c.id);
    const groupRenewed = contractGroupComplete(claimedKey);
    if (groupRenewed) advanceContractCycle(claimedKey);
    saveContracts();
    /* Persist the reward in the main save immediately, not via the
       400 ms saveSoon debounce: closing the tab in that window would
       lose the money. saveGame snapshots state synchronously on call. */
    if (typeof saveGame === 'function') saveGame();
    if (typeof updateHUD === 'function') updateHUD();
    sfx.buy();
    toast('Contract complete: +' + contractRewardText(c), 3400);
    if (groupRenewed) {
      toast('Contract group complete — new contracts are posted on the board.', 5200);
    }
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
  contractReadyNotified.clear();
  contractRenewalNoticePending = false;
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
    '<div style="position:relative;width:min(440px,92vw);">' +
    '<button id="ds-contracts-close" aria-label="Close contracts" style="pointer-events:auto;position:absolute;top:-8px;right:-8px;z-index:1;border:0;' +
    'border-radius:6px;background:#fc7464;color:#fff;width:26px;height:26px;' +
    'font:900 16px system-ui,sans-serif;line-height:1;padding:0;cursor:pointer;">×</button>' +
    '<div id="ds-contracts-scroll" style="background:#18263d;border:1px solid rgba(250,204,21,.5);' +
    'border-radius:16px;padding:20px;max-height:88vh;' +
    'overflow-y:auto;color:#e2e8f0;font-family:system-ui,sans-serif;' +
    'box-shadow:0 18px 50px rgba(0,0,0,.45);">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;">' +
    '<b style="font-size:20px;letter-spacing:.06em;color:#facc15;">CONTRACTS</b></div>' +
    '<div style="font-size:12px;color:#93a4bd;margin:4px 0 14px;">' +
    'Accept a contract, do the work, then claim the reward here. ' +
    'Progress counts from the moment you accept. ' +
    'Finished groups renew with larger goals.</div>' +
    '<div id="ds-contracts-cycle" style="font-size:12px;color:#facc15;font-weight:800;margin:-6px 0 12px;"></div>' +
    '<div id="ds-contracts-list"></div>' +
    '<div style="font-size:11px;color:#93a4bd;margin-top:12px;text-align:center;">' +
    (isTouch ? 'Tap × or outside the board to close' : 'E or Esc closes the contracts board') +
    '</div></div></div>';
  const scrollStyle = document.createElement('style');
  scrollStyle.textContent =
    '#ds-contracts-scroll{scrollbar-width:thin;scrollbar-color:#5d80b6 rgba(255,255,255,.06);}' +
    '#ds-contracts-scroll::-webkit-scrollbar{width:10px;height:10px;}' +
    '#ds-contracts-scroll::-webkit-scrollbar-track{background:rgba(255,255,255,.05);border-radius:6px;}' +
    '#ds-contracts-scroll::-webkit-scrollbar-thumb{background:linear-gradient(180deg,#6f93c9,#3f5f92);border-radius:6px;border:2px solid transparent;background-clip:padding-box;}' +
    '#ds-contracts-scroll::-webkit-scrollbar-thumb:hover{background:linear-gradient(180deg,#f6c64c,#dfa52c);background-clip:padding-box;}';
  document.head.appendChild(scrollStyle);
  contractPanel.addEventListener('click', e => {
    if (e.target === contractPanel) closeContracts();
  });
  document.body.appendChild(contractPanel);
  document.getElementById('ds-contracts-close')
    .addEventListener('click', closeContracts);
}
function contractStatusText(c, done, active, available, progress) {
  return done ? 'Completed'
    : active ? 'Progress: ' + contractProgressText(c, progress)
    : available ? 'Available'
    : contractListForKey('legacy').some(x => contractIsActive(x))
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
  const cycleEl = document.getElementById('ds-contracts-cycle');
  if (cycleEl) cycleEl.textContent = 'Contract group ' + (contractCycle() + 1);
  contractList().forEach(c => {
    const done = contractDone(c);
    const active = contractIsActive(c);
    const available = !active && contractAvailable(c);
    const progress = active ? Math.min(contractProgress(c), c.goal) : 0;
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
      '<div style="font-size:12px;color:#c7cbe0;margin:3px 0;">' +
      (c.desc || '') + '</div>' +
      '<div class="ds-contract-status" style="font-size:12px;color:#93a4bd;">' +
      status + '</div>' +
      (active
        ? '<div style="height:8px;border-radius:999px;background:rgba(15,23,42,.7);' +
          'margin-top:8px;overflow:hidden;">' +
          '<div class="ds-contract-bar-fill" style="height:100%;width:' +
          Math.round(progress / c.goal * 100) + '%;background:' +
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
let contractTrackerEl = null;
function updateContractTracker() {
  if (!contractTrackerEl) {
    contractTrackerEl = document.createElement('div');
    contractTrackerEl.id = 'ds-contract-tracker';
    contractTrackerEl.style.cssText = 'position:fixed;top:calc(12px + var(--safe-top,0px));' +
      'left:50%;transform:translateX(-50%);z-index:30;display:none;' +
      'background:rgba(24,38,61,.88);border:1px solid rgba(250,204,21,.55);' +
      'border-radius:999px;padding:7px 16px;color:#fde68a;' +
      'font:800 13px system-ui,sans-serif;letter-spacing:.03em;pointer-events:none;' +
      'box-shadow:0 8px 24px rgba(0,0,0,.4);white-space:nowrap;max-width:94vw;' +
      'overflow:hidden;text-overflow:ellipsis;';
    document.body.appendChild(contractTrackerEl);
  }
  const actives = (typeof started !== 'undefined' && started && !contractsOpen)
    ? contractActives() : [];
  if (!actives.length) { contractTrackerEl.style.display = 'none'; return; }
  const c = actives[0];
  const ready = contractReady(c);
  contractTrackerEl.textContent = (ready ? '✓ ' : '◆ ') + c.name + ' · ' +
    contractProgressText(c, Math.min(contractProgress(c), c.goal)) +
    (ready ? ' · claim at the board' : '') +
    (actives.length > 1 ? '  (+' + (actives.length - 1) + ' more)' : '');
  contractTrackerEl.style.display = 'block';
}
function tickContractsLive(dt) {
  updateContractTracker();
  contractRefreshAcc += dt;
  if (contractRefreshAcc < 0.1) return;
  contractRefreshAcc = 0;
  if (contractsLoaded && typeof started !== 'undefined' && started && !paused) {
    if (contractRenewalNoticePending) {
      contractRenewalNoticePending = false;
      toast('New contracts are posted on the contracts board.', 5200);
    }
    for (const c of contractActives()) {
      if (contractReady(c) && !contractReadyNotified.has(c.id)) {
        contractReadyNotified.add(c.id);
        toast('Contract ready to claim: ' + c.name + ' — ' +
          contractRewardText(c) + ' at the contracts board.', 5600);
        if (typeof sfx !== 'undefined' && sfx.goalComplete) sfx.goalComplete();
      } else if (!contractReady(c)) {
        contractReadyNotified.delete(c.id);
      }
    }
  }
  if (contractsOpen) refreshContractsLive();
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
    const progress = active ? Math.min(contractProgress(c), c.goal) : 0;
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
      const barWidth = Math.round(progress / c.goal * 100) + '%';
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
    if ((window.physicalKey ? physicalKey(e) : e.key.toLowerCase()) === 'e' || e.key === 'Escape') closeContracts();
    return;
  }
  if ((window.physicalKey ? physicalKey(e) : e.key.toLowerCase()) === 'e' && started && !paused && !shopOpen &&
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
    return 'Contract: <b>' + c.name + '</b> ' +
      contractProgressText(c, Math.min(contractProgress(c), c.goal)) +
      ' · ' + open + ' for the <b>CONTRACTS</b> board';
  }
  if (contractNext()) {
    return open + ' — <b>CONTRACTS</b> board: ' + contractNext().name +
      ' for <b>' + contractRewardText(contractNext()) + '</b>';
  }
  return open + ' — <b>CONTRACTS</b> board: new contracts posted';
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
  cycle: () => contractCycle(),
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

/* ---------------- Behind-the-wall environment ----------------
   Layered desert backdrop in the spirit of the reference the player
   pointed at: a clean cobalt-to-pale-cyan gradient sky, a same-colour
   sand apron immediately behind the container wall, then three sinuous
   overlapping dune ridges whose crests get paler and lower-contrast with
   distance, one soft brown dust mass swallowing the north-east horizon,
   and very sparse readable props (palm pairs, one billboard, barriers, a
   streetlight). One vertex-coloured terrain mesh carries the apron and
   all ridges; ripple striping and speckle are baked into vertex colours,
   so the whole backdrop costs a handful of draw calls and no dynamic
   shadows or particles. Heights are a function of distance outside the
   yard rectangle, so ridges wrap every side of the wall and never rise
   inside the playable yard; the gate corridor north stays low. */
let skyDomeMat = null;
let backdropGeo = null;
let backdropMeta = null;
let backdropUniforms = null;
let backdropDustTex = null;
let backdropDustMat = null;
const backdropNoise = makeNoise2D(9137);
const backdropNoise2 = makeNoise2D(4711);
function backdropSmooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function backdropDist(x, z) {
  const dx = Math.max(-YARD_WALL.x - x, 0, x - YARD_WALL.x);
  const dz = Math.max(YARD_WALL.zNorth - z, 0, z - YARD_WALL.zSouth);
  return Math.hypot(dx, dz);
}
function backdropHeightAt(x, z) {
  const d = backdropDist(x, z);
  if (d <= 0) return -0.3; // hidden under the yard field/lot
  // Sinuous crest wander so dune ridge lines curve across the desert
  // instead of tracing the yard rectangle at a constant offset.
  const wander = 13.5 * backdropNoise(x * 0.0135 + 9, z * 0.0135 - 4)
    + 4.5 * backdropNoise2(x * 0.040, z * 0.040);
  const dd = Math.max(0, d + wander * backdropSmooth(3.5, 24, d));
  const band = (centre, width, amp) => {
    const t = (dd - centre) / width;
    return amp * Math.exp(-t * t);
  };
  // Azimuthal massif-vs-valley modulation: tall sweeping dune walls behind
  // the south lot and WNW/ESE flanks, opening into multi-layered receding
  // desert vistas toward the NE dust wall / billboard and NW desert valley.
  const ang = Math.atan2(x, -(z + 2));
  const southMassif = 0.5 + 0.5 * Math.cos(ang - Math.PI);
  const flankWaves = 0.5 + 0.5 * Math.sin(ang * 2.0 - 0.65);
  const neVista = Math.exp(-Math.pow((ang - 0.76) / 0.64, 2));
  const nearScale = (0.66 + 0.58 * southMassif + 0.34 * flankWaves) * (1 - 0.36 * neVista);

  // Wind-carved transverse/barchan ridge crests (1 - |noise|) so dunes have
  // authentic desert crestlines and slip-faces rather than round lumps.
  const windU = x * 0.0165 + z * 0.011;
  const windV = -x * 0.011 + z * 0.0165;
  const ridgeA = 1 - Math.abs(backdropNoise(windU + 3.1, windV - 5.4));
  const ridgeB = 1 - Math.abs(backdropNoise2(windU * 1.85 - 7.2, windV * 1.85 + 2.6));
  const crestShape = Math.pow(Math.max(0, ridgeA), 1.5) * 0.72 + Math.pow(Math.max(0, ridgeB), 1.65) * 0.28;
  const swell = 0.42 + 0.96 * crestShape;

  let h = 0.36 * backdropSmooth(0, 3.2, d);                    // meets outer fence plinth cleanly
  h += band(11, 7, 5.6) * swell * nearScale;                   // near dune ridge
  h += band(29, 13, 10) * (0.62 + 0.52 * swell) * nearScale;   // mid dune massif
  h += band(58, 24, 17) * (0.66 + 0.48 * crestShape);          // far sweeping ridge
  h += band(108, 36, 23) * (0.60 + 0.52 * ridgeA);             // distant desert ridge tier
  h += band(172, 54, 29) * (0.65 + 0.40 * ridgeB);             // deep horizon dune range
  h += 0.42 * backdropSmooth(6, 34, d)
    * backdropNoise2(x * 0.075 + 4, z * 0.075 + 2);            // wind-eroded gullies/flutes
  // Keep the gate corridor north of the yard low near the gate while still
  // revealing receding distant dune ridges further north.
  if (z < YARD_WALL.zNorth) {
    const sideK = backdropSmooth(5.2, 14.5, Math.abs(x));
    const farRise = (1 - sideK) * backdropSmooth(22, 85, d) * 0.66;
    h *= 0.32 + 0.68 * Math.min(1, sideK + farRise);
  }
  return h;
}
function makeSkyDome() {
  skyDomeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color('#1f5fc4') },
      uHorizon: { value: new THREE.Color('#bfe3f5') },
      uHaze: { value: new THREE.Color('#c4d3df') },
      uSunDir: { value: new THREE.Vector3(32, 26, 14).normalize() },
      uStorm: { value: new THREE.Color('#c99b68') },
      uStormMix: { value: 0 }
    },
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = normalize(position);',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uTop;',
      'uniform vec3 uHorizon;',
      'uniform vec3 uHaze;',
      'uniform vec3 uSunDir;',
      'uniform vec3 uStorm;',
      'uniform float uStormMix;',
      'varying vec3 vDir;',
      'void main() {',
      '  vec3 dir = normalize(vDir);',
      '  float h = clamp(dir.y, -0.12, 1.0);',
      // Full-dome natural vertical sky gradient (continues all the way to zenith)
      '  float zenithT = pow(clamp(h, 0.0, 1.0), 0.56);',
      '  vec3 col = mix(uHorizon, uTop, zenithT);',
      // Atmospheric horizon haze band + warm forward solar scattering
      '  float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);',
      '  float hazeBand = pow(1.0 - smoothstep(-0.02, 0.22, h), 1.75);',
      '  vec3 horizonHaze = mix(uHaze, uHaze * vec3(1.08, 0.99, 0.88), pow(sunCos, 3.0) * 0.65);',
      '  col = mix(col, horizonHaze, hazeBand * 0.82);',
      // Warm sun aureole and soft crisp solar disc
      '  float aureole = pow(sunCos, 10.0) * 0.14 + pow(sunCos, 54.0) * 0.22;',
      '  float sunDisc = smoothstep(0.9983, 0.99945, sunCos) * 0.92;',
      '  col += (vec3(0.95, 0.76, 0.48) * aureole + vec3(1.15, 1.02, 0.82) * sunDisc) * (1.0 - uStormMix * 0.88);',
      '  col = mix(col, uStorm, uStormMix);',
      // Screen-space IGN dither eliminates 8-bit sky banding
      '  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
      '  col += (ign - 0.5) * (1.2 / 255.0);',
      '  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);',
      '}'
    ].join('\n')
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(380, 32, 20), skyDomeMat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);
}
/* Recolour sky + backdrop from the stage palette. Crest/mid/lee/haze
   colours derive from the stage tints so every stage keeps its identity
   (golden yard, dark wadi, white salt pan, dark glass flats) while the
   multi-layered depth and horizon haze stay cohesive. */
function applyBackdropPalette(stage) {
  if (!stage || !stage.palette) return;
  const pal = stage.palette;
  const hazeHex = pal.skyHaze || pal.skyHorizon || pal.sky;
  if (skyDomeMat) {
    skyDomeMat.uniforms.uTop.value.set(pal.skyTop || pal.sky);
    skyDomeMat.uniforms.uHorizon.value.set(pal.skyHorizon || pal.sky);
    skyDomeMat.uniforms.uHaze.value.set(hazeHex);
  }
  const crest = new THREE.Color(pal.tintA).lerp(new THREE.Color('#ffe8b6'), 0.16);
  const mid = new THREE.Color(pal.dune);
  const lee = new THREE.Color(pal.tintB).multiplyScalar(0.84);
  const hazeCol = new THREE.Color(hazeHex);
  if (backdropUniforms) {
    backdropUniforms.uCrest.value.copy(crest);
    backdropUniforms.uMid.value.copy(mid);
    backdropUniforms.uLee.value.copy(lee);
    backdropUniforms.uHaze.value.copy(hazeCol);
  }
  if (!backdropGeo || !backdropMeta) return;
  const pos = backdropGeo.attributes.position;
  const col = backdropGeo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    const m = backdropMeta[i];
    // Smooth macro ambient/elevation variation around 1.0 (never double-multiplied
    // by pal.dune, and no high-frequency vertex stripes that alias on triangles).
    const hLift = 0.94 + 0.10 * Math.min(1, Math.max(0, m.h / 18));
    const ripple = 0.992 + 0.008 * Math.sin(m.ripple);
    const speckle = m.speckle > 0.96 ? 1.012 : 1.0;
    const v = hLift * ripple * speckle;
    col.setXYZ(i, v, v * 0.995, v * 0.985);
  }
  col.needsUpdate = true;
  if (duneMat) duneMat.color.set(0xffffff);
}
function makeBackdropTerrain() {
  // Non-uniform 160x160 grid spanning -255..+255 m: dense (~0.6-1.1 m) right
  // behind the fence for silky-smooth dune crests, stretching smoothly out to
  // the 255 m horizon in a single draw call.
  const N = 160;
  const mapCoord = (idx, center) => {
    const u = (idx / (N - 1)) * 2 - 1;
    const a = Math.abs(u);
    return center + (u < 0 ? -1 : 1) * (38 * a + 217 * Math.pow(a, 2.55));
  };
  const pos = new Float32Array(N * N * 3);
  const nor = new Float32Array(N * N * 3);
  const col = new Float32Array(N * N * 3);
  backdropMeta = new Array(N * N);
  let k = 0;
  for (let j = 0; j < N; j++) {
    const z = mapCoord(j, -2);
    for (let i = 0; i < N; i++, k++) {
      const x = mapCoord(i, 0);
      const h = backdropHeightAt(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      const hash = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
      backdropMeta[k] = {
        d: backdropDist(x, z), h,
        ripple: (x * 0.14 + z * 0.22) + 1.4 * backdropNoise2(x * 0.04, z * 0.04),
        speckle: hash - Math.floor(hash)
      };
    }
  }
  // Smooth grid central-difference normals (no extra height evaluations, no diagonal facets)
  for (let j = 0; j < N; j++) {
    const jm = Math.max(0, j - 1), jp = Math.min(N - 1, j + 1);
    for (let i = 0; i < N; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(N - 1, i + 1);
      const cIdx = j * N + i;
      const lIdx = j * N + im, rIdx = j * N + ip;
      const dIdx = jm * N + i, uIdx = jp * N + i;
      const dhdx = (pos[rIdx * 3 + 1] - pos[lIdx * 3 + 1]) / Math.max(0.01, pos[rIdx * 3] - pos[lIdx * 3]);
      const dhdz = (pos[uIdx * 3 + 1] - pos[dIdx * 3 + 1]) / Math.max(0.01, pos[uIdx * 3 + 2] - pos[dIdx * 3 + 2]);
      const invL = 1 / Math.hypot(dhdx, 1, dhdz);
      nor[cIdx * 3] = -dhdx * invL;
      nor[cIdx * 3 + 1] = invL;
      nor[cIdx * 3 + 2] = -dhdz * invL;
    }
  }
  const idx = new Uint32Array((N - 1) * (N - 1) * 6);
  let t = 0;
  for (let j = 0; j < N - 1; j++) {
    for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c2 = a + N, d2 = c2 + 1;
      if ((i + j) & 1) { idx[t++] = a; idx[t++] = c2; idx[t++] = b; idx[t++] = b; idx[t++] = c2; idx[t++] = d2; }
      else { idx[t++] = a; idx[t++] = c2; idx[t++] = d2; idx[t++] = a; idx[t++] = d2; idx[t++] = b; }
    }
  }
  backdropGeo = new THREE.BufferGeometry();
  backdropGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  backdropGeo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  backdropGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  backdropGeo.setIndex(new THREE.BufferAttribute(idx, 1));

  backdropUniforms = {
    uRipple: { value: rippleTexture() },
    uRippleN: { value: rippleNormalTexture() },
    uCrest: { value: new THREE.Color('#fad682') },
    uMid: { value: new THREE.Color('#eb9e48') },
    uLee: { value: new THREE.Color('#b35f22') },
    uHaze: { value: new THREE.Color('#c4d3df') },
    uSunDir: { value: new THREE.Vector3(32, 26, 14).normalize() },
    uStormColor: { value: new THREE.Color('#c99b68') },
    uStormMix: { value: 0 },
    uFogNear: { value: 70 },
    uFogFar: { value: 245 }
  };
  const mat = std({ vertexColors: true, roughness: 0.93, metalness: 0, fog: false });
  mat.envMapIntensity = 0.45;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, backdropUniforms);
    s.vertexShader = 'varying vec3 vDuneW;\nvarying vec3 vDuneN;\n' + s.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvDuneN = objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDuneW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = `
      uniform sampler2D uRipple;
      uniform sampler2D uRippleN;
      uniform vec3 uCrest;
      uniform vec3 uMid;
      uniform vec3 uLee;
      uniform vec3 uHaze;
      uniform vec3 uSunDir;
      uniform vec3 uStormColor;
      uniform float uStormMix;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vDuneW;
      varying vec3 vDuneN;
      float duneHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float duneNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(duneHash(i), duneHash(i + vec2(1.0, 0.0)), u.x),
                   mix(duneHash(i + vec2(0.0, 1.0)), duneHash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
    ` + s.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 Nw0 = normalize(vDuneN);
        float dist = length(cameraPosition - vDuneW);
        float nMac = duneNoise(vDuneW.xz * 0.035 + 2.1);
        float nMidD = duneNoise(vDuneW.xz * 0.14 + 6.7);
        vec2 duv = vec2(vDuneW.x, -vDuneW.z) + (vec2(nMac, nMidD) - 0.5) * 2.2;

        // Smooth light-to-dark dune colouring: sunlit golden crests, warm
        // orange-amber mid-slopes, and deep burnt-sienna leeward slip-faces.
        float hK = smoothstep(0.5, 16.0, vDuneW.y);
        float sunN = dot(Nw0, uSunDir);
        float litK = clamp(sunN * 0.55 + 0.45, 0.0, 1.0);
        vec3 baseCol = mix(uMid, uCrest, clamp(pow(hK, 0.72) * 0.65 + smoothstep(0.35, 0.95, litK) * 0.42, 0.0, 1.0));
        float leeK = smoothstep(0.18, -0.52, sunN) * (0.45 + 0.55 * clamp(1.0 - Nw0.y, 0.0, 1.0));
        baseCol = mix(baseCol, uLee, leeK * 0.82);

        // Multi-scale wind-swept surface ripples (soft & warm, distance-faded)
        float fineFade = 1.0 - smoothstep(22.0, 92.0, dist);
        float medFade = 1.0 - smoothstep(55.0, 165.0, dist);
        vec3 ripTex = texture2D(uRipple, duv * 0.20).rgb;
        vec3 ripMacro = texture2D(uRipple, duv * 0.052 + 0.31).rgb;
        baseCol *= mix(1.0, 0.90 + 0.16 * dot(ripTex, vec3(0.333)), fineFade * 0.75);
        baseCol *= mix(1.0, 0.94 + 0.12 * dot(ripMacro, vec3(0.333)), medFade);

        float slopeCurve = (Nw0.x * 0.55 - Nw0.z * 0.82) * 1.4;
        float rPhase = (duv.x * 0.76 + duv.y * 0.65) * 5.2 + (nMac - 0.5) * 5.0 + slopeCurve;
        float rWave = sin(rPhase) + 0.22 * sin(2.0 * rPhase);
        float rCrest = smoothstep(0.25, 1.1, rWave);
        float rTrough = 1.0 - smoothstep(-1.1, -0.25, rWave);
        baseCol = mix(baseCol, baseCol * 1.055 + vec3(0.015, 0.010, 0.002), rCrest * 0.52 * medFade);
        baseCol = mix(baseCol, baseCol * vec3(0.955, 0.935, 0.905), rTrough * 0.44 * medFade);
        baseCol *= 0.94 + 0.12 * nMac;
        diffuseColor.rgb = baseCol;
      `)
      .replace('#include <normal_fragment_maps>', `
        {
          vec3 Nw = normalize(vDuneN);
          vec3 T = normalize(vec3(1.0, 0.0, 0.0) - Nw * Nw.x);
          vec3 B = normalize(cross(Nw, T));
          float distN = length(cameraPosition - vDuneW);
          float fineN = 1.0 - smoothstep(20.0, 88.0, distN);
          float medN = 1.0 - smoothstep(50.0, 155.0, distN);
          float nMacN = duneNoise(vDuneW.xz * 0.035 + 2.1);
          float nMidN = duneNoise(vDuneW.xz * 0.14 + 6.7);
          vec2 duvN = vec2(vDuneW.x, -vDuneW.z) + (vec2(nMacN, nMidN) - 0.5) * 2.2;
          float rPhN = (duvN.x * 0.76 + duvN.y * 0.65) * 5.2 + (nMacN - 0.5) * 5.0 + (Nw.x * 0.55 - Nw.z * 0.82) * 1.4;
          float rDer = cos(rPhN) + 0.44 * cos(2.0 * rPhN);
          Nw = normalize(Nw + (T * 0.76 + B * 0.65) * rDer * 0.08 * medN);
          vec3 nRip = (texture2D(uRippleN, duvN * 0.20).xyz * 2.0 - 1.0) * vec3(fineN * 0.65, fineN * 0.65, 1.0);
          vec3 nW = normalize(T * nRip.x + B * nRip.y + Nw * nRip.z);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }
      `)
      .replace('#include <dithering_fragment>', `
        #include <dithering_fragment>
        {
          // Multi-layered aerial perspective haze: distant dune ridges fade
          // progressively into warm horizon air so each ridge layer separates in depth.
          float distH = length(cameraPosition - vDuneW);
          float baseHaze = smoothstep(42.0, 235.0, distH) * 0.78;
          float stormFog = smoothstep(uFogNear, uFogFar, distH);
          float hazeK = mix(baseHaze, stormFog, clamp(uStormMix * 1.35, 0.0, 1.0));
          // Lower valleys hold slightly denser warm desert haze than high crests
          hazeK *= 1.0 - 0.22 * smoothstep(6.0, 28.0, vDuneW.y) * (1.0 - uStormMix);
          vec3 targetHaze = mix(uHaze, uStormColor, uStormMix);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, targetHaze, clamp(hazeK, 0.0, 0.94));
        }
      `);
  };
  mat.customProgramCacheKey = () => 'backdrop-dunes-v2';
  duneMat = mat;
  const mesh = new THREE.Mesh(backdropGeo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}
/* Massive billowing wall of desert dust towering on the distant north-east
   horizon (like Reference Image 1). Built from 34 overlapping curved multi-tier
   plume grids merged into ONE single BufferGeometry/Mesh (1 draw call, zero
   particle overhead), tucked behind the mid-distance dune ridges so palms,
   billboard, and dune crests stand crisply in front of it. */
function makeBackdropDust() {
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  let seed = 246813579;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Base vertical dust density: dense dark-earth heart below, warm sunlit
  // ochre-tan billows above, feathering smoothly into the blue sky at top.
  const baseGrad = g.createLinearGradient(0, 0, 0, H);
  baseGrad.addColorStop(0.0, 'rgba(218,164,96,0)');
  baseGrad.addColorStop(0.16, 'rgba(210,154,86,0.34)');
  baseGrad.addColorStop(0.42, 'rgba(182,124,58,0.78)');
  baseGrad.addColorStop(0.72, 'rgba(148,96,42,0.94)');
  baseGrad.addColorStop(1.0, 'rgba(116,72,30,0.98)');
  g.fillStyle = baseGrad; g.fillRect(0, 0, W, H);

  // Tileable multi-scale cumulus dust billows (wrapped across X for UV drift)
  for (let i = 0; i < 190; i++) {
    const x = rand() * W, y = 24 + rand() * (H - 28), r = 22 + rand() * 68;
    const pick = rand();
    const inner = pick < 0.36 ? 'rgba(232,178,106,0.26)'
      : pick < 0.72 ? 'rgba(168,112,50,0.24)'
      : 'rgba(102,62,26,0.26)';
    for (const ox of [-W, 0, W]) {
      const rg = g.createRadialGradient(x + ox, y - r * 0.18, 0, x + ox, y, r);
      rg.addColorStop(0, inner);
      rg.addColorStop(0.65, inner.replace(/0\.2[0-9]\)/, '0.10)'));
      rg.addColorStop(1, 'rgba(160,108,52,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  // Carve organic billowing top-edge cloud silhouettes so no flat top line shows
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 64; i++) {
    const x = rand() * W, y = rand() * 58, r = 18 + rand() * 44;
    for (const ox of [-W, 0, W]) {
      const rg = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
      rg.addColorStop(0, 'rgba(0,0,0,0.90)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  g.globalCompositeOperation = 'source-over';
  backdropDustTex = new THREE.CanvasTexture(c);
  backdropDustTex.encoding = THREE.sRGBEncoding;
  backdropDustTex.wrapS = THREE.RepeatWrapping;
  backdropDustTex.wrapT = THREE.ClampToEdgeWrapping;
  if (renderer && renderer.initTexture) renderer.initTexture(backdropDustTex);

  // Merge 34 overlapping curved dust plumes across the NNE/ENE horizon arc
  // (bearing -16..+76 deg, radius 86..136 m) in 3 vertical/depth tiers.
  const arrays = { pos: [], uv: [], col: [], idx: [] };
  const pushDustPlume = (bearingDeg, radius, width, yBase, height, tint, alphaPeak, u0) => {
    const b = bearingDeg * Math.PI / 180;
    const cx = radius * Math.sin(b), cz = -radius * Math.cos(b);
    const tx = Math.cos(b), tz = Math.sin(b);
    const fx = [-0.5, -0.26, 0, 0.26, 0.5];
    const ax = [0, 0.68, 1.0, 0.68, 0];
    const fy = [0, 0.35, 0.68, 0.88, 1.0];
    const ay = [0.85, 1.0, 0.82, 0.42, 0];
    const base = arrays.pos.length / 3;
    for (let r = 0; r < fy.length; r++) {
      for (let q = 0; q < fx.length; q++) {
        const off = fx[q] * width;
        const curveBack = (fx[q] * fx[q]) * 8.0;
        arrays.pos.push(
          cx + tx * off + Math.sin(b) * curveBack,
          yBase + height * fy[r],
          cz + tz * off - Math.cos(b) * curveBack
        );
        arrays.uv.push(u0 + fx[q] * 0.65 + 0.5, fy[r]);
        const lift = 0.88 + 0.22 * fy[r];
        arrays.col.push(
          Math.min(1, tint[0] * lift),
          Math.min(1, tint[1] * lift),
          Math.min(1, tint[2] * lift),
          ax[q] * ay[r] * alphaPeak
        );
      }
    }
    for (let r = 0; r < fy.length - 1; r++) {
      for (let q = 0; q < fx.length - 1; q++) {
        const a = base + r * fx.length + q, bq = a + 1, d = a + fx.length;
        arrays.idx.push(a, bq, d + 1, a, d + 1, d);
      }
    }
  };
  // Back towering crown tier
  for (let i = 0; i < 12; i++) {
    const brg = -14 + (i / 11) * 88 + (rand() - 0.5) * 4;
    const edgeFade = Math.sin(((i + 0.6) / 12.2) * Math.PI);
    pushDustPlume(brg, 118 + rand() * 18, 62 + rand() * 24, 4,
      40 + rand() * 15 * (0.65 + 0.35 * edgeFade),
      [1.04, 0.96, 0.86], 0.78 * (0.45 + 0.55 * edgeFade), rand());
  }
  // Mid billowing cumulus body tier
  for (let i = 0; i < 13; i++) {
    const brg = -12 + (i / 12) * 84 + (rand() - 0.5) * 3.5;
    const edgeFade = Math.sin(((i + 0.6) / 13.2) * Math.PI);
    pushDustPlume(brg, 98 + rand() * 14, 52 + rand() * 20, 1,
      30 + rand() * 12 * (0.65 + 0.35 * edgeFade),
      [0.98, 0.90, 0.78], 0.90 * (0.45 + 0.55 * edgeFade), rand());
  }
  // Dense dark lower dust base behind the mid dune ridge
  for (let i = 0; i < 9; i++) {
    const brg = -8 + (i / 8) * 76 + (rand() - 0.5) * 3;
    const edgeFade = Math.sin(((i + 0.6) / 9.2) * Math.PI);
    pushDustPlume(brg, 86 + rand() * 10, 54 + rand() * 18, -1,
      21 + rand() * 7,
      [0.86, 0.76, 0.64], 0.94 * (0.5 + 0.5 * edgeFade), rand());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arrays.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(arrays.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arrays.col, 4));
  geo.setIndex(arrays.idx);
  backdropDustMat = new THREE.MeshBasicMaterial({
    map: backdropDustTex, transparent: true, opacity: 0.96,
    depthWrite: false, depthTest: true, fog: false,
    vertexColors: true, side: THREE.DoubleSide
  });
  const wallMesh = new THREE.Mesh(geo, backdropDustMat);
  wallMesh.frustumCulled = false;
  wallMesh.renderOrder = 1;
  scene.add(wallMesh);
}
/* Instanced small desert pebbles & stones (1 single InstancedMesh draw call):
   scattered naturally along the fence base, rock clusters, and near dune
   slopes with zero colliders and zero dig interference. */
function makeDesertPebbles() {
  const COUNT = 168;
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = std({ color: 0xffffff, roughness: 0.94, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  const rand = mulberry32(86421);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const pos = new THREE.Vector3(), sc = new THREE.Vector3(), eul = new THREE.Euler();
  const col = new THREE.Color();
  const palette = [0x9e7d58, 0xb89468, 0x7d654c, 0xc7a476, 0x695848, 0xad8759];
  let idx = 0;
  const place = (x, y, z, rBase) => {
    if (idx >= COUNT) return;
    const r = rBase * (0.65 + rand() * 0.85);
    pos.set(x, y + r * 0.28, z);
    eul.set(rand() * 3.1, rand() * 6.28, rand() * 3.1);
    q.setFromEuler(eul);
    sc.set(r * (0.9 + rand() * 0.45), r * (0.42 + rand() * 0.28), r * (0.85 + rand() * 0.45));
    m4.compose(pos, q, sc);
    mesh.setMatrixAt(idx, m4);
    col.setHex(palette[(rand() * palette.length) | 0]);
    col.offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.06, (rand() - 0.5) * 0.08);
    mesh.setColorAt(idx, col);
    idx++;
  };
  // Inside perimeter along the container wall plinth & corners (at y = 0.02,
  // flush on the solid base so digging sand reveals natural wall-foot gravel)
  for (let i = 0; i < 68; i++) {
    const side = i % 4;
    let x = 0, z = 0;
    if (side === 0) { x = -YARD_WALL.x + 0.35 + rand() * 1.4; z = -26 + rand() * 48; }
    else if (side === 1) { x = YARD_WALL.x - 0.35 - rand() * 1.4; z = -26 + rand() * 48; }
    else if (side === 2) { x = -13.5 + rand() * 27; z = YARD_WALL.zSouth - 0.35 - rand() * 1.5; }
    else {
      x = (rand() < 0.5 ? -1 : 1) * (5.2 + rand() * 9.0);
      z = YARD_WALL.zNorth + 0.35 + rand() * 1.4;
    }
    place(x, 0.018, z, 0.055 + rand() * 0.065);
  }
  // Clusters around the 4 lot rock formations
  for (const [cx, cz] of [[-13.6, 4.6], [13.8, 8.2], [-13.4, 19.6], [-3.6, 3.4]]) {
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2, d = 0.85 + rand() * 1.15;
      const px = Math.max(-14.6, Math.min(14.6, cx + Math.cos(a) * d));
      const pz = Math.max(-27.5, Math.min(23.5, cz + Math.sin(a) * d));
      place(px, 0.018, pz, 0.06 + rand() * 0.08);
    }
  }
  // Scatter on the near outer dune slopes behind the fence
  while (idx < COUNT) {
    const a = rand() * Math.PI * 2;
    const dist = 3.5 + rand() * 26;
    const x = Math.cos(a) * (YARD_WALL.x + dist);
    const z = -2 + Math.sin(a) * (26 + dist);
    if (backdropDist(x, z) < 2.5) continue;
    place(x, backdropHeightAt(x, z) - 0.03, z, 0.11 + rand() * 0.16);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
}
/* Natural desert world beyond the wall: scattered palms at multiple distances
   and dune elevations, half-buried sandstone outcrops (1 merged mesh),
   near & distant hoarding signs with barriers, and instanced pebbles. */
function makeBackdropProps() {
  // Iconic palm pair by the NE billboard + lone higher ridge palm (Image 1),
  // plus naturally scattered palms across varied depths (18..85 m) all around.
  makePalm(21.5, -20, 2.1); makePalm(24.5, -16, 1.7);
  makePalm(9.5, -45, 1.85);
  makePalm(-21, -38, 1.95); makePalm(-24.5, -34.5, 1.6);
  makePalm(-8.5, -52, 1.65); makePalm(-38, -22, 1.75);
  makePalm(38, -8, 1.8); makePalm(52, -26, 1.55);
  makePalm(-21.5, 6, 1.9); makePalm(-34, 22, 1.65);
  makePalm(22, 30, 1.85); makePalm(36, 18, 1.6);
  makePalm(-46, -54, 1.5); makePalm(44, -58, 1.45);
  buildMergedPalms();

  // Half-buried wind-eroded sandstone outcrops across the near/mid dunes (1 draw call)
  const outcropGeos = [];
  const rockBase = new THREE.DodecahedronGeometry(1, 0);
  const outcrops = [
    [18.5, -31, 1.15], [32, -22, 1.4], [39, -35, 1.6], [15, -54, 1.5],
    [-19, -33, 1.25], [-30, -28, 1.45], [-26, -48, 1.7], [-35, -8, 1.3],
    [28, -3, 1.2], [35, 8, 1.5], [-25, 18, 1.35], [14, 34, 1.4],
    [-16, 33, 1.3], [46, -16, 1.65]
  ];
  outcrops.forEach(([ox, oz, os], ci) => {
    const oy = Math.min(
      backdropHeightAt(ox, oz), backdropHeightAt(ox + 0.85 * os, oz + 0.42 * os),
      backdropHeightAt(ox - 0.8 * os, oz), backdropHeightAt(ox, oz - 0.8 * os)
    ) - 0.30 * os;
    outcropGeos.push(xformGeo(rockBase, ox, oy + 0.35 * os, oz,
      ci * 0.5, ci * 1.1, 0.15, 1.25 * os, 0.58 * os, 0.95 * os));
    outcropGeos.push(xformGeo(rockBase, ox + 0.85 * os, oy + 0.20 * os, oz + 0.42 * os,
      ci * 0.9, ci * 0.6, -0.2, 0.72 * os, 0.42 * os, 0.68 * os));
  });
  const outcropMesh = new THREE.Mesh(mergeGeometries(outcropGeos),
    std({ color: 0xb57c44, roughness: 0.96 }));
  outcropMesh.castShadow = true;
  outcropMesh.receiveShadow = true;
  scene.add(outcropMesh);

  const dark = std({ color: 0x374151, roughness: 0.6, metalness: 0.35 });
  const hoardMap = hoardingTexture();
  // Main billboard north-east, angled toward the yard
  const bb = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.6, 0.18),
    std({ color: 0x2a7d8c, roughness: 0.8 }));
  board.position.y = 4.4; board.castShadow = true; bb.add(board);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 2.35),
    new THREE.MeshBasicMaterial({ map: hoardMap }));
  face.position.set(0, 4.4, 0.11); bb.add(face);
  [-2.6, 2.6].forEach(px => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.4, 0.24), dark);
    post.position.set(px, 2.2, -0.1); post.castShadow = true; bb.add(post);
  });
  bb.position.set(26, backdropHeightAt(26, -40) - 0.4, -40);
  bb.rotation.y = -0.5;
  scene.add(bb);

  // Second half-buried distant sign higher up the NE dune ridge (depth scale cue)
  const farSign = new THREE.Group();
  const farBoard = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.65, 0.16),
    std({ color: 0x2a7d8c, roughness: 0.85 }));
  farBoard.position.y = 1.35; farSign.add(farBoard);
  const farFace = new THREE.Mesh(new THREE.PlaneGeometry(4.35, 1.45),
    new THREE.MeshBasicMaterial({ map: hoardMap }));
  farFace.position.set(0, 1.35, 0.10); farSign.add(farFace);
  farSign.position.set(34, backdropHeightAt(34, -68) - 0.35, -68);
  farSign.rotation.set(0.06, -0.46, -0.05);
  scene.add(farSign);

  // Red/white barriers under the billboard
  const stripe = stripeTexture('#f3f4f6', '#dc2626');
  [[24.5, -38.5, 0.4], [28.5, -37.5, 0.25]].forEach(([x, z, ry]) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 0.18),
      std({ map: stripe, roughness: 0.85 }));
    bar.position.set(x, backdropHeightAt(x, z) + 0.75, z);
    bar.rotation.y = ry;
    bar.castShadow = true;
    scene.add(bar);
    [-1.05, 1.05].forEach(off => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.8, 0.14), dark);
      leg.position.set(x + Math.cos(ry) * off,
        backdropHeightAt(x, z) + 0.4, z - Math.sin(ry) * off);
      scene.add(leg);
    });
  });
  // One streetlight north, clear of the gate corridor
  const lampG = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 6.2, 8), dark);
  pole.position.y = 3.1; pole.castShadow = true; lampG.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), dark);
  arm.position.set(-0.7, 6.05, 0); lampG.add(arm);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.32),
    std({ color: 0x1f2937, roughness: 0.5, emissive: 0xffe9a8, emissiveIntensity: 0.9 }));
  head.position.set(-1.35, 5.98, 0); lampG.add(head);
  lampG.position.set(19.5, backdropHeightAt(19.5, -37), -37);
  scene.add(lampG);

  makeDesertPebbles();
}
function makeDunes() {
  makeSkyDome();
  makeBackdropTerrain();
  makeBackdropDust();
  makeBackdropProps();
  applyBackdropPalette(currentStage);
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
  const initHaze = currentStage.palette.skyHaze || currentStage.palette.skyHorizon || currentStage.palette.sky;
  scene.background = new THREE.Color(initHaze);
  scene.fog = new THREE.Fog(initHaze, 70, 245); // horizon haze colour, synced with skyDome
  scene.environment = makeEnvironment();

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 450);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, 1.7, 14);
  scene.add(camera);

  // Clear desert daylight: soft sky-to-warm-sand hemisphere fill so shadows
  // stay warm and readable without washing out colours, plus one crisp warm
  // directional sun with a wide fitted PCFSoft shadow frustum covering the
  // whole fenced lot and nearby dunes/palms.
  scene.add(new THREE.HemisphereLight(0xdcebff, 0xd49456, 1.05));
  sun = new THREE.DirectionalLight(0xfff0d4, 2.75);
  sun.castShadow = true;
  const isMobile = (window.devicePixelRatio || 1) > 1.5 || (window.innerWidth < 820);
  sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  sun.shadow.camera.left = -36; sun.shadow.camera.right = 36;
  sun.shadow.camera.top = 36; sun.shadow.camera.bottom = -36;
  sun.shadow.camera.near = 1.0; sun.shadow.camera.far = 145;
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.5;
  scene.add(sun);
  scene.add(sun.target);

  // the sand terrain (heightfield) — the ground itself
  sandView = new SandView(field);
  sandView.uniforms.uTintA.value.set(currentStage.palette.tintA);
  sandView.uniforms.uTintB.value.set(currentStage.palette.tintB);
  if (sandView.setZones) sandView.setZones(currentStage);
  scene.add(sandView.mesh);

  // Flush concrete perimeter edge strip along the west, east and south walls
  // (no wooden plank barrier across the asphalt, so sand dunes roll naturally
  // onto the clean paved lot).
  const edgeMat = std({ color: 0xafa38f, roughness: 0.95 });
  const lotMidZ = (YARD_WALL.zNorth + YARD_WALL.zSouth) / 2;
  const lotLenZ = YARD_WALL.zSouth - YARD_WALL.zNorth;
  for (const sx of [-YARD_WALL.x + 0.14, YARD_WALL.x - 0.14]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.016, lotLenZ), edgeMat);
    strip.position.set(sx, 0.022, lotMidZ);
    strip.receiveShadow = true;
    scene.add(strip);
  }
  const southStrip = new THREE.Mesh(new THREE.BoxGeometry(YARD_WALL.x * 2 - 0.32, 0.016, 0.16), edgeMat);
  southStrip.position.set(0, 0.022, YARD_WALL.zSouth - 0.14);
  southStrip.receiveShadow = true;
  scene.add(southStrip);

  makeYardApron();
  makeHopper(); makeTerminal();
  makeHub();
  makeGate(); makeFences(); makeLotProps();
  makeDunes(); makeStormWall();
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
  if (handTool) { camera.remove(handTool); disposeObject(handTool); }
  handTool = new THREE.Group();
  const tool = (typeof TOOLS !== 'undefined' && TOOLS[state.tool]) || null;
  // B8: distinct model per tool id (buildToolModel above); the heap
  // sits in that tool's bowl/blade and grows with the load (driven
  // from animate() in core.js via baseScale).
  const built = buildToolModel(state.tool);
  // Held-tool pose: the head sits up-left near the crosshair, the grip
  // runs down-right and exits the bottom-right corner, nothing crossing
  // the centre crosshair, while the working face stays readable from
  // the gameplay angle. core.js owns handTool's own transform every
  // frame, so the pose lives on this inner wrapper (model + heap
  // together). Bowl tools keep their opening tipped toward the camera
  // so the hollow reads; blade tools roll their face up at the player.
  const pose = new THREE.Group();
  const bowlTool = state.tool === 'spoon' || built.kind === 'vacuum';
  // Desired orientation in CAMERA space, built as a basis: model +y
  // (grip->head) starts down-left-forward, model +z (working face /
  // bowl opening) turns up toward the camera, then the whole basis is
  // rolled clockwise about the view axis by 55 deg so the head points
  // up-left toward the crosshair and the grip exits bottom-right.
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
  desired.premultiply(new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1), -55 * Math.PI / 180));
  const nominal = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    0.40 - over0 * 0.10, 0, -0.28 + over0 * 0.18));
  const nominalInv = nominal.clone().invert();
  pose.quaternion.copy(nominalInv.clone().multiply(desired));
  // Shift so the head stays just right of / below the centre crosshair
  // while the grip exits the bottom-right corner; small tools get a
  // pose scale-up (effective length stays well under 0.9 m).
  const poseScale = state.tool === 'spoon' ? 1.32
    : state.tool === 'goldenSpoon' ? 1.1
    : state.tool === 'trowel' ? 1.2 : 1.0;
  pose.scale.setScalar(poseScale);
  // Camera-space framing nudge (converted through the nominal rig
  // transform, which core.js re-applies every frame): slightly right
  // and down from the original spot so the rotated tool reads like the
  // reference screenshots on every catalog scale.
  const framing = new THREE.Vector3(0.04, -0.20, 0)
    .applyQuaternion(nominalInv).multiplyScalar(1 / toolScale0);
  pose.position.set(-0.02 + framing.x, 0.18 + framing.y, 0.02 + framing.z);
  pose.add(built.group);
  if (built.kind === 'vacuum') {
    // vacuums show their load in the tank window, no sand heap
    sandMound = null;
    toolRig = { kind: 'vacuum', built, fillShown: 0, suctionVis: 0 };
    setToolFill(built, 0);
  } else {
    sandMound = makeSandMound();
    // heap sits IN the bowl/blade, never burying the working face
    sandMound.userData.baseScale = built.moundBase.map(v => v * 0.62);
    sandMound.position.set(built.moundPos[0], built.moundPos[1], built.moundPos[2]);
    sandMound.visible = false;
    pose.add(sandMound);
    /* The pour leaves from the blade's low rim, which is a different point
       on every tool: the bowl rim of the spoon, the lip of the trowel, the
       cutting edge of the shovel. Anchor it on each model's own geometry
       (built.group is still at identity here) so the stream never starts
       in mid-air beside the tool. */
    const bb = new THREE.Box3().setFromObject(built.group);
    const rim = new THREE.Vector3(
      built.moundPos[0],
      built.moundPos[1] - (bb.max.y - bb.min.y) * 0.04,
      built.moundPos[2] + (bb.max.z - built.moundPos[2]) * 0.82);
    toolRig = { kind: 'dig', built, pourEdge: rim };
  }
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
