import { splitOneMergedOption } from '../pdf/optionSplit';

export const MAX_QUIZ_HTML_IMPORT_BYTES = 50 * 1024 * 1024; // 50 MB (>= 15 MB required)

export interface ParsedQuizQuestion {
  stem: string;
  passage: string;
  topic?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  page: number;
  questionImage?: string;
  solutionImage?: string;
}

export interface ParsedQuiz {
  name: string;
  questions: ParsedQuizQuestion[];
  warnings: string[];
}

type RawQuestion = Record<string, unknown>;

const MAX_QUESTIONS = 5000;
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

/**
 * Normalizes embedded base64 strings or data URLs into displayable `data:image/...` URLs.
 * Supports WebP (`UklGR`), PNG (`iVBOR`), JPEG (`/9j/`), GIF (`R0lGOD`), SVG, or existing URLs.
 */
export function normalizeEmbeddedImage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^(?:data:image\/|https?:\/\/|blob:)/i.test(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length < 16 || !/^[A-Za-z0-9+/=_-]+$/.test(compact)) return undefined;
  if (compact.startsWith('UklGR')) return `data:image/webp;base64,${compact}`;
  if (compact.startsWith('iVBOR')) return `data:image/png;base64,${compact}`;
  if (compact.startsWith('/9j/')) return `data:image/jpeg;base64,${compact}`;
  if (compact.startsWith('R0lGOD')) return `data:image/gif;base64,${compact}`;
  if (compact.startsWith('PHN2Zy') || compact.startsWith('PD94bW'))
    return `data:image/svg+xml;base64,${compact}`;
  return `data:image/webp;base64,${compact}`;
}

function extractOptionsWithKeys(raw: RawQuestion): { options: string[]; keys: string[] } {
  const source = raw.options ?? raw.choices ?? raw.answers;
  if (Array.isArray(source)) {
    const options = source.map(optionText).filter(Boolean);
    return {
      options,
      keys: options.map((_, idx) => String.fromCharCode(97 + idx)),
    };
  }
  if (source && typeof source === 'object') {
    const entries = Object.entries(source as Record<string, unknown>)
      .map(([k, v]) => [k.trim(), optionText(v)] as const)
      .filter(([, text]) => Boolean(text));
    entries.sort(([a], [b]) => {
      const al = a.toLowerCase();
      const bl = b.toLowerCase();
      const aNum = Number(al);
      const bNum = Number(bl);
      if (Number.isFinite(aNum) && Number.isFinite(bNum)) return aNum - bNum;
      return al.localeCompare(bl);
    });
    return {
      options: entries.map(([, text]) => text),
      keys: entries.map(([k]) => k.toLowerCase()),
    };
  }
  return { options: [], keys: [] };
}

