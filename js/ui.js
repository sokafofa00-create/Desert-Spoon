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

/* Pickup floaters ("+0.5 kg") accumulate into one live element, so a fast
   vacuum reads "+1.5 kg" instead of three overlapping "+0.5 kg". It sits
   up-left of the crosshair: the held tool hangs in from the bottom-right
   with its head at the crosshair, so the old centre-of-frame spot landed
   on the nozzle and covered the tool. */
const PICKUP_FLOATER_AT = { x: 41, y: 33 };
let pickupFloater = null, pickupKg = 0, pickupTimer = 0;
function spawnPickupFloater(kg) {
  pickupKg += kg;
  const text = '+' + pickupKg.toFixed(1) + ' kg';
  let el = pickupFloater;
  if (!el || !el.isConnected) {
    el = document.createElement('div');
    el.className = 'floater';
    el.style.left = (PICKUP_FLOATER_AT.x + (Math.random() * 6 - 3)) + '%';
    el.style.top = (PICKUP_FLOATER_AT.y + (Math.random() * 4 - 2)) + '%';
    $('floaters').appendChild(el);
    pickupFloater = el;
  } else {
    // restart the float-up so the running total stays legible
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  el.textContent = text;
  clearTimeout(pickupTimer);
  pickupTimer = setTimeout(() => {
    el.remove();
    if (pickupFloater === el) { pickupFloater = null; pickupKg = 0; }
  }, 700);
}


/* ---------------- HUD ---------------- */
function formatMoneyValue(n) {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}
function formatMoneyWhole(n) {
  return Math.round(Number(n || 0)).toLocaleString('en-US');
}
function nextGoalText() {
  /* First-session objective: one concrete action at a time until the
     first two upgrades are owned. Derived from saved state only, so a
     returning player resumes at the right step with no save change. */
  const firstBag = BAGS.smallBag, firstTool = TOOLS.trowel;
  if (!state.ownedBags.includes(firstBag.id)) {
    if (state.money >= firstBag.price) {
      return 'Goal: buy the Small Bag ($' + firstBag.price + ') at the Supply Terminal';
    }
    if (state.loadKg >= bagCapacity() * 0.995) {
      return 'Goal: sell your full sack at the yellow hopper';
    }
    return 'Goal: dig sand and fill your ' + bagCapacity() + ' kg sack (' +
      state.loadKg.toFixed(1) + ' / ' + bagCapacity() + ' kg)';
  }
  if (!state.ownedTools.includes(firstTool.id)) {
    if (state.money >= firstTool.price) {
      return 'Goal: buy the Garden Trowel ($' + firstTool.price + ') at the Supply Terminal';
    }
    if (state.loadKg > 0 && state.money + state.loadKg * sellPrice() >= firstTool.price) {
      return 'Goal: sell at the hopper, then buy the Garden Trowel';
    }
    return 'Goal: dig and sell sand to earn $' + firstTool.price +
      ' for the Garden Trowel';
  }
  /* Shop ladder (docs/SHOP-LADDER.md 5.1): never name a tier from an
     area the player has not reached — the HUD goal must be buyable.
     areaReached() (js/shop.js) is the same derived gate lockReason()
     uses; tiers without an `area` always pass. */
  const unowned = [
    ...Object.values(TOOLS).filter(t => t.id !== 'spoon' && !state.ownedTools.includes(t.id)),
    ...Object.values(BAGS).filter(b => b.id !== 'spoonful' && !state.ownedBags.includes(b.id))
  ];
  const items = unowned
    .filter(it => typeof areaReached !== 'function' || areaReached(it.area))
    .sort((a, b) => a.price - b.price);
  if (!items.length) return (unowned.length ? 'Clear the ' : 'All gear owned — clear the ') +
    (currentStage ? currentStage.name.toLowerCase() : 'yard') + '!';
  const it = items[0];
  return 'Next: ' + it.name + ' — $' + formatMoneyWhole(it.price) + (state.money >= it.price ? ' (you can buy it!)' : '');
}
function updateHUD() {
  $('money-val').textContent = formatMoneyValue(displayedMoney);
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
  $('bag-value').textContent = '$' + formatMoneyValue(load * sellPrice());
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
  if (ng) {
    ng.textContent = nextGoalText();
    const canBuy = typeof shopAffordableTabs === 'function' ? shopAffordableTabs().any : false;
    ng.classList.toggle('buyable', canBuy);
  }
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
