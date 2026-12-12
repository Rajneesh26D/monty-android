import type { Bank, MCQ } from '../../shared/monty';

/**
 * Repairs option arrays that a PDF extractor or AI model returned merged together.
 *
 * Models (and some PDF text layers) sometimes put several labelled choices inside a
 * single option string, e.g. `"a) 2,120.50 b) 2,520.50"`, or a persisted bank may have
 * had its leading label stripped (`"2,120.50 b) 2,520.50"`). Rendering that array directly
 * produces one giant option and shifts the answer key. This helper detects sequential
 * option labels inside a string, splits them, and remaps the correct-answer index so the
 * answer continues to point at the same logical choice.
 */

export interface SplitOptionResult {
  options: string[];
  correctIndex: number;
  changed: boolean;
}

type LabelHit = { start: number; end: number; label: string; dottedNumeric: boolean };

function labelIndex(label: string): number {
  if (/^[1-8]$/.test(label)) return Number(label) - 1;
  return label.toUpperCase().charCodeAt(0) - 65;
}

/**
 * Finds option labels at the start of the string or after whitespace/brackets.
 * Only bracket, `)`, `:` and numeric `1)` forms are considered for single labels;
 * dotted labels are allowed inside a split because the sequence check makes them safe.
 */
function labelHits(text: string): LabelHit[] {
  const hits: LabelHit[] = [];
  const pattern =
    /(^|[\s(])(?:\(([A-Ha-h1-8])\)|([A-Ha-h1-8])[).:](?=\s|$)|([1-8])\)(?=\s|$))/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const label = (match[2] ?? match[3] ?? match[4]).toUpperCase();
    const start = match.index + match[1].length;
    const end = match.index + match[0].length;
    const matchedToken = text.slice(start, end);
    hits.push({
      start,
      end,
      label,
      dottedNumeric: /^[1-8]\.$/.test(matchedToken),
    });
    pattern.lastIndex = end;
  }
  return hits;
}

function cleanPart(text: string): string {
  return text
    .replace(/^[\s|/;,]+/, '')
    .replace(/[\s|/;,]+$/, '')
    .trim();
}

/**
 * Splits one string that contains a sequential run of labels.
 * - With no `expectedStartIndex`, requires the first label at the very start (`start <= 2`)
 *   and at least two sequential labels so decimals (`2,120.50`), initials (`A. P. J.`), and
 *   prose are never split.
 * - With `expectedStartIndex`, also handles label-stripped forms like `"2,120.50 b) 2,520.50"`
 *   when the internal label(s) match `expectedStartIndex + 1, expectedStartIndex + 2, ...`
 *   and are not bare dotted numbers (`2.`).
 */
export function splitOneMergedOption(
  text: string,
  expectedStartIndex?: number,
): string[] | null {
  const hits = labelHits(text);
  if (!hits.length) return null;

  if (hits.length >= 2 && hits[0].start <= 2) {
    const first = labelIndex(hits[0].label);
    if (hits.every((hit, i) => labelIndex(hit.label) === first + i)) {
      const parts: string[] = [];
      for (let i = 0; i < hits.length; i++) {
        const end = i + 1 < hits.length ? hits[i + 1].start : text.length;
        const part = cleanPart(text.slice(hits[i].end, end));
        if (!part) return null;
        parts.push(part);
      }
      return parts;
    }
  }

  if (
    expectedStartIndex !== undefined &&
    hits[0].start > 2 &&
    hits.every(
      (hit, i) => !hit.dottedNumeric && labelIndex(hit.label) === expectedStartIndex + 1 + i,
    )
  ) {
    const firstPart = cleanPart(text.slice(0, hits[0].start));
    if (!firstPart) return null;
    const parts: string[] = [firstPart];
    for (let i = 0; i < hits.length; i++) {
      const end = i + 1 < hits.length ? hits[i + 1].start : text.length;
      const part = cleanPart(text.slice(hits[i].end, end));
      if (!part) return null;
      parts.push(part);
    }
    return parts;
  }

  return null;
}

