import { z } from 'zod';
import type { Area, Bank, MCQ, PdfRegion, StudyItem } from '../../../shared/monty';
import type { Progress } from '../../services/importer';
import { extractGeneral, runCustomJsonAi } from '../../services/api';
import {
  AggregateAgentError,
  createAiSessionTracker,
  type AiSessionTracker,
} from '../../services/aiOrchestrator';
import { canUseConnectedCloudAi } from '../../services/cloud';
import type { GeneralOutput } from '../../../shared/general';
import { linesOf, type PageData } from '../parser';
import { normaliseQuestionOptions, splitInlineOptions } from '../optionSplit';
import { repairChoiceList } from '../../../shared/choice-repair';
import { readingText } from '../readingText';
import type { openPdf } from '../reader';
import { readJob, saveJob } from '../../storage/repository';

export interface PanelSlice {
  index: number;
  page: number;
  row: number;
  col: number;
  region: PdfRegion;
  text: string;
}

export interface GridGeometry {
  cols: number;
  rows: number;
  confidence: number;
  reason: string;
}

const safeStr = (max: number) =>
  z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .transform((v) => (v == null ? '' : String(v).slice(0, max)))
    .default('');

const optionalPositiveInt = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
  })
  .optional();

const optionalNonNegativeInt = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
  })
  .optional();

const panelAiResponseSchema = z.object({
  panels: z
    .array(
      z.object({
        panelIndex: z.coerce.number().int().positive(),
        kind: z.enum(['study', 'mcq', 'skip']).catch('study'),
        title: safeStr(400),
        summary: safeStr(12000),
        hindi: safeStr(5000),
        questionNumber: optionalPositiveInt,
        stem: safeStr(12000),
        options: z
          .array(z.union([z.string(), z.number()]).transform((v) => String(v).slice(0, 2000)))
          .nullish()
          .transform((v) => v ?? []),
        correctIndex: optionalNonNegativeInt,
        answerOrigin: z.enum(['pdf', 'ai']).optional(),
        explanation: safeStr(4000),
        solutionText: safeStr(12000),
        solutionSide: z
          .enum(['left', 'right', 'top', 'bottom', 'full'])
          .nullish()
          .transform((v) => v ?? 'left')
          .catch('left'),
      }),
    )
    .max(20),
});

/**
 * Inspects spatial text distribution and repeated slide markers across sample pages
 * to detect 2x2 (4-panel) or 2x1 / 1x2 multi-box PDFs like coaching slide exports.
 */
