// AI 生成草稿卡片：生成 → 人工检查 → 保存
const aiCardsBtn = document.getElementById('btn-ai-cards');
const draftDialog = document.getElementById('draft-dialog');
const draftList = document.getElementById('draft-list');
const draftMsg = document.getElementById('draft-msg');
const draftSaveBtn = document.getElementById('draft-save');

function setDraftMsg(text, type = '') {
  draftMsg.textContent = text;
  draftMsg.className = 'form-msg ' + type;
}

// 把草稿显示成可编辑的列表
// 安全：内容通过 textarea 的 value 填入，不会被当成 HTML
function renderDrafts(drafts) {
  draftList.replaceChildren();

  drafts.forEach((draft, i) => {
    const item = document.createElement('div');
    item.className = 'draft-item';

    const head = document.createElement('label');
    head.className = 'draft-head';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = true;
    check.className = 'draft-check';
    const num = document.createElement('span');
    num.textContent = `第 ${i + 1} 张（勾选表示保存）`;
    head.append(check, num);

    const q = document.createElement('textarea');
    q.className = 'draft-q';
    q.rows = 2;
    q.value = draft.question;

    const a = document.createElement('textarea');
    a.className = 'draft-a';
    a.rows = 2;
    a.value = draft.answer;

    // 取消勾选时变灰，看得更清楚
    check.addEventListener('change', () => {
      item.classList.toggle('unchecked', !check.checked);
    });

    item.append(head, q, a);
    draftList.appendChild(item);
  });
}

aiCardsBtn.addEventListener('click', async () => {
  // 优先用选中的文字；没选中就用整篇笔记
  let text = editor.value.substring(editor.selectionStart, editor.selectionEnd).trim();
  if (!text) {
    text = editor.value.trim();
    if (!text) {
      showStatus('笔记是空的，先写点内容吧');
      return;
    }
    if (!confirm('没有选中文字，要根据整篇笔记生成卡片吗？')) return;
  }

  aiCardsBtn.disabled = true;
  aiCardsBtn.textContent = 'AI 生成中…';
  try {
    const drafts = await window.api.generateCards(text);
    renderDrafts(drafts);
    setDraftMsg(`共 ${drafts.length} 张草稿`);
    draftDialog.showModal();
  } catch (err) {
    alert('生成失败：' + errorText(err));
  } finally {
    aiCardsBtn.disabled = false;
    aiCardsBtn.textContent = 'AI 生成卡片';
  }
});

// 保存勾选的草稿
draftSaveBtn.addEventListener('click', async () => {
  const items = [...draftList.querySelectorAll('.draft-item')];
  const selected = items.filter((item) => item.querySelector('.draft-check').checked);
  if (selected.length === 0) {
    setDraftMsg('没有勾选任何卡片', 'error');
    return;
  }

  draftSaveBtn.disabled = true;
  let saved = 0;
  const failed = [];

  for (const item of selected) {
    const q = item.querySelector('.draft-q').value;
    const a = item.querySelector('.draft-a').value;
    try {
      await window.api.createCard(q, a);
      saved += 1;
      item.remove();  // 保存成功的从列表里移除
    } catch (err) {
      failed.push(errorText(err));
      item.classList.add('failed');
    }
  }

  draftSaveBtn.disabled = false;
  refreshDueCount();

  if (failed.length === 0) {
    draftDialog.close();
    showStatus(`已保存 ${saved} 张卡片`);
  } else {
    setDraftMsg(`已保存 ${saved} 张；${failed.length} 张保存失败：${failed[0]}`, 'error');
  }
});

document.getElementById('draft-cancel').addEventListener('click', () => draftDialog.close());
document.getElementById('draft-close').addEventListener('click', () => draftDialog.close());