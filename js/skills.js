/* Desert Spoon — skills: bag/tool helpers, XP/levels, top-level UI event wiring, and the boot() invocation (last, after all files load). Step zero split of js/game.js (no behavior change). */
'use strict';

function bagCapacity() { return BAGS[state.bag].capacity; }
function toolRate() { return TOOLS[state.tool].rate; }


function xpForLevel(lvl) { return 100 * lvl; }
function addXp(amount) {
  state.xp += amount;
  while (state.xp >= xpForLevel(state.level)) {
    state.xp -= xpForLevel(state.level);
    state.level++;
    const bonus = 10 * state.level;
    state.money += bonus;
    sfx.level();
    spawnGold(new THREE.Vector3(player.pos.x, eyeY() - 0.5, player.pos.z), 30);
    shakeT = Math.max(shakeT, 0.8);
    toast('LEVEL ' + state.level + '! Bonus $' + bonus);
  }
}


$('play-btn').addEventListener('click', () => {
  sfx.click();
  if (rawSaveExists) {
    showConfirm('Start a new game?',
      'Your saved progress will be erased and the desert will be restored.',
      async () => { await wipeSaveAndReset(); startGame(); });
  } else {
    startGame();
  }
});
$('continue-btn').addEventListener('click', () => { sfx.click(); startGame(); });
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
