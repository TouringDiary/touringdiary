import {
  CheckSquare,
  Eye,
  EyeOff,
  FolderPlus,
  ListRestart,
  MinusCircle,
  Trash2,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DraggableSlider, type DraggableSliderHandle } from '@/components/common/DraggableSlider';
import { CountBadge } from '@/components/ui/CountBadge';
import { DESKTOP_MIN_QUERY } from '@/constants/breakpoints';
import {
  buildDisplayCategories,
  enableOptionalSystemCategory,
  getAvailableOptionalCategories,
  getRestorableHiddenCategories,
  mergeTemplateWithOverlay,
  resolveCategorySetup,
  setCategoryEnabled,
} from '@/domain/packing/categorySetup';
import {
  ADDITIONAL_CATEGORY_NAMES,
  normalizeCategoryName,
} from '@/domain/packing/packingCategories';
import { useHiddenCategories } from '@/hooks/suitcase/useHiddenCategories';
import {
  composeTdTemplateItemsAsync,
  ensureTdTemplateCategorySetup,
} from '@/services/suitcase/packingCompositionService';
import type { CategorySetupMap } from '@/types/packingCatalog';
import type { Suitcase, SuitcaseItem } from '@/types/suitcase';
import { isTdTemplate } from '@/utils/suitcaseDomain';
import { CategoryMobileDialog } from './CategoryMobileDialog';
import { HiddenCategoriesPanel } from './HiddenCategoriesPanel';
import { OptionalCategoriesPanel } from './OptionalCategoriesPanel';
import { getSuitcaseItemProgress, ItemCategoryIcon, TemplateCategoryIcon } from './SuitcaseUtils';

function clampCarouselProgress(scrollLeft: number, maxScroll: number): number {
  if (!Number.isFinite(scrollLeft) || !Number.isFinite(maxScroll) || maxScroll <= 0) return 0;
  return Math.min(1, Math.max(0, scrollLeft / maxScroll));
}

interface TemplatePreviewProps {
  template: Suitcase | null;
  sourceTab?: 'trip' | 'saved' | 'default';
  onAddCategory?: (id: string) => void;
  onDeleteCategory?: (category: { id: string; name: string; source: string }) => void;
  onUpdateSuitcaseLocal?: (id: string, updates: Partial<Suitcase>) => void;
  readOnly?: boolean;
  categorySetupOverlay?: CategorySetupMap;
  onCategorySetupOverlayChange?: (updater: (prev: CategorySetupMap) => CategorySetupMap) => void;
  /**
   * Riporta al parent lo stato del carosello categorie (avanzamento scroll + numero di tile) così
   * che il `CarouselPositionIndicator` possa essere renderizzato nell'intestazione del box padre.
   * La fonte di verità resta `categoryCarouselProgress` qui dentro: questo è solo un report in sola
   * lettura, nessuna logica del carosello viene spostata o duplicata.
   */
  onCarouselStateChange?: (state: { progress: number; count: number }) => void;
}

const PREVIEW_LABELS: Record<'trip' | 'saved' | 'default', string> = {
  default: "TEMPLATE PRONTO ALL'USO",
  saved: 'VALIGIA SALVATA',
  trip: 'VALIGIA ASSOCIATA AL DIARIO DI VIAGGIO',
};

