'use strict';

// Bridges the sandboxed renderers to main. Used by both the pet window and
// the settings window; each uses only the methods it needs.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kuri', {
  // --- pet window ---
  getBounds: () => ipcRenderer.invoke('pet:get-bounds'),
  setPos: (x, y) => ipcRenderer.send('pet:set-pos', x, y),
  // Drag is driven by main (it follows the OS cursor); the renderer just
  // signals start, and on end gets back the window's final position.
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.invoke('pet:drag-end'),
  clickThrough: (on) => ipcRenderer.send('pet:click-through', on),
  menu: (state) => ipcRenderer.send('pet:menu', state),
  quit: () => ipcRenderer.send('pet:quit'),
  onCommand: (cb) => ipcRenderer.on('pet:command', (_e, c) => cb(c)),
  onBounds: (cb) => ipcRenderer.on('pet:bounds-changed', (_e, b) => cb(b)),
  // Fires while dragging: 'L' / 'R' near a side edge, null when away from it.
  onDragEdge: (cb) => ipcRenderer.on('pet:drag-edge', (_e, edge) => cb(edge)),
  // OS cursor position (screen coords), pushed ~11x/sec so Kuri can watch it.
  onCursor: (cb) => ipcRenderer.on('pet:cursor', (_e, p) => cb(p)),

  // --- settings (both windows) ---
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (s) => ipcRenderer.send('settings:update', s),
  resetSettings: () => ipcRenderer.send('settings:reset'),
  onSettings: (cb) => ipcRenderer.on('settings:changed', (_e, p) => cb(p)),
});
