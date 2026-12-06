import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileImage, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { Attachment } from '../../shared/monty';
import { readAttachment } from '../storage/repository';
import { useOverlayBack } from '../services/backNavigation';

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

/** Loads an image attachment into a revocable object URL. */
function useAttachmentUrl(card: Attachment | undefined) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!card) return;
    let active = true;
    let objectUrl = '';
    setUrl('');
    setError('');
    void readAttachment(card.id)
      .then((file) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(
          new Blob([new Uint8Array(file.bytes)], { type: card.mime || file.mime || 'image/jpeg' }),
        );
        setUrl(objectUrl);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Could not open this flashcard.');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [card]);
  return { url, error };
}

export function FlashcardThumb({
  card,
  onClick,
  onDelete,
}: {
  card: Attachment;
  onClick: () => void;
  onDelete?: () => void;
}) {
  const { url, error } = useAttachmentUrl(card);
  return (
    <figure className="flashcard-card">
      <button type="button" className="flashcard-thumb" onClick={onClick} aria-label={`Open ${card.name}`}>
        {url ? (
          <img src={url} alt={card.name} loading="lazy" />
        ) : error ? (
          <span className="flashcard-thumb-error">
            <FileImage size={22} /> Could not load
          </span>
        ) : (
          <span className="flashcard-thumb-loading">Loading…</span>
        )}
      </button>
      <figcaption>
        <span title={card.name}>{card.name}</span>
        {onDelete && (
          <button
            type="button"
            className="icon-button delete"
            aria-label={`Delete flashcard ${card.name}`}
            onClick={onDelete}
          >
            <X size={14} />
          </button>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * Full-screen flashcard viewer with fit-to-screen sizing, zoom, keyboard arrows,
 * on-screen previous/next controls and horizontal swipe navigation.
 */
export function FlashcardViewer({
  cards,
  index,
  onChange,
  onClose,
}: {
  cards: Attachment[];
  index: number;
  onChange: (index: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const touchStart = useRef<{ x: number; y: number; distance: number; zoom: number } | null>(null);
  const card = cards[Math.min(Math.max(0, index), cards.length - 1)];
  const { url, error } = useAttachmentUrl(card);
  useOverlayBack(true, onClose);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    setZoom(1);
    stage.current?.scrollTo({ top: 0, left: 0 });
  }, [card?.id]);

  const go = useCallback(
    (direction: number) => {
      const next = Math.min(cards.length - 1, Math.max(0, index + direction));
      if (next !== index) onChange(next);
    },
    [cards.length, index, onChange],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(-1);
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') go(1);
      else if (event.key === '+' || event.key === '=') setZoom((z) => Math.min(MAX_ZOOM, z + 0.25));
      else if (event.key === '-') setZoom((z) => Math.max(MIN_ZOOM, z - 0.25));
      else if (event.key === 'Escape') dialog.current?.close();
      else if (event.key === '0') setZoom(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [go]);

  const distance = (touches: { [index: number]: { clientX: number; clientY: number } }) =>
    Math.hypot(
      touches[0].clientX - touches[1].clientX,
      touches[0].clientY - touches[1].clientY,
    );

  return (
    <dialog
      ref={dialog}
      className="flashcard-viewer"
      aria-label={card ? `Flashcard ${index + 1} of ${cards.length}: ${card.name}` : 'Flashcards'}
      onClose={onClose}
    >
      <header className="flashcard-viewer-head">
        <button
          type="button"
          className="icon-button"
          aria-label="Close flashcards"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <div className="flashcard-viewer-title">
          <strong>{card?.name ?? 'Flashcard'}</strong>
          <span>
            {cards.length ? index + 1 : 0} / {cards.length}
          </span>
        </div>
        <div className="flashcard-viewer-zoom">
          <button
            type="button"
            className="icon-button"
            aria-label="Zoom out"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 0.25))}
          >
            <ZoomOut size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Reset zoom to fit"
            onClick={() => setZoom(1)}
          >
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 0.25))}
          >
            <ZoomIn size={18} />
          </button>
        </div>
      </header>
      <div
        ref={stage}
        className={'flashcard-stage' + (zoom > 1 ? ' is-zoomed' : '')}
        onTouchStart={(event) => {
          if (event.touches.length === 1)
            touchStart.current = {
              x: event.touches[0].clientX,
              y: event.touches[0].clientY,
              distance: 0,
              zoom,
            };
          else if (event.touches.length === 2)
            touchStart.current = {
              x: 0,
              y: 0,
              distance: distance(event.touches),
              zoom,
            };
        }}
        onTouchMove={(event) => {
          if (event.touches.length === 2 && touchStart.current?.distance) {
            event.preventDefault();
            const next = (touchStart.current.zoom * distance(event.touches)) / touchStart.current.distance;
            setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)));
          }
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          touchStart.current = null;
          if (!start || zoom > 1) return;
          const touch = event.changedTouches[0];
          if (!touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
        }}
        onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
      >
        {error ? (
          <p role="alert" className="flashcard-stage-message">
            {error}
          </p>
        ) : url ? (
          <img
            className="flashcard-image"
            src={url}
            alt={card?.name ?? 'Flashcard'}
            style={zoom > 1 ? { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' } : undefined}
            draggable={false}
          />
        ) : (
          <p role="status" className="flashcard-stage-message">
            Opening flashcard…
          </p>
        )}
      </div>
      <footer className="flashcard-viewer-foot">
        <button
          type="button"
          className="secondary"
          disabled={index <= 0}
          onClick={() => go(-1)}
        >
          <ChevronLeft size={18} /> Previous
        </button>
        <span className="flashcard-hint">Swipe or use ← → keys</span>
        <button
          type="button"
          className="secondary"
          disabled={index >= cards.length - 1}
          onClick={() => go(1)}
        >
          Next <ChevronRight size={18} />
        </button>
      </footer>
    </dialog>
  );
}
