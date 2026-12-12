import { describe, expect, it } from 'vitest';
import {
  normaliseQuestionOptions,
  sanitizeBankForSave,
  splitInlineOptions,
  splitOneMergedOption,
} from '../src/pdf/optionSplit';
import { repairChoiceList } from '../shared/choice-repair';
import type { Bank } from '../shared/monty';

describe('inline option repair', () => {
  it('splits the merged numeric options from the reported screenshot', () => {
    const result = splitInlineOptions(
      ['a) 2,120.50 b) 2,520.50', 'c) 2,820.50 d) 1,920.50'],
      0,
    );
    expect(result.options).toEqual(['2,120.50', '2,520.50', '2,820.50', '1,920.50']);
    expect(result.correctIndex).toBe(0);
    expect(result.changed).toBe(true);
  });

  it('remaps the correct answer when the original correct option was split', () => {
    const result = splitInlineOptions(
      ['a) 2,120.50 b) 2,520.50', 'c) 2,820.50 d) 1,920.50'],
      1,
    );
    expect(result.correctIndex).toBe(2);
    expect(result.options[result.correctIndex]).toBe('2,820.50');
  });

  it('keeps a normal numeric option array untouched', () => {
    const result = splitInlineOptions(['2,120.50', '2,520.50', '2,820.50'], 1);
    expect(result.changed).toBe(false);
    expect(result.options).toEqual(['2,120.50', '2,520.50', '2,820.50']);
    expect(result.correctIndex).toBe(1);
  });

  it('splits bracket and numeric labels', () => {
    expect(splitOneMergedOption('(a) Alpha (b) Beta (c) Gamma')).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);
    expect(splitOneMergedOption('1) 10 2) 20 3) 30 4) 40')).toEqual(['10', '20', '30', '40']);
    expect(splitOneMergedOption('a) 10 b) 20 c) 30 d) 40')).toEqual(['10', '20', '30', '40']);
  });

  it('splits label-stripped merged options when expected indices match', () => {
    const result = splitInlineOptions(['2,120.50 b) 2,520.50', '2,322.50 d) 2,320.50'], 1);
    expect(result.changed).toBe(true);
    expect(result.options).toEqual(['2,120.50', '2,520.50', '2,322.50', '2,320.50']);
    expect(result.correctIndex).toBe(2);
    expect(result.options[result.correctIndex]).toBe('2,322.50');
  });

  it('does not split decimals, prose, or initials', () => {
    expect(splitOneMergedOption('2,120.50')).toBeNull();
    expect(splitOneMergedOption('2,120.50', 0)).toBeNull();
    expect(splitOneMergedOption('Step 2. Multiply by 10', 0)).toBeNull();
    expect(splitOneMergedOption('A. P. J. Abdul Kalam')).toBeNull();
    expect(splitOneMergedOption('Choose the correct option a) careful b) careless')).toBeNull();
    expect(splitOneMergedOption('Choose the correct option a) careful b) careless', 0)).toBeNull();
    expect(splitOneMergedOption('The rate rose by 2.5% in 2024')).toBeNull();
  });

  it('strips a single leading label when it matches the option position', () => {
    expect(splitInlineOptions(['a) first', 'b) second', 'c) third'], 1).options).toEqual([
      'first',
      'second',
      'third',
    ]);
  });

  it('always produces an in-range answer index', () => {
    const result = normaliseQuestionOptions(['a) one b) two', 'c) three d) four'], 99);
    expect(result.options).toHaveLength(4);
    expect(result.correctIndex).toBeGreaterThanOrEqual(0);
    expect(result.correctIndex).toBeLessThan(4);
  });
});

describe('choice repair and bank save sanitation', () => {
  it('trims choices, drops blanks and duplicates, and remaps the answer', () => {
    const repaired = repairChoiceList([' One ', '', 'Two', ' two ', 'Three'], 2);
    expect(repaired).not.toBeNull();
    expect(repaired!.options).toEqual(['One', 'Two', 'Three']);
    expect(repaired!.correctIndex).toBe(1);
    expect(repairChoiceList(['', '  '], 0)).toBeNull();
  });

  it('keeps valid questions, repairs empty choices and drops unfixable ones before save', () => {
    const bank = {
      version: 1,
      id: 'bank-test',
      kind: 'general',
      study: [],
      warnings: [],
      questions: [
        {
          id: 'q1',
          number: 1,
          stem: 'Pick the correct form',
          meaningHi: '',
          passage: '',
          options: [
            { id: 'A', label: 'A', text: 'One' },
            { id: 'B', label: 'B', text: '   ' },
            { id: 'C', label: 'C', text: 'Three' },
          ],
          answerId: 'C',
          page: 1,
          pages: [1],
          origin: 'ai',
          answerOrigin: 'ai',
          answerVerified: true,
          evidence: '',
          explanation: '',
        },
        {
          id: 'q2',
          number: 2,
          stem: 'Only one usable choice',
          meaningHi: '',
          passage: '',
          options: [
            { id: 'A', label: 'A', text: 'Only' },
            { id: 'B', label: 'B', text: '' },
          ],
          answerId: 'A',
          page: 1,
          pages: [1],
          origin: 'ai',
          answerOrigin: 'ai',
          answerVerified: true,
          evidence: '',
          explanation: '',
        },
      ],
    } as unknown as Bank;
    const result = sanitizeBankForSave(bank);
    expect(result.dropped).toBe(1);
    expect(result.bank.questions).toHaveLength(1);
    expect(result.bank.questions[0].options.map((option) => option.text)).toEqual([
      'One',
      'Three',
    ]);
    expect(result.bank.questions[0].answerId).toBe('B');
  });
});

describe('save sanitation answer safety', () => {
  const question = (options: { id: string; text: string }[], answerId: string) =>
    ({
      id: 'q',
      number: 1,
      stem: 'Pick one',
      meaningHi: '',
      passage: '',
      options: options.map((option, index) => ({
        id: option.id,
        label: String.fromCharCode(65 + index),
        text: option.text,
      })),
      answerId,
      page: 1,
      pages: [1],
      origin: 'ai',
      answerOrigin: 'ai',
      answerVerified: true,
      evidence: '',
      explanation: '',
    }) as unknown as Bank['questions'][number];

  const bankOf = (questionValue: Bank['questions'][number]) =>
    ({
      version: 1,
      id: 'bank-answer-safety',
      kind: 'general',
      study: [],
      warnings: [],
      questions: [questionValue],
    }) as unknown as Bank;

  it('drops a question when the marked answer was a blank option', () => {
    const result = sanitizeBankForSave(
      bankOf(
        question(
          [
            { id: 'A', text: 'Valid' },
            { id: 'B', text: '' },
            { id: 'C', text: 'Also valid' },
          ],
          'B',
        ),
      ),
    );
    expect(result.bank.questions).toHaveLength(0);
    expect(result.dropped).toBe(1);
  });

  it('keeps the surviving duplicate that is the correct answer', () => {
    const result = sanitizeBankForSave(
      bankOf(
        question(
          [
            { id: 'A', text: 'Same' },
            { id: 'B', text: 'Other' },
            { id: 'C', text: 'Same' },
          ],
          'C',
        ),
      ),
    );
    expect(result.dropped).toBe(0);
    expect(result.bank.questions[0].options.map((option) => option.text)).toEqual([
      'Same',
      'Other',
    ]);
    expect(result.bank.questions[0].answerId).toBe('A');
  });
});
