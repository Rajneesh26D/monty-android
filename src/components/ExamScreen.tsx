import { useState } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, RotateCcw } from 'lucide-react';
import type { Bank, Exam, AttemptClock, MCQ } from '../../shared/monty';
import { finishExam, time, examQuestions } from '../core/exams';
import { useAttemptClock } from './useAttemptClock';
import { MCQView } from './MCQView';
import { ComputerExam } from './ComputerExam';
import { QuestionTracker } from './QuestionTracker';
import { navigateAttempt } from '../core/computerExam';

function QuizModeRunner({
  test,
  bank,
  onUpdate,
  onExit,
  saved,
  onBookmark,
}: {
  test: Exam;
  bank: Bank;
  onUpdate: (fn: (t: Exam) => Exam) => Promise<unknown>;
  onExit: () => void;
  saved: (q: MCQ) => boolean;
  onBookmark: (q: MCQ) => void;
}) {
  const draft = test.draft!;
  const questions = examQuestions(test, bank);
  const index = Math.min(draft.index, Math.max(0, questions.length - 1));
  const question = questions[index];
  const selected = draft.answers[question.id];
  const visited = [...new Set([...(draft.visited ?? []), question.id])];
  const ids = questions.map((q) => q.id);

  const patchDraft = (fn: (d: NonNullable<Exam['draft']>) => NonNullable<Exam['draft']>) =>
    onUpdate((t) => (t.draft?.id === draft.id ? { ...t, draft: fn(t.draft) } : t));

  const move = (next: number) => {
    const clamped = Math.min(Math.max(0, next), questions.length - 1);
    const nextId = questions[clamped].id;
    void patchDraft((d) => ({
      ...d,
      index: clamped,
      visited: [...new Set([...(d.visited ?? []), question.id, nextId])],
    }));
  };

  const exitQuiz = () => {
    void onUpdate((t) => (t.draft?.id === draft.id ? { ...t, draft: undefined } : t)).finally(
      onExit,
    );
  };

  return (
    <section className="practice-reader active-quiz" aria-label="Quiz mode">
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
        answered={(id) => !!draft.answers[id]}
        visited={visited}
        onNavigate={move}
      />

      <div className="question-meta">
        <span>
          Question {index + 1} / {questions.length}
        </span>
        <button
          type="button"
          className="icon-button bookmark"
          aria-label={saved(question) ? 'Remove bookmark' : 'Bookmark question'}
          aria-pressed={saved(question)}
          onClick={() => onBookmark(question)}
        >
          <Bookmark size={21} fill={saved(question) ? 'currentColor' : 'none'} />
        </button>
      </div>

      <MCQView
        maths={bank.kind === 'maths'}
        question={question}
        selected={selected}
        reveal={!!selected}
        disabled={!!selected}
        sourceAttachmentId={test.attachmentId}
        onSelect={(answer) =>
          void patchDraft((d) => ({
            ...d,
            visited: [...new Set([...(d.visited ?? []), question.id])],
            answers: { ...d.answers, [question.id]: answer },
          }))
        }
      />

      {selected && (
        <button
          type="button"
          className="text-button"
          onClick={() =>
            void patchDraft((d) => {
              const answers = { ...d.answers };
              delete answers[question.id];
              return { ...d, answers };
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

export function ExamScreen({
  test,
  bank,
  onUpdate,
  onExit,
  onHome,
  onFinished,
  saved,
  onBookmark,
}: {
  test: Exam;
  bank: Bank;
  onUpdate: (fn: (t: Exam) => Exam) => Promise<unknown>;
  onExit: () => void;
  onHome: () => void;
  onFinished: () => void;
  saved: (q: MCQ) => boolean;
  onBookmark: (q: MCQ) => void;
}) {
  if (test.mode === 'quiz') {
    return (
      <QuizModeRunner
        test={test}
        bank={bank}
        onUpdate={onUpdate}
        onExit={onExit}
        saved={saved}
        onBookmark={onBookmark}
      />
    );
  }

  return (
    <TestModeRunner
      test={test}
      bank={bank}
      onUpdate={onUpdate}
      onExit={onExit}
      onHome={onHome}
      onFinished={onFinished}
      saved={saved}
      onBookmark={onBookmark}
    />
  );
}

function TestModeRunner({
  test,
  bank,
  onUpdate,
  onExit,
  onHome,
  onFinished,
  saved,
  onBookmark,
}: {
  test: Exam;
  bank: Bank;
  onUpdate: (fn: (t: Exam) => Exam) => Promise<unknown>;
  onExit: () => void;
  onHome: () => void;
  onFinished: () => void;
  saved: (q: MCQ) => boolean;
  onBookmark: (q: MCQ) => void;
}) {
  const draft = test.draft!,
    questions = examQuestions(test, bank),
    question = questions[draft.index];
  const persist = async (clock: AttemptClock) =>
    onUpdate((t) => (t.draft?.id === draft.id ? { ...t, draft: { ...t.draft, clock } } : t));
  const finish = async (clock: AttemptClock) => {
    await onUpdate((t) =>
      t.draft?.id === draft.id ? finishExam({ ...t, draft: { ...t.draft, clock } }, bank) : t,
    );
    onFinished();
  };
  const timer = useAttemptClock(draft.id, question.id, draft.clock, persist, finish);
  const change = (fn: (d: NonNullable<Exam['draft']>) => NonNullable<Exam['draft']>) =>
    onUpdate((t) =>
      t.draft?.id === draft.id
        ? { ...t, draft: fn({ ...t.draft, clock: { ...timer.capture()! } }) }
        : t,
    );
  const ids = questions.map((q) => q.id);
  const navigate = async (action: 'jump' | 'save-next' | 'review-next', index?: number) => {
    await change((d) => navigateAttempt(d, ids, action, index));
  };
  return (
    <ComputerExam
      title={test.name}
      section={bank.kind === 'maths' ? 'Mathematics' : 'English'}
      ids={ids}
      index={draft.index}
      answered={(id) => !!draft.answers[id]}
      visited={draft.visited}
      marked={draft.marked}
      timer={timer}
      saved={saved(question)}
      onBookmark={() => onBookmark(question)}
      onMove={(index) => navigate('jump', index)}
      onSaveNext={() => navigate('save-next')}
      onReviewNext={() => navigate('review-next')}
      hasAnswer={!!draft.answers[question.id]}
      onClear={() =>
        change((d) => {
          const answers = { ...d.answers };
          delete answers[question.id];
          return { ...d, answers };
        })
      }
      onExit={onExit}
      onHome={onHome}
      onSubmit={() => finish(timer.capture()!)}
    >
      <MCQView
        exam
        maths={bank.kind === 'maths'}
        question={question}
        selected={draft.answers[question.id]}
        disabled={timer.paused}
        sourceAttachmentId={test.attachmentId}
        onSelect={(answer) =>
          void change((d) => ({
            ...d,
            visited: [...new Set([...(d.visited ?? []), question.id])],
            answers: { ...d.answers, [question.id]: answer },
          }))
        }
      />
    </ComputerExam>
  );
}
export function ExamAnalysis({
  test,
  bank,
  hide,
  onHide,
  onBack,
  saved,
  onBookmark,
  initialIndex = 0,
}: {
  initialIndex?: number;
  test: Exam;
  bank: Bank;
  hide: boolean;
  onHide: (v: boolean) => void;
  onBack: () => void;
  saved: (q: MCQ) => boolean;
  onBookmark: (q: MCQ) => void;
}) {
  const [index, setIndex] = useState(initialIndex),
    [answers, setAnswers] = useState<Record<string, string>>({}),
    [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const questions = examQuestions(test, bank, true);
  const q = questions[index],
    show = !hide || revealed[q.id];
  return (
    <>
      <button className="back-button" onClick={onBack}>
        <ArrowLeft size={17} /> Result
      </button>
      <div className="review-toggle">
        <label>
          <span>
            Reattempt mode<small>Practice without changing your result</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={hide}
            onChange={(e) => {
              onHide(e.target.checked);
              setAnswers({});
              setRevealed({});
            }}
          />
        </label>
      </div>
      <div className="question-meta">
        <label>
          Question{' '}
          <select
            aria-label="Analysis question"
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {questions.map(({ id }, i) => (
              <option key={id} value={i}>
                {i + 1}
              </option>
            ))}
          </select>{' '}
          / {questions.length}
        </label>
        <button
          className="icon-button"
          aria-label={saved(q) ? 'Remove test bookmark' : 'Bookmark test question'}
          onClick={() => onBookmark(q)}
        >
          <Bookmark size={21} fill={saved(q) ? 'currentColor' : 'none'} />
        </button>
      </div>
      <p className="question-time">
        Time spent on this question: <strong>{time(test.latest?.spent[q.id] ?? 0)}</strong>
      </p>
      <MCQView
        maths={bank.kind === 'maths'}
        question={q}
        selected={hide ? answers[q.id] : test.latest?.answers[q.id]}
        reveal={show}
        disabled={show}
        sourceAttachmentId={test.attachmentId}
        onSelect={(id) => setAnswers((a) => ({ ...a, [q.id]: id }))}
      />
      {hide && !show && (
        <button
          className="primary full"
          disabled={!answers[q.id]}
          onClick={() => setRevealed((r) => ({ ...r, [q.id]: true }))}
        >
          Save and show answer
        </button>
      )}
      <div className="question-nav">
        <button className="secondary" disabled={!index} onClick={() => setIndex((i) => i - 1)}>
          Previous
        </button>
        <button
          className="secondary"
          disabled={index === questions.length - 1}
          onClick={() => setIndex((i) => i + 1)}
        >
          Next
        </button>
      </div>
    </>
  );
}
