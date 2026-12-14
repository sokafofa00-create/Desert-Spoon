# Desert Spoon: CrazyGames SDK spec

**Status:** spec only. No code changed, no branch created.
**Repo:** `sokafofa00-create/Desert-Spoon`, main at `798b6be`.
**Live build:** https://sokafofa00-create.github.io/Desert-Spoon/
**Written:** 14 Dec 2026.

This is the contract for the SDK work. `js/save.js` should not be touched until the
migration rules in section 5 are agreed, because that is the one part that can destroy a
player's progress.

---

## 1. Sources read

Requirements pages (fetched 14 Dec 2026):

| Page | What it supplied |
|---|---|
| https://docs.crazygames.com/requirements/technical/ | file size and count limits, device/browser support, the system-info rule for touch, orientation set at submission, `user-select` CSS, safe areas, iOS audio resume, SDK integration tiers, sitelock origins, user consent |
| https://docs.crazygames.com/requirements/gameplay/ | the ten iframe sizes (907×510, 1216×684, 1077×606, 821×462, 1366×768, 1920×1080, 1536×864, 1280×720, 800×450 mobile, 1080×607 tablet), readable content at `devicePixelRatio:1`, refresh-rate physics, English localization, intuitive controls, **custom fullscreen buttons prohibited**, no cross-promotion, PEGI 12, land in gameplay with ≤ 1 click |

Supporting pages, same day, used for the mechanics rather than the requirements:

- https://docs.crazygames.com/requirements/ads/: ad placement rules, the 3-minute midgame
  ceiling, the `adCooldown` / `unfilled` / `adblock` / `adsDisabled` error codes, rewarded-ad
  placement and frequency rules, banner rules, adblock behaviour.
- https://docs.crazygames.com/requirements/intro/: basic vs full implementation table.
- https://docs.crazygames.com/sdk/intro/: `crazygames-sdk-v3.js`, `await SDK.init()`,
  `SDK.environment`, the v2→v3 change list.
- https://docs.crazygames.com/sdk/data/: Data module API, guest→account sync, the 1 MB
  limit, `dataLimitExcedeed` / `dataModuleDisabled`, and the "fully rely on the Data module,
  avoid relying on local saves" rule.
- https://docs.crazygames.com/sdk/video-ads/: `ad.requestAd('midgame'|'rewarded', callbacks)`,
  the callback contract, the error codes.
- https://docs.crazygames.com/sdk/banners/: banner sizes, `bannersDisabled` (not used here).
- https://docs.crazygames.com/sdk/game/: `gameplayStart`/`gameplayStop`, `loadingStart`/
  `loadingStop`, `game.settings.muteAudio` + `addSettingsChangeListener`, `happytime`.
- https://docs.crazygames.com/sdk/user/: `SDK.user.systemInfo` and its exact shape.
- https://docs.crazygames.com/resources/crazygames-app/: `applicationType`, and the rule
  that inside the app you use the SDK's `--safe-area-inset-*` variables, **not** `env()`.
- https://docs.crazygames.com/resources/midgame-ads-pacing/: where a midgame ad belongs,
  and the "wait until the player has played 3–5 minutes" guidance.
- https://docs.crazygames.com/resources/rewarded-ads-deep-dive/: rewarded design guidance.
- https://docs.crazygames.com/resources/html5/sitelock/: the origins to whitelist if a
  sitelock is ever added.
- https://docs.crazygames.com/requirements/quality/: the Restricted Keys section.

Re-checked against the docs rather than assumed, and confirmed: orientation is configured at
submission with no in-game lock needed; the mobile iframe is 800×450 and the tablet one is
1080×607; touch must come from system info, not `ontouchstart`; custom fullscreen buttons are
prohibited; the app applies device safe areas.

---

## 2. Where the build stands today

Read at `798b6be`. Line numbers are from that commit.

| Path | What matters here |
|---|---|
| `js/save.js:5-17` | `SaveStore`, async `get`/`set`/`remove`, `backend: 'local'`, `prefix: 'desertspoon.'`. The comment already names `'crazygames-sdk'` as the next backend. |
| `js/save.js:21` | `SAVE_VERSION = 1` |
| `js/save.js:43-72` | `validateSave`, field-by-field repair, returns `null` / `{versionMismatch}` / `{state, field}` |
| `js/save.js:73-101` | `saveSoon` (400 ms debounce) and `saveGame`, writes `save.v2.bak` then `save.v2` |
| `js/save.js:115-148` | `loadGame`, `save.v2`, then `save.v1`, both through `validateSave` |
| `js/core.js:296-306` | `DEFAULT_STATE` |
| `js/core.js:1365-1475` | `boot()`, the whole startup sequence |
| `js/core.js:574-575` | `isTouch`, `matchMedia('(pointer: coarse)')` OR `ontouchstart` + `maxTouchPoints` |
| `js/core.js:655-717` | `initTouch()`, builds the touch UI, reads `isTouch` once |
| `js/core.js:980-1019` | `loadStage()`, the only place a stage is built; ends with `forceCalm()` and `stormState.suppressLeft = stormDur(90)` |
| `js/core.js:1035-1060` | `showStageIntro()` / `showFinalPanel()`, the stage-2 card |
| `js/core.js:1063-1084` | `completeStage()`, the stage-complete card, bonus paid here |
| `js/core.js:1303-1333` | `startGame` / `showPause` / `resumeGame` |
| `js/core.js:1346-1357` | `wipeSaveAndReset()`, removes `save.v2`, `save.v2.bak`, `save.v1` |
| `js/core.js:1-120` | the storm clock: `stormState.phase`, `forceCalm()`, `stormReset()` |
| `js/core.js:1091-1105` | the frame loop; `if (!started \|\| paused \|\| shopOpen)` skips the sim |
| `js/ui.js:104-128` | `setStormHint` / `updateStormHint` |
| `js/world.js:1954-1963` | `contractActives()` / `contractActive()` |
| `js/world.js:2004, 2069, 2140` | `contracts.v1` read/write/remove |
| `js/skills.js:152, 183, 194` | `skills.v1` read/write/remove |
| `js/settings.js:19` | `SETTINGS_KEY = 'settings.v1'` |
| `js/skills.js:402-404` | `visibilitychange` → `showPause()` |
| `js/skills.js:412` | `setInterval(saveGame, 5000)`, a save every 5 seconds |
| `js/skills.js:413` | `boot()` is called here, after every file has loaded |
| `js/shop.js:154` | `AudioSys` (Howler), `masterVolume`, `state.muted` |
| `index.html:14-15` | `--safe-top/right/bottom/left` defined from `env(safe-area-inset-*)` |
| `index.html:284-296` | start screen: `#play-btn`, `#continue-btn`, `#loading-note` |
| `index.html:322-334` | stage-complete card `#stage-screen` |
| `index.html:335-345` | stage intro card `#stage2-screen` |
| `index.html:353-362` | the ten `<script>` tags, `vendor/` first, `js/settings.js` last |

