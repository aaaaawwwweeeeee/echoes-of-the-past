import { chatCompletion, extractJson } from './llm.js';
import { llmAvailable } from './store.js';

export const EMOTIONS = [
  { label: '喜悦', group: 'positive', score: 88, color: '#e39a3b' },
  { label: '满足', group: 'positive', score: 78, color: '#7f9a5a' },
  { label: '感激', group: 'positive', score: 82, color: '#c98a5a' },
  { label: '期待', group: 'positive', score: 70, color: '#d2a43c' },
  { label: '平静', group: 'calm', score: 58, color: '#6f8f8f' },
  { label: '迷茫', group: 'low', score: 42, color: '#8a86a8' },
  { label: '疲惫', group: 'low', score: 32, color: '#8d8378' },
  { label: '焦虑', group: 'low', score: 28, color: '#b0774a' },
  { label: '孤独', group: 'low', score: 25, color: '#6e7d9c' },
  { label: '难过', group: 'low', score: 18, color: '#5f7fa8' },
  { label: '愧疚', group: 'low', score: 24, color: '#9a7f9e' },
  { label: '愤怒', group: 'low', score: 14, color: '#c0533f' },
];

export const EMOTION_LABELS = EMOTIONS.map((e) => e.label);
export const LOW_EMOTIONS = ['迷茫', '疲惫', '焦虑', '孤独', '难过', '愧疚', '愤怒'];

export function emotionInfo(label) {
  return EMOTIONS.find((e) => e.label === label) || null;
}

export function scoreOf(label) {
  return emotionInfo(label)?.score ?? 50;
}

export function cleanManualEmotions(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const label = String(raw || '').trim();
    if (emotionInfo(label) && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out.slice(0, 3);
}

export function moodFromLabels(labels = []) {
  const valid = labels.filter((l) => emotionInfo(l));
  if (!valid.length) return null;
  return Math.round(valid.reduce((s, l) => s + scoreOf(l), 0) / valid.length);
}

const LEXICON = {
  喜悦: ['开心', '高兴', '快乐', '兴奋', '笑死', '大笑', '笑了', '太好了', '好棒', '幸福', '惊喜', '哈哈', '爽', '骄傲', '满足感', '美滋滋'],
  满足: ['满足', '踏实', '充实', '值得', '圆满', '安心', '很好', '挺好', '不错', '像样的'],
  感激: ['感谢', '感激', '谢谢', '温暖', '感动', '幸运', '多亏', '愿意听'],
  期待: ['期待', '希望', '打算', '准备', '憧憬', '盼', '明年', '以后', '将来', '一定', '冲冲冲', '试试'],
  平静: ['平静', '安静', '放松', '舒服', '惬意', '悠闲', '慢慢', '慢慢来', '清淡', '平淡', '安稳', '清醒'],
  焦虑: ['焦虑', '担心', '紧张', '压力', '害怕', '慌', '失眠', '睡不着', '来不及', '截止', 'deadline', '不敢', '怕', '投简历', '没找到', '找不到', '面试', '实习', '找工作', '被拒'],
  难过: ['难过', '伤心', '哭', '失落', '沮丧', '委屈', '心碎', '遗憾', '想哭', '低落', '很差', '没戏', '石沉大海'],
  愤怒: ['生气', '愤怒', '气死', '烦死', '讨厌', '火大', '无语', '暴躁', '很烦', '凭什么', '不公平', '当众'],
  疲惫: ['累', '疲惫', '困', '熬夜', '撑不住', '精疲力尽', '加班', '硬撑', '发霉', '消耗', '扛', '投了好多', '跑了一天'],
  孤独: ['孤独', '一个人', '没人', '孤单', '寂寞', '想家', '自己消化', '出租屋'],
  迷茫: ['迷茫', '不知道', '纠结', '犹豫', '不确定', '困惑', '怎么办', '没想好', '无趣', '天真', '意义', '方向', '前途'],
  愧疚: ['愧疚', '后悔', '自责', '对不起', '内疚', '辜负', '怪自己'],
};

function collectHits(content) {
  const hits = {};
  for (const [label, words] of Object.entries(LEXICON)) {
    const matched = [];
    for (const w of words) {
      let idx = content.indexOf(w);
      let count = 0;
      while (idx !== -1 && count < 4) {
        count += 1;
        idx = content.indexOf(w, idx + w.length);
      }
      if (count > 0) matched.push({ word: w, count });
    }
    if (matched.length) {
      hits[label] = {
        count: matched.reduce((s, m) => s + m.count, 0),
        words: matched.sort((a, b) => b.count - a.count).map((m) => m.word),
      };
    }
  }
  return hits;
}

/* ---------------- memory helpers ---------------- */

const STOP_BIGRAMS = new Set([
  '今天', '明天', '昨天', '晚上', '早上', '时候', '觉得', '感觉', '自己', '我们', '你们', '他们',
  '什么', '怎么', '没有', '就是', '还是', '已经', '不过', '因为', '所以', '但是', '然后', '有点',
  '其实', '好像', '真的', '知道', '可能', '应该', '一直', '现在', '以后', '去年', '今年', '那种',
  '这种', '一点', '一些', '起来', '出来', '下来', '过去', '下来', '不是', '可以', '这个', '那个',
  '这样', '那样', '很多', '好多', '一会儿', '还有', '只是', '虽然', '如果', '虽然', '而且',
]);

function bigramSet(text) {
  const chunks = String(text || '').match(/[\u4e00-\u9fa5]{2,}/g) || [];
  const set = new Set();
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length - 1; i += 1) {
      const bg = chunk.slice(i, i + 2);
      if (!STOP_BIGRAMS.has(bg)) set.add(bg);
    }
  }
  return set;
}

