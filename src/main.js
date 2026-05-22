'use strict';

// Kuri - desktop pet main process.
// Owns the transparent pet window, the settings window, the tray, screen
// geometry, and persisted settings. All pet animation/brain logic is in the
// renderer (src/renderer/pet.js).

const { app, BrowserWindow, ipcMain, Menu, Tray, screen, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

// Hardware acceleration stays OFF. Measured on this project: with GPU
// compositing ON, the transparent always-on-top window climbs to ~15% of the
// machine (the classic transparent-window compositor pathology); software
// rendering is steadier (~9%). The remaining cost is the transparent window
// itself - the cursor watch below is movement-gated so a still mouse never
// forces a needless repaint.
app.disableHardwareAcceleration();

const WIN_W = 240;
const WIN_H = 240;
const DRAG_EDGE = 90;   // px from a side edge that counts as "near" while dragging
const ICON_PATH = path.join(__dirname, '..', 'img', 'claudecode-color.png');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'kuri-settings.json');

const DEFAULT_SETTINGS = {
  scale: 0.7,         // pet size multiplier (0.7 = 30% smaller than base)
  groundOffset: 48,   // px Kuri is lifted above the desktop bottom
  walkSpeed: 48,      // px per second
  sleepAfter: 38,     // seconds idle before a nap
  wander: true,       // wander on her own
  climbWalls: true,   // turn at a screen edge and claw up the wall
  bubbleScale: 1.2,   // size of speech bubble + hearts
  speechBubbles: true,// show speech bubbles at all
  launchAtStartup: false, // start Kuri automatically when Windows starts
};

let settings = { ...DEFAULT_SETTINGS };
let win = null;
let settingsWin = null;
let tray = null;
let dragGlue = null;
let saveTimer = null;
let dragEdge = null;
let dragTrail = [];   // recent cursor samples during a drag, for throw velocity
let cursorWatch = null;

// --- settings ------------------------------------------------------------

// Clamp every field to a sane range so a bad value can never break Kuri.
function sanitizeSettings(s) {
  const num = (v, def, min, max) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(Math.max(x, min), max) : def;
  };
  return {
    scale: num(s.scale, DEFAULT_SETTINGS.scale, 0.4, 1.6),
    groundOffset: num(s.groundOffset, DEFAULT_SETTINGS.groundOffset, 0, 400),
    walkSpeed: num(s.walkSpeed, DEFAULT_SETTINGS.walkSpeed, 10, 200),
    sleepAfter: num(s.sleepAfter, DEFAULT_SETTINGS.sleepAfter, 5, 600),
    wander: s.wander === undefined ? DEFAULT_SETTINGS.wander : !!s.wander,
    climbWalls: s.climbWalls === undefined ? DEFAULT_SETTINGS.climbWalls : !!s.climbWalls,
    bubbleScale: num(s.bubbleScale, DEFAULT_SETTINGS.bubbleScale, 0.8, 2.5),
    speechBubbles: s.speechBubbles === undefined
      ? DEFAULT_SETTINGS.speechBubbles : !!s.speechBubbles,
    launchAtStartup: s.launchAtStartup === undefined
      ? DEFAULT_SETTINGS.launchAtStartup : !!s.launchAtStartup,
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    settings = sanitizeSettings({ ...DEFAULT_SETTINGS, ...raw });
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error('Kuri: could not save settings -', e.message);
  }
}

// Debounced save - never write the file on every slider tick.
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveSettings(); }, 600);
}

// Reflect the "launch at startup" setting into Windows. Only meaningful for a
// packaged build - in dev this would register electron.exe (which has no app
// to open at boot), so it is skipped until Kuri is actually installed.
function applyLaunchAtStartup() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!settings.launchAtStartup });
}

// --- geometry ------------------------------------------------------------

function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

// Travel limits for the window, in screen coordinates.
function bounds() {
  const wa = workArea();
  const normalFloor = wa.y + wa.height - WIN_H; // window flush with the desktop bottom
  return {
    minX: wa.x,
    maxX: wa.x + wa.width - WIN_W,
    top: wa.y,
    // The ground offset lifts Kuri up, but never above the top of the screen.
    floorY: Math.min(Math.max(normalFloor - settings.groundOffset, wa.y), normalFloor),
  };
}

