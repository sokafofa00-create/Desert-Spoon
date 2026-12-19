/* Desert Spoon - REVIEW BUILD (loaded only when the URL carries ?review=1).
   ---------------------------------------------------------------------
   Purpose: let a reviewer see the whole game in one sitting.

   Nothing here runs on the normal URL: the very first check is the query
   parameter, and without it this file returns before touching anything.
   With ?review=1 it:
     - owns every tool and every bag, and equips the top tier of each,
     - owns every skill (spare points left over), and gives plenty of cash,
     - marks every stage cleared so the shop ladder is fully open,
     - shows a small panel (and keys 1-4) that jumps straight to any stage,
     - has a "make the next contract ready" button (and key C) so the
       contract board can be seen renewing without digging for it.

   The review state is saved with the game's own save calls, so a reviewer
   who reloads keeps everything. It is a separate save slot from the live
   game only in the sense that this build is a separate URL; nothing here
   writes to the normal game's storage on the normal URL.
*/
(function () {
  'use strict';

  if (!/[?&]review=1(?:&|$)/.test(location.search)) return; // inert on the normal URL

  /* Separate save slot: this build must never write to the player's own
     save. js/save.js has loaded (review.js sits right after it, before
     skills.js calls boot()), so swapping the prefix here means boot()
     loads and saves under desertspoon.review.* only. */
  try { SaveStore.prefix = 'desertspoon.review.'; } catch (e) {}

  var REVIEW_MONEY = 250000;
  var REVIEW_SPARE_POINTS = 6;
  var panel = null;
  var hidden = false;

  function byId(id) { return document.getElementById(id); }

  function totalSkillCost() {
    var n = 0;
    for (var i = 0; i < SKILL_IDS.length; i++) n += (SKILLS[SKILL_IDS[i]].cost || 0);
    return n;
  }

  /* Give the reviewer everything. Safe to call more than once. */
  function unlockAll() {
    if (typeof state === 'undefined' || !state || typeof TOOLS === 'undefined') return false;
    try {
      state.money = REVIEW_MONEY;
      state.ownedTools = Object.keys(TOOLS);
      state.ownedBags = Object.keys(BAGS);
      state.stagesCleared = STAGES.map(function (s) { return s.id; });
      state.level = Math.max(state.level || 1, 1 + totalSkillCost() + REVIEW_SPARE_POINTS);
      if (!(state.xp > 0)) state.xp = 0;
      if (!(state.totalRemoved > 0)) state.totalRemoved = 200;
      learnedSkills = new Set(SKILL_IDS);
      state.loadKg = Math.min(state.loadKg || 0, BAGS.slagCart.capacity);
      equip('kilnScoop', 'tool');
      equip('slagCart', 'bag');
      if (typeof buildHandTool === 'function') buildHandTool();
      if (typeof sandView !== 'undefined' && sandView && sandView.syncAll) sandView.syncAll();
      refreshProgress();
      updateHUD();
      if (typeof renderSkillTree === 'function') renderSkillTree();
      if (typeof renderShop === 'function') renderShop();
      if (typeof saveGame === 'function') saveGame();
      if (typeof saveSkills === 'function') saveSkills();
      return true;
    } catch (e) {
      if (window.console) console.warn('[review] unlock failed:', e && e.message);
      return false;
    }
  }

  function closeOverlays() {
    try { var s2 = byId('stage2-screen'); if (s2) s2.classList.add('hidden'); } catch (e) {}
    try { var ps = byId('pause-screen'); if (ps) ps.classList.add('hidden'); } catch (e) {}
    try { if (typeof skillsOpen !== 'undefined' && skillsOpen) closeSkillTree(); } catch (e) {}
    try { if (typeof shopOpen !== 'undefined' && shopOpen) closeShop(); } catch (e) {}
    try { if (typeof contractsOpen !== 'undefined' && contractsOpen) closeContracts(); } catch (e) {}
    try { paused = false; } catch (e) {}
  }

  /* Jump straight to a stage. Starts the game first if the reviewer is
     still on the title screen. */
  function jumpTo(stageId) {
    var st = null;
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].id === stageId) st = STAGES[i];
    if (!st) return false;
    unlockAll();
    if (typeof started !== 'undefined' && !started) {
      try { startGame(); } catch (e) {}
    }
    closeOverlays();
    try {
      loadStage(st, {});
      openGate(true); // the gate stands open so a reviewer can also walk on
      refreshProgress();
      updateHUD();
      if (typeof saveGame === 'function') saveGame();
    } catch (e) {
      if (window.console) console.warn('[review] jump failed:', e && e.message);
      return false;
    }
    makeContractReady();
    syncPanel();
    toast('Review build: ' + st.name);
    return true;
  }

  /* Make the next contract on this stage's board complete, so the board
     shows a claim and then the renewal without any digging. */
  function makeContractReady() {
    try {
      var list = contractList();
      var c = null;
      for (var i = 0; i < list.length; i++) {
        if (!contractDone(list[i]) && !contractIsActive(list[i])) { c = list[i]; break; }
      }
      if (!c) {
        for (var j = 0; j < list.length; j++) if (!contractDone(list[j])) { c = list[j]; break; }
      }
      if (!c) { toast('Review build: no contract left on this board'); return false; }
      contractState.actives = contractState.actives || {};
      /* The legacy yard/wadi chain is one contract at a time: clear any
         other legacy active so the board shows a single, ready row.
         Any-order boards (salt pan, glass flats) keep their siblings. */
      if (!c.anyOrder) {
        for (var k in contractState.actives) {
          var sib = contractById(k);
          if (sib && !sib.anyOrder) delete contractState.actives[k];
        }
      }
      contractState.actives[c.id] = (state.totalRemoved || 0) - (c.goalKg + 1);
      syncContractMirror();
      saveContracts();
      if (typeof contractsOpen !== 'undefined' && contractsOpen) renderContracts();
      toast('Review build: "' + c.name + '" is ready to claim at the contract board');
      return true;
    } catch (e) {
      if (window.console) console.warn('[review] contract seed failed:', e && e.message);
      return false;
    }
  }

  /* ---------------- panel ---------------- */
  var CSS = [
    '#review-panel{position:fixed;left:12px;top:50%;transform:translateY(-50%);z-index:99999;width:196px;',
    'background:rgba(10,14,20,.88);border:1px solid #3b4a5c;border-radius:10px;',
    'color:#e8eef6;font:12px/1.35 system-ui,Segoe UI,Roboto,sans-serif;',
    'padding:9px 10px 10px;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:auto;',
    'user-select:none}',
    '#review-panel.rv-hidden{display:none}',
    '#review-panel .rv-head{font-weight:700;letter-spacing:.08em;font-size:11px;',
    'color:#ffd94d;display:flex;justify-content:space-between;align-items:center;margin-bottom:7px}',
    '#review-panel .rv-head span{color:#7f8fa2;font-weight:400;letter-spacing:0}',
    '#review-panel button{display:block;width:100%;margin:0 0 5px;padding:6px 8px;',
    'background:#1d2836;color:#e8eef6;border:1px solid #3b4a5c;border-radius:7px;',
    'font:inherit;text-align:left;cursor:pointer}',
    '#review-panel button:hover{background:#26374a;border-color:#5b7a9a}',
    '#review-panel button.rv-on{background:#2b4a2f;border-color:#4f8a56}',
    '#review-panel .rv-sep{height:1px;background:#2b3a4b;margin:7px 0}',
    '#review-panel .rv-foot{color:#8b9bad;font-size:11px;margin-top:4px}'
  ].join('');

  function buildPanel() {
    if (panel) return panel;
    var style = document.createElement('style');
    style.id = 'review-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    panel = document.createElement('div');
    panel.id = 'review-panel';
    var html = '<div class="rv-head">REVIEW BUILD<span>?review=1</span></div>';
    for (var i = 0; i < STAGES.length; i++) {
      html += '<button data-stage="' + STAGES[i].id + '">' + (i + 1) + ' &middot; ' + STAGES[i].name + '</button>';
    }
    html += '<div class="rv-sep"></div>';
    html += '<button id="rv-contract">Contract: make next one ready</button>';
    html += '<div class="rv-foot">keys 1-' + STAGES.length + ' jump &middot; C contract &middot; H hide</div>';
    panel.innerHTML = html;
    document.body.appendChild(panel);

    panel.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || t.tagName !== 'BUTTON') return;
      ev.preventDefault();
      ev.stopPropagation();
      if (t.getAttribute('data-stage')) jumpTo(t.getAttribute('data-stage'));
      else if (t.id === 'rv-contract') { unlockAll(); makeContractReady(); }
      syncPanel();
    }, true);
    return panel;
  }

  function syncPanel() {
    if (!panel || typeof currentStage === 'undefined' || !currentStage) return;
    var btns = panel.querySelectorAll('button[data-stage]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('rv-on', btns[i].getAttribute('data-stage') === currentStage.id);
    }
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    var k = ev.key;
    if (k >= '1' && k <= String(STAGES.length)) {
      ev.preventDefault();
      jumpTo(STAGES[parseInt(k, 10) - 1].id);
    } else if (k === 'c' || k === 'C') {
      ev.preventDefault();
      unlockAll();
      makeContractReady();
    } else if (k === 'h' || k === 'H') {
      hidden = !hidden;
      if (panel) panel.classList.toggle('rv-hidden', hidden);
    }
  }, true);

  /* Boot hook: the game boots asynchronously (core.js boot()), so wait for
     it before unlocking, then again once the reviewer starts playing. */
  function whenReady(cb) {
    var tries = 0;
    (function poll() {
      var ready = typeof state !== 'undefined' && state &&
        typeof bootDone !== 'undefined' && bootDone;
      if (ready) { cb(); return; }
      if (++tries > 600) return;
      setTimeout(poll, 100);
    })();
  }

  function install() {
    buildPanel();
    whenReady(function () {
      unlockAll();
      syncPanel();
      var startBtn = byId('play-btn'), contBtn = byId('continue-btn');
      if (startBtn) startBtn.addEventListener('click', function () { setTimeout(function () { unlockAll(); syncPanel(); }, 200); });
      if (contBtn) contBtn.addEventListener('click', function () { setTimeout(function () { unlockAll(); syncPanel(); }, 200); });
      var note = document.createElement('div');
      note.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;color:#ffd94d;' +
        'font:600 11px/1.3 system-ui,sans-serif;background:rgba(10,14,20,.8);border:1px solid #3b4a5c;' +
        'border-radius:8px;padding:6px 9px;letter-spacing:.06em;pointer-events:none';
      note.textContent = 'REVIEW BUILD - ' + STAGES.length + ' STAGES - ALL UNLOCKED';
      document.body.appendChild(note);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
