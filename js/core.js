/* Desert Spoon — core: state, stages data, player, interaction, stage flow, game loop, boot definition. Step zero split of js/game.js (no behavior change). Loaded first; boot() is invoked at the end of js/skills.js after every file has loaded. */
'use strict';

/* One build, one flag: portal packaging (CrazyGames) sets PORTAL_BUILD
   (or serves with ?portal=1 / from a crazygames host) and PLAY then
   starts the game at once, with the story intro left on WATCH INTRO.
   Everywhere else PLAY keeps the owner's rule: intro first. */
window.PORTAL_BUILD = new URLSearchParams(window.location.search).get('portal') === '1' ||
  /(^|\.)crazygames\./.test(window.location.hostname);

/* ---------------- Phase 4 storm clock (Dave, docs/PHASE4-STORMS.md s.8) ----
   The spine only: timing, phase state, fog/sky/sun/hemisphere lerps, wind
   audio and the safety net. Geometry (Hero, world.js/sand.js) reads
   stormState {phase, t, phaseT, intensity}; HUD bits come in a later PR.
   Session memory only: nothing here writes state, the save or localStorage,
   and no economy/terrain number is touched. STORM_ENABLED=false (or
   ?storm=off) is the one-line rollback: no clock, no lerps, no audio. */
const STORM_ENABLED = true;
const stormParams = new URLSearchParams(window.location.search);
const stormDebug = stormParams.get('debug') === '1';
/* ?storm=fast (4x) and ?stormseed=N are debug-only, behind ?debug=1 (s.5). */
const stormScale = (stormDebug && stormParams.get('storm') === 'fast') ? 0.25 : 1;
function stormDur(sec) { return sec * stormScale; }
const stormState = {
  enabled: STORM_ENABLED && stormParams.get('storm') !== 'off',
  phase: 'calm', t: 0, phaseT: 0, intensity: 0,
  clock: 0, playTime: 0, nextAt: stormDur(300), /* first storm: >=5 min */
  seed: (stormDebug && stormParams.get('stormseed') !== null)
    ? (parseInt(stormParams.get('stormseed'), 10) >>> 0)
    : ((Math.random() * 4294967296) >>> 0),
  windBase: 0.22,
  fogFrom: { near: 70, far: 245 }, fogTo: { near: 70, far: 245 },
  durations: { watch: 20, wall: 25, pass: 20, clear: 15 },
  sales: 0, storms: 0, lastStartAt: null, suppressLeft: 0,
  thudWatch: false, thudWall: false, hemi: null, debugEl: null, debugSecond: -1,
  baseColor: new THREE.Color('#c4d3df'), dustColor: new THREE.Color('#c99b68'),
  fromDust: new THREE.Color('#c99b68'), toDust: new THREE.Color('#c99b68'),
  skyColor: new THREE.Color('#c4d3df'),
  cur: { near: 70, far: 245, mix: 0, sun: 2.75, hemi: 1.05, windVol: 0.22, windRate: 1 }
};
/* Seeded RNG (mulberry32) so ?stormseed=N reproduces the same schedule. */
let stormRngState = stormState.seed >>> 0;
function stormRand() {
  stormRngState = (stormRngState + 0x6D2B79F5) >>> 0;
  let z = stormRngState;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
}
function stormRange(lo, hi) { return stormDur(lo + stormRand() * (hi - lo)); }
/* Phase endpoints (s.3.2 + s.4). Each phase lerps from the previous key. */
const STORM_KEYS = {
  calm:  { near: 70, far: 245, mix: 0,    dust: '#c99b68', sun: 2.75, hemi: 1.05, windVol: 0.22, windRate: 1 },
  watch: { near: 65, far: 210, mix: 0.14, dust: '#c99b68', sun: 2.55, hemi: 0.98, windVol: 0.34, windRate: 0.92 },
  wall:  { near: 40, far: 115, mix: 0.48, dust: '#c39664', sun: 1.75, hemi: 0.72, windVol: 0.5,  windRate: 0.86 },
  pass:  { near: 30, far: 85,  mix: 0.72, dust: '#b98c5c', sun: 1.30, hemi: 0.65, windVol: 0.5,  windRate: 0.86 }
};
const STORM_FROM = { watch: 'calm', wall: 'watch', pass: 'wall', clear: 'pass' };
const STORM_TO = { watch: 'watch', wall: 'wall', pass: 'pass', clear: 'calm' };
function stormEase(p) { return 1 - Math.pow(1 - p, 3); }
function stormLerp(a, b, p) { return a + (b - a) * p; }
function stormScheduleNext() {
  /* 8-12 min between storms, and never under the 5-minute minimum gap. */
  stormState.nextAt = stormState.clock + Math.max(stormDur(300), stormRange(480, 720));
}
function stormCaptureBase() {
  const pal = currentStage ? currentStage.palette : null;
  stormState.baseColor.set(pal ? (pal.skyHaze || pal.skyHorizon || pal.sky) : '#c4d3df');
  stormState.fogFrom.near = 70; stormState.fogFrom.far = 245;
  stormState.windBase = 0.22;
}
function stormStart() {
  stormCaptureBase();
  stormState.durations = {
    watch: stormRange(18, 22), wall: stormRange(22, 28),
    pass: stormRange(18, 22), clear: stormRange(12, 18)
  };
  stormState.phase = 'watch'; stormState.t = 0; stormState.phaseT = 0;
  stormState.lastStartAt = stormState.clock; stormState.storms++;
  stormState.thudWatch = false; stormState.thudWall = false;
  stormThud(0.25, 0.9); stormState.thudWatch = true; /* distant gust (s.4) */
}
function stormThud(vol, rate) {
  if (typeof AudioSys === 'undefined' || state.muted || AudioSys.masterVolume <= 0) return;
  const list = AudioSys.useHowler && AudioSys.howls.thud;
  if (list && list[0]) {
    try {
      const id = list[0].play();
      list[0].rate(rate, id);
      list[0].volume(Math.min(0.3, vol) * AudioSys._sfxGain(), id); /* clamped: never clips (s.4) */
      return;
    } catch (e) { /* fall through to the synth blip */ }
  }
  AudioSys.play('thud', Math.min(0.3, vol), { semitones: 12 * Math.log2(rate) });
}
function stormApplyWind(vol, rate) {
  if (typeof AudioSys === 'undefined' || !AudioSys.useHowler) return;
  const list = AudioSys.howls.wind; /* the one existing loop, never a second */
  if (!list || !list[0] || !AudioSys.windStarted) return;
  try {
    /* B10: storm wind obeys the MUSIC VOLUME slider too (it used to
       bypass musicVolume, obvious once a music bed sits under it). */
    list[0].volume(Math.max(0, Math.min(0.5, vol * AudioSys.musicVolume)));
    list[0].rate(rate);
  } catch (e) { /* audio must never break the frame */ }
}
/* Write the lerped values for the current phase/phaseT to scene + audio. */
function stormApply() {
  const from = STORM_KEYS[STORM_FROM[stormState.phase] || 'calm'];
  const to = STORM_KEYS[STORM_TO[stormState.phase] || 'calm'];
  const p = stormEase(Math.max(0, Math.min(1, stormState.phaseT)));
  const cur = stormState.cur;
  cur.near = stormLerp(from.near, to.near, p);
  cur.far = Math.max(85, stormLerp(from.far, to.far, p)); /* hard floor (s.3.2) */
  if (stormState.phase === 'pass') cur.near = Math.min(30, cur.near);
  cur.mix = stormLerp(from.mix, to.mix, p);
  cur.sun = stormLerp(from.sun, to.sun, p);
  cur.hemi = stormLerp(from.hemi, to.hemi, p);
  cur.windVol = stormLerp(from.windVol, to.windVol, p);
  cur.windRate = stormLerp(from.windRate, to.windRate, p);
  stormState.fogTo.near = cur.near; stormState.fogTo.far = cur.far;
  stormState.intensity = Math.max(0, Math.min(1, cur.mix / 0.7));
  stormState.fromDust.set(from.dust); stormState.toDust.set(to.dust);
  stormState.dustColor.lerpColors(stormState.fromDust, stormState.toDust, p);
  stormState.skyColor.lerpColors(stormState.baseColor, stormState.dustColor, cur.mix);
  if (typeof scene !== 'undefined' && scene) {
    if (scene.background && scene.background.copy) scene.background.copy(stormState.skyColor);
    if (scene.fog) { /* sky and fog colour always move in the same frame */
      scene.fog.color.copy(stormState.skyColor);
      scene.fog.near = cur.near; scene.fog.far = cur.far;
    }
    if (!stormState.hemi && scene.children) {
      stormState.hemi = scene.children.find(c => c.isHemisphereLight) || null;
    }
    if (stormState.hemi) stormState.hemi.intensity = cur.hemi;
  }
  if (typeof sun !== 'undefined' && sun) sun.intensity = cur.sun;
  stormApplyWind(cur.windVol, cur.windRate);
}
/* Restore absolute idle values and end any storm (s.5). Safe before the
   scene exists and when the storm is disabled. */
function forceCalm() {
  const wasActive = stormState.phase !== 'calm';
  stormState.phase = 'calm'; stormState.t = 0; stormState.phaseT = 0;
  stormState.intensity = 0;
  stormCaptureBase();
  const idle = STORM_KEYS.calm;
  stormState.cur.near = idle.near; stormState.cur.far = idle.far;
  stormState.cur.mix = 0; stormState.cur.sun = idle.sun;
  stormState.cur.hemi = idle.hemi; stormState.cur.windVol = idle.windVol;
  stormState.cur.windRate = idle.windRate;
  stormState.fogTo.near = idle.near; stormState.fogTo.far = idle.far;
  if (typeof scene !== 'undefined' && scene) {
    if (scene.background && scene.background.copy) scene.background.copy(stormState.baseColor);
    if (scene.fog) {
      scene.fog.color.copy(stormState.baseColor);
      scene.fog.near = idle.near; scene.fog.far = idle.far;
    }
    if (!stormState.hemi && scene.children) {
      stormState.hemi = scene.children.find(c => c.isHemisphereLight) || null;
    }
    if (stormState.hemi) stormState.hemi.intensity = idle.hemi;
  }
  if (typeof sun !== 'undefined' && sun) sun.intensity = idle.sun;
  stormApplyWind(stormState.windBase, 1);
  if (wasActive) stormScheduleNext(); /* an interrupted storm never re-fires at once */
}
function stormReset() { /* fresh save wipe: the session clock starts over */
  forceCalm();
  stormState.clock = 0; stormState.playTime = 0; stormState.sales = 0;
  stormState.storms = 0; stormState.lastStartAt = null;
  stormState.nextAt = stormDur(300); stormState.suppressLeft = 0;
}
function stormDebugOverlay() {
  if (!stormDebug) return;
  if (!stormState.debugEl) {
    const el = document.createElement('div');
    el.id = 'storm-debug';
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;color:#fff;' +
      'background:rgba(0,0,0,.55);font:12px monospace;padding:4px 8px;pointer-events:none';
    document.body.appendChild(el);
    stormState.debugEl = el;
  }
  const sec = Math.floor(stormState.clock);
  if (sec === stormState.debugSecond) return; /* write only when it changes */
  stormState.debugSecond = sec;
  const next = stormState.phase === 'calm'
    ? Math.max(0, Math.ceil(stormState.nextAt - stormState.clock)) + 's'
    : '-';
  stormState.debugEl.textContent = 'storm: ' + stormState.phase +
    ' t=' + stormState.t.toFixed(1) + ' next=' + next;
}
/* One call per frame from animate(), before the camera write. The calm
   clock pauses under menus/stage cards/confirm and for 90 s after
   loadStage(); a storm already running keeps running behind a menu, so
   the shop never becomes a shelter (s.2). */
