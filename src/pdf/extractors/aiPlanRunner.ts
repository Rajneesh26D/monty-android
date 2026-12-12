import { z } from 'zod';
import type { Area, Bank, MCQ, StudyItem } from '../../../shared/monty';
import type { Progress } from '../../services/importer';
import { runCustomJsonAi } from '../../services/api';
import {
  AggregateAgentError,
  createAiSessionTracker,
  type AiSessionTracker,
} from '../../services/aiOrchestrator';
import { loadAiVault } from '../../services/aiKeys';
import type { PageData } from '../parser';
import { normaliseQuestionOptions } from '../optionSplit';
import { repairChoiceList } from '../../../shared/choice-repair';
import { readingText } from '../readingText';
import type { openPdf } from '../reader';
import { readJob, saveJob } from '../../storage/repository';
import {
  aiStrategyPlanSchema,
  type AiStrategyPlan,
  type ExtractionOptions,
} from './types';

const safeStr = (max: number) =>
  z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .transform((v) => (v == null ? '' : String(v).slice(0, max)));

const clampedBounds = z
  .tuple([z.coerce.number(), z.coerce.number(), z.coerce.number(), z.coerce.number()])
  .transform(([l, t, r, b]): [number, number, number, number] => [
    Math.min(1, Math.max(0, l)),
    Math.min(1, Math.max(0, t)),
    Math.min(1, Math.max(0, r)),
    Math.min(1, Math.max(0, b)),
  ])
  .nullish()
  .transform((v) => v ?? undefined);

const regionAwareOutputSchema = z.object({
  study: z
    .array(
      z.object({
        title: z
          .union([z.string(), z.number(), z.null(), z.undefined()])
          .transform((v) => (v == null || !String(v).trim() ? 'Study card' : String(v).slice(0, 500))),
        text: safeStr(12000),
        hindi: safeStr(5000),
        page: z.coerce.number().int().positive().catch(1),
        bounds: clampedBounds,
      }),
    )
    .max(100)
    .nullish()
    .transform((v) => v ?? []),
  questions: z
    .array(
      z.object({
        stem: z.string().min(1).max(12000),
        passage: safeStr(18000),
        options: z.array(z.union([z.string(), z.number()]).transform((v) => String(v).slice(0, 4000))).min(2).max(6),
        correctIndex: z
          .union([z.number(), z.string(), z.null(), z.undefined()])
          .transform((v) => {
            if (v == null || v === '') return undefined;
            const n = Number(v);
            return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
          })
          .optional(),
        page: z.coerce.number().int().positive().catch(1),
        explanation: safeStr(4000),
        solutionText: z
          .union([z.string(), z.null(), z.undefined()])
          .transform((v) => (v == null || !v.trim() ? undefined : v.slice(0, 12000))),
        questionBounds: clampedBounds,
        solutionBounds: clampedBounds,
      }),
    )
    .max(60)
    .nullish()
    .transform((v) => v ?? []),
});

/**
 * Uses the configured priority AI agent to analyze sample pages + user prompt
 * and select the optimal extractor strategy (or configure a custom JSON extraction plan).
 */
