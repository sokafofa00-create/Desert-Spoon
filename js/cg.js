/* Desert Spoon — cg: the single CrazyGames SDK surface.
   Loaded before js/core.js so every later script can read CgSdk.

   Two jobs:

   1. Loader. On a CrazyGames host only (see hostWantsSdk), this file
      injects https://sdk.crazygames.com/crazygames-sdk-v3.js and starts
      SDK.init() at parse time, so init runs during the loading screen.
      On any other host nothing is fetched: the Pages build makes no
      request to sdk.crazygames.com and behaves exactly as it did before
      this file existed. `?cgsdk=1` forces the loader on any host, which
      is how the game is tested locally (?cgsdk=1&useLocalSdk=true) and
      in the Developer Portal preview.

   2. Safe adapter. Everything downstream talks to CgSdk, never to
      window.CrazyGames. With the SDK absent, disabled or throwing, every
      entry below returns the same safe value: nothing throws, nothing is
      stored, no ad is requested.

   Safe results when the SDK is absent, disabled or errors:
     enabled              -> false   (true only on a host that loads it)
     ready()              -> Promise<false>  (memoised, 3 s cap)
     usable               -> false   (environment is 'crazygames' or 'local')
     init()               -> Promise<false>
     gameplayStart()      -> false   (true only if forwarded)
     gameplayStop()       -> false
     loadingStart/Stop()  -> Promise<false> (queued behind ready())
     muteAudio(muted)     -> false
     happytime()          -> false
     reportGameCompletedPercentage(n) -> false
     requestMidgame(cbs)  -> Promise<{finished:false, code:'adsDisabled'}>
     requestRewarded(cbs) -> same; cbs.adError is called on the next tick
     data.getItem(key)    -> null    (never touches localStorage)
     data.setItem(k, v)   -> false
     data.removeItem(key) -> false
     data.clear()         -> false
     user.isUserAccountAvailable -> false
     user.getUser()       -> Promise<null>
     systemInfo           -> { device: { type: null } }   (see below)
     muted()              -> false
     onSettings(fn)       -> false   (never called when absent)

   systemInfo: v3 exposes it as SDK.user.systemInfo (sdk/user); older
   builds had SDK.systemInfo. Both are read, the user one first. A null
   device.type means "the SDK did not say": callers must fall back to
   their own detection, so Pages behaviour is unchanged. device.type is
   always safe to read.
*/
'use strict';

