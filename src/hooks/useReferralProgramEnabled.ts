import { PLATFORM_FEATURE_FLAG_KEYS } from '@/constants/platformFeatureFlags';
import { useFeatureFlag } from '@/context/PlatformControlContext';

/** Vero solo quando l'interruttore globale è acceso. Prima della migration il valore di riserva è spento. */
export function useReferralProgramEnabled(): boolean {
  const flag = useFeatureFlag(PLATFORM_FEATURE_FLAG_KEYS.REFERRAL_PROGRAM);
  return flag?.enabled === true;
}
