import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BookOpen, ClipboardList } from 'lucide-react';
import { FolderNav } from '../src/components/FolderNav';
import { ResultSummaryCard } from '../src/components/ResultSummaryCard';
import { WordCard } from '../src/components/WordCard';
import { HomeDashboard } from '../src/components/HomeDashboard';
import { emptyState } from '../shared/types';
import { upgradeState } from '../shared/migrate';

it('renders FolderNav pill tabs with aria-label and clamped count badges', () => {
  const html = renderToStaticMarkup(
    createElement(FolderNav, {
      items: [
        { key: 'practice', label: 'Practice', icon: BookOpen, count: 14, active: true },
        { key: 'quiz', label: 'Tests', icon: ClipboardList, count: 120, active: false },
      ],
      onSelect: vi.fn(),
    }),
  );
  expect(html).toContain('aria-label="Practice"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('>14</span>');
  expect(html).toContain('>99+</span>');
});

it('renders ResultSummaryCard SVG ring and icon/text legend without color-only state', () => {
  const html = renderToStaticMarkup(
    createElement(ResultSummaryCard, {
      title: 'Vocabulary Mock 1',
      correct: 15,
      wrong: 3,
      unanswered: 2,
      total: 20,
      elapsedText: '4m 10s',
    }),
  );
  expect(html).toContain('Vocabulary Mock 1');
  expect(html).toContain('75% accuracy, 15 out of 20 correct');
  expect(html).toContain('15 correct');
  expect(html).toContain('3 wrong');
  expect(html).toContain('2 unanswered');
  expect(html).toContain('4m 10s');
});

it('renders WordCard SYN/ANT chip tags and Hindi lang attribute', () => {
  const html = renderToStaticMarkup(
    createElement(WordCard, {
      entry: {
        id: 'w1',
        word: 'Serene',
        meaningEn: 'Calm and peaceful',
        meaningHi: 'शांत',
        mnemonic: 'See rain — calm sound.',
        synonyms: [{ term: 'Tranquil', explanation: '' }],
        antonyms: [{ term: 'Agitated', explanation: '' }],
        example: 'The lake was serene at dawn.',
        sources: [],
        origins: { meaning: 'pdf', synonyms: 'pdf', antonyms: 'pdf' },
      },
      saved: false,
      onBookmark: vi.fn(),
    }),
  );
  expect(html).toContain('SYN</span>');
  expect(html).toContain('ANT</span>');
  expect(html).toContain('Tranquil');
  expect(html).toContain('Agitated');
  expect(html).toContain('lang="hi"');
});

it('renders HomeDashboard Continue studying and Pinned topics sections', () => {
  const state = upgradeState(emptyState());
  const firstFolder = Object.values(state.monty!.folders)[0];
  firstFolder.pinned = true;
  state.monty!.tests['t-draft'] = {
    id: 't-draft',
    folderId: firstFolder.id,
    attachmentId: 'a1',
    bankId: 'b1',
    name: 'Active Practice Exam',
    questionIds: ['q1'],
    timed: false,
    durationMs: 0,
    createdAt: Date.now(),
    draft: {
      id: 'd1',
      index: 0,
      answers: {},
      visited: ['q1'],
      marked: [],
      order: ['q1'],
      clock: { remainingMs: 0, elapsedMs: 0, spent: {}, paused: false, lastTickAt: Date.now() },
      startedAt: Date.now(),
    },
  };
  const html = renderToStaticMarkup(
    createElement(HomeDashboard, {
      state,
      onEnglish: vi.fn(),
      onMaths: vi.fn(),
      onReading: vi.fn(),
      onArticles: vi.fn(),
      onFolder: vi.fn(),
    }),
  );
  expect(html).toContain('aria-label="Continue studying"');
  expect(html).toContain('Active Practice Exam');
  expect(html).toContain('Pinned topics');
});
