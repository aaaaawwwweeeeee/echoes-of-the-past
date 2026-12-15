import { effectiveSettings, llmAvailable, isOllamaUrl } from './store.js';

export class LLMError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
  }
}

export async function chatCompletion(messages, opts = {}) {
  const cfg = opts.cfg || effectiveSettings();
  if (!llmAvailable(cfg)) throw new LLMError('尚未配置大模型 API Key', 0);
  const { temperature = 0.8, maxTokens = 800, json = false, jsonSchema = null, timeoutMs = 60000 } = opts;
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const disableThinking = cfg.disableThinking !== false && isOllamaUrl(cfg.baseUrl);
  const ollama = isOllamaUrl(cfg.baseUrl);

  // formatMode: 'schema'（Ollama 结构化输出）| 'object'（json_object）| null（不限制）
  const doRequest = async (formatMode) => {
    const body = {
      model: cfg.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    };
    if (formatMode === 'schema' && jsonSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: jsonSchema.name || 'result',
          strict: true,
          schema: jsonSchema.schema || jsonSchema,
        },
      };
    } else if (formatMode === 'object') {
      body.response_format = { type: 'json_object' };
    }
    // Ollama 上的 Qwen3 / Qwen3.5 等思考模型默认会先输出很长的思考过程，
    // 容易把 max_tokens 耗尽导致 content 为空。通过 reasoning_effort: "none" 关闭思考。
    if (disableThinking) body.reasoning_effort = 'none';
    const headers = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const reason =
        e?.name === 'TimeoutError' ? '请求超时' : e?.cause?.code || e?.cause?.message || e?.message || '网络错误';
      throw new LLMError(`无法连接模型服务（${reason}）`);
    }

    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        const j = JSON.parse(text);
        detail = j?.error?.message || j?.message || detail;
      } catch {
        /* keep raw text */
      }
      throw new LLMError(`模型服务返回 ${res.status}：${detail}`, res.status);
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new LLMError('模型返回了无法解析的内容');
    }
    const choice = data?.choices?.[0];
    const message = choice?.message || {};
    const content = message.content;
    if (typeof content === 'string' && content.trim()) return content;
    if (Array.isArray(content)) {
      const joined = content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('');
      if (joined.trim()) return joined;
    }
    const reasoning =
      typeof message.reasoning === 'string'
        ? message.reasoning
        : typeof message.reasoning_content === 'string'
          ? message.reasoning_content
          : '';
    if (choice?.finish_reason === 'length' && reasoning) {
      throw new LLMError(
        '模型只输出了思考过程就达到了输出长度上限，没有给出最终回答。可以在设置中勾选“关闭 Ollama 思考模式”，或换用非推理模型',
      );
    }
    if (choice?.finish_reason === 'length') {
      throw new LLMError('模型输出被长度上限截断，没有返回完整回答。请换用非推理模型，或关闭思考模式');
    }
    throw new LLMError('模型返回内容为空');
  };

  if (json) {
    const modes = [];
    if (jsonSchema && ollama) modes.push('schema');
    modes.push('object', null);
    let lastErr;
    for (const mode of modes) {
      try {
        return await doRequest(mode);
      } catch (e) {
        lastErr = e;
        const canRetry =
          e instanceof LLMError && e.status === 400 && /response_format|json|schema|format/i.test(e.message);
        if (!canRetry) throw e;
        console.warn(`[llm] response_format=${mode} 不被支持，降级重试：${e.message}`);
      }
    }
    throw lastErr;
  }
  return doRequest(null);
}

function tryParse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, value: undefined };
  }
}

/** 容错修复小模型常见的 JSON 小毛病：中文引号、中文冒号、单引号键、多余逗号等 */
function repairJson(text) {
  let s = text;
  s = s.replace(/[\u201c\u201d\u201e\u201f]/g, '"').replace(/[\u2018\u2019]/g, "'");
  s = s.replace(/：/g, ':');
  s = s.replace(/([{,]\s*)'([^']+)'(\s*:)/g, '$1"$2"$3');
  s = s.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)/g, '$1"$2"$3');
  s = s.replace(/:\s*'([^']*)'/g, ': "$1"');
  s = s.replace(/,\s*([}\]])/g, '$1');
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  return s;
}

/** 小模型有时会漏掉结尾的 } / ]，按括号配对自动补全，便于继续解析 */
function autoCloseJson(text) {
  let inString = false;
  let escaped = false;
  const stack = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let out = text;
  if (inString) out += '"';
  out = out.replace(/,\s*$/, '').replace(/:\s*$/, ': null');
  while (stack.length) {
    const open = stack.pop();
    out += open === '{' ? '}' : ']';
  }
  return out;
}