function updateStormClock(dt) {
  if (!stormState.enabled || !started) return;
  // B1: the pause screen (P / pointer-lock loss) freezes every timer,
  // storm included, so resume continues from the same moment. Shop and
  // skill menus keep the s.2 design below (a running storm is no shelter).
  if (pauseScreenUp) return;
  const menuUp = shopOpen || paused || overlayOpen();
  if (!menuUp) stormState.playTime += dt;
  if (stormState.phase === 'calm') {
    if (menuUp) { stormDebugOverlay(); return; }
    if (stormState.suppressLeft > 0) {
      stormState.suppressLeft = Math.max(0, stormState.suppressLeft - dt);
      stormDebugOverlay(); return;
    }
    stormState.clock += dt;
    if (stormState.clock >= stormState.nextAt) {
      /* First storm gate (coordinator decision): 5 min of play, one sale
         done, and the player in the yard, so the wall is seen against
         the sand. Later storms need only the schedule. */
      const firstGate = stormState.storms > 0 ||
        (stormState.playTime >= stormDur(300) && stormState.sales >= 1 &&
         onLot(player.pos.x, player.pos.z));
      if (firstGate) { stormStart(); stormApply(); }
    }
    stormDebugOverlay(); return;
  }
  stormState.clock += dt;
  stormState.t += dt;
  let guard = 0;
  while (stormState.phase !== 'calm' &&
         stormState.t >= stormState.durations[stormState.phase] && guard++ < 5) {
    stormState.t -= stormState.durations[stormState.phase];
    if (stormState.phase === 'watch') stormState.phase = 'wall';
    else if (stormState.phase === 'wall') stormState.phase = 'pass';
    else if (stormState.phase === 'pass') stormState.phase = 'clear';
    else { /* clear finished: back to calm, cooldown restarts */
      stormState.phase = 'calm'; stormState.t = 0; stormState.phaseT = 0;
      stormState.intensity = 0; stormScheduleNext(); forceCalmKeepSchedule();
      stormDebugOverlay(); return;
    }
  }
  stormState.phaseT = Math.max(0, Math.min(1,
    stormState.t / stormState.durations[stormState.phase]));
  /* Second thud as the wall reaches the play-area edge (s.4); until Hero's
     geometry lands, 75% through `wall` is that moment. */
  if (stormState.phase === 'wall' && !stormState.thudWall && stormState.phaseT >= 0.75) {
    stormState.thudWall = true; stormThud(0.3, 0.9);
  }
  stormApply();
  stormDebugOverlay();
}
/* Every storm tick syncs the HUD hint (chevron + warning toast, js/ui.js)
   from here, so no hidden timer polls the phase (ART-DIRECTION s.7).
   updateStormHint guards on phase change, so this writes nothing on
   frames where the phase is unchanged. ui.js loads after core.js, hence
   the typeof check at call time. */
function updateStorm(dt) {
  updateStormClock(dt);
  if (typeof updateStormHint === 'function') updateStormHint();
  /* B10 music sync, from the same per-frame tick: setMusicMode()
     no-ops when the mode is unchanged, so this writes nothing on
     steady frames. watch only preloads the storm bed (the file is
     never requested before the first storm approaches); wall/pass
     crossfade to it; clear/calm crossfade back to main. Before PLAY
     the menu bed owns the channel, so this runs only once started. */
  if (started && typeof AudioSys !== 'undefined') {
    const phase = stormState.phase;
    if (phase === 'watch') AudioSys.loadMusic('storm');
    else if (phase === 'wall' || phase === 'pass') AudioSys.setMusicMode('storm');
    else {
      AudioSys.setMusicMode('main');
      /* Low-memory devices keep one bed resident: free the decoded
         storm buffer 2 s after the storm fully ends; the next watch
         reloads it during the warning, not mid-wall. */
      if (phase === 'calm' && AudioSys._musicLowMemory()) {
        AudioSys._scheduleMusicUnload('storm', 2000);
      }
    }
  }
}
/* forceCalm() without rescheduling: used when `clear` ends naturally, so
   the 8-12 min gap just scheduled is kept. */
function forceCalmKeepSchedule() {
  const nextAt = stormState.nextAt;
  stormState.phase = 'clear'; /* so forceCalm sees an active storm end */
  forceCalm();
  stormState.nextAt = nextAt;
}
/* Reviewer hook (__DS.storm, debug only): jump to a phase. Starting a new
   storm still respects the 5-minute minimum gap (s.2). */
function stormForce(name) {
  if (!stormState.enabled) return false;
  if (name === 'calm') { forceCalm(); return true; }
  if (!STORM_FROM[name]) return false;
  if (stormState.phase === 'calm') {
    if (stormState.lastStartAt !== null &&
        stormState.clock - stormState.lastStartAt < stormDur(300)) return false;
    stormStart();
  }
  stormState.phase = name; stormState.t = 0; stormState.phaseT = 0;
  if (name === 'wall' || name === 'pass') stormState.thudWall = name === 'pass';
  stormApply();
  return true;
}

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

/* ---------------- Game state ---------------- */
const DEFAULT_STATE = {
  money: 0, xp: 0, level: 1,
  tool: 'spoon', bag: 'spoonful',
  ownedTools: ['spoon'], ownedBags: ['spoonful'],
  loadKg: 0, totalRemoved: 0,
  muted: false,
  playSeconds: 0,
  stageComplete: false, // current stage's 85% completion (gate open)
  stageId: 'yard',      // active stage (see STAGES)
  stagesCleared: [],    // stage ids completed at least once
  treasuresFound: []    // treasure ids collected (persist across stages)
};
let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
let started = false, paused = false, shopOpen = false;
let pauseScreenUp = false, pausedAt = 0; // P / pause screen only (B1)
let bootDone = false; // PLAY stays locked until boot() finishes loading the save
let playStartTs = 0;
// Phase 0: stage gate + save hygiene
let gateOpen = false, gateAnim = 0, finalShown = false;
let currentStage = null; // active STAGES entry (set by loadStage at boot)
let rawSaveExists = false, loadNote = '', saveFailedShown = false;
/* A save that exists but holds no progress yet (fresh level 1, nothing
   dug, sold or owned beyond the defaults) earns neither a CONTINUE
   button nor a wipe warning: both check this, not rawSaveExists alone. */
function saveHasProgress() {
  return state.money > 0 || state.xp > 0 || state.level > 1 ||
    state.loadKg > 0 || state.totalRemoved > 0 ||
    state.tool !== 'spoon' || state.bag !== 'spoonful' ||
    state.ownedTools.length > 1 || state.ownedBags.length > 1 ||
    state.stageComplete || state.stageId !== 'yard' ||
    state.stagesCleared.length > 0 || state.treasuresFound.length > 0 ||
    (typeof contractActive === 'function' && !!contractActive());
}
let confirmCallback = null;
let cachedProgress = { pct: 0, removedKg: 0 };

/* ---------------- DOM ---------------- */
const $ = id => document.getElementById(id);
/* Lock the start buttons from the moment core.js loads (the buttons are
   already in the DOM: every script sits at the end of <body>), so a fast
   click can never start the game on DEFAULT_STATE while boot() is still
   awaiting the save. boot() unlocks them only on success; startGame()
   also refuses to run before then, in case a click slips through. */
function setStartButtonsLocked(locked) {
  for (const id of ['play-btn', 'continue-btn']) {
    const btn = $(id);
    if (btn) btn.disabled = locked;
  }
}
setStartButtonsLocked(true);
const canvas = $('game-canvas');
const hud = $('hud'), promptEl = $('prompt'), toastsEl = $('toasts');
const crosshair = $('crosshair');


/* Field + lot geometry. Defined here, before STAGES, because core.js loads
   first and the stage entries reference FIELD at definition time (a const
   in sand.js would still be in its temporal dead zone — that was a real
   startup crash after the step-zero split; FIELD fix merged via PR #47,
   LOT rides with the Phase 2 sell hub). */
const FIELD = { nx: 140, nz: 128, cell: 0.5, x0: -35, z0: -32 };
/* The walled yard is the container enclosure (see YARD_WALL below): sand in
   the yard, the paved hub lot inside it at the south end, and the field
   beyond the wall left as scenery the player cannot reach or dig. */
const LOT = { x0: -15, x1: 15, z0: 2, z1: 24 }; // the paved hub lot (shared by all stages)
/* The container wall line: the yard is x -17..17 and z -28..18, the gate
   sits on the north run at z -28. Everything outside is scenery. */
const YARD_WALL = { x: 15, zNorth: -28, zSouth: 24 };

/* ---------------- Economy pacing (Phase 3 wave 2, Dave) ----------------
   Model: one sell cycle = fill the bag (capacity / tool rate) + ~12 s
   walking to the hopper, selling and walking back (a new player is
   slower; a skilled one faster). Income/min = capacity * sellPrice /
   cycle * 60. Yard price $1.00/kg, catalog prices in shop.js:
     spoon+starter   5 kg, 10 s dig   -> first full sale is $5, so the
       Small Bag ($2) is affordable after one trip, inside minute one.
     spoon+smallBag 10 kg, 20 s dig   -> Trowel ($6) after one more sale
     trowel+smallBag 10 kg, 10 s dig  -> Medium Bag ($12) within ~2 min
     trowel+medBag  20 kg, 20 s dig   -> Shovel ($30) shortly after
     shovel+medBag  20 kg, 10 s dig   -> Large Sack $70 ~1.5 min
     shovel+large   35 kg, 17.5 s dig -> ~$71/min     => Wide Scoop $110 ~1.5 min
     wide+large     35 kg, 13.5 s dig -> ~$82/min     => Expedition Pack $200 ~2.5 min
     wide+pack      70 kg, 27 s dig   -> ~$108/min    => Deep Spade $240 ~2 min
     deep+pack      70 kg, 18 s dig   -> ~$138/min    => Camel Bag $550 / Expedition $520 ~4 min
     expedition+camel 130 kg, 24 s    -> ~$217/min    => Golden Spoon $1100 ~5 min
     golden+camel   130 kg, 17 s dig  -> ~$267/min    => Vault Cart $1400 ~5 min
     golden+vault   220 kg, 29 s dig  -> ~$320/min    => Mini Excavator $2400 ~7 min
   So a purchasable goal lands every ~1-2 min early (the hook), every
   ~2-4 min mid-game and ~4-7 min late, with level-ups (XP_PER_KG below:
   level 2 after ~67 kg sold, ~4-6 min in), treasures and stage bonuses
   filling the gaps. Wadi sand at $1.50/kg keeps late goals on pace once
   the yard is cleared. Save format untouched: only prices/values move. */
