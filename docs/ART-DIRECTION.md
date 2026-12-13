# Desert Spoon - Art direction (v1)

Target look for Desert Spoon, taken from a reference sand-mining game the user pointed at
(Every Last Grain, itch.io). This is a **style reference only**. Nothing from that game's
files, artwork, wordmark, fonts, item names or UI copy may be copied. What we take is the
feel: warm cartoon realism, chunky readable shapes, saturated flat colour under a warm
grade, a cosy job-site mood, and a HUD that reads in one glance.

Audience: Hero (world, sand, VFX), Kreet (shop panel), Dave (HUD, sell stream, storm hooks),
Brain (skill panel). Read your section, build it, then run the acceptance checks at the end.

Status: specification, not code. Nothing here changes the repository until it ships as a PR.

---

## 0. Sources, and what is verified

- Twelve reference screenshots supplied by the user: the parking lot from three angles, the
  lot edge with the fence and dunes, the supply terminal kiosk, the sand deposit hopper from
  two angles, the pour with money popups, and the terminal panel on its Tools, Upgrades and
  Gear tabs.
- The reference game's own page and its developer posts, which state the demo is one fenced
  parking lot, about half an hour of digging, fourteen buried finds, and that sound and music
  are CC0 recordings.
- A fan-written guide page for the same game (controls, price ladder, skill points, the
  sandstorm as a replay mechanic).

Not verified by me: **I could not play the reference game.** Its WebGL build locked the tab
in the cloud browser on every attempt (three tries, two of them after a clean reload), and a
cloud browser session has no audio capture in any case. So every claim below about how it
*looks* is read from the twelve screenshots, and every claim about *sound* is from its own
page and the player comments, not from hearing it. Do not quote a sound detail from this
document as if it were a recording of the reference.

Provenance for the colour table: pixel sampling of the supplied JPEGs (dominant-cluster and
brightest-pixel reads per region). JPEG compression, bloom and the reference's warm grade
shift these values by roughly ten percent. Treat them as targets, not exact measurements.

---

## 1. The look in one paragraph

A small, sunlit, slightly absurd workplace in the middle of a desert. Everything sits on one
flat grey-brown car park that has been eaten by sand on three sides. Around it, a fence of
saturated corrugated panels in rust, teal, silver and mustard, the way a cheap hoarding looks
after years of patch repairs. Beyond the fence, soft orange dunes roll up into a blue sky,
and a tan wall of dust sits on the horizon. Buildings are simple boxes with one strong colour
each: blue for the shop kiosk, yellow for the machine that buys sand. Nothing is detailed;
everything is legible from twenty metres. The palette is warm and high-chroma, the light is a
single hard sun with soft shadows, and yellows bloom slightly. The player's own hand is never
drawn, only a large white tool at the bottom right of the screen, with sand heaped in it.

The feel to protect in every decision: **a calm, tactile job you can see the result of.**

---

## 2. Hard rules

1. **Procedural only.** No model files, no image files, no font files. Geometry from three.js
   primitives, textures drawn into a 2D canvas at boot, effects from shaders and point
   sprites. The build stays under the existing 20 MB budget and boots in seconds.
2. **three.js r149, no addons.** The repo uses the global THREE build. Do not add loaders,
   controls, or post-processing libraries.
3. **One colour pipeline.** `THREE.ColorManagement.legacyMode = false`,
   `physicallyCorrectLights = true`, `toneMapping = NoToneMapping`, `outputEncoding =
   LinearEncoding`, and ACES plus sRGB encode inside the existing composite shader in
   `js/world.js` (PostFX). Never add a second tone map or a second sRGB encode.
4. **No emoji anywhere in the UI** (repo rule). Icons are the inline SVG set in `js/shop.js`.
5. **Our own words.** Item names, descriptions, sign text and HUD labels stay ours. Do not
   port the reference's phrasing, its tier letters, its tab names or its tagline.
6. **No borrowed silhouettes.** The reference's mascot props (inflatable bird, the specific
   car wrecks) are its identity. We get our own dressing from the existing prop set in
   `makeLotProps()`.
7. **Ownership.** `js/world.js` Hero, `js/sand.js` Hero (textures and particles; if Dave needs
   a change there for the sell stream, agree it in the PR), `js/shop.js` Kreet,
   `js/skills.js` Brain, `js/core.js` Dave, and `index.html` + `js/ui.js` Dave for HUD work.
   The last one is outside the Phase 3 wave map and needs agreeing in the PR description, as
   the repo work rules require.

