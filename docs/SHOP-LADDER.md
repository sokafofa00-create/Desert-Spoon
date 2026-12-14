# Desert Spoon - Shop ladder extension: twelve tiers across four areas (v1)

Design and build specification for the shop ladder after the Mini Excavator and the Vault Cart.
Written to be built, tested and reviewed. Every number is either read from the build at
`c584284` or marked **GUESS**.

Read with: `docs/ECONOMY-PACING.md` (the measurement this fixes), `docs/STAGES-3-4.md` (the four
areas, the site fees, the progression model), `PLAN.md` (the two-hour goal and the 1-2 / 3-7
minute pacing target), `js/shop.js`, `js/core.js`, `js/skills.js`, `js/ui.js`, `js/save.js`,
`tests/data.test.js`.

This document changes no code. It is the spec the PRs implement.

Audience: Kreet (`js/shop.js`), Dave (`js/core.js`, `js/ui.js`), Muse reviews and merges. Brain
(`js/skills.js`) and Hero (`js/world.js`, `js/sand.js`) are readers here.

---

## 0. Scope

Twelve new catalog tiers, appended to the two existing ladders, gated by the area the player has
reached. No new mechanic, no new currency, no new skill, no new sound, no new geometry, no change
to the main save format, and no change to the storm, the field, or the dig loop.

Three companion numbers are part of the same outcome and are called out where they appear, because
the ladder does not work without them:

1. `entryFee` on the salt pan and the glass flats drops from `12000` / `22000` to `4000` / `7000`
   (section 3). Two constants in `js/core.js`.
2. `totalSandKg` on the wadi, the salt pan and the glass flats rises to `24300` / `22900` /
   `28900` (section 4.3), because the ladder makes every area faster. Three constants in
   `js/core.js`.
3. The salt pan's and the glass flats' contract goals scale by the same factor (section 4.3, one
   line at the end). `js/world.js`.

Out of scope, listed in section 7 so nobody builds it by accident: a new mechanic, a per-area dig
rate, automation, helpers, a fourth shop tab, re-entering a cleared area, a change to the skill
tree, and any new mesh or texture.

---

## 1. The gap in numbers

### 1.1 What the catalog costs today

`TOOLS` and `BAGS` (`js/shop.js:29` and `:39`), read at `c584284`:

| Catalog | Tiers | Paid tiers | Total price |
|---|---|---|---|
| Tools | 8 (Soup Spoon to Mini Excavator) | 7 | **$4,425** |
| Bags | 7 (Spoonful to Vault Cart) | 6 | **$2,242** |
| Both | 15 | 13 | **$6,667** |

In the order the HUD's `Next:` line walks them (cheapest unowned first, `nextGoalText()`,
`js/ui.js:15`): 2, 10, 20, 45, 70, 110, 200, 240, 520, 550, 1,100, 1,400, 2,400.

### 1.2 What the player earns

Sand is the only repeatable income: every kilo dug is sold, because the bag has to be empty to keep
digging (`dig()` returns early on a full bag, `js/core.js:815`). So an area's sand income is fixed
at `kg_to_clear x sellPrice`, and the one-off payments are the treasures, the completion bonus,
the contracts and the level-up bonus (`addXp()`, `js/skills.js:339`, pays `10 x newLevel`).

| Area | kg to clear | $/kg | Sand | Treasures | Completion | Contracts | Level-ups | Total |
|---|---|---|---|---|---|---|---|---|
| SAND YARD | 7,965 | $1.00 | $7,965 | $405 | $200 | $345 | $1,350 | **$10,265** |
| DARK WADI | 13,211 | $1.50 | $19,817 | $1,310 | $350 | $0 | $1,890 | **$23,367** |
| SALT PAN | 9,486 | $2.20 | $20,869 | $2,400 | $900 | $16,100 | $1,710 | **$41,979** |
| GLASS FLATS | 11,015 | $3.00 | $33,045 | $3,600 | $1,600 | $13,900 | $1,700 | **$53,845** |
| Total | 41,677 | | $81,696 | $7,715 | $3,050 | $30,345 | $6,650 | **$129,456** |

`kg to clear` is the 95% figure from `docs/STAGES-3-4.md` section 4.2 and 4.3, which is
`0.95 x (coreStart / plotStart) x totalSandKg`, not a guess. The treasure totals and the completion
bonuses are the stage data in `js/core.js` plus the two lists in `js/world.js` (`STAGE_TREASURES`).
The contract rewards are `CONTRACTS` (`js/world.js:1874`) and `STAGE_CONTRACTS` (`:1882`). The
level-ups are `10 x level` for levels 2 to 36, which is where the model lands; the sum is $6,650.

### 1.3 The hole

| Line | Arithmetic | Result |
|---|---|---|
| Lifetime income, all four areas, all contracts and treasures | section 1.2 | $129,456 |
| Less every tool and bag in the catalog | section 1.1 | $6,667 |
| Less the two site fees | $12,000 + $22,000 | $34,000 |
| **Money with nothing left to spend it on** | | **$88,789** |

And it is not only a pile of cash at the end. The shop is empty far earlier than the game ends:
`docs/ECONOMY-PACING.md` measured the catalog bought out at 28.0 minutes with contracts, 32.7
without, against a yard that runs 37.8 minutes and three areas still to come. The same model run
here puts the last purchase at **26.7 minutes** and the final gate at 116.8 minutes, so **90
minutes of the game has an empty shop**.

The model behind every table in this document is four lines, all of them from the build:

```
cycle        = bagCapacity / toolRate + 12 s          (12 s is the walk-and-sell overhead
                                                       already documented in js/core.js ECONOMY)
kg/min       = 60 * bagCapacity / cycle
minutes      = kg_to_clear / kg/min
kg_to_clear  = 0.95 * (coreStart / plotStart) * totalSandKg
```

Run against the current catalog it reproduces the measured table in `docs/ECONOMY-PACING.md`:
Small Bag 0.87 min (measured 0.9), Garden Trowel 1.60 (1.6), Medium Bag 2.17 (2.2), Dune Shovel
3.07 (3.1), Wide Scoop 4.05 (4.7), Deep Spade 6.00 (6.9), Expedition Shovel 9.04 (9.9), Camel
Saddlebag 11.92 (12.8), Golden Spoon 16.08 (16.9), Vault Cart 20.48 (21.8), Mini Excavator 26.68
(28.0). It is about 5% optimistic against the measurement, which is the margin to remember when
reading section 4.

### 1.4 Why re-pricing the thirteen does not fix it