const XP_PER_KG = 1.5; // XP per kg sold (was 1: first skill point ~4-6 min in)
const BIG_SALE_KG = 35; // a full Large Sack or more earns the big-sale sound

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
    fieldGen: 8, // bumped: wavy sand-asphalt boundary + tactile grain
    sellPrice: 1.00, // $ per kg
    totalSandKg: 13200, // finite sand (game kg)
    bounds: { field: FIELD, worldBoundX: 15, worldBoundZ: 28 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 1337, moundSeed: 4242,
      mounds: [
        [-18, -5.5], [-12, -10], [-4, -14], [4, -14], [12, -10],
        [18, -5.5], [-22, -12], [22, -12], [0, -20],
        [-6, -6.5], [7, -6.5] // nearest the lot edge; no skirt reaches the boardwalk
      ],
      moundHMin: 2.4, moundHRange: 0.9, sigma: 2.2, cover: 0.14
    },
    palette: { tintA: '#f4c167', tintB: '#c27e3c', sky: '#5287cc', skyTop: '#23539e', skyHorizon: '#6fa2dc', skyHaze: '#c4d3df', dune: '#eb9e48' },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 85, bonusMoney: 200, bonusXp: 200 },
    signature: { id: 'yard-grandfather-spoon', label: "Grandfather's Golden Spoon", goal: 'Find the Golden Spoon your grandfather buried in this yard.' },
    unlock: null, // first stage: always available
    treasures: [
      { id: 'yard-coin-cache', x: -4, z: -14, revealDepth: 0.3, value: 25, xp: 20, label: 'Coin cache' },
      { id: 'yard-brass-lamp', x: 12, z: -10, revealDepth: 0.3, value: 40, xp: 30, label: 'Brass lamp' },
      { id: 'yard-survey-marker', x: 0, z: -20, revealDepth: 0.3, value: 60, xp: 40, label: 'Survey marker' },
      { id: 'yard-grandfather-spoon', x: 0, z: -26, revealDepth: 0.12, value: 500, xp: 300, label: "Grandfather's Golden Spoon", signature: true }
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
    fieldGen: 5,
    sellPrice: 1.50, // darker wadi sand sells for more (wave-2 pacing, see ECONOMY)
    totalSandKg: 24300, // shop-ladder sand dial (docs/SHOP-LADDER.md 4.3)
    bounds: { field: FIELD, worldBoundX: 15, worldBoundZ: 28 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 90210, moundSeed: 777,
      // two mound walls with a winding channel between them — a wadi
      mounds: [
        [-20, -6], [-14, -16], [-6, -8], [0, -18], [6, -8], [14, -16],
        [20, -6], [-24, -18], [24, -18], [0, -24], [-10, -24], [10, -24]
      ],
      moundHMin: 3.0, moundHRange: 1.3, sigma: 2.6, cover: 0.18
    },
    palette: { tintA: '#d19255', tintB: '#9a6230', sky: '#7ea8cc', skyTop: '#2e6296', skyHorizon: '#bdd4e3', skyHaze: '#d8cbb8', dune: '#c7874b' },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 85, bonusMoney: 350, bonusXp: 300 },
    signature: { id: 'wadi-kings-seal', label: "King's Seal", goal: "Recover the King's Seal from the deepest part of the wadi." },
    unlock: { requiresStage: 'yard' }, // completing the yard opens the wadi
    treasures: [
      { id: 'wadi-coin-hoard', x: -14, z: -16, revealDepth: 0.3, value: 60, xp: 40, label: 'Coin hoard' },
      { id: 'wadi-copper-pot', x: 14, z: -16, revealDepth: 0.3, value: 70, xp: 45, label: 'Copper pot' },
      { id: 'wadi-ivory-comb', x: -6, z: -8, revealDepth: 0.3, value: 55, xp: 40, label: 'Ivory comb' },
      { id: 'wadi-gold-bracelet', x: 6, z: -8, revealDepth: 0.3, value: 90, xp: 60, label: 'Gold bracelet' },
      { id: 'wadi-amber-chest', x: 0, z: -18, revealDepth: 0.3, value: 120, xp: 80, label: 'Amber chest' },
      { id: 'wadi-silver-dagger', x: -20, z: -6, revealDepth: 0.3, value: 80, xp: 55, label: 'Silver dagger' },
      { id: 'wadi-jade-beads', x: 20, z: -6, revealDepth: 0.3, value: 75, xp: 50, label: 'Jade beads' },
      { id: 'wadi-royal-seal', x: 0, z: -24, revealDepth: 0.3, value: 150, xp: 100, label: 'Royal seal' },
      { id: 'wadi-kings-seal', x: 0, z: -27, revealDepth: 0.12, value: 900, xp: 500, label: "King's Seal", signature: true }
    ],
    decorations: {
      palms: [[-14, 16, 1], [14, 16, 1], [-22, 4, 0.95], [22, 4, 0.95],
              [-16, -22, 0.9], [16, -22, 0.9], [-28, -14, 0.9], [28, -14, 0.9], [-30, 10, 0.9], [30, 12, 0.9]],
      lamps: [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]]
    }
  },
  {
    // STAGES-3-4 1.1/4.3: low broad crust ridges, white palette, site fee.
    // Treasures live in world.js STAGE_TREASURES.saltpan (12) and are
    // merged into this entry by ensurePhase3Treasures() in buildDecorations.
    id: 'saltpan',
    name: 'SALT PAN',
    fieldGen: 8, // bumped: connected crust ridges
    sellPrice: 2.20,
    totalSandKg: 22900, // shop-ladder sand dial (docs/SHOP-LADDER.md 4.3)
    entryFee: 3000, // toll, not sink (docs/SHOP-LADDER.md 3.2)
    bounds: { field: FIELD, worldBoundX: 15, worldBoundZ: 28 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 24601, moundSeed: 515,
      mounds: [
        [-26, -16], [-16, -20], [-4, -16], [4, -24], [16, -18], [24, -24],
        [-22, -10], [-12, -10.5], [0, -10], [-6, -10.5], [7, -10.5], [12, -10.5], [22, -10]
      ],
      moundHMin: 1.4, moundHRange: 0.5, sigma: 3.8, cover: 0.10
    },
    palette: { tintA: '#f4efe4', tintB: '#cfc6b4', sky: '#b8d4e0', skyTop: '#568eb5', skyHorizon: '#dfecee', skyHaze: '#eae8df', dune: '#e6dcc6',
               crust: 'salt', crustK: 0.85, sparkle: 0.8 },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 85, bonusMoney: 900, bonusXp: 700 },
    signature: { id: 'salt-giant-pearl', label: 'Giant Salt Pearl', goal: 'Dig out the Giant Salt Pearl sleeping under the crust.' },
    unlock: { requiresStage: 'wadi' },
    treasures: [],
    decorations: {
      palms: [],
      lamps: [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]],
      gateDressing: 'weighhut'
    }
  },
  {
    // STAGES-3-4 1.2/4.3: tall narrow fused ridges, dark palette, site fee.
    // Treasures live in world.js STAGE_TREASURES.glassflat (12), merged as above.
    id: 'glassflat',
    name: 'GLASS FLATS',
    fieldGen: 9, // bumped: connected fused ridges
    sellPrice: 3.00,
    totalSandKg: 28900, // shop-ladder sand dial (docs/SHOP-LADDER.md 4.3)
    entryFee: 5000, // toll, not sink (docs/SHOP-LADDER.md 3.2)
    bounds: { field: FIELD, worldBoundX: 15, worldBoundZ: 28 },
    spawn: { x: 0, z: 14 },
    layout: {
      seed: 31415, moundSeed: 2718,
      mounds: [
        [-24, -18], [-14, -22], [-6, -18], [2, -26], [14, -18], [24, -22],
        [-22, -4.5], [-12, -8], [-2, -6.5], [8, -6.5], [-6, -10], [7, -10], [14, -8], [24, -4.5]
      ],
      moundHMin: 3.4, moundHRange: 1.3, sigma: 2.4, cover: 0.14
    },
    palette: { tintA: '#94714e', tintB: '#4e3c2e', sky: '#7894b8', skyTop: '#2d4b7a', skyHorizon: '#b5c6da', skyHaze: '#c9c3ba', dune: '#8c6749',
               crust: 'glass', crustK: 0.75, sparkle: 1.6 },
    gate: { x: 0, z: -28, half: 4.5 },
    completion: { pct: 85, bonusMoney: 1600, bonusXp: 1200 },
    signature: { id: 'glass-heart', label: 'Heart of Glass', goal: 'Uncover the Heart of Glass fused into the flats.' },
    unlock: { requiresStage: 'saltpan' },
    treasures: [],
    decorations: {
      palms: [],
      lamps: [[-14.5, 2.6], [14.5, 2.6], [-14.5, 17.4], [14.5, 17.4]],
      gateDressing: 'signframe'
    }
  }
];
/* The walled yard is 30 x 30 (x -15..15, z -28..2) where these layouts were
   authored for a 66 x 60 yard, so every authored coordinate is fitted into
   the walled sand once, here. Mound height and footprint scale with it, so
   the piles keep their shape and stay under the 2.6 m wall line instead of
   towering over it. Treasures and decorations follow the same fit; a palm
   never ends up out on the asphalt lot. */
function yardFitX(x) { return x * 0.45; }
function yardFitZ(z) { return -27.5 + (z + 30) * 0.906; }
function fitLayoutToYard(stage) {
  const L = stage.layout;
  L.mounds = L.mounds.map(([x, z]) => [yardFitX(x), yardFitZ(z)]);
  L.moundHMin *= 0.56;
  L.moundHRange *= 0.55;
  L.sigma *= 0.92;
  stage.treasures = stage.treasures.map(t =>
    Object.assign({}, t, { x: yardFitX(t.x), z: yardFitZ(t.z) }));
  const dec = stage.decorations || {};
  if (dec.palms && dec.palms.length) {
    // Palms live on the surrounding desert dunes outside the wall, never
    // sprouting out of the asphalt lot or inside the diggable yard.
    dec.palms = [
      [-23, -18, 1.85], [27, -28, 1.75], [-31, -8, 1.65], [33, -6, 1.8],
      [-15, -44, 1.7], [14, -48, 1.6], [-38, -32, 1.55], [40, -24, 1.5],
      [-28, 16, 1.75], [30, 14, 1.7]
    ];
  }
  // lamps stand at the four lot corners: mid-lot they cut the sight line to
  // the shop and its display table
  if (dec.lamps) dec.lamps = [[-13.6, 3.2], [13.6, 3.2], [-13.6, 22.4], [13.6, 22.4]];
}
STAGES.forEach(fitLayoutToYard);

function stageById(id) { return STAGES.find(s => s.id === id) || STAGES[0]; }
function nextStageOf(stage) {
  const i = STAGES.indexOf(stage);
  return i >= 0 && i + 1 < STAGES.length ? STAGES[i + 1] : null;
}
function stageUnlocked(stage) {
  if (!stage.unlock) return true;
  return state.stagesCleared.includes(stage.unlock.requiresStage);
}
/* STAGES-3-4 s.2: the site-fee gate. The fee is never stored (no save
   change): it is a live check on state.stageComplete + stagesCleared +
   the next stage's entryFee constant, so a reload with the fee unpaid
   comes back to a closed gate and a paid fee can never charge twice. */
function stageEntryFee(stage) { return (stage && stage.entryFee) || 0; }
function feeGatePending() {
  if (!state.stageComplete || !currentStage) return false;
  const next = nextStageOf(currentStage);
  return !!(next && stageUnlocked(next) && stageEntryFee(next) > 0);
}
function gateFeeDue() { return feeGatePending() && !gateOpen; }
function fmtMoney(n) { return '$' + Math.floor(n).toLocaleString('en-US'); }
function nearGateSpan() {
  const cx = Math.max(GATE.x - GATE.half, Math.min(GATE.x + GATE.half, player.pos.x));
  return dist2d(player.pos.x, player.pos.z, cx, GATE.z) <= 4;
}
function gateFeePromptHtml() {
  if (!gateFeeDue() || !nearGateSpan()) return '';
  const fee = stageEntryFee(nextStageOf(currentStage));
  if (state.money < fee)
    return 'Site fee ' + fmtMoney(fee) + ' — you have ' + fmtMoney(state.money) + '. Dig the rest.';
  return isTouch
    ? 'Tap <b>ENTER</b> to pay the ' + fmtMoney(fee) + ' site fee'
    : 'Press <b>E</b> to pay the ' + fmtMoney(fee) + ' site fee';
}
function payGateFee() {
  if (!gateFeeDue() || !nearGateSpan()) return false;
  const next = nextStageOf(currentStage);
  const fee = stageEntryFee(next);
  if (state.money < fee) return false; // refuses cleanly: no dialog, no deduction
  showConfirm(next.name, 'Pay the ' + fmtMoney(fee) + ' site fee to open the gate?', () => {
    if (!gateFeeDue() || state.money < fee) return; // never charged twice
    state.money -= fee;
    displayedMoney = state.money;
    state.stageComplete = false;
    sfx.areaUnlock();
    loadStage(next);
    showStageIntro(next);
    saveGame();
    updateHUD();
  });
  return true;
}

/* ---------------- Player controller ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 14), yaw: 0, pitch: 0,
  walkTime: 0, moving: false,
  jumpY: 0, vy: 0, grounded: true, jumpHeld: false // B1 jump: height above groundY, transient (never saved)
};
const JUMP_V = 4.4, JUMP_GRAV = 12.5; // apex ~0.74 m, airtime ~0.70 s
const keys = {};
let pointerLocked = false, hadLock = false;
let lockFailed = false, lockHintShown = false;
let dragging = false, dragLastX = 0, dragLastY = 0;
let digHeld = false;
/* Touch detection: the CgSdk condition is added in front of the two
   original conditions, never instead of them. CgSdk.systemInfo.device
   .type 'mobile'/'tablet' means touch; anything else (no CgSdk on
   GitHub Pages, 'desktop', unrecognised, or a throw) falls through to
   the original check unchanged -- pointer: coarse, or ontouchstart
   with maxTouchPoints > 0 -- so a tablet reporting pointer: coarse
   stays touch and Pages behaviour does not change at all. systemInfo
   may be a plain object or a function returning one. */