---

## 3. Palette

Sampled from the screenshots. Use these as the base values; keep saturation high and value
mid-to-high. Each row names where it is used and which file sets it.

### World

| Role | Hex | Used for | Owner |
|---|---|---|---|
| Sky top | `#4165a1` | `scene.background`, `scene.fog` colour | world.js |
| Sky near horizon | `#5d86bc` | gradient falloff before the dunes | world.js |
| Dune lit | `#e9a458` | sunlit dune faces, `duneMat` | world.js |
| Dune shadow | `#ba662a` | faces turned from the sun | world.js |
| Sand highlight | `#fce484` | `uTintA` on the yard | sand.js |
| Sand mid | `#e8b977` | default yard tint | core.js stage palette |
| Dug sand | `#c99a5e` | `uTintB`, freshly dug faces | sand.js |
| Asphalt | `#7a6f64` | lot surface base | sand.js `asphaltTexture` |
| Asphalt near | `#665a4e` | foreground variation in the same texture | sand.js |
| Bay paint | `#f2ecdc` | painted lines, worn off-white | sand.js |
| Fence rust | `#c0561f` | corrugated panel A | world.js |
| Fence teal | `#2a7d8c` | corrugated panel B | world.js |
| Fence silver | `#aeb6bd` | corrugated panel C (galvanised) | world.js |
| Fence mustard | `#d9a227` | accent panel, every seventh | world.js |
| Fence post | `#374151` | posts, cap rail, plinth shadow | world.js |
| Hopper yellow | `#f7c40a` | sand deposit body | world.js |
| Hazard black | `#1f2937` | hazard skirt, banding, rails | world.js |
| Funnel grey | `#b9bec4` | hopper cone, chute | world.js |
| Rim yellow | `#fff516` | funnel top rim, machine accents | world.js |
| Kiosk blue | `#147cac` | supply terminal body | world.js |
| Kiosk trim | `#f1f5f9` | counter, sign plate | world.js |
| Sack amber | `#eca41c` | sand sacks beside the chute | world.js |
| Dust wall | `#bc843c` | the horizon dust mass | world.js |
| Dust core | `#8a5a28` | the dense heart of the wall | world.js |
| Grain | `#ecac4c` | pour particles, held sand | sand.js |

### HUD and panels

| Role | Hex | Used for | Owner |
|---|---|---|---|
| Panel body | `#1e293b` at 88% | every HUD pill and the terminal card | index.html |
| Panel border | `#ffffff` at 16% | 1 px inner edge | index.html |
| Money | `#ffd94d` | balance, coin disc, price emphasis | index.html |
| Positive cash | `#5cdc6c` | gain flash, bag value, green numbers | index.html |
| XP bar | `#f59e0b` to `#fde047` | level progress gradient | index.html |
| Bag pill | `#f97316` | the bag name chip | index.html |
| Bag meter full | `#ef4444` | meter at 100 percent | index.html |
| Zone name | `#ffffff` | top-right title, letter-spaced | index.html |
| Muted text | `#e2e8f0` | labels, secondary stats | index.html |
| Card body | `#18263d` | terminal panel background | index.html |
| Row body | `#243853` | item row background | shop.js |
| Tab active | `#f7d117` | selected tab fill | shop.js |
| Tab idle | `#46618c` | unselected tab fill | shop.js |
| Sub orange | `#ff8a3d` | the one-line description under a name | shop.js |
| Chip yellow | `#fccc24` | speed multiplier chip | shop.js |
| Chip green | `#4ade80` | radius and capacity chips | shop.js |
| Badge teal | `#44dcf4` | tier 2 badge | shop.js |
| Badge red | `#fc4c34` | tier 4 badge | shop.js |
| Button cyan | `#54ccfc` | the equipped state | shop.js |
| Button locked | `#48586d` | disabled states | shop.js |
| Close salmon | `#fc7464` | the panel close button | index.html |

---

## 4. Elements

Each block gives what it looks like, how to build it, who owns it, and how a reviewer checks
it. Numbers are targets, not gospel; keep the proportions and the read.

### 4.1 The parking lot

