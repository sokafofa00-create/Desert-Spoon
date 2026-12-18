/* Behind-the-wall environment: gradient sky, layered dune ridges,
   dust mass, sparse props. Source-level checks (the geometry itself is
   verified visually); heights are pure functions of distance outside
   the yard rectangle, so ridges can never rise inside the play area. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('gradient sky dome replaces flat sky and clouds', () => {
  const world = read('js/world.js');
  assert.match(world, /function makeSkyDome\(\)/);
  assert.match(world, /uTop: \{ value: new THREE\.Color\('#1f5fc4'\) \}/);
  assert.match(world, /uHorizon: \{ value: new THREE\.Color\('#bfe3f5'\) \}/);
  assert.match(world, /makeDunes\(\); makeStormWall\(\);/);
  assert.doesNotMatch(world, /makeClouds/);
});

test('three sinuous dune ridges wrap the yard by outside distance', () => {
  const world = read('js/world.js');
  assert.match(world, /function backdropDist\(x, z\)/);
  assert.match(world, /if \(d <= 0\) return -0\.3;/);
  assert.match(world, /band\(11, 7, 5\.6\)/);
  assert.match(world, /band\(29, 13, 10\)/);
  assert.match(world, /band\(58, 24, 17\)/);
  assert.match(world, /vertexColors: true/);
  assert.match(world, /ripple/);
  assert.match(world, /speckle/);
});

test('dust mass and sparse backdrop props exist', () => {
  const world = read('js/world.js');
  assert.match(world, /function makeBackdropDust\(\)/);
  assert.match(world, /function makeBackdropProps\(\)/);
  assert.match(world, /makePalm\(21\.5, -20, 2\.1\); makePalm\(24\.5, -16, 1\.7\);/);
  assert.match(world, /hoardingTexture\(\)/);
  assert.match(world, /stripeTexture\('#f3f4f6', '#dc2626'\)/);
});

test('every stage palette carries sky gradient colours', () => {
  const core = read('js/core.js');
  const tops = core.match(/skyTop: '#[0-9a-f]{6}'/g) || [];
  const horizons = core.match(/skyHorizon: '#[0-9a-f]{6}'/g) || [];
  assert.equal(tops.length, 4);
  assert.equal(horizons.length, 4);
  assert.match(core, /applyBackdropPalette\(stage\)/);
});
