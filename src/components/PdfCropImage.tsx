import { useEffect, useRef, useState } from 'react';
import { Expand, X } from 'lucide-react';
import type { PdfRegion } from '../../shared/monty';
import { renderPdfRegionCrop } from '../services/pdfCrop';
import { useOverlayBack } from '../services/backNavigation';

/**
 * Lazy-renders a crisp cropped box/panel image from the source PDF inside cards or solutions,
 * with a single-tap fullscreen zoom modal hooked into the hardware back-button chain.
 */
export function PdfCropImage({
  region,
  attachmentId,
  itemKeyPrefix,
  alt,
  caption,
}: {
  region?: PdfRegion;
  attachmentId?: string;
  itemKeyPrefix?: string;
  alt: string;
  caption?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useOverlayBack(zoomed, () => setZoomed(false));

  useEffect(() => {
    if (!region) {
      setUrl(null);
      return;
    }
    let active = true;
    let started = false;
    const load = () => {
      if (started) return;
      started = true;
      setLoading(true);
      void renderPdfRegionCrop(region, attachmentId, itemKeyPrefix)
        .then((res) => {
          if (active) setUrl(res);
        })
        .catch(() => {
          if (active) setUrl(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    if (typeof IntersectionObserver === 'undefined' || !host.current) {
      load();
      return () => {
        active = false;
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          load();
        }
      },
      { rootMargin: '220px' },
    );
    observer.observe(host.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [region, attachmentId, itemKeyPrefix]);

  if (!region) return null;

  return (
    <div ref={host} className="pdf-crop-frame">
      {url ? (
        <figure className="pdf-crop-figure">
          <button
            type="button"
            className="pdf-crop-trigger"
            aria-label={`Zoom ${alt}`}
            onClick={() => setZoomed(true)}
          >
            <img src={url} alt={alt} loading="lazy" />
            <span className="pdf-crop-zoom-badge" aria-hidden="true">
              <Expand size={14} /> Zoom
            </span>
          </button>
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      ) : loading ? (
        <div className="pdf-crop-skeleton" role="status">
          Loading slide view…
        </div>
      ) : null}

      {zoomed && url && (
        <div className="pdf-crop-lightbox" role="dialog" aria-modal="true" aria-label={alt}>
          <div className="pdf-crop-lightbox-bar">
            <strong>{alt}</strong>
            <button
              type="button"
              className="secondary"
              aria-label="Close zoomed image"
              onClick={() => setZoomed(false)}
            >
              <X size={16} /> Close
            </button>
          </div>
          <div className="pdf-crop-lightbox-scroll">
            <img src={url} alt={alt} />
          </div>
        </div>
      )}
    </div>
  );
}