function entryEmotionLabels(entry) {
  const labels = [];
  for (const l of entry.manualEmotions || []) {
    if (!labels.includes(l)) labels.push(l);
  }
  for (const e of entry.aiAnalysis?.emotions || []) {
    if (!labels.includes(e.label)) labels.push(e.label);
  }
  return labels;
}

function clip(text, max) {
  const t = String(text || '').trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

function hashStr(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function pick(list, seed, offset = 0) {
  return list[(seed + offset) % list.length];
}

/**
 * 从已有日记中挑出与当前这篇最相关的“记忆”：
 * 往年今日、内容/情绪上有呼应的旧日记、以及最近的几篇。
 */
export function selectMemories(entries, { date, excludeId, content = '', createdAt } = {}) {
  if (!Array.isArray(entries) || !date) return [];
  const prior = entries
    .filter((e) => e && e.id !== excludeId)
    .filter(
      (e) =>
        e.date < date ||
        (e.date === date && createdAt && String(e.createdAt || '') < String(createdAt)),
    )
    .sort(
      (a, b) =>
        String(b.date).localeCompare(String(a.date)) ||
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
    );
  if (!prior.length) return [];

  const slim = (e, reason) => ({
    id: e.id,
    date: e.date,
    content: e.content,
    summary: e.aiAnalysis?.summary || '',
    emotionLabels: entryEmotionLabels(e),
    moodScore: e.aiAnalysis?.moodScore ?? null,
    reason,
  });

  const picked = [];
  const seen = new Set();
  const add = (e, reason) => {
    if (!e || seen.has(e.id) || picked.length >= 8) return;
    seen.add(e.id);
    picked.push(slim(e, reason));
  };

  const md = date.slice(5);
  const year = date.slice(0, 4);

  // 1) 往年今日
  prior
    .filter((e) => e.date.slice(5) === md && e.date.slice(0, 4) < year)
    .slice(0, 2)
    .forEach((e) => add(e, 'anniversary'));

  // 2) 与今天内容可能有呼应的旧日记（跳过最近的几篇，避免重复）
  const targetTokens = bigramSet(content);
  if (targetTokens.size) {
    const recentIds = new Set(prior.slice(0, 3).map((e) => e.id));
    const scored = prior
      .filter((e) => !seen.has(e.id) && !recentIds.has(e.id))
      .map((e) => {
        const tokens = bigramSet(e.content);
        let overlap = 0;
        for (const t of targetTokens) {
          if (tokens.has(t)) overlap += 1;
        }
        return { e, overlap };
      })
      .filter((x) => x.overlap >= 3)
      .sort((a, b) => b.overlap - a.overlap || String(b.e.date).localeCompare(String(a.e.date)))
      .slice(0, 2);
    scored.forEach((x) => add(x.e, 'related'));
  }

  // 3) 最近的几篇
  prior.slice(0, 6).forEach((e) => add(e, 'recent'));

  // 4) 数量不够时继续按时间从近到远补足
  for (const e of prior) {
    if (picked.length >= 8) break;
    add(e, 'recent');
  }
  return picked;
}

/* ---------------- local (offline) analysis ---------------- */

export function localAnalyze(content, manualEmotions = [], date = '', memories = []) {
  const text = String(content || '').trim();
  const hits = collectHits(text);
  const manual = cleanManualEmotions(manualEmotions);

  // 文字信号为主；用户自己标记的情绪作为参考加权，避免本地词典误读
  const scores = new Map();
  for (const [label, info] of Object.entries(hits)) scores.set(label, info.count);
  for (const label of manual) {
    const base = scores.get(label) || 0;
    scores.set(label, base > 0 ? base + 0.8 : Math.max(base, 1.05));
  }

  let ranked = [...scores.entries()]
    .map(([label, weight]) => ({ label, weight }))
    .sort((a, b) => b.weight - a.weight);

  if (!ranked.length) {
    ranked = [{ label: '平静', weight: 1 }];
  }

  const maxCount = ranked[0].weight || 1;
  const emotions = ranked.slice(0, 3).map((r, i) => ({
    label: r.label,
    weight: Math.round(Math.min(1, Math.max(0.25, (r.weight / maxCount) * (1 - i * 0.18))) * 100) / 100,
  }));

  let moodScore = Math.round(
    emotions.reduce((s, e) => s + scoreOf(e.label) * e.weight, 0) / emotions.reduce((s, e) => s + e.weight, 0),
  );

  const exclaims = (text.match(/[!！]/g) || []).length;
  if (exclaims >= 2) moodScore += 4;
  if (/算了|也许|大概|好像|其实|不知道|可能/.test(text) && emotions[0].label !== '喜悦') moodScore -= 3;
  moodScore = Math.max(5, Math.min(95, moodScore));

  const firstLine = text.split(/[\n。！？!?]/).map((s) => s.trim()).find((s) => s.length > 0) || '';
  const summary = firstLine.length > 42 ? firstLine.slice(0, 40) + '…' : firstLine || '记录了一段日常。';

  const keywords = [];
  for (const label of emotions.map((e) => e.label)) {
    for (const w of hits[label]?.words || []) {
      if (!keywords.includes(w)) keywords.push(w);
    }
  }
  if (!keywords.length) keywords.push(...emotions.map((e) => e.label));

  let tone;
  if (exclaims >= 2 || /哈哈/.test(text)) tone = '语气热烈，情绪外露';
  else if (/算了|也许|大概|好像|其实|不知道|可能/.test(text)) tone = '语气犹豫、略带克制';
  else if (emotions[0].label === '平静') tone = '语气平实，像在自言自语';
  else tone = '语气真诚，偏内省';

  const insight = buildLocalInsight({ emotions, memories });
  const comfort = buildLocalComfort({ text, emotions, hits });

  return {
    emotions,
    moodScore,
    summary,
    keywords: keywords.slice(0, 5),
    tone,
    insight,
    comfort,
    engine: 'local',
    analyzedAt: new Date().toISOString(),
  };
}

function pickClause(content, hits, topLabel, seed) {
  const list = String(content || '')
    .split(/[。！？!?\n；;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
  if (!list.length) return clip(content, 18);
  const words = hits[topLabel]?.words || [];
  const preferred =
    list.find((c) => c.length >= 8 && c.length <= 24 && words.some((w) => c.includes(w))) ||
    list.find((c) => c.length >= 6 && c.length <= 24) ||
    list[0];
  return clip(preferred, 22);
}

function anniversaryLabel(dateStr) {
  const nowYear = new Date().getFullYear();
  const y = Number(String(dateStr).slice(0, 4));
  return nowYear - y === 1 ? '去年今日' : `${y} 年的今天`;
}

function buildLocalInsight({ emotions, memories }) {
  const top = emotions[0]?.label;
  if (!memories?.length || !top) return '';
  const anniversary = memories.find((m) => m.reason === 'anniversary');
  if (anniversary) {
    const past = anniversary.emotionLabels || [];
    const label = anniversaryLabel(anniversary.date);
    if (past.includes(top)) {
      return `${label}（${anniversary.date}）你也写过日记，那时同样有“${top}”。同一个日子，相似的心情又回来找你了——它可能比你以为的更值得被照顾。`;
    }
    if (past.length) {
      return `${label}（${anniversary.date}）你也写过日记，那时的主情绪是“${past[0]}”，今天读到的是“${top}”。一年过去，有些东西已经悄悄变了。`;
    }
    return `${label}（${anniversary.date}）你也留下过一篇日记，回头看看，或许能看出这一年的自己走了多远。`;
  }
  const sameEmotion = memories.filter((m) => (m.emotionLabels || []).includes(top));
  if (sameEmotion.length >= 2) {
    const tail = LOW_EMOTIONS.includes(top)
      ? '它可能不是一时的心情，而是最近一直压在你心上的东西。'
      : '它像是最近反复出现的一条线，或许值得你多留意一下。';
    return `最近的日记里，“${top}”已经出现过 ${sameEmotion.length} 次（比如 ${sameEmotion[0].date}）。${tail}`;
  }
  const related = memories.find((m) => m.reason === 'related');
  if (related) {
    return `${related.date} 的那篇日记里，你写下过“${clip(related.content, 26)}”，和今天的心境有些像。有些事，也许一直在原地等你回头看看。`;
  }
  if (sameEmotion.length === 1) {
    return `${sameEmotion[0].date} 的日记里也有过“${top}”，隔了一段时间又和今天遇上了。可以对照着看看，是什么让它回来了。`;
  }
  return '';
}

function buildLocalComfort({ text, emotions, hits }) {
  const top = emotions[0]?.label || '平静';
  const group = emotionInfo(top)?.group || 'calm';
  const seed = hashStr(text);
  const clause = pickClause(text, hits, top, seed);

  if (group === 'positive') {
    const openings = [
      '读着读着，嘴角也跟着你往上扬了一点。',
      '这篇日记里有光，隔着屏幕都能感觉到。',
      '能这样实打实地开心一下，真好。',
    ];
    const middles = [
      `你写下“${clause}”的时候，那种高兴是很具体、很真实的，不是硬撑出来的。`,
      `“${clause}”——这些细小的亮光，其实比什么大道理都养人。`,
      `你写“${clause}”，能感觉到你是真的在享受那一刻。`,
    ];
    const analyses = [
      '开心不用不好意思，也不用急着担心它会不会消失，能让你高兴的事，就值得被认真记下来。',
      '你身上有一种把普通日子过出滋味的能力，别小看它。',
      '这种满足感是你自己给自己的，别人拿不走。',
    ];
    const closes = [
      '把这份好心情收好，以后翻到这篇，它会替你记得今天有多亮。',
      '愿接下来的日子，多一点这样的时刻；也别忘了，你值得这些开心。',
      '今晚就带着这份高兴好好睡一觉吧。',
    ];
    return `${pick(openings, seed)}${pick(middles, seed, 1)}${pick(analyses, seed, 2)}${pick(closes, seed, 3)}`;
  }

  if (group === 'calm') {
    const openings = [
      '平平淡淡的一天，被你写得挺安心的。',
      '没有大起大落，反而能看出你在慢慢把日子过稳。',
      '读完这一篇，心里也跟着安静了一点。',
    ];
    const middles = [
      `“${clause}”，这种不慌不忙的瞬间，其实很难得。`,
      `你写到“${clause}”，语气很轻，却有一种踏实的力量。`,
      '能安静地坐下来把今天记下来，本身就说明你把自己照顾得还不错。',
    ];
    const analyses = [
      '不是每一天都要有什么意义，能平平安安地过完，也是一种很了不起的秩序感。',
      '平静不是什么都没发生，而是发生了一些事，你还是选择按自己的节奏来。',
      '这种“没什么特别”的日子，往往才是以后最想回去的部分。',
    ];
    const closes = [
      '愿你今晚睡个好觉，明天也照着自己的节奏来。',
      '把今天轻轻收进日记里，慢慢来就好。',
      '这样就很好，不用急着改变什么。',
    ];
    return `${pick(openings, seed)}${pick(middles, seed, 1)}${pick(analyses, seed, 2)}${pick(closes, seed, 3)}`;
  }

  const openingsByEmotion = {
    疲惫: ['看得出来你是真的累了，不是那种睡一觉就能缓过来的累。', '这一篇读下来，最先感受到的是你身上那股卸不掉的倦意。'],
    焦虑: ['心里那根弦好像一直绷着，连停下来都不太敢真正放松。', '能感觉到你脑子里有很多声音在转，停不下来。'],
    难过: ['有些难过是说不清具体原因的，但它确实压在胸口，沉甸甸的。', '读完最后一句，心里跟着你沉了一下。'],
    愤怒: ['换作是谁，遇到这样的事都会生气的，你的火气不是无理取闹。', '那股憋着的委屈和火气，隔着文字都能感觉到。'],
    孤独: ['那种身边可能有人、心里却没人接话的感觉，最难熬。', '你写得很轻，但字里行间都是一个人扛着的滋味。'],
    迷茫: ['站在路口看不清方向的时候，人最容易怀疑自己。', '那种“到底该怎么办”的悬着的感觉，确实很磨人。'],
    愧疚: ['你对自己好像比谁都严厉，一件事没做好就全怪在自己身上。', '看你写下的这些话，能感觉到你一直在跟自己较劲。'],
  };
  const opening = pick(
    openingsByEmotion[top] || ['读你写的这些，能感觉到今天不太轻松。', '这一篇不算长，但里面的情绪分量不轻。'],
    seed,
  );
  const middles = [
    `特别是你写下“${clause}”那句，读着让人心里跟着顿了一下。`,
    `你提到“${clause}”，那种感觉应该比字面上还要重一些。`,
    `“${clause}”——光是这几个字，就能看出你今天扛了多少。`,
  ];
  const analyses = [
    '你不用急着马上好起来，也不用逼自己立刻想通；情绪能写下来，本身就是在替自己分担一点。',
    '会这样难受、这样在意，不是因为你脆弱，而是因为这件事对你来说真的很重要。',
    '很多时候，撑着的人不是不够坚强，只是太久没有人认真问一句“你还好吗”。',
    '有些答案不会在今晚出现，先允许自己不知道，也允许自己状态差一点。',
  ];
  const closes = [
    '今晚先别对自己太苛刻，能睡就好好睡一觉；睡不着也没关系，我在这儿陪你把话说完。',
    '慢慢来，不用一下子把所有的路都想清楚，今天先过完今天就好。',
    '如果还愿意说，明天再写几句，我还会在这儿听。',
  ];
  return `${opening}${pick(middles, seed, 1)}${pick(analyses, seed, 2)}${pick(closes, seed, 3)}`;
}

/* ---------------- AI (LLM) analysis ---------------- */

function formatMemoriesForPrompt(memories) {
  if (!memories?.length) return '（没有更早的日记；这可能是 TA 最早的记录之一，不需要强行联系过去）';
  const lines = [];
  let budget = 2600;
  for (const m of memories) {
    const labels = (m.emotionLabels || []).slice(0, 3).join('、');
    const why =
      m.reason === 'anniversary'
        ? '［往年今日］'
        : m.reason === 'related'
          ? '［内容可能有关联］'
          : '';
    const text = clip(String(m.content || '').replace(/\s+/g, ' '), 170);
    const line = `- ${m.date}${why}${labels ? `（当时情绪：${labels}）` : ''}：${text}`;
    if (lines.length && budget - line.length < 0) break;
    lines.push(line);
    budget -= line.length;
  }
  return lines.join('\n');
}

function truncateAtSentence(text, maxLen) {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const idx = Math.max(
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
    slice.lastIndexOf('；'),
  );
  if (idx >= Math.floor(maxLen * 0.5)) return slice.slice(0, idx + 1);
  return slice.slice(0, maxLen) + '…';
}

function cleanParagraph(raw, fallback, maxLen) {
  if (typeof raw !== 'string') return fallback || '';
  let t = raw.trim();
  if (!t) return fallback || '';
  t = t.replace(/^["“「『]+|["”」』]+$/g, '').trim();
  t = t.replace(/\s*\n+\s*/g, ' ');
  t = t.replace(/^(给此刻的你|写给你|想对你说|安慰)[:：]\s*/, '');
  if (t.length < 12) return fallback || '';
  return truncateAtSentence(t, maxLen);
}

const EMOTION_ALIASES = {
  happy: '喜悦', happiness: '喜悦', joy: '喜悦', joyful: '喜悦', excited: '期待', excitement: '期待',
  satisfied: '满足', satisfaction: '满足', content: '满足', grateful: '感激', thankful: '感激', gratitude: '感激',
  hopeful: '期待', hope: '期待', calm: '平静', peaceful: '平静', relaxed: '平静', calmness: '平静',
  confusion: '迷茫', confused: '迷茫', lost: '迷茫', tired: '疲惫', tiredness: '疲惫', exhausted: '疲惫',
  exhaustion: '疲惫', fatigue: '疲惫', anxious: '焦虑', anxiety: '焦虑', worried: '焦虑', worry: '焦虑',
  nervous: '焦虑', fear: '焦虑', afraid: '焦虑', lonely: '孤独', loneliness: '孤独', sad: '难过',
  sadness: '难过', upset: '难过', depressed: '难过', down: '难过', angry: '愤怒', anger: '愤怒',
  mad: '愤怒', frustrated: '愤怒', irritable: '愤怒', guilty: '愧疚', guilt: '愧疚', ashamed: '愧疚',
  '开心': '喜悦', '高兴': '喜悦', '快乐': '喜悦', '兴奋': '喜悦', '幸福': '喜悦', '喜悦感': '喜悦',
  '担心': '焦虑', '紧张': '焦虑', '压力': '焦虑', '害怕': '焦虑', '不安': '焦虑', '慌张': '焦虑',
  '累': '疲惫', '疲倦': '疲惫', '累垮': '疲惫', '心力交瘁': '疲惫', '倦怠': '疲惫',
  '伤心': '难过', '失落': '难过', '沮丧': '难过', '委屈': '难过', '低落': '难过',
  '生气': '愤怒', '恼火': '愤怒', '烦躁': '愤怒', '恼羞成怒': '愤怒',
  '自责': '愧疚', '内疚': '愧疚', '后悔': '愧疚',
  '安心': '平静', '放松': '平静', '安宁': '平静', '祥和': '平静',
  '感恩': '感激', '感谢': '感激', '知足': '满足', '称心': '满足',
  '盼望': '期待', '向往': '期待', '困惑': '迷茫', '无助': '迷茫', '彷徨': '迷茫',
  '孤单': '孤独', '寂寞': '孤独',
};

function resolveEmotionLabel(raw) {
  if (raw === null || raw === undefined) return null;
  const label = String(raw).trim();
  if (!label) return null;
  if (emotionInfo(label)) return label;
  const lower = label.toLowerCase();
  if (EMOTION_ALIASES[lower]) return EMOTION_ALIASES[lower];
  if (EMOTION_ALIASES[label]) return EMOTION_ALIASES[label];
  const byContains = EMOTIONS.find((e) => label.includes(e.label));
  if (byContains) return byContains.label;
  const aliasKey = Object.keys(EMOTION_ALIASES).find((k) =>
    /[\u4e00-\u9fa5]/.test(k) ? label.includes(k) : lower.includes(k),
  );
  return aliasKey ? EMOTION_ALIASES[aliasKey] : null;
}

function asText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((v) => asText(v)).filter(Boolean).join('');
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    return Object.values(value).map((v) => asText(v)).filter(Boolean).join(' ');
  }
  return '';
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    emotions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', enum: EMOTION_LABELS },
          weight: { type: 'number' },
        },
        required: ['label', 'weight'],
        additionalProperties: false,
      },
    },
    moodScore: { type: 'integer' },
    summary: { type: 'string' },
    keywords: { type: 'array', items: { type: 'string' } },
    tone: { type: 'string' },
    insight: { type: 'string' },
    comfort: { type: 'string' },
  },
  required: ['emotions', 'moodScore', 'summary', 'keywords', 'tone', 'insight', 'comfort'],
  additionalProperties: false,
};

