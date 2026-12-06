import { useEffect, useState } from 'react';
import { Cpu, FileText, Image as ImageIcon, ShieldCheck, Sparkles } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import {
  EXTRACTOR_LABELS,
  type AiExtractVariant,
  type ExtractionEngine,
  type ExtractionOptions,
  type ExtractorId,
} from '../pdf/extractors/types';

const PROMPT_PRESETS = [
  {
    label: '2×2 slide boxes (each box as own page + solutions)',
    prompt:
      'Split each page into 2x2 slide panels in sequence. Extract each concept box as a study slide and each question box as an interactive MCQ with cropped handwritten/printed solution images.',
    extractor: 'grid-panels' as ExtractorId,
  },
  {
    label: 'Questions + visual diagrams & handwritten answers',
    prompt:
      'Extract every question accurately preserving Hindi & English. Crop diagrams, figures, and handwritten teacher solutions as images attached to each question.',
    extractor: 'auto' as ExtractorId,
  },
  {
    label: 'Bilingual study notes & formulas card-by-card',
    prompt:
      'Break lecture pages into concise study cards by topic with formulas, key rules, Hindi explanations, and slide crops.',
    extractor: 'column-notes' as ExtractorId,
  },
  {
    label: 'Reading passages / Cloze / PQRS grouped',
    prompt:
      'Keep shared reading comprehension or cloze passages attached to every numbered question and explain answers.',
    extractor: 'passage-rc' as ExtractorId,
  },
];

/**
 * User-controlled PDF extraction BottomSheet (used in both Learn and Practice):
 * Defaults to "Without AI (Built-in Extractor)" so no AI calls happen unless explicitly chosen.
 */
export function PdfImportSheet({
  open,
  fileNames,
  areaLabel,
  isReextract = false,
  defaultCaptureImages = true,
  hideAiCustomPrompt = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  fileNames: string[];
  areaLabel: string;
  isReextract?: boolean;
  defaultCaptureImages?: boolean;
  hideAiCustomPrompt?: boolean;
  onClose: () => void;
  onConfirm: (options: ExtractionOptions) => void;
}) {
  const [engine, setEngine] = useState<ExtractionEngine>('without-ai');
  const [aiVariant, setAiVariant] = useState<AiExtractVariant>('image');
  const [customPrompt, setCustomPrompt] = useState('');
  const [extractorOverride, setExtractorOverride] = useState<ExtractorId>('auto');
  const [captureVisualCrops, setCaptureVisualCrops] = useState(defaultCaptureImages);

  useEffect(() => {
    if (open) {
      setEngine('without-ai');
      setAiVariant('image');
      setCustomPrompt('');
      setExtractorOverride('auto');
      setCaptureVisualCrops(defaultCaptureImages);
    }
  }, [open, defaultCaptureImages]);

  const useCustom = engine === 'with-ai' && (!!customPrompt.trim() || extractorOverride !== 'auto');

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={isReextract ? 'Re-extract PDF' : 'PDF Extraction Options'}
      className="pdf-import-sheet"
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {fileNames.length === 1 ? fileNames[0] : `${fileNames.length} PDFs`} · {areaLabel}
      </p>

      <div className="extraction-engine-list" role="radiogroup" aria-label="Extraction engine">
        <button
          type="button"
          role="radio"
          aria-checked={engine === 'without-ai'}
          className={'extraction-engine-option ' + (engine === 'without-ai' ? 'selected' : '')}
          onClick={() => setEngine('without-ai')}
        >
          <Cpu size={18} aria-hidden="true" />
          <div>
            <strong>Without AI (Built-in Extractor)</strong>
            <small>Fast offline extraction directly from the PDF. Zero AI calls.</small>
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={engine === 'builtin-verify'}
          className={'extraction-engine-option ' + (engine === 'builtin-verify' ? 'selected' : '')}
          onClick={() => setEngine('builtin-verify')}
        >
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>Built-in Extractor + AI Accuracy Check</strong>
            <small>Extracts locally first, then AI audits and fixes only inaccurate items.</small>
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={engine === 'with-ai'}
          className={'extraction-engine-option ' + (engine === 'with-ai' ? 'selected' : '')}
          onClick={() => setEngine('with-ai')}
        >
          <Sparkles size={18} aria-hidden="true" />
          <div>
            <strong>With AI</strong>
            <small>Uses your configured AI agents (with automatic fallback) for complex PDFs.</small>
          </div>
        </button>
      </div>

      {engine === 'with-ai' && (
        <div className="custom-prompt-panel">
          <div className="segmented import-mode-switch" aria-label="AI extract type">
            <button
              type="button"
              className={aiVariant === 'image' ? 'selected' : ''}
              onClick={() => setAiVariant('image')}
            >
              <ImageIcon size={15} /> Image Extract
            </button>
            <button
              type="button"
              className={aiVariant === 'text' ? 'selected' : ''}
              onClick={() => setAiVariant('text')}
            >
              <FileText size={15} /> Normal Text Extract
            </button>
          </div>

          {!hideAiCustomPrompt && (
            <>
              <div className="prompt-preset-row" aria-label="Quick instruction templates">
                {PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="chip-button"
                    onClick={() => {
                      setCustomPrompt(preset.prompt);
                      setExtractorOverride(preset.extractor);
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <label className="field">
                Optional instructions for the AI agent
                <textarea
                  rows={3}
                  aria-label="Custom extraction instructions"
                  placeholder="e.g. Each page has 2 or 4 boxes with question on the right and handwritten solution on the left..."
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                />
              </label>

              <label className="field">
                Extractor strategy
                <select
                  aria-label="Extractor strategy"
                  value={extractorOverride}
                  onChange={(e) => setExtractorOverride(e.target.value as ExtractorId)}
                >
                  {(Object.keys(EXTRACTOR_LABELS) as ExtractorId[]).map((id) => (
                    <option key={id} value={id}>
                      {EXTRACTOR_LABELS[id]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      )}

      <div className="review-toggle settings-toggle">
        <label>
          <span>
            Extract Question &amp; Answer images too
            <small>Attaches cropped question and solution images from the PDF</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Extract Question and Answer images too"
            checked={captureVisualCrops}
            onChange={(e) => setCaptureVisualCrops(e.target.checked)}
          />
        </label>
      </div>

      <div className="actions">
        <button type="button" className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          onClick={() =>
            onConfirm({
              mode: useCustom ? 'custom' : 'default',
              engine,
              aiVariant: engine === 'with-ai' ? aiVariant : undefined,
              customPrompt: engine === 'with-ai' && customPrompt.trim() ? customPrompt.trim() : undefined,
              extractorOverride: engine === 'with-ai' ? extractorOverride : 'auto',
              captureVisualCrops,
              forceReprocess: isReextract,
            })
          }
        >
          {isReextract
            ? 'Re-extract PDF'
            : engine === 'without-ai'
              ? 'Extract Without AI'
              : engine === 'builtin-verify'
                ? 'Extract & Verify with AI'
                : 'Extract With AI'}
        </button>
      </div>
    </BottomSheet>
  );
}
