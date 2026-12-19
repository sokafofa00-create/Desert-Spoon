# Desert Spoon - Phase 4: storms and a living world (v1)

Specification for the first storm system. It exists to make the desert feel alive and to give
the horizon something to do, not to challenge the player. The one rule the user has stated:
**the storm comes from the north, and you can see it as a wall of dust on the horizon.**

Version 1 must be safe and reversible. No sand loss, no save format change, no punishment that
costs progress, no numbers touched. If a player never notices it is running, that is a pass,
not a failure.

Audience: Hero (world and sand), Dave (clock, state machine, HUD hook), Kreet and Brain
(readers, not builders, in this phase). Read your section, build it, run the checks.

---

## 0. Where this comes from, and where it deliberately differs

The reference game the user pointed at treats its sandstorm as a **voluntary replay**: once
the lot is clear, the player can call the storm to bury everything again and run it faster for
a higher XP rate. That is a progression mechanic, and it is not what this document specifies.

We are building the other half of the idea: a storm that arrives on its own, from the north,
and passes. Nothing is re-buried, nothing is reset, nothing is sold behind the player's back.
The reasons are the user's rule (a living world, a wall on the horizon) and the plan's
acceptance criteria (a new start inherits nothing, continue restores exactly, nothing is lost
without a word).

If the replay loop is ever wanted, it needs its own spec and its own decision from the user,
because it changes progression and touches save data. It is out of scope here (section 9).

---

## 1. Design rules for v1

1. **Readable from inside the play area, without looking for it.** The wall is on the north
   horizon from the moment the warning starts. A player who never turns around still gets the
   warning through sound and one line of HUD.
2. **No state change.** Dig rate, sell price, XP per kilo, movement speed, stamina (none
   today), bag capacity, treasure reveal: identical before, during and after. This is
   verifiable through the existing `__DS` debug hooks and is the first thing a reviewer checks.
3. **No data change.** Zero new save keys. The storm clock is session memory only, so a
   reload starts calm.
4. **No input lock, no modal, no camera hijack.** The player can keep digging through the
   whole thing. The only new screen element is a warning strip that fades out by itself.
5. **A visibility floor of 12 m.** Fog never gets thicker than that. The player can always
   see the ground they are digging and the machine they are walking to.
6. **Self-healing.** Any exception in the storm update ends the storm immediately and returns
   to calm. A storm must never be able to break the frame loop.
7. **Cheap.** One extra draw call at most, geometry built at load, no allocation in the loop.

---

## 2. The cycle

Five phases, driven by one clock and one state string. All durations in seconds of play time
(the clock does not advance while a menu is open, while paused, or during a stage card).

| Phase | Duration | What changes |
|---|---|---|
| `calm` | 8 to 12 min between storms | nothing |
| `watch` | 18 to 22 | the horizon dust thickens; the sky dulls; one HUD line; wind rises |
| `wall` | 22 to 28 | the wall travels south across the desert; fog closes in; dust in the air |
| `pass` | 18 to 22 | the wall is overhead and beyond; peak thickness; sound peaks |
| `clear` | 12 to 18 | everything eases back; the sand looks freshly swept |
| `calm` | again | cooldown restarts |

Total storm length 70 to 90 s. One storm at most every 5 minutes, even if a debug or future
trigger asks for one sooner.

**First storm.** Not before 5 minutes of play time in a session, and not before the player has
completed one sale. A brand-new player must never meet the storm before they understand the
loop. After that, the gap is a seeded random 8 to 12 minutes (seeded per session so two
reviewers see the same schedule with the same `?stormseed=` value).

**Suppression.** The clock pauses (it does not skip) while `shopOpen`, `paused`, a stage card
or the confirm dialog is up, and for 90 s after `loadStage()`. A storm in progress does not
pause when a menu opens: it keeps running, and the scene behind the panel keeps moving. That
is deliberate: the shop must not become a storm shelter, because that would teach the player
the storm is a threat.

**Trigger for v1.** Time only. No weather state, no difficulty, no player behaviour. Later
phases can add "after N sales" or "on stage entry"; the clock already exposes the hook.

---

## 3. What the player sees

### 3.1 The wall itself

- Geometry: one `THREE.Group` of 26 to 32 billboarded planes on an arc from bearing 300 to 060
  degrees, at radius 100 to 115 m, each 40 to 70 m wide and 30 to 44 m tall, bottom edge at
  `y = -2` so it meets the dunes without a gap.
