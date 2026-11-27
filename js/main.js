/* Boot, UI wiring and the animation loop.
 */
(function (G) {
  'use strict';

  const canvas = document.getElementById('sky');
  const boot = document.getElementById('boot');
  const bootBtn = document.getElementById('bootBtn');
  const bootSeed = document.getElementById('bootSeed');
  const powerBtn = document.getElementById('powerBtn');
  const muteBtn = document.getElementById('muteBtn');
  const notice = document.getElementById('notice');

  const screen = new G.CosmosScreen(canvas);
  const view = new G.CosmosView(screen);
  const hud = new G.CosmosHud(screen);

  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  let system = null;
  let actx = null;
  let audio = null;
  let started = false;
  let muted = false;
  let lastFrame = performance.now();
  let noticeTimer = 0;
  let resizeTimer = 0;

  function readSeed() {
    const m = /(?:^|[#&])seed=([^&]+)/.exec(location.hash);
    if (!m) return null;
    try {
      // Printable ASCII only: the seed is drawn in a fixed-width HUD grid.
      const s = decodeURIComponent(m[1]).replace(/[^\x20-\x7e]/g, '').trim();
      return s ? s.slice(0, 32) : null;
    } catch (e) {
      return null;
    }
  }

  function writeSeed(seed) {
    try {
      history.replaceState(null, '', '#seed=' + encodeURIComponent(seed));
    } catch (e) {
      // file:// may forbid history edits; the page still works.
    }
  }

  function showNotice(msg, ms) {
    notice.textContent = msg;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, ms || 6000);
  }

  // Nebula is CSS, not cells: cheap, smooth, and it never fights the glyphs.
  function applyNebula(sys) {
    const hue = G.CosmosUtil.hueFrom(sys.seed, 0);
    const hue2 = (hue + 145) % 360;
    const hue3 = (hue + 65) % 360;
    document.body.style.background = [
      'radial-gradient(ellipse 80% 60% at 24% 30%, hsl(' + hue + ' 55% 12% / 0.5), transparent 65%)',
      'radial-gradient(ellipse 60% 55% at 76% 72%, hsl(' + hue2 + ' 62% 10% / 0.45), transparent 70%)',
      'radial-gradient(ellipse 95% 75% at 55% 45%, hsl(' + hue3 + ' 45% 8% / 0.4), transparent 80%)',
      '#04060b'
    ].join(', ');
  }

  function installSystem(sys) {
    system = sys;
    view.setSystem(sys);
    hud.setSystem(sys);
    applyNebula(sys);
    bootSeed.textContent = sys.seed;
    document.title = 'ASCII Cosmos Radio - ' + sys.seed + ' - ' + sys.music.title;
    writeSeed(sys.seed);
  }

  function ensureAudio() {
    if (!AudioCtor) return null;
    if (!actx) {
      try {
        actx = new AudioCtor();
      } catch (e) {
        return null;
      }
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    if (!audio) audio = new G.CosmosAudio(actx, system);
    return audio;
  }

  function hideBoot() {
    started = true;
    boot.classList.add('hidden');
  }

  function tuneIn() {
    const a = ensureAudio();
    hideBoot();
    if (!a) {
      showNotice('WEB AUDIO UNAVAILABLE - VISUAL TRANSMISSION ONLY');
      return;
    }
    a.setMuted(muted);
    a.start();
    syncPower();
  }

  function toggleRadio() {
    if (!started) { tuneIn(); return; }
    const a = ensureAudio();
    if (!a) { showNotice('WEB AUDIO UNAVAILABLE - VISUAL TRANSMISSION ONLY'); return; }
    if (a.isPlaying) a.pause();
    else { a.setMuted(muted); a.start(); }
    syncPower();
  }

  function newCosmos() {
    const seed = G.CosmosSystem.randomSeed();
    installSystem(G.CosmosSystem.generate(seed));
    const wasPlaying = !!(audio && audio.isPlaying);
    if (audio) {
      audio.dispose();
      audio = null;
    }
    if (started && actx) {
      audio = new G.CosmosAudio(actx, system);
      audio.setMuted(muted);
      if (wasPlaying) audio.start();
    }
    syncPower();
  }

  function toggleMute() {
    muted = !muted;
    if (audio) audio.setMuted(muted);
    muteBtn.textContent = muted ? '[ UNMUTE ]' : '[ MUTE ]';
    muteBtn.classList.toggle('on', muted);
  }

  function syncPower() {
    const on = !!(audio && audio.isPlaying);
    powerBtn.textContent = on ? '[ ON AIR ]' : '[ RADIO ]';
    powerBtn.classList.toggle('on', on);
  }

  powerBtn.addEventListener('click', toggleRadio);
  document.querySelector('[data-act="new"]').addEventListener('click', newCosmos);
  muteBtn.addEventListener('click', toggleMute);
  bootBtn.addEventListener('click', (e) => { e.stopPropagation(); tuneIn(); });
  boot.addEventListener('click', tuneIn);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      toggleRadio();
    } else if (e.key === 'n' || e.key === 'N') {
      newCosmos();
    } else if (e.key === 'm' || e.key === 'M') {
      toggleMute();
    } else if (e.key === 'h' || e.key === 'H') {
      hud.visible = !hud.visible;
      document.body.classList.toggle('clean', !hud.visible);
    }
  });

  window.addEventListener('pointermove', (e) => {
    view.mouse.x = e.clientX / window.innerWidth;
    view.mouse.y = e.clientY / window.innerHeight;
  }, { passive: true });

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // Never leave a narrow, touch-only layout with the HUD and the control
      // bar both hidden: there would be no way back.
      if (window.innerWidth <= 640) {
        hud.visible = true;
        document.body.classList.remove('clean');
      }
      screen.resize();
      view.layout();
    }, 120);
  });

  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - lastFrame) / 1000));
    lastFrame = ts;
    try {
      view.update(dt);
      view.draw();
      screen.render();
      hud.draw(ts / 1000, audio);
    } catch (err) {
      // A frozen canvas with no explanation is the worst failure mode; stop
      // the loop but leave a visible message and a console trace.
      console.error(err);
      showNotice('RENDER HALTED: ' + err.message, 30000);
      return;
    }
    requestAnimationFrame(frame);
  }

  installSystem(G.CosmosSystem.generate(readSeed() || G.CosmosSystem.randomSeed()));
  if (!AudioCtor) {
    showNotice('WEB AUDIO UNAVAILABLE - VISUAL TRANSMISSION ONLY', 12000);
  }
  requestAnimationFrame(frame);
})(window);
