// 创建 Markdown 转换器
// html: false —— 安全设置：笔记里直接写的 HTML 标签会被当成普通文字显示，不会执行
const md = window.markdownit({ html: false, linkify: true });

// ===== 自定义代码块的显示方式 =====
// 默认的代码块渲染方式先存起来，非 Python 代码块继续用它
const defaultFence = md.renderer.rules.fence;

md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const lang = token.info.trim().split(/\s+/)[0];

  if (lang === 'python') {
    // 安全：代码内容先转义，防止代码里的 < > 被当成 HTML
    const code = md.utils.escapeHtml(token.content);
    return `
      <div class="code-block">
        <div class="code-header">
          <span>Python</span>
          <button class="run-btn">▶ 运行</button>
        </div>
        <pre><code>${code}</code></pre>
        <div class="output" hidden></div>
      </div>`;
  }

  return defaultFence(tokens, idx, options, env, self);
};

// 通过 id 找到左边的输入框和右边的预览区
const editor = document.getElementById('editor');
const preview = document.getElementById('preview');

// 把左边的 Markdown 转成 HTML，显示在右边
function render() {
  preview.innerHTML = md.render(editor.value);
}

// 每次左边内容变化（打字、删除、粘贴），都重新渲染一次
editor.addEventListener('input', render);

render();

// ===== 点击"运行"按钮 =====
// 事件委托：在整个预览区上监听点击，再判断点的是不是运行按钮
// 因为预览区每次打字都会重新生成，直接给按钮绑定事件会失效
preview.addEventListener('click', async (e) => {
  const btn = e.target.closest('.run-btn');
  if (!btn) return;

  const block = btn.closest('.code-block');
  const code = block.querySelector('code').textContent;
  const output = block.querySelector('.output');

  btn.disabled = true;
  btn.textContent = '运行中…';
  output.hidden = false;
  output.classList.remove('error');
  output.replaceChildren();  // 清空上一次的结果

  try {
    const result = await window.api.runPython(code);

    // 文字部分
    let text = result.stdout;
    if (result.stderr) text += (text ? '\n' : '') + result.stderr;
    if (result.timedOut) text += '\n[运行超过 10 秒，已强制停止]';
    if (!text && result.images.length === 0) text = '（没有输出）';

    if (text) {
      const pre = document.createElement('pre');
      // 安全：用 textContent 显示输出，输出里的内容不会被当成 HTML 执行
      pre.textContent = text;
      output.appendChild(pre);
    }

    // 图片部分
    for (const b64 of result.images) {
      const img = document.createElement('img');
      img.src = 'data:image/png;base64,' + b64;
      img.alt = '代码生成的图像';
      output.appendChild(img);
    }

    if (result.stderr || result.timedOut || result.exitCode !== 0) {
      output.classList.add('error');
    }
  } catch (err) {
    const pre = document.createElement('pre');
    pre.textContent = '运行失败：' + err.message;
    output.appendChild(pre);
    output.classList.add('error');
  } finally {
    btn.disabled = false;
    btn.textContent = '▶ 运行';
  }
});

// ===== 打开和保存文件 =====
const fileNameEl = document.getElementById('file-name');

// 只显示文件名，不显示完整路径
function showFileName(fullPath) {
  // 安全：用 textContent 而不是 innerHTML，文件名会被当成纯文字显示
  fileNameEl.textContent = fullPath.split(/[\\/]/).pop();
}

async function openFile() {
  const result = await window.api.openFile();
  if (!result) return;  // 用户点了取消
  editor.value = result.content;
  render();
  showFileName(result.path);
}

async function saveFile() {
  const savedPath = await window.api.saveFile(editor.value);
  if (!savedPath) return;  // 用户点了取消
  showFileName(savedPath);
}

document.getElementById('btn-open').addEventListener('click', openFile);
document.getElementById('btn-save').addEventListener('click', saveFile);

// 键盘快捷键：Ctrl+S 保存，Ctrl+O 打开
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    saveFile();
  }
  if (e.ctrlKey && e.key === 'o') {
    e.preventDefault();
    openFile();
  }
});