const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gitworldDesktop', {
  openDirectoryDialog: () => ipcRenderer.invoke('dialog:openDirectory'),
  openFileDialog: (defaultSubdir) => ipcRenderer.invoke('dialog:openFile', defaultSubdir),
  copyText: (text) => ipcRenderer.invoke('app:copyText', text),
  getConfig: () => ipcRenderer.invoke('app:getConfig')
});