export async function planPdfExtractionStrategy(options: {
  pages: PageData[];
  area: Area;
  extraction: ExtractionOptions;
  pdf: Awaited<ReturnType<typeof openPdf>>;
  signal?: AbortSignal;
  sessionTracker?: AiSessionTracker;
}): Promise<AiStrategyPlan | null> {
  const { pages, area, extraction, pdf, signal, sessionTracker } = options;
  const vault = await loadAiVault();
  if (sessionTracker?.localAgentsExhausted || !vault.agents.some((a) => a.enabled && !a.retired && a.apiKey.trim()))
    return null;
  const samplePages = pages.slice(0, Math.min(2, pages.length));
  const systemPrompt = `You are a PDF layout & extractor routing agent for an Indian exam prep app (subject: ${area}).
Inspect the sample PDF pages (text + images) and the user's extraction instructions, then pick the best strategy:
- "grid-panels": 2x2, 2x1, or 1x2 boxed slide grids, coaching class slides, handwritten solutions beside boxed questions, or multi-panel pages where each panel should become its own card/page. Specify grid {cols, rows}.
- "maths-worked": sequential maths MCQs with inline worked solutions or highlighted choices.
- "standard-mcq": traditional sequential MCQ sheets with an answer key.
- "vocab-table": tabular vocabulary lists (Word, Meaning, Hindi, Synonyms, Antonyms).
- "idioms-columns": two-column idioms/phrases lists.
- "passage-rc": reading comprehension passages, cloze tests, or PQRS para-jumbles with shared passages.
- "column-notes": multi-column theory/grammar notes and rules without MCQs.
- "ai-custom-plan": any other hybrid, mixed, diagram-heavy, or user-requested custom format.
Return strict JSON matching: {"chosenExtractor":"...","reason":"...","grid":{"cols":2,"rows":2},"splitQuestionAndSolution":true,"attachVisualCrops":true,"outputFocus":"mixed","refinedPrompt":"concise extraction rules for chunk worker"}`;

  try {
    const sampleInputs = await Promise.all(
      samplePages.map(async (p) => ({
        number: p.number,
        text: readingText(p).slice(0, 6000),
        image: await pdf.image(p.number, undefined, 1.3),
      })),
    );
    const { result } = await runCustomJsonAi({
      taskLabel: 'Inspecting PDF layout',
      systemPrompt,
      userPrompt: JSON.stringify({
        area,
        totalPages: pages.length,
        mode: extraction.mode,
        userInstructions: extraction.customPrompt ?? '',
      }),
      pages: sampleInputs,
      maxTokens: 2048,
      signal,
      sessionTracker,
      validate: (raw) => aiStrategyPlanSchema.parse(raw),
    });
    return result;
  } catch (err) {
    if (err instanceof AggregateAgentError) throw err;
    return null;
  }
}

/**
 * Executes an AI-guided custom extraction plan (including Passage/RC, Column Notes,
 * and arbitrary Custom Prompt instructions), optionally attaching normalized visual crops.
 */
