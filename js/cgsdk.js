/* Desert Spoon — cgsdk: the CrazyGames boot and loading layer.
   Loaded after js/cg.js and before js/core.js; it reads CgSdk and calls
   the game's own boot() once, from CgBoot.boot() at the end of
   js/skills.js.

   What lives here:

   - CgLoading  the loading screen. It is in index.html (#cg-loading) and
                styled in css/crazygames.css. Shown from first paint,
                driven by the real steps below, hidden when boot() has
                loaded the save.
   - CgDevice   device type from SDK.user.systemInfo, and nothing else.
                null means "the SDK did not say" and core.js falls back
                to its own heuristic.
   - CgMute     the platform muteAudio setting, kept apart from the
                player's own state.muted so it never reaches a save.
   - CgSave     the SDK Data module backend, behind CgSave.ENABLED. Off.
   - CgBoot     the boot order: loading screen, SDK ready (3 s cap),
                loadingStart, the game's boot(), loadingStop.

   Every path here is safe with no SDK: CgSdk answers false/null, the
   loading screen still runs and hides, and the game boots exactly as it
   does on GitHub Pages.
*/
'use strict';

/* ---------------- Loading screen ---------------- */
const CgLoading = (() => {
  let pct = 6, cap = 80, raf = 0, finished = false, startedAt = 0;
  const root = () => document.getElementById('cg-loading');
  const bar = () => document.getElementById('cg-loading-fill');
  const note = () => document.getElementById('cg-loading-status');

  function paint() {
    const el = bar();
    if (el) el.style.width = pct.toFixed(1) + '%';
  }
  // A slow crawl toward the current cap, so the bar keeps moving while a
  // step is in flight without ever claiming to be done.
  function tick() {
    if (finished) return;
    if (pct < cap) { pct = Math.min(cap, pct + Math.max(0.35, (cap - pct) * 0.07)); paint(); }
    raf = requestAnimationFrame(tick);
  }
  function start(text) {
    startedAt = Date.now();
    if (text && note()) note().textContent = text;
    paint();
    tick();
  }
  // Advance to at least `p` percent, raise the crawl cap, set the line.
  function set(p, text) {
    if (typeof p === 'number' && p > pct) pct = p;
    cap = Math.max(cap, Math.min(94, pct + 22));
    paint();
    if (text && note()) note().textContent = text;
  }
  function done() {
    if (finished) return;
    finished = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    pct = 100; cap = 100; paint();
    const el = root();
    if (!el) return;
    el.classList.add('done');
    // Keep it in the DOM long enough to fade, then take it out of the way
    // so it can never swallow a click.
    const wait = Math.max(0, 380 - (Date.now() - startedAt));
    setTimeout(() => { el.hidden = true; el.setAttribute('aria-hidden', 'true'); }, wait + 420);
  }
  return { start, set, done };
})();

/* ---------------- Device type ---------------- */
const CgDevice = {
  // 'desktop' | 'tablet' | 'mobile' | null. Only the SDK's answer counts
  // here; a null result means the caller should use its own detection.
  type() {
    try {
      const sdk = (typeof CgSdk !== 'undefined') ? CgSdk : null;
      const info = sdk && sdk.systemInfo;
      const t = info && info.device && info.device.type;
      return (t === 'desktop' || t === 'tablet' || t === 'mobile') ? t : null;
    } catch (e) { return null; }
  },
  isTouch() {
    const t = this.type();
    return t === 'mobile' || t === 'tablet';
  }
};

/* ---------------- Platform mute ---------------- */
/* sdk/game: game.settings.muteAudio takes priority over the game's own
   audio toggle, and the in-game toggle must not be able to re-enable
   audio while the platform says muted. AudioSys.platformMuted is
   transient: it is never written to `state`, so it can never end up in a
   save and follow the player to the Pages build. */
const CgMute = {
  on: false,
  set(v) {
    v = !!v;
    if (this.on === v) return;
    this.on = v;
    try {
      if (typeof AudioSys !== 'undefined') {
        AudioSys.platformMuted = v;
        AudioSys.applyVolume();
      }
    } catch (e) {}
  },
  attach() {
    const sdk = (typeof CgSdk !== 'undefined') ? CgSdk : null;
    if (!sdk || !sdk.usable) return false;
    this.set(sdk.muted());
    sdk.onSettings(settings => {
      if (settings && typeof settings.muteAudio === 'boolean') this.set(settings.muteAudio);
    });
    return true;
  }
};

