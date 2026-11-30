import { useEffect, useState } from 'react';
import { Sparkles, Wand2 } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { EXTRACTOR_LABELS, type ExtractionOptions, type ExtractorId } from '../pdf/extractors/types';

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
 * Prompt-guided PDF extraction BottomSheet: offers 1-tap Default auto-detection
 * or full Custom Instructions + extractor selection before running/re-extracting.
 */
export function PdfImportSheet({
  open,
  fileNames,
  areaLabel,
  isReextract = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  fileNames: string[];
  areaLabel: string;
  isReextract?: boolean;
  onClose: () => void;
  onConfirm: (options: ExtractionOptions) => void;
}) {
  const [mode, setMode] = useState<'default' | 'custom'>('default');
  const [customPrompt, setCustomPrompt] = useState('');
  const [extractorOverride, setExtractorOverride] = useState<ExtractorId>('auto');
  const [captureVisualCrops, setCaptureVisualCrops] = useState(true);

  useEffect(() => {
    if (open) {
      setMode('default');
      setCustomPrompt('');
      setExtractorOverride('auto');
      setCaptureVisualCrops(true);
    }
  }, [open]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={isReextract ? 'Re-extract PDF with AI' : 'PDF Extraction Options'}
      className="pdf-import-sheet"
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {fileNames.length === 1 ? fileNames[0] : `${fileNames.length} PDFs`} · {areaLabel}
      </p>
      <div className="segmented import-mode-switch" aria-label="Extraction mode">
        <button
          type="button"
          className={mode === 'default' ? 'selected' : ''}
          onClick={() => setMode('default')}
        >
          <Sparkles size={15} /> Default (Auto)
        </button>
        <button
          type="button"
          className={mode === 'custom' ? 'selected' : ''}
          onClick={() => setMode('custom')}
        >
          <Wand2 size={15} /> Custom instructions
        </button>
      </div>

      {mode === 'default' ? (
        <p className="muted import-mode-note">
          Automatically detects the PDF format (2×2 lecture slides, worked math solutions, vocab
          tables, passages, or scanned notes), crops visual solutions, and falls back across your
          configured AI agents if needed.
        </p>
      ) : (
        <div className="custom-prompt-panel">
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
            Instructions for the extractor &amp; AI agent
            <textarea
              rows={4}
              aria-label="Custom extraction instructions"
              placeholder="e.g. Each page has 2 or 4 boxes with question on the right and handwritten solution on the left. Extract each box as its own card with solution image..."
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
        </div>
      )}

      <div className="review-toggle settings-toggle">
        <label>
          <span>
            Save visual slide &amp; solution images
            <small>Crops handwritten solutions, diagrams &amp; slide panels for mobile viewing</small>
          </span>
          <input
            type="checkbox"
            role="switch"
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
              mode,
              customPrompt: mode === 'custom' ? customPrompt.trim() : undefined,
              extractorOverride: mode === 'custom' ? extractorOverride : 'auto',
              captureVisualCrops,
              forceReprocess: isReextract,
            })
          }
        >
          {isReextract
            ? 'Re-extract PDF'
            : mode === 'default'
              ? 'Start Default Extraction'
              : 'Extract with Instructions'}
        </button>
      </div>
    </BottomSheet>
  );
}
