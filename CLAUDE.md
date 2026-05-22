# Claude_pet — "Kuri" desktop pet

A Windows desktop pet. The pet **is the Claude Code icon** — the little terracotta
pixel critter shown in the terminal. Named **Kuri** (栗 — chestnut), for that warm
chestnut color (`#D97757`).

## Stack

- **Electron** — one transparent, frameless, always-on-top window that *is* the pet.
- **Vanilla HTML/CSS/JS** — no framework, no build step.
- Pet art is an **inline SVG** rebuilt faithfully from the official Claude Code icon
  (`img/claudecode-color.svg`), split into `body` / `eyes` / `legs` groups so each
  part animates on its own.

> Note on `@lobehub/icons`: that package ships the icon as a sealed **React**
> component, which would force React + a bundler into the app and leave the icon
> un-animatable. We use the downloaded SVG directly instead — same icon, fully
> animatable, zero build step.

## Run

```
npm install      # first time only — downloads Electron
npm start        # launch Kuri
npm run dist     # build the shareable installers into dist/
```

`npm run dist` (electron-builder) produces an NSIS installer
(`Kuri-Setup-<version>.exe`) and a portable single-file `.exe` in `dist/` —
hand someone either one and Kuri runs with no Node and no repo. Builds are
unsigned (SmartScreen warns once). The build's app icon lives in `build/`.

Quit: tray icon (Claude Code icon, system tray) → **Quit Kuri**, or right-click
Kuri → **Quit Kuri**.

## Layout

```
src/main.js               Electron main: pet + settings windows, tray, IPC,
                          screen bounds, persisted settings
src/preload.js            contextBridge IPC surface (window.kuri)
src/renderer/index.html   stage + inline pet SVG
src/renderer/style.css    all animation keyframes
src/renderer/pet.js       the pet "brain" — state machine, wander, drag, gravity
src/renderer/settings.*   the settings panel (html / css / js)
build/                    app icon for the packaged build (electron-builder)
img/                      official Claude Code icon assets (png / svg / webp)
docs/                     plans + session logs
```

Settings (pet size, ground height, walk speed, nap delay, bubble/emoji size,
wander, wall-climbing, speech bubbles on/off, launch-on-startup) are editable
in a panel opened
from the tray or Kuri's right-click menu. They persist to `kuri-settings.json`
in Electron's `userData` folder and apply live.

## Behavior / states

`idle` (breathe + blink) · `walk` (wander, waddle, legs step — also used to climb)
· `turn` (90° pivot at a corner) · `happy` (hop, on click) · `pet` (cursor resting
on her — happy sway + a floating heart) · `drag` (carried by cursor) · `throw`
(flung — a tumbling gravity arc that bounces off the screen edges) · `fall`
(gravity drop after release) · `land` (squash) · `sleep` (after a configurable
idle delay — eyes shut, Zzz).

The `state-*` class lives on `#kuri` (not `#pet`) so `#zzz` / `#hearts` /
`#bubble` / `#shadow` — all siblings of `#pet` — are reachable by `.state-x`
selectors. She also has **speech bubbles** (`#bubble` / `say()`): short messages
above her head — idle chatter tinted by time of day, plus reactions to being
clicked, woken, or petted.

Kuri also has an **orientation**: `floor` (walks the bottom), `wallL` / `wallR`
(clawed onto a side edge, climbs up/down), and `ceil` (clawed upside-down on the
top edge, walks left/right). The orientations form a loop around the screen:
floor → wall → ceiling → other wall → floor. She turns at a corner when she
reaches one while wandering, and turns back to the floor when clicked, dragged,
or when she climbs all the way down. Wall/ceiling climbing is toggleable in
Settings. Rotation accumulates (`rotDeg` + `nearestRot`) so every corner turn is
a clean 90°.

Kuri is **cursor-aware**: main polls the OS cursor and pushes it to the renderer
(movement-gated — a still mouse sends nothing), so her eyes track the mouse when
it is near her, she perks up (blink) when it enters her space, sometimes ambles
over to a lingering nearby cursor, and a mouse moving beside her keeps her awake
(or stirs her from a nap). While idle on the floor she also **fidgets** —
one-shot look-around, sit, stretch, or wiggle, layered over `idle`.

The window is **click-through except over Kuri's body** (`setIgnoreMouseEvents` +
a renderer hit-test), so the pet never blocks the desktop behind it. One instance
only (single-instance lock).

Dragging is **driven by main** (it glues the window to the OS cursor each frame),
and every window move is **clamped to the visible screen in main** — so Kuri can
never be lost off-screen regardless of taskbar or display quirks.

**Rendering / CPU.** The app runs on software rendering (`disableHardware-
Acceleration` in `main.js`) — GPU compositing of a transparent always-on-top
window measured *worse* on this project. The dominant cost is moving the
transparent window, so window repositions during a walk/fall are throttled to
~22/sec (`commitMove`) and the cursor poll is movement-gated. Idle ≈ 2% CPU,
walking ≈ 5% on a 12-core machine.

## Conventions

- Multi-agent `.md` infrastructure under `.claude/` and `docs/` per Kaede's
  project-structure rule. Session history: `docs/logs/INDEX.md`.
- RTK token-optimized commands apply — see global `~/.claude/CLAUDE.md`.
