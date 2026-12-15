import crypto from 'node:crypto';
import { chatCompletion, extractJson } from './llm.js';
import { llmAvailable } from './store.js';
import { localAnalyze, LOW_EMOTIONS, emotionInfo } from './analyze.js';

export function todayLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function entriesInScope(db, start, end) {
  return db.entries
    .filter((e) => e.date >= start && e.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
}

function scopeSignature(entries) {
  return crypto
    .createHash('md5')
    .update(entries.map((e) => `${e.id}:${e.updatedAt || ''}`).join('|') + `#${entries.length}`)
    .digest('hex');
}

export function listEras(db) {
  const currentYear = Number(todayLocal().slice(0, 4));
  const today = todayLocal();
  const byYear = new Map();
  for (const e of db.entries) {
    const year = Number(e.date.slice(0, 4));
    if (year > currentYear) continue;
    if (year === currentYear && e.date >= today) continue;
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(e);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => {
      const isCurrent = year === currentYear;
      return {
        key: `y${year}`,
        label: isCurrent ? '今年的你（直到昨天）' : `${year} 年的你`,
        start: `${year}-01-01`,
        end: isCurrent ? yesterdayLocal() : `${year}-12-31`,
        count: list.length,
        yearsAgo: Math.max(0, currentYear - year),
      };
    });
}

function yesterdayLocal() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function clipCorpus(entries, max = 6000) {
  const lines = entries.map((e) => `【${e.date}】${e.content}`);
  const full = lines.join('\n');
  if (full.length <= max) return full;
  const avg = Math.ceil(max / Math.max(1, entries.length));
  const out = [];
  let used = 0;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    const piece = line.length > avg ? line.slice(0, avg) + '…' : line;
    if (used + piece.length > max) break;
    out.unshift(piece);
    used += piece.length + 1;
  }
  return out.join('\n');
}

