/** Shape checks shared by the device-token and AI-vault readers. */

/**
 * Older Android builds stored every SecureStore key except `cloud` in the single `token`
 * entry, so an AI vault and the device pairing token overwrote each other. A value that
 * parses as a vault object (an `agents` array) must never be treated as a pairing token.
 */
export function looksLikeAiVault(value: string | null | undefined): boolean {
  if (!value || value[0] !== '{') return false;
  try {
    const parsed = JSON.parse(value) as { agents?: unknown };
    return !!parsed && typeof parsed === 'object' && Array.isArray(parsed.agents);
  } catch {
    return false;
  }
}
