/* Desert Spoon — settings & accessibility (Dave).
   Look sensitivity, sound (master volume, music volume + mute) and graphics quality
   (low / medium / high), applied immediately and persisted across
   reloads. Sensitivity and quality persist through SaveStore (save.js)
   under their own key, like every other save — game code never touches
   the storage backend directly, so the CrazyGames Data module swap
   covers settings too. SaveStore is async, so the panel starts on the
   defaults below and the stored values land a tick later. Sound and
   music volume persist here (settings.v1, via SaveStore) and apply
   through AudioSys.setVolume / setMusicVolume; shop.js's localStorage
   keys remain the pre-load cache and the migration source for players
   from before B4. Mute reuses state.muted through toggleMute(), so the main save
   format is untouched. This panel is the only sound control surface:
   the HUD volume slider / SOUND button were removed from the play
   screen (B4), leaving the M key as the only in-game mute shortcut.
   Loaded last (after skills.js, which calls boot()): boot() builds the
   scene synchronously before its first await, so renderer / sun /
   postFX already exist here and the saved quality can be applied at
   once. core.js reads window.GameSettings.sensitivity in applyLook(). */
'use strict';

const SETTINGS_KEY = 'settings.v1'; // SaveStore adds its own prefix
const QUALITY_PRESETS = {
  // pixelRatio cap, shadow map size (0 = shadows off), bloom on/off.
  // High matches the previous fixed behaviour on desktop; bloom stays
  // off on touch at every level, as before (postFX.bloomOn = !isTouch).
  low:    { pixelRatio: 1,   shadow: 0,    bloom: false },
  medium: { pixelRatio: 1.5, shadow: 1024, bloom: true },
  high:   { pixelRatio: 2,   shadow: 2048, bloom: true }
};

function defaultSettings() {
  // Default preserves the previous fixed behaviour: high on desktop,
  // medium (1024 shadow map) on touch / small screens, matching the
  // isMobile shadow choice initScene() used to make on its own.
  const smallScreen = (typeof isTouch !== 'undefined' && isTouch) || window.innerWidth < 820;
  return { sensitivity: 1, quality: smallScreen ? 'medium' : 'high' };
}

const GameSettings = defaultSettings();
// Fields the player changed before the async load landed: the stored
// value must not overwrite a change made this session.
const settingsChanged = { sensitivity: false, quality: false, volume: false, musicVolume: false, musicEnabled: false };
let settingsLoaded = false; // no persist before the load lands (see below)
let settingsPanel = null;
let settingsOpen = false;
let settingsResumeOnClose = false; // opened mid-game: unpause + relock on close

function persistSettings() {
  // Before the async load lands, a write would clobber the stored copy
  // with defaults in the untouched field; loadSettings persists the
  // merged pair instead. Fire and forget after that: settings already
  // apply this session even if the backend write fails.
  if (!settingsLoaded) return;
  try {
    Promise.resolve(SaveStore.set(SETTINGS_KEY, JSON.stringify({
      sensitivity: GameSettings.sensitivity,
      quality: GameSettings.quality,
      volume: AudioSys.masterVolume,
      musicVolume: AudioSys.musicVolume,
      musicEnabled: AudioSys.musicEnabled
    }))).catch(() => {});
  } catch (e) { /* storage unavailable: settings still apply this session */ }
}

