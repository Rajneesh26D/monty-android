import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Crop,
  Download,
  Maximize2,
  MoveHorizontal,
  RotateCw,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { readAttachment, readPdf, download } from '../storage/repository';
import { isPdf, openNativePdf, pdfName, type PdfSource } from '../services/openPdf';
import { acquirePdfSession, type PdfSessionHandle } from '../services/pdfSession';
import { useOverlayBack } from '../services/backNavigation';
import { TransferBanner } from './TransferBanner';

type ZoomSetting = 'fit-page' | 'fit-width' | number;
type CropRect = { left: number; top: number; right: number; bottom: number };

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 300, 400] as const;
const ZOOM_STEP = 5;
const MIN_ZOOM = 25;
const MAX_ZOOM = 400;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value)));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function usePdfViewer(notify: (message: string) => void) {
  const [source, setSource] = useState<PdfSource | null>(null);
  return {
    openPdf(source: PdfSource) {
      if (Capacitor.isNativePlatform()) void openNativePdf(source, notify);
      else setSource(source);
    },
    pdfViewer: source && (
      <FileViewer
        key={source.id}
        {...source}
        mime="application/pdf"
        onClose={() => setSource(null)}
      />
    ),
  };
}

export function FileViewer({
  id,
  name,
  mime,
  legacy,
  onClose,
}: PdfSource & {
  mime: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const declaredPdf = isPdf(name, mime);
  const [file, setFile] = useState<Uint8Array>(),
    [error, setError] = useState(''),
    [url, setUrl] = useState('');
  const pdf =
    declaredPdf || (file && new TextDecoder().decode(file.subarray(0, 1024)).includes('%PDF-'));
  useOverlayBack(true, onClose);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let active = true,
      blobUrl = '';
    (async () => {
      const bytes = legacy ? await readPdf(id) : (await readAttachment(id)).bytes;
      if (!active) return;
      setFile(bytes);
      if (!declaredPdf && mime.startsWith('image/')) {
        blobUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
        setUrl(blobUrl);
      }
    })().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [id, legacy, mime, declaredPdf]);
  return (
    <dialog ref={dialog} className="viewer" aria-label={name} onClose={onClose}>
      <header>
        <button
          type="button"
          className="icon-button"
          aria-label="Close viewer"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <strong>{name}</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="Download file"
          disabled={!file}
          onClick={() =>
            file && void download(file, pdf ? pdfName(name) : name, pdf ? 'application/pdf' : mime)
          }
        >
          <Download />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!file && !error && <p role="status">Opening file…</p>}
      {file && pdf && <PdfPages bytes={file} fileName={name} attachmentId={id} legacy={legacy} />}
      {file && !pdf && mime.startsWith('image/') && url && (
        <ImageViewerStage src={url} alt={name} fileName={name} />
      )}
      {file && !pdf && !mime.startsWith('image/') && (
        <div className="empty-state">
          <p>This file is ready to open with your phone’s viewer.</p>
          <button type="button" className="primary" onClick={() => void download(file, name, mime)}>
            Open / download
          </button>
        </div>
      )}
      <TransferBanner />
    </dialog>
  );
}

function ImageViewerStage({ src, alt, fileName }: { src: string; alt: string; fileName: string }) {
  return (
    <ZoomableMediaViewer
      src={src}
      alt={alt}
      fileName={fileName}
      zoomAriaLabel="Image zoom"
    />
  );
}

