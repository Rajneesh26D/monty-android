import { MAX_UPLOAD_BYTES, UPLOAD_SIZE_ERROR } from '../../shared/uploads';
import type { State } from '../../shared/types';
import { uid } from '../../shared/types';
import type { Attachment, Bank, Area, Folder, MCQ, StudyItem } from '../../shared/monty';
import { bankSchema } from '../../shared/monty';
import {
  saveAttachment,
  readAttachment,
  saveJob,
  readJob,
  readStoredState,
} from '../storage/repository';
import { openPdf } from '../pdf/reader';
import { parsePages, type PageData } from '../pdf/parser';
import type { Entry } from '../../shared/types';
import { readingText } from '../pdf/readingText';
import {
  MathsParser,
  IdiomsParser,
  legacyMathItems,
  mathItemsV3,
  MATH_LAYOUT_VERSION,
} from '../pdf/content';
import { repairWorkedChoices, workedQuestions } from '../pdf/workedQuestions';
import { QuestionParser } from '../pdf/questions';
import {
  normaliseBankOptions,
  normaliseQuestionOptions,
  sanitizeBankForSave,
} from '../pdf/optionSplit';
import { userFacingError } from './errors';
import { repairChoiceList } from '../../shared/choice-repair';
import { repairMathBank } from '../core/repairMathBank';
import { extractGeneral } from './api';
import {
  AggregateAgentError,
  createAiSessionTracker,
  type AiSessionTracker,
} from './aiOrchestrator';
import { loadAiVault } from './aiKeys';
import { canUseConnectedCloudAi } from './cloud';
import { recoverMaths } from './mathsRecovery';
import { verifyExtractedBankWithAi } from './pdfVerifier';
import type { Commit, Progress } from './importer';
import type { GeneralOutput } from '../../shared/general';
import type { ExtractionOptions } from '../pdf/extractors/types';
import { detectGridGeometry, runGridPanelsExtractor } from '../pdf/extractors/gridPanels';
import { planPdfExtractionStrategy, runAiGuidedExtractor } from '../pdf/extractors/aiPlanRunner';
import { MAX_QUIZ_HTML_IMPORT_BYTES, parseQuizContent } from './quizImport';
import { createExamSet } from '../core/exams';
const banks = new Map<string, Bank>();
const bankLoads = new Map<string, Promise<Bank>>();
const repairAttempts = new Map<string, number>();

/** True when the user has at least one enabled personal AI key configured. */
async function hasActivePersonalAgent(): Promise<boolean> {
  const vault = await loadAiVault();
  return vault.agents.some((a) => a.enabled && !a.retired && a.apiKey.trim());
}

