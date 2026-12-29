'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Commands that arrive before the page has subscribed are kept and delivered on subscribe.
const listeners = new Set();
const nameListeners = new Set();
const pending = [];

function subscribe(set, cb) {
  if (typeof cb !== 'function') return () => {};
  set.add(cb);
  return () => { set.delete(cb); };
}

ipcRenderer.on('command', (_event, command) => {
  if (typeof command !== 'string') return;
  if (!listeners.size) {
    pending.push(command);
    if (pending.length > 20) pending.shift();
    return;
  }
  for (const cb of [...listeners]) cb(command);
});

ipcRenderer.on('name', (_event, name) => {
  if (typeof name !== 'string') return;
  for (const cb of [...nameListeners]) cb(name);
});

contextBridge.exposeInMainWorld('desktop', {
  moveBy: (dx, dy) => ipcRenderer.send('move-by', Number(dx), Number(dy)),
  moveTo: (x, y) => ipcRenderer.send('move-to', Number(x), Number(y)),
  // [{ id, y, x1, x2, front }]: visible top edges of open windows, geometry only.
  getPlatforms: () => ipcRenderer.invoke('get-platforms'),
  getBounds: () => ipcRenderer.invoke('get-bounds'),
  setClickThrough: (flag) => ipcRenderer.send('click-through', Boolean(flag)),
  onCommand: (cb) => {
    const off = subscribe(listeners, cb);
    if (listeners.size) for (const command of pending.splice(0)) cb(command);
    return off;
  },
  // Sent about every two seconds while he is being drawn, and when drawing fails.
  alive: () => ipcRenderer.send('alive'),
  trouble: (what) => ipcRenderer.send('trouble', String(what)),
  celebrated: (year) => ipcRenderer.send('celebrated', Number(year)),
  showMenu: () => ipcRenderer.send('show-menu'),
  // The page owns the sound setting; it reports it at start and after each change.
  reportMuted: (muted) => ipcRenderer.send('report-muted', Boolean(muted)),
  // '' when the user has not given a name. Plain text: show it with textContent, not innerHTML.
  getName: () => ipcRenderer.invoke('get-name'),
  getCharacter: () => ipcRenderer.invoke('get-character'),
  onName: (cb) => subscribe(nameListeners, cb),
});