// The single chokepoint: no window move may ever leave the visible screen.
function clampToBounds(x, y) {
  const b = bounds();
  return {
    x: Math.min(Math.max(x, b.minX), b.maxX),
    y: Math.min(Math.max(y, b.top), b.floorY),
  };
}

// --- windows -------------------------------------------------------------

function createWindow() {
  const b = bounds();
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: Math.round((b.minX + b.maxX) / 2),
    y: b.floorY,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: false, // never steal keyboard focus from the user's real work
    show: false,
    title: 'Kuri',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Start fully click-through; the renderer turns this off over Kuri's body.
  win.setIgnoreMouseEvents(true, { forward: true });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
}

// --- cursor watch --------------------------------------------------------

// Kuri's renderer only receives mouse events over her own window. To let her
// notice the cursor anywhere on the desktop, poll it here and push it in.
function startCursorWatch() {
  if (cursorWatch) clearInterval(cursorWatch);
  let last = null;
  cursorWatch = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const c = screen.getCursorScreenPoint();
    // Only ping the renderer when the cursor actually moved. A still mouse
    // would otherwise force the transparent window to repaint ~9x/sec for
    // nothing - that alone measured ~0.5 of a CPU core.
    if (last && c.x === last.x && c.y === last.y) return;
    last = c;
    win.webContents.send('pet:cursor', c);
  }, 140);
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 360,
    height: 632,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'Kuri - Settings',
    icon: ICON_PATH,
    autoHideMenuBar: true,
    backgroundColor: '#2b2622',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

// --- helpers -------------------------------------------------------------

function send(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('pet:command', cmd);
}

function broadcastSettings() {
  const payload = { settings, bounds: bounds() };
  if (win && !win.isDestroyed()) win.webContents.send('settings:changed', payload);
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('settings:changed', payload);
  }
}

function showAbout() {
  dialog.showMessageBox({
    type: 'none',
    title: 'About Kuri',
    message: 'Kuri  -  栗',
    detail:
      'A little desktop pet shaped like the Claude Code icon.\n\n' +
      '• Click Kuri to play (a happy hop)\n' +
      '• Drag to carry; let go in mid-air and Kuri drops to the floor\n' +
      '• Leave Kuri alone and it wanders on its own\n' +
      '• Ignore it long enough and Kuri curls up for a nap\n\n' +
      'Right-click Kuri or use the tray icon to open Settings.\n\n' +
      'Made by Chayut & Kaede.',
    buttons: ['Bye Kuri'],
    icon: ICON_PATH,
    noLink: true,
  });
}

// --- tray ----------------------------------------------------------------

function createTray() {
  tray = new Tray(ICON_PATH);
  tray.setToolTip('Kuri - your Claude Code desktop pet');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Kuri 🐾', enabled: false },
    { type: 'separator' },
    { label: 'Settings...', click: openSettings },
    { label: 'Bring Kuri to center', click: () => send('recenter') },
    { label: 'Wake Kuri up', click: () => send('wake') },
    { label: 'Send Kuri to sleep', click: () => send('sleep') },
    { type: 'separator' },
    { label: 'About Kuri', click: showAbout },
    { label: 'Quit Kuri', click: () => app.quit() },
  ]));
  tray.on('click', () => { if (win) win.show(); });
}

// --- IPC: the renderer drives, main obeys --------------------------------

ipcMain.handle('pet:get-bounds', () => {
  const b = bounds();
  const [x, y] = win ? win.getPosition() : [0, 0];
  return Object.assign({ x, y }, b);
});

ipcMain.handle('settings:get', () => settings);

ipcMain.on('settings:update', (_e, partial) => {
  settings = sanitizeSettings({ ...settings, ...partial });
  broadcastSettings();
  applyLaunchAtStartup();
  scheduleSave();   // debounced - avoid a disk write on every slider tick
});

ipcMain.on('settings:reset', () => {
  settings = { ...DEFAULT_SETTINGS };
  broadcastSettings();
  applyLaunchAtStartup();
  saveSettings();
});

