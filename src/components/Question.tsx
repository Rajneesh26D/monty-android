import { Check, X } from 'lucide-react';
import type { Kind, Question } from '../../shared/types';
import { triggerHaptic } from '../services/haptics';
export function Choices({
  question,
  answers,
  onChoose,
  reveal = false,
  disabled = false,
}: {
  question: Question;
  answers: Record<string, Kind>;
  onChoose: (id: string, kind: Kind) => void;
  reveal?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="options">
      {question.options.map((option, index) => {
        const selected = answers[option.id],
          correct = selected === option.kind;
        return (
          <div
            className={'option ' + (reveal ? (correct ? 'correct' : 'incorrect') : '')}
            key={option.id}
          >
            <div className="option-heading">
              <span className="option-letter">{String.fromCharCode(65 + index)}</span>
              <strong>{option.term}</strong>
              {reveal && (
                <span className="option-verdict">
                  {correct ? (
                    <>
                      <Check size={16} aria-hidden="true" />
                      <span className="verdict-label">Correct</span>
                    </>
                  ) : (
                    <>
                      <X size={16} aria-hidden="true" />
                      <span className="verdict-label">Wrong</span>
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="classify" role="group" aria-label={`Classify ${option.term}`}>
              {(['ant', 'syn'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected === kind}
                  className={selected === kind ? `kind-${kind}` : ''}
                  onClick={() => {
                    triggerHaptic('light');
                    onChoose(option.id, kind);
                  }}
                >
                  <Check className="choice-check" size={14} strokeWidth={3} aria-hidden="true" />
                  {kind === 'ant' ? 'Antonym' : 'Synonym'}
                </button>
              ))}
            </div>
            {reveal && (
              <div className="explanation">
                <b>{option.kind === 'syn' ? 'Synonym' : 'Antonym'}.</b>{' '}
                {option.explanation ||
                  `${option.term} is listed as ${option.kind === 'syn' ? 'a similar' : 'an opposite'} term for ${question.entry.word}${question.entry.meaningEn ? ` (${question.entry.meaningEn})` : ''}.`}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