/** Removes a single leading label that matches the expected option position. */
function stripLeadingLabel(text: string, expected: number): string {
  // Dotted labels are intentionally excluded here: "A. P. J. Abdul Kalam" is a real
  // option, not a label. Sequential dotted labels are still split by splitOneMergedOption.
  const match = text.match(/^\s*(?:\(([A-Ha-h1-8])\)|([A-Ha-h1-8])[):](?:\s|$)|([1-8])\)(?:\s|$))/);
  if (!match) return text;
  const label = (match[1] ?? match[2] ?? match[3]).toUpperCase();
  if (labelIndex(label) !== expected) return text;
  return cleanPart(text.slice(match[0].length));
}

/**
 * Splits merged options across the whole array and remaps the correct answer.
 *
 * - `["a) 2,120.50 b) 2,520.50", "c) 2,820.50 d) 1,920.50"]` becomes four options.
 * - `["2,120.50 b) 2,520.50", "2,322.50 d) 2,320.50"]` becomes four options.
 * - A correct index pointing at a split original keeps pointing at the first fragment it
 *   produced (or the remapped fragment when the original moved).
 */
export function splitInlineOptions(
  options: readonly string[],
  correctIndex: number,
): SplitOptionResult {
  const out: string[] = [];
  // new option index -> original option index
  const origin: number[] = [];
  for (let index = 0; index < options.length; index++) {
    const raw = String(options[index] ?? '');
    const expected = out.length;
    const parts = splitOneMergedOption(raw, expected);
    if (parts && parts.length > 1 && out.length + parts.length <= 8) {
      for (const part of parts) {
        out.push(part);
        origin.push(index);
      }
    } else {
      out.push(stripLeadingLabel(raw, expected));
      origin.push(index);
    }
  }
  if (out.length === options.length && out.every((value, index) => value === options[index])) {
    return { options: [...options], correctIndex, changed: false };
  }
  const mapped = origin.indexOf(correctIndex);
  return {
    options: out,
    correctIndex: mapped >= 0 ? mapped : Math.min(correctIndex, Math.max(0, out.length - 1)),
    changed: true,
  };
}

/** Convenience wrapper for AI output that must always keep a valid index. */
export function normaliseQuestionOptions(
  options: readonly string[],
  correctIndex: number,
): { options: string[]; correctIndex: number } {
  const result = splitInlineOptions(options, correctIndex);
  return {
    options: result.options,
    correctIndex: Math.min(Math.max(0, result.correctIndex), Math.max(0, result.options.length - 1)),
  };
}

function optionScheme(options: readonly { id: string; label: string }[]) {
  const firstId = options[0]?.id ?? '0';
  const firstLabel = options[0]?.label ?? 'A';
  const idAt = (i: number) => {
    if (/^[A-H]$/.test(firstId)) return String.fromCharCode(65 + i);
    if (/^[a-h]$/.test(firstId)) return String.fromCharCode(97 + i);
    if (/^1$/.test(firstId)) return String(i + 1);
    return String(i);
  };
  const labelAt = (i: number) => {
    if (/^[a-h]$/.test(firstLabel)) return String.fromCharCode(97 + i);
    if (/^[1-8]$/.test(firstLabel)) return String(i + 1);
    return String.fromCharCode(65 + i);
  };
  return { idAt, labelAt };
}

function normaliseMcq(q: MCQ): MCQ {
  const hasPlaceholderSolution =
    !!q.sourceSolution && /^See slide box\b/i.test(q.sourceSolution.text.trim());
  const hasPlaceholderExplanation = /^Extracted directly from slide box\b/i.test(
    q.explanation.trim(),
  );
  const isLegacyUnverified = hasPlaceholderSolution || hasPlaceholderExplanation;

  const currentAnswerIdx = Math.max(
    0,
    q.options.findIndex((o) => o.id === q.answerId),
  );
  const split = splitInlineOptions(
    q.options.map((o) => o.text),
    currentAnswerIdx,
  );

  if (!split.changed && !isLegacyUnverified) return q;

  let options = q.options;
  let answerId = q.answerId;
  if (split.changed) {
    const { idAt, labelAt } = optionScheme(q.options);
    options = split.options.map((text, idx) => ({
      id: idAt(idx),
      label: labelAt(idx),
      text,
    }));
    const safeIdx = Math.min(Math.max(0, split.correctIndex), options.length - 1);
    answerId = idAt(safeIdx);
  }

  return {
    ...q,
    options,
    answerId,
    ...(isLegacyUnverified
      ? {
          answerVerified: false,
          explanation: hasPlaceholderExplanation ? '' : q.explanation,
          sourceSolution: hasPlaceholderSolution ? undefined : q.sourceSolution,
        }
      : {}),
  };
}

