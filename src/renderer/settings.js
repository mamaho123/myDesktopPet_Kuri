'use strict';

// Kuri's settings panel. Changes apply live - every edit is sent to main,
// which persists it and broadcasts it to the pet window.

(() => {
  const $ = (id) => document.getElementById(id);
  const sliders = ['scale', 'groundOffset', 'walkSpeed', 'sleepAfter', 'bubbleScale'];
  const checks = ['wander', 'climbWalls', 'speechBubbles', 'launchAtStartup'];
  let ready = false;

  function render(s) {
    $('scale').value = s.scale;
    $('groundOffset').value = s.groundOffset;
    $('walkSpeed').value = s.walkSpeed;
    $('sleepAfter').value = s.sleepAfter;
    $('bubbleScale').value = s.bubbleScale;
    $('wander').checked = s.wander;
    $('climbWalls').checked = s.climbWalls;
    $('speechBubbles').checked = s.speechBubbles;
    $('launchAtStartup').checked = s.launchAtStartup;
    $('scaleOut').textContent = Math.round(s.scale * 100) + '%';
    $('groundOut').textContent = s.groundOffset + ' px';
    $('speedOut').textContent = s.walkSpeed + ' px/s';
    $('sleepOut').textContent = s.sleepAfter + ' s';
    $('bubbleOut').textContent = Math.round(s.bubbleScale * 100) + '%';
  }

  function collect() {
    return {
      scale: parseFloat($('scale').value),
      groundOffset: parseInt($('groundOffset').value, 10),
      walkSpeed: parseInt($('walkSpeed').value, 10),
      sleepAfter: parseInt($('sleepAfter').value, 10),
      bubbleScale: parseFloat($('bubbleScale').value),
      wander: $('wander').checked,
      climbWalls: $('climbWalls').checked,
      speechBubbles: $('speechBubbles').checked,
      launchAtStartup: $('launchAtStartup').checked,
    };
  }

  function push() {
    if (!ready) return;
    const s = collect();
    render(s);
    window.kuri.updateSettings(s);
  }

  sliders.forEach((id) => $(id).addEventListener('input', push));
  checks.forEach((id) => $(id).addEventListener('change', push));
  $('reset').addEventListener('click', () => window.kuri.resetSettings());
  $('close').addEventListener('click', () => window.close());

  // Echoed back after every update (including reset) - keeps the panel synced.
  window.kuri.onSettings(({ settings }) => render(settings));

  window.kuri.getSettings().then((s) => {
    render(s);
    ready = true;
  });
})();
