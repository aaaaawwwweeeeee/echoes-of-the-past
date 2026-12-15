import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  readDb,
  writeDb,
  readSettings,
  writeSettings,
  DEFAULT_SETTINGS,
  publicSettings,
  effectiveSettings,
  llmAvailable,
  isLocalUrl,
  DATA_DIR,
  DB_PATH,
} from './store.js';
import { chatCompletion, LLMError } from './llm.js';
import { analyzeEntryContent, cleanManualEmotions, localAnalyze, selectMemories } from './analyze.js';
import { ensurePersona, listEras, entriesInScope, todayLocal } from './persona.js';
import { generateReply } from './chat.js';
import { buildDemoEntries } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

/** 读取项目根目录下的 .env（如果存在）；不覆盖已设置的环境变量 */
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && (!(key in process.env) || process.env[key] === '')) process.env[key] = value;
    }
  } catch {
    /* .env 格式错误时忽略，不影响启动 */
  }
}

loadEnvFile();

const PORT = Number(process.env.PORT) || 8787;
const ALLOW_REMOTE = process.env.ALLOW_REMOTE === '1';
const HOST = process.env.HOST || (ALLOW_REMOTE ? '0.0.0.0' : '127.0.0.1');
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function openBrowser(url) {
  try {
    let cmd;
    let args;
    if (process.platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* 打不开浏览器不影响服务运行 */
  }
}

const app = express();

// 隐私保护：默认只服务本机。拒绝 Host 不是 localhost/127.0.0.1 的请求（防 DNS rebinding），
// 以及来自外部网页的跨站请求（检查 Origin）。如确需局域网访问，请显式设置 ALLOW_REMOTE=1。
app.use('/api', (req, res, next) => {
  if (ALLOW_REMOTE) return next();
  const hostHeader = String(req.headers.host || '').toLowerCase();
  const hostname = hostHeader.replace(/:\d+$/, '');
  if (hostname && !LOOPBACK_HOSTS.has(hostname)) {
    return res.status(403).json({ error: '仅允许从本机访问 API。如需局域网访问请设置环境变量 ALLOW_REMOTE=1（注意安全风险）' });
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      const u = new URL(origin);
      if (!LOOPBACK_HOSTS.has(u.hostname.toLowerCase())) {
        return res.status(403).json({ error: '仅允许本机页面访问 API' });
      }
    } catch {
      return res.status(403).json({ error: '非法的请求来源' });
    }
  }
  return next();
});

app.use(express.json({ limit: '4mb' }));

const ah = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((err) => {
    const status = err.status || 500;
    if (status >= 500) console.error('[server error]', err);
    res.status(status).json({ error: err.message || '服务器开小差了' });
  });
};

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function notFound(message = '没有找到对应的记录') {
  const err = new Error(message);
  err.status = 404;
  return err;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function publicPersona(persona) {
  if (!persona) return null;
  return {
    key: persona.key,
    scope: persona.scope,
    profile: persona.profile,
    engine: persona.engine,
    entryCount: persona.entryCount,
    builtAt: persona.builtAt,
  };
}

/* ---------------- entries ---------------- */

app.get(
  '/api/entries',
  ah(async (_req, res) => {
    const db = readDb();
    const entries = [...db.entries].sort(
      (a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)),
    );
    res.json(entries);
  }),
);

app.post(
  '/api/entries',
  ah(async (req, res) => {
    const { date, content, manualEmotions = [], analyze = true } = req.body || {};
    if (!DATE_RE.test(String(date || ''))) throw badRequest('请选择有效的日期');
    const text = String(content || '').trim();
    if (!text) throw badRequest('日记内容不能为空');
    if (text.length > 20000) throw badRequest('日记太长了，请控制在 20000 字以内');

    const db = readDb();
    const now = new Date().toISOString();
    const entry = {
      id: crypto.randomUUID(),
      date,
      content: text,
      manualEmotions: cleanManualEmotions(manualEmotions),
      createdAt: now,
      updatedAt: now,
    };
    if (analyze) {
      entry.aiAnalysis = await analyzeEntryContent({
        content: text,
        manualEmotions: entry.manualEmotions,
        date,
        memories: selectMemories(db.entries, { date, content: text }),
      });
    }
    db.entries.push(entry);
    writeDb(db);
    res.status(201).json(entry);
  }),
);