export async function readBank(id: string) {
  const cached = banks.get(id);
  if (
    cached &&
    (cached.kind !== 'maths' ||
      cached.mathLayoutVersion === MATH_LAYOUT_VERSION ||
      Date.now() - (repairAttempts.get(id) || 0) < 60000)
  )
    return cached;
  if (bankLoads.has(id)) return bankLoads.get(id)!;
  const pending = loadBank(id).finally(() => bankLoads.delete(id));
  bankLoads.set(id, pending);
  return pending;
}
async function loadBank(id: string) {
  const file = await readAttachment(id);
  let bank = bankSchema.parse(JSON.parse(new TextDecoder().decode(file.bytes)));
  if (bank.kind === 'maths' && bank.mathLayoutVersion !== MATH_LAYOUT_VERSION) {
    repairAttempts.set(id, Date.now());
    try {
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(file.bytes))),
      )
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const key = `math-layout-${MATH_LAYOUT_VERSION}-${id}`;
      const saved = await readJob<{ hash: string; bank: Bank }>(key);
      if (saved?.hash === hash) bank = bankSchema.parse(saved.bank);
      else {
        const state = await readStoredState();
        const source = Object.values(state?.monty?.attachments || {}).find(
          (a) => a.bankId === id && a.kind === 'practice',
        );
        if (source) {
          const original = await readAttachment(source.id);
          const pdf = await openPdf(original.bytes);
          try {
            if (pdf.count > 500)
              throw new Error('Original exceeds the supported repair page limit.');
            const previous = new MathsParser(
                (bank.mathLayoutVersion ?? 1) < 2 ? legacyMathItems : mathItemsV3,
                Math.min(bank.mathLayoutVersion ?? 2, 3),
              ),
              corrected = new MathsParser();
            const pages: PageData[] = [];
            for (let n = 1; n <= pdf.count; n++) {
              const page =
                (await readJob<PageData>(`page-v2-${source.id}-${n}`)) ?? (await pdf.page(n));
              pages.push(page);
              if ((bank.mathLayoutVersion ?? 1) < 4) {
                previous.add(page);
                corrected.add(page);
              }
            }
            if ((bank.mathLayoutVersion ?? 1) < 4)
              bank = repairMathBank(bank, previous.finish(id), corrected.finish(id));
            bank = { ...repairWorkedChoices(bank, pages), mathLayoutVersion: MATH_LAYOUT_VERSION };
            // This is a derived local view, not an overwrite of the shared bank.
            await saveJob(key, { hash, bank });
          } finally {
            await pdf.close();
          }
        }
      }
    } catch {
      /* Missing/offline originals must not block an existing study bank. Retry on reopening. */
    }
  }
  bank = normaliseBankOptions(bank);
  banks.set(id, bank);
  return bank;
}
export async function saveBank(bank: Bank) {
  const sanitized = sanitizeBankForSave(normaliseBankOptions(bank));
  if (sanitized.dropped) {
    const warning = `Skipped ${sanitized.dropped} incomplete AI question${
      sanitized.dropped === 1 ? '' : 's'
    } (missing choices). Retry or edit manually if needed.`;
    const warnings = sanitized.bank.warnings ?? [];
    if (!warnings.includes(warning))
      sanitized.bank = { ...sanitized.bank, warnings: [...warnings, warning] };
  }
  let data: Bank;
  try {
    data = bankSchema.parse(sanitized.bank);
  } catch (error) {
    throw new Error(userFacingError(error));
  }
  await saveAttachment(bank.id, new TextEncoder().encode(JSON.stringify(data)), 'application/json');
  banks.set(bank.id, data);
  return data;
}
export async function addNote(file: File, folderId: string, commit: Commit) {
  if (!file.size) throw new Error('This file is empty. Choose a file with content.');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(UPLOAD_SIZE_ERROR);
  const id = uid();
  await saveAttachment(id, file, file.type || 'application/octet-stream');
  const note: Attachment = {
    id,
    folderId,
    name: file.name,
    mime: file.type || 'application/octet-stream',
    size: file.size,
    pinned: false,
    kind: 'note',
    createdAt: Date.now(),
    count: 0,
    status: 'saved',
  };
  await commit((s) => ({
    ...s,
    monty: { ...s.monty!, attachments: { ...s.monty!.attachments, [id]: note } },
  }));
}

async function buildImportedQuizBank(file: File, kind: Bank['kind'] = 'general') {
  if (!file.size) throw new Error('This file is empty.');
  if (file.size > MAX_QUIZ_HTML_IMPORT_BYTES)
    throw new Error('Choose a quiz/HTML file no larger than 50 MB.');
  const text = await file.text();
  const parsed = parseQuizContent(file.name, text);
  const bankId = 'bank-' + uid();
  const attachmentId = 'import-' + uid();
  const questions: MCQ[] = parsed.questions.map((q, i) => ({
    id: `${bankId}-q${i + 1}`,
    number: i + 1,
    stem: q.stem,
    ...(q.topic ? { topic: q.topic } : {}),
    meaningHi: '',
    passage: q.passage,
    options: q.options.map((option, index) => ({
      id: String.fromCharCode(65 + index),
      label: String.fromCharCode(65 + index),
      text: option,
    })),
    answerId: String.fromCharCode(65 + q.correctIndex),
    page: q.page,
    pages: [q.page],
    origin: 'import',
    answerOrigin: 'import',
    answerVerified: true,
    evidence: `Imported from ${file.name}`,
    explanation: q.explanation,
    ...(q.questionImage ? { questionImage: q.questionImage } : {}),
    ...(q.solutionImage ? { solutionImage: q.solutionImage } : {}),
  }));
  const bank: Bank = {
    version: 1,
    id: bankId,
    kind,
    questions,
    study: [],
    warnings: parsed.warnings,
  };
  const saved = await saveBank(bank);
  return { parsed, bank: saved, bankId, attachmentId, questions: saved.questions };
}

export async function addImportedPractice(
  file: File,
  folder: Folder,
  commit: Commit,
) {
  const kind: Bank['kind'] = folder.area === 'maths' ? 'maths' : 'general';
  const { parsed, bankId, attachmentId, questions } = await buildImportedQuizBank(file, kind);
  const attachment: Attachment = {
    id: attachmentId,
    folderId: folder.id,
    name: parsed.name,
    mime: file.type || 'text/html',
    size: file.size,
    pinned: false,
    kind: 'practice',
    createdAt: Date.now(),
    bankId,
    count: questions.length,
    status: 'ready',
  };
  await commit((s) => ({
    ...s,
    monty: {
      ...s.monty!,
      banks: {
        ...s.monty!.banks,
        [bankId]: { id: bankId, kind, count: questions.length, studyCount: 0 },
      },
      attachments: {
        ...s.monty!.attachments,
        [attachmentId]: attachment,
      },
    },
  }));
  return { attachmentId, bankId, name: parsed.name, count: questions.length, warnings: parsed.warnings };
}