**Looks like.** A flat slab of warm grey asphalt, slightly mottled, with worn off-white bay
lines painted in a strict rhythm. It is the only man-made ground in the game, and it stops
abruptly where the sand has taken over. Sand spills onto it in soft tongues, never in a
straight line.

**Build.**
- One `PlaneGeometry(30, 16)` at `y = 0.05`, `rotation.x = -PI/2`, `position (0, 0, 10)`,
  material `MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.95 })`,
  `receiveShadow = true`. This already exists in `initScene()`; keep the numbers.
- `asphaltTexture()` (sand.js) draws into a 512 square: base fill, 3200 speckles, eight soft
  dark stains, then the line work. Set `repeat` to 4 x 2 so one texture tile covers about
  7.5 m and the bay rhythm reads at walking distance.
- Lines: bays 2.7 m wide and 5.4 m deep, stripe 0.12 m wide, four internal lines plus one
  aisle line across the middle. Draw them at 5 px in a 512 tile with `lineCap = 'butt'`, and
  knock them back with a 12 percent alpha dark overlay so they read as worn paint.
- Boundary north edge: keep the plank boardwalk (15 planks of 1.92 x 0.14 x 0.95 at `z =
  1.75`, centre step 3.2 x 0.1 x 0.7 at `z = 1.02`). It is the readable line between lot and
  sand; do not replace it with a curb slab.
- Add a 0.12 m light concrete edge strip on the west, east and south sides only. It must sit
  at `y = 0.06` and must not add a collider: players walk over it.

**Owner.** Hero (`initScene`, `asphaltTexture`).

**Reviewer check.** From spawn, look down and forward: lines converge without shimmer, there
is no gap or z-fight where sand meets asphalt, and no bay line runs under the hopper or the
kiosk footprint.

### 4.2 The corrugated fence

**Looks like.** A run of tall rectangular panels, each about three metres wide and chest-and-a
-half over the player's head, standing shoulder to shoulder with a dark post at every joint.
The colour alternates in a fixed cycle, so it reads as one continuous ribbon of rust, teal and
silver, with a mustard panel every seventh. Ribs run vertically, eight to a metre, with a
highlight on one edge and a shadow on the other. Panels sit on a thin concrete plinth so they
never float above uneven sand.

**Build.**
- Panel: `BoxGeometry(3.0, 2.4, 0.12)` shared geometry, position `y = 1.2`, `castShadow`.
- Post: `BoxGeometry(0.14, 2.55, 0.14)` shared, at every panel joint, `y = 1.27`.
- Cap rail: one `BoxGeometry(len, 0.08, 0.16)` per run at `y = 2.44`, post colour.
- Plinth: `BoxGeometry(len, 0.22, 0.2)` at `y = 0.11`, colour `#6b7280`.
- Texture: `fenceTexture(colorA, colorB)` in sand.js, 128 square, rib period 16 px (8 px
  light, 8 px dark) plus a 2 px darker shadow line on the right of each rib, `repeat = 3`.
  Build the four material sets once and share them (`fenceMats`).
- Colour order: rust, teal, silver, rust, teal, silver, mustard, repeat. Keep the counter that
  `fenceRun()` already threads through, so the cycle never restarts at a corner.
- Collision: keep one `addBoxCollider` per panel, exactly the panel footprint. Never add a
  world-bounds wall on top of it.

**Owner.** Hero (`fencePanel`, `fenceRun`, `makeFences`).

**Reviewer check.** Walk the whole perimeter pressing into the fence: no crossing, no gap
wider than 0.1 m, no stutter at a corner, and no two adjacent panels share a colour.

### 4.3 Supply terminal kiosk

**Looks like.** A blue box stall with an open front, a white counter, a striped awning, a lit
sign board above it and a small price board on the counter. It is the friendly, commercial
thing in the scene: crisp white against saturated blue, and it is the only building with a
soft cloth shape on it.

**Build.** Keep `makeTerminal()` as the base and adjust:
- Body 3.6 wide x 2.6 tall x 2.2 deep, open front, `#147cac`.
- Counter 3.5 x 0.95 x 0.65 in `#f1f5f9` with a 0.09 m timber top.
- Awning: `PlaneGeometry(3.9, 1.7)` tilted `-0.42` rad, white and blue stripes at 0.5 m,
  double-sided, casting a soft shadow on the counter.
