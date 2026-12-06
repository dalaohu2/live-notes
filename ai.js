// AI 相关功能：设置的保存、API Key 的加密、调用大模型
const { app, ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs/promises');

// 默认使用阿里云百炼（北京）的千问，OpenAI 兼容接口
const DEFAULTS = {
  baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  model: 'qwen-plus',
};
const REQUEST_TIMEOUT_MS = 60000;  // AI 请求最长等 60 秒

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

let settings = null;

async function loadSettings() {
  if (settings) return settings;
  try {
    settings = { ...DEFAULTS, ...JSON.parse(await fs.readFile(settingsPath(), 'utf-8')) };
  } catch (err) {
    if (err.code === 'ENOENT') {
      settings = { ...DEFAULTS };
    } else {
      throw err;
    }
  }
  return settings;
}

// 安全写入：先写临时文件，再重命名替换
async function saveSettings() {
  const file = settingsPath();
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(settings, null, 2), 'utf-8');
  await fs.rename(tmp, file);
}

// 解密 API Key（只在主进程里使用，绝不发给网页）
function getApiKey() {
  if (!settings.encryptedKey) return null;
  return safeStorage.decryptString(Buffer.from(settings.encryptedKey, 'base64'));
}

// 发给网页的设置信息：不包含 Key 本身，只有一个提示
function publicSettings() {
  let keyHint = null;
  if (settings.encryptedKey) {
    try {
      const key = getApiKey();
      keyHint = key.slice(0, 3) + '…' + key.slice(-4);
    } catch {
      keyHint = '（无法解密，请重新填写）';
    }
  }
  return {
    baseUrl: settings.baseUrl,
    model: settings.model,
    hasKey: Boolean(settings.encryptedKey),
    keyHint,
  };
}

// 安全：检查网页传来的设置
function validateSettings(baseUrl, model, apiKey) {
  if (typeof baseUrl !== 'string' || typeof model !== 'string' || typeof apiKey !== 'string') {
    throw new Error('设置格式不对');
  }
  let url;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    throw new Error('接口地址不是合法的网址');
  }
  if (url.protocol !== 'https:') {
    throw new Error('接口地址必须以 https:// 开头，保证 Key 加密传输');
  }
  if (!/^[\w.\-:/]{1,100}$/.test(model.trim())) {
    throw new Error('模型名格式不对');
  }
  if (apiKey && (apiKey.length > 200 || /\s/.test(apiKey))) {
    throw new Error('API Key 格式不对');
  }
}

// 调用大模型（OpenAI 兼容格式），返回 AI 回复的文字
async function callLLM(messages, { temperature = 0.3 } = {}) {
  await loadSettings();
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('还没有设置 API Key，请先在"设置"里填写');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(settings.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: settings.model, messages, temperature }),
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      let detail = text;
      try {
        detail = JSON.parse(text).error?.message || text;
      } catch {}
      throw new Error(`AI 服务返回错误（${res.status}）：${detail.slice(0, 300)}`);
    }

    const data = JSON.parse(text);
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('AI 返回的格式不对');
    }
    return content;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('AI 请求超时（60 秒）');
    if (err.message === 'fetch failed') throw new Error('无法连接到 AI 服务，请检查网络和接口地址');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function registerAiHandlers() {
  // 读取设置（不含 Key）
  ipcMain.handle('settings:get', async () => {
    await loadSettings();
    return publicSettings();
  });

  // 保存设置。apiKey 为空字符串表示"不修改原来的 Key"
  ipcMain.handle('settings:save', async (event, baseUrl, model, apiKey) => {
    validateSettings(baseUrl, model, apiKey);
    await loadSettings();
    settings.baseUrl = baseUrl.trim();
    settings.model = model.trim();
    if (apiKey) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('系统加密功能不可用，无法安全保存 API Key');
      }
      settings.encryptedKey = safeStorage.encryptString(apiKey).toString('base64');
    }
    await saveSettings();
    return publicSettings();
  });

  // 测试连接：让 AI 回一句话
  ipcMain.handle('ai:test', async () => {
    const reply = await callLLM(
      [{ role: 'user', content: '请只回复两个字：成功' }],
      { temperature: 0 }
    );
    return reply.slice(0, 100);
  });
}

module.exports = { registerAiHandlers, callLLM };