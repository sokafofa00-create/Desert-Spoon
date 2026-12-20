/* Desert Spoon — ads: the CrazyGames rewarded and midgame ad hooks.
   Loaded after js/cg.js and js/cgsdk.js, before js/core.js.

   THIS FILE DECIDES NO PLACEMENT. Nothing in the game calls CgAds yet:
   there is no ad button, no ad timer and no ad on any screen. What it
   gives a caller is one clean, documented function per ad type that
   already obeys the CrazyGames ad requirements (requirements/ads) and
   the design in docs/CRAZYGAMES-SDK.md section 8.

   Where it would be wired, when Ahmed decides (docs/CRAZYGAMES-SDK.md
   §8.2 and §8.5, both still open):
     - midgame:  the stage-complete card's CONTINUE handler, so the ad
                 runs after the player has read the reward.
     - rewarded: a button on the stage-complete card, with a same-size
                 non-ad alternative next to it.
   Both call sites live in js/skills.js (the #stage-continue-btn wiring),
   which is why nothing here has to change when placement is decided.

   Usage:
     const r = await CgAds.rewarded({ key: 'stage:' + currentStage.id });
     if (r.status === 'rewarded') { pay the reward }
     // 'skipped'  -> a gate said no; r.reason says which. Show nothing.
     // 'error'    -> the ad failed (r.code). Pay nothing, continue.

     const m = await CgAds.midgame();   // resolves when the game may continue
     // status is 'finished', 'skipped' or 'error'; every one of them means
     // "carry on", exactly like the requirements ask.

   What the hook does for the caller, in this order:
     - checks the gates below; a refused request resolves immediately and
       never touches the SDK;
     - blocks the UI (a click-proof overlay) for the whole request;
     - pauses the sim if the game is running, and restores that state;
     - mutes through AudioSys.platformMuted on adStarted, never on
       request, and unmutes on adFinished and adError;
     - treats every adError code as "continue": adsDisabled, unfilled,
       adblock, adCooldown, other. After one adsDisabled (Basic Launch,
       Kids mode, offline) no ad is requested again this session, so no ad
       UI can be shown that would do nothing.
   Never paid: a reward on anything but adFinished.
*/
'use strict';