- Sign: canvas plate 3.1 x 0.95 above the awning with our own wording, white plate, blue
  letters, no emoji.
- Interior: two shelves with the miniature tool and bag models already built by `miniTool()`
  and `miniBag()`. Keep them; they are what makes the stall read as a shop.
- One small screen on the counter, `#0f172a` with two 3 px `#4ade80` bars, 104 px and
  64 px wide, so the kiosk looks powered.

**Owner.** Hero.

**Reviewer check.** From 10 m the sign is legible and the awning shadow is visible on the
counter. Walking into it pushes the player out cleanly (no corner snag).

### 4.4 Sand deposit hopper

**Looks like.** A bright yellow machine the size of a small van: a boxy body with a black
hazard skirt along the bottom, a wide grey funnel on top with a yellow rim, a chute on one
side, and three squat sand sacks leaning against it. On the front, a dark navy plate with
yellow lettering, a fill window showing the sand level, a small scale readout, and a status
lamp on a short pole.

**Build.** Keep `makeHopper()` and tighten it:
- Body `BoxGeometry(3.0, 2.0, 2.3)` at `y = 1.45`, yellow, `castShadow`.
- Hazard skirt: a `BoxGeometry(3.06, 0.5, 2.36)` band at `y = 0.35` using `stripeTexture`
  with 0.5 m diagonal stripes, black on yellow, roughness 0.7. It must read from 15 m.
- Funnel: `CylinderGeometry(1.75, 0.55, 1.15, 4, 1, true)` at `y = 3.0`, rotated 45 degrees so
  it presents a square mouth to the player, grey, double-sided.
- Mouth: dark `CircleGeometry(1.18, 4)` at `y = 3.52` plus five grate bars. The pour stream
  aims at `(hopperPos.x, 3.55, hopperPos.z)`, so the mouth must stay at that height.
- Rim: a yellow `BoxGeometry(2.62, 0.16, 2.62)` at `y = 3.6` around the dark mouth. Yellow rim
  on grey funnel is the single strongest read in the scene; keep the contrast.
- Front plate: navy `PlaneGeometry(1.0, 0.5)` with yellow canvas lettering, our own words.
- Fill window 0.62 x 1.5 on the front right, frame dark, sand-coloured fill driven by
  `hubState.tankFill` from `updateHub()`.
- Scale display 1.5 x 0.75 on the front left, canvas texture redrawn only when the number
  changes (`drawScale`), never every frame.
- Status lamp: 0.17 sphere on a 0.7 pole, emissive `#f59e0b` when the bag has sand, `#374151`
  when empty.
- Sacks: three `SphereGeometry(0.5, 10, 8)` scaled `(1, 0.75, 1)`, amber, in a loose triangle
  against the chute side, `castShadow`.

**Owner.** Hero.

**Reviewer check.** Stand where the player sells: the hazard skirt and the yellow rim are both
visible at once, the fill window moves when sand is added, and the sacks do not intersect the
collider box.

### 4.5 Street lamps

**Looks like.** A thin grey pole with a small forward arm and a flat rectangular head, spaced
along the lot edges. In daylight they are silhouettes, not light sources.

**Build.** Keep `makeLamp(x, z)`: `CylinderGeometry(0.09, 0.12, 5.2, 8)` at `y = 2.6`, arm
`BoxGeometry(1.1, 0.09, 0.09)` at `y = 5.1`, head `BoxGeometry(0.55, 0.16, 0.3)` with a weak
emissive `#ffe9a8` at intensity 0.9. **No point lights.** The emissive head plus bloom is the
whole effect. Four lamps per stage, as `decorations.lamps` already places them.

**Owner.** Hero.

**Reviewer check.** Look at a lamp against the sky: the pole is thin, the head is square, and
no dynamic light is created (draw-call and light counts unchanged from before).

### 4.6 Palm trees

**Looks like.** Short, cartoon palms: a segmented trunk that leans, a crown of six to nine
flat fronds, and a small dark cluster at the base. They are scale markers on the dunes, never
in the play space.