Six save keys exist today, all through `SaveStore`:

```
desertspoon.save.v2        primary
desertspoon.save.v2.bak    previous save
desertspoon.save.v1        legacy
desertspoon.contracts.v1   contract progress
desertspoon.skills.v1      skill ranks
desertspoon.settings.v1    look/volume/quality
```

One save is about 48 KB: `fieldTop` is the base64 of a `Uint16Array` of
`FIELD.nx × FIELD.nz` = 140 × 128 = 17,920 cells (`js/core.js:341`, `js/save.js:79-89`),
so 35,840 bytes of heights → 47,787 base64 characters. Two save keys plus the three small
ones sit comfortably inside the Data module's 1 MB ceiling.

---

## 3. Which SDK version, and how it is loaded on both builds

**Version: HTML5 SDK v3.** The documented include is

```html
<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>
```

and v3 must be initialised with `await window.CrazyGames.SDK.init()` before any module is
called (sdk/intro). `SDK.environment` is a synchronous getter after init and reports
`'crazygames'`, `'local'` or `'disabled'`.

There is no documented way to pin a specific v3 build for HTML5, the URL is unversioned and
there is no HTML5 changelog page (only the Unity changelog exists at
`sdk.crazygames.com/UnityChangelog.md`). So: we load whatever v3 is current, and every
submission records the version observed at QA time. Treat an SDK-side behaviour change as a
release risk, and re-run the checklist in section 9 before each resubmission.

### 3.1 Why not a static `<script>` tag in `index.html`

The repo is one `index.html` serving two hosts: GitHub Pages and CrazyGames. A static tag
would make the Pages build fetch a third-party script on every load, and that script is
parser-blocking. On a disabled domain init takes a while to resolve and every module call
then throws; a slow or blocked `sdk.crazygames.com` would also stall the Pages build's first
paint. The Pages build must keep working unchanged, so the SDK is loaded only where it is
wanted.

### 3.2 The loader (new file `js/cg.js`, loaded first)

`index.html` gets one new tag **above** `js/core.js` (`index.html:353-362`), and it is the
only change to the Pages build's script list:

```html
<script src="js/cg.js"></script>
```

`js/cg.js` does three things, and nothing else:

1. Decides whether this is a CrazyGames host:
   `/(^|\.)crazygames\.com$/i.test(location.hostname)` or
   `location.search` contains `cgsdk=1` (the escape hatch for local testing with
   `?useLocalSdk=true`, and for the Developer Portal preview).
2. If yes, appends the SDK script and exposes
   `window.CgSdk.scriptReady` (a promise that resolves on `load`, rejects on `error`) plus
   `window.CgSdk.loadingStart()` (a `game.loadingStart()` call that is queued until init
   resolves).
3. If no, `window.CgSdk` exists with `enabled: false` and `init()` resolving `null`
   immediately, so nothing downstream needs a branch on hostname.

The SDK still loads before any game code runs, which is what the docs actually require; the
tag is just injected instead of written literally.

### 3.3 Build matrix

| | GitHub Pages build | CrazyGames build |
|---|---|---|
| `js/cg.js` | present | present |
| SDK script | not fetched | fetched from `sdk.crazygames.com`, `environment: 'crazygames'` |
| `SDK.init()` | not called | awaited, 3 s cap (section 6) |
| Save backend | `localStorage` | `SDK.data` |
| Touch source | legacy heuristic (no system info available) | `SDK.user.systemInfo.device.type` |
| Ads | no-ops | live |
| Safe-area vars | `env(safe-area-inset-*)` | `--safe-area-inset-*` set by the SDK |
| `gameplayStart/Stop` | no-ops | live |
| `muteAudio` | ignored | wins over `state.muted` |
| Behaviour change for the player | **none** | SDK integration |

---

## 4. What has to degrade when `window.CrazyGames` is absent

Every SDK touch point goes through `js/cg.js` and must be safe when the object is missing.
The rule: **no call site outside `js/cg.js` may read `window.CrazyGames` directly**, and every
`CgSdk.*` method resolves or returns synchronously-safe values when disabled.

| API | With SDK | Without SDK (Pages build) |
|---|---|---|
| `CgSdk.ready()` | resolves after `init()` | resolves `null` immediately |
| `CgSdk.data` | `SDK.data` (sync get/set/remove) | `null` |
| `CgSdk.systemInfo()` | `SDK.user.systemInfo` | `null` |
| `CgSdk.gameplayStart()/Stop()` | forwarded | no-op |
| `CgSdk.loadingStart()/Stop()` | forwarded | no-op |
| `CgSdk.requestMidgame(cbs)` | `ad.requestAd('midgame', cbs)` | call `cbs.adError({code:'adsDisabled'})` on the next tick |
| `CgSdk.requestRewarded(cbs)` | `ad.requestAd('rewarded', cbs)` | same |
| `CgSdk.muted()` | `game.settings.muteAudio` | `false` |
| `CgSdk.onSettings(fn)` | `game.addSettingsChangeListener` | never called |
| `CgSdk.happytime()` | forwarded | no-op |

Consequences to hold to:

- **Save:** `SaveStore.backend` stays `'local'` and every key, prefix and code path is
  exactly what ships today. Nothing about the Pages build's saves changes.
- **Touch:** the Pages build keeps `js/core.js:574-575`'s heuristic as the fallback (section 7).
- **Ads:** no ad code runs, no button appears, no timer blocks. A missing SDK must never
  produce a dead "watch a video" button, that is an explicit rejection reason for Basic
  Launch ("There should not be rewarded ad buttons without effect").
- **Safe areas:** `index.html:14-15` keeps `env(...)` as the fallback inside
  `var(--safe-area-inset-*, env(safe-area-inset-*, 0px))`, so a browser without the SDK
  behaves exactly as today.
- **Mute:** `state.muted` remains the only mute on the Pages build.

---

## 5. Save migration: the risky part

### 5.1 The decision

On CrazyGames, **`SDK.data` becomes the only save store**; `localStorage` is not read and not
written during normal play. It stays the only store on the Pages build. A player's existing
`localStorage` save is imported into `SDK.data` **once**, on the first CrazyGames boot, and
never again.

The Data module docs are explicit: "You need to fully rely on the Data Module save (for both
guest and logged-in users on CrazyGames) and avoid relying on local saves to ensure the Data
Module save works correctly." That rules out a permanent dual-write, which is what
`SaveStore` would otherwise become.

What we do *not* do: keep writing a local mirror as a second source of truth. A mirror is a
second store that can drift, and the docs say relying on it breaks the module. The local copy
is frozen at import time and used only as a read-only recovery input (the fourth row of 5.4).