- Material: one shared `MeshBasicMaterial` per plume with a canvas texture (256 x 256) of
  soft-edged dust, `transparent`, `depthWrite = false`, `fog = false`, colour lerped between
  `#bc843c` and `#8a5a28` by height through a vertical gradient baked into the texture.
- Motion: the whole group travels south at 5 m/s during `wall`, and the individual plumes
  scroll their texture offset by 0.02 per second plus a slow horizontal wobble of 0.6 m
  amplitude. No vertex animation, no per-plume meshes beyond the billboards.
- Read at distance: a solid tan band that hides the dune ridge behind it, with a soft top edge
  and a slightly ragged silhouette. It must look like a wall, not like a row of blobs: overlap
  the planes by at least 30 percent and vary the heights.
- It is **north only**. Looking south at any point in the cycle shows clean dunes and blue sky.

### 3.2 The sky and the light

- `watch`: sky and fog colour lerp 12 percent toward `#c9a071`; sun intensity 2.5 to 2.35;
  bloom threshold unchanged.
- `wall`: fog near 65 to 40, far 190 to 110; sky and fog colour 45 percent toward `#c39a6a`;
  sun 2.5 to 1.9; hemisphere 1.4 to 0.52.
- `pass`: fog near 65 to 30, far 190 to 85; colour 70 percent toward `#b98f60`; sun 2.5 to 1.4.
  **Hard floor: `fog.far` never goes below 85 and `fog.near` never above 30.** With the camera
  at 1.7 m that keeps ground detail readable to about 12 m.
- `clear`: everything eases back over the phase duration with the same easing curve
  (`1 - (1-t)^3`), so there is no visible snap.
- Never change `scene.background` without setting `scene.fog.color` in the same frame.

### 3.3 Airborne dust

- One `THREE.Points` object, 160 points, size 0.35, colour `#d9b184`, `sizeAttenuation`,
  opacity lerped 0 to 0.55 across `wall`, positions wrapped in a 44 m box that follows the
  camera, drifting south at 6 m/s with a 0.8 m/s vertical wobble.
- Visible only during `wall` and `pass`. Hidden (`visible = false`) otherwise, so it costs
  nothing at rest.
- This is one draw call. It does not replace or resize the existing sand and gold systems.

### 3.4 The ground afterwards

- A single uniform, `uWindOffset`, on the sand material in `js/sand.js`, shifts the ripple
  sample by up to 0.7 m along the wind direction over the `clear` phase and eases back to zero
  over the following minute. The heightfield, the dig state and the save are untouched: this
  is a texture coordinate offset, nothing else.
- No sand is added, removed, moved or re-settled. If the player dug a hole, the hole is still
  exactly that hole afterwards.

### 3.5 HUD

- One line, at the start of `watch`: a toast reading `DUST WALL FROM THE NORTH` in the
  existing toast style, 4 s.
- One element, a small chevron pinned to the top edge of the screen at the north bearing,
  fading in over 0.5 s during `watch` and out at the start of `clear`. It is a static DOM node
  whose opacity is written only when it changes, never every frame. It must sit below the
  top-centre toasts so the two never overlap.
- Nothing else. No counter, no timer, no percentage, no new panel.

---

## 4. What the player hears

No new audio files. The repo's vendored set already has a wind loop and a thud.

| Phase | Sound |
|---|---|
| `watch` | wind loop playback rate 1.0 to 0.92, volume 0.22 to 0.34; one `thud` at 0.25 volume, 0.9 rate, as a distant gust |
| `wall` | wind volume 0.34 to 0.5, rate 0.92 to 0.86; a second `thud` at 0.3 volume when the wall reaches the play area edge |
| `pass` | wind at 0.5, rate 0.86; dig and step sounds unchanged |
| `clear` | wind eases back to 0.22 over the phase |

Rules:
- The wind is the one loop the audio system already manages; do not start a second loop. If a
  second Howl is needed for a layered gust, it must be the same file and must be stopped in
  `clear`, or the game ends up with two winds after three storms.
- Master volume and mute must behave exactly as they do now. Muting mid-storm silences the
  storm too, and unmuting does not restart anything from zero.
- The storm never raises the peak above the current master ceiling: clamp the sum so a dig
  during a `pass` cannot clip.
