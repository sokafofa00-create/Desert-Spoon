/* Smoke test: the boot contract, without a browser.
   Catches the failures that black-screen the game before it starts:
   a script that no longer parses, a missing/reordered script tag, or an
   asset index.html / the game references that is not in the repo.
   Run: node --test tests/*.test.js   (no dependencies, Node 20+) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = p => fs.existsSync(path.join(ROOT, p));

const GAME_SCRIPTS = [
  'js/cg.js', 'js/cgsdk.js', 'js/ads.js', 'js/core.js', 'js/sand.js',
  'js/world.js', 'js/shop.js', 'js/ui.js', 'js/save.js', 'js/skills.js',
  'js/settings.js', 'js/menu.js'
];

test('every game script parses', () => {
  for (const f of GAME_SCRIPTS) {
    assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
  }
});

test('index.html loads vendor then game scripts, in boot order', () => {
  const srcs = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(m => m[1]);
  assert.deepEqual(srcs, ['vendor/three.min.js', 'vendor/howler.min.js', ...GAME_SCRIPTS]);
});

test('every asset index.html references exists', () => {
  const refs = [...read('index.html').matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(m => m[1])
    .filter(p => !/^(data:|https?:|#)/.test(p));
  assert.ok(refs.length > 0, 'index.html references no assets at all');
  for (const p of refs) assert.ok(exists(p), 'missing asset referenced by index.html: ' + p);
});

test('every audio file the game references exists', () => {
  const refs = new Set();
  for (const f of GAME_SCRIPTS) {
    for (const m of read(f).matchAll(/audio\/[A-Za-z0-9._-]+/g)) refs.add(m[0]);
  }
  assert.ok(refs.size > 0, 'game references no audio files');
  for (const a of refs) assert.ok(exists(a), 'missing audio asset: ' + a);
});

test('index.html has the screens and HUD the scripts boot into', () => {
  const html = read('index.html');
  for (const id of ['game-canvas', 'hud', 'start-screen', 'play-btn',
                    'continue-btn', 'pause-screen', 'bag-bar', 'toasts']) {
    assert.ok(html.includes('id="' + id + '"'), 'index.html is missing #' + id);
  }
});

test('debug hooks stay behind ?debug=1', () => {
  const core = read('js/core.js');
  const gate = core.indexOf("get('debug') === '1'");
  const hooks = core.indexOf('window.__DS = {');
  assert.ok(gate !== -1 && hooks !== -1 && gate < hooks,
    'window.__DS must only be installed when ?debug=1 is present');
});


test('final stage ending does not point to a nonexistent gate', () => {
  const core = read('js/core.js');
  assert.match(core, /DESERT<br><span>CLEARED!<\/span>/);
  assert.match(core, /That was the final stage/);
  assert.doesNotMatch(core, /gate to the north is open — follow the <b>golden arrow/);
  assert.match(core, /gateArrow\.visible = !!state\.stageComplete &&[\s\S]*nextStageOf\(currentStage\)/);
});


test('contracts renew and announce ready rewards', () => {
  const world = read('js/world.js');
  assert.match(world, /function contractListForKey/);
  assert.match(world, /advanceContractCycle/);
  assert.match(world, /Contract group complete — new contracts are posted/);
  assert.match(world, /Contract ready to claim:/);
  assert.match(world, /renewFinishedContractGroups/);
  assert.equal((world.match(/alertMarkers\.push\(makeFloatingAlertMarker/g) || []).length, 2,
    'only the shop and contracts markers may be created');
});


test('sandstorm buff cannot stick after expiry', () => {
  const skills = read('js/skills.js');
  assert.match(skills, /appliedSandstormState = fx\.sandstormActive/);
  assert.match(skills, /if \(appliedSandstormState !== isStorm\) applySkillEffects\(\)/);
  assert.doesNotMatch(skills, /sandstormActive\(Date\.now\(\) - Math\.max\(1, dt/);
});


test('dig ring and cannot-dig prompt tell the truth', () => {
  const core = read('js/core.js');
  assert.match(core, /if \(hit && !full\) \{[\s\S]*setRing\(hit\.x/);
  assert.match(core, /sandView\.setRing\(0, 0, 0, 0, 0, 'ground'\)/);
  assert.ok(core.indexOf('else if (cannotDigPrompt)') <
    core.indexOf("else if (hubT === 'hopper')"),
    'cannot-dig prompt must outrank the sell prompt');
});


test('small UI bugs stay fixed', () => {
  const html = read('index.html'), core = read('js/core.js');
  const ui = read('js/ui.js'), settings = read('js/settings.js');
  const skills = read('js/skills.js'), world = read('js/world.js');
  assert.doesNotMatch(html + core, /v0\.6 — Phase 2|v0\.6 &mdash; Phase 2/);
  assert.match(html, /#confirm-screen \{ z-index:90;/);
  assert.match(ui, /toLocaleString\('en-US'/);
  assert.match(settings, /musicEnabled\.checked = audible/);
  assert.match(settings, /MUSIC \(MUTED\)/);
  assert.match(skills, /Math\.min\(skillPointsEarned\(\) - spent, totalCost - spent\)/);
  assert.match(world, /backdropHeightAt\(x - 0\.45 \* s, z\)/);
});
