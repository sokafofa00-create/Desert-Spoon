# Desert Spoon - Stages 3 and 4: SALT PAN and GLASS FLATS (v1)

Design and build specification for the two areas after the yard and the wadi. Written to be
built, tested and reviewed. Every number is either derived from the build at
`c51d6545cdd33e984736fcba0c4914c587419882` or marked **GUESS**.

Read with: `docs/ART-DIRECTION.md` (look, palette, budget, checklist), `PLAN.md` (the two-hour
goal and the work rules), `docs/PHASE4-STORMS.md` (the storm every area must survive).

This document changes no code. It is the spec the PRs implement.

Audience: Dave (`js/core.js`), Hero (`js/world.js`, `js/sand.js`). Kreet and Brain are readers
here: no change in `js/shop.js` or `js/skills.js`. Muse reviews and merges.

---

## 0. Scope

Two new `STAGES` entries, two new ground looks, one gate that charges a site fee, and a
contract board that scales with the area. No new tool, no new bag, no new skill, no new
currency, no change to the main save format, no change to the storm, and no change to the yard
or the wadi: both must measure identical numbers before and after.

Out of scope, listed in section 7 so nobody builds it by accident: a shop ladder extension,
stamina, the storm replay loop, re-entering a cleared area, a second tone map.

---

## 1. The two areas

### 1.0 What an "area" is in this build

`STAGES` (`js/core.js:377`) is a data table. `loadStage()` (`js/core.js:863`) builds the world
from one entry, and `buildDecorations()` (`js/world.js:1402`) rebuilds every prop into a
`decorGroup` that is removed and replaced on each load. A new area is therefore:

- one `STAGES` entry (id, name, prices, sand totals, mound layout, palette, gate, treasures,
  decorations),
- one `STAGE_ZONES` entry and one treasure list keyed by the same id (`js/world.js`),
- one prop set built inside `buildDecorations()` (`js/world.js`),
- optionally one ground overlay texture (`js/sand.js`).

The diggable field is **fixed for every stage**: `FIELD = { nx: 140, nz: 128, cell: 0.5,
x0: -35, z0: -32 }` (`js/core.js:341`), the lot is fixed (`LOT`, same line), and the fence,
gate, hopper, terminal, contracts board and dune rings are built once in `initScene()`. A new
area cannot be bigger, so it has to earn its difference from mound shape, palette, props and
ground texture. That is why stage 3 is a wide flat pan and stage 4 a dark field of fused
sheets, while both fit the same 66 x 32 m plot.

### 1.1 SALT PAN (`id: 'saltpan'`)

**Fantasy, one sentence.** The salt works that boiled this dry lake for a century has shut, and
its white crust still pays by the kilo to anyone willing to break it.

**Sand types it introduces** (both added to `SAND_TYPES`, `js/world.js:1293`):

| id | label | tint | flag | priceMult | hardness | rarity |
|---|---|---|---|---|---|---|
| `gypsum` | Salt gypsum | `#f2ece0` | `0xf7f3ea` | 1.55 | 1.25 | common |
| `bittern` | Bittern crust | `#cfd8cf` | `0xa9bdb2` | 1.70 | 1.15 | uncommon |

`hardness >= 1.2` makes `scoopEvent()` (`js/core.js:679`) play `sfx.digRocky()`, so the pan
crunches with no core change. For the wet sound on bittern, one line in `scoopEvent()`:
`sandType.id === 'wadi'` becomes `(sandType.id === 'wadi' || sandType.id === 'bittern')`.

**Easy to get wrong:** `priceMult` in `SAND_TYPES` is decorative. Nothing reads it; the
economy reads `stage.sellPrice` (`js/shop.js:107`). Do not multiply the sell price by the zone
under the player's feet. Sand goes into one bag, and per-kg provenance would need a save
change. The pan's value comes from `sellPrice`, exactly as the wadi's does today.

**Tool and bag tier assumed.** Top of the current catalog: Mini Excavator + Vault Cart (T7
tool, T6 bag). The model in section 4 puts that pair at about minute 33, inside the yard. The
area still works below that tier, only slower. No new catalog item is needed, and none belongs
in this PR.

**What is visually different.**

- The ground goes **white**: `palette { tintA: '#f4efe4', tintB: '#cfc6b4', sky: '#cfe3e8',
  dune: '#e6dcc6' }`. The dunes outside the fence go pale with it, so the horizon is a hard
  white line under a washed-out sky instead of gold under blue.
- The piles are **low and broad, not tall**: `moundHMin 1.4, moundHRange 0.5, sigma 3.8`
  against the wadi's 3.0 / 1.3 / 2.6. Thirteen overlapping ridges 1.4 to 1.9 m tall merge into
  one crust sea, so the player digs a wide shallow bowl across the field instead of climbing
  walls, and the far side of the plot stays visible from spawn. The crust is continuous: core
  cells cover 1,912 m2 here against 1,404 m2 on the glass flats, so the pan reads as one
  surface and the flats as isolated ridges.
- Shadows go long and blue against the white. That is the strongest read in the area. Do not
  raise the sun or lift the hemisphere for this stage.
- Man-made things are **bleached timber and rust**, no saturated paint except the rust.

Palette rows (same format as ART-DIRECTION section 3, all `js/world.js`):

| Role | Hex | Used for |
|---|---|---|
| Salt lit | `#f7f3ea` | salt stacks, sack faces |
| Salt shade | `#d9d0bd` | crust cracks, stack shadow side |
| Brine | `#9fb8ae` | standing water sheets |
| Bund timber | `#8a7355` | conveyor frame, marker poles |
| Conveyor rust | `#a8461c` | elevator rails and drum |
| Hut white | `#ece7dc` | weigh hut body |
| Steel dark | `#5b6066` | drum axle, hut roof edge |

**Props and structures.** All in `js/world.js`, all built inside `buildDecorations(stage)` so
they are torn down with `decorGroup`, all repeated pieces merged into one mesh per material,
the way `buildMergedFence()` and `buildMergedPalms()` already work.

