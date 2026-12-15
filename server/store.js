import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'past-self.db');
const LEGACY_DB_FILE = path.join(DATA_DIR, 'db.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const DEFAULT_SETTINGS = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  disableThinking: true,
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  content TEXT NOT NULL,
  manual_emotions TEXT NOT NULL DEFAULT '[]',
  ai_analysis TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(date);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  scope_start TEXT NOT NULL,
  scope_end TEXT NOT NULL,
  scope_label TEXT NOT NULL,
  messages TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversations_updated ON conversations(updated_at);

CREATE TABLE IF NOT EXISTS personas (
  key TEXT PRIMARY KEY,
  scope_start TEXT NOT NULL,
  scope_end TEXT NOT NULL,
  profile TEXT NOT NULL,
  engine TEXT NOT NULL,
  signature TEXT NOT NULL,
  entry_count INTEGER NOT NULL DEFAULT 0,
  built_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

/* ---------------- SQLite connection & legacy migration ---------------- */

let conn = null;

function getConn() {
  if (conn) return conn;
  ensureDir();
  conn = new DatabaseSync(DB_PATH);
  conn.exec(SCHEMA_SQL);
  migrateLegacyJson(conn);
  return conn;
}

function parseJson(text, fallback) {
  if (text === null || text === undefined) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function rowToEntry(row) {
  const entry = {
    id: row.id,
    date: row.date,
    content: row.content,
    manualEmotions: parseJson(row.manual_emotions, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  const analysis = parseJson(row.ai_analysis, null);
  if (analysis) entry.aiAnalysis = analysis;
  if (row.demo) entry.demo = true;
  return entry;
}

function rowToConversation(row) {
  return {
    id: row.id,
    title: row.title,
    scope: { start: row.scope_start, end: row.scope_end, label: row.scope_label },
    messages: parseJson(row.messages, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToPersona(row) {
  return {
    key: row.key,
    scope: { start: row.scope_start, end: row.scope_end },
    profile: parseJson(row.profile, {}),
    engine: row.engine,
    signature: row.signature,
    entryCount: row.entry_count,
    builtAt: row.built_at,
  };
}

function syncDbToConn(c, db) {
  const now = new Date().toISOString();

  // entries
  const upsertEntry = c.prepare(
    `INSERT INTO entries (id, date, content, manual_emotions, ai_analysis, created_at, updated_at, demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       date = excluded.date,
       content = excluded.content,
       manual_emotions = excluded.manual_emotions,
       ai_analysis = excluded.ai_analysis,
       created_at = excluded.created_at,
       updated_at = excluded.updated_at,
       demo = excluded.demo`,
  );
  const entryIds = new Set();
  for (const e of db.entries || []) {
    if (!e || !e.id) continue;
    entryIds.add(e.id);
    upsertEntry.run(
      String(e.id),
      String(e.date || ''),
      String(e.content || ''),
      JSON.stringify(Array.isArray(e.manualEmotions) ? e.manualEmotions : []),
      e.aiAnalysis ? JSON.stringify(e.aiAnalysis) : null,
      String(e.createdAt || now),
      String(e.updatedAt || now),
      e.demo ? 1 : 0,
    );
  }
  const existingEntryIds = c.prepare('SELECT id FROM entries').all().map((r) => r.id);
  const delEntry = c.prepare('DELETE FROM entries WHERE id = ?');
  for (const id of existingEntryIds) {
    if (!entryIds.has(id)) delEntry.run(id);
  }

  // conversations
  const upsertConvo = c.prepare(
    `INSERT INTO conversations (id, title, scope_start, scope_end, scope_label, messages, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       scope_start = excluded.scope_start,
       scope_end = excluded.scope_end,
       scope_label = excluded.scope_label,
       messages = excluded.messages,
       created_at = excluded.created_at,
       updated_at = excluded.updated_at`,
  );
  const convoIds = new Set();
  for (const conversation of db.conversations || []) {
    if (!conversation || !conversation.id) continue;
    convoIds.add(conversation.id);
    const scope = conversation.scope || {};
    upsertConvo.run(
      String(conversation.id),
      String(conversation.title || ''),
      String(scope.start || ''),
      String(scope.end || ''),
      String(scope.label || ''),
      JSON.stringify(Array.isArray(conversation.messages) ? conversation.messages : []),
      String(conversation.createdAt || now),
      String(conversation.updatedAt || now),
    );
  }
  const existingConvoIds = c.prepare('SELECT id FROM conversations').all().map((r) => r.id);
  const delConvo = c.prepare('DELETE FROM conversations WHERE id = ?');
  for (const id of existingConvoIds) {
    if (!convoIds.has(id)) delConvo.run(id);
  }

  // personas
  const upsertPersona = c.prepare(
    `INSERT INTO personas (key, scope_start, scope_end, profile, engine, signature, entry_count, built_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       scope_start = excluded.scope_start,
       scope_end = excluded.scope_end,
       profile = excluded.profile,
       engine = excluded.engine,
       signature = excluded.signature,
       entry_count = excluded.entry_count,
       built_at = excluded.built_at`,
  );
  const personaKeys = new Set();
  for (const [key, persona] of Object.entries(db.personas || {})) {
    if (!persona) continue;
    personaKeys.add(key);
    const scope = persona.scope || {};
    upsertPersona.run(
      String(key),
      String(scope.start || ''),
      String(scope.end || ''),
      JSON.stringify(persona.profile || {}),
      String(persona.engine || 'local'),
      String(persona.signature || ''),
      Number(persona.entryCount) || 0,
      String(persona.builtAt || now),
    );
  }
  const existingPersonaKeys = c.prepare('SELECT key FROM personas').all().map((r) => r.key);
  const delPersona = c.prepare('DELETE FROM personas WHERE key = ?');
  for (const key of existingPersonaKeys) {
    if (!personaKeys.has(key)) delPersona.run(key);
  }

  // meta
  c.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run('seeded', db.seeded ? '1' : '0');
}

function migrateLegacyJson(c) {
  const hasAny =
    c
      .prepare(
        `SELECT (SELECT COUNT(*) FROM entries) + (SELECT COUNT(*) FROM conversations) + (SELECT COUNT(*) FROM personas) + (SELECT COUNT(*) FROM meta) AS total`,
      )
      .get().total > 0;
  if (hasAny) return;
  if (!fs.existsSync(LEGACY_DB_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(LEGACY_DB_FILE, 'utf8'));
    const legacy = {
      entries: Array.isArray(raw.entries) ? raw.entries : [],
      conversations: Array.isArray(raw.conversations) ? raw.conversations : [],
      personas: raw.personas && typeof raw.personas === 'object' ? raw.personas : {},
      seeded: raw.seeded !== false,
    };
    c.exec('BEGIN IMMEDIATE');
    try {
      syncDbToConn(c, legacy);
      c.exec('COMMIT');
    } catch (e) {
      c.exec('ROLLBACK');
      throw e;
    }
    const backup = path.join(DATA_DIR, `db.json.migrated-${Date.now()}.bak`);
    fs.renameSync(LEGACY_DB_FILE, backup);
    console.log(
      `已将旧的 data/db.json 迁移到 SQLite：${legacy.entries.length} 篇日记、${legacy.conversations.length} 段对话，旧文件已备份为 ${path.basename(backup)}`,
    );
  } catch (e) {
    console.error('迁移旧 data/db.json 失败（保留原文件）：', e.message);
  }
}

/* ---------------- db read / write ---------------- */

export function readDb() {
  const c = getConn();
  const entries = c
    .prepare('SELECT * FROM entries ORDER BY date DESC, created_at DESC')
    .all()
    .map(rowToEntry);
  const conversations = c
    .prepare('SELECT * FROM conversations ORDER BY updated_at DESC')
    .all()
    .map(rowToConversation);
  const personas = {};
  for (const row of c.prepare('SELECT * FROM personas').all()) {
    personas[row.key] = rowToPersona(row);
  }
  const seededRow = c.prepare('SELECT value FROM meta WHERE key = ?').get('seeded');
  return { entries, conversations, personas, seeded: seededRow?.value === '1' };
}

export function writeDb(db) {
  const c = getConn();
  c.exec('BEGIN IMMEDIATE');
  try {
    syncDbToConn(c, db);
    c.exec('COMMIT');
  } catch (e) {
    c.exec('ROLLBACK');
    throw e;
  }
}

/* ---------------- settings (kept in data/settings.json) ---------------- */

export function readSettings() {
  ensureDir();
  if (!fs.existsSync(SETTINGS_FILE)) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(settings) {
  ensureDir();
  const tmp = SETTINGS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmp, SETTINGS_FILE);
}

export function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(url || '');
}

export function isOllamaUrl(url) {
  try {
    const u = new URL(url);
    return u.port === '11434' || /ollama/i.test(u.hostname);
  } catch {
    return false;
  }
}

export function effectiveSettings() {
  const s = readSettings();
  // 环境变量（或项目根目录 .env）优先于设置页保存的值
  const baseUrl = String(process.env.LLM_BASE_URL || s.baseUrl || DEFAULT_SETTINGS.baseUrl).trim();
  const apiKey = String(process.env.LLM_API_KEY || s.apiKey || '').trim();
  const model = String(process.env.LLM_MODEL || s.model || DEFAULT_SETTINGS.model).trim();
  return {
    baseUrl,
    apiKey,
    model,
    disableThinking: s.disableThinking !== false,
    isOllama: isOllamaUrl(baseUrl),
  };
}

export function llmAvailable(cfg = effectiveSettings()) {
  return Boolean(cfg.apiKey) || isLocalUrl(cfg.baseUrl);
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 6) return '••••••';
  return key.slice(0, 3) + '••••' + key.slice(-4);
}

export function publicSettings() {
  const stored = readSettings();
  const cfg = effectiveSettings();
  return {
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasApiKey: Boolean(stored.apiKey || process.env.LLM_API_KEY),
    keyHint: maskKey(cfg.apiKey),
    available: llmAvailable(cfg),
    fromEnv: Boolean(process.env.LLM_API_KEY),
    ollama: cfg.isOllama,
    disableThinking: cfg.disableThinking,
  };
}
