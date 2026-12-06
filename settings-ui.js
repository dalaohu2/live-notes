// AI 设置窗口（网页这一侧永远拿不到 API Key 的明文）
const settingsDialog = document.getElementById('settings-dialog');
const settingsForm = document.getElementById('settings-form');
const setBaseUrl = document.getElementById('set-base-url');
const setModel = document.getElementById('set-model');
const setApiKey = document.getElementById('set-api-key');
const keyHint = document.getElementById('key-hint');
const settingsMsg = document.getElementById('settings-msg');
const settingsTestBtn = document.getElementById('settings-test');

function showKeyHint(s) {
  keyHint.textContent = s.hasKey
    ? `已保存的 Key：${s.keyHint}（不修改的话这里留空就行）`
    : '还没有保存 API Key';
  setApiKey.placeholder = s.hasKey ? '留空表示不修改' : '粘贴你的 API Key';
}

// type: 'ok'（绿色）、'error'（红色）、''（灰色）
function setSettingsMsg(text, type = '') {
  settingsMsg.textContent = text;
  settingsMsg.className = 'form-msg ' + type;
}

async function openSettings() {
  const s = await window.api.getSettings();
  setBaseUrl.value = s.baseUrl;
  setModel.value = s.model;
  setApiKey.value = '';
  showKeyHint(s);
  setSettingsMsg('');
  settingsDialog.showModal();
}

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const s = await window.api.saveSettings(setBaseUrl.value, setModel.value, setApiKey.value.trim());
    setApiKey.value = '';  // 保存后立刻清空输入框
    showKeyHint(s);
    setSettingsMsg('已保存', 'ok');
  } catch (err) {
    setSettingsMsg(errorText(err), 'error');
  }
});

settingsTestBtn.addEventListener('click', async () => {
  settingsTestBtn.disabled = true;
  setSettingsMsg('正在连接……');
  try {
    const reply = await window.api.testAI();
    setSettingsMsg(`连接成功，AI 回复：${reply}`, 'ok');
  } catch (err) {
    setSettingsMsg(errorText(err), 'error');
  } finally {
    settingsTestBtn.disabled = false;
  }
});

document.getElementById('btn-settings').addEventListener('click', openSettings);
document.getElementById('settings-close').addEventListener('click', () => settingsDialog.close());