/**
 * Repairs choice lists returned by AI models before strict validation.
 *
 * Models occasionally emit blank option strings, duplicates, or fewer choices than
 * promised. Failing the entire page/batch for one malformed question loses otherwise
 * good extraction work, so callers drop the empty/duplicate choices, remap the correct
 * answer, and skip only the question if fewer than two usable choices remain.
 */
export interface RepairedChoices {
  options: string[];
  correctIndex: number;
}

export function repairChoiceList(
  raw: unknown,
  correctIndex: unknown,
): RepairedChoices | null {
  if (!Array.isArray(raw)) return null;
  const target = typeof correctIndex === 'number' && Number.isFinite(correctIndex)
    ? Math.trunc(correctIndex)
    : Number(correctIndex);
  const seen = new Set<string>();
  const kept: { text: string; originalIndex: number }[] = [];
  raw.forEach((value, index) => {
    const text =
      typeof value === 'string'
        ? value.trim()
        : typeof value === 'number'
          ? String(value).trim()
          : '';
    if (!text) return;
    const key = text.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    kept.push({ text, originalIndex: index });
  });
  if (kept.length < 2) return null;
  const mapped = Number.isFinite(target)
    ? kept.findIndex((item) => item.originalIndex === target)
    : -1;
  return {
    options: kept.map((item) => item.text),
    correctIndex: mapped >= 0 ? mapped : 0,
  };
}

/** Repairs choices when the answer is stored as an option id rather than an index. */
export function repairChoiceListById<T extends { id: string; label?: string; text: string }>(
  options: readonly T[],
  answerId: string,
): (RepairedChoices & { answerId: string; kept: T[] }) | null {
  const kept: T[] = [];
  const seen = new Set<string>();
  let answerIndex = -1;
  for (const option of options) {
    const text = option.text.trim();
    if (!text) continue;
    const key = text.replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (option.id === answerId) answerIndex = kept.length;
    kept.push({ ...option, text });
  }
  if (kept.length < 2) return null;
  const safeIndex = answerIndex >= 0 ? answerIndex : 0;
  return {
    options: kept.map((option) => option.text),
    correctIndex: safeIndex,
    kept,
    answerId: kept[safeIndex].id,
  };
}
