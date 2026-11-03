import type { AiQuota } from '../types/ai';

/** Id da passare a get_current_ai_quota. Null per ospite o utente assente. */
export function aiQuotaSubjectId(
  user: { id: string; role: string } | null | undefined,
): string | null {
  if (!user || user.role === 'guest' || user.id.trim() === '') return null;
  return user.id;
}

const REQUIRED_QUOTA_NUMBERS = [
  'flash_remaining',
  'pro_remaining',
  'flash_limit',
  'pro_limit',
  'admin_extra_quota',
] as const;

const OPTIONAL_QUOTA_NUMBERS = [
  'subscription_flash_remaining',
  'subscription_pro_remaining',
  'extra_credit_packs_flash_remaining',
  'extra_credit_packs_pro_remaining',
  'admin_bonus_flash_remaining',
  'admin_bonus_pro_remaining',
  'total_remaining',
] as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Forma restituita da get_current_ai_quota (json_build_object, interi e un booleano).
 * Rifiuta stringhe, infiniti e oggetti incompleti. Non interroga il database.
 */
export function readAiQuota(value: unknown): AiQuota | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const numbers = {} as Record<(typeof REQUIRED_QUOTA_NUMBERS)[number], number>;
  for (const key of REQUIRED_QUOTA_NUMBERS) {
    const parsed = finiteNumber(row[key]);
    if (parsed === null) return null;
    numbers[key] = parsed;
  }
  if (typeof row.has_active_subscription !== 'boolean') return null;
  const quota: AiQuota = {
    ...numbers,
    has_active_subscription: row.has_active_subscription,
  };
  for (const key of OPTIONAL_QUOTA_NUMBERS) {
    if (row[key] === undefined) continue;
    const parsed = finiteNumber(row[key]);
    if (parsed === null) return null;
    quota[key] = parsed;
  }
  return quota;
}
