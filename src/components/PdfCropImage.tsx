import { useEffect, useRef, useState } from 'react';
import { Expand, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { PdfRegion } from '../../shared/monty';
import { renderPdfRegionCrop } from '../services/pdfCrop';
import { useOverlayBack } from '../services/backNavigation';

/**
 * Displays an image URL with single-tap fullscreen pinch/pan zoom lightbox.
 * Shared by embedded HTML base64 images (`q_img`, `a_img`) and cropped PDF regions.
 */
export function ZoomableImageBox({
  url,
  alt,
  caption,
}: {
  url: string;
  alt: string;
  caption?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [lightboxZoom, setLightboxZoom] = useState(100);
  const pinch = useRef<{ dist: number; startZoom: number } | null>(null);

  useOverlayBack(zoomed, () => setZoomed(false));

  return (
    <div className="pdf-crop-frame">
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

      {zoomed && (
        <div className="pdf-crop-lightbox" role="dialog" aria-modal="true" aria-label={alt}>
          <div className="pdf-crop-lightbox-bar">
            <strong>{alt}</strong>
            <div className="pdf-crop-lightbox-controls">
              <button
                type="button"
                className="icon-button"
                aria-label="Zoom out"
                disabled={lightboxZoom <= 50}
                onClick={() => setLightboxZoom((z) => Math.max(50, z - 25))}
              >
                <ZoomOut size={16} />
              </button>
              <span className="slide-counter">{lightboxZoom}%</span>
              <button
                type="button"
                className="icon-button"
                aria-label="Zoom in"
                disabled={lightboxZoom >= 400}
                onClick={() => setLightboxZoom((z) => Math.min(400, z + 25))}
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Reset zoom"
                onClick={() => setLightboxZoom(100)}
              >
                <Maximize2 size={15} />
              </button>
              <button
                type="button"
                className="secondary"
                aria-label="Close zoomed image"
                onClick={() => {
                  setZoomed(false);
                  setLightboxZoom(100);
                }}
              >
                <X size={16} /> Close
              </button>
            </div>
          </div>
          <div
            className="pdf-crop-lightbox-scroll"
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                const d = Math.hypot(
                  e.touches[0].clientX - e.touches[1].clientX,
                  e.touches[0].clientY - e.touches[1].clientY,
                );
                pinch.current = { dist: d, startZoom: lightboxZoom };
              }
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && pinch.current && pinch.current.dist > 10) {
                const d = Math.hypot(
                  e.touches[0].clientX - e.touches[1].clientX,
                  e.touches[0].clientY - e.touches[1].clientY,
                );
                setLightboxZoom(
                  Math.min(400, Math.max(50, Math.round(pinch.current.startZoom * (d / pinch.current.dist)))),
                );
              }
            }}
            onTouchEnd={() => {
              pinch.current = null;
            }}
          >
            <img
              src={url}
              alt={alt}
              style={{
                width: lightboxZoom === 100 ? 'auto' : `${lightboxZoom}%`,
                maxWidth: lightboxZoom === 100 ? '100%' : 'none',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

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
    <div ref={host}>
      {url ? (
        <ZoomableImageBox url={url} alt={alt} caption={caption} />
      ) : loading ? (
        <div className="pdf-crop-skeleton" role="status">
          Loading slide view…
        </div>
      ) : null}
    </div>
  );
}
