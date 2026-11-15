import { Plus } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HorizontalScrollStrip } from '@/components/common/HorizontalScrollStrip';
import type { DiaryNoteTab } from '@/types/models/DiaryNotes';
import { DiaryNoteTabMenu } from './DiaryNoteTabMenu';

interface DiaryNotesTabsProps {
  tabs: DiaryNoteTab[];
  activeTabId: string;
  /** Id reale del pannello che mostra la nota attiva. */
  panelId: string;
  onSelectTab: (tabId: string) => void;
  onAddTab: () => void;
  onRenameTab: (tabId: string, title: string) => void;
  onDuplicateTab: (tabId: string) => void;
  onMoveTabBefore: (tabId: string, beforeTabId: string) => void;
  onMoveTabToEnd: (tabId: string) => void;
  onDeleteTab: (tabId: string) => void;
  readOnly?: boolean;
}

export const DiaryNotesTabs: React.FC<DiaryNotesTabsProps> = ({
  tabs,
  activeTabId,
  panelId,
  onSelectTab,
  onAddTab,
  onRenameTab,
  onDuplicateTab,
  onMoveTabBefore,
  onMoveTabToEnd,
  onDeleteTab,
  readOnly = false,
}) => {
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLElement>>(new Map());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevTabsLengthRef = useRef(tabs.length);
  const tabsRef = useRef(tabs);
  const ignoreNextBlurRef = useRef(false);
  const focusAfterRenameRef = useRef<string | null>(null);
  const focusedTabIdRef = useRef<string | null>(null);
  const renameSessionRef = useRef(0);
  const closedRenameSessionRef = useRef(0);
  const renameSession = renameSessionRef.current;

  const hasTab = useCallback(
    (tabId: string | null) => tabId != null && tabs.some((tab) => tab.id === tabId),
    [tabs],
  );

  const startEditing = useCallback(
    (tab: DiaryNoteTab) => {
      if (readOnly) return;
      renameSessionRef.current += 1;
      ignoreNextBlurRef.current = false;
      setEditingTabId(tab.id);
      setDraftTitle(tab.title);
    },
    [readOnly],
  );

  const commitRename = useCallback(() => {
    if (renameSessionRef.current !== renameSession) return;
    if (!editingTabId || closedRenameSessionRef.current >= renameSession) return;
    closedRenameSessionRef.current = renameSession;
    ignoreNextBlurRef.current = true;
    if (!tabsRef.current.some((tab) => tab.id === editingTabId)) {
      focusAfterRenameRef.current = null;
      setEditingTabId(null);
      setDraftTitle('');
      return;
    }
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameTab(editingTabId, trimmed);
    }
    focusAfterRenameRef.current = editingTabId;
    setEditingTabId(null);
    setDraftTitle('');
  }, [draftTitle, editingTabId, onRenameTab, renameSession]);

  const cancelEditing = useCallback(() => {
    if (renameSessionRef.current !== renameSession) return;
    if (closedRenameSessionRef.current >= renameSession) return;
    closedRenameSessionRef.current = renameSession;
    ignoreNextBlurRef.current = true;
    focusAfterRenameRef.current = editingTabId;
    setEditingTabId(null);
    setDraftTitle('');
  }, [editingTabId, renameSession]);

  const editingTabExists = hasTab(editingTabId);

  useLayoutEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  useLayoutEffect(() => {
    if (editingTabId != null) return;
    const tabId = focusAfterRenameRef.current;
    focusAfterRenameRef.current = null;
    ignoreNextBlurRef.current = false;
    if (tabId == null || !hasTab(tabId)) return;
    tabRefs.current.get(tabId)?.focus();
  }, [editingTabId, hasTab]);

  useLayoutEffect(() => {
    const focusedId = focusedTabIdRef.current;
    if (focusedId == null || hasTab(focusedId)) return;
    focusedTabIdRef.current = null;
    if (!hasTab(activeTabId)) return;
    tabRefs.current.get(activeTabId)?.focus();
  }, [activeTabId, hasTab]);

  useEffect(() => {
    if (!editingTabId) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editingTabId]);

  useEffect(() => {
    if (!editingTabId || editingTabExists) return;
    closedRenameSessionRef.current = renameSessionRef.current;
    ignoreNextBlurRef.current = true;
    focusAfterRenameRef.current = null;
    setEditingTabId(null);
    setDraftTitle('');
  }, [editingTabExists, editingTabId]);

  useEffect(() => {
    const tabAdded = tabs.length > prevTabsLengthRef.current;
    prevTabsLengthRef.current = tabs.length;
    if (!tabs.some((tab) => tab.id === activeTabId)) return;

    const tabEl = tabRefs.current.get(activeTabId);
    const strip = scrollRef.current;
    if (!tabEl || !strip) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tabRect = tabEl.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    let delta = 0;
    if (tabRect.left < stripRect.left) delta = tabRect.left - stripRect.left;
    else if (tabRect.right > stripRect.right) delta = tabRect.right - stripRect.right;
    if (delta !== 0) {
      strip.scrollBy({
        left: delta,
        behavior: tabAdded && !reduceMotion ? 'smooth' : 'auto',
      });
    }
  }, [activeTabId, tabs]);

  const tabListOwns = useMemo(
    () => tabs.map((tab) => `${panelId}-tab-${tab.id}`).join(' '),
    [panelId, tabs],
  );
  const canDelete = tabs.length > 1;
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  return (
    <HorizontalScrollStrip
      className="diary-notes-tab-bar shrink-0"
      scrollClassName="diary-notes-tab-bar__scroll"
      scrollRef={scrollRef}
      ariaLabel="Note del diario"
      scrollRole="tablist"
      ariaOwns={tabListOwns}
      arrowClassName="diary-notes-tab-scroll-arrow hidden lg:inline-flex"
      leading={
        !readOnly ? (
          <button
            type="button"
            onClick={onAddTab}
            className="diary-notes-tab-add shrink-0 rounded border border-stone-300/90 bg-white/80 text-stone-500 hover:text-amber-700 hover:border-amber-300 hover:bg-amber-50/80 transition-colors"
            title="Nuova nota"
            aria-label="Crea nuova nota"
          >
            <Plus className="diary-notes-tab-add-icon" aria-hidden />
          </button>
        ) : undefined
      }
      trailing={
        !readOnly && activeTab ? (
          <DiaryNoteTabMenu
            tab={activeTab}
            allTabs={tabs}
            canDelete={canDelete}
            popoverAlign="right"
            onRename={() => startEditing(activeTab)}
            onDuplicate={() => onDuplicateTab(activeTab.id)}
            onMoveBefore={(beforeId) => onMoveTabBefore(activeTab.id, beforeId)}
            onMoveToEnd={() => onMoveTabToEnd(activeTab.id)}
            onDelete={() => onDeleteTab(activeTab.id)}
          />
        ) : undefined
      }
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTabId;
        const isEditing = editingTabId === tab.id;
        const tabDomId = `${panelId}-tab-${tab.id}`;

        if (isEditing) {
          return (
            <div key={tab.id} className="inline-flex shrink-0">
              <span
                id={tabDomId}
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId}
                tabIndex={-1}
                className="sr-only"
              >
                {tab.title}
              </span>
              <input
                ref={(el) => {
                  inputRef.current = el;
                  if (el) tabRefs.current.set(tab.id, el);
                  else tabRefs.current.delete(tab.id);
                }}
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={() => {
                  if (ignoreNextBlurRef.current) {
                    ignoreNextBlurRef.current = false;
                    return;
                  }
                  commitRename();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                className="diary-notes-tab-input shrink-0 rounded border border-amber-400 bg-white text-stone-800 outline-none ring-1 ring-amber-200"
                aria-label={`Rinomina nota: ${tab.title}`}
                maxLength={48}
              />
            </div>
          );
        }

        return (
          <button
            key={tab.id}
            id={tabDomId}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={panelId}
            tabIndex={isActive ? 0 : -1}
            ref={(el) => {
              if (el) tabRefs.current.set(tab.id, el);
              else tabRefs.current.delete(tab.id);
            }}
            onFocus={() => {
              focusedTabIdRef.current = tab.id;
            }}
            onClick={() => onSelectTab(tab.id)}
            onDoubleClick={(e) => {
              e.preventDefault();
              startEditing(tab);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                const nextIndex =
                  event.key === 'ArrowRight'
                    ? (index + 1) % tabs.length
                    : (index - 1 + tabs.length) % tabs.length;
                const next = tabs[nextIndex];
                if (!next) return;
                onSelectTab(next.id);
                tabRefs.current.get(next.id)?.focus();
                return;
              }
              if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault();
                const next = event.key === 'Home' ? tabs[0] : tabs[tabs.length - 1];
                if (!next) return;
                onSelectTab(next.id);
                tabRefs.current.get(next.id)?.focus();
                return;
              }
              if (!readOnly && event.key === 'F2') {
                event.preventDefault();
                startEditing(tab);
              }
            }}
            className={`
              diary-notes-tab shrink-0 rounded border transition-colors max-w-[10rem] sm:max-w-[12rem]
              ${
                isActive
                  ? 'border-amber-400/90 bg-amber-50 text-amber-900 font-semibold'
                  : 'border-stone-300/70 bg-white/70 text-stone-600 hover:bg-stone-50 hover:text-stone-800'
              }
            `}
            title={readOnly ? tab.title : `${tab.title} — doppio clic o F2 per rinominare`}
          >
            <span className="diary-notes-tab__label truncate">{tab.title}</span>
          </button>
        );
      })}
    </HorizontalScrollStrip>
  );
};

DiaryNotesTabs.displayName = 'DiaryNotesTabs';
