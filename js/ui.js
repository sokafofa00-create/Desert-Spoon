/* Desert Spoon — ui: floating text, HUD, prompts and toasts. Step zero split of js/game.js (no behavior change). */
'use strict';

/* ---- floating +kg / +$ text (pooled DOM) ---- */
function spawnFloater(text, cls) {
  const el = document.createElement('div');
  el.className = 'floater ' + (cls || '');
  el.textContent = text;
  el.style.left = (50 + (Math.random() * 10 - 5)) + '%';
  el.style.top = (42 + Math.random() * 6) + '%';
  $('floaters').appendChild(el);
  setTimeout(() => el.remove(), 700);
}


/* ---------------- HUD ---------------- */
function nextGoalText() {
  const items = [
    ...Object.values(TOOLS).filter(t => t.id !== 'spoon' && !state.ownedTools.includes(t.id)),
    ...Object.values(BAGS).filter(b => b.id !== 'spoonful' && !state.ownedBags.includes(b.id))
  ].sort((a, b) => a.price - b.price);
  if (!items.length) return 'All gear owned — clear the yard!';
  const it = items[0];
  return 'Next: ' + it.name + ' — $' + it.price + (state.money >= it.price ? ' (you can buy it!)' : '');
}
function updateHUD() {
  $('money-val').textContent = displayedMoney.toFixed(2);
  $('level-badge').textContent = state.level;
  const need = xpForLevel(state.level);
  $('xp-fill').style.width = Math.min(100, state.xp / need * 100) + '%';
  $('xp-text').textContent = Math.floor(state.xp) + ' / ' + need + ' XP';
  const tool = TOOLS[state.tool];
  $('tool-line').textContent = tool.name + ' · ' + tool.rate + ' kg/s';
  const pct = cachedProgress.pct;
  if (currentStage) {
    $('area-name').textContent = 'STAGE ' + (STAGES.indexOf(currentStage) + 1) + ' · ' + currentStage.name;
    const priceEl = $('area-price');
    if (priceEl) priceEl.textContent = '$' + sellPrice().toFixed(2) + '/kg';
  }
  $('area-fill').style.width = pct + '%';
  /* Finds counter + world figure (ART-DIRECTION 4.10): finds in the current
     stage from state.treasuresFound, world as the average stage completion
     (cleared stages 100%, current stage from cachedProgress, rest 0%).
     No new state, no save change. */
  const findsEl = $('area-finds'), worldEl = $('area-world');
  if (findsEl && currentStage) {
    const total = currentStage.treasures.length;
    const found = currentStage.treasures.filter(t => state.treasuresFound.includes(t.id)).length;
    findsEl.textContent = found + '/' + total;
  }
  if (worldEl) {
    let sum = 0;
    for (const s of STAGES) {
      if (s === currentStage) sum += Math.max(pct, state.stagesCleared.includes(s.id) ? 100 : 0);
      else if (state.stagesCleared.includes(s.id)) sum += 100;
    }
    worldEl.textContent = Math.round(sum / STAGES.length) + '%';
  }
  const bag = BAGS[state.bag];
  const load = Math.max(0, Math.min(displayLoadKg(), bag.capacity)); // drains during sell animation
  $('bag-name').textContent = bag.name.toUpperCase();
  $('bag-kg').textContent = load.toFixed(1) + ' / ' + bag.capacity + ' kg';
  $('bag-value').textContent = '$' + (load * sellPrice()).toFixed(2);
  const frac = load / bag.capacity;
  const bagFill = $('bag-fill');
  bagFill.style.width = (frac * 100) + '%';
  /* Meter colour states (4.10), class written only when the state changes. */
  const bagState = frac >= 1 ? 'full' : frac >= 0.6 ? 'mid' : '';
  if (bagState !== updateHUD._bagState) {
    updateHUD._bagState = bagState;
    bagFill.classList.toggle('mid', bagState === 'mid');
    bagFill.classList.toggle('full', bagState === 'full');
  }
  const ng = $('next-goal');
  if (ng) ng.textContent = nextGoalText();
  updateDailyChallenge();
}
function setPrompt(html) {
  /* The E key renders as a square key chip (index.html .key-chip), the
     other prompt highlights stay plain gold <b>. */
  if (html) { promptEl.innerHTML = html.replace('<b>E</b>', '<span class="key-chip">E</span>'); promptEl.style.display = 'block'; }
  else promptEl.style.display = 'none';
}
function toast(msg, ms) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  toastsEl.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 550); }, ms || 2600);
}

