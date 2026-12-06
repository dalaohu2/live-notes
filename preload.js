const { contextBridge, ipcRenderer } = require('electron');

// 只给网页开放这几个功能，网页通过 window.api 调用
contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (content) => ipcRenderer.invoke('file:save', content),
  runPython: (code) => ipcRenderer.invoke('code:run-python', code),
});