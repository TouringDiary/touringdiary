import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIARY_NOTES_STATE_VERSION } from '../types/models/DiaryNotes';
import {
  createEmptyItinerary,
  type Itinerary,
  type ItineraryItem,
} from '../types/models/Itinerary';
import {
  exportDownloadIsCurrent,
  exportGenerationStillCurrent,
  exportPreparationIsCurrent,
  exportPreparationRevision,
  exportPreparedResultIsCurrent,
} from './exportPreparationRevision';

function stop(name: string, imageUrl: string): ItineraryItem {
  return {
    id: `item-${name}`,
    cityId: 'napoli',
    dayIndex: 0,
    timeSlotStr: '09:00',
    notes: 'nota di tappa',
    poi: {
      id: `poi-${name}`,
      name,
      description: 'descrizione',
      imageUrl,
      category: 'monument',
      address: 'Via Toledo',
      coords: { lat: 40.8, lng: 14.2 },
    },
  };
}

function trip(items: ItineraryItem[]): Itinerary {
  return { ...createEmptyItinerary(), id: 'viaggio-1', name: 'Napoli', items };
}

test('la revisione ignora autosave, date e note di viaggio e vede le tappe', () => {
  const base = trip([stop('Maschio', 'https://img/a.jpg')]);
  const autosave: Itinerary = {
    ...base,
    name: 'Altro titolo',
    startDate: '2026-05-01',
    endDate: '2026-05-03',
    updatedAt: 99,
    lastModifiedBy: 'sync',
    diaryNotes: {
      version: DIARY_NOTES_STATE_VERSION,
      activeTabId: 'diario',
      tabs: [],
    },
  };
  assert.equal(exportPreparationRevision(autosave), exportPreparationRevision(base));

  const image = trip([stop('Maschio', 'https://img/b.jpg')]);
  assert.notEqual(exportPreparationRevision(image), exportPreparationRevision(base));

  const reordered = trip([
    stop('Secondo', 'https://img/c.jpg'),
    stop('Maschio', 'https://img/a.jpg'),
  ]);
  const swapped = trip([
    stop('Maschio', 'https://img/a.jpg'),
    stop('Secondo', 'https://img/c.jpg'),
  ]);
  assert.notEqual(exportPreparationRevision(reordered), exportPreparationRevision(swapped));

  const noted = trip([{ ...stop('Maschio', 'https://img/a.jpg'), notes: 'nota nuova' }]);
  assert.notEqual(exportPreparationRevision(noted), exportPreparationRevision(base));
});

test('senza città il nome entra nella revisione, perché la preparazione lo usa come fallback', () => {
  const draft = {
    ...createEmptyItinerary(),
    items: [{ ...stop('Bozza', ''), cityId: 'custom' }],
  };
  const renamed = { ...draft, name: 'Viaggio a Napoli' };
  assert.notEqual(exportPreparationRevision(renamed), exportPreparationRevision(draft));
  const dated = { ...draft, startDate: '2026-01-01', updatedAt: 4 };
  assert.equal(exportPreparationRevision(dated), exportPreparationRevision(draft));
});

