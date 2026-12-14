/* Desert Spoon — skills: skill tree (Phase 3), bag/tool helpers, XP/levels,
   top-level UI event wiring, and the boot() invocation (last, after all
   files load). */
'use strict';

/* ============================================================================
   SKILL TREE (Phase 3, wave 1 — this file only)

   Three branches (Digging / Hauling & Trade / Wisdom), three tiers each:
   a 5-rank opener, mid skills gated by prerequisite ranks, and a 1-rank
   capstone costing 2 points. Points are earned 1 per level, derived from
   state.level, so existing saves get their points retroactively and the
   point balance can never desync from the level. Only the chosen ranks
   persist, under their own SaveStore key ('skills.v1'), because
   validateSave() in save.js rebuilds state from DEFAULT_STATE and would
   drop a skills field; the main save format is untouched. A save wipe
   also wipes the tree (wipeSaveAndReset is wrapped below).

   Effects are applied from this file alone, without touching core/shop:
   - dig rate / scoop radius / reach / bag capacity: TOOLS and BAGS entries
     are recomputed from their captured base values, so core dig(), the HUD
     and the shop all read the boosted numbers (shop description text is
     static and still shows base stats — a shop.js follow-up).
   - sell price: sellPrice() from shop.js is wrapped.
   - XP gain and the level-up money bonus: addXp() lives in this file.
   Open the tree with K or the SKILLS button; respec is free.
   ========================================================================== */
const SKILL_BRANCHES = [
  { id: 'dig',    name: 'DIGGING' },
  { id: 'haul',   name: 'HAULING & TRADE' },
  { id: 'wisdom', name: 'WISDOM' }
];
const SKILLS = {
  'strong-arms':   { branch: 'dig', tier: 1, name: 'Strong Arms',   max: 5, cost: 1,
                     desc: '+10% dig rate per rank.' },
  'wide-scoop':    { branch: 'dig', tier: 2, name: 'Wide Scoop',    max: 3, cost: 1,
                     requires: { 'strong-arms': 2 },
                     desc: '+8% scoop radius per rank.' },
  'long-reach':    { branch: 'dig', tier: 2, name: 'Long Reach',    max: 3, cost: 1,
                     requires: { 'wide-scoop': 1 },
                     desc: '+0.4 m dig reach per rank.' },
  'dune-breaker':  { branch: 'dig', tier: 3, name: 'Dune Breaker',  max: 1, cost: 2,
                     requires: { 'strong-arms': 3, 'wide-scoop': 2 },
                     desc: 'Capstone: +25% dig rate.' },
  'deep-pockets':  { branch: 'haul', tier: 1, name: 'Deep Pockets', max: 5, cost: 1,
                     desc: '+15% bag capacity per rank.' },
  'haggler':       { branch: 'haul', tier: 2, name: 'Haggler',      max: 5, cost: 1,
                     requires: { 'deep-pockets': 1 },
                     desc: '+6% sell price per rank.' },
  'golden-touch':  { branch: 'haul', tier: 3, name: 'Golden Touch', max: 1, cost: 2,
                     requires: { 'haggler': 3, 'deep-pockets': 2 },
                     desc: 'Capstone: +20% sell price.' },
  'quick-learner': { branch: 'wisdom', tier: 1, name: 'Quick Learner', max: 5, cost: 1,
                     desc: '+10% XP gained per rank.' },
  'prospector':    { branch: 'wisdom', tier: 2, name: 'Prospector',   max: 3, cost: 1,
                     requires: { 'quick-learner': 2 },
                     desc: '+25% level-up money bonus per rank.' },
  'desert-sage':   { branch: 'wisdom', tier: 3, name: 'Desert Sage',  max: 1, cost: 2,
                     requires: { 'quick-learner': 3, 'prospector': 1 },
                     desc: 'Capstone: +30% XP gained.' }
};
let skillRanks = {}; // skill id -> ranks bought (persisted under 'skills.v1')

