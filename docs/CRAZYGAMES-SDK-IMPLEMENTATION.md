# CrazyGames SDK: what this branch adds

**Branch:** `agent-chief/crazygames-sdk`, off main `8002103`.
**Status:** SDK init, loading screen, systemInfo device detection, rewarded/midgame ad hooks and
an off cloud-save flag. Not merged. No placement decision is made anywhere in it.
**Written:** 21 Dec 2026. Companion to `docs/CRAZYGAMES-SDK.md` (the spec).

## 1. What changed

| File | Change |
|---|---|
| `js/cg.js` | rewritten as the loader + adapter. On a CrazyGames host (or `?cgsdk=1`) it injects `crazygames-sdk-v3.js` and starts `init()` at parse time. Adds `ready()` (memoised, 3 s cap), `environment`, `usable`, `loadingStart/Stop`, `happytime`, `reportGameCompletedPercentage`, `game.settings`/`onSettings`, and reads `systemInfo` from `SDK.user.systemInfo` (v3) with the old top-level path kept. |
| `js/cgsdk.js` (new) | `CgLoading` (the loading screen), `CgDevice` (systemInfo device type), `CgMute` (`muteAudio` as a transient flag), `CgSave` (Data module backend, **off**), `CgBoot` (the boot order). |
| `js/ads.js` (new) | `CgAds.midgame()` / `CgAds.rewarded()`: gates, UI block, sim pause, mute on `adStarted`, `adsDisabled` handling, reward only on `adFinished`. **Called from nowhere.** |
| `css/crazygames.css` (new) | the loading screen and the ad-block overlay. |
| `index.html` | one `<link>`, one loading-markup block at the top of `<body>`, two `<script>` tags. No other edit. |
| `js/core.js` | `detectTouch()`: `systemInfo` decides; `'desktop'` now beats touch sniffing. `gameplayStart/Stop` in `startGame`, `showPause`, `resumeGame`, `quitToMenu`. |
| `js/shop.js` | `AudioSys.platformMuted` (transient, never saved) in `applyVolume`; `gameplayStop/Start` in `openShop/closeShop`. |
| `js/save.js` | `SaveStore` routes through `CgSave` when the flag is on; identical to main when it is off. |
| `js/skills.js` | `CgBoot.start()` instead of `boot()`; `showPause(true)` on `visibilitychange`. |
| `tests/crazygames.test.js` (new) | 11 checks: page shell and script order, host gating, init cap, systemInfo path, boot order, device detection, gameplay events, platform mute, the off flag, and the ad hooks run in a vm (refusal, payout on `adFinished` only, `adsDisabled`, gates, no call site). |

`js/menu.js`, `js/world.js`, `js/settings.js`, `js/ui.js`, `js/sand.js` are untouched.

## 2. The boot order

1. `js/cg.js` at parse time: on a CrazyGames host, inject the SDK script and start `init()`.
2. `js/skills.js` calls `CgBoot.start()`.
3. `CgBoot.start()` shows the loading screen and sets "Connecting to CrazyGames…".
4. `await CgSdk.ready()`: script load + `init()`, capped at 3 s. On Pages `enabled` is false, so this
   resolves `false` in the same tick and nothing is fetched.
5. If usable: `CgMute.attach()`, `CgSdk.loadingStart()`.
6. `await boot()`: the game's own boot, unchanged.
7. `CgSdk.loadingStop()`, loading screen fades and is hidden.

PLAY stays locked until `bootDone` (that guard was already there), so the extra wait cannot start a
game on `DEFAULT_STATE`.

## 3. Device detection

`detectTouch()` in `js/core.js` reads `SDK.user.systemInfo.device.type`:
`mobile`/`tablet` → touch, `desktop` → **not** touch (even with a touchscreen laptop), anything else
(no SDK, no system info, unknown, throw) → the old `pointer: coarse` / `maxTouchPoints` heuristic,
which is exactly the Pages build's behaviour. `isTouch` is still resolved once per session.

## 4. The ad hooks (nothing is placed)

`js/ads.js` decides no placement. A caller would do:

```js
const r = await CgAds.rewarded({ key: 'stage:' + currentStage.id });
if (r.status === 'rewarded') { /* pay the reward */ }
// 'skipped' -> r.reason; 'error' -> r.code. Both mean "carry on".
```

