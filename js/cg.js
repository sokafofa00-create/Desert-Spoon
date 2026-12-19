/* Desert Spoon — cg: silent CrazyGames SDK surface (Hero).
   Loaded before js/core.js so every later script can read CgSdk.

   This file loads nothing from outside and makes no network request.
   On GitHub Pages (no window.CrazyGames) every entry below is a safe
   no-op: nothing throws, nothing is stored, no ad is requested, and
   the game behaves exactly as it did before this file existed. When
   the real SDK is present (a later branch adds its script tag), each
   entry forwards to it defensively — any SDK error is swallowed and
   reported as the same safe result as the absent case.

   Safe results when the SDK is absent or errors:
     init()               -> Promise<false>   (true only if SDK init ran)
     gameplayStart()      -> false            (true only if forwarded)
     gameplayStop()       -> false
     muteAudio(muted)     -> false
     requestMidgameAd()   -> Promise<false>   (true only if an ad finished)
     requestRewardedAd()  -> Promise<false>
     data.getItem(key)    -> null             (never touches localStorage)
     data.setItem(k, v)   -> false
     data.removeItem(key) -> false
     data.clear()         -> false
     user                 -> { isUserAccountAvailable:false,
                               getUser: () => Promise<null> }
     systemInfo           -> { device: { type: null } }
       A null device.type means "SDK did not say": callers must fall
       back to their existing detection, so Pages behaviour is
       unchanged. device.type is always safe to read. */
'use strict';

const CgSdk = (() => {
  // The real SDK object, or null. Read fresh on every call: the SDK
  // script may load after this file, and tests may swap it in.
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
  // Forward an ad request. The SDK reports through callbacks
  // (adFinished / adError); a returned promise is honoured too.
  // Resolves true only when an ad actually finished, never rejects,
  // and never hangs on the absent-SDK path.
  function requestAd(type) {
    const f = fn([['ad', 'requestAd'], ['requestAd']]);
    if (!f) return Promise.resolve(false);
    return new Promise(resolve => {
      let settled = false;
      const done = ok => { if (!settled) { settled = true; resolve(ok); } };
      try {
        const result = f(type, {
          adStarted: () => {},
          adFinished: () => done(true),
          adError: () => done(false)
        });
        if (result && typeof result.then === 'function') {
          result.then(() => done(true), () => done(false));
        }
      } catch (e) { done(false); }
    });
  }

  return {
    // True only when the real SDK object is present right now.
    get available() { return sdk() !== null; },

    async init() {
      const f = fn([['init']]);
      if (!f) return false;
      try { await f(); return true; } catch (e) { return false; }
    },
    gameplayStart() { return forward([['game', 'gameplayStart'], ['gameplayStart']]); },
    gameplayStop() { return forward([['game', 'gameplayStop'], ['gameplayStop']]); },
    muteAudio(muted) { return forward([['game', 'muteAudio'], ['muteAudio']], [!!muted]); },
    requestMidgameAd() { return requestAd('midgame'); },
    requestRewardedAd() { return requestAd('rewarded'); },

    data: {
      getItem(key) {
        const f = fn([['data', 'getItem']]);
        if (!f) return null;
        try {
          const value = f(key);
          return value === undefined ? null : value;
        } catch (e) { return null; }
      },
      setItem(key, value) { return forward([['data', 'setItem']], [key, value]); },
      removeItem(key) { return forward([['data', 'removeItem']], [key]); },
      clear() { return forward([['data', 'clear']]); }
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
    get systemInfo() {
      const s = sdk();
      try {
        const info = s && s.systemInfo;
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
})();

// Later scripts read the bare CgSdk binding; window.CgSdk is set too
// so anything reaching through window (debug hooks, tests) sees it.
if (typeof window !== 'undefined') window.CgSdk = CgSdk;
