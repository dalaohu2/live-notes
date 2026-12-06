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

// ===== 工具函数 =====
const statusEl = document.getElementById('status');
let statusTimer = null;

// 顶部状态提示（几秒后自动消失）
function showStatus(message) {
  statusEl.textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusEl.textContent = '';
  }, 2500);
}

// 今天的日期，格式 'YYYY-MM-DD'（和主进程的格式一致）
function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 主进程的报错格式是 "Error invoking remote method ...: Error: 具体原因"，只取最后的原因
function errorText(err) {
  return err.message.split('Error: ').pop();
}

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
  showStatus('已保存');
}

document.getElementById('btn-open').addEventListener('click', openFile);
document.getElementById('btn-save').addEventListener('click', saveFile);

// =====================================================
// 制作 / 修改卡片
// =====================================================
const cardDialog = document.getElementById('card-dialog');
const cardDialogTitle = document.getElementById('card-dialog-title');
const cardForm = document.getElementById('card-form');
const cardQuestion = document.getElementById('card-question');
const cardAnswer = document.getElementById('card-answer');
const cardError = document.getElementById('card-error');

let editingCardId = null;  // null 表示"制作新卡片"，有值表示"修改这张卡片"

function openCardDialog() {
  editingCardId = null;
  cardDialogTitle.textContent = '制作复习卡片';
  // 如果左边选中了文字，自动填进"答案"
  const selected = editor.value.substring(editor.selectionStart, editor.selectionEnd).trim();
  cardQuestion.value = '';
  cardAnswer.value = selected;
  cardError.textContent = '';
  cardDialog.showModal();
  cardQuestion.focus();
}

function openEditCardDialog(card) {
  editingCardId = card.id;
  cardDialogTitle.textContent = '修改卡片';
  cardQuestion.value = card.question;
  cardAnswer.value = card.answer;
  cardError.textContent = '';
  cardDialog.showModal();
  cardQuestion.focus();
}

cardForm.addEventListener('submit', async (e) => {
  e.preventDefault();  // 阻止表单的默认提交行为（否则页面会刷新）
  cardError.textContent = '';
  try {
    if (editingCardId) {
      await window.api.updateCard(editingCardId, cardQuestion.value, cardAnswer.value);
      showStatus('卡片已修改');
    } else {
      await window.api.createCard(cardQuestion.value, cardAnswer.value);
      showStatus('卡片已保存');
    }
    cardDialog.close();
    refreshDueCount();
    if (manageDialog.open) refreshCardList();
  } catch (err) {
    cardError.textContent = errorText(err);
  }
});

document.getElementById('card-cancel').addEventListener('click', () => cardDialog.close());
document.getElementById('btn-new-card').addEventListener('click', openCardDialog);

// 删除卡片（先弹出确认）。返回 true 表示真的删除了
async function deleteCardWithConfirm(card) {
  const ok = confirm(`确定要删除这张卡片吗？删除后无法恢复。\n\n${card.question}`);
  if (!ok) return false;
  try {
    await window.api.deleteCard(card.id);
    showStatus('卡片已删除');
    refreshDueCount();
    return true;
  } catch (err) {
    alert('删除失败：' + errorText(err));
    return false;
  }
}

// =====================================================
// 复习
// =====================================================
const reviewDialog = document.getElementById('review-dialog');
const reviewBtn = document.getElementById('btn-review');
const progressBar = document.getElementById('progress-bar');
const progressText = document.getElementById('progress-text');
const reviewBody = document.getElementById('review-body');
const reviewQuestion = document.getElementById('review-question');
const reviewAnswer = document.getElementById('review-answer');
const showAnswerBtn = document.getElementById('btn-show-answer');
const gradeButtons = document.getElementById('grade-buttons');
const reviewSummary = document.getElementById('review-summary');

let queue = [];         // 今天要复习的卡片
let index = 0;          // 当前复习到第几张
let stats = {};         // 每种选择各点了几次
let reviewedCount = 0;  // 实际复习了几张（不算中途删除的）
let answering = false;  // 防止连续快速点击导致重复提交

// 在"复习"按钮上显示今天待复习的数量
async function refreshDueCount() {
  const due = await window.api.getDueCards();
  reviewBtn.textContent = due.length > 0 ? `复习（${due.length}）` : '复习';
}

function updateProgress() {
  const total = queue.length;
  const percent = total === 0 ? 100 : (index / total) * 100;
  progressBar.style.width = percent + '%';
  progressText.textContent = `${index} / ${total}`;
}

function showCurrentCard() {
  updateProgress();

  if (index >= queue.length) {
    showSummary();
    return;
  }

  const card = queue[index];
  reviewBody.hidden = false;
  reviewSummary.hidden = true;
  reviewQuestion.textContent = card.question;   // 安全：textContent
  reviewAnswer.textContent = card.answer;
  reviewAnswer.hidden = true;
  showAnswerBtn.hidden = false;
  gradeButtons.hidden = true;
}

function showAnswer() {
  reviewAnswer.hidden = false;
  showAnswerBtn.hidden = true;
  gradeButtons.hidden = false;
}

async function grade(value) {
  if (answering || index >= queue.length) return;
  answering = true;
  try {
    await window.api.reviewCard(queue[index].id, value);
    stats[value] += 1;
    reviewedCount += 1;
    index += 1;
    showCurrentCard();
  } finally {
    answering = false;
  }
}

