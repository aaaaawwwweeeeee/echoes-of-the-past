import { useMemo, useState } from 'react';
import { api, scopeForEntry } from '../api';
import { formatCnDate, formatMonthDay, todayLocal, WRITING_PROMPTS, yearsBetween } from '../emotions';
import type { ChatSeed, Entry, PublicSettings } from '../types';
import AnalysisBlock, { EntryEmotionTags } from './AnalysisBlock';
import { useConfirm } from './Confirm';
import { Icon, MoodChips } from './ui';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

type Props = {
  entries: Entry[];
  settings: PublicSettings | null;
  onSaved: (entry: Entry) => void;
  notify: (message: string) => void;
  goChat: (seed: ChatSeed) => void;
  goSettings: () => void;
};

export default function WriteView({ entries, settings, onSaved, notify, goChat, goSettings }: Props) {
  const confirm = useConfirm();
  const today = todayLocal();
  const [date, setDate] = useState(today);
  const [content, setContent] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedEntry, setSavedEntry] = useState<Entry | null>(null);

  const onThisDay = useMemo(() => {
    const md = date.slice(5);
    const year = Number(date.slice(0, 4));
    return entries
      .filter((e) => e.date.slice(5) === md && Number(e.date.slice(0, 4)) < year)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [entries, date]);

  const weekday = new Date(`${date}T00:00:00`).getDay();

  function toggleEmotion(label: string) {
    setSelected((prev) => {
      if (prev.includes(label)) return prev.filter((l) => l !== label);
      if (prev.length >= 3) {
        notify('最多挑 3 个情绪，挑最贴近的就好');
        return prev;
      }
      return [...prev, label];
    });
  }

  async function handleSave() {
    const text = content.trim();
    if (!text) {
      setError('写下点什么再保存吧。哪怕只有一句话。');
      return;
    }
    const isToday = date === today;
    const ok = await confirm({
      title: isToday ? '保存并分析这篇日记？' : '保存这篇补记？',
      message: isToday
        ? '保存后会立即分析情绪，并生成“给此刻的你”和“记忆里的回声”。今天之内还可以重新分析。'
        : `${formatCnDate(date)} 不是今天。补记保存并分析后会被封存，不能再修改或重新分析，只能回看和对话。`,
      confirmText: isToday ? '保存并分析' : '确认补记并封存',
      cancelText: '再检查一下',
      tone: isToday ? 'default' : 'danger',
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      const entry = await api.createEntry({ date, content: text, manualEmotions: selected });
      onSaved(entry);
      setSavedEntry(entry);
      setContent('');
      setSelected([]);
      const top = entry.aiAnalysis?.emotions[0]?.label;
      notify(
        isToday
          ? top
            ? `已保存。AI 读到的主情绪是「${top}」`
            : '已保存'
          : '补记已封存，只能回看和对话',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleGoChat(seed: ChatSeed) {
    const ok = await confirm({
      title: '去和那时的自己聊聊？',
      message: `将进入「${seed.scope.label}」的对话，TA 的语气、口头禅和想法会从那段日子的日记里还原出来。`,
      confirmText: '去聊聊',
      cancelText: '先不去',
    });
    if (ok) goChat(seed);
  }

  function appendPrompt(prompt: string) {
    setContent((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${prompt}` : prompt));
  }

  return (
    <div className="write-grid">
      <section className="card editor-card">
        <header className="editor-head">
          <div>
            <div className="eyebrow">{date === today ? '今天' : '补记'}</div>
            <h2 className="display-title">{formatCnDate(date)}</h2>
            <p className="editor-sub">
              星期{weekday}
              {date === today ? ' · 此刻的你，正在成为以后的“过去的自己”' : ''}
            </p>
            {date !== today && (
              <p className="archive-hint">
                补记模式：{formatCnDate(date)} 的日记保存后会封存，不能再修改或重新分析。
              </p>
            )}
          </div>
          <label className="date-pill" title="切换日期（可以补写以前的日记）">
            <Icon name="calendar" size={15} />
            <input
              type="date"
              value={date}
              max={today}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </label>
        </header>

        <textarea
          className="diary-input"
          placeholder="今天过得怎么样？想到什么就写什么，不用管文笔……"
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            if (error) setError('');
          }}
          rows={11}
        />

        <div className="prompt-row">
          {WRITING_PROMPTS.map((p) => (
            <button key={p} type="button" className="prompt-chip" onClick={() => appendPrompt(p)} disabled={saving}>
              {p}
            </button>
          ))}
        </div>

        <div className="editor-divider" />

        <div className="field-label-row">
          <span className="field-label">此刻的心情</span>
          <span className="field-hint">可以自己标记（最多 3 个），也可以留空，保存后让 AI 来读</span>
        </div>
        <MoodChips selected={selected} onToggle={toggleEmotion} disabled={saving} />

        {error && <div className="form-error">{error}</div>}

        <div className="editor-actions">
          <span className="char-count">{content.trim().length} 字</span>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
            <Icon name="spark" size={16} />
            {saving ? '正在保存并分析情绪…' : '保存并分析情绪'}
          </button>
        </div>
      </section>

      <aside className="write-side">
        {savedEntry && (
          <section className="card result-card fade-in">
            <div className="result-head">
              <div className="eyebrow">
                <Icon name="spark" size={14} /> 刚刚写下的这一篇
              </div>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={() => setSavedEntry(null)}>
                <Icon name="close" size={15} />
              </button>
            </div>
            <p className="result-excerpt">
              {savedEntry.content.length > 86 ? savedEntry.content.slice(0, 86) + '…' : savedEntry.content}
            </p>
            <AnalysisBlock entry={savedEntry} />
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() =>
                handleGoChat({ scope: scopeForEntry(savedEntry), draft: `还记得 ${savedEntry.date} 那天吗？` })
              }
            >
              <Icon name="chat" size={15} />
              和这天的自己聊聊
            </button>
          </section>
        )}

        <section className="card onthisday-card">
          <div className="eyebrow">
            <Icon name="clock" size={14} />
            那年今日 · {formatMonthDay(date)}
          </div>
          {onThisDay.length > 0 ? (
            onThisDay.map((entry) => (
              <article key={entry.id} className="otd-item">
                <div className="otd-date">
                  {entry.date.slice(0, 4)} 年 · {yearsBetween(entry.date)} 年前
                </div>
                <p className="otd-text">{entry.content}</p>
                <div className="otd-foot">
                  <EntryEmotionTags entry={entry} small />
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      handleGoChat({ scope: scopeForEntry(entry), draft: `还记得 ${entry.date} 那天吗？` })
                    }
                  >
                    和那时候的自己聊聊 →
                  </button>
                </div>
              </article>
            ))
          ) : (
            <p className="muted">
              这一天还没有留下旧日记。
              <br />
              明年的今天，它会出现在这里。
            </p>
          )}
        </section>

        <section className="card tip-card">
          <div className="eyebrow">它是怎么工作的</div>
          {settings?.available ? (
            <p>
              已连接大模型「{settings.model}」。保存时 AI 会结合你过去的日记细读情绪，并写一段给此刻的你；进入「对话」后，它会根据那一年日记里的处境、在意的事和记忆自然回话（不会刻意模仿口头禅）。
            </p>
          ) : (
            <p>
              当前是离线模式：保存时用内置词典做本地情绪分析，对话由画像和原文拼出模拟回复。配置 API Key
              后，分析会更细腻，对话也会真正“像那时的你”。
              <button type="button" className="link-btn" onClick={goSettings}>
                去配置 →
              </button>
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}