async function loadSettings() {
  let migrated = false; // stored settings predate B4 volume fields
  try {
    const raw = JSON.parse((await SaveStore.get(SETTINGS_KEY)) || 'null');
    if (raw && typeof raw === 'object') {
      const s = Number(raw.sensitivity);
      if (!settingsChanged.sensitivity && Number.isFinite(s)) {
        GameSettings.sensitivity = Math.min(2.5, Math.max(0.3, s));
      }
      if (!settingsChanged.quality &&
          Object.prototype.hasOwnProperty.call(QUALITY_PRESETS, raw.quality)) {
        GameSettings.quality = raw.quality;
      }
      // B4: stored volume wins over the localStorage cache; a missing
      // field keeps the cached level (old players keep their volume)
      // and is written back below so settings.v1 is complete.
      const volumeChanged = settingsChanged.volume;
      const musicChanged = settingsChanged.musicVolume;
      if (raw.volume != null && Number.isFinite(Number(raw.volume))) {
        if (!volumeChanged) AudioSys.setVolume(Number(raw.volume));
      } else migrated = true;
      if (raw.musicVolume != null && Number.isFinite(Number(raw.musicVolume))) {
        if (!musicChanged) AudioSys.setMusicVolume(Number(raw.musicVolume));
      } else migrated = true;
      // B10 fix: music toggle. Backward compatible: a missing field
      // (pre-toggle save) keeps the current state, which defaults to
      // ON, and is written back below so settings.v1 is complete.
      if (raw.musicEnabled != null) {
        if (!settingsChanged.musicEnabled) AudioSys.setMusicEnabled(!!raw.musicEnabled);
      } else migrated = true;
    } else migrated = true;
  } catch (e) { /* storage unavailable or corrupt: defaults */ }
  settingsLoaded = true;
  applyGraphicsQuality();
  syncSettingsUI();
  // Persist any change made before the load landed, now merged with
  // the stored value of the untouched field; also complete a pre-B4
  // settings record with the migrated volume levels.
  if (migrated || settingsChanged.sensitivity || settingsChanged.quality ||
      settingsChanged.volume || settingsChanged.musicVolume ||
      settingsChanged.musicEnabled) persistSettings();
}

/* Apply the quality preset to the live renderer. Safe before the scene
   exists (guards) and safe to call repeatedly: the shadow map is only
   rebuilt when its size actually changes. */