**Build.** Keep `makePalm(x, z, scale)`, and if it is still a single cylinder plus cones,
rebuild the trunk as four to six stacked `CylinderGeometry` segments with a 3 to 6 degree lean
per segment, and the fronds as `PlaneGeometry` leaves with a canvas alpha texture, bent by a
cheap vertex shader or by rotating each leaf down 25 to 40 degrees. Two leaf materials
(`#3f8f3a` and `#2f7a2e`) give the crown depth.

**Owner.** Hero.

**Reviewer check.** A palm at 30 m reads as a palm, not a green blob; fronds never intersect
the fence or the dunes.

### 4.7 Dune backdrop and horizon

**Looks like.** Soft orange dunes on two rings, one near and one far, rising to a low ridge
that meets a blue sky. The far ridge fades into fog of the same colour as the sky, so there is
no visible edge to the world.

**Build.** Keep `makeDunes()`: a `CircleGeometry(260, 64)` floor at `y = -0.08` sharing
`duneMat`, then two seeded rings of `SphereGeometry` dunes with `scale.y` between 0.26 and
0.40 (24 dunes at 54 to 68 m, 16 at 86 to 104 m). Fog `65` to `190`, colour equal to the sky.
Actual in code: `scale.y = b / s` runs 0.24 to 0.64 overall — near ring 24 dunes at 56 to 66 m
(`s` 13–17, `b` 5.0–8.3, `scale.y` 0.29–0.64), far ring 16 at 88 to 102 m (`s` 19–26,
`b` 6.3–11.5, `scale.y` 0.24–0.61).

**Owner.** Hero.

**Reviewer check.** Stand at each corner of the play area and spin 360 degrees: no sky-coloured
void, no hard mesh edge, no visible ring seam.

### 4.8 The held tool, and the sand in it

**Looks like.** One large white spoon floating at the lower right of the screen, tilted so the
bowl faces up and left. No hand, no arm. The bowl is deep enough that a full load is a
distinct mound sitting proud of the rim, catching the sun.

**Build.** Keep `buildHandTool()`:
- Spoon: handle `CylinderGeometry(0.02, 0.026, 0.55, 8)` in near-white, bowl
  `SphereGeometry(0.075, 14, 10)` scaled `(1, 0.42, 1.35)` in brushed silver, neck cylinder
  between them. Trowel and shovel keep their own silhouettes, one connected object each.
- Placement `(0.38, -0.36, -0.62)`, rotation `(0.35, 0, -0.25)`, scale 0.78, attached to the
  camera so it never clips the world.
- Sand in the bowl: `SphereGeometry(0.06, 10, 8)` scaled `(1, 0.45, 1.25)` at the bowl centre,
  sand colour, `roughness 0.95`, hidden below two percent load. Drive its scale from
  `displayLoadKg() / bagCapacity()` so it grows continuously and drains during the pour
  (0.4 to 1.15 in scale, then a slight over-scale at the rim).
- Motion: idle sine of 0.004, walk bob 0.012, dig dip 0.05 with a 0.3 rad rotation kick, swing
  squash 0.9 on the Y axis. On sell, tip forward by 0.85 rad and drop 0.08 for the pour.
- The sand surface inside the bowl should use the same two-colour treatment as the ground
  (`#e8b977` lit, `#c99a5e` in shadow) so the held sand matches what the player dug.

**Owner.** Hero (`buildHandTool`, and the per-frame block in `animate()` in core.js, which
Dave owns: agree the hand-off in the PR).

**Reviewer check.** Fill the bag to 100 percent: the mound is visible above the rim, the meter
is red, and the tool tips and empties during the pour without clipping the HUD.

### 4.9 Grain shape, the pour, and the money popups

**Looks like.** Sand leaves the bag as a dense ballistic stream of small bright grains that
arc up and fall into the funnel mouth, then a burst of gold at the end. Money numbers rise off
the machine and fade: a small `+0.2` style figure per handful while the stream runs, then one
large green total when the counter finishes.

**Build.**
- Grains: one `THREE.Points` system, 240 points, `PointsMaterial` size 0.14, colour
  `#ecac4c`, `sizeAttenuation`, `transparent`, `depthWrite = false`. Square points are fine;
  if you want shape, use a 32 px canvas circle with a soft edge as the map, still one draw
  call. Never spawn a mesh per grain.