### 5.2 Backend selection, once, before any read

`SaveStore` grows one method and one flag; `get`/`set`/`remove` keep their async signatures so
no caller changes.

```js
// js/save.js
const SaveStore = {
  backend: 'local',            // 'local' | 'cg'
  prefix: 'desertspoon.',
  selectBackend(sdk) {         // called once, from boot(), before the first get()
    this.backend = (sdk && sdk.data) ? 'cg' : 'local';
  },
  async get(key) {
    if (this.backend === 'cg') {
      try { return CgSdk.data.getItem(this.prefix + key); }
      catch (e) { return this._cgFailed(e); }   // 5.5, case 3/4
    }
    try { return localStorage.getItem(this.prefix + key); } catch (e) { return null; }
  },
  // set / remove mirror this shape
};
```

`selectBackend` runs inside `ensureBackend()`, a memoised promise that every `get`, `set` and
`remove` awaits first, so the backend is fixed before the first read (`js/core.js:1376`) and
before `loadContracts()` (`js/core.js:1377`). Nothing else in the codebase reads storage
directly, `save.js`, `world.js`, `skills.js` and `settings.js` all go through `SaveStore`.

### 5.3 The one-time import

Runs inside `ensureBackend()`, after `selectBackend` and before the first real read:

```js
async function migrateLocalToData() {
  if (SaveStore.backend !== 'cg') return 'n/a';
  if (await CgSdk.data.getItem('desertspoon.migrated.v1') === '1') return 'done';
  const keys = ['save.v2', 'save.v2.bak', 'save.v1', 'contracts.v1', 'skills.v1', 'settings.v1'];
  const haveData = (await SaveStore.get('save.v2')) !== null ||
                   (await SaveStore.get('save.v1')) !== null;
  if (haveData) {                        // account already has progress: local loses
    await CgSdk.data.setItem('desertspoon.migrated.v1', '1');
    return 'skipped-data-wins';
  }
  let copied = 0;
  for (const k of keys) {
    const raw = localStorage.getItem('desertspoon.' + k);   // read-only, once
    if (raw !== null) { await SaveStore.set(k, raw); copied++; }
  }
  await CgSdk.data.setItem('desertspoon.migrated.v1', '1');
  return copied ? 'imported:' + copied : 'nothing-to-import';
}
```

Rules the code above encodes:

1. **Import only when the account has no save.** `save.v2` or `save.v1` present in `data`
   means the account already has progress, and the local copy is not consulted at all.
2. **All six keys move together**, so contracts, skills and settings do not desync from the
   save they belong to.
3. **The marker is written last.** If the import throws halfway, the next boot retries and
   overwrites the same keys with the same values. The import is idempotent because it copies
   the local bytes verbatim rather than merging.
4. **The local copy is never deleted or modified.** A player who goes back to the Pages build
   finds the game exactly as they left it there. This is deliberate: the two builds then hold
   two independent progresses, which is the honest state of affairs and cannot silently
   corrupt either one.
5. **A failed import does not block play.** If the import throws, log and continue with
   whatever `data` holds; a fresh game is started, and the local copy is still on disk for a
   later retry (the marker was not written).

### 5.4 When the two disagree

| Situation | Winner | What the player sees |
|---|---|---|
| `data` empty, local has a save | local, imported once | their existing progress, unchanged |
| `data` has a save, local has a save (any age) | `data` | their account progress; nothing is merged |
| `data` has a save, local is *newer* (higher level, more money) | `data` | account progress. The local save is not uploaded. |
| `data` has a save that fails `validateSave` | `data.save.v2.bak`, then local, then fresh | `loadNote` line on the start screen, same text as today |
| `data` has no save, local has no save | fresh game | `DEFAULT_STATE` |
| Player resets on CrazyGames | `data` wiped, local untouched | fresh game; returning to Pages shows the old local save |
| Player resets on Pages | local wiped, `data` untouched | fresh game there; CrazyGames still shows the account save |

**No merge, ever.** Two divergent saves cannot be combined safely: money and `stagesCleared`
and `fieldTop` are coupled, and mixing them produces states the game was never written to
handle (a cleared stage with a field that was never dug, treasure ids from a stage the player
is not in, a `loadKg` above the current bag's capacity, `validateSave` would repair each
field individually and silently produce a state that never existed). Last-writer-wins at the
whole-save level is the only rule that keeps every state reachable by play.

Two honest consequences to tell the player, in the reset dialog:

- Reset on one build does not reset the other.
- Playing the Pages build after migrating does not change the CrazyGames save.

### 5.5 Failure modes

| # | Failure | How it shows up | Handling |
|---|---|---|---|
| 1 | **Guest → account sync.** For guests the Data module is localStorage-backed; when the player logs in, that guest data is synced to their account (sdk/data). | A player who plays as a guest on one device, then logs in on another, can have guest data pushed into an account that already had progress. Which side wins is **not documented**. | Never write to `data` before `init()` resolves, and treat init as the moment the identity is fixed. Do not add a "sign in" prompt mid-session. This is the one failure mode we cannot fully control; flag it to QA and test it on a real account. |
| 2 | **Two devices offline.** The module syncs whole strings; there is no merge and no conflict callback. | Device A and device B both play offline, both sync; the later write wins and the other device's session is gone. | Nothing in the module can prevent it. `save.v2.bak` limits the loss to one write on the surviving device. Document it; do not build a custom conflict UI. |
| 3 | **`dataLimitExcedeed`** (1 MB). | Thrown from `setItem`; the save does not land. | A save is ~48 KB, so this only happens if something pathological grows a key. Catch it, `toast('Could not save progress, storage is full')` once (`saveFailedShown`, `js/save.js:96-99`), keep playing. Do not fall back to local mid-session: that would fork the save. |
| 4 | **`dataModuleDisabled`**, the "Progress Save" toggle was not set at submission. | Every call throws with that code, in every session, for every player. | Detect on the first read; if the code is `dataModuleDisabled`, `SaveStore.backend = 'local'` for the session, show one toast, and carry on. The game must remain fully playable. This is also the pre-submission check: if it fires on the preview tool, the toggle is wrong. |
| 5 | **`sdkDisabled`**, running on a domain where the SDK is disabled. | Calls throw. | Same path as 4: fall back to `local`, no player-visible error beyond the toast. |
| 6 | **A newer build wrote the save.** | `validateSave` returns `versionMismatch` (`js/save.js:45`). | Today that means a fresh game. With a synced account this now happens on *every* device at once, which is much worse than before. **Rule: `SAVE_VERSION` may not be bumped without a migration function in the same commit.** |
| 7 | **Import runs twice** because the marker was lost (browser storage cleared on the Pages side does not touch `data`; the marker lives in `data`). | The import is skipped as soon as `data` has a save. | Harmless. Only reachable when `data` is empty, in which case the import is exactly what should happen. |
| 8 | **Partial write between `save.v2.bak` and `save.v2`.** | `saveGame` reads `save.v2`, writes it to `.bak`, then writes the new `save.v2` (`js/save.js:92-94`). A throw between them leaves `.bak` == the previous save and `save.v2` == the previous save. | Safe by construction. Keep the order. |
| 9 | **Data module unavailable at init but present later** (init timeout hit, then the SDK finishes). | Backend was chosen as `local` for the session. | Accept: one session saves locally on a CG player's machine, and the account save is untouched. Do not hot-swap backends mid-session. |
| 10 | **Storage blocked entirely** (private mode, quota 0). | `set` returns false today. | Existing toast path (`js/save.js:96-99`) already covers it. |