app.put(
  '/api/entries/:id',
  ah(async (req, res) => {
    const db = readDb();
    const entry = db.entries.find((e) => e.id === req.params.id);
    if (!entry) throw notFound('这篇日记不存在');
    if (entry.date !== todayLocal()) {
      const err = new Error('只有今天的日记可以修改；过去的日记已经封存，只能回看和对话');
      err.status = 403;
      throw err;
    }
    const body = req.body || {};
    const nextContent = body.content !== undefined ? String(body.content).trim() : entry.content;
    if (!nextContent) throw badRequest('日记内容不能为空');
    if (nextContent.length > 20000) throw badRequest('日记太长了，请控制在 20000 字以内');
    const nextDate = body.date !== undefined ? String(body.date) : entry.date;
    if (!DATE_RE.test(nextDate)) throw badRequest('请选择有效的日期');
    const nextManual =
      body.manualEmotions !== undefined ? cleanManualEmotions(body.manualEmotions) : entry.manualEmotions;

    const contentChanged = nextContent !== entry.content;
    entry.content = nextContent;
    entry.date = nextDate;
    entry.manualEmotions = nextManual;
    if ((contentChanged || body.reanalyze) && body.analyze !== false) {
      entry.aiAnalysis = await analyzeEntryContent({
        content: entry.content,
        manualEmotions: entry.manualEmotions,
        date: entry.date,
        memories: selectMemories(db.entries, {
          date: entry.date,
          excludeId: entry.id,
          content: entry.content,
          createdAt: entry.createdAt,
        }),
      });
    }
    entry.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json(entry);
  }),
);

app.post(
  '/api/entries/:id/analyze',
  ah(async (req, res) => {
    const db = readDb();
    const entry = db.entries.find((e) => e.id === req.params.id);
    if (!entry) throw notFound('这篇日记不存在');
    if (entry.date !== todayLocal()) {
      const err = new Error('过去的日记不能再重新分析；只有今天的日记可以重新分析');
      err.status = 403;
      throw err;
    }
    entry.aiAnalysis = await analyzeEntryContent({
      content: entry.content,
      manualEmotions: entry.manualEmotions,
      date: entry.date,
      memories: selectMemories(db.entries, {
        date: entry.date,
        excludeId: entry.id,
        content: entry.content,
        createdAt: entry.createdAt,
      }),
    });
    entry.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json(entry);
  }),
);

app.delete(
  '/api/entries/:id',
  ah(async (req, res) => {
    const db = readDb();
    const idx = db.entries.findIndex((e) => e.id === req.params.id);
    if (idx === -1) throw notFound('这篇日记不存在');
    db.entries.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true });
  }),
);

app.get(
  '/api/on-this-day',
  ah(async (req, res) => {
    const dateParam = DATE_RE.test(String(req.query.date || '')) ? String(req.query.date) : todayLocal();
    const md = dateParam.slice(5);
    const year = Number(dateParam.slice(0, 4));
    const db = readDb();
    const list = db.entries
      .filter((e) => e.date.slice(5) === md && Number(e.date.slice(0, 4)) < year)
      .sort((a, b) => b.date.localeCompare(a.date));
    res.json(list);
  }),
);

/* ---------------- eras & personas ---------------- */

app.get(
  '/api/eras',
  ah(async (_req, res) => {
    res.json(listEras(readDb()));
  }),
);

app.post(
  '/api/personas',
  ah(async (req, res) => {
    const { start, end, force = false } = req.body || {};
    if (!DATE_RE.test(String(start || '')) || !DATE_RE.test(String(end || ''))) {
      throw badRequest('时间范围不合法');
    }
    if (start > end) throw badRequest('开始日期不能晚于结束日期');
    const db = readDb();
    const persona = await ensurePersona(db, { start, end, force: Boolean(force) });
    writeDb(db);
    res.json({ persona: publicPersona(persona) });
  }),
);

/* ---------------- conversations ---------------- */