`docs/STAGES-3-4.md` section 4.6 already answered this: the yard alone earns $10,265 and the whole
catalog costs $6,667, so the catalog is bought out inside the first area. Raising the thirteen
prices only stretches the same thirteen purchases across a longer opening and makes the last hour
worse. The catalog needs more rungs, and the rungs have to be spread across the four areas so the
player meets them where the income is.

### 1.5 What a tier can actually change

This is the constraint that shapes the whole ladder, and it is worth stating plainly because the
current catalog overstates it. `dig()` and `aimField()` (`js/core.js:742`, `:815`) read exactly
four fields off the equipped tool and bag:

| Field | Read at | What it does |
|---|---|---|
| `rate` (kg/s) | `dig()`, `js/core.js:829` | kilos removed per second |
| `radius` (m) | `dig()` -> `field.dig(x, z, r, vol, ...)`, `js/sand.js:99` | how wide the scoop spreads the same kilos |
| `reach` (m) | `aimField()`, `js/core.js:746` | how far away you can stand and still dig |
| `capacity` (kg) | `bagCapacity()`, `js/skills.js:334` | kilos per trip to the hopper |

The `special` field (`'wide'`, `'deep'`, `'treasure'`, `'heavy'`) is **read nowhere**. A grep over
every script finds it only in the two catalog literals. It is a label, and the shop's description
text is the only thing that carries it. That is the trap this ladder must not fall into: a tier
whose only difference is `desc` and `special` is a bigger number on a label, and there are already
four of them in the build.

So every new tier in this spec moves at least one of the four fields, and the shop row's own
`ds-compare` line (already built, `renderShop()`, `js/shop.js:412`) shows the before and after for
exactly those four. A reviewer can see the effect in the shop without trusting the description.

Two consequences worth knowing before reading the table:

1. **Radius does not add kilos.** `field.dig()` spreads the requested volume over the bowl with
   weight `(1 - d2/r2)^2` and caps each cell at `r * 0.55` (`js/sand.js:120`). A wider radius digs
   the same kilos over a wider, shallower bowl. The player feels it as "the pile flattens" instead
   of "I am making a hole", and it exposes buried treasures sooner, because `checkTreasures()`
   (`js/core.js:854`) collects a find within `tool.radius + 1.2` metres.
2. **Radius can cost kilos on thin ground.** If the bowl's cells run out of sand, `field.dig()`
   returns less than the requested volume and the tool digs below its `rate`. The salt pan's cover
   is 0.10 m and its ridges are 1.4 to 1.9 m tall (`STAGES` entry `saltpan`), so a 4.2 m bowl there
   is a real risk of digging under rate. Section 5.3 makes that a measurement, not a guess.

---

## 2. The ladder

### 2.1 The rules it has to obey

Four rules, three of them already enforced by a test:

1. **`tests/data.test.js` reads the catalogs out of the source and asserts** unique ids, a free
   starter tier, and that `rate` (tools) or `capacity` (bags) and `price` both rise strictly from
   tier to tier. New tiers are appended at the end of each object, so they must be the fastest and
   the most expensive in their catalog.
2. **Prices rise within a catalog, and area bands do not overlap.** That keeps the HUD honest:
   `nextGoalText()` shows the cheapest unowned tier, and `lockReason()` (`js/shop.js:57`) refuses a
   tier whose predecessor in the same catalog is unowned. If prices rise per catalog and the
   player buys in price order, the previous tier is always owned, so the goal on the HUD is always
   buyable. Add the area gate (rule 3) and the same holds only if the bands are ordered by area,
   which is why they are.
3. **A tier unlocks when the player has reached its area.** `state.stageId` and
   `state.stagesCleared` are already saved and already validated against `STAGES`
   (`validateSave()`, `js/save.js:44`), so the gate is a derived check with no new save field:
   the area is reached when it is the current stage or already cleared. A player who skipped a
   tier can still buy it later, from any later area, so the gate never strands a purchase.
4. **No new state.** Nothing about the ladder is stored. Owned ids already live in
   `state.ownedTools` and `state.ownedBags`, and `validateSave()` keeps any id that is a key of
   `TOOLS` or `BAGS`, so new ids persist with no migration (section 6).

### 2.2 The twelve tiers

`price` is the model's tuned value at today's sand (section 4). The last column is the price after
the sand dial in section 4.3 is applied, which is the value to ship if that dial ships.

| # | id | Name | Kind | Unlocks in | Effect | rate / cap | radius | reach | Price | x k |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `barrow` | Two-Wheel Barrow | bag | SAND YARD | +23% per trip | 220 -> 270 kg | | | $1,900 | $1,900 |
| 2 | `yardScraper` | Yard Scraper | tool | SAND YARD | +11% rate, +17% bowl | 11.0 -> 12.2 | 2.4 -> 2.8 | 6.8 | $2,600 | $2,600 |
| 3 | `framePack` | Frame Pack | bag | DARK WADI | +19% per trip | 270 -> 320 kg | | | $3,800 | $4,800 |
| 4 | `channelCutter` | Channel Cutter | tool | DARK WADI | +10% rate, narrow shaft | 12.2 -> 13.4 | 2.8 -> 2.0 | 6.8 -> 7.4 | $4,600 | $5,800 |
| 5 | `haulFrame` | Haul Frame | bag | DARK WADI | +19% per trip | 320 -> 380 kg | | | $6,000 | $7,600 |
| 6 | `crustBreaker` | Crust Breaker | tool | SALT PAN | +10% rate, wide bowl | 13.4 -> 14.8 | 2.0 -> 3.6 | 7.4 -> 7.6 | $7,000 | $10,900 |
| 7 | `weighBin` | Weighbridge Bin | bag | SALT PAN | +16% per trip | 380 -> 440 kg | | | $8,500 | $13,300 |
| 8 | `beltScoop` | Belt Scoop | tool | SALT PAN | +9% rate, wider bowl | 14.8 -> 16.2 | 3.6 -> 4.2 | 7.6 | $10,000 | $15,600 |
| 9 | `shardHook` | Shard Hook | tool | GLASS FLATS | +9% rate, narrow slot, +1.4 m reach | 16.2 -> 17.6 | 4.2 -> 2.0 | 7.6 -> 9.0 | $13,000 | $24,600 |
| 10 | `furnaceBin` | Furnace Bin | bag | GLASS FLATS | +16% per trip | 440 -> 510 kg | | | $14,500 | $27,400 |
| 11 | `kilnScoop` | Kiln Scoop | tool | GLASS FLATS | +9% rate, +0.8 m reach | 17.6 -> 19.2 | 2.0 -> 2.4 | 9.0 -> 9.8 | $16,000 | $30,200 |
| 12 | `slagCart` | Slag Cart | bag | GLASS FLATS | +16% per trip | 510 -> 590 kg | | | $18,000 | $34,000 |

