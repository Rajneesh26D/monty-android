/**
 * Repairs option arrays that a PDF extractor or AI model returned merged together.
 *
 * Models (and some PDF text layers) sometimes put several labelled choices inside a
 * single option string, e.g. `"a) 2,120.50 b) 2,520.50"`. Rendering that array directly
 * produces one giant option and shifts the answer key. This helper detects sequential
 * option labels inside a string, splits them, and remaps the correct-answer index so the
 * answer continues to point at the same logical choice.
 */

export interface SplitOptionResult {
  options: string[];
  correctIndex: number;
  changed: boolean;
}

type LabelHit = { start: number; end: number; label: string };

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
    hits.push({ start, end: match.index + match[0].length, label });
    pattern.lastIndex = match.index + match[0].length;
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
 * Splits one string that contains a fully sequential run of labels. Returns null when the
 * string is a normal option. Requiring the first label at the very start and every label in
 * order keeps decimals (`2,120.50`), initials (`A. P. J.`) and prose from being split.
 */
export function splitOneMergedOption(text: string): string[] | null {
  const hits = labelHits(text);
  if (hits.length < 2) return null;
  if (hits[0].start > 2) return null;
  const first = labelIndex(hits[0].label);
  for (let i = 0; i < hits.length; i++) {
    if (labelIndex(hits[i].label) !== first + i) return null;
  }
  const parts: string[] = [];
  for (let i = 0; i < hits.length; i++) {
    const end = i + 1 < hits.length ? hits[i + 1].start : text.length;
    const part = cleanPart(text.slice(hits[i].end, end));
    if (!part) return null;
    parts.push(part);
  }
  return parts;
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
    const parts = splitOneMergedOption(raw);
    if (parts && parts.length > 1 && out.length + parts.length <= 8) {
      for (const part of parts) {
        out.push(part);
        origin.push(index);
      }
    } else {
      out.push(stripLeadingLabel(raw, index));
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