function skillRank(id) { return skillRanks[id] || 0; }
function skillPointsEarned() { return Math.max(0, (state.level || 1) - 1); }
function skillPointsSpent() {
  let n = 0;
  for (const id of Object.keys(SKILLS)) n += SKILLS[id].cost * skillRank(id);
  return n;
}
function skillPointsAvailable() {
  return Math.max(0, skillPointsEarned() - skillPointsSpent());
}
function skillPrereqsMet(id) {
  const req = SKILLS[id].requires || {};
  return Object.keys(req).every(r => skillRank(r) >= req[r]);
}
/* Why a rank cannot be bought right now, or null when it can. */
function skillBuyBlocker(id) {
  const s = SKILLS[id];
  if (!s) return 'Unknown skill';
  if (skillRank(id) >= s.max) return 'Maxed';
  if (!skillPrereqsMet(id)) {
    const req = s.requires || {};
    const missing = Object.keys(req)
      .filter(r => skillRank(r) < req[r])
      .map(r => SKILLS[r].name + ' ' + req[r]);
    return 'Needs ' + missing.join(' + ');
  }
  if (skillPointsAvailable() < s.cost) return 'Needs ' + s.cost + ' skill point' + (s.cost > 1 ? 's' : '');
  return null;
}
function skillEffects() {
  return {
    digRateMult:    (1 + 0.10 * skillRank('strong-arms')) * (skillRank('dune-breaker') ? 1.25 : 1),
    radiusMult:     1 + 0.08 * skillRank('wide-scoop'),
    reachAdd:       0.4 * skillRank('long-reach'),
    capacityMult:   1 + 0.15 * skillRank('deep-pockets'),
    sellMult:       (1 + 0.06 * skillRank('haggler')) * (skillRank('golden-touch') ? 1.20 : 1),
    xpMult:         (1 + 0.10 * skillRank('quick-learner')) * (skillRank('desert-sage') ? 1.30 : 1),
    levelBonusMult: 1 + 0.25 * skillRank('prospector')
  };
}
/* Base catalog values, captured before any boost so re-applying effects is
   idempotent and a respec restores the exact original numbers. */
const TOOL_BASE = {}, BAG_BASE = {};
for (const t of Object.values(TOOLS)) TOOL_BASE[t.id] = { rate: t.rate, radius: t.radius, reach: t.reach };
for (const b of Object.values(BAGS)) BAG_BASE[b.id] = { capacity: b.capacity };
function applySkillEffects() {
  const fx = skillEffects();
  for (const t of Object.values(TOOLS)) {
    const base = TOOL_BASE[t.id];
    if (!base) continue; // catalog entry added after load: leave as authored
    t.rate = Math.round(base.rate * fx.digRateMult * 1000) / 1000;
    t.radius = Math.round(base.radius * fx.radiusMult * 1000) / 1000;
    t.reach = Math.round((base.reach + fx.reachAdd) * 100) / 100;
  }
  for (const b of Object.values(BAGS)) {
    const base = BAG_BASE[b.id];
    if (!base) continue;
    b.capacity = Math.round(base.capacity * fx.capacityMult * 100) / 100;
  }
  if (typeof updateHUD === 'function' && typeof started !== 'undefined' && started) updateHUD();
}
/* Sell price boost: wrap shop.js sellPrice() (skills.js loads last, and
   every caller resolves the global at call time). */
const baseSellPrice = sellPrice;
sellPrice = function () { return baseSellPrice() * skillEffects().sellMult; };

function buySkill(id) {
  const blocker = skillBuyBlocker(id);
  if (blocker) { sfx.denied(); toast(blocker); return false; }
  skillRanks[id] = skillRank(id) + 1;
  applySkillEffects();
  saveSkills();
  if (sfx.skillUnlock) sfx.skillUnlock(); else sfx.buy();
  toast(SKILLS[id].name + ' rank ' + skillRanks[id] + '/' + SKILLS[id].max);
  renderSkillTree();
  return true;
}
function respecSkills() {
  if (!skillPointsSpent()) { sfx.denied(); toast('No skills to reset'); return false; }
  skillRanks = {};
  applySkillEffects();
  saveSkills();
  sfx.click();
  toast('Skills reset — ' + skillPointsAvailable() + ' point(s) refunded');
  renderSkillTree();
  return true;
}
function saveSkills() {
  try { SaveStore.set('skills.v1', JSON.stringify({ ranks: skillRanks })); } catch (e) {}
}
/* Keep only known ids with sane ranks, then drop any rank whose
   prerequisites are unmet (repeat until stable) so a hand-edited or
   outdated payload can never grant a capstone for free. */
