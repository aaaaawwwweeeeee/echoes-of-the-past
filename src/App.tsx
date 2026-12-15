import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { ChatSeed, Entry, PublicSettings } from './types';
import { Icon } from './components/ui';
import WriteView from './components/WriteView';
import TimelineView from './components/TimelineView';
import ChatView from './components/ChatView';
import SettingsView from './components/SettingsView';

type Tab = 'write' | 'timeline' | 'chat' | 'settings';

const NAV: { key: Tab; label: string; icon: 'pen' | 'book' | 'chat' | 'gear' }[] = [
  { key: 'write', label: '今天', icon: 'pen' },
  { key: 'timeline', label: '回看', icon: 'book' },
  { key: 'chat', label: '对话', icon: 'chat' },
  { key: 'settings', label: '设置', icon: 'gear' },
];

function sortEntries(list: Entry[]): Entry[] {
  return [...list].sort(
    (a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)),
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>('write');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState('');
  const [chatSeed, setChatSeed] = useState<ChatSeed | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [list, current] = await Promise.all([api.getEntries(), api.getSettings()]);
      setEntries(sortEntries(list));
      setSettings(current);
      setLoadError('');
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    return () => window.clearTimeout(toastTimer.current);
  }, [loadAll]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
  }, [tab]);

  const refreshEntries = useCallback(async () => {
    try {
      setEntries(sortEntries(await api.getEntries()));
    } catch (e) {
      notify((e as Error).message);
    }
  }, [notify]);

  function switchTab(next: Tab) {
    setTab(next);
    if (next !== 'chat') setChatSeed(null);
  }

  function goChat(seed: ChatSeed) {
    setChatSeed(seed);
    setTab('chat');
  }

  function handleSaved(entry: Entry) {
    setEntries((prev) => sortEntries([...prev.filter((e) => e.id !== entry.id), entry]));
  }

  function handleAnalyzed(entry: Entry) {
    setEntries((prev) => sortEntries(prev.map((e) => (e.id === entry.id ? entry : e))));
  }

  function handleDeleted(id: string) {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-seal">昔</div>
            <div className="brand-text">
              <h1 className="brand-title">某年今日的你</h1>
              <p className="brand-sub">写日记 · 记情绪 · 和过去的自己聊聊天</p>
            </div>
          </div>

          <nav className="nav" aria-label="主导航">
            {NAV.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => switchTab(item.key)}
              >
                <Icon name={item.icon} size={16} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <button
            type="button"
            className={`ai-pill ${settings?.available ? 'online' : 'offline'}`}
            title={settings?.available ? `已连接 ${settings.model}` : '未配置大模型，点击去设置'}
            onClick={() => switchTab('settings')}
          >
            <span className="ai-dot" />
            {settings?.available ? 'AI 在线' : '离线模式'}
          </button>
        </div>
      </header>

      <main className="main">
        {loading ? (
          <div className="card state-card">
            <div className="loading-dots">
              <span />
              <span />
              <span />
            </div>
            <p className="muted">正在翻开你的日记本…</p>
          </div>
        ) : loadError && !entries.length && !settings ? (
          <div className="card state-card">
            <h2 className="card-title">连不上本地服务</h2>
            <p className="muted">{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={loadAll}>
              重试
            </button>
          </div>
        ) : (
          <>
            {tab === 'write' && (
              <WriteView
                entries={entries}
                settings={settings}
                onSaved={handleSaved}
                notify={notify}
                goChat={goChat}
                goSettings={() => switchTab('settings')}
              />
            )}
            {tab === 'timeline' && (
              <TimelineView
                entries={entries}
                goChat={goChat}
                goWrite={() => switchTab('write')}
                goSettings={() => switchTab('settings')}
                onAnalyzed={handleAnalyzed}
                onDeleted={handleDeleted}
                notify={notify}
              />
            )}
            {tab === 'chat' && (
              <ChatView
                seed={chatSeed}
                entries={entries}
                settings={settings}
                goSettings={() => switchTab('settings')}
                notify={notify}
              />
            )}
            {tab === 'settings' && (
              <SettingsView
                settings={settings}
                entriesCount={entries.length}
                onSettingsChange={setSettings}
                onDataChanged={refreshEntries}
                notify={notify}
              />
            )}
          </>
        )}
      </main>

      <footer className="footer">
        <span>某年今日的你 · 所有记录只保存在本机</span>
        <span className="footer-dot">·</span>
        <span>今天的你，也会成为以后某个人的“过去的自己”</span>
      </footer>

      <div className={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