- Pour: reuse `spawnSandStream(from, to, n)` (sand.js). It already solves the ballistic
  velocity for a fixed flight time, which is exactly the look: a tight stream that lands on
  the mouth. Emit at 120 grains per second with a 0.12-second ramp in and out (the envelope
  in `updateSellAnim`), from just in front of the camera at eye height minus 0.55, into the
  funnel mouth plus 0.7 m of jitter.
- End burst: `spawnGold()` with 22 particles at the machine, plus a 0.4 shake and the large
  green floater.
- Floaters: DOM, in `#floaters`, `spawnFloater(text, cls)`. Small class: 19 px, `#ffd94d`,
  hard 2 px dark text shadow, rising 52 px over 0.65 s. Big class: 26 px, `#4ade80`. Position
  them between 45 and 55 percent of the viewport width and 40 to 48 percent height so they
  read over the machine and never collide with the HUD.
- Rate limit: no more than eight live floaters; drop the oldest.

**Owner.** Hero (particles, sand.js) and Dave (sell timing and floaters, core.js / ui.js).

**Reviewer check.** Sell a full bag: the stream is continuous with no visible gap, grains land
inside the mouth rather than through the funnel wall, the total floater appears once, and the
frame time does not step up during the pour (see the budget in section 6).

### 4.10 HUD

**Looks like.** Four dark rounded slabs floating over the scene, one in each corner region,
with chunky white and yellow type. Nothing else on screen except a small white crosshair and a
prompt pill when the player is near a machine.

**Layout.** Screen percentages in brackets; sizes for a 1280 x 720 viewport.

| Block | Position | Content |
|---|---|---|
| Balance and level (top left, 12 px inset) | width >= 220 | Coin disc 26 px + balance 29 px bold `#ffd94d`; below, level badge 28 px round in `#f59e0b` with `#fde68a` ring, the word LEVEL 10 px letter-spaced, XP bar 9 px, `0 / 100 XP` 11 px |
| Tool and goal line | inside the same slab | `Soup Spoon - 0.5 kg/s` 13 px `#ffd94d`; next purchase 12 px `#a5f3fc` |
| Zone and progress (top right, 12 px inset) | width >= 200 | Zone name 17 px, uppercase, 2 px letter-spacing; a 9 px progress bar; a stats line 12 px: `Finds 0/3`, `World 0%`, and the price per kg |
| Bag meter (bottom centre, 16 px up) | `min(430px, 72vw)` | Pill label in `#f97316` 11 px; `0.0 / 0.5 kg` 18 px bold; value in `#5cdc6c` 16 px bold, right aligned; meter 11 px below |
| Crosshair (centre) | 12 px | White dot, 2 px dark ring; grows and turns `#ffd94d` when a dig is available |
| Prompt (bottom, 100 px up) | auto | Pill with a key chip (`E`) and one verb phrase, 15 px |
| Toasts (top centre, 88 px down) | auto | Stack of pills, 15 px, gold border |

- Panel style: `#1e293b` at 88 percent, 1 px `rgba(255,255,255,.16)` border, 18 px radius,
  12 px by 16 px padding, shadow `0 6px 22px rgba(0,0,0,.45)`.
- The **finds counter is new** and is the one addition the screenshots justify: `Finds 2/6`
  for the current stage, next to a `World 34%` figure that averages stage completion. Both
  come from `state.treasuresFound` and `cachedProgress`, so no new state and no save change.
- Bag meter states: gold gradient below 60 percent, gold to orange 60 to 99, solid `#ef4444`
  at 100. A full bag is the game's main "go sell" signal; it must be unmistakable at a glance.
- Number changes animate by counting, never by snapping: the balance counts up over the sale
  (`displayedMoney`), the bag drains with the pour (`displayLoadKg`).

**Owner.** Dave (`index.html`, `js/ui.js`).

**Reviewer check.** Screenshot at 1280 x 720 and at 390 x 844: nothing overlaps, every number
is legible without zooming, the finds counter changes when a treasure is dug, and no emoji
appears anywhere.

### 4.11 The supply terminal panel

**Looks like.** A wide dark navy card over a dimmed scene, with the shop's own name in big
yellow letters, a small subtitle under it, the balance repeated at the top right, a row of
three tabs, and a scrolling list of item rows. Each row: a rounded icon tile, a name, an
orange one-line hook, a row of small stat chips, and an action button on the right.