export function detectGridGeometry(pages: PageData[]): GridGeometry | null {
  const sample = pages.slice(0, Math.min(8, pages.length)).filter((p) => p.items.length > 0 || p.hasVisualContent);
  if (!sample.length) return null;

  let fourQuadrantPages = 0;
  let twoColLandscapePages = 0;
  let repeatedFooterHits = 0;

  for (const page of sample) {
    const w = Math.max(1, page.width);
    const h = Math.max(1, page.height);
    const landscape = w > h * 1.12;
    const quadrants = [false, false, false, false];
    const halvesX = [false, false];

    for (const item of page.items) {
      if (!item.text.trim()) continue;
      const cx = (item.x + item.width / 2) / w;
      const cy = item.y / h;
      const qx = cx < 0.5 ? 0 : 1;
      const qy = cy < 0.5 ? 0 : 1;
      quadrants[qy * 2 + qx] = true;
      halvesX[qx] = true;
    }

    const qCount = quadrants.filter(Boolean).length;
    if (landscape && qCount >= 3) fourQuadrantPages++;
    else if (landscape && halvesX[0] && halvesX[1]) twoColLandscapePages++;

    // Detect repeated footer/watermark labels or 4 slide numbers (`1 2 / 3 4`) on one page.
    const counts = new Map<string, number>();
    for (const line of linesOf(page.items)) {
      const normalized = line.trim().toLowerCase();
      if (normalized.length >= 6 && normalized.length <= 45)
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
    if ([...counts.values()].some((c) => c >= 3)) repeatedFooterHits++;
  }

  if (
    fourQuadrantPages >= Math.max(1, Math.ceil(sample.length * 0.45)) ||
    (repeatedFooterHits >= 1 && fourQuadrantPages >= 1)
  ) {
    return {
      cols: 2,
      rows: 2,
      confidence: repeatedFooterHits > 0 ? 0.95 : 0.85,
      reason: 'Detected 2x2 slide grid panels per landscape page',
    };
  }

  if (twoColLandscapePages >= Math.max(2, Math.ceil(sample.length * 0.6))) {
    return {
      cols: 2,
      rows: 1,
      confidence: 0.72,
      reason: 'Detected side-by-side 2-panel landscape layout',
    };
  }

  return null;
}

/** Slices every page into normalized `[left, top, right, bottom]` panels in sequential reading order. */
export function sliceGridPanels(pages: PageData[], cols: number, rows: number): PanelSlice[] {
  const panels: PanelSlice[] = [];
  let seq = 1;
  const padX = 0.015;
  const padY = 0.015;

  for (const page of pages) {
    const w = Math.max(1, page.width);
    const h = Math.max(1, page.height);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const rawL = c / cols;
        const rawR = (c + 1) / cols;
        const rawT = r / rows;
        const rawB = (r + 1) / rows;
        const region: PdfRegion = {
          page: page.number,
          bounds: [
            Math.max(0, rawL + (c === 0 ? 0.02 : padX)),
            Math.max(0, rawT + (r === 0 ? 0.02 : padY)),
            Math.min(1, rawR - (c === cols - 1 ? 0.02 : padX)),
            Math.min(1, rawB - (r === rows - 1 ? 0.02 : padY)),
          ],
        };

        const boxItems = page.items.filter((item) => {
          const cx = (item.x + item.width * 0.5) / w;
          const cy = item.y / h;
          return cx >= rawL && cx <= rawR && cy >= rawT && cy <= rawB;
        });
        const text = readingText({
          ...page,
          items: boxItems,
          text: linesOf(boxItems).join('\n'),
        }).trim();

        if (!text && !page.hasVisualContent) continue;
        panels.push({
          index: seq++,
          page: page.number,
          row: r,
          col: c,
          region,
          text,
        });
      }
    }
  }
  return panels;
}

function deriveSolutionSubRegion(
  panel: PdfRegion,
  side: 'left' | 'right' | 'top' | 'bottom' | 'full',
): PdfRegion {
  const [l, t, r, b] = panel.bounds;
  const w = r - l;
  const h = b - t;
  if (side === 'left') return { page: panel.page, bounds: [l, t, l + w * 0.58, b] };
  if (side === 'right') return { page: panel.page, bounds: [l + w * 0.42, t, r, b] };
  if (side === 'top') return { page: panel.page, bounds: [l, t, r, t + h * 0.58] };
  if (side === 'bottom') return { page: panel.page, bounds: [l, t + h * 0.42, r, b] };
  return panel;
}

