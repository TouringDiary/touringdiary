/** Identificatori assegnati dal client prima del salvataggio, non chiavi canoniche. */
const PLACEHOLDER_POI_ID_PREFIXES = ['temp_', 'draft_', 'audit_', 'top_tier_'] as const;

export function classifyClientPoiId(
  rawId: string | undefined,
): 'canonical' | 'placeholder' | 'missing' {
  const trimmed = rawId?.trim() ?? '';
  if (trimmed.length === 0) return 'missing';
  if (PLACEHOLDER_POI_ID_PREFIXES.some((prefix) => trimmed.startsWith(prefix)))
    return 'placeholder';
  return 'canonical';
}
