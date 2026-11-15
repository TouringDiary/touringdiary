import { Loader2, MapPin, X } from 'lucide-react';
import {
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnchoredPopover } from '@/components/common/AnchoredPopover';
import {
  buildDestinationTypingUpdate,
  filterManifestCitiesForDestination,
  isUsableManifestDestinationCity,
  resolveUniqueManifestCityIdByName,
} from '@/services/ai/plannerDestinationSearch';
import { getFullManifestAsync } from '@/services/cityService';
import type { CitySummary } from '@/types/index';
import {
  beginTouchPointer,
  canCommit,
  comboboxFocusOwner,
  destinationOptionEffect,
  restoresComboboxFocus,
  type TouchPointerTrack,
  touchPointerEnded,
} from './plannerOptionGesture';

export interface PlannerDestinationSelection {
  name: string;
  cityId: string;
}

interface PlannerDestinationFieldProps {
  destination: string;
  destinationCityId: string;
  onDestinationChange: (next: PlannerDestinationSelection) => void;
  textStyle?: string;
}

type UsableCity = CitySummary & { id: string; name: string };

type ResolveCityByIdResult =
  | { kind: 'unique'; city: UsableCity }
  | { kind: 'missing' }
  | { kind: 'conflict' };

function normalizeCoordComponent(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

function cityCenterIdentityKey(city: UsableCity): string {
  const coords = city.coords;
  if (
    coords == null ||
    typeof coords !== 'object' ||
    Array.isArray(coords) ||
    typeof coords.lat !== 'number' ||
    typeof coords.lng !== 'number' ||
    !Number.isFinite(coords.lat) ||
    !Number.isFinite(coords.lng)
  ) {
    return 'untrusted';
  }
  return `${normalizeCoordComponent(coords.lat)},${normalizeCoordComponent(coords.lng)}`;
}

/**
 * Fail-closed id resolution (name + center).
 * isUsableManifestDestinationCity does not require coords: untrusted centers never
 * collapse as identical — any untrusted center among duplicates is a conflict.
 */
function resolveUniqueCityById(
  manifest: readonly CitySummary[],
  cityId: string,
): ResolveCityByIdResult {
  if (typeof cityId !== 'string' || cityId.length === 0 || cityId !== cityId.trim()) {
    return { kind: 'missing' };
  }
  const matches = manifest.filter(
    (c): c is UsableCity => isUsableManifestDestinationCity(c) && c.id === cityId,
  );
  if (matches.length === 0) return { kind: 'missing' };

  const canonicalName = matches[0].name.trim().toLowerCase();
  const canonicalCenter = cityCenterIdentityKey(matches[0]);
  for (let i = 1; i < matches.length; i++) {
    const otherCenter = cityCenterIdentityKey(matches[i]);
    if (matches[i].name.trim().toLowerCase() !== canonicalName) {
      return { kind: 'conflict' };
    }
    // Untrusted coords are not an identity: two untrusted rows must not count as equal.
    if (
      canonicalCenter === 'untrusted' ||
      otherCenter === 'untrusted' ||
      otherCenter !== canonicalCenter
    ) {
      return { kind: 'conflict' };
    }
  }
  return { kind: 'unique', city: matches[0] };
}

/**
 * Destination autocomplete for Magic Planner.
 * Reuses the hero manifest filter model («Trova la tua meta») + AnchoredPopover
 * pattern from CitySelector (portal — works inside overflow-hidden modals).
 * Does not use cities_registry search: generation resolves against the planner manifest.
 */
export function PlannerDestinationField({
  destination,
  destinationCityId,
  onDestinationChange,
  textStyle = '',
}: PlannerDestinationFieldProps) {
  const listboxId = useId();
  const [manifest, setManifest] = useState<CitySummary[]>([]);
  const [manifestLoading, setManifestLoading] = useState(true);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [query, setQuery] = useState(destination);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [panelWidth, setPanelWidth] = useState<number | undefined>(undefined);

  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Il focus di ripristino non deve riaprire la lista appena chiusa dalla selezione. */
  const focusWithoutOpeningRef = useRef(false);
  /**
   * AnchoredPopover has no `id` prop and mounts the portal only after position is ready.
   * A layout-effect sync races that mount (ref still null) and never re-runs — so assign
   * `id` in the ref setter when the portaled listbox root actually attaches.
   */
  const listboxPanelNodeRef = useRef<HTMLDivElement | null>(null);
  const listboxIdRef = useRef(listboxId);
  listboxIdRef.current = listboxId;
  const listboxPanelRef = useMemo((): MutableRefObject<HTMLDivElement | null> => {
    return {
      get current() {
        return listboxPanelNodeRef.current;
      },
      set current(node: HTMLDivElement | null) {
        listboxPanelNodeRef.current = node;
        if (node) node.id = listboxIdRef.current;
      },
    };
  }, []);
  /** Last committed suggestion (not free typing). */
  const committedLabelRef = useRef(destinationCityId ? destination : '');
  const committedCityIdRef = useRef(destinationCityId);
  /** True only while the user is actively editing the input (cleared on blur / popup close). */
  const isUserTypingRef = useRef(false);
  /**
   * After manual typing (or a stale-id drop), never name→id resolve that text.
   * Cleared on explicit commit, clear, Escape restore, or external empty destination (non-echo).
   */
  const blockNameResolveRef = useRef(false);
  const queryRef = useRef(query);
  queryRef.current = query;
  const onDestinationChangeRef = useRef(onDestinationChange);
  onDestinationChangeRef.current = onDestinationChange;

  useEffect(() => {
    let cancelled = false;
    setManifestLoading(true);
    setManifestError(null);
    void getFullManifestAsync()
      .then((data) => {
        if (cancelled) return;
        // Non-array payloads are not a successful empty catalog — treat as load failure.
        if (!Array.isArray(data)) {
          setManifest([]);
          setManifestError('Impossibile caricare l’elenco città. Riprova più tardi.');
          return;
        }
        setManifest(data);
        setManifestError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setManifest([]);
        setManifestError('Impossibile caricare l’elenco città. Riprova più tardi.');
      })
      .finally(() => {
        if (!cancelled) setManifestLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Four states: loading | success+cities | success+empty | error (error ≠ empty catalog).
  const manifestAvailable = !manifestLoading && manifestError == null;
  const usableCityCount = useMemo(
    () => manifest.filter((c) => isUsableManifestDestinationCity(c)).length,
    [manifest],
  );

  /**
   * Sync display when session destination is set externally (prefill / reset / commit).
   *
   * LIMIT (Context immutable): only `destination` + `destinationCityId` are visible here.
   * Shape-matching cannot prove `resetAiSession` vs a coincidental return to initial values.
   * Typing echo of empty text keeps Escape commit targets; a non-echo empty destination
   * (query still non-empty, or not typing) clears them. A reset that arrives while the field
   * is already empty is indistinguishable from a clear echo without a reset generation signal.
   */
  useEffect(() => {
    if (destinationCityId) {
      const resolved = resolveUniqueCityById(manifest, destinationCityId);
      if (resolved.kind === 'unique') {
        committedLabelRef.current = resolved.city.name;
        committedCityIdRef.current = resolved.city.id;
        isUserTypingRef.current = false;
        blockNameResolveRef.current = false;
        setQuery(resolved.city.name);
        return;
      }

      if (manifestAvailable) {
        // Load succeeded (empty / missing / conflict): drop unresolved id, keep typed text.
        committedLabelRef.current = '';
        committedCityIdRef.current = '';
        isUserTypingRef.current = false;
        blockNameResolveRef.current = true;
        onDestinationChangeRef.current({ name: destination, cityId: '' });
        setQuery(destination);
        return;
      }

      // Still loading or load failed: keep session cityId; do not wipe a potentially valid selection.
      if (isUserTypingRef.current && destination === queryRef.current) return;
      isUserTypingRef.current = false;
      setQuery(destination);
      return;
    }

    // Echo of our own typing update (same free text, no cityId) — keep Escape commit target.
    if (isUserTypingRef.current && destination === queryRef.current) {
      return;
    }

    // External empty destination (not a typing echo): drop Escape restore target.
    if (destination === '') {
      isUserTypingRef.current = false;
      blockNameResolveRef.current = false;
      committedCityIdRef.current = '';
      committedLabelRef.current = '';
      setQuery('');
      setIsOpen(false);
      setHighlightIndex(0);
      return;
    }

    // Active typing with a divergent non-empty session string: treat as stale async — keep local query.
    if (isUserTypingRef.current) {
      return;
    }

    // After typing/blur with block set: keep free text; empty destination already handled above.
    if (blockNameResolveRef.current) {
      return;
    }

    // External destination without cityId (prefill) — safe to sync display.
    setQuery(destination);
    committedCityIdRef.current = '';
    committedLabelRef.current = '';

    // Prefill only: never after manual typing / stale-id drop / unavailable catalog.
    if (manifestAvailable && usableCityCount > 0) {
      const resolvedId = resolveUniqueManifestCityIdByName(manifest, destination);
      if (resolvedId) {
        const byId = resolveUniqueCityById(manifest, resolvedId);
        if (byId.kind === 'unique') {
          onDestinationChangeRef.current({ name: byId.city.name, cityId: byId.city.id });
        }
      }
    }
  }, [destination, destinationCityId, manifest, manifestAvailable, usableCityCount]);

  // filterManifestCitiesForDestination dedupes by id and drops name conflicts, but not
  // center-identity conflicts. Keep only ids that resolveUniqueCityById accepts as unique
  // so the list never shows an option that commitSelection would silently reject.
  const suggestions = useMemo(() => {
    const filtered = filterManifestCitiesForDestination(manifest, query);
    const seenIds = new Set<string>();
    const selectable: UsableCity[] = [];
    for (const city of filtered) {
      if (!isUsableManifestDestinationCity(city) || seenIds.has(city.id)) continue;
      const resolved = resolveUniqueCityById(manifest, city.id);
      if (resolved.kind !== 'unique') continue;
      seenIds.add(resolved.city.id);
      selectable.push(resolved.city);
    }
    return selectable;
  }, [manifest, query]);

  const hasQuery = query.trim().length > 0;
  /** Listbox only when there are real selectable options — never an empty/info-only listbox. */
  const listboxOpen = isOpen && hasQuery && manifestAvailable && suggestions.length > 0;

  const measurePanelWidth = useCallback(() => {
    const width = anchorRef.current?.getBoundingClientRect().width;
    if (!width || !Number.isFinite(width)) return;
    setPanelWidth((current) => (current === width ? current : width));
  }, []);

  useLayoutEffect(() => {
    if (!listboxOpen) return;
    const anchor = anchorRef.current;
    if (!anchor) return;
    measurePanelWidth();
    const observer = new ResizeObserver(() => {
      measurePanelWidth();
    });
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [listboxOpen, measurePanelWidth]);

  // Keep id aligned if useId ever changes while the portaled listbox stays mounted.
  useLayoutEffect(() => {
    if (!listboxOpen) return;
    const panel = listboxPanelNodeRef.current;
    if (panel && panel.id !== listboxId) panel.id = listboxId;
  }, [listboxOpen, listboxId]);

  useEffect(() => {
    if (highlightIndex >= suggestions.length) {
      setHighlightIndex(Math.max(0, suggestions.length - 1));
    }
  }, [suggestions.length, highlightIndex]);

  const optionDomId = (index: number) => `${listboxId}-opt-${index}`;

  const commitInFlightRef = useRef(false);

  const restoreComboboxInputFocus = useCallback(() => {
    const input = inputRef.current;
    if (!input || typeof document === 'undefined') return;
    const owner = comboboxFocusOwner(document.activeElement, input, listboxPanelNodeRef.current, [
      document.body,
      document.documentElement,
    ]);
    if (!restoresComboboxFocus(owner)) return;
    focusWithoutOpeningRef.current = true;
    input.focus();
    focusWithoutOpeningRef.current = false;
  }, []);

  const commitSelection = useCallback(
    (city: CitySummary) => {
      if (!canCommit(commitInFlightRef.current)) return;
      if (!isUsableManifestDestinationCity(city)) return;
      const resolved = resolveUniqueCityById(manifest, city.id);
      if (resolved.kind !== 'unique') {
        // Stale/conflicted option: drop it from the interactive set and keep typing state.
        setHighlightIndex(0);
        return;
      }
      commitInFlightRef.current = true;
      committedLabelRef.current = resolved.city.name;
      committedCityIdRef.current = resolved.city.id;
      queryRef.current = resolved.city.name;
      isUserTypingRef.current = false;
      blockNameResolveRef.current = false;
      setQuery(resolved.city.name);
      onDestinationChange({ name: resolved.city.name, cityId: resolved.city.id });
      setIsOpen(false);
      restoreComboboxInputFocus();
      // Allow a later re-commit after the list closes (keyboard / new search).
      queueMicrotask(() => {
        commitInFlightRef.current = false;
      });
    },
    [manifest, onDestinationChange, restoreComboboxInputFocus],
  );

  const clearSelection = () => {
    committedLabelRef.current = '';
    committedCityIdRef.current = '';
    isUserTypingRef.current = false;
    blockNameResolveRef.current = false;
    setQuery('');
    setHighlightIndex(0);
    onDestinationChange({ name: '', cityId: '' });
    setIsOpen(true);
    // mousedown preventDefault on the clear control keeps focus here; reinforce for keyboard activation.
    inputRef.current?.focus();
  };

  const endTypingSession = () => {
    isUserTypingRef.current = false;
  };

  const onQueryChange = (value: string) => {
    isUserTypingRef.current = true;
    // Manual typing must never become an implicit name→id prefill after blur/close.
    blockNameResolveRef.current = true;
    setQuery(value);
    setHighlightIndex(0);
    if (!isOpen) setIsOpen(true);
    const next = buildDestinationTypingUpdate(
      value,
      committedLabelRef.current,
      committedCityIdRef.current,
    );
    if (next.name !== destination || next.cityId !== destinationCityId) {
      onDestinationChange(next);
    }
  };

  const restoreCommittedSelection = () => {
    setQuery(committedLabelRef.current);
    const next = {
      name: committedLabelRef.current,
      cityId: committedCityIdRef.current,
    };
    if (next.name !== destination || next.cityId !== destinationCityId) {
      onDestinationChange(next);
    }
  };

  /** Escape cancels an in-progress edit and restores the last explicit commit (if any). */
  const dismissWithEscape = () => {
    setIsOpen(false);
    endTypingSession();
    if (committedCityIdRef.current) {
      blockNameResolveRef.current = false;
      restoreCommittedSelection();
    }
  };

  /**
   * Click-outside / popover dismiss: keep the current field text.
   * Never re-bind a prior committed id to free-typed text (committedCityIdRef may still hold it for Escape).
   */
  const dismissWithoutRestoringCommit = () => {
    setIsOpen(false);
    endTypingSession();
    if (committedCityIdRef.current && queryRef.current !== committedLabelRef.current) {
      // Edited away from the commit — keep free text, block name→id, leave committed* for Escape.
      blockNameResolveRef.current = true;
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!listboxOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissWithEscape();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(i + 1, Math.max(suggestions.length - 1, 0)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      const pick = suggestions[highlightIndex];
      if (pick) {
        e.preventDefault();
        commitSelection(pick);
      }
      return;
    }
    if (e.key === 'Escape') {
      // Combobox owns Escape while the input is focused. useCloseOnEscape skips INPUT
      // targets, so AnchoredPopover closeOnEscape does not double-fire here.
      e.preventDefault();
      dismissWithEscape();
    }
  };

  const touchGestureRef = useRef(false);
  const touchTrackRef = useRef<TouchPointerTrack | null>(null);
  const endTouchTrackingRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      endTouchTrackingRef.current?.();
    };
  }, []);

  const onOptionPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const effect = destinationOptionEffect(touchGestureRef.current, {
      type: 'pointerdown',
      pointerType: event.pointerType,
    });
    if (effect.preventDefault) event.preventDefault();
    endTouchTrackingRef.current?.();
    touchGestureRef.current = effect.holdBlur;
    if (!effect.holdBlur) return;
    const track = beginTouchPointer(event.pointerId);
    touchTrackRef.current = track;
    const finish = (ev: PointerEvent) => {
      if (!touchPointerEnded(touchTrackRef.current, ev)) return;
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      endTouchTrackingRef.current = null;
      touchTrackRef.current = null;
      const ended = destinationOptionEffect(touchGestureRef.current, {
        type: ev.type === 'pointercancel' ? 'pointercancel' : 'pointerup',
      });
      if (ended.restoreFocus && !ended.preventDefault) restoreComboboxInputFocus();
      touchGestureRef.current = ended.holdBlur;
    };
    endTouchTrackingRef.current = () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      endTouchTrackingRef.current = null;
      touchTrackRef.current = null;
      touchGestureRef.current = false;
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const activeOptionId =
    listboxOpen && suggestions[highlightIndex] ? optionDomId(highlightIndex) : undefined;

  const loadingStatus = manifestLoading && hasQuery && isOpen ? 'Caricamento elenco città…' : null;
  const noResultsStatus =
    !manifestLoading &&
    manifestError == null &&
    manifestAvailable &&
    hasQuery &&
    isOpen &&
    suggestions.length === 0
      ? `Nessuna città trovata per \u201c${query.trim()}\u201d`
      : null;
  /** Polite live region: only transient search states (not the persistent “select a city” hint). */
  const liveStatus = loadingStatus ?? noResultsStatus;

  const statusHint = (() => {
    if (loadingStatus) return loadingStatus;
    // Error state: only the alert below — never claim the catalog is empty.
    if (manifestError) return null;
    if (manifestAvailable && usableCityCount === 0) {
      return 'Nessuna città disponibile nel catalogo al momento.';
    }
    if (noResultsStatus) return noResultsStatus;
    if (manifestAvailable && !destinationCityId && hasQuery) {
      return 'Seleziona una città dai suggerimenti per continuare';
    }
    return null;
  })();

  return (
    <div className="relative w-full">
      <div ref={anchorRef} className="relative group">
        <MapPin
          className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-500 group-focus-within:text-indigo-400 transition-colors pointer-events-none"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={listboxOpen}
          aria-controls={listboxOpen ? listboxId : undefined}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          aria-label="Destinazione del viaggio"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onFocus={() => {
            if (focusWithoutOpeningRef.current) return;
            setIsOpen(true);
          }}
          onBlur={() => {
            const effect = destinationOptionEffect(touchGestureRef.current, { type: 'blur' });
            if (!effect.dismiss) return;
            dismissWithoutRestoringCommit();
          }}
          onKeyDown={onKeyDown}
          placeholder="Cerca una città (es. Napoli, Firenze...)"
          autoComplete="off"
          className={`w-full bg-slate-950 border-2 border-slate-800 rounded-xl p-3 pl-12 pr-12 text-white text-lg font-bold focus:border-indigo-600 outline-none transition-all shadow-inner placeholder:text-slate-600 ${textStyle}`}
        />
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
          {manifestLoading && (
            <Loader2 className="w-4 h-4 text-indigo-500 animate-spin" aria-hidden />
          )}
          {query ? (
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onPointerDown={(event) => {
                if (event.pointerType === 'touch') return;
                event.preventDefault();
              }}
              onClick={clearSelection}
              className="bg-slate-800 hover:bg-slate-700 p-1.5 rounded-full transition-colors min-w-9 min-h-9 flex items-center justify-center"
              aria-label="Cancella destinazione"
            >
              <X className="w-3.5 h-3.5 text-slate-400" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {manifestError ? (
        <p className="mt-2 text-xs text-red-400 font-medium" role="alert">
          {manifestError}
        </p>
      ) : null}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveStatus ?? ''}
      </div>
      {statusHint ? (
        <p
          className="mt-2 text-[10px] text-slate-500 font-bold uppercase tracking-wide"
          aria-hidden={liveStatus != null}
        >
          {statusHint}
        </p>
      ) : null}

      <AnchoredPopover
        isOpen={listboxOpen}
        onClose={dismissWithoutRestoringCommit}
        anchorRef={anchorRef}
        panelRef={listboxPanelRef}
        align="left"
        // Portaled panel IS the listbox (AnchoredPopover applies role to this root). Options are direct children.
        role="listbox"
        aria-label="Suggerimenti destinazione"
        className="bg-[#0f172a] border border-slate-700 rounded-2xl shadow-2xl overflow-y-auto custom-scrollbar max-h-[min(40vh,280px)] p-2"
        style={panelWidth ? { width: panelWidth } : undefined}
        // Escape is owned by the combobox input (restore commit). useCloseOnEscape already skips
        // INPUT targets; disable popover Escape so onClose stays click-outside-only.
        closeOnEscape={false}
        closeOnClickOutside
      >
        {suggestions.map((city, index) => {
          const selected = destinationCityId === city.id;
          const highlighted = index === highlightIndex;
          return (
            <div
              key={city.id}
              id={optionDomId(index)}
              role="option"
              aria-selected={selected}
              tabIndex={-1}
              onMouseEnter={() => setHighlightIndex(index)}
              onFocus={() => {
                setHighlightIndex(index);
                restoreComboboxInputFocus();
              }}
              onMouseDown={(event) => {
                const effect = destinationOptionEffect(touchGestureRef.current, {
                  type: 'mousedown',
                });
                if (effect.preventDefault) event.preventDefault();
                touchGestureRef.current = effect.holdBlur;
              }}
              onPointerDown={onOptionPointerDown}
              onClick={() => {
                const effect = destinationOptionEffect(touchGestureRef.current, { type: 'click' });
                touchGestureRef.current = effect.holdBlur;
                if (effect.select) commitSelection(city);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  dismissWithEscape();
                  restoreComboboxInputFocus();
                  return;
                }
                const effect = destinationOptionEffect(touchGestureRef.current, {
                  type: 'keydown',
                  key: event.key,
                });
                if (effect.preventDefault) event.preventDefault();
                if (effect.select) commitSelection(city);
              }}
              className={`w-full text-left px-4 py-3 rounded-xl transition-colors flex items-center gap-3 min-h-12 cursor-pointer ${
                highlighted ? 'bg-indigo-600/25 text-white' : 'hover:bg-slate-800 text-slate-200'
              }`}
            >
              <div className="p-1.5 bg-slate-800 rounded-lg shrink-0" aria-hidden>
                <MapPin className="w-3.5 h-3.5 text-indigo-400" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{city.name}</p>
                <p className="text-[10px] text-slate-500 uppercase font-medium tracking-wider truncate">
                  {[city.adminRegion, city.zone].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
          );
        })}
      </AnchoredPopover>
    </div>
  );
}
