# Kuri 🐾

A cute desktop pet shaped like the **Claude Code icon** — a little terracotta
pixel critter named **Kuri** (栗, "chestnut") that lives on your Windows desktop.

![Kuri is the Claude Code icon](img/claudecode-color.png)

## What Kuri does

- **Wanders** — strolls along the bottom of your screen, waddling on her legs.
- **Climbs** — claws up the screen edges and walks upside-down along the ceiling.
- **Watches you** — her eyes follow the mouse when it's near, and she perks up
  when the cursor comes close.
- **Plays** — click her for a happy hop.
- **Gets carried** — drag her around; **fling** her and she flies on a tumbling
  arc, bouncing off the screen edges.
- **Gets petted** — rest the cursor on her and she settles into a happy sway.
- **Talks** — little speech bubbles, tinted by the time of day.
- **Fidgets & sleeps** — looks around, sits, stretches; naps if left alone (Zzz).
- **Stays out of the way** — the window is click-through everywhere except over
  Kuri's body, so she never blocks your desktop.

## Run it (from source)

```bash
npm install     # first time only — downloads Electron
npm start
```

> A packaged `.exe` (no Node required) is planned — see
> `docs/plans/2026-05-22-v0.2-packaging-roadmap.md`.

## Controls

- **Left-click** Kuri — happy hop
- **Drag** Kuri — carry her; a fast flick **throws** her
- **Hover** on Kuri — pet her
- **Right-click** Kuri — menu (settings / sleep / wake / recenter / quit)
- **System tray** (Claude Code icon) — settings, wake, sleep, recenter, quit

Size, walk speed, nap delay, bubble size, wandering, wall-climbing and speech
bubbles are all adjustable in the **Settings** panel.

## Built with

Electron + vanilla HTML / CSS / JS — no framework, no build step. The pet art is
the official Claude Code icon SVG, rebuilt as separate body / eye / leg pieces
so every part can animate on its own.

## Project notes

- `CLAUDE.md` — architecture and conventions.
- `docs/plans/` — design plans and the v0.2 roadmap.
- `docs/logs/` — session history.

---

Made by Chayut & Kaede.