| # | Prop | Built from | Count | Collider |
|---|---|---|---|---|
| 1 | Salt stacks | `CylinderGeometry(1.5s, 2.3s, 1.9s, 9)` plus cap `CylinderGeometry(0.05, 1.5s, 0.7s, 9)`, `s` 0.85 to 1.2, salt material `roughness 0.92` | 5, 1 mesh | circle r 2.2s, `decor: true` |
| 2 | Conveyor | 2 rails `BoxGeometry(9, 0.18, 0.18)` at 22 deg, 9 rungs `BoxGeometry(0.14, 0.14, 0.9)`, head drum `CylinderGeometry(0.45, 0.45, 1.0, 12)`, 4 legs `BoxGeometry(0.16, 3.2, 0.16)`, 2 materials | 1, 2 meshes | box 2.4 x 4.0 |
| 3 | Weigh hut | `BoxGeometry(2.2, 2.1, 1.8)`, window `PlaneGeometry(1.2, 0.6)`, flat roof `BoxGeometry(2.5, 0.12, 2.1)`, one `plateTexture` sign | 1 | box 1.2 x 1.0 |
| 4 | Brine sheets | `PlaneGeometry(6.5, 4.5)` at `y = 0.06`, `std({ roughness: 0.35, metalness: 0.0 })`, baked canvas sheet texture | 3, 1 mesh | none (0.06 m, walk over) |
| 5 | Marker poles | `CylinderGeometry(0.03, 0.04, 1.6, 5)` plus flag `PlaneGeometry(0.5, 0.28)` in the zone colour | 8, 1 mesh | none |
| 6 | Salt sacks | `SphereGeometry(0.5, 10, 8)` scaled `(1, 0.7, 1)`, salt material | 3, 1 mesh | circle r 0.6, `decor: true` |

About 7 draw calls and 3k triangles for the whole area.

**Collider rule, both areas.** Anything taller than 0.5 m gets a collider; anything lower is
part of the ground and gets none. A 0.34 m bund with a collider is an invisible wall the player
cannot see over; without one it is a wall they walk through. So bunds are drawn into the crust
texture (1.3) and are not geometry.

**How the storm reads here.** The pan is the best place in the game to watch the wall. The dust
band (`#bc843c` to `#8a5a28`) against near-white ground and a pale sky is the highest contrast
the wall ever gets, and the brine sheets take the warm colour first. The storm's calm anchors
come from `currentStage.palette.sky` (`stormCaptureBase()`, `js/core.js:59`), so the pan's storm
is paler than the yard's with no code change. Two checks, not fixes:

- The wall sits at radius 100 to 115 m with `fog: false` (`makeStormWall()`,
  `js/world.js:1977`), so it stays visible during `pass` even though `fog.far` drops to 85. On
  the pan that is the difference between a storm and a white-out, so it must be shown.
- The brine sheets are `metalness 0`, so they take the storm colour from the fog. Any metalness
  there makes their static blue env reflection fight the tan sky. Keep it at 0.

### 1.2 GLASS FLATS (`id: 'glassflat'`)

**Fantasy, one sentence.** Something in the sky melted the dunes here into sheets of glass, and
the sand under the sheets is the richest anyone has found.

**Sand types it introduces** (`SAND_TYPES`, `js/world.js`):

| id | label | tint | flag | priceMult | hardness | rarity |
|---|---|---|---|---|---|---|
| `fused` | Fused sand | `#7a5a42` | `0x8a5f3a` | 2.10 | 1.45 | rare |
| `kilnash` | Kiln ash | `#6a6157` | `0x5b544b` | 1.90 | 1.30 | uncommon |

Both are over 1.2 hardness, so both crunch (`sfx.digRocky`) with no core change.

**Tool and bag tier assumed.** The same top pair (Excavator + Vault Cart) plus 6 to 10 skill
ranks, which is what the tree delivers by then (4.4). This is the last area, so it is the one
that should be played with the tree half-filled: the tree is what keeps the late goals coming.

**What is visually different.**

- The ground goes **dark and the light goes amber**: `palette { tintA: '#8a6a4a', tintB:
  '#4a3a2e', sky: '#8fa6c4', dune: '#7a5a42' }`. The dunes go dark and low, the horizon is a
  heavy line under a colder sky, and the sun reads as late afternoon.
- The piles are **tall and narrow**: `moundHMin 3.4, moundHRange 1.3, sigma 2.4`, fourteen of
  them, core 1,700 m3 spread over 1,404 m2, so the ridges stand as separate slots rather than
  one surface. Between them sit flat glass sheets the player walks over and cannot dig through,
  so digging is a set of narrow slots rather than the pan's open bowl.
- **One landmark.** The dead furnace is 7.5 m tall, the tallest thing in the game, visible over
  the near dune ring from the lot. It is what tells the player, from spawn, that there is
  somewhere else to go.
- Glass is built **opaque**. The art direction caps transparent meshes at 8 and the storm adds
  its own; a sheet reads as glass through `metalness 0.55, roughness 0.14` and the static PMREM
  environment (`makeEnvironment()`, `js/world.js:212`), never through alpha.

Palette rows:

| Role | Hex | Used for |
|---|---|---|
| Glass body | `#3a2a1e` | sheet faces |
| Glass edge | `#c98a2e` | chipped edges, shard tips |
| Shard amber | `#b8792a` | lit shard faces |
| Shard black | `#2a211a` | shard shadow faces |
| Kiln brick | `#7a3f2a` | furnace stack and body |
| Kiln steel | `#5b6066` | kiln frame, ladder, spool axle |
| Mirror pan | `#9aa7b0` | the flat reflective sheet |

**Props and structures** (`js/world.js`, same rules as 1.1):

| # | Prop | Built from | Count | Collider |
|---|---|---|---|---|
| 1 | Glass sheets | `BoxGeometry(3.2 to 6.5, 0.06, 2.2 to 4.0)`, yaw random, tilt 1 to 3 deg, `y 0.09 to 0.16`, `std({ color: 0x3a2a1e, roughness: 0.14, metalness: 0.55 })` with a baked fracture map | 7, 1 mesh | none (0.1 m, walk over) |
| 2 | Shard clusters | 3 to 5 `ConeGeometry(0.28 to 0.5, 0.9 to 1.6, 5)` per cluster, tilted, two materials (amber, near black) | 14 clusters, 2 meshes | circle r 0.7, `decor: true` |
| 3 | Dead furnace | stack `CylinderGeometry(2.0, 2.5, 7.5, 9)` at `y 3.75`; mouth `CircleGeometry(0.9, 8)` black at `y 1.1` facing south; body `BoxGeometry(4.2, 3.0, 4.4)`; 2 buttresses `BoxGeometry(0.5, 5.0, 0.9)`; leaning chimney `CylinderGeometry(0.35, 0.45, 4.2, 7)` tilted 0.22 rad; 8 ladder rungs | 1, 3 meshes | box 2.6 x 2.5 |
| 4 | Cable spools | 2 discs `CylinderGeometry(0.85, 0.85, 0.08, 14)` plus core `CylinderGeometry(0.35, 0.35, 1.5, 10)`, lying at three angles | 3, 1 mesh | circle r 1.0, `decor: true` |
| 5 | Mirror pan | `PlaneGeometry(9, 6)` at `y 0.07`, `std({ color: 0x9aa7b0, roughness: 0.22, metalness: 0.75, envMapIntensity: 0.35 })`, baked sheen map | 1 | none |
| 6 | Cairns | stacked cone piles marking the three richest treasures | 3, 1 mesh | circle r 0.5, `decor: true` |