function detectTouch() {
  let sdkTouch = false;
  try {
    const sdk = window.CgSdk;
    let info = sdk && sdk.systemInfo;
    if (typeof info === 'function') info = info.call(sdk);
    const type = info && info.device && info.device.type;
    sdkTouch = (type === 'mobile' || type === 'tablet');
  } catch (e) { /* fall through to the legacy check */ }
  return sdkTouch || !!((window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    (('ontouchstart' in window) && navigator.maxTouchPoints > 0));
}
let isTouch = detectTouch();
let swing = 1; // vacuum swing progress 0..1 (1 = at rest)
/* Dig scoop cycle (Ahmed's approved digging plan). One 0.70 s loop in four
   phases - aim, push in, pull back, lift - keyed at their midpoints and
   smoothstepped between, so the blade travels into the sand instead of
   buzzing in place. Pitch is the only rotation it touches; roll never
   moves. scoopBlend eases the whole cycle in and out over ~0.15 s so
   releasing the dig returns to the hold pose without a snap. */
let scoopPhase = 0, scoopBlend = 0;
/* Pour roll (Ahmed's approved plan): the blade turns about the tool's own
   length by 0.70 rad so its face looks at the hopper funnel instead of the
   camera. In this Euler setup that is the y term. The negative sign is the
   one where the bowl turns its opening away from the player and toward the
   funnel: with +0.70 the bowl faced the eye and the sand climbed up past
   the tool on the player's side, which is the look Ahmed rejected. */
let POUR_ROLL_Y = -0.70;
const SCOOP_PERIOD = 0.50;
const SCOOP_KEYS = [
  { t: 0.06, pitch:  0.16, fwd: -0.025, up:  0.025, roll:  0.06 },  // wind-up
  { t: 0.20, pitch: -0.82, fwd:  0.085, up: -0.055, roll: -0.10 },  // snappy plunge into sand
  { t: 0.35, pitch: -0.14, fwd: -0.025, up: -0.015, roll:  0.08 },  // energetic scoop back
  { t: 0.46, pitch:  0.12, fwd: -0.010, up:  0.032, roll:  0.02 },  // crisp lift
];
const _scoopOut = { pitch: 0, fwd: 0, up: 0, roll: 0 };
function scoopPose(phase, out) {
  let p = ((phase % SCOOP_PERIOD) + SCOOP_PERIOD) % SCOOP_PERIOD;
  if (p < SCOOP_KEYS[0].t) p += SCOOP_PERIOD;
  let a = SCOOP_KEYS[0], b = SCOOP_KEYS[0], f = 0;
  for (let i = 0; i < SCOOP_KEYS.length; i++) {
    const k0 = SCOOP_KEYS[i], k1 = SCOOP_KEYS[(i + 1) % SCOOP_KEYS.length];
    const t0 = k0.t, t1 = i + 1 < SCOOP_KEYS.length ? k1.t : k1.t + SCOOP_PERIOD;
    if (p >= t0 && p < t1) { a = k0; b = k1; f = (p - t0) / (t1 - t0); break; }
  }
  const e = f * f * (3 - 2 * f);
  out.pitch = a.pitch + (b.pitch - a.pitch) * e;
  out.fwd = a.fwd + (b.fwd - a.fwd) * e;
  out.up = a.up + (b.up - a.up) * e;
  out.roll = a.roll + (b.roll - a.roll) * e;
  return out;
}
let shakeT = 0;
let stepAcc = 0;
let displayedMoney = 0;
let scoopAcc = 0;

function groundY(x, z) { return field ? field.height(x, z) : 0; }
function eyeY() { return groundY(player.pos.x, player.pos.z) + 1.7 + player.jumpY; }
/* Walkable ground is the walled yard: x -17..17, and z from the gate line
   (-28) to the south wall (18). The wall's own colliders are what stop the
   player at the panels; this clamp is the backstop, and it still lets the
   player step through the open gate to the next stage (the gate load fires
   at z < GATE.z - 0.5). */
function clampWalkBounds() {
  player.pos.x = Math.max(-YARD_WALL.x, Math.min(YARD_WALL.x, player.pos.x));
  player.pos.z = Math.max(YARD_WALL.zNorth - 2, Math.min(YARD_WALL.zSouth, player.pos.z));
}
function applyLook(dx, dy) {
  // Look sensitivity from the settings panel (js/settings.js, loaded
  // last, so read it at call time; 1 = the original fixed rate).
  const sens = (typeof window !== 'undefined' && window.GameSettings)
    ? window.GameSettings.sensitivity : 1;
  player.yaw -= dx * 0.0023 * sens;
  player.pitch -= dy * 0.0023 * sens;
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
/* Physical key name, layout-independent: with an Arabic (or any)
   keyboard layout e.key is the typed character, so controls read
   e.code (the key's position) instead. WASD/E/P/M/Q/K work the same
   whatever language the keyboard is set to. */
window.physicalKey = function (e) {
  const code = e.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (code === 'Space') return ' ';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'shift';
  return (e.key || '').toLowerCase();
};
document.addEventListener('keydown', e => {
  const key = physicalKey(e);
  keys[key] = true;
  if ([' ', 'arrowup', 'arrowdown'].includes(key)) e.preventDefault();
  if (e.repeat) return; // holding E must never repeat an interaction
  // B1: P pauses and resumes. Handled before the paused guard so the
  // same key resumes; never over the shop or a stage/confirm overlay.
  if ((key === 'p' || key === 'escape') && started && !shopOpen && !overlayOpen() &&
      !document.querySelector('#settings-panel[style*="flex"]')) {
    if (key === 'escape' && pauseScreenUp && window.__pauseHowtoOpen && window.__pauseHowtoOpen()) {
      window.__closePauseHowto();
    } else if (pauseScreenUp) resumeGame();
    else if (!paused) showPause();
    return;
  }
  if (!started || paused) return; // no interaction before starting or while paused
  if (key === 'e') {
    if (shopOpen) closeShop();
    else if (nearRevealedTreasure()) collectTreasure(nearRevealedTreasure());
    else if (hubTarget() === 'terminal') openShop();
    else if (hubTarget() === 'hopper') sellLoad();
    else if (gateFeeDue()) payGateFee();
  }
  if (key === 'm') toggleMute();
  if (key === 'escape' && shopOpen) closeShop();
});
document.addEventListener('keyup', e => { keys[physicalKey(e)] = false; });

/* ---- touch controls (touch devices only) ---- */
const stick = { active: false, id: null, dx: 0, dy: 0 };
let lookTouch = { active: false, id: null, lx: 0, ly: 0 };
function initTouch() {
  if (!isTouch) return;
  document.body.classList.add('touch'); // index.html moves the sound controls top-right
  $('touch-ui').classList.add('on');
  // Start screen speaks touch on touch devices: no mouse/keyboard lines.
  const howto = $('start-howto'), note = $('start-note');
  if (howto) howto.innerHTML =
    '<div><span class="k">DIG</span> Hold <b>DIG</b> on a sand pile to dig &nbsp;&middot;&nbsp; <b>joystick</b> to move</div>' +
    '<div><span class="k">SELL</span> Walk to the yellow <b>Hopper</b> and tap <b>SELL</b> to sell sand by the kilo</div>' +
    '<div><span class="k">SHOP</span> At the blue <b>Supply Terminal</b> tap <b>SHOP</b> to buy better tools &amp; bags</div>' +
    '<div><span class="k">LOOK</span> <b>Drag</b> on the screen to look around</div>' +
    '<div><span class="k">JUMP</span> Tap <b>JUMP</b> to hop</div>';
  if (note) note.innerHTML =
    'Touch controls ready &middot; Progress saves automatically';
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
  /* Holding DIG digs, and sliding that same finger aims: look follows
     the dig finger while the joystick finger keeps moving the player,
     so digging, moving and aiming all happen at once. */
  let digTouch = { id: null, lx: 0, ly: 0 };
  $('btn-dig').addEventListener('touchstart', e => {
    e.preventDefault(); digHeld = true;
    const t = e.changedTouches[0];
    digTouch = { id: t.identifier, lx: t.clientX, ly: t.clientY };
  }, { passive: false });
  $('btn-dig').addEventListener('touchmove', e => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === digTouch.id) {
      applyLook((t.clientX - digTouch.lx) * 2.2, (t.clientY - digTouch.ly) * 2.2);
      digTouch.lx = t.clientX; digTouch.ly = t.clientY;
    }
  }, { passive: false });
  const endDig = e => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === digTouch.id) {
      digHeld = false; digTouch.id = null;
    }
  };
  $('btn-dig').addEventListener('touchend', endDig, { passive: false });
  $('btn-dig').addEventListener('touchcancel', endDig, { passive: false });
  $('btn-act').addEventListener('touchstart', e => {
    e.preventDefault();
    if (nearRevealedTreasure()) collectTreasure(nearRevealedTreasure());
    else if (hubTarget() === 'hopper') sellLoad();
    else if (hubTarget() === 'terminal') openShop();
    else if (gateFeeDue() && nearGateSpan()) payGateFee();
    else if (typeof openContracts === 'function' &&
             typeof contractsPromptHtml === 'function' && contractsPromptHtml()) {
      openContracts();
    }
  }, { passive: false });
  $('btn-shop').addEventListener('touchstart', e => { e.preventDefault(); openShop(); }, { passive: false });
  // B1: touch jump rides the same keys[' '] the Space bar sets.
  $('btn-jump').addEventListener('touchstart', e => { e.preventDefault(); keys[' '] = true; }, { passive: false });
  $('btn-jump').addEventListener('touchend', e => { e.preventDefault(); keys[' '] = false; }, { passive: false });
  $('btn-jump').addEventListener('touchcancel', () => { keys[' '] = false; });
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
/* Selling works from a distance the way the shop does: 6 m from the
   hopper, one constant for nearHopper() and hubTarget() so the prompt
   pill and E agree. The hopper and the shop are ~14 m apart, so the two
   radii cannot overlap; the nearest-building rule still decides if they
   ever do. */
const HOPPER_RADIUS = 6.0;
function nearHopper() { return dist2d(player.pos.x, player.pos.z, hopperPos.x, hopperPos.z) < HOPPER_RADIUS; }
/* The shop is 3.9 x 3.5 m with a collider on all sides, so a tight radius
   forced the player up against the counter and made the back of the shop
   unreachable (the display table's run stands between). Six metres from
   the shop's centre reaches every face with room to spare, and the prompt
   below reads the same hubTarget(), so the pill and E agree. */
const TERMINAL_RADIUS = 6.0;
function nearTerminal() { return dist2d(player.pos.x, player.pos.z, terminalPos.x, terminalPos.z) < TERMINAL_RADIUS; }
/* Phase 2 hub: the two fronts are close, so E / tap / prompt all resolve
   to whichever building the player is actually nearest to. */
function hubTarget() {
  const dh = dist2d(player.pos.x, player.pos.z, hopperPos.x, hopperPos.z);
  const dt2 = dist2d(player.pos.x, player.pos.z, terminalPos.x, terminalPos.z);
  if (dh < HOPPER_RADIUS && dh <= dt2) return 'hopper';
  if (dt2 < TERMINAL_RADIUS) return 'terminal';
  if (dh < HOPPER_RADIUS) return 'hopper';
  return null;
}
function onLot(x, z) { return lotMask(x, z) > 0.5; }
/* B5: the ground under the crosshair, whatever it is — sand, asphalt,
   thin feather edge. The aiming ring rides this point so it never
   vanishes just because the surface is not diggable; aimField() below
   decides separately whether (and where) a dig actually lands. */