function sanitizeSkillRanks(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const id of Object.keys(SKILLS)) {
      const v = raw[id];
      if (typeof v === 'number' && Number.isFinite(v)) {
        const r = Math.min(SKILLS[id].max, Math.max(0, Math.floor(v)));
        if (r > 0) out[id] = r;
      }
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of Object.keys(out)) {
      const req = SKILLS[id].requires || {};
      if (!Object.keys(req).every(r => (out[r] || 0) >= req[r])) {
        delete out[id];
        changed = true;
      }
    }
  }
  return out;
}
async function loadSkills() {
  try {
    const raw = await SaveStore.get('skills.v1');
    if (raw) skillRanks = sanitizeSkillRanks(JSON.parse(raw).ranks);
  } catch (e) { skillRanks = {}; }
  applySkillEffects();
  updateSkillButton();
}
/* A wiped save must not keep the old tree: wrap core's reset. */
const baseWipeSaveAndReset = wipeSaveAndReset;
wipeSaveAndReset = async function () {
  await baseWipeSaveAndReset();
  skillRanks = {};
  try { await SaveStore.remove('skills.v1'); } catch (e) {}
  applySkillEffects();
  updateSkillButton();
  if (skillsOpen) renderSkillTree();
};

/* ---- Skill tree panel (DOM built here so index.html stays untouched,
   same pattern as the volume control in shop.js) ---- */
