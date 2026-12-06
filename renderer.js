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