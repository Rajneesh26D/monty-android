import { splitOneMergedOption } from '../pdf/optionSplit';

export interface ParsedQuizQuestion {
  stem: string;
  passage: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  page: number;
}

export interface ParsedQuiz {
  name: string;
  questions: ParsedQuizQuestion[];
  warnings: string[];
}

type RawQuestion = Record<string, unknown>;

const MAX_QUESTIONS = 500;
const LABEL_RE = /^[A-Ha-h]$/;

function letterIndex(label: string): number {
  return label.toUpperCase().charCodeAt(0) - 65;
}

function optionText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return String(record.text ?? record.value ?? record.label ?? '').trim();
  }
  return '';
}

function resolveAnswer(
  raw: RawQuestion,
  options: string[],
): { index: number; found: boolean } {
  const candidate =
    raw.correctIndex ?? raw.correct ?? raw.answerIndex ?? raw.answer ?? raw.correctAnswer ?? raw.key;
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const index = Math.trunc(candidate);
    // The reference quiz files use 0-based indexes. A 1-based value that is
    // out of range is converted, while 1 with four options is treated as index 1.
    if (index >= 0 && index < options.length) return { index, found: true };
    if (index >= 1 && index <= options.length) return { index: index - 1, found: true };
  }
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (LABEL_RE.test(trimmed)) return { index: letterIndex(trimmed), found: true };
    const byText = options.findIndex(
      (option) => option.toLowerCase() === trimmed.toLowerCase(),
    );
    if (byText >= 0) return { index: byText, found: true };
    const embedded = trimmed.match(/\(?([A-Ha-h])\)?/);
    if (embedded) return { index: letterIndex(embedded[1]), found: true };
  }
  return { index: 0, found: false };
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function rawQuestionToParsed(raw: RawQuestion, number: number): ParsedQuizQuestion | null {
  const stem = String(raw.stem ?? raw.question ?? raw.text ?? raw.title ?? '').trim();
  const rawOptions = Array.isArray(raw.options)
    ? raw.options
    : Array.isArray(raw.choices)
      ? raw.choices
      : Array.isArray(raw.answers)
        ? raw.answers
        : [];
  let options = rawOptions.map(optionText).filter(Boolean);
  let answer = resolveAnswer(raw, options);
  let fromInline = false;
  if (options.length < 2 && stem) {
    const inline = splitInlineOptionsInStem(stem);
    if (inline) {
      options = inline.options;
      const reparsed = resolveAnswer(raw, options);
      if (reparsed.found) answer = reparsed;
      fromInline = true;
    }
  }
  options = options.slice(0, 8);
  if (!stem || options.length < 2) return null;
  const correctIndex = Math.min(Math.max(0, answer.index), options.length - 1);
  return {
    stem: fromInline ? inlineStem(stem, options) : stem,
    passage: String(raw.passage ?? raw.direction ?? raw.instructions ?? '').trim(),
    options,
    correctIndex,
    explanation: firstNonEmptyString(
      raw.explanation,
      raw.theoryExplanation,
      raw.theory,
      raw.solution,
      raw.analysis,
      raw.pyqAnswer,
    ),
    page: Math.max(1, Number(raw.page ?? number) || number),
  };
}

/** If the stem itself contains a sequential inline option run, split it out. */
function splitInlineOptionsInStem(stem: string): { stem: string; options: string[] } | null {
  const match = stem.match(/(?:^|\s)(?:\(([A-Ha-h])\)|([A-Ha-h])[).:](?=\s|$))/);
  if (!match || match.index == null) return null;
  const start = match.index + (match[0].startsWith(' ') ? 1 : 0);
  const merged = stem.slice(start);
  const parts = splitOneMergedOption(merged);
  if (!parts || parts.length < 2) return null;
  return { stem: stem.slice(0, start).trim(), options: parts };
}

function inlineStem(stem: string, options: string[]): string {
  // If every option appears verbatim in the stem, strip them away for a clean question.
  let clean = stem;
  for (const option of options) {
    if (option.length > 2 && clean.includes(option)) {
      clean = clean.replace(option, ' ');
    }
  }
  clean = clean.replace(/\s+/g, ' ').trim();
  return clean.length > 4 ? clean : stem;
}

/** Finds a balanced JSON array that starts at or after `from`. */
function balancedArray(text: string, from: number): string | null {
  const start = text.indexOf('[', from);
  if (start < 0) return null;
  let depth = 0,
    inString = false,
    escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth++;
    else if (ch === ']' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, '\n')
      .replace(/<style[\s\S]*?<\/style>/gi, '\n')
      .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseJsonQuestions(value: unknown): { raw: RawQuestion[]; name?: string } | null {
  if (Array.isArray(value)) return { raw: value.filter((x) => x && typeof x === 'object') };
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const list = record.questions ?? record.quiz ?? record.items ?? record.data;
  if (Array.isArray(list)) {
    return {
      raw: list.filter((x) => x && typeof x === 'object'),
      name: typeof record.name === 'string' ? record.name : undefined,
    };
  }
  return null;
}

function parseHtml(text: string): RawQuestion[] {
  const assignment = /(?:const|let|var|window\.)\s*QUESTIONS\s*=\s*/i.exec(text);
  if (assignment) {
    const array = balancedArray(text, assignment.index + assignment[0].length);
    if (array) {
      try {
        const parsed = parseJsonQuestions(JSON.parse(array));
        if (parsed?.raw.length) return parsed.raw;
      } catch {
        /* Fall through to the visible HTML text. */
      }
    }
  }
  for (const match of text.matchAll(
    /<script[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed = parseJsonQuestions(JSON.parse(decodeEntities(match[1])));
      if (parsed?.raw.length) return parsed.raw;
    } catch {
      /* Ignore unrelated JSON blocks. */
    }
  }
  return parseTextQuestions(htmlToText(text));
}

const QUESTION_HEAD = /^\s*(?:Q(?:uestion)?\s*[.:]?\s*)?(\d{1,4})\s*[.)]\s*(.+)$/i;
const OPTION_LINE =
  /^\s*(?:[-*+]\s+)?(?:\(([A-Ha-h1-8])\)|([A-Ha-h1-8])[).:](?:\s+|$)|([1-8])\)(?:\s+|$))\s*(.*)$/;