### 5.6 Write cadence

Today: `setInterval(saveGame, 5000)` (`js/skills.js:412`) plus `saveSoon()` (400 ms debounce)
plus explicit saves on stage complete, gate fee, purchase, sell and pause. On the Data module
each `saveGame` is three round trips (`get` prev, `set` bak, `set` new) at ~48 KB each.

Change on CrazyGames only:

- drop the 5 s interval to **30 s**;
- keep every event-driven save as it is;
- keep the save in `showPause()` (`js/core.js:1318`) and the `visibilitychange` → `showPause()`
  path (`js/skills.js:402-404`), which is what protects the player when the app is
  backgrounded;
- keep the 400 ms debounce.

The Pages build keeps the 5 s interval unchanged.

### 5.7 Rollback

`SaveStore.backend` is chosen by one line in `boot()`. Rolling back to local-only is that line
returning `'local'`, plus leaving the import in place (it is inert without the `cg` backend).
No data is destroyed by a rollback: the local copy is still on the player's machine, and the
Data copy stays on their account.

### 5.8 What does not change

`validateSave`'s repair rules, the six key names, the prefix, `SAVE_VERSION`, the `.bak`
rotation, the "damaged save" and "incompatible version" notes, and `wipeSaveAndReset`'s
behaviour, except that the reset must also remove the import marker if we want a reset on
CrazyGames to be re-importable (recommended: **do not** remove the marker; a reset means
reset, and re-importing the old local save after a deliberate reset would be a bug).

---

## 6. Loading and init order

### 6.1 What `boot()` does today (`js/core.js:1365-1475`)

1. `currentStage = STAGES[0]`, gate and world bounds set.
2. `field = buildField(currentStage)`, the heavy synchronous step; `settleAll(80)` runs here.
3. `initScene()`.
4. `updateGateSign()`.
5. `initTouch()`, reads `isTouch` (`js/core.js:574-575`), builds the touch UI.
6. `rawSaveExists = await SaveStore.get('save.v2') || … 'save.v1'`.
7. `await loadContracts()` (`js/world.js:2067`).
8. `hasSave = await loadGame()` (`js/save.js:115`).
9. If there is a save: `sandView.syncAll()`, `buildHandTool()`, show `#continue-btn`.
10. Gate state, `refreshProgress()`, `updateHUD()`, `updateMuteBtn()`.
11. `loadNote` into `#loading-note`.
12. `animate()`.
13. `?debug=1` installs `window.__DS`.

`boot()` is called as a bare statement at `js/skills.js:413` and nothing awaits it. The start
screen is in the DOM from the first paint, so **`#play-btn` is clickable before the save has
loaded**. That is a latent bug today (a fast click during the `await` on storage starts the
game on `DEFAULT_STATE`), and the SDK widens the window because init and the data preload add
two more awaits. This work should close it.

### 6.2 The new order

| Step | Where | Notes |
|---|---|---|
| 0 | `js/cg.js` at parse time | inject the SDK script on a CG host, start `SDK.init()` immediately and expose `CgSdk.ready` (memoised promise, 3 s cap); queue `loadingStart()` |
| 1 | `js/skills.js:413` | `boot()` |
| 2 | first lines of `boot()` | disable `#play-btn`, set `#loading-note` to "Connecting to CrazyGames…" |
| 3 | `js/save.js`, the first `SaveStore.get` | `await ensureBackend()`: awaits `CgSdk.ready()`, selects the backend, runs the one-time import. No new `boot()` line, because `boot()` already awaits a read at `js/core.js:1376` |
| 4 | `boot()` | `buildField`, `initScene`, `updateGateSign`, unchanged |
| 5 | `boot()` | `isTouch = resolveTouch()`, **before** `initTouch()` |
| 6 | `boot()` | `initTouch()` |
| 7 | `boot()` | `rawSaveExists`, `loadContracts()`, `loadGame()`, unchanged |
| 8 | `boot()` | gate state, `refreshProgress()`, `updateHUD()`, `updateMuteBtn()` |
| 9 | `boot()` | `CgSdk.loadingStop()`, `animate()`, re-enable `#play-btn`, clear the note |
| 10 | `js/core.js:1303` `startGame()` | `CgSdk.gameplayStart()` |

The 3 s cap matters: on a disabled or slow domain `init()` may take seconds or reject, and a
player must never stare at a disabled button because a third party is slow. On timeout the
session runs in local mode for its whole life and does not retry (5.5, case 9).

`ensureBackend()` is memoised on `SaveStore`, so the wait happens once, inside the first
storage call, and it starts at parse time rather than after the field is built.

### 6.3 What the player sees before the SDK is ready

The start screen exactly as it ships (`index.html:284-296`): title, tagline, the four control
lines, `#play-btn`, `#continue-btn`, `#loading-note`, `#start-note`. Only two things differ:

- `#play-btn` is `disabled` and reads `LOADING…` until boot finishes;
- `#loading-note` reads `Connecting to CrazyGames…`, and reverts to empty (or the existing
  damaged-save note) once init settles.

Behind it the canvas is already the page background (`#1a1206`, `index.html:16`) until
`animate()` draws the first frame. No spinner, no new screen: the start screen *is* the
loading screen today, and the SDK wait fits inside it.

On the Pages build step 3 resolves `null` synchronously, so the "Connecting…" line never
renders and the disabled `#play-btn` is gone in the same tick. Everything the player sees on
the Pages build is what ships today; the only new thing is that PLAY cannot be clicked before
the save has loaded, which is a bug fix, not a change of experience.

### 6.4 `gameplayStart` / `gameplayStop` mapping

The docs: start on "game start, resume, revive, enter next level"; stop on "entering a menu,
ending level, pausing the game"; do **not** call stop when the user switches focus or leaves
the game area.

