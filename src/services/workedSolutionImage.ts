import type { MCQ } from '../../shared/monty';
import type { PageData } from '../pdf/parser';
import { acquirePdfSession } from './pdfSession';
import { workedSolutionRegions, type SolutionRegionIndex } from '../pdf/workedQuestions';
import { readJob, readStoredState, saveJob } from '../storage/repository';

export async function workedSolutionImages(
  question: Pick<MCQ, 'id' | 'number' | 'page' | 'sourceSolution'>,
  attachmentId?: string,
) {
  if (!question.sourceSolution) return [];
  if (!attachmentId) {
    const state = await readStoredState();
    attachmentId = Object.values(state?.monty?.attachments ?? {}).find(
      (file) =>
        file.kind === 'practice' && !!file.bankId && question.id.startsWith(file.bankId + '-q'),
    )?.id;
  }
  if (!attachmentId) return [];
  const key = `worked-solution-regions-v2-${attachmentId}`;
  const session = await acquirePdfSession(attachmentId);
  try {
    let index = await readJob<SolutionRegionIndex>(key).catch(() => undefined);
    if (!index && session.count <= 500) {
      const pages: PageData[] = [];
      for (let n = 1; n <= session.count; n++)
        pages.push(await session.page(n));
      index = workedSolutionRegions(pages);
      await saveJob(key, index).catch(() => {});
    }
    const regions = index?.[`${question.page}-${question.number}`] ?? [];
    if (
      !question.sourceSolution.pages.every((page) => regions.some((region) => region.page === page))
    )
      return [];
    const images = [];
    for (const region of regions)
      images.push({
        page: region.page,
        url: await session.textRegionImage(region.page, region.bounds),
      });
    return images;
  } finally {
    await session.release();
  }
}
