import { StickyNote, Trash2 } from 'lucide-react';
import React, { useCallback, useId, useMemo, useState } from 'react';
import { DeleteConfirmationModal } from '@/components/common/DeleteConfirmationModal';
import { useCollaborationReadOnly } from '@/context/CollaborationLiveContext';
import { useUser } from '@/context/UserContext';
import {
  addDiaryNoteTab,
  deleteDiaryNoteTab,
  duplicateDiaryNoteTab,
  getActiveTabDocument,
  moveDiaryNoteTabBefore,
  moveDiaryNoteTabToEnd,
  normalizeDiaryNotesState,
  renameDiaryNoteTab,
  setActiveTabId,
  updateActiveTabDocument,
} from '@/domain/diary/diaryNotesState';
import type { DiaryNotesDocument, DiaryNotesState } from '@/types/models/DiaryNotes';
import { DiaryNotesChecklistStatsBar } from './DiaryNotesChecklistStatsBar';
import { DiaryNotesEditor } from './DiaryNotesEditor';
import { DiaryNotesTabs } from './DiaryNotesTabs';

export interface DiaryNotesPanelProps {
  notesState: DiaryNotesState | null | undefined;
  onNotesStateChange: (state: DiaryNotesState) => void;
  isActive?: boolean;
  /** True mentre il permesso della risorsa non è ancora concesso. */
  permissionReadOnly?: boolean;
}

/**
 * Shell dell'area NOTE del Diario — header, tab, editor Rich Text.
 */
export const DiaryNotesPanel: React.FC<DiaryNotesPanelProps> = React.memo(
  ({ notesState, onNotesStateChange, isActive = true, permissionReadOnly = false }) => {
    const { user } = useUser();
    const authorId = user?.role !== 'guest' ? user?.id : undefined;
    const collaborationReadOnly = useCollaborationReadOnly() || permissionReadOnly;

    const [deleteTabId, setDeleteTabId] = useState<string | null>(null);

    const state = useMemo(() => normalizeDiaryNotesState(notesState), [notesState]);
    const notesPanelId = useId();
    const activeTabDomId = `${notesPanelId}-tab-${state.activeTabId}`;

    const activeDocument = useMemo(() => getActiveTabDocument(state), [state]);

    const handleDocumentChange = useCallback(
      (document: DiaryNotesDocument) => {
        onNotesStateChange(updateActiveTabDocument(state, document, authorId));
      },
      [authorId, onNotesStateChange, state],
    );

    const handleSelectTab = useCallback(
      (tabId: string) => {
        onNotesStateChange(setActiveTabId(state, tabId));
      },
      [onNotesStateChange, state],
    );

    const handleAddTab = useCallback(() => {
      if (collaborationReadOnly) return;
      onNotesStateChange(addDiaryNoteTab(state, authorId));
    }, [authorId, collaborationReadOnly, onNotesStateChange, state]);

    const handleRenameTab = useCallback(
      (tabId: string, title: string) => {
        if (collaborationReadOnly) return;
        onNotesStateChange(renameDiaryNoteTab(state, tabId, title));
      },
      [collaborationReadOnly, onNotesStateChange, state],
    );

    const handleDuplicateTab = useCallback(
      (tabId: string) => {
        if (collaborationReadOnly) return;
        onNotesStateChange(duplicateDiaryNoteTab(state, tabId, authorId));
      },
      [authorId, collaborationReadOnly, onNotesStateChange, state],
    );

    const handleMoveTabBefore = useCallback(
      (tabId: string, beforeTabId: string) => {
        if (collaborationReadOnly) return;
        onNotesStateChange(moveDiaryNoteTabBefore(state, tabId, beforeTabId));
      },
      [collaborationReadOnly, onNotesStateChange, state],
    );

    const handleMoveTabToEnd = useCallback(
      (tabId: string) => {
        if (collaborationReadOnly) return;
        onNotesStateChange(moveDiaryNoteTabToEnd(state, tabId));
      },
      [collaborationReadOnly, onNotesStateChange, state],
    );

    const confirmDeleteTab = useCallback(() => {
      if (!deleteTabId || collaborationReadOnly) return;
      onNotesStateChange(deleteDiaryNoteTab(state, deleteTabId));
      setDeleteTabId(null);
    }, [collaborationReadOnly, deleteTabId, onNotesStateChange, state]);

    return (
      <div className="w-full flex-1 min-w-0 flex flex-col min-h-0 px-1.5 sm:px-2 select-text">
        <DeleteConfirmationModal
          isOpen={!!deleteTabId}
          onClose={() => setDeleteTabId(null)}
          onConfirm={confirmDeleteTab}
          title="Eliminare definitivamente?"
          message="L'operazione non può essere annullata."
          confirmLabel="Elimina"
          cancelLabel="Annulla"
          variant="danger"
          icon={<Trash2 className="w-8 h-8 text-red-500" />}
        />

        <header className="h-7 flex items-center gap-1.5 shrink-0">
          <StickyNote className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600" aria-hidden />
          <h2 className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-stone-600">
            Note di viaggio
          </h2>
        </header>

        <DiaryNotesTabs
          tabs={state.tabs}
          activeTabId={state.activeTabId}
          panelId={notesPanelId}
          onSelectTab={handleSelectTab}
          onAddTab={handleAddTab}
          onRenameTab={handleRenameTab}
          onDuplicateTab={handleDuplicateTab}
          onMoveTabBefore={handleMoveTabBefore}
          onMoveTabToEnd={handleMoveTabToEnd}
          onDeleteTab={setDeleteTabId}
          readOnly={collaborationReadOnly}
        />

        <section
          id={notesPanelId}
          role="tabpanel"
          aria-labelledby={activeTabDomId}
          className="flex-1 min-h-0 flex flex-col overflow-hidden mt-1 rounded-sm border border-stone-300/70 bg-white/95 shadow-inner"
        >
          <DiaryNotesChecklistStatsBar document={activeDocument} />
          <DiaryNotesEditor
            document={activeDocument}
            onDocumentChange={handleDocumentChange}
            isActive={isActive}
            readOnly={collaborationReadOnly}
          />
        </section>
      </div>
    );
  },
);

DiaryNotesPanel.displayName = 'DiaryNotesPanel';