function defaultScopeLabel(scope) {
  const startYear = scope.start.slice(0, 4);
  const endYear = scope.end.slice(0, 4);
  if (scope.start === scope.end) return `${scope.start} 的你`;
  if (startYear === endYear) return `${startYear} 年的你`;
  return `${scope.start} 至 ${scope.end} 的你`;
}

app.get(
  '/api/conversations',
  ah(async (_req, res) => {
    const db = readDb();
    const list = [...db.conversations]
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map((c) => {
        const last = c.messages?.[c.messages.length - 1];
        return {
          id: c.id,
          title: c.title,
          scope: c.scope,
          messagesCount: c.messages?.length || 0,
          lastMessage: last ? String(last.content).slice(0, 46) : '',
          updatedAt: c.updatedAt,
        };
      });
    res.json(list);
  }),
);

app.post(
  '/api/conversations',
  ah(async (req, res) => {
    const { start, end, label, title } = req.body || {};
    if (!DATE_RE.test(String(start || '')) || !DATE_RE.test(String(end || ''))) {
      throw badRequest('时间范围不合法');
    }
    if (start > end) throw badRequest('开始日期不能晚于结束日期');
    const db = readDb();
    const entries = entriesInScope(db, start, end);
    if (!entries.length) throw badRequest('这段时间里还没有日记');
    const persona = await ensurePersona(db, { start, end });
    const scopeLabel = (typeof label === 'string' && label.trim()) || defaultScopeLabel({ start, end });
    const now = new Date().toISOString();
    const convo = {
      id: crypto.randomUUID(),
      title: (typeof title === 'string' && title.trim()) || `和${scopeLabel}的对话`,
      scope: { start, end, label: scopeLabel },
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.push(convo);
    writeDb(db);
    res.status(201).json({
      conversation: convo,
      persona: publicPersona(persona),
    });
  }),
);

app.get(
  '/api/conversations/:id',
  ah(async (req, res) => {
    const db = readDb();
    const convo = db.conversations.find((c) => c.id === req.params.id);
    if (!convo) throw notFound('对话不存在');
    let persona = null;
    try {
      if (entriesInScope(db, convo.scope.start, convo.scope.end).length) {
        persona = await ensurePersona(db, { start: convo.scope.start, end: convo.scope.end });
        writeDb(db);
      }
    } catch {
      persona = null;
    }
    res.json({ conversation: convo, persona: publicPersona(persona) });
  }),
);

app.post(
  '/api/conversations/:id/messages',
  ah(async (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (!content) throw badRequest('说点什么吧');
    if (content.length > 2000) throw badRequest('一次说得太长了，请控制在 2000 字以内');

    const db = readDb();
    const convo = db.conversations.find((c) => c.id === req.params.id);
    if (!convo) throw notFound('对话不存在');

    const entries = entriesInScope(db, convo.scope.start, convo.scope.end);
    if (!entries.length) throw badRequest('这段时间里的日记已经不在了，换一个时期的自己聊聊吧');

    const now = new Date().toISOString();
    const userMsg = { id: crypto.randomUUID(), role: 'user', content, createdAt: now };
    convo.messages.push(userMsg);

    const persona = await ensurePersona(db, { start: convo.scope.start, end: convo.scope.end });
    const currentYear = Number(todayLocal().slice(0, 4));
    const yearsAgo = Math.max(0, currentYear - Number(convo.scope.start.slice(0, 4)));

    const reply = await generateReply({
      persona,
      entries,
      scope: convo.scope,
      messages: convo.messages,
      yearsAgo,
    });

    const selfMsg = {
      id: crypto.randomUUID(),
      role: 'self',
      content: reply.content,
      createdAt: new Date().toISOString(),
      engine: reply.engine,
    };
    if (reply.note) selfMsg.note = reply.note;
    convo.messages.push(selfMsg);

    const userCount = convo.messages.filter((m) => m.role === 'user').length;
    if (userCount === 1) {
      convo.title = content.length > 18 ? content.slice(0, 18) + '…' : content;
    }
    convo.updatedAt = new Date().toISOString();
    writeDb(db);

    res.json({
      conversation: convo,
      persona: publicPersona(persona),
      reply: selfMsg,
    });
  }),
);

app.delete(
  '/api/conversations/:id',
  ah(async (req, res) => {
    const db = readDb();
    const idx = db.conversations.findIndex((c) => c.id === req.params.id);
    if (idx === -1) throw notFound('对话不存在');
    db.conversations.splice(idx, 1);
    writeDb(db);
    res.json({ ok: true });
  }),
);

/* ---------------- settings ---------------- */

app.get(
  '/api/settings',
  ah(async (_req, res) => {
    res.json(publicSettings());
  }),
);

app.put(
  '/api/settings',
  ah(async (req, res) => {
    const body = req.body || {};
    const next = { ...readSettings() };
    if (body.baseUrl !== undefined) {
      const url = String(body.baseUrl).trim().replace(/\/+$/, '');
      if (url && !/^https?:\/\//i.test(url)) throw badRequest('Base URL 需要以 http:// 或 https:// 开头');
      next.baseUrl = url || DEFAULT_SETTINGS.baseUrl;
    }
    if (body.model !== undefined) {
      next.model = String(body.model).trim() || DEFAULT_SETTINGS.model;
    }
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      next.apiKey = body.apiKey.trim();
    }
    if (typeof body.disableThinking === 'boolean') {
      next.disableThinking = body.disableThinking;
    }
    if (body.clearKey) next.apiKey = '';
    writeSettings(next);
    res.json(publicSettings());
  }),
);

app.post(
  '/api/settings/test',
  ah(async (req, res) => {
    const body = req.body || {};
    const cfg = effectiveSettings();
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
      cfg.baseUrl = body.baseUrl.trim().replace(/\/+$/, '');
    }
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) cfg.apiKey = body.apiKey.trim();
    if (typeof body.model === 'string' && body.model.trim()) cfg.model = body.model.trim();
    if (typeof body.disableThinking === 'boolean') cfg.disableThinking = body.disableThinking;
    if (!/^https?:\/\//i.test(cfg.baseUrl)) {
      return res.status(400).json({ ok: false, error: 'Base URL 需要以 http:// 或 https:// 开头' });
    }
    if (!cfg.apiKey && !isLocalUrl(cfg.baseUrl)) {
      return res.status(400).json({ ok: false, error: '请先填写 API Key（本地 Ollama 无需填写）' });
    }
    try {
      const reply = await chatCompletion(
        [{ role: 'user', content: '请只回复两个字：在的' }],
        { cfg, temperature: 0, maxTokens: 64, timeoutMs: 30000 },
      );
      res.json({ ok: true, model: cfg.model, reply: String(reply).trim().slice(0, 40) });
    } catch (e) {
      res.json({ ok: false, error: e instanceof LLMError ? e.message : `连接失败：${e.message}` });
    }
  }),
);