function PdfPages({
  bytes,
  fileName,
  attachmentId,
  legacy,
}: {
  bytes: Uint8Array;
  fileName: string;
  attachmentId?: string;
  legacy?: boolean;
}) {
  const [document, setDocument] = useState<PdfSessionHandle>();
  const [preloadProgress, setPreloadProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<{ page: number; url: string }>();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!document) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage((p) => Math.max(1, p - 1));
      else if (e.key === 'ArrowRight' || e.key === 'PageDown')
        setPage((p) => Math.min(document.count, p + 1));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [document]);

  useEffect(() => {
    let active = true;
    const sessionKey = attachmentId ?? `inline-${fileName}-${bytes.length}`;
    const opening = acquirePdfSession(sessionKey, {
      legacy,
      bytes,
    });
    void opening
      .then((pdf) => {
        if (!active) return;
        setDocument(pdf);
        setPreloadProgress({ loaded: 0, total: pdf.count });
        void pdf
          .preloadAllPages((loaded, total) => {
            if (active) setPreloadProgress(loaded >= total ? null : { loaded, total });
          })
          .catch(() => {
            if (active) setPreloadProgress(null);
          });
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not open this PDF.');
      });
    return () => {
      active = false;
      void opening.then((pdf) => pdf.release()).catch(() => {});
    };
  }, [bytes, attachmentId, legacy, fileName]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    setError('');
    void document
      .image(page, undefined, 3, 2600)
      .then((url) => {
        if (active) {
          setPreview({ page, url });
          // Pre-warm adjacent pages smoothly so turning pages is instant.
          if (page + 1 <= document.count) void document.image(page + 1, undefined, 3, 2600).catch(() => {});
          if (page - 1 >= 1) void document.image(page - 1, undefined, 3, 2600).catch(() => {});
        }
      })
      .catch(() => {
        if (active) setError('Could not display this PDF page.');
      });
    return () => {
      active = false;
    };
  }, [document, page]);

  return (
    <ZoomableMediaViewer
      src={preview?.page === page ? preview.url : undefined}
      alt={`PDF page ${page}`}
      fileName={`${fileName.replace(/\.pdf$/i, '')}-p${page}`}
      zoomAriaLabel="PDF zoom"
      error={error}
      loadingMessage={
        preloadProgress
          ? `Loading PDF pages ${preloadProgress.loaded} of ${preloadProgress.total}…`
          : 'Opening PDF page…'
      }
      pageKey={page}
      extraToolbar={
        document ? (
          <div className="viewer-pager">
            <button
              type="button"
              className="icon-button"
              aria-label="Previous PDF page"
              title="Previous page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ArrowLeft size={17} />
            </button>
            <label className="viewer-page-select">
              <span className="viewer-page-label">Page</span>
              <select
                aria-label="PDF page"
                value={page}
                onChange={(e) => setPage(Number(e.target.value))}
              >
                {Array.from({ length: document.count }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
              <span className="viewer-page-total">/ {document.count}</span>
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label="Next PDF page"
              title="Next page"
              disabled={page >= document.count}
              onClick={() => setPage(page + 1)}
            >
              <ArrowRight size={17} />
            </button>
          </div>
        ) : null
      }
    />
  );
}

async function rotateSourceImage(src: string, degrees: number): Promise<string> {
  if (degrees % 360 === 0) return src;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not rotate image.'));
    img.src = src;
  });
  const rad = ((degrees % 360) * Math.PI) / 180;
  const swap = Math.abs(degrees % 180) === 90;
  const w = swap ? img.naturalHeight : img.naturalWidth;
  const h = swap ? img.naturalWidth : img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvas.toDataURL('image/png');
}

async function cropImageToBlob(src: string, rect: CropRect): Promise<Blob> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load image for cropping.'));
    img.src = src;
  });
  const sx = Math.round(rect.left * img.naturalWidth);
  const sy = Math.round(rect.top * img.naturalHeight);
  const sw = Math.max(2, Math.round((rect.right - rect.left) * img.naturalWidth));
  const sh = Math.max(2, Math.round((rect.bottom - rect.top) * img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for cropping.');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export cropped image.'));
    }, 'image/png');
  });
}