Total: **$105,900** at today's sand, $178,700 after the sand dial. Twelve tiers, six tools and six
bags. Prices rise within each catalog (tools 2,600 / 4,600 / 7,000 / 10,000 / 13,000 / 16,000, bags
1,900 / 3,800 / 6,000 / 8,500 / 14,500 / 18,000) and the area bands do not overlap (yard
$1,900-$2,600, wadi $3,800-$6,000, salt pan $7,000-$10,000, glass flats $13,000-$18,000).

The re-tune at the end of section 4.2 moves four of these prices, because the model's first pass
leaves two gaps over 7 minutes. That table wins over this one; the effects, ids and names here do
not change.

Every id is new, in lowerCamelCase like the existing ones, and every name is ours. Nothing is
copied from another game. Icons reuse the existing inline SVGs in `ICONS` (`js/shop.js:5`): `cart`,
`pack`, `sack` for the bags, `rake`, `spade`, `scoop`, `shovel` for the tools. No new SVG, no new
mesh: every new tool sets `model` to an existing model (`'shovel'` or `'spoon'`) with a
`modelScale` between 1.05 and 1.4, exactly as `wideScoop`, `deepSpade`, `expedition` and
`excavator` already share `model: 'shovel'`. That is what keeps the draw call count flat.

### 2.3 Why each area gets the axis it gets

The axis is chosen from the area's own terrain data in `STAGES`, so the upgrade answers the ground
the player is standing on. This is the difference between a ladder and a list of numbers.

| Area | Terrain in `STAGES` | Axis | Why it reads |
|---|---|---|---|
| SAND YARD | 11 mounds, `moundHMin 2.4`, `sigma 2.2` | per-trip capacity | The yard is a walk: 32 m to the hopper from the back mounds. Fewer trips is the felt win. |
| DARK WADI | 12 mounds, `moundHMin 3.0`, `sigma 2.6`, two walls with a channel | rate, with a narrow bowl | The wadi is walls you stand in front of. Bite beats width. The Channel Cutter trades 29% of the bowl for reach and rate. |
| SALT PAN | 13 mounds, `moundHMin 1.4`, `sigma 3.8`, cover 0.10 | bowl width | The pan is one low continuous crust (1,912 m2 of core). A wide bowl takes a whole ridge face at once, which is what the pan asks for. |
| GLASS FLATS | 14 mounds, `moundHMin 3.4`, `sigma 2.4`, glass sheets you walk over | reach, with a narrow bowl | The flats are narrow slots between sheets. Reach lets you work a slot from the rim instead of climbing into it, and the narrow bowl keeps you from wasting the rate on the thin cover. |

### 2.4 What each tier does not change

Shared by all twelve, and each one is a reviewer check because each is a way the ladder could
quietly become a different game:

- It does not change `sellPrice`. The price per kilo stays the stage's `sellPrice` (`js/shop.js:73`),
  so a tier raises income per minute only through kilos per minute.
- It does not change `totalSandKg`, `kgPerM3`, the 95% completion gate, the treasures, the
  contracts, the storm clock, the skill tree, or the save.
- It does not change the bag-fill rule: `dig()` still stops on a full bag, `sellLoad()` still pays
  the stage price, and `equipBag()` still auto-sells the excess when a smaller bag is equipped.
- It does not add a mechanic. No auto-sell, no carry-while-digging, no helper, no passive income.

Per tier, the non-change that matters most:

| Tier | Also does not change |
|---|---|
| `barrow`, `framePack`, `haulFrame`, `weighBin`, `furnaceBin`, `slagCart` | The dig rate. A bigger bag is the same bite, fewer walks. The fill time rises with capacity, so `kg/min` rises less than the capacity step suggests: `220 -> 270` is `+23%` capacity and `+8%` throughput at 11 kg/s. |
| `yardScraper`, `channelCutter`, `beltScoop`, `kilnScoop` | The bowl's shape beyond the radius column, and the fill time. |
| `channelCutter`, `shardHook` | Kilos per second per unit of bowl. Narrowing the bowl does not slow the rate; it makes a deeper, smaller hole, which is what the wadi channel and the flats' slots want. |
| `crustBreaker`, `beltScoop` | Kilos per second. The bowl widens and the rate rises only 9-10%. On the pan's thin cover the wide bowl can return less than the rate (section 1.5), which is why the rate step is there: the two together must still beat the previous tier's kg/min on the pan's own ground. |

### 2.5 How a test measures each tier

`__DS` is already exposed behind `?debug=1` (`js/core.js:1393`) with `digFor(sec)`, `rawDig(x, z,
r, volKg)`, `aim()`, `depthAt(x, z)`, `fieldStats()`, `moundKg(i)`, `state`, `buy(id)` and
`grant(n)`. Four recipes cover the four axes, and each is a number a test can assert on:

| Axis | Recipe | What to assert |
|---|---|---|
| `rate` | Teleport to a mound centre, `__DS.digFor(5)`, read `__DS.state.loadKg` | kg/s within 3% of the tier's `rate` on deep sand. The rate is the only thing that moved if the bowl is deep enough. |
| `capacity` | `__DS.buy(id)`, then `__DS.digFor(n)` until the bag is full | the fill time equals `capacity / rate`, and the trip count for 1,000 kg equals `1000 / capacity` rounded up. |
| `radius` | `__DS.rawDig(x, z, r, 20)` at a fixed spot, then `__DS.depthAt` at the centre and at `r`, `r/2` | the centre drop falls as `r` rises, and the bowl's outer edge is where the radius says. A radius tier must show a flatter, wider bowl at the same kilos. |
| `reach` | Stand 8.0 m from a mound face and call `__DS.aim()` | non-null after the reach tier, null before it. |

A pure-function test is better than a browser test where it can be had. `tests/save.test.js`
already loads `js/save.js` in a `node:vm` sandbox; the same trick loads `js/shop.js` far enough to
reach `TOOLS`, `BAGS`, `prevTierId()` and `lockReason()`, so the ladder rules below can be asserted
in CI with no browser:

1. Every catalog's `price` and `rate`/`capacity` rise strictly (the existing test).
2. Every new tier declares `area` and the areas appear in `STAGES` order.
3. No two areas' price bands overlap, and the bands are ordered by area.
4. Over every prefix of the price-ordered ladder, the cheapest unowned tier is buyable: its
   predecessor is owned and its area is reached. This is the property that keeps the HUD's `Next:`
   line honest, and it fails loudly if anyone inserts a tier in the wrong place.
5. The sum of each area's band and the sum of the whole ladder match the table in section 2.2 to
   within $100, so a stray edit to one price is caught.

---

## 3. Where the money sink goes

### 3.1 The fees as they stand

`docs/STAGES-3-4.md` section 2.1 sized the site fees at **$12,000** (salt pan) and **$22,000**
(glass flats), against the worst-case balance, deliberately, because they were the only late sink
the build had. That was true with an empty shop after minute 27. It stops being true the moment
the ladder exists: the fees and the ladder compete for the same dollars, and the fees are the
worse of the two, because a fee is a lump sum the player cannot choose to defer.

The numbers, with the fees at their current size and the ladder in place (model, section 4):

| Area | Income in the area | Fee due at its gate | Ladder band wanted | What actually happens |
|---|---|---|---|---|
| DARK WADI | $23,367 | $12,000 | ~$18,000 | The player spends, then has to stop buying and save for 8 to 15 minutes to reach the gate |
| SALT PAN | $41,979 | $22,000 | ~$34,000 | Same, worse: $22,000 is 18 minutes of the area's income at the ladder's rate |

That is a pacing hole in the shape of a cliff: the shop goes quiet before every gate, which is the
opposite of the 3-7 minute cadence. A model run with the current fees and a ladder sized to them
puts the wadi's last purchase at minute 51 and the gate at 59.7, an 8-minute stretch with nothing
to buy, and the salt pan's at 10.4 minutes.

### 3.2 Recommendation: the ladder is the sink, the fees become tolls

The ladder sits beside the fees and replaces them as the sink. The gate keeps its behaviour, its
prompt, its confirm dialog and its arithmetic; only the two numbers change:

| Stage | `entryFee` today | Recommended | Why this size |
|---|---|---|---|
| SALT PAN (`saltpan`) | 12000 | **4000** | About 3 minutes of the wadi's exit income at the ladder's rate ($1,300 to $1,500 per minute), so it is felt and never a grind. |
| GLASS FLATS (`glassflat`) | 22000 | **7000** | About 3 minutes of the salt pan's exit income at the ladder's rate ($2,300 to $2,600 per minute). |

Both are **GUESS** in the sense that no one has played them; both are sized from the model's
income rates, not from taste. The mechanic does not change: `stageEntryFee()`, `feeGatePending()`,
`gateFeeDue()`, `payGateFee()` and the prompt (`js/core.js:524` to `:562`) all read the constant,
so a smaller number needs no code change at all.

This is a change to a number the user has already seen in `docs/STAGES-3-4.md` section 8, open
question 1. It needs their yes. Section 3.4 covers the alternative if they want the big fees.

### 3.3 The late-game balance after both

Model at today's sand, ladder plus tolls (section 4's run):

| Point | Money in hand | Note |
|---|---|---|
| End of SAND YARD, after buying the two yard tiers | $1,635 | The yard's spare is spent, not carried |
| End of DARK WADI, after the $4,000 toll | $4,045 | Enough for the salt pan's first tier on arrival |
| End of SALT PAN, after the $7,000 toll | $13,709 | |
| End of GLASS FLATS, all twelve tiers owned | **$6,999** | Down from $88,741 today |

So the ladder plus the two tolls takes $88,789 of dead money down to about $7,000, and every
dollar of it arrives as a purchase the player chose. That is the whole point of the section: the
sink is now spread over 90 minutes of goals instead of sitting in one lump at two gates.

### 3.4 If the user keeps the $12,000 and $22,000 fees

It still works, and it costs the ladder four tiers and the cadence. The wadi and the salt pan each
have to fund a fee that eats 51% and 52% of their income, so their bands shrink to about $6,000 and
$12,000, which is one tier each at a 6 to 8 minute gap, and the glass flats then have to absorb
$68,000 in four tiers, which pushes the last two gaps past 7 minutes. The ladder becomes
yard 2, wadi 1, salt pan 1, glass flats 4: eight tiers, and the two areas that need the ladder most
get the least of it. That is the trade, stated plainly, for the user to choose.

---

## 4. Pacing

### 4.1 What the target is

`PLAN.md`: "first upgrade within 1-2 min; a new goal every 3-7 min", across the whole game, with
the whole game at two hours or more. `docs/ECONOMY-PACING.md` already shows the opening is dense,
not sparse (a purchase every 0.6 to 1.3 minutes for the first 7), so this spec's job is the tail:
no gap above 7 minutes, and a goal inside the first 2 minutes, which the Small Bag at $2 already
gives and nothing here touches.

### 4.2 The ladder against the target, area by area

Model output at today's sand, 12 s overhead, contracts taken, all twelve tiers bought, level 36 at
the end. `Gap` is the time since the previous purchase; the toll is counted as a goal because the
player is saving for it.

| Area | Minute | Purchase | Price | Gap |
|---|---|---|---|---|
| SAND YARD | 20.48 | Vault Cart (existing) | $1,400 | 4.40 |
| | 25.30 | Two-Wheel Barrow | $1,900 | 4.82 |
| | 31.70 | Mini Excavator (existing) | $2,400 | 6.40 |
| | 34.14 | Site fee (yard gate, $0) | | 2.44 |
| DARK WADI | 35.36 | Yard Scraper | $2,600 | 1.22 |
| | 39.91 | Frame Pack | $3,800 | 4.55 |
| | 45.64 | Channel Cutter | $4,600 | 5.73 |
| | 51.62 | Haul Frame | $6,000 | 5.98 |
| | 59.69 | **Toll to the salt pan** | $4,000 | **8.07** |
| SALT PAN | 61.04 | Crust Breaker | $7,000 | 1.35 |
| | 62.92 | Weighbridge Bin | $8,500 | 1.88 |
| | 64.31 | Belt Scoop | $10,000 | 1.39 |
| | 74.76 | **Toll to the glass flats** | $7,000 | **10.44** |
| GLASS FLATS | 75.41 | Shard Hook | $13,000 | 0.65 |
| | 77.88 | Furnace Bin | $14,500 | 2.47 |
| | 81.29 | Kiln Scoop | $16,000 | 3.41 |
| | 87.72 | Slag Cart | $18,000 | 6.43 |