const CgSdk = (() => {
  const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
  const INIT_CAP_MS = 3000; // never hold the player on a slow third party

  // The real SDK object, or null. Read fresh on every call: the SDK
  // script loads after this file, and tests may swap it in.
  function sdk() {
    try {
      const cg = (typeof window !== 'undefined') && window.CrazyGames;
      return (cg && cg.SDK) || null;
    } catch (e) { return null; }
  }
  // First callable among the given paths on the SDK, bound to its
  // owner, or null. The SDK groups calls (game/ad/data/user), but a
  // flat fallback costs nothing and survives SDK reshuffles.
  function fn(paths) {
    const s = sdk();
    if (!s) return null;
    for (const path of paths) {
      let owner = s, value = s;
      for (const key of path) { owner = value; value = value && value[key]; }
      if (typeof value === 'function') return value.bind(owner);
    }
    return null;
  }
  // Forward a synchronous call; true only if it actually ran.
  function forward(paths, args) {
    const f = fn(paths);
    if (!f) return false;
    try { f.apply(null, args || []); return true; } catch (e) { return false; }
  }

  /* ---------------- Host detection and the loader ---------------- */
  // A CrazyGames host is crazygames.com or any subdomain of it, plus the
  // `?cgsdk=1` escape hatch for local testing and the Developer Portal
  // preview. Nothing else loads the SDK.
  function hostWantsSdk() {
    try {
      const host = String((typeof location !== 'undefined' && location.hostname) || '');
      if (/(^|\.)crazygames\.[a-z.]+$/i.test(host)) return true;
      const search = String((typeof location !== 'undefined' && location.search) || '');
      return /(?:^\?|&)cgsdk=1(?:&|$)/.test(search);
    } catch (e) { return false; }
  }
  const enabled = hostWantsSdk();

  let scriptPromise = null;
  // Injects the v3 script once. Resolves true when it loaded.
  function loadScript() {
    if (sdk()) return Promise.resolve(true);
    if (scriptPromise) return scriptPromise;
    scriptPromise = new Promise(resolve => {
      try {
        const el = document.createElement('script');
        el.src = SDK_URL;
        el.async = false; // keep it ahead of anything that follows
        el.onload = () => resolve(true);
        el.onerror = () => resolve(false);
        (document.head || document.documentElement).appendChild(el);
      } catch (e) { resolve(false); }
    });
    return scriptPromise;
  }

  function environment() {
    try {
      const s = sdk();
      return (s && s.environment) || 'uninitialized';
    } catch (e) { return 'uninitialized'; }
  }
  // The SDK is only usable in 'crazygames' and 'local'; on any other
  // domain it resolves to 'disabled' and every module call throws.
  function usable() {
    const env = environment();
    return env === 'crazygames' || env === 'local';
  }

  async function init(capMs) {
    const f = fn([['init']]);
    if (!f) return false;
    try {
      if (!capMs) { await f(); return true; }
      // Race the real init against the cap: a slow or disabled domain
      // must never hold the game. A late resolve is still honoured,
      // because usable() reads the live environment.
      return await Promise.race([
        Promise.resolve().then(f).then(() => true, () => false),
        new Promise(resolve => setTimeout(() => resolve(false), capMs))
      ]);
    } catch (e) { return false; }
  }

  let readyPromise = null;
  // Memoised: loads the script, initialises the SDK, resolves true only
  // when it is usable. Started at parse time on a CrazyGames host.
  function ready() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      if (!enabled) return false;
      const loaded = await loadScript();
      if (!loaded) return false;
      const ok = await init(INIT_CAP_MS);
      return !!ok && usable();
    })();
    return readyPromise;
  }

  /* ---------------- Ads ---------------- */
  // Forward an ad request. The SDK reports through callbacks
  // (adStarted / adFinished / adError); a returned promise is honoured
  // too. Resolves {finished, code}, never rejects, and resolves
  // {finished:false, code:'adsDisabled'} on the absent-SDK path so a
  // caller always has a definite answer on the next tick.
  function requestAd(type, callbacks) {
    const cbs = callbacks || {};
    const call = (name, arg) => {
      try { if (typeof cbs[name] === 'function') cbs[name](arg); } catch (e) {}
    };
    return new Promise(resolve => {
      let settled = false;
      const done = (finished, code) => {
        if (settled) return;
        settled = true;
        resolve({ finished: !!finished, code: code || null });
      };
      const f = usable() ? fn([['ad', 'requestAd'], ['requestAd']]) : null;
      if (!f) {
        setTimeout(() => {
          const err = { code: 'adsDisabled', message: 'CrazyGames SDK not available' };
          call('adError', err);
          done(false, 'adsDisabled');
        }, 0);
        return;
      }
      try {
        const ret = f(type, {
          adStarted: () => call('adStarted'),
          adFinished: () => { call('adFinished'); done(true); },
          adError: (err) => {
            const code = (err && err.code) || 'other';
            call('adError', err || { code: 'other' });
            done(false, code);
          }
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(() => done(true), () => done(false, 'other'));
        }
      } catch (e) {
        call('adError', { code: 'other' });
        done(false, 'other');
      }
    });
  }

  const api = {
    // True only on a host that loads the SDK.
    get enabled() { return enabled; },
    // Live: true only in the 'crazygames' or 'local' environment.
    get usable() { return usable(); },
    get environment() { return environment(); },
    ready,
    init,

    gameplayStart() { return forward([['game', 'gameplayStart'], ['gameplayStart']]); },
    gameplayStop() { return forward([['game', 'gameplayStop'], ['gameplayStop']]); },
    // Queued behind ready() so the loading events land on an initialised
    // SDK, never on a throw.
    async loadingStart() { if (!(await ready())) return false; return forward([['game', 'loadingStart'], ['loadingStart']]); },
    async loadingStop() { if (!(await ready())) return false; return forward([['game', 'loadingStop'], ['loadingStop']]); },
    happytime() { return forward([['game', 'happytime'], ['happytime']]); },
    reportGameCompletedPercentage(pct) {
      return forward([['game', 'reportGameCompletedPercentage'], ['reportGameCompletedPercentage']], [pct]);
    },
    muteAudio(muted) { return forward([['game', 'muteAudio'], ['muteAudio']], [!!muted]); },

    requestMidgame(cbs) { return requestAd('midgame', cbs); },
    requestRewarded(cbs) { return requestAd('rewarded', cbs); },

    // game.settings.muteAudio (sdk/game). false when the SDK is absent.
    muted() {
      const s = sdk();
      try { return !!(s && s.game && s.game.settings && s.game.settings.muteAudio); }
      catch (e) { return false; }
    },
    // Register a settings listener; true when it was actually added.
    onSettings(listener) {
      const f = fn([['game', 'addSettingsChangeListener'], ['addSettingsChangeListener']]);
      if (!f || typeof listener !== 'function') return false;
      try { f(listener); return true; } catch (e) { return false; }
    },

    data: {
      get available() { return usable() && !!sdk() && !!sdk().data; },
      getItem(key) {
        if (!usable()) return null;
        const f = fn([['data', 'getItem']]);
        if (!f) return null;
        try {
          const value = f(key);
          return value === undefined ? null : value;
        } catch (e) { return null; }
      },
      setItem(key, value) {
        if (!usable()) return false;
        return forward([['data', 'setItem']], [key, value]);
      },
      removeItem(key) {
        if (!usable()) return false;
        return forward([['data', 'removeItem']], [key]);
      },
      clear() {
        if (!usable()) return false;
        return forward([['data', 'clear']]);
      }
    },

    user: {
      get isUserAccountAvailable() {
        const s = sdk();
        try { return !!(s && s.user && s.user.isUserAccountAvailable); }
        catch (e) { return false; }
      },
      async getUser() {
        const f = fn([['user', 'getUser']]);
        if (!f) return null;
        try { return (await f()) || null; } catch (e) { return null; }
      }
    },

    // Always an object with a readable device.type: the SDK's own
    // systemInfo when present, otherwise type null (see header).
    // v3 keeps it on the user module; the top-level path is the older
    // shape and costs nothing to keep.
    get systemInfo() {
      const s = sdk();
      try {
        const info = s && ((s.user && s.user.systemInfo) || s.systemInfo);
        if (info && typeof info === 'object') {
          if (!info.device || typeof info.device !== 'object') {
            return Object.assign({}, info, { device: { type: null } });
          }
          return info;
        }
      } catch (e) { /* fall through to the safe shape */ }
      return { device: { type: null } };
    }
  };

  // On a CrazyGames host, start loading and initialising right now: init
  // belongs on the loading screen, not after the field is built.
  if (enabled) { ready(); }

  return api;
})();

// Later scripts read the bare CgSdk binding; window.CgSdk is set too
// so anything reaching through window (debug hooks, tests) sees it.
if (typeof window !== 'undefined') window.CgSdk = CgSdk;
