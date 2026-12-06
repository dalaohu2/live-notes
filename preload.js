const { contextBridge, ipcRenderer } = require('electron');

// 只给网页开放这几个功能，网页通过 window.api 调用
contextBridge.exposeInMainWorld('api', {
  // 文件
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (content) => ipcRenderer.invoke('file:save', content),

  // 运行代码
  runPython: (code) => ipcRenderer.invoke('code:run-python', code),

  // 复习卡片
  createCard: (question, answer) => ipcRenderer.invoke('cards:create', question, answer),
  listCards: () => ipcRenderer.invoke('cards:list'),
  updateCard: (id, question, answer) => ipcRenderer.invoke('cards:update', id, question, answer),
  deleteCard: (id) => ipcRenderer.invoke('cards:delete', id),
  getDueCards: () => ipcRenderer.invoke('cards:due'),
  reviewCard: (id, grade) => ipcRenderer.invoke('cards:review', id, grade),

  // AI 设置（注意：没有任何读取 API Key 的功能）
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (baseUrl, model, apiKey) => ipcRenderer.invoke('settings:save', baseUrl, model, apiKey),
  testAI: () => ipcRenderer.invoke('ai:test'),

  // AI 生成草稿卡片
  generateCards: (noteText) => ipcRenderer.invoke('ai:generate-cards', noteText),
});