import type {
  ConversationDetail,
  ConversationSummary,
  Entry,
  Era,
  Persona,
  PublicSettings,
  Scope,
  SendMessageResponse,
} from './types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
  } catch {
    throw new Error('连不上本地服务，请确认后端已启动');
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error || `请求失败（${res.status}）`;
    throw new Error(message);
  }
  return data as T;
}

export const api = {
  getEntries: () => request<Entry[]>('/api/entries'),
  createEntry: (payload: { date: string; content: string; manualEmotions: string[]; analyze?: boolean }) =>
    request<Entry>('/api/entries', { method: 'POST', body: JSON.stringify(payload) }),
  updateEntry: (
    id: string,
    payload: { date?: string; content?: string; manualEmotions?: string[]; reanalyze?: boolean; analyze?: boolean },
  ) => request<Entry>(`/api/entries/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  analyzeEntry: (id: string) => request<Entry>(`/api/entries/${id}/analyze`, { method: 'POST' }),
  deleteEntry: (id: string) => request<{ ok: boolean }>(`/api/entries/${id}`, { method: 'DELETE' }),
  onThisDay: (date: string) => request<Entry[]>(`/api/on-this-day?date=${encodeURIComponent(date)}`),

  getEras: () => request<Era[]>('/api/eras'),
  buildPersona: (payload: { start: string; end: string; force?: boolean }) =>
    request<{ persona: Persona }>('/api/personas', { method: 'POST', body: JSON.stringify(payload) }),

  getConversations: () => request<ConversationSummary[]>('/api/conversations'),
  createConversation: (payload: { start: string; end: string; label?: string }) =>
    request<{ conversation: ConversationDetail['conversation']; persona: Persona | null }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getConversation: (id: string) => request<ConversationDetail>(`/api/conversations/${id}`),
  sendMessage: (id: string, content: string) =>
    request<SendMessageResponse>(`/api/conversations/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  deleteConversation: (id: string) => request<{ ok: boolean }>(`/api/conversations/${id}`, { method: 'DELETE' }),

  getSettings: () => request<PublicSettings>('/api/settings'),
  saveSettings: (payload: {
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    clearKey?: boolean;
    disableThinking?: boolean;
  }) => request<PublicSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testSettings: (payload: { baseUrl?: string; model?: string; apiKey?: string; disableThinking?: boolean }) =>
    request<{ ok: boolean; model?: string; reply?: string; error?: string }>('/api/settings/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportData: () => request<unknown>('/api/export'),
  importData: (payload: unknown) =>
    request<{ importedEntries: number; importedConversations: number; totalEntries: number }>('/api/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  loadDemo: () => request<{ added: number; totalEntries: number }>('/api/demo', { method: 'POST' }),
  clearData: () => request<{ ok: boolean }>('/api/data', { method: 'DELETE' }),
};

export function scopeForEntry(entry: Entry): Scope {
  const year = entry.date.slice(0, 4);
  const nowYear = new Date().getFullYear();
  if (Number(year) < nowYear) {
    return { start: `${year}-01-01`, end: `${year}-12-31`, label: `${year} 年的你` };
  }
  return { start: entry.date, end: entry.date, label: `${entry.date} 的你` };
}
