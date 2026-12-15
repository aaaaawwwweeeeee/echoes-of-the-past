export type Engine = 'llm' | 'local';

export type EmotionInfo = {
  label: string;
  group: 'positive' | 'calm' | 'low';
  score: number;
  color: string;
};

export type EntryAnalysis = {
  emotions: { label: string; weight: number }[];
  moodScore: number;
  summary: string;
  keywords: string[];
  tone?: string;
  insight?: string;
  comfort?: string;
  engine: Engine;
  analyzedAt: string;
  note?: string;
};

export type Entry = {
  id: string;
  date: string;
  content: string;
  manualEmotions: string[];
  aiAnalysis?: EntryAnalysis;
  createdAt: string;
  updatedAt: string;
  demo?: boolean;
};

export type PersonaProfile = {
  nickname: string;
  voiceSummary: string;
  catchphrases: string[];
  values: string[];
  worries: string[];
  recentLife: string;
  toneRules: string[];
  signatureQuotes: { date: string; text: string }[];
  note?: string;
};

export type Persona = {
  key: string;
  scope: { start: string; end: string };
  profile: PersonaProfile;
  engine: Engine;
  entryCount: number;
  builtAt: string;
};

export type Era = {
  key: string;
  label: string;
  start: string;
  end: string;
  count: number;
  yearsAgo: number;
};

export type Message = {
  id: string;
  role: 'user' | 'self';
  content: string;
  createdAt: string;
  engine?: Engine;
  note?: string;
};

export type Scope = {
  start: string;
  end: string;
  label: string;
};

export type ConversationSummary = {
  id: string;
  title: string;
  scope: Scope;
  messagesCount: number;
  lastMessage: string;
  updatedAt: string;
};

export type Conversation = {
  id: string;
  title: string;
  scope: Scope;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
};

export type ConversationDetail = {
  conversation: Conversation;
  persona: Persona | null;
};

export type SendMessageResponse = {
  conversation: Conversation;
  persona: Persona | null;
  reply: Message;
};

export type PublicSettings = {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  keyHint: string;
  available: boolean;
  fromEnv: boolean;
  ollama: boolean;
  disableThinking: boolean;
};

export type ChatSeed = {
  scope: Scope;
  draft?: string;
};
