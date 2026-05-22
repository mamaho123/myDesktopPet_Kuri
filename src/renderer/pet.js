'use strict';

// Kuri's brain. Runs in the renderer; owns the pet's position and mood.
// Position is the window's screen position - moving the window IS Kuri moving.
// Main clamps every move to the visible screen, so Kuri can never leave it.
//
// orientation tells which surface she is on:
//   'floor' - walks left/right along the bottom
//   'wallL' - clawed onto the left edge, climbs up/down
//   'wallR' - clawed onto the right edge, climbs up/down

(() => {
  const stageEl = document.getElementById('stage');
  const kuriEl = document.getElementById('kuri');
  const petEl = document.getElementById('pet');
  const eyesEl = petEl.querySelector('.eyes');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const WIN_W = window.innerWidth;
  const WIN_H = window.innerHeight;

  // Screen travel limits, filled in from main on startup.
  let B = { minX: 0, maxX: 0, top: 0, floorY: 0 };
  let pos = { x: 0, y: 0 };          // current window screen position

  let state = 'idle';                // idle walk turn happy drag fall land sleep
  let orientation = 'floor';         // floor | wallL | wallR | ceil
  let rotDeg = 0;                    // accumulated pet rotation, deg - see setOrientation
  let wandering = true;
  let climbWalls = true;
  let sleeping = false;
  let dragging = false;
  let lastInteraction = Date.now();
  let raf = 0;
  let down = null;                   // active pointer-drag info

  let cursor = null;                 // OS cursor {x,y} in screen coords
  let cursorMovedAt = 0;             // last time the cursor actually moved
  let cursorNear = false;            // cursor inside Kuri's "notice" radius
  let idleActing = false;            // a one-shot idle fidget is playing
  let eyeBusy = false;               // lookAround currently owns the eyes
  let actionGen = 0;                 // bumps to invalidate stale fidget timers

  let scale = 0.7;                   // from settings
  let walkSpeed = 48;                // px/sec   (from settings)
  let sleepAfterMs = 38000;          // ms idle  (from settings)
  let speechEnabled = true;          // show speech bubbles (from settings)

  function setState(s) {
    if (state === s) return;
    // The state class lives on #kuri (not #pet) so #zzz / #hearts / #bubble /
    // #shadow - all siblings of #pet - are reachable by `.state-x` selectors.
    kuriEl.classList.remove('state-' + state);
    state = s;
    kuriEl.classList.add('state-' + state);
  }

  function stopMotion() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function touch() { lastInteraction = Date.now(); }

  function adoptBounds(b) {
    B = { minX: b.minX, maxX: b.maxX, top: b.top, floorY: b.floorY };
  }

  // Keep the axis Kuri is NOT travelling on locked to her current surface.
  function pinToSurface() {
    if (orientation === 'floor') pos.y = B.floorY;
    else if (orientation === 'ceil') pos.y = B.top;
    else if (orientation === 'wallL') pos.x = B.minX;
    else pos.x = B.maxX;
  }

  // Each surface has a base angle; rotDeg accumulates so every turn is a
  // clean 90 - never a 270 spin - all the way around the screen edge.
  const ORIENT_DEG = { floor: 0, wallL: 90, ceil: 180, wallR: 270 };

  // The multiple-of-360 image of an orientation's angle nearest to rotDeg.
  function nearestRot(deg) {
    let r = deg;
    while (r - rotDeg > 180) r -= 360;
    while (rotDeg - r > 180) r += 360;
    return r;
  }

  // Switch surface, rolling rotDeg the short way onto the new one.
  function setOrientation(o) {
    orientation = o;
    rotDeg = nearestRot(ORIENT_DEG[o]);
  }

  function applyPos() {
    // Stay inside the travel limits no matter what asked for the move.
    pos.x = clamp(pos.x, B.minX, B.maxX);
    pos.y = clamp(pos.y, B.top, B.floorY);
    window.kuri.setPos(Math.round(pos.x), Math.round(pos.y));
  }

  // Moving the transparent window is the single most expensive thing Kuri
  // does - each move repaints + recomposites it. During a walk or fall we
  // commit the window move only ~22x/sec instead of every animation frame;
  // the waddle itself stays 60fps smooth, the window just steps at 45 ms.
  const MOVE_MS = 45;
  let lastMoveAt = 0;
  function commitMove(force) {
    const now = performance.now();
    if (force || now - lastMoveAt >= MOVE_MS) {
      applyPos();
      lastMoveAt = now;
    }
  }

  // Position + rotate the pet inside the window for the current orientation.
  function layoutKuri() {
    let left, top;
    if (orientation === 'floor') {
      left = 120 - 66;
      top = (WIN_H - 10) - 44 * scale - 47;   // feet rest near the window bottom
    } else if (orientation === 'ceil') {
      left = 120 - 66;
      top = (10 + 44 * scale) - 47;           // flipped - feet hug the window top
    } else if (orientation === 'wallL') {
      left = (8 + 47 * scale) - 66;           // body hugs the left edge
      top = 120 - 47;
    } else {
      left = (WIN_W - 8 - 47 * scale) - 66;   // body hugs the right edge
      top = 120 - 47;
    }
    kuriEl.style.left = left + 'px';
    kuriEl.style.top = top + 'px';
    kuriEl.style.setProperty('--rot', rotDeg + 'deg');
  }

  function applyOrientation() {
    stageEl.classList.remove('o-floor', 'o-wallL', 'o-wallR', 'o-ceil');
    stageEl.classList.add('o-' + orientation);
    layoutKuri();
  }

  // Enable the smooth slide+rotate just for the duration of a turn.
  function flagTurn() {
    kuriEl.classList.add('turning');
    setTimeout(() => kuriEl.classList.remove('turning'), 500);
  }

  function applySettings(s) {
    scale = s.scale;
    document.documentElement.style.setProperty('--scale', s.scale);
    document.documentElement.style.setProperty('--bubble-scale', s.bubbleScale);
    walkSpeed = s.walkSpeed;
    sleepAfterMs = s.sleepAfter * 1000;
    wandering = s.wander;
    climbWalls = s.climbWalls;
    speechEnabled = s.speechBubbles;
    layoutKuri();
    // If wall-climbing was switched off while she is up a wall, bring her down.
    if (!climbWalls && orientation !== 'floor' && state !== 'drag') endClimb();
  }

  // ---- travelling along the current surface ------------------------------
  function travel(axis, target, onArrive) {
    setState('walk');
    const from = axis === 'x' ? pos.x : pos.y;
    const dist = target - from;
    if (Math.abs(dist) < 6) {
      setState('idle');
      if (onArrive) onArrive();
      return;
    }
    const dur = Math.max(600, Math.abs(dist) / walkSpeed * 1000);
    const t0 = performance.now();
    const step = (now) => {
      if (state !== 'walk') return;
      const t = Math.min(1, (now - t0) / dur);
      if (axis === 'x') pos.x = from + dist * t;
      else pos.y = from + dist * t;
      pinToSurface();
      commitMove(t >= 1);                // throttled; forced on the last frame
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setState('idle');
        if (onArrive) onArrive();
      }
    };
    raf = requestAnimationFrame(step);
  }

  // ---- turning at a corner -----------------------------------------------
  // A 90 corner turn. She must already be sitting at the corner; this rotates
  // her onto the new surface. Drives floor<->wall and wall<->ceiling.
  function cornerTurn(newOrient) {
    setOrientation(newOrient);
    pinToSurface();
    flagTurn();
    applyOrientation();
    applyPos();
    setState('turn');                                  // CSS plays the 90 turn
    setTimeout(() => { if (state === 'turn') setState('idle'); }, 470);
  }

  function beginClimb(side) {                           // floor -> wall
    cornerTurn(side === 'L' ? 'wallL' : 'wallR');
  }

  function climbToCeil() {                              // wall -> ceiling
    cornerTurn('ceil');
  }

  function ceilToWall(side) {                           // ceiling -> wall
    cornerTurn(side === 'L' ? 'wallL' : 'wallR');
  }

  // wall -> floor. Unlike the other turns this can fire mid-wall (wall-climb
  // switched off, or a drop from the ceiling), so she falls if still up high.
  function endClimb() {
    flagTurn();
    setOrientation('floor');
    applyOrientation();
    setState('turn');
    setTimeout(() => {
      if (state !== 'turn') return;
      if (pos.y < B.floorY - 1) {
        startFall();                                   // she was up high - drop
      } else {
        pos.y = B.floorY;
        applyPos();
        setState('idle');
      }
    }, 470);
  }

  // ---- falling (after a drop) --------------------------------------------
  function startFall() {
    setState('fall');
    let vy = 0;
    const step = () => {
      if (state !== 'fall') return;
      vy += 1.1;                     // gravity
      pos.y += vy;
      if (pos.y >= B.floorY) {
        pos.y = B.floorY;
        applyPos();
        land();
        return;
      }
      commitMove(false);                 // throttled while falling
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function land() {
    pos.y = B.floorY;                // always settle exactly on the floor
    applyPos();
    setState('land');
    setTimeout(() => { if (state === 'land') setState('idle'); }, 340);
  }

  // ---- moods -------------------------------------------------------------
  function happy() {
    clearIdleAction();
    stopMotion();
    setState('happy');
    if (Math.random() < 0.7) say(pick(HAPPY_LINES));
    setTimeout(() => { if (state === 'happy') setState('idle'); }, 900);
  }

  function sleep() {
    clearIdleAction();
    stopMotion();
    sleeping = true;
    setState('sleep');
    // She naps a while, then gets up on her own - never frozen asleep.
    setTimeout(() => { if (sleeping) wake(); }, 14000 + Math.random() * 16000);
  }

  function wake() {
    touch();
    if (sleeping) {
      sleeping = false;
      setState('idle');
      say(pick(WAKE_LINES));
    }
  }

  // ---- autonomy ----------------------------------------------------------
  function wander() {
    if (orientation === 'floor' || orientation === 'ceil') {
      // Floor and ceiling both travel sideways; only the corner turn differs.
      const onCeil = orientation === 'ceil';
      if (climbWalls && Math.random() < 0.34) {
        const side = Math.random() < 0.5 ? 'L' : 'R';
        const edge = side === 'L' ? B.minX : B.maxX;
        travel('x', edge, () => (onCeil ? ceilToWall(side) : beginClimb(side)));
      } else {
        const span = Math.min(B.maxX - B.minX, 360);
        travel('x', clamp(pos.x + (Math.random() * 2 - 1) * span, B.minX, B.maxX), null);
      }
    } else {
      // On a wall: head down to the floor, up onto the ceiling, or just shift.
      const r = Math.random();
      if (r < 0.3) {
        travel('y', B.floorY, endClimb);                // down and step off
      } else if (climbWalls && r < 0.6) {
        travel('y', B.top, climbToCeil);                // up and onto the ceiling
      } else {
        travel('y', B.top + Math.random() * (B.floorY - B.top), null);
      }
    }
  }

  function brain() {
    setTimeout(brain, 650);
    if (dragging || idleActing) return;
    if (state === 'walk' || state === 'fall' || state === 'throw' ||
        state === 'happy' || state === 'land' || state === 'turn') return;
    if (sleeping || state === 'pet') return;
    if (state !== 'idle') return;

    // Cursor resting on her a moment - she settles in to be petted.
    if (overPet && Date.now() - overPetSince > 600) { startPetting(); return; }

    // Nap only when she is idle on the floor - never yank her off a wall.
    if (Date.now() - lastInteraction > sleepAfterMs && orientation === 'floor') {
      sleep();
      return;
    }
    // Curious first: drift toward a nearby cursor. Else wander. Else fidget.
    if (wandering && orientation === 'floor' && tryApproach()) return;
    if (wandering && Math.random() < 0.25) { wander(); return; }
    if (orientation === 'floor' && Math.random() < 0.2) { idleAction(); return; }
    if (Math.random() < 0.05) say(pick(idleLines()));
  }

  function blinkOnce() {
    petEl.classList.add('blink');
    setTimeout(() => petEl.classList.remove('blink'), 160);
  }

  function scheduleBlink() {
    setTimeout(() => {
      if (state !== 'sleep' && state !== 'happy' && state !== 'pet' &&
          state !== 'throw' && !petEl.classList.contains('blink')) {
        blinkOnce();
        if (Math.random() < 0.25) setTimeout(blinkOnce, 340);   // occasional double-blink
      }
      scheduleBlink();
    }, 2400 + Math.random() * 4200);
  }

  // ---- cursor awareness --------------------------------------------------
  // Main polls the OS cursor and pushes it here, so Kuri can watch the mouse
  // even when it is nowhere near her window.
  const GAZE_R = 300;        // px: she only eyes the cursor within this range
  const EYE_REACH = 260;     // px of cursor distance for a full eye lean
  const EYE_MAX_X = 1.5;     // SVG units the eyes slide sideways
  const EYE_MAX_Y = 1.0;     // SVG units the eyes slide up / down
  const NOTICE_R = 150;      // px: a moving cursor this close = she notices

  // Kuri's centre, in screen coordinates (topY ~ where her eyes sit).
  function petCenter() {
    const r = petEl.getBoundingClientRect();
    return {
      x: pos.x + r.left + r.width / 2,
      y: pos.y + r.top + r.height / 2,
      topY: pos.y + r.top + r.height * 0.34,
    };
  }

  function eyesTracking() {
    return !dragging && !sleeping && !eyeBusy && orientation === 'floor' &&
           (state === 'idle' || state === 'walk');
  }

  // Lean the eyes toward the cursor - but only while it is nearby. Beyond
  // GAZE_R she ignores it; the lean fades out near the edge so it never snaps.
  function aimEyes() {
    if (!eyesEl || eyeBusy) return;
    if (!cursor || !eyesTracking()) { eyesEl.style.transform = ''; return; }
    const c = petCenter();
    const ox = cursor.x - c.x, oy = cursor.y - c.topY;
    const dist = Math.hypot(ox, oy);
    if (dist > GAZE_R) { eyesEl.style.transform = ''; return; }
    const fade = Math.min(1, (GAZE_R - dist) / 120);
    const dx = clamp(ox / EYE_REACH, -1, 1) * EYE_MAX_X * fade;
    const dy = clamp(oy / EYE_REACH, -1, 1) * EYE_MAX_Y * fade;
    eyesEl.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
  }

  function onCursor(c) {
    const prev = cursor;
    cursor = c;
    if (prev && (Math.abs(c.x - prev.x) > 1 || Math.abs(c.y - prev.y) > 1)) {
      cursorMovedAt = Date.now();
    }
    aimEyes();

    const cen = petCenter();
    const dist = Math.hypot(c.x - cen.x, c.y - cen.y);
    const moving = Date.now() - cursorMovedAt < 280;
    const near = dist < NOTICE_R;

    // A moving cursor right beside Kuri keeps her awake - or stirs her.
    if (near && moving) {
      if (sleeping && dist < 110) wake();
      else if (!sleeping) touch();
    }
    // Authoritative "is the cursor on her body?" test, in screen coords - this
    // clears overPet even when the window saw no mousemove (cursor moved far
    // off her). Without it overPet stays stuck true and brain re-pets forever.
    const bodyR = petEl.getBoundingClientRect();
    const onBody =
      c.x >= pos.x + bodyR.left - 8 && c.x <= pos.x + bodyR.left + bodyR.width + 8 &&
      c.y >= pos.y + bodyR.top  - 8 && c.y <= pos.y + bodyR.top  + bodyR.height + 8;
    if (!onBody) {
      overPet = false;
      if (state === 'pet') endPetting();
    }
    // A quick blink the moment the cursor enters her space - a little "hm?".
    if (near && !cursorNear && !sleeping && state === 'idle' &&
        !petEl.classList.contains('blink')) {
      blinkOnce();
    }
    cursorNear = near;
  }

  // ---- idle actions (one-shot fidgets while standing around) -------------
  function clearIdleAction() {
    actionGen++;                       // any in-flight fidget timer goes stale
    idleActing = false;
    eyeBusy = false;
    petEl.classList.remove('act-sit', 'act-stretch', 'act-wiggle');
  }

  // Add a fidget class, then drop it after ms (unless superseded).
  function playAction(cls, ms) {
    const gen = ++actionGen;
    idleActing = true;
    petEl.classList.add(cls);
    setTimeout(() => {
      if (gen !== actionGen) return;
      petEl.classList.remove(cls);
      idleActing = false;
    }, ms);
  }

  // She glances left, then right, then hands the eyes back to the cursor.
  function lookAround() {
    const gen = ++actionGen;
    idleActing = true;
    eyeBusy = true;
    const look = (x) => { eyesEl.style.transform = `translate(${x}px, 0px)`; };
    look(-EYE_MAX_X);
    setTimeout(() => { if (gen === actionGen) look(EYE_MAX_X); }, 620);
    setTimeout(() => { if (gen === actionGen) look(0); }, 1280);
    setTimeout(() => {
      if (gen !== actionGen) return;
      eyeBusy = false;
      idleActing = false;
      aimEyes();
    }, 1640);
  }

  function idleAction() {
    if (orientation !== 'floor') return;
    const pick = Math.random();
    if (pick < 0.34)      lookAround();
    else if (pick < 0.63) playAction('act-sit', 2600);
    else if (pick < 0.84) playAction('act-stretch', 1150);
    else                  playAction('act-wiggle', 760);
  }

  // Amble over to a lingering, nearby cursor - curious, not clingy.
  const APPROACH_MIN = 92;   // already close enough; don't crowd the cursor
  const APPROACH_MAX = 460;  // farther than this, she ignores it
  const APPROACH_GAP = 78;   // stop this far short of the cursor

  function tryApproach() {
    if (!cursor || Date.now() - cursorMovedAt > 2500) return false;
    const dx = cursor.x - petCenter().x;
    const adx = Math.abs(dx);
    if (adx < APPROACH_MIN || adx > APPROACH_MAX) return false;
    if (Math.random() > 0.4) return false;
    const dir = dx > 0 ? 1 : -1;
    travel('x', clamp(pos.x + dx - dir * APPROACH_GAP, B.minX, B.maxX), null);
    return true;
  }

  // ---- petting -----------------------------------------------------------
  // Cursor resting on her body a moment - she settles into a happy sway.
  function startPetting() {
    if (orientation !== 'floor') return;
    touch();
    setState('pet');
    if (Math.random() < 0.5) say(pick(PET_LINES));
  }

  function endPetting() {
    if (state !== 'pet') return;
    touch();
    setState('idle');
  }

  // ---- throw physics -----------------------------------------------------
  const THROW_MIN = 7;        // px/frame release speed that counts as a throw
  const THROW_GRAVITY = 1.1;
  const THROW_DRAG = 0.992;   // air drag on horizontal speed
  const THROW_BOUNCE = 0.52;  // fraction of speed kept per bounce

  // Released with speed: she flies a gravity arc, tumbling, bouncing off the
  // screen edges, until she settles back onto the floor.
  function startThrow(vx, vy) {
    stopMotion();
    setState('throw');
    let bounces = 0;
    const step = () => {
      if (state !== 'throw') return;
      vy += THROW_GRAVITY;
      vx *= THROW_DRAG;
      pos.x += vx;
      pos.y += vy;
      if (pos.x <= B.minX) { pos.x = B.minX; vx = Math.abs(vx) * THROW_BOUNCE; }
      else if (pos.x >= B.maxX) { pos.x = B.maxX; vx = -Math.abs(vx) * THROW_BOUNCE; }
      if (pos.y <= B.top) { pos.y = B.top; vy = Math.abs(vy) * THROW_BOUNCE; }
      if (pos.y >= B.floorY) {
        pos.y = B.floorY;
        bounces += 1;
        if (Math.abs(vy) < 7 || bounces > 3) {        // settled - stop
          applyPos();
          land();
          return;
        }
        vy = -Math.abs(vy) * THROW_BOUNCE;
        vx *= 0.7;
      }
      applyPos();                 // every frame - a throw is fast + brief, so
      raf = requestAnimationFrame(step);   // keep it smooth, no move-throttle
    };
    raf = requestAnimationFrame(step);
  }

  // ---- speech ------------------------------------------------------------
  const bubbleEl = document.getElementById('bubble');
  let bubbleTimer = 0;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  const PET_LINES   = ['♥', 'ehe~', 'hehe', 'mnn~', 'nice~'];
  const HAPPY_LINES = ['yay!', '♪', '!', 'hehe', '♪♪'];
  const WAKE_LINES  = ['...?', '*yawn*', 'mn...', 'hm?'];
  const IDLE_LINES  = ['hi~', 'hmm~', '♪', 'la la~', '*peek*', 'kuri~'];

  // Idle chatter, tinted by the hour of day.
  function idleLines() {
    const h = new Date().getHours();
    if (h < 6)   return ['sleepy...', 'late~', 'zzz?'].concat(IDLE_LINES);
    if (h < 11)  return ['ohayou!', 'morning~'].concat(IDLE_LINES);
    if (h >= 18) return ['evening~', 'tired?'].concat(IDLE_LINES);
    return IDLE_LINES;
  }

  // Pop a short message above her - floor only, so it never shows rotated.
  function say(text) {
    if (!bubbleEl || !speechEnabled || orientation !== 'floor' || sleeping) return;
    bubbleEl.textContent = text;
    bubbleEl.classList.remove('show');
    void bubbleEl.offsetWidth;                  // restart the pop animation
    bubbleEl.classList.add('show');
    if (bubbleTimer) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubbleEl.classList.remove('show'), 2300);
  }

  // ---- pointer -----------------------------------------------------------
  // The window is click-through except while the cursor is over Kuri's body.
  let overPet = false;
  let overPetSince = 0;            // when the cursor most recently entered her

  function onMove(e) {
    if (dragging) return;            // main moves the window while dragging
    const r = petEl.getBoundingClientRect();
    const inside = e.clientX >= r.left - 6 && e.clientX <= r.right + 6 &&
                   e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6;
    if (inside !== overPet) {
      overPet = inside;
      window.kuri.clickThrough(!inside);
      if (inside) overPetSince = Date.now();
      else if (state === 'pet') endPetting();          // cursor left - done
    }
  }

  function onDown(e) {
    if (e.button !== 0) return;
    wake();
    clearIdleAction();
    stopMotion();
    if (orientation !== 'floor') {   // picked up off a wall/ceiling - upright
      setOrientation('floor');
      applyOrientation();
    }
    down = { sx: e.screenX, sy: e.screenY, t: Date.now() };
    dragging = true;
    setState('drag');
    window.kuri.dragStart();         // hand the window over to main to glue
  }

  async function onUp(e) {
    if (!dragging || !down) return;
    dragging = false;
    overPet = false;            // she has moved out from under the cursor
    const moved = Math.hypot(e.screenX - down.sx, e.screenY - down.sy);
    const quick = Date.now() - down.t < 260;
    down = null;

    // Main moved the window during the drag - get where it ended up + the edge.
    const end = await window.kuri.dragEnd();
    pos.x = end.x;
    pos.y = end.y;

    if (moved < 6 && quick) { happy(); return; }       // a tap, not a drag
    if (Math.hypot(end.vx || 0, end.vy || 0) > THROW_MIN) {
      startThrow(end.vx, end.vy);                      // flung - physics arc
    } else if (end.edge === 'L' || end.edge === 'R') {
      beginClimb(end.edge);                            // dropped at an edge - attach
    } else if (pos.y < B.floorY - 1) {
      startFall();
    } else {
      land();
    }
  }

  // While dragging: rotate her to "ready to attach" near an edge, upright away.
  function onDragEdge(edge) {
    if (!dragging) return;
    const o = edge === 'L' ? 'wallL' : edge === 'R' ? 'wallR' : 'floor';
    if (o === orientation) return;
    setOrientation(o);
    flagTurn();
    applyOrientation();
  }

  function onContext(e) {
    e.preventDefault();
    window.kuri.menu({ sleeping });
  }

  // ---- commands from tray / context menu ---------------------------------
  function onCommand(cmd) {
    if (cmd === 'recenter') {
      clearIdleAction();
      stopMotion();
      dragging = false;
      down = null;
      setOrientation('floor');
      applyOrientation();
      pos.x = Math.round((B.minX + B.maxX) / 2);
      pos.y = B.floorY;
      applyPos();
      wake();
      setState('idle');
    } else if (cmd === 'sleep') {
      sleep();
    } else if (cmd === 'wake') {
      wake();
    }
  }

  // Bounds and/or settings changed - re-settle without losing her surface.
  function resettle() {
    if (!dragging && state !== 'fall') {
      pinToSurface();
      applyPos();
    }
    layoutKuri();
  }

  // ---- start -------------------------------------------------------------
  async function init() {
    kuriEl.classList.add('state-idle');   // setState swaps it from here on
    try {
      applySettings(await window.kuri.getSettings());
    } catch (err) {
      console.error('Kuri: settings load failed:', err);
    }
    try {
      const b = await window.kuri.getBounds();
      adoptBounds(b);
      pos.x = clamp(b.x, B.minX, B.maxX);
      pos.y = B.floorY;
      applyPos();
    } catch (err) {
      console.error('Kuri: bounds load failed:', err);
    }

    applyOrientation();

    document.addEventListener('mousemove', onMove);
    petEl.addEventListener('mousedown', onDown);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('mouseleave', onUp);   // safety: cursor left the window mid-drag
    petEl.addEventListener('contextmenu', onContext);

    window.kuri.onCommand(onCommand);
    window.kuri.onDragEdge(onDragEdge);
    window.kuri.onCursor(onCursor);
    window.kuri.onBounds((b) => { adoptBounds(b); resettle(); });
    window.kuri.onSettings(({ settings, bounds }) => {
      adoptBounds(bounds);
      applySettings(settings);
      resettle();
    });

    setState('idle');
    brain();
    scheduleBlink();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
