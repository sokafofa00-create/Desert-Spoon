/* CrazyGames SDK layer: the loader, the loading screen, systemInfo device
   detection, the ad hooks and the off cloud-save flag.

   Two kinds of check: source-level (the wiring this branch adds must stay
   where it is) and behavioural (CgAds, run in a vm with the game globals
   stubbed, must refuse or pay exactly as the requirements say). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
// Results come from a vm realm, so compare plain data, not prototypes.
const plain = v => JSON.parse(JSON.stringify(v));

/* ---------------- page shell ---------------- */
test('index.html loads the SDK layer before the game and shows the loading screen', () => {
  const index = read('index.html');
  const order = ['js/cg.js', 'js/cgsdk.js', 'js/ads.js', 'js/core.js'];
  let at = -1;
  for (const f of order) {
    const i = index.indexOf('<script src="' + f + '"></script>');
    assert.ok(i > 0, f + ' is referenced');
    assert.ok(i > at, f + ' comes after the previous script');
    at = i;
  }
  assert.match(index, /<link rel="stylesheet" href="css\/crazygames\.css">/);
  assert.match(index, /<div id="cg-loading" role="status"/);
  assert.match(index, /<div id="cg-loading-fill"><\/div>/);
  assert.match(index, /id="cg-loading-status"/);
});

test('the Pages build never fetches the SDK: no static tag, host-gated loader', () => {
  const index = read('index.html');
  const cg = read('js/cg.js');
  assert.doesNotMatch(index, /sdk\.crazygames\.com/);
  assert.match(cg, /const SDK_URL = 'https:\/\/sdk\.crazygames\.com\/crazygames-sdk-v3\.js';/);
  assert.match(cg, /if \(\/\(\^\|\\\.\)crazygames\\\.\[a-z\.\]\+\$\/i\.test\(host\)\) return true;/);
  assert.match(cg, /const enabled = hostWantsSdk\(\);/);
  assert.match(cg, /if \(enabled\) \{ ready\(\); \}/);
});

