import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, X } from 'lucide-react';
import type { Entry } from '../../shared/types';
import { VocabularyImage } from './VocabularyImage';
import { triggerHaptic } from '../services/haptics';
import { useOverlayBack } from '../services/backNavigation';

const DOUBLE_TAP_MS = 360;

/**
 * Full-screen vocabulary flashcards for the English synonyms & antonyms
 * section. Only the word is visible until the card is double-tapped (or the
 * Show answer button is used), so answers are never revealed by accident.
 */
export function VocabFlashcards({
  title,
  entries,
  sourceDocumentId,
  onClose,
}: {
  title: string;
  entries: Entry[];
  sourceDocumentId?: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  useOverlayBack(true, onClose);

  const current = Math.min(Math.max(0, index), Math.max(0, entries.length - 1));
  const entry = entries[current];

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    stage.current?.scrollTo({ top: 0, left: 0 });
  }, [current]);

  const reveal = () => {
    setRevealed(true);
    // A double-click can select the word; clear it so the card stays clean.
    window.getSelection?.()?.removeAllRanges();
  };
  const toggle = () => {
    triggerHaptic('light');
    setRevealed((value) => !value);
  };
  const go = (direction: number) => {
    const next = Math.min(entries.length - 1, Math.max(0, current + direction));
    if (next === current) return;
    triggerHaptic('light');
    setIndex(next);
    setRevealed(false);
    stage.current?.scrollTo({ top: 0, left: 0 });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(-1);
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') go(1);
      else if ((event.key === ' ' || event.key === 'Enter') && tag !== 'BUTTON') {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const onTouchEnd = () => {
    const now = Date.now();
    if (now - lastTap.current <= DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (!revealed) {
        triggerHaptic('light');
        reveal();
      }
    } else lastTap.current = now;
  };

  return (
    <dialog
      ref={dialog}
      className="vocab-flashcards"
      aria-label={`Flashcards: ${title}`}
      onClose={onClose}
    >
      <header className="vocab-flashcards-head">
        <button
          type="button"
          className="icon-button"
          aria-label="Close flashcards"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <div className="vocab-flashcards-title">
          <strong>{title}</strong>
          <span className="vocab-flashcards-count" aria-live="polite">
            {entries.length ? current + 1 : 0} / {entries.length}
          </span>
        </div>
      </header>
      <div className="vocab-flashcards-progress" aria-hidden="true">
        <span
          style={{ width: `${entries.length ? ((current + 1) / entries.length) * 100 : 0}%` }}
        />
      </div>

      {entry ? (
        <>
          <div ref={stage} className="vocab-flashcards-stage">
            <article
              ref={card}
              className={'word-card vocab-flashcard' + (revealed ? ' is-revealed' : '')}
              data-flashcard-entry={entry.id}
              onDoubleClick={() => reveal()}
              onTouchEnd={onTouchEnd}
            >
              {revealed ? (
                <div className="vocab-flashcard-back">
                  <h2>{entry.word}</h2>
                  <VocabularyImage
                    key={entry.id}
                    word={entry.word}
                    sources={entry.sources}
                    sourceDocumentId={sourceDocumentId}
                    card={card}
                  />
                  <div className="meaning">
                    <h3>Meaning</h3>
                    <p>{entry.meaningEn || <span className="muted">Not provided</span>}</p>
                    <p lang="hi" className="hindi">
                      {entry.meaningHi || <span className="muted">Hindi meaning pending</span>}
                    </p>
                  </div>
                  <div className="memory">
                    <h3>Memory trick</h3>
                    <p>{entry.mnemonic || <span className="muted">Pending</span>}</p>
                  </div>
                  <div className="relation-group synonyms">
                    <h3>Synonyms</h3>
                    <div className="chips">
                      {entry.synonyms.length ? (
                        entry.synonyms.map((relation) => (
                          <span className="relation-chip syn" key={relation.term}>
                            <span className="chip-tag" aria-hidden="true">
                              SYN
                            </span>
                            <span className="chip-term">{relation.term}</span>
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
                        entry.antonyms.map((relation) => (
                          <span className="relation-chip ant" key={relation.term}>
                            <span className="chip-tag" aria-hidden="true">
                              ANT
                            </span>
                            <span className="chip-term">{relation.term}</span>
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
                </div>
              ) : (
                <div className="vocab-flashcard-front">
                  <h2>{entry.word}</h2>
                  <p className="vocab-flashcard-hint">Double-tap the card to reveal</p>
                </div>
              )}
            </article>
          </div>
          <footer className="vocab-flashcards-foot">
            <button
              type="button"
              className="secondary"
              disabled={current <= 0}
              onClick={() => go(-1)}
            >
              <ChevronLeft size={18} /> Previous
            </button>
            <button
              type="button"
              className="secondary vocab-flashcard-reveal"
              aria-pressed={revealed}
              onClick={toggle}
            >
              {revealed ? <EyeOff size={17} /> : <Eye size={17} />}
              {revealed ? 'Hide answer' : 'Show answer'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={current >= entries.length - 1}
              onClick={() => go(1)}
            >
              Next <ChevronRight size={18} />
            </button>
          </footer>
        </>
      ) : (
        <div className="vocab-flashcards-empty">
          <p>No words in this lecture yet.</p>
          <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      )}
    </dialog>
  );
}