test('una preparazione o un download obsoleti non risultano correnti', () => {
  const source = exportPreparationRevision(trip([stop('Maschio', 'https://img/a.jpg')]));
  const next = exportPreparationRevision(trip([stop('Maschio', 'https://img/b.jpg')]));
  assert.equal(
    exportPreparationIsCurrent({
      request: 2,
      activeRequest: 2,
      sourceRevision: source,
      currentRevision: source,
    }),
    true,
  );
  assert.equal(
    exportPreparationIsCurrent({
      request: 2,
      activeRequest: 3,
      sourceRevision: source,
      currentRevision: source,
    }),
    false,
  );
  assert.equal(
    exportPreparationIsCurrent({
      request: 3,
      activeRequest: 3,
      sourceRevision: source,
      currentRevision: next,
    }),
    false,
  );
  const current = {
    prepareRequest: 4,
    activePrepareRequest: 4,
    generationToken: 7,
    activeGenerationToken: 7,
    sourceId: 'viaggio-1',
    currentId: 'viaggio-1',
    sourceRevision: source,
    currentRevision: source,
    modalOpen: true,
    session: 1,
    activeSession: 1,
  };
  assert.equal(exportDownloadIsCurrent(current), true);
  assert.equal(exportDownloadIsCurrent({ ...current, currentRevision: next }), false);
  assert.equal(exportDownloadIsCurrent({ ...current, activePrepareRequest: 5 }), false);
  assert.equal(exportDownloadIsCurrent({ ...current, activeGenerationToken: 8 }), false);
  assert.equal(exportDownloadIsCurrent({ ...current, currentId: 'viaggio-2' }), false);
  assert.equal(exportDownloadIsCurrent({ ...current, sourceId: null, currentId: null }), true);
});

test('chiudere il modale blocca preparazione e salvataggio prima della cleanup', () => {
  const source = exportPreparationRevision(trip([stop('Maschio', 'https://img/a.jpg')]));
  const next = exportPreparationRevision(trip([stop('Maschio', 'https://img/b.jpg')]));
  const captured = {
    request: 4,
    activeRequest: 4,
    sourceRevision: source,
    currentRevision: source,
    modalOpen: true,
    session: 2,
    activeSession: 2,
  };
  assert.equal(exportPreparedResultIsCurrent(captured), true);
  // isOpen è già falso e la sessione è avanzata; il contatore della cleanup è ancora fermo.
  assert.equal(
    exportPreparedResultIsCurrent({ ...captured, modalOpen: false, activeSession: 3 }),
    false,
  );
  const download = {
    prepareRequest: captured.request,
    activePrepareRequest: captured.activeRequest,
    generationToken: 7,
    activeGenerationToken: 7,
    sourceId: 'viaggio-1',
    currentId: 'viaggio-1',
    sourceRevision: source,
    currentRevision: source,
    modalOpen: true,
    session: captured.session,
    activeSession: captured.activeSession,
  };
  assert.equal(exportDownloadIsCurrent(download), true);
  assert.equal(exportDownloadIsCurrent({ ...download, modalOpen: false, activeSession: 3 }), false);
  assert.equal(exportDownloadIsCurrent({ ...download, currentRevision: next }), false);
  assert.equal(exportDownloadIsCurrent({ ...download, modalOpen: true, activeSession: 3 }), false);
});

test('chiudere e riaprire non lascia che la generazione precedente governi la nuova sessione', () => {
  const pdf = {
    generationToken: 7,
    activeGenerationToken: 7,
    modalOpen: true,
    session: 2,
    activeSession: 2,
  };
  const docx = { ...pdf, generationToken: 8, activeGenerationToken: 8 };
  assert.equal(exportGenerationStillCurrent(pdf), true);
  assert.equal(exportGenerationStillCurrent(docx), true);
  const pdfClosed = { ...pdf, modalOpen: false, activeSession: 3 };
  const docxClosed = { ...docx, modalOpen: false, activeSession: 3 };
  assert.equal(exportGenerationStillCurrent(pdfClosed), false);
  assert.equal(exportGenerationStillCurrent(docxClosed), false);
  const pdfReopened = { ...pdf, modalOpen: true, activeSession: 3 };
  const docxReopened = { ...docx, modalOpen: true, activeSession: 3 };
  assert.equal(exportGenerationStillCurrent(pdfReopened), false);
  assert.equal(exportGenerationStillCurrent(docxReopened), false);
  assert.equal(
    exportGenerationStillCurrent({
      generationToken: 9,
      activeGenerationToken: 9,
      modalOpen: true,
      session: 3,
      activeSession: 3,
    }),
    true,
  );
  assert.equal(
    exportGenerationStillCurrent({ ...pdf, activeGenerationToken: 9, activeSession: 3 }),
    false,
  );
});