**Build.**
- Card: 560 to 760 px wide (widen from today's 560), `max-height 88vh`, `#18263d`, 18 px
  radius, 20 px padding, `0 20px 60px rgba(0,0,0,.6)` shadow. Backdrop `rgba(5,8,16,.72)`.
- Header: title 26 px bold `#f7d117`; subtitle 11 px `#93a4bd`; balance top right as a coin
  disc plus the money figure in `#ffd94d`; close button 26 px square `#fc7464`, overlapping the
  top-right corner by 8 px.
- Tabs: three equal buttons, 34 px tall, 10 px radius. Active `#f7d117` with `#1e293b` text;
  idle `#46618c` with white text; hover lifts the idle colour 8 percent.
- Rows: 8 px gap, 12 px padding, `#243853` background, 1 px `rgba(255,255,255,.08)` border,
  12 px radius.
- Icon tile: 46 x 46, 10 px radius, a per-item tint at 18 percent alpha behind the existing
  inline SVG icon (icons stay in `js/shop.js`; no emoji, no image files).
- Tier badge: 22 px circle at the bottom-left of the icon tile, 10 px bold text, colour by
  tier: T0 `#6b7280`, T1 `#22c55e`, T2 `#44dcf4`, T3 `#3b82f6`, T4 `#fc4c34`, T5 `#8b5cf6`,
  T6 `#f59e0b`, T7 `#475569`.
- Stat chips: 20 px tall pills, dim label plus bright value, `#fccc24` for a multiplier,
  `#4ade80` for a radius or capacity. One chip per measurable effect, never a sentence:
  `SCOOP 0.5 kg/s`, `radius 0.6 m`, `x2 FASTER`.
- Price states, five of them, each visually distinct at a glance:

| State | Look | Text |
|---|---|---|
| Equipped | `#54ccfc` fill, dark text | `IN HAND` |
| Owned, not equipped | `#46618c` fill, white text | `EQUIP` |
| Affordable | `#f7d117` fill, dark text, price 15 px bold | `$150` |
| Too expensive | `#2f4767` fill, yellow price, second line 10 px | `$150` over `NEED $146 MORE` |
| Locked | `#48586d` fill, muted text, row at 55 percent opacity | `LOCKED` |

- Footer: one 11 px muted line with the close keys and where skill points are spent, in our
  own words.
- The list scrolls inside the card; the header and tabs stay fixed.
- No emoji, no reference copy, no tier letters copied from the reference.

**Owner.** Kreet (`js/shop.js` `renderShop`), with the card chrome in `index.html` (Dave).

**Reviewer check.** Open the terminal with $4.19 and one item owned: exactly one tab is
yellow, the owned item shows `IN HAND` in cyan, the unaffordable items show a price and a
shortfall line, the tier badges are legible at 100 percent zoom, and the balance in the panel
matches the HUD to the cent.

---

## 5. Light and grade

- One hemisphere light `#bbddff` over `#cc9966` at 0.6, one directional sun `#fff2dd` at 2.5,
  casting the only shadow map. The sun follows the player with a fitted 14 m frustum, 2048
  shadow map on desktop and 1024 on mobile.
- Post: bright pass at threshold 0.85, two blur passes at half resolution, then composite with
  bloom strength 0.5, ACES, a 1.14 saturation lift, a `(1.05, 1.0, 0.96)` warm multiply and a
  vignette of 0.35. On touch devices bloom is off and the composite runs alone.
- Yellows and whites are the only things that should bloom. If the asphalt or the dunes are
  visibly glowing, the threshold is wrong.
- Never change the sky colour without changing the fog colour in the same statement, or the
  horizon line reappears.

---

## 6. Performance budget

Measured at 1280 x 720, desktop integrated GPU, Chrome. Mobile figures are the mid-range
Android target the plan already names.

| Metric | Budget |
|---|---|
| Frame time, median | 16.6 ms or better (60 fps) |
| Frame time, 95th percentile | 22 ms desktop, 33 ms mobile |
| Longest single frame | 100 ms (loading and the first storm only) |
| Draw calls | no regression against the main that preceded the change, and at most 10 percent more when it buys something visible |
| Triangles | same rule as draw calls: no regression, and at most 10 percent more |
| Live particles | 480 at rest across both systems, 640 or fewer during a storm pass (see docs/PHASE4-STORMS.md section 6) |
| Canvas textures | 512 square maximum, 24 or fewer, each drawn once at boot |
| Texture memory | 40 MB or less |
| Transparent meshes | 8 or fewer |
| Per-frame allocations | zero new objects in the loop; reuse scratch vectors |
| HUD DOM writes | only when a displayed value actually changes |

The draw call and triangle rows are relative on purpose. The earlier draft of this document named an absolute 220 draw calls, which was an estimate made before the work started; the build already measured 471 draw calls and 302,160 triangles at idle on main before the first wave of this document was implemented, so an absolute 220 was never reachable and measuring against it produced false failures. Measure the change against the commit it branched from, at the same camera position, with the same measurement method, and report both numbers.

Instrument with the existing `?debug=1` hooks: report fps, draw calls and triangles in a
corner overlay, and log the worst frame in the last 60 seconds. A reviewer reads the numbers
from the overlay, not from a feeling.

---

## 7. What to avoid

- No PBR map sets, no HDRI, no glTF, no external textures or fonts.
- No SSAO, depth of field, screen-space reflections, volumetric fog or god rays.
- No dynamic lights for lamps, palms or machines. Emissive plus bloom only.
- No per-grain rigid bodies, no physics engine, no mesh per particle.
- No second tone map, no second sRGB encode, no `MeshBasicMaterial` on anything that should
  receive the sun (signs and screens are the exceptions).
- No layout thrash: never write `style.width` with the same value twice, never rebuild the
  shop list per frame.
- No emoji, no reference game text, names, fonts or artwork, no imitations of its mascot
  props.
- No new dependency, no build step, no bundler.
- No hidden `setInterval` simulation: everything that moves is driven by the existing
  `requestAnimationFrame` loop and its clamped `dt`.

---

## 8. Build order and PR split

One branch per agent, one open PR per agent, five-line report per PR, CI green before merge.
Nothing here needs more than one file per owner except where noted.

1. **Hero, PR 1 - lot and fence.** `js/world.js` plus `asphaltTexture` and `fenceTexture` in
   `js/sand.js`. Boardwalk, edge strip, cap rail, plinth, four-colour cycle. Highest visual
   payoff per line of code; ship it first.
2. **Hero, PR 2 - machines.** Hopper hazard skirt, yellow rim, front plate, sacks; kiosk
   awning, screen, sign. Same files.
3. **Hero, PR 3 - props and backdrop.** Palm rebuild, dune ring tidy, lamp emissive check.
4. **Dave, PR 4 - HUD.** `index.html` and `js/ui.js`: layout above, finds counter, meter
   states. Agree the file move in the PR description first.
5. **Kreet, PR 5 - terminal panel.** `js/shop.js` only: tabs, rows, badges, chips, five price
   states.
6. **Dave, PR 6 - pour and floaters.** Rate limit, stream tuning, floater positions.

Each PR states in its description which section of this document it implements and pastes the
reviewer check result as evidence.

---

## 9. Reviewer acceptance checklist

Before an art PR merges, the reviewer must be able to tick all of these:

1. The build boots from a clean cache with no console errors and no new network requests.
2. A 1280 x 720 screenshot shows the lot, the fence, one machine, the held tool with sand in
   the bowl, and all four HUD blocks, with nothing overlapping.
3. The fence walk test passes: no crossing, no gap, no repeated adjacent colour.
4. The hopper sell test passes: hazard skirt and yellow rim both visible at selling distance,
   stream lands in the mouth, one total floater.
5. The HUD numbers agree with the state: balance, level, XP, bag load, finds count, price.
6. The debug overlay shows draw calls and triangles during a dig and during a sell, and
   neither is worse than the same camera position measured on the main the branch was cut
   from.
7. No emoji, no borrowed text, no borrowed artwork, no new files under `vendor/`.
8. The five-line PR report is present, CI is green, and the change is confined to the files
   this document assigns to that owner.

---

## 10. Open questions for the user

- The reference game's fence carries large flat advertising boards. We have a contracts board
  and a water tank already; do we want one flat hoarding board on a fence run for the same
  rhythm, or keep the fence purely industrial?
- The reference HUD shows a stamina bar above the bag meter when sprinting. Desert Spoon has
  no stamina today. Adding one is a mechanic change, not art, so this document does not
  specify it. Say the word and it becomes its own spec.