/**
 * Pure bank-level migration that splits any persisted merged options (preserving option
 * id/label schemes and remapping `answerId`) and strips legacy slide-box placeholders into
 * honest unverified questions (`answerVerified: false`).
 */
export function normaliseBankOptions(bank: Bank): Bank {
  const nextQuestions = bank.questions.map(normaliseMcq);
  if (nextQuestions.every((q, i) => q === bank.questions[i])) return bank;
  return {
    ...bank,
    questions: nextQuestions,
  };
}

/**
 * trims option text, removes blank/duplicate choices, remaps the answer key and skips
 * questions that cannot have at least two real choices. AI models occasionally return
 * an empty option; without this cleanup the strict bank schema rejected the entire
 * import at save time and the UI showed a raw validation dump.
 */
function sanitizeMcqForSave(q: MCQ, index: number): MCQ | null {
  const stem = q.stem.trim();
  if (!stem) return null;
  const seen = new Set<string>();
  const kept: { option: MCQ['options'][number]; text: string; originalIndex: number }[] = [];
  q.options.forEach((option, originalIndex) => {
    const text = option.text.trim();
    if (!text) return;
    const key = text.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    kept.push({ option, text, originalIndex });
  });
  if (kept.length < 2) return null;

  const originalAnswer = q.options.findIndex((option) => option.id === q.answerId);
  const answerText = originalAnswer >= 0 ? q.options[originalAnswer].text.trim() : '';
  let mappedAnswer = kept.findIndex((item) => item.originalIndex === originalAnswer);
  // A duplicate answer choice may have been removed; keep the surviving copy with
  // the same text rather than silently switching the key to the first choice.
  if (mappedAnswer < 0 && answerText) {
    const key = answerText.replace(/\s+/g, ' ').toLowerCase();
    mappedAnswer = kept.findIndex(
      (item) => item.text.replace(/\s+/g, ' ').toLowerCase() === key,
    );
  }
  // If the marked answer itself was blank or unknown, the question cannot be scored.
  if (mappedAnswer < 0) return null;
  const answerIndex = mappedAnswer;
  const { idAt, labelAt } = optionScheme(kept.map((item) => item.option));
  const options = kept.map((item, i) => ({
    id: idAt(i),
    label: labelAt(i),
    text: item.text,
  }));
  const page = Number.isFinite(q.page) && q.page > 0 ? Math.trunc(q.page) : 1;
  const number =
    Number.isFinite(q.number) && q.number > 0 ? Math.trunc(q.number) : index + 1;
  const next: MCQ = {
    ...q,
    stem,
    options,
    answerId: options[answerIndex].id,
    number,
    page,
    answerVerified: q.answerVerified,
  };
  if (q.sourceSolution) {
    const text = q.sourceSolution.text.trim();
    if (text)
      next.sourceSolution = {
        ...q.sourceSolution,
        text,
        pages: q.sourceSolution.pages.length ? q.sourceSolution.pages : [page],
      };
    else delete next.sourceSolution;
  }
  return next;
}

export interface BankSanitizeResult {
  bank: Bank;
  dropped: number;
}

/** Final safety net used by `saveBank` so malformed AI choices never reach Zod. */
export function sanitizeBankForSave(bank: Bank): BankSanitizeResult {
  const questions: MCQ[] = [];
  let dropped = 0;
  bank.questions.forEach((question, index) => {
    const next = sanitizeMcqForSave(question, index);
    if (!next) {
      dropped++;
      return;
    }
    questions.push(next);
  });
  // Always use the cleaned question list: options may have been trimmed or
  // de-duplicated even when no question was dropped.
  return {
    bank: { ...bank, questions },
    dropped,
  };
}
