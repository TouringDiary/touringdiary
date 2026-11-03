import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpDown,
  Bot,
  CheckCircle,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Globe,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  Square,
  Target,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useCityGenerator } from '../../../hooks/useCityGenerator';
import type { useCityList } from '../../../hooks/useCityList';
import { deleteCity } from '../../../services/city/cityLifecycleService';
import { updateCityBadge, updateCityHomeOrder } from '../../../services/city/cityUpdateService';
import type { BadgeType, CityDeleteOptions, CitySummary, User } from '../../../types/index';
import { PaginationControls } from '../../common/PaginationControls';
import { CityGeneratorModal } from './CityGeneratorModal';
import { CompleteCityModal } from './CompleteCityModal';
import {
  type CityListPageScope,
  localPageAfterCityListFilterChange,
  sameCityListPageScope,
} from './cityListPageScope';
import { DeleteCityOptionsModal } from './DeleteCityOptionsModal';
import { GeoCascadingFilters, type GeoSelection } from './GeoCascadingFilters';
import { ProcessLogModal } from './ProcessLogModal';

interface CitiesListTabProps {
  list: ReturnType<typeof useCityList>;
  onEdit: (id: string) => void;
  currentUser?: User;
}

const BADGE_OPTIONS: { value: BadgeType | ''; label: string; color: string }[] = [
  { value: '', label: '-', color: 'text-slate-500' },
  { value: 'event', label: 'EVENTI', color: 'text-rose-500 font-bold' },
  { value: 'trend', label: 'TREND', color: 'text-blue-500 font-bold' },
  { value: 'season', label: 'STAGIONE', color: 'text-emerald-500 font-bold' },
  { value: 'editor', label: 'EDITOR', color: 'text-purple-500 font-bold' },
  { value: 'destination', label: 'DESTINAZIONE TOP', color: 'text-indigo-500 font-bold' },
];

const ORDER_OPTIONS = [
  { value: 0, label: '-' },
  { value: 1, label: 'CARD 1' },
  { value: 2, label: 'CARD 2' },
  { value: 3, label: 'CARD 3' },
  { value: 4, label: 'CARD 4' },
];

const AdminToast = ({
  message,
  type,
  onClose,
}: {
  message: string;
  type: 'success' | 'error';
  onClose: () => void;
}) => (
  <div
    role={type === 'success' ? 'status' : 'alert'}
    className={`fixed top-6 right-6 z-toast px-6 py-4 rounded-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-4 border ${type === 'success' ? 'bg-emerald-600 border-emerald-400' : 'bg-red-600 border-red-400'} text-white max-w-md`}
  >
    {type === 'success' ? (
      <CheckCircle className="w-6 h-6 shrink-0" />
    ) : (
      <AlertTriangle className="w-6 h-6 shrink-0" />
    )}
    <div className="font-bold text-sm">{message}</div>
    <button
      type="button"
      onClick={onClose}
      aria-label="Chiudi notifica"
      className="ml-4 hover:bg-white/20 p-1 rounded-full"
    >
      <X className="w-4 h-4" />
    </button>
  </div>
);

function SortIcon({ active, direction }: { active: boolean; direction: 'asc' | 'desc' }) {
  if (!active) return <ArrowUpDown className="ml-1 inline h-2.5 w-2.5 text-slate-600 opacity-20" />;
  return direction === 'asc' ? (
    <ChevronUp className="ml-1 inline h-2.5 w-2.5 text-amber-500" />
  ) : (
    <ChevronDown className="ml-1 inline h-2.5 w-2.5 text-amber-500" />
  );
}

function CityListSortHeader({
  id,
  label,
  center = false,
  sortKey,
  sortDir,
  onSort,
}: {
  id: keyof CitySummary;
  label: string;
  center?: boolean;
  sortKey: keyof CitySummary;
  sortDir: 'asc' | 'desc';
  onSort: (id: keyof CitySummary) => void;
}) {
  const active = sortKey === id;
  return (
    <th
      aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`border-r border-slate-800/50 p-0 whitespace-nowrap last:border-r-0 ${center ? 'text-center' : 'text-left'}`}
    >
      <button
        type="button"
        onClick={() => onSort(id)}
        className={`flex min-h-11 w-full cursor-pointer items-center gap-1 p-3 transition-colors hover:bg-slate-900 ${center ? 'justify-center' : 'justify-between'}`}
      >
        <span>{label}</span>
        <SortIcon active={active} direction={sortDir} />
      </button>
    </th>
  );
}

