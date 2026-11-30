import type { PdfRegion } from '../../shared/monty';
import { openPdf } from '../pdf/reader';
import { readAttachment, readJob, readStoredState, saveJob } from '../storage/repository';

const memoryCrops = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

export function resetPdfCropCacheForTests(): void {
  memoryCrops.clear();
  inFlight.clear();
}

async function resolveAttachmentId(attachmentId?: string, bankPrefix?: string): Promise<string | undefined> {
  if (attachmentId) return attachmentId;
  const state = await readStoredState();
  const files = Object.values(state?.monty?.attachments ?? {});
  if (bankPrefix) {
    const byBank = files.find((f) => f.bankId && bankPrefix.startsWith(f.bankId));
    if (byBank) return byBank.id;
  }
  return undefined;
}

/**
 * Renders a normalized `[left, top, right, bottom]` crop (0..1) from the local PDF file,
 * caching rendered JPEGs in the jobs store so mobile scrolling and swiping stay instant.
 */
export async function renderPdfRegionCrop(
  region: PdfRegion,
  attachmentId?: string,
  itemKeyPrefix?: string,
): Promise<string | null> {
  const id = await resolveAttachmentId(attachmentId, itemKeyPrefix);
  if (!id) return null;
  const [l, t, r, b] = region.bounds.map((v) => Math.round(v * 1000) / 1000) as [
    number,
    number,
    number,
    number,
  ];
  if (r <= l + 0.01 || b <= t + 0.01) return null;
  const cacheKey = `pdf-crop-v1-${id}-${region.page}-${l}-${t}-${r}-${b}`;
  const cachedMem = memoryCrops.get(cacheKey);
  if (cachedMem) return cachedMem;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const saved = await readJob<string>(cacheKey).catch(() => undefined);
    if (saved) {
      memoryCrops.set(cacheKey, saved);
      return saved;
    }
    const file = await readAttachment(id);
    const pdf = await openPdf(file.bytes);
    try {
      const page = await pdf.page(region.page);
      const pxBounds: [number, number, number, number] = [
        Math.max(0, l * page.width),
        Math.max(0, t * page.height),
        Math.min(page.width, r * page.width),
        Math.min(page.height, b * page.height),
      ];
      const url = await pdf.image(region.page, pxBounds, 2.5);
      memoryCrops.set(cacheKey, url);
      void saveJob(cacheKey, url).catch(() => {});
      return url;
    } finally {
      await pdf.close();
    }
  })().finally(() => inFlight.delete(cacheKey));

  inFlight.set(cacheKey, job);
  return job;
}
