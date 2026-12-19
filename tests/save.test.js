/* Save validation, exercised for real: js/save.js is loaded in a sandbox
   with the globals it expects from the other game files, and
   validateSave() is fed corrupt, outdated and tampered saves.
   The promise under test (PLAN.md): a corrupt save never black-screens,
   and repaired fields fall back to safe starter values.
   Run: node --test tests/*.test.js   (no dependencies, Node 20+) */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadSave() {
  const store = new Map();
  const sandbox = {
    console,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    TOOLS: { spoon: { id: 'spoon' }, trowel: { id: 'trowel' } },
    BAGS: { spoonful: { id: 'spoonful', capacity: 0.5 },
            smallBag: { id: 'smallBag', capacity: 5 } },
    DEFAULT_STATE: {
      money: 0, level: 1, xp: 0, tool: 'spoon', bag: 'spoonful',
      ownedTools: ['spoon'], ownedBags: ['spoonful'], loadKg: 0,
      totalRemoved: 0, muted: false, stagesCleared: [], stage: 'yard'
    },
    xpForLevel: () => 100,
    STAGES: [{ id: 'yard' }, { id: 'wadi' }]
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/save.js'), 'utf8'), sandbox,
    { filename: 'js/save.js' });
  return sandbox;
}

const { validateSave, SAVE_VERSION } = loadSave();

test('corrupt saves are rejected, not crashed on', () => {
  for (const bad of [null, undefined, 42, 'save', [], true]) {
    assert.equal(validateSave(bad), null, 'input: ' + String(bad));
  }
});

test('a save from another schema version is flagged', () => {
  const r = validateSave({ v: SAVE_VERSION + 99 });
  assert.equal(r.versionMismatch, true);
});

test('an empty object repairs to a fresh starter state', () => {
  const r = validateSave({});
  assert.ok(r && r.state, 'expected a repaired state');
  assert.equal(r.state.money, 0);
  assert.equal(r.state.tool, 'spoon');
  assert.equal(r.state.bag, 'smallBag'); // starter bag is the 5 kg Small Bag
});

test('invalid gear ids fall back to the starter items', () => {
  const r = validateSave({
    tool: 'laser', bag: 'backpack-of-holding',
    ownedTools: ['laser'], ownedBags: [42, null]
  });
  assert.equal(r.state.tool, 'spoon');
  assert.equal(r.state.bag, 'smallBag');
  assert.ok(r.state.ownedTools.includes('spoon'));
  assert.ok(r.state.ownedBags.includes('spoonful'));
  assert.ok(r.state.ownedBags.includes('smallBag'));
});

test('numbers are clamped to safe ranges', () => {
  const r = validateSave({ money: -50, level: 0, loadKg: 9999, bag: 'smallBag' });
  assert.equal(r.state.money, 0);
  assert.ok(r.state.level >= 1);
  assert.ok(r.state.loadKg <= 5, 'load cannot exceed the equipped bag');
});

test('a valid save round-trips its progress', () => {
  const r = validateSave({
    v: SAVE_VERSION, money: 123.5, level: 4, xp: 10,
    tool: 'trowel', bag: 'smallBag',
    ownedTools: ['spoon', 'trowel'], ownedBags: ['spoonful', 'smallBag'],
    loadKg: 3.25, totalRemoved: 500
  });
  assert.equal(r.state.money, 123.5);
  assert.equal(r.state.level, 4);
  assert.equal(r.state.tool, 'trowel');
  assert.equal(r.state.bag, 'smallBag');
  assert.equal(r.state.loadKg, 3.25);
});

test('a save still holding the old 0.5 kg spoonful wakes up with the Small Bag', () => {
  const r = validateSave({ bag: 'spoonful', ownedBags: ['spoonful'], loadKg: 0.4 });
  assert.equal(r.state.bag, 'smallBag');
  assert.ok(r.state.ownedBags.includes('smallBag'));
  assert.equal(r.state.loadKg, 0.4); // carried sand survives the swap
});
