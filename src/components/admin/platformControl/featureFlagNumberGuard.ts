export interface FeatureFlagNumberLimits {
  minimum: number;
  maximum: number | null;
  integerOnly: boolean;
}

/** Un solo messaggio, costruito dai limiti realmente applicati. */
export function featureFlagNumberError(limits: FeatureFlagNumberLimits): string {
  const integerLabel = limits.integerOnly ? 'intero ' : '';
  if (limits.maximum == null) {
    return `Inserire un numero ${integerLabel}maggiore o uguale a ${limits.minimum}.`;
  }
  return `Inserire un numero ${integerLabel}tra ${limits.minimum} e ${limits.maximum}.`;
}

export function featureFlagNumberIssue(
  draft: string,
  limits: FeatureFlagNumberLimits,
): string | null {
  const trimmed = draft.trim();
  if (trimmed === '') return featureFlagNumberError(limits);
  const parsed = Number(trimmed);
  const aboveMaximum = limits.maximum != null && parsed > limits.maximum;
  const notInteger = limits.integerOnly && !Number.isInteger(parsed);
  if (!Number.isFinite(parsed) || parsed < limits.minimum || aboveMaximum || notInteger) {
    return featureFlagNumberError(limits);
  }
  return null;
}