/* ---- Storm HUD bits (PHASE4-STORMS 3.5 + s.8, Dave PR 4) ----
   One north chevron under the toast stack (index.html #storm-chevron,
   in flow below #toasts so they never overlap) and one warning toast at
   the start of `watch`. The chevron is a static DOM node: its opacity is
   written only when the on/off value actually changes, never per frame. */
let stormHintOn = null;
function setStormHint(on) {
  on = !!on;
  if (on === stormHintOn) return;
  stormHintOn = on;
  const el = $('storm-chevron');
  if (el) el.style.opacity = on ? '1' : '0';
}
/* Synced from the storm update itself: core.js updateStorm() calls this
   after every clock tick (ART-DIRECTION s.7 bans hidden setInterval
   timers). The phase guard means the per-frame call writes nothing
   unless the phase actually changed: chevron on through watch/wall/pass,
   fading out at the start of clear; exactly one toast per entry into
   watch, and setStormHint still writes opacity only on change. */
let stormHintPhase = 'calm';
function updateStormHint() {
  if (typeof stormState === 'undefined') return;
  const phase = stormState.phase;
  if (phase === stormHintPhase) return;
  const prev = stormHintPhase;
  stormHintPhase = phase;
  setStormHint(phase === 'watch' || phase === 'wall' || phase === 'pass');
  if (phase === 'watch' && prev !== 'watch' && typeof started !== 'undefined' && started) {
    toast('DUST WALL FROM THE NORTH', 4000);
  }
}

/* ---- Daily challenge (Option A wave, Dave) ----
   Dig DAILY_GOAL_KG in one local calendar day for a one-off $40.
   State lives under its own SaveStore key ('daily.v1', same pattern as
   skills.v1): { date: 'YYYY-MM-DD' (local), baseline, claimed }, where
   baseline is state.totalRemoved the first time that date is seen, so
   progress is totalRemoved - baseline and survives a reload. The reward
   is claimed automatically, exactly once: claimed is set and persisted
   before the money is granted, so a reload or a re-entrant HUD tick can
   never pay twice. A date change during play starts a fresh challenge
   from the then-current totalRemoved; a wiped save clears the record
   (wipeSaveAndReset is wrapped below, same pattern as skills.js).
   ui.js loads before save.js, so SaveStore is only touched from inside
   functions that run after every script has loaded, and the record is
   loaded lazily on the first HUD tick (boot calls updateHUD only after
   loadGame, so totalRemoved already reflects the restored save).
   updateHUD runs per frame, so the indicator text is written only when
   it actually changes, and there is no extra timer. */
