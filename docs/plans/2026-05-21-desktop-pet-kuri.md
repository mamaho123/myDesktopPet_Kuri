# Plan — Kuri desktop pet (v0.1)

Date: 2026-05-21
Owner: Kaede

## Goal

A live, cute desktop pet on Windows. The pet is the Claude Code icon. It should
move, react, and feel alive — not a static image.

## Decisions

- **Electron** — gives a transparent, frameless, always-on-top window cheaply and
  reliably on Windows 10. The window *is* the pet; moving the window = walking.
- **Vanilla HTML/CSS/JS**, no build step — fastest path to "live", and keeps the
  icon animatable.
- **Not** `@lobehub/icons` — that package is a sealed React component. Using it
  would drag React + a bundler in and make the icon un-animatable. We use the
  downloaded official SVG directly and split it into body / eyes / legs.
- Name: **Kuri** (栗, chestnut) — matches the icon's warm terracotta `#D97757`.

## Build steps

1. Scaffold project `.md` infrastructure (`.claude/`, `docs/`). ✅
2. `package.json`, `.gitignore`, `CLAUDE.md`, `README.md`. ✅
3. `main.js` — transparent window, tray, context menu, IPC, screen bounds. ✅
4. `preload.js` — `window.kuri` IPC bridge. ✅
5. `index.html` + inline pet SVG (body / eyes / legs groups). ✅
6. `style.css` — animation keyframes for every state. ✅
7. `pet.js` — state machine: idle, walk, happy, drag, fall, land, sleep. ✅
8. `npm install` + `npm start` — see Kuri live. ✅

## States

idle (breathe + blink) · walk (wander, waddle, leg steps) · happy (hop) · drag
(carried) · fall (gravity) · land (squash) · sleep (eyes shut + Zzz after ~38 s).

## Possible follow-ups (v0.2+)

- Per-pixel click-through so the window's rectangle never matters.
- ~~Edge-walking / climbing~~ — done (walls + ceiling, 4-orientation loop).
- ~~Drag-thrown spin~~ — done (throw physics).
- More moods: eat, surprised.
- Packaged installer (`electron-builder`), launch-on-startup option.
- Sound (opt-in).
- Multi-monitor walking.
- **Window perching** — detect real application windows and let Kuri walk /
  sit on their title bars. Requested 2026-05-22; deferred, but wanted — the
  standout desktop-pet feature.
- **Full-screen overlay refactor** — make the window static and screen-sized,
  move Kuri via CSS instead of repositioning the OS window. Kills window-move
  jitter entirely; costs ~+10% GPU. Considered 2026-05-22, not taken.