ipcMain.on('pet:set-pos', (_e, x, y) => {
  if (!win || win.isDestroyed()) return;
  const c = clampToBounds(x, y); // the window can never leave the screen
  win.setPosition(Math.round(c.x), Math.round(c.y));
});

// While Kuri is dragged, main glues the window under the OS cursor every
// frame. Because the window stays pinned to the cursor, the cursor can never
// outrun it - so the renderer always receives the mouseup that ends the drag.
ipcMain.on('pet:drag-start', () => {
  if (!win || win.isDestroyed()) return;
  const cur = screen.getCursorScreenPoint();
  const [wx, wy] = win.getPosition();
  const grabX = cur.x - wx;
  const grabY = cur.y - wy;
  dragEdge = null;
  dragTrail = [];
  if (dragGlue) clearInterval(dragGlue);
  dragGlue = setInterval(() => {
    if (!win || win.isDestroyed()) { clearInterval(dragGlue); dragGlue = null; return; }
    const c = screen.getCursorScreenPoint();
    // Keep a short cursor trail so a fast release can become a throw.
    dragTrail.push({ x: c.x, y: c.y, t: Date.now() });
    if (dragTrail.length > 6) dragTrail.shift();
    const b = bounds();
    const x = Math.min(Math.max(c.x - grabX, b.minX), b.maxX);
    const y = Math.min(Math.max(c.y - grabY, b.top), b.floorY);
    win.setPosition(Math.round(x), Math.round(y));
    // Tell the renderer when she nears a side edge, so she can turn to attach.
    let e = null;
    if (x - b.minX < DRAG_EDGE) e = 'L';
    else if (b.maxX - x < DRAG_EDGE) e = 'R';
    if (e !== dragEdge) {
      dragEdge = e;
      win.webContents.send('pet:drag-edge', e);
    }
  }, 16);
});

ipcMain.handle('pet:drag-end', () => {
  if (dragGlue) { clearInterval(dragGlue); dragGlue = null; }
  const edge = dragEdge;
  dragEdge = null;
  if (!win || win.isDestroyed()) return { x: 0, y: 0, edge: null, vx: 0, vy: 0 };
  const [x, y] = win.getPosition();
  // Release velocity from the cursor trail, in px per 16 ms frame - lets the
  // renderer turn a fast flick into a throw.
  let vx = 0, vy = 0;
  if (dragTrail.length >= 2) {
    const a = dragTrail[0], z = dragTrail[dragTrail.length - 1];
    const dt = Math.max(z.t - a.t, 16);
    vx = (z.x - a.x) / dt * 16;
    vy = (z.y - a.y) / dt * 16;
  }
  dragTrail = [];
  return { x, y, edge, vx, vy };
});

ipcMain.on('pet:click-through', (_e, on) => {
  if (!win || win.isDestroyed()) return;
  if (on) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
});

ipcMain.on('pet:menu', (_e, state) => {
  if (!win) return;
  const s = state || {};
  Menu.buildFromTemplate([
    { label: 'Settings...', click: openSettings },
    { type: 'separator' },
    {
      label: s.sleeping ? 'Wake Kuri up' : 'Send Kuri to sleep',
      click: () => send(s.sleeping ? 'wake' : 'sleep'),
    },
    { label: 'Bring Kuri to center', click: () => send('recenter') },
    { type: 'separator' },
    { label: 'About Kuri', click: showAbout },
    { label: 'Quit Kuri', click: () => app.quit() },
  ]).popup({ window: win });
});

ipcMain.on('pet:quit', () => app.quit());

// --- app lifecycle -------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) win.show(); });
  app.whenReady().then(() => {
    loadSettings();
    applyLaunchAtStartup();
    createWindow();
    createTray();
    startCursorWatch();
    // `screen` is only usable after the app is ready.
    screen.on('display-metrics-changed', () => {
      if (win && !win.isDestroyed()) win.webContents.send('pet:bounds-changed', bounds());
    });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    if (saveTimer) { clearTimeout(saveTimer); saveSettings(); }   // flush a pending save
    if (cursorWatch) { clearInterval(cursorWatch); cursorWatch = null; }
    if (tray) { tray.destroy(); tray = null; }
  });
}
