/**
 * Converts technical validation failures into short, actionable messages for the app UI.
 * Zod errors previously surfaced as a JSON issue dump such as
 * `[{"code":"too_small","path":["questions",15,"options",2,"text"]}]`.
 */
export function userFacingError(error: unknown): string {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const issues =
    error && typeof error === 'object' && 'issues' in error
      ? (error as { issues?: unknown }).issues
      : undefined;
  const looksLikeZod = Array.isArray(issues);
  const looksLikeIssueDump =
    /^\s*[[{]/.test(message) &&
    /"(?:code|issues|expected|received|path|message)"\s*:/.test(message);
  if (looksLikeZod || looksLikeIssueDump) {
    console.error('Extraction validation details', error);
    return 'The AI returned some incomplete question data. Valid questions were kept — retry the import or edit the remaining questions manually.';
  }
  return message.trim() || 'Import interrupted. Please retry.';
}
