import { afterEach, expect, it, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import type { Entry } from '../shared/types';
import { VocabFlashcards } from '../src/components/VocabFlashcards';

let root: Root | undefined;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

const entry = (overrides: Partial<Entry>): Entry => ({
  id: 'w1',
  word: 'Serene',
  meaningEn: 'Calm and peaceful',
  meaningHi: 'शांत',
  mnemonic: 'See rain — calm sound.',
  synonyms: [{ term: 'Tranquil', explanation: '' }],
  antonyms: [{ term: 'Agitated', explanation: '' }],
  example: 'The lake was serene at dawn.',
  sources: [],
  origins: {},
  ...overrides,
});

function setup() {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    navigator: { userAgent: 'test' },
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn: () => void) => {
      fn();
      return 1;
    },
  }))
    vi.stubGlobal(key, value);
  (window.HTMLElement.prototype as any).showModal = function () {
    this.setAttribute('open', '');
  };
  (window.HTMLElement.prototype as any).close = function () {
    this.removeAttribute('open');
  };
  (window.HTMLElement.prototype as any).scrollTo = () => {};
  return window;
}

it('hides every answer until the card is revealed, and resets on navigation', async () => {
  const window = setup();
  const entries = [
    entry({ id: 'w1', word: 'Serene' }),
    entry({
      id: 'w2',
      word: 'Frugal',
      meaningEn: 'Sparing with money',
      meaningHi: 'कंजूस',
      mnemonic: 'A frugal bug.',
      synonyms: [{ term: 'Thrifty', explanation: '' }],
      antonyms: [{ term: 'Extravagant', explanation: '' }],
      example: 'A frugal meal.',
    }),
  ];
  const onClose = vi.fn();
  root = createRoot(window.document.getElementById('root')!);
  await act(async () =>
    root!.render(
      createElement(VocabFlashcards, {
        title: 'Lecture 1',
        entries,
        onClose,
      }),
    ),
  );

  const text = () => window.document.body.textContent || '';
  expect(window.document.querySelector('.vocab-flashcard-front h2')!.textContent).toBe('Serene');
  expect(text()).toContain('1 / 2');
  expect(text()).not.toContain('Calm and peaceful');
  expect(text()).not.toContain('Tranquil');
  expect(text()).not.toContain('Agitated');
  expect(text()).not.toContain('See rain');

  await act(async () => {
    window.document
      .querySelector('.vocab-flashcard')!
      .dispatchEvent(new window.Event('dblclick', { bubbles: true }));
  });
  expect(text()).toContain('Calm and peaceful');
  expect(text()).toContain('Tranquil');
  expect(text()).toContain('Agitated');
  expect(text()).toContain('See rain');

  const buttons = () => [
    ...window.document.querySelectorAll<HTMLButtonElement>('.vocab-flashcards-foot > button'),
  ];
  await act(async () => buttons()[2].click());
  expect(window.document.querySelector('.vocab-flashcard-front h2')!.textContent).toBe('Frugal');
  expect(text()).toContain('2 / 2');
  expect(text()).not.toContain('Calm and peaceful');
  expect(text()).toContain('Double-tap');

  await act(async () => buttons()[0].click());
  expect(window.document.querySelector('.vocab-flashcard-front h2')!.textContent).toBe('Serene');
  expect(text()).not.toContain('Calm and peaceful');

  await act(async () => buttons()[1].click());
  expect(text()).toContain('Calm and peaceful');
  expect(window.document.querySelector('.vocab-flashcard-reveal')!.textContent).toContain(
    'Hide answer',
  );
  await act(async () => buttons()[1].click());
  expect(text()).not.toContain('Calm and peaceful');
  expect(window.document.querySelector('.vocab-flashcard-reveal')!.textContent).toContain(
    'Show answer',
  );
  expect(onClose).not.toHaveBeenCalled();
});

it('uses the dialog close event to leave the deck', async () => {
  const window = setup();
  const onClose = vi.fn();
  (window.HTMLElement.prototype as any).close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new window.Event('close'));
  };
  root = createRoot(window.document.getElementById('root')!);
  await act(async () =>
    root!.render(
      createElement(VocabFlashcards, {
        title: 'Lecture 2',
        entries: [entry({})],
        onClose,
      }),
    ),
  );
  await act(async () => {
    window.document.querySelector<HTMLButtonElement>('[aria-label="Close flashcards"]')!.click();
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});
