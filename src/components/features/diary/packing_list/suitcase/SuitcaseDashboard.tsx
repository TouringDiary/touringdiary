import { ArrowDownUp, ArrowRight, Check, ChevronDown, Lock } from 'lucide-react';
import React from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import { CarouselPositionIndicator } from '@/components/ui/CarouselPositionIndicator';
import { DESKTOP_MIN_QUERY } from '@/constants/breakpoints';
import type { Itinerary } from '@/types';
import type { CategorySetupMap } from '@/types/packingCatalog';
import type { ResolvedAffiliateProduct, Suitcase } from '@/types/suitcase';
import type { ToastVariant } from '@/types/toast';
import { getDraftWorkspaceKind, isTdTemplate, isUserTemplate } from '@/utils/suitcaseDomain';
import { SuitcaseToast } from '../SuitcaseFloatingPanel/components/SuitcaseToast';
import {
  getSuitcaseTabLabel,
  SUITCASE_DASHBOARD_TAB_ORDER,
  type SuitcaseSourceTab,
} from '../SuitcaseFloatingPanel/types/sourceTab';
import type { SuitcasePanelAccount } from '../SuitcaseFloatingPanel/types/suitcasePanelAccount';
import { AffiliateSuggestionBox } from './AffiliateSuggestionBox';
import { DashboardActionGroup } from './DashboardActionGroup';
import { SuitcaseCard } from './SuitcaseCard';
import { SuitcaseMobileSuggestionsDrawer } from './SuitcaseMobileSuggestionsDrawer';
import { SuitcaseOnboardingBox } from './SuitcaseOnboardingBox';
import { SuitcaseSidePanel } from './SuitcaseSidePanel';
import { SuitcaseStatusBox } from './SuitcaseStatusBox';
import {
  normalizeAllSuitcases,
  SUITCASE_COMPACT_DROPDOWN_TRIGGER_LAYOUT_CLASS,
  SUITCASE_TOOLBAR_SHELL_CLASS,
  type SuitcaseListSortMode,
  sortSuitcaseList,
} from './SuitcaseUtils';
import { getSuitcaseTabIcon } from './suitcaseDashboardPanelUi';
import { TemplatePreview } from './TemplatePreview';
import { TemplateRow } from './TemplateRow';

interface SuitcaseDashboardProps {
  // Navigation & View
  sourceTab: SuitcaseSourceTab;
  setSourceTab: (val: SuitcaseSourceTab) => void;

  // Data
  tripSuitcases: Suitcase[];
  allSuitcases: Suitcase[]; // Both templates and saved
  suggestedTemplateIds: string[];
  preferences: Record<string, { enabled: boolean; priority: number }>;

  // Interactions
  activeTabId: string | null;
  /**
   * NB semantica: identifica l'elemento SELEZIONATO per l'anteprima (preview), non un semplice
   * stato di hover. Da quando il click sulla riga seleziona la preview (e il viewer si apre solo
   * dall'icona occhio), questo id guida sia l'evidenziazione `isActive`/`isHovered` sia il
   * `previewTarget`. Nome storico mantenuto per non propagare il rename lungo tutta la catena.
   */
  hoveredItemId: string | null;
  currentUser: SuitcasePanelAccount | null;
  isCloning: boolean;

  // Callbacks
  onOpenSuitcase: (id: string) => void;
  onViewSuitcase: (id: string) => void;
  onUnlinkSuitcase: (id: string) => void;
  onDeleteSuitcase: (id: string) => void;
  /** Seleziona l'elemento per l'anteprima (preview). Nome storico: in realtà è "select". */
  onHover: (id: string | null) => void;
  onTogglePreference: (id: string, preferred: boolean) => void;
  onUseTemplate: (id: string) => void;
  templatePreviewOverlays?: Record<string, CategorySetupMap>;
  onTemplatePreviewOverlayChange?: (
    templateId: string,
    updater: (prev: CategorySetupMap) => CategorySetupMap,
  ) => void;
  onDuplicateEntity?: (id: string) => void;
  onRequestAssociate?: (id: string) => void;
  onAddCategory: (id: string) => void;
  onDeleteCategory?: (
    suitcaseId: string,
    category: { id: string; name: string; source: string },
  ) => void;
  onSaveTitle?: (id: string, title: string) => Promise<void>;
  onUpdateSuitcaseLocal?: (id: string, updates: Partial<Suitcase>) => void;

  // Actions
  isCreatingSuitcase?: boolean;
  onCreateSuitcase: () => void;
  onCreateTemplate: () => void;
  onOpenRecommendedSuitcase?: () => void;
  showRecommendedSuitcase?: boolean;
  onSaveAsTemplate?: (id: string) => void;

  // Affiliate Data
  itemMap: Record<string, ResolvedAffiliateProduct[]>;
  categoryMap: Record<string, ResolvedAffiliateProduct[]>;
  overrides: Record<string, ResolvedAffiliateProduct>;
  globalMap: ResolvedAffiliateProduct[];
  placeholders: Record<string, ResolvedAffiliateProduct[]>;
  onLinkBuild: (provider: string, url: string) => string;
  adminSuitcasePlaceholders?: Record<string, string>;
  /** True while suitcase affiliate triggers are still loading. */
  isLoadingAffiliateTriggers?: boolean;
  toast?: { visible: boolean; message: string; description?: string; variant?: ToastVariant };
  hasActiveDiary?: boolean;
  /** Diario aperto nel pannello. Il nome si mostra solo se l'identità coincide con i collegamenti verificati. */
  itinerary?: Itinerary | null;
  itineraryId?: string | null;
  isDiaryAssociable?: boolean;
  hasSavedSuitcases?: boolean;
  hasSuitcaseLinkedToDiary?: boolean;
  savedSuitcases: Suitcase[];
  linkedSuitcaseIds: string[] | null;
  onLinkSuitcase: (id: string) => void;
  guestSuitcase?: Suitcase | null;
  onContinueGuestSuitcase?: () => void;
  isLoadingGlobalTemplates?: boolean;
  globalTemplatesFetchError?: string | null;
  isGuest?: boolean;
  onLogin?: () => void;
}