function aimGround() {
  const eye = new THREE.Vector3(player.pos.x, eyeY(), player.pos.z);
  const dir = new THREE.Vector3(0, 0, -1)
    .applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
  const reach = TOOLS[state.tool].reach;
  const hit = field.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, reach);
  if (!hit) return null;
  hit.eyeX = eye.x; hit.eyeZ = eye.z; hit.reach = reach;
  return hit;
}
/* Thinnest sand that still counts as sand under the bowl. The apron at the
   lot edge and the ring left around a hole are a few centimetres deep, so
   the old 0.12 / 0.06 depth gates refused spots the player could plainly
   see sand on. Any sand at all is diggable; dig() credits the weight it
   actually moved. */
const DIG_MIN_DEPTH = 0.001;
/* Is there any sand left under a dig disc of radius r centred on this aim? */
function discHasSand(hit, r) {
  const c = field.cell, r2 = r * r;
  const i0 = Math.max(1, Math.floor((hit.x - r - field.x0) / c));
  const i1 = Math.min(field.nx - 2, Math.ceil((hit.x + r - field.x0) / c));
  const j0 = Math.max(1, Math.floor((hit.z - r - field.z0) / c));
  const j1 = Math.min(field.nz - 2, Math.ceil((hit.z + r - field.z0) / c));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const k = j * field.nx + i;
      if (!field.canDig(i, j)) continue;
      const dx = field.x0 + i * c - hit.x, dz = field.z0 + j * c - hit.z;
      if (dx * dx + dz * dz >= r2) continue;
      if (field.top[k] - field.base[k] > DIG_MIN_DEPTH) return true;
    }
  }
  return false;
}
function aimField(groundOpt) {
  const hit = groundOpt || aimGround();
  if (!hit) return null;
  const tool = TOOLS[state.tool];
  // no digging through buildings or the fence: both are solid boxes
  const open = !segmentBlocked(hit.eyeX, hit.eyeZ, hit.x, hit.z);
  const direct = open && field.canDigAt(hit.x, hit.z) &&
    field.depthAt(hit.x, hit.z) > DIG_MIN_DEPTH;
  if (direct) {
    hit.diggable = true; hit.snapped = false;
    return hit;
  }
  /* Forgiving edge dig: aiming at the shallow skirt of a pile, or just
     off it on the asphalt, used to refuse the dig entirely — the centre
     had to sit on deep sand. Snap the bowl to the best nearby plot cell
     instead, but only a small step: at most 0.75 m from the crosshair,
     whatever the tool radius (a shovel used to jump ~1.8 m sideways, so
     the ring sat somewhere the player was not looking). Preferring
     close and deep, still inside reach and never through a solid. If
     no diggable sand lies inside that step, there is no dig: the dim
     ground ring stays exactly under the crosshair and the prompt says
     so. */
  const searchR = 0.75;
  const c = field.cell;
  const i0 = Math.max(1, Math.floor((hit.x - searchR - field.x0) / c));
  const i1 = Math.min(field.nx - 2, Math.ceil((hit.x + searchR - field.x0) / c));
  const j0 = Math.max(1, Math.floor((hit.z - searchR - field.z0) / c));
  const j1 = Math.min(field.nz - 2, Math.ceil((hit.z + searchR - field.z0) / c));
  let best = null, bestScore = Infinity;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const k = j * field.nx + i;
      if (!field.canDig(i, j)) continue;
      const depth = field.top[k] - field.base[k];
      if (depth <= DIG_MIN_DEPTH) continue;
      const x = field.x0 + i * c, z = field.z0 + j * c;
      const d = Math.hypot(x - hit.x, z - hit.z);
      if (d > searchR) continue;
      if (Math.hypot(x - hit.eyeX, z - hit.eyeZ) > hit.reach + 0.6) continue;
      if (segmentBlocked(hit.eyeX, hit.eyeZ, x, z)) continue;
      const score = d - Math.min(depth, 0.6) * 0.35;
      if (score < bestScore) { bestScore = score; best = { x, z }; }
    }
  }
  if (best) {
    return {
      x: best.x, z: best.z, y: field.height(best.x, best.z), t: hit.t,
      eyeX: hit.eyeX, eyeZ: hit.eyeZ, reach: hit.reach,
      diggable: true, snapped: true, aimX: hit.x, aimZ: hit.z
    };
  }
  /* Nothing under the crosshair and nothing to snap to, but the bowl still
     overlaps sand: the player is aiming at the middle of a hole he has
     already dug, with sand inside the ring. Dig where he is looking rather
     than refusing — field.dig only takes cells that hold sand, so the bowl
     skims the ring and credits exactly what it moved. */
  if (open && discHasSand(hit, tool.radius)) {
    hit.diggable = true; hit.snapped = false;
    return hit;
  }
  return null;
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
  // Wall panels are skipped: the last diggable heightfield line sits under
  // the wall centre, so treating the panel as a sight blocker made the
  // visible strip against its inner face impossible to aim at. Cells past
  // the wall line are still rejected by SandField.canDig, and buildings,
  // decor and the closed gate still block digging through them.
  for (const b of boxColliders) {
    if (b.kind === 'wall') continue;
    if (segmentHitsBox(x0, z0, dx, dz, b)) return true;
  }
  if (!gateOpen) {
    GATE_BOX.x = GATE.x; GATE_BOX.z = GATE.z; GATE_BOX.hx = GATE.half;
    if (segmentHitsBox(x0, z0, dx, dz, GATE_BOX)) return true;
  }
  return false;
}

let lastDigVariantAt = -10000;
let moundFillShown = 0, moundBounce = 0, fullPopT = 0, wasBagFull = false;
function scoopEvent(hit) {
  sfx.dig();
  const sandType = (typeof sandTypeAt === 'function') ? sandTypeAt(hit.x, hit.z) : null;
  const nowMs = performance.now();
  if (sandType && nowMs - lastDigVariantAt >= 140) {
    if (sandType.id === 'wadi' || sandType.id === 'bittern') { lastDigVariantAt = nowMs; sfx.digWet(); }
    else if (sandType.hardness >= 1.2) { lastDigVariantAt = nowMs; sfx.digRocky(); }
  }
  const toolDef = TOOLS[state.tool];
  spawnParticles(hit, toolDef.kind === 'vacuum' ? 6 : 14, toolDef.radius);
  moundBounce = 1.0; // lively settle bounce in the bowl on every scoop
  spawnPickupFloater(0.5);
  swing = 0; // tool swing arc starts
}
/* Continuous dig presentation (per-frame, called from dig()):
   - Vacuums pull sand into the nozzle & tank (spawnSuction).
   - Dig tools kick lively grains & clumps directly into the spoon/shovel
     bowl (spawnDigToTool) plus continuous soft dust puffs. */
let suctionAcc = 0, dustAcc = 0;
const _suctionTarget = new THREE.Vector3(), _catchTarget = new THREE.Vector3();
function toolCatchFx(hit, gained, dt) {
  if (!toolRig || !toolRig.built) return;
  const b = toolRig.built;
  const power = Math.min(2.2, Math.max(0.75, TOOLS[state.tool].rate / 5.5));
  if (toolRig.kind === 'vacuum') {
    if (b.nozzle) b.nozzle.getWorldPosition(_suctionTarget);
    else toolNozzleWorld(_suctionTarget);
    if (b.tank) b.tank.getWorldPosition(_catchTarget);
    else _catchTarget.copy(_suctionTarget);
    suctionAcc += dt * 28 * power;
    const ns = Math.floor(suctionAcc);
    if (ns > 0) {
      suctionAcc -= ns;
      if (typeof spawnSuction === 'function') {
        spawnSuction(hit, _suctionTarget, _catchTarget, ns, TOOLS[state.tool].radius);
      }
    }
  } else {
    if (typeof toolCatchWorld === 'function') toolCatchWorld(_catchTarget);
    else toolNozzleWorld(_catchTarget);
    suctionAcc += dt * 42 * Math.max(0.95, power);
    const ns = Math.floor(suctionAcc);
    if (ns > 0) {
      suctionAcc -= ns;
      if (typeof spawnDigToTool === 'function') {
        spawnDigToTool(hit, _catchTarget, ns, TOOLS[state.tool].radius);
      }
    }
    dustAcc += dt * 6.5;
    if (dustAcc >= 1) {
      dustAcc -= 1;
      if (typeof spawnParticles === 'function') spawnParticles(hit, 2, TOOLS[state.tool].radius);
    }
  }
}
const digBlockers = []; // box colliders near the current dig hit (reused)
function digCellBlocked(cx, cz) {
  for (const b of digBlockers) {
    if (b.kind === 'wall') continue; // clear right up to the fence line
    if (Math.abs(cx - b.x) <= b.hx + 0.05 && Math.abs(cz - b.z) <= b.hz + 0.05) return true;
  }
  return false;
}
let lastBagFullAt = -10000, lastBareDigAt = -10000;
function dig(dt, hitOpt) {
  if (state.loadKg >= bagCapacity()) {
    // Trying to dig on a full bag: soft double-thud warning, throttled so
    // holding the mouse cannot machine-gun it.
    const nowMs = performance.now();
    if (nowMs - lastBagFullAt > 2500) { lastBagFullAt = nowMs; sfx.bagFull(); }
    return;
  }
  const hit = hitOpt || aimField();
  if (!hit) return;
  const tool = TOOLS[state.tool];
  const roomKg = bagCapacity() - state.loadKg;
  const digMult = typeof skillDigRateMultiplier === 'function' ? skillDigRateMultiplier(hit) : 1;
  const vol = Math.min(tool.rate * digMult * dt, roomKg) / kgPerM3;
  // The dig bowl must not eat sand out from under a building/decor solid,
  // even when its centre is on the player's side of the line. Fence panels
  // are exempt (see digCellBlocked): canDig bounds the bowl to the yard, so
  // the strip against the wall can be cleared without touching outside sand.
  digBlockers.length = 0;
  for (const b of boxColliders) {
    if (Math.abs(hit.x - b.x) < b.hx + tool.radius && Math.abs(hit.z - b.z) < b.hz + tool.radius) digBlockers.push(b);
  }
  const takenVol = field.dig(hit.x, hit.z, tool.radius, vol, true,
    digBlockers.length ? digCellBlocked : null);
  if (takenVol <= 0) {
    // holding the button on bare soil: say so instead of nothing happening
    const nowMs = performance.now();
    if (nowMs - lastBareDigAt > 2500) { lastBareDigAt = nowMs; toast('Nothing but soil here — find a sand pile'); }
    return;
  }
  const gained = takenVol * kgPerM3;
  state.loadKg += gained;
  if (state.loadKg >= bagCapacity()) { // the scoop that fills the bag
    lastBagFullAt = performance.now();
    fullPopT = 1.0;
    sfx.bagFull();
    toast('Bag full! Sell at the SAND HUB hopper.');
  }
  state.totalRemoved += gained;
  toolCatchFx(hit, gained, dt);
  scoopAcc += gained;
  while (scoopAcc >= 0.5) { scoopAcc -= 0.5; scoopEvent(hit); }
  field.settle(2, 60000); // slump right away, budget-capped
  sandView.sync();
  checkTreasures(hit);
}

/* Buried treasures: digging the sand above a treasure down to its
   reveal depth UNCOVERS it (a visible model, world.js TreasureModels);
   it is never collected automatically. Walk up and press E (or tap
   COLLECT) to take it: money + XP, persisted in the save. */