Max gap **6.43** minutes among purchases, mean 2.67. Two gaps are over 7 minutes and both are the
toll stretches: the wadi at 8.07 and the salt pan at 10.44. Both come from the same cause, which is
that the player arrives in an area carrying money and buys its first two or three tiers in three
minutes, and then there is nothing until the toll.

**Fix before shipping, and it is a price change, not a new tier:** the salt pan's three tiers move
up to $9,000, $11,000 and $13,000 (band $33,000 against an income of $41,979 less the $7,000 toll),
which spreads them across the area, and the glass flats' four move to $14,000, $15,000, $16,500 and
$18,000 (band $63,500) to keep the last one inside the area. Both bands stay ordered and do not
overlap, so the `Next:` line stays honest, and the ladder total becomes $115,400, within 2% of the
$113,500 the four areas can actually spend. That closes both gaps to under 7 minutes and leaves the
end-of-game balance near zero; if the last tier still misses, trim it, not the band. The exact
values are **GUESS** and belong to the tuning step in section 5.2, PR 3, where the numbers are
measured on the real build rather than in this model.

### 4.3 The sand dial, because the ladder shortens every area

A ladder that raises kilos per minute shortens the areas it is bought in. Model at today's sand,
same ladder, same prices:

| Area | Minutes today | Minutes with the ladder | k to restore |
|---|---|---|---|
| SAND YARD | 33.6 | 34.1 | 1.0 (unchanged) |
| DARK WADI | 32.5 | 25.6 | **1.27** |
| SALT PAN | 23.5 | 15.1 | **1.56** |
| GLASS FLATS | 27.2 | 14.4 | **1.89** |
| Total | 116.8 | **89.1** | |

89 minutes of dig, walk and sell is about 100 minutes of wall clock with the 10 to 15% allowance
`docs/STAGES-3-4.md` section 4.4 uses. That is under `PLAN.md`'s two hours, so the ladder cannot
ship alone. `totalSandKg` is the linear dial the stages spec already documented (section 4.1:
`kg_to_clear = 0.95 * (coreStart / plotStart) * totalSandKg`), and it moves by the k column:

| Stage | `totalSandKg` today | Recommended | kg to clear | kgPerM3 |
|---|---|---|---|---|
| SAND YARD | 13200 | 13200 (unchanged) | 7,965 | 11.01 |
| DARK WADI | 19000 | **24300** | 16,910 | 10.76 |
| SALT PAN | 14700 | **22900** | 14,798 | 10.93 |
| GLASS FLATS | 15700 | **28900** | 20,267 | 12.56 |

With those three numbers the model lands at **117.2 minutes** and the per-area minutes return to
33.5 / 32.4 / 23.3 / 28.1. Three constants in `js/core.js`, no save change (`fieldGen` is what
invalidates saved terrain, and it does not move here, so a saved field keeps its heights and
`kgPerM3` is recomputed from `plotStart` on load, `js/save.js:100`).

Two knock-on effects of the dial, both arithmetic rather than taste:

1. **Prices scale with it.** The band is what the player can spend, which is income, which is
   `kg x $/kg`, so each area's band multiplies by its k. The `x k` column in section 2.2 is that
   product. Gaps in minutes are unchanged by the scaling in the first order, but not exactly: the
   base catalog ($6,667), the tolls and the level bonuses do not scale, so the re-tune in section
   4.2 is required rather than optional. A model run with the plain scaling lands at 117.2 minutes
   with $21,860 left at the end and the last glass tier unbought, which is the same "band too rich
   in the last area" problem the re-tune fixes.
2. **The salt pan's and the glass flats' contracts get easier.** `pan-weigh` at 2,600 kg is 27% of
   the salt pan's 9,486 kg today and 18% of 14,798 with the dial. If the board should stay a
   session's work, scale `goalKg` by the same k in `STAGE_CONTRACTS` (`js/world.js:1882`): 950 /
   2,200 / 4,100 and 1,500 / 3,800 / 6,800. Contract progress is `totalRemoved - baseline` against
   `goalKg` at claim time, so changing the goals is safe for a save in flight and needs no
   migration.

The dial is also the honest answer to "why did the game get slower to fill": the kilos rise and the
kilos per minute rise with them, so the *visual* rate at which a mound comes down is unchanged
(top of the ladder: 19.2 kg/s at 12.56 kg/m3 is 1.53 m3/s, against 11.0 kg/s at 6.82 kg/m3, 1.61
m3/s, today).

### 4.4 Every number that is a guess

| Number | Value | Why it is a guess |
|---|---|---|
| All twelve prices | section 2.2 | Sized from the model's income per minute, then tuned once against the gap table. Nobody has played them. The re-tune in section 4.2 will move several by 10-20%. |
| The two tolls | $4,000 / $7,000 | Three minutes of the previous area's exit income. A size, not a measurement. |
| The three `totalSandKg` values | 24,300 / 22,900 / 28,900 | Derived from the model's k, which is derived from the ladder's throughput. Needs the same measurement as section 4.2. |
| The contract goals in 4.3 | 950 / 2,200 / 4,100 and 1,500 / 3,800 / 6,800 | Straight scaling by k, held to the existing 1.5x to 1.9x ratio. |
| The radius, reach and rate steps | section 2.2 | Chosen for a felt step (9-23%) and for the area's terrain. No play evidence. |
| 12 s per sale cycle | `js/core.js` | The build's number, but it is an assumption about a player's route. |
| The 10 to 15% wall-clock allowance | `docs/STAGES-3-4.md` 4.4 | An allowance, not a measurement. |
| The model's 5% optimism | section 1.3 | My replica against the one measured table in the repo. |
| Treasure totals scaled with the sand | section 4.3 | Simplification in my model: the real treasures are fixed dollars, so the model overstates the salt pan's and glass flats' income by about $4,000 in total. Absorbed by the re-tune. |

---

## 5. File ownership and build order

### 5.1 Who owns what

| Piece | File | Owner |
|---|---|---|
| Six tool entries, six bag entries, `area` on each new entry, `TIER_COLORS` extended past 8, the area lock reason, the shop row's compare text for a locked-by-area tier | `js/shop.js` | Kreet |
| `stageEntryFee` constants 12000 -> 4000 and 22000 -> 7000, `totalSandKg` 19000 -> 24300, 14700 -> 22900, 15700 -> 28900 | `js/core.js` | Dave |
| `nextGoalText()` skipping a tier whose area is not reached, so the HUD never names a goal the player cannot buy | `js/ui.js` | Dave |
| `STAGE_CONTRACTS` goals scaled (section 4.3), only if the user takes it | `js/world.js` | Hero |
| The ladder tests in section 2.5, added to the existing data test | `tests/data.test.js` | Kreet |
| Nothing | `js/skills.js`, `js/sand.js`, `index.html`, `js/save.js` | Brain, Hero: readers only |

