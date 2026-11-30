import { z } from 'zod';
import { pdfRegionSchema } from '../../../shared/monty';

export type ExtractorId =
  | 'auto'
  | 'grid-panels'
  | 'maths-worked'
  | 'standard-mcq'
  | 'vocab-table'
  | 'idioms-columns'
  | 'passage-rc'
  | 'column-notes'
  | 'ai-custom-plan';

export const EXTRACTOR_LABELS: Record<ExtractorId, string> = {
  auto: 'Auto-Detect Best Strategy',
  'grid-panels': 'Slide / Box Grid Slicer (2×2, 2×1, Slides)',
  'maths-worked': 'Worked Solutions + Highlighted Answers',
  'standard-mcq': 'Standard Exam Questions & Answer Key',
  'vocab-table': 'Vocabulary List (Word · Meaning · Syn/Ant)',
  'idioms-columns': 'Two-Column Idioms & Phrases',
  'passage-rc': 'Reading Comprehension / Cloze / PQRS',
  'column-notes': 'Multi-Column Study Notes & Rules',
  'ai-custom-plan': 'Custom AI Region & Prompt Plan',
};

export interface ExtractionOptions {
  mode: 'default' | 'custom';
  customPrompt?: string;
  extractorOverride?: ExtractorId;
  captureVisualCrops?: boolean;
  forceReprocess?: boolean;
}

export const aiStrategyPlanSchema = z.object({
  chosenExtractor: z.enum([
    'grid-panels',
    'maths-worked',
    'standard-mcq',
    'vocab-table',
    'idioms-columns',
    'passage-rc',
    'column-notes',
    'ai-custom-plan',
  ]),
  reason: z.string().max(400).default(''),
  grid: z
    .object({
      cols: z.number().int().min(1).max(4).default(2),
      rows: z.number().int().min(1).max(4).default(2),
    })
    .optional(),
  splitQuestionAndSolution: z.boolean().default(true),
  attachVisualCrops: z.boolean().default(true),
  outputFocus: z.enum(['mixed', 'mcq', 'study', 'vocab']).default('mixed'),
  panelCropSample: z.array(pdfRegionSchema).max(16).optional(),
  refinedPrompt: z.string().max(2500).default(''),
});

export type AiStrategyPlan = z.infer<typeof aiStrategyPlanSchema>;