- No new sound asset, no synthesis, no voice.

---

## 5. Safety and reversibility

- One constant, `STORM_ENABLED = true`, at the top of `js/core.js`. Setting it to `false` (or
  the `?storm=off` query parameter) removes the storm completely: no clock, no geometry, no
  audio changes. That is the rollback, and it is one line.
- All state lives in one object: `{ phase, t, nextAt, seed, windBase, fogFrom, fogTo }`.
  Nothing is written to `state`, nothing is written to `save.js`, nothing new appears in
  `localStorage`.
- `updateStorm(dt)` is called once from the existing `animate()` loop, wrapped in a
  `try { } catch { forceCalm(); }`. `forceCalm()` restores fog, sky, sun, wind volume and
  particle visibility to their idle values and sets the phase to `calm`.
- The stage loader calls `forceCalm()` on `loadStage()` so a stage change never inherits a
  half-finished storm.
- `?storm=fast` compresses every duration by 4x for review. `?stormseed=N` fixes the gap
  schedule. Both are debug-only and gated behind the existing `?debug=1` convention.
- Geometry for the wall and the dust system is built during `initScene()`, not on storm start,
  so the first storm cannot cause a hitch.

---

## 6. What to measure, and the numbers that pass

Measure on desktop Chrome at 1280 x 720 and on the mid-range Android phone the plan names, in
both cases with a warm cache and after 30 s of idle.

**Procedure.** Capture 60 s of idle play on the lot, then 60 s that contains a full storm
(use `?storm=fast&stormseed=7` to line it up), then 60 s after. Record per frame: frame time,
draw calls, triangles, live particles. Use the `?debug=1` overlay plus a one-off CSV dump
behind a debug key.

| Metric | Pass condition |
|---|---|
| Median frame time, storm vs idle | no worse than 1.05x |
| 95th percentile frame time, storm vs idle | no worse than 1.15x |
| 99th percentile | no worse than 1.25x |
| Worst single frame during the storm | under 100 ms |
| Worst single frame at storm start | under 50 ms (proves the pre-build worked) |
| Draw calls during `pass` | at most 3 more than idle; no absolute cap, see ART-DIRECTION section 6 |
| Triangles during `pass` | at most 3k more than idle |
| Live particles during `pass` | 640 or fewer total across all systems |
| Texture uploads during the storm | zero |
| JS heap delta across a storm | under 2 MB, and flat over three consecutive storms |
| Mobile | the same conditions at the phone's own frame budget, with bloom off |

Also record, once, a three-storm soak (about 30 minutes with `?storm=fast`): no growing array,
no duplicate wind loop, no drift in fog or sun values after the third `clear` (compare the
scene values before the first storm and after the third; they must match to 0.01).

---

## 7. What a reviewer must see before it merges

1. **Six screenshots or a 90-second recording**: calm north horizon, `watch`, the wall at about
   60 m, the wall overhead, `clear` in progress, back to calm. All from the lot, same camera.
2. **A south-facing shot during `pass`**: clean dunes, no dust. This proves the direction rule.
3. **A numbers comparison**: dig for 5 s and sell a full bag before the storm, during `pass`,
   and after `clear`. Cash, XP, kilos and elapsed time must be identical. Paste the three
   results in the PR.
4. **A save comparison**: export the save before and after a full storm; the two strings are
   identical apart from nothing at all. No new key in `localStorage`.
5. **`?storm=off`**: 15 minutes of play with no storm and no console error.
6. **The performance table** from section 6, both devices, with the raw numbers, not a verdict.
7. **A diff check**: no change to `TOOLS`, `BAGS`, `STAGES`, `sellPrice()`, `XP_PER_KG`,
   `kgPerM3`, `bagCapacity()` or anything under `js/save.js`.
8. **A five-line PR report** and green CI, per the repo work rules.

If any of 1 to 7 cannot be shown, the PR does not merge, however good the wall looks.

---

## 8. Split by file ownership

One branch per agent, one open PR at a time, five-line report each. Order matters: Dave's clock
first, then Hero's geometry, then the HUD hook.

### Dave - `js/core.js` (PR 1, the spine)

- `STORM_ENABLED`, `?storm=off`, `?storm=fast`, `?stormseed=`.
- The state object and `updateStorm(dt)`, called once per frame from `animate()` before the
  camera write.
