/* Desert Spoon — skills: the complete 48-skill radial tree, bag/tool
   helpers, XP/levels, top-level UI event wiring, and boot() invocation.

   The tree is data-driven: five branches radiate from a central SP hub
   (Vacuum north, Logistics west, Economy east, Endurance south-west and
   Exploration south-east). Roman-numeral skills are separate one-rank
   nodes. Learning a glowing node reveals its neighbours; hidden nodes
   stay as dashed "?" squares. Five diamond Keystones cost 3 SP, normal
   skills cost 1 SP, and Treasure Sense is free/pre-learned.

   Points remain derived from level (1 per level), so the balance cannot
   desync. Learned ids persist under SaveStore key 'skills.v2'. The old
   10-skill 'skills.v1' ranks are intentionally not converted: opening
   this tree refunds those points through the level-derived balance.
   Effects are recalculated from learned ids and applied idempotently to
   tool/bag catalog values; movement, stamina, Sandstorm, selling and
   exploration hooks live below and are called from core.js. */
'use strict';

const SKILL_BRANCHES = [
  { id: 'vacuum', name: 'VACUUM' },
  { id: 'logistics', name: 'LOGISTICS' },
  { id: 'economy', name: 'ECONOMY' },
  { id: 'endurance', name: 'ENDURANCE' },
  { id: 'exploration', name: 'EXPLORATION' }
];
const SKILLS = {
  "stronger-suction-1": {"order": 1, "branch": "vacuum", "name": "Stronger Suction I", "x": 560, "y": 264, "requiresAny": [], "cost": 1, "type": "normal", "icon": "suction", "desc": "Suction 12% faster.", "stat": "DIG RATE +12%"},
  "stronger-suction-2": {"order": 2, "branch": "vacuum", "name": "Stronger Suction II", "x": 484, "y": 188, "requiresAny": ["stronger-suction-1"], "cost": 1, "type": "normal", "icon": "suction", "desc": "Suction 24% faster.", "stat": "DIG RATE +24%"},
  "stronger-suction-3": {"order": 3, "branch": "vacuum", "name": "Stronger Suction III", "x": 484, "y": 112, "requiresAny": ["stronger-suction-2"], "cost": 1, "type": "normal", "icon": "suction", "desc": "Suction 36% faster.", "stat": "DIG RATE +36%"},
  "stronger-suction-4": {"order": 4, "branch": "vacuum", "name": "Stronger Suction IV", "x": 484, "y": 36, "requiresAny": ["stronger-suction-3"], "cost": 1, "type": "normal", "icon": "suction", "desc": "Suction 48% faster.", "stat": "DIG RATE +48%"},
  "wide-nozzle-1": {"order": 5, "branch": "vacuum", "name": "Wide Nozzle I", "x": 560, "y": 188, "requiresAny": ["stronger-suction-1"], "cost": 1, "type": "normal", "icon": "radius", "desc": "Collection radius 10% wider.", "stat": "RADIUS +10%"},
  "wide-nozzle-2": {"order": 6, "branch": "vacuum", "name": "Wide Nozzle II", "x": 636, "y": 188, "requiresAny": ["wide-nozzle-1"], "cost": 1, "type": "normal", "icon": "radius", "desc": "Collection radius 20% wider.", "stat": "RADIUS +20%"},
  "wide-nozzle-3": {"order": 7, "branch": "vacuum", "name": "Wide Nozzle III", "x": 636, "y": 112, "requiresAny": ["wide-nozzle-2"], "cost": 1, "type": "normal", "icon": "radius", "desc": "Collection radius 30% wider.", "stat": "RADIUS +30%"},
  "wide-nozzle-4": {"order": 8, "branch": "vacuum", "name": "Wide Nozzle IV", "x": 636, "y": 36, "requiresAny": ["wide-nozzle-3"], "cost": 1, "type": "normal", "icon": "radius", "desc": "Collection radius 40% wider.", "stat": "RADIUS +40%"},
  "deep-cleaning": {"order": 9, "branch": "vacuum", "name": "Deep Cleaning", "x": 560, "y": 112, "requiresAny": ["wide-nozzle-1"], "cost": 1, "type": "normal", "icon": "deep", "desc": "Suction 35% faster in sand deeper than 35 cm.", "stat": "DEEP SAND x1.35"},
  "sandstorm": {"order": 10, "branch": "vacuum", "name": "Sandstorm", "x": 560, "y": 36, "requiresAny": ["deep-cleaning"], "cost": 3, "type": "keystone", "icon": "storm", "desc": "Press Q: triple suction and 50% wider nozzle for 12 s. 75 s cooldown.", "stat": "KEYSTONE ABILITY"},
  "bigger-bag-1": {"order": 11, "branch": "logistics", "name": "Bigger Bag I", "x": 484, "y": 340, "requiresAny": [], "cost": 1, "type": "normal", "icon": "bag", "desc": "Bag holds 15% more.", "stat": "CAPACITY +15%"},
  "bigger-bag-2": {"order": 12, "branch": "logistics", "name": "Bigger Bag II", "x": 408, "y": 340, "requiresAny": ["bigger-bag-1"], "cost": 1, "type": "normal", "icon": "bag", "desc": "Bag holds 30% more.", "stat": "CAPACITY +30%"},
  "bigger-bag-3": {"order": 13, "branch": "logistics", "name": "Bigger Bag III", "x": 332, "y": 340, "requiresAny": ["bigger-bag-2"], "cost": 1, "type": "normal", "icon": "bag", "desc": "Bag holds 45% more.", "stat": "CAPACITY +45%"},
  "bigger-bag-4": {"order": 14, "branch": "logistics", "name": "Bigger Bag IV", "x": 180, "y": 340, "requiresAny": ["bigger-bag-3"], "cost": 1, "type": "normal", "icon": "bag", "desc": "Bag holds 60% more.", "stat": "CAPACITY +60%"},
  "auto-compression": {"order": 15, "branch": "logistics", "name": "Auto Compression", "x": 256, "y": 340, "requiresAny": ["bigger-bag-3"], "cost": 3, "type": "keystone", "icon": "compress", "desc": "Bag holds twice as much.", "stat": "CAPACITY x2"},
  "fast-deposit-1": {"order": 16, "branch": "logistics", "name": "Fast Deposit I", "x": 408, "y": 264, "requiresAny": ["bigger-bag-1"], "cost": 1, "type": "normal", "icon": "deposit", "desc": "Unload sand 60% faster.", "stat": "UNLOADING +60%"},
  "fast-deposit-2": {"order": 17, "branch": "logistics", "name": "Fast Deposit II", "x": 332, "y": 264, "requiresAny": ["fast-deposit-1"], "cost": 1, "type": "normal", "icon": "deposit", "desc": "Unload sand 120% faster.", "stat": "UNLOADING +120%"},
  "fast-deposit-3": {"order": 18, "branch": "logistics", "name": "Fast Deposit III", "x": 256, "y": 264, "requiresAny": ["fast-deposit-2"], "cost": 1, "type": "normal", "icon": "deposit", "desc": "Unload sand 180% faster.", "stat": "UNLOADING +180%"},
  "shoulder-strap": {"order": 19, "branch": "logistics", "name": "Shoulder Strap", "x": 484, "y": 264, "requiresAny": ["stronger-suction-1", "fast-deposit-1"], "cost": 1, "type": "normal", "icon": "strap", "desc": "Bag holds 5% more and suction 5% faster.", "stat": "CAPACITY +5% · DIG +5%"},
  "light-feet-1": {"order": 20, "branch": "logistics", "name": "Light Feet I", "x": 408, "y": 416, "requiresAny": ["bigger-bag-1", "stamina-1"], "cost": 1, "type": "normal", "icon": "feet", "desc": "Walk 6% faster.", "stat": "MOVEMENT +6%"},
  "light-feet-2": {"order": 21, "branch": "logistics", "name": "Light Feet II", "x": 332, "y": 492, "requiresAny": ["light-feet-1"], "cost": 1, "type": "normal", "icon": "feet", "desc": "Walk 12% faster.", "stat": "MOVEMENT +12%"},
  "light-feet-3": {"order": 22, "branch": "logistics", "name": "Light Feet III", "x": 256, "y": 568, "requiresAny": ["light-feet-2"], "cost": 1, "type": "normal", "icon": "feet", "desc": "Walk 18% faster.", "stat": "MOVEMENT +18%"},
  "better-prices-1": {"order": 23, "branch": "economy", "name": "Better Prices I", "x": 636, "y": 340, "requiresAny": [], "cost": 1, "type": "normal", "icon": "price", "desc": "Sand sells for 8% more.", "stat": "SELL PRICE +8%"},
  "better-prices-2": {"order": 24, "branch": "economy", "name": "Better Prices II", "x": 712, "y": 340, "requiresAny": ["better-prices-1"], "cost": 1, "type": "normal", "icon": "price", "desc": "Sand sells for 16% more.", "stat": "SELL PRICE +16%"},
  "better-prices-3": {"order": 25, "branch": "economy", "name": "Better Prices III", "x": 788, "y": 340, "requiresAny": ["better-prices-2"], "cost": 1, "type": "normal", "icon": "price", "desc": "Sand sells for 24% more.", "stat": "SELL PRICE +24%"},
  "sand-baron": {"order": 26, "branch": "economy", "name": "Sand Baron", "x": 864, "y": 340, "requiresAny": ["better-prices-3"], "cost": 3, "type": "keystone", "icon": "crown", "desc": "Sand sells for 74% more.", "stat": "SELL PRICE +74%"},
  "sales-pitch": {"order": 27, "branch": "economy", "name": "Sales Pitch", "x": 636, "y": 264, "requiresAny": ["stronger-suction-1"], "cost": 1, "type": "normal", "icon": "pitch", "desc": "Sand sells for 3% more and suction 5% faster.", "stat": "PRICE +3% · DIG +5%"},
  "bulk-seller-1": {"order": 28, "branch": "economy", "name": "Bulk Seller I", "x": 712, "y": 264, "requiresAny": ["sales-pitch", "better-prices-1"], "cost": 1, "type": "normal", "icon": "bulk", "desc": "Unloading a full bag pays 15% extra for that sand.", "stat": "FULL BAG +15%"},
  "bulk-seller-2": {"order": 29, "branch": "economy", "name": "Bulk Seller II", "x": 788, "y": 264, "requiresAny": ["bulk-seller-1"], "cost": 1, "type": "normal", "icon": "bulk", "desc": "Unloading a full bag pays 30% extra for that sand.", "stat": "FULL BAG +30%"},
  "bulk-seller-3": {"order": 30, "branch": "economy", "name": "Bulk Seller III", "x": 864, "y": 264, "requiresAny": ["bulk-seller-2"], "cost": 1, "type": "normal", "icon": "bulk", "desc": "Unloading a full bag pays 45% extra for that sand.", "stat": "FULL BAG +45%"},
  "appraisal-1": {"order": 31, "branch": "economy", "name": "Appraisal I", "x": 712, "y": 188, "requiresAny": ["better-prices-1"], "cost": 1, "type": "normal", "icon": "gem", "desc": "Finds sell for 10% more.", "stat": "FIND VALUE x1.10"},
  "appraisal-2": {"order": 32, "branch": "economy", "name": "Appraisal II", "x": 788, "y": 188, "requiresAny": ["appraisal-1"], "cost": 1, "type": "normal", "icon": "gem", "desc": "Finds sell for 20% more.", "stat": "FIND VALUE x1.20"},
  "appraisal-3": {"order": 33, "branch": "economy", "name": "Appraisal III", "x": 864, "y": 188, "requiresAny": ["appraisal-2"], "cost": 1, "type": "normal", "icon": "gem", "desc": "Finds sell for 30% more.", "stat": "FIND VALUE x1.30"},
  "stamina-1": {"order": 34, "branch": "endurance", "name": "Stamina I", "x": 484, "y": 416, "requiresAny": [], "cost": 1, "type": "normal", "icon": "heart", "desc": "Sprint 20% longer.", "stat": "STAMINA +20%"},
  "stamina-2": {"order": 35, "branch": "endurance", "name": "Stamina II", "x": 408, "y": 492, "requiresAny": ["stamina-1"], "cost": 1, "type": "normal", "icon": "heart", "desc": "Sprint 40% longer.", "stat": "STAMINA +40%"},
  "stamina-3": {"order": 36, "branch": "endurance", "name": "Stamina III", "x": 332, "y": 568, "requiresAny": ["stamina-2"], "cost": 1, "type": "normal", "icon": "heart", "desc": "Sprint 60% longer.", "stat": "STAMINA +60%"},
  "stamina-4": {"order": 37, "branch": "endurance", "name": "Stamina IV", "x": 180, "y": 568, "requiresAny": ["stamina-3"], "cost": 1, "type": "normal", "icon": "heart", "desc": "Sprint 80% longer.", "stat": "STAMINA +80%"},
  "tireless": {"order": 38, "branch": "endurance", "name": "Tireless", "x": 256, "y": 644, "requiresAny": ["stamina-3"], "cost": 3, "type": "keystone", "icon": "infinity", "desc": "Twice the stamina, and it comes back 50% faster — sprint the whole lot.", "stat": "STAMINA x2 · RECOVERY +50%"},
  "quick-recovery-1": {"order": 39, "branch": "endurance", "name": "Quick Recovery I", "x": 560, "y": 416, "requiresAny": ["stamina-1"], "cost": 1, "type": "normal", "icon": "bolt", "desc": "Stamina recovery 25% faster.", "stat": "RECOVERY +25%"},
  "quick-recovery-2": {"order": 40, "branch": "endurance", "name": "Quick Recovery II", "x": 560, "y": 492, "requiresAny": ["quick-recovery-1"], "cost": 1, "type": "normal", "icon": "bolt", "desc": "Stamina recovery 50% faster.", "stat": "RECOVERY +50%"},
  "sand-walker": {"order": 41, "branch": "endurance", "name": "Sand Walker", "x": 636, "y": 492, "requiresAny": ["treasure-sense", "quick-recovery-1"], "cost": 1, "type": "normal", "icon": "walker", "desc": "Walk 5% faster and sprint 10% longer.", "stat": "MOVE +5% · STAMINA +10%"},
  "treasure-sense": {"order": 42, "branch": "exploration", "name": "Treasure Sense", "x": 636, "y": 416, "requiresAny": [], "cost": 0, "type": "free", "icon": "sense", "desc": "Buried finds within 7 m make a faint ticking sound. Faster ticks mean closer. Free at 25% of the Lot Edge.", "stat": "FREE · 7 m"},
  "finders-luck": {"order": 43, "branch": "exploration", "name": "Finder's Luck", "x": 712, "y": 492, "requiresAny": ["treasure-sense"], "cost": 1, "type": "normal", "icon": "ring", "desc": "A ring on the sand shows roughly where buried finds lie within 22 m.", "stat": "FIND RING · 22 m"},
  "wider-search-1": {"order": 44, "branch": "exploration", "name": "Wider Search I", "x": 788, "y": 416, "requiresAny": ["finders-luck"], "cost": 1, "type": "normal", "icon": "search", "desc": "Treasure Sense and Finder's Luck reach 25% further.", "stat": "REACH +25%"},
  "deep-scanner": {"order": 45, "branch": "exploration", "name": "Deep Scanner", "x": 788, "y": 492, "requiresAny": ["finders-luck"], "cost": 1, "type": "normal", "icon": "scanner", "desc": "Markers show rarity; the ring around rare and legendary finds is half the size.", "stat": "RARITY MARKERS"},
  "wider-search-2": {"order": 46, "branch": "exploration", "name": "Wider Search II", "x": 864, "y": 568, "requiresAny": ["deep-scanner"], "cost": 1, "type": "normal", "icon": "search", "desc": "Treasure Sense and Finder's Luck reach 50% further.", "stat": "REACH +50%"},
  "master-explorer": {"order": 47, "branch": "exploration", "name": "Master Explorer", "x": 940, "y": 644, "requiresAny": ["wider-search-2"], "cost": 3, "type": "keystone", "icon": "compass", "desc": "Reveals every remaining find in areas that are at least 75% cleared.", "stat": "KEYSTONE · 75% AREAS"},
  "wider-search-3": {"order": 48, "branch": "exploration", "name": "Wider Search III", "x": 1016, "y": 568, "requiresAny": ["master-explorer"], "cost": 1, "type": "normal", "icon": "search", "desc": "Treasure Sense and Finder's Luck reach 75% further.", "stat": "REACH +75%"},
};
const SKILL_IDS = Object.keys(SKILLS);
const SKILL_EDGES = [];
for (const id of SKILL_IDS) {
  for (const parent of SKILLS[id].requiresAny) SKILL_EDGES.push([parent, id]);
}
/* Hybrid connectors drawn in addition to prerequisite edges. */
SKILL_EDGES.push(['bigger-bag-3', 'bigger-bag-4']);
let learnedSkills = new Set(['treasure-sense']);
let skillStamina = 100;
let sandstormUntil = 0, sandstormCooldownUntil = 0;
let appliedSandstormState = null; // last buff state written into tool/HUD values
let skillRuntimeAcc = 0, treasureTickAcc = 0;
let explorationMarkers = [];

