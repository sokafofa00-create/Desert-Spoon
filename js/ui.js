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
  $('area-pct').textContent = pct.toFixed(1) + '%';
  $('area-kg').textContent = cachedProgress.removedKg.toFixed(1) + ' kg';
  const bag = BAGS[state.bag];
  const load = Math.max(0, Math.min(displayLoadKg(), bag.capacity)); // drains during sell animation
  $('bag-name').textContent = bag.name.toUpperCase();
  $('bag-kg').textContent = load.toFixed(1) + ' / ' + bag.capacity + ' kg';
  $('bag-value').textContent = '$' + (load * sellPrice()).toFixed(2);
  const frac = load / bag.capacity;
  $('bag-fill').style.width = (frac * 100) + '%';
  const ng = $('next-goal');
  if (ng) ng.textContent = nextGoalText();
}
function setPrompt(html) {
  if (html) { promptEl.innerHTML = html; promptEl.style.display = 'block'; }
  else promptEl.style.display = 'none';
}
function toast(msg, ms) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  toastsEl.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 550); }, ms || 2600);
}