function resolveAnswer(
  raw: RawQuestion,
  options: string[],
  keys: string[] = [],
): { index: number; found: boolean } {
  const candidate =
    raw.correctIndex ?? raw.correct ?? raw.answerIndex ?? raw.answer ?? raw.correctAnswer ?? raw.key;
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const index = Math.trunc(candidate);
    if (index >= 0 && index < options.length) return { index, found: true };
    if (index >= 1 && index <= options.length) return { index: index - 1, found: true };
  }
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    const keyIdx = keys.indexOf(trimmed.toLowerCase());
    if (keyIdx >= 0) return { index: keyIdx, found: true };
    if (LABEL_RE.test(trimmed)) return { index: letterIndex(trimmed), found: true };
    if (/^[1-8]$/.test(trimmed)) return { index: Number(trimmed) - 1, found: true };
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
  const stem = String(
    raw.stem ??
      raw.question ??
      raw.prompt ??
      raw.questionText ??
      raw.question_text ??
      raw.text ??
      raw.title ??
      '',
  ).trim();
  const extracted = extractOptionsWithKeys(raw);
  let options = extracted.options;
  let answer = resolveAnswer(raw, options, extracted.keys);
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
  const topic = firstNonEmptyString(raw.topic, raw.subject, raw.category, raw.type).slice(0, 300);
  const questionImage = normalizeEmbeddedImage(
    raw.q_img ?? raw.questionImage ?? raw.question_image ?? raw.qImg ?? raw.image,
  );
  const solutionImage = normalizeEmbeddedImage(
    raw.a_img ?? raw.solutionImage ?? raw.answer_image ?? raw.ans_img ?? raw.aImg ?? raw.solution_image,
  );
  return {
    stem: fromInline ? inlineStem(stem, options) : stem,
    passage: String(raw.passage ?? raw.direction ?? raw.instructions ?? '').trim(),
    ...(topic ? { topic } : {}),
    options,
    correctIndex,
    explanation: firstNonEmptyString(
      raw.explanation,
      raw.theoryExplanation,
      raw.theory,
      raw.solution,
      raw.analysis,
      raw.correction,
      raw.pyqAnswer,
    ),
    page: Math.max(1, Number(raw.page ?? raw.id ?? number) || number),
    ...(questionImage ? { questionImage } : {}),
    ...(solutionImage ? { solutionImage } : {}),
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
    quote: string | null = null,
    escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '[') depth++;
    else if (ch === ']' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * Converts a loosely-written JavaScript array literal (single-quoted strings,
 * unquoted object keys, trailing commas) into strict JSON without executing it.
 */
function looseJsToJson(raw: string): string {
  const skipWhitespace = (start: number) => {
    let index = start;
    while (index < raw.length && /\s/.test(raw[index])) index++;
    return index;
  };
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '/' && raw[i + 1] === '/') {
      const end = raw.indexOf('\n', i + 2);
      i = end < 0 ? raw.length : end;
      out += ' ';
      continue;
    }
    if (ch === '/' && raw[i + 1] === '*') {
      const end = raw.indexOf('*/', i + 2);
      i = end < 0 ? raw.length : end + 2;
      out += ' ';
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < raw.length) {
        if (raw[j] === '\\') j += 2;
        else if (raw[j] === '"') {
          j++;
          break;
        } else j++;
      }
      out += raw.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let value = '';
      while (j < raw.length) {
        if (raw[j] === '\\') {
          const next = raw[j + 1];
          value +=
            next === 'n'
              ? '\n'
              : next === 't'
                ? '\t'
                : next === 'r'
                  ? '\r'
                  : next === "'"
                    ? "'"
                    : next === '"'
                      ? '"'
                      : (next ?? '');
          j += 2;
          continue;
        }
        if (raw[j] === "'") {
          j++;
          break;
        }
        value += raw[j++];
      }
      out += JSON.stringify(value);
      i = j;
      continue;
    }
    if (ch === '{' || ch === ',') {
      out += ch;
      const keyStart = skipWhitespace(i + 1);
      const key = /^[A-Za-z_$][\w$]*/.exec(raw.slice(keyStart));
      if (key) {
        const colon = skipWhitespace(keyStart + key[0].length);
        if (raw[colon] === ':') {
          out += raw.slice(i + 1, keyStart) + JSON.stringify(key[0]);
          i = keyStart + key[0].length;
          continue;
        }
      }
      i++;
      continue;
    }
    if (ch === '}' || ch === ']') {
      out = out.replace(/,\s*$/, '');
      out += ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseArrayLiteral(raw: string): unknown[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      parsed = JSON.parse(looseJsToJson(raw));
    } catch {
      return null;
    }
  }
  return Array.isArray(parsed) ? parsed : null;
}

/** Counts array items that look like quiz questions (a stem plus choices). */
function questionLikeScore(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  let score = 0;
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as RawQuestion;
    const stem =
      raw.stem ??
      raw.question ??
      raw.prompt ??
      raw.questionText ??
      raw.question_text ??
      raw.text ??
      raw.title;
    const options = raw.options ?? raw.choices ?? raw.answers;
    if (typeof stem === 'string' && stem.trim() && options) score++;
  }
  return score;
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

/**
 * Extracts structured question cards from plain HTML DOM containers when no `QUESTIONS`
 * JS array or JSON `<script>` is present, preserving embedded `<img>` tags in question/solution blocks.
 */
