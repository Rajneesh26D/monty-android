import { z } from 'zod';
import type { Bank, MCQ } from '../../shared/monty';
import type { Entry } from '../../shared/types';
import type { PageData } from '../pdf/parser';
import { readingText } from '../pdf/readingText';
import { normaliseQuestionOptions } from '../pdf/optionSplit';
import { repairChoiceList } from '../../shared/choice-repair';
import type { openPdf } from '../pdf/reader';
import {
  AggregateAgentError,
  createAiSessionTracker,
  type AiSessionTracker,
} from './aiOrchestrator';
import { runCustomJsonAi, type UnresolvedAiReport, formatUnresolvedReport } from './api';
import type { Progress } from './importer';

const verifyMcqPatchSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        accurate: z.boolean().default(true),
        stem: z.string().min(1).max(18000).optional(),
        passage: z.string().max(18000).optional(),
        options: z.array(z.string().max(4000)).min(1).max(8).optional(),
        correctIndex: z.coerce.number().int().nonnegative().optional(),
        explanation: z.string().max(4000).optional(),
        solutionText: z.string().max(18000).optional(),
      }),
    )
    .max(20),
});

const verifyVocabPatchSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        accurate: z.boolean().default(true),
        word: z.string().min(1).max(100).optional(),
        meaningEn: z.string().max(3000).optional(),
        meaningHi: z.string().max(3000).optional(),
        mnemonic: z.string().max(3000).optional(),
        example: z.string().max(3000).optional(),
        synonyms: z.array(z.string().min(1).max(160)).max(20).optional(),
        antonyms: z.array(z.string().min(1).max(160)).max(20).optional(),
      }),
    )
    .max(20),
});

export interface VerificationResult<T> {
  result: T;
  patchedCount: number;
  verifiedCount: number;
  unresolved: UnresolvedAiReport;
}

/**
 * Audits an already-extracted question bank against the original PDF pages using AI.
 * Accurate questions are kept untouched; only inaccurate or incomplete fields are patched,
 * while preserving `questionRegion` and `solutionRegion`.
 */