const revealedTreasures = new Set();
function checkTreasures(hit) {
  if (!currentStage || !hit) return;
  for (const t of currentStage.treasures) {
    if (state.treasuresFound.includes(t.id) || revealedTreasures.has(t.id)) continue;
    if (dist2d(hit.x, hit.z, t.x, t.z) > TOOLS[state.tool].radius + 1.2) continue;
    if (field.depthAt(t.x, t.z) > t.revealDepth) continue;
    revealedTreasures.add(t.id);
    if (window.TreasureModels) TreasureModels.show(t);
    spawnGold(new THREE.Vector3(t.x, field.height(t.x, t.z) + 0.4, t.z), 18);
    toast('You uncovered a ' + t.label + '! ' +
      (isTouch ? 'Tap COLLECT' : 'Press E') + ' to collect it.', 4200);
    sfx.treasure('common');
  }
}
function nearRevealedTreasure() {
  if (!currentStage || !revealedTreasures.size) return null;
  let best = null, bestD = 2.8;
  for (const t of currentStage.treasures) {
    if (!revealedTreasures.has(t.id) || state.treasuresFound.includes(t.id)) continue;
    const d = dist2d(player.pos.x, player.pos.z, t.x, t.z);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}
function collectTreasure(t) {
  if (!t || state.treasuresFound.includes(t.id)) return false;
  revealedTreasures.delete(t.id);
  if (window.TreasureModels) TreasureModels.hide(t.id);
  state.treasuresFound.push(t.id);
  const treasureValue = typeof skillTreasureValue === 'function' ? skillTreasureValue(t.value) : t.value;
  state.money += treasureValue;
  addXp(t.xp);
  sfx.treasure(treasureValue >= 90 ? 'rare' : 'common');
  spawnGold(new THREE.Vector3(t.x, field.height(t.x, t.z) + 0.4, t.z), 26);
  toast((t.signature ? 'Stage treasure found: ' : 'Treasure collected: ') + t.label +
    '! +$' + formatMoneyWhole(treasureValue) +
    ' +' + t.xp.toLocaleString('en-US') + ' XP', t.signature ? 5200 : 3400);
  saveSoon();
  return true;
}

/* ---- Sell animation (Phase 2) ----
   Pressing sell settles the economy instantly (load emptied, cash + XP
   credited once, saved) so no save/quit/shop action mid-animation can lose
   or duplicate the sale; what animates over 0.8-2.0 s (scaled by how full
   the bag was) is the presentation: a ballistic sand stream from the bag
   to the hopper funnel, the bag counter draining, the money counter
   counting up, and the hand tool tipping over to pour. sellAnim guards
   against a duplicate sale while it runs (held E, double-tap SELL). */
let sellAnim = null; // {kg, cash, startMoney, t, dur, spawnAcc}
function sellProgress() { return sellAnim ? Math.min(1, sellAnim.t / sellAnim.dur) : 1; }
function sellEased() { const p = sellProgress(); return 1 - Math.pow(1 - p, 3); }
/* Bag load as displayed: real load plus the not-yet-poured remainder. */
function displayLoadKg() {
  return state.loadKg + (sellAnim ? sellAnim.kg * (1 - sellEased()) : 0);
}
function sellLoad() {
  if (sellAnim) return; // a sale is already pouring — never sell twice
  if (state.loadKg <= 0) { toast('Bag is empty — go dig first!'); sfx.denied(); return; }
  const kg = state.loadKg;
  const cash = kg * sellPrice() * (typeof skillSellCashMultiplier === 'function' ? skillSellCashMultiplier(kg) : 1);
  const startMoney = state.money;
  state.money += cash;
  stormState.sales++; /* first-storm gate: one sale done (Phase 4) */
  state.loadKg = 0;
  addXp(kg * XP_PER_KG);
  const fillFrac = Math.min(1, kg / bagCapacity());
  const baseSellDur = 0.8 + 1.2 * fillFrac;
  sellAnim = { kg, cash, startMoney, t: 0, dur: typeof skillUnloadDuration === 'function' ? skillUnloadDuration(baseSellDur) : baseSellDur, spawnAcc: 0 };
  displayedMoney = startMoney; // counter counts up from here in updateSellAnim
  if (kg >= BIG_SALE_KG) sfx.bigSell(); else sfx.sell();
  if (typeof hubFx !== 'undefined' && hubFx.onSell) hubFx.onSell(kg, cash);
  saveSoon();
}
const _sellFrom = new THREE.Vector3();
function updateSellAnim(dt) {
  if (!sellAnim) return;
  sellAnim.t += dt;
  const p = sellProgress();
  // sand stream: from the tool nozzle (vacuums pour out of the nozzle tip)
  // or from in front of the player (the bag) into the funnel mouth
  const envelope = Math.max(0, Math.min(1, p / 0.12, (1 - p) / 0.12));
  sellAnim.spawnAcc += dt * 120 * envelope;
  const n = Math.floor(sellAnim.spawnAcc);
  if (n > 0) {
    sellAnim.spawnAcc -= n;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const from = _sellFrom;
    if (toolRig && toolRig.kind === 'vacuum' && toolRig.built && toolRig.built.nozzle) {
      toolNozzleWorld(from);
    } else if (typeof toolPourEdgeWorld === 'function' && toolPourEdgeWorld(from)) {
      // dig tools pour off their own blade rim, not from a point in mid-air
    } else {
      from.set(player.pos.x + fx * 0.45, eyeY() - 0.55, player.pos.z + fz * 0.45);
    }
    const to = new THREE.Vector3(
      hopperPos.x + (Math.random() - 0.5) * 0.7, 3.55,
      hopperPos.z + (Math.random() - 0.5) * 0.7);
    spawnSandStream(from, to, n);
  }
  displayedMoney = sellAnim.startMoney + sellAnim.cash * sellEased();
  if (typeof sellFxTick === 'function') sellFxTick(sellAnim); // B2: counting numbers + SELLING above the funnel (js/sand.js)
  if (p >= 1) {
    const cash = sellAnim.cash, kg = sellAnim.kg;
    sellAnim = null;
    displayedMoney = state.money;
    spawnGold(new THREE.Vector3(hopperPos.x, 2.2, hopperPos.z + 1.7), 22);
    spawnFloater('+$' + cash.toFixed(2), 'big');
    shakeT = Math.max(shakeT, 0.4);
    toast('Sold ' + kg.toFixed(2) + ' kg for $' + cash.toFixed(2));
  }
}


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

/* ---------------- Stage completion (85% of removable sand) ----------------
   Balance note: moving completion from 95% to 85% removes the slowest
   tail of every stage. The two site fees drop by $3,000 total and
   contracts now renew, offsetting the sand income a player skips by
   moving on at 85%; the remaining sand stays diggable for anyone
   chasing the full catalog. */
/* The arrow points at a completed stage's gate whether it stands open
   or still needs its site fee paid (STAGES-3-4 2.6.4). */
function syncGateArrow() {
  /* The final stage has no next gate to point at: never show the arrow
     there, even for an old save that completed it before this fix. */
  if (gateArrow) gateArrow.visible = !!state.stageComplete &&
    !!currentStage && !!nextStageOf(currentStage);
}
function openGate(instant) {
  gateOpen = true;
  if (instant) {
    gateAnim = 1;
    if (gateBarrier) gateBarrier.position.y = -0.3;
    if (gateBarrierMat) gateBarrierMat.opacity = 0;
  }
  syncGateArrow();
  if (gateBarrierMat) gateBarrierMat.color.set(0x4ade80);
}
function closeGate() {
  gateOpen = false; gateAnim = 0;
  if (gateBarrier) gateBarrier.position.y = 1.7;
  if (gateBarrierMat) { gateBarrierMat.opacity = 0.55; gateBarrierMat.color.set(0xf59e0b); }
  syncGateArrow();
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
  if (sandView.setCrust) sandView.setCrust(stage.palette.crust || null, stage.palette.crustK || 0);
  if (sandView.uniforms.uSparkle)
    sandView.uniforms.uSparkle.value = stage.palette.sparkle != null ? stage.palette.sparkle : 1;
  if (sandView.setZones) sandView.setZones(stage);
  scene.add(sandView.mesh);
  scene.background.set(stage.palette.skyHaze || stage.palette.skyHorizon || stage.palette.sky);
  if (scene.fog) scene.fog.color.set(stage.palette.skyHaze || stage.palette.skyHorizon || stage.palette.sky);
  if (typeof applyBackdropPalette === 'function') applyBackdropPalette(stage);
  if (gateGroup) gateGroup.position.set(GATE.x, 0, GATE.z);
  updateGateSign();
  buildDecorations(stage);
  if (opts.restoreData) restoreField(opts.restoreData);
  sandView.syncAll();
  if (state.stageComplete && nextStageOf(stage) && !feeGatePending()) openGate(true); else closeGate();
  finalShown = false;
  player.pos.set(stage.spawn.x, 0, stage.spawn.z);
  player.yaw = 0; player.pitch = 0;
  forceCalm(); /* a stage change never inherits a half-finished storm */
  stormState.suppressLeft = stormDur(90);
  refreshProgress();
  updateHUD();
}
function updateGateSign() {
  if (!currentStage) return;
  const next = nextStageOf(currentStage);
  if (gateSign) {
    const label = next ? next.name : 'FINAL STAGE';
    gateSign.material.map = signTexture(label, '#111827', '#facc15');
    gateSign.material.needsUpdate = true;
  }
  /* Fee plate (STAGES-3-4 1.4): world.js creates gateFeeSign, core writes it. */
  if (typeof gateFeeSign !== 'undefined' && gateFeeSign) {
    const fee = stageEntryFee(next);
    gateFeeSign.visible = fee > 0;
    if (fee > 0 && typeof plateTexture === 'function') {
      gateFeeSign.material.map = plateTexture('SITE FEE', '#111827', '#ffd94d', fmtMoney(fee));
      gateFeeSign.material.needsUpdate = true;
    }
  }
}
/* Panel shown when walking through the gate into a freshly loaded stage. */
function showStageIntro(stage) {
  const n = STAGES.indexOf(stage) + 1;
  const left = stage.treasures.filter(t => !state.treasuresFound.includes(t.id)).length;
  $('stage2-title-a').textContent = 'STAGE ' + n;
  $('stage2-title-b').textContent = stage.name;
  $('stage2-tagline').textContent = 'New sand, new price: $' + stage.sellPrice.toFixed(2) + ' per kg.';
  $('stage2-line1').innerHTML = (stage.signature
    ? '<b>Stage goal:</b> ' + stage.signature.goal + ' '
    : '') + '<b>' + left + ' treasures</b> are buried in these mounds — dig deep to find them.';
  $('stage2-line2').innerHTML = 'Your money, tools, bags and skills came with you. Clear <b>' +
    stage.completion.pct + '%</b> ' +
    (nextStageOf(stage) ? 'to open the next gate.' : 'to finish the desert.');
  $('stage2-continue-btn').textContent = 'START DIGGING';
  paused = true;
  $('stage2-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
/* Legacy final panel, kept for any caller that still asks for it. */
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
  const next = nextStageOf(currentStage);
  if (!next || feeGatePending()) closeGate(); else openGate(false);
  sfx.goalComplete(); sfx.areaUnlock();
  $('stage-tagline').textContent = 'You cleared ' + currentStage.completion.pct + '% of the ' + currentStage.name + '.';
  $('stage-time').textContent = fmtTime(state.playSeconds + (started ? (Date.now() - playStartTs) / 1000 : 0));
  $('stage-sand').textContent = cachedProgress.removedKg.toFixed(0) + ' kg';
  $('stage-reward').textContent = '$' + formatMoneyWhole(bonusMoney) + ' + ' + bonusXp.toLocaleString('en-US') + ' XP';
  $('stage-title').innerHTML = next ? 'STAGE<br><span>COMPLETE!</span>'
    : 'DESERT<br><span>CLEARED!</span>';
  $('stage-continue-btn').textContent = next ? 'CONTINUE' : 'KEEP DIGGING';
  $('stage-next-hint').innerHTML = next
    ? (stageEntryFee(next) > 0
      ? 'The gate to the north needs a <b>' + fmtMoney(stageEntryFee(next)) + ' site fee</b>. Pay it at the gate.'
      : 'The gate to the north is open — <b>' + next.name + '</b> awaits. Follow the <b>golden arrow</b>.')
    : 'That was the final stage. Your progress is saved — keep digging for treasure, contracts and the last of the sand.';
  paused = true;
  $('stage-screen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  saveGame();
}


/* ---------------- Game loop ---------------- */
const clock = new THREE.Clock();
let fpsAcc = 0, fpsFrames = 0, fpsAvg = 60, lastFpsCheck = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  try { updateStorm(dt); } catch (e) { forceCalm(); } /* self-healing (s.1.6) */
  if (typeof updateSkillRuntime === 'function') updateSkillRuntime(dt);
  if (typeof updateAlertMarkers === 'function') updateAlertMarkers(performance.now() * 0.001);
  if (typeof tickContractsLive === 'function') tickContractsLive(dt);
  if (!started || paused || shopOpen) {
    // Living menu / story intro camera over the real yard (menu.js).
    if (!started && window.MenuIntro) MenuIntro.updateCamera(dt);
    if (handTool) handTool.visible = started;
    // contracts board is open while paused: its live refresh rides this
    // loop (throttled in world.js), never an interval timer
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
    else if (fpsAvg > 55 && !postFX.bloomOn && !isTouch &&
             !(window.GameSettings && window.GameSettings.quality === 'low')) {
      // auto-recovery must not override a Low quality choice (settings.js)
      postFX.bloomOn = true; postFX.compMat.uniforms.uBloomStrength.value = 0.38;
    }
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
    const move = typeof skillMovementSpeed === 'function'
      ? skillMovementSpeed(dt, !!keys['shift'], true)
      : { speed: 4.4 * (keys['shift'] ? 1.7 : 1), sprinting: !!keys['shift'] };
    const sprint = move.sprinting ? 1.7 : 1;
    const speed = move.speed;
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    const mx = (-sin * fwd + cos * str) * speed * dt;
    const mz = (-cos * fwd - sin * str) * speed * dt;
    player.pos.x += mx; player.pos.z += mz;
    player.walkTime += dt * (sprint > 1 ? 11 : 8);
    // footsteps, surface-matched (sand vs asphalt)
    stepAcc += dt * (sprint > 1 ? 3.1 : 2.2);
    if (stepAcc > 1 && player.grounded) {
      stepAcc = 0;
      if (onLot(player.pos.x, player.pos.z)) sfx.stepHard(); else sfx.stepSand();
    }
  }
  if (!player.moving && typeof skillMovementSpeed === 'function') {
    skillMovementSpeed(dt, false, false);
  }
  // bounds + colliders
  clampWalkBounds();
  for (const c of colliders) {
    if (c.r <= 0) continue;
    const d = dist2d(player.pos.x, player.pos.z, c.x, c.z);
    if (d < c.r && d > 0.001) {
      const push = (c.r - d);
      player.pos.x += (player.pos.x - c.x) / d * push;
      player.pos.z += (player.pos.z - c.z) / d * push;
    }
  }
  // rectangular colliders: fence panels, buildings, closed gate span.
  // B1: resolved at every jump height, so a hop can never clear the
  // fence or a building — jumping is vertical only, on sand and asphalt.
  resolveBoxColliders();
  clampWalkBounds();
  // B1 jump (Space / touch JUMP): simple ballistic hop over groundY.
  // Landing sets no shakeT and bob is grounded-only: no camera shake.
  // Edge-triggered: holding Space (or touch JUMP) never re-jumps on
  // landing; each hop needs a fresh press after releasing the key.
  if (keys[' '] && !player.jumpHeld) {
    player.jumpHeld = true;
    if (player.grounded) { player.vy = JUMP_V; player.grounded = false; }
  } else if (!keys[' ']) player.jumpHeld = false;
  if (!player.grounded) {
    player.vy -= JUMP_GRAV * dt;
    player.jumpY += player.vy * dt;
    if (player.jumpY <= 0) { player.jumpY = 0; player.vy = 0; player.grounded = true; }
  }
  const bob = (player.moving && player.grounded) ? Math.sin(player.walkTime) * 0.045 : 0;
  if (shakeT > 0) shakeT = Math.max(0, shakeT - dt);
  const shX = shakeT > 0 ? (Math.random() - 0.5) * 0.02 * shakeT : 0;
  const shY = shakeT > 0 ? (Math.random() - 0.5) * 0.02 * shakeT : 0;
  camera.position.set(player.pos.x, groundY(player.pos.x, player.pos.z) + 1.7 + bob + player.jumpY, player.pos.z);
  camera.rotation.set(player.pitch + shY, player.yaw + shX, 0);
  // sun follows the player so the shadow frustum stays fitted
  if (sun) {
    sun.position.set(player.pos.x + 32, 26, player.pos.z + 14);
    sun.target.position.set(player.pos.x, 0, player.pos.z);
    sun.target.updateMatrixWorld();
  }

  // aiming (once per frame, reused for digging, tool anim, prompt, ring)
  const ground = aimGround();
  const hit = aimField(ground);
  const full = state.loadKg >= bagCapacity();
  /* The orange ring is a promise: it appears only where digging will
     actually work right now. Non-diggable ground, the horizon, and a
     full bag all hide it instead of showing a misleading dim ring. */
  if (hit && !full) {
    sandView.setRing(hit.x, hit.z, hit.y, TOOLS[state.tool].radius, 1, 'dig');
  } else {
    sandView.setRing(0, 0, 0, 0, 0, 'ground');
  }

  // floating tool: walk bob + digging dip + swing arc; bowl fills with load
  if (handTool) {
    if (swing < 1) swing = Math.min(1, swing + dt / 0.45);
    const digging = digHeld && hit;
    const vac = !!(toolRig && toolRig.kind === 'vacuum');
    // dig tools run the scoop cycle; vacuums keep their hum and rattle
    const scoopWant = (!vac && digging) ? 1 : 0;
    scoopBlend = Math.max(0, Math.min(1, scoopBlend + (scoopWant ? dt : -dt) / 0.15));
    if (scoopWant) scoopPhase = (scoopPhase + dt) % SCOOP_PERIOD;
    const sc = scoopBlend * scoopBlend * (3 - 2 * scoopBlend);
    const sp = scoopPose(scoopPhase, _scoopOut);
    const swingDip = vac ? Math.sin(swing * Math.PI) : 0; // the dig swing is the scoop now
    const dip = (vac && digging) ? (0.5 + 0.5 * Math.sin(performance.now() * 0.02)) : 0;
    const vib = (vac && digging) ? Math.sin(performance.now() * 0.055) : 0;
    const dive = vac ? 0.35 : 1;
    const walkBob = player.moving ? Math.sin(player.walkTime) * 0.012 : 0;
    const idle = Math.sin(performance.now() * 0.0016) * 0.004;
    const pourP = sellProgress();
    const pour = sellAnim ? Math.max(0, Math.min(1, pourP / 0.15, (1 - pourP) / 0.15)) : 0;
    // the squash rides the push phase on dig tools, the swing arc on vacuums
    const pushAmt = Math.max(0, Math.min(1, -sp.pitch / 0.82));
    const vibDig = (!vac && digging) ? Math.sin(performance.now() * 0.048) * pushAmt : 0;
    const squash = 1 - 0.1 * swingDip - 0.09 * sc * pushAmt;
    const toolScale = (TOOLS[state.tool] && TOOLS[state.tool].modelScale) || 0.78;
    const over = Math.max(0, toolScale - 0.78);
    if (fullPopT > 0) fullPopT = Math.max(0, fullPopT - dt * 2.2);
    const fullPop = Math.sin(fullPopT * Math.PI) * 0.04;
    handTool.position.set(0.34 - over * 0.14 - pour * 0.02 + vib * 0.004 + vibDig * 0.005,
      -0.27 + over * 0.14 + walkBob + idle - (dip * 0.05 + swingDip * 0.06) * dive
        + sp.up * sc - pour * 0.15 + vib * 0.003 + fullPop,
      -0.72 - over * 0.85 - dip * 0.04 * dive - swingDip * 0.05
        - sp.fwd * sc - pour * 0.05);
    handTool.rotation.set(0.40 - over * 0.10 + dip * 0.3 * dive + swingDip * 0.4
      + sp.pitch * sc + vib * 0.012 + vibDig * 0.03,
      vib * 0.01 + pour * POUR_ROLL_Y,
      -0.28 + over * 0.18 + sp.roll * sc + vib * 0.008);
    handTool.scale.set(toolScale, toolScale * squash, toolScale);
    const rawFill = Math.max(0, Math.min(1, displayLoadKg() / bagCapacity()));
    const isFullNow = rawFill >= 0.99;
    if (isFullNow && !wasBagFull) fullPopT = 1.0;
    wasBagFull = isFullNow;
    if (sandMound) {
      moundFillShown += (rawFill - moundFillShown) * Math.min(1, dt * 11);
      if (moundBounce > 0) moundBounce = Math.max(0, moundBounce - dt * 4.5);
      const bounceK = Math.sin(moundBounce * Math.PI) * 0.14;
      const fullPulse = isFullNow ? (0.5 + 0.5 * Math.sin(performance.now() * 0.007)) : 0;
      sandMound.visible = moundFillShown > 0.05;
      const ms = 0.38 + moundFillShown * 0.82 + bounceK + fullPop * 1.4 + fullPulse * 0.04;
      const b = sandMound.userData.baseScale || [1, 0.45, 1.25];
      sandMound.scale.set(b[0] * ms, b[1] * (0.52 + moundFillShown * 0.78 + bounceK * 1.3 + fullPulse * 0.06), b[2] * ms);
      if (sandMound.userData.mats) {
        const glow = isFullNow ? (0.14 + fullPulse * 0.24) : (moundBounce * 0.12);
        for (const m of sandMound.userData.mats) m.emissiveIntensity = glow;
      }
    }
    if (vac && toolRig) {
      // vacuum life: tank fills with the load, rotors spin faster while
      // digging, emissive accents pulse, and the suction cone fades in
      const built = toolRig.built;
      const fill = Math.max(0, Math.min(1, displayLoadKg() / bagCapacity()));
      toolRig.fillShown += (fill - toolRig.fillShown) * Math.min(1, dt * 7);
      setToolFill(built, toolRig.fillShown);
      const spinRate = 0.35 + (digging ? 1.4 : 0);
      for (const sp of built.spinners) sp.o.rotation.y += dt * sp.s * spinRate;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.004);
      for (const gl of built.glows) {
        gl.mat.emissiveIntensity = gl.base *
          (0.58 + toolRig.fillShown * 0.7 + pulse * 0.28 + (digging ? 0.5 : 0));
      }
      if (built.suction) {
        toolRig.suctionVis += ((digging ? 1 : 0) - toolRig.suctionVis) * Math.min(1, dt * 12);
        const sv = toolRig.suctionVis;
        built.suction.group.visible = sv > 0.02;
        if (built.suction.group.visible) {
          const flick = 0.82 + 0.18 * Math.sin(performance.now() * 0.02);
          built.suction.coneMat.opacity = 0.26 * sv * flick;
          built.suction.ringMat.opacity = 0.75 * sv;
          built.suction.ring.scale.setScalar(1 + 0.18 * sv + 0.08 * Math.sin(performance.now() * 0.012));
        }
      }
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
      sfx.areaUnlock();
      loadStage(next);
      showStageIntro(next);
      saveGame();
    }
  }

  // context prompt + crosshair
  crosshair.classList.toggle('dig', !!hit && !full);
  const hubT = hubTarget();
  const contractsPrompt = typeof contractsPromptHtml === 'function'
    ? contractsPromptHtml() : '';
  const feePrompt = gateFeePromptHtml();
  const cannotDigPrompt = digHeld && (!hit || full)
    ? (full
      ? 'Cannot dig — bag full. Sell at the <b>SAND HUB</b> hopper.'
      : 'Cannot dig here — aim at a sand pile within reach.')
    : '';
  if (sellAnim) {
    setPrompt('Selling ' + sellAnim.kg.toFixed(2) + ' kg…');
  } else if (cannotDigPrompt) {
    /* While the player is actively trying to dig, the reason it is not
       working outranks sell/shop/fee/contracts prompts. */
    setPrompt(cannotDigPrompt);
  } else if (nearRevealedTreasure()) {
    const t = nearRevealedTreasure();
    setPrompt((isTouch ? 'Tap <b>COLLECT</b>' : 'Press <b>E</b>') +
      ' to collect the <b>' + t.label + '</b>');
  } else if (feePrompt) {
    setPrompt(feePrompt); // before the full-bag branch: a full bag never hides the fee
  } else if (hubT === 'hopper') {
    setPrompt(state.loadKg > 0
      ? (isTouch ? 'Tap <b>SELL</b> to sell ' : 'Press <b>E</b> to sell ') + state.loadKg.toFixed(2) + ' kg — <b>$' + formatMoneyValue(state.loadKg * sellPrice()) + '</b>'
      : 'Bag is empty — go dig some sand!');
  } else if (hubT === 'terminal') {
    setPrompt(isTouch ? 'Tap <b>SHOP</b> to open the <b>Desert Supply</b> stall' : 'Press <b>E</b> to open the <b>Desert Supply</b> stall');
  } else if (full) {
    // Bag full outranks the contracts board: it is what blocks the player.
    setPrompt('Bag full! Walk to the <b>SAND HUB</b> hopper to sell.');
  } else if (contractsPrompt) {
    setPrompt(contractsPrompt); // contracts board (world.js), same pill
  } else if (hit) {
    setPrompt(isTouch ? 'Hold <b>DIG</b> to dig' : 'Hold <b>mouse</b> to dig');
  } else if (ground) {
    setPrompt('Cannot dig here — aim at a sand pile within reach.');
  } else if (onLot(player.pos.x, player.pos.z)) {
    setPrompt('Walk to the sand piles at the lot edge to dig');
  } else {
    setPrompt('');
  }
  // touch action buttons — touch devices only, never on desktop
  if (isTouch) {
    if (sellAnim) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SELLING…';
      $('btn-shop').style.display = 'none';
    } else if (nearRevealedTreasure()) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'COLLECT';
      $('btn-shop').style.display = 'none';
    } else if (hubT === 'hopper') {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SELL';
      $('btn-shop').style.display = 'none';
    } else if (hubT === 'terminal') {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'SHOP';
      $('btn-shop').style.display = 'none';
    } else if (feePrompt) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'ENTER';
      $('btn-shop').style.display = 'none';
    } else if (contractsPrompt) {
      $('btn-act').style.display = 'flex'; $('btn-act').textContent = 'CONTRACTS';
      $('btn-shop').style.display = 'none';
    } else {
      $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
    }
  } else {
    $('btn-act').style.display = 'none'; $('btn-shop').style.display = 'none';
  }

  // sell animation drives the money counter while it runs
  updateSellAnim(dt);
  if (!sellAnim) {
    // money counter ticks up toward the real value
    displayedMoney += (state.money - displayedMoney) * Math.min(1, dt * 6);
    if (Math.abs(state.money - displayedMoney) < 0.01) displayedMoney = state.money;
  }

  updateParticles(dt);
  if (typeof updateHub === 'function') updateHub();
  updateHUD();
  if (sandView) sandView.uniforms.uTime.value = performance.now() * 0.001;
  if (postFX) postFX.render(scene, camera);
  else renderer.render(scene, camera);
}