let skillsOpen = false;
let skillPanel = null, skillBtn = null;
function updateSkillButton() {
  if (!skillBtn) return;
  const pts = skillPointsAvailable();
  skillBtn.textContent = 'SKILLS [K]' + (pts > 0 ? ' · ' + pts + ' pt' : '');
  skillBtn.style.borderColor = pts > 0 ? '#f59e0b' : 'rgba(148,163,184,.45)';
}
function buildSkillUI() {
  if (skillPanel) return;
  skillBtn = document.createElement('button');
  skillBtn.id = 'skills-btn';
  skillBtn.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:40;pointer-events:auto;' +
    'background:rgba(30,41,59,.88);border:1px solid rgba(148,163,184,.45);border-radius:10px;' +
    'padding:8px 12px;color:#e2e8f0;font:600 11px system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;';
  skillBtn.addEventListener('click', () => { skillsOpen ? closeSkillTree() : openSkillTree(); });
  document.body.appendChild(skillBtn);

  skillPanel = document.createElement('div');
  skillPanel.id = 'skill-tree';
  skillPanel.style.cssText = 'position:fixed;inset:0;z-index:60;display:none;align-items:center;' +
    'justify-content:center;background:rgba(15,23,42,.72);pointer-events:auto;';
  skillPanel.innerHTML =
    '<div style="background:rgba(30,41,59,.97);border:1px solid rgba(148,163,184,.45);border-radius:16px;' +
    'padding:20px 22px;max-width:860px;width:calc(100% - 32px);max-height:calc(100% - 32px);overflow:auto;' +
    'color:#e2e8f0;font-family:system-ui,sans-serif;">' +
    '<div style="display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;">' +
    '<b style="font-size:20px;letter-spacing:.08em;">SKILL TREE</b>' +
    '<span id="skill-points" style="color:#fbbf24;font-weight:700;"></span>' +
    '<span style="color:#94a3b8;font-size:12px;">1 point per level · capstones cost 2</span>' +
    '<span style="flex:1;"></span>' +
    '<button id="skill-respec" style="pointer-events:auto;background:none;border:1px solid rgba(148,163,184,.5);' +
    'border-radius:8px;color:#e2e8f0;padding:6px 10px;cursor:pointer;font:600 11px system-ui,sans-serif;">RESET SKILLS</button>' +
    '<button id="skill-close" style="pointer-events:auto;background:none;border:1px solid rgba(148,163,184,.5);' +
    'border-radius:8px;color:#e2e8f0;padding:6px 10px;cursor:pointer;font:600 11px system-ui,sans-serif;">CLOSE [K / Esc]</button>' +
    '</div><div id="skill-branches" style="display:flex;gap:14px;margin-top:14px;flex-wrap:wrap;"></div></div>';
  document.body.appendChild(skillPanel);
  $('skill-close').addEventListener('click', closeSkillTree);
  $('skill-respec').addEventListener('click', respecSkills);
  skillPanel.addEventListener('click', e => { if (e.target === skillPanel) closeSkillTree(); });
  updateSkillButton();
}
function renderSkillTree() {
  updateSkillButton();
  if (!skillPanel || !skillsOpen) return;
  $('skill-points').textContent = skillPointsAvailable() + ' point(s) available · level ' + state.level;
  const wrap = $('skill-branches');
  wrap.innerHTML = '';
  for (const branch of SKILL_BRANCHES) {
    const col = document.createElement('div');
    col.style.cssText = 'flex:1 1 220px;min-width:210px;';
    col.innerHTML = '<div style="font:700 12px system-ui,sans-serif;letter-spacing:.1em;color:#fbbf24;' +
      'margin-bottom:8px;">' + branch.name + '</div>';
    const ids = Object.keys(SKILLS)
      .filter(id => SKILLS[id].branch === branch.id)
      .sort((a, b) => SKILLS[a].tier - SKILLS[b].tier);
    for (const id of ids) {
      const s = SKILLS[id], rank = skillRank(id), blocker = skillBuyBlocker(id);
      const pips = '●'.repeat(rank) + '○'.repeat(s.max - rank);
      const req = s.requires
        ? '<div style="font-size:11px;color:#94a3b8;">Needs ' +
          Object.keys(s.requires).map(r => SKILLS[r].name + ' ' + s.requires[r]).join(' + ') + '</div>'
        : '';
      const card = document.createElement('div');
      card.style.cssText = 'background:rgba(255,255,255,.06);border:1px solid ' +
        (rank > 0 ? 'rgba(245,158,11,.65)' : 'rgba(148,163,184,.3)') +
        ';border-radius:10px;padding:10px 12px;margin-bottom:8px;opacity:' +
        (blocker && rank === 0 && !skillPrereqsMet(id) ? '.55' : '1') + ';';
      card.innerHTML =
        '<div style="display:flex;justify-content:space-between;gap:8px;">' +
        '<b style="font-size:14px;">' + s.name + '</b>' +
        '<span style="color:#fbbf24;font-size:12px;letter-spacing:2px;">' + pips + '</span></div>' +
        '<div style="font-size:12px;color:#c7cbe0;margin:3px 0;">' + s.desc + '</div>' + req;
      const btn = document.createElement('button');
      btn.style.cssText = 'margin-top:7px;width:100%;pointer-events:auto;border:0;border-radius:8px;' +
        'padding:7px 0;font:700 12px system-ui,sans-serif;cursor:pointer;color:#fff;background:' +
        (blocker ? '#374151' : 'linear-gradient(180deg,#22c55e,#16a34a)') + ';';
      btn.textContent = rank >= s.max ? 'MAXED'
        : blocker ? blocker.toUpperCase()
        : 'LEARN · ' + s.cost + ' PT';
      btn.disabled = !!blocker;
      btn.addEventListener('click', () => buySkill(id));
      card.appendChild(btn);
      col.appendChild(card);
    }
    wrap.appendChild(col);
  }
}
function openSkillTree() {
  /* paused guard: K must not open the tree over another panel that
     froze the world (contracts board, pause, stage screens) — this
     must not depend on keydown listener registration order. Closing
     is unaffected: the K handler routes to closeSkillTree while open. */
  if (!started || paused || shopOpen) return;
  if (!$('pause-screen').classList.contains('hidden')) return;
  buildSkillUI();
  skillsOpen = true;
  paused = true; // freeze the world while choosing, like the shop
  skillPanel.style.display = 'flex';
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.click();
  renderSkillTree();
}
function closeSkillTree() {
  if (!skillsOpen) return;
  skillsOpen = false;
  if (skillPanel) skillPanel.style.display = 'none';
  paused = false;
  playStartTs = Date.now();
  if (started && !isTouch) lockPointer();
  sfx.click();
  updateSkillButton();
}
document.addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.key === 'k' || e.key === 'K') skillsOpen ? closeSkillTree() : openSkillTree();
  else if (e.key === 'Escape' && skillsOpen) closeSkillTree();
});
/* Public surface for tests and the other agents' waves. */
window.SkillTree = {
  defs: SKILLS, branches: SKILL_BRANCHES,
  ranks: () => Object.assign({}, skillRanks),
  pointsAvailable: skillPointsAvailable,
  pointsSpent: skillPointsSpent,
  effects: skillEffects,
  buy: buySkill, respec: respecSkills,
  open: openSkillTree, close: closeSkillTree
};
buildSkillUI();
loadSkills();

