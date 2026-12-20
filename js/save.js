/* Desert Spoon — save: SaveStore adapter and save/load validation + persistence. Step zero split of js/game.js (no behavior change). */
'use strict';

/* ---------------- Save adapter (swappable backend) ---------------- */
const SaveStore = {
  // 'local' is what ships. The CrazyGames Data module backend (CgSave in
  // js/cgsdk.js) is behind one flag that is OFF: while it is off every
  // CgSave call answers undefined and every read and write below is
  // localStorage, exactly as on main. Turning CgSave.ENABLED on switches
  // the whole save to the Data module after a one-time import; see the
  // note above CgSave for what that does to an existing player's save.
  backend: 'local',
  prefix: 'desertspoon.',
  async get(key) {
    if (typeof CgSave !== 'undefined' && CgSave.ENABLED) {
      const cloud = CgSave.get(key);
      if (cloud !== undefined) return cloud;
    }
    try { return localStorage.getItem(this.prefix + key); } catch (e) { return null; }
  },
  async set(key, value) {
    if (typeof CgSave !== 'undefined' && CgSave.ENABLED) {
      const ok = CgSave.set(key, value);
      if (ok !== undefined) return ok;
    }
    try { localStorage.setItem(this.prefix + key, value); return true; } catch (e) { return false; }
  },
  async remove(key) {
    if (typeof CgSave !== 'undefined' && CgSave.ENABLED) {
      if (CgSave.remove(key) !== undefined) return;
    }
    try { localStorage.removeItem(this.prefix + key); } catch (e) {}
  }
};


/* ---------------- Save / load (v2: field heights + state) ---------------- */
const SAVE_VERSION = 1;
function b64encode(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 8192) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
  }
  return btoa(s);
}
function b64decode(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function isValidId(map, id) { return typeof id === 'string' && Object.prototype.hasOwnProperty.call(map, id); }
function clampNum(v, min, max, dflt) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return dflt;
  return Math.min(max, Math.max(min, v));
}
/* Validate a parsed save object field by field. Returns null when the save
   is unusable, { versionMismatch: true } for a wrong schema version, or
   { state, field: rawData } with every field repaired to a safe value. */
