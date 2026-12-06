import { describe, expect, it } from 'vitest';
import {
  normaliseQuestionOptions,
  splitInlineOptions,
  splitOneMergedOption,
} from '../src/pdf/optionSplit';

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
