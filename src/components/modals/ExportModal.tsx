import FileSaver from 'file-saver';
import {
  AlertTriangle,
  CheckSquare,
  Download,
  Edit3,
  FileText,
  Image as ImageIcon,
  LayoutList,
  Link,
  Loader2,
  type LucideIcon,
  Printer,
  QrCode,
  Sparkles,
  Square,
} from 'lucide-react';
import type React from 'react';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { diaryNotesHasMeaningfulContent } from '@/components/features/diary/notes/diaryNotesDocumentToPlainText';
import { diaryNotesNodeKey } from '@/components/features/diary/notes/diaryNotesNodeKey';
import { BaseFullscreenModalShell } from '@/components/modals/shell/BaseFullscreenModalShell';
import { publicSiteHost } from '@/config/publicSite';
import { useItinerary } from '@/context/ItineraryContext';
import { normalizeDiaryNotesState } from '@/domain/diary/diaryNotesState';
import { useDynamicStyles } from '@/hooks/useDynamicStyles';
import type { DiaryNotesNode } from '@/types/models/DiaryNotes';
import { useLogoRasterizer } from '../../hooks/useLogoRasterizer';
import { ensureNodePdfPolyfills } from '../../utils/ensureNodePdfPolyfills';
import {
  buildExportFilename,
  generateTextFile,
  generateWordDocument,
  isCoverImage,
} from '../../utils/exportGenerators';
import {
  exportDownloadIsCurrent,
  exportGenerationStillCurrent,
  exportPreparationRevision,
  exportPreparedResultIsCurrent,
} from '../../utils/exportPreparationRevision';
import { buildHeroCoverCollagePlan } from '../../utils/heroCoverCollagePlan';
import {
  logPdfImagePipeline,
  runWithPdfPipelineWarningCapture,
  summarizeProcessedImage,
} from '../../utils/pdfImagePipelineLog';
import {
  type CityVisualInfo,
  type PreparedItinerary,
  type PreparedItineraryItem,
  prepareItineraryForPdf,
} from '../../utils/pdfUtils';
import {
  PREVIEW_A4_WIDTH_PX,
  PREVIEW_PHOTO_SIDE_H,
  PREVIEW_TIMELINE_MAIN_FLEX,
  PREVIEW_TIMELINE_SIDE_FLEX,
  type PreviewFlowBlock,
  type PreviewMeasure,
  packPreviewBlocksIntoPages,
  previewBlockKey,
  previewContentWidth,
  previewMeasure,
} from './exportPreviewLayout';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ExportFormat = 'pdf' | 'docx' | 'txt';
const EXPORT_FORMATS: ExportFormat[] = ['pdf', 'docx', 'txt'];

type ExportOptionKey =
  | 'coverIllustrated'
  | 'details'
  | 'photos'
  | 'qrCodes'
  | 'summary'
  | 'notes'
  | 'resources'
  | 'travelNotes';

/** Formati in cui ciascuna opzione Ã¨ semanticamente applicabile (TXT Ã¨ solo testo piano). */
const EXPORT_OPTION_FORMATS: Record<ExportOptionKey, readonly ExportFormat[]> = {
  coverIllustrated: ['pdf', 'docx'],
  details: ['pdf', 'docx'],
  photos: ['pdf', 'docx'],
  qrCodes: ['pdf', 'docx'],
  summary: ['pdf', 'docx'],
  notes: ['pdf', 'docx'],
  resources: ['pdf', 'docx'],
  travelNotes: ['pdf', 'docx'], // TXT: sempre incluse nel dump testuale (generateTextFile)
};

/** Opzioni omesse dal pannello (non mostrate come riga disabilitata) se il formato corrente non le supporta.
 *  Oggi: solo `travelNotes` — nascosta in TXT; visibile in PDF/DOCX.
 *  Le altre opzioni restano in elenco e usano `disabled` quando non applicabili. */
const EXPORT_OPTIONS_HIDDEN_WHEN_UNSUPPORTED = new Set<ExportOptionKey>(['travelNotes']);

const isExportOptionApplicable = (key: ExportOptionKey, format: ExportFormat): boolean =>
  EXPORT_OPTION_FORMATS[key].includes(format);

/** True se la riga opzione va renderizzata; false = formato non supportato e riga nascosta. */
const shouldRenderExportOption = (key: ExportOptionKey, format: ExportFormat): boolean =>
  !EXPORT_OPTIONS_HIDDEN_WHEN_UNSUPPORTED.has(key) || isExportOptionApplicable(key, format);

interface OptionRowProps {
  label: string;
  icon: LucideIcon;
  active: boolean;
  onClick: () => void;
  desc: string;
  disabled?: boolean;
}

function renderNoteInline(node: DiaryNotesNode, key: string): React.ReactNode {
  if (node.type !== 'text') {
    const children = node.content ?? [];
    if (children.length === 0) return null;
    return (
      <Fragment key={key}>
        {children.map((child, index) =>
          renderNoteInline(child, diaryNotesNodeKey(child, children, index)),
        )}
      </Fragment>
    );
  }

  const marks = node.marks ?? [];
  const href = marks.find((mark) => mark.type === 'link')?.attrs?.href;
  const textColor = marks.find((mark) => mark.type === 'textStyle')?.attrs?.color;
  let content: React.ReactNode =
    typeof href === 'string' && href !== node.text ? `${node.text ?? ''} (${href})` : node.text;

  if (marks.some((mark) => mark.type === 'bold'))
    content = <strong key={`${key}-b`}>{content}</strong>;
  if (marks.some((mark) => mark.type === 'italic')) content = <em key={`${key}-i`}>{content}</em>;
  if (marks.some((mark) => mark.type === 'strike')) content = <s key={`${key}-s`}>{content}</s>;
  if (marks.some((mark) => mark.type === 'underline')) content = <u key={`${key}-u`}>{content}</u>;
  if (typeof textColor === 'string') {
    content = (
      <span key={`${key}-c`} style={{ color: textColor }}>
        {content}
      </span>
    );
  }

  return <span key={key}>{content}</span>;
}

