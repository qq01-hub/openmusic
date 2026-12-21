const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lyricsSettingsAPI', {
  get: () => ipcRenderer.invoke('lyrics-style-get'),
  set: (style) => ipcRenderer.send('lyrics-style-set', style),
  getLocked: () => ipcRenderer.invoke('lyrics-lock-get'),
  setLocked: (locked) => ipcRenderer.invoke('lyrics-lock-set', Boolean(locked)),
  close: () => ipcRenderer.invoke('lyrics-settings-close'),
  onUpdate: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on('lyrics-style-update', handler); return () => ipcRenderer.removeListener('lyrics-style-update', handler); },
  onLockUpdate: (listener) => { const handler = (_event, locked) => listener(Boolean(locked)); ipcRenderer.on('lyrics-lock-update', handler); return () => ipcRenderer.removeListener('lyrics-lock-update', handler); },
});