`js/skills.js` needs a second look but no change: `applySkillEffects()` rewrites every catalog
entry from `TOOL_BASE` / `BAG_BASE`, which are captured in a loop over `Object.values(TOOLS)` and
`Object.values(BAGS)` at load (`js/skills.js:106`), so new entries are captured and boosted with
the rest. The shop's description text stays static and will show the base number under a skill
boost, which is the same pre-existing caveat the file already documents.

### 5.2 Four PRs, in this order, each verifiable alone

**PR 1, Kreet, `js/shop.js`: the twelve entries, no gate.**
Append the six tools and six bags with their `rate` / `radius` / `reach` / `capacity`, prices,
names, `desc`, `icon`, `model`, `modelScale` and the new `area` field. Extend `TIER_COLORS` to 14
entries so the badges do not all turn grey past tier 8. Do not add the gate yet: the tiers are
buyable by anyone who can afford them, which is how the numbers get measured before they are
locked behind an area.
Verifiable alone: `node --test tests/*.test.js` passes, including the existing rising-ladder test;
the shop panel scrolls to 14 tools and 13 bags; the badges keep distinct colours.
What a reviewer must see: a screenshot of the TOOLS tab scrolled to the bottom showing the six new
rows with their compare lines, and one of the BAGS tab; `node --test` output; the five-line report.

**PR 2, Kreet, `js/shop.js` plus `tests/data.test.js`: the area gate.**
Add the area check to `lockReason()` (a second reason string, `Clear <AREA> to unlock`, using
`state.stageId` and `state.stagesCleared`), and the five assertions in section 2.5.
Verifiable alone: with `?debug=1`, `__DS.state.stageId` set to `yard`, the wadi's and later tiers
show LOCKED with the area reason and `__DS.buy('framePack')` returns false and moves no money; set
it to `wadi` and the wadi's three unlock.
What a reviewer must see: two screenshots of the shop at the two stage ids, the `node --test`
output with the five new assertions named, and the property test's failure message demonstrated
once by temporarily moving one price (that is the check that the test actually bites).

**PR 3, Dave, `js/core.js` and `js/ui.js`: the two tolls, the three sand totals, the HUD.**
The two `entryFee` values, the three `totalSandKg` values, `nextGoalText()` skipping unreached
tiers, and the re-tune from section 4.2 (which is where the prices may move by 10-20%).
Verifiable alone: the toll prompt reads the new number, the gate refuses cleanly when short, and
the paid fee is not charged twice (the existing behaviour, re-checked because the number changed).
What a reviewer must see: the pacing table re-measured on the real build with the debug hooks
(`__DS.fieldStats()`, `__DS.state.money`, `__DS.state.level`, a timestamp per purchase), the toll
prompt and the confirm dialog in two screenshots, and the `fieldStats` before and after the sand
change to prove `kgPerM3` moved and `plotStart` did not.

**PR 4, Dave, `js/core.js`: the re-measure, no code.**
The doc's section 4.2 table re-shot with the shipped numbers, pasted into `docs/ECONOMY-PACING.md`
as an addendum. This is a PR because the numbers are the deliverable and someone has to own them.

### 5.3 Frame rate: what to measure and what passes

The ladder adds no geometry: no new mesh, no new texture, no new material, no new draw call. The
hand tool swaps a `modelScale` on an existing mesh (`buildHandTool()`, `applyToolModelScale()`).
So the expectation is a flat budget, and the measurement exists to prove the shop's DOM growth does
not cost frames while the panel is open.

Procedure, the same one `docs/ART-DIRECTION.md` section 6 and `docs/STAGES-3-4.md` section 5.4 use,
so the numbers are comparable: desktop Chrome at 1280x720, warm cache, 30 s idle first, stand at
spawn facing north, read the overlay for 60 s, then dig at the nearest mound for 60 s. Repeat with
the shop panel open and scrolled to the bottom of the TOOLS tab, and repeat on the mobile target at
800x450 and 1080x607 with bloom off.

| Metric | Pass condition |
|---|---|
| Median frame time | 16.6 ms or better (60 fps) |
| 95th percentile | 22 ms desktop, 33 ms mobile |
| Worst single frame | under 100 ms |
| Draw calls and triangles at spawn | identical to the branch point, same camera. Any change is a blocker, because this work adds no geometry. |
| Draw calls with the shop open | no more than the branch point plus the shop's own DOM; no WebGL change |
| Shop panel open time | under 50 ms from `E` to the first painted row with 14 tools and 13 bags (`renderShop()` builds the list synchronously) |
| Heap delta across a purchase of all twelve tiers in one session | under 2 MB |
| Hand tool swap | no allocation per frame; `applyToolModelScale()` runs only on buy and equip |

Report the raw numbers with the camera position and the commit, not a verdict.

### 5.4 The repo rules that also apply

Five-line PR report per PR (branch, last commit, files changed, verification evidence, CI status),
one open PR per agent, green CI and an acceptance review before merge, no emoji in the UI, no new
dependency, no build step, no change under `.github/` without the owner's approval.

---

## 6. What this does to existing saves

### 6.1 The main save does not change, and here is why

No new field in `DEFAULT_STATE`, no `SAVE_VERSION` bump, no new branch in `validateSave()`, no new
key in `localStorage`, no migration. Everything the ladder needs is already saved or already
derived:

| What the ladder needs | Where it comes from |
|---|---|
| Which tiers are owned | `state.ownedTools`, `state.ownedBags`, both saved, both filtered against the catalog keys by `validateSave()` (`js/save.js:50`), so new ids are kept and unknown ids are dropped |
| Which area the player has reached | `state.stageId` and `state.stagesCleared`, both saved, both already validated against `STAGES` ids |
| Which tool and bag are equipped | `state.tool`, `state.bag`, both validated with `isValidId()` |
| The price of a tier | A constant in the catalog, not saved |
| The toll | A constant on the stage entry, not saved (`docs/STAGES-3-4.md` 2.3) |

`state.loadKg` is clamped to `BAGS[s.bag].capacity` on load, so a bigger bag is safe.

### 6.2 A player who already bought the old catalog

