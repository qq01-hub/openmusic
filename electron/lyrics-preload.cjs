const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lyricsAPI', {
  onUpdate: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('lyrics-update', handler);
    return () => ipcRenderer.removeListener('lyrics-update', handler);
  },
  onPulse: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('lyrics-pulse', handler);
    return () => ipcRenderer.removeListener('lyrics-pulse', handler);
  },
  onStyleUpdate: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('lyrics-style-update', handler);
    return () => ipcRenderer.removeListener('lyrics-style-update', handler);
  },
  onLockUpdate: (listener) => {
    const handler = (_event, locked) => listener(locked);
    ipcRenderer.on('lyrics-lock-update', handler);
    return () => ipcRenderer.removeListener('lyrics-lock-update', handler);
  },
  onLockedHover: (listener) => {
    const handler = (_event, hovering) => listener(Boolean(hovering));
    ipcRenderer.on('lyrics-locked-hover', handler);
    return () => ipcRenderer.removeListener('lyrics-locked-hover', handler);
  },
  onControlPanelState: (listener) => {
    const handler = (_event, open) => listener(Boolean(open));
    ipcRenderer.on('lyrics-control-state', handler);
    return () => ipcRenderer.removeListener('lyrics-control-state', handler);
  },
  startDrag: () => ipcRenderer.send('lyrics-drag-start'),
  moveDrag: () => ipcRenderer.send('lyrics-drag-move'),
  endDrag: () => ipcRenderer.send('lyrics-drag-end'),
  getLocked: () => ipcRenderer.invoke('lyrics-lock-get'),
  toggleLock: () => ipcRenderer.invoke('lyrics-lock-toggle'),
  toggleMode: () => ipcRenderer.invoke('lyrics-mode-toggle'),
  toggleControlPanel: (open) => ipcRenderer.invoke('lyrics-control-toggle', open),
  sendAction: (action) => ipcRenderer.send('lyrics-action', action),
  openSettings: () => ipcRenderer.invoke('lyrics-settings-open'),
  close: () => ipcRenderer.invoke('lyrics-close'),
});