function showSummary() {
  reviewBody.hidden = true;
  reviewSummary.hidden = false;

  if (reviewedCount === 0) {
    reviewSummary.textContent = '今天没有需要复习的卡片 🎉';
  } else {
    reviewSummary.textContent =
      `今天复习了 ${reviewedCount} 张卡片\n` +
      `记住了 ${stats[5]} 张，模糊 ${stats[3]} 张，忘了 ${stats[1]} 张`;
  }
  refreshDueCount();
}

async function startReview() {
  queue = await window.api.getDueCards();
  index = 0;
  reviewedCount = 0;
  stats = { 1: 0, 3: 0, 5: 0 };
  reviewDialog.showModal();
  showCurrentCard();
}

// 复习时删除当前这张卡片
document.getElementById('btn-delete-in-review').addEventListener('click', async () => {
  const card = queue[index];
  if (!card) return;
  if (await deleteCardWithConfirm(card)) {
    queue.splice(index, 1);  // 从本次复习队列里移除，总数随之减少
    showCurrentCard();
  }
});

reviewBtn.addEventListener('click', startReview);
showAnswerBtn.addEventListener('click', showAnswer);
document.getElementById('review-close').addEventListener('click', () => reviewDialog.close());
gradeButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-grade]');
  if (btn) grade(Number(btn.dataset.grade));
});
reviewDialog.addEventListener('close', refreshDueCount);

// =====================================================
// 卡片管理
// =====================================================
const manageDialog = document.getElementById('manage-dialog');
const cardSearch = document.getElementById('card-search');
const cardCount = document.getElementById('card-count');
const cardList = document.getElementById('card-list');

let allCards = [];

async function openManager() {
  allCards = await window.api.listCards();
  cardSearch.value = '';
  renderCardList();
  manageDialog.showModal();
  cardSearch.focus();
}

async function refreshCardList() {
  allCards = await window.api.listCards();
  renderCardList();
}

function renderCardList() {
  const keyword = cardSearch.value.trim().toLowerCase();
  const today = todayStr();

  // 按关键词筛选，再按下次复习日期排序（最早到期的排前面）
  const filtered = allCards
    .filter((c) => !keyword
      || c.question.toLowerCase().includes(keyword)
      || c.answer.toLowerCase().includes(keyword))
    .sort((a, b) => a.due.localeCompare(b.due));

  cardCount.textContent = keyword
    ? `共 ${allCards.length} 张，找到 ${filtered.length} 张`
    : `共 ${allCards.length} 张`;

  cardList.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-hint';
    empty.textContent = allCards.length === 0 ? '还没有卡片，先去制作一张吧' : '没有找到匹配的卡片';
    cardList.appendChild(empty);
    return;
  }

  // 安全：所有内容都用 textContent 填进去，卡片里的文字不会被当成 HTML
  for (const card of filtered) {
    const row = document.createElement('div');
    row.className = 'card-row';

    const text = document.createElement('div');
    text.className = 'card-text';
    const q = document.createElement('div');
    q.className = 'card-q';
    q.textContent = card.question;
    const a = document.createElement('div');
    a.className = 'card-a';
    a.textContent = card.answer;
    text.append(q, a);

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    if (card.due <= today) {
      meta.textContent = '今天复习';
      meta.classList.add('due-today');
    } else {
      meta.textContent = `下次：${card.due}`;
    }

    const ops = document.createElement('div');
    ops.className = 'card-ops';
    const editBtn = document.createElement('button');
    editBtn.textContent = '修改';
    editBtn.dataset.action = 'edit';
    editBtn.dataset.id = card.id;
    const delBtn = document.createElement('button');
    delBtn.textContent = '删除';
    delBtn.className = 'danger';
    delBtn.dataset.action = 'delete';
    delBtn.dataset.id = card.id;
    ops.append(editBtn, delBtn);

    row.append(text, meta, ops);
    cardList.appendChild(row);
  }
}

// 事件委托：处理列表里的"修改"和"删除"按钮
cardList.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const card = allCards.find((c) => c.id === btn.dataset.id);
  if (!card) return;

  if (btn.dataset.action === 'edit') {
    openEditCardDialog(card);
  } else if (btn.dataset.action === 'delete') {
    if (await deleteCardWithConfirm(card)) {
      refreshCardList();
    }
  }
});

cardSearch.addEventListener('input', renderCardList);
document.getElementById('btn-manage').addEventListener('click', openManager);
document.getElementById('manage-close').addEventListener('click', () => manageDialog.close());

// =====================================================
// 键盘快捷键
// =====================================================
document.addEventListener('keydown', (e) => {
  // 复习窗口打开时：空格看答案，1/2/3 选择记忆程度
  if (reviewDialog.open && !reviewBody.hidden && !cardDialog.open) {
    if (e.key === ' ' && !showAnswerBtn.hidden) {
      e.preventDefault();
      showAnswer();
      return;
    }
    if (!gradeButtons.hidden) {
      const map = { '1': 1, '2': 3, '3': 5 };
      if (map[e.key]) {
        e.preventDefault();
        grade(map[e.key]);
        return;
      }
    }
  }

  // Ctrl+S 保存，Ctrl+O 打开
  if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    saveFile();
  }
  if (e.ctrlKey && e.key === 'o') {
    e.preventDefault();
    openFile();
  }
});

refreshDueCount();