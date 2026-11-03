import { useRef, useState } from 'react';
import {
  POI_STATUS_VALUES,
  POI_SUBCATEGORY_VALUES,
  VERIFIED_RELIABILITY_MAP,
} from '../../constants/governance';
import { enrichStagingPoi } from '../../services/ai/generators/poiGenerator';
import { getCorrectCategory } from '../../services/ai/utils/taxonomyUtils';
import {
  deleteSinglePoi,
  getPoisByCityId,
  getPoisForDeepScan,
  saveSinglePoi,
} from '../../services/cityService';
import type { PointOfInterest, User } from '../../types/index';

interface UsePoiActionsProps {
  cityId: string;
  refreshData: () => Promise<void>;
  selectedIds: Set<string>;
  setSelectedIds: (ids: Set<string>) => void;
}

const BULK_POI_RPC_CONCURRENCY = 4;

function isPoiUiStatus(value: string): value is NonNullable<PointOfInterest['status']> {
  return (POI_STATUS_VALUES as readonly string[]).includes(value);
}

function readUnknownErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string') return message;
  }
  return '';
}

async function runPoiBulkWithConcurrency(
  ids: string[],
  concurrency: number,
  task: (id: string) => Promise<void>,
): Promise<{ succeeded: string[]; failed: string[] }> {
  const succeeded: string[] = [];
  const failed: string[] = [];
  for (let i = 0; i < ids.length; i += concurrency) {
    const batch = ids.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (id) => {
        try {
          await task(id);
          succeeded.push(id);
        } catch {
          failed.push(id);
        }
      }),
    );
  }
  return { succeeded, failed };
}