function hasSkill(id) { return learnedSkills.has(id); }
function skillTier(prefix) {
  let n = 0;
  for (let i = 1; i <= 4; i++) if (hasSkill(prefix + '-' + i)) n = i;
  return n;
}
function skillPointsEarned() { return Math.max(0, (state.level || 1) - 1); }
function skillPointsSpent() {
  let n = 0;
  for (const id of learnedSkills) if (SKILLS[id]) n += SKILLS[id].cost;
  return n;
}
function skillPointsAvailable() {
  const spent = skillPointsSpent();
  const totalCost = SKILL_IDS.reduce((sum, id) => sum + SKILLS[id].cost, 0);
  /* Points beyond the cost of the whole tree are not spendable, so a
     completed 48/48 tree reads 0 instead of a misleading leftover. */
  return Math.max(0, Math.min(skillPointsEarned() - spent, totalCost - spent));
}
function skillPrereqsMet(id) {
  const req = SKILLS[id].requiresAny || [];
  return req.length === 0 || req.some(r => hasSkill(r));
}
function skillState(id) {
  if (hasSkill(id)) return 'learned';
  return skillPrereqsMet(id) ? 'available' : 'hidden';
}
function skillBuyBlocker(id) {
  const s = SKILLS[id];
  if (!s) return 'Unknown skill';
  if (hasSkill(id)) return 'Learned';
  if (!skillPrereqsMet(id)) return 'Hidden — learn a connected skill first';
  if (skillPointsAvailable() < s.cost) {
    return 'Needs ' + s.cost + ' skill point' + (s.cost > 1 ? 's' : '');
  }
  return null;
}
function sandstormActive(now) {
  return hasSkill('sandstorm') && (now || Date.now()) < sandstormUntil;
}
function skillEffects(now) {
  const stronger = skillTier('stronger-suction');
  const wide = skillTier('wide-nozzle');
  const bag = skillTier('bigger-bag');
  const fast = skillTier('fast-deposit');
  const light = skillTier('light-feet');
  const prices = skillTier('better-prices');
  const bulk = skillTier('bulk-seller');
  const appraisal = skillTier('appraisal');
  const stamina = skillTier('stamina');
  const quick = skillTier('quick-recovery');
  const wider = skillTier('wider-search');
  const storm = sandstormActive(now);
  const staminaMax = 100 * (1 + 0.20 * stamina + (hasSkill('sand-walker') ? 0.10 : 0)) *
    (hasSkill('tireless') ? 2 : 1);
  return {
    digRateMult: (1 + 0.12 * stronger + (hasSkill('sales-pitch') ? 0.05 : 0) +
      (hasSkill('shoulder-strap') ? 0.05 : 0)) * (storm ? 3 : 1),
    radiusMult: (1 + 0.10 * wide) * (storm ? 1.5 : 1),
    deepSandMult: hasSkill('deep-cleaning') ? 1.35 : 1,
    capacityMult: (1 + 0.15 * bag + (hasSkill('shoulder-strap') ? 0.05 : 0)) *
      (hasSkill('auto-compression') ? 2 : 1),
    sellMult: 1 + (hasSkill('sand-baron') ? 0.74 : 0.08 * prices) +
      (hasSkill('sales-pitch') ? 0.03 : 0),
    unloadMult: 1 + 0.60 * fast,
    fullBagBonus: 0.15 * bulk,
    findMult: 1 + 0.10 * appraisal,
    moveMult: 1 + 0.06 * light + (hasSkill('sand-walker') ? 0.05 : 0),
    staminaMax,
    staminaRecovery: 14 * (1 + 0.25 * quick + (hasSkill('tireless') ? 0.50 : 0)),
    explorationReachMult: 1 + 0.25 * wider,
    sandstormActive: storm
  };
}
/* Base catalog values, captured before boosts so re-applying effects is
   idempotent and a respec restores exact original numbers. */
