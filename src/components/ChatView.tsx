import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { api } from '../api';
import { formatTime } from '../emotions';
import type {
  ChatSeed,
  Conversation,
  ConversationSummary,
  Entry,
  Era,
  Persona,
  PublicSettings,
  Scope,
} from '../types';
import { Icon } from './ui';
import { useConfirm } from './Confirm';

const SUGGESTIONS = ['要不要换工作？', '我现在过得有点累', '后来的我，过得怎么样？', '你还记得那时候最在意的事吗？'];

function avatarText(scope: Scope | null): string {
  if (!scope) return '昔';
  const year = scope.start.slice(0, 4);
  if (scope.start === scope.end && year === String(new Date().getFullYear())) return '今';
  return year.slice(2, 4);
}

type Props = {
  seed: ChatSeed | null;
  entries: Entry[];
  settings: PublicSettings | null;
  goSettings: () => void;
  notify: (message: string) => void;
};

export default function ChatView({ seed, entries, settings, goSettings, notify }: Props) {
  const confirm = useConfirm();
  const [eras, setEras] = useState<Era[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [scope, setScope] = useState<Scope | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [personaLoading, setPersonaLoading] = useState(false);
  const [activeConvo, setActiveConvo] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState(seed?.draft ?? '');
  const [sending, setSending] = useState(false);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [loadingConvo, setLoadingConvo] = useState(false);
  const [error, setError] = useState('');

  const messagesRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef(0);
  const scopeRef = useRef<Scope | null>(null);
  const startedRef = useRef(false);

  async function openScope(next: Scope, opts: { fresh?: boolean; draft?: string } = {}) {
    const token = ++tokenRef.current;
    scopeRef.current = next;
    setScope(next);
    setError('');
    setPersona(null);
    setActiveConvo(null);
    setPendingUser(null);
    setDraft(opts.draft !== undefined ? opts.draft : '');
    setPersonaLoading(true);

    const personaTask = api
      .buildPersona({ start: next.start, end: next.end })
      .then((res) => {
        if (token === tokenRef.current) setPersona(res.persona);
      })
      .catch((e) => {
        if (token === tokenRef.current) setError((e as Error).message);
      })
      .finally(() => {
        if (token === tokenRef.current) setPersonaLoading(false);
      });

    if (!opts.fresh) {
      try {
        const list = await api.getConversations();
        if (token !== tokenRef.current) return;
        setConversations(list);
        const latest = list.find((c) => c.scope.start === next.start && c.scope.end === next.end);
        if (latest) {
          const detail = await api.getConversation(latest.id);
          if (token !== tokenRef.current) return;
          setActiveConvo(detail.conversation);
          setScope(detail.conversation.scope);
          scopeRef.current = detail.conversation.scope;
          if (detail.persona) {
            setPersona(detail.persona);
            setPersonaLoading(false);
          }
        }
      } catch {
        /* 历史对话加载失败时仍然可以开启新对话 */
      }
    }
    await personaTask;
  }

  useEffect(() => {
    let alive = true;
    api
      .getEras()
      .then((list) => {
        if (alive) setEras(list);
      })
      .catch(() => {
        /* 左侧列表加载失败不影响当前对话 */
      });
    api
      .getConversations()
      .then((list) => {
        if (alive) setConversations(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [entries]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (seed) {
      openScope(seed.scope, { fresh: true, draft: seed.draft ?? '' });
    } else if (entries.length) {
      api
        .getEras()
        .then((list) => {
          if (list.length && !scopeRef.current) {
            const first = list[0];
            openScope({ start: first.start, end: first.end, label: first.label });
          }
        })
        .catch(() => {});
    }
    // 仅在进入对话页时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const messages = activeConvo?.messages ?? [];

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeConvo?.messages.length, pendingUser, sending]);

  async function handleEraClick(era: Era) {
    if (sending) return;
    const ok = await confirm({
      title: `要和「${era.label}」对话吗？`,
      message: `会加载 ${era.label} 的人物画像和最近的对话。TA 的语气、口头禅和想法来自那段时间的 ${era.count} 篇日记。`,
      confirmText: '开始对话',
      cancelText: '先不换',
    });
    if (!ok) return;
    await openScope({ start: era.start, end: era.end, label: era.label });
  }

  async function newConversation() {
    if (sending) return;
    const ok = await confirm({
      title: '开启一段新对话？',
      message: '当前这段对话会保留在左侧「对话记录」里，随时可以点开；新对话会从第一句话重新开始。',
      confirmText: '开启新对话',
      cancelText: '不了',
    });
    if (!ok) return;
    tokenRef.current += 1;
    setActiveConvo(null);
    setPendingUser(null);
    setDraft('');
    setError('');
    setSending(false);
  }

  async function openConversation(id: string) {
    if (sending) return;
    const token = ++tokenRef.current;
    setLoadingConvo(true);
    setError('');
    try {
      const detail = await api.getConversation(id);
      if (token !== tokenRef.current) return;
      setActiveConvo(detail.conversation);
      setScope(detail.conversation.scope);
      scopeRef.current = detail.conversation.scope;
      setPendingUser(null);
      setDraft('');
      if (detail.persona) {
        setPersona(detail.persona);
        setPersonaLoading(false);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setLoadingConvo(false);
    }
  }

  async function deleteConvo(id: string) {
    const target = conversations.find((c) => c.id === id);
    const ok = await confirm({
      title: '删除这段对话？',
      message: `确定删除${target ? `「${target.title}」` : '这段对话'}吗？删除后无法恢复。`,
      confirmText: '删除对话',
      cancelText: '保留',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.deleteConversation(id);
      if (activeConvo?.id === id) {
        setActiveConvo(null);
        setPendingUser(null);
      }
      setConversations(await api.getConversations());
      notify('对话已删除');
    } catch (e) {
      notify((e as Error).message);
    }
  }

  async function handleSend(text?: string) {
    const content = (text ?? draft).trim();
    const currentScope = scopeRef.current;
    if (!content || sending || !currentScope) return;
    const targetLabel = activeConvo?.scope.label ?? currentScope.label;
    const ok = await confirm({
      title: `把这句话发给「${targetLabel}」吗？`,
      message: (
        <>
          <p>发送后，TA 会结合那时的日记来回复你。</p>
          <p className="modal-quote">“{content.length > 70 ? content.slice(0, 70) + '…' : content}”</p>
        </>
      ),
      confirmText: '发送',
      cancelText: '再改改',
    });
    if (!ok) return;
    setSending(true);
    setError('');
    setPendingUser(content);
    setDraft('');
    try {
      let convo = activeConvo;
      if (!convo) {
        const created = await api.createConversation({
          start: currentScope.start,
          end: currentScope.end,
          label: currentScope.label,
        });
        convo = created.conversation;
        setActiveConvo(convo);
        if (created.persona) setPersona(created.persona);
      }
      const res = await api.sendMessage(convo.id, content);
      setActiveConvo(res.conversation);
      if (res.persona) setPersona(res.persona);
      setPendingUser(null);
      try {
        setConversations(await api.getConversations());
      } catch {
        /* 列表刷新失败不影响当前对话 */
      }
    } catch (e) {
      setPendingUser(null);
      setDraft(content);
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      handleSend();
    }
  }

  const offline = settings ? !settings.available : false;
  const proto = persona?.profile;
  const scopeLabel = activeConvo?.scope.label ?? scope?.label ?? '';

  return (
    <div className="chat-layout">
      <aside className="chat-side">
        <section className="card side-card">
          <div className="eyebrow">召唤一个过去的自己</div>
          <div className="era-list">
            {eras.map((era) => {
              const active = scope?.start === era.start && scope?.end === era.end && !activeConvo;
              const scopeActive = scope?.start === era.start && scope?.end === era.end;
              return (
                <button
                  key={era.key}
                  type="button"
                  className={`era-item ${scopeActive ? 'active' : ''}`}
                  disabled={sending || loadingConvo}
                  onClick={() => handleEraClick(era)}
                >
                  <span className="era-seal">{era.yearsAgo === 0 ? '今' : era.key.slice(2, 4)}</span>
                  <span className="era-info">
                    <span className="era-label">{era.label}</span>
                    <span className="era-sub">
                      {era.yearsAgo === 0 ? '直到昨天' : `${era.yearsAgo} 年前`} · {era.count} 篇日记
                    </span>
                  </span>
                  <Icon name="chevronRight" size={15} className="era-arrow" />
                  {active && <span className="sr-only">当前</span>}
                </button>
              );
            })}
            {!eras.length && (
              <p className="muted small">
                还没有属于“过去”的日记。先去写几篇；等日子过去，这里就会出现一个过去的你。
              </p>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={newConversation} disabled={!scope || sending}>
            <Icon name="plus" size={14} /> 开启一段新对话
          </button>
          {scope && !eras.some((e) => e.start === scope.start && e.end === scope.end) && (
            <div className="current-scope">当前对话：{scope.label}</div>
          )}
        </section>

        {persona && proto && (
          <section className="card side-card persona-card fade-in">
            <div className="eyebrow persona-head">
              <span>那时的你 · 人物画像</span>
              <span className={`engine-tag ${persona.engine}`}>{persona.engine === 'llm' ? 'AI 画像' : '离线画像'}</span>
            </div>
            <h3 className="persona-nickname">{proto.nickname}</h3>
            <p className="persona-voice">{proto.voiceSummary}</p>
            {proto.recentLife && <p className="persona-life">{proto.recentLife}</p>}
            {proto.catchphrases.length > 0 && (
              <div className="persona-block">
                <div className="persona-label">当时的常用词（仅作了解，不会刻意模仿）</div>
                <div className="tag-row">
                  {proto.catchphrases.map((c) => (
                    <span className="catchphrase" key={c}>
                      “{c}”
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div className="persona-block">
              <div className="persona-label">那时相信的事</div>
              <ul className="persona-list">
                {proto.values.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </div>
            <div className="persona-block">
              <div className="persona-label">那时放不下的事</div>
              <ul className="persona-list worry">
                {proto.worries.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
            {proto.signatureQuotes.length > 0 && (
              <div className="persona-block">
                <div className="persona-label">那时的原话</div>
                {proto.signatureQuotes.map((q, i) => (
                  <blockquote className="persona-quote" key={i}>
                    “{q.text}”
                    {q.date && <cite>{q.date}</cite>}
                  </blockquote>
                ))}
              </div>
            )}
            {proto.note && <div className="analysis-note">{proto.note}</div>}
          </section>
        )}

        <section className="card side-card">
          <div className="eyebrow">对话记录</div>
          {conversations.length > 0 ? (
            <div className="convo-list">
              {conversations.map((c) => (
                <div
                  key={c.id}
                  className={`convo-item ${activeConvo?.id === c.id ? 'active' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openConversation(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') openConversation(c.id);
                  }}
                >
                  <div className="convo-main">
                    <div className="convo-title">{c.title}</div>
                    <div className="convo-meta">
                      {c.scope.label} · {c.messagesCount} 条
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    title="删除对话"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteConvo(c.id);
                    }}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">还没有对话。选一个时期的自己，问 TA 一个问题吧。</p>
          )}
        </section>
      </aside>

      <section className="card chat-panel">
        <header className="chat-head">
          <div>
            <div className="eyebrow">和过去的自己对话</div>
            <h2 className="chat-title">{scope ? scope.label : '先选一个过去的自己'}</h2>
          </div>
          <div className="chat-head-right">
            {personaLoading && <span className="muted small">正在还原那时的你…</span>}
            {!personaLoading && proto && <span className="chat-persona-name">{proto.nickname}</span>}
          </div>
        </header>

        {offline && scope && (
          <div className="offline-banner">
            <span>
              当前为 <b>离线模拟</b> 对话。配置 API Key 后，TA 会用那一年的语气真正与你聊天。
            </span>
            <button type="button" className="link-btn" onClick={goSettings}>
              去配置 →
            </button>
          </div>
        )}

        <div className="chat-messages" ref={messagesRef}>
          {!scope && !loadingConvo && (
            <div className="chat-empty">
              <div className="empty-seal">昔</div>
              <h3>选一个时期的自己</h3>
              <p>
                从左侧挑一个年份，或者先在「今天」写下几篇日记。AI 会把 TA 的口头禅、在意的事和说话方式还原出来，然后你就可以问 TA
                任何问题——比如“要不要换工作？”
              </p>
            </div>
          )}

          {scope && messages.length === 0 && !pendingUser && !sending && !loadingConvo && (
            <div className="chat-intro">
              <div className="chat-intro-seal">{avatarText(scope)}</div>
              <h3>{proto ? `${proto.nickname}，已经在对面了` : scopeLabel}</h3>
              <p>
                {proto
                  ? proto.voiceSummary
                  : personaLoading
                    ? '正在翻阅那时候的日记，还原 TA 的语气和想法…'
                    : '先问 TA 一个问题吧。'}
              </p>
              <div className="suggestion-grid">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="suggestion"
                    disabled={sending || personaLoading}
                    onClick={() => handleSend(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {scope &&
            messages.map((m) =>
              m.role === 'user' ? (
                <div className="msg msg-user" key={m.id}>
                  <div className="msg-bubble">{m.content}</div>
                  <div className="msg-time">{formatTime(m.createdAt)}</div>
                </div>
              ) : (
                <div className="msg msg-self" key={m.id}>
                  <div className="msg-avatar">{avatarText(activeConvo?.scope ?? scope)}</div>
                  <div className="msg-body">
                    <div className="msg-name">
                      {proto?.nickname || scopeLabel}
                      <span className="msg-year">{activeConvo?.scope.label ?? scopeLabel}</span>
                    </div>
                    <div className="msg-bubble">{m.content}</div>
                    <div className="msg-foot">
                      <span>{formatTime(m.createdAt)}</span>
                      {m.engine === 'llm' ? (
                        <span className="engine-tag llm">AI 出演</span>
                      ) : (
                        <span className="engine-tag local">离线模拟</span>
                      )}
                      {m.note && (
                        <span className="msg-note" title={m.note}>
                          AI 暂时没回应，已降级
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ),
            )}

          {pendingUser && (
            <div className="msg msg-user">
              <div className="msg-bubble">{pendingUser}</div>
              <div className="msg-time">发送中…</div>
            </div>
          )}

          {sending && (
            <div className="msg msg-self">
              <div className="msg-avatar">{avatarText(activeConvo?.scope ?? scope)}</div>
              <div className="msg-body">
                <div className="msg-name">{proto?.nickname || scopeLabel}</div>
                <div className="msg-bubble typing">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="msg-foot">
                  <span>正在翻那时候的日记…</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {error && <div className="chat-error">{error}</div>}

        <div className="chat-input-row">
          <textarea
            className="chat-input"
            rows={2}
            placeholder={scope ? `想对「${scopeLabel}」说什么？Enter 发送，Shift + Enter 换行` : '先从左侧选一个过去的自己'}
            value={draft}
            disabled={!scope || sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            type="button"
            className="btn btn-primary send-btn"
            disabled={sending || !scope || !draft.trim()}
            onClick={() => handleSend()}
          >
            <Icon name="send" size={16} />
            <span>发送</span>
          </button>
        </div>
      </section>
    </div>
  );
}