export const usePoiActions = ({
  cityId,
  refreshData,
  selectedIds,
  setSelectedIds,
}: UsePoiActionsProps) => {
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [isFixingTaxonomy, setIsFixingTaxonomy] = useState(false);
  const [genStatus, setGenStatus] = useState('');

  // Riferimento per interrompere processi lunghi
  const stopSignalRef = useRef(false);

  // --- SINGLE ACTIONS ---

  const savePoi = async (poi: PointOfInterest, currentUser?: User) => {
    setIsSaving(true);
    try {
      await saveSinglePoi(poi, cityId, currentUser);
      await refreshData();
      return true;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Errore sconosciuto';
      alert(`Errore salvataggio: ${msg}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const deletePoi = async (id: string) => {
    setIsDeleting(true);
    try {
      await deleteSinglePoi(id);
      await refreshData();
      return true;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Errore sconosciuto';
      alert(`Errore eliminazione: ${msg}`);
      return false;
    } finally {
      setIsDeleting(false);
    }
  };

  // --- BULK ACTIONS ---

  const bulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    try {
      const targets = Array.from(selectedIds);
      const { succeeded, failed } = await runPoiBulkWithConcurrency(
        targets,
        BULK_POI_RPC_CONCURRENCY,
        (id) => deleteSinglePoi(id),
      );

      const nextSelection = new Set(selectedIds);
      for (const id of succeeded) nextSelection.delete(id);
      setSelectedIds(nextSelection);
      await refreshData();
      if (failed.length > 0) {
        alert(
          `Eliminazione multipla parziale: ${succeeded.length} ok, ${failed.length} falliti. Selezionati aggiornati.`,
        );
      }
    } catch (_e: unknown) {
      alert('Errore eliminazione multipla.');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const bulkStatusChange = async (
    targetStatus: PointOfInterest['status'],
    getPoiById: (id: string) => PointOfInterest | undefined,
    currentUser?: User,
  ) => {
    if (selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    try {
      const targets = Array.from(selectedIds);
      const { succeeded, failed } = await runPoiBulkWithConcurrency(
        targets,
        BULK_POI_RPC_CONCURRENCY,
        async (id) => {
          const poi = getPoiById(id);
          if (!poi) {
            throw new Error(`POI non trovato: ${id}`);
          }
          await saveSinglePoi({ ...poi, status: targetStatus }, cityId, currentUser, {
            primaryImage: 'preserve_assignment',
          });
        },
      );

      const nextSelection = new Set(selectedIds);
      for (const id of succeeded) nextSelection.delete(id);
      setSelectedIds(nextSelection);
      await refreshData();
      if (failed.length > 0) {
        alert(
          `Cambio stato parziale: ${succeeded.length} ok, ${failed.length} falliti. Selezione aggiornata.`,
        );
      }
    } catch (_e) {
      alert('Errore cambio stato multiplo.');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const bulkResetImages = async (
    getPoiById: (id: string) => PointOfInterest | undefined,
    currentUser?: User,
  ) => {
    if (selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    setGenStatus('Reset immagini...');
    try {
      const targets = Array.from(selectedIds);
      const { succeeded, failed } = await runPoiBulkWithConcurrency(
        targets,
        BULK_POI_RPC_CONCURRENCY,
        async (id) => {
          const poi = getPoiById(id);
          if (!poi) {
            throw new Error(`POI non trovato: ${id}`);
          }
          await saveSinglePoi({ ...poi, imageUrl: '' }, cityId, currentUser, {
            primaryImage: 'revoke_if_cleared',
          });
        },
      );
      const nextSelection = new Set(selectedIds);
      for (const id of succeeded) nextSelection.delete(id);
      setSelectedIds(nextSelection);
      await refreshData();
      if (failed.length > 0) {
        alert(
          `Reset immagini parziale: ${succeeded.length} ok, ${failed.length} falliti. Selezione aggiornata.`,
        );
      }
    } catch (_e: unknown) {
      alert('Errore reset immagini.');
    } finally {
      setIsBulkProcessing(false);
      setGenStatus('');
    }
  };

  const fixTaxonomy = async () => {
    setIsFixingTaxonomy(true);
    setGenStatus('Analisi tassonomia...');
    try {
      let fixedCount = 0;
      const allPois = await getPoisByCityId(cityId);

      for (const p of allPois) {
        const correctCat = getCorrectCategory(p.subCategory || '', p.category, p.name);
        if (correctCat !== p.category) {
          await saveSinglePoi({ ...p, category: correctCat }, cityId, undefined, {
            primaryImage: 'preserve_assignment',
          });
          fixedCount++;
        }
      }

      if (fixedCount > 0) {
        alert(`Tassonomia corretta per ${fixedCount} POI.`);
        await refreshData();
      } else {
        alert('Tassonomia già corretta per tutti i POI.');
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Errore sconosciuto';
      alert(`Errore fix tassonomia: ${msg}`);
    } finally {
      setIsFixingTaxonomy(false);
      setGenStatus('');
    }
  };

  // --- DAILY DEEP SCAN (BONIFICA GIORNALIERA CON LOGICA "+") ---
  const executeDailyDeepScan = async (cityName: string, currentUser?: User) => {
    setIsBulkProcessing(true);
    stopSignalRef.current = false;
    setGenStatus('Avvio bonifica Pro...');

    let processedCount = 0;
    let quotaExceeded = false;
    let stalled = false;
    const failedIds = new Set<string>();

    try {
      // Ciclo a blocchi di 5 per non saturare subito se la quota è bassa
      while (!stopSignalRef.current && !quotaExceeded) {
        // 1. Fetch batch di POI che NON hanno il flag "+"
        const batch = await getPoisForDeepScan(cityId, 5);
        const pending = batch.filter((poi) => !failedIds.has(poi.id));

        if (batch.length === 0) {
          setGenStatus('Tutti i POI sono stati bonificati!');
          break;
        }
        if (pending.length === 0) {
          stalled = true;
          setGenStatus(`Bonifica fermata: ${failedIds.size} luoghi non aggiornati.`);
          break;
        }

        for (const poi of pending) {
          if (stopSignalRef.current) break;

          setGenStatus(`Bonifica: ${poi.name}...`);

          try {
            // 2. Chiamata Gemini Pro + Search (useSearch = true)
            // Questa chiamata ora ritorna anche un turismoInterest aggiornato basato sui fatti reali
            const enriched = await enrichStagingPoi(poi.name, cityName, poi.category, true);

            // 3. Calcolo Nuovo Status "Bonificato"
            // Prendiamo l'interesse calcolato da Pro (high/medium/low) e aggiungiamo il "+"
            // Questo "+" impedisce che venga ripescato dalla query, ma preserva l'info sull'importanza.
            const rawInterest: NonNullable<PointOfInterest['tourismInterest']> =
              enriched.tourismInterest ?? 'medium';
            const newReliability: PointOfInterest['aiReliability'] =
              VERIFIED_RELIABILITY_MAP[rawInterest];

            let finalStatus: PointOfInterest['status'] | undefined = poi.status;
            const enrichedStatusRaw =
              typeof enriched.status === 'string' ? enriched.status.trim().toLowerCase() : '';
            if (isPoiUiStatus(enrichedStatusRaw)) {
              finalStatus = enrichedStatusRaw;
            }
            let finalReliability = newReliability;

            if (finalStatus === 'needs_check') {
              // Bonificato ma resta needs_check: low+ esce dalla coda getPoisForDeepScan (ai_reliability NOT LIKE '%+%').
              finalReliability = 'low+';
            }

            // 4. Update POI con i nuovi dati e il flag
            const updatedPoi: PointOfInterest = {
              ...poi,
              description: enriched.description || poi.description,
              address: enriched.address || poi.address,
              visitDuration: enriched.visitDuration || poi.visitDuration,
              priceLevel: enriched.priceLevel || poi.priceLevel,
              category: enriched.category || poi.category,
              subCategory: (POI_SUBCATEGORY_VALUES as readonly string[]).includes(
                enriched.rawSubCategory,
              )
                ? (enriched.rawSubCategory as PointOfInterest['subCategory'])
                : poi.subCategory,

              // IL FLAG CRITICO: Reliability con "+" (es. high+, medium+, low+)
              aiReliability: finalReliability,

              // Aggiorniamo anche il campo esplicito tourismInterest per coerenza UI
              tourismInterest: rawInterest,

              updatedBy: 'Daily Deep Scan (Pro)',
              updatedAt: new Date().toISOString(),

              status: finalStatus,
            };

            await saveSinglePoi(updatedPoi, cityId, currentUser, {
              primaryImage: 'preserve_assignment',
            });
            const savedPoiId = updatedPoi.id.trim();
            if (savedPoiId) {
              const { schedulePoiRealImageDiscovery } = await import(
                '../../services/poi/poiRealImageDiscoveryService'
              );
              schedulePoiRealImageDiscovery(savedPoiId, cityId, 'bonifica', cityName);
            }
            processedCount++;

            // Piccola pausa per cortesia API
            await new Promise((r) => setTimeout(r, 1500));
          } catch (e: unknown) {
            const errMsg = readUnknownErrorMessage(e);
            // Gestione Quota
            if (errMsg.includes('429') || errMsg.toLowerCase().includes('quota')) {
              quotaExceeded = true;
              console.warn('QUOTA EXCEEDED - Stopping Daily Scan');
              break;
            }
            failedIds.add(poi.id);
            console.error(`Errore bonifica ${poi.name}`, e);
          }
        }

        // Aggiorna la vista dopo ogni batch
        await refreshData();
      }

      if (quotaExceeded) {
        alert(
          `⚠️ QUOTA AI ESAURITA.\n\nIl processo si è fermato dopo aver bonificato ${processedCount} POI.\nI progressi sono salvati (flag '+').\n\nRiprendi domani.`,
        );
      } else if (stopSignalRef.current) {
        alert(`Processo interrotto manualmente. Bonificati: ${processedCount}`);
      } else if (stalled) {
        alert(
          `Bonifica fermata dopo ${processedCount} salvataggi. ${failedIds.size} luoghi non sono stati aggiornati e restano in coda.`,
        );
      } else {
        alert(`✅ Bonifica completata! Nessun altro POI da verificare. Totale: ${processedCount}`);
      }
    } catch (e) {
      console.error('Errore generico Daily Scan', e);
      alert('Errore imprevisto durante la bonifica.');
    } finally {
      setIsBulkProcessing(false);
      setGenStatus('');
    }
  };

  const stopBulkProcess = () => {
    stopSignalRef.current = true;
    setGenStatus('Interruzione in corso...');
  };

  return {
    // State
    isSaving,
    isDeleting,
    isBulkProcessing,
    isFixingTaxonomy,
    genStatus,
    setGenStatus,

    // Actions
    savePoi,
    deletePoi,
    bulkDelete,
    bulkStatusChange,
    bulkResetImages,
    fixTaxonomy,
    executeDailyDeepScan,
    stopBulkProcess,
  };
};