export const TemplatePreview: React.FC<TemplatePreviewProps> = ({
  template,
  sourceTab = 'default',
  onAddCategory,
  onDeleteCategory,
  onUpdateSuitcaseLocal,
  readOnly: readOnlyProp,
  categorySetupOverlay,
  onCategorySetupOverlayChange,
  onCarouselStateChange,
}) => {
  const isTd = template ? isTdTemplate(template) : false;
  const isReadOnly = readOnlyProp ?? isTd;
  const useOverlayMode = isTd && !!onCategorySetupOverlayChange;
  const overlayEditsAllowed = useOverlayMode && readOnlyProp !== true;

  const resolvedBaseTemplate = useMemo(() => {
    if (!template) return null;
    return isTd ? ensureTdTemplateCategorySetup(template) : template;
  }, [template, isTd]);

  const editableTemplate = useMemo(
    () =>
      resolvedBaseTemplate
        ? mergeTemplateWithOverlay(resolvedBaseTemplate, categorySetupOverlay)
        : null,
    [resolvedBaseTemplate, categorySetupOverlay],
  );

  const { toggleCategory, showAll, isHidden, activateOptionalCategory } = useHiddenCategories(
    useOverlayMode ? undefined : template?.id,
    useOverlayMode ? undefined : (editableTemplate ?? undefined),
    (patch) => {
      if (template?.id && onUpdateSuitcaseLocal) {
        onUpdateSuitcaseLocal(template.id, {
          ui_state: {
            ...template.ui_state,
            category_setup: patch.category_setup,
            hidden_category_ids: patch.hidden_category_ids,
            dismissed_category_ids: patch.dismissed_category_ids,
            category_display_order: patch.category_display_order,
          },
        });
      }
    },
  );

  const [displayItems, setDisplayItems] = useState<SuitcaseItem[]>([]);
  const [optionalPopoverOpen, setOptionalPopoverOpen] = useState(false);
  const [hiddenPopoverOpen, setHiddenPopoverOpen] = useState(false);
  const [carouselScroll, setCarouselScroll] = useState<{ key: string; progress: number }>({
    key: '',
    progress: 0,
  });
  const [carouselVisible, setCarouselVisible] = useState(false);

  useEffect(() => {
    if (!editableTemplate) {
      setDisplayItems([]);
      return;
    }

    if (!isTd) {
      setDisplayItems(editableTemplate.suitcase_items ?? []);
      return;
    }

    let cancelled = false;
    setDisplayItems([]);

    void composeTdTemplateItemsAsync(editableTemplate, {
      categorySetup: resolveCategorySetup(editableTemplate),
    })
      .then((items) => {
        if (!cancelled) {
          setDisplayItems(items);
        }
      })
      .catch((error: unknown) => {
        console.error('[TemplatePreview] composeTdTemplateItemsAsync failed:', error);
        if (!cancelled) {
          setDisplayItems([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [editableTemplate, isTd]);

  const overlayIsHidden = useCallback(
    (categoryId: string): boolean => {
      if (!editableTemplate) return false;
      const setup = resolveCategorySetup(editableTemplate);
      if (setup[categoryId]?.enabled === false) return true;
      return (editableTemplate.ui_state?.hidden_category_ids ?? []).includes(categoryId);
    },
    [editableTemplate],
  );

  const resolvedIsHidden = useOverlayMode ? overlayIsHidden : isHidden;

  const categoryCounts = useMemo(() => {
    return displayItems.reduce((acc: Record<string, number>, item) => {
      const cat = normalizeCategoryName(item.category);
      acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    }, {});
  }, [displayItems]);

  const allCategories = useMemo(() => {
    if (!editableTemplate) return [];
    return buildDisplayCategories(editableTemplate);
  }, [editableTemplate]);

  const visibleCategories = useMemo(() => {
    return allCategories.filter((cat) => cat.source === 'system' || !resolvedIsHidden(cat.id));
  }, [allCategories, resolvedIsHidden]);

  const visibleCategoryCarouselKey = useMemo(
    () => visibleCategories.map((cat) => cat.id).join('\0'),
    [visibleCategories],
  );
  const carouselResetKey = `${template?.id ?? ''}\0${visibleCategoryCarouselKey}`;
  const categoryCarouselProgress =
    carouselScroll.key === carouselResetKey ? carouselScroll.progress : 0;
  const categoryCarouselRef = useRef<DraggableSliderHandle>(null);
  const appliedCarouselKeyRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (appliedCarouselKeyRef.current === carouselResetKey) return;
    const handle = categoryCarouselRef.current;
    const root = handle?.getRootElement();
    if (!root || !handle) return;
    handle.setScrollLeft(0);
    appliedCarouselKeyRef.current = carouselResetKey;
    const applied = handle.getScrollLeft();
    const maxScroll = root.scrollWidth - root.clientWidth;
    const progress = clampCarouselProgress(applied, maxScroll);
    const visible = root.getClientRects().length > 0;
    setCarouselVisible((prev) => (prev === visible ? prev : visible));
    setCarouselScroll((prev) =>
      prev.key === carouselResetKey && prev.progress === progress
        ? prev
        : { key: carouselResetKey, progress },
    );
  }, [carouselResetKey]);

  useEffect(() => {
    const root = categoryCarouselRef.current?.getRootElement();
    if (!root) return;
    const syncProgress = () => {
      const liveRoot = categoryCarouselRef.current?.getRootElement();
      if (!liveRoot) return;
      if (appliedCarouselKeyRef.current !== carouselResetKey) {
        categoryCarouselRef.current?.setScrollLeft(0);
        appliedCarouselKeyRef.current = carouselResetKey;
      }
      const applied = categoryCarouselRef.current?.getScrollLeft() ?? liveRoot.scrollLeft;
      const maxScroll = liveRoot.scrollWidth - liveRoot.clientWidth;
      const progress = clampCarouselProgress(applied, maxScroll);
      const visible = liveRoot.getClientRects().length > 0;
      setCarouselVisible((prev) => (prev === visible ? prev : visible));
      setCarouselScroll((prev) =>
        prev.key === carouselResetKey && prev.progress === progress
          ? prev
          : { key: carouselResetKey, progress },
      );
    };
    syncProgress();
    const observer = new ResizeObserver(syncProgress);
    observer.observe(root);
    const visibilityObserver = new IntersectionObserver(syncProgress);
    visibilityObserver.observe(root);
    const media = window.matchMedia(DESKTOP_MIN_QUERY);
    media.addEventListener('change', syncProgress);
    return () => {
      observer.disconnect();
      visibilityObserver.disconnect();
      media.removeEventListener('change', syncProgress);
    };
  }, [carouselResetKey]);

  const hiddenCategories = useMemo(() => {
    if (!editableTemplate) return [];
    return getRestorableHiddenCategories(editableTemplate, resolvedIsHidden);
  }, [editableTemplate, resolvedIsHidden]);

  const availableOptionalCategories = useMemo(() => {
    if (!editableTemplate) return [];
    return getAvailableOptionalCategories(editableTemplate);
  }, [editableTemplate]);

  const progress = useMemo(() => getSuitcaseItemProgress(displayItems), [displayItems]);

  const handleActivateOptional = (categoryId: string) => {
    if (readOnlyProp === true) return;
    if (overlayEditsAllowed && resolvedBaseTemplate && onCategorySetupOverlayChange) {
      onCategorySetupOverlayChange((prevOverlay) => {
        const base = resolveCategorySetup(resolvedBaseTemplate);
        const next = enableOptionalSystemCategory({ ...base, ...prevOverlay }, categoryId);
        return {
          ...prevOverlay,
          [categoryId]: next[categoryId],
        };
      });
      return;
    }

    if (isReadOnly) return;
    activateOptionalCategory(categoryId);
  };

  const handleRestoreHiddenCategory = (categoryId: string) => {
    if (readOnlyProp === true) return;
    if (overlayEditsAllowed && resolvedBaseTemplate && onCategorySetupOverlayChange) {
      onCategorySetupOverlayChange((prevOverlay) => {
        const merged = { ...resolveCategorySetup(resolvedBaseTemplate), ...prevOverlay };
        if (merged[categoryId]?.enabled !== false) return prevOverlay;
        const next = setCategoryEnabled(merged, categoryId, true);
        return { ...prevOverlay, [categoryId]: next[categoryId] };
      });
      return;
    }

    if (!isReadOnly) toggleCategory(categoryId);
  };

  const handleShowAllHidden = () => {
    if (readOnlyProp === true) return;
    if (overlayEditsAllowed && resolvedBaseTemplate && onCategorySetupOverlayChange) {
      onCategorySetupOverlayChange((prevOverlay) => {
        let merged = { ...resolveCategorySetup(resolvedBaseTemplate), ...prevOverlay };
        const nextOverlay = { ...prevOverlay };
        for (const categoryId of Object.keys(merged)) {
          if (merged[categoryId]?.enabled === false) {
            merged = setCategoryEnabled(merged, categoryId, true);
            nextOverlay[categoryId] = merged[categoryId];
          }
        }
        return nextOverlay;
      });
      return;
    }

    if (!isReadOnly) showAll();
  };

  const handleDeactivateOptional = (categoryId: string) => {
    if (!overlayEditsAllowed || !resolvedBaseTemplate || !onCategorySetupOverlayChange) return;
    onCategorySetupOverlayChange((prevOverlay) => {
      const base = resolveCategorySetup(resolvedBaseTemplate);
      const next = setCategoryEnabled({ ...base, ...prevOverlay }, categoryId, false);
      return {
        ...prevOverlay,
        [categoryId]: next[categoryId],
      };
    });
  };

  const isActiveOptionalCategory = (categoryId: string, categoryName: string): boolean => {
    if (!editableTemplate) return false;
    if (!(ADDITIONAL_CATEGORY_NAMES as readonly string[]).includes(categoryName)) {
      return false;
    }
    const setup = resolveCategorySetup(editableTemplate);
    return setup[categoryId]?.enabled !== false;
  };

  const previewSectionsReadOnly = readOnlyProp === true || (isReadOnly && !useOverlayMode);
  const showCategoryDelete = !!onDeleteCategory && sourceTab !== 'default' && !isTd;

  const handleCategoryCarouselScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const el = event.currentTarget;
      const maxScroll = el.scrollWidth - el.clientWidth;
      const progress = clampCarouselProgress(el.scrollLeft, maxScroll);
      setCarouselScroll({ key: carouselResetKey, progress });
    },
    [carouselResetKey],
  );

  // Report solo dopo la misura del reset, e solo se il carosello è visibile.
  // Un'istanza nascosta (display:none) non deve sovrascrivere l'indicatore di quella visibile.
  useEffect(() => {
    if (!carouselVisible || carouselScroll.key !== carouselResetKey) return;
    const root = categoryCarouselRef.current?.getRootElement();
    if (!root || root.getClientRects().length === 0) return;
    onCarouselStateChange?.({
      progress: categoryCarouselProgress,
      count: visibleCategories.length,
    });
  }, [
    carouselVisible,
    carouselScroll.key,
    carouselResetKey,
    categoryCarouselProgress,
    visibleCategories.length,
    onCarouselStateChange,
  ]);

  if (!template || !editableTemplate) {
    return (
      <div className="flex items-center justify-center text-slate-600 text-xs italic rounded-xl border border-dashed border-slate-800 p-6 text-center h-full">
        Scegli un template per visualizzare la preview
      </div>
    );
  }

  const renderCategoryTile = (cat: (typeof visibleCategories)[number]) => {
    const count = categoryCounts[normalizeCategoryName(cat.name)] || 0;
    const showDeactivateOptional =
      overlayEditsAllowed && isActiveOptionalCategory(cat.id, cat.name);

    return (
      <div
        className={`group relative flex flex-col items-center justify-center gap-1.5 p-2 rounded-2xl border border-white/5 bg-slate-800/20 transition-all max-lg:gap-0.5 max-lg:p-1.5 max-lg:rounded-xl max-lg:shrink-0 max-lg:w-[4.25rem] ${count === 0 ? 'opacity-30' : 'opacity-100'}`}
      >
        {showDeactivateOptional && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleDeactivateOptional(cat.id);
            }}
            className="absolute top-1 right-1 flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900/60 text-slate-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:text-emerald-300 transition-all z-local-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 lg:top-2 lg:right-2 lg:h-8 lg:w-8"
            title={`Disattiva ${cat.name}`}
            aria-label={`Disattiva ${cat.name}`}
          >
            <MinusCircle className="w-4 h-4" />
          </button>
        )}

        {!useOverlayMode && (
          <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-all z-local-overlay lg:top-2 lg:right-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isReadOnly) return;
                toggleCategory(cat.id);
              }}
              disabled={isReadOnly}
              className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900/70 text-amber-400 hover:text-amber-300 hover:bg-amber-500/15 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:text-amber-400 disabled:hover:bg-slate-900/70 lg:h-8 lg:w-8"
              title={isReadOnly ? 'Non disponibile in sola lettura' : 'Nascondi categoria'}
              aria-label={isReadOnly ? 'Non disponibile in sola lettura' : 'Nascondi categoria'}
            >
              <Eye className="w-4 h-4" aria-hidden />
            </button>
            {showCategoryDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isReadOnly) return;
                  onDeleteCategory?.({
                    id: cat.id,
                    name: cat.name,
                    source: cat.source,
                  });
                }}
                disabled={isReadOnly}
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900/60 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-slate-900/60 disabled:hover:text-slate-400 lg:h-8 lg:w-8"
                title="Elimina categoria"
                aria-label={`Elimina categoria ${cat.name}`}
              >
                <Trash2 className="w-4 h-4 text-red-500" />
              </button>
            )}
          </div>
        )}

        <div className="relative">
          <div className="w-12 h-12 2xl:w-14 2xl:h-14 rounded-2xl flex items-center justify-center bg-slate-800/40 text-slate-400 lg:group-hover:text-indigo-400 transition-colors overflow-hidden max-lg:w-9 max-lg:h-9 max-lg:rounded-xl">
            <ItemCategoryIcon
              category={cat.name}
              iconKey={cat.icon_key ?? undefined}
              className="text-[22px] 2xl:text-[26px] leading-none max-lg:text-base"
            />
          </div>
          {count > 0 && (
            <>
              <CountBadge
                count={count}
                size="xs"
                variant="indigo-light"
                position="overlay-corner"
                className="animate-in zoom-in duration-300 lg:hidden"
                aria-hidden
              />
              <div className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-400 hidden lg:flex items-center justify-center text-[12px] font-bold text-white ring-1 ring-slate-900 shadow-lg animate-in zoom-in duration-300 leading-none">
                {count}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-col items-center">
          <span className="text-[7px] 2xl:text-[9px] text-slate-500 uppercase tracking-widest font-black text-center line-clamp-1 px-1 max-lg:text-[6px] max-lg:tracking-wider max-lg:line-clamp-2 max-lg:px-0.5 max-lg:leading-tight">
            {cat.name}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-700/50 bg-slate-900/40 p-4 flex flex-col gap-3 min-h-0 h-full max-lg:h-auto max-lg:p-2 max-lg:gap-2 max-lg:static">
      <div className="flex items-start gap-3 pb-3 border-b border-slate-800 shrink-0 max-lg:gap-2 max-lg:pb-1.5">
        <div className="p-2 rounded-xl bg-slate-800/50 flex items-center justify-center w-11 h-11 text-xl shrink-0 max-lg:p-1.5 max-lg:rounded-lg max-lg:w-8 max-lg:h-8 max-lg:text-base">
          <TemplateCategoryIcon template={template} />
        </div>
        <div className="min-w-0 max-lg:flex-1">
          <div className="text-[13.5px] font-bold text-white leading-tight truncate max-lg:text-[11px]">
            {template.title.replace(/^Template\s+/i, '')}
          </div>
          <div className="text-[9px] xl:text-[11px] text-slate-300 font-bold uppercase tracking-widest mt-0.5 max-lg:text-[8px] max-lg:line-clamp-1">
            {PREVIEW_LABELS[sourceTab]}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 max-lg:gap-1">
            <CheckSquare
              className={`w-3 h-3 shrink-0 max-lg:w-2.5 max-lg:h-2.5 ${progress.percentage === 100 ? 'text-emerald-500' : 'text-indigo-400'}`}
            />
            <span className="text-[9px] xl:text-[11px] text-indigo-400 font-black uppercase tracking-wider tabular-nums max-lg:text-[8px]">
              {progress.checked}/{progress.total} <span className="opacity-40 mx-0.5">•</span>{' '}
              {progress.percentage}%
            </span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5 shrink-0 max-lg:gap-1">
          {onAddCategory && !useOverlayMode && (
            <button
              type="button"
              onClick={() => !isReadOnly && onAddCategory(template.id)}
              disabled={isReadOnly}
              className="hidden lg:flex w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 hover:bg-indigo-500/20 hover:border-indigo-500/40 items-center justify-center shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-500/10 disabled:hover:border-indigo-500/20"
              title={isReadOnly ? 'Non disponibile per i template TD' : 'Crea categoria'}
            >
              <FolderPlus className="w-7 h-7 text-emerald-500" />
            </button>
          )}

          <div className="lg:hidden flex items-end gap-1 shrink-0">
            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                onClick={() => setOptionalPopoverOpen((open) => !open)}
                aria-expanded={optionalPopoverOpen}
                aria-haspopup="dialog"
                aria-label="Categorie disponibili"
                className="relative h-11 w-11 rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/40 flex items-center justify-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
              >
                <ListRestart className="w-3.5 h-3.5" />
                {availableOptionalCategories.length > 0 && (
                  <CountBadge
                    count={availableOptionalCategories.length}
                    size="xs"
                    variant="indigo-light"
                    position="overlay-corner"
                    className="scale-90"
                    aria-hidden
                  />
                )}
              </button>
              <span className="text-[6px] font-black uppercase tracking-wider text-emerald-400 leading-none">
                Disponibili
              </span>
            </div>
            <CategoryMobileDialog
              isOpen={optionalPopoverOpen}
              onClose={() => setOptionalPopoverOpen(false)}
            >
              <OptionalCategoriesPanel
                categories={availableOptionalCategories}
                onActivate={(categoryId) => {
                  handleActivateOptional(categoryId);
                  setOptionalPopoverOpen(false);
                }}
                readOnly={previewSectionsReadOnly}
              />
            </CategoryMobileDialog>

            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                onClick={() => setHiddenPopoverOpen((open) => !open)}
                aria-expanded={hiddenPopoverOpen}
                aria-haspopup="dialog"
                aria-label="Categorie nascoste"
                className="relative h-11 w-11 rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/40 flex items-center justify-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
              >
                <EyeOff className="w-3 h-3" />
                {hiddenCategories.length > 0 && (
                  <CountBadge
                    count={hiddenCategories.length}
                    size="xs"
                    variant="amber"
                    position="overlay-corner"
                    className="scale-90"
                    aria-hidden
                  />
                )}
              </button>
              <span className="text-[6px] font-black uppercase tracking-wider text-amber-400 leading-none">
                Nascoste
              </span>
            </div>
            <CategoryMobileDialog
              isOpen={hiddenPopoverOpen}
              onClose={() => setHiddenPopoverOpen(false)}
            >
              <HiddenCategoriesPanel
                categories={hiddenCategories}
                onRestore={(categoryId) => {
                  handleRestoreHiddenCategory(categoryId);
                  setHiddenPopoverOpen(false);
                }}
                onRestoreAll={() => {
                  handleShowAllHidden();
                  setHiddenPopoverOpen(false);
                }}
                readOnly={previewSectionsReadOnly}
              />
            </CategoryMobileDialog>

            {onAddCategory && !useOverlayMode && (
              <div className="flex flex-col items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => !isReadOnly && onAddCategory(template.id)}
                  disabled={isReadOnly}
                  aria-label="Crea categoria"
                  className="h-11 w-11 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 hover:bg-indigo-500/20 hover:border-indigo-500/40 flex items-center justify-center shrink-0 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-500/10 disabled:hover:border-indigo-500/20"
                  title={isReadOnly ? 'Non disponibile per i template TD' : 'Crea categoria'}
                >
                  <FolderPlus className="w-3.5 h-3.5 text-emerald-500" />
                </button>
                <span className="text-[6px] font-black uppercase tracking-wider text-indigo-400 leading-none">
                  Aggiungi
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-3 max-lg:flex-none max-lg:overflow-visible max-lg:pr-0.5 lg:overflow-y-auto lg:custom-scrollbar lg:pr-1">
        <div className="hidden lg:grid grid-cols-1 md:grid-cols-2 gap-3 shrink-0 pb-3 border-b border-white/5">
          <OptionalCategoriesPanel
            categories={availableOptionalCategories}
            onActivate={handleActivateOptional}
            readOnly={previewSectionsReadOnly}
          />
          <HiddenCategoriesPanel
            categories={hiddenCategories}
            onRestore={handleRestoreHiddenCategory}
            onRestoreAll={handleShowAllHidden}
            readOnly={previewSectionsReadOnly}
          />
        </div>

        <div className="hidden lg:grid grid-cols-3 gap-3 content-start">
          {visibleCategories.map((cat) => (
            <div key={cat.id}>{renderCategoryTile(cat)}</div>
          ))}
        </div>

        <div className="lg:hidden">
          <DraggableSlider
            ref={categoryCarouselRef}
            className="gap-2"
            onScroll={handleCategoryCarouselScroll}
          >
            {visibleCategories.map((cat) => (
              <div key={cat.id} className="snap-start shrink-0">
                {renderCategoryTile(cat)}
              </div>
            ))}
          </DraggableSlider>
        </div>
      </div>
    </div>
  );
};