/* ---------------- Cloud save (off by default) ---------------- */
/* The SDK Data module backend. CgSave.ENABLED is the single flag; while
   it is false every method returns undefined and js/save.js's SaveStore
   uses localStorage exactly as it does on main.

   Turning it on (one edit: ENABLED = true) does this to an existing
   player's save, once:
     1. On the first load with a usable SDK, every key in KEYS that the
        Data module does not have yet is copied from localStorage into the
        Data module (the one-time import the sdk/data page asks for).
     2. A marker key (cg.migrated.v1) records that the import ran, so it
        never runs twice and never overwrites newer cloud data.
     3. From then on every SaveStore read and write goes to the Data
        module. The localStorage copy is left untouched as a frozen
        snapshot of the moment of migration; it is never read again.
     4. If the Data module is unavailable (dataModuleDisabled, no SDK),
        the flag falls back to localStorage for that session.
   Not enabled here, not tested against a live CrazyGames account, and
   not to be turned on before Ahmed approves the save-semantics change. */
const CgSave = {
  ENABLED: false,
  PREFIX: 'desertspoon.',
  MARKER: 'cg.migrated.v1',
  KEYS: ['save.v2', 'save.v2.bak', 'save.v1', 'skills.v2', 'skills.v1',
    'contracts.v1', 'settings.v1', 'intro.v1'],

  sdk() { return (typeof CgSdk !== 'undefined') ? CgSdk : null; },
  usable() {
    if (!this.ENABLED) return false;
    const sdk = this.sdk();
    return !!(sdk && sdk.data && sdk.data.available);
  },
  // undefined = "not ours this call", so SaveStore falls through.
  get(key) {
    if (!this.usable()) return undefined;
    const v = this.sdk().data.getItem(this.PREFIX + key);
    return v === null ? undefined : v;
  },
  set(key, value) {
    if (!this.usable()) return undefined;
    return this.sdk().data.setItem(this.PREFIX + key, value);
  },
  remove(key) {
    if (!this.usable()) return undefined;
    return this.sdk().data.removeItem(this.PREFIX + key);
  },
  // One-time import of the local save. Runs at most once per account.
  migrate() {
    if (!this.usable()) return false;
    const sdk = this.sdk();
    if (sdk.data.getItem(this.MARKER)) return false;
    for (const key of this.KEYS) {
      let local = null;
      try { local = localStorage.getItem(this.PREFIX + key); } catch (e) { local = null; }
      if (local === null) continue;
      if (sdk.data.getItem(this.PREFIX + key) !== null) continue; // cloud wins
      sdk.data.setItem(this.PREFIX + key, local);
    }
    sdk.data.setItem(this.MARKER, String(Date.now()));
    return true;
  }
};

/* ---------------- Boot order ---------------- */
const CgBoot = (() => {
  let ran = false;
  // Named start(), not boot(): a local `boot` would shadow the game's own
  // boot() below and call itself instead.
  async function start() {
    if (ran) return;
    ran = true;
    const sdk = (typeof CgSdk !== 'undefined') ? CgSdk : null;
    CgLoading.start('Loading the desert…');
    if (sdk && sdk.enabled) {
      CgLoading.set(18, 'Connecting to CrazyGames…');
      let ok = false;
      try { ok = await sdk.ready(); } catch (e) { ok = false; }
      CgLoading.set(42, 'Loading the desert…');
      if (ok) {
        CgMute.attach();
        try { await sdk.loadingStart(); } catch (e) {}
        if (CgSave.ENABLED) { try { CgSave.migrate(); } catch (e) {} }
      }
    } else {
      CgLoading.set(30, 'Loading the desert…');
    }
    try {
      await boot(); // the game's own boot(), from js/core.js
    } catch (e) {
      // A broken boot must not leave the player on a loading screen.
      if (typeof console !== 'undefined' && console.error) console.error('boot failed', e);
    }
    CgLoading.set(96, 'Ready');
    if (sdk) { try { await sdk.loadingStop(); } catch (e) {} }
    CgLoading.done();
  }
  return { start };
})();

// skills.js calls CgBoot.boot() through window, and the debug hooks and
// tests read the rest, so the whole layer is exposed there too. The bare
// const bindings above are what the other game scripts use.
if (typeof window !== 'undefined') {
  window.CgLoading = CgLoading;
  window.CgDevice = CgDevice;
  window.CgMute = CgMute;
  window.CgSave = CgSave;
  window.CgBoot = CgBoot;
}