function applyGraphicsQuality() {
  const preset = QUALITY_PRESETS[GameSettings.quality] || QUALITY_PRESETS.high;
  if (typeof renderer === 'undefined' || !renderer) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (typeof sun !== 'undefined' && sun) {
    sun.castShadow = preset.shadow > 0;
    if (preset.shadow > 0 && sun.shadow.mapSize.x !== preset.shadow) {
      sun.shadow.mapSize.set(preset.shadow, preset.shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
  }
  if (typeof postFX !== 'undefined' && postFX) {
    postFX.bloomOn = preset.bloom && !(typeof isTouch !== 'undefined' && isTouch);
    if (postFX.compMat) {
      postFX.compMat.uniforms.uBloomStrength.value = postFX.bloomOn ? 0.38 : 0; // balanced daylight bloom
    }
    postFX.resize(); // render targets follow the new pixel ratio
  }
}

function setSensitivity(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return GameSettings.sensitivity;
  GameSettings.sensitivity = Math.min(2.5, Math.max(0.3, n));
  settingsChanged.sensitivity = true;
  persistSettings();
  return GameSettings.sensitivity;
}

function setQuality(q) {
  if (!Object.prototype.hasOwnProperty.call(QUALITY_PRESETS, q)) return GameSettings.quality;
  GameSettings.quality = q;
  settingsChanged.quality = true;
  persistSettings();
  applyGraphicsQuality();
  return GameSettings.quality;
}

function setVolumeSetting(v) {
  const before = AudioSys.masterVolume;
  const out = AudioSys.setVolume(v);
  if (out !== before) settingsChanged.volume = true;
  return out;
}

function setMusicVolumeSetting(v) {
  const before = AudioSys.musicVolume;
  const out = AudioSys.setMusicVolume(v);
  if (out !== before) settingsChanged.musicVolume = true;
  return out;
}

function setMusicEnabledSetting(on) {
  const before = AudioSys.musicEnabled;
  const out = AudioSys.setMusicEnabled(on);
  if (out !== before) settingsChanged.musicEnabled = true;
  return out;
}

// Any volume change (HUD slider included) persists into settings.v1,
// not only changes made inside this panel. persistSettings() itself
// no-ops until the async load has landed.
AudioSys.onVolumeChange = kind => {
  if (kind === 'musicVolume') settingsChanged.musicVolume = true;
  else if (kind === 'musicEnabled') settingsChanged.musicEnabled = true;
  else settingsChanged.volume = true;
  persistSettings();
};

/* ---- Panel (DOM built here, same pattern as skills.js / shop.js) ---- */
function buildSettingsUI() {
  if (settingsPanel) return;
  settingsPanel = document.createElement('div');
  settingsPanel.id = 'settings-panel';
  settingsPanel.style.cssText = 'position:fixed;inset:0;z-index:70;display:none;align-items:center;' +
    'justify-content:center;background:rgba(15,23,42,.72);pointer-events:auto;' +
    'padding:var(--safe-top,0px) var(--safe-right,0px) var(--safe-bottom,0px) var(--safe-left,0px);';
  settingsPanel.setAttribute('role', 'dialog');
  settingsPanel.setAttribute('aria-modal', 'true');
  settingsPanel.setAttribute('aria-labelledby', 'settings-title');
  const row = 'display:flex;align-items:center;justify-content:space-between;gap:16px;margin:14px 0;';
  const label = 'font:700 13px system-ui,sans-serif;letter-spacing:.06em;color:#e2e8f0;';
  settingsPanel.innerHTML =
    '<div class="ds-settings-card" style="background:rgba(30,41,59,.97);border:1px solid rgba(148,163,184,.45);border-radius:16px;' +
    'padding:20px 22px;width:min(420px,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;' +
    'color:#e2e8f0;font-family:system-ui,sans-serif;">' +
    '<div style="display:flex;align-items:baseline;gap:12px;">' +
    '<b id="settings-title" style="font-size:20px;letter-spacing:.08em;">SETTINGS</b>' +
    '<span style="flex:1;"></span>' +
    '<button id="settings-close" style="pointer-events:auto;background:none;border:1px solid rgba(148,163,184,.5);' +
    'border-radius:8px;color:#e2e8f0;padding:6px 10px;cursor:pointer;font:600 11px system-ui,sans-serif;">CLOSE [Esc]</button>' +
    '</div>' +
    '<div class="ds-settings-tabs">' +
    '<button class="ds-settings-tab active" data-pane="sound">SOUND</button>' +
    '<button class="ds-settings-tab" data-pane="game">GAME</button>' +
    '<button class="ds-settings-tab" data-pane="controls">CONTROLS</button>' +
    '</div>' +
    '<div class="ds-settings-pane" data-pane="game">' +
    '<div style="' + row + '">' +
    '<label for="settings-sensitivity" style="' + label + '">LOOK SENSITIVITY</label>' +
    '<span style="display:flex;align-items:center;gap:8px;">' +
    '<input id="settings-sensitivity" type="range" min="30" max="250" step="5" ' +
    'style="width:140px;accent-color:#f59e0b;cursor:pointer;" aria-label="Look sensitivity">' +
    '<output id="settings-sensitivity-val" style="min-width:38px;text-align:right;font:700 12px system-ui,sans-serif;"></output>' +
    '</span></div></div>' +
    '<div class="ds-settings-pane active" data-pane="sound">' +
    '<div style="' + row + '">' +
    '<label for="settings-volume" style="' + label + '">SOUND VOLUME</label>' +
    '<span style="display:flex;align-items:center;gap:8px;">' +
    '<input id="settings-volume" type="range" min="0" max="100" step="1" ' +
    'style="width:140px;accent-color:#f59e0b;cursor:pointer;" aria-label="Sound volume">' +
    '<output id="settings-volume-val" style="min-width:38px;text-align:right;font:700 12px system-ui,sans-serif;"></output>' +
    '</span></div>' +
    '<div style="' + row + '">' +
    '<label for="settings-music-volume" style="' + label + '">MUSIC VOLUME</label>' +
    '<span style="display:flex;align-items:center;gap:8px;">' +
    '<input id="settings-music-volume" type="range" min="0" max="100" step="1" ' +
    'style="width:140px;accent-color:#f59e0b;cursor:pointer;" aria-label="Music volume">' +
    '<output id="settings-music-volume-val" style="min-width:38px;text-align:right;font:700 12px system-ui,sans-serif;"></output>' +
    '</span></div>' +
    '<div style="' + row + '">' +
    '<label id="settings-music-label" for="settings-music-enabled" style="' + label + '">MUSIC</label>' +
    '<input id="settings-music-enabled" type="checkbox" style="width:20px;height:20px;accent-color:#f59e0b;cursor:pointer;" aria-label="Music on or off">' +
    '</div>' +
    '<div style="' + row + '">' +
    '<label for="settings-mute" style="' + label + '">MUTE</label>' +
    '<input id="settings-mute" type="checkbox" style="width:20px;height:20px;accent-color:#f59e0b;cursor:pointer;" aria-label="Mute sound">' +
    '</div>' +
    '</div><div class="ds-settings-pane" data-pane="game">' +
    '<div style="' + row + '">' +
    '<label for="settings-quality" style="' + label + '">GRAPHICS QUALITY</label>' +
    '<select id="settings-quality" style="pointer-events:auto;background:#1e293b;color:#e2e8f0;' +
    'border:1px solid rgba(148,163,184,.5);border-radius:8px;padding:7px 10px;cursor:pointer;' +
    'font:700 13px system-ui,sans-serif;" aria-label="Graphics quality">' +
    '<option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>' +
    '</select></div>' +
    '</div>' +
    '<div class="ds-settings-pane" data-pane="controls">' +
    '<div class="ds-control-row"><span>Move</span><span class="ds-key-chip">W A S D</span></div>' +
    '<div class="ds-control-row"><span>Sprint</span><span class="ds-key-chip">SHIFT</span></div>' +
    '<div class="ds-control-row"><span>Jump</span><span class="ds-key-chip">SPACE</span></div>' +
    '<div class="ds-control-row"><span>Dig (hold)</span><span class="ds-key-chip">MOUSE</span></div>' +
    '<div class="ds-control-row"><span>Use / sell / buy</span><span class="ds-key-chip">E</span></div>' +
    '<div class="ds-control-row"><span>Look</span><span class="ds-key-chip">MOUSE</span></div>' +
    '<div class="ds-control-row"><span>Sandstorm ability</span><span class="ds-key-chip">Q</span></div>' +
    '<div class="ds-control-row"><span>Skills</span><span class="ds-key-chip">K</span></div>' +
    '<div class="ds-control-row"><span>Pause / menu</span><span class="ds-key-chip">P</span></div>' +
    '<div class="ds-control-row"><span>Mute</span><span class="ds-key-chip">M</span></div>' +
    '</div>' +
    '<div style="font-size:12px;color:#94a3b8;margin-top:6px;">Changes apply immediately and are saved on this device.</div>' +
    '</div>';
  document.body.appendChild(settingsPanel);

  const sens = $('settings-sensitivity'), sensVal = $('settings-sensitivity-val');
  const vol = $('settings-volume'), volVal = $('settings-volume-val');
  const musicVol = $('settings-music-volume'), musicVolVal = $('settings-music-volume-val');
  const musicEnabled = $('settings-music-enabled');
  const mute = $('settings-mute'), quality = $('settings-quality');

  sens.addEventListener('input', () => {
    setSensitivity(Number(sens.value) / 100);
    sensVal.textContent = Math.round(GameSettings.sensitivity * 100) + '%';
  });
  vol.addEventListener('input', () => {
    AudioSys.setVolume(Number(vol.value) / 100);
    volVal.textContent = Math.round(AudioSys.masterVolume * 100) + '%';
    // Dragging up from mute un-mutes.
    if (state.muted && AudioSys.masterVolume > 0) { toggleMute(); syncSettingsUI(); }
  });
  musicVol.addEventListener('input', () => {
    // Music level only: dragging it never un-mutes (mute is master)
    // and never starts the loop before the game/a gesture does.
    setMusicVolumeSetting(Number(musicVol.value) / 100);
    musicVolVal.textContent = Math.round(AudioSys.musicVolume * 100) + '%';
  });
  musicEnabled.addEventListener('change', () => {
    if (state.muted) { syncSettingsUI(); return; }
    setMusicEnabledSetting(musicEnabled.checked);
    syncMusicVolumeUI();
  });
  mute.addEventListener('change', () => {
    if (!!state.muted !== mute.checked) toggleMute();
    syncSettingsUI();
  });
  quality.addEventListener('change', () => setQuality(quality.value));
  // Game keys (WASD/M/K) must not fire while a control has focus.
  settingsPanel.addEventListener('keydown', e => {
    if (e.key !== 'Escape') e.stopPropagation();
  });
  $('settings-close').addEventListener('click', closeSettings);
  settingsPanel.querySelectorAll('.ds-settings-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      settingsPanel.querySelectorAll('.ds-settings-tab').forEach(t =>
        t.classList.toggle('active', t === tab));
      settingsPanel.querySelectorAll('.ds-settings-pane').forEach(pane =>
        pane.classList.toggle('active', pane.dataset.pane === tab.dataset.pane));
      if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
    });
  });
  settingsPanel.addEventListener('click', e => { if (e.target === settingsPanel) closeSettings(); });

  // Entry points: start screen and pause screen.
  for (const [screenId, btnId] of [['start-screen', 'settings-btn-start'],
                                   ['pause-screen', 'settings-btn-pause']]) {
    const screen = $(screenId);
    if (!screen || $(btnId)) continue;
    const btn = document.createElement('button');
    btn.id = btnId;
    btn.className = 'big-btn secondary';
    btn.textContent = 'SETTINGS';
    btn.addEventListener('click', openSettings);
    const note = screen.querySelector('.small-note');
    if (note) screen.insertBefore(btn, note); else screen.appendChild(btn);
  }
}