const TOOL_BASE = {}, BAG_BASE = {};
for (const t of Object.values(TOOLS)) TOOL_BASE[t.id] = { rate: t.rate, radius: t.radius, reach: t.reach };
for (const b of Object.values(BAGS)) BAG_BASE[b.id] = { capacity: b.capacity };
function applySkillEffects() {
  const fx = skillEffects();
  appliedSandstormState = fx.sandstormActive;
  for (const t of Object.values(TOOLS)) {
    const base = TOOL_BASE[t.id];
    if (!base) continue;
    t.rate = Math.round(base.rate * fx.digRateMult * 1000) / 1000;
    t.radius = Math.round(base.radius * fx.radiusMult * 1000) / 1000;
    t.reach = base.reach;
  }
  for (const b of Object.values(BAGS)) {
    const base = BAG_BASE[b.id];
    if (!base) continue;
    b.capacity = Math.round(base.capacity * fx.capacityMult * 100) / 100;
  }
  skillStamina = Math.min(skillStamina, fx.staminaMax);
  if (typeof updateHUD === 'function' && typeof started !== 'undefined' && started) updateHUD();
  updateSkillRuntimeUI();
}
/* Sell price boost: wrap shop.js sellPrice(); bulk/full-bag and unload
   speed are applied in core.js sellLoad() through the helpers below. */