| Event | Call |
|---|---|
| `startGame()` (`js/core.js:1303`) | `gameplayStart()` |
| `showPause()` (`js/core.js:1317`) | `gameplayStop()` |
| `resumeGame()` (`js/core.js:1323`) | `gameplayStart()` |
| `openShop()` / `closeShop()` | `gameplayStop()` / `gameplayStart()` |
| `completeStage()` (`js/core.js:1063`) | `gameplayStop()` |
| `showStageIntro()` / `showFinalPanel()` (`js/core.js:1035`) | `gameplayStop()` |
| CONTINUE on either card | `gameplayStart()` |
| `showConfirm()` (`js/core.js:1338`) | `gameplayStop()` |
| `visibilitychange` → `showPause()` (`js/skills.js:402`) | **no call**, pass a `fromVisibility` flag so `showPause` skips it; the platform handles focus loss |

### 6.5 `muteAudio`

`sdk.game.settings.muteAudio` must take priority over the in-game toggle, and the in-game
toggle must not be able to re-enable audio while the platform says muted (sdk/game).

Rule: `AudioSys` gets a transient `platformMuted` flag (never written to `state`, never
saved, otherwise a platform mute would be persisted into the local save and follow the player
to the Pages build). Effective mute is `state.muted || AudioSys.platformMuted`. Set it once
after init, and again from `addSettingsChangeListener`. The existing `#mute-btn` and the
settings checkbox keep showing the *player's* preference.

---

## 7. Touch detection through system info

### 7.1 The violation

`js/core.js:574-575`:

```js
let isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  (('ontouchstart' in window) && navigator.maxTouchPoints > 0);
```

The technical requirements say: "We strongly recommend to rely on our system info to implement
a device-specific experience. Don't rely on touch detection (for example `ontouchstart` or
`navigator.maxTouchPoints`) to show mobile controls, because many laptops have touchscreens
and desktop players would end up seeing mobile controls." This build does exactly what the
page says not to do, and `pointer: coarse` does not save it, a touchscreen laptop reports
`pointer: fine` for the mouse but the `||` chain still catches `maxTouchPoints`.

### 7.2 The replacement

```js
// js/core.js, replacing lines 574-575
let isTouch = false;
function resolveTouch(sdk) {
  const t = sdk && sdk.user && sdk.user.systemInfo &&
            sdk.user.systemInfo.device && sdk.user.systemInfo.device.type;
  if (t === 'mobile' || t === 'tablet') return true;
  if (t === 'desktop') return false;
  // No SDK (Pages build) or no system info: the old heuristic, and only here.
  return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    (('ontouchstart' in window) && navigator.maxTouchPoints > 0);
}
```

`systemInfo.device.type` is `"desktop" | "tablet" | "mobile"` (sdk/user), and it is available
once `init()` resolves.

### 7.3 Everything that reads `isTouch`

All of these must be evaluated after `resolveTouch`, i.e. after step 7 in 6.2 and before
`initTouch()`:

- `initTouch()` (`js/core.js:655`), early-returns when `!isTouch`; adds `body.touch`
  (`index.html` moves the sound controls top-right) and the touch UI, and rewrites the start
  screen's control lines (`js/core.js:660-668`).
- the gate prompt (`js/core.js:542`), "Tap **ENTER**" vs "Press **E**".
- the interaction prompt / `btn-act` labels (`js/core.js:1276-1277`).
- `contractsPromptHtml()` (`js/world.js:2352`), "Tap **CONTRACTS**" vs "Press **E**".
- `__DS.isTouch` (`js/core.js:1401`).

The value is computed once per session and never re-evaluated, which is correct: a
`systemInfo` device type does not change mid-session, and re-deciding would swap the control
scheme under the player's hands.

### 7.4 Note on tablets

`device.type === 'tablet'` maps to touch controls, which is what the docs intend (tablet
iframes are 1080×607 and are treated as touch). The tablet layout has not been checked at
that size, see section 9.

---

## 8. Ads

### 8.1 The rules this design obeys

From requirements/ads and resources/midgame-ads-pacing:

- midgame ads never interrupt gameplay and never sit on a navigational button;
- the game is paused and the UI blocked from the moment an ad is requested until
  `adFinished` or `adError`;
- audio is muted when the ad **starts playing**, not when it is requested;
- an `adError` of any code must let the game continue;
- CrazyGames enforces at most one midgame ad every 3 minutes and returns `adCooldown`
  otherwise, so the game does not need its own cooldown to be safe, but it does need one to
  be tasteful;
- rewarded ads are opt-in, never chained, never on an active gameplay screen, never offered
  too often, and always have a non-ad route to the same reward.

### 8.2 Midgame: one placement only

**The stage-complete card, on CONTINUE.** `completeStage()` (`js/core.js:1063`) is the only
place in the game where the player has finished a milestone, is already paused, and is looking
at a summary. The request fires from the CONTINUE handler (`js/skills.js` wiring for
`#stage-continue-btn`), not from `completeStage()` itself, so the player always reads the
reward before anything is asked of them.

Not a placement, now or later:

- the gate-fee confirm (`showConfirm`, `js/core.js:1338`): it is a purchase dialog, and the
  ad rules forbid ads on buttons the player uses to navigate or buy;
- the stage intro card (`showStageIntro`, `js/core.js:1035`): the player is being told where
  they are, and an ad there lands between the transition and the first scoop;
- the shop (`openShop`), the pause screen, the contracts board;
- anywhere in `animate()` while `started && !paused`.

### 8.3 The gates, as numbers

Every gate below must pass before a request is made. Constants live in `js/cg.js`.

| Gate | Value | Why |
|---|---|---|
| `MIDGAME_MIN_SESSION_MS` | **300 000** (5 min of play time this session) | the pacing page says wait until the player has played 3–5 minutes |
| `MIDGAME_MIN_GAP_MS` | **300 000** (5 min since the last midgame *request*) | stricter than the SDK's 180 000 (3 min) ceiling, so the SDK never has to reject us on cooldown |
| `MIDGAME_MAX_PER_SESSION` | **6** | a hard stop; a long session cannot turn into an ad reel |
| `MIDGAME_STORM_CLEAR_S` | **60** | skip if `stormState.phase !== 'calm'` or `stormState.timeToNext < 60` |
| contract gate | `contractsOpen` is false and `contractReady()` is false | see 8.6: contracts run most of a session, so only the payout moment blocks an ad |
| stage gate | at least one stage cleared this session (`state.stagesCleared.length >= 1`) | the first clear is the tutorial; nothing before it |

Play time is measured in the same way `state.playSeconds` is (`js/save.js:85`), accumulated
only while `started && !paused && !shopOpen`, so time spent staring at a menu does not count
toward the 5 minutes.

### 8.4 The request sequence