- Phase timing, suppression rules (`shopOpen`, `paused`, stage cards, 90 s after `loadStage`),
  the first-storm gate (5 min and one sale), the 5-minute minimum gap.
- The lerps for fog, sky, sun and hemisphere, with the hard floors (fog far >= 85, near <= 30).
- `forceCalm()` and the `try/catch` net.
- The debug overlay rows for phase and time-to-next, behind `?debug=1`.
- Audio: wind rate and volume, the two thuds, clamped so nothing clips.
- Expose `__DS.storm = { phase, force: (name) => ... }` for reviewers, debug only.

### Hero - `js/world.js` (PR 2, the wall)

- `makeStormWall()`: 26 to 32 billboarded plumes on the north arc, one shared texture, one
  group added to the scene at load, hidden until needed.
- `updateStormWall(dt, phase, t)`: group travel south, texture scroll, wobble, opacity, and the
  height variation. Reads its inputs from Dave's state; owns no timing of its own.
- The horizon dust that already exists (`makeSandstorm()`) must be folded into this group
  rather than left as a second, static ring, or the north horizon will show two dust layers
  with different colours.
- Palm sway: rotate each palm group by up to 0.03 rad on a sine whose amplitude follows the
  storm phase. Cheap, and it sells "living world" more than anything else here.

### Hero - `js/sand.js` (PR 3, the swept ground)

- `uWindOffset` uniform, applied to the ripple and loose-sand texture coordinates only.
- The 160-point dust system, created at load, hidden at rest.
- Nothing that touches the heightfield, `dig()`, `settle()` or the plot mask.

### Dave - `index.html`, `js/ui.js` (PR 4, the two HUD bits)

- The north chevron element and its CSS, positioned under the toast stack.
- `setStormHint(on)`, writing opacity only on change.
- The single warning toast, reusing the existing `toast()`.

### Kreet - `js/shop.js` (no PR)

- No change. One check only: the terminal panel stays readable when the sky behind it is dust
  coloured (the backdrop dim is already 72 percent, so it should pass; confirm with a
  screenshot during `pass`).

### Brain - `js/skills.js` (no PR)

- No change. A storm-related skill is explicitly out of scope for v1.

---

## 9. Explicitly out of scope for v1

Listed so nobody builds them by accident:

- Sand loss, sand movement, re-buried finds, or any change to the terrain heightfield.
- A visibility drop below 12 m, a screen-filling brown wash, or a vignette that hides the HUD.
- Slowed movement, reduced dig rate, reduced sell price, or a "shelter" mechanic.
- Any new save key, save version bump, or migration.
- Any new audio file, any synthesis, any voice line.
- A modal, a countdown card, or an input lock.
- The reference game's voluntary "call the storm to replay the area" loop, and its XP
  multiplier. That is a progression feature and needs its own spec and the user's decision.
- Storms that damage or move the machines, the fence or the props.
- Rain, lightning, day and night, or a second weather type.

---

## 10. Risks and how v1 handles them

| Risk | Handling |
|---|---|
| The wall reads as a flat cardboard cut-out | overlap the planes by 30 percent, vary heights, bake a vertical gradient, scroll the texture |
| Fog hides the machine the player is walking to | hard floors at 30 / 85, plus a 12 m visibility assertion in review |
| A hitch when the storm starts | all geometry and the dust buffer built during `initScene()` |
| Two wind loops after a few storms | one loop only; any second Howl is stopped in `clear` and asserted in the soak test |
| Fog or sun values drift after several storms | every phase lerps from stored `fogFrom` values captured at `watch` start, and `forceCalm()` restores absolute values; the three-storm soak compares them |
| The storm is mistaken for a threat | nothing about it changes the numbers, and the shop does not pause it |
| A player quits mid-storm and returns | the storm is session-only, so a reload starts calm; nothing to migrate |

---

## 11. Open questions for the user

1. Should the storm be allowed to cross the lot and dust the machines, or should it visibly
   stop at the fence line? Both are cheap; the second reads as "the lot is safe" and the first
   reads as "the desert wins".
2. Should the first storm be guaranteed to arrive while the player is still on the yard, so
   they see the wall against the sand, or is a random 5 to 12 minute window fine?
3. If the reference game's replay loop is wanted later, does it replace this storm or sit
   beside it as a separate, opt-in action at the hopper?