The hook blocks the UI, pauses the sim if it is running, mutes on `adStarted` only, unmutes on
`adFinished`/`adError`, treats every error code as "continue", and after one `adsDisabled` refuses
every later request for the session. Gates (from the spec, §8.3): 5 min of play, 5 min gap for
midgame (10 min for rewarded), 6 midgame / 3 rewarded per session, 1 rewarded per `key`, no ad
during a storm or within 60 s of one, none while the contracts board is open or a payout is
waiting, none on an active gameplay screen, and no midgame before the first stage clear.

The two call sites the spec recommends (stage-complete CONTINUE for midgame, a rewarded button on
the same card) both live in `js/skills.js` and are **not written**. Placement is Ahmed's call.

## 5. The cloud save flag

`CgSave.ENABLED = false` in `js/cgsdk.js`. Off means every `CgSave` call answers `undefined` and
`SaveStore` is localStorage exactly as on main.

Turning it on (one edit) does this to an existing player's save, once:
1. On the first load with a usable SDK, each key in `KEYS` (`save.v2`, `save.v2.bak`, `save.v1`,
   `skills.v2`, `skills.v1`, `contracts.v1`, `settings.v1`, `intro.v1`) that the Data module does not
   have is copied from localStorage into the Data module.
2. `cg.migrated.v1` records that the import ran, so it never runs twice and never overwrites newer
   cloud data.
3. From then on every save read and write goes to the Data module. The localStorage copy is left as
   a frozen snapshot of the migration moment and is never read again.
4. If the Data module is unavailable (`dataModuleDisabled`, no SDK), that session falls back to
   localStorage.

Not tested against a live CrazyGames account, and not approved: the save-semantics change is
Ahmed's to make.

## 6. Verified in a browser (headless Chrome, swiftshader, local static server)

| Run | Result |
|---|---|
| Pages-like build, no `?cgsdk` | no request to `sdk.crazygames.com`; loading screen shown and hidden; `CgSdk.enabled` false, `usable` false, `CgAds.available` false; PLAY enabled after boot; console clean. Screenshots: `cg-loading-screen.png`, `cg-after-boot-desktop.png`. |
| Play after boot (907×510) | PLAY starts the game (`hud.on`, start screen hidden); autosave writes `desertspoon.save.v2` (48 KB) to localStorage; a seeded key is untouched; no `cg.migrated.v1`. Screenshot: `cg-gameplay-desktop.png`. |
| SDK forced on, its script blocked | loader fails, `enabled` true but `usable` false, the game boots and the loading screen still hides. |
| SDK present, local mode (`?cgsdk=1&useLocalSdk=true`) | `environment: 'local'`, `systemInfo.device.type: 'desktop'`, `CgDevice.type() 'desktop'`, `isTouch` false; `CgSdk.requestRewarded` ran `adStarted` → `adFinished` and resolved `{finished:true}`; the gated hook refused with `session-too-short`; no page errors. |
| SDK present, iPhone emulation | `systemInfo.device.type: 'mobile'` → `CgDevice.type() 'mobile'`, `isTouch` true, `body.touch` and the touch UI on. This is the requirement the old sniffing could not meet. |
| `node --test tests/*.test.js` | 50/50 pass. |

Screenshot capture in this environment takes ~20–30 s, so the loading screenshot was taken with
`js/skills.js` blocked, which holds the screen in its real mid-boot state (46 %, "Loading the
desert…").

## 7. What a reviewer should check

1. On the Pages build: no request to `sdk.crazygames.com`, and the game looks and plays as on main.
2. On the Developer Portal preview (or `?cgsdk=1&useLocalSdk=true` locally): the loading screen shows
   "Connecting to CrazyGames…" then the game, and the console has no SDK errors.
3. A touchscreen laptop on CrazyGames: no touch UI (that is `'desktop'` winning).
4. A phone on CrazyGames: touch UI, and `SDK.user.systemInfo.device.type === 'mobile'`.
5. Pause, resume, shop open/close and quit-to-menu: `gameplayStart`/`gameplayStop` in the console
   (local mode logs them), and **no** stop on a tab switch.
6. `AudioSys.platformMuted` never appears in a save.
7. `js/ads.js` has no call site, and `CgSave.ENABLED` is false.

## 8. Not done, on purpose

- Ad placement (Ahmed's decision).
- Cloud save on (needs the save-semantics approval).
- Sitelock, banners, leaderboards, user module: out of scope.
- The app-origin host list: `js/cg.js` matches `*.crazygames.com` and `?cgsdk=1`. If CrazyGames
  serves the game from an app origin that is not a crazygames.com host, that origin has to be added
  to `hostWantsSdk()`. Check it on the real app before submission.