```js
// js/cg.js
function requestMidgame(onDone) {
  if (!midgameAllowed()) { onDone(); return; }
  blockUI(true);                       // disable the card's buttons, block clicks
  CgSdk.requestMidgame({
    adStarted:  () => { AudioSys.platformMuted = true; },
    adFinished: () => { AudioSys.platformMuted = false; blockUI(false); onDone(); },
    adError:    (err) => {
      AudioSys.platformMuted = false;  // only if we muted; harmless either way
      if (err && err.code === 'adsDisabled') adsOffForSession = true;
      blockUI(false); onDone();        // every code continues the game
    }
  });
}
```

- The game is already `paused` on the stage card, so the sim is frozen before the request
  even starts; `blockUI` only stops the DOM.
- Audio is muted on `adStarted`, never on request, exactly as the requirements ask.
- `adCooldown`, `unfilled`, `adblock`, `other`: continue, no message, no retry.
- `adsDisabled`: set `adsOffForSession` and hide all ad UI for the rest of the session (this
  is the Basic Launch path, and the Kids/offline path).
- The 5-minute gap is stamped **on request**, not on success, so a run of unfilled ads does
  not turn into a request every transition.

### 8.5 Rewarded: worth having, and what it pays

**Recommendation: yes, one placement, "double the stage reward" on the stage-complete card.**

It is the one reward the game can pay in every area. A treasure hint was the other candidate
and it fails: `SALT PAN` and `GLASS FLATS` have `treasures: []` (`js/core.js:452-503`), so a
hint would be worthless in half the game.

Payout, read from `completion.bonusMoney` / `completion.bonusXp` (`js/core.js:397-501`):

| Stage | Bonus today | With the rewarded ad |
|---|---|---|
| Sand Yard | $200 + 200 XP | $400 + 400 XP |
| Dark Wadi | $350 + 300 XP | $700 + 600 XP |
| Salt Pan | $900 + 700 XP | $1,800 + 1,400 XP |
| Glass Flats | $1,600 + 1,200 XP | $3,200 + 2,400 XP |

XP is not decoration: `skillPointsEarned()` is `level - 1` (`js/skills.js:65`) and
`xpForLevel(l) = 100 * l` (`js/skills.js:338`), so XP is the only route to skill points.

Caps:

| Cap | Value |
|---|---|
| `REWARDED_MIN_SESSION_MS` | **300 000** (5 min) |
| `REWARDED_MIN_GAP_MS` | **600 000** (10 min since the last rewarded request) |
| `REWARDED_MAX_PER_SESSION` | **3** |
| `REWARDED_MAX_PER_STAGE` | **1** per stage clear, the card cannot be farmed by replaying |
| storm / contract gate | same as 8.3 |

UI rules, all from requirements/ads:

- The ad button and the decline button are the **same `.big-btn`**, same size, font and
  colour. The decline is not smaller, not greyed, not delayed.
- A video icon marks the ad button.
- The reward is paid on `adFinished` only. On `adError`, nothing is paid, and the player keeps
  the normal bonus.
- A toast confirms the doubled payout.
- **The non-ad alternative:** the same doubling can be bought for the stage's `bonusMoney`
  (Sand Yard $200, Dark Wadi $350, Salt Pan $900, Glass Flats $1,600), offered as a
  `.big-btn secondary` under the other two, hidden when the player cannot afford it. Paying
  the bonus to double the bonus nets zero money and +`bonusXp` XP, which is a real trade
  because XP buys skill points. This is the "a user can also buy the reward with coins"
  requirement, and it is why the money-for-XP trade is the shape chosen.

Rejected: a rewarded "keep playing" or "second chance", the game has no death, so there is
nothing to keep playing from.

### 8.6 The contract gate

Settled: the narrow reading. `midgameAllowed()` blocks an ad only when the player is about to
be paid for a contract, not whenever a contract is active.

```js
// js/cg.js, inside midgameAllowed()
if (typeof contractsOpen !== 'undefined' && contractsOpen) return false;   // board open
if (typeof contractReady === 'function' && contractReady()) return false;  // claim waiting
```

Why: contracts run for most of a session (they count kilograms removed,
`contractProgressKg`, `js/world.js:1985`), so gating on `contractActives().length === 0`
(`js/world.js:1954`) would remove most of the midgame inventory and buy the player nothing.
What the rule protects is the payout moment, and that moment is `contractReady()`
(`js/world.js:1990`) or the board being open.

The stage-complete card can coincide with a contract becoming claimable. When it does, no ad
runs: the player gets their contract money first, and CONTINUE goes straight through.

### 8.7 Banners and Basic Launch

- **No banners in v1.** The only screens open long enough are the start screen and the shop,
  and at 800×450 a 300×250 banner would cover the HUD. `bannersDisabled` also fires inside
  the CrazyGames app, so the code would be dead exactly where mobile players are.
- **Basic Launch must not look broken.** Ads are disabled during Basic Launch, so the first
  `adsDisabled` response turns `adsOffForSession` on and every ad button disappears for the
  rest of the session. There must never be a "watch a video" button that does nothing, the
  requirements name that as a rejection reason.
- **Adblockers** play normally. `adError` with `code: 'adblock'` continues the game, and the
  rewarded button simply stops paying; nothing is locked behind it.

---

## 9. Requirement checklist for this build

Status legend: **OK** = verified compliant at `798b6be`; **VIOLATION** = fails a written
requirement today; **PARTIAL** = passes the letter, fails the intent; **CHECK** = cannot be
settled without a browser run or a submission-time setting; **N/A** = does not apply.

### 9.1 Technical requirements