const DAILY_GOAL_KG = 30;
const DAILY_REWARD = 40;
let daily = null; // { date, baseline, claimed } once loaded or created
let dailyLoaded = false;
let dailyLoadStarted = false;
let dailyLoadGen = 0; // bumped on wipe so an in-flight load is discarded
let dailyEl = null;
let dailyShownText = null;
function dailyTodayKey() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
}
function dailySanitize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return null;
  if (typeof raw.baseline !== 'number' || !Number.isFinite(raw.baseline)) return null;
  return {
    date: raw.date,
    baseline: Math.min(1e12, Math.max(0, raw.baseline)),
    claimed: raw.claimed === true
  };
}
function saveDaily() {
  if (!daily || typeof SaveStore === 'undefined') return;
  try { SaveStore.set('daily.v1', JSON.stringify(daily)); } catch (e) {}
}
function startDaily(today) {
  daily = { date: today, baseline: Math.max(0, state.totalRemoved || 0), claimed: false };
  saveDaily();
}
async function loadDaily() {
  const gen = dailyLoadGen;
  /* totalRemoved at first sight of today: the baseline if there is no
     saved record for today, captured before the async read. */
  const seenAt = Math.max(0, state.totalRemoved || 0);
  let saved = null;
  try {
    if (typeof SaveStore !== 'undefined') {
      const raw = await SaveStore.get('daily.v1');
      if (raw) saved = dailySanitize(JSON.parse(raw));
    }
  } catch (e) { saved = null; }
  if (gen !== dailyLoadGen) return; // wiped while loading: keep the wipe
  dailyLoaded = true;
  const today = dailyTodayKey();
  if (saved && saved.date === today) daily = saved;
  else { daily = { date: today, baseline: seenAt, claimed: false }; saveDaily(); }
}
function dailyElement() {
  if (dailyEl) return dailyEl;
  const host = $('hud-tl');
  if (!host) return null;
  /* In flow under #next-goal inside the existing panel, so it can never
     cover another HUD element; styled like #next-goal. */
  dailyEl = document.createElement('div');
  dailyEl.id = 'daily-challenge';
  dailyEl.style.cssText = 'font-size:12px;color:#fde68a;margin-top:3px;font-weight:700;';
  host.appendChild(dailyEl);
  return dailyEl;
}
function updateDailyChallenge() {
  const el = dailyElement();
  if (!dailyLoaded) {
    if (!dailyLoadStarted) { dailyLoadStarted = true; loadDaily(); }
    const loading = 'Daily: dig 0.0 / ' + DAILY_GOAL_KG + ' kg \u00b7 $' + DAILY_REWARD;
    if (el && dailyShownText !== loading) { dailyShownText = loading; el.textContent = loading; }
    return;
  }
  const today = dailyTodayKey();
  if (!daily || daily.date !== today) startDaily(today); // new local day
  const progress = Math.max(0, Math.min(DAILY_GOAL_KG, (state.totalRemoved || 0) - daily.baseline));
  if (!daily.claimed && progress >= DAILY_GOAL_KG - 1e-9) {
    daily.claimed = true; // guard first, persisted before paying
    saveDaily();
    state.money += DAILY_REWARD;
    if (typeof saveSoon === 'function') saveSoon(); // persist the reward
    toast('Daily challenge complete \u00b7 +$' + DAILY_REWARD, 3600);
  }
  /* Floor to a tenth so the indicator never reads 30.0 before the claim. */
  const shown = (Math.floor(progress * 10) / 10).toFixed(1);
  const text = daily.claimed
    ? 'Daily complete \u00b7 +$' + DAILY_REWARD + ' claimed'
    : 'Daily: dig ' + shown + ' / ' + DAILY_GOAL_KG + ' kg \u00b7 $' + DAILY_REWARD;
  if (el && text !== dailyShownText) { dailyShownText = text; el.textContent = text; }
}
/* A wiped save must not keep the old challenge: wrap core's reset the
   same way skills.js does (skills loads after ui, so its wrapper chains
   onto this one). The next HUD tick starts a fresh challenge for the
   new game from the post-wipe totalRemoved. */
if (typeof wipeSaveAndReset === 'function') {
  const dailyBaseWipeSaveAndReset = wipeSaveAndReset;
  wipeSaveAndReset = async function () {
    dailyLoadGen++;
    await dailyBaseWipeSaveAndReset();
    daily = null;
    dailyLoaded = true;
    dailyLoadStarted = true;
    dailyShownText = null;
    try {
      if (typeof SaveStore !== 'undefined') await SaveStore.remove('daily.v1');
    } catch (e) {}
  };
}
