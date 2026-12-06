// 创建 Markdown 转换器
// html: false —— 安全设置：笔记里直接写的 HTML 标签会被当成普通文字显示，不会执行
const md = window.markdownit({ html: false, linkify: true });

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