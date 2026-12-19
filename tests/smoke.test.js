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
  'js/cg.js', 'js/core.js', 'js/sand.js', 'js/world.js', 'js/shop.js',
  'js/ui.js', 'js/save.js', 'js/skills.js', 'js/settings.js'
];

test('every game script parses', () => {
  for (const f of GAME_SCRIPTS) {
    assert.doesNotThrow(() => new vm.Script(read(f), { filename: f }), f);
  }
});

test('index.html loads vendor then game scripts, in boot order', () => {
  const srcs = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)]
    .map(m => m[1]);
  // review.js is the review-build overlay: inert unless the URL carries
  // ?review=1, so it is loaded last and is not part of the normal boot set.
  assert.deepEqual(srcs, ['vendor/three.min.js', 'vendor/howler.min.js', ...GAME_SCRIPTS.slice(0, 7), 'js/review.js', ...GAME_SCRIPTS.slice(7)]);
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
