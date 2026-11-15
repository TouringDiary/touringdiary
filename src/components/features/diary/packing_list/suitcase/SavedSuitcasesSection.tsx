import type { User } from '@supabase/supabase-js';
import type React from 'react';
import type { Suitcase } from '@/types/suitcase';
import { SuitcaseCard } from './SuitcaseCard';

import { TemplatePreview } from './TemplatePreview';

const SavedSuitcaseCard: React.FC<{
  suitcase: Suitcase;
  isActive: boolean;
  isCloning: boolean;
  isDiaryAssociable: boolean;
  currentUser?: SavedSuitcasesSectionProps['currentUser'];
  onOpenSuitcase: (id: string) => void;
  onViewSuitcase: (id: string) => void;
  onRequestAssociate?: (id: string) => void;
  onDeleteSuitcase: (id: string) => void;
  onDuplicateSuitcase?: (id: string) => void;
  onSelect: () => void;
}> = ({
  suitcase,
  isActive,
  isCloning,
  isDiaryAssociable,
  currentUser,
  onOpenSuitcase,
  onViewSuitcase,
  onRequestAssociate,
  onDeleteSuitcase,
  onDuplicateSuitcase,
  onSelect,
}) => {
  return (
    <SuitcaseCard
      suitcase={suitcase}
      variant="saved"
      isActive={isActive}
      isCloning={isCloning}
      isDiaryAssociable={isDiaryAssociable}
      onOpen={onOpenSuitcase}
      onView={onViewSuitcase}
      onAssociate={onRequestAssociate}
      onDelete={onDeleteSuitcase}
      onDuplicate={onDuplicateSuitcase}
      onSelect={onSelect}
      currentUser={currentUser}
    />
  );
};

interface SavedSuitcasesSectionProps {
  savedSuitcases: Suitcase[];
  isLoading: boolean;
  onOpenSuitcase: (id: string) => void;
  onViewSuitcase: (id: string) => void;
  onRequestAssociate?: (id: string) => void;
  onDeleteSuitcase: (id: string) => void;
  onDuplicateSuitcase?: (id: string) => void;
  isCloning?: boolean;
  isDiaryAssociable?: boolean;
  currentUser?: User | null;
  hoveredItemId: string | null;
  onHover: (id: string | null) => void;
  onAddCategory: (id: string) => void;
}

export const SavedSuitcasesSection: React.FC<SavedSuitcasesSectionProps> = ({
  savedSuitcases,
  isLoading,
  onOpenSuitcase,
  onViewSuitcase,
  onRequestAssociate,
  onDeleteSuitcase,
  onDuplicateSuitcase,
  isCloning = false,
  isDiaryAssociable = true,
  currentUser,
  hoveredItemId,
  onHover,
  onAddCategory,
}) => {
  const hoveredSuitcase =
    savedSuitcases.find((suitcase) => suitcase.id === hoveredItemId) ?? savedSuitcases[0] ?? null;
  const activeSuitcaseId = hoveredSuitcase?.id ?? null;

  return (
    <div>
      {isLoading && (
        <div className="text-center py-8">
          <p className="text-xs text-slate-500">Caricamento...</p>
        </div>
      )}

      {!isLoading && savedSuitcases.length === 0 && (
        <div className="text-center py-8 bg-slate-900/40 rounded-2xl border border-dashed border-slate-800">
          <p className="text-xs text-slate-500">Nessuna valigia salvata trovata.</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-8 items-start relative max-w-[1280px] mx-auto w-full px-4 lg:px-0">
        {/* Lista valigie */}
        <ul aria-label="Valigie salvate" className="flex flex-col gap-3 list-none m-0 p-0">
          {savedSuitcases.map((s) => (
            <li key={s.id} className="list-none">
              <SavedSuitcaseCard
                suitcase={s}
                isActive={s.id === activeSuitcaseId}
                isCloning={isCloning}
                isDiaryAssociable={isDiaryAssociable}
                currentUser={currentUser}
                onOpenSuitcase={onOpenSuitcase}
                onViewSuitcase={onViewSuitcase}
                onRequestAssociate={onRequestAssociate}
                onDeleteSuitcase={onDeleteSuitcase}
                onDuplicateSuitcase={onDuplicateSuitcase}
                onSelect={() => onHover(s.id)}
              />
            </li>
          ))}
        </ul>

        {/* Preview dinamica */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {hoveredSuitcase ? `Anteprima: ${hoveredSuitcase.title}` : 'Nessuna anteprima'}
        </div>
        <div className="block animate-in fade-in slide-in-from-bottom-4 duration-500">
          <TemplatePreview
            template={hoveredSuitcase}
            sourceTab="saved"
            onAddCategory={onAddCategory}
          />
        </div>
      </div>
    </div>
  );
};