// --- COMPONENTE LEGENDA RIUTILIZZATO E UNIFORMATO ---
const AdminLegend = () => (
  <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl mt-4 shrink-0">
    <div className="flex flex-col md:flex-row gap-6 justify-between items-start md:items-center text-[10px] uppercase font-bold text-slate-400">
      {/* STATI */}
      <div className="flex flex-wrap gap-4">
        <span className="flex items-center gap-1.5 text-emerald-400">
          <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_5px_#10b981]"></div>{' '}
          Online (Pubblicati)
        </span>
        <span className="flex items-center gap-1.5 text-amber-500">
          <div className="w-2 h-2 rounded-full bg-amber-500 shadow-[0_0_5px_#f59e0b]"></div> Bozza
          (Con Contenuti)
        </span>
        <span className="flex items-center gap-1.5 text-red-400">
          <div className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_5px_#ef4444]"></div> Mancante
          (Scheletro)
        </span>
      </div>

      {/* AZIONI ALLINEATE AI TASTI */}
      <div className="flex flex-wrap gap-4 pt-4 md:pt-0 border-t md:border-t-0 border-slate-800 w-full md:w-auto">
        <span className="flex items-center gap-1.5" title="Generazione Nuova Città">
          <Bot className="w-3.5 h-3.5 text-purple-400" /> + Città AI - Corpo
        </span>
        <span className="flex items-center gap-1.5" title="Arricchimento Dati">
          <ScanSearch className="w-3.5 h-3.5 text-indigo-400" /> Cerca POI
        </span>
        <span className="flex items-center gap-1.5" title="Gestione Manuale">
          <Pencil className="w-3.5 h-3.5 text-slate-400" /> Edit
        </span>
      </div>
    </div>
  </div>
);

