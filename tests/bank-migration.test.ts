import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bankSchema, type Bank } from '../shared/monty';
import { normaliseBankOptions } from '../src/pdf/optionSplit';
import { createExamSet, finishExam, mathsTests, scoredExamSummary } from '../src/core/exams';

const mocks = vi.hoisted(() => ({
  readAttachment: vi.fn(),
  readStoredState: vi.fn(),
  readJob: vi.fn(),
  saveJob: vi.fn(),
  saveAttachment: vi.fn(),
}));

vi.mock('../src/storage/repository', () => ({
  readAttachment: mocks.readAttachment,
  readStoredState: mocks.readStoredState,
  readJob: mocks.readJob,
  saveJob: mocks.saveJob,
  saveAttachment: mocks.saveAttachment,
}));

vi.mock('../src/pdf/reader', () => ({ openPdf: vi.fn() }));

describe('bank migration, option normalization, and unverified question policy', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('repairs persisted label-stripped merged options and remaps answerId while preserving scheme', () => {
    const legacy = bankSchema.parse({
      version: 1,
      id: 'b-merged',
      kind: 'general',
      questions: [
        {
          id: 'b-merged-q1',
          number: 1,
          stem: 'Find SI',
          options: [
            { id: 'A', label: 'A', text: '2,120.50 b) 2,520.50' },
            { id: 'B', label: 'B', text: '2,322.50 d) 2,320.50' },
          ],
          answerId: 'B',
          page: 7,
          origin: 'pdf',
        },
        {
          id: 'b-merged-q2',
          number: 2,
          stem: 'Lowercase id scheme',
          options: [
            { id: 'a', label: 'A', text: '10 b) 20' },
            { id: 'b', label: 'B', text: '30 d) 40' },
          ],
          answerId: 'a',
          page: 8,
          origin: 'pdf',
        },
      ],
      study: [],
    });

    const normalised = normaliseBankOptions(legacy);
    expect(normalised.questions[0].options).toEqual([
      { id: 'A', label: 'A', text: '2,120.50' },
      { id: 'B', label: 'B', text: '2,520.50' },
      { id: 'C', label: 'C', text: '2,322.50' },
      { id: 'D', label: 'D', text: '2,320.50' },
    ]);
    expect(normalised.questions[0].answerId).toBe('C');

    expect(normalised.questions[1].options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(normalised.questions[1].answerId).toBe('a');
    expect(() => bankSchema.parse(normalised)).not.toThrow();
    expect(normaliseBankOptions(normalised)).toBe(normalised);
  });

  it('migrates legacy slide-box placeholder answers to unverified while keeping solutionRegion', async () => {
    const legacyBank: Bank = bankSchema.parse({
      version: 1,
      id: 'b-legacy',
      kind: 'general',
      questions: [
        {
          id: 'b-legacy-q1',
          number: 7,
          stem: 'Slide question',
          options: [
            { id: '0', label: 'A', text: '2,120.50 b) 2,520.50' },
            { id: '1', label: 'B', text: '2,322.50 d) 2,320.50' },
          ],
          answerId: '0',
          page: 7,
          origin: 'pdf',
          answerOrigin: 'pdf',
          explanation: 'Extracted directly from slide box. Open slide view if handwritten notes are attached.',
          sourceSolution: { text: 'See slide box 25 on PDF page 7.', pages: [7] },
          questionRegion: { page: 7, bounds: [0.02, 0.02, 0.48, 0.48] },
          solutionRegion: { page: 7, bounds: [0.02, 0.02, 0.48, 0.48] },
        },
      ],
      study: [],
    });

    mocks.readAttachment.mockResolvedValue({
      bytes: new TextEncoder().encode(JSON.stringify(legacyBank)),
      mime: 'application/json',
    });

    const { readBank } = await import('../src/services/workspace');
    const loaded = await readBank('b-legacy');

    expect(loaded.questions[0].options.map((o) => o.text)).toEqual([
      '2,120.50',
      '2,520.50',
      '2,322.50',
      '2,320.50',
    ]);
    expect(loaded.questions[0].answerVerified).toBe(false);
    expect(loaded.questions[0].explanation).toBe('');
    expect(loaded.questions[0].sourceSolution).toBeUndefined();
    expect(loaded.questions[0].solutionRegion).toEqual({
      page: 7,
      bounds: [0.02, 0.02, 0.48, 0.48],
    });
  });

  it('excludes unverified questions from new scored tests and skips them when scoring attempts', () => {
    const bank = bankSchema.parse({
      version: 1,
      id: 'b-policy',
      kind: 'maths',
      questions: [
        {
          id: 'q-verified',
          number: 1,
          stem: 'Verified question',
          options: [
            { id: 'A', label: 'A', text: '10' },
            { id: 'B', label: 'B', text: '20' },
          ],
          answerId: 'B',
          answerVerified: true,
          page: 1,
          origin: 'pdf',
        },
        {
          id: 'q-unverified',
          number: 2,
          stem: 'Unverified slide question',
          options: [
            { id: 'A', label: 'A', text: '30' },
            { id: 'B', label: 'B', text: '40' },
          ],
          answerId: 'A',
          answerVerified: false,
          page: 2,
          origin: 'pdf',
        },
      ],
      study: [],
    });

    const sets = createExamSet(
      { folderId: 'f1', attachmentId: 'a1', bankId: bank.id, name: 'Set', source: 'pdf' },
      bank.questions,
      1,
    );
    expect(sets).toHaveLength(1);
    expect(sets[0].questionIds).toEqual(['q-verified']);

    const autoMaths = mathsTests(bank, 'f1', 'a1', 'Maths');
    expect(autoMaths).toHaveLength(1);
    expect(autoMaths[0].questionIds).toEqual(['q-verified']);

    // Existing attempt that already contained the unverified question does not score it.
    const legacyAttempt = {
      id: 't-old',
      folderId: 'f1',
      attachmentId: 'a1',
      bankId: bank.id,
      name: 'Legacy attempt',
      source: 'pdf' as const,
      questionIds: ['q-verified', 'q-unverified'],
      createdAt: 1,
      draft: {
        id: 'd1',
        index: 0,
        answers: { 'q-verified': 'B', 'q-unverified': 'B' },
        clock: {
          durationMs: 900000,
          remainingMs: 800000,
          spent: { 'q-verified': 5000, 'q-unverified': 5000 },
          updatedAt: 1,
          paused: true,
        },
        startedAt: 1,
      },
    };
    const finished = finishExam(legacyAttempt, bank);
    expect(finished.latest?.correct).toBe(1);
    expect(finished.latest?.wrong).toBe(0);
    expect(finished.latest?.unanswered).toBe(0);
    expect(finished.latest?.total).toBe(1);

    const legacyCompleted = {
      ...finished,
      latest: {
        ...finished.latest!,
        correct: 1,
        wrong: 1,
        total: 2,
      },
    };
    expect(scoredExamSummary(legacyCompleted, bank)).toMatchObject({
      correct: 1,
      wrong: 0,
      unanswered: 0,
      total: 1,
    });
  });
});
