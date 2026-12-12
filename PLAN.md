# Desert Spoon — Plan

## Goal
Build a complete first-person 3D desert sand-digging game (HTML5 + Three.js/WebGL) for CrazyGames acceptance. The player starts collecting desert sand with a spoon, sells sand by weight, upgrades tools, skills and automation, unlocks biomes and areas, and finds buried treasures — a strong, beautiful game full of tools and upgrades, taking at least 2 hours to complete. Desktop browser first; mobile is measured at the end.

## Acceptance criteria
- Build under 20 MB, load under 10 s, into gameplay within seconds; first minute fun, no tutorial wall.
- Conversion 60%+, average playtime 4–5 min (6+ safe), Day-1 retention 3–5%+, thumbnail CTR 2–3%.
- New start inherits nothing; Continue restores exactly; a corrupt save never black-screens.
- E near shop/hopper never repeats; drag-look digging works fully; buying an owned item deducts nothing; equipping a smaller bag never silently deletes sand.
- No fence crossing, invisible walls, or digging through buildings; 95% stage completion opens the gate with state preserved.
- Sell animation shows sand moving with gradual counters; every new item has price, description, icon, visual, and a measurable effect.
- Skill points earned, spent, and saved with real effects; first upgrade within 1–2 min; a new goal every 3–7 min.
- Saves through the CrazyGames SDK Data module (never a localStorage backup); rewarded ads only as optional, with a non-ad alternative.
- Mobile HUD, touch, and performance verified on a real mid-range phone with device, browser, and FPS stated; automated tests and smoke test pass.

## Done
- Phase 0 — Critical fixes: real 95% stage completion + gate + arrow; Play vs Continue + Reset Save; E-key fixes, contextual prompts, readable reticle, bag counter starts empty; __DS hooks only with ?debug=1; save validation + backup; no duplicate purchase; no silent sand deletion on smaller bag; settle() respects plot bounds.
- Phase 1 — World/stage structure: data-driven stages, full fence with rectangular collision, no square sand bounds, closed background/horizon.
- Phase 2 — Sell/shop hub: sell hub + full sell animation + layered dig sounds. Merged as ce100b8 (PR #53, CI green, boot verified).

## Phase 3 — Content / progress
Wave 1 (four in parallel, one file per owner):
- Kreet: tool/bag catalog + shop wiring — js/shop.js.
- Brain: skill tree, 3 branches — js/skills.js.
- Hero: treasures, sand types, areas — js/world.js.
- Dave: confirm sand lines are gone in the live build + prepare the list of sounds needed, no code changes.
Wave 2 (after Kreet merges):
- Dave: sounds in js/shop.js, economy rebalance in js/core.js — first upgrade in the first 2 minutes, a new goal every 3–7 minutes.

## Phase 4 — Storm / life
Storms and a living world (details to be specified when Phase 3 merges).

## Phase 5 — CrazyGames readiness
Mobile-first, measured performance, settings/accessibility, portable save + SDK, automated tests + README.

## Work rules
- One branch per agent, named after the agent.
- One open PR per agent at a time; Muse reviews and merges one by one after green CI, acceptance review, and a browser boot check.
- Five-line report per PR: branch, last commit, files changed, verification evidence, CI status.
- One file per owner per wave; any change to a file outside your wave must be agreed first.
- File ownership follows the assigned work; any move needed for the game to boot is allowed if written in the PR description.
- No merge before green CI and acceptance review. No emoji in the UI.