const baseSellPrice = sellPrice;
sellPrice = function () { return baseSellPrice() * skillEffects().sellMult; };
function skillSellCashMultiplier(kg) {
  const full = kg >= bagCapacity() * 0.995;
  return full ? 1 + skillEffects().fullBagBonus : 1;
}
function skillUnloadDuration(baseDuration) {
  return Math.max(0.18, baseDuration / skillEffects().unloadMult);
}
function skillTreasureValue(value) {
  return Math.round(value * skillEffects().findMult);
}
function skillDigRateMultiplier(hit) {
  if (!hit || !hasSkill('deep-cleaning')) return 1;
  try { return field.depthAt(hit.x, hit.z) > 0.35 ? 1.35 : 1; }
  catch (e) { return 1; }
}
function buySkill(id) {
  const blocker = skillBuyBlocker(id);
  if (blocker) { sfx.denied(); toast(blocker); return false; }
  learnedSkills.add(id);
  if (id === 'tireless' || id.indexOf('stamina-') === 0 || id === 'sand-walker') {
    skillStamina = skillEffects().staminaMax;
  }
  applySkillEffects();
  saveSkills();
  if (sfx.skillUnlock) sfx.skillUnlock(); else sfx.buy();
  toast(SKILLS[id].name + ' learned');
  renderSkillTree();
  return true;
}
function respecSkills() {
  if (!skillPointsSpent()) { sfx.denied(); toast('No skills to reset'); return false; }
  learnedSkills = new Set(['treasure-sense']);
  sandstormUntil = 0; sandstormCooldownUntil = 0;
  skillStamina = skillEffects().staminaMax;
  clearExplorationMarkers();
  applySkillEffects();
  saveSkills();
  sfx.click();
  toast('Skills reset — ' + skillPointsAvailable() + ' point(s) refunded');
  renderSkillTree();
  return true;
}
function saveSkills() {
  try {
    SaveStore.set('skills.v2', JSON.stringify({ learned: [...learnedSkills] }));
  } catch (e) {}
}
function sanitizeLearnedSkills(raw) {
  const wanted = new Set(Array.isArray(raw) ? raw.filter(id => SKILLS[id]) : []);
  const out = new Set(['treasure-sense']);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of wanted) {
      if (out.has(id)) continue;
      const req = SKILLS[id].requiresAny || [];
      if (req.length === 0 || req.some(r => out.has(r))) {
        out.add(id); changed = true;
      }
    }
  }
  return out;
}
async function loadSkills() {
  try {
    const raw = await SaveStore.get('skills.v2');
    learnedSkills = raw ? sanitizeLearnedSkills(JSON.parse(raw).learned)
      : new Set(['treasure-sense']);
  } catch (e) { learnedSkills = new Set(['treasure-sense']); }
  skillStamina = skillEffects().staminaMax;
  applySkillEffects();
  updateSkillButton();
}
const baseWipeSaveAndReset = wipeSaveAndReset;
wipeSaveAndReset = async function () {
  await baseWipeSaveAndReset();
  learnedSkills = new Set(['treasure-sense']);
  sandstormUntil = 0; sandstormCooldownUntil = 0;
  skillStamina = skillEffects().staminaMax;
  clearExplorationMarkers();
  try {
    await SaveStore.remove('skills.v2');
    await SaveStore.remove('skills.v1');
  } catch (e) {}
  applySkillEffects();
  updateSkillButton();
  if (skillsOpen) renderSkillTree();
};