/* ---------------- Bag / tool helpers + XP ---------------- */
function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }


function xpForLevel(lvl) { return 100 * lvl; }
function addXp(amount) {
  state.xp += amount * skillEffects().xpMult;
  while (state.xp >= xpForLevel(state.level)) {
    state.xp -= xpForLevel(state.level);
    state.level++;
    const bonus = Math.round(10 * state.level * skillEffects().levelBonusMult);
    state.money += bonus;
    sfx.level();
    // +1 skill point lands with the level: chime just after the fanfare
    // so the two events read separately (sound exposed in shop.js).
    if (sfx.skillPoint) setTimeout(() => sfx.skillPoint(), 350);
    spawnGold(new THREE.Vector3(player.pos.x, eyeY() - 0.5, player.pos.z), 30);
    shakeT = Math.max(shakeT, 0.8);
    toast('LEVEL ' + state.level + '! Bonus $' + bonus + ' · +1 skill point [K]');
    updateSkillButton();
  }
}


/* PLAY/CONTINUE are bound here at load, before boot() (called at the
   end of this file) has loaded the save, so the lock lives in these
   handlers too: no click, sfx, or wipe-save confirm before bootDone.
   core.js also disables both buttons until boot() succeeds and
   startGame() refuses to run early. */
$('play-btn').addEventListener('click', () => {
  if (!bootDone) return;
  sfx.click();
  if (rawSaveExists && saveHasProgress()) {
    showConfirm('Start a new game?',
      'Your saved progress will be erased and the desert will be restored.',
      async () => { await wipeSaveAndReset(); startGame(); });
  } else {
    startGame();
  }
});
$('continue-btn').addEventListener('click', () => { if (!bootDone) return; sfx.click(); startGame(); });
$('resume-btn').addEventListener('click', resumeGame);
$('restart-btn').addEventListener('click', () => { location.reload(); });
$('reset-save-btn').addEventListener('click', () => {
  showConfirm('Reset your save?',
    'This erases all progress, money, tools and dug sand.',
    async () => {
      await wipeSaveAndReset();
      started = false; paused = false;
      $('pause-screen').classList.add('hidden');
      $('start-screen').classList.remove('hidden');
      hud.classList.remove('on');
      $('continue-btn').style.display = 'none';
      if (document.pointerLockElement) document.exitPointerLock();
      updateHUD();
    });
});
$('stage-continue-btn').addEventListener('click', () => {
  $('stage-screen').classList.add('hidden');
  resumeGame();
});
$('stage2-continue-btn').addEventListener('click', () => {
  $('stage2-screen').classList.add('hidden');
  resumeGame();
});
$('confirm-yes-btn').addEventListener('click', async () => {
  $('confirm-screen').classList.add('hidden');
  const cb = confirmCallback; confirmCallback = null;
  if (cb) await cb();
});
$('confirm-no-btn').addEventListener('click', () => {
  $('confirm-screen').classList.add('hidden');
  confirmCallback = null;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && started && !paused) showPause();
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (postFX) postFX.resize();
});
setInterval(() => { if (started && !paused) saveGame(); }, 5000);

boot();
