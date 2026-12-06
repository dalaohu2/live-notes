const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { spawn } = require('child_process');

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

// ===== 打开文件 =====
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

// ===== 保存文件 =====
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

// ===== 运行 Python 代码 =====
const PYTHON_TIMEOUT_MS = 10000;   // 最长运行 10 秒
const MAX_OUTPUT = 100 * 1024;     // 输出最多保留 100 KB

ipcMain.handle('code:run-python', async (event, code) => {
  // 安全：检查输入
  if (typeof code !== 'string' || code.length > 100000) {
    throw new Error('Invalid code');
  }

  return new Promise((resolve) => {
    // -I：隔离模式，不加载当前目录和用户环境里的模块
    // -X utf8：统一用 UTF-8 编码，避免中文乱码
    // -：从标准输入读取代码
    const child = spawn('python', ['-I', '-X', 'utf8', '-'], { windowsHide: true });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    // 超时就强制结束
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PYTHON_TIMEOUT_MS);

    child.stdout.on('data', (data) => {
      if (stdout.length < MAX_OUTPUT) stdout += data.toString();
    });
    child.stderr.on('data', (data) => {
      if (stderr.length < MAX_OUTPUT) stderr += data.toString();
    });

    // Python 启动失败（比如没装）
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout: '', stderr: '无法启动 Python：' + err.message, exitCode: -1, timedOut: false });
    });

    // Python 运行结束
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode, timedOut });
    });

    // 把代码通过标准输入交给 Python
    child.stdin.write(code);
    child.stdin.end();
  });
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());