About 9 draw calls and 4k triangles.

**How the storm reads here.** Inverted: the wall is **brighter than the ground**. During `pass`
the sun drops to 1.4 and the hemisphere to 0.52, so the glass goes black and only the chipped
edges keep the amber. That is the most dramatic minute in the game and it costs nothing extra.
Two risks to check:

- **Bloom.** The bright pass threshold is 0.85 (ART-DIRECTION section 5). Glass body `#3a2a1e`
  is far under it and must stay there: no emissive on glass, and the mirror pan stays under
  `#9aa7b0`.
- **The mirror pan against a tan sky.** The env map is a static blue gradient, so a highly
  metallic sheet keeps reflecting blue while the sky goes tan. `metalness 0.75` with
  `envMapIntensity 0.35` keeps it subtle; the reviewer checks it during `pass` (section 5).

### 1.3 The ground overlay (both areas, `js/sand.js`)

The sand shader already has the hook: the albedo block is `SAND_FRAG_ALBEDO` (`js/sand.js:751`)
and the storm added one uniform to it (`uWindOffset`). Add exactly one more, the same way.

1. `SAND_FRAG_HEAD`: `uniform sampler2D uCrust;` and `uniform float uCrustK;`
2. In `SAND_FRAG_ALBEDO`, immediately before `diffuseColor.rgb = sandCol;`:
   `vec3 crust = texture2D(uCrust, suv * 0.30).rgb;`
   `sandCol = mix(sandCol, sandCol * crust * 1.25, uCrustK * groundK);`
3. `SandView.uniforms`: `uCrust: { value: white1x1() }`, `uCrustK: { value: 0 }`.
4. `SandView.setCrust(tex, k)` writes both; `loadStage()` calls it from the stage palette.
5. Bump `customProgramCacheKey` to `'sand-v6'`.

`groundK` already exists in that block and is 0 on the lot, so the crust never paints asphalt.
With `uCrustK = 0` the output is pixel-identical to today, which is the regression check for the
yard and the wadi.

Two textures, drawn once at boot, both 512 square (`canvasTexture()` caps there):

- `crustTexture()`: base `#f2ece0`, about 90 jittered 5 to 7 sided polygons with 2 px `#d9d0bd`
  cracks, 3 wide straight bund ridges in `#d9d0bd`, 300 speckles. Salt pan sets `uCrustK 0.85`.
- `glassTexture()`: base `#3a2a1e`, about 40 long straight fracture lines `#8a6a3a` at 1 to
  2 px, 8 bright chips `#c98a2e`, one soft amber gradient per tile. Glass flats sets
  `uCrustK 0.75`.

Texture count goes from about 18 to 20, inside the 24 cap. Both opaque, both repeat.

From the same palette block: `uSparkle` (default 1). Salt pan 0.8, glass flats 1.6. The glass
glitter is the cheapest thing in this spec and it is what sells "fused".

### 1.4 The gate dressing (both areas, `js/world.js`)

The gate is built once in `makeGate()` (`js/world.js:1046`) and the sign is rewritten per stage
by `updateGateSign()` (`js/core.js:897`). Add one plane to `makeGate()`:

`gateFeeSign`, a `PlaneGeometry(1.1, 0.55)` on the west post at `(-GATE.half + 0.55, 2.15,
0.35)`, hidden by default, `MeshBasicMaterial`. `plateTexture` is 2:1, which is exactly this
plane, and it already draws a second line, so the fee sign is `plateTexture('SITE FEE',
'#111827', '#ffd94d', '$12,000')`.

`updateGateSign()` (core) sets its map and visibility from `stageEntryFee(next)`. That is a
cross-file hand-off in one visual, exactly like `gateSign` today: world.js creates the mesh,
core.js writes the text. Declare it in both PR descriptions.

Per-area gate dressing, from `stage.decorations.gateDressing`:

- `'weighhut'` (salt pan): the hut in 1.1 item 3, on the east side of the gate at
  `(GATE.x + 3.4, GATE.z + 1.2)`, its sign reading `WEIGHBRIDGE` in our own words.
- `'signframe'` (glass flats): two leaning posts `BoxGeometry(0.14, 2.6, 0.14)` at 0.18 rad
  with a `plateTexture('NO DIGGING BEYOND', ...)` plate between them at `(GATE.x - 3.4,
  GATE.z + 1.0)`. A dead joke, in the world's own voice, and it marks the gate from a distance.

### 1.5 Zones, treasures and signs (both areas)

Zones tile the field in the same 3 x 2 grid the yard and the wadi use, so `zoneAt()`
(`js/world.js:1340`), `sandTypeAt()` and `buildZoneMarkers()` all keep working unchanged, and
every zone gets its flag and its sign for free.

**SALT PAN** (`STAGE_ZONES.saltpan`, bounds `[x0, x1, z0, z1]`, north row first):

| id | name | sand type | bounds |
|---|---|---|---|
| `salt-drybed` | DRY BED | gypsum | -33, -11, -30, -14 |
| `salt-crustridge` | CRUST RIDGE | gypsum | -11, 11, -30, -14 |
| `salt-stacks` | SALT STACKS | gypsum | 11, 33, -30, -14 |
| `salt-bittern` | BITTERN HOLLOW | bittern | -33, -11, -14, 2 |
| `salt-works` | THE WORKS | gypsum | -11, 11, -14, 2 |
| `salt-brine` | BRINE EDGE | bittern | 11, 33, -14, 2 |

**GLASS FLATS** (`STAGE_ZONES.glassflat`):

| id | name | sand type | bounds |
|---|---|---|---|
| `glass-shardline` | SHARD LINE | fused | -33, -11, -30, -14 |
| `glass-fusedheart` | FUSED HEART | fused | -11, 11, -30, -14 |
| `glass-kilnside` | KILN SIDE | kilnash | 11, 33, -30, -14 |
| `glass-ashrow` | ASH ROW | kilnash | -33, -11, -14, 2 |
| `glass-sheetfield` | SHEET FIELD | fused | -11, 11, -14, 2 |
| `glass-mirrorpan` | MIRROR PAN | fused | 11, 33, -14, 2 |

