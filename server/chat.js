import { chatCompletion } from './llm.js';
import { llmAvailable } from './store.js';
import { clipCorpus } from './persona.js';
import { EMOTION_LABELS } from './analyze.js';

function hashStr(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function pick(list, seed, offset = 0) {
  return list[(seed + offset) % list.length];
}

function bigrams(text) {
  const chunks = String(text).match(/[\u4e00-\u9fa5A-Za-z]{2,}/g) || [];
  const set = new Set();
  for (const chunk of chunks) {
    if (chunk.length === 2) set.add(chunk);
    for (let i = 0; i < chunk.length - 1; i += 1) set.add(chunk.slice(i, i + 2));
  }
  return [...set];
}

const STOP_BIGRAMS = new Set([
  '那天', '那时', '时候', '记得', '还记', '现在', '要不', '不要', '怎么', '什么', '我们', '你们',
  '自己', '知道', '可以', '这个', '那个', '还是', '已经', '不过', '如果', '因为', '所以', '后来',
  '过的', '过得', '怎么', '么样', '其实', '真的', '是不是', '有没有', '你还', '得那', '那一',
  '有点', '觉得', '感觉', '今天', '一直', '应该', '可能', '然后', '但是', '就是', '只是', '不会',
  '不能', '一起', '不想', '还记', '记那', '得那', '那年', '以前',
]);

function findRelatedEntry(message, entries) {
  const dateMatch = message.match(/\d{4}-\d{2}-\d{2}/);
  if (dateMatch) {
    const exact = entries.find((e) => e.date === dateMatch[0]);
    if (exact) return exact;
  }
  const tokens = bigrams(message).filter((t) => !STOP_BIGRAMS.has(t) && !/^\d+$/.test(t));
  const emotionsInMsg = EMOTION_LABELS.filter((l) => message.includes(l));
  let best = null;
  let bestScore = 0;
  for (const entry of entries) {
    let score = 0;
    for (const t of tokens) {
      if (entry.content.includes(t)) score += 1;
    }
    for (const label of emotionsInMsg) {
      const labels = [
        ...entry.manualEmotions,
        ...(entry.aiAnalysis?.emotions || []).map((e) => e.label),
      ];
      if (labels.includes(label)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  return bestScore >= 2 ? best : null;
}

function sentenceFrom(entry, seed = 0, message = '') {
  const sentences = String(entry.content)
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  if (!sentences.length) return entry.content.slice(0, 40);
  const candidates = sentences.filter((s) => s.length <= 46);
  const pool = candidates.length ? candidates : sentences;
  const tokens = bigrams(message).filter((t) => !STOP_BIGRAMS.has(t) && !/^\d+$/.test(t));
  if (tokens.length) {
    let best = null;
    let bestScore = 0;
    for (const s of pool) {
      let score = 0;
      for (const t of tokens) if (s.includes(t)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) return best.slice(0, 50);
  }
  return pick(pool, seed).slice(0, 50);
}

/** 给对话用的背景资料：只描述处境、近况和在意的事，不把口头禅/固定腔调喂给模型 */
function profileContextForChat(profile) {
  const lines = [];
  lines.push(`称呼：${profile.nickname || '过去的你'}`);
  if (profile.voiceSummary) lines.push(`当时的整体状态：${profile.voiceSummary}`);
  if (profile.recentLife) lines.push(`当时的生活近况：${profile.recentLife}`);
  if (profile.values?.length) {
    lines.push(`那时相信和看重的事：\n${profile.values.map((v) => `  - ${v}`).join('\n')}`);
  }
  if (profile.worries?.length) {
    lines.push(`那时担心和纠结的事：\n${profile.worries.map((w) => `  - ${w}`).join('\n')}`);
  }
  return lines.join('\n');
}

function localReply({ profile, entries, userMessage, yearsAgo }) {
  const msg = String(userMessage).trim();
  const seed = hashStr(msg + '|' + (profile.nickname || ''));
  const values = profile.values?.length ? profile.values : ['想把眼前的日子认真过好'];
  const value = pick(values, seed);
  let value2 = values.length > 1 ? pick(values, seed, 1) : '';
  if (value2 === value) value2 = '';
  const worry = pick(profile.worries?.length ? profile.worries : ['以后到底会怎么样'], seed);
  const quoteEntry = findRelatedEntry(msg, entries);
  const quote = quoteEntry ? sentenceFrom(quoteEntry, seed, msg) : null;
  const quoteWhen = quoteEntry ? quoteEntry.date : '';
  const sigQuote = profile.signatureQuotes?.[0]?.text || null;

  const isGreeting = /^(你好|嗨|hi|hello|在吗|喂|嘿|哈喽)/i.test(msg);
  const isAdvice = /要不要|该不该|怎么办|怎么选|纠结|犹豫|换工作|辞职|分手|离开|留下|继续|放弃|选哪|能不能|可不可以|值得吗|应不应该/.test(msg);
  const isFutureTell = /我现在|后来我|后来的我|我已经|我终于|我成了|我变成|这两年|三年后|几年后|我结婚了|我毕业了|我换了/.test(msg);
  const isAboutPast = /还记得|记得|那天|当时|那时候|那年|以前/.test(msg);
  const isAskingMood = /你.*(开心|难过|累|好吗|怎么样)|那时候.*(心情|状态)/.test(msg);
  const fromFuture = yearsAgo > 0 ? `从 ${yearsAgo} 年后` : '从以后';

  if (isGreeting) {
    return `嗯？你是谁……怎么突然跟我说话。你说你是${fromFuture}过来的我？别逗了。${pick(['我这边刚合上日记本，脑子里还乱乱的。', '我今天还有一堆事没想明白呢。', '你那边……现在几点了？'], seed)}`;
  }

  if (isFutureTell) {
    const lowMood = profile.worries?.length > 0;
    const react = lowMood
      ? pick(['那……后来到底怎么样了？我是不是还在硬撑？', '等一下，你先告诉我，那些让我睡不着的事，后来解决了吗？', '听你这么说，我有点不敢往下问了。不过，你还是说说吧。'], seed)
      : pick(['快说说，后来的我，有没有做成想做的事？', '真的吗？那你快告诉我，后来到底怎么样了！', '听起来像另一个世界的事……你真的是我吗？'], seed);
    return `等等，你说什么？你是${fromFuture}过来的我？……${react}`;
  }

  if (isAdvice) {
    const parts = [];
    parts.push(`${pick(['说实话，', '老实说，', '这个我还真说不好。'], seed)}要是问我那时候的想法——那时候我看重的东西很具体：${value}。`);
    parts.push(`但我那时候最放不下的还是${worry}，所以真到了要选的时候，大概也会犹豫很久。`);
    if (value2) parts.push(`不过有一点我挺确定：${value2}。`);
    if (quote) parts.push(`我在 ${quoteWhen} 写过一句：「${quote}」，现在回头看还是这么觉得。`);
    parts.push(pick(['不过……你自己心里，是不是其实已经有答案了？', '你呢，你现在更想选哪边？', '我可能帮不了你做决定，但你可以跟我说说，你在怕什么。'], seed));
    return parts.join('');
  }

  if (isAboutPast) {
    const q = quote || sigQuote;
    const said = q ? (quote ? `我在 ${quoteWhen} 写下的是：「${q}」。` : `我写过：「${q}」。`) : '';
    const tail = pick(['那时候的日子，现在想想挺远的了。', '你还记得啊，我自己都快忘了。', '我那天写完还发了会儿呆。'], seed);
    return `当然记得。${said}${tail} 你现在那边，是什么时候了？`;
  }

  if (isAskingMood) {
    return `你问我吗？说不上好也说不上坏吧。${quote ? `就像我写的：「${quote}」。` : ''}反正日子还得往下过。你呢，你那边怎么样？`;
  }

  const parts = [];
  parts.push(pick(['嗯……我在听。', '你慢慢说，我不急。', '我听着呢。'], seed) + '你说的这些，离我还挺远的。');
  if (quote) parts.push(`我只知道我现在写下的是：「${quote}」。`);
  else if (sigQuote) parts.push(`我现在大概会写：「${sigQuote}」。`);
  parts.push(
    pick(
      ['你现在那边，是什么季节？', '后来的你，还会为一点小事高兴半天吗？', '那你还记得，我那时候最在意的是什么吗？', '你过得还好吗？', '跟我说说，这几年都发生了什么？'],
      seed,
      1,
    ),
  );
  return parts.join('');
}

export async function generateReply({ persona, entries, scope, messages, yearsAgo }) {
  const profile = persona.profile;
  const userMessage = messages[messages.length - 1]?.content || '';

  if (llmAvailable()) {
    try {
      const startYear = scope.start.slice(0, 4);
      const endYear = scope.end.slice(0, 4);
      const timeDesc = startYear === endYear ? `${startYear} 年` : `${scope.start} 至 ${scope.end}`;
      const system = `你现在要扮演“${yearsAgo} 年前的用户本人”——不是助手，不是旁观者，就是那个时候的“我”。现在的用户正在和过去的你对话。

【时间】你所在的时间是 ${timeDesc}（约 ${yearsAgo} 年前）。你不拥有这段时间之后的信息，不要假装知道后来发生了什么。
【你当时的处境与想法】（只是帮你理解那时候的自己，不是台词）
${profileContextForChat(profile)}
【你当时的日记（这是你的真实记忆，不要逐条复述，也不要说出“日记里写”这种话）】
${clipCorpus(entries, 5000)}
【说话规则】
- 用第一人称“我”回复，直接对“现在的我”说话，可以叫对方“你”。就像一个普通人在和未来的自己聊天：围绕对方刚说的话，结合你当时的处境、情绪和真实记忆自然回应。
- 严格保持那时的价值观、认知和情绪状态；对方提到后来发生的事，用那时的立场去惊讶、担心、好奇或不服；对方问建议时，就根据你当时在意的、担心的和经历过的事来回答，而不是泛泛而谈。
- 不要刻意使用、模仿或重复口头禅、口癖和标志性措辞。即使上面的资料或日记原文里反复出现某些词，也不要把它们当成每句都要带的口头禅；不要为了“像”而表演某种腔调，用自然、日常的口语回答就好。
- 只输出你说出来的话，不要写括号里的动作、神态或舞台提示（例如“（叹了口气）”“（看着窗外）”）。
- 回复简短自然，2～5 句，不要列点，不要用 Markdown 标题，不要说教。
- 不要自称 AI、模型或助手，也不要说“根据记录”。如果被问到是不是 AI，就按那时的自己自然地反问或岔开。
- 只输出你说的话，不要加“我：”之类的前缀。`;

      const history = messages.slice(-16).map((m) => ({
        role: m.role === 'self' ? 'assistant' : 'user',
        content: m.content,
      }));
      const content = await chatCompletion(
        [{ role: 'system', content: system }, ...history],
        { temperature: 0.9, maxTokens: 900, timeoutMs: 60000 },
      );
      const cleaned = String(content || '')
        .trim()
        .replace(/^(我|过去的你|那时的你|现在的你)[:：]\s*/, '');
      if (cleaned) return { content: cleaned, engine: 'llm' };
    } catch (e) {
      const fallback = localReply({ profile, entries, scope, userMessage, yearsAgo });
      return { content: fallback, engine: 'local', note: `AI 回复失败，已使用离线模拟：${e.message}` };
    }
  }

  return {
    content: localReply({ profile, entries, scope, userMessage, yearsAgo }),
    engine: 'local',
  };
}