function splitSentences(text) {
  return String(text || '')
    .split(/[。！？!?\n]+/)
    .map((s) => s.replace(/^[\s“”"'‘’]+|[\s“”"'‘’]+$/g, '').trim())
    .filter((s) => s.length >= 6);
}

function seasonOf(dateStr) {
  const month = Number(String(dateStr).slice(5, 7));
  if ([12, 1, 2].includes(month)) return '冬';
  if ([3, 4, 5].includes(month)) return '春';
  if ([6, 7, 8].includes(month)) return '夏';
  return '秋';
}

const CATCHPHRASE_CANDIDATES = [
  '其实', '算了', '好像', '大概', '也许', '挺好的', '有点', '真的', '感觉', '哈哈', '反正',
  '慢慢来', '以后一定要', '冲冲冲', '不知道', '别担心', '好吧', '一定要', '舍不得', '慢慢',
  '终于', '原来', '还是', '但是', '不过', '总是', '明明', '至少', '就是', '不知道下一步',
  '再待下去', '试试', '不想了', '其实也', '好像也', '慢慢来吧',
];

const VALUE_BY_EMOTION = {
  喜悦: '容易被小事点亮，觉得开心比什么都重要',
  满足: '知足，觉得平平淡淡的日子也值得珍惜',
  感激: '记得别人对自己的好，愿意认真回应',
  期待: '相信以后会更好，愿意为想要的生活去试一试',
  平静: '觉得安稳、把日子过好就很好',
  迷茫: '还在找方向，不愿意随便将就',
  疲惫: '一直在硬撑，嘴上说没事其实很想歇一歇',
  焦虑: '很在意把事情做好，害怕辜负期待',
  孤独: '渴望被理解，又习惯自己消化',
  难过: '心里装着事，表面装作没事',
  愧疚: '习惯先怪自己，总觉得做得不够好',
  愤怒: '觉得被不公平对待，憋着一股劲想证明自己',
};

const WORRY_BY_EMOTION = {
  焦虑: '怕事情做不好、怕来不及',
  疲惫: '加班和长期消耗，身体和情绪都快吃不消',
  愤怒: '受了委屈却没有底气当场说不',
  难过: '觉得自己的坚持好像没有意义',
  迷茫: '不确定当初的选择对不对',
  孤独: '一个人扛着，不太愿意麻烦别人',
  愧疚: '觉得自己做得不够好',
};

function aggregateEmotions(entries) {
  const totals = new Map();
  for (const entry of entries) {
    const analysis = entry.aiAnalysis && entry.aiAnalysis.emotions?.length
      ? entry.aiAnalysis
      : localAnalyze(entry.content, entry.manualEmotions, entry.date);
    for (const e of analysis.emotions) {
      const cur = totals.get(e.label) || 0;
      totals.set(e.label, cur + (e.weight || 0.5));
    }
  }
  return [...totals.entries()]
    .map(([label, weight]) => ({ label, weight }))
    .sort((a, b) => b.weight - a.weight);
}

export function localPersona(entries, start, end) {
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  const yearLabel = startYear === endYear ? `${startYear} 年` : `${start} 至 ${end}`;
  const first = entries[0];
  const last = entries[entries.length - 1];
  const allText = entries.map((e) => e.content).join('\n');

  const aggregates = aggregateEmotions(entries);
  const topEmotions = aggregates.length ? aggregates : [{ label: '平静', weight: 1 }];
  const dominant = topEmotions[0].label;
  const negativeRanked = topEmotions.filter((e) => LOW_EMOTIONS.includes(e.label));

  const catchphrases = CATCHPHRASE_CANDIDATES.map((word, order) => ({
    word,
    order,
    count: entries.reduce((n, e) => n + (e.content.includes(word) ? 1 : 0), 0),
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.order - b.order);
  const strong = catchphrases.filter((c) => c.count >= 2);
  const chosen = (strong.length ? strong : catchphrases).slice(0, 4).map((c) => c.word);
  if (!chosen.length) chosen.push('其实', '好像');

  const values = [];
  for (const e of topEmotions.slice(0, 3)) {
    if (VALUE_BY_EMOTION[e.label] && !values.includes(VALUE_BY_EMOTION[e.label])) values.push(VALUE_BY_EMOTION[e.label]);
  }
  if (!values.length) values.push('想把眼前的日子认真过好');

  const worries = [];
  for (const e of negativeRanked.slice(0, 3)) {
    if (WORRY_BY_EMOTION[e.label] && !worries.includes(WORRY_BY_EMOTION[e.label])) worries.push(WORRY_BY_EMOTION[e.label]);
  }
  if (!worries.length) worries.push('暂时没有什么特别放不下的，只是偶尔会想一想以后');

  const sentences = [];
  entries.forEach((e) => {
    splitSentences(e.content).forEach((text) => sentences.push({ date: e.date, text }));
  });
  const quotes = [];
  for (const q of sentences) {
    if (q.text.length >= 8 && q.text.length <= 46 && (chosen.some((c) => q.text.includes(c)) || q.text.includes(dominant)) && !quotes.some((x) => x.text === q.text)) {
      quotes.push(q);
    }
    if (quotes.length >= 3) break;
  }
  if (quotes.length < 3) {
    for (const q of sentences) {
      if (q.text.length >= 8 && q.text.length <= 46 && !quotes.some((x) => x.text === q.text)) quotes.push(q);
      if (quotes.length >= 3) break;
    }
  }

  const exclaims = entries.reduce((n, e) => n + (e.content.match(/[!！]/g) || []).length, 0);
  const totalLen = allText.length || 1;
  const exclaimDensity = exclaims / totalLen;
  const hedge = /算了|也许|大概|好像|其实|不知道|可能/.test(allText);
  const avgLen = Math.round(totalLen / entries.length);

  const toneRules = [
    avgLen < 90 ? '句子偏短，想到哪说到哪，像在自言自语' : '会把一件事慢慢讲清楚，说着说着就露出真实情绪',
    exclaimDensity > 0.012 ? '情绪上来时会用感叹号，不太掩饰' : '即使难受也不会大声嚷嚷，语气偏克制',
    hedge ? '常把“其实”“好像”“算了”挂在嘴边，犹豫的时候会自我打断' : '说话比较直接，不太绕弯子',
    '不要用后来才知道的事去说教对方',
  ];

  const moodDesc =
    emotionInfo(dominant)?.group === 'positive'
      ? '多数时候是明亮、有劲的'
      : emotionInfo(dominant)?.group === 'calm'
        ? '大多时候平静而克制'
        : '常常带着疲惫和低落，但还是撑着';

  return {
    nickname: `${yearLabel}${seasonOf(last.date)}天的你`,
    voiceSummary: `${yearLabel}的你，那段时间整体上${moodDesc}。${toneRules[0]}，${toneRules[2]}。`,
    catchphrases: chosen,
    values,
    worries,
    recentLife: `那段时间留下了 ${entries.length} 篇日记，从 ${first.date} 到 ${last.date}，情绪里最常出现的是“${dominant}”。`,
    toneRules,
    signatureQuotes: quotes.slice(0, 3),
  };
}

export function profileToText(profile) {
  const lines = [];
  lines.push(`称呼：${profile.nickname}`);
  lines.push(`整体画像：${profile.voiceSummary}`);
  if (profile.recentLife) lines.push(`近况：${profile.recentLife}`);
  if (profile.catchphrases?.length) lines.push(`口头禅/常用词：${profile.catchphrases.map((c) => `“${c}”`).join('、')}`);
  if (profile.values?.length) lines.push(`价值观：\n${profile.values.map((v) => `  - ${v}`).join('\n')}`);
  if (profile.worries?.length) lines.push(`担心/纠结的事：\n${profile.worries.map((w) => `  - ${w}`).join('\n')}`);
  if (profile.toneRules?.length) lines.push(`说话方式：\n${profile.toneRules.map((t) => `  - ${t}`).join('\n')}`);
  if (profile.signatureQuotes?.length) {
    lines.push(`那时的原话：\n${profile.signatureQuotes.map((q) => `  - “${q.text}”（${q.date}）`).join('\n')}`);
  }
  return lines.join('\n');
}

function cleanStringArray(value, max = 5, maxLen = 80) {
  if (typeof value === 'string') value = [value];
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => {
      if (v && typeof v === 'object') return String(v.text ?? v.phrase ?? v.value ?? v.content ?? '').trim();
      return String(v ?? '').trim();
    })
    .filter(Boolean)
    .map((v) => v.slice(0, maxLen))
    .slice(0, max);
}

function textOf(value, max) {
  let t = '';
  if (typeof value === 'string') t = value;
  else if (Array.isArray(value)) {
    t = value.map((v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.text || '') : '')).join('');
  }
  t = t.trim();
  return t ? t.slice(0, max) : '';
}

function sanitizeProfile(obj, fallback) {
  if (!obj || typeof obj !== 'object') return fallback;
  const profile = {
    nickname: textOf(obj.nickname, 24) || fallback.nickname,
    voiceSummary: textOf(obj.voiceSummary, 120) || fallback.voiceSummary,
    catchphrases: cleanStringArray(obj.catchphrases, 5, 16),
    values: cleanStringArray(obj.values, 5, 80),
    worries: cleanStringArray(obj.worries, 4, 80),
    recentLife: textOf(obj.recentLife, 140) || fallback.recentLife,
    toneRules: cleanStringArray(obj.toneRules, 4, 80),
    signatureQuotes: [],
  };
  if (Array.isArray(obj.signatureQuotes)) {
    for (const q of obj.signatureQuotes) {
      const text = typeof q === 'string' ? q : q?.text;
      if (!text || !String(text).trim()) continue;
      profile.signatureQuotes.push({
        date: String(q?.date || '').slice(0, 10),
        text: String(text).trim().slice(0, 100),
      });
      if (profile.signatureQuotes.length >= 4) break;
    }
  }
  if (!profile.catchphrases.length) profile.catchphrases = fallback.catchphrases;
  if (!profile.values.length) profile.values = fallback.values;
  if (!profile.worries.length) profile.worries = fallback.worries;
  if (!profile.toneRules.length) profile.toneRules = fallback.toneRules;
  if (!profile.signatureQuotes.length) profile.signatureQuotes = fallback.signatureQuotes;
  return profile;
}

async function llmPersona(entries, start, end) {
  const corpus = clipCorpus(entries, 6000);
  const system = '你擅长从中文日记中还原一个人特定时期的说话方式、口头禅、价值观和情绪状态。你只输出 JSON。';
  const user = `下面是一个人在 ${start} 至 ${end} 写的 ${entries.length} 篇日记。请还原“那个时期的他/她”，只输出一个 JSON 对象：

{
  "nickname": "给这个时期的自己起个称呼，如 2024 年冬天的你，12 字内",
  "voiceSummary": "整体语气和性格画像，60 字内",
  "catchphrases": ["3到5个原文里反复出现或很有代表性的口头禅、用词，尽量用原文原词"],
  "values": ["3到5条那个时期的自己真正相信、看重的东西，用第一人称口吻"],
  "worries": ["2到4条当时反复担心或纠结的事"],
  "recentLife": "当时的生活状态，60 字内，用第三人称描述",
  "toneRules": ["3条扮演那时的自己时要注意的说话方式"],
  "signatureQuotes": [{"date": "YYYY-MM-DD", "text": "从日记里摘录的原文句子，不要加引号"}]
}

要求：
- 严格基于日记内容，不要编造日记里没有的重大事件；
- signatureQuotes 摘录 2 到 3 句最能代表那个时期的话；
- 不要使用表情符号。

日记：
${corpus}`;

  const raw = await chatCompletion(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.4, maxTokens: 1800, json: true },
  );
  return extractJson(raw);
}

function cleanProfileText(value) {
  return String(value ?? '')
    .replace(/\\+"/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/[”"]\s*[，,]\s*[“"]/g, '；')
    .replace(/^["“]+|["”]+$/g, '')
    .trim();
}

/** 清理小模型偶尔留下的转义引号、首尾引号等噪音（读取缓存画像时也顺手清理） */
function cleanProfileStrings(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  return {
    ...profile,
    nickname: cleanProfileText(profile.nickname),
    voiceSummary: cleanProfileText(profile.voiceSummary),
    recentLife: cleanProfileText(profile.recentLife),
    catchphrases: (profile.catchphrases || []).map(cleanProfileText).filter(Boolean),
    values: (profile.values || []).map(cleanProfileText).filter(Boolean),
    worries: (profile.worries || []).map(cleanProfileText).filter(Boolean),
    toneRules: (profile.toneRules || []).map(cleanProfileText).filter(Boolean),
    signatureQuotes: (profile.signatureQuotes || []).map((q) => ({ ...q, text: cleanProfileText(q.text) })),
  };
}

export async function ensurePersona(db, { start, end, force = false }) {
  const entries = entriesInScope(db, start, end);
  if (!entries.length) {
    const err = new Error('这段时间里还没有日记');
    err.status = 400;
    throw err;
  }
  const signature = scopeSignature(entries);
  const key = `${start}_${end}`;
  const cached = db.personas[key];
  if (!force && cached && cached.signature === signature) {
    cached.profile = cleanProfileStrings(cached.profile);
    return cached;
  }

  const fallback = localPersona(entries, start, end);
  let profile = fallback;
  let engine = 'local';
  if (llmAvailable()) {
    try {
      profile = sanitizeProfile(await llmPersona(entries, start, end), fallback);
      engine = 'llm';
    } catch (e) {
      profile = fallback;
      engine = 'local';
      profile = { ...profile, note: `AI 生成画像失败，已使用本地画像：${e.message}` };
    }
  }
  profile = cleanProfileStrings(profile);

  const persona = {
    key,
    scope: { start, end },
    profile,
    engine,
    signature,
    entryCount: entries.length,
    builtAt: new Date().toISOString(),
  };
  db.personas[key] = persona;
  return persona;
}