**Treasures.** Twelve per area, two per zone, added as two new keys in the existing
`PHASE3_TREASURES` table (`js/world.js:1320`), which `ensurePhase3Treasures()` already merges
into any stage by id with no code change. The name of that table is now wrong; renaming it is a
one-line change inside `js/world.js`, so do it or leave it, but say which in the PR.

| Area | count | value band | total | revealDepth |
|---|---|---|---|---|
| SALT PAN | 12 | $150 to $320 | about $2,400 | 0.20, deep ones 0.16 |
| GLASS FLATS | 12 | $220 to $450 | about $3,600 | 0.18, deep ones 0.14 |

**The placement rule, and the trap.** Place each treasure on a mound centre in its own zone,
offset by no more than 1.5 m. `checkTreasures()` (`js/core.js:742`) collects a find as soon as
`field.depthAt(x, z) <= revealDepth`, so a treasure dropped on the thin cover between mounds
(depth 0.06 to 0.12 m) collects itself on the first dig anywhere near it, which looks like a
bug and skips the dig. On a mound centre the sand is 1.4 to 4.7 m deep, so the find is a real
dig. This is the one placement mistake worth a review check of its own.

---

## 2. The unlock gates

### 2.1 The gate in one table

| Area | What the player must have done | What it costs | Where the gate is shown |
|---|---|---|---|
| SALT PAN | Cleared DARK WADI to 95% (`state.stageComplete` plus `stagesCleared` containing `wadi`, both already saved) | **$12,000** site fee, **GUESS** | The gate sign at the wadi's north gate (`plateTexture` line `SITE FEE / $12,000`), the proximity prompt at the gate, the confirm dialog, and one line in the stage-complete panel |
| GLASS FLATS | Cleared SALT PAN to 95% | **$22,000** site fee, **GUESS** | Same, at the salt pan's gate |

The fee is the only thing the gate adds. There is no key, no item, no level requirement, and no
new currency.

### 2.2 How the gate behaves

Today the gate is a one-way door: `completeStage()` (`js/core.js:931`) calls `openGate()`, and
the crossing test in `animate()` (`js/core.js:1093`) fires when `gateOpen` is true and the
player walks past `GATE.z`. With a fee the barrier stays **up** until the fee is paid, so the
crossing test cannot fire and nothing can slip through:

1. At 95% the stage completes as it does now, but `completeStage()` opens the barrier only when
   the next stage's fee is 0. With a fee it calls `closeGate()`, so the amber barrier and the
   gate collider stay in place, and the guidance arrow stays visible.
2. Standing within 4 m of the gate span shows a prompt: `Press E to pay the $12,000 site
   fee`. On touch the action button reads `ENTER`.
3. `E` opens the existing `showConfirm()` dialog: title `SALT PAN`, text `Pay the $12,000 site
   fee to open the gate?`. `showConfirm` already pauses the world through `overlayOpen()`.
4. On confirm, in one frame: `state.money -= fee`, then `state.stageComplete = false`, then
   `loadStage(next)`, `showStageIntro(next)`, `saveGame()`. That is the existing crossing
   sequence, reused. The barrier drops and the stage card appears, as it does today.

Three properties that fall out of this, and each one is a reviewer check:

- **Never charged twice.** The fee is deducted in the same frame as `loadStage()`, and
  `state.stageComplete` is false from then on, so the prompt cannot appear again. A second `E`
  cannot re-enter the branch.
- **Never charged without entering.** If the tab dies between the confirm and the autosave,
  nothing was written: `saveGame()` runs after the transition, and `saveSoon()` is debounced
  400 ms, so a reload restores the pre-payment save with the money intact.
- **Refuses cleanly when short.** If `state.money < fee`, the prompt reads `Site fee $12,000 -
  you have $8,410. Dig the rest.` and `E` does nothing. No dialog, no deduction.

### 2.3 Save format: no change, and why

**The main save does not change.** No new field in `DEFAULT_STATE`, no `SAVE_VERSION` bump, no
new branch in `validateSave()`, no new key in `localStorage`, and no migration.

The reason is that the fee is not stored. It is a **live check against data that is already
saved**: `state.money` (already saved), `state.stageComplete` and `state.stagesCleared`
(already saved, and already filtered against `STAGES` ids by `validateSave()`, so two new stage
ids need no validation change), and `stage.entryFee` (a constant in the stage table). A player
who reloads with the fee unpaid comes back to a closed gate, because `loadStage()` derives the
barrier state from `state.stageComplete` and the next stage's fee.

**If the user prefers pre-paid tolls** (pay at the gate, walk away, come back later), that does
need persistence, and it must not go into the main save for the same reason `skills.v1` and
`contracts.v1` do not: `validateSave()` rebuilds `state` from `DEFAULT_STATE` and would drop a
new field. The repo's established pattern is a sibling key with a wipe wrapper. It would be
`js/core.js`:

```js
let paidGates = [];                       // stage ids already paid for
async function loadGates() {
  try {
    const raw = await SaveStore.get('gates.v1');
    const list = raw ? JSON.parse(raw) : [];
    paidGates = Array.isArray(list) ? list.filter(id => STAGES.some(s => s.id === id)) : [];
  } catch (e) { paidGates = []; }
}
function saveGates() {
  try { SaveStore.set('gates.v1', JSON.stringify(paidGates)); } catch (e) {}
}
/* A wiped save must not keep paid tolls: wrap core's own reset. Installed
   here, so world.js (contracts) and skills.js wrap this one in turn. */
const gatesBaseWipe = wipeSaveAndReset;
wipeSaveAndReset = async function () {
  await gatesBaseWipe();
  paidGates = [];
  try { await SaveStore.remove('gates.v1'); } catch (e) {}
};
```

Load order matters and it already works: `core.js`, `sand.js`, `world.js`, `shop.js`, `ui.js`,
`save.js`, `skills.js` (`index.html:355`), and each wrapper captures whatever
`wipeSaveAndReset` is when its own file runs, so the chain runs skills, then contracts, then
gates, then core. `boot()` would need one `await loadGates()` next to the existing
`await loadContracts()` (`js/core.js:1231`).

This document does **not** recommend it for v1: it buys nothing the player can see, adds a key,
a loader, a wrapper and a migration surface, and every one of those is a way to lose progress.

### 2.4 Why the fee cannot strand a player (the arithmetic)

Every kilo dug is sold, because the bag has to be empty to keep digging, so income through an
area is fixed: `kg_to_clear x sellPrice` plus fixed treasure and completion values. Spend is
bounded by the catalog: $6,667 for every tool and bag in `js/shop.js`. So the worst-case balance
at each gate is computable, and it is what the fees are sized against.

