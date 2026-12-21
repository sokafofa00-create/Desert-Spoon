const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const core = fs.readFileSync('js/core.js', 'utf8');
const skills = fs.readFileSync('js/skills.js', 'utf8');
const world = fs.readFileSync('js/world.js', 'utf8');
test('one mode everywhere: PLAY starts at once, intro on WATCH INTRO', () => {
  assert.ok(!core.includes('PORTAL_BUILD'));
  assert.ok(!skills.includes('playIntro(startGame'));
  assert.match(skills, /PLAY starts the game at once everywhere/);
});
test('every stage has a signature treasure and goal', () => {
  for (const label of ["Grandfather's Golden Spoon", "King's Seal", 'Giant Salt Pearl', 'Heart of Glass']) {
    assert.ok(core.includes(label) || world.includes(label), label);
  }
  assert.strictEqual((core.match(/signature: \{ id:/g) || []).length, 4);
  assert.match(core, /Stage goal:/);
});
