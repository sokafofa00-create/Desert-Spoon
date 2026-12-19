const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const index = fs.readFileSync('index.html', 'utf8');
const menu = fs.readFileSync('js/menu.js', 'utf8');
const settings = fs.readFileSync('js/settings.js', 'utf8');

test('living menu: logo, tagline, buttons, no demo badge', () => {
  assert.match(index, /menu-logo/);
  assert.match(index, /Every dune hides a fortune\. Start with a spoon\./);
  assert.match(index, /id="watch-intro-btn"/);
  assert.match(index, /id="music-btn"/);
  assert.doesNotMatch(index, /DEMO/);
  assert.doesNotMatch(index, /Clear the desert\. One spoonful/);
});

test('menu camera orbits the real yard and intro is skippable', () => {
  assert.match(menu, /updateMenuCamera/);
  assert.match(menu, /intro-skip/);
  assert.match(menu, /maybeFirstIntro/);
  assert.match(menu, /intro\.v1/);
});

test('settings has distinctive tabbed panes', () => {
  assert.match(settings, /ds-settings-tab/);
  assert.match(settings, /data-pane="controls"/);
  assert.match(index, /ds-settings-card/);
});
