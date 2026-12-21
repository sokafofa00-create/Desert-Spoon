/* Desert Spoon — treasure gallery (?gallery=1).
   A read-only inspection room for the art: every treasure the game has, laid
   out on a flat asphalt floor at its real in-game scale and material, with a
   label above each one, free look, and nothing else on screen.

   Nothing here runs unless the URL carries ?gallery=1, so normal play is
   untouched. Press G to drop back into the real game.

   The models are built by world.js buildTreasureModel(), the same call the
   game uses, so materials (metalness, roughness, emissive, envMapIntensity)
   are exactly the shipped ones. Lighting is a key + fill + rim with the
   game's own procedural environment map, so specular and emissive read. */
'use strict';
(function treasureGallery() {
  const params = new URLSearchParams(location.search);
  if (params.get('gallery') !== '1') return;
  if (typeof THREE === 'undefined' || typeof buildTreasureModel !== 'function') return;

  const G = {
    on: false, group: null, hidden: [], saved: {}, yaw: 0, pitch: -0.12,
    keys: Object.create(null), ready: false, pieces: 0
  };

  /* ---------- the pieces, straight from the stage data ---------- */
  function collectPieces() {
    const out = [];
    for (const stage of STAGES) {
      if (typeof ensurePhase3Treasures === 'function') ensurePhase3Treasures(stage);
      for (const t of stage.treasures || []) out.push({ t, stage });
    }
    return out;
  }

  /* ---------- asphalt ---------- */
  function asphaltTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#6f7176'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const v = 84 + Math.random() * 52;
      x.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',' + (0.25 + Math.random() * 0.5) + ')';
      x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /* ---------- floating label ---------- */
  function labelSprite(name, stageName, big) {
    const pad = 10, w = 512, h = 160;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(12,16,24,0.78)';
    const r = 26;
    x.beginPath();
    x.moveTo(r, 0); x.lineTo(w - r, 0); x.quadraticCurveTo(w, 0, w, r);
    x.lineTo(w, h - r); x.quadraticCurveTo(w, h, w - r, h);
    x.lineTo(r, h); x.quadraticCurveTo(0, h, 0, h - r);
    x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0);
    x.closePath(); x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 3; x.stroke();
    x.textAlign = 'center';
    x.fillStyle = '#ffffff';
    x.font = '700 ' + (big ? 44 : 38) + 'px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    x.fillText(name, w / 2, big ? 68 : 64, w - pad * 2);
    x.fillStyle = '#ffd15c';
    x.font = '700 26px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    x.fillText(stageName, w / 2, big ? 116 : 112, w - pad * 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const s = new THREE.Sprite(mat);
    const lw = big ? 2.3 : 1.95;
    s.scale.set(lw, lw * (h / w), 1);
    s.renderOrder = 5;
    return s;
  }

  /* ---------- build the room ---------- */
  function build() {
    const pieces = collectPieces();
    G.pieces = pieces.length;

    // remember what the game had on screen, then clear the stage away.
    // Only geometry is hidden: every light and the sky stay exactly as the
    // stage has them, so the treasures are lit by the game's own sun,
    // hemisphere and environment (Ahmed: the gallery must look like play).
    G.saved.fog = scene.fog;
    G.saved.background = scene.background;
    scene.fog = null;
    scene.traverse(o => {
      if (!(o.isMesh || o.isPoints || o.isSprite || o.isLine)) return;
      if (o === G.group) return;
      const n = (o.name || '') + ' ' + (o.parent && o.parent.name ? o.parent.name : '');
      if (/sky/i.test(n)) return;               // keep the sky dome
      G.hidden.push([o, o.visible]);
      o.visible = false;
    });

    const group = new THREE.Group();
    group.name = 'treasure-gallery';
    G.group = group;
    scene.add(group);

    // floor
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x7d8085, map: asphaltTexture(), roughness: 0.92, metalness: 0.02, envMapIntensity: 0.45
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    group.add(floor);

    // no custom rig: the stage's own sun, hemisphere and PMREM environment
    // light the room, so materials read exactly as they do in play

    // rows: one per stage, front to back, generous spacing, shallow arc
    const rowZ = [-5.5, -12, -18.5, -25];
    const stages = STAGES.map(s => s.name);
    const byStage = new Map();
    for (const p of pieces) {
      if (!byStage.has(p.stage.id)) byStage.set(p.stage.id, []);
      byStage.get(p.stage.id).push(p);
    }
    let row = 0;
    for (const stage of STAGES) {
      const list = byStage.get(stage.id) || [];
      if (!list.length) { row++; continue; }
      const z0 = rowZ[Math.min(row, rowZ.length - 1)];
      const xShift = (row % 2) ? 1.5 : 0;   // stagger rows so labels never line up
      const step = 3.0;
      const total = (list.length - 1) * step;
      list.forEach((p, i) => {
        const x = -total / 2 + i * step + xShift;
        // shallow arc: the middle of each row pulls 1.2 m towards the camera
        const z = z0 + Math.cos((i / Math.max(1, list.length - 1) - 0.5) * Math.PI) * 1.1;
        const model = buildTreasureModel(p.t);
        if (p.t.signature) model.scale.setScalar(1.6);
        model.position.set(x, 0.05, z);
        model.userData.baseY = 0.05;
        model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
        group.add(model);
        const label = labelSprite(p.t.label, stage.name, !!p.t.signature);
        label.position.set(x, p.t.signature ? 2.05 : 1.2, z);
        group.add(label);
      });
      row++;
    }

    // camera: eye height, looking down the rows
    camera.position.set(0, 1.7, 0.6);
    G.yaw = 0; G.pitch = -0.14;
    applyCamera();

    // tiny caption, the only thing on screen
    const cap = document.createElement('div');
    cap.id = 'gallery-caption';
    cap.textContent = 'TREASURE GALLERY · ' + G.pieces + ' pieces · WASD + mouse · SHIFT to run · G for the game';
    cap.style.cssText = 'position:fixed;left:12px;top:12px;z-index:70;pointer-events:none;' +
      'background:rgba(10,14,22,.72);border:1px solid rgba(255,255,255,.16);border-radius:10px;' +
      'padding:7px 12px;color:#e8eef7;font:700 12px system-ui,sans-serif;letter-spacing:.06em';
    document.body.appendChild(cap);
    G.caption = cap;
  }

  function applyCamera() {
    camera.rotation.order = 'YXZ';
    camera.rotation.set(G.pitch, G.yaw, 0);
  }

  function frame(dt) {
    const speed = (G.keys['shift'] ? 7.5 : 3.2) * dt;
    let f = 0, s = 0;
    if (G.keys['w'] || G.keys['arrowup']) f += 1;
    if (G.keys['s'] || G.keys['arrowdown']) f -= 1;
    if (G.keys['a'] || G.keys['arrowleft']) s -= 1;
    if (G.keys['d'] || G.keys['arrowright']) s += 1;
    if (f || s) {
      const len = Math.hypot(f, s);
      const fx = -Math.sin(G.yaw), fz = -Math.cos(G.yaw);
      const rx = Math.cos(G.yaw), rz = -Math.sin(G.yaw);
      camera.position.x += (fx * f + rx * s) / len * speed;
      camera.position.z += (fz * f + rz * s) / len * speed;
      camera.position.x = Math.max(-40, Math.min(40, camera.position.x));
      camera.position.z = Math.max(-40, Math.min(14, camera.position.z));
    }
    camera.position.y = 1.7;
    applyCamera();
  }

  /* ---------- input ---------- */
  function onKey(e, down) {
    if (!G.on) return;
    const k = (e.key || '').toLowerCase();
    if (k === 'g' && down) { e.preventDefault(); exit(); return; }
    G.keys[k] = down;
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  }
  function onMove(e) {
    if (!G.on || document.pointerLockElement !== renderer.domElement) return;
    G.yaw -= e.movementX * 0.0022;
    G.pitch -= e.movementY * 0.0022;
    G.pitch = Math.max(-1.35, Math.min(1.25, G.pitch));
  }
  function onClick() {
    if (G.on && document.pointerLockElement !== renderer.domElement) {
      renderer.domElement.requestPointerLock();
    }
  }

  /* ---------- enter / leave ---------- */
  function enter() {
    if (G.on || !bootDone) return;
    startGame();                 // same path PLAY takes once the intro ends
    if (window.MenuIntro) MenuIntro.forceEnd();
    const start = document.getElementById('start-screen');
    if (start) start.classList.add('hidden');
    const intro = document.getElementById('intro-layer');
    if (intro) intro.classList.remove('on');
    paused = true;               // freeze the game's own movement and camera
    forceCalm();
    G.saved.stormNextAt = stormState.nextAt;
    stormState.nextAt = 1e9;     // no storm while inspecting
    if (handTool) handTool.visible = false;

    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.classList.remove('on');
    G.saved.hideIds = ['prompt', 'touch-ui', 'skills-btn', 'skill-runtime', 'crosshair', 'debug-perf', 'toast-stack'];
    G.saved.hidePrev = G.saved.hideIds.map(id => {
      const el = document.getElementById(id);
      return el ? el.style.display : null;
    });
    G.saved.hideIds.forEach((id, i) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    if (typeof updateSkillRuntimeUI === 'function' && !G.saved.skillUI) {
      G.saved.skillUI = updateSkillRuntimeUI;
      window.updateSkillRuntimeUI = function () {
        if (G.on) { const el = document.getElementById('skill-runtime'); if (el) el.style.display = 'none'; return; }
        return G.saved.skillUI.apply(this, arguments);
      };
    }
    build();
    G.on = true;
    G.ready = true;
    document.addEventListener('keydown', e => onKey(e, true));
    document.addEventListener('keyup', e => onKey(e, false));
    document.addEventListener('mousemove', onMove);
    renderer.domElement.addEventListener('click', onClick);

    let last = performance.now();
    (function loop(now) {
      if (!G.on) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      frame(dt);
      requestAnimationFrame(loop);
    })(last);
  }

  function exit() {
    if (!G.on) return;
    G.on = false;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keyup', onKey);
    document.removeEventListener('mousemove', onMove);
    renderer.domElement.removeEventListener('click', onClick);
    if (document.pointerLockElement) document.exitPointerLock();

    if (G.group) { scene.remove(G.group); G.group = null; }
    for (const [child, vis] of G.hidden) child.visible = vis;
    G.hidden = [];
    scene.fog = G.saved.fog;
    scene.background = G.saved.background;
    if (G.caption) { G.caption.remove(); G.caption = null; }
    G.saved.hideIds.forEach((id, i) => {
      const el = document.getElementById(id);
      if (el && G.saved.hidePrev[i] !== null) el.style.display = G.saved.hidePrev[i];
    });
    const hudEl = document.getElementById('hud');
    if (hudEl) hudEl.classList.add('on');
    stormState.nextAt = G.saved.stormNextAt;
    if (handTool) handTool.visible = true;

    // stand the player at the stage spawn so the game picks up normally
    const sp = currentStage.spawn || { x: 0, z: 14 };
    player.pos.x = sp.x; player.pos.z = sp.z; player.yaw = Math.PI; player.pitch = -0.05;
    paused = false;
    updateHUD();
  }

  /* ---------- wait for boot, then open the room ---------- */
  const t0 = performance.now();
  (function wait() {
    if (bootDone) { enter(); return; }
    if (performance.now() - t0 > 20000) return;
    setTimeout(wait, 120);
  })();

  function setPose(x, z, yaw, pitch) {
    camera.position.set(x, 1.7, z);
    G.yaw = yaw; G.pitch = pitch;
    applyCamera();
  }
  window.TreasureGallery = { enter, exit, setPose, get on() { return G.on; }, get pieces() { return G.pieces; } };
})();