/* ---------------- data ---------------- */

app.get(
  '/api/export',
  ah(async (_req, res) => {
    const db = readDb();
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      entries: db.entries,
      conversations: db.conversations,
    };
    res.setHeader('Content-Disposition', 'attachment; filename="past-self-export.json"');
    res.json(payload);
  }),
);

function normalizeImportedEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = String(raw.date || '');
  const content = String(raw.content || '').trim();
  if (!DATE_RE.test(date) || !content) return null;
  const manualEmotions = cleanManualEmotions(raw.manualEmotions);
  const now = new Date().toISOString();
  const entry = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    date,
    content: content.slice(0, 20000),
    manualEmotions,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
  };
  if (raw.aiAnalysis && Array.isArray(raw.aiAnalysis.emotions) && raw.aiAnalysis.emotions.length) {
    entry.aiAnalysis = raw.aiAnalysis;
  } else {
    entry.aiAnalysis = localAnalyze(entry.content, manualEmotions, date);
  }
  return entry;
}

app.post(
  '/api/import',
  ah(async (req, res) => {
    const body = req.body;
    const rawEntries = Array.isArray(body) ? body : Array.isArray(body?.entries) ? body.entries : [];
    const rawConvos = Array.isArray(body?.conversations) ? body.conversations : [];
    const db = readDb();

    const existingIds = new Set(db.entries.map((e) => e.id));
    let importedEntries = 0;
    for (const raw of rawEntries) {
      const entry = normalizeImportedEntry(raw);
      if (!entry) continue;
      if (existingIds.has(entry.id)) entry.id = crypto.randomUUID();
      existingIds.add(entry.id);
      db.entries.push(entry);
      importedEntries += 1;
    }
    if (!importedEntries && !rawConvos.length) throw badRequest('没有找到可导入的有效日记数据');

    const existingConvos = new Set(db.conversations.map((c) => c.id));
    let importedConversations = 0;
    for (const raw of rawConvos) {
      if (!raw || !raw.scope || !Array.isArray(raw.messages)) continue;
      const convo = {
        id: typeof raw.id === 'string' && !existingConvos.has(raw.id) ? raw.id : crypto.randomUUID(),
        title: String(raw.title || '导入的对话').slice(0, 60),
        scope: {
          start: String(raw.scope.start || ''),
          end: String(raw.scope.end || ''),
          label: String(raw.scope.label || ''),
        },
        messages: raw.messages.filter(
          (m) => m && (m.role === 'user' || m.role === 'self') && typeof m.content === 'string',
        ),
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || new Date().toISOString(),
      };
      existingConvos.add(convo.id);
      db.conversations.push(convo);
      importedConversations += 1;
    }
    db.seeded = true;
    writeDb(db);
    res.json({ importedEntries, importedConversations, totalEntries: db.entries.length });
  }),
);