// Music off: slider disabled and its readout greyed to '--', so a
// leftover level (e.g. 100%) never reads as "music is playing".
function syncMusicVolumeUI() {
  const musicVol = $('settings-music-volume');
  const musicVolVal = $('settings-music-volume-val');
  if (!musicVol || !musicVolVal) return;
  /* Master mute wins in the presentation too: MUSIC never shows as
     checked at the same time as MUTE. The stored music preference is
     preserved and reappears when the player unmutes. */
  const audible = AudioSys.musicEnabled && !state.muted;
  musicVol.value = String(Math.round(AudioSys.musicVolume * 100));
  musicVol.disabled = !audible;
  musicVolVal.textContent = audible
    ? Math.round(AudioSys.musicVolume * 100) + '%' : '--';
  musicVolVal.style.color = audible ? '' : '#64748b';
  const musicEnabled = $('settings-music-enabled');
  if (musicEnabled) {
    musicEnabled.checked = audible;
    musicEnabled.disabled = !!state.muted;
  }
  const musicLabel = $('settings-music-label');
  if (musicLabel) musicLabel.textContent = state.muted ? 'MUSIC (MUTED)' : 'MUSIC';
}

function syncSettingsUI() {
  if (!settingsPanel) return;
  const sens = $('settings-sensitivity');
  sens.value = String(Math.round(GameSettings.sensitivity * 100));
  $('settings-sensitivity-val').textContent = Math.round(GameSettings.sensitivity * 100) + '%';
  const vol = $('settings-volume');
  vol.value = String(Math.round(AudioSys.masterVolume * 100));
  $('settings-volume-val').textContent = Math.round(AudioSys.masterVolume * 100) + '%';
  $('settings-mute').checked = !!state.muted;
  syncMusicVolumeUI();
  $('settings-quality').value = GameSettings.quality;
}