function parseHtmlDomCards(html: string): RawQuestion[] {
  if (typeof DOMParser === 'undefined') {
    return parseHtmlCardRegexFallback(html);
  }
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const cards = Array.from(
      doc.querySelectorAll('.question-card, .question-box, .mcq-card, .mcq, [data-question], article.question'),
    );
    if (!cards.length) return parseHtmlCardRegexFallback(html);
    const out: RawQuestion[] = [];
    for (const card of cards) {
      const text = card.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (!text) continue;
      const solEl = card.querySelector('.solution, .answer-explanation, .explanation, [data-solution]');
      const solText = solEl?.textContent?.trim() ?? '';
      const solImg = normalizeEmbeddedImage(solEl?.querySelector('img')?.getAttribute('src') ?? '');
      const qImgs = Array.from(card.querySelectorAll('img'))
        .filter((img) => !solEl || !solEl.contains(img))
        .map((img) => normalizeEmbeddedImage(img.getAttribute('src') ?? ''))
        .filter((x): x is string => !!x);

      const optionEls = Array.from(card.querySelectorAll('.option, .choice, li'));
      let options = optionEls
        .map((el) => el.textContent?.replace(/^\s*(?:\([a-hA-H1-8]\)|[a-hA-H1-8][.)])\s*/, '').trim() ?? '')
        .filter(Boolean);

      const stemEl = card.querySelector('.question-text, .question-stem, .stem, h2, h3, p');
      let stem = stemEl?.textContent?.replace(/^\s*(?:Q(?:uestion)?\s*[.:]?\s*)?\d{1,4}[.)]\s*/i, '').trim() ?? '';

      if (options.length < 2) {
        const plain = parseTextQuestions(htmlToText(card.innerHTML));
        if (plain.length) {
          out.push({
            ...plain[0],
            ...(qImgs[0] ? { questionImage: qImgs[0] } : {}),
            ...(solImg ? { solutionImage: solImg } : {}),
            ...(solText && !plain[0].explanation ? { explanation: solText } : {}),
          });
        }
        continue;
      }

      const ansMatch = (card.getAttribute('data-answer') ?? card.textContent ?? '').match(
        /(?:answer|ans|correct)\s*[:.\-–]?\s*\(?([A-Ha-h1-8])\)?/i,
      );
      out.push({
        question: stem || text,
        options,
        answer: ansMatch ? ansMatch[1] : 0,
        explanation: solText,
        ...(qImgs[0] ? { questionImage: qImgs[0] } : {}),
        ...(solImg ? { solutionImage: solImg } : {}),
      });
    }
    return out;
  } catch {
    return parseHtmlCardRegexFallback(html);
  }
}

