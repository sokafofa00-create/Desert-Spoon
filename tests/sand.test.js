/* Fence-edge sand regression tests.
   The heightfield cell centres include the container-wall centre line
   (x = +/-15, z = -28 / 24). Those vertices draw the visible strip against
   the wall, so they must be diggable; the next line out is scenery and
   must never be drained through the fence. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

function loadSandField() {
  const sandbox = {
    console,
    performance,
    YARD_WALL: { x: 15, zNorth: -28, zSouth: 24 },
    THREE: { Vector3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } } }
  };
  vm.createContext(sandbox);
  vm.runInContext(
    read('js/sand.js') + '\nglobalThis.SandField = SandField;',
    sandbox, { filename: 'js/sand.js' });
  return sandbox.SandField;
}

const SandField = loadSandField();
// Same geometry as FIELD in js/core.js: 0.5 m cells from (-35, -32).
function makeField() {
  const f = new SandField(140, 128, 0.5, -35, -32, 34);
  f.base.fill(0.02);
  f.top.fill(0.02);
  return f;
}
const at = (f, x, z) => f.idx(Math.round((x - f.x0) / f.cell),
                             Math.round((z - f.z0) / f.cell));

test('wall-centre line is diggable, scenery beyond it is not', () => {
  const f = makeField();
  for (const [x, z] of [[15, -20], [-15, -20], [10, -28], [10, 24], [15, -28]]) {
    assert.equal(f.canDigAt(x, z), true, `(${x}, ${z}) should be diggable`);
  }
  for (const [x, z] of [[15.5, -20], [-15.5, -20], [10, -28.5], [10, 24.5], [15.5, -28.5]]) {
    assert.equal(f.canDigAt(x, z), false, `(${x}, ${z}) is outside scenery`);
  }
});

test('digging beside the east wall clears the strip, not outside sand', () => {
  const f = makeField();
  // A strip of sand against the wall plus scenery sand beyond it.
  for (let z = -24; z <= -16; z += 0.5) {
    for (const x of [14, 14.5, 15, 15.5, 16]) f.top[at(f, x, z)] = 1.02;
  }
  for (let n = 0; n < 80; n++) {
    for (let z = -22; z <= -18; z += 1) f.dig(14.5, z, 2.0, 1.0, true, null);
  }
  for (let z = -22; z <= -18; z += 0.5) {
    for (const x of [14, 14.5, 15]) {
      assert.ok(f.top[at(f, x, z)] - f.base[at(f, x, z)] <= 0.001,
        `sand remains at (${x}, ${z})`);
    }
    for (const x of [15.5, 16]) {
      assert.ok(Math.abs(f.top[at(f, x, z)] - 1.02) < 1e-6,
        `outside scenery was drained at (${x}, ${z})`);
    }
  }
});

test('wall colliders are tagged and exempt from dig blocking', () => {
  const world = read('js/world.js');
  const core = read('js/core.js');
  assert.match(world, /addBoxCollider\(x, z, len \/ 2, WALL_T \/ 2, false, 'wall'\)/);
  assert.match(world, /addBoxCollider\(x, z, WALL_T \/ 2, len \/ 2, false, 'wall'\)/);
  assert.match(core, /if \(b\.kind === 'wall'\) continue; \/\/ clear right up to the fence line/);
  assert.match(core, /if \(b\.kind === 'wall'\) continue;\n    if \(segmentHitsBox/);
});

test('the two bulbs over the SAND HUB sign are omitted, wires kept', () => {
  const world = read('js/world.js');
  assert.match(world, /const stringLights = \(a, b, skipFirstBulb\) => \{/);
  assert.match(world, /if \(prev\) strut\(prev, p, 0\.015, dark\);/);
  assert.match(world, /!\(skipFirstBulb && i === 1\)/);
  const skips = world.match(/, true\); +\/\/ gantry ->/g) || [];
  assert.equal(skips.length, 2);
});
