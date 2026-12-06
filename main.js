const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { registerAiHandlers } = require('./ai');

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

// =====================================================
// 复习卡片
// =====================================================

// 卡片数据存在系统给本 App 的专属文件夹里
// Windows 上是 C:\Users\用户名\AppData\Roaming\live-notes\cards.json
function cardsFilePath() {
  return path.join(app.getPath('userData'), 'cards.json');
}

let cards = null;  // 内存里的卡片数据：{ 卡片ID: 卡片 }

async function loadCards() {
  if (cards) return cards;
  try {
    cards = JSON.parse(await fs.readFile(cardsFilePath(), 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      cards = {};  // 文件还不存在：第一次使用
    } else {
      throw err;
    }
  }
  return cards;
}

// 安全写入：先写临时文件，再重命名替换，避免写到一半时文件损坏
async function saveCards() {
  const file = cardsFilePath();
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(cards, null, 2), 'utf-8');
  await fs.rename(tmp, file);
}

// 得到 'YYYY-MM-DD' 格式的日期（本地时间），offsetDays 表示往后推几天
function dateStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 安全：检查问题和答案是不是合法的文字
const MAX_CARD_TEXT = 2000;
function validateCardText(question, answer) {
  if (typeof question !== 'string' || typeof answer !== 'string') {
    throw new Error('问题和答案必须是文字');
  }
  question = question.trim();
  answer = answer.trim();
  if (!question || !answer) {
    throw new Error('问题和答案都不能为空');
  }
  if (question.length > MAX_CARD_TEXT || answer.length > MAX_CARD_TEXT) {
    throw new Error(`问题和答案都不能超过 ${MAX_CARD_TEXT} 字`);
  }
  return { question, answer };
}