| # | Requirement | Status | Evidence / what to do |
|---|---|---|---|
| T1 | Total file size ≤ 250 MB, ≤ 1500 files | OK | repo at `798b6be`: 47 files, 1.89 MB total (largest: `vendor/three.min.js` 594 KB) |
| T2 | Initial download ≤ 50 MB (≤ 20 MB for mobile homepage) | OK | 1.89 MB total; `index.html` + `vendor/` + `js/` is under 1.2 MB before audio |
| T3 | Initial download measured to the first `Gameplay start` when the SDK is integrated | OK once §6 lands | `gameplayStart()` on `startGame()` (`js/core.js:1303`) |
| T4 | Relative paths only | OK | `index.html:353-362` uses `vendor/…`, `js/…` |
| T5 | Chrome and Edge | CHECK | no browser run in this task |
| T6 | Chromebook, 4 GB RAM | CHECK | `three.min.js` + the sand shader is the risk; measure FPS on a low-end profile |
| T7 | Mouse, keyboard and touch all supported | OK | `js/core.js:655-717` touch, `:640-651` keyboard, `:593-609` pointer lock with drag fallback |
| T8 | Playable in landscape on desktop | OK | full-bleed canvas, `index.html:18` |
| T9 | Touch/device decision from system info, **not** `ontouchstart` / `maxTouchPoints` | **VIOLATION** | `js/core.js:574-575` uses both. Fix in §7 |
| T10 | Orientation configured at submission, no in-game lock | OK | no orientation code anywhere in `index.html` or `js/*.js`; set landscape (and the second orientation if portrait is wanted) in the submission form |
| T11 | `user-select: none` on body, with vendor prefixes | **PARTIAL** | `index.html:17` sets the unprefixed property only. Add `-webkit-`, `-moz-`, `-ms-` as the requirements page shows |
| T12 | Works inside the CrazyGames app with device safe areas | **VIOLATION** | `index.html:14-15` reads `env(safe-area-inset-*)`. Inside the app's iframe `env()` is 0 on Android and wrong on iOS; the SDK's `--safe-area-inset-*` must be the first fallback: `--safe-top: var(--safe-area-inset-top, env(safe-area-inset-top, 0px))` (and the same for right/bottom/left) |
| T13 | Resume audio after iOS interrupts it | **VIOLATION** | `js/shop.js:253-254` resumes only when a node is created. Add the documented `touchend` → `Howler.ctx.resume()` when `state === 'suspended'` |
| T14 | SDK integrated, `Gameplay start` fired | **VIOLATION** | no SDK at all today. §3, §6 |
| T15 | `game.settings.muteAudio` respected, taking priority over in-game audio | **VIOLATION** | `state.muted` only (`js/shop.js:154`, `js/settings.js:193`). §6.5 |
| T16 | Data module for progression | **VIOLATION** (if progress save is claimed) | `SaveStore` is local-only. §5 |
| T17 | Sitelock, if implemented | N/A | not implemented. If added, whitelist `*.crazygames.com`, `capacitor://*.crazygames.com`, and the app's `https://app.crazygames.com` |
| T18 | Terms/Privacy notice if extra personal data is collected | N/A | the game collects nothing beyond SDK events |

### 9.2 Gameplay requirements

| # | Requirement | Status | Evidence / what to do |
|---|---|---|---|
| G1 | Readable at `devicePixelRatio: 1` at 907×510, 1216×684, 1077×606, 821×462, 1366×768, 1920×1080, 1536×864, 1280×720, 800×450, 1080×607 | CHECK | no visual run here. The HUD is two fixed panels (`min-width: 220px` + `200px`, `index.html:26,47`) and a bottom bar at `min(430px, 72vw)` (`index.html:54`); that fits 800×450 horizontally, but the touch stick, `#prompt` at `bottom: 100px` and the storm chevron need a look at 800×450 and 1080×607 |
| G2 | Consistent physics at 144/165 Hz | CHECK | `dt = Math.min(clock.getDelta(), 0.05)` (`js/core.js:1093`); movement, dig and settle are all dt-scaled, but the 0.05 cap changes behaviour below 20 FPS rather than above. Needs a 144 Hz run |
| G3 | English localization | OK | all strings are English |
| G4 | Use `locale` from system info if translations exist | N/A | English only |
| G5 | Intuitive controls; avoid restricted keys | **PARTIAL** | `Escape` is bound to close the shop (`js/core.js:648`), and Escape exits fullscreen on the web. Move the shop's close to `E`/`Tab`, or accept that Escape leaves fullscreen |
| G6 | Smooth performance, no errors or crashes | CHECK | not measured here |
| G7 | Originality | OK | original assets; `vendor/three.min.js` and `vendor/howler.min.js` are libraries, not game content |
| G8 | **Fullscreen provided by CrazyGames; custom fullscreen buttons prohibited** | OK | no `requestFullscreen`, no fullscreen button anywhere in `index.html`, `js/core.js`, `js/ui.js`, `js/settings.js`, `js/skills.js`, `js/shop.js`, `js/sand.js`, `js/world.js` |
| G9 | No cross-promotion; no external links | OK | no outbound links in `index.html`; favicon is a `data:` URI |
| G10 | PEGI 12 | OK | no violence, no gambling, no chat |
| G11 | Land new users in gameplay with ≤ 1 click | OK | `#play-btn` (`index.html:293`) → `startGame()`. The SDK wait in §6 must not add a click |
| G12 | Works with ads disabled (Basic Launch) | OK by design | §8.7 |

### 9.3 Advertisement requirements

| # | Requirement | Status | Evidence / what to do |
|---|---|---|---|
| A1 | Only ads served through the SDK | OK | none exist today |
| A2 | No midgame ad interrupting gameplay, none on a navigational button | OK by design | the only placement is the stage-complete card (§8.2) |
| A3 | Game paused and UI blocked while an ad is requested or shown | OK by design | `paused` is already true on the card; `blockUI` covers the DOM (§8.4) |
| A4 | Audio muted on `adStarted`, not on request | OK by design | §8.4 |
| A5 | `adError` handled for every code | OK by design | §8.4 |
| A6 | Rewarded: opt-in, no chaining, same-size decline, video icon, non-ad alternative, no reward on error | OK by design | §8.5 |
| A7 | No rewarded button on an active gameplay screen | OK by design | the button lives on the stage-complete card only |
| A8 | Adblockers can play normally | OK by design | §8.7 |
| A9 | No dead rewarded buttons when ads are disabled | OK by design | `adsOffForSession` hides the UI (§8.7) |

---

## 10. Open decisions and what I could not verify

### 10.1 Decisions for Ahmed

1. **Rewarded ads (§8.5).** Recommended: one placement, double the stage reward, with the
   money-priced alternative. The alternative is to ship v1 with midgame only.
2. **Reset scope (§5.4).** Resetting on CrazyGames does not reset the Pages build, and vice
   versa. Accept and say so in the dialog, or add a "reset everywhere" option that also clears
   the other store.
3. **Sitelock.** Optional. If wanted, three origins must be whitelisted before submission.

### 10.2 Not verified

- **Pointer lock inside the CrazyGames iframe.** `canvas.requestPointerLock()`
  (`js/core.js:596`) needs the embedding iframe to carry `allow="pointer-lock"`. I cannot
  inspect their iframe from here. The build already degrades to drag-look on
  `pointerlockerror` (`js/core.js:608-609`), so the failure is survivable, but it should be
  checked on the live portal.
- **Guest → account sync precedence in the Data module.** The docs describe the sync but not
  which side wins when an account already has progress (5.5, case 1). Test on a real account
  with two devices.
- **Whether `SDK.data` rate-limits writes.** Undocumented; §5.6 reduces the write rate to
  1/6 on CrazyGames as a precaution.
- **The exact v3 build served today.** The URL is unversioned and fetching the script returned
  no readable body, so no version string is recorded here. Record it at QA time.
- **The ten iframe sizes and DPR 1 (G1), 144 Hz (G2), Chromebook/Safari (T5, T6, G6).** No
  browser run was part of this task; all are marked CHECK rather than OK.
