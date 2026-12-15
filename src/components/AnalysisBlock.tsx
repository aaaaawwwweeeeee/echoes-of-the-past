import type { Entry } from '../types';
import { effectiveMood, emotionColor, moodWord } from '../emotions';
import { EmotionTag, EngineTag, Icon } from './ui';

function moodColor(score: number): string {
  if (score >= 72) return '#d2a03c';
  if (score >= 58) return '#7f9a5a';
  if (score >= 42) return '#8a86a8';
  if (score >= 28) return '#b0774a';
  return '#5f7fa8';
}

export function EntryEmotionTags({ entry, small }: { entry: Entry; small?: boolean }) {
  const labels = entry.aiAnalysis?.emotions.map((e) => e.label) || entry.manualEmotions;
  if (!labels.length) return null;
  return (
    <span className="tag-row inline-tags">
      {labels.slice(0, 2).map((label) => (
        <EmotionTag key={label} label={label} small={small} />
      ))}
    </span>
  );
}

export default function AnalysisBlock({ entry }: { entry: Entry }) {
  const ai = entry.aiAnalysis;
  const mood = effectiveMood(entry);
  return (
    <div className="analysis">
      {entry.manualEmotions.length > 0 && (
        <div className="analysis-row">
          <span className="analysis-label">我标记的心情</span>
          <span className="tag-row">
            {entry.manualEmotions.map((label) => (
              <EmotionTag key={label} label={label} />
            ))}
          </span>
        </div>
      )}

      {ai ? (
        <>
          <div className="analysis-quote">
            <span className="quote-mark">“</span>
            {ai.summary}
          </div>

          {ai.comfort && (
            <div className="analysis-comfort">
              <div className="comfort-label">
                <Icon name="spark" size={13} />
                给此刻的你
              </div>
              <p className="comfort-text">{ai.comfort}</p>
            </div>
          )}

          {ai.insight && (
            <div className="analysis-insight">
              <span className="insight-label">记忆里的回声</span>
              <p className="insight-text">{ai.insight}</p>
            </div>
          )}

          <div className="analysis-row">
            <span className="analysis-label">{ai.engine === 'llm' ? 'AI 读到的情绪' : '情绪信号'}</span>
            <div className="emotion-bars">
              {ai.emotions.map((e) => {
                const color = emotionColor(e.label);
                return (
                  <div className="emotion-bar-row" key={e.label}>
                    <span className="emotion-bar-label">
                      <i style={{ background: color }} />
                      {e.label}
                    </span>
                    <span className="emotion-bar-track">
                      <span
                        className="emotion-bar-fill"
                        style={{ width: `${Math.round(Math.max(0.08, e.weight) * 100)}%`, background: color }}
                      />
                    </span>
                    <span className="emotion-bar-pct">{Math.round(e.weight * 100)}%</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="analysis-meter">
            <div className="mood-meter">
              <span className="analysis-label">综合心情</span>
              <span className="mood-meter-track">
                <span
                  className="mood-meter-fill"
                  style={{ width: `${mood ?? 0}%`, background: moodColor(mood ?? 50) }}
                />
              </span>
              <span className="mood-score">
                {mood}
                <small>
                  /100 · {moodWord(mood)}
                </small>
              </span>
            </div>
            <EngineTag engine={ai.engine}>{ai.engine === 'llm' ? 'AI 分析' : '本地分析'}</EngineTag>
          </div>

          {ai.tone && <div className="analysis-tone">语气：{ai.tone}</div>}
          {ai.keywords.length > 0 && (
            <div className="tag-row keyword-row">
              {ai.keywords.map((k) => (
                <span className="keyword" key={k}>
                  #{k}
                </span>
              ))}
            </div>
          )}
          {ai.note && <div className="analysis-note">{ai.note}</div>}
        </>
      ) : (
        <div className="analysis-empty">还没有情绪分析。</div>
      )}
    </div>
  );
}