They own up to 13 ids, all still present, so nothing is lost and nothing is renamed. The twelve new
tiers appear unowned, and on a late save every area is already reached, so all twelve are buyable
at once, and that player has $30,000 to $88,000 in hand. They will buy eight or ten tiers in one
shop visit and the pacing of section 4 will not apply to them.

That is the correct behaviour and it needs no code: they are getting the ladder they earned. But it
is worth saying in the patch notes, and it is one reviewer check: load a save at the glass flats
with $50,000 and confirm the shop shows twelve affordable rows, that buying them all leaves
`state.loadKg` and the equipped bag consistent (`equipBag()` auto-sells any excess), and that
nothing else in the save moves.

A player mid-yard with the old catalog gets the two yard tiers at their old position in the ladder,
which is the intended experience.

### 6.3 Prices that change

If the re-tune in section 4.2 moves a price, an owned item's price is irrelevant to its owner:
`buyItem()` refuses an owned id before it reads the price (`js/shop.js:496`). A cheaper price for an
already-owned tier costs the player nothing and refunds nothing, which is correct. A *more*
expensive tier that the player has not bought yet simply arrives later.

### 6.4 Rolling back

A save written by the new build that owns `furnaceBin` and is loaded by the old build loses that id
in `validateSave()` (it is not a key of `BAGS`), the equipped bag falls back to `spoonful`, and
`state.loadKg` is clamped to 0.5 kg. That is a silent loss of the bag and of whatever was in it.
The rule that follows: do not ship the ladder and then roll the game back. If a rollback is ever
needed, keep the twelve ids in the catalog with their old prices and hide them from the shop,
rather than removing them from the data.

### 6.5 If a save change ever is needed

It is not, and the reason is worth writing down so nobody adds one "for safety": nothing about the
ladder is a fact the save has to remember. Ownership is a set of ids, the area reached is a stage
id, and the prices and tolls are constants. The only thing a save change would buy is the ability
to remember a *partially paid* toll, which is the same thing
`docs/STAGES-3-4.md` section 2.3 already rejected.

If that ever changes, the repo's pattern is a sibling key with a wipe wrapper, not a
`DEFAULT_STATE` field, because `validateSave()` rebuilds `state` from `DEFAULT_STATE` and would
drop it. The shape, for reference:

```js
/* js/shop.js, at the end of the file, after the catalog. */
let shopExtras = { paidGates: [] };          // only if a toll ever becomes pre-paid
async function loadShopExtras() {
  try {
    const raw = await SaveStore.get('shop.v1');
    const d = raw ? JSON.parse(raw) : null;
    shopExtras.paidGates = (d && Array.isArray(d.paidGates))
      ? d.paidGates.filter(id => STAGES.some(s => s.id === id)) : [];
  } catch (e) { shopExtras = { paidGates: [] }; }
}
function saveShopExtras() {
  try { SaveStore.set('shop.v1', JSON.stringify(shopExtras)); } catch (e) {}
}
/* A wiped save must not keep anything the shop remembers. Installed here, so
   world.js (contracts) and skills.js wrap this one in turn. */
const shopBaseWipe = wipeSaveAndReset;
wipeSaveAndReset = async function () {
  await shopBaseWipe();
  shopExtras = { paidGates: [] };
  try { await SaveStore.remove('shop.v1'); } catch (e) {}
};
```

Load order matters and it already works: `core.js`, `sand.js`, `world.js`, `shop.js`, `ui.js`,
`save.js`, `skills.js`, `settings.js` (`index.html:355`), and each wrapper captures whatever
`wipeSaveAndReset` is when its own file runs. `boot()` would need one `await loadShopExtras()` next
to `await loadContracts()`. This spec does not recommend it for v1.

---

## 7. Out of scope, and the questions left open

Out of scope for v1:

- Any new mechanic: auto-sell, carry-while-digging, helpers, passive income, a fourth shop tab.
- A per-area `digMult`. `docs/STAGES-3-4.md` section 4.5 already explains why it is a trap: the HUD
  prints `tool.rate` as `kg/s` (`js/ui.js:31`), so a hidden multiplier makes the HUD a lie.
- Any change to the skill tree, the storm, the treasures, the field generator, the fence or the
  hub.
- Re-entering a cleared area, which needs its own spec because the save holds one field.
- Mobile layout changes. The shop already scrolls; 14 rows is inside its `max-height`.

Open questions for the user:

1. **The two tolls: shrink to $4,000 and $7,000, or keep $12,000 and $22,000?** Section 3.2
   recommends shrinking, because the ladder becomes the sink and the tolls become a pace-setter.
   Section 3.4 states the cost of keeping them: four fewer tiers and the two late areas get the
   least of the ladder.
2. **The sand dial: take the three `totalSandKg` values, or let the game run 90 minutes?**
   `PLAN.md` asks for two hours or more, so the dial is the recommendation.
3. **Twelve tiers, or fewer?** Twelve is what the money available and a 3 to 7 minute cadence
   support at today's prices. Six bigger tiers would each be a 10 to 14 minute wait, which is
   outside the target, so the choice is really twelve or none.
4. **Do the salt pan's and the glass flats' contract goals scale with the sand?** Section 4.3.
   One line in `js/world.js`, safe for saves in flight.

## 9. Addendum: the ladder as shipped, re-measured

This section supersedes the numbers in sections 2, 3 and 4 where they disagree with it. Nothing
here is new design; it is the same model re-run against the catalog, the sand and the tolls that
actually shipped.

**Provenance.** The catalog was read from `js/shop.js` at commit `798b6be`, where PR #103 merged
the re-measure branch into `main`; `main` serves this catalog. `js/core.js` is unchanged by that
merge: `totalSandKg` 13,200 / 24,300 / 22,900 / 28,900 and `entryFee` 4,000 / 7,000.

### 9.1 The shipped catalog

| Catalog | Tiers | Paid tiers | Total price |
|---|---|---|---|
| Tools | 15 | 14 | $66,525 |
| Bags | 16 | 15 | $89,342 |
| Whole catalog | 31 | 29 | **$155,867** |

The sixteen tiers added by the ladder total **$149,200**, up from the twelve-tier $115,400:

