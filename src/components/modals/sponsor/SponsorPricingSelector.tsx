import { Loader2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

// Servizi, Tipi e Componenti UI
import { PLAN_TYPES, type PlanType } from '@/constants/planTypes';
import type { MarketingTierConfig } from '@/types';
import { type FormattedPricingVersion, getPricingVersions } from '../../../services/dataService';
import SponsorPlanCard from '../../marketing/SponsorPlanCard';

// Tipi Locali - Utilizziamo i PlanType canonici come "Group Keys"
export type SponsorableGroup =
  | typeof PLAN_TYPES.LOCAL_ACTIVITY
  | typeof PLAN_TYPES.DIGITAL_SHOWCASE
  | typeof PLAN_TYPES.TOUR_GUIDE
  | typeof PLAN_TYPES.TOUR_OPERATOR;

/** Mappa un PlanType UI sul gruppo listino supportato dal selettore prezzi. */
export function resolveSponsorableGroup(planType: PlanType): SponsorableGroup {
  if (planType === PLAN_TYPES.DIGITAL_SHOWCASE) return PLAN_TYPES.DIGITAL_SHOWCASE;
  if (planType === PLAN_TYPES.TOUR_GUIDE) return PLAN_TYPES.TOUR_GUIDE;
  if (planType === PLAN_TYPES.TOUR_OPERATOR) return PLAN_TYPES.TOUR_OPERATOR;
  return PLAN_TYPES.LOCAL_ACTIVITY;
}

/** Selezione effettiva comunicata al padre (unica fonte per id, piano, durata, prezzo). */
export type SponsorPricingSelection = {
  pricingVersionId: string;
  planName: string;
  planType: string;
  durationDays: number;
  durationLabel: string;
  price: number;
  currency: string;
};

interface SponsorPricingSelectorProps {
  onSelectionChange: (selection: SponsorPricingSelection | null) => void;
  activeGroup: SponsorableGroup;
  initialPlanType?: string; // Es: PLAN_TYPES.REGIONAL_ACTIVITY (Gold)
  campaignCode?: string;
}

// Funzioni Helper
const getRelevantPlanTypes = (group: SponsorableGroup): string[] => {
  switch (group) {
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return [PLAN_TYPES.LOCAL_ACTIVITY, PLAN_TYPES.REGIONAL_ACTIVITY];
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return [PLAN_TYPES.DIGITAL_SHOWCASE];
    case PLAN_TYPES.TOUR_GUIDE:
      return [PLAN_TYPES.TOUR_GUIDE];
    case PLAN_TYPES.TOUR_OPERATOR:
      return [PLAN_TYPES.TOUR_OPERATOR];
    default:
      return [];
  }
};

const getPlanFeatures = (planType: string): string[] => {
  switch (planType) {
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return [
        'Visibilità nella tua città',
        'Badge Partner Silver',
        'Incluso nei risultati di ricerca',
        'Pagina dedicata base',
      ];
    case PLAN_TYPES.REGIONAL_ACTIVITY:
      return [
        'Visibilità in tutta la regione',
        'Badge Partner Gold',
        'Posizionamento prioritario',
        'Pagina dedicata avanzata',
      ];
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return [
        'Vetrina digitale nel nostro shop',
        'Badge Bottega Verificata',
        'Promozione sui canali social',
        'Pagina shop personalizzata',
      ];
    case PLAN_TYPES.TOUR_GUIDE:
      return [
        'Visibilità come Guida Certificata',
        'Badge Guida Professionista',
        'Proponi i tuoi tour sulla piattaforma',
        'Pagina profilo personale',
      ];
    case PLAN_TYPES.TOUR_OPERATOR:
      return [
        'Visibilità come Tour Operator',
        'Badge Partner Ufficiale',
        'Inclusione nel pianificatore di viaggi AI',
        'Pagina dedicata con i tuoi pacchetti',
      ];
    default:
      return ['Piano di sponsorizzazione standard'];
  }
};

const formatDuration = (days: number): string => {
  if (days >= 365) {
    const years = days / 365;
    return years > 1 ? `${years} Anni` : 'Annuale';
  }
  if (days >= 30) {
    const months = Math.round(days / 30);
    return months > 1 ? `${months} Mesi` : 'Mensile';
  }
  return `${days} Giorni`;
};

const toSelection = (version: FormattedPricingVersion): SponsorPricingSelection => ({
  pricingVersionId: version.pricing_version_id,
  planName: version.plan_name,
  planType: version.plan_type,
  durationDays: version.duration_days,
  durationLabel: formatDuration(version.duration_days),
  price: version.price,
  currency: version.currency,
});

const versionsForPlan = (
  versions: FormattedPricingVersion[],
  planType: string,
): FormattedPricingVersion[] =>
  versions
    .filter((v) => v.plan_type === planType)
    .sort((a, b) => a.duration_days - b.duration_days);

/** Durata preferita se presente nel piano; altrimenti durata minima del piano (deterministico). */
const resolveVersionForPlan = (
  versions: FormattedPricingVersion[],
  planType: string,
  preferredDurationDays: number | null,
): FormattedPricingVersion | null => {
  const planVersions = versionsForPlan(versions, planType);
  if (planVersions.length === 0) return null;
  if (preferredDurationDays != null) {
    const exact = planVersions.find((v) => v.duration_days === preferredDurationDays);
    if (exact) return exact;
  }
  return planVersions[0];
};

const resolveInitialVersion = (
  versions: FormattedPricingVersion[],
  relevantPlanTypes: string[],
  initialPlanType?: string,
): FormattedPricingVersion | null => {
  if (versions.length === 0) return null;

  if (initialPlanType) {
    const preferred = resolveVersionForPlan(versions, initialPlanType, null);
    if (preferred) return preferred;
  }

  for (const planType of relevantPlanTypes) {
    const fallback = resolveVersionForPlan(versions, planType, null);
    if (fallback) return fallback;
  }

  return versions.slice().sort((a, b) => a.duration_days - b.duration_days)[0] ?? null;
};

const planTierLabel = (planType: string | null): string => {
  switch (planType) {
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return 'Silver';
    case PLAN_TYPES.REGIONAL_ACTIVITY:
      return 'Gold';
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return 'Bottega';
    case PLAN_TYPES.TOUR_GUIDE:
      return 'Guida Turistica';
    case PLAN_TYPES.TOUR_OPERATOR:
      return 'Tour Operator';
    default:
      return 'Piano';
  }
};

/** Shell durata: tonalità allineate al selettore categoria del modale. */
const durationSelectorShell = (planType: string | null): string => {
  switch (planType) {
    case PLAN_TYPES.REGIONAL_ACTIVITY:
      return 'border-amber-500/40 bg-gradient-to-b from-amber-950/40 to-slate-900/80 shadow-amber-950/20';
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return 'border-slate-400/35 bg-gradient-to-b from-slate-800/80 to-slate-900/90 shadow-slate-950/30';
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return 'border-indigo-500/40 bg-gradient-to-b from-indigo-950/40 to-slate-900/80 shadow-indigo-950/20';
    case PLAN_TYPES.TOUR_OPERATOR:
      return 'border-cyan-500/40 bg-gradient-to-b from-cyan-950/40 to-slate-900/80 shadow-cyan-950/20';
    case PLAN_TYPES.TOUR_GUIDE:
      return 'border-purple-500/40 bg-gradient-to-b from-purple-950/40 to-slate-900/80 shadow-purple-950/20';
    default:
      return 'border-slate-700 bg-slate-900/80';
  }
};

/**
 * Badge durata: stessa qualità metallizzata di Silver/Gold.
 * Colori categoria da SponsorTypeSelector (indigo / cyan / purple).
 */
const planTierBadge = (planType: string | null): string => {
  switch (planType) {
    case PLAN_TYPES.REGIONAL_ACTIVITY:
      return 'bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-500 text-black border-amber-100/70 shadow-[0_0_10px_rgba(251,191,36,0.35)]';
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return 'bg-gradient-to-r from-slate-200 via-white to-slate-400 text-slate-900 border-white/60 shadow-[0_0_10px_rgba(255,255,255,0.22)]';
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return 'bg-gradient-to-r from-indigo-200 via-violet-400 to-indigo-600 text-white border-indigo-100/70 shadow-[0_0_10px_rgba(129,140,248,0.4)]';
    case PLAN_TYPES.TOUR_OPERATOR:
      return 'bg-gradient-to-r from-cyan-200 via-cyan-400 to-cyan-600 text-slate-950 border-cyan-100/70 shadow-[0_0_10px_rgba(34,211,238,0.35)]';
    case PLAN_TYPES.TOUR_GUIDE:
      return 'bg-gradient-to-r from-purple-200 via-purple-400 to-purple-600 text-white border-purple-100/70 shadow-[0_0_10px_rgba(192,132,252,0.4)]';
    default:
      return 'bg-gradient-to-r from-slate-300 via-slate-400 to-slate-600 text-slate-950 border-slate-200/60';
  }
};

// Componente Principale
export const SponsorPricingSelector: React.FC<SponsorPricingSelectorProps> = ({
  onSelectionChange,
  activeGroup,
  initialPlanType,
  campaignCode,
}) => {
  const [pricingVersions, setPricingVersions] = useState<FormattedPricingVersion[]>([]);
  /** Unica selezione effettiva: da qui derivano piano, durata, prezzo e riepilogo. */
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadAndProcessPricings = async () => {
      setIsLoading(true);
      setError(null);
      setSelectedVersionId(null);
      onSelectionChange(null);

      try {
        const versions = await getPricingVersions(campaignCode);
        if (cancelled) return;

        const relevantPlanTypes = getRelevantPlanTypes(activeGroup);
        const filteredVersions = versions
          .filter((v) => relevantPlanTypes.includes(v.plan_type))
          .sort((a, b) => a.price - b.price);

        setPricingVersions(filteredVersions);

        if (filteredVersions.length === 0) {
          setSelectedVersionId(null);
          onSelectionChange(null);
          return;
        }

        const resolved = resolveInitialVersion(
          filteredVersions,
          relevantPlanTypes,
          initialPlanType,
        );
        if (cancelled) return;

        if (!resolved) {
          setSelectedVersionId(null);
          onSelectionChange(null);
          return;
        }

        setSelectedVersionId(resolved.pricing_version_id);
        onSelectionChange(toSelection(resolved));
      } catch (e) {
        if (cancelled) return;
        setPricingVersions([]);
        setSelectedVersionId(null);
        setError('Impossibile caricare i piani di sponsorizzazione.');
        console.error(e);
        onSelectionChange(null);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadAndProcessPricings();

    return () => {
      cancelled = true;
    };
  }, [activeGroup, initialPlanType, onSelectionChange, campaignCode]);

  const selectedVersion =
    pricingVersions.find((v) => v.pricing_version_id === selectedVersionId) || null;
  const selectedPlanType = selectedVersion?.plan_type ?? null;
  const selectedDurationDays = selectedVersion?.duration_days ?? null;

  const commitVersion = (version: FormattedPricingVersion | null) => {
    const id = version?.pricing_version_id ?? null;
    setSelectedVersionId(id);
    onSelectionChange(version ? toSelection(version) : null);
  };

  const handlePlanSelect = (planType: string) => {
    if (planType === selectedPlanType) return;
    const resolved = resolveVersionForPlan(pricingVersions, planType, selectedDurationDays);
    commitVersion(resolved);
  };

  const handleDurationChange = (durationDays: number) => {
    if (!selectedPlanType) return;
    const exact = resolveVersionForPlan(pricingVersions, selectedPlanType, durationDays);
    // Solo versioni realmente presenti nel listino del piano corrente.
    if (!exact || exact.duration_days !== durationDays) return;
    commitVersion(exact);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[200px] text-slate-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />{' '}
        <span className="text-sm font-bold">Caricamento piani...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-10 text-red-400 bg-red-900/20 border border-red-500/30 rounded-lg">
        {error}
      </div>
    );
  }

  if (pricingVersions.length === 0) {
    return (
      <div className="text-center py-10 text-amber-400 bg-amber-900/20 border border-amber-500/30 rounded-lg">
        <p>Nessun piano di sponsorizzazione disponibile per questa categoria.</p>
        <p className="text-xs text-slate-400 mt-2">
          Contatta l'amministrazione per maggiori dettagli.
        </p>
      </div>
    );
  }

  const groupedPlans = pricingVersions.reduce(
    (acc, current) => {
      if (!acc[current.plan_type]) {
        acc[current.plan_type] = [];
      }
      acc[current.plan_type].push(current);
      acc[current.plan_type].sort((a, b) => a.duration_days - b.duration_days);
      return acc;
    },
    {} as Record<string, FormattedPricingVersion[]>,
  );

  const orderedPlanTypes = [
    ...getRelevantPlanTypes(activeGroup).filter((planType) => groupedPlans[planType]?.length),
    ...Object.keys(groupedPlans).filter(
      (planType) => !getRelevantPlanTypes(activeGroup).includes(planType),
    ),
  ];

  const hasPlanPair = orderedPlanTypes.length > 1;
  const selectedPlanDurations = selectedPlanType
    ? versionsForPlan(pricingVersions, selectedPlanType).map((v) => v.duration_days)
    : [];

  const renderPlanGroup = (planType: string) => {
    const versions = groupedPlans[planType];
    if (!versions || versions.length === 0) return null;

    const isSelected = selectedPlanType === planType;
    const displayVersion =
      resolveVersionForPlan(pricingVersions, planType, selectedDurationDays) || versions[0];

    const cardConfig: MarketingTierConfig = {
      basePrice: displayVersion.price,
      promoPrice: undefined,
      promoActive: false,
      customFeatureLabels: getPlanFeatures(planType),
    };

    const hierarchyClass = !hasPlanPair
      ? 'relative scale-100'
      : isSelected
        ? 'relative z-local-raised scale-100 -translate-y-1 md:-translate-y-2 opacity-100'
        : 'relative scale-[0.94] translate-y-1 md:translate-y-2 opacity-80 hover:opacity-95';

    return (
      <div
        key={planType}
        className={`flex flex-col h-full min-w-0 origin-center transition-all duration-300 ease-out motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${hierarchyClass}`}
      >
        <SponsorPlanCard
          planKey={displayVersion.plan_name}
          planType={planType}
          config={cardConfig}
          isSelected={isSelected}
          onSelect={() => handlePlanSelect(planType)}
          durationLabel={`/${formatDuration(displayVersion.duration_days)}`}
        />
      </div>
    );
  };

  const selectedTierLabel = planTierLabel(selectedPlanType);

  return (
    <div className="w-full flex flex-col gap-8">
      <div
        className={`grid grid-cols-1 gap-6 items-stretch overflow-visible pt-3 pb-4 ${
          hasPlanPair
            ? 'w-full md:grid-cols-2 md:gap-8'
            : // Stessa larghezza di una colonna del layout Silver/Gold (gap-8 → calc(50% - 1rem)).
              'w-full md:w-[calc(50%-1rem)] md:mx-auto'
        }`}
      >
        {orderedPlanTypes.map(renderPlanGroup)}
      </div>

      {selectedPlanDurations.length > 1 && selectedVersion && (
        <fieldset className="flex flex-col items-stretch gap-0 border-0 m-0 p-0 min-w-0">
          <legend className="sr-only">Durata abbonamento per il piano {selectedTierLabel}</legend>
          <div
            className={`rounded-2xl border px-4 py-5 sm:px-6 sm:py-6 shadow-lg transition-colors duration-300 motion-reduce:transition-none ${durationSelectorShell(selectedPlanType)}`}
          >
            <div className="flex flex-col items-center gap-4 sm:gap-5">
              <div className="flex flex-col items-center gap-2 text-center">
                <p className="text-sm sm:text-base font-semibold tracking-wide text-slate-200">
                  Durata abbonamento
                </p>
                <span
                  className={`inline-flex items-center rounded-full border px-3 py-1 text-[11px] sm:text-xs font-black uppercase tracking-[0.14em] shadow-md ${planTierBadge(selectedPlanType)}`}
                >
                  {selectedTierLabel}
                </span>
              </div>

              <div className="flex flex-wrap justify-center gap-2 sm:gap-2.5 w-full max-w-xl">
                {selectedPlanDurations.map((days) => {
                  const isActive = selectedDurationDays === days;

                  return (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={isActive}
                      aria-label={`${formatDuration(days)} per ${selectedTierLabel}`}
                      onClick={() => handleDurationChange(days)}
                      className={`min-h-11 px-4 py-2.5 text-sm font-semibold rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                        isActive
                          ? 'bg-indigo-600 border-indigo-400 text-white shadow-md shadow-indigo-950/40'
                          : 'bg-slate-800/80 border-slate-600/80 text-slate-300 hover:text-white hover:border-slate-400 hover:bg-slate-700'
                      }`}
                    >
                      {formatDuration(days)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </fieldset>
      )}
    </div>
  );
};
