const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = fs.readFileSync('js/world.js', 'utf8');

test('palms are realistic date palms, not coconut balls', () => {
  assert.match(world, /for \(let i = 0; i < 64; i\+\+\)/); // frond leaflets
  assert.match(world, /for \(let i = 0; i < 16; i\+\+\)/); // crown fronds
  assert.match(world, /palmGeos\.dry/); // dry skirt fronds
  assert.match(world, /Two hanging date clusters/);
  assert.match(world, /new THREE\.Vector3\(0\.034, 0\.056, 0\.034\)/); // small dates
  assert.doesNotMatch(world, /Coconuts under the crown/);
  assert.doesNotMatch(world, /Vector3\(0\.16, 0\.18, 0\.16\)/); // old big balls
  assert.match(world, /crownBase: new THREE\.CylinderGeometry/); // tapered crown, no ball
  assert.doesNotMatch(world, /Vector3\(0\.30, 0\.34, 0\.30\)/); // old crown ball
});
