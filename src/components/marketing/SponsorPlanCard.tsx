import type React from 'react';
import { useId } from 'react';
import { PLAN_TYPES } from '@/constants/planTypes';
import type { MarketingTierConfig } from '../../types';

interface SponsorPlanCardProps {
  planKey: string;
  planType?: string; // <-- PROP OPZIONALE
  config: MarketingTierConfig;
  isRecommended?: boolean;
  isSelected?: boolean;
  onSelect: () => void;
  durationLabel?: string; // Es: "/anno", "/3 mesi"
}

/**
 * Fascia superiore card — allineata ai colori attivi di SponsorTypeSelector
 * (Bottega indigo-600, Tour Operator cyan-600, Guida purple-600).
 */
const tierBorderColors: Record<string, string> = {
  [PLAN_TYPES.REGIONAL_ACTIVITY]: 'bg-amber-400', // Gold
  [PLAN_TYPES.LOCAL_ACTIVITY]: 'bg-slate-300', // Silver
  [PLAN_TYPES.DIGITAL_SHOWCASE]: 'bg-indigo-600',
  [PLAN_TYPES.TOUR_OPERATOR]: 'bg-cyan-600',
  [PLAN_TYPES.TOUR_GUIDE]: 'bg-purple-600',
};

/** Chrome selezionato: Gold/Silver invariati; categorie = stessi token dei pulsanti superiori. */
const selectedChrome = (planType?: string): { card: string; topBar: string } => {
  switch (planType) {
    case PLAN_TYPES.REGIONAL_ACTIVITY:
      return {
        card: 'border-amber-500 bg-gradient-to-b from-amber-950/55 via-gray-800 to-gray-800 shadow-[0_0_28px_rgba(251,191,36,0.22)]',
        topBar:
          'bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-500 shadow-[0_0_12px_rgba(251,191,36,0.45)]',
      };
    case PLAN_TYPES.LOCAL_ACTIVITY:
      return {
        card: 'border-slate-300 bg-gradient-to-b from-slate-100/25 via-gray-800 to-gray-800 shadow-[0_0_28px_rgba(226,232,240,0.18)]',
        topBar:
          'bg-gradient-to-r from-slate-200 via-white to-slate-400 shadow-[0_0_12px_rgba(255,255,255,0.35)]',
      };
    case PLAN_TYPES.DIGITAL_SHOWCASE:
      return {
        card: 'border-indigo-500 bg-gray-800',
        topBar: 'bg-indigo-600',
      };
    case PLAN_TYPES.TOUR_OPERATOR:
      return {
        card: 'border-cyan-500 bg-gray-800',
        topBar: 'bg-cyan-600',
      };
    case PLAN_TYPES.TOUR_GUIDE:
      return {
        card: 'border-purple-500 bg-gray-800',
        topBar: 'bg-purple-600',
      };
    default:
      return {
        card: 'border-slate-500 bg-gray-800',
        topBar: planType ? tierBorderColors[planType] || 'bg-slate-600' : 'bg-slate-600',
      };
  }
};

const SponsorPlanCard: React.FC<SponsorPlanCardProps> = ({
  planKey,
  planType,
  config,
  isRecommended,
  isSelected,
  onSelect,
  durationLabel,
}) => {
  const reactId = useId();
  const priceId = `${reactId}-price`;
  const featuresId = `${reactId}-features`;

  const { basePrice, promoPrice, promoLabel, promoActive, customFeatureLabels } = config;

  const hasPromo = promoActive && promoPrice != null && promoPrice < basePrice;

  const formatPlanName = (key: string): string => {
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, (str) => str.toUpperCase());
  };

  const planLabel = formatPlanName(planKey);
  const chrome = isSelected ? selectedChrome(planType) : null;
  const idleTopBar = planType ? tierBorderColors[planType] || 'bg-slate-600' : 'bg-transparent';
  const displayPrice = hasPromo ? promoPrice : basePrice;
  const durationText = durationLabel || '/mese';

  // Scala gestita dal contenitore (selettore Silver/Gold); qui bordo/chrome per tier.
  const cardClass = `relative border-2 rounded-lg flex flex-col h-full w-full transition-colors duration-300 overflow-hidden ${
    isSelected && chrome ? chrome.card : 'border-gray-700 bg-gray-800/50 hover:border-amber-400'
  }`;
  const ctaClass = `w-full mt-auto font-bold py-3 px-4 rounded-md transition-colors duration-200 text-center ${
    isSelected
      ? 'bg-green-600 text-white'
      : isRecommended
        ? 'bg-amber-500 text-black'
        : 'bg-gray-700 text-white group-hover:bg-amber-500 group-hover:text-black'
  }`;

  return (
    <div className={`group ${cardClass}`}>
      {/* Unico controllo: copre tutta la card. Ring inset per non essere tagliato da overflow-hidden. */}
      <button
        type="button"
        aria-pressed={Boolean(isSelected)}
        aria-describedby={`${priceId} ${featuresId}`}
        aria-label={isSelected ? `Piano ${planLabel} selezionato` : `Seleziona piano ${planLabel}`}
        onClick={onSelect}
        className="absolute inset-0 z-local-raised rounded-[inherit] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400"
      />

      <div className={`h-2 ${isSelected && chrome ? chrome.topBar : idleTopBar}`} />

      <div className="relative p-6 flex flex-col flex-grow pointer-events-none">
        {isRecommended && !isSelected && (
          <div className="text-center mb-4">
            <span className="bg-amber-500 text-black text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider">
              Consigliato
            </span>
          </div>
        )}
        <h3 className="text-2xl font-bold text-center mb-2 text-white">{planLabel}</h3>

        <div id={priceId} className="text-center mb-6">
          {hasPromo ? (
            <div className="flex flex-col items-center">
              <span className="text-4xl font-bold text-amber-400">{displayPrice}€</span>
              <span className="text-gray-400 line-through text-lg">{basePrice}€</span>
              {promoLabel && (
                <span className="text-green-400 text-sm font-semibold mt-1">{promoLabel}</span>
              )}
            </div>
          ) : (
            <span className="text-4xl font-bold text-white">{displayPrice}€</span>
          )}
          <p className="text-gray-500 text-sm mt-1">{durationText}</p>
        </div>

        <div className="flex-grow mb-6">
          <ul id={featuresId} className="space-y-3 text-gray-300">
            {customFeatureLabels?.map((feature) => (
              <li key={`${planKey}-${feature}`} className="flex items-center">
                <svg
                  aria-hidden="true"
                  className="w-5 h-5 text-green-500 mr-2 flex-shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M5 13l4 4L19 7"
                  ></path>
                </svg>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        <span className={ctaClass} aria-hidden="true">
          {isSelected ? '✓ SELEZIONATO' : 'Seleziona Piano'}
        </span>
      </div>
    </div>
  );
};

export default SponsorPlanCard;