const BASE_LIST_SORT_OPTIONS: { value: SuitcaseListSortMode; label: string }[] = [
  { value: 'updated_at', label: 'Data modifica' },
  { value: 'created_at', label: 'Data creazione' },
  { value: 'title', label: 'Alfabetico' },
];

const TEMPLATE_FAVORITES_SORT_OPTION = {
  value: 'favorites' as const,
  label: 'Preferiti',
};

type TemplateSourceFilter = 'all' | 'td' | 'user';

const TEMPLATE_SOURCE_FILTER_OPTIONS: { value: TemplateSourceFilter; label: string }[] = [
  { value: 'all', label: 'ALL' },
  { value: 'td', label: 'TD' },
  { value: 'user', label: 'USER' },
];

const CHOICE_MENU_PANEL_CLASS =
  'min-w-[11.5rem] rounded-xl border border-white/10 bg-slate-950/98 backdrop-blur-md shadow-2xl shadow-black/40 py-1.5 overflow-hidden pointer-events-auto';

const CHOICE_MENU_TRIGGER_CLASS = `${SUITCASE_COMPACT_DROPDOWN_TRIGGER_LAYOUT_CLASS} max-lg:min-h-11 gap-2 px-3 rounded-lg border border-white/10 bg-slate-900/60 text-slate-300 hover:bg-slate-800 hover:text-white transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40`;

/**
 * Menu a scelta singola (menuitemradio): frecce, Home/End, Invio e Spazio.
 * AnchoredPopover chiude con Esc e con il click esterno, ma onClose non distingue i due casi.
 * Il pointerdown in capture sulla window, registrato prima del listener sul document del popover,
 * segna il click esterno: in quel caso il focus non torna sul trigger. Esc lo ripristina.
 * Tab e Shift+Tab escono dal menu e seguono l'ordine naturale del documento.
 * Se il focus torna sul trigger, il menu si chiude senza spostare di nuovo il focus.
 */