/* ---- Runtime: stamina, Sandstorm, Treasure Sense / Finder markers ---- */
let skillRuntimeUI = null;
function ensureSkillRuntimeUI() {
  if (skillRuntimeUI || typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.id = 'skill-runtime';
  el.innerHTML =
    '<div id="skill-stamina-wrap"><span>STAMINA</span><div id="skill-stamina-bar">' +
    '<div id="skill-stamina-fill"></div></div></div>' +
    '<button id="sandstorm-btn" type="button">Q · SANDSTORM</button>';
  document.body.appendChild(el);
  skillRuntimeUI = el;
  el.querySelector('#sandstorm-btn').addEventListener('click', activateSandstorm);
}
function updateSkillRuntimeUI() {
  ensureSkillRuntimeUI();
  if (!skillRuntimeUI) return;
  const fx = skillEffects();
  const showStamina = typeof started !== 'undefined' && started;
  skillRuntimeUI.style.display = showStamina ? 'flex' : 'none';
  const fill = skillRuntimeUI.querySelector('#skill-stamina-fill');
  if (fill) fill.style.width = Math.max(0, Math.min(100, skillStamina / fx.staminaMax * 100)) + '%';
  const btn = skillRuntimeUI.querySelector('#sandstorm-btn');
  if (!btn) return;
  const now = Date.now();
  btn.style.display = hasSkill('sandstorm') && showStamina ? 'block' : 'none';
  if (sandstormActive(now)) {
    btn.textContent = 'SANDSTORM ' + Math.ceil((sandstormUntil - now) / 1000) + 's';
    btn.classList.add('active');
  } else if (now < sandstormCooldownUntil) {
    btn.textContent = 'Q · ' + Math.ceil((sandstormCooldownUntil - now) / 1000) + 's';
    btn.classList.remove('active');
  } else {
    btn.textContent = 'Q · SANDSTORM';
    btn.classList.remove('active');
  }
}
function activateSandstorm() {
  if (!hasSkill('sandstorm') || !started || paused || shopOpen || skillsOpen) return false;
  const now = Date.now();
  if (now < sandstormCooldownUntil) {
    toast('Sandstorm ready in ' + Math.ceil((sandstormCooldownUntil - now) / 1000) + 's');
    sfx.denied();
    return false;
  }
  sandstormUntil = now + 12000;
  sandstormCooldownUntil = sandstormUntil + 75000;
  applySkillEffects();
  toast('SANDSTORM! Triple suction for 12s');
  if (sfx.skillUnlock) sfx.skillUnlock();
  return true;
}
function skillMovementSpeed(dt, wantSprint, moving) {
  const fx = skillEffects();
  const sprinting = !!(wantSprint && moving && skillStamina > 0);
  if (sprinting) skillStamina = Math.max(0, skillStamina - 20 * dt);
  else skillStamina = Math.min(fx.staminaMax, skillStamina + fx.staminaRecovery * dt);
  return {
    speed: 4.4 * fx.moveMult * (sprinting ? 1.7 : 1),
    sprinting
  };
}
function clearExplorationMarkers() {
  if (typeof scene !== 'undefined' && scene) {
    for (const m of explorationMarkers) {
      scene.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
  }
  explorationMarkers = [];
}
function treasureRarity(t) {
  if (t.value >= 240) return 'legendary';
  if (t.value >= 90) return 'rare';
  return 'common';
}
function updateExploration(dt) {
  if (!started || paused || !currentStage || !player) return;
  const fx = skillEffects();
  const remaining = currentStage.treasures.filter(t => !state.treasuresFound.includes(t.id));
  let nearest = Infinity;
  for (const t of remaining) {
    nearest = Math.min(nearest, Math.hypot(player.pos.x - t.x, player.pos.z - t.z));
  }
  if (hasSkill('treasure-sense') && nearest <= 7 * fx.explorationReachMult) {
    treasureTickAcc -= dt;
    if (treasureTickAcc <= 0) {
      const closeness = 1 - nearest / (7 * fx.explorationReachMult);
      treasureTickAcc = 1.15 - 0.85 * Math.max(0, closeness);
      if (typeof AudioSys !== 'undefined') AudioSys.play('uiClick', 0.18 + 0.25 * closeness);
    }
  }
  clearExplorationMarkers();
  if (!hasSkill('finders-luck') || typeof THREE === 'undefined' ||
      typeof scene === 'undefined' || !scene) return;
  const areaCleared = cachedProgress && cachedProgress.pct >= 75;
  for (const t of remaining) {
    const dist = Math.hypot(player.pos.x - t.x, player.pos.z - t.z);
    const masterReveal = hasSkill('master-explorer') && areaCleared;
    if (!masterReveal && dist > 22 * fx.explorationReachMult) continue;
    const rarity = treasureRarity(t);
    let radius = masterReveal ? 1.2 : 3.2;
    if (hasSkill('deep-scanner') && rarity !== 'common') radius *= 0.5;
    const color = hasSkill('deep-scanner')
      ? (rarity === 'legendary' ? 0xc084fc : rarity === 'rare' ? 0xf6c64c : 0x7dd3fc)
      : 0xf6c64c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.12, radius, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85,
        side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(t.x, field.height(t.x, t.z) + 0.08, t.z);
    ring.renderOrder = 5;
    scene.add(ring);
    explorationMarkers.push(ring);
  }
}
function updateSkillRuntime(dt) {
  /* Compare against the state actually applied to tools/HUD, not the
     previous frame. The old dt-based edge check missed expiry after a
     hidden tab, a long frame, or a pause, leaving triple suction and
     the storm HUD rate stuck on through the whole cooldown. */
  const isStorm = sandstormActive();
  if (appliedSandstormState !== isStorm) applySkillEffects();
  skillRuntimeAcc += dt;
  if (skillRuntimeAcc >= 0.12) {
    const step = skillRuntimeAcc;
    skillRuntimeAcc = 0;
    updateExploration(step);
    updateSkillRuntimeUI();
  }
}
document.addEventListener('keydown', e => {
  if (e.repeat) return;
  if ((window.physicalKey ? physicalKey(e) : e.key.toLowerCase()) === 'q') activateSandstorm();
});

/* ---- Skill tree panel ---- */
let skillsOpen = false;
let skillPanel = null, skillBtn = null, skillTip = null;
const SKILL_ICON_PATHS = {
  suction: 'M4 5h13M4 10h16M4 15h11M17 3l4 7-4 7',
  radius: 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 5v3M12 16v3M5 12h3M16 12h3',
  deep: 'M3 6h18M6 11h12M9 16h6M12 16v6M8 19l4 3 4-3',
  storm: 'M4 7h11a4 4 0 1 0-4-4M2 12h16a4 4 0 1 1-4 4M5 17h8',
  bag: 'M7 9h10l1.6 12H5.4Z M9 9a3 3 0 0 1 6 0',
  compress: 'M12 3v7M8 6l4 4 4-4M12 21v-7M8 18l4-4 4 4M4 12h16',
  deposit: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  strap: 'M6 3v18M6 7h12M18 7v10M6 17h12',
  feet: 'M7 4v8l5 3M7 12l-3 8M17 4v7l-4 4M17 11l3 9',
  price: 'M12 2v20M17 6.5c-.8-1.6-2.6-2.5-5-2.5-3 0-5 1.6-5 4 0 5.5 10 3.4 10 8 0 2.4-2.2 4-5 4-2.6 0-4.5-1.1-5.4-3',
  crown: 'M3 18h18M4 18L3 8l6 4 3-7 3 7 6-4-1 10Z',
  pitch: 'M4 11v3l11 5V6L4 11ZM15 9a4 4 0 0 1 0 7M7 14v6',
  bulk: 'M4 8l8-4 8 4v9l-8 4-8-4Z M4 8l8 4 8-4M12 12v9',
  gem: 'M7 3h10l4 6-9 12L3 9Z M3 9h18M12 21L8 9l3-6M12 21l4-12-3-6',
  heart: 'M12 21C6 16.5 3 13.2 3 9.6 3 6.8 5.1 4.5 7.8 4.5c1.7 0 3.2.9 4.2 2.3 1-1.4 2.5-2.3 4.2-2.3C18.9 4.5 21 6.8 21 9.6c0 3.6-3 6.9-9 11.4Z',
  infinity: 'M7 8a4 4 0 1 0 0 8c4 0 6-8 10-8a4 4 0 1 1 0 8c-4 0-6-8-10-8Z',
  bolt: 'M13 2L6 14h5l-1 8 8-12h-5Z',
  walker: 'M13 4a2 2 0 1 0 0.01 0M11 8l-3 5 3 3 1 5M11 8l4 3 4 1M8 13l-4 4M14 16l4 5',
  sense: 'M4 12a8 8 0 0 1 16 0M7 12a5 5 0 0 1 10 0M10 12a2 2 0 0 1 4 0M12 12h.01',
  ring: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  search: 'M10.5 3.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15.5 15.5L21 21',
  scanner: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M3 12h18',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5l-2 5-5 2 2-5Z'
};
function skillIconSVG(skill) {
  const d = SKILL_ICON_PATHS[skill.icon] || SKILL_ICON_PATHS.sense;
  return '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor"' +
    ' stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="' + d + '"/></svg>';
}
const SKILL_STAGE_W = 1120, SKILL_STAGE_H = 720;
const SKILL_HUB_X = 560, SKILL_HUB_Y = 340;
const SKILL_TABS = [['skills', 'SKILLS', true]];
function updateSkillButton() {
  if (!skillBtn) return;
  const pts = skillPointsAvailable();
  skillBtn.textContent = 'SKILLS [K]' + (pts > 0 ? ' · ' + pts + ' pt' : '');
  skillBtn.style.borderColor = pts > 0 ? '#f59e0b' : 'rgba(148,163,184,.45)';
}
function ensureSkillStyles() {
  if (document.getElementById('skill-styles')) return;
  const st = document.createElement('style');
  st.id = 'skill-styles';
  st.textContent = [
    '#skill-tree{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;',
    'background:rgba(5,10,20,.82);pointer-events:auto;}',
    '.sk-card{background:linear-gradient(180deg,#18263d,#0d1626);border:1px solid rgba(120,150,190,.38);',
    'border-radius:14px;width:min(1180px,calc(100% - 20px));height:calc(100% - 20px);display:flex;',
    'flex-direction:column;color:#e6ebf5;font-family:system-ui,sans-serif;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6);}',
    '.sk-top{display:flex;align-items:center;gap:8px;padding:9px 12px;background:rgba(96,128,170,.16);',
    'border-bottom:1px solid rgba(120,150,190,.22);position:sticky;top:0;z-index:8;backdrop-filter:blur(8px);}',
    '.sk-tab{padding:7px 20px;border-radius:8px;font:800 11px system-ui,sans-serif;letter-spacing:.09em;',
    'color:#9fb0c8;background:rgba(255,255,255,.04);border:1px solid rgba(140,160,190,.25);cursor:pointer;}',
    '.sk-tab.on{background:linear-gradient(180deg,#f6c64c,#dfa52c);color:#2a1e05;border-color:#f8d97e;',
    'box-shadow:0 2px 10px rgba(245,180,60,.35);cursor:default;}',
    '.sk-tab.soon{opacity:.42;cursor:default;}',
    '.sk-closehint{margin-left:auto;display:flex;align-items:center;gap:10px;font:700 10px system-ui,sans-serif;',
    'letter-spacing:.08em;color:#9fb0c8;}',
    '.sk-x{width:28px;height:28px;border-radius:7px;border:1px solid rgba(140,160,190,.35);background:rgba(255,255,255,.06);',
    'color:#dbe4f2;font:800 14px system-ui,sans-serif;cursor:pointer;}',
    '.sk-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:14px 22px 2px;}',
    '.sk-points{font:900 24px system-ui,sans-serif;letter-spacing:.04em;color:#f6c64c;}',
    '.sk-level{font:800 10px system-ui,sans-serif;letter-spacing:.1em;color:#9fb0c8;margin-top:5px;}',
    '.sk-right{text-align:right;}',
    '.sk-learned{font:900 12px system-ui,sans-serif;letter-spacing:.08em;color:#e6ebf5;}',
    '.sk-hint{font:500 11px/1.55 system-ui,sans-serif;color:#8fa1ba;margin-top:6px;}',
    '.sk-stage{position:relative;width:100%;flex:1 1 auto;min-height:0;overflow:hidden;cursor:grab;touch-action:none;}',
    '.sk-stage.dragging{cursor:grabbing;}',
    '.sk-zoom{position:absolute;right:12px;bottom:12px;z-index:9;display:none;gap:6px;}',
    '@media (pointer:coarse),(max-width:900px){.sk-zoom{display:flex}}',
    '.sk-zoom button{width:40px;height:40px;border-radius:10px;border:1px solid rgba(246,198,76,.6);background:rgba(15,25,42,.92);color:#f6c64c;font:900 20px system-ui,sans-serif;cursor:pointer;}',
    '.sk-zoom button:active{background:rgba(246,198,76,.3);}',
    '.sk-plot{position:absolute;left:50%;top:0;transform:translateX(-50%);width:' + SKILL_STAGE_W +
      'px;height:' + SKILL_STAGE_H + 'px;transform-origin:top center;}',
    '@media (max-width:760px){',
    '.sk-head{padding:10px 14px 0}.sk-points{font-size:18px}.sk-hint{display:none}',
    '.sk-foot{padding:8px 14px 12px}.sk-top{gap:5px;padding:8px}',
    '.sk-closehint span{display:none}.sk-tab{padding:6px 7px;font-size:9px;letter-spacing:.04em}}',
    '.sk-links{position:absolute;left:0;top:0;overflow:visible;}',
    '.sk-links line{stroke:rgba(138,158,188,.38);stroke-width:2;}',
    '.sk-links line.on{stroke:rgba(246,198,76,.88);stroke-width:2.6;}',
    '.sk-node{position:absolute;width:48px;height:48px;transform:translate(-50%,-50%);border-radius:11px;',
    'display:flex;align-items:center;justify-content:center;font-size:22px;background:rgba(15,25,42,.96);',
    'border:2px solid rgba(140,160,190,.34);color:#7d8ea6;cursor:pointer;padding:0;',
    'transition:box-shadow .12s,border-color .12s,transform .12s;}',
    '.sk-node.keystone{width:58px;height:58px;transform:translate(-50%,-50%) rotate(45deg);border-radius:12px;}',
    '.sk-node.keystone>*{transform:rotate(-45deg);}',
    '.sk-node.hidden{border-style:dashed;color:#8fa1ba;}',
    '.sk-node.available{border-color:#f6c64c;color:#f6c64c;background:rgba(246,198,76,.13);',
    'box-shadow:0 0 18px rgba(246,198,76,.35);animation:skPulse 1.6s ease-in-out infinite;}',
    '.sk-node.learned{border-color:#f8d97e;background:linear-gradient(180deg,#b45309,#92400e);color:#fde68a;',
    'box-shadow:0 0 16px rgba(246,198,76,.28);}',
    '.sk-node.keystone.learned{background:linear-gradient(180deg,#f6c64c,#dfa52c);color:#2a1e05;}',
    '.sk-node:hover,.sk-node:focus-visible{box-shadow:0 0 24px rgba(246,198,76,.55);outline:2px solid rgba(246,198,76,.65);outline-offset:2px;}',
    '@keyframes skPulse{0%,100%{box-shadow:0 0 12px rgba(246,198,76,.25)}50%{box-shadow:0 0 26px rgba(246,198,76,.55)}}',
    '.sk-cost{position:absolute;bottom:-9px;right:-9px;background:#0d1626;border:1px solid rgba(246,198,76,.65);',
    'border-radius:8px;font:800 9px system-ui,sans-serif;padding:1px 5px;color:#f6c64c;z-index:2;}',
    '.sk-node.keystone .sk-cost{transform:rotate(-45deg);bottom:-13px;right:-13px;}',
    '.sk-branch-label{position:absolute;transform:translate(-50%,-50%);font:900 10px system-ui,sans-serif;',
    'letter-spacing:.16em;color:rgba(159,176,200,.72);pointer-events:none;white-space:nowrap;}',
    '.sk-hub{position:absolute;left:' + SKILL_HUB_X + 'px;top:' + SKILL_HUB_Y + 'px;width:66px;height:66px;',
    'transform:translate(-50%,-50%) rotate(45deg);border-radius:13px;z-index:3;',
    'background:linear-gradient(180deg,#f6c64c,#dfa52c);border:2px solid #fbe08a;display:flex;align-items:center;',
    'justify-content:center;box-shadow:0 0 30px rgba(246,198,76,.5);}',
    '.sk-hub>div{transform:rotate(-45deg);text-align:center;color:#2a1e05;line-height:1.05;}',
    '.sk-hub b{display:block;font:900 19px system-ui,sans-serif;}',
    '.sk-hub span{font:800 8px system-ui,sans-serif;letter-spacing:.12em;}',
    '.sk-foot{display:flex;align-items:center;gap:18px;padding:10px 22px 16px;border-top:1px solid rgba(120,150,190,.16);}',
    '.sk-note{font:500 11px/1.5 system-ui,sans-serif;color:#8fa1ba;}',
    '#skill-respec{background:linear-gradient(180deg,#5d80b6,#3f5f92);border:1px solid rgba(180,200,230,.4);',
    'border-radius:8px;color:#fff;font:800 11px system-ui,sans-serif;letter-spacing:.08em;padding:10px 20px;cursor:pointer;}',
    '.sk-tip{position:fixed;z-index:80;pointer-events:none;display:none;background:rgba(10,17,29,.98);',
    'border:1px solid rgba(246,198,76,.55);border-radius:11px;padding:10px 12px;width:250px;',
    'font:500 12px/1.5 system-ui,sans-serif;color:#dfe6f2;box-shadow:0 14px 34px rgba(0,0,0,.55);}',
    '.sk-tip .sk-cat{color:#93c5fd;font-size:9px;font-weight:900;letter-spacing:.14em;}',
    '.sk-tip b{color:#f6c64c;display:block;margin:2px 0 3px;font-size:15px;}',
    '.sk-tip .sk-stat{display:block;margin-top:6px;color:#fde68a;font-weight:800;letter-spacing:.04em;}',
    '.sk-tip i{display:block;margin-top:5px;color:#9fb0c8;font-style:normal;}',
    '.sk-tip .sk-state-learned{color:#4ade80;font-weight:900;letter-spacing:.08em;}',
    '#skill-runtime{position:fixed;left:50%;bottom:calc(86px + var(--safe-bottom));transform:translateX(-50%);z-index:18;',
    'display:none;align-items:center;gap:10px;pointer-events:none;font-family:system-ui,sans-serif;}',
    '#skill-stamina-wrap{display:flex;align-items:center;gap:7px;background:rgba(15,25,42,.72);',
    'border:1px solid rgba(255,255,255,.16);border-radius:99px;padding:5px 9px;color:#dbeafe;',
    'font:800 9px system-ui,sans-serif;letter-spacing:.1em;}',
    '#skill-stamina-bar{width:130px;height:8px;background:rgba(255,255,255,.16);border-radius:99px;overflow:hidden;}',
    '#skill-stamina-fill{height:100%;width:100%;background:linear-gradient(90deg,#38bdf8,#4ade80);border-radius:99px;}',
    '#sandstorm-btn{pointer-events:auto;border:1px solid rgba(246,198,76,.7);border-radius:99px;',
    'background:rgba(120,53,15,.88);color:#fde68a;font:900 11px system-ui,sans-serif;letter-spacing:.06em;',
    'padding:7px 12px;cursor:pointer;}',
    '#sandstorm-btn.active{background:linear-gradient(180deg,#f6c64c,#dfa52c);color:#2a1e05;}',
    '@media (max-width:640px){#skill-runtime{bottom:calc(132px + var(--safe-bottom))}#skill-stamina-bar{width:86px}}'
  ].join('');
  document.head.appendChild(st);
}
function buildSkillUI() {
  if (skillPanel) return;
  ensureSkillStyles();
  skillBtn = document.createElement('button');
  skillBtn.id = 'skills-btn';
  skillBtn.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:40;pointer-events:auto;' +
    'background:rgba(30,41,59,.88);border:1px solid rgba(148,163,184,.45);border-radius:10px;' +
    'padding:8px 12px;color:#e2e8f0;font:700 11px system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;';
  skillBtn.addEventListener('click', () => { skillsOpen ? closeSkillTree() : openSkillTree(); });
  document.body.appendChild(skillBtn);

  skillPanel = document.createElement('div');
  skillPanel.id = 'skill-tree';
  skillPanel.innerHTML =
    '<div class="sk-card" role="dialog" aria-label="Skill tree">' +
      '<div class="sk-top">' +
        SKILL_TABS.map(([id, label, live]) =>
          '<button class="sk-tab ' + (live ? 'on' : 'soon') + '"' +
          (live ? '' : ' disabled title="Not built yet"') + '>' + label + '</button>').join('') +
        '<div class="sk-closehint"><span>K / ESC close</span>' +
        '<button class="sk-x" id="skill-close" aria-label="Close skill tree">×</button></div>' +
      '</div>' +
      '<div class="sk-head">' +
        '<div><div class="sk-points" id="skill-points"></div>' +
        '<div class="sk-level" id="skill-level"></div></div>' +
        '<div class="sk-right"><div class="sk-learned" id="skill-learned"></div>' +
        '<div class="sk-hint">Hover a skill to read it.<br>Click to learn it.<br>One skill point per level.</div></div>' +
      '</div>' +
      '<div class="sk-stage" id="skill-viewport"><div class="sk-plot" id="skill-stage">' +
        '<svg class="sk-links" id="skill-links" width="' + SKILL_STAGE_W + '" height="' + SKILL_STAGE_H + '"></svg>' +
        '<div class="sk-hub" id="skill-hub"><div><b id="skill-hub-pts">0</b><span>SP</span></div></div>' +
      '</div><div class="sk-zoom">' +
        '<button id="skill-zoom-out" aria-label="Zoom out">−</button>' +
        '<button id="skill-zoom-reset" aria-label="Reset view" style="font-size:14px;">⌂</button>' +
        '<button id="skill-zoom-in" aria-label="Zoom in">+</button>' +
      '</div></div>' +
      '<div class="sk-foot">' +
        '<div class="sk-note">Sell your sand and finds first,<br>then every point back, free.</div>' +
        '<button id="skill-respec">RESET SKILLS</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(skillPanel);
  skillTip = document.createElement('div');
  skillTip.className = 'sk-tip';
  document.body.appendChild(skillTip);
  $('skill-close').addEventListener('click', closeSkillTree);
  $('skill-zoom-in').addEventListener('click', () => setSkillZoom(skillZoom * 1.35));
  $('skill-zoom-out').addEventListener('click', () => setSkillZoom(skillZoom / 1.35));
  $('skill-zoom-reset').addEventListener('click', () => { skillZoom = 1; skillPanX = 0; skillPanY = 0; fitSkillStage(); });
  initSkillPan();
  $('skill-respec').addEventListener('click', respecSkills);
  skillPanel.addEventListener('click', e => { if (e.target === skillPanel) closeSkillTree(); });
  ensureSkillRuntimeUI();
  updateSkillButton();
}
function showSkillTip(id, node) {
  const s = SKILLS[id], stateName = skillState(id), blocker = skillBuyBlocker(id);
  const branch = SKILL_BRANCHES.find(b => b.id === s.branch);
  skillTip.innerHTML =
    '<span class="sk-cat">' + branch.name + (s.type === 'keystone' ? ' · KEYSTONE' : '') + '</span>' +
    '<b>' + s.name + '</b>' + s.desc +
    '<span class="sk-stat">' + s.stat + '</span>' +
    (stateName === 'learned'
      ? '<i class="sk-state-learned">LEARNED</i>'
      : '<i>Costs ' + s.cost + ' skill point' + (s.cost > 1 ? 's' : '') +
        (blocker ? '<br>' + blocker : '<br>Click to learn') + '</i>');
  skillTip.style.display = 'block';
  const box = node.getBoundingClientRect();
  const tipW = 250, tipH = skillTip.offsetHeight || 150;
  let left = box.left + box.width / 2 - tipW / 2;
  let top = box.bottom + 10;
  if (top + tipH > window.innerHeight - 8) top = box.top - tipH - 10;
  left = Math.max(8, Math.min(window.innerWidth - tipW - 8, left));
  top = Math.max(8, top);
  skillTip.style.left = left + 'px';
  skillTip.style.top = top + 'px';
}
function hideSkillTip() { if (skillTip) skillTip.style.display = 'none'; }
let skillZoom = 1, skillPanX = 0, skillPanY = 0;
function skillZoomEnabled() {
  return window.matchMedia('(pointer:coarse)').matches || window.innerWidth <= 900;
}
function setSkillZoom(z) {
  if (!skillZoomEnabled()) return;
  skillZoom = Math.max(1, Math.min(4, z));
  if (skillZoom === 1) { skillPanX = 0; skillPanY = 0; }
  fitSkillStage();
}
function fitSkillStage() {
  const stageEl = skillPanel && skillPanel.querySelector('.sk-stage');
  const plot = document.getElementById('skill-stage');
  if (!stageEl || !plot) return;
  const sw = stageEl.clientWidth, sh = stageEl.clientHeight;
  const base = Math.min(sw / SKILL_STAGE_W, sh / SKILL_STAGE_H);
  const scale = base * skillZoom;
  const top = Math.max(0, (sh - SKILL_STAGE_H * base) / 2);
  /* Pan is clamped to the plot's own edges, at every zoom: a plot that fits
     cannot move at all, and a zoomed plot stops as soon as its edge reaches
     the edge of the stage. The tree can never be dragged out of view. */
  const pw = SKILL_STAGE_W * scale, ph = SKILL_STAGE_H * scale;
  const maxPanX = Math.max(0, (pw - sw) / 2);
  skillPanX = Math.max(-maxPanX, Math.min(maxPanX, skillPanX));
  const minPanY = ph > sh ? sh - top - ph : 0;
  const maxPanY = ph > sh ? -top : 0;
  skillPanY = Math.max(minPanY, Math.min(maxPanY, skillPanY));
  plot.style.transform = 'translate(calc(-50% + ' + skillPanX + 'px), ' +
    skillPanY + 'px) scale(' + scale + ')';
  plot.style.top = top + 'px';
}
function initSkillPan() {
  const vp = document.getElementById('skill-viewport');
  if (!vp) return;
  const pointers = new Map();
  let lastX = 0, lastY = 0, moved = 0, pinchDist = 0;
  vp.addEventListener('pointerdown', e => {
    if (!skillZoomEnabled()) return;
    if (e.target.closest('.sk-zoom')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastX = e.clientX; lastY = e.clientY; moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
    vp.classList.add('dragging');
  });
  vp.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) setSkillZoom(skillZoom * d / pinchDist);
      pinchDist = d; moved = 99;
      return;
    }
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) {
      skillPanX += dx; skillPanY += dy;
      hideSkillTip();
      fitSkillStage();
    }
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (!pointers.size) vp.classList.remove('dragging');
  };
  vp.addEventListener('pointerup', end);
  vp.addEventListener('pointercancel', end);
  // A drag must not buy the skill it started on.
  vp.addEventListener('click', e => {
    // The zoom cluster sits inside the viewport, so a drag must not swallow
    // the first tap on +, - or reset the way it swallows a skill tap.
    if (e.target.closest && e.target.closest('.sk-zoom')) { moved = 0; return; }
    if (moved > 4) { e.stopPropagation(); e.preventDefault(); moved = 0; }
  }, true);
  vp.addEventListener('wheel', e => {
    if (!skillZoomEnabled()) return;
    e.preventDefault();
    setSkillZoom(skillZoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  }, { passive: false });
}
window.addEventListener('resize', () => { if (skillsOpen) fitSkillStage(); });
function renderSkillTree() {
  updateSkillButton();
  if (!skillPanel || !skillsOpen) return;
  const card = skillPanel.querySelector('.sk-card');
  const keepScroll = card ? card.scrollTop : 0;
  const learned = SKILL_IDS.filter(id => hasSkill(id)).length;
  $('skill-points').textContent = skillPointsAvailable() + ' SKILL POINTS';
  $('skill-level').textContent = 'LEVEL ' + state.level + ' · ' + Math.floor(state.xp) +
    ' / ' + xpForLevel(state.level) + ' XP';
  $('skill-learned').textContent = learned + ' / ' + SKILL_IDS.length + ' LEARNED';
  $('skill-hub-pts').textContent = skillPointsAvailable();

  fitSkillStage();
  const stage = $('skill-stage');
  const links = $('skill-links');
  [...stage.querySelectorAll('.sk-node,.sk-branch-label')].forEach(n => n.remove());
  links.innerHTML = '';

  const labels = [
    ['VACUUM', 712, 82], ['LOGISTICS', 256, 300], ['ECONOMY', 788, 300],
    ['ENDURANCE', 332, 628], ['EXPLORATION', 864, 628]
  ];
  for (const [text, x, y] of labels) {
    const label = document.createElement('div');
    label.className = 'sk-branch-label';
    label.textContent = text;
    label.style.left = x + 'px'; label.style.top = y + 'px';
    stage.appendChild(label);
  }

  const drawn = new Set();
  function drawLine(from, to, on) {
    const key = [from.x, from.y, to.x, to.y].join(':');
    if (drawn.has(key)) return;
    drawn.add(key);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', from.x); line.setAttribute('y1', from.y);
    line.setAttribute('x2', to.x); line.setAttribute('y2', to.y);
    if (on) line.setAttribute('class', 'on');
    links.appendChild(line);
  }
  for (const id of SKILL_IDS) {
    const s = SKILLS[id];
    if ((s.requiresAny || []).length === 0 && id !== 'treasure-sense') {
      drawLine({ x: SKILL_HUB_X, y: SKILL_HUB_Y }, s, hasSkill(id) || skillPrereqsMet(id));
    }
  }
  drawLine({ x: SKILL_HUB_X, y: SKILL_HUB_Y }, SKILLS['treasure-sense'], true);
  for (const [fromId, toId] of SKILL_EDGES) {
    drawLine(SKILLS[fromId], SKILLS[toId], hasSkill(toId) || skillPrereqsMet(toId));
  }

  for (const id of SKILL_IDS) {
    const s = SKILLS[id], stateName = skillState(id);
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'sk-node ' + stateName + (s.type === 'keystone' ? ' keystone' : '');
    node.style.left = s.x + 'px';
    node.style.top = s.y + 'px';
    node.dataset.skill = id;
    node.dataset.state = stateName;
    if (stateName === 'hidden') {
      node.innerHTML = '<span aria-hidden="true">?</span>';
      node.setAttribute('aria-label', 'Hidden skill');
    } else {
      node.innerHTML = skillIconSVG(s) +
        (stateName === 'available' && s.cost > 0
          ? '<span class="sk-cost">' + s.cost + ' SP</span>' : '');
      node.setAttribute('aria-label', s.name + ', ' + stateName +
        (stateName === 'available' ? ', costs ' + s.cost + ' skill points' : ''));
    }
    node.addEventListener('mouseenter', () => {
      if (stateName !== 'hidden') showSkillTip(id, node);
    });
    node.addEventListener('focus', () => {
      if (stateName !== 'hidden') showSkillTip(id, node);
    });
    node.addEventListener('mouseleave', hideSkillTip);
    node.addEventListener('blur', hideSkillTip);
    node.addEventListener('click', () => {
      hideSkillTip();
      if (stateName === 'hidden') {
        sfx.denied();
        toast('Learn a connected skill to reveal this one');
        return;
      }
      buySkill(id);
    });
    stage.appendChild(node);
  }
  if (card) card.scrollTop = keepScroll;
}
function openSkillTree() {
  if (!started || paused || shopOpen) return;
  if (!$('pause-screen').classList.contains('hidden')) return;
  buildSkillUI();
  skillsOpen = true;
  skillZoom = 1; skillPanX = 0; skillPanY = 0;   // never reopen displaced
  paused = true;
  skillPanel.style.display = 'flex';
  if (document.pointerLockElement) document.exitPointerLock();
  sfx.click();
  renderSkillTree();
}
function closeSkillTree() {
  if (!skillsOpen) return;
  skillsOpen = false;
  skillZoom = 1; skillPanX = 0; skillPanY = 0;   // and never leave it displaced
  hideSkillTip();
  if (skillPanel) skillPanel.style.display = 'none';
  paused = false;
  playStartTs = Date.now();
  if (started && !isTouch) lockPointer();
  sfx.click();
  updateSkillButton();
}
document.addEventListener('keydown', e => {
  if (e.repeat) return;
  if ((window.physicalKey ? physicalKey(e) : e.key.toLowerCase()) === 'k') skillsOpen ? closeSkillTree() : openSkillTree();
  else if (e.key === 'Escape' && skillsOpen) closeSkillTree();
});
window.SkillTree = {
  defs: SKILLS, branches: SKILL_BRANCHES, edges: SKILL_EDGES,
  learned: () => [...learnedSkills],
  ranks: () => Object.fromEntries([...learnedSkills].map(id => [id, 1])),
  pointsAvailable: skillPointsAvailable,
  pointsSpent: skillPointsSpent,
  effects: skillEffects,
  state: skillState,
  buy: buySkill, respec: respecSkills,
  activateSandstorm,
  stamina: () => ({ current: skillStamina, max: skillEffects().staminaMax }),
  open: openSkillTree, close: closeSkillTree,
  render: renderSkillTree
};
buildSkillUI();
loadSkills();

/* ---------------- Bag / tool helpers + XP ---------------- */
function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }


function xpForLevel(lvl) { return 100 * lvl; }
function addXp(amount) {
  state.xp += amount;
  while (state.xp >= xpForLevel(state.level)) {
    state.xp -= xpForLevel(state.level);
    state.level++;
    const bonus = Math.round(10 * state.level);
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
    // PLAY starts the game at once everywhere; the story intro lives
    // on the WATCH INTRO button for anyone who wants it.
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