const ANSWER_LINE =
  /^\s*(?:answer|ans|correct\s*answer|key)\s*[:.\-–]?\s*[\(\[]?([A-Ha-h1-8])[\)\]]?/i;
const GLOBAL_KEY =
  /^\s*(\d{1,4})\s*[.):\-–]\s*(?:ans(?:wer)?\s*[:.\-–]?\s*)?[\(\[]?([A-Ha-h1-8])[\)\]]?\s*$/i;

function parseTextQuestions(raw: string): RawQuestion[] {
  const text = raw.replace(/\r/g, '').replace(/\u00a0/g, ' ');
  const key = new Map<number, string>();
  for (const line of text.split('\n')) {
    const match = line.trim().match(GLOBAL_KEY);
    if (match) key.set(Number(match[1]), match[2].toUpperCase());
  }
  const questions: RawQuestion[] = [];
  let current: {
    number: number;
    stem: string[];
    options: string[];
    answer?: string;
    explanation: string[];
  } | null = null;
  const finish = () => {
    if (!current) return;
    const stem = current.stem.join(' ').trim();
    if (!stem) return;
    questions.push({
      question: stem,
      options: current.options,
      answer: current.answer ?? key.get(current.number),
      explanation: current.explanation.join(' ').trim(),
      page: 1,
    });
  };
  for (const line of text.split('\n')) {
    const trimmed = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .trim();
    if (!trimmed) continue;
    if (/^(?:answers?|answer\s*key|key)\s*[:.]?\s*$/i.test(trimmed)) continue;
    const answer = trimmed.match(ANSWER_LINE);
    if (answer && current) {
      current.answer = answer[1].toUpperCase();
      continue;
    }
    const head = trimmed.match(QUESTION_HEAD);
    if (head) {
      const number = Number(head[1]);
      const rest = head[2].trim();
      const optionLike =
        current &&
        current.options.length > 0 &&
        number >= 1 &&
        number <= 8 &&
        number === current.options.length + 1;
      if (!optionLike) {
        finish();
        current = { number, stem: [rest], options: [], explanation: [] };
        continue;
      }
    }
    const option = line.match(OPTION_LINE);
    if (option && current) {
      const merged = splitOneMergedOption(trimmed);
      if (merged && merged.length > 1) current.options.push(...merged);
      else {
        const label = option[1] ?? option[2] ?? option[3];
        const textValue = option[4]?.trim() ?? '';
        const expected = current.options.length;
        if (label && textValue && (letterIndex(label) === expected || Number(label) - 1 === expected))
          current.options.push(textValue);
        else current.stem.push(trimmed);
      }
      continue;
    }
    if (current) current.stem.push(trimmed);
  }
  finish();
  return questions;
}

function fromRaw(raw: RawQuestion[]): ParsedQuizQuestion[] {
  const questions: ParsedQuizQuestion[] = [];
  for (let i = 0; i < raw.length && questions.length < MAX_QUESTIONS; i++) {
    const parsed = rawQuestionToParsed(raw[i], i + 1);
    if (parsed) questions.push(parsed);
  }
  return questions;
}

/**
 * Detects and extracts quiz questions from JSON, HTML, Markdown or plain text.
 * The reference Monty quiz exports embed a `const QUESTIONS = [...]` array, but the
 * visible text fallback keeps hand-written exports working too.
 */
export function parseQuizContent(fileName: string, text: string): ParsedQuiz {
  const name = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported quiz';
  const warnings: string[] = [];
  let questions: ParsedQuizQuestion[] = [];
  const looksHtml = /<html|<body|<script|<\?xml|<!doctype/i.test(text);
  const trimmed = text.trim();

  if (looksHtml) {
    questions = fromRaw(parseHtml(text));
  } else if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = parseJsonQuestions(JSON.parse(trimmed));
      if (parsed) questions = fromRaw(parsed.raw);
    } catch (error) {
      warnings.push(
        `The JSON could not be read (${error instanceof Error ? error.message : 'invalid JSON'}). Trying plain text instead.`,
      );
    }
  }
  if (!questions.length) {
    // Markdown and plain text use the same syntax.
    questions = fromRaw(parseTextQuestions(text));
  }
  if (!questions.length && looksHtml) {
    const parsed = fromRaw(parseTextQuestions(htmlToText(text)));
    questions = parsed;
  }
  if (!questions.length) {
    throw new Error(
      'No quiz questions were found. Supported formats: JSON, Markdown, HTML exports and numbered text with a), b), c), d) options.',
    );
  }
  if (questions.length > MAX_QUESTIONS)
    warnings.push(`Only the first ${MAX_QUESTIONS} questions were imported.`);
  return { name, questions: questions.slice(0, MAX_QUESTIONS), warnings };
}
