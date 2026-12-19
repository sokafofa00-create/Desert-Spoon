# Instinct fixes — what changed and the numbers behind it

Branch `instinct/fixes`, based on main `ac4d24e` (the cc20622 archive). One
commit per item, in the order they were asked for. Every item below says
what it does, what it touched, and where a number moved.

## 1. First five minutes

| | before | after |
|---|---|---|
| starter bag | Spoonful, 0.5 kg | Small Bag, 5 kg |
| Garden Trowel | $10 | $6 |
| Medium Bag | $20 | $14 |
| trips to the first upgrade | 20 (0.5 kg × $1.00) | 2 (5 kg × $1.00) |
| trips to the second upgrade | 40 | 3 |

The HUD now carries a numbered first objective — dig 5 kg, sell it at the
SAND HUB, buy the Garden Trowel — and it hides once the trowel is owned.
It is derived from the save, so nothing new is stored.

Save migration: a save whose bag is still `spoonful` wakes up with the
Small Bag (`validateSave` in js/save.js). Same free starter tier, bigger,
carried sand kept, no version bump and no shape change.

## 2. The ending

- Clearing the last stage, or walking through its gate, opens a real end
  screen: stages cleared, sand moved, treasures, contracts finished, time
  played, cash and level, plus KEEP DIGGING (which only closes it).
- The golden gate arrow now only shows when a next stage exists.
- The last stage's gate no longer carries a "COMING SOON" plate.

## 3. Contracts

- A board's list is a set. Finishing every contract in a set renews it:
  finished marks clear, the contracts post again, and the set number goes
  up. Old saves that had already finished a set renew on load, so no save
  boots into a dead board.
- A toast fires the moment an active contract reaches its goal, from the
  game loop, wherever the player is.
- Claiming the last contract of a set shows "Contract set complete — set N
  is on the board".
- The board header shows `SET N`.
- Renewal repeats the same goals and rewards per set (no scaling). Balance
  is therefore unchanged by renewal; the set number is what tells the
  player it is a new set.

Save: `contracts.v1` gains an additive `sets` object (absent in older
saves, sanitized to 0, clamped at 999). No existing field changed.

## 4. Sandstorm

The end of a storm was detected by comparing `sandstormActive()` with the
same call one frame earlier. If the storm ran out while the loop was not
running — shop, skills panel, pause — both samples were already false, so
the triple suction, the wide nozzle and the HUD's active state stayed on
for the rest of the session. The applied state is now tracked in
`stormApplied` and reconciled by `syncStormApplied()` from the loop and
from the HUD update.

## 5. Control messages

- While the dig is held with no diggable sand under the crosshair, the
  prompt says "Not diggable here" instead of the sell/shop line.
- The orange aiming ring draws only when a dig is possible (diggable sand
  and room in the bag). The dim ring on non-diggable ground is gone.

## 6. Cleanup target

85% of removable sand on all four stages, down from 95%.

| stage | removable kg | 95% (old) | 85% (new) | kg not dug |
|---|---|---|---|---|
| SAND YARD | 10,857 | 10,314 | 9,228 | 1,086 |
| DARK WADI | 20,660 | 19,627 | 17,561 | 2,066 |
| SALT PAN | 18,504 | 17,579 | 15,729 | 1,850 |
| GLASS FLATS | 24,918 | 23,672 | 21,180 | 2,492 |
| **all four** | **74,939** | **71,192** | **63,698** | **7,494** |

Completion bonuses ($200 / $350 / $900 / $1,600) and site fees ($4,000 /
$7,000) are untouched, so the gate economy is identical — each stage just
ends 10% sooner. The sand not dug would have sold for about $15,700 at
base prices (yard $1,086, wadi $3,099, salt pan $4,070, glass flats
$7,476); a player who wants that money can still dig past the line, the
way they can today.

## 7. Small bugs

- **Music and Mute both ticked**: with sound muted the MUSIC box reads off
  and is disabled (mute is master).
- **Save-clear confirmation over the menu text**: the confirm dialog has
  its own near-opaque layer above the menu.
- **Money without thousand separators**: one `fmtCash()` helper now feeds
  the HUD, bag value, shop balance and prices, sell floater and toast, the
  hopper prompt, the CONTINUE line and the hopper scale.
- **Six dead skill points at 48/48**: with every skill learned the tree
  reports ALL SKILLS LEARNED and zero points.
- **Floating palms**: the backdrop dune mesh is about a metre per vertex,
  so a palm planted at the analytic height could stand up to ~0.65 m above
  the drawn surface. Palms are now socketed 0.55 × scale into the dune.
  The four lot rock clusters measure 1 cm off the lot surface and were
  already grounded.
- **Stale `v0.6 — Phase 2` tag**: now `v1.0 · 4 stages`.

## Tests

`node --test tests/*.test.js` — 25 pass, 0 fail (one new test covers the
spoonful → Small Bag migration; the boot-order test includes the review
build's script only in the review branch, not here).
