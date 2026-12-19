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

test('first five minutes start with a real sack and cheap upgrades', () => {
  assert.ok(BAGS.spoonful.capacity >= 5 && BAGS.spoonful.capacity <= 10);
  assert.ok(BAGS.smallBag.capacity > BAGS.spoonful.capacity);
  assert.ok(BAGS.smallBag.price + TOOLS.trowel.price <= 8,
    'first two upgrades must be reachable from the first sales');
  assert.ok(TOOLS.shovel.price < 45 && BAGS.medBag.price < 20);
  const ui = read('js/ui.js');
  assert.match(ui, /Goal: dig sand and fill your/);
  assert.match(ui, /Goal: sell your full sack/);
  assert.match(ui, /Goal: buy the Small Bag/);
});

test('stages are sane and unlock in order', () => {
  assert.ok(STAGES.length >= 1);
  const ids = STAGES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'stage ids must be unique');
  assert.equal(STAGES[0].unlock, null, 'first stage must always be available');
  for (let k = 0; k < STAGES.length; k++) {
    const s = STAGES[k];
    assert.ok(s.sellPrice > 0, s.id + ' sellPrice must be positive');
    assert.ok(s.totalSandKg > 0, s.id + ' totalSandKg must be positive');
    assert.equal(s.completion.pct, 85, s.id + ' cleanup target must be 85%');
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

test('the 48-skill radial tree is complete and connected', () => {
  const branchIds = new Set(BRANCHES.map(b => b.id));
  const entries = Object.entries(SKILLS);
  assert.equal(entries.length, 48);
  assert.deepEqual(
    Object.fromEntries(BRANCHES.map(b => [b.id,
      entries.filter(([, s]) => s.branch === b.id).length])),
    { vacuum: 10, logistics: 12, economy: 11, endurance: 8, exploration: 7 });

  let totalCost = 0;
  const positions = new Set();
  for (const [id, s] of entries) {
    assert.ok(branchIds.has(s.branch), id + ' has unknown branch ' + s.branch);
    assert.ok([0, 1, 3].includes(s.cost), id + ' cost must be 0, 1 or 3');
    assert.ok(s.name && s.desc && s.stat && s.icon, id + ' needs display data');
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y), id + ' needs a position');
    const pos = s.x + ':' + s.y;
    assert.ok(!positions.has(pos), id + ' overlaps another skill at ' + pos);
    positions.add(pos);
    totalCost += s.cost;
    for (const req of s.requiresAny || []) {
      assert.ok(SKILLS[req], id + ' requires unknown skill ' + req);
      assert.notEqual(req, id, id + ' cannot require itself');
    }
  }
  assert.equal(totalCost, 57, 'complete tree must cost 57 SP after the free skill');
  assert.equal(SKILLS['treasure-sense'].cost, 0);
  assert.equal(SKILLS['treasure-sense'].type, 'free');
  assert.deepEqual(
    entries.filter(([, s]) => s.type === 'keystone').map(([id]) => id).sort(),
    ['auto-compression', 'master-explorer', 'sand-baron', 'sandstorm', 'tireless']);
  for (const [id, s] of entries) {
    if (s.type === 'keystone') assert.equal(s.cost, 3, id + ' keystone must cost 3 SP');
  }

  const reached = new Set(['treasure-sense']);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, s] of entries) {
      if (reached.has(id)) continue;
      if ((s.requiresAny || []).length === 0 ||
          s.requiresAny.some(req => reached.has(req))) {
        reached.add(id);
        changed = true;
      }
    }
  }
  assert.equal(reached.size, 48, 'every skill must be reachable from the hub/free skill');
});


test('85% cleanup stays economically reachable', () => {
  assert.equal(STAGES.map(s => s.entryFee || 0).join(','), '0,0,3000,5000');
  const catalog = [...Object.values(TOOLS), ...Object.values(BAGS)]
    .reduce((sum, item) => sum + item.price, 0);
  assert.ok(catalog < 155867, 'early upgrade discounts reduce catalog total');
});
