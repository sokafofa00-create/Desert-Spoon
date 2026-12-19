const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = fs.readFileSync('js/world.js', 'utf8');

test('contracts are varied, not just remove-kg', () => {
  for (const type of ['remove', 'finds', 'wealth', 'clear', 'level']) {
    assert.match(world, new RegExp("type: '" + type + "'"), type);
  }
  assert.match(world, /Something Shiny/);
  assert.match(world, /Treasure Hunter/);
  assert.match(world, /contractProgressText/);
  assert.match(world, /ds-contract-tracker/);
});
