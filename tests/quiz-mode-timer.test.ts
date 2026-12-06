import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyState, type State } from '../shared/types';
import { upgradeState } from '../shared/migrate';
import { startExam, finishExam } from '../src/core/exams';
import { createTest, startAttempt } from '../src/core/quiz';
import { blankEntry } from '../src/core/vocabulary';
import { freshClock } from '../shared/monty';

const mocks = vi.hoisted(() => ({
  saveAttachment: vi.fn(),
  readAttachment: vi.fn(),
  readJob: vi.fn(),
  saveJob: vi.fn(),
  readStoredState: vi.fn(),
}));

vi.mock('../src/storage/repository', () => ({
  saveAttachment: mocks.saveAttachment,
  readAttachment: mocks.readAttachment,
  readJob: mocks.readJob,
  saveJob: mocks.saveJob,
  readStoredState: mocks.readStoredState,
}));

function makeHtmlFile(name: string, content: string): File {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    type: 'text/html',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(0),
    text: async () => content,
  } as unknown as File;
}

describe('Quiz Mode vs Test Mode & custom/no-timer behavior', () => {
  let state: State;
  let files: Map<string, Uint8Array>;

  beforeEach(() => {
    vi.clearAllMocks();
    state = upgradeState(emptyState());
    files = new Map();
    mocks.saveAttachment.mockImplementation(async (id, bytes) => {
      files.set(id, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    });
    mocks.readAttachment.mockImplementation(async (id) => ({
      bytes: files.get(id)!,
      mime: 'application/json',
    }));
    mocks.readStoredState.mockImplementation(async () => state);
  });

  it('addImportedQuiz does not force 15 min and registers bank for Practice & Quiz creation', async () => {
    const html = `<!doctype html><html><body><script>
      const QUESTIONS = [
        {
          "id": 1,
          "topic": "Profit & Loss",
          "question": "CP = 100, SP = 120. Profit %?",
          "options": {"a": "10%", "b": "20%", "c": "25%", "d": "30%"},
          "correct": "b",
          "solution": "20/100 * 100 = 20%",
          "q_img": "UklGRihCAABXRUJQVlA4",
          "a_img": "UklGRgghAABXRUJQVlA4"
        }
      ];
    </script></body></html>`;

    const { addImportedQuiz, addImportedPractice, readBank } = await import('../src/services/workspace');
    const commit = async (updater: (s: State) => State) => {
      state = updater(state);
      return state;
    };

    const res = await addImportedQuiz(makeHtmlFile('Parmar.html', html), 'maths-percentage', commit);
    const createdExam = Object.values(state.monty!.tests)[0];
    expect(createdExam.durationMinutes).toBeUndefined();
    expect(createdExam.mode).toBe('test');
    expect(state.monty!.attachments[res.attachmentId]).toMatchObject({
      kind: 'practice',
      bankId: res.bankId,
      count: 1,
      status: 'ready',
    });

    const bank = await readBank(res.bankId);
    expect(bank.questions[0].topic).toBe('Profit & Loss');
    expect(bank.questions[0].questionImage).toMatch(/^data:image\/webp;base64,/);
    expect(bank.questions[0].solutionImage).toMatch(/^data:image\/webp;base64,/);

    // Also test addImportedPractice directly
    const practiceRes = await addImportedPractice(
      makeHtmlFile('PracticeOnly.html', html),
      state.monty!.folders['maths-percentage'],
      commit,
    );
    expect(state.monty!.attachments[practiceRes.attachmentId].kind).toBe('practice');
    expect(state.monty!.banks[practiceRes.bankId].count).toBe(1);
  });

  it('supports untimed & custom timers in Test Mode and forces untimed instant-reveal in Quiz Mode', async () => {
    const html = `<script>const QUESTIONS = [
      {"question":"Q1","options":["A1","B1"],"correct":1},
      {"question":"Q2","options":["A2","B2"],"correct":0}
    ];</script>`;
    const { addImportedQuiz, readBank } = await import('../src/services/workspace');
    const commit = async (updater: (s: State) => State) => {
      state = updater(state);
      return state;
    };
    const res = await addImportedQuiz(makeHtmlFile('Demo.html', html), 'maths-percentage', commit);
    const bank = await readBank(res.bankId);
    const exam = Object.values(state.monty!.tests)[0];

    // Custom timer 42 min in Test Mode
    const timedTest = startExam(exam, 42, undefined, bank, 'test');
    expect(timedTest.mode).toBe('test');
    expect(timedTest.durationMinutes).toBe(42);
    expect(timedTest.draft?.clock.untimed).toBeUndefined();
    expect(timedTest.draft?.clock.durationMs).toBe(42 * 60000);

    // No timer (0) in Test Mode
    const untimedTest = startExam(exam, 0, undefined, bank, 'test');
    expect(untimedTest.mode).toBe('test');
    expect(untimedTest.durationMinutes).toBe(0);
    expect(untimedTest.draft?.clock.untimed).toBe(true);

    // Scoring works in Test Mode
    const withAns = {
      ...timedTest,
      draft: {
        ...timedTest.draft!,
        answers: { [bank.questions[0].id]: 'B', [bank.questions[1].id]: 'B' },
      },
    };
    const finished = finishExam(withAns, bank);
    expect(finished.latest?.correct).toBe(1);
    expect(finished.latest?.wrong).toBe(1);

    // Quiz Mode forces minutes = 0 & untimed = true even if non-zero minutes was passed
    const quizRun = startExam(exam, 25, undefined, bank, 'quiz');
    expect(quizRun.mode).toBe('quiz');
    expect(quizRun.durationMinutes).toBe(0);
    expect(quizRun.draft?.clock.untimed).toBe(true);
    expect(freshClock(0).untimed).toBe(true);

    // Vocabulary Quiz Mode also forces untimed
    const entry = {
      ...blankEntry('Candid'),
      meaningEn: 'Frank and honest',
      synonyms: [
        { term: 'frank', explanation: '' },
        { term: 'open', explanation: '' },
        { term: 'honest', explanation: '' },
      ],
      antonyms: [
        { term: 'evasive', explanation: '' },
        { term: 'secretive', explanation: '' },
        { term: 'guarded', explanation: '' },
      ],
    };
    const vocabTest = createTest([entry], 'Vocab', 'pdf', ['Doc'], 0);
    const vocabQuiz = startAttempt(vocabTest, 15, undefined, 'quiz');
    expect(vocabQuiz.mode).toBe('quiz');
    expect(vocabQuiz.durationMinutes).toBe(0);
    expect(vocabQuiz.draft?.clock.untimed).toBe(true);
  });
});
