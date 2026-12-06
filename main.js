const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');

// 记住当前打开的是哪个文件（由主进程保管，网页无法修改）
let currentFilePath = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      contextIsolation: true,   // 安全：把网页和 Node 环境隔离开
      nodeIntegration: false,   // 安全：网页里不能直接调用 Node
      sandbox: true,            // 安全：网页运行在沙箱里
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.loadFile('index.html');
}

// 处理"打开文件"请求
ipcMain.handle('file:open', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
  if (result.canceled) return null;

  currentFilePath = result.filePaths[0];
  const content = await fs.readFile(currentFilePath, 'utf-8');
  return { path: currentFilePath, content };
});

// 处理"保存文件"请求
ipcMain.handle('file:save', async (event, content) => {
  // 安全：检查网页传来的数据类型，不信任任何输入
  if (typeof content !== 'string') {
    throw new Error('Invalid content');
  }

  // 还没有文件路径时（新笔记），弹出"另存为"对话框让用户选
  if (!currentFilePath) {
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
      defaultPath: 'untitled.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (result.canceled) return null;
    currentFilePath = result.filePath;
  }

  await fs.writeFile(currentFilePath, content, 'utf-8');
  return currentFilePath;
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());