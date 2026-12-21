const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const core = fs.readFileSync('js/core.js', 'utf8');
const skills = fs.readFileSync('js/skills.js', 'utf8');
test('experiments branch unlocks everything', () => {
  assert.match(core, /stageUnlocked\(stage\) \{ return true; \}/);
  assert.match(core, /stageEntryFee\(stage\) \{ return 0; \}/);
  assert.match(core, /state\.ownedTools = Object\.keys\(TOOLS\)/);
  assert.match(skills, /learnedSkills = new Set\(Object\.keys\(SKILLS\)\)/);
});