/* ---------------- Flow: start / pause ---------------- */
function startGame() {
  if (!bootDone) return; // never start on DEFAULT_STATE before boot() loads the save
  started = true;
  document.body.classList.add('in-game');
  if (window.MenuIntro) MenuIntro.forceEnd();
  if (handTool) handTool.visible = true;
  document.body.classList.remove('paused'); paused = false;
  pauseScreenUp = false; pausedAt = 0;
  player.jumpY = 0; player.vy = 0; player.grounded = true; player.jumpHeld = false;
  playStartTs = Date.now();
  $('start-screen').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  hud.classList.add('on');
  AudioSys.init();
  /* B10 PLAY: menu -> main crossfade (main full in 500 ms, menu
     silent by 800 ms). loadMusic first so a still-unloaded main bed
     starts fetching at the click; a missing file downgrades to
     wind-only without blocking the start. */
  AudioSys.initMusic();
  AudioSys.loadMusic('main');
  AudioSys.setMusicMode('main');
  AudioSys.startWind();
  lockPointer();
  updateHUD();
  updateMuteBtn();
  clock.getDelta();
  toast('Dig a sand pile — hold mouse to dig');
}
function showPause() {
  if (!started || overlayOpen() || pauseScreenUp) return;
  paused = true;
  document.body.classList.add('paused');
  if (window.__disarmReset) window.__disarmReset();
  if (document.pointerLockElement) document.exitPointerLock();
  pauseScreenUp = true;
  if (typeof AudioSys !== 'undefined') AudioSys.duckMusic(true, 'pause'); // B10
  pausedAt = Date.now();
  saveGame();
  $('pause-screen').classList.remove('hidden');
}
function resumeGame() {
  paused = false;
  document.body.classList.remove('paused');
  pauseScreenUp = false;
  // B1: shift the play clock by the paused span so playSeconds (and the
  // stage timer) resume from the paused moment; position, jump state
  // and every dt timer were frozen by animate()'s paused return.
  if (pausedAt) { playStartTs += Date.now() - pausedAt; pausedAt = 0; }
  else playStartTs = Date.now();
  $('pause-screen').classList.add('hidden');
  AudioSys.duckMusic(false, 'pause'); // B10: back up, no restart
  AudioSys.startWind();
  lockPointer();
  clock.getDelta();
}
/* Quit to the living main menu: progress is saved first, the yard
   keeps its state, CONTINUE appears if there is progress to resume. */