function useSingleChoiceMenu<T extends string>(
  options: readonly { value: T; label: string }[],
  value: T,
  onChange: (next: T) => void,
) {
  const [isOpen, setIsOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const itemRefCallbacks = React.useRef(
    new Map<number, (node: HTMLButtonElement | null) => void>(),
  );
  const desiredIndexRef = React.useRef(0);
  const focusedOptionRef = React.useRef<string | null>(null);
  const focusOnItemMountRef = React.useRef(false);
  const closedByOutsidePointerRef = React.useRef(false);

  const matchedIndex = options.findIndex((option) => option.value === value);
  const selectedIndex = options.length === 0 ? -1 : matchedIndex >= 0 ? matchedIndex : 0;

  const optionIdentity = options.map((option) => option.value).join('\0');

  React.useLayoutEffect(() => {
    if (!isOpen) return;
    const values = optionIdentity === '' ? [] : optionIdentity.split('\0');
    if (values.length === 0) {
      focusOnItemMountRef.current = false;
      focusedOptionRef.current = null;
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const active = document.activeElement;
    if (active === triggerRef.current && !focusOnItemMountRef.current) {
      setIsOpen(false);
      return;
    }
    const activeIndex = itemRefs.current.findIndex((node) => node?.isConnected && node === active);
    const activeValue = activeIndex >= 0 ? values[activeIndex] : undefined;
    if (activeValue) {
      focusedOptionRef.current = activeValue;
      desiredIndexRef.current = activeIndex;
      return;
    }
    const preferredIndex = focusedOptionRef.current ? values.indexOf(focusedOptionRef.current) : -1;
    const nextIndex = preferredIndex >= 0 ? preferredIndex : 0;
    const nextValue = values[nextIndex];
    const node = itemRefs.current[nextIndex];
    if (nextValue && node?.isConnected) {
      focusedOptionRef.current = nextValue;
      desiredIndexRef.current = nextIndex;
      node.focus();
      return;
    }
    focusOnItemMountRef.current = true;
    desiredIndexRef.current = nextIndex;
    focusedOptionRef.current = nextValue ?? null;
  }, [isOpen, optionIdentity]);

  React.useEffect(() => {
    itemRefs.current.length = options.length;
    for (const index of itemRefCallbacks.current.keys()) {
      if (index >= options.length) itemRefCallbacks.current.delete(index);
    }
    if (options.length === 0) return;
    if (desiredIndexRef.current > options.length - 1) {
      desiredIndexRef.current = options.length - 1;
    }
  }, [options.length]);

  React.useEffect(() => {
    if (!isOpen) return;
    closedByOutsidePointerRef.current = false;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        closedByOutsidePointerRef.current = true;
        return;
      }
      const insideTrigger = triggerRef.current?.contains(target) ?? false;
      const insideItem = itemRefs.current.some((node) => node?.contains(target) === true);
      closedByOutsidePointerRef.current = !insideTrigger && !insideItem;
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [isOpen]);

  const closeMenu = (restoreFocus = true) => {
    focusOnItemMountRef.current = false;
    setIsOpen(false);
    if (!restoreFocus) return;
    const trigger = triggerRef.current;
    if (!trigger?.isConnected) return;
    const active = document.activeElement;
    const focusInMenu = itemRefs.current.some((node) => node != null && node === active);
    if (active === trigger || focusInMenu) {
      trigger.focus();
    }
  };

  const focusIndex = (index: number) => {
    if (options.length === 0) return;
    const next = (index + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    desiredIndexRef.current = next;
    focusedOptionRef.current = option.value;
    itemRefs.current[next]?.focus();
  };

  const openAt = (index: number) => {
    if (options.length === 0) return;
    closedByOutsidePointerRef.current = false;
    const bounded = Math.max(0, Math.min(index, options.length - 1));
    const option = options[bounded];
    if (!option) return;
    desiredIndexRef.current = bounded;
    focusedOptionRef.current = option.value;
    focusOnItemMountRef.current = true;
    setIsOpen(true);
    const node = itemRefs.current[bounded];
    if (node?.isConnected) {
      focusOnItemMountRef.current = false;
      node.focus();
    }
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openAt(selectedIndex);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'End') {
      event.preventDefault();
      openAt(options.length - 1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      openAt(0);
    }
  };

  const onItemKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusIndex(index >= last ? 0 : index + 1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusIndex(index <= 0 ? last : index - 1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusIndex(last);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const option = options[index];
      if (!option) return;
      onChange(option.value);
      closeMenu(true);
    }
  };

  const onItemBlur = (event: React.FocusEvent<HTMLButtonElement>) => {
    const next = event.relatedTarget;
    const nextIsItem =
      next instanceof Node && itemRefs.current.some((node) => node?.isConnected && node === next);
    if (nextIsItem) return;
    closeMenu(false);
  };

  const bindItemRef = (index: number) => {
    const existing = itemRefCallbacks.current.get(index);
    if (existing) return existing;
    const callback = (node: HTMLButtonElement | null) => {
      itemRefs.current[index] = node;
      if (node && focusOnItemMountRef.current && index === desiredIndexRef.current) {
        focusOnItemMountRef.current = false;
        node.focus();
      }
    };
    itemRefCallbacks.current.set(index, callback);
    return callback;
  };

  const requestClose = () => {
    const outsidePointer = closedByOutsidePointerRef.current;
    closedByOutsidePointerRef.current = false;
    closeMenu(!outsidePointer);
  };

  return {
    isOpen,
    triggerRef,
    selectedIndex,
    closeMenu,
    requestClose,
    openAt,
    onTriggerKeyDown,
    onItemKeyDown,
    onItemBlur,
    bindItemRef,
  };
}

const TemplateSourceFilterDropdown: React.FC<{
  value: TemplateSourceFilter;
  onChange: (value: TemplateSourceFilter) => void;
}> = ({ value, onChange }) => {
  const menu = useSingleChoiceMenu(TEMPLATE_SOURCE_FILTER_OPTIONS, value, onChange);
  const selectedLabel =
    TEMPLATE_SOURCE_FILTER_OPTIONS.find((option) => option.value === value)?.label ?? 'ALL';

  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        onClick={() => (menu.isOpen ? menu.closeMenu() : menu.openAt(menu.selectedIndex))}
        onKeyDown={menu.onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        aria-label="Filtra template"
        className={CHOICE_MENU_TRIGGER_CLASS}
        title="Filtra template"
      >
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-200">
          {selectedLabel}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 opacity-80 transition-transform ${menu.isOpen ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      <AnchoredPopover
        isOpen={menu.isOpen}
        onClose={menu.requestClose}
        anchorRef={menu.triggerRef}
        align="right"
        role="menu"
        aria-label="Filtra template"
        className={CHOICE_MENU_PANEL_CLASS}
      >
        {TEMPLATE_SOURCE_FILTER_OPTIONS.map((option, index) => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              ref={menu.bindItemRef(index)}
              type="button"
              role="menuitemradio"
              aria-checked={isSelected}
              tabIndex={-1}
              onClick={() => {
                onChange(option.value);
                menu.closeMenu();
              }}
              onKeyDown={(event) => menu.onItemKeyDown(event, index)}
              onBlur={menu.onItemBlur}
              className={`w-full flex min-h-11 items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 lg:min-h-0 ${
                isSelected
                  ? 'bg-indigo-500/15 text-indigo-100'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="w-4 shrink-0 flex items-center justify-center">
                {isSelected ? <Check className="w-3.5 h-3.5 text-indigo-400" aria-hidden /> : null}
              </span>
              <span className="text-[11px] md:text-xs font-bold leading-snug uppercase tracking-wide">
                {option.label}
              </span>
            </button>
          );
        })}
      </AnchoredPopover>
    </>
  );
};

const SuitcaseListSortDropdown: React.FC<{
  value: SuitcaseListSortMode;
  onChange: (value: SuitcaseListSortMode) => void;
  showFavoritesOption?: boolean;
}> = ({ value, onChange, showFavoritesOption = false }) => {
  const sortOptions = showFavoritesOption
    ? [...BASE_LIST_SORT_OPTIONS, TEMPLATE_FAVORITES_SORT_OPTION]
    : BASE_LIST_SORT_OPTIONS;
  const menu = useSingleChoiceMenu(sortOptions, value, onChange);

  return (
    <>
      <button
        ref={menu.triggerRef}
        type="button"
        onClick={() => (menu.isOpen ? menu.closeMenu() : menu.openAt(menu.selectedIndex))}
        onKeyDown={menu.onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        aria-label="Ordina lista"
        className={CHOICE_MENU_TRIGGER_CLASS}
        title="Ordina lista"
      >
        <ArrowDownUp className="w-4 h-4 shrink-0 opacity-80" aria-hidden />
        <ChevronDown
          className={`w-4 h-4 shrink-0 opacity-80 transition-transform ${menu.isOpen ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>

      <AnchoredPopover
        isOpen={menu.isOpen}
        onClose={menu.requestClose}
        anchorRef={menu.triggerRef}
        align="right"
        role="menu"
        aria-label="Ordina lista"
        className={CHOICE_MENU_PANEL_CLASS}
      >
        {sortOptions.map((option, index) => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              ref={menu.bindItemRef(index)}
              type="button"
              role="menuitemradio"
              aria-checked={isSelected}
              tabIndex={-1}
              onClick={() => {
                onChange(option.value);
                menu.closeMenu();
              }}
              onKeyDown={(event) => menu.onItemKeyDown(event, index)}
              onBlur={menu.onItemBlur}
              className={`w-full flex min-h-11 items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 lg:min-h-0 ${
                isSelected
                  ? 'bg-indigo-500/15 text-indigo-100'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="w-4 shrink-0 flex items-center justify-center">
                {isSelected ? <Check className="w-3.5 h-3.5 text-indigo-400" aria-hidden /> : null}
              </span>
              <span className="text-[11px] md:text-xs font-bold leading-snug">{option.label}</span>
            </button>
          );
        })}
      </AnchoredPopover>
    </>
  );
};

export const SuitcaseDashboard: React.FC<SuitcaseDashboardProps> = ({
  sourceTab,
  setSourceTab,
  tripSuitcases,
  allSuitcases,
  suggestedTemplateIds,
  preferences,
  activeTabId,
  hoveredItemId,
  currentUser,
  isCloning,
  onOpenSuitcase,
  onViewSuitcase,
  onUnlinkSuitcase,
  onDeleteSuitcase,
  onHover,
  onTogglePreference,
  onUseTemplate,
  templatePreviewOverlays = {},
  onTemplatePreviewOverlayChange,
  onDuplicateEntity,
  onRequestAssociate,
  onAddCategory,
  onDeleteCategory,
  onUpdateSuitcaseLocal,
  isCreatingSuitcase = false,
  onCreateSuitcase,
  onCreateTemplate,
  onOpenRecommendedSuitcase,
  showRecommendedSuitcase = false,
  itemMap,
  categoryMap,
  overrides,
  globalMap,
  placeholders,
  onLinkBuild,
  adminSuitcasePlaceholders = {},
  isLoadingAffiliateTriggers = false,
  toast = { visible: false, message: '' },
  hasActiveDiary = false,
  itinerary = null,
  itineraryId = null,
  isDiaryAssociable = true,
  savedSuitcases = [],
  linkedSuitcaseIds = null,
  guestSuitcase = null,
  onContinueGuestSuitcase,
  isLoadingGlobalTemplates = false,
  globalTemplatesFetchError = null,
  isGuest = false,
  onLogin,
}) => {
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia(DESKTOP_MIN_QUERY).matches;
  });

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia(DESKTOP_MIN_QUERY);
    const syncSidebarOpen = (event: MediaQueryListEvent) => {
      setIsSidebarOpen(event.matches);
    };

    setIsSidebarOpen(mediaQuery.matches);
    mediaQuery.addEventListener('change', syncSidebarOpen);
    return () => {
      mediaQuery.removeEventListener('change', syncSidebarOpen);
    };
  }, []);

  const [listSortMode, setListSortMode] = React.useState<SuitcaseListSortMode>('updated_at');
  const [templateSourceFilter, setTemplateSourceFilter] =
    React.useState<TemplateSourceFilter>('all');

  // Stato del carosello categorie riportato da TemplatePreview (fonte di verità nel figlio):
  // serve solo a montare il CarouselPositionIndicator nell'intestazione del box "Contenuto…".
  const [previewCarousel, setPreviewCarousel] = React.useState<{
    previewId: string | null;
    visit: number;
    progress: number;
    count: number;
  }>({ previewId: null, visit: 0, progress: 0, count: 0 });

  // Aggiorna l'indicatore solo dall'anteprima visibile. Le due istanze (mobile e desktop)
  // restano montate; quella nascosta dal breakpoint non deve sovrascrivere il progresso.
  const desktopPreviewRef = React.useRef(
    typeof window !== 'undefined' && window.matchMedia(DESKTOP_MIN_QUERY).matches,
  );
  const previewTargetIdRef = React.useRef<string | null>(null);
  const carouselVisitRef = React.useRef(0);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia(DESKTOP_MIN_QUERY);
    const syncPreviewSlot = (event: MediaQueryListEvent) => {
      desktopPreviewRef.current = event.matches;
    };
    desktopPreviewRef.current = mediaQuery.matches;
    mediaQuery.addEventListener('change', syncPreviewSlot);
    return () => {
      mediaQuery.removeEventListener('change', syncPreviewSlot);
    };
  }, []);

  const applyPreviewCarousel = React.useCallback(
    (previewId: string | null, next: { progress: number; count: number }) => {
      if (previewId !== previewTargetIdRef.current) return;
      const visit = carouselVisitRef.current;
      setPreviewCarousel((prev) =>
        prev.previewId === previewId &&
        prev.visit === visit &&
        prev.progress === next.progress &&
        prev.count === next.count
          ? prev
          : { previewId, visit, progress: next.progress, count: next.count },
      );
    },
    [],
  );

  const isStartTab = sourceTab === 'start';

  const pausedDraftKind = guestSuitcase ? getDraftWorkspaceKind(guestSuitcase) : 'suitcase';
  const pausedEntityLabel = pausedDraftKind === 'user_template' ? 'Template' : 'Valigia';
  const pausedContinueLabel =
    pausedDraftKind === 'user_template' ? 'Continua Template' : 'Continua Valigia';

  // Filtri per liste (Default Templates o Mie Valigie)
  // Normalizzazione e deduplicazione deterministica di allSuitcases delegata al service layer di SuitcaseUtils
  const normalizedAllSuitcases = React.useMemo(
    () => normalizeAllSuitcases(allSuitcases, tripSuitcases),
    [allSuitcases, tripSuitcases],
  );

  const filteredTemplates = React.useMemo(
    () =>
      normalizedAllSuitcases.filter((tpl) => {
        if (sourceTab === 'default') return isTdTemplate(tpl) || isUserTemplate(tpl);
        return tpl.user_id === currentUser?.id;
      }),
    [normalizedAllSuitcases, sourceTab, currentUser?.id],
  );

  const sourceFilteredTemplates = React.useMemo(() => {
    if (templateSourceFilter === 'td') {
      return filteredTemplates.filter(isTdTemplate);
    }
    if (templateSourceFilter === 'user') {
      return filteredTemplates.filter(isUserTemplate);
    }
    return filteredTemplates;
  }, [filteredTemplates, templateSourceFilter]);

  const rawDisplayList =
    sourceTab === 'trip'
      ? tripSuitcases
      : sourceTab === 'saved'
        ? savedSuitcases
        : sourceTab === 'default'
          ? sourceFilteredTemplates
          : [];

  const effectiveSortMode: SuitcaseListSortMode =
    listSortMode === 'favorites' && sourceTab !== 'default' ? 'updated_at' : listSortMode;

  const displayList = React.useMemo(
    () =>
      sortSuitcaseList(rawDisplayList, effectiveSortMode, {
        preferences: effectiveSortMode === 'favorites' ? preferences : undefined,
      }),
    [rawDisplayList, effectiveSortMode, preferences],
  );

  const previewTarget =
    displayList.find((item) => item.id === hoveredItemId) ?? displayList[0] ?? null;
  const previewTargetId = previewTarget?.id ?? null;
  const associatedDiaryName = (() => {
    if (!itinerary || itinerary.id === null || itinerary.id !== itineraryId) return null;
    if (!linkedSuitcaseIds || !previewTargetId || !linkedSuitcaseIds.includes(previewTargetId)) {
      return null;
    }
    const name = itinerary.name.trim();
    return name.length > 0 ? name : null;
  })();
  const [carouselVisit, setCarouselVisit] = React.useState(0);
  React.useLayoutEffect(() => {
    previewTargetIdRef.current = previewTargetId;
    carouselVisitRef.current += 1;
    setCarouselVisit(carouselVisitRef.current);
  }, [previewTargetId]);
  const visiblePreviewCarousel =
    previewCarousel.previewId === previewTargetId && previewCarousel.visit === carouselVisit
      ? previewCarousel
      : { progress: 0, count: 0 };
  const handleMobilePreviewCarouselChange = React.useCallback(
    (next: { progress: number; count: number }) => {
      if (desktopPreviewRef.current) return;
      applyPreviewCarousel(previewTargetId, next);
    },
    [applyPreviewCarousel, previewTargetId],
  );
  const handleDesktopPreviewCarouselChange = React.useCallback(
    (next: { progress: number; count: number }) => {
      if (!desktopPreviewRef.current) return;
      applyPreviewCarousel(previewTargetId, next);
    },
    [applyPreviewCarousel, previewTargetId],
  );
  const activeSuitcaseForSuggestions =
    normalizedAllSuitcases.find((s) => s.id === activeTabId) || tripSuitcases[0] || null;

  const isTripTabEnabled = hasActiveDiary && tripSuitcases.length > 0;
  const isSavedTabDisabled = !currentUser;

  React.useEffect(() => {
    if (isSavedTabDisabled && sourceTab === 'saved') {
      setSourceTab('start');
    }
  }, [isSavedTabDisabled, sourceTab, setSourceTab]);

  const showProgress = sourceTab === 'trip' && hasActiveDiary && tripSuitcases.length > 0;
  const showOnboarding = isStartTab;
  const showMobileSuggestions = !isStartTab;

  const previewSourceTab =
    sourceTab === 'trip' || sourceTab === 'saved' || sourceTab === 'default' ? sourceTab : null;

  const renderTemplatePreview = (
    onCarouselStateChange: (next: { progress: number; count: number }) => void,
  ) => {
    if (!previewSourceTab) return null;
    return (
      <TemplatePreview
        template={previewTarget}
        sourceTab={previewSourceTab}
        onAddCategory={onAddCategory}
        onDeleteCategory={
          sourceTab !== 'default' && onDeleteCategory && previewTarget
            ? (category) => onDeleteCategory(previewTarget.id, category)
            : undefined
        }
        onUpdateSuitcaseLocal={onUpdateSuitcaseLocal}
        categorySetupOverlay={previewTarget ? templatePreviewOverlays[previewTarget.id] : undefined}
        onCategorySetupOverlayChange={
          previewTarget && onTemplatePreviewOverlayChange
            ? (updater) => onTemplatePreviewOverlayChange(previewTarget.id, updater)
            : undefined
        }
        onCarouselStateChange={onCarouselStateChange}
      />
    );
  };

  return (
    <div className="w-full h-full flex flex-col lg:flex-row relative overflow-hidden lg:overflow-x-visible lg:overflow-y-hidden min-h-0">
      {/* ── AREA SINISTRA (Contenuto Principale) ── */}
      {/*
       * Nessun z-index qui: replica l'architettura dell'Editor Valigia
       * (SuitcaseEditorView), dove l'area lista NON ha z-index così che il
       * SuitcaseMobileSuggestionsDrawer (z-local-drawer) — fratello e successivo
       * nel DOM — riceva i tap della barra "Mostra e-Commerce". Usare un tier
       * globale (z-floating-panel = focusCompanion 9100) sovrastava il drawer
       * (z-local-drawer 300) rendendo il pulsante non cliccabile su mobile.
       */}
      <div className="flex-1 flex flex-col min-h-0 relative w-full animate-in fade-in slide-in-from-bottom-4 duration-700">
        <div className={`${SUITCASE_TOOLBAR_SHELL_CLASS} mb-1 lg:mb-2.5`}>
          <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
            <div className="flex min-w-0 max-w-[68%] shrink-0 items-center overflow-x-auto sm:max-w-none bg-slate-800/60 rounded-xl border border-white/10 p-1">
              <div className="flex items-center shrink-0">
                {SUITCASE_DASHBOARD_TAB_ORDER.map((tab) => {
                  const label = getSuitcaseTabLabel(tab);
                  const TabIcon = getSuitcaseTabIcon(tab);
                  const isTrip = tab === 'trip';
                  const isSaved = tab === 'saved';
                  const isDisabled =
                    (isTrip && !isTripTabEnabled) || (isSaved && isSavedTabDisabled);
                  const disabledTitle =
                    isTrip && isDisabled
                      ? 'Associa una valigia al Diario per attivare questa sezione'
                      : isSaved && isDisabled
                        ? 'Accedi per vedere le tue valigie salvate'
                        : '';

                  return (
                    <button
                      type="button"
                      key={tab}
                      onClick={() => !isDisabled && setSourceTab(tab)}
                      disabled={isDisabled}
                      title={disabledTitle}
                      className={`flex items-center gap-1.5 px-2.5 md:px-3 py-2 min-h-11 [@media(pointer:fine)]:min-h-0 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                        isDisabled
                          ? 'opacity-60 cursor-not-allowed text-slate-500'
                          : sourceTab === tab
                            ? 'bg-indigo-600 text-white shadow-md'
                            : 'text-slate-500 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {isDisabled && <Lock className="w-3 h-3 text-slate-500/50 shrink-0" />}
                      {TabIcon && <TabIcon className="w-3.5 h-3.5 shrink-0" aria-hidden />}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            {associatedDiaryName ? (
              <p
                className="min-w-0 flex-1 truncate text-xs font-bold text-slate-100 sm:text-sm"
                title={associatedDiaryName}
              >
                {associatedDiaryName}
              </p>
            ) : null}
          </div>

          {/*
           * Desktop (>= lg): azioni di creazione nella toolbar.
           * Mobile/tablet (< lg): restano nell'header del pannello (SuitcaseHeader), accanto
           * alla X, così la riga dei tab non duplica i pulsanti.
           */}
          <div className="hidden lg:flex shrink-0 items-center rounded-xl border border-white/10 bg-slate-800/60 p-1">
            <DashboardActionGroup
              isCreating={isCreatingSuitcase}
              onCreateSuitcase={onCreateSuitcase}
              onCreateTemplate={onCreateTemplate}
              onOpenRecommendedSuitcase={onOpenRecommendedSuitcase}
              showRecommendedSuitcase={showRecommendedSuitcase}
            />
          </div>
        </div>

        <div
          className={`flex-1 flex flex-col min-h-0 ${
            isStartTab
              ? 'overflow-y-auto custom-scrollbar gap-4 max-lg:gap-4 px-4 pb-6 md:px-6 md:pb-5 lg:px-10 lg:pb-6 lg:pr-6'
              : // Mobile (<lg): scroll verticale unico di pagina (AVANZAMENTO → VALIGIE → CONTENUTO).
                // Desktop (lg+): niente scroll di pagina — i due pannelli riempiono l'altezza e
                // lo scroll resta interno agli elenchi (e al contenuto solo se davvero necessario).
                'max-lg:overflow-y-auto max-lg:custom-scrollbar lg:overflow-hidden gap-3 lg:gap-4 px-4 pb-4 md:px-6 lg:px-10 lg:pb-6 lg:pr-6'
          }`}
        >
          <SuitcaseToast {...toast} />

          {guestSuitcase && onContinueGuestSuitcase && (
            <div className="w-full shrink-0 animate-in fade-in slide-in-from-top-2 duration-500">
              <button
                type="button"
                onClick={onContinueGuestSuitcase}
                className="w-full flex items-center justify-between gap-4 px-5 py-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 hover:border-emerald-500/50 transition-all text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400 mb-1">
                    Workspace in pausa
                  </div>
                  <div className="text-sm font-bold text-white truncate group-hover:text-emerald-50">
                    {guestSuitcase.title}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Modifiche locali — salva {pausedEntityLabel.toLowerCase()} quando sei pronto
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 px-4 py-2 rounded-xl bg-emerald-600 text-white text-[10px] font-black uppercase tracking-widest shadow-lg shadow-emerald-500/20 group-hover:bg-emerald-500 transition-colors">
                  {pausedContinueLabel}
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>
            </div>
          )}

          {showOnboarding && (
            <div className="w-full shrink-0 flex flex-col lg:flex-1 lg:min-h-0">
              <SuitcaseOnboardingBox
                onCreateSuitcase={onCreateSuitcase}
                onCreateTemplate={onCreateTemplate}
                onOpenRecommendedSuitcase={onOpenRecommendedSuitcase}
                showRecommendedSuitcase={showRecommendedSuitcase}
                onNavigateToTemplates={() => setSourceTab('default')}
                isGuest={isGuest}
                onLogin={onLogin}
              />
            </div>
          )}

          {!isStartTab && (
            <div className="flex flex-col lg:flex-1 lg:flex-row gap-3 lg:gap-8 lg:min-h-0 min-w-0 lg:items-stretch">
              {/*
               * Colonna sinistra unica e identica per DIARIO / SALVATE / TEMPLATE:
               * stesso chrome (bordo, padding, header min-h), stessa larghezza.
               * DIARIO: AVANZAMENTO VALIGIA è contenuto *dentro* questo box (sopra l'elenco).
               */}
              <div className="flex flex-col min-w-0 lg:min-h-0 lg:h-full lg:flex-none lg:w-[45%] xl:w-[40%] transition-all duration-500">
                <div className="flex flex-col lg:min-h-0 lg:flex-1 rounded-2xl border border-white/10 bg-slate-950/30 p-2">
                  <div className="flex items-center justify-between mb-1 px-1 shrink-0 gap-2 min-h-[36px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-1 h-5 bg-amber-500 rounded-full shrink-0" />
                      <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-[0.2em] truncate">
                        {showProgress
                          ? 'Avanzamento Valigia'
                          : sourceTab === 'default'
                            ? 'Template'
                            : 'Valigie'}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {sourceTab === 'default' && (
                        <TemplateSourceFilterDropdown
                          value={templateSourceFilter}
                          onChange={setTemplateSourceFilter}
                        />
                      )}
                      {/* Ordinamento valigie: gestione riservata al Desktop (pannello dedicato).
                    Su mobile la sezione non è presente, quindi il pulsante è nascosto (<lg). */}
                      <div className="hidden lg:block">
                        <SuitcaseListSortDropdown
                          value={effectiveSortMode}
                          onChange={setListSortMode}
                          showFavoritesOption={sourceTab === 'default'}
                        />
                      </div>
                    </div>
                  </div>

                  {showProgress && (
                    <div className="shrink-0 pb-3 mb-2 border-b border-slate-800">
                      <SuitcaseStatusBox
                        variant="embedded"
                        suitcases={tripSuitcases}
                        onOpenSuitcase={onOpenSuitcase}
                        onHoverSuitcase={onHover}
                        onSelectSuitcase={(id) => onHover(id)}
                        previewSelectionId={hoveredItemId}
                        activeTabId={activeTabId}
                      />
                    </div>
                  )}

                  <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:custom-scrollbar max-lg:overflow-visible pr-1 animate-in fade-in duration-500">
                    {displayList.length === 0 ? (
                      <div className="py-12 text-center bg-slate-950/20 rounded-2xl border border-dashed border-slate-800">
                        {sourceTab === 'default' && isLoadingGlobalTemplates ? (
                          <p className="text-xs text-slate-500">Caricamento template...</p>
                        ) : sourceTab === 'default' && globalTemplatesFetchError ? (
                          <p className="text-xs text-slate-500">
                            Template non disponibili al momento. Riprova tra poco.
                          </p>
                        ) : sourceTab === 'default' &&
                          templateSourceFilter === 'user' &&
                          isGuest ? (
                          <p className="text-xs text-slate-500">
                            Accedi per vedere i tuoi template personali.
                          </p>
                        ) : sourceTab === 'default' && templateSourceFilter === 'user' ? (
                          <p className="text-xs text-slate-500">
                            Non hai ancora creato template personali.
                          </p>
                        ) : sourceTab === 'default' && templateSourceFilter === 'td' ? (
                          <p className="text-xs text-slate-500">
                            Nessun template Touring Diary disponibile.
                          </p>
                        ) : sourceTab === 'default' ? (
                          <p className="text-xs text-slate-500">Nessun template disponibile.</p>
                        ) : (
                          <p className="text-xs text-slate-600">
                            Nessun elemento trovato in questa sezione
                          </p>
                        )}
                      </div>
                    ) : (
                      <ul
                        aria-label={
                          sourceTab === 'default'
                            ? 'Template valigia disponibili'
                            : sourceTab === 'trip'
                              ? 'Valigie associate al diario'
                              : 'Valigie salvate'
                        }
                        className="space-y-2 list-none m-0 p-0"
                      >
                        {displayList.map((tpl) => {
                          const isSuggested = suggestedTemplateIds.includes(tpl.id);
                          const isPreferred = preferences[tpl.id]?.enabled === true;
                          if (sourceTab === 'default') {
                            return (
                              <li key={tpl.id} className="list-none">
                                <TemplateRow
                                  template={tpl}
                                  isSuggested={isSuggested}
                                  isPreferred={isPreferred}
                                  isHovered={previewTarget?.id === tpl.id}
                                  isCloning={isCloning}
                                  currentUser={currentUser}
                                  onSelect={() => onHover(tpl.id)}
                                  onView={() => onViewSuitcase(tpl.id)}
                                  onTogglePreference={() =>
                                    onTogglePreference(tpl.id, !isPreferred)
                                  }
                                  onUse={() => onUseTemplate(tpl.id)}
                                  onOpen={
                                    isUserTemplate(tpl) ? () => onOpenSuitcase(tpl.id) : undefined
                                  }
                                  onDuplicate={
                                    onDuplicateEntity ? () => onDuplicateEntity(tpl.id) : undefined
                                  }
                                  onDelete={
                                    isUserTemplate(tpl) ? () => onDeleteSuitcase(tpl.id) : undefined
                                  }
                                />
                              </li>
                            );
                          }
                          return (
                            <li key={tpl.id} className="list-none">
                              <SuitcaseCard
                                suitcase={tpl}
                                variant={sourceTab === 'trip' ? 'trip' : 'saved'}
                                isActive={previewTarget?.id === tpl.id}
                                isLinked={linkedSuitcaseIds?.includes(tpl.id) === true}
                                isCloning={isCloning}
                                isDiaryAssociable={isDiaryAssociable}
                                currentUser={currentUser}
                                onOpen={onOpenSuitcase}
                                onView={onViewSuitcase}
                                onDelete={onDeleteSuitcase}
                                onDuplicate={onDuplicateEntity}
                                onAssociate={sourceTab === 'saved' ? onRequestAssociate : undefined}
                                onUnlink={sourceTab === 'trip' ? onUnlinkSuitcase : undefined}
                                onSelect={() => onHover(tpl.id)}
                              />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/*
               * Mobile: stesso chrome/padding del box sinistro (niente negative margin),
               * impilato sotto. Desktop: colonna destra affiancata, header sulla stessa riga.
               */}
              <div className="flex flex-col lg:hidden animate-in fade-in slide-in-from-right-4 duration-700">
                <div className="flex flex-col rounded-2xl border border-white/10 bg-slate-950/30 p-2">
                  <div className="flex items-center justify-between mb-1 px-1 shrink-0 gap-2 min-h-[36px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-1 h-5 bg-amber-500 rounded-full shrink-0" />
                      <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-[0.2em] truncate">
                        {sourceTab === 'default' ? 'Contenuto Template' : 'Contenuto Valigia'}
                      </h3>
                    </div>
                    <CarouselPositionIndicator
                      count={visiblePreviewCarousel.count}
                      progress={visiblePreviewCarousel.progress}
                      className="shrink-0"
                    />
                  </div>
                  <div className="pr-1">
                    <div key={previewTarget?.id} className="animate-in fade-in duration-300">
                      {renderTemplatePreview(handleMobilePreviewCarouselChange)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="hidden lg:flex flex-col flex-1 min-w-0 min-h-0 animate-in fade-in slide-in-from-right-4 duration-700">
                <div className="flex flex-col flex-1 min-h-0 rounded-2xl border border-white/10 bg-slate-950/30 p-2">
                  <div className="flex items-center justify-between mb-1 px-1 shrink-0 gap-2 min-h-[36px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-1 h-5 bg-amber-500 rounded-full shrink-0" />
                      <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-[0.2em] truncate">
                        {sourceTab === 'default' ? 'Contenuto Template' : 'Contenuto Valigia'}
                      </h3>
                    </div>
                    <div className="shrink-0 min-h-[36px] min-w-[64px]" aria-hidden />
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden flex flex-col pr-1">
                    <div
                      key={previewTarget?.id}
                      className="animate-in fade-in duration-300 flex-1 min-h-0 flex flex-col"
                    >
                      {renderTemplatePreview(handleDesktopPreviewCarouselChange)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── AREA DESTRA (e-Commerce affiliate — desktop rail) ── */}
      <SuitcaseSidePanel
        isCollapsible={true}
        isOpen={isSidebarOpen}
        onToggle={() => setIsSidebarOpen((open) => !open)}
        sticky={true}
        className="border-none shrink-0 lg:shrink-0"
      >
        <AffiliateSuggestionBox
          activeSuitcase={activeSuitcaseForSuggestions || tripSuitcases[0] || null}
          itemMap={itemMap}
          categoryMap={categoryMap}
          overrides={overrides}
          globalMap={globalMap}
          placeholders={placeholders}
          adminSuitcasePlaceholders={adminSuitcasePlaceholders}
          onLinkBuild={onLinkBuild}
          isLoadingAffiliateTriggers={isLoadingAffiliateTriggers}
        />
      </SuitcaseSidePanel>

      {showMobileSuggestions && (
        <SuitcaseMobileSuggestionsDrawer
          isOpen={isSidebarOpen}
          onToggle={() => setIsSidebarOpen((open) => !open)}
          collapsedLayout="docked"
        >
          <AffiliateSuggestionBox
            activeSuitcase={activeSuitcaseForSuggestions || tripSuitcases[0] || null}
            itemMap={itemMap}
            categoryMap={categoryMap}
            overrides={overrides}
            globalMap={globalMap}
            placeholders={placeholders}
            adminSuitcasePlaceholders={adminSuitcasePlaceholders}
            onLinkBuild={onLinkBuild}
            isLoadingAffiliateTriggers={isLoadingAffiliateTriggers}
          />
        </SuitcaseMobileSuggestionsDrawer>
      )}
    </div>
  );
};
