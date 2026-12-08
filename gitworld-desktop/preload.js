const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gitworldDesktop', {
  openDirectoryDialog: () => ipcRenderer.invoke('dialog:openDirectory'),
  openFileDialog: (defaultSubdir) => ipcRenderer.invoke('dialog:openFile', defaultSubdir),
  copyText: (text) => ipcRenderer.invoke('app:copyText', text),
  openFilePath: (fullPath) => ipcRenderer.invoke('app:openFilePath', fullPath),
  showInFolder: (fullPath) => ipcRenderer.invoke('app:showInFolder', fullPath),
  getConfig: () => ipcRenderer.invoke('app:getConfig')
});