function quitToMenu() {
  saveGame();
  started = false; paused = false; pauseScreenUp = false; digHeld = false;
  document.body.classList.remove('in-game', 'paused');
  $('pause-screen').classList.add('hidden');
  const howto = $('pause-howto'); if (howto) howto.classList.remove('on');
  hud.classList.remove('on');
  $('start-screen').classList.remove('hidden');
  if (rawSaveExists && saveHasProgress()) {
    $('continue-info').textContent = 'Level ' + state.level + ' \u00b7 $' + formatMoneyValue(state.money);
    $('continue-btn').style.display = '';
  }
  if (document.pointerLockElement) document.exitPointerLock();
  if (typeof AudioSys !== 'undefined') {
    AudioSys.duckMusic(false, 'pause');
    AudioSys.loadMusic('menu'); AudioSys.setMusicMode('menu');
  }
  updateHUD();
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
  await SaveStore.remove('intro.v1'); // fresh start replays the story intro
  if (window.MenuIntro && MenuIntro.resetSeen) MenuIntro.resetSeen();
  rawSaveExists = false;
  state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  revealedTreasures.clear(); if (window.TreasureModels) TreasureModels.clear();
  loadStage(STAGES[0]); // fresh first stage: field, gate, spawn, HUD
  buildHandTool();
  loadNote = '';
  displayedMoney = 0;
  scoopAcc = 0; suctionAcc = 0; swing = 1; shakeT = 0; sellAnim = null;
  stormReset();
  refreshProgress();
  updateHUD();
}


/* ---------------- Boot ---------------- */
async function boot() {
  bootDone = false;
  setStartButtonsLocked(true);
  try {
    currentStage = STAGES[0];
    GATE = { x: currentStage.gate.x, z: currentStage.gate.z, half: currentStage.gate.half };
    WORLD_BOUND_X = currentStage.bounds.worldBoundX;
    WORLD_BOUND_Z = currentStage.bounds.worldBoundZ;
    field = buildField(currentStage);
    kgPerM3 = currentStage.totalSandKg / field.plotStart;
    initScene();
    updateGateSign();
    isTouch = detectTouch(); // re-read now CgSdk (if any) has loaded, before wiring touch UI
    initTouch();
    rawSaveExists = (await SaveStore.get('save.v2')) !== null || (await SaveStore.get('save.v1')) !== null;
    if (typeof loadContracts === 'function') await loadContracts();
    const hasSave = await loadGame();
    if (hasSave) {
      sandView.syncAll();
      buildHandTool();
      if (saveHasProgress()) {
        $('continue-btn').style.display = 'inline-block';
        $('continue-info').textContent = 'Level ' + state.level + ' · $' + formatMoneyValue(state.money);
      }
    }
    /* Same guard loadStage uses: a completed stage only opens its gate when
       a next stage exists. Without it a reload of a cleared Glass Flats save
       reopened the final gate onto nothing (no next stage, no panel). */
    if (state.stageComplete && nextStageOf(currentStage) && !feeGatePending()) openGate(true);
    else if (feeGatePending() || !nextStageOf(currentStage)) closeGate();
    syncGateArrow();
    refreshProgress();
    displayedMoney = state.money;
    updateHUD();
    updateMuteBtn();
    if (loadNote) $('loading-note').textContent = loadNote;
    /* B10: after the save has loaded, build the music beds in idle
       time and fetch only the menu track, so first paint is never
       delayed and no other bed is requested before the start screen.
       setMusicMode('menu') only sounds after the first gesture. */
    const startMenuMusic = () => {
      if (typeof AudioSys === 'undefined' || started) return;
      AudioSys.initMusic();
      AudioSys.loadMusic('menu');
      AudioSys.setMusicMode('menu');
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(startMenuMusic, { timeout: 2000 });
    } else {
      setTimeout(startMenuMusic, 800);
    }
    animate();
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
    window.__DS = {
      version: '0.6-phase2-hub',
      get state() { return state; },
      get started() { return started; },
      get paused() { return paused; },
      get jump() { return { y: player.jumpY, vy: player.vy, grounded: player.grounded }; },
      togglePause: () => { if (pauseScreenUp) resumeGame(); else showPause(); },
      get isTouch() { return isTouch; },
      get pointerLocked() { return pointerLocked; },
      get dragging() { return dragging; },
      get playerPos() { return { x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, groundY: groundY(player.pos.x, player.pos.z) }; },
      get digHeld() { return digHeld; },
      get kgPerM3() { return kgPerM3; },
      aim: () => { const g = aimGround(); const h = aimField(g); return h ? { x: h.x, y: h.y, z: h.z, t: h.t, depth: field.depthAt(h.x, h.z), snapped: !!h.snapped, aimX: h.aimX, aimZ: h.aimZ } : (g ? { x: g.x, y: g.y, z: g.z, t: g.t, depth: field.depthAt(g.x, g.z), diggable: false } : null); },
      start: startGame,
      teleport: (x, z) => { player.pos.x = x; player.pos.z = z; },
      lookAt: (x, z) => { player.yaw = Math.atan2(-(x - player.pos.x), -(z - player.pos.z)); player.pitch = -0.1; },
      look: (dx, dy) => applyLook(dx, dy),
      setLocked: v => { pointerLocked = v; },
      unlock: () => { hadLock = false; if (document.pointerLockElement) document.exitPointerLock(); },
      setDig: v => { digHeld = v; },
      sell: sellLoad,
      get selling() { return !!sellAnim; },
      get sellProgress() { return sellProgress(); },
      get displayLoadKg() { return displayLoadKg(); },
      get displayedMoney() { return displayedMoney; },
      buy: id => buyItem(id, TOOLS[id] ? 'tool' : 'bag'),
      grant: n => { state.money += n; updateHUD(); },
      heightAt: (x, z) => field.height(x, z),
      depthAt: (x, z) => field.depthAt(x, z),
      fieldStats: () => ({ plotStart: field.plotStart, coreStart: field.coreStart, kgPerM3 }),
      gateInfo: () => ({ fee: stageEntryFee(nextStageOf(currentStage)), due: gateFeeDue(), open: gateOpen }),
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
      hub: () => ({ hopper: { x: hopperPos.x, z: hopperPos.z }, terminal: { x: terminalPos.x, z: terminalPos.z },
        target: hubTarget(), scaleText: hubState.scaleText, lampOn: hubState.lampOn,
        mouth: { x: hubFx.hopperMouth.x, y: hubFx.hopperMouth.y, z: hubFx.hopperMouth.z } }),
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
      get loadNote() { return loadNote; },
      storm: {
        get phase() { return stormState.phase; },
        get t() { return stormState.t; },
        get phaseT() { return stormState.phaseT; },
        get intensity() { return stormState.intensity; },
        get timeToNext() { return stormState.phase === 'calm' ? Math.max(0, stormState.nextAt - stormState.clock) : 0; },
        force: name => stormForce(name)
      }
    };
    }
    bootDone = true;
    setStartButtonsLocked(false);
  } catch (err) {
    $('loading-note').textContent = 'Failed to start WebGL: ' + err.message;
    console.error(err);
  }
}