function localFallbackPanelItem(
  panel: PanelSlice,
  bankId: string,
  captureVisualCrops = true,
): { study?: StudyItem; mcq?: MCQ } {
  const qMatch = panel.text.match(/(?:^|\n)\s*Q(?:uestion)?\.?\s*(\d{1,4})\b/i);
  const choiceMatches = [
    ...panel.text.matchAll(/(?:^|\n)\s*(?:\(([a-hA-H1-8])\)|([a-hA-H1-8])[.)])\s+([^\n]+)/g),
  ];
  if (choiceMatches.length >= 1) {
    const split = splitInlineOptions(
      choiceMatches.map((m) => m[0].trim()),
      0,
    );
    const cleanedOptions = split.options.map((text) => text.trim()).filter(Boolean);
    if (cleanedOptions.length >= 2) {
      const number = qMatch ? Number(qMatch[1]) : panel.index;
      const firstChoiceIdx = choiceMatches[0].index ?? 0;
      const lastChoice = choiceMatches[choiceMatches.length - 1];
      const afterChoices = panel.text
        .slice((lastChoice.index ?? 0) + lastChoice[0].length)
        .trim();
      const stemPart = panel.text
        .slice(0, firstChoiceIdx)
        .replace(/Q(?:uestion)?\.?\s*\d{1,4}[.)]?/i, '')
        .trim();
      const ansMatch = afterChoices.match(
        /(?:^|\n)\s*(?:correct\s*)?(?:ans(?:wer)?|key)\s*[:.\-–]?\s*\(?([a-hA-H1-8])\)?(?:\s|$)/i,
      );
      const solMatch = afterChoices.match(
        /(?:^|\n)\s*(?:worked\s+)?(?:sol(?:ution)?|exp(?:lanation)?)\s*[:.\-–]\s*([\s\S]+)$/i,
      );
      const options = cleanedOptions.slice(0, 8).map((text, idx) => ({
        id: String(idx),
        label: String.fromCharCode(65 + idx),
        text,
      }));
      let answerIdx = 0;
      let answerVerified = false;
      if (ansMatch) {
        const rawAns = ansMatch[1].toUpperCase();
        const parsedIdx = /^[1-8]$/.test(rawAns) ? Number(rawAns) - 1 : rawAns.charCodeAt(0) - 65;
        if (parsedIdx >= 0 && parsedIdx < options.length) {
          answerIdx = parsedIdx;
          answerVerified = true;
        }
      }
      const solText = solMatch ? solMatch[1].trim() : '';
      return {
        mcq: {
          id: `${bankId}-q${panel.index}`,
          number,
          stem: stemPart || `Slide ${panel.index} Question ${number}`,
          meaningHi: '',
          passage: '',
          options,
          answerId: String(answerIdx),
          page: panel.page,
          pages: [panel.page],
          origin: 'pdf',
          answerOrigin: 'pdf',
          answerVerified,
          evidence: stemPart.slice(0, 120) || `Panel ${panel.index}`,
          explanation: answerVerified ? solText : '',
          ...(answerVerified && solText ? { sourceSolution: { text: solText, pages: [panel.page] } } : {}),
          ...(captureVisualCrops
            ? {
                questionRegion: panel.region,
                solutionRegion: panel.region,
              }
            : {}),
        },
      };
    }
  }

  const lines = panel.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const title = lines[0]?.slice(0, 80) || `Slide ${panel.index}`;
  const body = lines.slice(1).join('\n') || panel.text || `Slide panel ${panel.index} from page ${panel.page}`;
  return {
    study: {
      id: `${bankId}-s${panel.index}`,
      title,
      text: body,
      hindi: '',
      page: panel.page,
      ...(captureVisualCrops ? { visualRegion: panel.region } : {}),
      panelIndex: panel.index,
    },
  };
}

const CLOUD_PANEL_BATCH = 3;

const CLOUD_PANEL_INSTRUCTION =
  'One slide panel. Return one study card or one MCQ. Use this page number.';

function cloudPanelPages(
  batch: PanelSlice[],
  panelPages: { number: number; text: string; image: string }[],
  customPrompt?: string,
) {
  const byIndex = new Map(panelPages.map((page) => [page.number, page]));
  const instructions = [CLOUD_PANEL_INSTRUCTION, customPrompt?.trim()].filter(Boolean).join('\n');
  return batch.map((panel) => {
    const page = byIndex.get(panel.index)!;
    return {
      number: panel.index,
      text: `${instructions}\n${panel.text}`.slice(0, 30000),
      image: page.image,
    };
  });
}

function panelLooksLikeQuestion(text: string): boolean {
  return (
    /(?:^|\n)\s*Q\.?\s*\d{1,4}\b/i.test(text) ||
    [...text.matchAll(/(?:^|\n)\s*[a-dA-D][.)]\s+\S/g)].length >= 2
  );
}

