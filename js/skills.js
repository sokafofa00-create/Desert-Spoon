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
   same pattern as the volume control in shop.js) ----
   Layout follows Ahmed's reference: one radial node tree around a central
   skill-point hub, connector lines between the nodes, amber icon nodes for
   anything unlocked or learnable, "?" squares for what a prerequisite still
   hides, the header block with points and learned count, the hint block on
   the right, and RESET SKILLS with its note along the bottom. */
let skillsOpen = false;
let skillPanel = null, skillBtn = null, skillTip = null;
const SKILL_ICON = {
  'strong-arms':   'M4 17 L10 5 L14 11 L19 3',
  'wide-scoop':    'M6 9 a5 5 0 1 0 7 7 M12.5 15 L20 21',
  'long-reach':    'M3 12 h15 M14 7 l5 5 -5 5',
  'dune-breaker':  'M2 19 L9 7 L13 14 L16 9 L22 19 Z',
  'deep-pockets':  'M7 9 h10 l1.6 12 H5.4 Z M9 9 a3 3 0 0 1 6 0',
  'haggler':       'M3 9 h11 l-3.5 -3.5 M21 15 H10 l3.5 3.5',
  'golden-touch':  'M12 2.5 l2.6 6.4 6.4 2.6 -6.4 2.6 -2.6 6.4 -2.6 -6.4 -6.4 -2.6 6.4 -2.6 Z',
  'quick-learner': 'M13 2 L6 14 h5 l-1 8 8 -12 h-5 Z',
  'prospector':    'M10.5 3.5 a7 7 0 1 0 0 14 a7 7 0 0 0 0 -14 M15.5 15.5 L21 21',
  'desert-sage':   'M3 20 h18 M7 20 l5 -13 l5 13'
};
function skillIconSVG(id) {
  const d = SKILL_ICON[id];
  if (!d) return '';
  return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"' +
    ' stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
}
/* angle (degrees, 0 = right, -90 = up) and radius from the hub, by tier */
const SKILL_LAYOUT = {
  'strong-arms':   { a: -90, r: 88 },
  'deep-pockets':  { a: 30,  r: 88 },
  'quick-learner': { a: 150, r: 88 },
  'wide-scoop':    { a: -125, r: 155 },
  'long-reach':    { a: -55,  r: 155 },
  'haggler':       { a: 65,   r: 155 },
  'prospector':    { a: 115,  r: 155 },
  'dune-breaker':  { a: -90, r: 215 },
  'golden-touch':  { a: 30,  r: 215 },
  'desert-sage':   { a: 150, r: 215 }
};
/* which node each connector line runs from (the hub feeds the tier-1 row) */
const SKILL_PARENT = {
  'wide-scoop': 'strong-arms', 'long-reach': 'wide-scoop', 'dune-breaker': 'wide-scoop',
  'haggler': 'deep-pockets', 'golden-touch': 'haggler',
  'prospector': 'quick-learner', 'desert-sage': 'prospector'
};
const SKILL_STAGE_W = 640, SKILL_STAGE_H = 470, SKILL_HUB_X = 320, SKILL_HUB_Y = 245;
const SKILL_TABS = [['skills', 'SKILLS', true], ['areas', 'AREAS', false],
  ['collection', 'COLLECTION', false], ['records', 'RECORDS', false]];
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
    'background:rgba(9,15,26,.78);pointer-events:auto;}',
    '.sk-card{background:linear-gradient(180deg,#1b2537,#121a28);border:1px solid rgba(120,150,190,.35);',
    'border-radius:14px;width:min(900px,calc(100% - 24px));max-height:calc(100% - 24px);display:flex;',
    'flex-direction:column;color:#e6ebf5;font-family:system-ui,sans-serif;overflow:auto;box-shadow:0 24px 60px rgba(0,0,0,.55);}',
    '.sk-top{display:flex;align-items:center;gap:8px;padding:9px 12px;background:rgba(96,128,170,.16);',
    'border-bottom:1px solid rgba(120,150,190,.22);}',
    '.sk-tab{padding:6px 18px;border-radius:8px;font:700 11px system-ui,sans-serif;letter-spacing:.09em;',
    'color:#9fb0c8;background:rgba(255,255,255,.04);border:1px solid rgba(140,160,190,.25);cursor:pointer;}',
    '.sk-tab.on{background:linear-gradient(180deg,#f6c64c,#dfa52c);color:#2a1e05;border-color:#f8d97e;',
    'box-shadow:0 2px 10px rgba(245,180,60,.35);cursor:default;}',
    '.sk-tab.soon{opacity:.42;cursor:default;}',
    '.sk-closehint{margin-left:auto;display:flex;align-items:center;gap:10px;font:600 10px system-ui,sans-serif;',
    'letter-spacing:.08em;color:#9fb0c8;}',
    '.sk-x{width:26px;height:26px;border-radius:7px;border:1px solid rgba(140,160,190,.35);background:rgba(255,255,255,.06);',
    'color:#dbe4f2;font:700 13px system-ui,sans-serif;cursor:pointer;}',
    '.sk-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:14px 20px 2px;}',
    '.sk-points{font:800 21px system-ui,sans-serif;letter-spacing:.04em;color:#f6c64c;}',
    '.sk-level{font:700 10px system-ui,sans-serif;letter-spacing:.1em;color:#9fb0c8;margin-top:5px;}',
    '.sk-right{text-align:right;}',
    '.sk-learned{font:800 11px system-ui,sans-serif;letter-spacing:.08em;color:#e6ebf5;}',
    '.sk-hint{font:500 10.5px/1.55 system-ui,sans-serif;color:#8fa1ba;margin-top:6px;}',
    '.sk-stage{position:relative;width:100%;height:' + SKILL_STAGE_H + 'px;flex:0 0 auto;}',
    '.sk-plot{position:absolute;left:50%;top:0;transform:translateX(-50%);width:' + SKILL_STAGE_W +
      'px;height:' + SKILL_STAGE_H + 'px;}',
    /* phone width: the same graph, scaled to fit instead of scrolling sideways */
    '@media (max-width:720px){.sk-stage{height:300px}.sk-plot{transform:translateX(-50%) scale(.6);',
    'transform-origin:top center}.sk-head{padding:10px 14px 0}.sk-points{font-size:17px}',
    '.sk-hint{display:none}.sk-foot{padding:8px 14px 12px}',
    '.sk-top{gap:5px;padding:8px 8px}',
    '.sk-closehint span{display:none}.sk-closehint{margin-left:auto;gap:0}',
    '.sk-tab{padding:6px 7px;font-size:9px;letter-spacing:.05em;flex:0 1 auto;min-width:0;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sk-x{flex:0 0 auto;width:28px;height:28px}}',
    '.sk-links{position:absolute;left:0;top:0;}',
    '.sk-links line{stroke:rgba(138,158,188,.42);stroke-width:2;}',
    '.sk-links line.on{stroke:rgba(246,198,76,.8);stroke-width:2.5;}',
    '.sk-node{position:absolute;width:46px;height:46px;transform:translate(-50%,-50%);border-radius:11px;',
    'display:flex;align-items:center;justify-content:center;font-size:20px;background:rgba(255,255,255,.05);',
    'border:2px solid rgba(140,160,190,.32);color:#7d8ea6;cursor:pointer;transition:box-shadow .12s,border-color .12s;}',
    '.sk-node.hidden{border-style:dashed;}',
    '.sk-node.ready{border-color:#f6c64c;color:#f6c64c;background:rgba(246,198,76,.10);',
    'box-shadow:0 0 16px rgba(246,198,76,.18);}',
    '.sk-node.owned{border-color:#f6c64c;background:linear-gradient(180deg,#f6c64c,#dfa52c);color:#2a1e05;',
    'box-shadow:0 0 18px rgba(246,198,76,.32);}',
    '.sk-node:hover{box-shadow:0 0 20px rgba(246,198,76,.45);}',
    '.sk-node.hidden:hover{box-shadow:0 0 14px rgba(140,160,190,.25);}',
    '.sk-rank{position:absolute;bottom:-8px;right:-8px;background:#0d1626;border:1px solid rgba(140,160,190,.5);',
    'border-radius:8px;font:700 9px system-ui,sans-serif;padding:1px 4px;color:#cfd8e6;}',
    '.sk-hub{position:absolute;left:' + SKILL_HUB_X + 'px;top:' + SKILL_HUB_Y + 'px;width:62px;height:62px;',
    'transform:translate(-50%,-50%) rotate(45deg);border-radius:13px;',
    'background:linear-gradient(180deg,#f6c64c,#dfa52c);border:2px solid #fbe08a;display:flex;align-items:center;',
    'justify-content:center;box-shadow:0 0 28px rgba(246,198,76,.45);}',
    '.sk-hub>div{transform:rotate(-45deg);text-align:center;color:#2a1e05;line-height:1.05;}',
    '.sk-hub b{display:block;font:800 17px system-ui,sans-serif;}',
    '.sk-hub span{font:700 8px system-ui,sans-serif;letter-spacing:.12em;}',
    '.sk-foot{display:flex;align-items:center;gap:18px;padding:10px 20px 16px;border-top:1px solid rgba(120,150,190,.16);}',
    '.sk-note{font:500 10.5px/1.5 system-ui,sans-serif;color:#8fa1ba;}',
    '#skill-respec{background:linear-gradient(180deg,#5d80b6,#3f5f92);border:1px solid rgba(180,200,230,.4);',
    'border-radius:8px;color:#fff;font:700 11px system-ui,sans-serif;letter-spacing:.08em;padding:9px 18px;cursor:pointer;}',
    '.sk-tip{position:absolute;z-index:6;pointer-events:none;display:none;background:rgba(10,17,29,.97);',
    'border:1px solid rgba(140,160,190,.5);border-radius:10px;padding:8px 10px;max-width:230px;',
    'font:500 11px/1.45 system-ui,sans-serif;color:#dfe6f2;box-shadow:0 10px 26px rgba(0,0,0,.5);}',
    '.sk-tip b{color:#f6c64c;display:block;margin-bottom:2px;font-size:12px;}',
    '.sk-tip i{display:block;margin-top:4px;color:#9fb0c8;font-style:normal;}'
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
    'padding:8px 12px;color:#e2e8f0;font:600 11px system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;';
  skillBtn.addEventListener('click', () => { skillsOpen ? closeSkillTree() : openSkillTree(); });
  document.body.appendChild(skillBtn);

  skillPanel = document.createElement('div');
  skillPanel.id = 'skill-tree';
  skillPanel.innerHTML =
    '<div class="sk-card">' +
      '<div class="sk-top">' +
        SKILL_TABS.map(([id, label, live]) =>
          '<button class="sk-tab ' + (live ? 'on' : 'soon') + '"' +
          (live ? '' : ' disabled title="Not built yet"') + '>' + label + '</button>').join('') +
        '<div class="sk-closehint"><span>K / ESC close</span>' +
        '<button class="sk-x" id="skill-close">×</button></div>' +
      '</div>' +
      '<div class="sk-head">' +
        '<div><div class="sk-points" id="skill-points"></div>' +
        '<div class="sk-level" id="skill-level"></div></div>' +
        '<div class="sk-right"><div class="sk-learned" id="skill-learned"></div>' +
        '<div class="sk-hint">Hover a skill to read it.<br>Click to learn it.<br>One skill point per level.</div></div>' +
      '</div>' +
      '<div class="sk-stage"><div class="sk-plot" id="skill-stage">' +
        '<svg class="sk-links" id="skill-links" width="' + SKILL_STAGE_W + '" height="' + SKILL_STAGE_H + '"></svg>' +
        '<div class="sk-hub" id="skill-hub"><div><b id="skill-hub-pts">0</b><span>SP</span></div></div>' +
      '</div></div>' +
      '<div class="sk-foot">' +
        '<div class="sk-note">Sell your sand and finds first,<br>then every point back, free.</div>' +
        '<button id="skill-respec">RESET SKILLS</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(skillPanel);
  skillTip = document.createElement('div');
  skillTip.className = 'sk-tip';
  skillPanel.appendChild(skillTip);
  $('skill-close').addEventListener('click', closeSkillTree);
  $('skill-respec').addEventListener('click', respecSkills);
  skillPanel.addEventListener('click', e => { if (e.target === skillPanel) closeSkillTree(); });
  updateSkillButton();
}
function skillNodePos(id) {
  const l = SKILL_LAYOUT[id];
  const rad = l.a * Math.PI / 180;
  return { x: SKILL_HUB_X + Math.cos(rad) * l.r, y: SKILL_HUB_Y + Math.sin(rad) * l.r };
}
function renderSkillTree() {
  updateSkillButton();
  if (!skillPanel || !skillsOpen) return;
  const card = skillPanel.querySelector('.sk-card');
  const keepScroll = card ? card.scrollTop : 0;
  const learned = Object.keys(SKILLS).filter(id => skillRank(id) > 0).length;
  $('skill-points').textContent = skillPointsAvailable() + ' SKILL POINTS';
  $('skill-level').textContent = 'LEVEL ' + state.level + ' · ' + Math.floor(state.xp) +
    ' / ' + xpForLevel(state.level) + ' XP';
  $('skill-learned').textContent = learned + ' / ' + Object.keys(SKILLS).length + ' LEARNED';
  $('skill-hub-pts').textContent = skillPointsAvailable();

  const stage = $('skill-stage');
  const links = $('skill-links');
  [...stage.querySelectorAll('.sk-node')].forEach(n => n.remove());
  links.innerHTML = '';

  // connector lines: hub -> tier 1, then each skill from the node that gates it
  for (const id of Object.keys(SKILLS)) {
    const to = skillNodePos(id);
    const from = SKILL_PARENT[id] ? skillNodePos(SKILL_PARENT[id]) : { x: SKILL_HUB_X, y: SKILL_HUB_Y };
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', from.x.toFixed(1)); line.setAttribute('y1', from.y.toFixed(1));
    line.setAttribute('x2', to.x.toFixed(1)); line.setAttribute('y2', to.y.toFixed(1));
    if (skillRank(id) > 0 || skillPrereqsMet(id)) line.setAttribute('class', 'on');
    links.appendChild(line);
  }

  for (const id of Object.keys(SKILLS)) {
    const s = SKILLS[id], rank = skillRank(id), pos = skillNodePos(id);
    const ready = skillPrereqsMet(id) && !skillBuyBlocker(id);
    const hidden = !skillPrereqsMet(id);
    const node = document.createElement('button');
    node.className = 'sk-node ' + (rank > 0 ? 'owned' : ready ? 'ready' : 'hidden');
    node.style.left = pos.x + 'px';
    node.style.top = pos.y + 'px';
    node.dataset.skill = id;
    node.innerHTML = (hidden && rank === 0 ? '?' : skillIconSVG(id)) +
      (s.max > 1 ? '<span class="sk-rank">' + rank + '/' + s.max + '</span>' : '');
    node.addEventListener('mouseenter', () => {
      const blocker = skillBuyBlocker(id);
      skillTip.innerHTML = '<b>' + s.name + '</b>' + s.desc +
        '<i>Rank ' + rank + ' / ' + s.max + ' · costs ' + s.cost + ' point' + (s.cost > 1 ? 's' : '') +
        (blocker ? '<br>' + blocker : '<br>Click to learn') + '</i>';
      skillTip.style.display = 'block';
      const box = node.getBoundingClientRect(), host = skillPanel.getBoundingClientRect();
      skillTip.style.left = Math.max(8, box.left - host.left - 90) + 'px';
      skillTip.style.top = Math.max(8, box.top - host.top + box.height + 8) + 'px';
    });
    node.addEventListener('mouseleave', () => { skillTip.style.display = 'none'; });
    node.addEventListener('click', () => { buySkill(id); });
    stage.appendChild(node);
  }
  if (card) card.scrollTop = keepScroll;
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