export async function runAiGuidedExtractor(options: {
  pages: PageData[];
  area: Area;
  bankId: string;
  jobId: string;
  strategyLabel: string;
  customPrompt: string;
  captureVisualCrops: boolean;
  includeImages?: boolean;
  pdf: Awaited<ReturnType<typeof openPdf>>;
  progress: Progress;
  signal?: AbortSignal;
  sessionTracker?: AiSessionTracker;
}): Promise<Bank> {
  const {
    pages,
    area,
    bankId,
    jobId,
    strategyLabel,
    customPrompt,
    captureVisualCrops,
    includeImages = true,
    pdf,
    progress,
    signal,
    sessionTracker,
  } = options;
  const session = sessionTracker ?? createAiSessionTracker();

  const useful = pages.filter((p) => p.text.trim().length > 20 || p.hasVisualContent);
  const study: StudyItem[] = [];
  const questions: MCQ[] = [];
  const warnings: string[] = [];

  const systemPrompt = `You are executing extraction strategy "${strategyLabel}" for subject "${area}".
Extract study cards and/or interactive MCQs cleanly so they are easy to read on a mobile phone without opening the PDF.
Preserve Hindi/Devanagari cleanly, math expressions/fractions, and shared reading passages.
If diagrams, handwritten ink solutions, or visual boxes matter on a page, include normalized bounding boxes [left, top, right, bottom] (0.0 to 1.0) in bounds / questionBounds / solutionBounds so our app displays cropped PDF visuals right inside the card.
${customPrompt ? `\nINSTRUCTIONS:\n${customPrompt}` : ''}
Return strict JSON: {"study":[{"title":"...","text":"...","hindi":"","page":1,"bounds":[0,0,1,1]}],"questions":[{"stem":"...","passage":"","options":["...","..."],"correctIndex":0,"page":1,"explanation":"...","solutionText":"","questionBounds":[0,0,1,1],"solutionBounds":[0,0,1,1]}]}`;

  const BATCH = 2;
  for (let i = 0; i < useful.length; i += BATCH) {
    if (signal?.aborted) throw new Error('Import paused. Completed pages are saved.');
    const group = useful.slice(i, i + BATCH);
    const cacheKey = `custom-plan-v1-${jobId}-${strategyLabel}-${group.map((p) => p.number).join('-')}`;
    progress(
      `Extracting (${strategyLabel}) · pages ${group.map((p) => p.number).join(', ')}`,
      55 + Math.round(((i + group.length) / Math.max(1, useful.length)) * 40),
    );

    let result = await readJob<z.infer<typeof regionAwareOutputSchema>>(cacheKey).catch(
      () => undefined,
    );
    if (!result) {
      try {
        const inputs = await Promise.all(
          group.map(async (p) => ({
            number: p.number,
            text: readingText(p).slice(0, 24000),
            ...(includeImages ? { image: await pdf.image(p.number, undefined, 1.6) } : {}),
          })),
        );
        const res = await runCustomJsonAi({
          taskLabel: `Extract pages ${group.map((p) => p.number).join(', ')}`,
          systemPrompt,
          userPrompt: JSON.stringify({ area, pages: group.map((p) => p.number) }),
          pages: inputs,
          maxTokens: 10000,
          signal,
          sessionTracker: session,
          validate: (raw) => regionAwareOutputSchema.parse(raw),
        });
        result = res.result;
        await saveJob(cacheKey, result).catch(() => {});
      } catch (err) {
        if (signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : 'Extraction failed.';
        warnings.push(
          `Pages ${group.map((p) => p.number).join(', ')}: ${msg}`,
        );
        // If every configured AI agent was already exhausted on this batch, stop immediately
        // instead of repeating the full provider/model cascade across every remaining page.
        if (err instanceof AggregateAgentError) {
          if (i + BATCH < useful.length) {
            const remainingPages = useful.slice(i + BATCH).map((p) => p.number);
            warnings.push(
              `Unresolved pages ${remainingPages.join(', ')}: all AI providers failed (${msg}). Fix or add an AI provider key, or edit manually.`,
            );
          }
          break;
        }
        continue;
      }
    }

    for (const s of result.study) {
      study.push({
        id: `${bankId}-s${study.length + 1}`,
        title: s.title,
        text: s.text,
        hindi: s.hindi,
        page: s.page,
        ...(captureVisualCrops
          ? {
              visualRegion: {
                page: s.page,
                bounds: s.bounds ?? [0.02, 0.02, 0.98, 0.98],
              },
            }
          : {}),
      });
    }

    for (const q of result.questions) {
      const hasVerifiedAnswer = q.correctIndex != null;
      const repaired = repairChoiceList(q.options, q.correctIndex ?? 0);
      if (!repaired) continue;
      const split = normaliseQuestionOptions(repaired.options, repaired.correctIndex);
      const answerIdx = Math.min(Math.max(0, split.correctIndex), split.options.length - 1);
      questions.push({
        id: `${bankId}-q${questions.length + 1}`,
        number: questions.length + 1,
        stem: q.stem,
        meaningHi: '',
        passage: q.passage,
        options: split.options.map((text, idx) => ({
          id: String(idx),
          label: String.fromCharCode(65 + idx),
          text,
        })),
        answerId: String(answerIdx),
        page: q.page,
        pages: [q.page],
        origin: 'pdf',
        answerOrigin: 'ai',
        answerVerified: hasVerifiedAnswer,
        evidence: q.stem.slice(0, 140),
        explanation: hasVerifiedAnswer ? q.explanation : '',
        ...(hasVerifiedAnswer && q.solutionText
          ? { sourceSolution: { text: q.solutionText, pages: [q.page] } }
          : {}),
        ...(captureVisualCrops && q.questionBounds
          ? { questionRegion: { page: q.page, bounds: q.questionBounds } }
          : {}),
        ...(captureVisualCrops && (q.solutionBounds || q.solutionText)
          ? {
              solutionRegion: {
                page: q.page,
                bounds: q.solutionBounds ?? q.questionBounds ?? [0.02, 0.02, 0.98, 0.98],
              },
            }
          : {}),
      });
    }
  }

  return {
    version: 1,
    id: bankId,
    kind: area === 'maths' ? 'maths' : 'general',
    study,
    questions,
    warnings:
      study.length || questions.length
        ? warnings
        : [...warnings, 'No study cards or questions extracted. Try adding clearer instructions.'],
  };
}
