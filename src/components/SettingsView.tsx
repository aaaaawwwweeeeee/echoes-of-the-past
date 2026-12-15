import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { api } from '../api';
import { todayLocal } from '../emotions';
import type { PublicSettings } from '../types';
import { useConfirm } from './Confirm';
import { Icon } from './ui';

const PRESETS = [
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
  { name: 'Ollama 本地', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
];

type Props = {
  settings: PublicSettings | null;
  entriesCount: number;
  onSettingsChange: (settings: PublicSettings) => void;
  onDataChanged: () => void;
  notify: (message: string) => void;
};

export default function SettingsView({ settings, entriesCount, onSettingsChange, onDataChanged, notify }: Props) {
  const confirm = useConfirm();
  const [baseUrl, setBaseUrl] = useState(settings?.baseUrl ?? '');
  const [model, setModel] = useState(settings?.model ?? '');
  const [apiKey, setApiKey] = useState('');
  const [disableThinking, setDisableThinking] = useState(settings?.disableThinking ?? true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ollamaDetected = /:11434(\/|$)/.test(baseUrl.trim()) || /^https?:\/\/[^/]*ollama/i.test(baseUrl.trim());

  useEffect(() => {
    if (!settings) return;
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
    setDisableThinking(settings.disableThinking);
  }, [settings]);

  async function handleSave() {
    const ok = await confirm({
      title: '保存大模型设置？',
      message: `将保存模型服务地址「${baseUrl.trim() || '默认'}」、模型「${model.trim() || '默认'}」${
        apiKey.trim() ? '，以及新填写的 API Key' : ''
      }${ollamaDetected ? `；Ollama 思考模式：${disableThinking ? '关闭' : '开启'}` : ''}。`,
      confirmText: '保存设置',
      cancelText: '取消',
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      const next = await api.saveSettings({
        baseUrl,
        model,
        apiKey: apiKey.trim() ? apiKey.trim() : undefined,
        disableThinking,
      });
      onSettingsChange(next);
      setApiKey('');
      setTestResult(null);
      notify('设置已保存');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    const ok = await confirm({
      title: '清除已保存的 API Key？',
      message: '清除后如果模型地址不是本地 Ollama，应用会退回离线模拟模式，直到重新填写 Key。',
      confirmText: '清除 Key',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      const next = await api.saveSettings({ clearKey: true });
      onSettingsChange(next);
      setApiKey('');
      setTestResult(null);
      notify('已清除保存的 API Key');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    const ok = await confirm({
      title: '测试模型连接？',
      message: `将用当前表单里的地址「${baseUrl.trim() || '默认'}」和模型「${
        model.trim() || '默认'
      }」发送一条测试消息，不会保存设置。`,
      confirmText: '开始测试',
      cancelText: '取消',
    });
    if (!ok) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testSettings({
        baseUrl,
        model,
        apiKey: apiKey.trim() ? apiKey.trim() : undefined,
        disableThinking,
      });
      if (res.ok) {
        setTestResult({ ok: true, message: `连接成功（${res.model}）：${res.reply || '模型已响应'}` });
      } else {
        setTestResult({ ok: false, message: res.error || '连接失败' });
      }
    } catch (e) {
      setTestResult({ ok: false, message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  async function handleExport() {
    const ok = await confirm({
      title: '导出全部数据？',
      message: `将把当前的 ${entriesCount} 篇日记和所有对话打包成一个 JSON 文件下载到本机。`,
      confirmText: '导出',
      cancelText: '取消',
    });
    if (!ok) return;
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `past-self-export-${todayLocal()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('已导出日记与对话（JSON）');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('文件不是合法的 JSON');
      }
      const record = parsed as { entries?: unknown[]; conversations?: unknown[] } | unknown[] | null;
      const entryCount = Array.isArray(record)
        ? record.length
        : Array.isArray(record?.entries)
          ? record.entries.length
          : 0;
      const convoCount = !Array.isArray(record) && Array.isArray(record?.conversations) ? record.conversations.length : 0;
      const ok = await confirm({
        title: '导入这份备份？',
        message: `将从「${file.name}」导入约 ${entryCount} 篇日记、${convoCount} 段对话，合并到现有数据中，不会覆盖已有日记。`,
        confirmText: '确认导入',
        cancelText: '取消',
      });
      if (!ok) return;
      const res = await api.importData(parsed);
      onDataChanged();
      notify(`已导入 ${res.importedEntries} 篇日记、${res.importedConversations} 段对话`);
    } catch (err) {
      notify((err as Error).message);
    }
  }

  async function handleDemo() {
    const ok = await confirm({
      title: '载入示例日记？',
      message: '会向当前数据库添加 14 篇跨越 2023–2025 年的示例日记，不会删除或覆盖你已有的日记。',
      confirmText: '载入示例',
      cancelText: '取消',
    });
    if (!ok) return;
    try {
      const res = await api.loadDemo();
      onDataChanged();
      notify(res.added ? `已载入 ${res.added} 篇示例日记` : '示例日记已经在里面了');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  async function handleClear() {
    const ok = await confirm({
      title: '清空全部数据？',
      message: `确定清空全部 ${entriesCount} 篇日记、所有对话和人物画像吗？此操作不可撤销（API 设置会保留）。`,
      confirmText: '清空全部数据',
      cancelText: '保留数据',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.clearData();
      onDataChanged();
      notify('数据已清空，可以在「今天」重新开始写');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  return (
    <div className="settings-layout">
      <section className="card settings-card">
        <div className="settings-head">
          <div>
            <div className="eyebrow">大模型设置</div>
            <h2 className="card-title">让 AI 真正读懂你的情绪，也真正“像那时的你”</h2>
          </div>
          <span className={`status-pill ${settings?.available ? 'online' : 'offline'}`}>
            <i />
            {settings?.available ? `AI 模式 · ${settings.model}` : '离线模拟模式'}
          </span>
        </div>
        <p className="muted">
          支持任何 OpenAI 兼容接口（<code>/chat/completions</code>）。不填 API Key
          也能使用：情绪分析会退回内置词典，对话会退回离线模拟。{settings?.fromEnv && '当前 Key 来自环境变量 LLM_API_KEY。'}
        </p>

        <div className="preset-row">
          <span className="field-label">常用服务</span>
          <div className="preset-list">
            {PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                className={`preset-btn ${baseUrl === p.baseUrl && model === p.model ? 'active' : ''}`}
                onClick={() => {
                  setBaseUrl(p.baseUrl);
                  setModel(p.model);
                  setTestResult(null);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <label className="form-field">
            <span className="field-label">Base URL</span>
            <input
              type="url"
              className="text-input"
              value={baseUrl}
              placeholder="https://api.deepseek.com/v1"
              onChange={(e) => setBaseUrl(e.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="form-field">
            <span className="field-label">模型名称</span>
            <input
              type="text"
              className="text-input"
              value={model}
              placeholder="deepseek-chat"
              onChange={(e) => setModel(e.target.value)}
              spellCheck={false}
            />
          </label>
          <div className="form-field form-field-wide">
            <label className="field-label" htmlFor="llm-api-key">
              <Icon name="key" size={14} /> API Key
            </label>
            <input
              id="llm-api-key"
              type="password"
              className="text-input"
              value={apiKey}
              autoComplete="off"
              placeholder={
                settings?.hasApiKey
                  ? `已保存：${settings.keyHint}（留空则保持不变）`
                  : 'sk-…（仅保存在本机，不会发送给所填模型服务之外的地方）'
              }
              onChange={(e) => setApiKey(e.target.value)}
            />
            <span className="field-hint">
              本地 Ollama 地址无需填写 Key。调用会直接从你的电脑发往上面填写的模型服务，不经过第三方中转。
            </span>
          </div>
        </div>

        {ollamaDetected && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={disableThinking}
              onChange={(e) => setDisableThinking(e.target.checked)}
            />
            <span className="checkbox-text">
              <span className="checkbox-title">
                关闭 Ollama 思考模式 <span className="recommend-tag">推荐</span>
              </span>
              <span className="field-hint">
                Qwen3 / Qwen3.5 等思考模型会先输出很长的思考过程，容易耗尽输出长度，表现为“连接成功但分析情绪失败（模型返回内容为空）”。开启后调用时会传 reasoning_effort=none 跳过思考，分析更快、更稳定。仅对本地 Ollama 地址生效。
              </span>
            </span>
          </label>
        )}

        {error && <div className="form-error">{error}</div>}
        {testResult && (
          <div className={`test-result ${testResult.ok ? 'ok' : 'err'}`}>
            <Icon name={testResult.ok ? 'check' : 'close'} size={15} />
            {testResult.message}
          </div>
        )}

        <div className="settings-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? '保存中…' : '保存设置'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleTest} disabled={testing}>
            {testing ? '测试中…' : '测试连接'}
          </button>
          {settings?.hasApiKey && !settings.fromEnv && (
            <button type="button" className="link-btn danger" onClick={handleClearKey} disabled={saving}>
              清除已保存的 Key
            </button>
          )}
        </div>
      </section>

      <section className="card settings-card">
        <div className="eyebrow">数据管理</div>
        <h2 className="card-title">你的日记，始终在你自己的硬盘里</h2>
        <p className="muted">
          当前共有 <b>{entriesCount}</b> 篇日记。所有日记、对话和人物画像都保存在项目目录下的 SQLite 数据库{' '}
          <code>data/past-self.db</code>（表：<code>entries</code>、<code>conversations</code>、<code>personas</code>
          ），API Key 保存在 <code>data/settings.json</code>。可以随时导出备份，或把别处导出的 JSON 导入进来。
        </p>
        <div className="data-actions">
          <button type="button" className="btn btn-ghost" onClick={handleExport}>
            <Icon name="download" size={15} /> 导出全部数据
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={15} /> 导入日记 JSON
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={handleImportFile} />
          <button type="button" className="btn btn-ghost" onClick={handleDemo}>
            <Icon name="book" size={15} /> 载入示例日记
          </button>
          <button type="button" className="btn btn-danger-ghost" onClick={handleClear}>
            <Icon name="trash" size={15} /> 清空全部数据
          </button>
        </div>
        <div className="import-hint">
          导入格式：<code>{'{ "entries": [{ "date": "2024-05-06", "content": "…", "manualEmotions": ["难过"] }] }'}</code>
          ，也支持直接导入导出的备份文件。没有情绪分析的日记会自动补上本地分析。
        </div>
      </section>

      <section className="card settings-card privacy-card">
        <div className="eyebrow">
          <Icon name="shield" size={14} /> 隐私说明
        </div>
        <ul className="privacy-list">
          <li>没有账号系统，没有云端同步，没有埋点统计；断网也能写日记、看回看和本地分析。</li>
          <li>
            日记、对话和人物画像保存在本机 SQLite 数据库 <code>data/past-self.db</code>；如果之前使用旧版的{' '}
            <code>data/db.json</code>，首次启动会自动迁移并在旧文件旁留一份备份。
          </li>
          <li>只有当你在设置里配置了大模型，保存日记、生成人物画像和对话时才会把相关日记文本发给你所填写的模型服务。</li>
          <li>人物画像由那一年的日记生成，并缓存在本机；日记被修改后，下一次对话会自动重新生成画像。</li>
          <li>和过去的自己对话只是一种基于日记的模拟与自我对话，不构成任何现实建议。</li>
        </ul>
      </section>
    </div>
  );
}