| Area | Band | Tiers | Prices |
|---|---|---|---|
| SAND YARD | $4,500 | 2 | `barrow` 1,900, `yardScraper` 2,600 |
| DARK WADI | $26,000 | 5 | `framePack` 3,800, `channelCutter` 4,600, `channelPack` 5,200, `haulFrame` 6,000, `sluiceRake` 6,400 |
| SALT PAN | $39,000 | 4 | `crustBreaker` 7,500, `weighBin` 9,000, `beltScoop` 10,500, `saltHopper` 12,000 |
| GLASS FLATS | $79,700 | 5 | `shardHook` 14,000, `furnaceBin` 15,000, `kilnCart` 16,200, `kilnScoop` 16,500, `slagCart` 18,000 |

The four rungs added since section 2.2 are `sluiceRake` (14.1 kg/s, radius 2.6 m, reach 7.5 m,
$6,400), `channelPack` (350 kg, $5,200), `saltHopper` (480 kg, $12,000) and `kilnCart` (550 kg,
$16,200). The salt pan's three existing rungs were re-priced down to make room:
`crustBreaker` 9,000 -> 7,500, `weighBin` 11,000 -> 9,000, `beltScoop` 13,000 -> 10,500.

Prices still rise within each catalog (tools 2,600 / 4,600 / 6,400 / 7,500 / 10,500 / 14,000 /
16,500; bags 1,900 / 3,800 / 5,200 / 6,000 / 9,000 / 12,000 / 15,000 / 16,200 / 18,000) and the
area bands still do not overlap.

### 9.2 Re-measured on the shipped sand and tolls

Model run on the catalog above, the shipped `totalSandKg`, the shipped tolls, 12 s per sale cycle,
contracts taken.

| Metric | Value |
|---|---|
| Total playtime | **116.9 min** (dig, walk, sell), 129 to 134 min wall clock with the 10 to 15% allowance |
| Lifetime income | **$179,501** |
| Spend | **$166,867**, which is the whole catalog $155,867 plus both tolls $11,000, and therefore the maximum possible |
| End balance | **$12,634** |

Income breaks down as sand $126,592 (7,965 x $1.00 + 16,899 x $1.50 + 14,772 x $2.20 + 20,260 x
$3.00), treasures $7,715, completion $3,050, contracts $30,345, level-ups $9,450 (the run ends at
level 43), and $2,349 of sand dug past each area's 95% line, one bag per area.

Per area, in minutes after entering the area:

| Area | Duration | First goal | Max gap | Mean gap | Goals |
|---|---|---|---|---|---|
| SAND YARD | 34.1 | 0.87 | **6.40** | 2.28 | 15 |
| DARK WADI | 33.7 | 1.22 | **6.35** | 4.82 | 7 |
| SALT PAN | 22.8 | 2.60 | **8.33** | 4.55 | 5 |
| GLASS FLATS | 26.2 | 1.39 | **6.77** | 4.37 | 6 |

The salt pan's 8.33 is the stretch from Salt Hopper at 82.30 to the toll at 90.62. Counting shop
purchases only, its max gap is 7.18, between Belt Scoop at 75.12 and Salt Hopper at 82.30. Every
other area is inside the 3 to 7 minute window on purchases and on the toll; the yard's opening is
denser than 3 minutes by design, as section 4.1 says.

**A note on two runs.** An earlier run of this model quoted 118.1 min, $179,871 income, $168,621
spend and a $10,408 balance, with max gaps 6.40 / 6.35 / 7.18 / 6.83. The differences from the
figures above are 1.2 min, $370, $1,754 and $2,226, and the spend figure cannot be right: the
catalog plus both tolls is $166,867, so no player can spend more than that. The figures in 9.2 are
the ones measured against the branch, and they reconcile (166,867 + 12,634 = 179,501).

### 9.3 What in sections 1 to 8 is now stale

| Section | Stale number | Use instead |
|---|---|---|
| 1.2 | Income table totalling $129,456 | $179,501 (9.2). The 1.2 table is the pre-dial economy and is still correct as history. |
| 1.3 | The hole of $88,789 | $12,634 end balance (9.2). |
| 2.2 | The price column, the "$105,900 / $178,700" totals and the "x k" column | The bands and prices in 9.1. The ids, names, effects and the "does not change" columns still stand, and the four new rungs in 9.1 are the ones to build. |
| 3.3 | Balance table ending at $6,999 | $12,634 (9.2). The tolls themselves ($4,000 and $7,000) shipped as recommended and stand. |
| 4.2 | The whole purchase table, "max gap 6.43, mean 2.67", and the fix paragraph proposing $9,000 / $11,000 / $13,000 and $14,000 / $15,000 / $16,500 / $18,000 | 9.2 and 9.1. That section's income figure of about $113,500 (the money the four areas could spend) was measured before the sand dial raised income 38%, which is why its ladder sizing is stale. |
| 4.3 | k values 1.27 / 1.56 / 1.89 and the recommended sand totals | The sand totals shipped as recommended (24,300 / 22,900 / 28,900), so the dial stands. Only the "prices scale with k" sentence is stale, because the prices were re-tuned rather than scaled. |
| 4.4 | The guess table's prices and the contract-goal note | The contract goals shipped unscaled (600 / 1,400 / 2,600 and 800 / 2,000 / 3,600), so 2,600 kg is now 17.6% of the salt pan rather than 27%, and 3,600 kg is 17.8% of the glass flats rather than 33%. |

Section 2.1, 2.3 to 2.5, 5 and 6 are unaffected: the gate, the invariants, the tests, the PR order
and the save story all still describe the build.

### 9.4 The salt pan's gap, and why it needs a rung and not a price

The salt pan earns $54,000 over 22.8 minutes, but $16,100 of that is contract cash paid at 600,
1,400 and 2,600 kg out of 14,772, so it all arrives in the area's first fifth. After that the
income rate is the sand rate alone: 480 kg at 16.2 kg/s is a 41.6 s cycle, 692 kg/min, about
**$1,520 per minute**. A rung priced above $10,600 therefore costs more than 7 minutes there, and
that is exactly what Salt Hopper at $12,000 does (7.18 minutes), with 8.33 minutes still to run to
the toll.

Redistributing the existing four prices cannot close it. The band is $39,000 plus a $7,000 toll
against $54,000 of income, so about $8,000 has no rung to land on, and moving money between the
four only moves the same 7-minute hole earlier or later. Closing it needs a fifth salt rung in the
$8,000 to $10,000 range, between Weighbridge Bin and Salt Hopper. With a fifth rung the area's five
purchases spread over its 22.8 minutes at 4 to 5 minutes each and the stretch to the toll falls
under 7.

This is the same finding as section 4.2's second gap, in a different shape: the salt pan is the one
area where the contract cash front-loads the income faster than the ladder can spend it.