/**
 * 容错 JSON 解析器：小模型常把英文引号写成中文引号、在字符串里混用引号、
 * 漏掉结尾括号。这里按“引号后紧跟结构符号 , } ] : 或结尾才算闭合”的规则宽松解析。
 */
function parseLooseJson(input) {
  const s = String(input || '');
  let i = 0;
  const n = s.length;
  const QUOTES = new Set(['"', '“', '”', "'", '‘', '’']);
  const skipWs = () => {
    while (i < n && /\s/.test(s[i])) i += 1;
  };
  const closesHere = (pos) => {
    let k = pos + 1;
    while (k < n && /\s/.test(s[k])) k += 1;
    if (k >= n) return true;
    return ',}]:'.includes(s[k]);
  };
  const parseString = () => {
    const open = s[i];
    i += 1;
    let out = '';
    while (i < n) {
      const ch = s[i];
      if (ch === '\\') {
        const next = s[i + 1];
        if (next !== undefined) {
          if (next === 'u') {
            const code = parseInt(s.slice(i + 2, i + 6), 16);
            if (!Number.isNaN(code)) {
              out += String.fromCharCode(code);
              i += 6;
              continue;
            }
          }
          const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };
          out += map[next] ?? next;
          i += 2;
          continue;
        }
      }
      const candidates = open === '"' ? ['"', '“', '”'] : open === "'" ? ["'", '‘', '’'] : ['"', '“', '”'];
      if (candidates.includes(ch) && closesHere(i)) {
        i += 1;
        return out;
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  const parseValue = () => {
    skipWs();
    if (i >= n) throw new Error('unexpected end');
    const ch = s[i];
    if (ch === '{') return parseObject();
    if (ch === '[') return parseArray();
    if (QUOTES.has(ch)) return parseString();
    const start = i;
    while (i < n && !',}]'.includes(s[i]) && !/\s/.test(s[i])) i += 1;
    const token = s.slice(start, i).trim();
    if (token === 'true') return true;
    if (token === 'false') return false;
    if (token === 'null' || token === '') return null;
    if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(token)) return Number(token);
    return token;
  };
  const parseObject = () => {
    i += 1;
    const obj = {};
    skipWs();
    if (s[i] === '}') {
      i += 1;
      return obj;
    }
    while (i < n) {
      skipWs();
      if (s[i] === '}' || s[i] === ']') {
        i += 1;
        break;
      }
      let key;
      if (QUOTES.has(s[i])) {
        key = parseString();
      } else {
        const start = i;
        while (i < n && s[i] !== ':' && s[i] !== '：' && !/\s/.test(s[i]) && s[i] !== '}') i += 1;
        key = s.slice(start, i).trim();
      }
      skipWs();
      if (s[i] === ':' || s[i] === '：') i += 1;
      else if (s[i] === '}' || i >= n) break;
      obj[key] = parseValue();
      skipWs();
      if (s[i] === ',') {
        i += 1;
        continue;
      }
      if (s[i] === '}' || s[i] === ']') {
        i += 1;
        break;
      }
      if (s[i] === '：' || s[i] === ':') {
        i += 1;
        continue;
      }
      i += 1;
    }
    return obj;
  };
  const parseArray = () => {
    i += 1;
    const arr = [];
    skipWs();
    if (s[i] === ']') {
      i += 1;
      return arr;
    }
    while (i < n) {
      skipWs();
      if (s[i] === ']' || s[i] === '}') {
        i += 1;
        break;
      }
      arr.push(parseValue());
      skipWs();
      if (s[i] === ',') {
        i += 1;
        continue;
      }
      if (s[i] === ']' || s[i] === '}') {
        i += 1;
        break;
      }
      if (i < n) i += 1;
    }
    return arr;
  };
  return parseValue();
}

export function extractJson(text) {
  if (!text) throw new LLMError('模型返回内容为空');
  const t = String(text)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const direct = tryParse(t);
  if (direct.ok) return direct.value;

  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  const objText = start >= 0 && end > start ? t.slice(start, end + 1) : null;
  const openText = start >= 0 ? t.slice(start) : null;

  for (const candidate of [objText, openText, t]) {
    if (!candidate) continue;
    for (const variant of [
      candidate,
      repairJson(candidate),
      autoCloseJson(candidate),
      autoCloseJson(repairJson(candidate)),
      repairJson(autoCloseJson(repairJson(candidate))),
    ]) {
      const parsed = tryParse(variant);
      if (parsed.ok) return parsed.value;
    }
  }

  // 最后的兜底：宽松解析（中文引号、字符串内混杂引号、缺结尾括号等）
  for (const candidate of [openText, objText, t]) {
    if (!candidate) continue;
    try {
      const value = parseLooseJson(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
      /* try next candidate */
    }
  }
  throw new LLMError('模型没有返回合法 JSON');
}