function validateSave(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.v !== undefined && data.v !== SAVE_VERSION) return { versionMismatch: true };
  const s = JSON.parse(JSON.stringify(DEFAULT_STATE));
  s.money = clampNum(data.money, 0, 1e9, 0);
  s.level = Math.floor(clampNum(data.level, 1, 999, 1));
  s.xp = clampNum(data.xp, 0, xpForLevel(s.level) - 1, 0);
  s.tool = isValidId(TOOLS, data.tool) ? data.tool : 'spoon';
  s.bag = isValidId(BAGS, data.bag) ? data.bag : 'spoonful';
  s.ownedTools = Array.isArray(data.ownedTools) ? [...new Set(data.ownedTools.filter(id => isValidId(TOOLS, id)))] : ['spoon'];
  if (!s.ownedTools.includes('spoon')) s.ownedTools.push('spoon');
  if (!s.ownedTools.includes(s.tool)) s.ownedTools.push(s.tool);
  s.ownedBags = Array.isArray(data.ownedBags) ? [...new Set(data.ownedBags.filter(id => isValidId(BAGS, id)))] : ['spoonful'];
  if (!s.ownedBags.includes('spoonful')) s.ownedBags.push('spoonful');
  if (!s.ownedBags.includes(s.bag)) s.ownedBags.push(s.bag);
  s.loadKg = Math.min(clampNum(data.loadKg, 0, 1e6, 0), BAGS[s.bag].capacity);
  s.totalRemoved = clampNum(data.totalRemoved, 0, 1e12, 0);
  s.muted = data.muted === true;
  s.playSeconds = clampNum(data.playSeconds, 0, 1e9, 0);
  s.stageComplete = data.stageComplete === true;
  // Stage fields (Issue #15): absent in v0.4 saves — default to the yard,
  // and a v0.4 save that had completed the yard keeps the wadi unlocked.
  s.stageId = STAGES.some(st => st.id === data.stageId) ? data.stageId : 'yard';
  s.stagesCleared = Array.isArray(data.stagesCleared)
    ? [...new Set(data.stagesCleared.filter(id => STAGES.some(st => st.id === id)))] : [];
  if (s.stageComplete && !s.stagesCleared.includes(s.stageId)) s.stagesCleared.push(s.stageId);
  s.treasuresFound = Array.isArray(data.treasuresFound)
    ? [...new Set(data.treasuresFound.filter(id => typeof id === 'string'))] : [];
  return { state: s, field: data };
}
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveGame, 400);
}
async function saveGame() {
  const top16 = new Uint16Array(field.top.length);
  for (let i = 0; i < field.top.length; i++) {
    top16[i] = Math.max(0, Math.min(65535, Math.round(field.top[i] / 8 * 65535)));
  }
  const snap = Object.assign({}, state, {
    v: SAVE_VERSION,
    playSeconds: state.playSeconds + (started ? (Date.now() - playStartTs) / 1000 : 0),
    fieldGen: currentStage.fieldGen,
    baseGen: 2, // B7a: tops are on the flat yard base (see restoreField)
    plotStart: field.plotStart,
    fieldTop: b64encode(new Uint8Array(top16.buffer))
  });
  let ok = false;
  try {
    const prev = await SaveStore.get('save.v2');
    if (prev) await SaveStore.set('save.v2.bak', prev); // keep the previous save
    ok = await SaveStore.set('save.v2', JSON.stringify(snap));
  } catch (e) { ok = false; }
  if (!ok && !saveFailedShown) {
    saveFailedShown = true;
    toast('Could not save progress — storage is unavailable');
  }
  return ok;
}
function restoreField(data) {
  if (data.fieldGen !== currentStage.fieldGen || typeof data.plotStart !== 'number' ||
      !Number.isFinite(data.plotStart) || data.plotStart <= 0 ||
      typeof data.fieldTop !== 'string') return; // terrain changed: fresh field, keep progress
  try {
    const u8 = b64decode(data.fieldTop);
    const top16 = new Uint16Array(u8.buffer, u8.byteOffset, u8.length / 2);
    if (top16.length !== field.top.length) return;
    if (data.baseGen === 2) {
      for (let i = 0; i < field.top.length; i++) field.top[i] = top16[i] / 65535 * 8;
    } else {
      // B7a migration, not a refill: a pre-B7a save's tops sit on the
      // old dune base. Shift each top by that cell's base delta
      // (baseNew - baseOld, stored by buildField) so depth per cell
      // is preserved exactly; only error is the 16-bit rounding,
      // under 0.06 mm per cell. No sand is lost or added.
      for (let i = 0; i < field.top.length; i++) {
        field.top[i] = top16[i] / 65535 * 8 + (field.baseShift ? field.baseShift[i] : 0);
      }
      field.baseShift = null;
    }
    field.dirty = { i0: 0, j0: 0, i1: field.nx - 1, j1: field.nz - 1 };
    // The saved plotStart is the baseline kgPerM3 was derived from;
    // keep it on the field so the next save writes the same baseline
    // instead of the fresh field's, which would drift the economy.
    field.plotStart = data.plotStart;
    kgPerM3 = currentStage.totalSandKg / data.plotStart;
  } catch (e) { /* bad field data: keep the fresh field */ }
}
async function loadGame() {
  const raw2 = await SaveStore.get('save.v2');
  if (raw2) {
    let data;
    try { data = JSON.parse(raw2); } catch (e) {
      loadNote = 'Your saved game was damaged, so a fresh game was started.';
      return false;
    }
    const v = validateSave(data);
    if (!v) {
      loadNote = 'Your saved game was damaged, so a fresh game was started.';
      return false;
    }
    if (v.versionMismatch) {
      loadNote = 'Your save is from an incompatible version, so a fresh game was started.';
      return false;
    }
    state = v.state;
    const target = stageById(state.stageId);
    if (target !== currentStage) loadStage(target, { restoreData: data });
    else restoreField(data);
    return true;
  }
  // v1 migration: same validation, fresh field
  const raw1 = await SaveStore.get('save.v1');
  if (!raw1) return false;
  try {
    const data = JSON.parse(raw1);
    const v = validateSave(data);
    if (!v || v.versionMismatch) return false;
    state = v.state;
    return true;
  } catch (e) { return false; }
}