function mapCloudOutputToPanels(
  output: GeneralOutput,
  batch: PanelSlice[],
): z.infer<typeof panelAiResponseSchema>['panels'] {
  const panels: z.infer<typeof panelAiResponseSchema>['panels'] = [];
  for (const panel of batch) {
    const study = output.study.filter((item) => item.page === panel.index);
    // The general prompt also invents practice questions from notes. Keep a panel as an
    // MCQ only when the source panel itself looks like a question, otherwise preserve the
    // slide's study content.
    const question = panelLooksLikeQuestion(panel.text)
      ? output.questions.find(
          (item) => item.page === panel.index && item.options.length >= 2,
        )
      : undefined;
    const repaired = question
      ? repairChoiceList(question.options, question.correctIndex)
      : null;
    if (question && repaired) {
      const sourceNumber = panel.text.match(/(?:^|\n)\s*Q\.?\s*(\d{1,4})\b/i);
      panels.push({
        panelIndex: panel.index,
        kind: 'mcq',
        title: study[0]?.title ?? `Slide ${panel.index}`,
        summary:
          study
            .map((item) => item.text.trim())
            .filter(Boolean)
            .join('\n\n')
            .slice(0, 12000) || question.stem,
        hindi: study[0]?.hindi ?? '',
        questionNumber: sourceNumber ? Number(sourceNumber[1]) : panel.index,
        stem: question.stem,
        options: repaired.options,
        correctIndex: repaired.correctIndex,
        answerOrigin: question.generated ? 'ai' : 'pdf',
        explanation: question.explanation || question.sourceSolution?.text || '',
        solutionText: question.sourceSolution?.text || question.explanation || '',
        solutionSide: 'full',
      });
      continue;
    }
    if (!study.length) continue;
    panels.push({
      panelIndex: panel.index,
      kind: 'study',
      title: study[0].title,
      summary: study
        .map((item) => item.text.trim())
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 12000),
      hindi: study
        .map((item) => item.hindi.trim())
        .filter(Boolean)
        .join('\n')
        .slice(0, 5000),
      questionNumber: undefined,
      stem: '',
      options: [],
      correctIndex: undefined,
      explanation: '',
      solutionText: '',
      solutionSide: 'full',
    });
  }
  return panels;
}

/**
 * Uses the connected backend's built-in cloud agents (Gemini / InferX / OpenRouter)
 * when no personal key is available. /api/extract accepts at most three pages per call,
 * so panels are sent in small groups while keeping each panel's own page number.
 */
async function extractPanelsViaCloud(options: {
  batch: PanelSlice[];
  panelPages: { number: number; text: string; image: string }[];
  area: Area;
  customPrompt?: string;
  signal?: AbortSignal;
  sessionTracker?: AiSessionTracker;
}): Promise<z.infer<typeof panelAiResponseSchema>> {
  const { batch, panelPages, area, customPrompt, signal, sessionTracker } = options;
  const pages = cloudPanelPages(batch, panelPages, customPrompt);
  const panels: z.infer<typeof panelAiResponseSchema>['panels'] = [];
  for (let i = 0; i < pages.length; i += CLOUD_PANEL_BATCH) {
    if (signal?.aborted) throw new Error('Import paused. Completed panels are saved.');
    const output = await extractGeneral(
      {
        area,
        task: 'study',
        skipLocalAgents: true,
        pages: pages.slice(i, i + CLOUD_PANEL_BATCH),
      },
      signal,
      sessionTracker,
    );
    panels.push(...mapCloudOutputToPanels(output, batch.slice(i, i + CLOUD_PANEL_BATCH)));
  }
  return { panels };
}

/**
 * Extracts multi-panel grid PDFs cleanly: every panel becomes its own mobile-ready study slide card
 * or interactive MCQ with cropped question/handwritten-solution visual regions.
 */