app.post(
  '/api/demo',
  ah(async (_req, res) => {
    const db = readDb();
    const existing = new Set(db.entries.map((e) => e.id));
    const demo = buildDemoEntries().filter((e) => !existing.has(e.id));
    db.entries.push(...demo);
    db.seeded = true;
    writeDb(db);
    res.json({ added: demo.length, totalEntries: db.entries.length });
  }),
);

app.delete(
  '/api/data',
  ah(async (_req, res) => {
    writeDb({ entries: [], conversations: [], personas: {}, seeded: true });
    res.json({ ok: true });
  }),
);

/* ---------------- static frontend ---------------- */

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .send('前端尚未构建：请运行 npm run build 后重新启动，或使用 npm run dev 同时启动前后端。');
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

/* ---------------- bootstrap ---------------- */

const initialDb = readDb();
let dbDirty = false;
if (!initialDb.seeded && initialDb.entries.length === 0) {
  initialDb.entries = buildDemoEntries();
  initialDb.seeded = true;
  dbDirty = true;
  console.log('首次启动：已载入一组跨越 2023–2025 年的示例日记，请在「设置」中清空。');
}
// 旧数据补全：为缺少 comfort / insight 的本地分析日记重新生成一次（AI 分析的结果保持不动）
for (const entry of initialDb.entries) {
  if (entry.aiAnalysis && entry.aiAnalysis.engine === 'local' && typeof entry.aiAnalysis.comfort !== 'string') {
    entry.aiAnalysis = localAnalyze(
      entry.content,
      entry.manualEmotions,
      entry.date,
      selectMemories(initialDb.entries, {
        date: entry.date,
        excludeId: entry.id,
        content: entry.content,
        createdAt: entry.createdAt,
      }),
    );
    dbDirty = true;
  }
}
if (dbDirty) writeDb(initialDb);

app.listen(PORT, HOST, () => {
  const shownHost = HOST === '127.0.0.1' ? 'localhost' : HOST;
  console.log(`某年今日的你 服务已启动：http://${shownHost}:${PORT}`);
  console.log(`监听地址：${HOST}${ALLOW_REMOTE ? '（ALLOW_REMOTE=1：允许局域网访问，请确认网络环境可信）' : '（仅本机可访问，已开启来源校验）'}`);
  console.log(`数据库：${DB_PATH}（SQLite）`);
  console.log(`配置目录：${DATA_DIR}`);
  console.log(`大模型状态：${llmAvailable() ? '已配置（AI 模式）' : '未配置（离线模拟模式，可在设置中配置）'}`);
  if (process.env.OPEN_BROWSER === '1') openBrowser(`http://localhost:${PORT}`);
});
