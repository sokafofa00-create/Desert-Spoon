# Desert Spoon

First-person 3D desert sand-digging incremental game, built for CrazyGames.
HTML5 + Three.js (WebGL) + Howler.js, all vendored in `vendor/`. No build
step, no package manager, no runtime network calls: `index.html` plus the
plain script files in `js/` are the whole game.

You start with a soup spoon and a 5 kg starter sack. Dig sand, sell it by the kilo
at the hopper, buy better tools and bigger bags, level up, spend skill
points, clear 85% of a stage to open its gate, and move on to the next one.

## Play it locally

```sh
python3 -m http.server 8765
# open http://127.0.0.1:8765/
```

Serving over HTTP is the reliable path (same as GitHub Pages). Opening
`index.html` directly from disk works in most browsers but is not the
supported route.

## Controls

- **WASD / arrow keys** move, **Shift** sprints, mouse look via pointer
  lock (click to capture) or click-and-drag look.
- **Hold mouse** (or the DIG button on touch) aimed at sand to dig.
- **E** at the yellow hopper sells your load; **E** at the blue supply
  terminal opens the shop; **E** at the contracts board opens contracts.
- **K** (or the SKILLS button) opens the skill tree. **Shift** sprints
  while stamina lasts; after learning Sandstorm, **Q** activates it.
- **Esc** / tab-hide pauses. Sound can be muted and its volume adjusted
  in-game.
- Touch fallback: left joystick to move, drag to look, on-screen
  DIG / SELL / SHOP buttons.

## What is actually in the current build

Verified against the code on `main`, not the plan:

- **Two stages**, defined as data in `js/core.js` (`STAGES`): SAND YARD
  ($1.00/kg) and DARK WADI ($1.50/kg, unlocked by completing the yard).
  Each has a finite sand field, a fence with collision, a gate that opens
  at 85% cleared, and a completion bonus.
- **Sand zones and types** (`js/world.js`): each stage is split into named
  zones with different sand types (golden, quartz, rose, copper, wadi,
  magnetite) that differ in price multiplier and digging hardness.
- **Buried treasures** in each stage, revealed by digging down to them,
  worth cash and XP.
- **Shop** (`js/shop.js`): 8 tools (Soup Spoon 0.5 kg/s up to Mini
  Excavator 11 kg/s) and 7 bags (5 kg up to 220 kg), bought in tier
  order. First paid upgrade is the Small Bag at $2.
- **Sell hub with animation**: sand visibly moves into the hopper while
  the money counter climbs gradually.
- **Skill tree** (`js/skills.js`): 48 one-rank skills in 5 radial branches
  (Vacuum, Logistics, Economy, Endurance, Exploration), including five
  3-point Keystones and free Treasure Sense. Skills cost 1 point per
  level (57 points to complete), reveal connected neighbours when
  learned, and can be reset for a full refund.
- **Contracts board**: 3 sequential clear-X-kg contracts with cash rewards.
- **Sandstorms** (`js/core.js`): a timed storm clock that changes fog,
  light and wind audio; `?storm=off` disables it.
- **Recorded audio** via vendored Howler.js (dig/sell/UI variants, wind
  loop); sources and licences in `audio/CREDITS.md`.
- **Saving**: automatic, through the `SaveStore` adapter in `js/save.js`,
  currently backed by **localStorage** with field-by-field validation and
  a backup copy, so a corrupt save does not black-screen the game. Play
  starts fresh; Continue restores money, level, gear, skills, contracts
  and the dug field.
- **Settings and accessibility** (`js/settings.js`): look sensitivity,
  sound volume/mute, and graphics quality (low / medium / high), applied
  immediately and persisted across reloads.

## What is NOT in yet

Honest list, so nobody demos a feature that does not exist:

- No stages 3 and 4 in the build yet — their design spec is written
  (`docs/STAGES-3-4.md`), but no code for them exists yet.
- No catalog expansion or collectibles beyond the 8 tools / 7 bags and
  the buried treasures above.
- No CrazyGames SDK integration: saves are localStorage only, there are
  no ads, and no SDK user/data module. `SaveStore` is the seam where the
  SDK backend will plug in.
- No helpers/automation, no thumbnail/cover art.
- Mobile is playable via the touch fallback but has not been verified on
  a real mid-range phone with measured FPS yet.

`PLAN.md` tracks phases and acceptance criteria; where this README and
the plan disagree about what exists, this README describes the code.

## Project layout

- `index.html` — page, HUD, screens, and the script load order.
- `js/core.js` — game state, stages data, player controller, storm clock,
  boot, debug hooks.
- `js/sand.js` — sand field simulation and rendering.
- `js/world.js` — stage building, zones/sand types, treasures, contracts,
  hub props, collision.
- `js/shop.js` — tool/bag catalog, shop UI, audio system.
- `js/ui.js` — HUD and prompts.
- `js/save.js` — `SaveStore` adapter, save validation and persistence.
- `js/skills.js` — skill tree; invokes `boot()`.
- `js/settings.js` — settings and accessibility panel; loaded last,
  after `js/skills.js`.
- `vendor/` — Three.js and Howler.js, vendored on purpose (no CDN).
- `audio/` — recorded sounds; see `audio/CREDITS.md`.
- `docs/` — art direction, storm design, and stages 3-4 spec documents.
- `tests/` — automated tests, see below.

Script order in `index.html` matters: the files share globals,
`js/skills.js` invokes `boot()`, and `js/settings.js` loads after it.

## Tests

No dependencies; uses the Node.js built-in test runner (Node 20+):

```sh
node --test tests/*.test.js
```

- `tests/smoke.test.js` — boot contract: every game script parses, the
  script tags in `index.html` exist in the expected order, every asset
  `index.html` references exists, and every `audio/...` file the game
  references is in the repo.
- `tests/data.test.js` — catalog/stage/skill invariants read from the
  source: unique ids, strictly rising tool rates, bag capacities and
  prices, positive stage sell prices and sand totals, the complete 48-skill tree, branch counts,
  costs, positions, prerequisites and reachability.
- `tests/save.test.js` — loads `js/save.js` in a sandbox and checks save
  validation: corrupt saves are rejected, wrong-version saves are
  flagged, invalid gear ids are repaired to the starter items, and an
  over-capacity load is clamped to the bag.

These tests do not run in CI yet: the workflow in `.github/workflows/`
currently checks JS parsing and asset existence only. Wiring
`node --test tests/*.test.js` into CI is a `.github/` change for the repo owner
to approve.

## Debug hooks

Append `?debug=1` to the URL to expose `window.__DS` (state, teleport,
dig/sell/buy helpers, storm controls, save/load) for scripted checks.
Without `?debug=1` the hooks are not installed.

## Working on this repo

See `AGENT_WORKFLOW.md` for the branch/PR rules and `PLAN.md` for the
phase plan. In short: one named branch per task, pull request to `main`,
never push to `main` directly, never modify `.github/` without the
owner's approval, and no merge while CI is red.