export async function addImportedQuiz(file: File, folderId: string, commit: Commit) {
  const { parsed, bankId, attachmentId, questions } = await buildImportedQuizBank(file, 'general');
  const attachment: Attachment = {
    id: attachmentId,
    folderId,
    name: parsed.name,
    mime: file.type || 'text/html',
    size: file.size,
    pinned: false,
    kind: 'practice',
    createdAt: Date.now(),
    bankId,
    count: questions.length,
    status: 'ready',
  };
  const generated = createExamSet(
    {
      folderId,
      attachmentId,
      bankId,
      name: parsed.name,
      source: 'pdf',
    },
    questions,
    1,
    null,
  );
  await commit((s) => ({
    ...s,
    monty: {
      ...s.monty!,
      banks: {
        ...s.monty!.banks,
        [bankId]: { id: bankId, kind: 'general', count: questions.length, studyCount: 0 },
      },
      attachments: {
        ...s.monty!.attachments,
        [attachmentId]: attachment,
      },
      tests: {
        ...s.monty!.tests,
        ...Object.fromEntries(
          generated.map((test) => [
            test.id,
            {
              ...test,
              selectionNumbers: questions.map((q) => q.number),
              durationMinutes: undefined,
            },
          ]),
        ),
      },
    },
  }));
  return { attachmentId, bankId, name: parsed.name, count: questions.length, warnings: parsed.warnings };
}

/**
 * Adds one or more image flashcards to a folder. Each image is stored as a regular
 * attachment so the collection persists across sessions and backups exactly like notes.
 */
export async function addFlashcards(files: File[], folderId: string, commit: Commit) {
  const image = /\.(jpe?g|png|webp|gif|hei[cf]|bmp|avif|svg)$/i;
  const cards: Attachment[] = [];
  for (const file of files) {
    if (!file.size) continue;
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(UPLOAD_SIZE_ERROR);
    if (!file.type.startsWith('image/') && !image.test(file.name))
      throw new Error(`${file.name} is not an image. Add JPG, PNG, WebP or GIF cards.`);
    const id = uid();
    await saveAttachment(id, file, file.type || 'image/jpeg');
    cards.push({
      id,
      folderId,
      name: file.name,
      mime: file.type || 'image/jpeg',
      size: file.size,
      pinned: false,
      kind: 'flashcard',
      createdAt: Date.now(),
      count: 0,
      status: 'saved',
    });
  }
  if (!cards.length) throw new Error('Choose at least one image for the flashcards.');
  await commit((s) => ({
    ...s,
    monty: {
      ...s.monty!,
      attachments: {
        ...s.monty!.attachments,
        ...Object.fromEntries(cards.map((card) => [card.id, card])),
      },
    },
  }));
  return cards;
}

export async function addPractice(
  file: File,
  folder: Folder,
  current: () => State,
  commit: Commit,
  progress: Progress,
  signal?: AbortSignal,
  extraction?: ExtractionOptions,
) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(UPLOAD_SIZE_ERROR);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-'))
    throw new Error('Choose a PDF file.');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
  if (
    Object.values(current().monty!.attachments).some(
      (a) => a.kind === 'practice' && a.folderId === folder.id && a.hash === hash,
    )
  )
    throw new Error('This PDF is already in this folder. Use Resume import on its card.');
  const id = uid();
  await saveAttachment(id, bytes, 'application/pdf');
  const attachment: Attachment = {
    id,
    folderId: folder.id,
    name: file.name.replace(/\.pdf$/i, ''),
    mime: 'application/pdf',
    size: file.size,
    pinned: false,
    kind: 'practice',
    createdAt: Date.now(),
    hash,
    count: 0,
    status: 'reading',
  };
  await commit((s) => ({
    ...s,
    monty: { ...s.monty!, attachments: { ...s.monty!.attachments, [id]: attachment } },
  }));
  await importPractice(id, folder, current, commit, progress, signal, extraction);
}
const runningImports = new Set<string>();
export async function importPractice(
  id: string,
  folder: Folder,
  current: () => State,
  commit: Commit,
  progress: Progress,
  signal?: AbortSignal,
  extraction?: ExtractionOptions,
) {
  if (runningImports.has(id)) throw new Error('This PDF is already being imported.');
  runningImports.add(id);
  try {
    if (navigator.locks)
      await navigator.locks.request('monty-import-' + id, { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Error('This PDF is being imported in another tab.');
        await processPractice(id, folder, current, commit, progress, signal, extraction);
      });
    else await processPractice(id, folder, current, commit, progress, signal, extraction);
  } finally {
    runningImports.delete(id);
  }
}
function applyVisualCropSetting(bank: Bank, captureVisualCrops: boolean): Bank {
  if (captureVisualCrops) return bank;
  return {
    ...bank,
    questions: bank.questions.map(({ questionRegion: _qr, solutionRegion: _sr, ...q }) => q),
    study: bank.study.map(({ visualRegion: _vr, ...s }) => s),
  };
}

