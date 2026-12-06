import { parseQuestionSelection, formatQuestionSelection } from '../../shared/question-selection';
import { QuestionSelection } from './QuestionSelection';
import { defaultQuizCustomization, type QuizCustomization } from '../../shared/quiz-customization';
import { useTestSetup } from './TestDuration';
import { StudyNavigator } from './StudyNavigator';
import { FolderNav } from './FolderNav';
import { ResultSummaryCard } from './ResultSummaryCard';
import { AgentStatusBar } from './AgentStatusBar';
import { PdfImportSheet } from './PdfImportSheet';
import type { ExtractionOptions } from '../pdf/extractors/types';
import { triggerHaptic } from '../services/haptics';
import { PdfCard } from './PdfCard';
import { StudyContent } from './StudyContent';
import { useEffect, useRef, useState } from 'react';
import { useWorkspaceNavigation } from './WorkspaceNavigation';
import { useBackPopper, useOverlayBack } from '../services/backNavigation';
import {
  Plus,
  FileText,
  Bookmark,
  Pause,
  Trash2,
  Pin,
  Pencil,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  BookOpen,
  ClipboardList,
  StickyNote,
  BarChart3,
  Wand2,
  Download,
  Upload,
  ShieldCheck,
} from 'lucide-react';
import type { State } from '../../shared/types';
import { uid } from '../../shared/types';
import type { Folder, Attachment, Bank, Exam, MCQ, StudyItem } from '../../shared/monty';
import type { Commit } from '../services/importer';
import {
  addPractice,
  addImportedPractice,
  addImportedQuiz,
  importPractice,
  verifyPracticeBankWithAi,
  readBank,
  saveBank,
} from '../services/workspace';
import { downloadSavedFile, readAttachment, removeAttachment } from '../storage/repository';
import { pdfName } from '../services/openPdf';
import { startExam, time, createExamSet, scoredExamSummary } from '../core/exams';
import { NotesPanel } from './NotesPanel';
import { usePdfViewer } from './FileViewer';
import { MCQView } from './MCQView';
import { ExamScreen, ExamAnalysis } from './ExamScreen';
import { SavedQuestions, questionRef } from './SavedQuestions';
import { BankEditor } from './BankEditor';
import { QuestionTracker } from './QuestionTracker';
import { MATH_LAYOUT_VERSION } from '../pdf/content';
import { resumePractice } from '../core/questionProgress';
type Tab = 'notes' | 'practice' | 'quiz' | 'results' | 'bookmarks';
export function StudyFolder({
  folder,
  state,
  current,
  commit,
  notify,
  onBack,
  onHome,
}: {
  folder: Folder;
  state: State;
  current: () => State;
  commit: Commit;
  notify: (s: string) => void;
  onBack: () => void;
  onHome: () => void;
}) {
  const { chooseSetup, timerDialog } = useTestSetup();
  const { openPdf, pdfViewer } = usePdfViewer(notify);
  const navigationDrawer = useWorkspaceNavigation();
  const [customization, setCustomization] = useState<QuizCustomization>(defaultQuizCustomization);
  const [questionSelection, setQuestionSelection] = useState('');
  const [tab, setTab] = useState<Tab>('practice'),
    [bank, setBank] = useState<Bank | null>(null),
    [selectedPdf, setSelectedPdf] = useState<string | null>(null),
    [studyMode, setStudyMode] = useState(true),
    [progress, setProgress] = useState<{ message: string; percent: number } | null>(null),
    [review, setReview] = useState<Attachment | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null),
    [resultId, setResultId] = useState<string | null>(null),
    [analysis, setAnalysis] = useState(false),
    [analysisIndex, setAnalysisIndex] = useState(0),
    [mathSaved, setMathSaved] = useState(false),
    [selection, setSelection] = useState<string[]>([]),
    [bookmarkSource, setBookmarkSource] = useState(false),
    [limit, setLimit] = useState(30),
    [slideDeckMode, setSlideDeckMode] = useState(false),
    [slideIndex, setSlideIndex] = useState(0),
    [pendingPdfFiles, setPendingPdfFiles] = useState<File[]>([]),
    [reextractTarget, setReextractTarget] = useState<Attachment | null>(null);
  const pendingExtraction = useRef<ExtractionOptions>({
    mode: 'default',
    engine: 'without-ai',
    captureVisualCrops: true,
  });
  const [quizSource, setQuizSource] = useState<{
    key: string;
    questions: MCQ[];
    study: StudyItem[];
    unverifiedCount: number;
    error?: string;
  } | null>(null);
  const controller = useRef<AbortController | null>(null),
    upload = useRef<HTMLInputElement>(null),
    practiceQuizUpload = useRef<HTMLInputElement>(null),
    quizUpload = useRef<HTMLInputElement>(null);
  const [importingQuiz, setImportingQuiz] = useState(false);
  const w = state.monty!,
    math = folder.area === 'maths';
  const files = Object.values(w.attachments)
      .filter((a) => a.folderId === folder.id && a.kind === 'practice')
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.createdAt - b.createdAt),
    tests = Object.values(w.tests)
      .filter((t) => t.folderId === folder.id)
      .filter(
        (t) =>
          t.id !== `${t.attachmentId}-test-${t.id.split('-test-').at(-1)}` ||
          !!t.draft ||
          !!t.latest ||
          !!t.selectionNumbers,
      )
      .sort((a, b) => b.createdAt - a.createdAt),
    selected = files.find((a) => a.id === selectedPdf),
    active = w.tests[activeId ?? ''],
    result = w.tests[resultId ?? ''];
  const refs = math
    ? ((tab === 'practice' ? w.mathPracticeBookmarks[folder.id] : w.mathTestBookmarks[folder.id]) ??
      [])
    : (w.bookmarks[folder.id] ?? []);
  const toggle = (ref: string, kind: 'practice' | 'test' = 'practice') => {
    void act(() =>
      commit((s) => {
        const key = math
          ? kind === 'practice'
            ? 'mathPracticeBookmarks'
            : 'mathTestBookmarks'
          : 'bookmarks';
        const list = s.monty![key][folder.id] ?? [];
        return {
          ...s,
          monty: {
            ...s.monty!,
            [key]: {
              ...s.monty![key],
              [folder.id]: list.includes(ref) ? list.filter((x) => x !== ref) : [...list, ref],
            },
          },
        };
      }),
    );
  };
  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not complete this action.');
    }
  }
  const visibleBankId = active?.bankId ?? result?.bankId ?? selected?.bankId ?? review?.bankId;
  useEffect(() => {
    if (!visibleBankId) {
      setBank(null);
      return;
    }
    if (bank?.id === visibleBankId) return;
    let valid = true;
    void readBank(visibleBankId)
      .then((loaded) => {
        if (valid) setBank(loaded);
      })
      .catch((error) => {
        if (valid) notify(error.message);
      });
    return () => {
      valid = false;
    };
  }, [visibleBankId, bank?.id]);
  const navigate = (next: Tab) => {
    setTab(next);
    setSelectedPdf(null);
    setActiveId(null);
    setResultId(null);
    setAnalysis(false);
    setMathSaved(false);
    setLimit(30);
  };
  const patchTest = (id: string, update: (t: Exam) => Exam) =>
    commit((s) => {
      const t = s.monty!.tests[id];
      return t
        ? { ...s, monty: { ...s.monty!, tests: { ...s.monty!.tests, [id]: update(t) } } }
        : s;
    });
  async function start(t: Exam) {
    const sourceBank = await readBank(t.bankId);
    let minutes = t.durationMinutes ?? 15;
    let nextCustomization = t.customization ?? defaultQuizCustomization;
    let nextMode = t.mode ?? 'test';
    if (t.latest || t.durationMinutes == null) {
      const setup = await chooseSetup(
        t.name,
        !!t.latest,
        1,
        t.customization,
        false,
        t.durationMinutes ?? 15,
        t.mode ?? 'test',
      );
      if (setup === null) return;
      minutes = setup.minutes;
      nextCustomization = setup;
      nextMode = setup.mode;
    }
    await patchTest(t.id, (test) =>
      startExam(test, minutes, nextCustomization, sourceBank, nextMode),
    );
    setActiveId(t.id);
    setResultId(null);
    setSelectedPdf(null);
    setAnalysis(false);
  }
  useOverlayBack(!!review, () => setReview(null));
  useBackPopper(true, () => {
    if (navigationDrawer.getSnapshot().open || navigationDrawer.getSnapshot().busy) {
      navigationDrawer.closeMenu();
      return true;
    }
    if (activeId) {
      setActiveId(null);
      setTab('quiz');
      return true;
    }
    if (analysis) {
      setAnalysis(false);
      return true;
    }
    if (resultId) {
      setResultId(null);
      return true;
    }
    if (selectedPdf) {
      setSelectedPdf(null);
      return true;
    }
    if (mathSaved) {
      setMathSaved(false);
      return true;
    }
    if (tab !== 'practice') {
      setTab('practice');
      return true;
    }
    onBack();
    return true;
  });
  async function run(file?: File, id?: string, options?: ExtractionOptions) {
    if (controller.current) return;
    controller.current = new AbortController();
    const opts = options ?? pendingExtraction.current;
    try {
      if (file)
        await addPractice(
          file,
          folder,
          current,
          commit,
          (message, percent) => setProgress({ message, percent }),
          controller.current.signal,
          opts,
        );
      else if (id)
        await importPractice(
          id,
          folder,
          current,
          commit,
          (message, percent) => setProgress({ message, percent }),
          controller.current.signal,
          opts,
        );
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Import interrupted.');
    } finally {
      controller.current = null;
      setProgress(null);
    }
  }
  async function runVerify(id: string) {
    if (controller.current) return;
    controller.current = new AbortController();
    try {
      const res = await verifyPracticeBankWithAi(
        id,
        folder,
        current,
        commit,
        (message, percent) => setProgress({ message, percent }),
        controller.current.signal,
      );
      notify(
        `Verified ${res.verifiedCount} questions (${res.patchedCount} updated).${
          res.unresolved.unresolvedQuestions.length
            ? ` Unresolved: Q${res.unresolved.unresolvedQuestions.join(', Q')}.`
            : ''
        }`,
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : 'AI verification failed.');
    } finally {
      controller.current = null;
      setProgress(null);
    }
  }
  const quizBookmarks = (math ? w.mathTestBookmarks[folder.id] : w.bookmarks[folder.id]) ?? [];
  const quizSourceKey = JSON.stringify(
    bookmarkSource
      ? { bookmarks: quizBookmarks }
      : { banks: files.filter((f) => selection.includes(f.id) && f.bankId).map((f) => f.bankId!) },
  );
  useEffect(() => {
    if (tab !== 'quiz') return;
    let cancelled = false;
    const load = async () => {
      const source = JSON.parse(quizSourceKey) as { bookmarks?: string[]; banks?: string[] };
      let allQuestions: MCQ[] = [],
        study: StudyItem[] = [];
      if (source.bookmarks) {
        const bankIds = [...new Set(source.bookmarks.map((ref) => ref.split('|')[0]))];
        const banks = new Map(
          await Promise.all(bankIds.map(async (id) => [id, await readBank(id)] as const)),
        );
        for (const ref of source.bookmarks) {
          const [id, , key] = ref.split('|');
          const q = banks.get(id)?.questions.find((q) => q.id === key);
          if (q) allQuestions.push(q);
        }
      } else {
        const banks = await Promise.all((source.banks ?? []).map(readBank));
        allQuestions = banks.flatMap((b) => b.questions);
        study = banks.flatMap((b) => b.study);
      }
      const questions = allQuestions.filter((q) => q.answerVerified !== false);
      const unverifiedCount = allQuestions.length - questions.length;
      if (!cancelled) setQuizSource({ key: quizSourceKey, questions, study, unverifiedCount });
    };
    void load().catch((error) => {
      if (!cancelled)
        setQuizSource({
          key: quizSourceKey,
          questions: [],
          study: [],
          unverifiedCount: 0,
          error: error instanceof Error ? error.message : 'Could not load the selected questions.',
        });
    });
    return () => {
      cancelled = true;
    };
  }, [tab, quizSourceKey]);
  const readyQuizSource = quizSource?.key === quizSourceKey ? quizSource : null;
  const availableQuestions = readyQuizSource?.questions.length ?? 0;
  let selectedNumbers: number[] = [];
  try {
    selectedNumbers = parseQuestionSelection(questionSelection, availableQuestions);
  } catch {}
  async function generate() {
    if (!readyQuizSource) throw new Error('Wait for the selected questions to load.');
    if (readyQuizSource.error) throw new Error(readyQuizSource.error);
    let questions = readyQuizSource.questions;
    const study = readyQuizSource.study;
    const numbers = parseQuestionSelection(questionSelection, questions.length);
    const ids = new Set<string>();
    questions = numbers.map((n) => {
      const question = questions[n - 1];
      const id = ids.has(question.id) ? uid() : question.id;
      ids.add(id);
      return { ...question, id };
    });
    const setup = await chooseSetup('Selected questions', false, 1, customization, true);
    if (setup === null) return;
    const id = 'bank-' + uid(),
      combined: Bank = {
        version: 1,
        id,
        kind: math ? 'maths' : 'general',
        questions,
        study,
        warnings: [],
        ...(math ? { mathLayoutVersion: MATH_LAYOUT_VERSION } : {}),
      };
    await saveBank(combined);
    const generated = createExamSet(
      {
        folderId: folder.id,
        attachmentId: bookmarkSource
          ? 'bookmarks'
          : selection.length === 1
            ? selection[0]
            : 'combined',
        bankId: id,
        name: bookmarkSource
          ? 'Bookmarks'
          : selection.length > 1
            ? `Combined · ${selection.length} Banks`
            : (files.find((f) => f.id === selection[0])?.name ?? 'Quiz'),
        source: bookmarkSource ? 'bookmarks' : selection.length > 1 ? 'combined' : 'pdf',
      },
      questions,
      1,
      null,
      setup,
      setup.mode,
    );
    await commit((s) => ({
      ...s,
      monty: {
        ...s.monty!,
        banks: {
          ...s.monty!.banks,
          [id]: { id, kind: combined.kind, count: questions.length, studyCount: study.length },
        },
        tests: {
          ...s.monty!.tests,
          ...Object.fromEntries(
            generated.map((t) => [
              t.id,
              {
                ...t,
                selectionNumbers: numbers,
                durationMinutes: setup.minutes,
                mode: setup.mode,
              },
            ]),
          ),
        },
      },
    }));
    notify(
      setup.mode === 'quiz'
        ? 'Quiz created. Start it when you are ready.'
        : 'Test created. Start it when you are ready.',
    );
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    document.getElementById(generated[0].id)?.scrollIntoView({ block: 'nearest' });
  }
  async function deleteFile(file: Attachment) {
    if (!confirm(`Delete “${file.name}”? Existing tests and their results will remain.`)) return;
    await commit((s) => {
      const attachments = { ...s.monty!.attachments };
      delete attachments[file.id];
      return { ...s, monty: { ...s.monty!, attachments } };
    });
    await removeAttachment(file.id);
  }
  const testCard = (t: Exam) => (
    <article className="test-card" id={t.id} key={t.id}>
      <div className="card-heading">
        <div>
          <h3>{t.name}</h3>
          {t.selectionNumbers && (
            <p className="test-question-range">
              Questions {formatQuestionSelection(t.selectionNumbers)}
            </p>
          )}
          <p className="muted">
            {t.questionIds.length} questions ·{' '}
            {t.mode === 'quiz'
              ? 'Quiz Mode · Untimed'
              : t.durationMinutes === 0
                ? 'Untimed'
                : t.durationMinutes != null
                  ? `${t.durationMinutes} min`
                  : 'Configure on start'}
          </p>
          {t.draft && (
            <small>
              Paused{t.draft.clock.untimed ? '' : ` · ${time(t.draft.clock.remainingMs)} remaining`}
            </small>
          )}
        </div>
        <button
          className="icon-button delete"
          aria-label={`Delete test ${t.name}`}
          onClick={() => {
            if (confirm(`Permanently delete “${t.name}” and its result?`))
              void act(() =>
                commit((s) => {
                  const tests = { ...s.monty!.tests };
                  delete tests[t.id];
                  return { ...s, monty: { ...s.monty!, tests } };
                }),
              );
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>
      {t.draft ? (
        <button
          className="primary full"
          onClick={() => {
            setActiveId(t.id);
            setSelectedPdf(null);
            setResultId(null);
          }}
        >
          {t.mode === 'quiz' ? 'Resume quiz' : 'Resume test'}
        </button>
      ) : !t.latest ? (
        <button className="primary full" onClick={() => void act(() => start(t))}>
          {t.mode === 'quiz' ? 'Start quiz' : 'Start test'}
        </button>
      ) : null}
      {t.latest && (
        <>
          <p className="test-score">
            {t.latest.correct}/{t.latest.total} · {t.latest.wrong} wrong · {t.latest.unanswered}{' '}
            unanswered
          </p>
          <div className="test-actions">
            <button
              className="secondary"
              onClick={() => {
                setResultId(t.id);
                setActiveId(null);
                setSelectedPdf(null);
                setAnalysis(false);
              }}
            >
              Result
            </button>
            <button
              className="secondary"
              onClick={() => {
                setResultId(t.id);
                setActiveId(null);
                setSelectedPdf(null);
                setAnalysisIndex(0);
                setAnalysis(true);
              }}
            >
              Analyse
            </button>
            <button
              className="text-button"
              onClick={() => {
                if (
                  !t.draft ||
                  confirm(
                    'Replace the unfinished attempt? Your latest result remains until submission.',
                  )
                )
                  void act(() => start(t));
              }}
            >
              Reattempt
            </button>
          </div>
        </>
      )}
    </article>
  );
  const bookmarkTest = (q: MCQ) => toggle(questionRef(bank!.id, q.id), 'test');
  const isTestSaved = (q: MCQ) =>
    (math ? w.mathTestBookmarks[folder.id] : w.bookmarks[folder.id])?.includes(
      questionRef(bank!.id, q.id),
    ) ?? false;
  if (active?.draft) {
    if (!bank || bank.id !== active.bankId) return <p>Opening saved questions…</p>;
    return (
      <ExamScreen
        test={active}
        bank={bank}
        onUpdate={(fn) => patchTest(active.id, fn)}
        onExit={() => setActiveId(null)}
        onHome={onHome}
        onFinished={() => {
          setResultId(active.id);
          setActiveId(null);
          setAnalysis(false);
        }}
        saved={isTestSaved}
        onBookmark={bookmarkTest}
      />
    );
  }
  if (result?.latest) {
    if (!bank || bank.id !== result.bankId) return <p>Opening result…</p>;
    const summary = scoredExamSummary(result, bank) ?? result.latest;
    return analysis ? (
      <ExamAnalysis
        key={result.id}
        initialIndex={analysisIndex}
        test={result}
        bank={bank}
        hide={state.settings.hideReviewAnswers}
        onHide={(hideReviewAnswers) =>
          void act(() => commit((s) => ({ ...s, settings: { ...s.settings, hideReviewAnswers } })))
        }
        onBack={() => setAnalysis(false)}
        saved={isTestSaved}
        onBookmark={bookmarkTest}
      />
    ) : (
      <>
        {timerDialog}
        <button className="back-button" onClick={() => setResultId(null)}>
          <ArrowLeft size={17} /> {math ? 'Tests' : 'Results'}
        </button>
        <ResultSummaryCard
          title={result.name}
          correct={summary.correct}
          wrong={summary.wrong}
          unanswered={summary.unanswered}
          total={summary.total}
          subtitle={summary.total === 0 ? 'Unverified PDF questions are not scored' : undefined}
          elapsedText={time(result.latest.elapsedMs)}
        />
        <button
          className="primary full"
          onClick={() => {
            setAnalysisIndex(0);
            setAnalysis(true);
          }}
        >
          Analyse answers
        </button>
        <button className="secondary full" onClick={() => void act(() => start(result))}>
          Reattempt test
        </button>
        <div className="timing-list">
          <h2>Time per question</h2>
          {(result.latest.questionOrder ?? result.questionIds).map((id, i) => (
            <button
              key={id}
              onClick={() => {
                setAnalysisIndex(i);
                setAnalysis(true);
              }}
            >
              <span>Question {i + 1}</span>
              <strong>{time(result.latest!.spent[id] ?? 0)}</strong>
            </button>
          ))}
        </div>
      </>
    );
  }
  return (
    <>
      {timerDialog}
      {pdfViewer}
      <div className="folder-toolbar">
        <button className="back-button" onClick={mathSaved ? () => setMathSaved(false) : onBack}>
          <ArrowLeft size={17} /> {mathSaved ? 'Back' : 'Folders'}
        </button>
        <span className="eyebrow">{folder.name}</span>
      </div>
      {progress && (
        <div className="import-progress" role="status">
          <div className="card-heading">
            <strong>{progress.message}</strong>
            <button className="text-button" onClick={() => controller.current?.abort()}>
              <Pause size={15} /> Pause
            </button>
          </div>
          <progress max={100} value={progress.percent} />
          <AgentStatusBar />
        </div>
      )}
      <div className="folder-content">
        {tab === 'notes' ? (
          <NotesPanel folderId={folder.id} state={state} commit={commit} notify={notify} />
        ) : tab === 'bookmarks' || mathSaved ? (
          <SavedQuestions
            refs={refs}
            onRemove={(ref) => toggle(ref, tab === 'quiz' ? 'test' : 'practice')}
            onBack={mathSaved ? () => setMathSaved(false) : undefined}
          />
        ) : tab === 'practice' ? (
          selected && bank && bank.id === selected.bankId ? (
            <>
              <div className="practice-sheet-toolbar">
                <button
                  className="back-button"
                  aria-label="Back to practice sheets"
                  onClick={() => setSelectedPdf(null)}
                >
                  <ArrowLeft size={18} />
                </button>
                <span title={selected.name}>{selected.name}</span>
              </div>
              {bank.study.length > 0 && (
                <div className="segmented">
                  <button
                    className={studyMode ? 'selected' : ''}
                    onClick={() => setStudyMode(true)}
                  >
                    Study
                  </button>
                  <button
                    className={!studyMode ? 'selected' : ''}
                    onClick={() => setStudyMode(false)}
                  >
                    Questions
                  </button>
                </div>
              )}
              {(studyMode || !bank.questions.length) && bank.study.length > 0 ? (
                <>
                  <div className="slide-deck-controls">
                    <div className="segmented" aria-label="Study layout">
                      <button
                        type="button"
                        className={!slideDeckMode ? 'selected' : ''}
                        onClick={() => setSlideDeckMode(false)}
                      >
                        All cards ({bank.study.length})
                      </button>
                      <button
                        type="button"
                        className={slideDeckMode ? 'selected' : ''}
                        onClick={() => {
                          setSlideIndex(0);
                          setSlideDeckMode(true);
                        }}
                      >
                        Page-by-page slides
                      </button>
                    </div>
                  </div>
                  {slideDeckMode ? (
                    (() => {
                      const idx = Math.min(slideIndex, bank.study.length - 1);
                      const item = bank.study[idx];
                      const ref = questionRef(bank.id, item.id, bank.kind !== 'idioms');
                      const saved = refs.includes(ref);
                      return (
                        <div className="slide-deck-view">
                          <article className="word-card slide-card" data-study-id={item.id} key={item.id}>
                            <div className="card-heading">
                              <h2>{item.title}</h2>
                              <button
                                className="icon-button bookmark"
                                aria-label={saved ? 'Remove bookmark' : 'Bookmark study card'}
                                onClick={() => toggle(ref)}
                              >
                                <Bookmark size={21} fill={saved ? 'currentColor' : 'none'} />
                              </button>
                            </div>
                            <StudyContent item={item} sourceDocumentId={selected.id} />
                          </article>
                          <div className="question-nav slide-deck-pager">
                            <button
                              type="button"
                              className="secondary"
                              disabled={idx === 0}
                              onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
                            >
                              <ArrowLeft size={16} /> Prev slide
                            </button>
                            <span className="slide-counter">
                              {idx + 1} / {bank.study.length}
                            </span>
                            <button
                              type="button"
                              className="primary"
                              disabled={idx >= bank.study.length - 1}
                              onClick={() =>
                                setSlideIndex((i) => Math.min(bank.study.length - 1, i + 1))
                              }
                            >
                              Next slide <ArrowRight size={16} />
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <>
                      <StudyNavigator
                        key={bank.id}
                        ids={bank.study.map((item) => item.id)}
                        onReveal={(index) => setLimit((old) => Math.max(old, index + 1))}
                      />
                      <div className="word-grid">
                        {bank.study.slice(0, limit).map((item) => {
                          const ref = questionRef(bank.id, item.id, bank.kind !== 'idioms'),
                            saved = refs.includes(ref);
                          return (
                            <article className="word-card" data-study-id={item.id} key={item.id}>
                              <div className="card-heading">
                                <h2>{item.title}</h2>
                                <button
                                  className="icon-button bookmark"
                                  aria-label={saved ? 'Remove bookmark' : 'Bookmark study card'}
                                  onClick={() => toggle(ref)}
                                >
                                  <Bookmark size={21} fill={saved ? 'currentColor' : 'none'} />
                                </button>
                              </div>
                              <StudyContent item={item} sourceDocumentId={selected.id} />
                            </article>
                          );
                        })}
                      </div>
                      {bank.study.length > limit && (
                        <button className="secondary full" onClick={() => setLimit((n) => n + 30)}>
                          Show more
                        </button>
                      )}
                    </>
                  )}
                </>
              ) : (
                <PracticeQuestions
                  key={selected.id}
                  attachment={selected}
                  bank={bank}
                  state={state}
                  commit={commit}
                  saved={(q) => refs.includes(questionRef(bank.id, q.id))}
                  onBookmark={(q) => toggle(questionRef(bank.id, q.id))}
                />
              )}
            </>
          ) : (
            <>
              <div className="page-heading">
                <h1>Practice</h1>
                <div className="page-heading-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={!!progress || importingQuiz}
                    onClick={() => practiceQuizUpload.current?.click()}
                  >
                    <Upload size={16} /> Import HTML / Quiz
                  </button>
                  <button
                    className="primary"
                    disabled={!!progress}
                    onClick={() => {
                      upload.current?.click();
                    }}
                  >
                    <Plus size={17} /> Add PDF
                  </button>
                </div>
              </div>
              <input
                ref={practiceQuizUpload}
                hidden
                type="file"
                accept=".html,.htm,.json,.md,.markdown,.txt,text/html,application/json,text/plain,text/markdown"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  setImportingQuiz(true);
                  void act(async () => {
                    const result = await addImportedPractice(file, folder, commit);
                    notify(
                      `${result.name}: ${result.count} question${result.count === 1 ? '' : 's'} imported into Practice & Quiz banks.`,
                    );
                    if (result.warnings.length) notify(result.warnings[0]);
                  }).finally(() => setImportingQuiz(false));
                }}
              />
              <input
                ref={upload}
                hidden
                multiple
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (picked.length) setPendingPdfFiles(picked);
                }}
              />
              {math && (
                <button className="secondary full" onClick={() => setMathSaved(true)}>
                  <Bookmark size={16} /> Practice bookmarks ({refs.length})
                </button>
              )}
              {!files.length && (
                <div className="empty-state">
                  <BookOpen size={32} />
                  <h2>No practice PDFs yet</h2>
                  <p>Add a PDF to extract its study content and questions.</p>
                </div>
              )}
              <div className="practice-files">
                {files.map((file) => (
                  <PdfCard
                    key={file.id}
                    name={file.name}
                    pinned={file.pinned}
                    summary={
                      <>
                        {file.count} questions · {file.status}
                      </>
                    }
                    disabled={!!progress}
                    onRename={() => {
                      const name = prompt('Rename PDF', file.name)?.trim();
                      if (name)
                        void act(() =>
                          commit((s) => ({
                            ...s,
                            monty: {
                              ...s.monty!,
                              attachments: {
                                ...s.monty!.attachments,
                                [file.id]: { ...s.monty!.attachments[file.id], name },
                              },
                            },
                          })),
                        );
                    }}
                    onPin={() =>
                      void act(() =>
                        commit((s) => ({
                          ...s,
                          monty: {
                            ...s.monty!,
                            attachments: {
                              ...s.monty!.attachments,
                              [file.id]: { ...s.monty!.attachments[file.id], pinned: !file.pinned },
                            },
                          },
                        })),
                      )
                    }
                    onDelete={() => void act(() => deleteFile(file))}
                  >
                    {file.error && <p className="document-note">{file.error}</p>}
                    {math && w.practice[file.id] && (
                      <p className="practice-card-progress">
                        {Object.values(w.practice[file.id].answers).filter(Boolean).length} /{' '}
                        {file.count} answered
                      </p>
                    )}
                    <div className="document-actions">
                      {file.bankId && (
                        <button
                          className="primary"
                          onClick={() => {
                            setSelectedPdf(file.id);
                            setStudyMode(!math && !file.id.startsWith('import-'));
                          }}
                        >
                          Practice
                        </button>
                      )}
                      {file.mime === 'application/pdf' && !file.id.startsWith('import-') && (
                        <>
                          <button className="secondary" onClick={() => openPdf(file)}>
                            Open PDF
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            aria-label={`Download ${file.name}`}
                            onClick={() =>
                              void act(async () => {
                                await downloadSavedFile(file.id, pdfName(file.name), 'application/pdf');
                              })
                            }
                          >
                            <Download size={16} /> Download
                          </button>
                        </>
                      )}
                      {file.bankId && (
                        <button className="text-button" onClick={() => setReview(file)}>
                          {file.status !== 'ready' || file.error ? 'Add / Edit manually' : 'Review / edit'}
                        </button>
                      )}
                      {file.bankId && file.mime === 'application/pdf' && !file.id.startsWith('import-') && (
                        <button
                          type="button"
                          className="text-button"
                          disabled={!!progress}
                          onClick={() => void runVerify(file.id)}
                        >
                          <ShieldCheck size={14} /> Verify with AI
                        </button>
                      )}
                      {file.status !== 'ready' && file.mime === 'application/pdf' && !file.id.startsWith('import-') && (
                        <button
                          className="text-button"
                          disabled={!!progress}
                          onClick={() => void run(undefined, file.id)}
                        >
                          Resume import
                        </button>
                      )}
                      {file.mime === 'application/pdf' && !file.id.startsWith('import-') && (
                        <button
                          type="button"
                          className="text-button"
                          disabled={!!progress}
                          onClick={() => setReextractTarget(file)}
                        >
                          <Wand2 size={14} /> Re-extract
                        </button>
                      )}
                    </div>
                  </PdfCard>
                ))}
              </div>
            </>
          )
        ) : tab === 'quiz' ? (
          <>
            <div className="page-heading">
              <h1>{math ? 'Tests' : 'Quiz'}</h1>
              <div className="page-heading-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={importingQuiz}
                  onClick={() => quizUpload.current?.click()}
                >
                  <Upload size={15} /> {importingQuiz ? 'Importing…' : 'Import quiz'}
                </button>
                {math && (
                  <button className="secondary" onClick={() => setMathSaved(true)}>
                    <Bookmark size={15} /> Test bookmarks
                  </button>
                )}
              </div>
            </div>
            <input
              ref={quizUpload}
              hidden
              type="file"
              accept=".json,.md,.markdown,.html,.htm,.txt,application/json,application/octet-stream,text/plain,text/markdown,text/html"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                setImportingQuiz(true);
                void act(async () => {
                  const result = await addImportedQuiz(file, folder.id, commit);
                  notify(
                    `${result.name}: ${result.count} question${result.count === 1 ? '' : 's'} imported.`,
                  );
                  if (result.warnings.length) notify(result.warnings[0]);
                }).finally(() => setImportingQuiz(false));
              }}
            />
            <>
              <section className="panel quiz-setup">
                <h2>New test</h2>
                <div className="segmented">
                  <button
                    className={!bookmarkSource ? 'selected' : ''}
                    onClick={() => setBookmarkSource(false)}
                  >
                    From PDFs / Banks
                  </button>
                  <button
                    className={bookmarkSource ? 'selected' : ''}
                    onClick={() => setBookmarkSource(true)}
                  >
                    Bookmarks
                  </button>
                </div>
                {bookmarkSource ? (
                  <p className="muted">
                    {quizBookmarks.length} saved items. Questions with ready options are included.
                  </p>
                ) : (
                  <div className="pdf-checklist">
                    <p className="muted">Select one or more PDFs / Question Banks</p>
                    {files
                      .filter((f) => f.bankId)
                      .map((f) => (
                        <label className="pdf-check" key={f.id}>
                          <input
                            type="checkbox"
                            checked={selection.includes(f.id)}
                            onChange={() =>
                              setSelection((ids) =>
                                ids.includes(f.id)
                                  ? ids.filter((id) => id !== f.id)
                                  : [...ids, f.id],
                              )
                            }
                          />
                          <span>
                            {f.name}
                            <small>{f.count} questions</small>
                          </span>
                        </label>
                      ))}
                  </div>
                )}
                {readyQuizSource?.error && <p role="alert">{readyQuizSource.error}</p>}
                {readyQuizSource && readyQuizSource.unverifiedCount > 0 && (
                  <p className="notice">
                    {readyQuizSource.unverifiedCount} question
                    {readyQuizSource.unverifiedCount === 1 ? ' has' : 's have'} no verified answer
                    and {readyQuizSource.unverifiedCount === 1 ? 'is' : 'are'} excluded from scored
                    tests (still available in Practice).
                  </p>
                )}
                <QuestionSelection
                  total={availableQuestions}
                  value={questionSelection}
                  onChange={setQuestionSelection}
                />
                <button
                  className="primary full"
                  disabled={!readyQuizSource || !!readyQuizSource.error || !selectedNumbers.length}
                  onClick={() => void act(generate)}
                >
                  Create test
                </button>
              </section>
              {!math && (
                <div className="saved-tests">
                  {tests.filter((t) => t.draft || !t.latest).map(testCard)}
                </div>
              )}
            </>
            {math && (
              <>
                {files.map((file) => {
                  const group = tests.filter((t) => t.attachmentId === file.id);
                  return (
                    <section key={file.id} className="pdf-test-group">
                      <h2>{file.name}</h2>
                      <p className="muted">{group.length} saved tests</p>
                      {group.map(testCard)}
                      {!group.length && (
                        <p className="notice">
                          Choose question numbers above to save your first test.
                        </p>
                      )}
                    </section>
                  );
                })}
                {tests.filter((t) => !files.some((f) => f.id === t.attachmentId)).map(testCard)}
                {!tests.length && !files.length && (
                  <p className="empty-state">
                    Add a sheet in Practice, then choose its questions here.
                  </p>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <h1>Results</h1>
            {tests.filter((t) => t.latest).map(testCard)}
            {!tests.some((t) => t.latest) && (
              <p className="empty-state">Complete a test in this folder to see its result here.</p>
            )}
          </>
        )}
      </div>
      <FolderNav
        items={
          math
            ? [
                {
                  key: 'notes',
                  label: 'Notes',
                  icon: StickyNote,
                  count: Object.values(w.attachments).filter(
                    (a) => a.folderId === folder.id && a.kind === 'note',
                  ).length,
                  active: tab === 'notes',
                },
                {
                  key: 'practice',
                  label: 'Practice',
                  icon: BookOpen,
                  count: files.length,
                  active: tab === 'practice',
                },
                {
                  key: 'quiz',
                  label: 'Tests',
                  icon: ClipboardList,
                  count: tests.length,
                  active: tab === 'quiz',
                },
              ]
            : [
                {
                  key: 'notes',
                  label: 'Notes',
                  icon: StickyNote,
                  count: Object.values(w.attachments).filter(
                    (a) => a.folderId === folder.id && a.kind === 'note',
                  ).length,
                  active: tab === 'notes',
                },
                {
                  key: 'practice',
                  label: 'Practice',
                  icon: BookOpen,
                  count: files.length,
                  active: tab === 'practice',
                },
                {
                  key: 'quiz',
                  label: 'Quiz',
                  icon: ClipboardList,
                  count: tests.length,
                  active: tab === 'quiz',
                },
                {
                  key: 'bookmarks',
                  label: 'Bookmarks',
                  icon: Bookmark,
                  count: refs.length,
                  active: tab === 'bookmarks',
                },
                {
                  key: 'results',
                  label: 'Results',
                  icon: BarChart3,
                  count: tests.filter((t) => t.latest).length,
                  active: tab === 'results',
                },
              ]
        }
        onSelect={(key) => {
          triggerHaptic('light');
          navigate(key as typeof tab);
        }}
      />
      <PdfImportSheet
        open={pendingPdfFiles.length > 0 || !!reextractTarget}
        fileNames={reextractTarget ? [reextractTarget.name] : pendingPdfFiles.map((f) => f.name)}
        areaLabel={folder.name}
        isReextract={!!reextractTarget}
        onClose={() => {
          setPendingPdfFiles([]);
          setReextractTarget(null);
        }}
        onConfirm={(opts) => {
          const target = reextractTarget;
          const filesToRun = pendingPdfFiles;
          setPendingPdfFiles([]);
          setReextractTarget(null);
          if (target) {
            void run(undefined, target.id, { ...opts, forceReprocess: true });
          } else if (filesToRun.length) {
            void (async () => {
              for (const f of filesToRun) await run(f, undefined, opts);
            })();
          }
        }}
      />
      {review && bank && bank.id === review.bankId && (
        <BankEditor
          bank={bank}
          onClose={() => setReview(null)}
          onSave={async (next) => {
            await saveBank(next);
            await commit((s) => {
              const tests = { ...s.monty!.tests };
              return {
                ...s,
                monty: {
                  ...s.monty!,
                  banks: {
                    ...s.monty!.banks,
                    [next.id]: {
                      id: next.id,
                      kind: next.kind,
                      count: next.questions.length,
                      studyCount: next.study.length,
                    },
                  },
                  tests,
                  attachments: {
                    ...s.monty!.attachments,
                    [review.id]: {
                      ...s.monty!.attachments[review.id],
                      bankId: next.id,
                      status: 'ready',
                      count: next.questions.length,
                      error: undefined,
                    },
                  },
                },
              };
            });
            notify('Reviewed question bank saved. Existing tests remain unchanged.');
          }}
        />
      )}
    </>
  );
}
function PracticeQuestions({
  attachment,
  bank,
  state,
  commit,
  saved,
  onBookmark,
}: {
  attachment: Attachment;
  bank: Bank;
  state: State;
  commit: Commit;
  saved: (q: MCQ) => boolean;
  onBookmark: (q: MCQ) => void;
}) {
  const progress = state.monty!.practice[attachment.id] ?? { index: 0, answers: {}, updatedAt: 0 };
  const [index, setIndex] = useState(() =>
    resumePractice(bank.questions, progress.answers, progress.index),
  );
  const q = bank.questions[index];
  const visited = [...new Set([...(progress.visited ?? []), ...(q ? [q.id] : [])])];
  const update = (patch: Partial<typeof progress>) =>
    commit((s) => ({
      ...s,
      monty: {
        ...s.monty!,
        practice: {
          ...s.monty!.practice,
          [attachment.id]: {
            ...(s.monty!.practice[attachment.id] ?? progress),
            ...patch,
            updatedAt: Date.now(),
          },
        },
      },
    }));
  if (!q) return <p>No ready questions. Review this PDF first.</p>;
  const questionLabels =
    bank.kind === 'maths'
      ? bank.questions.map(({ number, sourcePart }) =>
          sourcePart ? `${number} (${sourcePart})` : String(number),
        )
      : undefined;
  const move = (next: number) => {
    setIndex(next);
    void update({ index: next, visited: [...new Set([...visited, bank.questions[next].id])] });
    document.querySelector('main')?.scrollTo({ top: 0 });
  };
  return (
    <section className="practice-reader">
      <QuestionTracker
        practice
        ids={bank.questions.map((q) => q.id)}
        questionLabels={questionLabels}
        index={index}
        answered={(id) =>
          bank.questions
            .find((q) => q.id === id)!
            .options.some((o) => o.id === progress.answers[id])
        }
        visited={visited}
        onNavigate={move}
      />
      <div className="question-meta">
        <button
          className="icon-button bookmark"
          aria-label={saved(q) ? 'Remove practice bookmark' : 'Bookmark practice question'}
          aria-pressed={saved(q)}
          onClick={() => onBookmark(q)}
        >
          <Bookmark size={21} fill={saved(q) ? 'currentColor' : 'none'} />
        </button>
      </div>
      <MCQView
        maths={bank.kind === 'maths'}
        questionLabel={questionLabels?.[index]}
        sourceAttachmentId={attachment.id}
        question={q}
        selected={progress.answers[q.id]}
        reveal={!!progress.answers[q.id]}
        disabled={!!progress.answers[q.id]}
        onSelect={(answer) =>
          void update({ index, visited, answers: { ...progress.answers, [q.id]: answer } })
        }
      />
      {progress.answers[q.id] && (
        <button
          className="text-button"
          onClick={() => {
            const answers = { ...progress.answers };
            delete answers[q.id];
            void update({ index, visited, answers });
          }}
        >
          Try this question again
        </button>
      )}
      <div className="question-nav">
        <button className="secondary" disabled={!index} onClick={() => move(index - 1)}>
          <ArrowLeft size={16} /> Previous
        </button>
        <button
          className="primary"
          disabled={index === bank.questions.length - 1}
          onClick={() => move(index + 1)}
        >
          Next <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}
