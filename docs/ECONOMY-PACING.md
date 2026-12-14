# Economy pacing measurement (Dave)

Measured 2026-12-14 against `main` c51d654. **Measurement only — no
price, rate, capacity or reward was changed.**

## Method

A sell cycle is: dig a full bag (`capacity / tool rate` seconds), walk
to the hopper, sell, walk back. The walk/sell/return overhead is the
one modelled number, so three values are reported: 8 s (efficient,
sprinting between the near mounds and the hub), 12 s (the assumption
already documented in `js/core.js`), and 18 s (a new player).

The simulated player always saves for the cheapest next tier across
tools and bags (the price ladder the HUD "Next:" line already shows),
buys it the moment it is affordable, and sells in the Sand Yard at
$1.00/kg. Level-up bonuses ($10 × new level, XP 1.5/kg) are included.
Two variants: with and without the three contracts
(20 kg → $30, 50 kg → $85, 120 kg → $230, accepted in order, claimed
on completion). Treasures, skill-tree boosts (up to +50% dig rate,
+75% capacity, +56% sell price) and Dark Wadi sand ($1.50/kg) are
excluded, so real times are shorter than these, never longer.

## First upgrade

Small Bag, $2: four spoonful trips (0.5 kg each, 1 s of digging per
trip). **≈ 0.6 min efficient, ≈ 0.9 min at 12 s overhead, ≈ 1.3 min
for a new player** — inside the first 1–2 minutes as intended, before
counting the first walk and learning the controls.

## Goal cadence (12 s overhead, contracts taken)

| Time | Purchase | Gap since previous goal |
|---|---|---|
| 0.9 min | Small Bag $2 | — |
| 1.6 min | Garden Trowel $10 | 0.7 min |
| 2.2 min | Medium Bag $20 (contract 1 pays here) | 0.6 min |
| 3.1 min | Dune Shovel $45 | 0.9 min |
| 3.7 min | Large Sack $70 (contract 2 pays here) | 0.7 min |
| 4.7 min | Wide Scoop $110 | 1.0 min |
| 5.6 min | Expedition Pack $200 (contract 3 pays here) | 0.9 min |
| 6.9 min | Deep Spade $240 | 1.3 min |
| 9.9 min | Expedition Shovel $520 | 3.0 min |
| 12.8 min | Camel Saddlebag $550 | 2.9 min |
| 16.9 min | Golden Spoon $1100 | 4.2 min |
| 21.8 min | Vault Cart $1400 | 4.9 min |
| 28.0 min | Mini Excavator $2400 | 6.2 min |

Without contracts the same ladder ends at 32.7 min (12 s overhead);
at 8 s overhead with contracts, 24.2 min; at 18 s, 33.7 min.

## Findings

1. **Early cadence is dense, not sparse.** A purchasable goal lands
   every ~0.6–1.3 min for the first ~7 minutes. The three contracts
   ($345 total, all claimable by ~222 kg removed) are the main reason:
   each one pays for the next tier outright. Without them the early
   gaps are ~0.7–2 min, closer to the wave-2 model in `core.js`.
2. **The catalog runs out at ~28–34 min** for an efficient player
   (level ~13, ~5,500 kg sold), long before the 2+ hour target and
   before the Sand Yard (13,200 kg) is cleared. After the Mini
   Excavator the only remaining goals are stage completion, treasures
   and skill points. This supports the queued catalog/hoards expansion
   as the next economy lever; re-pricing the existing ladder would
   only stretch the same 13 purchases.
3. **The late gaps are the longest** (Golden Spoon → Vault Cart →
   Mini Excavator: ~5–6 min each), so if any single stretch feels
   slow in playtests it will be that one, not the opening.
4. Skill boosts and wadi prices shorten every number above; a player
   who spends points on dig rate / capacity / sell price finishes the
   ladder several minutes sooner than the table.
