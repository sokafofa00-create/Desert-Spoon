# Desert Spoon — audio credits

All files in this folder are real recorded sound effects, downloaded 2026-12-11,
trimmed of leading silence and normalised with ffmpeg (one-shots ≈ −14 LUFS,
footsteps/UI ≈ −16 LUFS, wind loop −20 LUFS; mono 44.1 kHz, MP3 96 kbps).
No file was synthesised from scratch except `cha-ching.mp3`, which is a mix of
two CC0 recordings (see below). No BBC Sound Effects Archive material is used.
The three `music-*.mp3` beds are generated tracks supplied by Ahmed and added
2026-12-16; their licensing is Ahmed's responsibility (see the table).

## Sources

- **Kenney audio packs — CC0 1.0 Universal (public domain, commercial use OK,
  no attribution required).** Pack pages + zip downloads:
  - Interface Sounds — https://kenney.nl/assets/interface-sounds
    (zip: https://kenney.nl/media/pages/assets/interface-sounds/fa43c1dd4d-1677589452/kenney_interface-sounds.zip)
  - Impact Sounds — https://kenney.nl/assets/impact-sounds
    (zip: https://kenney.nl/media/pages/assets/impact-sounds/87b4ddecda-1677589768/kenney_impact-sounds.zip)
  - RPG Audio — https://kenney.nl/assets/rpg-audio
    (zip: https://kenney.nl/media/pages/assets/rpg-audio/8e99002d76-1677590336/kenney_rpg-audio.zip)
- **Mixkit — Mixkit License (free, commercial use OK, no attribution required).**
  Direct asset (preview) MP3 URLs listed per file below; listing pages:
  https://mixkit.co/free-sound-effects/discover/shovel/ ,
  https://mixkit.co/free-sound-effects/discover/sand/ ,
  https://mixkit.co/free-sound-effects/discover/coins/ ,
  https://mixkit.co/free-sound-effects/discover/level-up/
- **SpritePilot ambient loops — CC0 1.0 Universal.**
  https://spritepilot.com/free-game-assets/sound-effects/ambient

## Files

| File | Source | Licence |
|---|---|---|
| `dig-1.mp3` (0.28 s) | Mixkit “Garden shovel stab” — https://assets.mixkit.co/active_storage/sfx/1918/1918-preview.mp3 | Mixkit License |
| `dig-2.mp3` (0.30 s) | Mixkit “Hard shovel stab” — https://assets.mixkit.co/active_storage/sfx/1923/1923-preview.mp3 | Mixkit License |
| `dig-3.mp3` (0.34 s) | Mixkit “Garden digging single”, slice 0.18–0.53 s — https://assets.mixkit.co/active_storage/sfx/1916/1916-preview.mp3 | Mixkit License |
| `dig-4.mp3` (0.33 s) | Mixkit “Digging in the garden”, slice 0.90–1.25 s — https://assets.mixkit.co/active_storage/sfx/1915/1915-preview.mp3 | Mixkit License |
| `step-sand-1.mp3` (0.37 s) | Kenney Impact Sounds `footstep_snow_000.ogg` (soft crunch, used as sand step) | CC0 |
| `step-sand-2.mp3` (0.37 s) | Kenney Impact Sounds `footstep_snow_001.ogg` | CC0 |
| `step-sand-3.mp3` (0.37 s) | Kenney Impact Sounds `footstep_snow_002.ogg` | CC0 |
| `step-hard-1.mp3` (0.10 s) | Kenney Impact Sounds `footstep_concrete_000.ogg` | CC0 |
| `step-hard-2.mp3` (0.10 s) | Kenney Impact Sounds `footstep_concrete_001.ogg` | CC0 |
| `step-hard-3.mp3` (0.11 s) | Kenney Impact Sounds `footstep_concrete_002.ogg` | CC0 |
| `wind-loop.mp3` (26.4 s) | SpritePilot “Desert wind” (13.2 s seamless loop, played twice end-to-end) — https://spritepilot.com/free-assets/sound-effects/ambient/desert-wind.mp3 | CC0 |
| `wind-loop.ogg` (26.4 s) | Same SpritePilot “Desert wind” source, OGG Vorbis — https://spritepilot.com/free-assets/sound-effects/ambient/desert-wind.ogg — **use this one for looping: OGG is gapless, MP3 adds encoder padding** | CC0 |
| `coin-1.mp3` (0.35 s) | Mixkit “Coins sound”, slice 0–0.37 s — https://assets.mixkit.co/active_storage/sfx/2003/2003-preview.mp3 | Mixkit License |
| `coin-2.mp3` (0.29 s) | Kenney RPG Audio `handleCoins2.ogg` | CC0 |
| `cha-ching.mp3` (0.93 s) | **Composite (mixed with ffmpeg):** Kenney Interface Sounds `glass_001.ogg` (bell ping) + Kenney RPG Audio `handleCoins.ogg` (coin cascade, delayed 80 ms) | CC0 (both parts) |
| `level-up.mp3` (1.95 s) | Mixkit “Game experience level increased”, trimmed of trailing silence — https://assets.mixkit.co/active_storage/sfx/2062/2062-preview.mp3 | Mixkit License |
| `ui-click.mp3` (0.10 s) | Kenney Interface Sounds `click_001.ogg` | CC0 |
| `ui-buy.mp3` (0.29 s) | Kenney Interface Sounds `confirmation_001.ogg` | CC0 |
| `ui-error.mp3` (0.10 s) | Kenney Interface Sounds `error_004.ogg` (low buzz) | CC0 |
| `sand-pour.mp3` (0.83 s) | Mixkit “Sand swish”, slice 0–0.85 s — https://assets.mixkit.co/active_storage/sfx/1494/1494-preview.mp3 | Mixkit License |
| `thud.mp3` (0.50 s) | Kenney Impact Sounds `impactSoft_heavy_000.ogg` (low thud) | CC0 |
| `music-menu.mp3` (45.6 s) | Generated music track supplied by Ahmed (menu bed), added 2026-12-16 | Licence is Ahmed's responsibility |
| `music-main.mp3` (90 s) | Generated music track supplied by Ahmed (main gameplay bed), added 2026-12-16 | Licence is Ahmed's responsibility |
| `music-storm.mp3` (60 s) | Generated music track supplied by Ahmed (storm bed), added 2026-12-16 | Licence is Ahmed's responsibility |

## Notes / substitutions

- **Pixabay could not be used:** pixabay.com pages return empty/blocked
  responses to direct download in this environment and the domain is blocked
  for page reads, so no Pixabay CDN URL could be verified. Nothing was taken
  from Pixabay.
- **Freesound was skipped** as instructed (downloads require an account).
- **No true cash-register recording** was available from Kenney or Mixkit
  (Mixkit “register” search returns nothing), so `cha-ching.mp3` is a
  bell-ping + coins composite from two Kenney CC0 files instead.
- **Sand footsteps:** no source had a dedicated “footsteps on sand” file;
  Kenney’s soft snow-crunch steps are the closest single-step crunch and are
  used for `step-sand-*`. Hard steps use Kenney concrete steps.
- **Kenney Music Jingles** could not be downloaded (its zip link is not
  exposed on the asset page and the constructed URL returns a script, not a
  zip), so the level-up fanfare comes from Mixkit instead.
- Total audio: 21 files, 696 KB (well under the 3 MB budget).
- Howler.js 2.2.4 (MIT) is vendored separately at `../vendor/howler.min.js`
  (36,173 bytes, downloaded from cdnjs).