function renderNoteBlock(node: DiaryNotesNode, key: string): React.ReactNode {
  if (node.type === 'heading') {
    const children = node.content ?? [];
    return (
      <h3 key={key} className="mt-4 mb-2 text-base font-bold text-slate-900">
        {children.map((child, index) =>
          renderNoteInline(child, diaryNotesNodeKey(child, children, index)),
        )}
      </h3>
    );
  }

  if (node.type === 'paragraph') {
    const children = node.content ?? [];
    return (
      <p key={key} className="mb-2 text-sm leading-relaxed text-slate-700">
        {children.map((child, index) =>
          renderNoteInline(child, diaryNotesNodeKey(child, children, index)),
        )}
      </p>
    );
  }

  if (node.type === 'bulletList' || node.type === 'orderedList') {
    const ListTag = node.type === 'orderedList' ? 'ol' : 'ul';
    const items = node.content ?? [];
    return (
      <ListTag
        key={key}
        className={`mb-3 pl-5 text-sm text-slate-700 ${node.type === 'orderedList' ? 'list-decimal' : 'list-disc'}`}
      >
        {items.map((item, index) => {
          const itemChildren = item.content ?? [];
          return (
            <li key={diaryNotesNodeKey(item, items, index)} className="mb-1">
              {itemChildren.map((child, childIndex) =>
                renderNoteBlock(child, diaryNotesNodeKey(child, itemChildren, childIndex)),
              )}
            </li>
          );
        })}
      </ListTag>
    );
  }

  if (node.type === 'taskList') {
    const items = node.content ?? [];
    return (
      <div key={key} className="mb-3 space-y-1">
        {items.map((item, index) => {
          const itemChildren = item.content ?? [];
          return (
            <div
              key={diaryNotesNodeKey(item, items, index)}
              className="flex gap-2 text-sm text-slate-700"
            >
              <span className="font-mono">{item.attrs?.checked === true ? '[x]' : '[ ]'}</span>
              <div>
                {itemChildren.map((child, childIndex) =>
                  renderNoteBlock(child, diaryNotesNodeKey(child, itemChildren, childIndex)),
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const children = node.content ?? [];
  if (children.length === 0) return null;
  return (
    <Fragment key={key}>
      {children.map((child, index) =>
        renderNoteBlock(child, diaryNotesNodeKey(child, children, index)),
      )}
    </Fragment>
  );
}

function renderTravelNotesTabInline(title: string, nodes: DiaryNotesNode[]) {
  return (
    <section className="mb-4 border-b border-slate-100 pb-3 last:mb-0 last:border-0 last:pb-0">
      <h3 className="mb-2 text-base font-bold text-slate-900">{title}</h3>
      {nodes.length > 0 ? (
        nodes.map((node, index) => renderNoteBlock(node, diaryNotesNodeKey(node, nodes, index)))
      ) : (
        <p className="text-sm text-slate-400 italic">Nessun contenuto.</p>
      )}
    </section>
  );
}

const PreviewA4Sheet = ({
  children,
  pageNumber,
  totalPages,
  measure,
}: {
  children: React.ReactNode;
  pageNumber: number;
  totalPages: number;
  measure: PreviewMeasure;
}) => (
  <div className="mx-auto w-full" style={{ width: measure.pageWidth }}>
    <div
      className="flex flex-col overflow-hidden bg-white text-slate-800 shadow-2xl"
      style={{
        width: measure.pageWidth,
        height: measure.pageHeight,
        padding: measure.pagePad,
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
      {/* Footer editoriale: allineato al PDF (separatore + Pagina X di Y) */}
      <footer
        className="flex shrink-0 flex-col items-center justify-end"
        style={{ height: measure.footer }}
      >
        <div className="mb-2 w-full border-t border-slate-200" />
        <span className="text-[10px] tracking-wide text-slate-400">
          Pagina {pageNumber} di {totalPages}
        </span>
      </footer>
    </div>
  </div>
);

export const ExportModal = ({ isOpen, onClose }: ExportModalProps) => {
  const { itinerary } = useItinerary();
  // Usa ExportLogo con dimensioni appropriate per la rasterizzazione
  const logoBase64 = useLogoRasterizer();

  // STATO OPZIONI
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [options, setOptions] = useState({
    coverIllustrated: true,
    photos: true,
    qrCodes: true,
    summary: true,
    details: true,
    notes: true,
    resources: true,
    travelNotes: false,
  });

  const [isPreparing, setIsPreparing] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preparedDoc, setPreparedDoc] = useState<PreparedItinerary | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [failurePhase, setFailurePhase] = useState<'prepare' | 'pdf' | 'docx' | null>(null);
  const [previewScroller, setPreviewScroller] = useState<HTMLDivElement | null>(null);
  const [previewAvailableWidth, setPreviewAvailableWidth] = useState(PREVIEW_A4_WIDTH_PX);
  const measure = useMemo(() => previewMeasure(previewAvailableWidth), [previewAvailableWidth]);

  useLayoutEffect(() => {
    if (!previewScroller) return;
    const update = () => {
      const styles = getComputedStyle(previewScroller);
      const padX =
        (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0);
      const available = previewScroller.clientWidth - padX;
      setPreviewAvailableWidth((current) => {
        const next = previewContentWidth(available, current);
        return current === next ? current : next;
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(previewScroller);
    return () => observer.disconnect();
  }, [previewScroller]);

  const filterSectionLabel10Style = useDynamicStyles('filter_section_title', true);

  const prepareRequest = useRef(0);
  const generationRequest = useRef(0);
  const itineraryRef = useRef(itinerary);
  itineraryRef.current = itinerary;
  // Aggiornati nel render: valgono già nell'intervallo prima della cleanup di `isOpen`.
  const modalOpen = useRef(isOpen);
  const exportSession = useRef(0);
  const exportWasOpen = useRef(isOpen);
  if (exportWasOpen.current && !isOpen) exportSession.current += 1;
  exportWasOpen.current = isOpen;
  modalOpen.current = isOpen;
  const startPdfPreparationRef = useRef<(forceFullImages: boolean) => Promise<void>>(
    async () => {},
  );
  const trackedItineraryId = useRef<string | null | undefined>(undefined);
  const trackedRevision = useRef<string | undefined>(undefined);
  const preparedRevision = useRef<string | null>(null);
  const preparationRevision = useMemo(() => exportPreparationRevision(itinerary), [itinerary]);

  // RESET & INIT — esclusivamente all’apertura del modale (`isOpen` → true).
  // Le Note di Viaggio lette qui servono solo al default di `travelNotes`.
  // Un aggiornamento delle note, o una nuova identità di `startPdfPreparation`, non riapre l’effect.
  // La cleanup invalida una preparazione ancora in corso alla chiusura o allo smontaggio.
  useEffect(() => {
    if (!isOpen) {
      trackedItineraryId.current = undefined;
      trackedRevision.current = undefined;
      preparedRevision.current = null;
      return;
    }

    const notesAtOpen = itineraryRef.current.diaryNotes;
    trackedItineraryId.current = itineraryRef.current.id;
    trackedRevision.current = exportPreparationRevision(itineraryRef.current);
    preparedRevision.current = null;
    setFormat('pdf');
    setIsPreparing(false);
    setIsGeneratingPdf(false);
    setPreparedDoc(null);
    setGenError(null);
    setFailurePhase(null);
    setOptions({
      coverIllustrated: true,
      photos: true,
      qrCodes: true,
      summary: true,
      details: true,
      notes: true,
      resources: true,
      travelNotes: diaryNotesHasMeaningfulContent(notesAtOpen),
    });
    void startPdfPreparationRef.current(true);
    return () => {
      prepareRequest.current += 1;
    };
  }, [isOpen]);

  // Stesso diario con tappe, immagini o distanze cambiate: nuova preparazione,
  // senza azzerare le opzioni. Nome, date, note di viaggio e un autosave che tocca
  // solo `updatedAt` non rientrano nella revisione e non rifanno le immagini.
  useEffect(() => {
    if (!isOpen || trackedItineraryId.current === undefined) return;
    if (
      trackedItineraryId.current === itinerary.id &&
      trackedRevision.current === preparationRevision
    ) {
      return;
    }
    trackedItineraryId.current = itinerary.id;
    trackedRevision.current = preparationRevision;
    preparedRevision.current = null;
    setPreparedDoc(null);
    setGenError(null);
    setFailurePhase(null);
    setProgress(0);
    void startPdfPreparationRef.current(true);
  }, [isOpen, itinerary.id, preparationRevision]);

  // Immagini dalla preparazione della revisione corrente; note, nome e date dall'itinerario vivo.
  // Una preparazione di un'altra revisione non viene esportata.
  const exportItinerary = useMemo(() => {
    if (!preparedDoc || preparedDoc.id !== itinerary.id) return null;
    if (preparedRevision.current !== preparationRevision) return null;
    return {
      ...preparedDoc,
      name: itinerary.name,
      startDate: itinerary.startDate,
      endDate: itinerary.endDate,
      diaryNotes: itinerary.diaryNotes ?? null,
      citiesInfo: preparedDoc.citiesInfo.map((city) =>
        city.heroImageBase64 && !isCoverImage(city.heroImageBase64)
          ? { ...city, heroImageBase64: undefined }
          : city,
      ),
    };
  }, [
    preparedDoc,
    itinerary.id,
    itinerary.name,
    itinerary.startDate,
    itinerary.endDate,
    itinerary.diaryNotes,
    preparationRevision,
  ]);

  const cityNamesMap = useMemo(() => {
    const names: Record<string, string> = {};
    for (const city of exportItinerary?.citiesInfo ?? []) names[city.id] = city.name;
    return names;
  }, [exportItinerary]);

  const preparedItemsPartition = useMemo(() => {
    const empty = {
      timelineItems: [] as PreparedItineraryItem[],
      resourceItems: [] as PreparedItineraryItem[],
      dayItemsMap: new Map<number, PreparedItineraryItem[]>(),
    };
    if (!exportItinerary) return empty;

    const timelineItems: PreparedItineraryItem[] = [];
    const resourceItems: PreparedItineraryItem[] = [];
    const dayItemsMap = new Map<number, PreparedItineraryItem[]>();

    for (const item of exportItinerary.items) {
      if (item.isResource) {
        resourceItems.push(item);
        continue;
      }
      timelineItems.push(item);
      const dayItems = dayItemsMap.get(item.dayIndex);
      if (dayItems) dayItems.push(item);
      else dayItemsMap.set(item.dayIndex, [item]);
    }

    return { timelineItems, resourceItems, dayItemsMap };
  }, [exportItinerary]);

  const toggleOption = (key: keyof typeof options) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const startPdfPreparation = async (forceFullImages: boolean) => {
    const request = ++prepareRequest.current;
    const source = itinerary;
    const sourceRevision = exportPreparationRevision(source);
    const session = exportSession.current;
    const acceptPrepared = () =>
      exportPreparedResultIsCurrent({
        request,
        activeRequest: prepareRequest.current,
        sourceRevision,
        currentRevision: exportPreparationRevision(itineraryRef.current),
        modalOpen: modalOpen.current,
        session,
        activeSession: exportSession.current,
      });
    setIsPreparing(true);
    setGenError(null);
    setFailurePhase(null);
    setProgress(10);
    try {
      const prepared = await prepareItineraryForPdf(
        source,
        {
          includePhotos: forceFullImages,
          includeQr: true, // Generiamo sempre i QR all'inizio, poi li nascondiamo via UI
        },
        (pct) => {
          if (acceptPrepared()) setProgress(pct);
        },
      );
      if (!acceptPrepared()) return;
      preparedRevision.current = sourceRevision;
      setPreparedDoc(prepared);
      logPdfImagePipeline({
        stage: 'exportModal:prepared',
        extra: {
          totalItems: prepared.items.length,
          itemsWithProcessedImage: prepared.items.filter((item) => Boolean(item.processedImage))
            .length,
          itemsWithImageUrlButNoProcessedImage: prepared.items
            .filter((item) => item.poi?.imageUrl && !item.processedImage)
            .map((item) => ({
              itemId: item.id,
              poiName: item.poi?.name,
              imageUrl: item.poi?.imageUrl,
            })),
        },
      });
    } catch (e: unknown) {
      if (!acceptPrepared()) return;
      console.error('PDF Prep Error', e);
      setFailurePhase('prepare');
      setGenError(`Errore dati: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (acceptPrepared()) setIsPreparing(false);
    }
  };
  startPdfPreparationRef.current = startPdfPreparation;

  // Helper costruzione nome file
  const buildFilename = (ext: 'pdf' | 'txt') =>
    buildExportFilename(ext, itinerary.name, Object.values(cityNamesMap));

  const runPdfDownload = async () => {
    const ready = exportItinerary;
    if (!ready || isPreparing || isGeneratingPdf) return;
    const request = prepareRequest.current;
    const sourceId = itinerary.id;
    const sourceRevision = preparationRevision;
    const session = exportSession.current;
    const token = ++generationRequest.current;
    const currentDownload = () =>
      exportDownloadIsCurrent({
        prepareRequest: request,
        activePrepareRequest: prepareRequest.current,
        generationToken: token,
        activeGenerationToken: generationRequest.current,
        sourceId,
        currentId: itineraryRef.current.id,
        sourceRevision,
        currentRevision: exportPreparationRevision(itineraryRef.current),
        modalOpen: modalOpen.current,
        session,
        activeSession: exportSession.current,
      });
    setIsGeneratingPdf(true);
    setGenError(null);
    setFailurePhase(null);
    try {
      await ensureNodePdfPolyfills();
      const [{ pdf }, { TravelDocument }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('../pdf/TravelDocument'),
      ]);
      if (!currentDownload()) return;

      const timelineItems = preparedItemsPartition.timelineItems;
      for (const item of timelineItems) {
        const snapshotImageUrl = item.poi?.imageUrl?.trim() || '';
        if (!snapshotImageUrl && !item.processedImage) continue;

        logPdfImagePipeline({
          stage: 'exportModal:pdf-handoff',
          itemId: item.id,
          poiName: item.poi?.name,
          imageUrl: snapshotImageUrl || undefined,
          optionsPhotos: options.photos,
          hasImageUrl: Boolean(snapshotImageUrl),
          ...summarizeProcessedImage(item.processedImage),
          extra: {
            processedImagePresentInPreparedDoc: Boolean(item.processedImage),
            snapshotImageUrl: snapshotImageUrl || undefined,
            renderConditionMet: Boolean(options.photos && item.processedImage),
          },
        });
      }

      logPdfImagePipeline({
        stage: 'exportModal:pdf-generate-start',
        optionsPhotos: options.photos,
        extra: {
          timelineItems: timelineItems.length,
          handoffWithProcessedImage: timelineItems.filter((item) => item.processedImage).length,
        },
      });

      const blob = await runWithPdfPipelineWarningCapture(() =>
        pdf(
          <TravelDocument itinerary={ready} logoBase64={logoBase64 || ''} options={options} />,
        ).toBlob(),
      );
      if (!currentDownload()) return;
      FileSaver.saveAs(blob, buildFilename('pdf'));
    } catch (e: unknown) {
      if (!currentDownload()) return;
      console.error('PDF GENERATION ERROR:', e);
      setFailurePhase('pdf');
      setGenError('Errore salvataggio PDF.');
    } finally {
      if (
        exportGenerationStillCurrent({
          generationToken: token,
          activeGenerationToken: generationRequest.current,
          modalOpen: modalOpen.current,
          session,
          activeSession: exportSession.current,
        })
      ) {
        setIsGeneratingPdf(false);
      }
    }
  };

  const runDocxDownload = async () => {
    const ready = exportItinerary;
    if (!ready || isPreparing || isGeneratingPdf) return;
    const request = prepareRequest.current;
    const sourceId = itinerary.id;
    const sourceRevision = preparationRevision;
    const session = exportSession.current;
    const token = ++generationRequest.current;
    const currentDownload = () =>
      exportDownloadIsCurrent({
        prepareRequest: request,
        activePrepareRequest: prepareRequest.current,
        generationToken: token,
        activeGenerationToken: generationRequest.current,
        sourceId,
        currentId: itineraryRef.current.id,
        sourceRevision,
        currentRevision: exportPreparationRevision(itineraryRef.current),
        modalOpen: modalOpen.current,
        session,
        activeSession: exportSession.current,
      });
    setIsGeneratingPdf(true);
    setGenError(null);
    setFailurePhase(null);
    try {
      await ensureNodePdfPolyfills();
      if (!currentDownload()) return;
      await generateWordDocument(ready, options, logoBase64, cityNamesMap, () => currentDownload());
    } catch (e: unknown) {
      if (!currentDownload()) return;
      console.error(e);
      setFailurePhase('docx');
      setGenError('Errore salvataggio Word. Riprova senza immagini.');
    } finally {
      if (
        exportGenerationStillCurrent({
          generationToken: token,
          activeGenerationToken: generationRequest.current,
          modalOpen: modalOpen.current,
          session,
          activeSession: exportSession.current,
        })
      ) {
        setIsGeneratingPdf(false);
      }
    }
  };

  const retryFailedExport = () => {
    if (isPreparing || isGeneratingPdf) return;
    if (failurePhase === 'pdf' && exportItinerary) {
      void runPdfDownload();
      return;
    }
    if (failurePhase === 'docx' && exportItinerary) {
      void runDocxDownload();
      return;
    }
    void startPdfPreparation(true);
  };

  const handleDownload = async () => {
    if (isPreparing || isGeneratingPdf) return;
    if (format === 'pdf') {
      await runPdfDownload();
    } else if (format === 'docx') {
      if (!exportItinerary) {
        await startPdfPreparation(true);
        return;
      }
      await runDocxDownload();
    } else {
      const textContent = generateTextFile(itinerary, cityNamesMap, true);
      const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
      FileSaver.saveAs(blob, buildFilename('txt'));
    }
  };

  const renderPreviewPageHeader = useCallback(
    () => (
      <div className="mb-0 flex shrink-0 flex-col" style={{ minHeight: measure.header }}>
        <div className="flex items-center justify-between">
          {logoBase64 ? (
            <img
              src={logoBase64}
              alt="TOURING Diary"
              className="h-12 max-w-[85%] object-contain object-left"
            />
          ) : (
            <h1 className="flex items-baseline gap-1.5 leading-none">
              <span className="font-display text-2xl font-black uppercase tracking-wider text-slate-900">
                TOURING
              </span>
              <span className="font-handwriting text-3xl font-bold italic text-amber-500">
                Diary
              </span>
            </h1>
          )}
          <span className="text-[10px] text-slate-400">{publicSiteHost()}</span>
        </div>
        {/* Linea subito sotto il brand (allineata al PDF headerRule). */}
        <div className="mt-0.5 w-full border-b border-slate-200" />
      </div>
    ),
    [logoBase64, measure.header],
  );

  const renderCoverCollagePreview = useCallback(() => {
    if (!options.coverIllustrated || !exportItinerary) return null;

    const heroImages = exportItinerary.citiesInfo
      .map((city: CityVisualInfo) => city.heroImageBase64)
      .filter(isCoverImage);

    if (heroImages.length === 0) {
      return (
        <div className="flex h-28 w-full items-center justify-center bg-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Nessuna foto disponibile
        </div>
      );
    }

    const plan = buildHeroCoverCollagePlan(heroImages.length);

    if (plan.kind === 'single') {
      return (
        <img
          src={heroImages[plan.top]}
          alt="Copertina città"
          className="h-[260px] w-full object-cover"
        />
      );
    }

    return (
      <div className="mx-auto flex w-[88%] flex-col gap-2">
        {plan.indices.map((idx) => (
          <img
            key={`hero-${idx}`}
            src={heroImages[idx]}
            alt={`Copertina città ${idx + 1}`}
            className="h-[120px] w-full object-cover"
          />
        ))}
      </div>
    );
  }, [options.coverIllustrated, exportItinerary]);

  const renderTimelineItemPreview = useCallback(
    (item: PreparedItineraryItem) => (
      <div className="flex gap-3">
        <div className="w-16 shrink-0 text-right">
          <div className="text-xs font-bold text-slate-800">{item.timeSlotStr}</div>
          {options.qrCodes && item.qrCodeUrl && (
            <img src={item.qrCodeUrl} alt="QR" className="ml-auto mt-1 h-8 w-8" />
          )}
        </div>
        <div className="flex w-3 flex-col items-center">
          <div className="mt-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
          <div className="my-0.5 h-full w-px bg-slate-200" />
        </div>
        {/* A destra del QR: 75% testo | 25% durata + foto */}
        <div className="flex min-w-0 flex-1 gap-2 pb-3">
          <div className="min-w-0" style={{ flex: PREVIEW_TIMELINE_MAIN_FLEX }}>
            {item.distanceFromPrev != null && item.distanceFromPrev > 0 && (
              <div className="mb-1.5 border-b border-dashed border-red-200 pb-1 text-center text-[10px] font-bold text-red-600">
                --- DISTANZA {item.distanceFromPrev} KM ---
              </div>
            )}
            <div className="text-[10px] font-bold uppercase text-amber-600">
              {item.poi.category || 'POI'}
            </div>
            <div className="text-sm font-bold text-slate-900">{item.poi.name}</div>
            {item.poi.address && (
              <div className="mt-0.5 text-[11px] italic text-slate-500">{item.poi.address}</div>
            )}
            {options.details && item.poi.description && (
              <div className="mt-1.5 text-[11px] leading-snug text-slate-700">
                {item.poi.description}
              </div>
            )}
            {options.notes && item.notes && (
              <div className="mt-1.5 rounded border border-amber-200 bg-amber-50 p-1.5">
                <span className="text-[9px] font-bold text-amber-900">NOTA:</span>
                <p className="mt-0.5 text-[11px] text-amber-900">{item.notes}</p>
              </div>
            )}
          </div>
          <div className="shrink-0" style={{ flex: PREVIEW_TIMELINE_SIDE_FLEX, maxWidth: '25%' }}>
            {item.poi.visitDuration && (
              <div className="text-[10px] font-bold leading-tight text-slate-500">
                Durata visita: {item.poi.visitDuration}
              </div>
            )}
            {options.photos && item.processedImage && (
              <img
                src={item.processedImage}
                alt={item.poi.name}
                className="mt-1 w-full object-cover"
                style={{ maxHeight: PREVIEW_PHOTO_SIDE_H }}
              />
            )}
          </div>
        </div>
      </div>
    ),
    [options.qrCodes, options.details, options.notes, options.photos],
  );

  const previewFlowPages = useMemo(() => {
    if (!exportItinerary || format === 'txt') return [] as PreviewFlowBlock[][];

    const { resourceItems, dayItemsMap } = preparedItemsPartition;
    const dayIndexes = Array.from(dayItemsMap.keys()).sort((a, b) => a - b);

    const blocks: PreviewFlowBlock[] = [];

    dayIndexes.forEach((dayIndex) => {
      const dayItems = dayItemsMap.get(dayIndex) || [];
      blocks.push({ kind: 'day-title', dayIndex });
      dayItems.forEach((item) => {
        blocks.push({ kind: 'timeline-item', item });
      });
    });

    if (options.resources && resourceItems.length > 0) {
      blocks.push({ kind: 'resources-title' });
      resourceItems.forEach((item) => {
        blocks.push({ kind: 'resource-row', item });
      });
    }

    if (options.travelNotes && exportItinerary.diaryNotes) {
      const notesState = normalizeDiaryNotesState(exportItinerary.diaryNotes);
      const tabsWithContent = notesState.tabs.filter((tab) =>
        diaryNotesHasMeaningfulContent(tab.document),
      );
      // Anteprima: niente pagina «NOTE DI VIAGGIO» se tutte le tab sono vuote.
      if (tabsWithContent.length > 0) {
        blocks.push({ kind: 'notes-title' });
        tabsWithContent.forEach((tab) => {
          blocks.push({
            kind: 'notes-tab',
            tabId: tab.id,
            title: tab.title,
            nodes: tab.document.content,
          });
        });
      }
    }

    return packPreviewBlocksIntoPages(blocks, options, measure);
  }, [exportItinerary, preparedItemsPartition, format, options, measure]);

  const renderFlowBlock = useCallback(
    (block: PreviewFlowBlock, key: string) => {
      switch (block.kind) {
        case 'day-title':
          return (
            <h2
              key={key}
              className="mb-3 border-b-2 border-amber-600 pb-1.5 text-lg font-bold text-amber-600"
            >
              GIORNO {block.dayIndex + 1}
              {block.continued ? ' (continua)' : ''}
            </h2>
          );
        case 'timeline-item':
          return <div key={key}>{renderTimelineItemPreview(block.item)}</div>;
        case 'resources-title':
          return (
            <h2
              key={key}
              className="mb-3 border-b-2 border-slate-300 pb-1.5 text-lg font-bold text-slate-800"
            >
              CONTATTI E RISORSE{block.continued ? ' (continua)' : ''}
            </h2>
          );
        case 'resource-row':
          return (
            <div
              key={key}
              className="grid grid-cols-3 gap-2 border-b border-slate-100 py-1.5 text-xs"
            >
              <span className="font-bold text-slate-900">{block.item.poi.name}</span>
              <span className="text-slate-600">{block.item.poi.resourceType || 'Partner'}</span>
              <span className="text-slate-600">
                {block.item.poi.contactInfo?.phone || block.item.poi.address || '-'}
              </span>
            </div>
          );
        case 'notes-title':
          return (
            <h2
              key={key}
              className="mb-3 border-b-2 border-amber-600 pb-1.5 text-lg font-bold text-amber-600"
            >
              NOTE DI VIAGGIO{block.continued ? ' (continua)' : ''}
            </h2>
          );
        case 'notes-tab':
          return <div key={key}>{renderTravelNotesTabInline(block.title, block.nodes)}</div>;
        default:
          return null;
      }
    },
    [renderTimelineItemPreview],
  );

  const renderHtmlPreview = () => {
    if (format === 'txt') {
      const textContent = generateTextFile(itinerary, cityNamesMap, true);
      return (
        <div className="custom-scrollbar h-full w-full overflow-y-auto rounded-xl bg-white p-6 font-mono text-xs whitespace-pre-wrap text-slate-800 shadow-2xl">
          {textContent}
        </div>
      );
    }

    if (!exportItinerary) return null;

    const showCover = Boolean(options.summary || options.coverIllustrated);
    const totalPages = (showCover ? 1 : 0) + previewFlowPages.length;
    const sheets: React.ReactNode[] = [];
    let pageNum = 0;

    if (showCover) {
      pageNum += 1;
      sheets.push(
        <PreviewA4Sheet key="cover" pageNumber={pageNum} totalPages={totalPages} measure={measure}>
          {renderPreviewPageHeader()}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {options.summary && (
              <div className="shrink-0 pt-5 text-center">
                <h1 className="mb-1 font-serif text-2xl font-bold uppercase leading-tight text-slate-900">
                  {itinerary.name || 'IL MIO VIAGGIO'}
                </h1>
                <p className="mb-0.5 text-sm italic text-slate-500">
                  {Object.values(cityNamesMap).join(', ') || exportItinerary.formattedCityList}
                </p>
                <p className="text-base font-bold text-amber-600">
                  {itinerary.startDate || 'Data inizio'} — {itinerary.endDate || 'Data fine'}
                </p>
                {/* Separatore editoriale sotto le date */}
                <div className="mx-auto mt-3 mb-0 flex w-36 items-center gap-2" aria-hidden>
                  <span className="h-px flex-1 bg-slate-300" />
                  <span className="h-1.5 w-1.5 rotate-45 border border-amber-600 bg-amber-500/30" />
                  <span className="h-px flex-1 bg-slate-300" />
                </div>
              </div>
            )}
            {/* Collage centrato nella fascia libera (come coverPhotoBand nel PDF). */}
            {options.coverIllustrated && (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
                <div className="w-full shrink-0">{renderCoverCollagePreview()}</div>
              </div>
            )}
          </div>
        </PreviewA4Sheet>,
      );
    }

    const seenPageKeys = new Map<string, number>();
    previewFlowPages.forEach((pageBlocks) => {
      pageNum += 1;
      const blocksToRender = pageBlocks;
      const signature = JSON.stringify(blocksToRender.map(previewBlockKey));
      const occurrence = seenPageKeys.get(signature) ?? 0;
      seenPageKeys.set(signature, occurrence + 1);
      const pageKey = JSON.stringify([signature, occurrence]);

      sheets.push(
        <PreviewA4Sheet
          key={pageKey}
          pageNumber={pageNum}
          totalPages={totalPages}
          measure={measure}
        >
          {renderPreviewPageHeader()}
          <div className="min-h-0 flex-1 overflow-hidden">
            {blocksToRender.map((block) => renderFlowBlock(block, previewBlockKey(block)))}
          </div>
        </PreviewA4Sheet>,
      );
    });

    return (
      <div
        ref={setPreviewScroller}
        className="custom-scrollbar flex h-full w-full flex-col items-center gap-10 overflow-y-auto px-4 py-6"
      >
        {sheets}
      </div>
    );
  };

  const exportHeader = (
    <div className="flex items-center gap-3 border-b border-slate-800 bg-[#0f172a] px-6 py-4">
      <div className="shrink-0 rounded-xl bg-indigo-600 p-2.5 shadow-lg">
        <Printer className="h-5 w-5 text-white" />
      </div>
      <div>
        <h2 className="text-lg font-black uppercase tracking-wide text-white">Esporta Viaggio</h2>
        <p className="text-sm font-medium text-slate-400">Anteprima e Stampa</p>
      </div>
    </div>
  );

  return (
    <BaseFullscreenModalShell
      isOpen={isOpen}
      onClose={onClose}
      header={exportHeader}
      maxWidth="7xl"
      fullHeight={false}
      padding="p-0 md:p-4"
      overlayClassName="bg-black/90 backdrop-blur-sm"
      // Eccezione voluta: dimensione originale del modale export (non full-bleed DS).
      panelClassName="!max-w-6xl !h-[90vh] max-h-[90vh] bg-slate-900 md:rounded-3xl border-slate-700"
      closeButtonClassName="top-3 right-3 md:top-3.5 md:right-4"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <div className="custom-scrollbar flex w-full flex-col overflow-y-auto border-r border-slate-800 bg-[#0f172a] p-6 md:w-[35%]">
          <div className="mb-6">
            <div id="export-format-heading" className={`${filterSectionLabel10Style} mb-3 block`}>
              Formato
            </div>
            <fieldset
              aria-labelledby="export-format-heading"
              className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0"
            >
              {EXPORT_FORMATS.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  aria-pressed={format === fmt}
                  onClick={() => setFormat(fmt)}
                  className={`flex flex-col items-center gap-2 rounded-xl border p-3 transition-all ${format === fmt ? 'border-indigo-500 bg-indigo-600 text-white shadow-lg' : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'}`}
                >
                  <FileText className="h-5 w-5" />
                  <span className="text-[10px] font-bold uppercase">{fmt}</span>
                </button>
              ))}
            </fieldset>
          </div>

          <div className="mb-auto">
            <div id="export-options-heading" className={`${filterSectionLabel10Style} mb-3 block`}>
              Opzioni
            </div>
            <fieldset
              aria-labelledby="export-options-heading"
              className="m-0 min-w-0 space-y-2 border-0 p-0"
            >
              <OptionRow
                label="Copertina illustrata"
                icon={ImageIcon}
                active={options.coverIllustrated}
                onClick={() => toggleOption('coverIllustrated')}
                desc="Mostra l'immagine della città."
                disabled={!isExportOptionApplicable('coverIllustrated', format)}
              />
              <OptionRow
                label="Descrizione"
                icon={LayoutList}
                active={options.details}
                onClick={() => toggleOption('details')}
                desc="Descrizione della tappa."
                disabled={!isExportOptionApplicable('details', format)}
              />
              <OptionRow
                label="Viaggio"
                icon={FileText}
                active={options.summary}
                onClick={() => toggleOption('summary')}
                desc="Panoramica del viaggio."
                disabled={!isExportOptionApplicable('summary', format)}
              />
              <OptionRow
                label="Note Timeline"
                icon={Edit3}
                active={options.notes}
                onClick={() => toggleOption('notes')}
                desc="Le tue annotazioni."
                disabled={!isExportOptionApplicable('notes', format)}
              />
              <OptionRow
                label="Foto Luoghi"
                icon={ImageIcon}
                active={options.photos}
                onClick={() => toggleOption('photos')}
                desc="Immagini nella timeline."
                disabled={!isExportOptionApplicable('photos', format)}
              />
              <OptionRow
                label="QR Luoghi"
                icon={QrCode}
                active={options.qrCodes}
                onClick={() => toggleOption('qrCodes')}
                desc="Link rapidi ai luoghi."
                disabled={!isExportOptionApplicable('qrCodes', format)}
              />
              <OptionRow
                label="Contatti"
                icon={Link}
                active={options.resources}
                onClick={() => toggleOption('resources')}
                desc="Link e contatti utili."
                disabled={!isExportOptionApplicable('resources', format)}
              />
              {shouldRenderExportOption('travelNotes', format) && (
                <OptionRow
                  label="Note Tab"
                  icon={Edit3}
                  active={options.travelNotes}
                  onClick={() => toggleOption('travelNotes')}
                  desc="Note del tab."
                />
              )}
            </fieldset>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-slate-800 pt-6">
            {genError && (
              <div className="flex w-full items-start gap-2 rounded-xl border border-red-500/50 bg-red-900/30 p-3 text-xs font-medium text-red-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span>{genError}</span>
                  <button
                    type="button"
                    onClick={retryFailedExport}
                    disabled={isPreparing || isGeneratingPdf}
                    className="text-xs font-bold uppercase text-red-300 disabled:opacity-50"
                  >
                    Riprova
                  </button>
                </div>
              </div>
            )}
            {isPreparing && (
              <div className="mb-2 w-full">
                <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                  <span>Preparazione...</span>
                  <span>{progress}%</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-indigo-500 transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={handleDownload}
              disabled={isPreparing || isGeneratingPdf || (format !== 'txt' && !exportItinerary)}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-emerald-600 px-4 py-4 text-sm font-black uppercase tracking-widest text-white shadow-lg transition-all hover:bg-emerald-500 active:scale-95 disabled:opacity-50"
            >
              {isGeneratingPdf || isPreparing ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Download className="h-5 w-5" />
              )}
              {isGeneratingPdf || isPreparing
                ? 'Elaborazione...'
                : `Scarica ${format.toUpperCase()}`}
            </button>
          </div>
        </div>

        <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#2d3032]">
          <div className="absolute top-4 left-4 z-10 flex items-center gap-2 rounded-lg border border-white/10 bg-black/60 px-3 py-1.5 text-[10px] font-bold tracking-wider text-white uppercase shadow-lg backdrop-blur">
            <Sparkles className="h-3 w-3 text-amber-500" /> Anteprima {format.toUpperCase()}
          </div>

          <div className="h-full min-h-0 flex-1 overflow-hidden pt-12">
            {isPreparing ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-white/50">
                <Loader2 className="h-10 w-10 animate-spin" />
                <p className="text-xs font-bold uppercase">Generazione Anteprima...</p>
              </div>
            ) : (
              renderHtmlPreview()
            )}
          </div>
        </div>
      </div>
    </BaseFullscreenModalShell>
  );
};

const OptionRow = ({ label, icon: Icon, active, onClick, desc, disabled }: OptionRowProps) => (
  <button
    type="button"
    disabled={disabled}
    onClick={!disabled ? onClick : undefined}
    aria-pressed={active}
    className={`flex w-full items-center justify-between rounded-xl border bg-transparent p-3 text-left transition-all ${disabled ? 'cursor-not-allowed border-slate-800 opacity-40' : 'cursor-pointer border-slate-800 hover:border-slate-600 hover:bg-slate-800'}`}
  >
    <div className="flex items-center gap-3">
      <div
        className={`rounded-lg p-1.5 ${active && !disabled ? 'bg-indigo-600 text-white' : 'bg-slate-950 text-slate-500'}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <div
          className={`text-[14px] font-bold ${active && !disabled ? 'text-white' : 'text-slate-400'}`}
        >
          {label}
        </div>
        <div className="text-[11px] text-slate-500">{desc}</div>
      </div>
    </div>
    {!disabled && (
      <div
        className={`flex h-5 w-5 items-center justify-center rounded border ${active ? 'border-indigo-500 bg-indigo-600' : 'border-slate-700 bg-slate-950'}`}
      >
        {active ? (
          <CheckSquare className="h-3.5 w-3.5 text-white" />
        ) : (
          <Square className="h-3.5 w-3.5 text-slate-600" />
        )}
      </div>
    )}
  </button>
);
