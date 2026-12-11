# Desert Spoon — Phase 1 (playable vertical slice)

First-person 3D desert digging incremental for CrazyGames.
HTML5 + Three.js (WebGL). No build step, no runtime network calls.

## Play it

```sh
cd ~/workspace/desert-spoon
python3 -m http.server 8765
# open http://127.0.0.1:8765/
```

(Opening `index.html` directly from disk also works in most browsers, but
serving over HTTP is the reliable path — same as GitHub Pages will do.)

## What works (verified headless, 2026-12-11)

- Start screen (title, Play / Continue from save), pause on Esc / tab-hide
- First-person controls: WASD + mouse look (pointer lock), Shift sprint;
  touch fallback: left joystick to move, drag right side to look, hold DIG
- Desert lot: parking lot, 11 diggable sand piles (2 right at the lot edge),
  yellow hopper, blue shop terminal, palms, dunes, clouds
- Digging: hold mouse / E / DIG button; piles visibly shrink; particles +
  procedural WebAudio sounds; spoon 0.5 kg/s
- Bag: starts as Spoonful 0.5 kg; HUD shows kg + cash value
- Selling at the hopper (E): $1/kg + XP; level-ups with cash bonus
- Shop (E at terminal): Small Bag $8 (5 kg), Garden Trowel $15 (1.0 kg/s),
  Dune Shovel $150 (2.0 kg/s), Medium Bag $40 (15 kg); buy/equip states
- HUD like the reference: money + level/XP top-left, area % + sand removed
  top-right, bag bar bottom-center
- Save to localStorage, autosave every 5s + on sell/buy; Continue button
  restores money, level, tools, bags and pile states
- Size: 644 KB total (Three.js r149 vendored in `vendor/`)

## Save layer

`SaveStore` in `js/game.js` is a small async key/value adapter backed by
localStorage in Phase 1. A later phase swaps the backend to the CrazyGames
SDK Data module — game code never touches localStorage directly.

## Debug hooks (for testing only)

`window.__DS`: `state`, `playerPos`, `digHeld`, `aim()`, `start()`,
`teleport(x,z)`, `lookAt(x,z)`, `setDig(bool)`, `digFor(seconds)`,
`grant(n)`, `sell()`, `buy(id)`, `save()`, `load()`.

## Not yet built (later phases)

Skills tree, more areas/biomes, buried finds/treasures, helpers/automation,
daily rewards, leaderboard, CrazyGames SDK integration (Data module saves,
ads, user module), thumbnail/cover art, audio beyond procedural blips,
mobile performance tuning on real devices.