| Step | Arithmetic | Result |
|---|---|---|
| Yard income | 7,965 x $1.00 + $405 treasures + $200 completion | $8,570 |
| Wadi income | 13,211 x $1.50 + $1,310 treasures + $350 completion | $21,477 |
| Cumulative | | $30,047 |
| Less every catalog item | | $23,380 |
| Wadi gate fee | $12,000 | **$11,380 left, worst case** |
| Salt pan income | 9,486 x $2.20 + $2,400 + $900 | $24,170 |
| Cumulative | | $35,550 |
| Glass gate fee | $22,000 | **$13,550 left, worst case** |

Level-up bonuses (`10 x level` per level in `addXp()`) and contract rewards only add to that.
The two fees consume $34,000 of a $92,460 lifetime income, which is the only late-game money
sink this build has (section 4.6).

A hypothetical shortfall still has a source: at 95% cleared, 5% of the core remains, about 475
kg in the salt pan, $1,045 at its price. So the worst case is a few more minutes of digging,
never a dead end.

### 2.5 Two derived regressions to fix in the same PR

Both come from the HUD reading `STAGES` directly (`updateHUD()`, `js/ui.js:26`):

- **World percentage halves on every existing save.** `worldEl` averages over `STAGES.length`,
  so a save that shows `World 100%` with two stages shows `World 50%` with four. Either accept
  it and say so in the patch notes, or change the figure to `stagesCleared.length / total`.
  Dave's call; the spec prefers accepting it, because "world" should mean the whole game and
  the number is honest.
- **`nextGoalText()` (`js/ui.js:15`) says `All gear owned - clear the yard!`** when the catalog
  is bought out, which is wrong from stage 2 onwards today and worse from stage 3. Change it to
  name the current area: `All gear owned - clear the <area>!`.

Copy that changes, all in `js/core.js`:

- `updateGateSign()`: the sign label stays `next.name`; add the fee plate from 1.4.
- `completeStage()`: `stage-next-hint` becomes `The gate to the north is open - SALT PAN
  awaits.` when the fee is 0, and `The gate to the north needs a $12,000 site fee. Pay it at
  the gate.` when it is not.
- `showFinalPanel()`: unchanged, but it now fires only after GLASS FLATS.
- `showStageIntro()`: unchanged; the `New sand, new price: $X per kg` line already carries the
  new area's value.

### 2.6 The exact `js/core.js` edits