export const CitiesListTab = ({ list, onEdit, currentUser }: CitiesListTabProps) => {
  const isSuperAdmin = currentUser?.role === 'admin_all';
  const [deleteTarget, setDeleteTarget] = useState<CitySummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteToast, setDeleteToast] = useState<{
    message: string;
    type: 'success' | 'error';
  } | null>(null);
  // GENERATOR HOOK
  const generator = useCityGenerator(list.forceReload);

  // UI STATE
  const [showAiModal, setShowAiModal] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false); // NEW STATE
  const [showProcessModal, setShowProcessModal] = useState(false);
  const [processingCityName, setProcessingCityName] = useState('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastMountedRef = useRef(true);

  const confirmDeleteCity = async (options: CityDeleteOptions) => {
    if (!deleteTarget || deleteBusy) return;
    const targetName = deleteTarget.name;
    setDeleteBusy(true);
    try {
      await deleteCity(deleteTarget.id, options, targetName);
      list.forceReload();
      setDeleteTarget(null);
      setDeleteToast({ message: `Città "${targetName}" eliminata.`, type: 'success' });
    } catch (err) {
      setDeleteToast({
        message: err instanceof Error ? err.message : 'Eliminazione fallita.',
        type: 'error',
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  // NEW FILTER STATES - UNIFIED
  const [listTab, setListTab] = useState<'all' | 'published' | 'draft' | 'missing'>('all');
  const [geoFilter, setGeoFilter] = useState({
    continent: '',
    nation: '',
    region: '',
    zone: '',
    city: '',
  });

  // Internal Pagination
  const [localPage, setLocalPage] = useState(1);
  const pageScopeRef = useRef<CityListPageScope>({
    listTab,
    searchTerm: list.searchTerm,
    geo: geoFilter,
  });
  useEffect(() => {
    const nextScope: CityListPageScope = {
      listTab,
      searchTerm: list.searchTerm,
      geo: geoFilter,
    };
    const previous = pageScopeRef.current;
    if (sameCityListPageScope(previous, nextScope)) return;
    pageScopeRef.current = nextScope;
    setLocalPage((current) => localPageAfterCityListFilterChange(current, previous, nextScope));
  }, [listTab, list.searchTerm, geoFilter]);
  const LOCAL_PAGE_SIZE = 15;

  useEffect(() => {
    toastMountedRef.current = true;
    return () => {
      toastMountedRef.current = false;
      if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const dismissToast = () => {
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  };

  const showToast = (message: string, type: 'success' | 'error') => {
    if (toastTimerRef.current != null) window.clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      if (toastMountedRef.current) setToast(null);
    }, 5000);
  };

  // --- FILTERING LOGIC ---
  const filteredData = useMemo(() => {
    let data = [...list.effectiveCities];

    // 1. Text Search (Nome o Zona) - Prioritario
    if (list.searchTerm) {
      const lower = list.searchTerm.toLowerCase();
      data = data.filter(
        (c) =>
          c.name.toLowerCase().includes(lower) ||
          (c.zone ? c.zone.toLowerCase().includes(lower) : false),
      );
    }

    // 2. Geo Filters — equality on real fields only (missing/empty never matches a set filter)
    if (geoFilter.continent) data = data.filter((c) => c.continent === geoFilter.continent);
    if (geoFilter.nation) data = data.filter((c) => c.nation === geoFilter.nation);
    if (geoFilter.region) data = data.filter((c) => c.adminRegion === geoFilter.region);
    if (geoFilter.zone) data = data.filter((c) => c.zone === geoFilter.zone);
    if (geoFilter.city) data = data.filter((c) => c.name === geoFilter.city);

    // 3. Tab Status Filters
    if (listTab === 'published') {
      data = data.filter((c) => c.status === 'published');
    } else if (listTab === 'draft') {
      data = data.filter((c) => c.status !== 'published' && c.hasGeneratedContent);
    } else if (listTab === 'missing') {
      data = data.filter((c) => c.status !== 'published' && !c.hasGeneratedContent);
    }

    // 4. Sorting (sortKey è già keyof CitySummary da useCityList)
    data.sort((a, b) => {
      const rawA = a[list.sortKey];
      const rawB = b[list.sortKey];

      if (list.sortKey === 'createdAt' || list.sortKey === 'updatedAt') {
        const valA = rawA ? new Date(String(rawA)).getTime() : 0;
        const valB = rawB ? new Date(String(rawB)).getTime() : 0;
        return list.sortDir === 'asc' ? valA - valB : valB - valA;
      }

      if (typeof rawA === 'number' && typeof rawB === 'number') {
        return list.sortDir === 'asc' ? rawA - rawB : rawB - rawA;
      }

      const strA = String(rawA ?? '').toLowerCase();
      const strB = String(rawB ?? '').toLowerCase();
      return list.sortDir === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA);
    });

    return data;
  }, [list.effectiveCities, list.searchTerm, list.sortKey, list.sortDir, listTab, geoFilter]);

  const maxLocalPage = Math.max(1, Math.ceil(filteredData.length / LOCAL_PAGE_SIZE));

  // Internal Pagination Slice
  const paginatedData = useMemo(() => {
    const start = (localPage - 1) * LOCAL_PAGE_SIZE;
    return filteredData.slice(start, start + LOCAL_PAGE_SIZE);
  }, [filteredData, localPage]);

  React.useEffect(() => {
    setLocalPage((p) => Math.min(p, maxLocalPage));
  }, [maxLocalPage]);

  // --- HANDLERS ---

  const handleMagicAdd = async (name: string, poiCount: number) => {
    // Chiudi modale input
    setShowAiModal(false);
    // Setta nome per modale log
    setProcessingCityName(name);
    // Apri modale log
    setShowProcessModal(true);

    // Esegui processo (usa hook) - Passiamo la regione del filtro per disambiguazione
    await generator.executeMagicAdd(name, poiCount, currentUser, undefined, geoFilter.region);

    // A fine processo il modale log si chiude o mostra successo, e ricarica la lista
    list.forceReload();
  };

  // NEW: HANDLER COMPLETA CITTÀ
  const handleCompleteCity = async (config: { peopleCount: number; runPoiDeepScan: boolean }) => {
    if (list.selectedIds.size !== 1) {
      alert('Seleziona UNA città da completare.');
      return;
    }
    const cityId = Array.from(list.selectedIds)[0] as string;
    const cityObj = list.effectiveCities.find((c) => c.id === cityId);

    if (!cityObj) return;

    setProcessingCityName(cityObj.name);
    setShowCompleteModal(false);
    setShowProcessModal(true);

    try {
      await generator.executeCompleteCity(cityId, cityObj.name, config, currentUser);
      list.setSelectedIds(new Set()); // Reset selection
    } catch (e: unknown) {
      console.error('Errore completamento', e);
    }
  };

  const handleFixStats = async () => {
    let targets = [];
    let mode = 'missing';

    if (list.selectedIds.size > 0) {
      targets = list.effectiveCities.filter((c: CitySummary) => list.selectedIds.has(c.id));
      mode = 'force';
    } else {
      targets = list.effectiveCities.filter((c: CitySummary) => !c.visitors || c.visitors === 0);
      mode = 'missing';
    }

    if (targets.length === 0) {
      showToast(mode === 'force' ? 'Errore selezione.' : 'Nessuna città necessita fix.', 'error');
      return;
    }

    setProcessingCityName('Manutenzione Stats');
    setShowProcessModal(true);
    await generator.fixMissingStats(targets, mode);
    list.setSelectedIds(new Set());
  };

  const handleBadgeChange = async (cityId: string, newBadge: string) => {
    try {
      await updateCityBadge(cityId, newBadge || null);
      list.forceReload();
      showToast('Tipologia Badge aggiornata!', 'success');
    } catch (e: unknown) {
      showToast(`Errore: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const handleHomeOrderChange = async (cityId: string, newOrder: string) => {
    try {
      const orderNum = parseInt(newOrder, 10);
      await updateCityHomeOrder(cityId, orderNum === 0 ? null : orderNum);
      list.forceReload();
      showToast('Ordine Home Page aggiornato!', 'success');
    } catch (e: unknown) {
      showToast(`Errore: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const formatDate = (isoStr?: string) => {
    if (!isoStr) return <span className="text-slate-700 font-mono text-[9px]">--</span>;
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime()))
      return <span className="text-slate-700 font-mono text-[9px]">Err</span>;
    return <span className="font-mono text-[10px] text-slate-400">{d.toLocaleDateString()}</span>;
  };

  const counts = {
    all: list.effectiveCities.length,
    published: list.effectiveCities.filter((c: CitySummary) => c.status === 'published').length,
    draft: list.effectiveCities.filter(
      (c: CitySummary) => c.status !== 'published' && c.hasGeneratedContent,
    ).length,
    missing: list.effectiveCities.filter(
      (c: CitySummary) => c.status !== 'published' && !c.hasGeneratedContent,
    ).length,
  };

  const selectedCityForCompletion =
    list.selectedIds.size === 1
      ? list.effectiveCities.find((c) => c.id === Array.from(list.selectedIds)[0])
      : null;

  return (
    <div className="space-y-4 flex flex-col h-full overflow-hidden">
      {toast && <AdminToast message={toast.message} type={toast.type} onClose={dismissToast} />}

      {/* MODALI */}
      {showAiModal && (
        <CityGeneratorModal
          onClose={() => setShowAiModal(false)}
          onGenerate={handleMagicAdd}
          isGenerating={generator.isProcessing}
        />
      )}

      {showCompleteModal && selectedCityForCompletion && (
        <CompleteCityModal
          isOpen={true}
          onClose={() => setShowCompleteModal(false)}
          onConfirm={handleCompleteCity}
          cityName={selectedCityForCompletion.name}
        />
      )}

      {showProcessModal && (
        <ProcessLogModal
          isOpen={true}
          onClose={() => {
            setShowProcessModal(false);
            list.forceReload();
          }}
          isProcessing={generator.isProcessing}
          sessionPersistenceFailed={generator.sessionPersistenceFailed}
          logs={generator.processLog}
          reports={generator.stepReports}
          cityName={processingCityName}
        />
      )}

      {/* TOOLBAR */}
      <div className="flex flex-col gap-3 bg-slate-900 p-3 rounded-xl border border-slate-800 shrink-0 shadow-lg animate-in slide-in-from-right-4">
        {/* RIGA 1: AZIONI PRINCIPALI E RICERCA */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
          <div className="flex items-center gap-3 w-full lg:w-auto">
            <div className="relative w-full lg:w-72 group">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5 group-focus-within:text-amber-500 transition-colors" />
              <input
                type="text"
                placeholder="Cerca città..."
                value={list.searchTerm}
                onChange={(e) => list.setSearchTerm(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-[12px] text-white focus:border-amber-500 outline-none"
              />
            </div>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto w-full lg:w-auto">
            {/* TASTO COMPLETA CITTÀ (AI) - VISIBILE SOLO SE 1 CITTÀ SELEZIONATA */}
            {list.selectedIds.size === 1 && (
              <button
                type="button"
                onClick={() => setShowCompleteModal(true)}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg font-black shadow-lg flex items-center gap-2 text-[11px] uppercase tracking-wider transition-all border border-indigo-500 animate-pulse"
              >
                <Zap className="w-4 h-4 text-yellow-300 fill-yellow-300" /> COMPLETA CITTÀ (AI)
              </button>
            )}

            {/* TASTO CITTÀ AI RIPRISTINATO */}
            <button
              type="button"
              onClick={() => setShowAiModal(true)}
              className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-2 rounded-lg font-bold shadow-lg flex items-center gap-2 text-[11px] uppercase tracking-wider transition-all border border-purple-500"
            >
              <Bot className="w-4 h-4" /> + Città (AI)
            </button>

            <button
              type="button"
              onClick={() => onEdit('new')}
              className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-bold shadow-lg flex items-center gap-2 text-[11px] uppercase tracking-wider transition-all border border-emerald-500"
            >
              <Plus className="w-4 h-4" /> + Città Manuale
            </button>
            <button
              type="button"
              onClick={handleFixStats}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white px-3 py-2 rounded-lg font-bold shadow-md flex items-center gap-2 text-[10px] uppercase tracking-wide transition-all border border-slate-700"
            >
              <Target className="w-3.5 h-3.5" /> Fix Stats
            </button>
            <button
              type="button"
              onClick={list.forceReload}
              aria-label="Aggiorna elenco città"
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white p-2.5 rounded-lg border border-slate-700 transition-all"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* RIGA 2: FILTRI GEOGRAFICI A CASCATA */}
        <div className="pt-2 border-t border-slate-800/50">
          <GeoCascadingFilters
            cities={list.effectiveCities}
            value={geoFilter}
            onChange={(v: GeoSelection) => setGeoFilter(v)}
          />
        </div>
      </div>

      {/* TAB SELECTOR */}
      <div className="flex bg-slate-900 p-1 border border-slate-800 rounded-xl overflow-x-auto no-scrollbar shrink-0">
        <button
          type="button"
          onClick={() => setListTab('all')}
          className={`flex-1 py-2 text-[10px] font-bold uppercase rounded-lg transition-all whitespace-nowrap flex items-center justify-center gap-2 ${listTab === 'all' ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:text-white'}`}
        >
          <Layers className="w-3 h-3" /> Tutte ({counts.all})
        </button>
        <button
          type="button"
          onClick={() => setListTab('published')}
          className={`flex-1 py-2 text-[10px] font-bold uppercase rounded-lg transition-all whitespace-nowrap flex items-center justify-center gap-2 ${listTab === 'published' ? 'bg-emerald-600 text-white shadow' : 'text-slate-500 hover:text-emerald-400'}`}
        >
          <Globe className="w-3 h-3" /> Online ({counts.published})
        </button>
        <button
          type="button"
          onClick={() => setListTab('draft')}
          className={`flex-1 py-2 text-[10px] font-bold uppercase rounded-lg transition-all whitespace-nowrap flex items-center justify-center gap-2 ${listTab === 'draft' ? 'bg-amber-600 text-white shadow' : 'text-slate-500 hover:text-amber-400'}`}
        >
          <Pencil className="w-3 h-3" /> Bozza ({counts.draft})
        </button>
        <button
          type="button"
          onClick={() => setListTab('missing')}
          className={`flex-1 py-2 text-[10px] font-bold uppercase rounded-lg transition-all whitespace-nowrap flex items-center justify-center gap-2 ${listTab === 'missing' ? 'bg-red-600 text-white shadow' : 'text-slate-500 hover:text-red-400'}`}
        >
          <AlertOctagon className="w-3 h-3" /> Mancanti ({counts.missing})
        </button>
      </div>

      {/* TABLE */}
      <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden shadow-2xl flex flex-col flex-1 min-h-0">
        <div className="overflow-x-auto flex-1 custom-scrollbar">
          <table className="w-full text-left border-collapse table-auto">
            <thead>
              <tr className="bg-slate-950 text-slate-400 text-[10px] uppercase tracking-widest font-black sticky top-0 z-local-sticky border-b border-slate-800">
                <th className="p-3 text-center border-r border-slate-800/50 w-[40px]">
                  <button
                    type="button"
                    onClick={list.toggleAllPage}
                    aria-pressed={
                      paginatedData.length > 0 &&
                      paginatedData.every((city: CitySummary) => list.selectedIds.has(city.id))
                    }
                    aria-label={
                      paginatedData.length > 0 &&
                      paginatedData.every((city: CitySummary) => list.selectedIds.has(city.id))
                        ? 'Deseleziona tutte le città di questa pagina'
                        : 'Seleziona tutte le città di questa pagina'
                    }
                    className="p-1.5"
                  >
                    {paginatedData.length > 0 &&
                    paginatedData.every((c: CitySummary) => list.selectedIds.has(c.id)) ? (
                      <CheckSquare className="w-4 h-4 text-indigo-500" />
                    ) : (
                      <Square className="w-4 h-4 opacity-30" />
                    )}
                  </button>
                </th>
                <CityListSortHeader
                  id="continent"
                  label="Continente"
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="nation"
                  label="Nazione"
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="adminRegion"
                  label="Regione"
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="zone"
                  label="Zona"
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="name"
                  label="Città"
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <th className="p-3 text-center border-r border-slate-800/50 w-24 bg-slate-950/80 text-amber-500">
                  POSIZIONE HOME
                </th>
                <th className="p-3 text-left border-r border-slate-800/50 w-40 bg-slate-950/80">
                  BADGE HOME
                </th>
                <CityListSortHeader
                  id="status"
                  label="Stato"
                  center
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="createdAt"
                  label="Data Creazione"
                  center
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <CityListSortHeader
                  id="updatedAt"
                  label="Ultimo Update"
                  center
                  sortKey={list.sortKey}
                  sortDir={list.sortDir}
                  onSort={list.handleSort}
                />
                <th className="p-3 text-right pr-4 sticky right-0 bg-[#0f172a] shadow-[-10px_0_15px_rgba(0,0,0,0.5)]">
                  Azioni
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {paginatedData.map((city: CitySummary) => {
                const isSelected = list.selectedIds.has(city.id);
                const isMissing = !city.hasGeneratedContent && city.status !== 'published';

                return (
                  <tr
                    key={city.id}
                    className={`transition-colors group text-slate-300 ${isSelected ? 'bg-indigo-900/10' : 'hover:bg-slate-800/30'}`}
                  >
                    <td className="p-3 text-center border-r border-slate-800/30">
                      <button
                        type="button"
                        onClick={() => list.toggleSelection(city.id)}
                        aria-pressed={isSelected}
                        aria-label={
                          isSelected ? `Deseleziona ${city.name}` : `Seleziona ${city.name}`
                        }
                        className="p-1.5"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-indigo-500" />
                        ) : (
                          <Square className="w-4 h-4 opacity-20" />
                        )}
                      </button>
                    </td>
                    <td className="p-3 text-[10px] text-slate-400 border-r border-slate-800/30">
                      {city.continent || '—'}
                    </td>
                    <td className="p-3 text-[10px] text-slate-400 border-r border-slate-800/30">
                      {city.nation}
                    </td>
                    <td className="p-3 text-[10px] text-slate-400 border-r border-slate-800/30">
                      {city.adminRegion}
                    </td>
                    <td className="p-3 text-[10px] font-bold text-indigo-300 border-r border-slate-800/30">
                      {city.zone}
                    </td>
                    <td className="p-3 font-black text-white text-[12px] group-hover:text-amber-400 transition-colors border-r border-slate-800/30">
                      {city.name}
                    </td>
                    <td className="p-2 border-r border-slate-800/30 bg-slate-900/20 text-center">
                      <select
                        aria-label={`Posizione Home di ${city.name}`}
                        value={city.homeOrder || 0}
                        onChange={(e) => handleHomeOrderChange(city.id, e.target.value)}
                        className={`bg-slate-950 border border-slate-700 rounded-lg py-1 px-2 text-[11px] font-black focus:border-amber-500 outline-none cursor-pointer w-full text-center ${city.homeOrder ? 'text-amber-400 border-amber-500/50' : 'text-slate-500'}`}
                      >
                        {ORDER_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 border-r border-slate-800/30 bg-slate-900/20">
                      <div className="relative">
                        <select
                          aria-label={`Badge Home di ${city.name}`}
                          value={city.specialBadge || ''}
                          onChange={(e) => handleBadgeChange(city.id, e.target.value)}
                          className={`w-full bg-slate-950 border border-slate-700 rounded-lg py-1.5 pl-2 pr-1 text-[10px] font-black uppercase focus:border-amber-500 outline-none cursor-pointer ${
                            city.specialBadge === 'event'
                              ? 'text-rose-400'
                              : city.specialBadge === 'trend'
                                ? 'text-blue-400'
                                : city.specialBadge === 'season'
                                  ? 'text-emerald-400'
                                  : city.specialBadge === 'editor'
                                    ? 'text-purple-400'
                                    : city.specialBadge === 'destination'
                                      ? 'text-indigo-400'
                                      : 'text-slate-500'
                          }`}
                        >
                          {BADGE_OPTIONS.map((opt) => (
                            <option key={opt.label} value={opt.value} className={opt.color}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="p-3 text-center border-r border-slate-800/30">
                      {city.status === 'published' ? (
                        <span className="text-[8px] bg-emerald-900/30 text-emerald-500 px-1.5 py-0.5 rounded-full font-black uppercase">
                          Online
                        </span>
                      ) : isMissing ? (
                        <span
                          className="text-[8px] bg-red-900/30 text-red-500 px-1.5 py-0.5 rounded-full font-black uppercase"
                          title="Scheletro vuoto"
                        >
                          Mancante
                        </span>
                      ) : (
                        <span className="text-[8px] bg-amber-900/30 text-amber-500 px-1.5 py-0.5 rounded-full font-black uppercase">
                          Bozza
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center border-r border-slate-800/30 text-slate-500">
                      {formatDate(city.createdAt)}
                    </td>
                    <td className="p-3 text-center border-r border-slate-800/30 bg-slate-900/30 text-white font-bold">
                      {formatDate(city.updatedAt)}
                    </td>
                    <td className="p-3 text-right pr-2 sticky right-0 bg-[#0f172a] shadow-[-10px_0_15px_rgba(0,0,0,0.5)] group-hover:bg-[#1e293b]">
                      <div className="flex gap-1.5 justify-end items-center">
                        <button
                          type="button"
                          onClick={() => onEdit(city.id)}
                          className="bg-slate-800 hover:bg-indigo-600 text-white px-2 py-0.5 rounded-xl text-[10px] font-black border border-slate-700 uppercase transition-all shadow-md"
                        >
                          Edit
                        </button>
                        {isSuperAdmin ? (
                          <button
                            type="button"
                            disabled={deleteBusy}
                            onClick={() => setDeleteTarget(city)}
                            className="bg-red-950 hover:bg-red-700 text-red-200 px-2 py-0.5 rounded-xl text-[10px] font-black border border-red-900 uppercase transition-all shadow-md inline-flex items-center gap-1"
                            title="Elimina città (admin_all)"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden />
                            Del
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <PaginationControls
        currentPage={localPage}
        maxPage={maxLocalPage}
        onNext={() => setLocalPage((p) => Math.min(maxLocalPage, p + 1))}
        onPrev={() => setLocalPage((p) => Math.max(1, p - 1))}
        totalItems={filteredData.length}
      />

      <AdminLegend />

      {deleteTarget ? (
        <DeleteCityOptionsModal
          isOpen={Boolean(deleteTarget)}
          cityName={deleteTarget.name}
          onClose={() => {
            if (!deleteBusy) setDeleteTarget(null);
          }}
          busy={deleteBusy}
          onConfirm={(options) => void confirmDeleteCity(options)}
        />
      ) : null}

      {deleteToast ? (
        <AdminToast
          message={deleteToast.message}
          type={deleteToast.type}
          onClose={() => setDeleteToast(null)}
        />
      ) : null}
    </div>
  );
};
