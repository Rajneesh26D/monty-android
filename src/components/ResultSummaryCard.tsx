import { Check, Clock, Minus, X } from 'lucide-react';

/**
 * Accessible result summary card displaying an SVG accuracy ring and a
 * multi-segment breakdown bar paired with icon + text labels (never color-only).
 */
export function ResultSummaryCard({
  title,
  correct,
  wrong,
  unanswered,
  total,
  subtitle,
  elapsedText,
}: {
  title: string;
  correct: number;
  wrong: number;
  unanswered: number;
  total: number;
  subtitle?: string;
  elapsedText: string;
}) {
  const safeTotal = Math.max(1, total);
  const percent = Math.round((correct / safeTotal) * 100);
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, correct / safeTotal)));

  const correctPct = (correct / safeTotal) * 100;
  const wrongPct = (wrong / safeTotal) * 100;
  const unansweredPct = Math.max(0, 100 - correctPct - wrongPct);

  return (
    <div className="result-summary">
      <span className="eyebrow">Test completed</span>
      <h1>{title}</h1>

      <div className="result-ring-wrap">
        <svg
          className="result-ring"
          viewBox="0 0 120 120"
          role="img"
          aria-label={`${percent}% accuracy, ${correct} out of ${total} correct`}
        >
          <circle className="result-ring-track" cx="60" cy="60" r={radius} />
          <circle
            className="result-ring-fill"
            cx="60"
            cy="60"
            r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="result-ring-center">
          <div className="score">
            {correct}
            <span>/{total}</span>
          </div>
          <span className="result-percent">{percent}%</span>
        </div>
      </div>

      <div
        className="result-bar"
        role="img"
        aria-label={`${correct} correct, ${wrong} wrong, ${unanswered} unanswered`}
      >
        {correct > 0 && (
          <span className="result-bar-seg correct" style={{ width: `${correctPct}%` }} />
        )}
        {wrong > 0 && <span className="result-bar-seg wrong" style={{ width: `${wrongPct}%` }} />}
        {unanswered > 0 && (
          <span className="result-bar-seg skipped" style={{ width: `${unansweredPct}%` }} />
        )}
      </div>

      <div className="result-legend">
        <span className="result-legend-item correct">
          <Check size={14} strokeWidth={2.7} aria-hidden="true" />
          <span>{correct} correct</span>
        </span>
        <span className="result-legend-item wrong">
          <X size={14} strokeWidth={2.7} aria-hidden="true" />
          <span>{wrong} wrong</span>
        </span>
        <span className="result-legend-item skipped">
          <Minus size={14} strokeWidth={2.7} aria-hidden="true" />
          <span>{unanswered} unanswered</span>
        </span>
      </div>

      <div className="result-meta-row">
        <span>
          <Clock size={14} aria-hidden="true" /> Time taken: <strong>{elapsedText}</strong>
        </span>
        {subtitle && <span className="muted">{subtitle}</span>}
      </div>
    </div>
  );
}