1. Two `STAGES` entries appended, with `entryFee: 12000` and `entryFee: 22000`, and `fieldGen:
   5` and `fieldGen: 6` (a new value, so no old save's field data is restored into them).
2. After `stageUnlocked()` (`js/core.js:453`): `stageEntryFee(stage)` returning
   `stage.entryFee || 0`, and `gateFeeDue()` returning true when `state.stageComplete`, the next
   stage exists, it is unlocked, its fee is over 0, and the gate is shut.
3. `loadStage()` (`js/core.js:863`): the barrier line becomes fee-aware, and the palette block
   also calls `sandView.setCrust(...)` and sets `uSparkle`.
4. `openGate()` / `closeGate()`: replace the two `gateArrow.visible` writes with one
   `syncGateArrow()` that reads `state.stageComplete`, so the arrow still points at a gate that
   needs paying.
5. `completeStage()`: the barrier decision above, and the `stage-next-hint` copy.
6. `animate()` (`js/core.js:1080`): one prompt branch, placed **before** the `full` branch so a
   full bag never hides the fee prompt, and one touch-button branch for `ENTER`.
7. The `E` handler (`js/core.js:529`): one `else if (gateFeeDue()) payGateFee();` after the
   hopper branch.
8. `payGateFee()` and `gateFeePromptHtml()`, and the debug hooks in 5.3.

---

## 3. Contract hooks

### 3.1 What exists today

`CONTRACTS` (`js/world.js:1540`) is one global list of three, `clear-20`, `clear-50`,
`clear-120`, and the board at `(-5, 16.6)` is built once in `makeLotProps()` (`js/world.js`),
so it already stands in every area. Progress is `state.totalRemoved - baseline` taken at accept
time, one contract at a time, strictly in order, cash only, and the state lives under its own
`contracts.v1` key with its own sanitizer and wipe wrapper.

### 3.2 What the new areas add

Two lists, both **open in any order** (all three visible and acceptable at once), and one of
them pays **XP as well as cash**. Everything else is the same machinery.

**SALT PAN** (`anyOrder: true`, cash):

| id | name | goal | reward | against the area's own sand value |
|---|---|---|---|---|
| `pan-crust` | Crust Run | 600 kg | $2,100 | 1.59x ($1,320) |
| `pan-brine` | Brine Haul | 1,400 kg | $4,600 | 1.49x ($3,080) |
| `pan-weigh` | Weighbridge Ticket | 2,600 kg | $9,400 | 1.64x ($5,720) |

**GLASS FLATS** (`anyOrder: true`, cash and XP):

| id | name | goal | reward | XP |
|---|---|---|---|---|
| `glass-fused` | Fused Run | 800 kg | $1,900 | 900 |
| `glass-sheet` | Sheet Haul | 2,000 kg | $4,400 | 2,600 |
| `glass-kiln` | Kiln Order | 3,600 kg | $7,600 | 5,000 |

The ratios are the same 1.5x to 1.9x the yard already uses ($30 for 20 kg of $1.00 sand is
1.5x), so the board stays worth walking to without becoming the main income. The XP is what
matters in the last area: 8,500 XP is about 2.8 levels at level 30, so roughly three skill
points, which at that point in the game is the only upgrade left to buy.

### 3.3 How it differs from `clear-20` in the yard, in one line each

1. **Order.** The yard's three are sequential: only the next one is acceptable. The new areas'
   three are all acceptable at once, so the player picks the size that matches how long they
   want to dig.
2. **Reward shape.** The yard pays cash. The salt pan pays cash at the area's own scale. The
   glass flats pay cash **and XP**, because by then cash has stopped mattering.
3. **Size.** The yard's biggest is 120 kg of a 7,965 kg area, 1.5%. The salt pan's biggest is
   2,600 kg of 9,486, 27%. They are meant to be a real session's work, not a nudge.

### 3.4 The data and the code, all in `js/world.js`

- `STAGE_CONTRACTS = { saltpan: [...], glassflat: [...] }`, each entry
  `{ id, name, goalKg, reward, rewardXp, anyOrder }`.
- `contractList()` returns `STAGE_CONTRACTS[currentStage.id] || CONTRACTS`, and `contractKey()`
  returns the stage id or `'legacy'`. The yard and the wadi keep the legacy list and its
  existing progress, untouched, which is why this adds content without editing either.
- `contractState.completed` becomes an object keyed by `contractKey()`. `sanitizeContracts()`
  (`js/world.js:1579`) already exists to repair this blob, and it accepts the old shape with one
  line: a numeric `completed` becomes `{ legacy: n }`. No `SAVE_VERSION` change, no new key,
  because `contracts.v1` is not the main save.
- `contractNext()` / the `available` predicate in `renderContracts()` read `anyOrder` to make
  all three acceptable when it is true.
- `claimContract()` calls `addXp(c.rewardXp)` when present, and `renderContracts()` prints the
  XP on the row and on the button: `CLAIM $7,600 + 5,000 XP`.
- The wipe wrapper already clears `contracts.v1`, so the new shape needs nothing there.

No collider, no new panel, no new key, no new sound.

---

## 4. Progression numbers

### 4.1 The model

Four lines, all of them from the build, not from taste:

```
cycle        = bagCapacity / toolRate + 12 s        (12 s is the build's own walk+sell overhead,
                                                     js/core.js ECONOMY comment)
kg/min       = 60 * bagCapacity / cycle
minutes      = kg_to_clear / kg/min
kg_to_clear  = 0.95 * (coreStart / plotStart) * totalSandKg      (95% gate, core-only progress)
```

The last line is the important one, and it is not obvious from the code. `computeProgress()`
(`js/core.js:829`) measures **core volume only**: cells thicker than 0.3 m at build, so the thin
ambient cover never counts. `kgPerM3` is `totalSandKg / plotStart` (`js/core.js:873`). So:

```
kg_to_clear = 0.95 * coreStart * kgPerM3 = 0.95 * (coreStart / plotStart) * totalSandKg
```

Which means **`totalSandKg` is a linear dial on how long an area takes**, and the mound layout
sets the ratio. Turn the dial, not the mounds.

### 4.2 The anchors, measured on this build

I rebuilt `buildField()` and `settleAll()` (`js/sand.js:258`, `js/sand.js:211`) outside the
browser, with each stage's own seeds, to read `plotStart`, `coreStart` and the ratio. These are
the figures the shipped build must be checked against: if `__DS.fieldStats()` on the current
main does not match the yard and wadi rows within a few percent, my replica is off and the two
new rows below have to be recomputed before they are trusted.

| Stage | plotStart | coreStart | ratio | kgPerM3 | kg to clear |
|---|---|---|---|---|---|
| SAND YARD | 1,199 m3 | 762 m3 | 0.635 | 11.01 | **7,965 kg** |
| DARK WADI | 2,257 m3 | 1,652 m3 | 0.732 | 8.42 | **13,211 kg** |

Caveat, and it is a real one: the in-game `settleAll(80)` stops after 600 ms of wall clock
(`js/sand.js:215`), so a slow device can leave a little more sand standing than my replica does.
The ratios above are therefore good to a few percent, not exact. **Confirm them before tuning**
with the debug hooks in 5.3 and correct `totalSandKg` if they differ. The formula is exact
either way; only the ratio needs measuring.

### 4.3 The two new areas

Both layouts are mine, so their ratios are derived from my layout and must be re-measured after
it is built. That is why `totalSandKg` is set from the ratio rather than guessed.

| Stage | Mounds | h / range / sigma / cover | plotStart | coreStart | ratio | totalSandKg | kg to clear |
|---|---|---|---|---|---|---|---|
| SALT PAN | 13, two per zone plus one extra near the lot | 1.4 / 0.5 / 3.8 / 0.10 | 2,095 m3 | 1,423 m3 | 0.679 | **14,700** | **9,486 kg** |
| GLASS FLATS | 14, two per zone plus two near the lot | 3.4 / 1.3 / 2.4 / 0.14 | 2,302 m3 | 1,700 m3 | 0.738 | **15,700** | **11,015 kg** |

The exact mound coordinates, so the ratio lands where the table says (x, z pairs; the two new
areas' layouts are new data in `js/core.js`):

- SALT PAN: `[-26,-16], [-16,-20], [-4,-16], [4,-24], [16,-18], [24,-24], [-22,-4], [-12,-6],
  [0,-4], [-6,1], [7,1], [12,-6], [22,-4]`, `seed 24601`, `moundSeed 515`.
- GLASS FLATS: `[-24,-18], [-14,-22], [-6,-18], [2,-26], [14,-18], [24,-22], [-22,-4], [-12,-8],
  [-2,-6], [8,-6], [-6,1], [7,1], [14,-8], [24,-4]`, `seed 31415`, `moundSeed 2718`.

Two mounds per zone keeps the zone signs honest, and the near-lot pair keeps the build's own
rule that the player can dig within seconds of spawn (`js/core.js:392`).

### 4.4 The four areas, and the two-hour arithmetic

Rates are the catalog's own numbers (`js/shop.js:29`), driven through the model with a
cheapest-next buying rule and no skill points spent.

| Area | sellPrice | kg to clear | tool + bag assumed | kg/min | minutes | level at exit |
|---|---|---|---|---|---|---|
| SAND YARD | $1.00 | 7,965 | spoon to excavator | 211 avg | **37.8** | 15 |
| DARK WADI | $1.50 | 13,211 | excavator + vault cart | 410 | **32.2** | 25 |
| SALT PAN | $2.20 | 9,486 | excavator + vault cart | 412 | **23.0** | 30 |
| GLASS FLATS | $3.00 | 11,015 | excavator + vault cart | 412 | **26.7** | 35 |
| | | 41,677 kg | | | **119.7 min** | |

The work for the flat rows, so anyone can redo it:

```
excavator 11.0 kg/s + vault cart 220 kg:  220 / 11.0 = 20.0 s dig + 12 s = 32.0 s cycle
                                         60 * 220 / 32.0 = 412.5 kg/min
salt pan:    9,486 / 412.5 = 23.0 min
glass flats: 11,015 / 412.5 = 26.7 min
```

In that table the two new `sellPrice` values and the two gate fees are **GUESS**; every other
figure is derived from the build. Section 4.7 lists the whole set.

And the first minute, as a check that the model matches the build's own stated pacing:

```
spoon 0.5 kg/s + spoonful 0.5 kg: 1.0 s dig + 12 s = 13.0 s cycle -> 2.3 kg/min
Small Bag costs $2 -> about 0.9 min of digging. The ECONOMY comment in js/core.js says the
first upgrade should land inside 1-2 minutes. It does.
```

**What each area is worth per minute.** This is why the two new areas pay more per kilo even
though digging is the same speed:

| Area | $/min at the top tier |
|---|---|
| SAND YARD | $412 |
| DARK WADI | $619 |
| SALT PAN | $907 |
| GLASS FLATS | $1,238 |

Income rises threefold across the game while kg/min stays flat. That is the whole reason to
cross a gate.

**Wall clock vs dig time.** 119.7 minutes is dig plus walk plus sell, with no treasure hunting,
no shop reading, no stage cards and no storm watching. A real player adds roughly 10 to 15
percent, so expect **135 to 140 minutes**, inside `PLAN.md`'s "at least 2 hours" with margin.
If it needs to be tighter, cut GLASS FLATS' `totalSandKg` by 20% and re-measure; nothing else
moves.

### 4.5 Dig rate per area

The dig rate is the tool's, not the area's: `dig()` reads `TOOLS[state.tool].rate` and nothing
else (`js/core.js:703`), so both new areas dig at exactly the rate the player carries in. That
is deliberate for v1. A per-area rate would need a new stage field, a change in `dig()`, and a
HUD tool line that tells the truth about it.

If the areas ever need to feel heavier without more sand, the one-line lever is an optional
`digMult` on the stage entry, applied once in `dig()` as
`tool.rate * (currentStage.digMult || 1)`, defaulting to 1 so the yard and the wadi are
untouched. What it costs: `js/ui.js` prints `tool.name + ' / ' + tool.rate + ' kg/s'`, which
would then be a lie, so the HUD needs `rate x digMult` and a chip, and every number in 4.4 moves.
Not worth it in v1, and written down here so nobody adds it by accident either.

### 4.6 Three findings from the arithmetic, worth saying out loud

1. **The catalog is bought out at about minute 33**, inside the yard: the yard alone earns
   $8,570 and every tool and bag together cost $6,667. From then on the shop has nothing to
   sell. Areas 3 and 4 do not fix that, and this spec does not try to; if the user wants a
   longer ladder, that is a `js/shop.js` spec with new tiers and its own pacing pass.
2. **Money has no sink after that.** Lifetime income is $92,460 and the catalog takes $6,667.
   The two site fees ($34,000) are the only late sink this spec adds, and they are the reason
   the fees are that large rather than nominal.
3. **The skill tree carries the late goals.** 35 points max the tree (`js/skills.js`), and the
   player reaches level 35 by the end, so a point arrives every 3 to 5 minutes in the last two
   areas (level 30 needs 3,000 XP, which is 2,000 kg, which is 4.9 minutes at 412 kg/min). That
   is what keeps `PLAN.md`'s "a new goal every 3 to 7 minutes" true in the late game, not the
   shop. It also means a player who spends points finishes 20 to 30 percent sooner than the
   table above, which is margin, not a bug.

### 4.7 Every number that is a guess

| Number | Value | Why it is a guess |
|---|---|---|
| `sellPrice` salt pan | $2.20 | Chosen to keep $/min rising about 1.5x per area. No build evidence. |
| `sellPrice` glass flats | $3.00 | Same. The top of a curve nobody has played. |
| Gate fees | $12,000 and $22,000 | Sized against the worst-case balances in 2.4, not against play feel. |
| Treasure values | $2,400 and $3,600 per area, 12 each | Scaled from the wadi's $1,310 across 12 finds. |
| Completion bonuses | $900 + 700 XP, $1,600 + 1,200 XP | Scaled from the wadi's $350 + 300 XP. |
| Contract rewards | section 3.2 | Held to the yard's own 1.5x to 1.9x ratio, then rounded. |
| 12 s per sale | from `js/core.js` | The build's number, but it is an assumption about a real player's route. |
| 10 to 15% wall-clock overhead | | An allowance, not a measurement. |
| Mound seeds and heights | 4.3 | Mine. The ratios are derived from my layouts, not from a shipped build. |
| Treasure counts | 12 per area | Two per zone, so the zone signs stay meaningful. |
| No skill points spent in the baseline | | Real players spend them; this makes the table conservative. |

---

## 5. What a reviewer must see before either area merges

### 5.1 Pictures

1. **Six screenshots per area**, same camera (spawn, facing north, `?debug=1`): spawn, the
   ground at 3 m, the area's landmark, the gate from 10 m with the fee sign readable, the gate
   prompt, and the stage card on entry.
2. **One south-facing shot per area during `pass`**: clean dunes, no dust. Same proof the storm
   spec already asks for.
3. **One shot of the salt pan's white ground and one of the glass flats' dark ground, in the
   same session**, so the reviewer can see they are different worlds and not one palette shifted.
4. **One shot of the terminal panel open on the salt pan** (Kreet's check: white scene behind a
   72% dim). If the panel is hard to read, that is a blocker, not a note.

### 5.2 Behaviour

1. **Gate, both directions of the branch.** With `__DS.grant` short of the fee: the prompt shows
   the shortfall, `E` does nothing, no money moves, the barrier stays up, and the player cannot
   walk through the span. With enough money: the confirm appears, cancel changes nothing, accept
   deducts exactly once, the barrier drops, the stage card appears, and pressing `E` again after
   the transition does not deduct a second time.
2. **Save round trip.** Dig the salt pan to about 40%, save, reload, and the percentage, the
   money and the gate state come back identical to 0.1%. Then pay a fee, reload, and the fee is
   not charged again and the new area is where the player was.
3. **Wipe.** Reset the save: the player lands in the yard, both gates are shut, the fees are
   unpaid, and no new key appears in `localStorage`: `save.v2`, `save.v2.bak`, `skills.v1`,
   `contracts.v1` and the volume key, and nothing else.
4. **Colliders.** Walk into every prop in both areas: no pass-through, no invisible wall, no
   snag at a corner, and the salt stacks and the furnace cannot be walked into. Then aim at each
   prop and try to dig: `segmentBlocked()` (`js/core.js:668`) must refuse the dig, so no sand is
   taken out from under a structure.
5. **Fence and gate.** The full perimeter walk in both areas, as ART-DIRECTION section 9
   requires. The fence is shared, so this is a regression check, not new work.
6. **Treasures.** Each area's finds counter reads `0/12` on entry and increments; every treasure
   is reachable, and none sits where the sand is already thinner than its `revealDepth` (a find
   that collects itself on the first dig in the zone is a bug).
7. **Storm in each area.** `?debug=1&storm=fast&stormseed=7`, one full cycle: the wall reads as a
   wall from spawn, the south horizon stays clean, and the numbers do not move: dig 5 s and sell
   before `watch`, during `pass`, and after `clear`, and paste the three cash, XP, kg and time
   readings. They must be identical.
8. **Nothing regressed in the yard or the wadi.** Same camera as before the branch: draw calls,
   triangles, `plotStart`, `coreStart`, `kgPerM3`, and a 5 s dig. All identical. The crust
   uniform at 0 makes the ground pixel-identical, and that is the check that proves it.

### 5.3 Three debug hooks to add, so the numbers are measurable

The build already exposes `__DS` behind `?debug=1` (`js/core.js:1249`) with `fieldStartKg`,
`fieldVolumeKg`, `teleport`, `grant`, `digFor`, `rawDig` and `postInfo().fpsAvg`. Add:

```js
fieldStats: () => ({ plotStart: field.plotStart, coreStart: field.coreStart, kgPerM3 }),
progress:   () => Object.assign({}, cachedProgress),
gateInfo:   () => ({ fee: /* next stage's fee */, due: gateFeeDue(), open: gateOpen }),
```

and put `fps` on the existing `?debug=1` perf overlay (`initDebugOverlay()`, `js/world.js:151`),
which today prints draw calls and triangles but not frame rate, even though `fpsAvg` is already
computed in `animate()`. ART-DIRECTION section 6 asks a reviewer to read fps from the overlay,
so it has to be there.

### 5.4 Frame rate: what to measure and what passes

Procedure, the same one ART-DIRECTION section 6 and PHASE4-STORMS section 6 use, so the numbers
are comparable: desktop Chrome at 1280 x 720, warm cache, 30 s idle first. Stand at spawn facing
north, read the overlay for 60 s, then dig continuously at the nearest mound for 60 s, then run a
full storm with `?storm=fast&stormseed=7`. Repeat on the mobile target at 800 x 450 and
1080 x 607 with bloom off (the two CrazyGames iframe sizes).

| Metric | Pass condition |
|---|---|
| Median frame time | 16.6 ms or better (60 fps) |
| 95th percentile | 22 ms desktop, 33 ms mobile |
| Worst single frame | under 100 ms |
| Worst frame at area entry | measured and reported, not capped: `loadStage()` rebuilds the field and runs `settleAll(80)`, which can take up to 600 ms today (`js/sand.js:215`) and is hidden behind the stage card. That is pre-existing, so this work must not make it worse by more than the props it adds. |
| Draw calls | no regression against the branch point, at most 10% more, same camera |
| Triangles | same rule |
| Draw calls during `pass` | at most 3 more than idle in the same area |
| Live particles | 480 at rest, 640 or fewer during `pass` |
| Transparent meshes | 8 or fewer in the whole scene |
| Canvas textures | 24 or fewer, each drawn once at boot (this work takes it to about 20) |
| Texture memory | 40 MB or less |
| Per-frame allocations | none new in `animate()` |
| HUD DOM writes | only when a displayed value changes |
| Heap delta across a full storm in each area | under 2 MB, and flat over three storms |

Report the raw numbers with the camera position and the commit, not a verdict. The branch point
figure to beat is whatever the branch was cut from; the pre-wave build measured 471 draw calls
and 302,160 triangles at idle on the lot, which is why the budget is relative and not an absolute
cap.

### 5.5 The repo rules that also apply

Five-line PR report per PR (branch, last commit, files changed, verification evidence, CI
status), one open PR per agent, green CI and an acceptance review before merge, no emoji in the
UI, no new files under `vendor/`, no new dependency, no build step.

---

## 6. File ownership and build order

| Piece | File | Owner |
|---|---|---|
| `STAGES` entries 3 and 4, `entryFee`, `stageEntryFee()`, `gateFeeDue()`, `payGateFee()`, the prompt branch, the `E` branch, `syncGateArrow()`, `completeStage()` copy, `sandView.setCrust()` call, debug hooks | `js/core.js` | Dave |
| `SAND_TYPES` additions, `STAGE_ZONES`, the treasure tables, both prop sets, `gateFeeSign` mesh, `STAGE_CONTRACTS`, per-stage contract key and any-order rendering, XP on claim | `js/world.js` | Hero |
| `crustTexture()`, `glassTexture()`, `uCrust` / `uCrustK`, `setCrust()`, `uSparkle` per stage | `js/sand.js` | Hero |
| `nextGoalText()` area name | `js/ui.js` | Dave |
| Nothing | `js/shop.js`, `js/skills.js`, `index.html`, `js/save.js` | Kreet, Brain: readers only |

Three PRs, in this order, because each one is verifiable on its own:

1. **Hero, `js/sand.js`.** The overlay and the two textures, with both new stages still absent.
   Verifiable alone: the yard and the wadi are pixel-identical at `uCrustK = 0`, and the two
   textures appear in the boot budget. This is the risky change (a shader), so it lands first and
   alone.
2. **Hero, `js/world.js`.** Props, zones, treasures, gate dressing, contract lists. Verifiable
   with the stage data hardcoded in a scratch branch or after PR 3; a screenshot with
   `buildDecorations({ id: 'saltpan', ... })` forced is enough for review.
3. **Dave, `js/core.js` and `js/ui.js`.** The stage entries, the fee gate, the copy, the debug
   hooks. This is the PR that makes the areas reachable, so it carries the full 5.1 and 5.2
   evidence.

---

## 7. Out of scope for v1

- Any new tool, bag or skill, and any change to the existing prices.
- Re-entering a cleared area. The save stores one field (`saveGame()`, `js/save.js:78`), so
  going back would lose that area's dig state. If it is ever wanted it needs its own spec.
- A per-kg sand value, or any sand-type multiplier on the sell price.
- Stamina, sprint cost, or any input restriction.
- The reference game's voluntary storm replay, and any XP multiplier for it.
- A second tone map, a second sRGB encode, transparency on glass, or a new dynamic light.
- Rain, night, or a second weather type.
- Any change to the storm's timings, floors or geometry.
- A shop ladder extension. It is the right next spec (section 4.6), but it is a different one.
- Portrait mobile layout.

---

## 8. Open questions for the user

1. **Site fees: keep them, or open the gate on the clear alone?** Fees give the late game a
   money sink and a goal (section 2.4); they also mean the last two areas are partly locked
   behind a grind of cash that the earlier areas already pay for. No save change either way.
2. **The world percentage will halve on existing saves** (section 2.5). Accept, or change the
   figure to count cleared stages?
3. **The shop is empty after minute 33** (section 4.6). Do we extend the catalog in a later
   spec, or is the skill tree enough for the last hour? This is the biggest pacing question in
   this document and it is not answered here.
4. **Are SALT PAN and GLASS FLATS the right names?** They are plain, industrial and ours, in
   the same two-word shape as SAND YARD and DARK WADI, but they are easy to change now and
   expensive later (treasure ids, zone ids and save data carry the stage ids, not the names).
5. **Twelve finds per area, or fewer?** Twelve keeps two per zone and makes the HUD counter
   meaningful; it is also 24 new treasure entries to place and check.