function ZoomableMediaViewer({
  src,
  alt,
  fileName,
  zoomAriaLabel,
  error,
  loadingMessage = 'Opening file…',
  pageKey,
  extraToolbar,
}: {
  src?: string;
  alt: string;
  fileName: string;
  zoomAriaLabel: string;
  error?: string;
  loadingMessage?: string;
  pageKey?: number;
  extraToolbar?: React.ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<ZoomSetting>('fit-page');
  const [rotation, setRotation] = useState(0);
  const [rotatedSrc, setRotatedSrc] = useState<string | undefined>(undefined);
  const [croppedViewUrl, setCroppedViewUrl] = useState<string | null>(null);
  const [cropMode, setCropMode] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect>({
    left: 0.12,
    top: 0.12,
    right: 0.88,
    bottom: 0.88,
  });
  const [cropStatus, setCropStatus] = useState('');

  // Reset crop & rotation cleanly when switching PDF pages
  useEffect(() => {
    setCropMode(false);
    setCropStatus('');
    setRotation(0);
    setRotatedSrc(undefined);
    setCroppedViewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    viewport.current?.scrollTo({ top: 0, left: 0 });
  }, [pageKey, src]);

  useEffect(() => {
    return () => {
      if (croppedViewUrl) URL.revokeObjectURL(croppedViewUrl);
    };
  }, [croppedViewUrl]);

  useEffect(() => {
    let active = true;
    if (!src || rotation % 360 === 0) {
      setRotatedSrc(undefined);
      return;
    }
    void rotateSourceImage(src, rotation)
      .then((res) => {
        if (active) setRotatedSrc(res);
      })
      .catch(() => {
        if (active) setRotatedSrc(undefined);
      });
    return () => {
      active = false;
    };
  }, [src, rotation]);

  const activeSrc = croppedViewUrl ?? rotatedSrc ?? src;

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      setViewportSize({
        width: Math.max(0, el.clientWidth - 20),
        height: Math.max(0, el.clientHeight - 20),
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitMetrics = useMemo(() => {
    const vw = viewportSize.width || 340;
    const vh = viewportSize.height || 480;
    const nw = naturalSize.width || 600;
    const nh = naturalSize.height || 800;
    const fitWidthPercent = 100;
    const fitPageScale = Math.min(vw / nw, vh / nh);
    const fitWidthScale = vw / nw;
    const fitPagePercent = clampZoom((fitPageScale / Math.max(0.0001, fitWidthScale)) * 100);
    return { vw, vh, nw, nh, fitWidthPercent, fitPagePercent, fitPageScale, fitWidthScale };
  }, [viewportSize, naturalSize]);

  const effectivePercent =
    zoom === 'fit-page'
      ? fitMetrics.fitPagePercent
      : zoom === 'fit-width'
        ? fitMetrics.fitWidthPercent
        : zoom;

  const displayWidthPx = useMemo(() => {
    if (zoom === 'fit-page') {
      return Math.max(80, Math.floor(fitMetrics.nw * fitMetrics.fitPageScale));
    }
    if (zoom === 'fit-width') {
      return Math.max(80, Math.floor(fitMetrics.vw));
    }
    return Math.max(80, Math.floor(fitMetrics.vw * (zoom / 100)));
  }, [zoom, fitMetrics]);

  const stepZoom = useCallback(
    (delta: number) => {
      setZoom(clampZoom(effectivePercent + delta));
    },
    [effectivePercent],
  );

  // Pinch-to-zoom on touch screens
  const pinchState = useRef<{ dist: number; startZoom: number } | null>(null);
  const panState = useRef<{
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    if (cropMode) return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchState.current = { dist: Math.hypot(dx, dy), startZoom: effectivePercent };
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (cropMode || e.touches.length !== 2 || !pinchState.current) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    if (pinchState.current.dist > 10) {
      setZoom(clampZoom(pinchState.current.startZoom * (dist / pinchState.current.dist)));
    }
  };
  const onTouchEnd = () => {
    pinchState.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepZoom(ZOOM_STEP);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepZoom(-ZOOM_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        setZoom('fit-page');
      } else if (e.key === 'r' || e.key === 'R') {
        setRotation((r) => (r + 90) % 360);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepZoom]);

  const onMouseDownPan = (e: React.MouseEvent) => {
    if (cropMode || e.button !== 0 || !viewport.current) return;
    if (displayWidthPx <= fitMetrics.vw + 2 && zoom === 'fit-page') return;
    panState.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewport.current.scrollLeft,
      scrollTop: viewport.current.scrollTop,
    };
  };
  const onMouseMovePan = (e: React.MouseEvent) => {
    if (!panState.current || !viewport.current) return;
    viewport.current.scrollLeft = panState.current.scrollLeft - (e.clientX - panState.current.x);
    viewport.current.scrollTop = panState.current.scrollTop - (e.clientY - panState.current.y);
  };
  const onMouseUpPan = () => {
    panState.current = null;
  };

  // Crop drag / resize handlers
  const stageRef = useRef<HTMLDivElement>(null);
  const cropAction = useRef<{
    kind: 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    initial: CropRect;
  } | null>(null);

  const toNorm = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0.5, y: 0.5 };
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  };

  const startCropPointer = (
    kind: 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se',
    e: React.PointerEvent,
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const pt = toNorm(e.clientX, e.clientY);
    cropAction.current = {
      kind,
      startX: pt.x,
      startY: pt.y,
      initial: { ...cropRect },
    };
  };

  const moveCropPointer = (e: React.PointerEvent) => {
    if (!cropAction.current) return;
    const { kind, startX, startY, initial } = cropAction.current;
    const pt = toNorm(e.clientX, e.clientY);
    const minSize = 0.06;

    if (kind === 'draw') {
      const left = Math.min(startX, pt.x);
      const right = Math.max(startX, pt.x);
      const top = Math.min(startY, pt.y);
      const bottom = Math.max(startY, pt.y);
      if (right - left >= 0.02 && bottom - top >= 0.02) {
        setCropRect({ left, top, right, bottom });
      }
      return;
    }
    if (kind === 'move') {
      const w = initial.right - initial.left;
      const h = initial.bottom - initial.top;
      const dx = Math.min(1 - initial.right, Math.max(-initial.left, pt.x - startX));
      const dy = Math.min(1 - initial.bottom, Math.max(-initial.top, pt.y - startY));
      setCropRect({
        left: initial.left + dx,
        top: initial.top + dy,
        right: initial.left + dx + w,
        bottom: initial.top + dy + h,
      });
      return;
    }
    let { left, top, right, bottom } = initial;
    if (kind === 'nw' || kind === 'sw') left = Math.min(right - minSize, pt.x);
    if (kind === 'ne' || kind === 'se') right = Math.max(left + minSize, pt.x);
    if (kind === 'nw' || kind === 'ne') top = Math.min(bottom - minSize, pt.y);
    if (kind === 'sw' || kind === 'se') bottom = Math.max(top + minSize, pt.y);
    setCropRect({ left, top, right, bottom });
  };

  const endCropPointer = () => {
    cropAction.current = null;
  };

  async function applyCropDownload() {
    if (!activeSrc) return;
    try {
      const blob = await cropImageToBlob(activeSrc, cropRect);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await download(bytes, `${fileName}-crop.png`, 'image/png');
      setCropStatus('Saved cropped PNG');
    } catch (e) {
      setCropStatus(e instanceof Error ? e.message : 'Crop failed');
    }
  }

  async function applyCropCopy() {
    if (!activeSrc) return;
    try {
      const blob = await cropImageToBlob(activeSrc, cropRect);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCropStatus('Copied to clipboard');
      } else {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        await download(bytes, `${fileName}-crop.png`, 'image/png');
        setCropStatus('Saved cropped PNG');
      }
    } catch {
      setCropStatus('Clipboard blocked — use Save PNG');
    }
  }

  async function applyCropZoom() {
    if (!activeSrc) return;
    try {
      const blob = await cropImageToBlob(activeSrc, cropRect);
      const nextUrl = URL.createObjectURL(blob);
      setCroppedViewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setCropMode(false);
      setZoom('fit-page');
      setCropStatus('');
    } catch (e) {
      setCropStatus(e instanceof Error ? e.message : 'Could not zoom into crop');
    }
  }

  const selectValue =
    typeof zoom === 'number' ? String(zoom) : zoom;
  const isCustomNumericZoom =
    typeof zoom === 'number' && !(ZOOM_PRESETS as readonly number[]).includes(zoom);

  return (
    <div className="viewer-body">
      <div
        className="viewer-pages"
        ref={viewport}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onWheel={onWheel}
        onMouseDown={onMouseDownPan}
        onMouseMove={onMouseMovePan}
        onMouseUp={onMouseUpPan}
        onMouseLeave={onMouseUpPan}
        onDoubleClick={() => {
          if (!cropMode && activeSrc) setZoom((z) => (z === 'fit-page' ? 150 : 'fit-page'));
        }}
      >
        {error ? (
          <p role="alert">{error}</p>
        ) : activeSrc ? (
          <div
            ref={stageRef}
            className={'viewer-stage ' + (cropMode ? 'is-cropping' : '')}
            style={{ width: `${displayWidthPx}px` }}
          >
            <img
              alt={alt}
              src={activeSrc}
              draggable={false}
              style={{ width: `${displayWidthPx}px`, height: 'auto' }}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
                }
              }}
            />
            {cropMode && (
              <div
                className="viewer-crop-layer"
                onPointerDown={(e) => startCropPointer('draw', e)}
                onPointerMove={moveCropPointer}
                onPointerUp={endCropPointer}
              >
                <div
                  className="viewer-crop-box"
                  style={{
                    left: `${cropRect.left * 100}%`,
                    top: `${cropRect.top * 100}%`,
                    width: `${(cropRect.right - cropRect.left) * 100}%`,
                    height: `${(cropRect.bottom - cropRect.top) * 100}%`,
                  }}
                  onPointerDown={(e) => startCropPointer('move', e)}
                >
                  <span
                    className="crop-handle nw"
                    onPointerDown={(e) => startCropPointer('nw', e)}
                  />
                  <span
                    className="crop-handle ne"
                    onPointerDown={(e) => startCropPointer('ne', e)}
                  />
                  <span
                    className="crop-handle sw"
                    onPointerDown={(e) => startCropPointer('sw', e)}
                  />
                  <span
                    className="crop-handle se"
                    onPointerDown={(e) => startCropPointer('se', e)}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <p role="status" className="viewer-loading">
            {loadingMessage}
          </p>
        )}
      </div>

      {!cropMode ? (
        <div className="viewer-floating-bar viewer-tools" aria-label="Viewer controls">
          {extraToolbar}
          {extraToolbar && <span className="viewer-divider" aria-hidden="true" />}
          <div className="viewer-zoom-group" role="group" aria-label="Zoom and view controls">
            <button
              type="button"
              className="icon-button"
              aria-label="Zoom out"
              title="Zoom out (−5%)"
              disabled={!activeSrc || effectivePercent <= MIN_ZOOM}
              onClick={() => stepZoom(-ZOOM_STEP)}
            >
              <ZoomOut size={17} />
            </button>
            <select
              aria-label={zoomAriaLabel}
              value={selectValue}
              disabled={!activeSrc}
              onChange={(e) => {
                const v = e.target.value;
                setZoom(v === 'fit-page' || v === 'fit-width' ? v : Number(v));
              }}
            >
              <option value="fit-page">Fit page ({fitMetrics.fitPagePercent}%)</option>
              <option value="fit-width">Fit width (100%)</option>
              {isCustomNumericZoom && <option value={String(zoom)}>{zoom}%</option>}
              {ZOOM_PRESETS.map((pct) => (
                <option key={pct} value={String(pct)}>
                  {pct}%
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-button"
              aria-label="Zoom in"
              title="Zoom in (+5%)"
              disabled={!activeSrc || effectivePercent >= MAX_ZOOM}
              onClick={() => stepZoom(ZOOM_STEP)}
            >
              <ZoomIn size={17} />
            </button>
            <button
              type="button"
              className={'icon-button ' + (zoom === 'fit-page' ? 'is-active-tool' : '')}
              aria-label="Fit page"
              title="Fit full page"
              disabled={!activeSrc}
              onClick={() => setZoom('fit-page')}
            >
              <Maximize2 size={16} />
            </button>
            <button
              type="button"
              className={'icon-button ' + (zoom === 'fit-width' ? 'is-active-tool' : '')}
              aria-label="Fit width"
              title="Fit width"
              disabled={!activeSrc}
              onClick={() => setZoom('fit-width')}
            >
              <MoveHorizontal size={16} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Rotate 90 degrees"
              title="Rotate 90°"
              disabled={!src}
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw size={16} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Custom crop"
              aria-pressed={cropMode}
              title="Custom crop"
              disabled={!activeSrc}
              onClick={() => {
                setCropStatus('');
                setZoom('fit-page');
                setCropMode(true);
              }}
            >
              <Crop size={16} />
            </button>
            {croppedViewUrl && (
              <button
                type="button"
                className="viewer-pill-btn"
                onClick={() => {
                  setCroppedViewUrl((prev) => {
                    if (prev) URL.revokeObjectURL(prev);
                    return null;
                  });
                  setZoom('fit-page');
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      ) : (
        activeSrc && (
          <div className="viewer-floating-bar viewer-crop-bar" role="region" aria-label="Crop actions">
            <span className="viewer-crop-hint">{cropStatus || 'Drag box or corners'}</span>
            <div className="viewer-crop-actions">
              <button type="button" className="secondary" onClick={() => void applyCropZoom()}>
                <Scan size={15} /> Zoom crop
              </button>
              <button type="button" className="secondary" onClick={() => void applyCropCopy()}>
                <Copy size={15} /> Copy
              </button>
              <button type="button" className="primary" onClick={() => void applyCropDownload()}>
                <Check size={15} /> Save PNG
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Cancel crop"
                onClick={() => {
                  setCropMode(false);
                  setCropStatus('');
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )
      )}
    </div>
  );
}
