const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('taipinguDesktop', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizeChange: (callback) =>
    ipcRenderer.on('window:maximized', (_event, value) => callback(value)),
})