test('init is capped so a slow third party can never hold the game', () => {
  const cg = read('js/cg.js');
  assert.match(cg, /const INIT_CAP_MS = 3000;/);
  assert.match(cg, /Promise\.race\(\[/);
  assert.match(cg, /env === 'crazygames' \|\| env === 'local'/);
});

test('systemInfo is read from the v3 user module, with the old path kept', () => {
  const cg = read('js/cg.js');
  assert.match(cg, /\(s\.user && s\.user\.systemInfo\) \|\| s\.systemInfo/);
  assert.match(cg, /device: \{ type: null \}/);
});

test('boot waits for the SDK, then the game, then stops loading', () => {
  const sdk = read('js/cgsdk.js');
  const skills = read('js/skills.js');
  assert.match(sdk, /CgLoading\.start\('Loading the desert…'\)/);
  assert.match(sdk, /await sdk\.ready\(\)/);
  assert.match(sdk, /await boot\(\); \/\/ the game's own boot\(\), from js\/core\.js/);
  assert.match(sdk, /await sdk\.loadingStop\(\)/);
  assert.match(sdk, /CgLoading\.done\(\)/);
  assert.match(skills, /if \(window\.CgBoot\) CgBoot\.start\(\); else boot\(\);/);
});

/* ---------------- device detection ---------------- */
test('systemInfo device type decides touch, and desktop wins over sniffing', () => {
  const core = read('js/core.js');
  assert.match(core, /if \(type === 'mobile' \|\| type === 'tablet'\) return true;/);
  assert.match(core, /if \(type === 'desktop'\) return false;/);
  // the legacy heuristic is still the fallback and still the only fallback
  assert.match(core, /pointer: coarse/);
  assert.match(core, /navigator\.maxTouchPoints > 0/);
});

test('gameplay start/stop follow the play state, and not on focus loss', () => {
  const core = read('js/core.js');
  const skills = read('js/skills.js');
  const shop = read('js/shop.js');
  assert.match(core, /function showPause\(fromVisibility\)/);
  assert.match(core, /if \(!fromVisibility && window\.CgSdk\) CgSdk\.gameplayStop\(\);/);
  assert.match(skills, /showPause\(true\)/);
  assert.match(core, /if \(window\.CgSdk\) CgSdk\.gameplayStart\(\);/);
  assert.match(core, /if \(window\.CgSdk\) CgSdk\.gameplayStop\(\); \/\/ back to a menu/);
  assert.match(shop, /if \(window\.CgSdk\) CgSdk\.gameplayStop\(\); \/\/ the shop is a break in play/);
});

/* ---------------- mute ---------------- */
test('platform muteAudio never reaches the save', () => {
  const shop = read('js/shop.js');
  const sdk = read('js/cgsdk.js');
  assert.match(shop, /platformMuted: false,/);
  assert.match(shop, /window\.Howler\.volume\(\(state\.muted \|\| this\.platformMuted\) \? 0 : 1\);/);
  assert.match(sdk, /AudioSys\.platformMuted = v;/);
  assert.doesNotMatch(sdk, /state\.muted\s*=/);
});

/* ---------------- cloud save flag ---------------- */
test('cloud save exists behind one flag that is off', () => {
  const sdk = read('js/cgsdk.js');
  const save = read('js/save.js');
  assert.match(sdk, /const CgSave = \{\n  ENABLED: false,/);
  assert.match(sdk, /MARKER: 'cg\.migrated\.v1'/);
  assert.match(save, /if \(typeof CgSave !== 'undefined' && CgSave\.ENABLED\)/);
  assert.match(save, /backend: 'local',/);
});

/* ---------------- ad hooks, behaviourally ---------------- */
const AD_SRC = read('js/ads.js');

function loadAds(overrides) {
  const el = () => ({
    classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {},
    style: {}, innerHTML: ''
  });
  const sandbox = Object.assign({
    console,
    document: {
      getElementById: () => null,
      createElement: el,
      body: { appendChild() {}, classList: { add() {}, remove() {} } },
      pointerLockElement: null,
      exitPointerLock() {}
    },
    window: { dispatchEvent() {} },
    CustomEvent: function CustomEvent() {},
    AudioSys: { platformMuted: false, applyVolume() {} },
    state: { playSeconds: 1000, stagesCleared: ['yard'] },
    started: true,
    paused: true,
    playStartTs: Date.now(),
    isTouch: false,
    lockPointer() {},
    stormState: { phase: 'calm', nextAt: 1e6, playTime: 0 },
    contractsOpen: false,
    contractReady: () => false
  }, overrides || {});
  vm.createContext(sandbox);
  const CgAds = vm.runInContext(AD_SRC + '\n;CgAds;', sandbox);
  return { CgAds, sandbox };
}

test('no SDK: every ad request is refused and nothing is shown', async () => {
  const { CgAds } = loadAds();
  assert.equal(CgAds.available, false);
  assert.deepEqual(plain(await CgAds.rewarded({ key: 'stage:yard' })), { status: 'skipped', reason: 'unavailable' });
  assert.deepEqual(plain(await CgAds.midgame()), { status: 'skipped', reason: 'unavailable' });
});

test('rewarded pays only on adFinished, and mutes through platformMuted', async () => {
  const seen = [];
  const fake = {
    usable: true,
    requestRewarded(cbs) {
      seen.push('requested');
      return new Promise(resolve => setTimeout(() => {
        cbs.adStarted();
        seen.push('muted-on-start:' + this.audio.platformMuted);
        cbs.adFinished();
        resolve({ finished: true, code: null });
      }, 0));
    }
  };
  const { CgAds, sandbox } = loadAds();
  fake.audio = sandbox.AudioSys;
  sandbox.CgSdk = fake;
  const r = await CgAds.rewarded({ key: 'stage:yard' });
  assert.deepEqual(plain(r), { status: 'rewarded' });
  assert.deepEqual(seen, ['requested', 'muted-on-start:true']);
  assert.equal(sandbox.AudioSys.platformMuted, false);
  assert.equal(sandbox.paused, true); // it was paused before, it is paused after
});

test('an adError pays nothing, and adsDisabled turns ads off for the session', async () => {
  const fake = {
    usable: true,
    requestRewarded(cbs) {
      return new Promise(resolve => setTimeout(() => {
        cbs.adError({ code: 'adsDisabled', message: 'Basic Launch' });
        resolve({ finished: false, code: 'adsDisabled' });
      }, 0));
    }
  };
  const { CgAds, sandbox } = loadAds();
  sandbox.CgSdk = fake;
  assert.deepEqual(plain(await CgAds.rewarded({ key: 'stage:yard' })), { status: 'error', code: 'adsDisabled' });
  assert.equal(CgAds.available, false);
  assert.deepEqual(plain(await CgAds.rewarded({ key: 'stage:wadi' })), { status: 'skipped', reason: 'unavailable' });
});

test('gates: short session, active gameplay, per-stage cap', async () => {
  const fake = { usable: true, requestRewarded: () => Promise.resolve({ finished: true }) };
  {
    const { CgAds, sandbox } = loadAds();
    sandbox.CgSdk = fake;
    sandbox.state.playSeconds = 60; // 1 minute of play
    assert.equal(CgAds.rewardedReason('stage:yard'), 'session-too-short');
  }
  {
    const { CgAds, sandbox } = loadAds();
    sandbox.CgSdk = fake;
    sandbox.paused = false; // mid-gameplay: requirements forbid the button here
    assert.equal(CgAds.rewardedReason('stage:yard'), 'during-gameplay');
  }
  {
    const { CgAds, sandbox } = loadAds();
    sandbox.CgSdk = fake;
    assert.deepEqual(plain(await CgAds.rewarded({ key: 'stage:yard' })), { status: 'rewarded' });
    assert.equal(CgAds.rewardedReason('stage:yard'), 'too-soon');
    sandbox.CgAds = CgAds;
  }
});

test('the ad hook never touches placement: no call site in the game', () => {
  for (const f of ['js/core.js', 'js/skills.js', 'js/menu.js', 'js/settings.js', 'js/world.js', 'js/shop.js', 'js/save.js']) {
    assert.doesNotMatch(read(f), /CgAds\.(rewarded|midgame)\(/, f + ' must not place an ad yet');
  }
});
