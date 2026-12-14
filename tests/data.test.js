/* Data invariants, read from the game source.
   The catalog, stages and skills are plain data literals inside browser
   scripts that share globals, so these tests extract the literals and
   check the rules the game logic relies on: unique ids, rising ladders,
   sane stage numbers, prerequisites that point at real skills.
   Run: node --test tests/*.test.js   (no dependencies, Node 20+) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* Evaluate one top-level `const NAME = <literal>;` from a game file.
   Only used on pure data literals (catalog, stages, skills). STAGES
   references the shared FIELD bounds object, stubbed here: these tests
   check stage data, not field geometry. */
function extract(file, name) {
  const src = read(file);
  const start = src.indexOf('const ' + name + ' = ');
  assert.notEqual(start, -1, name + ' not found in ' + file);
  let i = src.indexOf('=', start) + 1;
  while (/\s/.test(src[i])) i++;
  const open = src[i];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (inStr) {
      if (c === '\\') j++;
      else if (c === inStr) inStr = null;
    } else if (c === "'" || c === '"' || c === '`') inStr = c;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) {
      return vm.runInNewContext('(' + src.slice(i, j + 1) + ')', { FIELD: {} });
    }
  }
  throw new Error('unterminated literal for ' + name + ' in ' + file);
}

const TOOLS = extract('js/shop.js', 'TOOLS');
const BAGS = extract('js/shop.js', 'BAGS');
const STAGES = extract('js/core.js', 'STAGES');
const SKILLS = extract('js/skills.js', 'SKILLS');
const BRANCHES = extract('js/skills.js', 'SKILL_BRANCHES');

function assertLadder(catalog, stat, label) {
  const items = Object.values(catalog);
  assert.ok(items.length >= 2, label + ' catalog is nearly empty');
  const ids = items.map(i => i.id);
  assert.equal(new Set(ids).size, ids.length, label + ' ids must be unique');
  assert.equal(items[0].price, 0, label + ' starter tier must be free');
  for (let k = 1; k < items.length; k++) {
    assert.ok(items[k][stat] > items[k - 1][stat],
      label + ' ' + stat + ' must rise per tier (' + items[k].id + ')');
    assert.ok(items[k].price > items[k - 1].price,
      label + ' price must rise per tier (' + items[k].id + ')');
  }
  for (const i of items) {
    assert.ok(i.name && i.desc, label + ' ' + i.id + ' needs a name and description');
  }
}

test('tool catalog is a rising ladder', () => assertLadder(TOOLS, 'rate', 'tool'));
test('bag catalog is a rising ladder', () => assertLadder(BAGS, 'capacity', 'bag'));

test('stages are sane and unlock in order', () => {
  assert.ok(STAGES.length >= 1);
  const ids = STAGES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'stage ids must be unique');
  assert.equal(STAGES[0].unlock, null, 'first stage must always be available');
  for (let k = 0; k < STAGES.length; k++) {
    const s = STAGES[k];
    assert.ok(s.sellPrice > 0, s.id + ' sellPrice must be positive');
    assert.ok(s.totalSandKg > 0, s.id + ' totalSandKg must be positive');
    assert.ok(s.completion.pct > 0 && s.completion.pct <= 100,
      s.id + ' completion pct out of range');
    assert.ok(Array.isArray(s.layout.mounds) && s.layout.mounds.length > 0,
      s.id + ' needs sand mounds');
    const treasureIds = (s.treasures || []).map(t => t.id);
    assert.equal(new Set(treasureIds).size, treasureIds.length,
      s.id + ' treasure ids must be unique');
    if (k > 0) {
      assert.equal(s.unlock && s.unlock.requiresStage, STAGES[k - 1].id,
        s.id + ' must unlock from the previous stage');
    }
  }
});

test('skills belong to real branches with real prerequisites', () => {
  const branchIds = new Set(BRANCHES.map(b => b.id));
  assert.ok(branchIds.size >= 1);
  for (const [id, s] of Object.entries(SKILLS)) {
    assert.ok(branchIds.has(s.branch), id + ' has unknown branch ' + s.branch);
    assert.ok(s.max >= 1 && s.cost >= 1, id + ' max/cost must be positive');
    assert.ok(s.name && s.desc, id + ' needs a name and description');
    for (const req of Object.keys(s.requires || {})) {
      assert.ok(SKILLS[req], id + ' requires unknown skill ' + req);
      assert.notEqual(req, id, id + ' cannot require itself');
    }
  }
  for (const b of BRANCHES) {
    assert.ok(Object.values(SKILLS).some(s => s.branch === b.id),
      'branch ' + b.id + ' has no skills');
  }
});
