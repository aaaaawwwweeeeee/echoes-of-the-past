import { useMemo, useState } from 'react';
import { api, scopeForEntry } from '../api';
import { effectiveMood, EMOTIONS, emotionColor, formatCnDate, moodWord, todayLocal, yearsBetween } from '../emotions';
import type { ChatSeed, Entry } from '../types';
import AnalysisBlock from './AnalysisBlock';
import { useConfirm } from './Confirm';
import { EmotionTag, Icon } from './ui';

type Props = {
  entries: Entry[];
  goChat: (seed: ChatSeed) => void;
  goWrite: () => void;
  goSettings: () => void;
  onAnalyzed: (entry: Entry) => void;
  onDeleted: (id: string) => void;
  notify: (message: string) => void;
};

function topEmotionLabel(entry: Entry): string {
  return entry.aiAnalysis?.emotions[0]?.label || entry.manualEmotions[0] || '平静';
}

function MoodChart({ entries }: { entries: Entry[] }) {
  const points = useMemo(
    () =>
      entries
        .filter((e) => effectiveMood(e) !== null)
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
        .map((e) => {
          const label = topEmotionLabel(e);
          return { date: e.date, score: effectiveMood(e) as number, label, color: emotionColor(label) };
        }),
    [entries],
  );

  if (!points.length) {
    return <div className="chart-empty">写下第一篇日记后，这里会出现你的心情曲线。</div>;
  }

  const W = 760;
  const H = 210;
  const padL = 36;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const n = points.length;
  const x = (i: number) =>
    n === 1 ? padL + (W - padL - padR) / 2 : padL + (i / (n - 1)) * (W - padL - padR);
  const y = (score: number) => padT + (1 - score / 100) * (H - padT - padB);

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ');
  const area = `${line} L${x(n - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`;

  const yearTicks: { x: number; label: string }[] = [];
  points.forEach((p, i) => {
    const year = p.date.slice(0, 4);
    if (i === 0 || points[i - 1].date.slice(0, 4) !== year) {
      yearTicks.push({ x: x(i), label: year });
    }
  });

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="mood-chart" role="img" aria-label="心情曲线">
        <defs>
          <linearGradient id="moodFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#c25e3c" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#c25e3c" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[25, 50, 75].map((v) => (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="#e3d7c2" strokeDasharray="3 6" />
            <text x={padL - 8} y={y(v) + 4} textAnchor="end" className="chart-tick">
              {v}
            </text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="#d4c6ad" />
        <path d={area} fill="url(#moodFill)" />
        <path d={line} fill="none" stroke="#c25e3c" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.8" />
        {points.map((p, i) => (
          <circle key={`${p.date}-${i}`} cx={x(i)} cy={y(p.score)} r={n > 30 ? 3 : 4.2} fill={p.color} stroke="#fbf7ee" strokeWidth="2">
            <title>{`${p.date} · 心情 ${p.score} · ${p.label}`}</title>
          </circle>
        ))}
        {yearTicks.map((t) => (
          <text
            key={t.label}
            x={t.x}
            y={H - 8}
            textAnchor={t.x > W - 46 ? 'end' : 'start'}
            className="chart-tick year"
          >
            {t.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function TimelineView({
  entries,
  goChat,
  goWrite,
  goSettings,
  onAnalyzed,
  onDeleted,
  notify,
}: Props) {
  const confirm = useConfirm();
  const today = todayLocal();
  const [query, setQuery] = useState('');
  const [emotionFilter, setEmotionFilter] = useState<string | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const presentEmotions = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      e.manualEmotions.forEach((l) => set.add(l));
      e.aiAnalysis?.emotions.forEach((x) => set.add(x.label));
    }
    return EMOTIONS.map((e) => e.label).filter((l) => set.has(l));
  }, [entries]);

  const stats = useMemo(() => {
    const days = new Set(entries.map((e) => e.date)).size;
    const moods = entries.map(effectiveMood).filter((v): v is number => v !== null);
    const avg = moods.length ? Math.round(moods.reduce((a, b) => a + b, 0) / moods.length) : null;
    const counter = new Map<string, number>();
    for (const e of entries) {
      const label = topEmotionLabel(e);
      counter.set(label, (counter.get(label) || 0) + 1);
    }
    let top: string | null = null;
    let topCount = 0;
    counter.forEach((count, label) => {
      if (count > topCount) {
        top = label;
        topCount = count;
      }
    });
    return { total: entries.length, days, avg, top: top as string | null };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (emotionFilter) {
          const labels = [...e.manualEmotions, ...(e.aiAnalysis?.emotions || []).map((x) => x.label)];
          if (!labels.includes(emotionFilter)) return false;
        }
        if (!q) return true;
        const haystack = [e.content, e.date, e.aiAnalysis?.summary || '', ...(e.aiAnalysis?.keywords || [])]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [entries, query, emotionFilter]);

  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of filtered) {
      const key = e.date.slice(0, 7);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return [...map.entries()];
  }, [filtered]);

  async function handleGoChat(entry: Entry) {
    const scope = scopeForEntry(entry);
    const ok = await confirm({
      title: '去和那时的自己聊聊？',
      message: `将进入「${scope.label}」的对话。TA 的口头禅、在意的事和说话方式会从那段日子的日记里还原出来。`,
      confirmText: '去聊聊',
      cancelText: '先不去',
    });
    if (ok) goChat({ scope, draft: `还记得 ${entry.date} 那天吗？` });
  }

  async function handleAnalyze(entry: Entry) {
    if (entry.date !== today) {
      notify('过去的日记已经封存，不能再重新分析');
      return;
    }
    const ok = await confirm({
      title: '重新分析这篇日记的情绪？',
      message:
        '将重新读取这篇今天的日记，并覆盖现有的情绪标签、心情分、“给此刻的你”和“记忆里的回声”。确认重新分析吗？',
      confirmText: '重新分析',
      cancelText: '取消',
    });
    if (!ok) return;
    setAnalyzingId(entry.id);
    try {
      const updated = await api.analyzeEntry(entry.id);
      onAnalyzed(updated);
      notify(
        updated.aiAnalysis?.engine === 'llm'
          ? 'AI 已重新读过这篇日记'
          : '已用本地分析更新了情绪',
      );
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setAnalyzingId(null);
    }
  }

  async function handleDelete(entry: Entry) {
    const ok = await confirm({
      title: '删除这篇日记？',
      message: `确定删除 ${formatCnDate(entry.date)} 的这篇日记吗？删除后无法恢复。`,
      confirmText: '确认删除',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.deleteEntry(entry.id);
      onDeleted(entry.id);
      notify('已删除这篇日记');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  if (!entries.length) {
    return (
      <section className="card empty-card">
        <div className="empty-seal">记</div>
        <h2 className="display-title">还没有日记</h2>
        <p className="muted">
          先写下第一篇，或者载入一组跨越 2023–2025 年的示例日记，看看“和过去的自己对话”是什么感觉。
        </p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={goWrite}>
            <Icon name="pen" size={15} /> 去写第一篇
          </button>
          <button type="button" className="btn btn-ghost" onClick={goSettings}>
            到设置里载入示例
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="timeline">
      <div className="stat-grid">
        <div className="card stat-card">
          <div className="stat-label">日记总数</div>
          <div className="stat-value">
            {stats.total}
            <small>篇</small>
          </div>
          <div className="stat-sub">跨 {stats.days} 个日子</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">平均心情</div>
          <div className="stat-value">
            {stats.avg ?? '—'}
            {stats.avg !== null && <small>/100</small>}
          </div>
          <div className="stat-sub">{moodWord(stats.avg)}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">最常出现的情绪</div>
          <div className="stat-value emotion-value" style={{ color: stats.top ? emotionColor(stats.top) : undefined }}>
            {stats.top || '—'}
          </div>
          <div className="stat-sub">{stats.top ? '按每篇的主情绪统计' : '还没有情绪记录'}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">时间跨度</div>
          <div className="stat-value">
            {yearsBetween(entries[entries.length - 1].date)}
            <small>年</small>
          </div>
          <div className="stat-sub">
            {entries[entries.length - 1].date} 至今
          </div>
        </div>
      </div>

      <section className="card chart-card">
        <div className="chart-head">
          <div>
            <div className="eyebrow">心情曲线</div>
            <h3 className="card-title">每一篇日记留下的心情刻度</h3>
          </div>
          <span className="chart-legend">
            <i /> 综合心情分（0–100）
          </span>
        </div>
        <MoodChart entries={entries} />
      </section>

      <div className="timeline-toolbar">
        <div className="search-box">
          <Icon name="book" size={15} />
          <input
            type="search"
            placeholder="搜索日记内容、关键词、日期…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="mood-chips sm filter-chips">
          <button
            type="button"
            className={`mood-chip ${emotionFilter === null ? 'active plain' : ''}`}
            onClick={() => setEmotionFilter(null)}
          >
            全部
          </button>
          {presentEmotions.map((label) => {
            const active = emotionFilter === label;
            const color = emotionColor(label);
            return (
              <button
                key={label}
                type="button"
                className={`mood-chip ${active ? 'active' : ''}`}
                style={active ? { background: color, borderColor: color, color: '#fffdf8' } : undefined}
                onClick={() => setEmotionFilter(active ? null : label)}
              >
                <span className="mood-dot" style={{ background: active ? '#fffdf8' : color }} />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card list-empty">
          <p className="muted">没有符合条件的日记，换个关键词或情绪试试。</p>
        </div>
      ) : (
        groups.map(([month, list]) => (
          <section key={month} className="month-group">
            <h3 className="month-title">
              <span>{month.slice(0, 4)} 年</span>
              {Number(month.slice(5, 7))} 月
              <em>{list.length} 篇</em>
            </h3>
            {list.map((entry) => (
              <article key={entry.id} className="card entry-card">
                <div className="entry-date">
                  <div className="entry-day">{Number(entry.date.slice(8, 10))}</div>
                  <div className="entry-ym">{entry.date.slice(0, 7).replace('-', '.')}</div>
                </div>
                <div className="entry-main">
                  <div className="entry-meta">
                    {entry.demo && <span className="demo-tag">示例</span>}
                    <EmotionTag label={topEmotionLabel(entry)} small />
                    {yearsBetween(entry.date) > 0 && <span className="entry-ago">{yearsBetween(entry.date)} 年前</span>}
                  </div>
                  <p className="entry-content">{entry.content}</p>
                  <AnalysisBlock entry={entry} />
                  <div className="entry-actions">
                    <button type="button" className="link-btn" onClick={() => handleGoChat(entry)}>
                      <Icon name="chat" size={14} />
                      和那时的自己聊聊
                    </button>
                    {entry.date === today ? (
                      <button
                        type="button"
                        className="link-btn"
                        disabled={analyzingId === entry.id}
                        onClick={() => handleAnalyze(entry)}
                      >
                        <Icon name="refresh" size={14} />
                        {analyzingId === entry.id ? '正在细读…' : '重新分析情绪'}
                      </button>
                    ) : (
                      <span className="locked-tag" title="过去的日记只能回看和对话，不能修改或重新分析">
                        <Icon name="shield" size={13} />
                        已封存 · 不可修改或重新分析
                      </span>
                    )}
                    <button type="button" className="link-btn danger" onClick={() => handleDelete(entry)}>
                      <Icon name="trash" size={14} />
                      删除
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
