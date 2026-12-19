const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openLyrics: () => ipcRenderer.invoke('lyrics-open'),
  closeLyrics: () => ipcRenderer.invoke('lyrics-close'),
  isLyricsOpen: () => ipcRenderer.invoke('lyrics-is-open'),
  updateLyrics: (payload) => ipcRenderer.send('lyrics-update', payload),
  sendLyricsPulse: (payload) => ipcRenderer.send('lyrics-pulse', payload),
  onLyricsOpened: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('lyrics-opened', handler);
    return () => ipcRenderer.removeListener('lyrics-opened', handler);
  },
  onLyricsClosed: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('lyrics-closed', handler);
    return () => ipcRenderer.removeListener('lyrics-closed', handler);
  },
  onGlobalToggleFavorite: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('global-toggle-favorite', handler);
    return () => ipcRenderer.removeListener('global-toggle-favorite', handler);
  },
  onLyricsAction: (listener) => {
    const handler = (_event, action) => listener(action);
    ipcRenderer.on('lyrics-action', handler);
    return () => ipcRenderer.removeListener('lyrics-action', handler);
  },
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  consumePendingOAuthCallback: () => ipcRenderer.invoke('oauth-consume-pending'),
  onOAuthCallback: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on('oauth-callback', handler);
    return () => ipcRenderer.removeListener('oauth-callback', handler);
  },
  onWindowVisibilityChange: (listener) => {
    const handler = (_event, visible) => listener(Boolean(visible));
    ipcRenderer.on('window-visibility-change', handler);
    return () => ipcRenderer.removeListener('window-visibility-change', handler);
  },
});
