import { openPdf } from '../pdf/reader';
import type { Bounds } from '../pdf/graphics';
import type { PageData } from '../pdf/parser';
import { readAttachment, readJob, readPdf, saveJob } from '../storage/repository';

export type OpenedPdf = Awaited<ReturnType<typeof openPdf>>;

interface CacheEntry {
  key: string;
  value: string;
}

class LruStringCache {
  private map = new Map<string, CacheEntry>();
  constructor(private readonly maxEntries: number) {}

  get(key: string): string | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }

  set(key: string, value: string): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { key, value });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

export interface PdfSessionHandle {
  readonly key: string;
  readonly count: number;
  page(number: number): Promise<PageData>;
  pages(onProgress?: (page: number, total: number) => void): Promise<PageData[]>;
  preloadAllPages(onProgress?: (page: number, total: number) => void): Promise<PageData[]>;
  graphics(number: number): ReturnType<OpenedPdf['graphics']>;
  image(number: number, bounds?: Bounds, maxScale?: number, maxDimension?: number): Promise<string>;
  textRegionImage(number: number, bounds: Bounds): Promise<string>;
  release(): Promise<void>;
}

interface InternalSession {
  key: string;
  attachmentId: string;
  pdfPromise: Promise<OpenedPdf>;
  pageCache: Map<number, PageData>;
  preloadPromise: Promise<PageData[]> | null;
  renderCache: LruStringCache;
  refs: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const activeSessions = new Map<string, InternalSession>();
const IDLE_CLOSE_MS = 3500;

export async function resetPdfSessionCacheForTests(): Promise<void> {
  const entries = [...activeSessions.values()];
  activeSessions.clear();
  for (const s of entries) {
    if (s.idleTimer) clearTimeout(s.idleTimer);
    s.renderCache.clear();
    s.pageCache.clear();
    await s.pdfPromise.then((pdf) => pdf.close()).catch(() => {});
  }
}

async function resolvePdfBytes(attachmentId: string, legacy?: boolean): Promise<Uint8Array> {
  if (legacy) {
    try {
      return await readPdf(attachmentId);
    } catch {
      return (await readAttachment(attachmentId)).bytes;
    }
  }
  try {
    return (await readAttachment(attachmentId)).bytes;
  } catch {
    return await readPdf(attachmentId);
  }
}

/**
 * Acquires a ref-counted PDF worker session for `attachmentId`.
 * Reuses a single `openPdf` worker across page reads, viewer navigation, and crop renders
 * instead of respawning `PdfWorker` per crop/page.
 */
export async function acquirePdfSession(
  attachmentId: string,
  options: {
    preloadPages?: boolean;
    legacy?: boolean;
    bytes?: Uint8Array;
    onProgress?: (loaded: number, total: number) => void;
  } = {},
): Promise<PdfSessionHandle> {
  const key = `${options.legacy ? 'legacy' : 'att'}:${attachmentId}`;
  let session = activeSessions.get(key);
  if (session) {
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    session.refs += 1;
  } else {
    const pdfPromise = (async () => {
      const bytes = options.bytes ? options.bytes.slice() : await resolvePdfBytes(attachmentId, options.legacy);
      return openPdf(bytes);
    })().catch((err) => {
      if (activeSessions.get(key)?.pdfPromise === pdfPromise) {
        activeSessions.delete(key);
      }
      throw err;
    });
    session = {
      key,
      attachmentId,
      pdfPromise,
      pageCache: new Map(),
      preloadPromise: null,
      renderCache: new LruStringCache(48),
      refs: 1,
      idleTimer: null,
    };
    activeSessions.set(key, session);
  }

  const pdf = await session.pdfPromise;

  const loadPage = async (number: number, persist = false): Promise<PageData> => {
    const mem = session!.pageCache.get(number);
    if (mem) return mem;
    const jobKey = `page-v2-${attachmentId}-${number}`;
    const saved = await readJob<PageData>(jobKey).catch(() => undefined);
    if (saved && !saved.items?.some((item) => item.text.trim() && !item.fontName)) {
      session!.pageCache.set(number, saved);
      return saved;
    }
    const fresh = await pdf.page(number);
    session!.pageCache.set(number, fresh);
    if (persist) void saveJob(jobKey, fresh).catch(() => {});
    return fresh;
  };

  const preloadAllPages = async (onProgress?: (loaded: number, total: number) => void) => {
    if (session!.preloadPromise && !onProgress) return session!.preloadPromise;
    const task = (async () => {
      const out: PageData[] = [];
      for (let n = 1; n <= pdf.count; n++) {
        out.push(await loadPage(n, true));
        onProgress?.(n, pdf.count);
        if (n % 4 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      return out;
    })();
    session!.preloadPromise = task;
    return task;
  };

  if (options.preloadPages) {
    await preloadAllPages(options.onProgress);
  }

  let released = false;
  return {
    key,
    count: pdf.count,
    page: (number) => loadPage(number, false),
    pages: (onProgress) => preloadAllPages(onProgress),
    preloadAllPages,
    graphics: (number) => pdf.graphics(number),
    async image(number, bounds, maxScale, maxDimension) {
      const bKey = bounds ? bounds.map((v) => Math.round(v * 10)).join(',') : 'full';
      const cacheKey = `img:${number}:${bKey}:${maxScale ?? ''}:${maxDimension ?? ''}`;
      const hit = session!.renderCache.get(cacheKey);
      if (hit) return hit;
      const url =
        maxDimension !== undefined
          ? await pdf.image(number, bounds, maxScale, maxDimension)
          : maxScale !== undefined
            ? await pdf.image(number, bounds, maxScale)
            : bounds !== undefined
              ? await pdf.image(number, bounds)
              : await pdf.image(number);
      session!.renderCache.set(cacheKey, url);
      return url;
    },
    async textRegionImage(number, bounds) {
      const bKey = bounds.map((v) => Math.round(v * 10)).join(',');
      const cacheKey = `text:${number}:${bKey}`;
      const hit = session!.renderCache.get(cacheKey);
      if (hit) return hit;
      const url = await pdf.textRegionImage(number, bounds);
      session!.renderCache.set(cacheKey, url);
      return url;
    },
    async release() {
      if (released) return;
      released = true;
      session!.refs = Math.max(0, session!.refs - 1);
      if (session!.refs === 0) {
        const currentSession = session!;
        const timer = setTimeout(() => {
          if (currentSession.refs === 0 && activeSessions.get(key) === currentSession) {
            activeSessions.delete(key);
            currentSession.renderCache.clear();
            currentSession.pageCache.clear();
            void currentSession.pdfPromise.then((p) => p.close()).catch(() => {});
          }
        }, IDLE_CLOSE_MS);
        if (typeof (timer as any).unref === 'function') (timer as any).unref();
        currentSession.idleTimer = timer;
      }
    },
  };
}
