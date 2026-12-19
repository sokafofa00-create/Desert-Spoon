/* Desert Spoon — living main menu + story intro.
   The menu background is the real yard: a slow orbiting diorama camera
   over the actual map, an eroding-sand logo, and a letterboxed story
   intro (first start + WATCH INTRO replay) told with camera shots of
   the same place. Original story/captions for Desert Spoon. */
'use strict';

const MenuIntro = (() => {
  let menuT = Math.random() * 100;
  let intro = null; // { t, scene, onDone, replay }
  let seenIntro = null; // null = unknown yet

  const SCENES = [
    { dur: 7.5, from: [31, 19, 43], to: [25, 15, 35], look: [0, 1, 4],
      text: 'At the edge of the map, past the last paved road, sits a yard nobody wanted.' },
    { dur: 7.5, from: [-24, 6, 18], to: [-17, 4.5, 12], look: [0, 1.5, 8],
      text: 'Your grandfather bought it for <em>one coin</em> — and left you the deed, a map with no X, and his spoon.' },
    { dur: 8.5, from: [14, 20, -30], to: [8, 15, -20], look: [0, 1, -6],
      text: 'The wind buried the yard under dunes. But under the sand sleep <em>coins, lamps and lost treasures</em>.' },
    { dur: 7.5, from: [-10, 3.2, 26], to: [-6, 2.6, 20], look: [2, 1.6, 14],
      text: 'The buyers pay <em>cash for every kilo</em> you haul out. Contracts pay even better — if you finish them.' },
    { dur: 7.5, from: [18, 4, -14], to: [12, 3.4, -8], look: [0, 1.2, -14],
      text: 'Start with a soup spoon. End with machines that drink the desert. <em>Every dune hides a fortune.</em>' },
    { dur: 6, from: [0, 30, 48], to: [0, 23, 38], look: [0, 1, 0],
      text: '<strong>DESERT SPOON</strong><br>Start digging.' }
  ];

  function smooth(a, b, t) {
    t = Math.min(1, Math.max(0, t));
    t = t * t * (3 - 2 * t);
    return a + (b - a) * t;
  }
  function setCam(pos, look) {
    if (typeof camera === 'undefined' || !camera) return;
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(look[0], look[1], look[2]);
    if (typeof sun !== 'undefined' && sun) {
      sun.position.set(pos[0] + 32, 26, pos[2] + 14);
      sun.target.position.set(look[0], 0, look[2]);
      sun.target.updateMatrixWorld();
    }
  }

  /* Slow orbiting diorama over the real yard + gentle breathing dolly. */
  function updateMenuCamera(dt) {
    menuT += dt;
    const a = menuT * 0.045;
    const r = 45 + Math.sin(menuT * 0.11) * 4;
    const h = 21 + Math.sin(menuT * 0.07) * 2.4;
    setCam([Math.sin(a) * r, h, Math.cos(a) * r - 2], [0, 0.8, -2]);
  }

  function buildIntroDom() {
    if (document.getElementById('intro-layer')) return;
    const layer = document.createElement('div');
    layer.id = 'intro-layer';
    layer.innerHTML =
      '<div class="intro-bar intro-bar-top"></div>' +
      '<div class="intro-bar intro-bar-bottom"></div>' +
      '<div id="intro-caption"></div>' +
      '<button id="intro-skip">SKIP &#9654;&#9654;</button>' +
      '<div id="intro-hint">SPACE &mdash; next</div>';
    document.body.appendChild(layer);
    document.getElementById('intro-skip').addEventListener('click', () => endIntro(true));
  }

  function showScene(i) {
    const cap = document.getElementById('intro-caption');
    cap.classList.remove('show');
    // restart the fade-in animation
    void cap.offsetWidth;
    cap.innerHTML = SCENES[i].text;
    cap.classList.add('show');
  }

  function playIntro(onDone, replay) {
    buildIntroDom();
    intro = { t: 0, scene: 0, onDone: onDone || null, replay: !!replay };
    document.getElementById('intro-layer').classList.add('on');
    document.getElementById('start-screen').classList.add('intro-hidden');
    showScene(0);
    if (typeof AudioSys !== 'undefined') {
      AudioSys.init(); AudioSys.initMusic();
      AudioSys.loadMusic('menu'); AudioSys.setMusicMode('menu');
    }
  }

  function endIntro(skipped) {
    if (!intro) return;
    const done = intro.onDone;
    intro = null;
    seenIntro = true;
    try { SaveStore.set('intro.v1', 'seen'); } catch (e) { /* session only */ }
    const layer = document.getElementById('intro-layer');
    layer.classList.add('fade-out');
    setTimeout(() => {
      layer.classList.remove('on', 'fade-out');
      document.getElementById('start-screen').classList.remove('intro-hidden');
      if (done) done();
    }, 450);
  }

  function nextScene() {
    if (!intro) return;
    if (intro.scene >= SCENES.length - 1) { endIntro(false); return; }
    intro.scene += 1;
    intro.t = 0;
    showScene(intro.scene);
  }

  function updateIntro(dt) {
    if (!intro) return false;
    intro.t += dt;
    const s = SCENES[intro.scene];
    const t = Math.min(1, intro.t / s.dur);
    setCam(
      [smooth(s.from[0], s.to[0], t), smooth(s.from[1], s.to[1], t), smooth(s.from[2], s.to[2], t)],
      s.look);
    if (intro.t >= s.dur) nextScene();
    return true;
  }

  /* Called from animate() while the game has not started. */
  function updateCamera(dt) {
    if (updateIntro(dt)) return;
    updateMenuCamera(dt);
  }

  /* First-ever start: play the story, then begin. Returning players and
     anyone who already watched it go straight in. */
  async function maybeFirstIntro(startFn) {
    if (seenIntro === null) {
      try { seenIntro = (await SaveStore.get('intro.v1')) === 'seen'; }
      catch (e) { seenIntro = false; }
    }
    if (seenIntro) { startFn(); return; }
    playIntro(startFn, false);
  }

  document.addEventListener('keydown', e => {
    if (!intro) return;
    if (e.code === 'Space') { e.preventDefault(); nextScene(); }
    if (e.key === 'Escape') endIntro(true);
  });

  /* Logo sand-erosion particles on a small canvas over the title. */
  function startLogoParticles() {
    const canvas = document.getElementById('logo-sand');
    if (!canvas) return;
    const g = canvas.getContext('2d');
    const grains = [];
    function resize() {
      const r = canvas.parentElement.getBoundingClientRect();
      canvas.width = Math.max(50, r.width + 160);
      canvas.height = Math.max(50, r.height + 30);
    }
    resize();
    window.addEventListener('resize', resize);
    (function tick() {
      requestAnimationFrame(tick);
      const start = document.getElementById('start-screen');
      if (!start || start.classList.contains('hidden') || intro) {
        g.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      // spawn at the right edge of the logo, blow right and settle
      for (let i = 0; i < 3; i++) {
        grains.push({
          x: canvas.width - 165 + Math.random() * 18,
          y: canvas.height * (0.25 + Math.random() * 0.55),
          vx: 0.7 + Math.random() * 1.9, vy: -0.25 + Math.random() * 0.5,
          life: 1, size: 1 + Math.random() * 2.6,
          dark: Math.random() < 0.45
        });
      }
      g.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = grains.length - 1; i >= 0; i--) {
        const p = grains[i];
        p.x += p.vx; p.y += p.vy + Math.sin(p.x * 0.05) * 0.22;
        p.vx *= 0.995; p.life -= 0.011;
        if (p.life <= 0 || p.x > canvas.width + 4) { grains.splice(i, 1); continue; }
        g.fillStyle = p.dark
          ? 'rgba(60,38,14,' + (p.life * 0.85) + ')'
          : 'rgba(255,196,64,' + (p.life * 0.95) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill();
      }
    })();
  }

  function wireMenuButtons() {
    const watch = document.getElementById('watch-intro-btn');
    if (watch) watch.addEventListener('click', () => {
      if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
      playIntro(null, true);
    });
    const settingsBtn = document.getElementById('settings-btn-start');
    if (settingsBtn) settingsBtn.addEventListener('click', () => {
      if (window.GameSettings) window.GameSettings.openSettings();
    });
    const music = document.getElementById('music-btn');
    const syncMusic = () => {
      if (music && typeof AudioSys !== 'undefined') {
        music.textContent = 'MUSIC: ' + (AudioSys.musicEnabled && !state.muted ? 'ON' : 'OFF');
      }
    };
    if (music) music.addEventListener('click', () => {
      if (typeof AudioSys === 'undefined') return;
      AudioSys.init(); AudioSys.initMusic();
      const on = !(AudioSys.musicEnabled && !state.muted);
      if (on && state.muted) toggleMute();
      if (typeof window.GameSettings !== 'undefined' && window.GameSettings.setMusicEnabled) {
        window.GameSettings.setMusicEnabled(on);
      } else AudioSys.setMusicEnabled(on);
      if (on) { AudioSys.loadMusic('menu'); AudioSys.setMusicMode('menu'); }
      syncMusic();
    });
    syncMusic();
    setInterval(syncMusic, 1500);
  }

  const pauseButtons = () => document.querySelectorAll(
    '#pause-screen > .big-btn, #pause-screen > .game-title, #pause-screen > .tagline, #pause-screen > .small-note');
  const setHowto = on => {
    document.getElementById('pause-howto').classList.toggle('on', on);
    pauseButtons().forEach(el => { el.style.display = on ? 'none' : ''; });
  };
  window.__pauseHowtoOpen = () =>
    document.getElementById('pause-howto').classList.contains('on');
  window.__closePauseHowto = () => setHowto(false);
  const howtoBtn = document.getElementById('howto-btn');
  if (howtoBtn) howtoBtn.addEventListener('click', () => {
    if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
    setHowto(true);
  });
  const howtoBack = document.getElementById('howto-back-btn');
  if (howtoBack) howtoBack.addEventListener('click', () => {
    if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
    setHowto(false);
  });
  const saveNow = document.getElementById('save-now-btn');
  if (saveNow) saveNow.addEventListener('click', () => {
    if (typeof saveGame === 'function') saveGame();
    if (typeof toast === 'function') toast('Progress saved');
    if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
  });
  const fsBtn = document.getElementById('fullscreen-btn');
  if (fsBtn) fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  });
  // RESET PROGRESS arms in place (reference behavior): first click arms,
  // second click erases. Leaving pause disarms it.
  const resetBtn = document.getElementById('reset-save-btn');
  if (resetBtn) {
    const fresh = resetBtn.cloneNode(true);
    resetBtn.replaceWith(fresh);
    let armed = false;
    const disarm = () => { armed = false; fresh.classList.remove('armed'); fresh.textContent = 'RESET PROGRESS'; };
    window.__disarmReset = disarm;
    fresh.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        fresh.classList.add('armed');
        fresh.textContent = 'CLICK AGAIN: ERASE EVERYTHING';
        if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
        return;
      }
      disarm();
      await wipeSaveAndReset();
      started = false; paused = false; pauseScreenUp = false;
      document.body.classList.remove('in-game', 'paused');
      document.getElementById('pause-screen').classList.add('hidden');
      document.getElementById('start-screen').classList.remove('hidden');
      hud.classList.remove('on');
      document.getElementById('continue-btn').style.display = 'none';
      if (document.pointerLockElement) document.exitPointerLock();
      updateHUD();
      ensureMenuMusic();
    });
  }
  const quitBtn = document.getElementById('quit-btn');
  if (quitBtn) quitBtn.addEventListener('click', () => {
    if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
    if (typeof quitToMenu === 'function') quitToMenu();
  });
  // Settings sits with the other pause choices, not below QUIT.
  const pauseSettings = document.getElementById('settings-btn-pause');
  const restartBtn = document.getElementById('restart-btn');
  if (pauseSettings && restartBtn) restartBtn.before(pauseSettings);
  function ensureMenuMusic() {
    if (typeof AudioSys === 'undefined') return;
    AudioSys.init(); AudioSys.initMusic();
    AudioSys.loadMusic('menu'); AudioSys.setMusicMode('menu');
  }
  const menuMusicGesture = () => {
    const start = document.getElementById('start-screen');
    if (start && !start.classList.contains('hidden') && !intro) ensureMenuMusic();
  };
  document.addEventListener('pointerdown', menuMusicGesture);
  document.addEventListener('keydown', menuMusicGesture);
  ensureMenuMusic();
  wireMenuButtons();
  startLogoParticles();
  // Warm the seen-flag so the first PLAY click is instant.
  (async () => {
    try { seenIntro = (await SaveStore.get('intro.v1')) === 'seen'; }
    catch (e) { seenIntro = false; }
  })();

  return {
    updateCamera, playIntro, maybeFirstIntro,
    resetSeen() { seenIntro = false; },
    ensureMenuMusic,
    forceEnd() { if (intro) endIntro(true); const l = document.getElementById('intro-layer'); if (l) l.classList.remove('on', 'fade-out'); },
    get playing() { return !!intro; }
  };
})();
window.MenuIntro = MenuIntro;