function sanitizeAnalysis(obj, fallback) {
  if (!obj || typeof obj !== 'object') return fallback;

  let emotions = [];
  const rawEmotions = Array.isArray(obj.emotions)
    ? obj.emotions
    : typeof obj.emotions === 'string'
      ? [obj.emotions]
      : [];
  for (let i = 0; i < rawEmotions.length && emotions.length < 3; i += 1) {
    const item = rawEmotions[i];
    let rawLabel;
    let rawWeight;
    if (Array.isArray(item)) {
      rawLabel = item[0];
      rawWeight = item[1];
    } else if (typeof item === 'string') {
      rawLabel = item;
    } else if (item && typeof item === 'object') {
      rawLabel = item.label ?? item.emotion ?? item.name ?? item.type;
      rawWeight = item.weight ?? item.score ?? item.value ?? item.probability;
    }
    const label = resolveEmotionLabel(rawLabel);
    if (!label || emotions.some((e) => e.label === label)) continue;
    let weightRaw = Number(rawWeight);
    if (!Number.isFinite(weightRaw)) weightRaw = 0.9 - i * 0.2;
    else if (weightRaw > 1) weightRaw = weightRaw > 10 ? weightRaw / 100 : weightRaw / 10;
    const weight = Math.min(1, Math.max(0.15, weightRaw));
    emotions.push({ label, weight: Math.round(weight * 100) / 100 });
  }
  emotions.sort((a, b) => b.weight - a.weight);
  emotions = emotions.slice(0, 3);
  if (!emotions.length) return fallback;

  let moodScore = Number(typeof obj.moodScore === 'string' ? obj.moodScore.replace(/[^\d.-]/g, '') : obj.moodScore);
  if (!Number.isFinite(moodScore)) moodScore = moodFromLabels(emotions.map((e) => e.label)) ?? 55;
  moodScore = Math.max(5, Math.min(95, Math.round(moodScore)));
  // 防止模型给出过于极端的分数（例如把“焦虑+疲惫”打成 1 分）：与情绪标签推算值偏差过大时收回来
  const labelMood = moodFromLabels(emotions.map((e) => e.label));
  if (labelMood !== null) {
    const lower = Math.max(5, labelMood - 22);
    const upper = Math.min(95, labelMood + 22);
    if (moodScore < lower) moodScore = lower;
    if (moodScore > upper) moodScore = upper;
  }

  const summaryRaw = asText(obj.summary).trim();
  const summary = summaryRaw ? truncateAtSentence(summaryRaw, 60) : fallback.summary;
  const keywords = Array.isArray(obj.keywords)
    ? [...new Set(obj.keywords.map((k) => String(k).trim()).filter(Boolean))].slice(0, 5)
    : typeof obj.keywords === 'string'
      ? [obj.keywords.trim()].filter(Boolean)
      : fallback.keywords;
  const toneRaw = asText(obj.tone).trim();
  const tone = toneRaw ? truncateAtSentence(toneRaw, 24) : fallback.tone;

  let insight;
  if (obj.insight !== undefined && obj.insight !== null) {
    insight = asText(obj.insight).trim().replace(/^["“「『]+|["”」』]+$/g, '').replace(/\s*\n+\s*/g, ' ');
    if (insight.length < 6) insight = '';
    else if (insight.length > 190) insight = truncateAtSentence(insight, 190);
  } else {
    insight = fallback.insight || '';
  }
  const comfort = cleanParagraph(asText(obj.comfort), fallback.comfort, 280);

  return {
    emotions,
    moodScore,
    summary,
    keywords: keywords.length ? keywords : fallback.keywords,
    tone,
    insight,
    comfort,
    engine: 'llm',
    analyzedAt: new Date().toISOString(),
  };
}