export async function verifyPracticeBankWithAi(
  id: string,
  folder: Folder,
  current: () => State,
  commit: Commit,
  progress: Progress,
  signal?: AbortSignal,
) {
  const attachment = current().monty?.attachments[id];
  if (!attachment?.bankId) throw new Error('Extract this PDF first before verifying.');
  const existingBank = await readBank(attachment.bankId);
  const file = await readAttachment(id);
  const pdf = await openPdf(file.bytes);
  const session = createAiSessionTracker();
  try {
    const pages: PageData[] = [];
    for (let n = 1; n <= pdf.count; n++) {
      if (signal?.aborted) throw new Error('Verification paused.');
      let page = await readJob<PageData>(`page-v2-${id}-${n}`);
      if (!page) {
        page = await pdf.page(n);
        await saveJob(`page-v2-${id}-${n}`, page);
      }
      pages.push(page);
      progress(`Loading page ${n} of ${pdf.count}`, Math.round((n / pdf.count) * 45));
    }
    const verified = await verifyExtractedBankWithAi(
      existingBank,
      pages,
      pdf,
      { includeImages: true },
      session,
      progress,
      signal,
    );
    await saveBank(verified.result);
    await commit((s) => {
      const a = s.monty!.attachments[id];
      if (!a) return s;
      return {
        ...s,
        monty: {
          ...s.monty!,
          banks: {
            ...s.monty!.banks,
            [verified.result.id]: {
              id: verified.result.id,
              kind: verified.result.kind,
              count: verified.result.questions.length,
              studyCount: verified.result.study.length,
            },
          },
          attachments: {
            ...s.monty!.attachments,
            [id]: {
              ...a,
              count: verified.result.questions.length,
              status: verified.result.warnings.length ? 'review' : 'ready',
              error: verified.result.warnings.join(' ') || undefined,
            },
          },
        },
      };
    });
    progress('Verification saved', 100);
    return verified;
  } finally {
    await pdf.close();
  }
}