- **`environment` values.** `'crazygames' | 'local' | 'disabled'` comes from the v3 migration
  notes in sdk/intro; the disabled-domain behaviour (init resolving late, then calls throwing)
  is described consistently by third-party integrations, not by a page I could cite directly.
  §6.2's 3 s timeout makes the question moot either way.
- **Whether `--safe-area-inset-*` is set on the page or on the game's own document.** The
  CrazyGames app page says "the CSS variables that the SDK sets on your page", which for an
  iframe game means the game's document. If it turns out to be the parent only, T12's fix
  degrades to `env()`, which is what ships today.

---

## 11. Implementation order

Five branches, merged in this order. Each one is small enough for a single bot run, and each
one can be checked in the browser on its own commit without the next branch existing.

File ownership is strict, so no branch can conflict with another:

| Branch | Files | Why here |
|---|---|---|
| 1 | `index.html`, `js/cg.js` (new) | page shell and SDK surface. Nothing may edit `index.html` after this. |
| 2 | `js/core.js` | touch and the boot guard. The only branch that edits `core.js`. |
| 3 | `js/shop.js` | audio. The only branch that edits `shop.js`. |
| 4 | `js/ads.js` (new), `js/skills.js` | ads. The only branch that edits `skills.js`. |
| 5 | `js/save.js` | migration. The only branch that edits `save.js`, and it lands last. |

`js/world.js`, `js/sand.js`, `js/ui.js` and `js/settings.js` are untouched by all five. The
rewarded buttons are built at runtime into `#stage-screen` precisely so branch 4 does not need
`index.html`.

### Branch 1: page shell and SDK surface

**Files:** `index.html`, `js/cg.js` (new).

**Does:** adds `<script src="js/cg.js">` above `js/core.js`; adds the safe-area alias
(`--safe-top: var(--safe-area-inset-top, env(safe-area-inset-top, 0px))`, same for the other
three) at `index.html:14-15`; creates `js/cg.js` with host detection, script injection,
`CgSdk.ready` (memoised, 3 s cap), `systemInfo()`, and the no-op surface from section 4.

**Verify before merge:** on the Pages build the network panel shows no request to
`sdk.crazygames.com`, the page renders as it does on main, PLAY works, console is clean. On
the preview tool (or locally with `?cgsdk=1&useLocalSdk=true`) `CgSdk.enabled === true`,
`await CgSdk.ready()` resolves, and `CgSdk.systemInfo().device.type` returns a value. With the
SDK present `getComputedStyle(document.documentElement).getPropertyValue('--safe-top')` is
non-empty; without it, it falls back to the `env()` result.

**Must not merge if:** any request leaves for `sdk.crazygames.com` on the Pages build, or the
first frame is later than main's, or a console error appears on either build.

### Branch 2: touch detection and the boot guard

**Files:** `js/core.js`.

**Does:** replaces `js/core.js:574-575` with `resolveTouch()`; assigns `isTouch` before
`initTouch()`; disables `#play-btn` at the top of `boot()` and re-enables it at the end.

**Verify before merge:** on a desktop with the SDK, `body` has no `.touch` class, the start
screen shows the mouse and keyboard lines, `__DS.isTouch === false`. On a phone the touch UI
and the tap copy appear. On a touchscreen laptop on the preview tool the player gets desktop
controls, which is the whole point of the branch. Clicking PLAY within the first 100 ms of
load does nothing; after boot it works and still shows CONTINUE when a save has progress.

**Must not merge if:** a desktop player gets the touch UI, or the Pages build's start screen
loses its control text, or PLAY stays disabled after boot, or a fast click can still start a
game on `DEFAULT_STATE`.

### Branch 3: audio

**Files:** `js/shop.js`.

**Does:** adds the transient `platformMuted` flag and makes effective mute
`state.muted || platformMuted`; wires `CgSdk.muted()` and `CgSdk.onSettings()`; resumes the
Howler context on `touchend`/`click` when it is `suspended`.

**Verify before merge:** the mute button and the settings checkbox still mute and unmute, and
the only thing that reaches the save is `state.muted`. With `?muteAudio=true` on the local SDK
the game is silent and the in-game toggle cannot unmute it, while the checkbox still shows the
player's own preference. On an iPhone, background the app mid-game, return, tap once, and wind
and dig sounds come back.

**Must not merge if:** the platform mute is written into `state` (it would follow the player
into the local save and onto the Pages build), or the toggle gets stuck, or audio plays on a
suspended context.

### Branch 4: ads

**Files:** `js/ads.js` (new), `js/skills.js`.

**Does:** the gate function with the 8.3 numbers and the 8.6 contract rule; the midgame
request on the stage-complete CONTINUE; the rewarded buttons created into `#stage-screen` at
runtime; payout on `adFinished` only; `adsOffForSession` after an `adsDisabled`.

**Verify before merge:** on the preview tool with `?debug=1`, force a stage clear and walk the
matrix: no ad before the first clear, none before 300 s of play, none when the gap is under
300 s, none during `watch`/`wall`/`pass`, none when a contract is claimable or the board is
open. CONTINUE completes with the SDK absent (Pages build), with an adblocker (`adblock`), and
with `adsDisabled`. A rewarded ad doubles the bonus exactly once per stage clear and pays
nothing on `adError`. After one `adsDisabled`, no ad UI appears again in the session.

**Must not merge if:** any path leaves the player on the card without a working CONTINUE, or
the Pages build shows an ad button, or a reward is paid without `adFinished`, or an ad can fire
on the gate-fee confirm or the stage intro card.

### Branch 5: save migration

**Files:** `js/save.js`.

**Does:** `ensureBackend()` / `selectBackend()`; `migrateLocalToData()` with the marker; the
Data fallbacks and error mapping from 5.5; the 30 s cadence on CrazyGames; `wipeSave` removing
from the active store.

**Verify before merge:** walk the 5.4 matrix by hand on the preview tool with a seeded
`localStorage`. Import happens once; the second boot does not import again; `data` wins over a
newer local save; a corrupt `data` save falls back to `.bak`; `dataModuleDisabled` falls back
to local and the game stays playable; `SAVE_VERSION` is still 1; a save written on device A
appears on device B for a logged-in account.

**Must not merge if:** any row of 5.4 produces a fresh game where a valid save existed, or the
import can run twice and overwrite, or a reset leaves the marker in a state that re-imports
the old local save, or the Pages build's save path changes in any way.

### Why this order

Branch 1 must land first because everything after it reads `CgSdk`. Branch 2 needs branch 1's
`systemInfo()`, and branch 4 assumes branch 2's PLAY gating and the touch copy. Branch 3 has
no dependency but is tiny and shares the audio flag branch 4 relies on. Branch 5 is last and
alone: it is the only branch that can lose a player's data, so it must not be reviewed next to
anything else, and it must not be in flight while another branch changes what `boot()` does.