// SM-2 算法：grade 是 1（忘了）、3（模糊）、5（记住了）
function applyReview(card, grade) {
  if (grade < 3) {
    card.repetitions = 0;
    card.interval = 1;
  } else {
    if (card.repetitions === 0) {
      card.interval = 1;
    } else if (card.repetitions === 1) {
      card.interval = 6;
    } else {
      card.interval = Math.round(card.interval * card.ease);
    }
    card.repetitions += 1;
  }

  // 根据这次的表现调整难易系数，最低 1.3
  card.ease = Math.max(1.3, card.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  card.due = dateStr(card.interval);
}

// 制作一张新卡片
ipcMain.handle('cards:create', async (event, question, answer) => {
  const text = validateCardText(question, answer);
  await loadCards();

  const id = crypto.randomUUID();
  cards[id] = {
    id,
    question: text.question,
    answer: text.answer,
    source: currentFilePath,   // 在哪篇笔记里做的（新笔记还没保存时为空）
    created: dateStr(),
    repetitions: 0,            // 连续答对的次数
    interval: 0,               // 当前复习间隔（天）
    ease: 2.5,                 // 难易系数
    due: dateStr(),            // 下次复习日期：新卡片今天就可以复习
  };
  await saveCards();
  return cards[id];
});

// 获取所有卡片（给卡片管理页用）
ipcMain.handle('cards:list', async () => {
  await loadCards();
  return Object.values(cards);
});

// 修改卡片的问题和答案（复习进度保留）
ipcMain.handle('cards:update', async (event, id, question, answer) => {
  if (typeof id !== 'string') throw new Error('Invalid id');
  const text = validateCardText(question, answer);
  await loadCards();
  const card = cards[id];
  if (!card) throw new Error('Card not found');

  card.question = text.question;
  card.answer = text.answer;
  await saveCards();
  return card;
});

// 删除卡片
ipcMain.handle('cards:delete', async (event, id) => {
  if (typeof id !== 'string') throw new Error('Invalid id');
  await loadCards();
  if (!cards[id]) throw new Error('Card not found');

  delete cards[id];
  await saveCards();
  return true;
});

// 获取今天到期的卡片
ipcMain.handle('cards:due', async () => {
  await loadCards();
  const today = dateStr();
  return Object.values(cards)
    .filter((c) => c.due <= today)
    .map(({ id, question, answer }) => ({ id, question, answer }));
});

// 提交一次复习结果
ipcMain.handle('cards:review', async (event, id, grade) => {
  // 安全：检查输入
  if (typeof id !== 'string' || ![1, 3, 5].includes(grade)) {
    throw new Error('Invalid review');
  }
  await loadCards();
  const card = cards[id];
  if (!card) throw new Error('Card not found');

  applyReview(card, grade);
  await saveCards();
  return { interval: card.interval, due: card.due };
});

// =====================================================
// 打开和保存文件
// =====================================================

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

// =====================================================
// 运行 Python 代码
// =====================================================

const PYTHON_TIMEOUT_MS = 10000;          // 最长运行 10 秒
const MAX_RAW_OUTPUT = 5 * 1024 * 1024;   // 原始输出（含图片）最多 5 MB
const MAX_TEXT_OUTPUT = 100 * 1024;       // 文字输出最多 100 KB
const MAX_IMAGES = 10;                    // 最多 10 张图
const IMG_MARKER = '__LIVE_NOTES_IMAGE__:';

// 包装代码：运行笔记里的代码，结束后把 matplotlib 画的图转成 base64 打印出来
// 笔记里的代码从标准输入读取，不会拼接进这段代码里
const PY_WRAPPER = `
import sys, io, base64, warnings, traceback
warnings.filterwarnings('ignore', message='.*non-interactive.*')
code = sys.stdin.read()
ok = True
try:
    exec(compile(code, '<note>', 'exec'), {'__name__': '__main__'})
except SystemExit:
    pass
except BaseException:
    ok = False
    etype, value, tb = sys.exc_info()
    traceback.print_exception(etype, value, tb.tb_next)
finally:
    if 'matplotlib.pyplot' in sys.modules:
        import matplotlib.pyplot as plt
        for num in plt.get_fignums()[:${MAX_IMAGES}]:
            buf = io.BytesIO()
            plt.figure(num).savefig(buf, format='png', dpi=100, bbox_inches='tight')
            sys.stdout.write('\\n${IMG_MARKER}' + base64.b64encode(buf.getvalue()).decode('ascii') + '\\n')
        plt.close('all')
sys.exit(0 if ok else 1)
`;

ipcMain.handle('code:run-python', async (event, code) => {
  // 安全：检查输入
  if (typeof code !== 'string' || code.length > 100000) {
    throw new Error('Invalid code');
  }

  return new Promise((resolve) => {
    // -I：隔离模式，不加载当前目录和用户环境里的模块
    // -X utf8：统一用 UTF-8 编码，避免中文乱码
    // MPLBACKEND=Agg：matplotlib 只在内存里画图，不弹窗口
    const child = spawn('python', ['-I', '-X', 'utf8', '-c', PY_WRAPPER], {
      windowsHide: true,
      env: { ...process.env, MPLBACKEND: 'Agg' },
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    // 超时就强制结束
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, PYTHON_TIMEOUT_MS);

    child.stdout.on('data', (data) => {
      if (stdout.length < MAX_RAW_OUTPUT) stdout += data.toString();
    });
    child.stderr.on('data', (data) => {
      if (stderr.length < MAX_TEXT_OUTPUT) stderr += data.toString();
    });

    // Python 启动失败（比如没装）
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout: '', stderr: '无法启动 Python：' + err.message, images: [], exitCode: -1, timedOut: false });
    });

    // Python 运行结束：把图片和文字分开
    child.on('close', (exitCode) => {
      clearTimeout(timer);

      const images = [];
      const textLines = [];
      for (const line of stdout.split(/\r?\n/)) {
        if (line.startsWith(IMG_MARKER)) {
          const b64 = line.slice(IMG_MARKER.length);
          // 安全：只接受合法的 base64 字符
          if (images.length < MAX_IMAGES && /^[A-Za-z0-9+/=]+$/.test(b64)) {
            images.push(b64);
          }
        } else {
          textLines.push(line);
        }
      }
      let text = textLines.join('\n').replace(/\s+$/, '');
      if (text.length > MAX_TEXT_OUTPUT) {
        text = text.slice(0, MAX_TEXT_OUTPUT) + '\n[输出过长，已截断]';
      }

      resolve({ stdout: text, stderr, images, exitCode, timedOut });
    });

    // 把笔记里的代码通过标准输入交给 Python
    child.stdin.write(code);
    child.stdin.end();
  });
});

// =====================================================
// AI 功能（代码在 ai.js 里）
// =====================================================
registerAiHandlers();

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());