function openSettings() {
  buildSettingsUI();
  if (settingsOpen) return;
  settingsOpen = true;
  // Freeze the world while choosing, like the shop / skill tree. Pausing
  // before exiting pointer lock keeps pointerlockchange from also
  // raising the pause screen underneath.
  settingsResumeOnClose = !!(typeof started !== 'undefined' && started && !paused && !shopOpen);
  if (settingsResumeOnClose) paused = true;
  if (document.pointerLockElement) document.exitPointerLock();
  syncSettingsUI();
  settingsPanel.style.display = 'flex';
  if (typeof AudioSys !== 'undefined') AudioSys.duckMusic(true, 'settings'); // B10
  if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
  $('settings-close').focus();
}

function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  if (settingsPanel) settingsPanel.style.display = 'none';
  if (typeof AudioSys !== 'undefined') AudioSys.duckMusic(false, 'settings'); // B10
  if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
  if (settingsResumeOnClose) {
    settingsResumeOnClose = false;
    paused = false;
    playStartTs = Date.now();
    if (started && !isTouch) lockPointer();
    if (typeof clock !== 'undefined' && clock) clock.getDelta();
  }
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && settingsOpen) closeSettings();
});

/* Public surface for tests and the other agents' waves. */
window.GameSettings = {
  get sensitivity() { return GameSettings.sensitivity; },
  get quality() { return GameSettings.quality; },
  get volume() { return AudioSys.masterVolume; },
  get musicVolume() { return AudioSys.musicVolume; },
  get musicEnabled() { return AudioSys.musicEnabled; },
  get open() { return settingsOpen; },
  setSensitivity, setQuality, applyGraphicsQuality,
  setVolume: setVolumeSetting, setMusicVolume: setMusicVolumeSetting,
  setMusicEnabled: setMusicEnabledSetting,
  openSettings, closeSettings
};

buildSettingsUI();
applyGraphicsQuality(); // defaults now; loadSettings re-applies stored quality
loadSettings();
