/* Desert Spoon — sand: RNG/noise, SandField heightfield, terrain/stage field building, textures, SandView GPU sand + shaders, particles. Step zero split of js/game.js (no behavior change). */
'use strict';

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
/* B11 flat-bottom dig disc: full depth out to 0.75r, then a smoothstep
   shoulder falling to 0 at r — the whole ring digs, not just the centre.
   Volume is preserved by construction: kd = vol/(sumW*A) with the new
   (larger) sumW, so kg/s is unchanged, only the crater shape changes. */
function digProfile(t) {
  if (t <= 0.75) return 1;
  if (t >= 1) return 0;
  const u = (t - 0.75) / 0.50;
  return 1 - u * u * (3 - 2 * u);
}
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
  /* Cells the bowl may take from: the plot, plus any cell inside the yard
     bounds that the plot mask skipped. The plot is depth > 0.05 at build, so
     the thin apron at the lot edge (2-5 cm, plainly sand on screen) was left
     out and could not be dug. The wall-centre line itself is included: its
     0.5 m heightfield vertices are what draw the visible strip against the
     container wall, so excluding them left sand that could never be
     collected. Cells beyond that line stay off limits, so the decorative
     dunes outside the yard cannot be drained through the fence. */
  canDig(i, j) {
    const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
    const inYard = Math.abs(x) <= YARD_WALL.x &&
      z >= YARD_WALL.zNorth && z <= YARD_WALL.zSouth;
    return inYard;
  }
  canDigAt(x, z) {
    const i = Math.round((x - this.x0) / this.cell), j = Math.round((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return false;
    return this.canDig(i, j);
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
        if (plotOnly && !this.canDig(i, j)) continue;
        const dx = this.x0 + i * c - x, d2 = dx * dx + dz * dz;
        if (d2 >= r2) continue;
        if (blocked && blocked(this.x0 + i * c, this.z0 + j * c)) continue;
        if (this.top[k] - this.base[k] <= 1e-5) continue;
        const w = digProfile(Math.sqrt(d2) / r);
        sumW += w;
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
          if (plotOnly && !this.canDig(i, j)) continue;
          const dx = this.x0 + i * c - x, d2 = dx * dx + dz * dz;
          if (d2 >= r2) continue;
          if (blocked && blocked(this.x0 + i * c, this.z0 + j * c)) continue;
          const s = this.top[k] - this.base[k];
          if (s <= 1e-5) continue;
          const w = digProfile(Math.sqrt(d2) / r);
          const want = Math.min(kd * w, s, (vol - taken) / A);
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
/* FIELD and LOT are defined in js/core.js (it loads first and STAGES
   references FIELD at definition time). */


function lotMask(x, z) {
  // 1 inside the lot (with a soft ~2 m blend), 0 outside
  const dx = Math.max(LOT.x0 - x, 0, x - LOT.x1);
  const dz = Math.max(LOT.z0 - z, 0, z - LOT.z1);
  const d = Math.hypot(dx, dz);
  return 1 - Math.min(1, Math.max(0, (d - 0.5) / 2.5));
}
const YARD_X = 15, YARD_Z = 28; // the fenced play area (STAGES bounds)
function yardMask(x, z) {
  // B7a: 1 inside the fenced yard (|x| <= 17, |z| <= 28), 0 outside,
  // smoothstep over 1.5 m outside the fence line, so the base is flat
  // asphalt level everywhere inside and dunes only rise beyond it.
  const dx = Math.max(Math.abs(x) - YARD_X, 0);
  const dz = Math.max(Math.abs(z) - YARD_Z, 0);
  const d = Math.hypot(dx, dz);
  const t = Math.min(1, Math.max(0, d / 1.5));
  return 1 - t * t * (3 - 2 * t);
}
function buildField(stage) {
  const L = stage.layout, FD = stage.bounds.field;
  const f = new SandField(FD.nx, FD.nz, FD.cell, FD.x0, FD.z0, 34);
  const fbm = makeNoise2D(L.seed);
  const rand = mulberry32(L.moundSeed);
  const moundH = L.mounds.map(() => L.moundHMin + rand() * L.moundHRange);
  // B7a save migration: per-cell baseNew - baseOld, so restoreField can
  // shift a pre-B7a save's tops by exactly the base change and keep
  // every cell's sand depth (no refill, no lost sand).
  f.baseShift = new Float32Array(f.nx * f.nz);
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
      const baseOld = 0.02 + dune * (1 - m);
      /* Ground under the lot footprint is flat, like the yard: the lot is a
         paved pad laid just above this base, so a dune swell here would bury
         it. Both masks are 0 inside their area, so inside the yard this is
         the same 0.02 base as before, and beyond the fence only the lot
         footprint is levelled. The field ends at x 34.5 while the lot runs
         to x 63; sample() clamps past the edge, so levelling the cells under
         the lot is what the player's ground height sees on the whole pad. */
      f.base[k] = 0.02 + dune * (1 - yardMask(x, z)) * (1 - m);
      f.baseShift[k] = f.base[k] - baseOld;
      // sand depth: mound bumps + thin cover over the dunes, none on the lot
      let depth = 0;
      for (let s = 0; s < L.mounds.length; s++) {
        const dx = x - L.mounds[s][0], dz = z - L.mounds[s][1];
        const d2 = dx * dx + dz * dz;
        depth += moundH[s] * Math.exp(-d2 / (2 * L.sigma * L.sigma));
      }
      depth += L.cover * (1 - m) * (0.7 + 0.3 * fbm(x * 0.3, z * 0.3));
      f.top[k] = f.base[k] + depth;
      /* Only sand inside the container wall is playable. The field reaches
         past the wall so the ground beyond it still reads as desert, but
         counting that unreachable sand as plot would put 95% clear out of
         reach, so the wall line bounds the plot (YARD_WALL, js/core.js). */
      const inWall = Math.abs(x) <= YARD_WALL.x && z >= YARD_WALL.zNorth && z <= YARD_WALL.zSouth;
      f.plot[k] = (depth > 0.05 && inWall) ? 1 : 0;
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
/* Wind-ripple sand colour: warm base, wavy ripple bands, mottling, glints.
   Seamless tile: every frequency is a whole number of periods per tile
   and blobs/grains wrap-draw at all 9 offsets (like looseTexture). The
   old bands (0.55 rad/px = 22.41 periods per tile, wobble 4.48/1.26)
   flipped dark->light at every repeat edge: sampled at wuv * 0.22 that
   is a straight seam line every 4.55 m across the terrain, most visible
   where a tile boundary crosses a mound face (e.g. z ~ -13.6). */
function rippleTexture() {
  return canvasTexture(256, (g, s) => {
    const TAU = Math.PI * 2;
    g.fillStyle = '#e6c07e'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y++) {
      const wob = Math.sin(y * TAU * 4 / s) * 6 + Math.sin(y * TAU / s + 2) * 10;
      for (let x = 0; x < s; x += 2) {
        const v = Math.sin((x + wob) * TAU * 22 / s) * 0.5 + 0.5;
        const a = 0.10 + v * 0.14;
        g.fillStyle = v > 0.5 ? 'rgba(255,232,170,' + a + ')' : 'rgba(190,148,78,' + a + ')';
        g.fillRect(x, y, 2, 1);
      }
    }
    const wrapped = (draw) => {
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) draw(ox, oy);
    };
    for (let i = 0; i < 40; i++) {
      const r = 12 + Math.random() * 30, x = Math.random() * s, y = Math.random() * s;
      const col = Math.random() < .5 ? 'rgba(214,164,72,0.28)' : 'rgba(255,226,150,0.28)';
      wrapped((ox, oy) => {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(255,226,150,0)');
        g.fillStyle = grad;
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
      });
    }
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = Math.random() * 1.2 + 0.4;
      g.fillStyle = 'rgba(255,255,255,' + (0.5 + Math.random() * 0.5) + ')';
      wrapped((ox, oy) => {
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
      });
    }
  });
}
function rippleNormalTexture() {
  // Whole periods per tile in both axes (was 5.49 u-periods, 3.09
  // v-periods, wobble 1.10/0.30): the height function is now periodic
  // with period 1, so the normal map repeats with no edge jump on the
  // same 4.55 m tile boundary as the colour map.
  return normalTextureFromHeight(256, (u, v) => {
    const TAU = Math.PI * 2;
    const wob = Math.sin(v * TAU) * 0.12 + Math.sin(v * TAU + 2) * 0.2;
    return Math.sin((u + wob) * TAU * 5) * 0.5 + Math.sin(v * TAU * 3) * 0.22;
  }, 2.2);
}
/* Loose dug sand: lumpier, damper, darker. */
function looseTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#c99a5e'; g.fillRect(0, 0, s, s);
    // Every blob/grain is drawn at all 9 wrap offsets, so the tile
    // repeats with no seams (the old single-draw version read as a
    // dark dot grid every 2.2 m where tile edges cut grains in half).
    const wrapped = (draw) => {
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) draw(ox, oy);
    };
    for (let i = 0; i < 180; i++) {
      const r = 3 + Math.random() * 10, x = Math.random() * s, y = Math.random() * s;
      const col = Math.random() < .5 ? 'rgba(160,118,58,0.5)' : 'rgba(232,190,120,0.5)';
      const fade = col.replace('0.5)', '0)');
      wrapped((ox, oy) => {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, col); grad.addColorStop(1, fade);
        g.fillStyle = grad;
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
      });
    }
    // Fewer, smaller, soft round grains (was 3000 hard 1-3 px rects).
    for (let i = 0; i < 1400; i++) {
      const r = 0.6 + Math.random() * 0.9, x = Math.random() * s, y = Math.random() * s;
      const dark = Math.random() < .5;
      const col = dark ? 'rgba(120,88,40,0.45)' : 'rgba(240,205,140,0.45)';
      const fade = dark ? 'rgba(120,88,40,0)' : 'rgba(240,205,140,0)';
      wrapped((ox, oy) => {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, col); grad.addColorStop(1, fade);
        g.fillStyle = grad;
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
      });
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
      // Periodic distance: blobs near an edge wrap to the opposite
      // edge, so the dug-sand normal map tiles with no seam either.
      let dx = Math.abs(u - b[0]); dx = Math.min(dx, 1 - dx);
      let dy = Math.abs(v - b[1]); dy = Math.min(dy, 1 - dy);
      const d2 = dx * dx + dy * dy;
      h += b[3] * Math.exp(-d2 / (b[2] * b[2]));
    }
    return h;
  }, 3.0);
}
function asphaltTexture() {
  // ART-DIRECTION 4.1: warm grey-brown slab, worn off-white bay lines.
  // B7a: repeat 9 x 8 over the 66 x 60 yard apron, so one tile covers
  // 7.33 x 7.5 m (same line density as the old lot). Bay rows sit in
  // the middle band of each tile (canvas y 22%..78%); the same asphalt
  // now runs under the whole yard, so digging anywhere inside the
  // fence reaches it.
  const tex = canvasTexture(512, (g, s) => {
    g.fillStyle = '#7a6f64'; g.fillRect(0, 0, s, s);
    // soft foreground variation toward the darker asphalt tone
    for (let i = 0; i < 10; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 60 + Math.random() * 110;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(102,90,78,0.38)'); grad.addColorStop(1, 'rgba(102,90,78,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 3200; i++) {
      g.fillStyle = Math.random() < .5 ? 'rgba(0,0,0,.25)' : 'rgba(255,240,214,.08)';
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    for (let i = 0; i < 8; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 14 + Math.random() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(32,26,20,0.32)'); grad.addColorStop(1, 'rgba(32,26,20,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // bay lines: three bays per tile (7.33 / 3 = 2.44 m bays), worn
    // off-white, 0.12 m wide (0.12 / 7.33 * 512 = 8 px), butt caps.
    // The bay dividers are dashed: 1.8 m dash + 1.2 m gap along z is
    // 1.8 / 7.5 * 512 = 123 px on, 1.2 / 7.5 * 512 = 82 px off. The
    // back-of-bay and aisle-edge lines closing each row stay solid.
    const bayTop = s * 0.22, bayBot = s * 0.78;
    g.strokeStyle = '#f2ecdc'; g.lineWidth = 8; g.lineCap = 'butt';
    g.setLineDash([123, 82]);
    for (const x of [0, s / 3, 2 * s / 3, s]) {
      g.beginPath(); g.moveTo(x, bayTop); g.lineTo(x, bayBot); g.stroke();
    }
    g.setLineDash([]);
    for (const y of [bayTop, bayBot]) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
    }
    // hairline cracks: five seeded jagged walks, 1-2 px, dark and faint
    const crackRand = mulberry32(7117);
    g.strokeStyle = 'rgba(28,22,16,0.45)';
    for (let c = 0; c < 5; c++) {
      let cx = crackRand() * s, cy = crackRand() * s;
      let ang = crackRand() * Math.PI * 2;
      g.lineWidth = 1 + crackRand();
      g.beginPath(); g.moveTo(cx, cy);
      const segs = 6 + Math.floor(crackRand() * 6);
      for (let i = 0; i < segs; i++) {
        ang += (crackRand() - 0.5) * 1.1;
        const len = 14 + crackRand() * 30;
        cx += Math.cos(ang) * len; cy += Math.sin(ang) * len;
        g.lineTo(cx, cy);
      }
      g.stroke();
    }
    // wear: knock the paint back and scuff it with asphalt-coloured flecks
    g.fillStyle = 'rgba(38,32,26,0.12)'; g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(122,111,100,0.55)';
    for (let i = 0; i < 260; i++) {
      g.fillRect(Math.random() * s, bayTop + Math.random() * (bayBot - bayTop),
        2 + Math.random() * 5, 2);
    }
  });
  tex.repeat.set(9, 8);
  tex.anisotropy = 8; // bay lines converge without shimmer at a distance
  return tex;
}
function fenceTexture(colorA, colorB) {
  // ART-DIRECTION 4.2: vertical corrugation ribs, 16 px period
  // (8 px lit face, 8 px shaded face), a highlight on the left edge
  // of each rib and a 2 px shadow line on its right. Repeat 3 over a
  // 3 m panel gives eight ribs to the metre.
  return canvasTexture(128, (g, s) => {
    g.fillStyle = colorA; g.fillRect(0, 0, s, s);
    g.fillStyle = colorB;
    for (let x = 0; x < s; x += 16) g.fillRect(x + 8, 0, 8, s);
    g.fillStyle = 'rgba(255,255,255,.16)';
    for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 2, s);
    g.fillStyle = 'rgba(0,0,0,.20)';
    for (let x = 0; x < s; x += 16) g.fillRect(x + 14, 0, 2, s);
  }, 3);
}
function hoardingTexture() {
  // The one flat advertising board on the lot fence (coordinator's
  // decision on the ART-DIRECTION open question). Our own words only.
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ecdc'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#c0561f'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 118);
  g.fillStyle = '#2a7d8c'; g.fillRect(10, 96, 492, 22);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#374151'; g.font = '900 52px Trebuchet MS, sans-serif';
  g.fillText('DESERT SPOON', 256, 42);
  g.fillStyle = '#f2ecdc'; g.font = '700 19px Trebuchet MS, sans-serif';
  g.fillText('SAND - TOOLS - UPGRADES', 256, 108);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 8;
  return t;
}
function stripeTexture(colorA, colorB) {
  return canvasTexture(128, (g, s) => {
    for (let x = 0; x < s; x += 32) {
      g.fillStyle = (x / 32) % 2 === 0 ? colorA : colorB;
      g.fillRect(x, 0, 32, s);
    }
  });
}
/* Stages 3-4 ground overlays (docs/STAGES-3-4.md s.1.3): two 512px
   canvas textures, drawn once and cached for the session (SandView is
   rebuilt on every loadStage, so the cache is what makes them boot-only
   instead of per-stage). Both are opaque and repeat; every mark is
   drawn at all 9 wrap offsets, like ripple/loose, so the tile repeats
   with no seam. Seeded, so every boot draws the same crust/glass. */
let _white1x1 = null, _crustTex = null, _glassTex = null;
function white1x1() {
  if (!_white1x1) _white1x1 = canvasTexture(1, (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1, 1); });
  return _white1x1;
}
function crustTexture() {
  if (_crustTex) return _crustTex;
  _crustTex = canvasTexture(512, (g, s) => {
    const rand = mulberry32(24601);
    const wrapped = (draw) => {
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) draw(ox, oy);
    };
    g.fillStyle = '#f2ece0'; g.fillRect(0, 0, s, s);
    // ~90 jittered 5-7 sided crust plates, 2px shade cracks between them
    const fills = ['#f7f3ea', '#f2ece0', '#ece3d0', '#f4efe2'];
    for (let i = 0; i < 90; i++) {
      const cx = rand() * s, cy = rand() * s, r = 26 + rand() * 26;
      const sides = 5 + ((rand() * 3) | 0), rot = rand() * Math.PI * 2;
      const pts = [];
      for (let v = 0; v < sides; v++) {
        const a = rot + v / sides * Math.PI * 2 + (rand() - 0.5) * 0.45;
        const rr = r * (0.72 + rand() * 0.45);
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      g.fillStyle = fills[(rand() * fills.length) | 0];
      g.strokeStyle = '#d9d0bd'; g.lineWidth = 2;
      wrapped((ox, oy) => {
        g.beginPath();
        pts.forEach((p, v) => v ? g.lineTo(p[0] + ox, p[1] + oy) : g.moveTo(p[0] + ox, p[1] + oy));
        g.closePath(); g.fill(); g.stroke();
      });
    }
    // 3 wide straight bund ridges, drawn into the texture (s.1.1: bunds
    // are ground, not geometry, so they get no collider). Horizontal
    // full-width bands tile seamlessly in x and never cross the y edge.
    for (const fy of [0.2, 0.53, 0.86]) {
      const y = s * fy, h = 11 + rand() * 4;
      g.fillStyle = '#d9d0bd'; g.fillRect(0, y - h / 2, s, h);
      g.fillStyle = '#f7f3ea'; g.fillRect(0, y - 1.5, s, 3);
      g.fillStyle = 'rgba(138,115,85,0.35)'; g.fillRect(0, y + h / 2 - 2, s, 2);
    }
    for (let i = 0; i < 300; i++) {
      const x = rand() * s, y = rand() * s, r = 0.6 + rand() * 1.6;
      g.fillStyle = rand() < 0.5 ? 'rgba(217,208,189,0.8)' : 'rgba(255,255,255,0.85)';
      wrapped((ox, oy) => { g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill(); });
    }
  });
  return _crustTex;
}
function glassTexture() {
  if (_glassTex) return _glassTex;
  _glassTex = canvasTexture(512, (g, s) => {
    const rand = mulberry32(31415);
    const wrapped = (draw) => {
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) draw(ox, oy);
    };
    g.fillStyle = '#3a2a1e'; g.fillRect(0, 0, s, s);
    // one soft amber gradient per tile
    const grad = g.createRadialGradient(s * 0.38, s * 0.42, 0, s * 0.38, s * 0.42, s * 0.62);
    grad.addColorStop(0, 'rgba(184,121,42,0.34)');
    grad.addColorStop(0.55, 'rgba(122,90,66,0.16)');
    grad.addColorStop(1, 'rgba(58,42,30,0)');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
    // ~40 long straight fracture lines, 1-2px
    g.strokeStyle = '#8a6a3a'; g.lineCap = 'butt';
    for (let i = 0; i < 40; i++) {
      const x = rand() * s, y = rand() * s, a = rand() * Math.PI * 2;
      const len = 120 + rand() * 260, dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
      g.lineWidth = 1 + rand();
      wrapped((ox, oy) => {
        g.beginPath(); g.moveTo(x - dx + ox, y - dy + oy); g.lineTo(x + dx + ox, y + dy + oy); g.stroke();
      });
    }
    // 8 bright chips
    for (let i = 0; i < 8; i++) {
      const cx = rand() * s, cy = rand() * s, r = 5 + rand() * 9, rot = rand() * Math.PI * 2;
      g.fillStyle = '#c98a2e';
      wrapped((ox, oy) => {
        g.beginPath();
        for (let v = 0; v < 5; v++) {
          const a = rot + v / 5 * Math.PI * 2, rr = r * (0.6 + ((v * 37) % 10) / 16);
          const px = cx + Math.cos(a) * rr + ox, py = cy + Math.sin(a) * rr + oy;
          v ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.closePath(); g.fill();
      });
    }
  });
  return _glassTex;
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
uniform vec3 uSunDir;
uniform float uTime;
uniform float uSparkle;
uniform vec2 uWindOffset;
uniform sampler2D uCrust;
uniform float uCrustK;
uniform vec2 uYardHalf;
varying float vDepth;
varying float vDug;
varying float vPlot;
varying vec3 vW;
varying vec3 vNW;
varying float vCliff;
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
// Organic edge feather (#17, retuned B7a): thin sand does not end on
// the rectangular plot contour or on a fixed depth line where it meets
// the asphalt. The effective depth is perturbed by two scales of
// world-space noise, so spilled sand thins out in irregular tongues,
// and the yard boundary itself is noise-warped by about +-1.3 m.
// Inside the yard the sand ends on a solid noise contour (below);
// outside the yard nothing is discarded (the mesh is the
// ground there), thin/scraped areas shade as packed earth instead of
// see-through holes. B7a scale: the static cover is 8-12 cm, so the
// old 0.09 feather would sieve the whole yard over the asphalt; the
// 0.025 feather with gentler noise keeps level sand solid and the
// sand/asphalt edge a soft irregular lip, not a cut line.
float nBig = sandNoise(vW.xz * 0.42 + 1.3);
float nMid = sandNoise(vW.xz * 1.9 + 7.1);
float nGx = sandNoise(vW.xz * 1.9 + vec2(0.45, 0.0) + 7.1) - nMid;
float nGz = sandNoise(vW.xz * 1.9 + vec2(0.0, 0.45) + 7.1) - nMid;
float featherDepth = vDepth + (nBig - 0.5) * 0.03 + (nMid - 0.5) * 0.012;
float thinK = smoothstep(0.0, 0.025, featherDepth);
vec2 yardQ = abs(vW.xz) - uYardHalf;
float yardD = length(max(yardQ, vec2(0.0))) + min(max(yardQ.x, yardQ.y), 0.0)
           + (nBig - 0.5) * 2.6;
// Name kept as inLotK for SAND_FRAG_ALBEDO's groundK (untouched, B7a);
// it now means "inside the yard", where the asphalt apron is below.
float inLotK = 1.0 - smoothstep(-0.5, 1.8, yardD);
// Solid edge, no screen-door: the old per-pixel IGN discard left a
// dotted strip on the asphalt wherever thinK was between 0 and 1
// (a wide band at B7a depths), readable as a dot pattern from 3-4 m.
// Instead the sand ends where a noise-perturbed depth crosses a
// threshold: three world-space scales (nBig ~2.4 m tongues, nMid
// ~0.5 m, nFine ~0.15 m nibbles) make the lip irregular at every
// distance, with no per-pixel pattern. The -0.009 bias puts the
// median contour at ~1.7 cm of depth, so dug-to-zero asphalt stays
// clean (no leftover sand islands) while 3 cm and up is solid sand;
// level cover (8-12 cm) is far above the threshold everywhere.
float nFine = sandNoise(vW.xz * 6.5 + 11.3);
float edgeDepth = vDepth - 0.009 + (nBig - 0.5) * 0.018
                + (nMid - 0.5) * 0.008 + (nFine - 0.5) * 0.014;
float edgeK = smoothstep(0.0, 0.016, edgeDepth);
if (mix(1.0, edgeK, inLotK) < 0.5) discard;
`;
const SAND_FRAG_ALBEDO = `
vec2 suv = vec2(vW.x, -vW.z) + (vec2(nBig, nMid) - 0.5) * 0.55;
// Phase 4 swept ground (PHASE4-STORMS s.3.4): uWindOffset shifts ONLY the
// ripple/loose texture coordinates (max 0.7 m, set from stormState in
// updateStormSand). Heightfield, dig state and save are untouched.
vec2 wuv = suv + uWindOffset;
vec3 rip = texture2D(uRipple, wuv * 0.22).rgb;
vec3 rip2 = texture2D(uRipple, wuv * 0.053 + 0.37).rgb;
vec3 loo = texture2D(uLoose, wuv * 0.45).rgb;
float lum = dot(rip, vec3(0.333));
vec3 dune = uTintA * (0.42 + 0.42 * lum) * (0.88 + 0.24 * dot(rip2, vec3(0.333)));
vec3 dug = uTintB * (0.5 + 0.7 * dot(loo, vec3(0.333))) * 0.85;
float dugK = smoothstep(0.0, 1.0, vDug);
vec3 sandCol = mix(dune, dug, dugK);
sandCol *= 1.0 - 0.12 * dugK * smoothstep(0.1, 1.2, vDepth);
sandCol *= (0.93 + 0.14 * nBig) * (0.96 + 0.08 * nMid);
vec3 earth = uTintB * 0.52 * (0.75 + 0.5 * nMid);
float groundK = mix(thinK, mix(0.6, 1.0, smoothstep(0.5, 1.0, edgeK)), inLotK);
sandCol = mix(earth, sandCol, groundK);
// B2 wind-ripple lines: warped crest/trough bands across the surface
// (~0.45 m wavelength), strongest on untouched sand, fading with
// distance so they never shimmer or cost anything far away. Reuses
// nBig/nMid, so this is a handful of ALU ops, no extra texture fetch.
float rippleFade = (1.0 - smoothstep(14.0, 34.0, length(cameraPosition - vW)))
                 * groundK * (1.0 - dugK * 0.55);
float ripplePhase = (wuv.x * 0.82 + wuv.y * 0.57) * 14.0
                  + (nBig - 0.5) * 6.0 + (nMid - 0.5) * 1.8;
float rippleSin = sin(ripplePhase);
float rippleCos = cos(ripplePhase);
float crest = smoothstep(0.45, 0.95, rippleSin);
float trough = 1.0 - smoothstep(-0.95, -0.45, rippleSin);
sandCol *= 1.0 + (crest * 0.11 - trough * 0.09) * rippleFade;
// Stages 3-4 ground overlay (STAGES-3-4 s.1.3): at uCrustK = 0 (yard,
// wadi, and every stage until loadStage opts in) this mix is a no-op,
// so those grounds stay pixel-identical. Salt pan sets 0.85, glass 0.75.
vec3 crust = texture2D(uCrust, suv * 0.30).rgb;
sandCol = mix(sandCol, sandCol * crust * 1.25, uCrustK * groundK);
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
  // B2: ripple crests catch the light, troughs shade (same phase as
  // the albedo bands; B points along -Z, hence the +0.57 component).
  Nw = normalize(Nw + (T * 0.82 + B * 0.57) * rippleCos * 0.16 * rippleFade);
  vec3 nR = texture2D(uRippleN, wuv * 0.22).xyz * 2.0 - 1.0;
  vec3 nL = texture2D(uLooseN, wuv * 0.45).xyz * 2.0 - 1.0;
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
  // Soft round glint: mask by distance from the cell centre so the
  // sparkle is a small point inside the 1.43 cm cell, not the whole
  // cell lighting up as a hard white square.
  float gMask = 1.0 - smoothstep(0.08, 0.34, length(fract(vW.xz * 70.0) - 0.5));
  if (g > 0.982 && gMask > 0.001) {
    vec3 gn = normalize(vec3(h21(gp + 1.7) - 0.5, 0.6, h21(gp + 3.1) - 0.5));
    vec3 V = normalize(cameraPosition - vW);
    vec3 Hh = normalize(V + uSunDir);
    float sp = pow(max(dot(gn, Hh), 0.0), 60.0);
    float dist = length(cameraPosition - vW);
    totalEmissiveRadiance += vec3(1.0, 0.93, 0.75) * sp * gMask * 2.0 * uSparkle * (1.0 - smoothstep(5.0, 20.0, dist)) * (1.0 - dugK * 0.6);
  }
  // B2 broad sheen: a soft sun glint at grazing angles over the ripple
  // field, so the surface shines as you move, not only in single grains.
  {
    vec3 Vv = normalize(cameraPosition - vW);
    vec3 Nv = normalize(vNW);
    float sheen = pow(1.0 - max(dot(Nv, Vv), 0.0), 3.0)
                * pow(max(dot(Nv, normalize(Vv + uSunDir)), 0.0), 20.0);
    totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * sheen * 0.30 * uSparkle * rippleFade;
  }
}
`;

class SandView {
  constructor(field) {
    this.field = field;
    // STAGES-3-4 s.1.3: both overlay textures are drawn once at boot.
    // Warm the cache on the first SandView so the first setCrust on a
    // stage 3/4 load never pays the draw; later rebuilds hit the cache.
    crustTexture();
    glassTexture();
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
      uSunDir: { value: new THREE.Vector3(34, 22, 12).normalize() }, // B6 sun direction
      uTime: { value: 0 },
      uSparkle: { value: 1 },
      uWindOffset: { value: new THREE.Vector2(0, 0) },
      uCrust: { value: white1x1() },
      uCrustK: { value: 0 },
      uYardHalf: { value: new THREE.Vector2(WORLD_BOUND_X, WORLD_BOUND_Z) }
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
    this.material.customProgramCacheKey = () => 'sand-v10'; // B7a edge: solid noise contour, no screen-door (was sand-v9)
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
    /* B5 aiming ring: ONE ring in every case, and it is built from
       the terrain itself (see setRing) — 64 points around the
       circumference, each lifted 0.06 m over the ground height at
       that point, drawn as one connected thin ribbon. The old flat
       ring was a single horizontal plane at the centre height: in a
       pit the whole ring sank under the sand, on a pile it floated
       in the air. The shader ring that used to tint the sand inside
       it is gone too, so there are never two rings. depthTest stays
       ON and renderOrder stays normal: the ring is a mark on the
       ground, so the shop counter, the fence, the tool in hand and
       the near lip of a pile all cover it exactly like anything
       else lying on the ground. It must hug the ground, not draw
       over everything. */
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xf97316, transparent: true, opacity: 0.55,
      depthWrite: false, depthTest: true, side: THREE.DoubleSide
    });
    this.ringSegs = 64;
    const ringPos = new Float32Array((this.ringSegs + 1) * 2 * 3);
    const ringIdx = [];
    for (let i = 0; i < this.ringSegs; i++) {
      const a = i * 2;
      ringIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
    ringGeo.setIndex(ringIdx);
    this.ringBand = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringBand.frustumCulled = false; // vertices move every frame
    const ringDot = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20), this.ringMat);
    ringDot.rotation.x = -Math.PI / 2;
    ringDot.frustumCulled = false;
    this.ringDot = ringDot;
    this.ringMesh = new THREE.Group();
    this.ringMesh.add(this.ringBand);
    this.ringMesh.add(ringDot);
    this.ringMesh.visible = false;
    this.mesh.add(this.ringMesh);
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
    if (this.ringMesh) {
      for (const part of this.ringMesh.children) part.geometry.dispose();
      this.ringMat.dispose();
    }
    this.tex.dispose();
  }
  /* Stages 3-4 overlay switch (STAGES-3-4 s.1.3): loadStage calls this
     from the stage palette. tex is a texture, 'salt'/'glass', or
     null/'none' for the white no-op; k is clamped to 0..1. The two
     overlay textures are drawn once at boot (warmed in the constructor
     above) and cached, so this only swaps the uniform. */
  setCrust(tex, k) {
    if (tex === 'salt' || tex === 'crust') tex = crustTexture();
    else if (tex === 'glass') tex = glassTexture();
    else if (!tex || tex === 'none') tex = white1x1();
    this.uniforms.uCrust.value = tex;
    this.uniforms.uCrustK.value = Math.max(0, Math.min(1, k || 0));
  }
  /* mode 'dig': thin orange line at the dig point. mode 'ground':
     dimmer line on non-diggable ground (asphalt, feather edge,
     clamped horizon point), exactly under the crosshair, so the
     aiming ring never disappears. Either way it is the same single
     terrain ring: 64 points on the circumference, each point's
     height asked from the ground at that point and lifted 0.06 m,
     joined as
     one connected ribbon — so it hugs the surface in a pit, on a
     pile and on the flat, and depthTest occludes it naturally.
     Strength 0 hides it. */
  setRing(x, z, y, radius, strength, mode) {
    if (!(strength > 0 && radius > 0)) {
      this.ringMesh.visible = false;
      return;
    }
    const f = this.field;
    // B7a: no lot clamp. The old asphalt plane sat at 0.05 over the
    // base, so the ring was clamped up to it inside the lot; the yard
    // apron is at 0.005, under the 0.02 base, so the natural terrain
    // height is already the ground everywhere.
    const groundAt = (px, pz) => f.height(px, pz) + 0.06;
    // inner 0.97: a truly thin line (~2 cm at spoon radius), not a band
    const rIn = radius * 0.97;
    const pos = this.ringBand.geometry.attributes.position;
    const arr = pos.array;
    for (let i = 0; i <= this.ringSegs; i++) {
      const a = (i / this.ringSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ix = x + ca * rIn, iz = z + sa * rIn;
      const ox = x + ca * radius, oz = z + sa * radius;
      const k = i * 6;
      arr[k] = ix; arr[k + 1] = groundAt(ix, iz); arr[k + 2] = iz;
      arr[k + 3] = ox; arr[k + 4] = groundAt(ox, oz); arr[k + 5] = oz;
    }
    pos.needsUpdate = true;
    this.ringDot.position.set(x, groundAt(x, z), z);
    this.ringMat.opacity = mode === 'dig' ? 0.95
      : Math.max(0.3, Math.min(0.75, strength));
    this.ringMesh.visible = true;
  }
}


/* ---- sand + gold particles (pooled, zero per-frame allocation) ----
   B2: per-particle size/alpha/rotation in one small shader per system,
   so grains, dust puffs and tumbling clumps can mix sizes in a single
   draw call each. Pools are fixed (360/160/192) and spawn reuses dead
   slots round-robin: worst case the pool saturates, the frame rate
   never does. Kinds: 0 grain, 1 dust (slow, grows, fades),
   2 clump in flight, 3 clump rolling into the funnel. */
let _grainTex = null, _clumpTex = null;
function grainSpriteTexture() {
  if (_grainTex) return _grainTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,250,235,1)');
  rg.addColorStop(0.72, 'rgba(245,220,175,1)');
  rg.addColorStop(0.92, 'rgba(196,150,88,1)');
  rg.addColorStop(1, 'rgba(176,132,74,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 26; i++) { // speckle so big grains are not plain discs
    g.fillStyle = Math.random() < 0.5 ? 'rgba(160,115,55,0.35)' : 'rgba(255,255,255,0.4)';
    g.beginPath();
    g.arc(14 + Math.random() * 36, 14 + Math.random() * 36, 1 + Math.random() * 2.4, 0, Math.PI * 2);
    g.fill();
  }
  _grainTex = new THREE.CanvasTexture(c);
  return _grainTex;
}
function clumpSpriteTexture() {
  if (_clumpTex) return _clumpTex;
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  // Irregular multi-lobe lump, lit from the top-left, darker underside:
  // rotating this sprite (aRot) reads as a clump tumbling/rolling.
  const lobes = [[48, 44, 30], [30, 56, 20], [66, 58, 21], [42, 30, 18], [62, 34, 16]];
  for (const [x, y, r] of lobes) {
    const rg = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    rg.addColorStop(0, 'rgba(255,240,205,1)');
    rg.addColorStop(0.68, 'rgba(232,196,135,1)');
    rg.addColorStop(0.9, 'rgba(168,122,64,1)');
    rg.addColorStop(1, 'rgba(150,108,54,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2, rr = Math.random() * 30;
    g.fillStyle = Math.random() < 0.5 ? 'rgba(140,100,48,0.4)' : 'rgba(255,252,240,0.45)';
    g.beginPath();
    g.arc(48 + Math.cos(a) * rr, 48 + Math.sin(a) * rr * 0.85, 0.8 + Math.random() * 2, 0, Math.PI * 2);
    g.fill();
  }
  _clumpTex = new THREE.CanvasTexture(c);
  return _clumpTex;
}
function makeParticleSystem(color, size, count, tex) {
  const N = count || 240;
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(N * 3);
  const sizes = new Float32Array(N), alphas = new Float32Array(N), rots = new Float32Array(N);
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aRot', new THREE.BufferAttribute(rots, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uMap: { value: tex || grainSpriteTexture() },
      uScale: { value: 450 }
    },
    vertexShader:
      'attribute float aSize; attribute float aAlpha; attribute float aRot;\n' +
      'uniform float uScale; varying float vAlpha; varying float vRot;\n' +
      'void main() { vAlpha = aAlpha; vRot = aRot;\n' +
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);\n' +
      '  gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 1.0, 180.0);\n' +
      '  gl_Position = projectionMatrix * mv; }',
    fragmentShader:
      'uniform vec3 uColor; uniform sampler2D uMap;\n' +
      'varying float vAlpha; varying float vRot;\n' +
      'void main() { vec2 uv = gl_PointCoord - 0.5;\n' +
      '  float c = cos(vRot), s = sin(vRot);\n' +
      '  uv = mat2(c, -s, s, c) * uv + 0.5;\n' +
      '  vec4 tex = texture2D(uMap, uv);\n' +
      '  float a = tex.a * vAlpha; if (a < 0.01) discard;\n' +
      '  gl_FragColor = vec4(uColor * tex.rgb, a); }',
    transparent: true, depthWrite: false
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  const data = Array.from({ length: N }, () => ({
    life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, size: size, alpha: 0.95,
    grow: 0, kind: 0, floorY: 0.03, rot: 0, spin: 0,
    rollT: 0, rollDur: 0.5, rollSpin: 0, ang: 0, rad: 0, cx: 0, cy: 0, cz: 0,
    sx: 0, sy: 0, sz: 0, bx: 0, by: 0, bz: 0, nx: 0, ny: 0, nz: 0,
    tx: 0, ty: 0, tz: 0, t: 0, dur: 1, arc: 0
  }));
  for (let i = 0; i < N; i++) arr[i * 3 + 1] = -10;
  return { points, data, baseSize: size, cursor: 0 };
}
let sandParticles = null, goldParticles = null, clumpParticles = null;
function initParticles() {
  sandParticles = makeParticleSystem(0xecac4c, 0.14, 360);
  goldParticles = makeParticleSystem(0xffd94d, 0.2, 160);
  clumpParticles = makeParticleSystem(0xe8bc7c, 0.3, 192, clumpSpriteTexture());
  initSellFx(); // B2 numbers + SELLING above the funnel, hidden at rest
  initStormDust(); // built at load, hidden at rest (PHASE4-STORMS s.5)
}
/* Next dead slot, round-robin so a busy pool spreads evenly. -1 = full. */
function allocParticle(sys) {
  const n = sys.data.length;
  for (let k = 0; k < n; k++) {
    const i = (sys.cursor + k) % n;
    if (sys.data[i].life <= 0) { sys.cursor = i + 1; return i; }
  }
  return -1;
}
function setParticle(sys, i, x, y, z, vx, vy, vz, life, size, alpha, kind, floorY) {
  const d = sys.data[i], arr = sys.points.geometry.attributes.position.array;
  d.life = life; d.maxLife = life;
  d.vx = vx; d.vy = vy; d.vz = vz;
  d.size = size; d.alpha = alpha; d.grow = 0; d.kind = kind; d.floorY = floorY;
  d.rot = Math.random() * Math.PI * 2; d.spin = 0; d.rollT = 0;
  arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
  sys.points.geometry.attributes.aSize.array[i] = size;
  sys.points.geometry.attributes.aAlpha.array[i] = 0;
  sys.points.geometry.attributes.aRot.array[i] = d.rot;
}

/* ---- Phase 4 airborne dust + swept ground (Hero, PHASE4-STORMS
   s.3.3 + s.3.4 + s.8). One Points object, 160 points, one draw call,
   visible only in wall/pass. Positions and uWindOffset are absolute
   functions of Dave's stormState (phase/phaseT/clock): this owns no
   timing, touches no heightfield/dig/settle/plot-mask state. ---- */
let stormDust = null;
function initStormDust() {
  if (!stormState.enabled) return; // ?storm=off rollback: no geometry
  const N = 160;
  let seed = 555777999;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let z = seed;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const base = [];
  for (let i = 0; i < N; i++) {
    base.push({
      x: (rand() - 0.5) * 44, y: 0.2 + rand() * 6.8,
      z: (rand() - 0.5) * 44, phase: rand() * Math.PI * 2
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',
    new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  // Soft round grain sprite: radial alpha, opaque centre fading to
  // nothing at the rim, so points read as dust motes, not squares
  // with hard edges (coordinator pass-screenshot review).
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const dustTex = new THREE.CanvasTexture(c);
  // Upload at load, not inside the first storm (zero texture uploads
  // during a storm). initScene builds the renderer before this runs.
  if (renderer && renderer.initTexture) renderer.initTexture(dustTex);
  const dustMat = new THREE.PointsMaterial({
    color: 0xd9b184, size: 0.35, sizeAttenuation: true,
    map: dustTex,
    transparent: true, opacity: 0, depthWrite: false
  });
  // Near-camera taper: plain size attenuation makes the closest
  // grains balloon into big blobs in pass. Peak size at 7 m, then
  // shrink as a grain gets closer than that (denominator rises
  // again below 7 m), so nothing crossing the camera looms large.
  dustMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      'gl_PointSize *= ( scale / - mvPosition.z );',
      'gl_PointSize *= ( scale / max( - mvPosition.z, ' +
      '14.0 + mvPosition.z ) );');
  };
  dustMat.customProgramCacheKey = () => 'storm-dust-soft-v1';
  const points = new THREE.Points(geo, dustMat);
  points.frustumCulled = false;
  points.visible = false; // hidden at rest, costs nothing (s.3.3)
  scene.add(points);
  stormDust = { points, base };
}
function updateStormSand(dt) {
  const st = stormState;
  // Swept ground: ripple/loose sample shifts up to 0.7 m over clear,
  // then eases back to zero over the following minute (s.3.4). The
  // clear-end moment is derived from Dave's own clock/durations.
  let swept = 0;
  if (st.enabled && st.phase === 'clear') {
    swept = 0.7 * stormEase(Math.max(0, Math.min(1, st.phaseT)));
  } else if (st.enabled && st.phase === 'calm' &&
             st.storms > 0 && st.lastStartAt !== null) {
    const d = st.durations;
    const elapsed = st.clock -
      (st.lastStartAt + d.watch + d.wall + d.pass + d.clear);
    if (elapsed >= 0) {
      swept = 0.7 * (1 - stormSmooth(0, 1, elapsed / stormDur(60)));
    }
  }
  // suv is (x, -z), so +y here moves the pattern south, with the wind.
  if (sandView) sandView.uniforms.uWindOffset.value.set(0, swept);
  if (!stormDust) return;
  const active = st.enabled && (st.phase === 'wall' || st.phase === 'pass');
  stormDust.points.visible = active;
  if (!active) return;
  const p = Math.max(0, Math.min(1, st.phaseT));
  stormDust.points.material.opacity = st.phase === 'wall'
    ? 0.55 * stormEase(p)
    : 0.55 * (1 - stormSmooth(0.55, 1, p)); // gone by clear, no pop
  // 44 m box following the camera, drifting south at 6 m/s with a
  // vertical wobble (0.8 m/s peak: 0.4 m amplitude at 2 rad/s).
  const arr = stormDust.points.geometry.attributes.position.array;
  const cx = camera.position.x, cy = camera.position.y - 1.5;
  const cz = camera.position.z;
  for (let i = 0; i < stormDust.base.length; i++) {
    const b = stormDust.base[i];
    const relZ = ((b.z + 6 * st.clock + 22) % 44 + 44) % 44 - 22;
    arr[i * 3] = cx + b.x;
    arr[i * 3 + 1] = cy + b.y + Math.sin(st.clock * 2 + b.phase) * 0.4;
    arr[i * 3 + 2] = cz + relZ;
  }
  stormDust.points.geometry.attributes.position.needsUpdate = true;
}
function spawnInto(sys, point, n, toward) {
  for (let spawned = 0; spawned < n; spawned++) {
    const i = allocParticle(sys);
    if (i < 0) return;
    let vx, vy, vz;
    if (toward) {
      const dx = toward.x - point.x, dz = toward.z - point.z;
      const dl = Math.hypot(dx, dz) || 1;
      vx = (dx / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
      vy = 1.6 + Math.random() * 2.0;
      vz = (dz / dl) * (0.8 + Math.random() * 1.4) + (Math.random() - .5) * 1.2;
    } else {
      vx = (Math.random() - .5) * 2.4;
      vy = 2.0 + Math.random() * 2.6;
      vz = (Math.random() - .5) * 2.4;
    }
    setParticle(sys, i, point.x, point.y, point.z, vx, vy, vz,
      0.5 + Math.random() * 0.3,
      sys.baseSize * (0.6 + Math.random() * 0.9), 0.95, 0, 0.03);
  }
}
/* Height no grain may be drawn above: the vacuum's nozzle head. The head
   sits below the top of a tall pile, so grains picked up on the pile face
   are clamped down to it instead of drifting up into the sky. Dig tools
   have no nozzle, so their puff is uncapped. */
const _grainCeil = new THREE.Vector3();
function grainCeiling() {
  if (typeof toolRig === 'undefined' || !toolRig || toolRig.kind !== 'vacuum' ||
      !toolRig.built || !toolRig.built.nozzle) return Infinity;
  return toolNozzleWorld(_grainCeil).y;
}
/* B2 dig puff: every scoop kicks a puff of grains up out of the ground
   at the dig point — fine grains mostly, a few bigger ones, plus soft
   dust that billows and fades — instead of uniform square points
   flying at the player. Same pool, capped count, no allocation. */
function spawnParticles(point, n, radius) {
  if (!sandParticles) return;
  const sys = sandParticles;
  const total = n * 2; // denser puff, still one capped pool
  const tx = player.pos.x - point.x, tz = player.pos.z - point.z;
  const tl = Math.hypot(tx, tz) || 1;
  const ceilY = grainCeiling(); // the vacuum's head: nothing may be drawn above it
  // upward speed that still peaks at the ceiling, so a kick off a tall pile
  // face cannot throw grains up over the tool
  const rise = (from) => ceilY === Infinity ? Infinity
    : Math.sqrt(Math.max(0, 2 * 9.8 * Math.max(0, ceilY - from)));
  for (let k = 0; k < total; k++) {
    const i = allocParticle(sys);
    if (i < 0) return;
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * (radius || 0.2); // B11: anywhere on the dig disc
    const x = point.x + Math.cos(a) * rr;
    const z = point.z + Math.sin(a) * rr;
    const y = Math.min(ceilY,
      (typeof field !== 'undefined' && field ? field.height(x, z) : point.y) + 0.03 + Math.random() * 0.08);
    if (k % 7 === 6) { // dust: small share, faint, slow, slight growth
      setParticle(sys, i, x, y, z,
        Math.cos(a) * (0.12 + Math.random() * 0.25),
        Math.min(0.4 + Math.random() * 0.7, rise(y)),
        Math.sin(a) * (0.12 + Math.random() * 0.25),
        0.6 + Math.random() * 0.35,
        0.18 + Math.random() * 0.14, 0.2 + Math.random() * 0.08, 1, point.y - 0.04);
      sys.data[i].grow = 0.25;
    } else { // grains: mostly fine, a few coarse, kicked up and outward
      const out = 0.35 + Math.random() * 0.9;
      setParticle(sys, i, x, y, z,
        Math.cos(a) * out + (tx / tl) * 0.25,
        Math.min(1.0 + Math.random() * 1.5, rise(y)),
        Math.sin(a) * out + (tz / tl) * 0.25,
        0.45 + Math.random() * 0.35,
        0.035 + Math.pow(Math.random(), 2) * 0.11, 0.98, 0, point.y - 0.04);
    }
  }
}
/* Ballistic stream (sell animation): grains leave `from` with exactly the
   velocity that lands them on `to` after T seconds under the same gravity
   updateParticles applies, plus a little jitter so it reads as a stream.
   B2 (revised after coordinator review): a narrow, dense column of
   small hard-edged grains pouring into the mouth — ~45% are clumps in
   clear size tiers (mostly 0.05-0.09 m, some 0.10-0.16 m, a few
   0.18-0.26 m) that tumble in flight, land on the funnel mouth and
   roll/spiral down into it (kind 3 in updateParticles); the rest is
   fine grain (0.03-0.075 m). Aim is the mouth centre with only a few
   cm of jitter, so it reads as a stream, not a cloud. */
function spawnSandStream(from, to, n) {
  if (!sandParticles) return;
  const mouth = (typeof hubFx !== 'undefined' && hubFx.hopperMouth) ? hubFx.hopperMouth : to;
  const total = Math.ceil(n * 2.2); // denser column, pools sized for it
  for (let spawned = 0; spawned < total; spawned++) {
    const isClump = clumpParticles && Math.random() < 0.45;
    const sys = isClump ? clumpParticles : sandParticles;
    const i = allocParticle(sys);
    if (i < 0) continue;
    const T = 0.52 + Math.random() * 0.1;
    const jx = (Math.random() - 0.5) * (isClump ? 0.16 : 0.22);
    const jz = (Math.random() - 0.5) * (isClump ? 0.16 : 0.22);
    let size;
    if (isClump) {
      const tier = Math.random();
      size = tier < 0.55 ? 0.05 + Math.random() * 0.04
           : tier < 0.88 ? 0.1 + Math.random() * 0.06
           : 0.18 + Math.random() * 0.08;
    } else {
      size = 0.03 + Math.random() * 0.045;
    }
    setParticle(sys, i,
      from.x + (Math.random() - 0.5) * 0.05,
      from.y + (Math.random() - 0.5) * 0.05,
      from.z + (Math.random() - 0.5) * 0.05,
      (mouth.x + jx - from.x) / T,
      (mouth.y - from.y + 0.5 * 9.8 * T * T) / T,
      (mouth.z + jz - from.z) / T,
      T + (isClump ? 0.75 : 0.05),
      size,
      1, isClump ? 2 : 0, 0);
    if (isClump) {
      const d = sys.data[i];
      d.spin = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 6);
      d.cx = mouth.x; d.cy = mouth.y; d.cz = mouth.z;
    }
  }
}
/* Vacuum intake: one continuous pull. Each grain is lifted from a random
   point anywhere inside the dig disc (area-uniform, so the whole circle is
   drawn in, not just the near side), curved into the nozzle mouth and then
   carried on through the body into the tank window — one Bezier per grain,
   evaluated in updateParticles (kind 4). A share are chunky clumps from the
   clump pool so a wide mouth reads as gulping sand, not mist. The path is
   capped at the nozzle head: nothing is ever drawn above the tool. */
function spawnSuction(point, nozzle, tank, n, radius) {
  if (!sandParticles) return;
  const total = Math.max(1, Math.round(n * 1.6));
  const ceilY = nozzle.y;
  for (let spawned = 0; spawned < total; spawned++) {
    const isClump = clumpParticles && Math.random() < 0.28;
    const sys = isClump ? clumpParticles : sandParticles;
    const i = allocParticle(sys);
    if (i < 0) continue;
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * (radius || 0.6);
    const sx = point.x + Math.cos(a) * rr;
    const sz = point.z + Math.sin(a) * rr;
    const sy = Math.min(ceilY,
      ((typeof field !== 'undefined' && field) ? field.height(sx, sz) : point.y) + 0.02 + Math.random() * 0.06);
    const dur = 0.5 + Math.random() * 0.22;
    const size = isClump ? 0.07 + Math.random() * 0.09 : 0.035 + Math.random() * 0.055;
    setParticle(sys, i, sx, sy, sz, 0, 0, 0, dur, size, 0.98, 4, point.y - 0.04);
    const d = sys.data[i];
    // control point: peeled off the disc surface, then the curve swings in
    d.sx = sx; d.sy = sy; d.sz = sz;
    d.bx = sx + (nozzle.x - sx) * 0.24;
    d.by = Math.min(ceilY, sy + 0.05);
    d.bz = sz + (nozzle.z - sz) * 0.24;
    d.nx = nozzle.x + (Math.random() - 0.5) * 0.1;
    d.ny = nozzle.y + (Math.random() - 0.5) * 0.08;
    d.nz = nozzle.z + (Math.random() - 0.5) * 0.1;
    d.tx = tank.x + (Math.random() - 0.5) * 0.12;
    d.ty = tank.y + (Math.random() - 0.5) * 0.12;
    d.tz = tank.z + (Math.random() - 0.5) * 0.12;
    d.t = 0; d.dur = dur;
    d.spin = (Math.random() - 0.5) * 7;
  }
}
function spawnGold(point, n) { if (goldParticles) spawnInto(goldParticles, point, n, null); }

/* ---- B2 sell readout: counting numbers + SELLING line above the funnel ----
   One canvas sprite, redrawn at most every 80 ms and only when the
   displayed cents change, so the texture upload never hitches a frame.
   sellFxTick is fed by the single js/core.js line in updateSellAnim;
   the fade/linger runs on accumulated dt, so pausing freezes it too. */
let sellFx = null;
function initSellFx() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false
  }));
  sprite.scale.set(2.7, 1.35, 1);
  sprite.visible = false;
  scene.add(sprite);
  sellFx = { sprite, canvas: c, ctx: c.getContext('2d'), tex, text: '', clock: 0, lastTick: -10, lastDraw: -10 };
}
function drawSellFx(kg, cash) {
  const g = sellFx.ctx;
  g.clearRect(0, 0, 512, 256);
  g.beginPath(); // rounded pill, drawn by hand (no roundRect dependency)
  const x = 56, y = 18, w = 400, h = 220, r = 36;
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r);
  g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r);
  g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r);
  g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath();
  g.fillStyle = 'rgba(24,20,14,0.72)'; g.fill();
  g.strokeStyle = 'rgba(255,217,77,0.9)'; g.lineWidth = 5; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffd94d'; g.font = '900 40px Trebuchet MS, sans-serif';
  g.fillText('S E L L I N G', 256, 66);
  g.fillStyle = '#4ade80'; g.font = '900 88px Trebuchet MS, sans-serif';
  g.fillText('+$' + cash.toFixed(2), 256, 138);
  g.fillStyle = '#f2ecdc'; g.font = '700 42px Trebuchet MS, sans-serif';
  g.fillText(kg.toFixed(2) + ' kg', 256, 202);
  sellFx.tex.needsUpdate = true;
}
function sellFxTick(anim) {
  if (!sellFx || !anim) return;
  const p = Math.min(1, anim.t / anim.dur);
  const e = 1 - Math.pow(1 - p, 3); // same easing as the money counter
  const cash = anim.cash * e, kg = anim.kg * e;
  sellFx.lastTick = sellFx.clock;
  sellFx.sprite.visible = true;
  sellFx.sprite.material.opacity = 1;
  const mouth = (typeof hubFx !== 'undefined' && hubFx.hopperMouth) ? hubFx.hopperMouth : null;
  if (mouth) sellFx.sprite.position.set(mouth.x, mouth.y + 1.18, mouth.z);
  const text = cash.toFixed(2) + '/' + kg.toFixed(2);
  if (text !== sellFx.text && (p >= 1 || sellFx.clock - sellFx.lastDraw >= 0.08)) {
    sellFx.text = text;
    sellFx.lastDraw = sellFx.clock;
    drawSellFx(kg, cash);
  }
}
function updateSellFx(dt) {
  if (!sellFx) return;
  sellFx.clock += dt;
  if (!sellFx.sprite.visible) return;
  const age = sellFx.clock - sellFx.lastTick;
  const mouth = (typeof hubFx !== 'undefined' && hubFx.hopperMouth) ? hubFx.hopperMouth : null;
  if (mouth) sellFx.sprite.position.y = mouth.y + 1.18 + Math.sin(sellFx.clock * 3) * 0.04;
  if (age > 0.85) { sellFx.sprite.visible = false; sellFx.text = ''; }
  else if (age > 0.3) sellFx.sprite.material.opacity = Math.max(0, 1 - (age - 0.3) / 0.55);
}
function updateParticles(dt) {
  updateStormSand(dt); // storm dust + uWindOffset ride this per-frame hook
  updateSellFx(dt);
  const scale = (typeof renderer !== 'undefined' && renderer && renderer.domElement)
    ? renderer.domElement.height * 0.5 : 450;
  for (const sys of [sandParticles, goldParticles, clumpParticles]) {
    if (!sys) continue;
    if (sys.points.material.uniforms.uScale.value !== scale) {
      sys.points.material.uniforms.uScale.value = scale;
    }
    const geo = sys.points.geometry;
    const arr = geo.attributes.position.array;
    const sizeArr = geo.attributes.aSize.array;
    const alphaArr = geo.attributes.aAlpha.array;
    const rotArr = geo.attributes.aRot.array;
    for (let i = 0; i < sys.data.length; i++) {
      const d = sys.data[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) { d.life = 0; arr[i * 3 + 1] = -10; alphaArr[i] = 0; continue; }
      const fadeIn = Math.min(1, (d.maxLife - d.life) / 0.05);
      const fadeOut = Math.min(1, d.life / 0.22);
      alphaArr[i] = d.alpha * fadeIn * fadeOut;
      d.rot += d.spin * dt;
      rotArr[i] = d.rot;
      if (d.kind === 4) { // vacuum stream: disc -> nozzle -> tank, eased
        d.t += dt;
        const k = Math.min(1, d.t / d.dur);
        const e = k * k * (3 - 2 * k); // slow peel off the sand, quick through the mouth
        const u = 1 - e;
        const w0 = u * u * u, w1 = 3 * u * u * e, w2 = 3 * u * e * e, w3 = e * e * e;
        arr[i * 3] = d.sx * w0 + d.bx * w1 + d.nx * w2 + d.tx * w3;
        arr[i * 3 + 1] = d.sy * w0 + d.by * w1 + d.ny * w2 + d.ty * w3;
        arr[i * 3 + 2] = d.sz * w0 + d.bz * w1 + d.nz * w2 + d.tz * w3;
        sizeArr[i] = d.size * (1 - 0.45 * k);
        if (k >= 1) { d.life = 0; arr[i * 3 + 1] = -10; alphaArr[i] = 0; }
        continue;
      }
      if (d.kind === 3) { // rolling into the funnel: spiral in and sink
        d.rollT += dt;
        const k = Math.min(1, d.rollT / d.rollDur);
        d.ang += d.rollSpin * dt;
        const rad = d.rad * (1 - k) + 0.03 * k;
        arr[i * 3] = d.cx + Math.cos(d.ang) * rad;
        arr[i * 3 + 1] = d.cy + 0.02 - 0.42 * k * k;
        arr[i * 3 + 2] = d.cz + Math.sin(d.ang) * rad;
        sizeArr[i] = d.size * (1 - 0.35 * k);
        continue;
      }
      if (d.kind === 1) { // dust: gentle gravity, drag, billowing growth
        d.vy -= 2.0 * dt;
        const drag = Math.max(0, 1 - 2.2 * dt);
        d.vx *= drag; d.vz *= drag;
        if (d.grow) { d.size += d.grow * dt; sizeArr[i] = d.size; }
      } else {
        d.vy -= 9.8 * dt;
      }
      arr[i * 3] += d.vx * dt;
      arr[i * 3 + 1] += d.vy * dt;
      arr[i * 3 + 2] += d.vz * dt;
      if (d.kind === 2 && d.vy < 0 && arr[i * 3 + 1] <= d.cy + 0.06) {
        const dx = arr[i * 3] - d.cx, dz = arr[i * 3 + 2] - d.cz;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.9) { // landed on the mouth: start rolling in
          d.kind = 3;
          d.rollT = 0;
          d.rollDur = 0.38 + Math.random() * 0.25;
          d.rollSpin = (d.spin < 0 ? -1 : 1) * (5 + Math.random() * 4);
          d.ang = Math.atan2(dz, dx);
          d.rad = Math.max(0.12, dist);
          d.life = d.rollDur;
          d.maxLife = d.rollDur;
          arr[i * 3 + 1] = d.cy + 0.02;
          continue;
        }
        if (arr[i * 3 + 1] < d.cy - 0.5) { d.life = 0; arr[i * 3 + 1] = -10; alphaArr[i] = 0; }
      } else if (d.kind !== 2 && d.vy < 0 && arr[i * 3 + 1] < d.floorY) {
        d.life = 0; arr[i * 3 + 1] = -10; alphaArr[i] = 0;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
    geo.attributes.aRot.needsUpdate = true;
  }
}
