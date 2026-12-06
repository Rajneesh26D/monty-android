import { useRef, useState } from 'react';
import { Bookmark, Image as ImageIcon, Pencil, Sparkles } from 'lucide-react';
import { VocabularyImage } from './VocabularyImage';
import { PdfCropImage } from './PdfCropImage';
import { triggerHaptic } from '../services/haptics';
import type { Entry } from '../../shared/types';
export function BookmarkButton({ saved, onClick }: { saved: boolean; onClick: () => void }) {
  return (
    <button
      className={'icon-button bookmark ' + (saved ? 'saved' : '')}
      aria-label={saved ? 'Remove bookmark' : 'Bookmark word'}
      aria-pressed={saved}
      onClick={() => {
        triggerHaptic('light');
        onClick();
      }}
    >
      <Bookmark size={21} fill={saved ? 'currentColor' : 'none'} />
    </button>
  );
}
export function WordCard({
  entry,
  sourceDocumentId,
  saved,
  onBookmark,
  onEdit,
}: {
  entry: Entry;
  sourceDocumentId?: string;
  saved: boolean;
  onBookmark: () => void;
  onEdit?: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const [showSourceImage, setShowSourceImage] = useState(false);
  const [showAnswerImage, setShowAnswerImage] = useState(false);
  const docId = sourceDocumentId ?? entry.sources[0]?.documentId;
  return (
    <article ref={card} className="word-card" data-study-id={entry.id}>
      <div className="card-heading">
        <h2>{entry.word}</h2>
        <div className="actions">
          {onEdit && (
            <button className="icon-button" aria-label={`Edit ${entry.word}`} onClick={onEdit}>
              <Pencil size={17} />
            </button>
          )}
          <BookmarkButton saved={saved} onClick={onBookmark} />
        </div>
      </div>
      <VocabularyImage
        key={sourceDocumentId ?? 'all'}
        word={entry.word}
        sources={entry.sources}
        sourceDocumentId={sourceDocumentId}
        card={card}
      />
      {(entry.sourceRegion || entry.answerRegion) && (
        <div className="qa-image-toggles">
          {entry.sourceRegion && (
            <button
              type="button"
              className="text-button qa-image-toggle"
              aria-expanded={showSourceImage}
              onClick={() => setShowSourceImage((v) => !v)}
            >
              <ImageIcon size={14} /> {showSourceImage ? 'Hide Question Image' : 'Show Question Image'}
            </button>
          )}
          {entry.answerRegion && (
            <button
              type="button"
              className="text-button qa-image-toggle"
              aria-expanded={showAnswerImage}
              onClick={() => setShowAnswerImage((v) => !v)}
            >
              <ImageIcon size={14} /> {showAnswerImage ? 'Hide Answer Image' : 'Show Answer Image'}
            </button>
          )}
        </div>
      )}
      {showSourceImage && entry.sourceRegion && (
        <PdfCropImage
          region={entry.sourceRegion}
          attachmentId={docId}
          itemKeyPrefix={entry.id}
          alt={`Question image for ${entry.word}`}
          caption={`PDF page ${entry.sourceRegion.page}`}
        />
      )}
      {showAnswerImage && entry.answerRegion && (
        <PdfCropImage
          region={entry.answerRegion}
          attachmentId={docId}
          itemKeyPrefix={`${entry.id}-ans`}
          alt={`Answer image for ${entry.word}`}
          caption={`PDF page ${entry.answerRegion.page}`}
        />
      )}
      <div className="meaning">
        <h3>Meaning</h3>
        <p>{entry.meaningEn || <span className="muted">Not provided</span>}</p>
        <p lang="hi" className="hindi">
          {entry.meaningHi || <span className="muted">Hindi meaning pending</span>}
        </p>
      </div>
      <div className="memory">
        <h3>
          Memory trick{' '}
          {entry.origins.mnemonic === 'ai' && <Sparkles size={12} aria-label="AI supplied" />}
        </h3>
        <p>{entry.mnemonic || <span className="muted">Pending</span>}</p>
      </div>
      <div className="relation-group synonyms">
        <h3>Synonyms</h3>
        <div className="chips">
          {entry.synonyms.length ? (
            entry.synonyms.map((r) => (
              <span className="relation-chip syn" key={r.term}>
                <span className="chip-tag" aria-hidden="true">SYN</span>
                <span className="chip-term">{r.term}</span>
              </span>
            ))
          ) : (
            <span className="muted">Pending</span>
          )}
        </div>
      </div>
      <div className="relation-group antonyms">
        <h3>Antonyms</h3>
        <div className="chips">
          {entry.antonyms.length ? (
            entry.antonyms.map((r) => (
              <span className="relation-chip ant" key={r.term}>
                <span className="chip-tag" aria-hidden="true">ANT</span>
                <span className="chip-term">{r.term}</span>
              </span>
            ))
          ) : (
            <span className="muted">Pending</span>
          )}
        </div>
      </div>
      <div className="example">
        <h3>Example</h3>
        <p>{entry.example || <span className="muted">Pending</span>}</p>
      </div>
    </article>
  );
}
