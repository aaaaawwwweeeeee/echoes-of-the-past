import type { EmotionInfo, Entry } from './types';

export const EMOTIONS: EmotionInfo[] = [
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

export const EMOTION_MAP: Record<string, EmotionInfo> = Object.fromEntries(
  EMOTIONS.map((e) => [e.label, e]),
);

export function emotionColor(label: string): string {
  return EMOTION_MAP[label]?.color ?? '#9c9488';
}

export function moodFromLabels(labels: string[] = []): number | null {
  const valid = labels.filter((l) => EMOTION_MAP[l]);
  if (!valid.length) return null;
  return Math.round(valid.reduce((sum, l) => sum + EMOTION_MAP[l].score, 0) / valid.length);
}

export function effectiveMood(entry: Entry): number | null {
  if (entry.aiAnalysis && Number.isFinite(entry.aiAnalysis.moodScore)) return entry.aiAnalysis.moodScore;
  return moodFromLabels(entry.manualEmotions);
}

export function moodWord(score: number | null): string {
  if (score === null) return '未记录';
  if (score >= 75) return '晴朗';
  if (score >= 58) return '平和';
  if (score >= 42) return '多云';
  if (score >= 28) return '阴雨';
  return '风暴';
}

export function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatCnDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${y} 年 ${m} 月 ${d} 日`;
}

export function formatMonthDay(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  if (!m || !d) return dateStr;
  return `${m} 月 ${d} 日`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function yearsBetween(dateStr: string, ref = todayLocal()): number {
  return Math.max(0, Number(ref.slice(0, 4)) - Number(dateStr.slice(0, 4)));
}

export const WRITING_PROMPTS = [
  '今天最让我印象深刻的一件事是……',
  '此刻我心里最真实的感受是……',
  '如果一年后的我看到这篇日记，我想对 TA 说……',
];