export async function verifyExtractedBankWithAi(
  bank: Bank,
  pages: PageData[],
  pdf: Pick<Awaited<ReturnType<typeof openPdf>>, 'image'> | undefined,
  options: { includeImages?: boolean; batchSize?: number } = {},
  tracker: AiSessionTracker = createAiSessionTracker(),
  progress: Progress = () => {},
  signal?: AbortSignal,
): Promise<VerificationResult<Bank>> {
  if (!bank.questions.length) {
    return {
      result: bank,
      patchedCount: 0,
      verifiedCount: 0,
      unresolved: { unresolvedQuestions: [], unresolvedPages: [], failureSummary: '' },
    };
  }

  const batchSize = Math.min(5, Math.max(3, options.batchSize ?? 4));
  const pageByNumber = new Map(pages.map((p) => [p.number, p]));
  const updatedQuestions = new Map(bank.questions.map((q) => [q.id, q]));
  const unresolvedQuestions: number[] = [];
  const unresolvedPages = new Set<number>();
  let failureSummary = '';
  let patchedCount = 0;
  let verifiedCount = 0;

  const systemPrompt = `You are a strict PDF accuracy auditor.
Check each extracted question, options, correct answer, and solution against the original PDF page.
If accurate, return {"id": "...", "accurate": true}.
Only return patched fields when inaccurate or incomplete. Never invent questions not in the source PDF.
Return strict JSON: {"items":[{"id":"...","accurate":true}]}`;

  for (let i = 0; i < bank.questions.length; i += batchSize) {
    if (signal?.aborted) throw new Error('Verification paused by user.');
    const batch = bank.questions.slice(i, i + batchSize);
    progress(
      `Verifying accuracy (${Math.min(i + batch.length, bank.questions.length)} of ${bank.questions.length})…`,
      60 + Math.round(((i + batch.length) / Math.max(1, bank.questions.length)) * 38),
    );

    const pageNumbers = [...new Set(batch.flatMap((q) => (q.pages.length ? q.pages : [q.page])))];
    const pageInputs = await Promise.all(
      pageNumbers.map(async (num) => {
        const page = pageByNumber.get(num);
        const text = page ? readingText(page).slice(0, 24000) : '';
        const needsImage =
          pdf &&
          (options.includeImages ||
            !page ||
            page.text.trim().length < 50 ||
            page.hasVisualContent ||
            /[\uFFFD\uE000-\uF8FF]/.test(page.text));
        return {
          number: num,
          text,
          ...(needsImage ? { image: await pdf.image(num).catch(() => undefined) } : {}),
        };
      }),
    );

    const payload = batch.map((q) => ({
      id: q.id,
      number: q.number,
      page: q.page,
      stem: q.stem,
      passage: q.passage,
      options: q.options.map((o) => o.text),
      correctIndex: Math.max(
        0,
        q.options.findIndex((o) => o.id === q.answerId),
      ),
      answerVerified: q.answerVerified,
      explanation: q.explanation,
      solutionText: q.sourceSolution?.text ?? '',
    }));

    try {
      const { result } = await runCustomJsonAi({
        taskLabel: `Verify questions ${batch[0].number}–${batch.at(-1)!.number}`,
        systemPrompt,
        userPrompt: JSON.stringify({ questions: payload }),
        pages: pageInputs,
        maxTokens: 8000,
        signal,
        sessionTracker: tracker,
        validate: (raw) => verifyMcqPatchSchema.parse(raw),
      });

      for (const item of result.items) {
        const existing = updatedQuestions.get(item.id);
        if (!existing) continue;
        if (item.accurate && !item.stem && !item.options && item.correctIndex == null && !item.explanation && !item.solutionText) {
          verifiedCount++;
          if (existing.answerVerified === false) {
            updatedQuestions.set(item.id, { ...existing, answerVerified: true });
          }
          continue;
        }
        const nextOptionsRaw = item.options ?? existing.options.map((o) => o.text);
        const currentAnsIdx = Math.max(
          0,
          existing.options.findIndex((o) => o.id === existing.answerId),
        );
        const targetIdx = item.correctIndex ?? currentAnsIdx;
        const repaired = repairChoiceList(nextOptionsRaw, targetIdx);
        if (!repaired) continue;
        const split = normaliseQuestionOptions(repaired.options, repaired.correctIndex);
        const nextOptions = item.options
          ? split.options.map((text, idx) => ({
              id: String.fromCharCode(65 + idx),
              label: String.fromCharCode(65 + idx),
              text,
            }))
          : existing.options;
        const clampedIdx = Math.min(Math.max(0, split.correctIndex), nextOptions.length - 1);
        const nextAnswerId = nextOptions[clampedIdx]?.id ?? existing.answerId;
        const nextSolutionText = item.solutionText?.trim();
        const patched: MCQ = {
          ...existing,
          ...(item.stem ? { stem: item.stem.trim() } : {}),
          ...(item.passage !== undefined ? { passage: item.passage.trim() } : {}),
          options: nextOptions,
          answerId: nextAnswerId,
          answerVerified: true,
          ...(item.correctIndex != null ? { answerOrigin: 'ai' } : {}),
          ...(item.explanation !== undefined ? { explanation: item.explanation.trim() } : {}),
          ...(nextSolutionText
            ? {
                sourceSolution: {
                  text: nextSolutionText,
                  pages: existing.pages.length ? existing.pages : [existing.page],
                },
              }
            : {}),
          // Preserve extracted question/solution crop regions non-destructively.
          ...(existing.questionRegion ? { questionRegion: existing.questionRegion } : {}),
          ...(existing.solutionRegion ? { solutionRegion: existing.solutionRegion } : {}),
        };
        updatedQuestions.set(item.id, patched);
        patchedCount++;
        verifiedCount++;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : 'AI verification failed.';
      for (const q of batch) {
        unresolvedQuestions.push(q.number);
        unresolvedPages.add(q.page);
      }
      if (!failureSummary) failureSummary = msg;
      if (err instanceof AggregateAgentError || tracker.localAgentsExhausted) {
        for (const rem of bank.questions.slice(i + batchSize)) {
          unresolvedQuestions.push(rem.number);
          unresolvedPages.add(rem.page);
        }
        break;
      }
    }
  }

  const unresolved: UnresolvedAiReport = {
    unresolvedQuestions: [...new Set(unresolvedQuestions)],
    unresolvedPages: [...unresolvedPages].sort((a, b) => a - b),
    failureSummary,
  };
  const nextWarnings = [...bank.warnings];
  const reportText = formatUnresolvedReport(unresolved);
  if (reportText) nextWarnings.push(reportText);

  return {
    result: {
      ...bank,
      questions: bank.questions.map((q) => updatedQuestions.get(q.id)!),
      warnings: [...new Set(nextWarnings)],
    },
    patchedCount,
    verifiedCount,
    unresolved,
  };
}

/**
 * Audits already-extracted vocabulary entries against the original PDF pages using AI.
 * Accurate entries remain untouched; only inaccurate or missing fields are patched.
 */
export async function verifyVocabularyEntriesWithAi(
  entries: Entry[],
  pages: PageData[],
  pdf: Pick<Awaited<ReturnType<typeof openPdf>>, 'image'> | undefined,
  options: { documentId: string; includeImages?: boolean; batchSize?: number },
  tracker: AiSessionTracker = createAiSessionTracker(),
  progress: Progress = () => {},
  signal?: AbortSignal,
): Promise<VerificationResult<Entry[]>> {
  if (!entries.length) {
    return {
      result: entries,
      patchedCount: 0,
      verifiedCount: 0,
      unresolved: { unresolvedQuestions: [], unresolvedPages: [], failureSummary: '' },
    };
  }

  const batchSize = Math.min(5, Math.max(3, options.batchSize ?? 4));
  const pageByNumber = new Map(pages.map((p) => [p.number, p]));
  const updated = new Map(entries.map((e) => [e.id, e]));
  const unresolvedPages = new Set<number>();
  let failureSummary = '';
  let patchedCount = 0;
  let verifiedCount = 0;

  const systemPrompt = `You are a strict PDF vocabulary accuracy auditor.
Check each extracted word entry against the original PDF page.
If accurate and complete, return {"id": "...", "accurate": true}.
Only return patched fields when inaccurate or missing.
Return strict JSON: {"items":[{"id":"...","accurate":true}]}`;

  for (let i = 0; i < entries.length; i += batchSize) {
    if (signal?.aborted) throw new Error('Verification paused by user.');
    const batch = entries.slice(i, i + batchSize);
    progress(
      `Verifying vocabulary (${Math.min(i + batch.length, entries.length)} of ${entries.length})…`,
      60 + Math.round(((i + batch.length) / Math.max(1, entries.length)) * 38),
    );
    const pageNums = [
      ...new Set(
        batch.flatMap((e) =>
          e.sources.filter((s) => s.documentId === options.documentId).map((s) => s.page),
        ),
      ),
    ];
    const pageInputs = await Promise.all(
      pageNums.map(async (num) => {
        const page = pageByNumber.get(num);
        const text = page ? readingText(page).slice(0, 24000) : '';
        const needsImage =
          pdf &&
          (options.includeImages || !page || page.text.trim().length < 30 || page.hasVisualContent);
        return {
          number: num,
          text,
          ...(needsImage ? { image: await pdf.image(num).catch(() => undefined) } : {}),
        };
      }),
    );

    const payload = batch.map((e) => ({
      id: e.id,
      word: e.word,
      meaningEn: e.meaningEn,
      meaningHi: e.meaningHi,
      mnemonic: e.mnemonic,
      example: e.example,
      synonyms: e.synonyms.map((s) => s.term),
      antonyms: e.antonyms.map((a) => a.term),
    }));

    try {
      const { result } = await runCustomJsonAi({
        taskLabel: `Verify words ${i + 1}–${i + batch.length}`,
        systemPrompt,
        userPrompt: JSON.stringify({ entries: payload }),
        pages: pageInputs,
        maxTokens: 6000,
        signal,
        sessionTracker: tracker,
        validate: (raw) => verifyVocabPatchSchema.parse(raw),
      });

      for (const item of result.items) {
        const existing = updated.get(item.id);
        if (!existing) continue;
        if (
          item.accurate &&
          !item.meaningEn &&
          !item.meaningHi &&
          !item.mnemonic &&
          !item.example &&
          !item.synonyms &&
          !item.antonyms
        ) {
          verifiedCount++;
          continue;
        }
        const next: Entry = {
          ...existing,
          ...(item.word ? { word: item.word.trim() } : {}),
          ...(item.meaningEn ? { meaningEn: item.meaningEn.trim(), origins: { ...existing.origins, meaningEn: 'ai' } } : {}),
          ...(item.meaningHi ? { meaningHi: item.meaningHi.trim() } : {}),
          ...(item.mnemonic ? { mnemonic: item.mnemonic.trim() } : {}),
          ...(item.example ? { example: item.example.trim() } : {}),
          ...(item.synonyms?.length
            ? { synonyms: item.synonyms.map((term) => ({ term: term.trim(), explanation: '' })) }
            : {}),
          ...(item.antonyms?.length
            ? { antonyms: item.antonyms.map((term) => ({ term: term.trim(), explanation: '' })) }
            : {}),
        };
        updated.set(item.id, next);
        patchedCount++;
        verifiedCount++;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : 'AI verification failed.';
      for (const p of pageNums) unresolvedPages.add(p);
      if (!failureSummary) failureSummary = msg;
      if (err instanceof AggregateAgentError || tracker.localAgentsExhausted) {
        for (const rem of entries.slice(i + batchSize)) {
          for (const s of rem.sources) unresolvedPages.add(s.page);
        }
        break;
      }
    }
  }

  return {
    result: entries.map((e) => updated.get(e.id)!),
    patchedCount,
    verifiedCount,
    unresolved: {
      unresolvedQuestions: [],
      unresolvedPages: [...unresolvedPages].sort((a, b) => a - b),
      failureSummary,
    },
  };
}