const CgAds = (() => {
  // docs/CRAZYGAMES-SDK.md §8.3. Play time is the game's own measure
  // (state.playSeconds plus the live run), so time spent on a menu does
  // not count.
  const GATES = {
    MIDGAME_MIN_SESSION_MS: 300000,
    MIDGAME_MIN_GAP_MS: 300000,
    MIDGAME_MAX_PER_SESSION: 6,
    REWARDED_MIN_SESSION_MS: 300000,
    REWARDED_MIN_GAP_MS: 600000,
    REWARDED_MAX_PER_SESSION: 3,
    REWARDED_MAX_PER_KEY: 1,
    STORM_CLEAR_S: 60
  };

  let adsOffForSession = false;
  let midgameCount = 0, rewardedCount = 0;
  let lastMidgameAt = 0, lastRewardedAt = 0;
  const rewardedKeys = Object.create(null);
  let busy = false;
  let simWasPaused = null, simFrozenAt = 0;

  function sdk() {
    try { return (typeof CgSdk !== 'undefined') ? CgSdk : null; } catch (e) { return null; }
  }
  function available() {
    const s = sdk();
    return !!(s && s.usable && !adsOffForSession);
  }

  /* ---------------- Game state, read defensively ---------------- */
  function playMs() {
    try {
      const base = (typeof state !== 'undefined' && state.playSeconds) ? state.playSeconds : 0;
      const live = (typeof started !== 'undefined' && started && !paused &&
        typeof playStartTs !== 'undefined') ? (Date.now() - playStartTs) / 1000 : 0;
      return (base + live) * 1000;
    } catch (e) { return 0; }
  }
  function stormClear() {
    try {
      if (typeof stormState === 'undefined' || !stormState) return true;
      if (stormState.phase !== 'calm') return false;
      const left = (stormState.nextAt || 0) - (stormState.playTime || 0);
      return left >= GATES.STORM_CLEAR_S;
    } catch (e) { return true; }
  }
  function contractsBusy() {
    try {
      if (typeof contractsOpen !== 'undefined' && contractsOpen) return true;
      if (typeof contractReady === 'function' && contractReady()) return true;
    } catch (e) {}
    return false;
  }
  function stageCleared() {
    try {
      return !!(typeof state !== 'undefined' && Array.isArray(state.stagesCleared) &&
        state.stagesCleared.length >= 1);
    } catch (e) { return false; }
  }
  function inGameplay() {
    try { return !!(typeof started !== 'undefined' && started && !paused); } catch (e) { return false; }
  }

  /* ---------------- UI block and sim pause ---------------- */
  function blockUI(on) {
    try {
      let el = document.getElementById('cg-ad-block');
      if (on) {
        if (!el) {
          el = document.createElement('div');
          el.id = 'cg-ad-block';
          el.setAttribute('role', 'status');
          el.innerHTML = '<div class="cg-ad-block-inner"><div class="cg-ad-spinner"></div>' +
            '<div class="cg-ad-block-text">Advertisement</div></div>';
          document.body.appendChild(el);
        }
        el.classList.add('on');
      } else if (el) {
        el.classList.remove('on');
      }
    } catch (e) {}
  }
  function freezeSim() {
    try {
      if (simWasPaused !== null) return;
      if (typeof started === 'undefined' || !started) return;
      simWasPaused = !!paused;
      simFrozenAt = Date.now();
      paused = true;
      document.body.classList.add('paused');
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (e) {}
  }
  function thawSim() {
    try {
      if (simWasPaused === null) return;
      const was = simWasPaused;
      simWasPaused = null;
      paused = was;
      if (!was) {
        document.body.classList.remove('paused');
        // Same shift resumeGame() does: the frozen span is not play time.
        if (simFrozenAt && typeof playStartTs !== 'undefined') playStartTs += Date.now() - simFrozenAt;
        if (typeof isTouch !== 'undefined' && !isTouch && typeof lockPointer === 'function') lockPointer();
      }
      simFrozenAt = 0;
    } catch (e) {}
  }
  function platformMute(on) {
    try {
      if (typeof AudioSys === 'undefined') return;
      AudioSys.platformMuted = !!on;
      AudioSys.applyVolume();
    } catch (e) {}
  }

  /* ---------------- Gate checks ---------------- */
  function midgameReason() {
    if (!available()) return 'unavailable';
    if (!stageCleared()) return 'no-stage-cleared';
    if (playMs() < GATES.MIDGAME_MIN_SESSION_MS) return 'session-too-short';
    if (lastMidgameAt && (Date.now() - lastMidgameAt) < GATES.MIDGAME_MIN_GAP_MS) return 'too-soon';
    if (midgameCount >= GATES.MIDGAME_MAX_PER_SESSION) return 'session-cap';
    if (!stormClear()) return 'storm';
    if (contractsBusy()) return 'contract';
    return null;
  }
  function rewardedReason(key) {
    if (!available()) return 'unavailable';
    // requirements/ads: the request button must not sit on an active
    // gameplay screen. The caller offers it on a paused card.
    if (inGameplay()) return 'during-gameplay';
    if (playMs() < GATES.REWARDED_MIN_SESSION_MS) return 'session-too-short';
    if (lastRewardedAt && (Date.now() - lastRewardedAt) < GATES.REWARDED_MIN_GAP_MS) return 'too-soon';
    if (rewardedCount >= GATES.REWARDED_MAX_PER_SESSION) return 'session-cap';
    if (key && (rewardedKeys[key] || 0) >= GATES.REWARDED_MAX_PER_KEY) return 'key-cap';
    if (!stormClear()) return 'storm';
    if (contractsBusy()) return 'contract';
    return null;
  }

  function noteError(code) {
    if (code === 'adsDisabled') {
      adsOffForSession = true;
      try {
        window.dispatchEvent(new CustomEvent('cg:ads-disabled'));
      } catch (e) {}
    }
  }

  /* ---------------- Requests ---------------- */
  async function run(type, opts) {
    const o = opts || {};
    const s = sdk();
    const callbacks = {
      adStarted: () => {
        platformMute(true);
        if (typeof o.onStart === 'function') { try { o.onStart(); } catch (e) {} }
      },
      adFinished: () => { platformMute(false); },
      adError: (err) => { platformMute(false); noteError(err && err.code); }
    };
    blockUI(true);
    freezeSim();
    let res = { finished: false, code: 'other' };
    try {
      res = type === 'rewarded'
        ? await s.requestRewarded(callbacks)
        : await s.requestMidgame(callbacks);
    } catch (e) {
      res = { finished: false, code: 'other' };
    }
    platformMute(false);
    thawSim();
    blockUI(false);
    return res || { finished: false, code: 'other' };
  }

  return {
    GATES,
    get available() { return available(); },
    get busy() { return busy; },
    get adsOffForSession() { return adsOffForSession; },
    // Why a request would be refused right now, or null if it may run.
    midgameReason,
    rewardedReason,

    async midgame(opts) {
      if (busy) return { status: 'skipped', reason: 'busy' };
      const reason = midgameReason();
      if (reason) return { status: 'skipped', reason };
      busy = true;
      midgameCount++;
      lastMidgameAt = Date.now(); // stamped on request, not on success
      try {
        const res = await run('midgame', opts);
        if (res.finished) return { status: 'finished' };
        return { status: 'error', code: res.code || 'other' };
      } finally { busy = false; }
    },

    async rewarded(opts) {
      const o = opts || {};
      if (busy) return { status: 'skipped', reason: 'busy' };
      const reason = rewardedReason(o.key);
      if (reason) return { status: 'skipped', reason };
      busy = true;
      rewardedCount++;
      lastRewardedAt = Date.now(); // stamped on request, not on success
      if (o.key) rewardedKeys[o.key] = (rewardedKeys[o.key] || 0) + 1;
      try {
        const res = await run('rewarded', o);
        if (res.finished) return { status: 'rewarded' }; // the only paid path
        return { status: 'error', code: res.code || 'other' };
      } finally { busy = false; }
    }
  };
})();

if (typeof window !== 'undefined') window.CgAds = CgAds;