function parseHtmlCardRegexFallback(html: string): RawQuestion[] {
  const openTagRe =
    /<(div|article|section)\b([^>]*\bclass=["'][^"']*(?:question-card|mcq-card|question-box|mcq)[^"']*["'][^>]*)>/gi;
  const out: RawQuestion[] = [];
  for (const open of html.matchAll(openTagRe)) {
    const tag = open[1].toLowerCase();
    const attrs = open[2];
    const start = open.index! + open[0].length;
    const tagTokenRe = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    tagTokenRe.lastIndex = start;
    let depth = 1;
    let end = html.length;
    let tok: RegExpExecArray | null;
    while ((tok = tagTokenRe.exec(html)) !== null) {
      if (tok[1] === '/') {
        if (--depth === 0) {
          end = tok.index;
          break;
        }
      } else {
        depth++;
      }
    }
    const inner = html.slice(start, end);
    const dataAnswer = attrs.match(/\bdata-answer=["']([^"']+)["']/i)?.[1];
    const solMatch = inner.match(
      /<div[^>]*class=["'][^"']*(?:solution|answer-explanation|explanation)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    );
    const solHtml = solMatch?.[1] ?? '';
    const solImg = normalizeEmbeddedImage(
      solHtml.match(/<img[^>]*src=["']([^"']+)["'][^>]*>/i)?.[1] ?? '',
    );
    const bodyWithoutSol = solMatch ? inner.replace(solMatch[0], '') : inner;
    const qImg = normalizeEmbeddedImage(
      bodyWithoutSol.match(/<img[^>]*src=["']([^"']+)["'][^>]*>/i)?.[1] ?? '',
    );
    const parsed = parseTextQuestions(htmlToText(bodyWithoutSol));
    if (parsed.length) {
      out.push({
        ...parsed[0],
        ...(dataAnswer && !parsed[0].answer ? { answer: dataAnswer } : {}),
        ...(solHtml && !parsed[0].explanation ? { explanation: htmlToText(solHtml) } : {}),
        ...(qImg ? { questionImage: qImg } : {}),
        ...(solImg ? { solutionImage: solImg } : {}),
      });
    }
  }
  return out;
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
  // Quiz generators name their data array differently (`QUESTIONS`, `QUIZ_DATA`,
  // `bank`, `items`…). Scan every top-level JS array assignment and use the one that
  // actually contains question-shaped objects instead of hard-coding a single name.
  const candidates: { raw: RawQuestion[]; name: string; score: number }[] = [];
  const assignmentRe = /(?:^|[^\w$])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=|window\.([A-Za-z_$][\w$]*)\s*=/g;
  let assignment: RegExpExecArray | null;
  while ((assignment = assignmentRe.exec(text)) !== null) {
    const name = assignment[1] ?? assignment[2] ?? '';
    const after = assignmentRe.lastIndex;
    const arrayStart = text.indexOf('[', after);
    if (arrayStart < 0) continue;
    const between = text.slice(after, arrayStart).trim();
    // Allow direct arrays and `Object.freeze([...])` wrappers.
    if (between && !/^Object\.freeze\s*\(\s*$/.test(between)) continue;
    const arrayText = balancedArray(text, after);
    if (!arrayText) continue;
    const parsed = parseArrayLiteral(arrayText);
    if (!parsed) continue;
    const raw = parseJsonQuestions(parsed)?.raw ?? [];
    const score = questionLikeScore(raw);
    if (score > 0) candidates.push({ raw, name, score });
  }
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const rank = (name: string) => (/quiz|question|mcq|test|bank|data/i.test(name) ? 1 : 0);
    return rank(b.name) - rank(a.name);
  });
  if (candidates.length) return candidates[0].raw;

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
  const domCards = parseHtmlDomCards(text);
  if (domCards.length) return domCards;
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

function fromRaw(raw: RawQuestion[]): { questions: ParsedQuizQuestion[]; truncated: boolean } {
  const questions: ParsedQuizQuestion[] = [];
  let truncated = false;
  for (let i = 0; i < raw.length; i++) {
    if (questions.length >= MAX_QUESTIONS) {
      truncated = true;
      break;
    }
    const parsed = rawQuestionToParsed(raw[i], i + 1);
    if (parsed) questions.push(parsed);
  }
  return { questions, truncated };
}

/**
 * Detects and extracts quiz questions from JSON, HTML, Markdown or plain text.
 * Supports Parmar SSC / Monty HTML exports (`const QUESTIONS = [...]` with object or array options
 * and `q_img`/`a_img`/`topic`/`solution`), plain HTML DOM cards with `<img>`, Markdown, and text.
 */
export function parseQuizContent(fileName: string, text: string): ParsedQuiz {
  const name = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported quiz';
  const warnings: string[] = [];
  let questions: ParsedQuizQuestion[] = [];
  let truncated = false;
  const looksHtml = /<html|<body|<script|<\?xml|<!doctype|<div|<article|<p/i.test(text);
  const trimmed = text.trim();

  if (looksHtml) {
    const res = fromRaw(parseHtml(text));
    questions = res.questions;
    truncated = res.truncated;
  } else if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = parseJsonQuestions(JSON.parse(trimmed));
      if (parsed) {
        const res = fromRaw(parsed.raw);
        questions = res.questions;
        truncated = res.truncated;
      }
    } catch (error) {
      warnings.push(
        `The JSON could not be read (${error instanceof Error ? error.message : 'invalid JSON'}). Trying plain text instead.`,
      );
    }
  }
  if (!questions.length) {
    // Never scan the raw HTML source as plain text: embedded base64 image payloads
    // are huge and can contain digit/option-like runs. Use the visible text only.
    const res = fromRaw(parseTextQuestions(looksHtml ? htmlToText(text) : text));
    questions = res.questions;
    truncated = res.truncated;
  }
  if (!questions.length) {
    throw new Error(
      'No quiz questions were found. Supported formats: JSON, Markdown, HTML exports and numbered text with a), b), c), d) options.',
    );
  }
  if (truncated)
    warnings.push(`Only the first ${MAX_QUESTIONS} questions were imported.`);
  return { name, questions, warnings };
}