async function llmAnalyze(content, date, manualEmotions = [], memories = []) {
  const manual = cleanManualEmotions(manualEmotions);
  const system =
    '你是一位温柔、敏锐、有分寸的倾听者，擅长读懂日记字里行间没说出口的部分，也会认真记住一个人走过的路。你不做心理诊断，不说教，不喊口号。你只输出 JSON。';
  const user = `下面是一位用户新写的日记${memories.length ? '，以及 TA 之前的一部分日记' : ''}。请结合 TA 过去的记录，做一次有深度的情绪分析，并写一段既安慰又点出问题的心里话。

【可用的情绪标签】（emotions 里的 label 必须严格从中选择）：
${EMOTION_LABELS.join('、')}

【TA 之前的日记（按时间从近到远，供你理解 TA 的处境、变化和反复出现的主题）】
${formatMemoriesForPrompt(memories)}

【现在要分析的新日记】
日期：${date || '未知'}
用户自己标记的情绪：${manual.length ? manual.join('、') : '未标记'}
正文：
${content}

【分析要求】
1. emotions：按主导程度从高到低最多 3 个，weight 在 0 到 1 之间。用户自己标记的情绪只作参考：和文本一致就纳入，文本更复杂时以文本为准。
2. moodScore：0 到 100 的整数，越低越消极。结合全文与过往经历判断，不要因为一两个词剧烈波动；通常在 15 到 90 之间，只有极端情况才靠近两端。如果是在长期低谷里的一点小亮光，要体现那种“累但还撑着”的复杂感。
3. summary：不超过 40 字，点出【当前新日记】真正的核心，不要复述第一句，不要提旧日记里的事。
4. keywords：2 到 5 个最能代表【当前新日记】的词，必须出自当前这篇日记。
5. tone：不超过 20 字的语气描述。
6. insight：“记忆里的回声”，1 到 2 句。仔细对比【TA 之前的日记】：如果这次的感受和过去某篇有呼应——同样的担忧反复出现、同一个人或同一件事、往年今日、从上次的低谷里慢慢走出来、某个一直放不下的点——就自然地点出来；引用旧日记时必须明确说明那是过去（例如“你在 2025-10-21 写过……”），不能把旧日记里的事说成是今天发生的。如果确实没有明显联系，就返回空字符串 ""，不要硬凑，更不要编造。
7. comfort：一段写给“此刻写下这篇日记的人”的话，严格控制在 2 到 4 句、总长不超过 120 个汉字，不要写成长信。这是整次分析里最重要的一段，请认真写：
   - 只回应当前这篇日记里真实写到的事和感受，引用其中的细节，让 TA 觉得被认真读过、被看见；不要编造今天日记里没有的原因、事件或人物，不要把旧日记里与今天无关的具体事件（比如过去的工作、升职等）搬进来；
   - 先具体地接住 TA 此刻的情绪，再给一个温柔但诚实的分析或新视角；如果合适，可以轻轻联系 TA 过去走过的路，但必须是在说“过去”；
   - 像一个很懂 TA 的朋友在深夜回消息：口语化、自然、有温度，可以有停顿、犹豫或叹息，可以有“我”的感受（例如“我读到这里的时候停了一下”）；不要用“亲爱的”“宝贝”这类称呼；
   - 不要用“首先/其次/综上所述/建议你/你应该/相信你一定可以/一切都会好起来/未来可期”这类模板话；不要空喊加油；不要滥用“抱抱你”“你已经很棒了”；不要列点，不要表情符号，不要替 TA 下结论；
   - 允许留白和不确定（例如“我也不知道这算不算好起来”“可能你自己也还没想明白”），但不要敷衍；
   - 不要说“根据你的日记”“从你之前的记录来看”这种机械的话，要像本来就知道一样自然地提起。
8. 不要编造日记里没有的事实，不要下医学诊断。输出前请自查：summary 和 comfort 里提到的每一件事，都必须能在【当前新日记】里找到依据。

只输出一个 JSON 对象，不要输出任何解释或代码块标记：
{"emotions":[{"label":"情绪标签","weight":0.8}],"moodScore":0到100的整数,"summary":"...","keywords":["..."],"tone":"...","insight":"...","comfort":"..."}`;

  const raw = await chatCompletion(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.65, maxTokens: 2400, json: true, jsonSchema: { name: 'emotion_analysis', schema: ANALYSIS_SCHEMA } },
  );
  const fallback = localAnalyze(content, manual, date, memories);
  let parsed;
  try {
    parsed = extractJson(raw);
  } catch {
    console.error('[analyze] 模型返回的 JSON 无法解析，原始输出：\n', String(raw || '').slice(0, 1200));
    const snippet = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    throw new Error(`模型没有返回合法 JSON${snippet ? `（输出开头：${snippet}…）` : ''}`);
  }
  const result = sanitizeAnalysis(parsed, fallback);
  if (result.engine !== 'llm') {
    result.note = 'AI 返回的情绪标签不在可识别范围内，已改用本地分析';
  }
  return result;
}

export async function analyzeEntryContent({ content, manualEmotions = [], date = '', memories = [] }) {
  if (llmAvailable()) {
    try {
      return await llmAnalyze(content, date, manualEmotions, memories);
    } catch (e) {
      const local = localAnalyze(content, manualEmotions, date, memories);
      local.note = `AI 分析失败，已使用本地分析：${e.message}`;
      return local;
    }
  }
  return localAnalyze(content, manualEmotions, date, memories);
}