async function processPractice(
  id: string,
  folder: Folder,
  current: () => State,
  commit: Commit,
  progress: Progress,
  signal?: AbortSignal,
  extraction: ExtractionOptions = { mode: 'default', engine: 'without-ai', captureVisualCrops: true },
) {
  const patch = async (update: Partial<Attachment>) =>
    commit((s) => ({
      ...s,
      monty: {
        ...s.monty!,
        attachments: { ...s.monty!.attachments, [id]: { ...s.monty!.attachments[id], ...update } },
      },
    }));
  let pdf: Awaited<ReturnType<typeof openPdf>> | undefined;
  const session = createAiSessionTracker();
  try {
    const attachment = current().monty!.attachments[id];
    if (!attachment) throw new Error('PDF was removed.');
    await patch({ status: 'reading', error: undefined });
    const file = await readAttachment(id);
    pdf = await openPdf(file.bytes);
    const openedPdf = pdf;
    if (pdf.count > 500) throw new Error('Split PDFs longer than 500 pages.');
    const sourceQuestions = new QuestionParser();
    const math = new MathsParser(),
      idioms = new IdiomsParser();
    const bankId = attachment.bankId ?? 'bank-' + id;
    const pages: PageData[] = [];
    const vocabulary: Entry[] = [];
    let completeVocabulary = true;
    for (let n = 1; n <= pdf.count; n++) {
      if (signal?.aborted) throw new Error('Import paused. Completed pages are saved.');
      let page = await readJob<PageData>(`page-v2-${id}-${n}`);
      if (!page || page.items.some((item) => item.text.trim() && !item.fontName)) {
        page = await pdf.page(n);
        await saveJob(`page-v2-${id}-${n}`, page);
      }
      pages.push(page);
      sourceQuestions.add(page);
      math.add(page);
      if (folder.area !== 'maths') {
        idioms.add(page);
        const parsed = parsePages([page], id, { captureRegions: extraction.captureVisualCrops !== false });
        vocabulary.push(...parsed.entries);
        completeVocabulary &&= !parsed.unknownPages.length;
      }
      progress(`Reading page ${n} of ${pdf.count}`, Math.round((n / pdf.count) * 55));
      if (n % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    let bank: Bank;
    const detectedGrid = detectGridGeometry(pages);
    const customOverride = extraction.extractorOverride;
    const captureVisualCrops = extraction.captureVisualCrops !== false;
    const engine = extraction.engine ?? (extraction.mode === 'custom' ? 'with-ai' : 'without-ai');
    const includeImages = extraction.aiVariant !== 'text';

    const buildOfflineBank = async (): Promise<Bank> => {
      if (
        customOverride === 'grid-panels' ||
        (detectedGrid && detectedGrid.confidence >= 0.8)
      ) {
        return runGridPanelsExtractor({
          pages,
          cols: detectedGrid?.cols ?? 2,
          rows: detectedGrid?.rows ?? 2,
          area: folder.area,
          bankId,
          jobId: id,
          pdf: openedPdf,
          progress,
          captureVisualCrops,
          offlineOnly: true,
          signal,
        });
      }
      if (folder.area === 'maths') {
        const normal = math.finish(bankId);
        const generic = sourceQuestions.finish(bankId);
        const useGeneric = generic.questions.length > normal.questions.length;
        const worked = await workedQuestions(pages, bankId, async (number) => {
          if (signal?.aborted) throw new Error('Import paused. The original PDF is saved.');
          progress(`Reading marked answers · page ${number} of ${pdf!.count}`, 55);
          return pdf!.graphics(number);
        });
        const parsedCount = Math.max(normal.questions.length, generic.questions.length);
        const useWorked = worked && worked.bank.questions.length >= parsedCount;
        return useWorked
          ? { ...worked.bank, mathLayoutVersion: MATH_LAYOUT_VERSION }
          : useGeneric
            ? { ...generic, kind: 'maths', mathLayoutVersion: MATH_LAYOUT_VERSION }
            : normal;
      }
      const normal = math.finish(bankId),
        generic = sourceQuestions.finish(bankId);
      const useGeneric = generic.questions.length >= normal.questions.length;
      const candidate = useGeneric ? generic : normal,
        phrases = idioms.finish(bankId);
      if (candidate.questions.length || sourceQuestions.hasChoices()) {
        return { ...candidate, kind: 'general' };
      }
      if (vocabulary.length) {
        const study = vocabulary.map((e, i) => ({
          id: `${bankId}-s${i + 1}`,
          title: e.word,
          text: e.meaningEn,
          hindi: e.meaningHi,
          page: e.sources[0]?.page ?? 1,
          mnemonic: e.mnemonic,
          synonyms: e.synonyms.map((r) => r.term),
          antonyms: e.antonyms.map((r) => r.term),
          example: e.example,
          ...(captureVisualCrops && e.sourceRegion ? { visualRegion: e.sourceRegion } : {}),
        }));
        return { ...new IdiomsParser(study).finish(bankId), kind: 'general' };
      }
      return phrases;
    };

    if (engine === 'without-ai') {
      bank = await buildOfflineBank();
    } else if (engine === 'builtin-verify') {
      const localBank = applyVisualCropSetting(await buildOfflineBank(), captureVisualCrops);
      const verified = await verifyExtractedBankWithAi(
        localBank,
        pages,
        pdf,
        { includeImages },
        session,
        progress,
        signal,
      );
      bank = verified.result;
    } else {
      const wantsGridPanels =
        customOverride === 'grid-panels' ||
        (extraction.mode === 'default' && !!detectedGrid && detectedGrid.confidence >= 0.8);
      const wantsCustomAi =
        extraction.mode === 'custom' &&
        (customOverride === 'ai-custom-plan' ||
          customOverride === 'passage-rc' ||
          customOverride === 'column-notes' ||
          (customOverride === 'auto' && !!extraction.customPrompt?.trim()));
      const customCloudOnly =
        wantsCustomAi && !(await hasActivePersonalAgent()) && (await canUseConnectedCloudAi());

      if (customCloudOnly) {
        bank = await generalBank(
          pages,
          folder.area,
          bankId,
          id,
          pdf,
          progress,
          signal,
          extraction,
          undefined,
          session,
        );
      } else if (wantsGridPanels) {
        const cols = detectedGrid?.cols ?? 2;
        const rows = detectedGrid?.rows ?? 2;
        bank = await runGridPanelsExtractor({
          pages,
          cols,
          rows,
          area: folder.area,
          bankId,
          jobId: id,
          pdf,
          progress,
          customPrompt: extraction.customPrompt,
          captureVisualCrops,
          signal,
          sessionTracker: session,
        });
      } else if (wantsCustomAi) {
        progress('Inspecting PDF with AI strategy router…', 56);
        let plan: Awaited<ReturnType<typeof planPdfExtractionStrategy>> = null;
        if (customOverride === 'auto') {
          plan = await planPdfExtractionStrategy({
            pages,
            area: folder.area,
            extraction,
            pdf,
            signal,
            sessionTracker: session,
          });
        }
        if (plan?.chosenExtractor === 'grid-panels' && plan.grid) {
          bank = await runGridPanelsExtractor({
            pages,
            cols: plan.grid.cols,
            rows: plan.grid.rows,
            area: folder.area,
            bankId,
            jobId: id,
            pdf,
            progress,
            customPrompt: extraction.customPrompt || plan.refinedPrompt,
            captureVisualCrops: plan.attachVisualCrops && captureVisualCrops,
            signal,
            sessionTracker: session,
          });
        } else {
          bank = await runAiGuidedExtractor({
            pages,
            area: folder.area,
            bankId,
            jobId: id,
            strategyLabel: plan?.chosenExtractor ?? customOverride ?? 'ai-custom-plan',
            customPrompt: [extraction.customPrompt, plan?.refinedPrompt].filter(Boolean).join('\n'),
            captureVisualCrops,
            includeImages,
            pdf,
            progress,
            signal,
            sessionTracker: session,
          });
        }
      } else if (folder.area === 'maths') {
        const normal = math.finish(bankId);
        const generic = sourceQuestions.finish(bankId);
        const useGeneric = generic.questions.length > normal.questions.length;
        const worked = await workedQuestions(pages, bankId, async (number) => {
          if (signal?.aborted) throw new Error('Import paused. The original PDF is saved.');
          progress(`Reading marked answers · page ${number} of ${pdf!.count}`, 55);
          return pdf!.graphics(number);
        });
        const parsedCount = Math.max(normal.questions.length, generic.questions.length);
        const useWorked = worked && worked.bank.questions.length >= parsedCount;
        bank = useWorked
          ? { ...worked.bank, mathLayoutVersion: MATH_LAYOUT_VERSION }
          : useGeneric
            ? { ...generic, kind: 'maths', mathLayoutVersion: MATH_LAYOUT_VERSION }
            : normal;
        if (
          !useWorked &&
          !bank.questions.length &&
          (!bank.warnings.length || (!sourceQuestions.hasChoices() && !math.sourceAnswers().length))
        ) {
          let aiPlan: Awaited<ReturnType<typeof planPdfExtractionStrategy>> = null;
          let priorLocalError: Error | undefined;
          try {
            aiPlan = await planPdfExtractionStrategy({
              pages,
              area: folder.area,
              extraction,
              pdf,
              signal,
              sessionTracker: session,
            });
          } catch (err) {
            if (err instanceof AggregateAgentError) priorLocalError = err;
            else throw err;
          }
          if (aiPlan?.chosenExtractor === 'grid-panels') {
            bank = await runGridPanelsExtractor({
              pages,
              cols: aiPlan.grid?.cols ?? 2,
              rows: aiPlan.grid?.rows ?? 2,
              area: folder.area,
              bankId,
              jobId: id,
              pdf,
              progress,
              customPrompt: aiPlan.refinedPrompt || extraction.customPrompt,
              captureVisualCrops,
              signal,
              sessionTracker: session,
            });
          } else {
            bank = await generalBank(
              pages,
              folder.area,
              bankId,
              id,
              pdf,
              progress,
              signal,
              extraction,
              priorLocalError,
              session,
            );
          }
        } else if (bank.warnings.length)
          bank = await recoverMaths(
            bank,
            useWorked ? [] : useGeneric ? sourceQuestions.sourceAnswers() : math.sourceAnswers(),
            id,
            pdf,
            progress,
            signal,
            {
              fragments: useWorked
                ? worked.fragments
                : useGeneric
                  ? sourceQuestions.recoveryFragments()
                  : undefined,
              solutions: useWorked ? worked.solutions : undefined,
              area: folder.area,
              sessionTracker: session,
              onCheckpoint: async (partial) => {
                await saveBank(partial);
                await patch({ bankId: partial.id, count: partial.questions.length });
              },
            },
          );
      } else {
        const normal = math.finish(bankId),
          generic = sourceQuestions.finish(bankId);
        const useGeneric = generic.questions.length >= normal.questions.length;
        const candidate = useGeneric ? generic : normal,
          phrases = idioms.finish(bankId);
        if (candidate.questions.length || sourceQuestions.hasChoices()) {
          bank = { ...candidate, kind: 'general' };
          if (bank.warnings.length)
            bank = await recoverMaths(
              bank,
              useGeneric ? sourceQuestions.sourceAnswers() : math.sourceAnswers(),
              id,
              pdf,
              progress,
              signal,
              {
                fragments: useGeneric ? sourceQuestions.recoveryFragments() : undefined,
                area: folder.area,
                sessionTracker: session,
                onCheckpoint: async (partial) => {
                  await saveBank(partial);
                  await patch({ bankId: partial.id, count: partial.questions.length });
                },
              },
            );
        } else if (
          completeVocabulary &&
          vocabulary.length >= 2 &&
          vocabulary.every((e) => e.meaningEn && (e.meaningHi || e.synonyms.length))
        ) {
          const study = vocabulary.map((e, i) => ({
            id: `${bankId}-s${i + 1}`,
            title: e.word,
            text: e.meaningEn,
            hindi: e.meaningHi,
            page: e.sources[0]?.page ?? 1,
            mnemonic: e.mnemonic,
            synonyms: e.synonyms.map((r) => r.term),
            antonyms: e.antonyms.map((r) => r.term),
            example: e.example,
            ...(captureVisualCrops && e.sourceRegion ? { visualRegion: e.sourceRegion } : {}),
          }));
          bank = { ...new IdiomsParser(study).finish(bankId), kind: 'general' };
        } else if (
          phrases.study.length >= 2 &&
          (folder.profile === 'idioms' ||
            pages.some((p) => /idioms?\s*lecture|proverbs?/i.test(p.text))) &&
          pages.every(
            (p) =>
              p.text.trim().length <= 30 ||
              phrases.study.some((item) => item.page === p.number) ||
              p.hasVisualContent,
          )
        )
          bank = phrases;
        else {
          let aiPlan: Awaited<ReturnType<typeof planPdfExtractionStrategy>> = null;
          let priorLocalError: Error | undefined;
          try {
            aiPlan = await planPdfExtractionStrategy({
              pages,
              area: folder.area,
              extraction,
              pdf,
              signal,
              sessionTracker: session,
            });
          } catch (err) {
            if (err instanceof AggregateAgentError) priorLocalError = err;
            else throw err;
          }
          if (aiPlan?.chosenExtractor === 'grid-panels') {
            bank = await runGridPanelsExtractor({
              pages,
              cols: aiPlan.grid?.cols ?? 2,
              rows: aiPlan.grid?.rows ?? 2,
              area: folder.area,
              bankId,
              jobId: id,
              pdf,
              progress,
              customPrompt: aiPlan.refinedPrompt || extraction.customPrompt,
              captureVisualCrops,
              signal,
              sessionTracker: session,
            });
          } else {
            bank = await generalBank(
              pages,
              folder.area,
              bankId,
              id,
              pdf,
              progress,
              signal,
              extraction,
              priorLocalError,
              session,
            );
          }
        }
      }
    }
    bank = applyVisualCropSetting(bank, captureVisualCrops);
    await saveBank(bank);
    await commit((s) => {
      const a = s.monty!.attachments[id];
      if (!a) return s;
      const tests = { ...s.monty!.tests };
      return {
        ...s,
        monty: {
          ...s.monty!,
          banks: {
            ...s.monty!.banks,
            [bank.id]: {
              id: bank.id,
              kind: bank.kind,
              count: bank.questions.length,
              studyCount: bank.study.length,
            },
          },
          tests,
          attachments: {
            ...s.monty!.attachments,
            [id]: {
              ...a,
              bankId: bank.id,
              count: bank.questions.length,
              status: bank.warnings.length ? 'review' : 'ready',
              error: bank.warnings.join(' ') || undefined,
            },
          },
        },
      };
    });
    progress('Saved', 100);
  } catch (error) {
    const message = userFacingError(error);
    await patch({ status: 'pending', error: message });
    throw error;
  } finally {
    await pdf?.close();
  }
}
async function generalBank(
  pages: PageData[],
  area: Area,
  bankId: string,
  jobId: string,
  pdf: Awaited<ReturnType<typeof openPdf>>,
  progress: Progress,
  signal?: AbortSignal,
  extraction?: ExtractionOptions,
  priorLocalError?: Error,
  sessionTracker?: AiSessionTracker,
): Promise<Bank> {
  const session = sessionTracker ?? createAiSessionTracker();
  const includeImages = extraction?.aiVariant !== 'text';
  const useful = pages.filter((p) => p.text.trim().length > 30 || p.hasVisualContent);
  const outputs: GeneralOutput[] = [];
  const warnings: string[] = [];
  let consecutiveFailures = 0;
  let position = 0,
    chunk = 0;
  while (position < useful.length) {
    if (signal?.aborted) throw new Error('Import paused. Completed chunks are saved.');
    const group: PageData[] = [];
    let length = 0;
    while (position < useful.length && group.length < 3) {
      const page = useful[position];
      if (group.length && length + page.text.length > 24000) break;
      group.push(page);
      length += page.text.length;
      position++;
    }
    const key = `general-v2-${area}-${jobId}-${extraction?.mode === 'custom' ? 'custom-' : ''}${chunk++}`;
    let result = extraction?.forceReprocess ? undefined : await readJob<GeneralOutput>(key);
    if (!result) {
      progress(
        `Extracting study content · pages ${group.map((p) => p.number).join(', ')}`,
        55 + Math.round((position / useful.length) * 40),
      );
      try {
        result = await extractGeneral(
          {
            area,
            task: 'study',
            customPrompt: extraction?.customPrompt,
            skipLocalAgents: !!priorLocalError || session.localAgentsExhausted,
            priorLocalError,
            pages: await Promise.all(
              group.map(async (p) => ({
                number: p.number,
                text: readingText(p).slice(0, 30000),
                ...(includeImages &&
                (area === 'maths' || p.hasVisualContent || /[\uFFFD\uE000-\uF8FF]/.test(p.text))
                  ? { image: await pdf.image(p.number) }
                  : {}),
              })),
            ),
          },
          signal,
          session,
        );
        await saveJob(key, result);
      } catch (error) {
        if (signal?.aborted) throw error;
        warnings.push(
          `Pages ${group.map((p) => p.number).join(', ')} still need extraction. ${userFacingError(error)}`,
        );
        if (error instanceof AggregateAgentError || ++consecutiveFailures >= 2) {
          if (position < useful.length) {
            const remaining = useful.slice(position).map((p) => p.number);
            warnings.push(
              `Unresolved pages ${remaining.join(', ')}: resume or edit manually.`,
            );
          }
          break;
        }
        continue;
      }
    }
    consecutiveFailures = 0;
    outputs.push(result);
  }
  const study: StudyItem[] = [],
    questions: MCQ[] = [],
    seen = new Set<string>();
  for (const output of outputs) {
    for (const item of output.study) {
      const key = item.title + '|' + item.text;
      if (!study.some((x) => x.title + '|' + x.text === key))
        study.push({ ...item, id: `${bankId}-s${study.length + 1}` });
    }
    for (const q of output.questions) {
      const key = (q.stem + '|' + q.passage + '|' + q.options.join('|'))
        .toLowerCase()
        .replace(/\s+/g, ' ');
      if (seen.has(key)) continue;
      const repaired = repairChoiceList(q.options, q.correctIndex);
      if (!repaired) continue;
      seen.add(key);
      const split = normaliseQuestionOptions(repaired.options, repaired.correctIndex);
      questions.push({
        id: `${bankId}-q${questions.length + 1}`,
        number: questions.length + 1,
        stem: q.stem,
        meaningHi: '',
        passage: q.passage,
        options: split.options.map((text, i) => ({
          id: String(i),
          label: String.fromCharCode(65 + i),
          text,
        })),
        answerId: String(split.correctIndex),
        page: q.page,
        pages: [q.page],
        origin: q.generated ? 'ai' : 'pdf',
        answerOrigin: q.generated ? 'ai' : 'pdf',
        answerVerified: true,
        evidence: q.evidence,
        explanation: q.explanation,
        sourceSolution: q.sourceSolution,
      });
    }
  }
  return {
    version: 1,
    id: bankId,
    kind: area === 'maths' ? 'maths' : 'general',
    ...(area === 'maths' ? { mathLayoutVersion: MATH_LAYOUT_VERSION } : {}),
    study,
    questions,
    warnings:
      questions.length || warnings.length
        ? warnings
        : ['No reliable quiz questions were produced. Review or retry this import.'],
  };
}