export async function runGridPanelsExtractor(options: {
  pages: PageData[];
  cols: number;
  rows: number;
  area: Area;
  bankId: string;
  jobId: string;
  pdf: Awaited<ReturnType<typeof openPdf>>;
  progress: Progress;
  customPrompt?: string;
  captureVisualCrops?: boolean;
  offlineOnly?: boolean;
  signal?: AbortSignal;
  sessionTracker?: AiSessionTracker;
}): Promise<Bank> {
  const {
    pages,
    cols,
    rows,
    area,
    bankId,
    jobId,
    pdf,
    progress,
    customPrompt,
    captureVisualCrops = true,
    offlineOnly = false,
    signal,
    sessionTracker,
  } = options;
  const session = sessionTracker ?? createAiSessionTracker();

  const panels = sliceGridPanels(pages, cols, rows);
  const study: StudyItem[] = [];
  const questions: MCQ[] = [];
  const warnings: string[] = [];

  if (offlineOnly) {
    for (const panel of panels) {
      if (signal?.aborted) throw new Error('Import paused. Completed panels are saved.');
      const fallback = localFallbackPanelItem(panel, bankId, captureVisualCrops);
      if (fallback.study) study.push(fallback.study);
      if (fallback.mcq) questions.push(fallback.mcq);
    }
    return {
      version: 1,
      id: bankId,
      kind: area === 'maths' ? 'maths' : 'general',
      study,
      questions,
      warnings,
    };
  }

  const systemPrompt = `You extract individual slide panels cropped from a ${cols}x${rows} lecture/practice PDF (${area}).
Each image + text represents ONE standalone rectangular slide box (numbered panelIndex).
Classify each panel carefully:
- If the box contains an objective question with options (a/b/c/d or A/B/C/D): set kind:"mcq", extract the full clean bilingual stem (English & Hindi if present), clean option texts without "a)" prefix, determine correctIndex (look for tick marks ✓, underlines, circles, or solve accurately if unmarked), set solutionSide ("left" if handwritten solution is on the left side of the box, "right" if on the right, "full" if mixed), and transcribe any handwritten/printed steps cleanly in solutionText + explanation.
- If the box is a concept explanation, formula sheet, title card, diagram, or worked example without multiple-choice options: set kind:"study", write a clear title, readable summary of text/formulas/examples, and hindi summary if Hindi appears.
- Skip only blank/empty boxes (kind:"skip").
${customPrompt ? `\nUSER CUSTOM INSTRUCTIONS:\n${customPrompt}\n` : ''}
Return strict JSON: {"panels":[{"panelIndex":1,"kind":"study","title":"...","summary":"...","hindi":"","questionNumber":null,"stem":"","options":[],"correctIndex":null,"explanation":"","solutionText":"","solutionSide":"left"}]}`;

  let batchSize = 4;
  let aiExhausted = false;
  let cloudPanelsOnly = false;
  for (let i = 0; i < panels.length; ) {
    if (signal?.aborted) throw new Error('Import paused. Completed panels are saved.');
    const batch = panels.slice(i, i + batchSize);
    const cacheKey = `grid-panel-v1-${bankId}-${cols}x${rows}-${batch[0].index}-${batch.at(-1)!.index}`;
    progress(
      `Extracting slide panels ${batch[0].index}–${batch.at(-1)!.index} of ${panels.length}`,
      55 + Math.round(((i + batch.length) / Math.max(1, panels.length)) * 40),
    );

    let parsedBatch = await readJob<z.infer<typeof panelAiResponseSchema>>(cacheKey).catch(
      () => undefined,
    );
    if (!parsedBatch && !aiExhausted) {
      const buildPanelPages = () =>
        Promise.all(
          batch.map(async (panel) => {
            const pageMeta = pages.find((p) => p.number === panel.page)!;
            const [l, t, r, b] = panel.region.bounds;
            const pxBounds: [number, number, number, number] = [
              l * pageMeta.width,
              t * pageMeta.height,
              r * pageMeta.width,
              b * pageMeta.height,
            ];
            return {
              number: panel.index,
              text: `PDF Page ${panel.page}, Panel #${panel.index}:\n${panel.text}`,
              image: await pdf.image(panel.page, pxBounds, 1.8),
            };
          }),
        );
      let panelPages: Awaited<ReturnType<typeof buildPanelPages>> | undefined;
      let localError: unknown;
      if (!cloudPanelsOnly) {
        try {
          panelPages = await buildPanelPages();
          const aiRes = await runCustomJsonAi({
            taskLabel: `Extract slides ${batch[0].index}–${batch.at(-1)!.index}`,
            systemPrompt,
            userPrompt: JSON.stringify({
              panelIndices: batch.map((p) => p.index),
            }),
            pages: panelPages,
            maxTokens: 10000,
            signal,
            sessionTracker: session,
            validate: (raw) => panelAiResponseSchema.parse(raw),
          });
          parsedBatch = aiRes.result;
          await saveJob(cacheKey, parsedBatch).catch(() => {});
        } catch (err) {
          if (signal?.aborted) throw err;
          localError = err;
        }
      }
      if (!parsedBatch) {
        const cloudAvailable =
          (cloudPanelsOnly || localError instanceof AggregateAgentError) &&
          (await canUseConnectedCloudAi());
        if (cloudAvailable) {
          try {
            panelPages ??= await buildPanelPages();
            parsedBatch = await extractPanelsViaCloud({
              batch,
              panelPages,
              area,
              customPrompt,
              signal,
              sessionTracker: session,
            });
            cloudPanelsOnly = true;
            batchSize = CLOUD_PANEL_BATCH;
            await saveJob(cacheKey, parsedBatch).catch(() => {});
          } catch (cloudError) {
            if (signal?.aborted) throw cloudError;
            aiExhausted = true;
            warnings.push(
              `Slides ${batch[0].index}–${batch.at(-1)!.index}: cloud AI failed (${cloudError instanceof Error ? cloudError.message : 'AI unavailable'}).`,
            );
          }
        } else if (cloudPanelsOnly || session.localAgentsExhausted) {
          aiExhausted = true;
          warnings.push(
            `Slides ${batch[0].index}–${batch.at(-1)!.index}: connect this phone or add an AI key to extract slides.`,
          );
        } else if (localError) {
          // A single malformed completion should not disable AI for the rest of the PDF.
          // Keep trying later batches; only the failed batch uses the offline box fallback.
          warnings.push(
            `Slides ${batch[0].index}–${batch.at(-1)!.index}: used offline box fallback (${localError instanceof Error ? localError.message : 'AI unavailable'}).`,
          );
        }
      }
    }

    for (const panel of batch) {
      const aiItem = parsedBatch?.panels.find((p) => p.panelIndex === panel.index);
      if (!aiItem) {
        const fallback = localFallbackPanelItem(panel, bankId, captureVisualCrops);
        if (fallback.study) study.push(fallback.study);
        if (fallback.mcq) questions.push(fallback.mcq);
        continue;
      }
      if (aiItem.kind === 'skip') {
        // Models occasionally skip a panel that still has readable text. Keep that
        // content instead of silently dropping a slide from the deck.
        if (panel.text.trim()) {
          const fallback = localFallbackPanelItem(panel, bankId, captureVisualCrops);
          if (fallback.study) study.push(fallback.study);
          if (fallback.mcq) questions.push(fallback.mcq);
        }
        continue;
      }
      if (aiItem.kind === 'mcq' && aiItem.options.length >= 2 && aiItem.stem.trim()) {
        const sourceNumber = panel.text.match(/(?:^|\n)\s*Q\.?\s*(\d{1,4})\b/i);
        const number = sourceNumber
          ? Number(sourceNumber[1])
          : (aiItem.questionNumber ?? questions.length + 1);
        const hasVerifiedAnswer = aiItem.correctIndex != null;
        const split = normaliseQuestionOptions(aiItem.options, aiItem.correctIndex ?? 0);
        const answerIdx = Math.min(Math.max(0, split.correctIndex), split.options.length - 1);
        const solText = aiItem.solutionText.trim();
        const explanationText = aiItem.explanation.trim() || solText;
        questions.push({
          id: `${bankId}-q${panel.index}`,
          number,
          stem: aiItem.stem.trim(),
          meaningHi: aiItem.hindi.trim(),
          passage: '',
          options: split.options.map((text, idx) => ({
            id: String(idx),
            label: String.fromCharCode(65 + idx),
            text: text.trim(),
          })),
          answerId: String(answerIdx),
          page: panel.page,
          pages: [panel.page],
          origin: 'pdf',
          answerOrigin: aiItem.answerOrigin ?? (hasVerifiedAnswer && !solText && explanationText ? 'ai' : 'pdf'),
          answerVerified: hasVerifiedAnswer,
          evidence: aiItem.stem.trim().slice(0, 140),
          explanation: hasVerifiedAnswer ? explanationText : '',
          ...(hasVerifiedAnswer && solText ? { sourceSolution: { text: solText, pages: [panel.page] } } : {}),
          ...(captureVisualCrops
            ? {
                questionRegion: panel.region,
                solutionRegion: hasVerifiedAnswer
                  ? deriveSolutionSubRegion(panel.region, aiItem.solutionSide)
                  : panel.region,
              }
            : {}),
        });
      } else {
        study.push({
          id: `${bankId}-s${panel.index}`,
          title: aiItem.title.trim() || `Slide ${panel.index}`,
          text: aiItem.summary.trim() || panel.text || `Slide ${panel.index}`,
          hindi: aiItem.hindi.trim(),
          page: panel.page,
          panelIndex: panel.index,
          ...(captureVisualCrops ? { visualRegion: panel.region } : {}),
        });
      }
    }
    i += batch.length;
  }

  return {
    version: 1,
    id: bankId,
    kind: area === 'maths' ? 'maths' : 'general',
    study,
    questions,
    warnings,
  };
}
