import { Check, GripVertical, Minus, MinusCircle, Plus, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { DisplayCategory } from '@/domain/packing/categorySetup';
import { affiliateTrackingService } from '@/services/affiliateTrackingService';
import type { UpdateSuitcaseItemDto } from '@/services/suitcase/suitcaseItemsService';
import type { RuntimeAffiliateProduct, SuitcaseItem } from '@/types/suitcase';
import { MoveItemCategoryPopover } from './MoveItemCategoryPopover';

interface SuitcaseItemRowProps {
  item: SuitcaseItem;
  readOnly?: boolean;
  onUpdate: (id: string, updates: UpdateSuitcaseItemDto) => void;
  onDelete: (id: string) => void;
  highlightId: string | null;
  override?: RuntimeAffiliateProduct;
  onLinkBuildSearch?: (query: string) => string;
  isSelected?: boolean;
  onSelect?: () => void;
  moveTargets?: DisplayCategory[];
  onMoveToCategory?: (categoryName: string) => void;
  reorderEnabled?: boolean;
  isDragTarget?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDragLeave?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
}

export const SuitcaseItemRow: React.FC<SuitcaseItemRowProps> = ({
  item,
  readOnly = false,
  onUpdate,
  onDelete,
  highlightId,
  override,
  onLinkBuildSearch,
  isSelected,
  onSelect,
  moveTargets,
  onMoveToCategory,
  reorderEnabled = false,
  isDragTarget = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}) => {
  const quantity = item.quantity ?? 1;
  const [quantityInput, setQuantityInput] = useState<string | null>(null);
  const [isPressingGrip, setIsPressingGrip] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const [isFadingHighlight, setIsFadingHighlight] = useState(false);
  const wasHighlightedRef = useRef(false);
  const isActiveHighlight = highlightId === item.id;
  const showModifiedHighlight = isActiveHighlight || isFadingHighlight;

  useEffect(() => {
    if (isActiveHighlight) {
      wasHighlightedRef.current = true;
      setIsFadingHighlight(false);
      return;
    }

    if (!wasHighlightedRef.current) return;

    wasHighlightedRef.current = false;
    setIsFadingHighlight(true);
    const timer = setTimeout(() => setIsFadingHighlight(false), 500);
    return () => clearTimeout(timer);
  }, [isActiveHighlight, item.id]);

  const sanitizeQuantityDigits = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (digits === '') return '';
    return String(parseInt(digits, 10));
  };

  const commitQuantity = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const next = Number.isFinite(parsed) ? Math.max(1, parsed) : 1;
    setQuantityInput(null);
    if (next !== quantity) {
      onUpdate(item.id, { quantity: next });
    }
  };

  const getEffectiveQuantity = () => {
    if (quantityInput !== null && quantityInput !== '') {
      const parsed = parseInt(quantityInput, 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        return parsed;
      }
    }
    return quantity;
  };

  // Calcolato una sola volta per render e riutilizzato (stepper + stato disabled).
  const effectiveQuantity = getEffectiveQuantity();

  const adjustQuantity = (delta: number) => {
    const next = Math.max(1, effectiveQuantity + delta);
    setQuantityInput(null);
    if (next !== quantity) {
      onUpdate(item.id, { quantity: next });
    }
  };

  return (
    <div
      ref={rowRef}
      onDragOver={reorderEnabled ? onDragOver : undefined}
      onDragLeave={reorderEnabled ? onDragLeave : undefined}
      onDrop={reorderEnabled ? onDrop : undefined}
      className={`flex ${readOnly ? 'overflow-visible' : 'overflow-hidden'} rounded-xl border transition-all duration-500 group relative cursor-pointer ${
        isDragTarget
          ? 'border-sky-400/60 bg-sky-500/10 ring-1 ring-sky-400/30'
          : showModifiedHighlight
            ? 'bg-emerald-400/20 border-emerald-400/30'
            : isSelected
              ? 'bg-indigo-500/10 border-indigo-500/50 shadow-lg shadow-indigo-500/10'
              : item.is_ai_suggestion
                ? 'bg-amber-500/5 border-amber-500/20 shadow-lg shadow-amber-500/5'
                : item.is_checked
                  ? 'bg-emerald-500/[0.03] border-emerald-500/15'
                  : 'bg-slate-800/40 border-white/5 hover:border-white/10 hover:bg-slate-800/60'
      } ${isPressingGrip ? 'ring-2 ring-indigo-400/50 bg-slate-800/70 shadow-lg shadow-indigo-500/10' : ''} ${isDragging ? 'opacity-50' : ''}`}
    >
      <button
        type="button"
        aria-label={isSelected ? 'Deseleziona oggetto' : 'Seleziona oggetto'}
        onClick={onSelect}
        className="absolute inset-0 z-0 cursor-pointer border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 focus-visible:ring-inset"
      />

      {((!readOnly && reorderEnabled) || item.is_ai_suggestion) && (
        <div className="relative z-[1] pointer-events-none shrink-0 self-stretch w-8 rounded-l-xl bg-slate-950/60 border-r border-white/[0.06]">
          {!readOnly && reorderEnabled && (
            <button
              type="button"
              draggable
              onPointerDown={() => setIsPressingGrip(true)}
              onPointerUp={() => setIsPressingGrip(false)}
              onPointerCancel={() => setIsPressingGrip(false)}
              onPointerLeave={() => setIsPressingGrip(false)}
              onDragStart={(e) => {
                e.stopPropagation();
                // L'intera riga diventa l'anteprima di trascinamento (non solo il grip): così
                // si vede chiaramente quale oggetto si sta spostando. Il cursore resta agganciato
                // al punto in cui si è iniziato a trascinare.
                if (rowRef.current) {
                  const rect = rowRef.current.getBoundingClientRect();
                  e.dataTransfer.setDragImage(
                    rowRef.current,
                    e.clientX - rect.left,
                    e.clientY - rect.top,
                  );
                }
                setIsDragging(true);
                onDragStart?.(e);
              }}
              onDragEnd={(e) => {
                e.stopPropagation();
                setIsPressingGrip(false);
                setIsDragging(false);
                onDragEnd?.();
              }}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto w-full h-full flex items-center justify-center text-slate-600 hover:text-slate-400 hover:bg-slate-950/80 cursor-grab active:cursor-grabbing touch-manipulation transition-colors"
              aria-label="Riordina oggetto"
              title="Trascina per riordinare"
            >
              <GripVertical className="w-[15px] h-[15px]" />
            </button>
          )}
          {item.is_ai_suggestion && (
            <span
              className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 flex items-center justify-center"
              title="Suggerimento AI"
            >
              <Sparkles className="w-2.5 h-2.5 text-amber-500 animate-pulse" aria-hidden="true" />
              <span className="sr-only">Suggerimento AI</span>
            </span>
          )}
        </div>
      )}

      <div className="relative z-[1] pointer-events-none flex items-center gap-1.5 sm:gap-3 px-2 sm:px-3 py-1.5 lg:py-2.5 flex-1 min-w-0 min-h-[4rem] lg:min-h-0">
        {readOnly ? (
          <span className="pointer-events-auto relative group/checkbox shrink-0 flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 md:min-w-[32px] md:min-h-[32px] md:w-8 md:h-8 rounded-lg touch-manipulation cursor-not-allowed">
            <button
              type="button"
              role="checkbox"
              onClick={(e) => e.stopPropagation()}
              disabled
              aria-checked={!!item.is_checked}
              aria-label={`${item.is_checked ? 'Deseleziona oggetto' : 'Seleziona oggetto'} — Non disponibile in sola lettura`}
              className="flex items-center justify-center w-full h-full rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span
                className={`flex items-center justify-center w-5 h-5 rounded-md border transition-all shadow-sm ${
                  item.is_checked
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'bg-slate-900 border-slate-700'
                }`}
              >
                {item.is_checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </span>
            </button>
            <span
              role="tooltip"
              className="pointer-events-none absolute top-[calc(100%+4px)] left-1/2 -translate-x-1/2 px-2 py-1 rounded-md bg-slate-950 border border-white/10 text-[10px] font-medium text-slate-200 whitespace-nowrap opacity-0 group-hover/checkbox:opacity-100 group-focus-within/checkbox:opacity-100 transition-opacity duration-100 z-local-overlay shadow-lg"
            >
              Non disponibile in sola lettura
            </span>
          </span>
        ) : (
          <button
            type="button"
            role="checkbox"
            onClick={(e) => {
              e.stopPropagation();
              onUpdate(item.id, { is_checked: !item.is_checked });
            }}
            aria-checked={!!item.is_checked}
            aria-label={item.is_checked ? 'Deseleziona oggetto' : 'Seleziona oggetto'}
            className="pointer-events-auto shrink-0 flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 md:min-w-[32px] md:min-h-[32px] md:w-8 md:h-8 rounded-lg touch-manipulation"
          >
            <span
              className={`flex items-center justify-center w-5 h-5 rounded-md border transition-all shadow-sm group-hover:scale-105 active:scale-95 ${
                item.is_checked
                  ? 'bg-emerald-500 border-emerald-500 text-white'
                  : 'bg-slate-900 border-slate-700 group-hover:border-indigo-500'
              }`}
            >
              {item.is_checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
            </span>
          </button>
        )}

        {/* NOME CENTRATO: occupa lo spazio centrale disponibile tra checkbox/fascia sinistra e controlli destri */}
        <div className="flex-1 min-w-0 flex items-center justify-center">
          <span
            className={`min-w-0 max-w-full text-base font-medium transition-colors flex items-center justify-center ${
              item.is_checked ? 'text-slate-400' : 'text-slate-200'
            }`}
          >
            <span className="truncate text-center">{item.name}</span>
          </span>
        </div>

        {override && (
          <a
            href={(() => {
              const pid = override.product_id || '';
              if (pid.startsWith('search:')) {
                const keyword = pid.replace('search:', '');
                return onLinkBuildSearch?.(keyword) || '#';
              }
              return onLinkBuildSearch?.(pid) || '#';
            })()}
            target="_blank"
            rel="noopener noreferrer"
            className="pointer-events-auto shrink-0 transition-all hover:-translate-y-0.5 px-3 py-1.5 bg-white rounded-xl border border-slate-200 shadow-md shadow-black/10 flex items-center justify-center hover:shadow-lg active:scale-95"
            onClick={(e) => {
              e.stopPropagation();
              affiliateTrackingService.trackClickOut({
                partnerId: 'amazon',
                sourceType: 'suitcase',
                category: item.category || 'gear',
                productId: override.product_id || undefined,
                searchQuery: override.product_id?.startsWith('search:')
                  ? override.product_id.replace('search:', '')
                  : undefined,
              });
            }}
          >
            <img
              src="/assets/logos/amazon_logo.svg"
              alt="Amazon"
              className="h-3.5 object-contain"
            />
          </a>
        )}

        {!readOnly &&
          item.is_ai_suggestion &&
          moveTargets &&
          moveTargets.length > 0 &&
          onMoveToCategory && (
            <div className="pointer-events-auto">
              <MoveItemCategoryPopover targets={moveTargets} onSelect={onMoveToCategory} />
            </div>
          )}

        {!readOnly &&
          (item.is_ai_suggestion ? (
            <div className="flex items-center gap-0.5 md:gap-1.5 px-0.5 md:px-1 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate(item.id, { is_ai_suggestion: false, accepted_from_ai: true });
                }}
                className="pointer-events-auto group/accept inline-flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 md:min-w-0 md:min-h-0 md:w-auto md:h-auto rounded-lg touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                title="Accetta Suggerimento"
                aria-label="Accetta suggerimento AI"
              >
                <span className="inline-flex items-center justify-center w-8 h-8 md:w-auto md:h-auto md:p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 group-hover/accept:bg-emerald-500 group-hover/accept:text-white transition-all shadow-sm border border-emerald-500/20">
                  <Check className="w-3.5 h-3.5 md:w-4 md:h-4 stroke-[3]" />
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(item.id);
                }}
                className="pointer-events-auto group/reject inline-flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 md:min-w-0 md:min-h-0 md:w-auto md:h-auto rounded-lg touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/70"
                title="Rifiuta Suggerimento"
                aria-label="Rifiuta suggerimento AI"
              >
                <span className="inline-flex items-center justify-center w-8 h-8 md:w-auto md:h-auto md:p-1.5 rounded-lg bg-red-500/10 text-red-400 group-hover/reject:bg-red-500 group-hover/reject:text-white transition-all shadow-sm border border-red-500/20">
                  <X className="w-3.5 h-3.5 md:w-4 md:h-4 stroke-[3]" />
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 empty:hidden mr-1.5 lg:mr-0">
              <div
                className="pointer-events-auto flex flex-row items-stretch shrink-0 rounded-lg border border-white/10 bg-slate-900/60 overflow-hidden"
                role="group"
                aria-label="Quantità"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={quantityInput ?? String(quantity)}
                  onChange={(e) => setQuantityInput(sanitizeQuantityDigits(e.target.value))}
                  onBlur={() => commitQuantity(quantityInput ?? String(quantity))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-8 lg:w-7 h-14 lg:h-[30px] bg-transparent border-r border-y-0 border-l-0 border-white/10 text-center text-sm font-semibold text-slate-200 focus:outline-none focus:bg-white/5"
                  aria-label="Quantità oggetto"
                />
                <div className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => adjustQuantity(1)}
                    className="flex items-center justify-center w-8 h-7 lg:w-6 lg:h-[15px] border-b border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all touch-manipulation"
                    aria-label="Aumenta quantità"
                  >
                    <Plus className="w-3.5 h-3.5 lg:w-2.5 lg:h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustQuantity(-1)}
                    disabled={effectiveQuantity <= 1}
                    className="flex items-center justify-center w-8 h-7 lg:w-6 lg:h-[15px] text-slate-400 hover:text-white hover:bg-white/10 transition-all disabled:opacity-30 disabled:cursor-not-allowed touch-manipulation"
                    aria-label="Diminuisci quantità"
                  >
                    <Minus className="w-3.5 h-3.5 lg:w-2.5 lg:h-2.5" />
                  </button>
                </div>
              </div>
              {moveTargets && moveTargets.length > 0 && onMoveToCategory && (
                <div className="pointer-events-auto">
                  <MoveItemCategoryPopover targets={moveTargets} onSelect={onMoveToCategory} />
                </div>
              )}
              {/* Cestino solo desktop (>= lg): su mobile/tablet si elimina con lo swipe della riga */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(item.id);
                }}
                className="pointer-events-auto shrink-0 hidden lg:flex items-center justify-center min-w-[36px] min-h-[36px] w-9 h-9 md:w-8 md:h-8 p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 transition-all touch-manipulation"
                title="Rimuovi"
                aria-label="Rimuovi oggetto"
              >
                <MinusCircle className="w-4 h-4" />
              </button>
            </div>
          ))}
      </div>
    </div>
  );
};
