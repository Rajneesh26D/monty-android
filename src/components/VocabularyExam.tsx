import { ArrowLeft, ArrowRight, Bookmark, RotateCcw } from 'lucide-react';
import { presentQuestions } from '../core/quizOrder';
import type { Kind, QuizTest } from '../../shared/types';
import type { useAttemptClock } from './useAttemptClock';
import { Choices } from './Question';
import { ComputerExam } from './ComputerExam';
import { QuestionTracker } from './QuestionTracker';
import { navigateAttempt } from '../core/computerExam';

export function VocabularyExam({
  test,
  timer,
  onUpdate,
  onExit,
  onHome,
  onSubmit,
  saved,
  onBookmark,
}: {
  test: QuizTest;
  timer: ReturnType<typeof useAttemptClock>;
  onUpdate: (change: (test: QuizTest) => QuizTest) => Promise<unknown>;
  onExit: () => void;
  onHome: () => void;
  onSubmit: () => Promise<unknown>;
  saved: boolean;
  onBookmark: () => void;
}) {
  const draft = test.draft!,
    questions = presentQuestions(test.questions, draft),
    index = Math.min(draft.index, Math.max(0, questions.length - 1)),
    q = questions[index],
    answers = draft.answers[q.id] ?? {};
  const ids = questions.map((q) => q.id);
  const answered = (id: string) =>
    test.questions.find((q) => q.id === id)!.options.every((o) => !!draft.answers[id]?.[o.id]);

  if (test.mode === 'quiz') {
    const allChosen = q.options.every((o) => !!answers[o.id]);
    const patchDraft = (
      fn: (d: NonNullable<QuizTest['draft']>) => NonNullable<QuizTest['draft']>,
    ) =>
      onUpdate((t) => (t.draft && t.draft.id === draft.id ? { ...t, draft: fn(t.draft) } : t));
    const move = (next: number) => {
      const clamped = Math.min(Math.max(0, next), questions.length - 1);
      void patchDraft((d) => ({
        ...d,
        index: clamped,
        visited: [...new Set([...(d.visited ?? []), q.id, questions[clamped].id])],
      }));
    };
    const exitQuiz = () => {
      void onUpdate((t) =>
        t.draft && t.draft.id === draft.id ? { ...t, draft: undefined } : t,
      ).finally(onExit);
    };

    return (
      <section className="practice-reader active-quiz" aria-label="Vocabulary quiz mode">
        <div className="quiz-mode-bar">
          <button type="button" className="back-button" onClick={exitQuiz}>
            <ArrowLeft size={17} /> Exit quiz
          </button>
          <span className="eyebrow">Quiz Mode · Untimed · No score</span>
        </div>

        <div className="page-heading">
          <h1>{test.name}</h1>
        </div>

        <QuestionTracker
          practice
          ids={ids}
          index={index}
          answered={answered}
          visited={[...(draft.visited ?? []), q.id]}
          onNavigate={move}
        />

        <div className="question-meta">
          <span>
            Word {index + 1} / {questions.length}
          </span>
          <button
            type="button"
            className="icon-button bookmark"
            aria-label={saved ? 'Remove bookmark' : 'Bookmark word'}
            aria-pressed={saved}
            onClick={onBookmark}
          >
            <Bookmark size={21} fill={saved ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="quiz-head">
          <p className="cbt-word-instruction">Classify each option as a synonym or antonym of:</p>
          <h1>{q.entry.word}</h1>
          {allChosen && (
            <div className="answer-note">
              <strong>{q.entry.meaningEn}</strong>
              {q.entry.meaningHi && <p lang="hi">{q.entry.meaningHi}</p>}
              {q.entry.mnemonic && <p className="muted">{q.entry.mnemonic}</p>}
            </div>
          )}
        </div>

        <Choices
          question={q}
          answers={answers}
          reveal={allChosen}
          disabled={allChosen}
          onChoose={(id, kind) =>
            void patchDraft((d) => ({
              ...d,
              visited: [...new Set([...(d.visited ?? []), q.id])],
              answers: { ...d.answers, [q.id]: { ...d.answers[q.id], [id]: kind } },
            }))
          }
        />

        {Object.keys(answers).length > 0 && (
          <button
            type="button"
            className="text-button"
            onClick={() =>
              void patchDraft((d) => {
                const next = { ...d.answers };
                delete next[q.id];
                return { ...d, answers: next };
              })
            }
          >
            <RotateCcw size={15} /> Retry Q
          </button>
        )}

        <div className="question-nav">
          <button
            type="button"
            className="secondary"
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ArrowLeft size={16} /> Previous
          </button>
          <button
            type="button"
            className="primary"
            disabled={index >= questions.length - 1}
            onClick={() => move(index + 1)}
          >
            Next <ArrowRight size={16} />
          </button>
        </div>
      </section>
    );
  }

  const change = (fn: (d: NonNullable<QuizTest['draft']>) => NonNullable<QuizTest['draft']>) =>
    onUpdate((t) =>
      t.draft && t.draft.id === draft.id
        ? { ...t, draft: fn({ ...t.draft, clock: timer.capture() }) }
        : t,
    );
  const navigate = (action: 'jump' | 'save-next' | 'review-next', targetIndex?: number) =>
    change((d) => navigateAttempt(d, ids, action, targetIndex));
  const choose = (id: string, kind: Kind) =>
    void change((d) => ({
      ...d,
      visited: [...new Set([...(d.visited ?? []), q.id])],
      answers: { ...d.answers, [q.id]: { ...d.answers[q.id], [id]: kind } },
    }));
  return (
    <ComputerExam
      title={test.name}
      section="Vocabulary"
      ids={ids}
      index={draft.index}
      answered={answered}
      visited={[...(draft.visited ?? []), ...Object.keys(draft.answers)]}
      marked={draft.marked}
      timer={timer}
      saved={saved}
      onBookmark={onBookmark}
      onMove={(targetIndex) => navigate('jump', targetIndex)}
      onSaveNext={() => navigate('save-next')}
      onReviewNext={() => navigate('review-next')}
      hasAnswer={Object.keys(answers).length > 0}
      onClear={() =>
        change((d) => {
          const next = { ...d.answers };
          delete next[q.id];
          return { ...d, answers: next };
        })
      }
      onExit={onExit}
      onHome={onHome}
      onSubmit={onSubmit}
    >
      <div className="quiz-head">
        <p className="cbt-word-instruction">Classify each option as a synonym or antonym of:</p>
        <h1>{q.entry.word}</h1>
      </div>
      <Choices question={q} answers={answers} onChoose={choose} disabled={timer.paused} />
    </ComputerExam>
  );
}
