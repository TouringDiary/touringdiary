import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CityDetails } from '../../types/models/City';
import {
  assertMagicCityFinalCity,
  describePersonEnrichment,
  isGeographicCoord,
  isPresentCityCoords,
  magicCityFamousPersonStatus,
  mergeMagicCityCoreFields,
  personEnrichmentNeedsPartialStep,
  planMagicCityCoreSections,
  retainMagicCityCollections,
  suggestedEventCoords,
} from './magicCityCoreSections';

const coords = { lat: 41.9, lng: 12.5 };
const seasonal = { spring: 1, summer: 2, autumn: 3, winter: 4 };
const ratings = {
  cultura: 10,
  monumenti: 10,
  musei_arte: 10,
  tradizione: 10,
  architettura: 10,
  natura: 10,
  mare_spiagge: 10,
  paesaggi: 10,
  clima: 10,
  sostenibilita: 10,
  gusto: 10,
  cucina: 10,
  vita_notturna: 10,
  caffe_bar: 10,
  mercati: 10,
  viaggiatore: 10,
  mobilita: 10,
  accoglienza: 10,
  costo: 10,
  sicurezza: 10,
};

const completeDraft = {
  status: 'draft',
  description: 'Descrizione già compilata',
  subtitle: 'Sottotitolo',
  zone: 'Centro',
  coords,
  visitors: 1200,
  seasonalVisitors: seasonal,
  historySnippet: 'Sintesi',
  historyFull: 'Storia completa della città',
  patron: 'San Pietro',
  patronDate: '29 giugno',
  patronHistory: 'Storia del patrono',
  details: { ratings },
};

test('una città pubblicata conserva tutte le sezioni principali', () => {
  const plan = planMagicCityCoreSections({
    status: 'published',
    description: 'breve',
    details: { ratings: null },
  });
  assert.deepEqual(Object.values(plan), [
    'preserve',
    'preserve',
    'preserve',
    'preserve',
    'preserve',
  ]);
});

test('una bozza con sezione completa la conserva e genera quelle vuote', () => {
  const plan = planMagicCityCoreSections({
    ...completeDraft,
    historySnippet: '',
    historyFull: '',
    patron: '',
    patronDate: '',
    patronHistory: '',
  });
  assert.equal(plan.general, 'preserve');
  assert.equal(plan.stats, 'preserve');
  assert.equal(plan.ratings, 'preserve');
  assert.equal(plan.history, 'generate');
  assert.equal(plan.patron, 'generate');
});

test('una bozza con sezione incompleta la rigenera senza usare la soglia dei 50 caratteri', () => {
  const plan = planMagicCityCoreSections({
    status: 'draft',
    description: 'x'.repeat(80),
    subtitle: '',
    zone: 'Centro',
    coords,
    visitors: 10,
    seasonalVisitors: seasonal,
    details: { ratings: { cultura: 50 } },
  });
  assert.equal(plan.general, 'generate');
  assert.equal(plan.ratings, 'generate');
  assert.equal(plan.stats, 'preserve');
});

test('needs_check non conserva tutto solo perché la descrizione è lunga', () => {
  const plan = planMagicCityCoreSections({
    status: 'needs_check',
    description: 'x'.repeat(80),
    details: { ratings: { cultura: 50 } },
  });
  assert.equal(plan.general, 'generate');
  assert.equal(plan.history, 'generate');
  assert.equal(plan.ratings, 'generate');
});

test('il merge conserva i testi presenti e riempie solo i vuoti', () => {
  const merged = mergeMagicCityCoreFields(
    {
      description: 'Testo già presente',
      subtitle: '',
      historySnippet: 'Sintesi valida',
      historyFull: '',
      visitorsEstimate: 80,
      patronName: 'San Pietro',
      patronDate: '',
      patronHistory: '',
      ratings: { cultura: 40 },
    },
    {
      description: 'Testo AI che non deve sostituire',
      subtitle: 'Sottotitolo nuovo',
      historySnippet: 'Sintesi AI',
      historyFull: 'Storia generata',
      visitorsEstimate: 999,
      patronName: 'Altro nome',
      patronDate: '29 giugno',
      patronHistory: 'Storia nuova',
      ratings: { cultura: 90, monumenti: 70 },
    },
  );
  assert.equal(merged.description, 'Testo già presente');
  assert.equal(merged.subtitle, 'Sottotitolo nuovo');
  assert.equal(merged.historySnippet, 'Sintesi valida');
  assert.equal(merged.historyFull, 'Storia generata');
  assert.equal(merged.visitors, 80);
  assert.equal(merged.patronName, 'San Pietro');
  assert.equal(merged.patronDate, '29 giugno');
  assert.equal(merged.ratings.cultura, 40);
  assert.equal(merged.ratings.monumenti, 70);
});

test('visitors 0 non blocca una stima positiva e una valutazione 0 si conserva', () => {
  const merged = mergeMagicCityCoreFields(
    { visitorsEstimate: 0, ratings: { cultura: 0 } },
    { visitorsEstimate: 50, ratings: { cultura: 80 } },
  );
  assert.equal(merged.visitors, 50);
  assert.equal(merged.ratings.cultura, 0);
});

test('la coppia 0,0 non è una coordinata presente', () => {
  assert.equal(isPresentCityCoords({ lat: 0, lng: 0 }), false);
  assert.equal(isPresentCityCoords({ lat: 0, lng: 12 }), true);
});

test('le collezioni esistenti restano nel payload', () => {
  const gallery = [{ url: 'keep' }] as CityDetails['details']['gallery'];
  const retained = retainMagicCityCollections({
    gallery,
  } as CityDetails['details']);
  assert.equal(retained.gallery, gallery);
  assert.deepEqual(retained.famousPeople, []);
  assert.deepEqual(retained.tourOperators, []);
});

test('magicCityFamousPersonStatus restituisce sempre draft', () => {
  assert.equal(magicCityFamousPersonStatus(), 'draft');
});

test('statistiche negative o non finite non sono complete', () => {
  assert.equal(planMagicCityCoreSections({ ...completeDraft, visitors: -1 }).stats, 'generate');
  assert.equal(
    planMagicCityCoreSections({
      ...completeDraft,
      seasonalVisitors: { spring: -1, summer: 1, autumn: 1, winter: 1 },
    }).stats,
    'generate',
  );
  assert.equal(
    planMagicCityCoreSections({ ...completeDraft, visitors: Number.POSITIVE_INFINITY }).stats,
    'generate',
  );
});

test('il merge non conserva un conteggio negativo e non scrive un placeholder', () => {
  const merged = mergeMagicCityCoreFields(
    { visitorsEstimate: -4, description: '   ', ratings: { cultura: 0 } },
    { visitorsEstimate: -8, description: '', ratings: { cultura: 50 } },
  );
  assert.equal(merged.visitors, 0);
  assert.equal(merged.description, '');
  assert.equal(merged.ratings.cultura, 0);
});

test('coordinate assenti, non finite o fuori dai limiti non sono presenti', () => {
  assert.equal(isPresentCityCoords(null), false);
  assert.equal(isPresentCityCoords(undefined), false);
  assert.equal(isPresentCityCoords({ lat: Number.NaN, lng: 12 }), false);
  assert.equal(isPresentCityCoords({ lat: Number.POSITIVE_INFINITY, lng: 12 }), false);
  assert.equal(isPresentCityCoords({ lat: 91, lng: 12 }), false);
  assert.equal(isPresentCityCoords({ lat: -90.1, lng: 0 }), false);
  assert.equal(isPresentCityCoords({ lat: 41, lng: 181 }), false);
  assert.equal(isPresentCityCoords({ lat: 41, lng: -180.1 }), false);
  assert.equal(isPresentCityCoords({ lat: 0, lng: 0 }), false);
  assert.equal(isPresentCityCoords({ lat: -90, lng: -180 }), true);
  assert.equal(isPresentCityCoords({ lat: 90, lng: 180 }), true);
});

test('una chiave di valutazione mancante rende la sezione incompleta', () => {
  const { sicurezza: _omitted, ...partial } = ratings;
  const plan = planMagicCityCoreSections({
    ...completeDraft,
    details: { ratings: partial },
  });
  assert.equal(plan.ratings, 'generate');
  assert.equal(planMagicCityCoreSections(completeDraft).ratings, 'preserve');
});

test('l arricchimento parziale non viene descritto come completo', () => {
  assert.match(describePersonEnrichment({ saved: 2, failed: 1, skipped: 0 }), /parziale/);
  assert.match(describePersonEnrichment({ saved: 2, failed: 0, skipped: 0 }), /completato/);
  assert.match(describePersonEnrichment({ saved: 1, failed: 0, skipped: 1 }), /saltati 1/);
  assert.match(
    describePersonEnrichment({ saved: 1, failed: 0, skipped: 1 }),
    /parziale, senza fallimenti/,
  );
  assert.match(describePersonEnrichment({ saved: 1, failed: 1, skipped: 2 }), /parziale/);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 3, failed: 0, skipped: 0 }), false);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 0, failed: 0, skipped: 0 }), false);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 1, failed: 1, skipped: 0 }), true);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 1, failed: 0, skipped: 1 }), true);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 2, failed: 1, skipped: 1 }), true);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 0, failed: 2, skipped: 0 }), true);
  assert.equal(personEnrichmentNeedsPartialStep({ saved: 0, failed: 0, skipped: 2 }), true);
});

test('le coordinate evento accettano solo una coppia propria valida', () => {
  assert.deepEqual(suggestedEventCoords(41.9, 12.5), { lat: 41.9, lng: 12.5 });
  assert.equal(suggestedEventCoords(undefined, undefined), null);
  assert.equal(suggestedEventCoords(41.9, undefined), null);
  assert.equal(suggestedEventCoords(undefined, 12.5), null);
  assert.equal(suggestedEventCoords(91, 12), null);
  assert.equal(suggestedEventCoords(41, 181), null);
  assert.equal(suggestedEventCoords(Number.NaN, 12), null);
  assert.deepEqual(suggestedEventCoords(0, 0), { lat: 0, lng: 0 });
});

test('un rating fuori intervallo non è completo e non sostituisce un valore valido', () => {
  assert.equal(
    planMagicCityCoreSections({
      ...completeDraft,
      details: { ratings: { ...ratings, cultura: -1 } },
    }).ratings,
    'generate',
  );
  assert.equal(
    planMagicCityCoreSections({
      ...completeDraft,
      details: { ratings: { ...ratings, cultura: 101 } },
    }).ratings,
    'generate',
  );
  assert.equal(
    planMagicCityCoreSections({
      ...completeDraft,
      details: { ratings: { ...ratings, cultura: Number.POSITIVE_INFINITY } },
    }).ratings,
    'generate',
  );
  const merged = mergeMagicCityCoreFields(
    { ratings: { cultura: 40, monumenti: 0, sicurezza: 50 } },
    { ratings: { cultura: 140, monumenti: Number.NaN, sicurezza: Number.POSITIVE_INFINITY } },
  );
  assert.equal(merged.ratings.cultura, 40);
  assert.equal(merged.ratings.monumenti, 0);
  assert.equal(merged.ratings.sicurezza, 50);
});

test('uno stato città sconosciuto non genera le sezioni', () => {
  const plan = planMagicCityCoreSections({
    status: 'suspended',
    description: '',
    details: null,
  });
  assert.equal(plan.general, 'preserve');
  assert.equal(plan.ratings, 'preserve');
  assert.equal(plan.stats, 'preserve');
});

test('valori stagionali negativi o non finiti non vincono nel merge', () => {
  const merged = mergeMagicCityCoreFields(
    { seasonalVisitors: { spring: -1, summer: 2, autumn: 3, winter: 4 } },
    { seasonalVisitors: { spring: 9, summer: 2, autumn: 3, winter: Number.NaN } },
  );
  assert.equal(merged.seasonalVisitors, undefined);
});

test('il merge non inventa rating assenti', () => {
  const merged = mergeMagicCityCoreFields({ ratings: { cultura: 12 } }, { ratings: {} });
  assert.equal(merged.ratings.cultura, 12);
  assert.equal(merged.ratings.monumenti, undefined);
  assert.equal(merged.ratings.sicurezza, undefined);
});

test('le collezioni assenti o vuote non vengono inventate', () => {
  const missing = retainMagicCityCollections(null);
  assert.deepEqual(missing.gallery, []);
  assert.deepEqual(missing.famousPeople, []);
  const empty = retainMagicCityCollections({
    gallery: [],
    famousPeople: [],
  });
  assert.deepEqual(empty.gallery, []);
  assert.deepEqual(empty.famousPeople, []);
  const collections = retainMagicCityCollections({
    services: [],
    events: [],
    guides: [],
    allPois: [],
    topAttractions: [],
    foodSpots: [],
    hotels: [],
    newDiscoveries: [],
    leisureSpots: [],
    historySections: [],
    historyGallery: [],
    tourOperators: [],
  });
  assert.deepEqual(collections.services, []);
  assert.deepEqual(collections.events, []);
  assert.deepEqual(collections.guides, []);
  assert.deepEqual(collections.allPois, []);
  assert.deepEqual(collections.topAttractions, []);
  assert.deepEqual(collections.foodSpots, []);
  assert.deepEqual(collections.hotels, []);
  assert.deepEqual(collections.newDiscoveries, []);
  assert.deepEqual(collections.leisureSpots, []);
  assert.deepEqual(collections.historySections, []);
  assert.deepEqual(collections.historyGallery, []);
  assert.deepEqual(collections.tourOperators, []);
});

test('il fallback 0,0 del mapper non sostituisce coordinate AI valide', () => {
  const merged = mergeMagicCityCoreFields({ lat: 0, lng: 0 }, { lat: 41.9, lng: 12.5 });
  assert.deepEqual(merged.coords, { lat: 41.9, lng: 12.5 });
});

test('coordinate esistenti valide restano se l AI invia il fallback 0,0', () => {
  const merged = mergeMagicCityCoreFields({ lat: 41.9, lng: 12.5 }, { lat: 0, lng: 0 });
  assert.deepEqual(merged.coords, { lat: 41.9, lng: 12.5 });
});

test('coordinate esistenti fuori intervallo lasciano il posto a coordinate AI valide', () => {
  const merged = mergeMagicCityCoreFields({ lat: 91, lng: 12 }, { lat: 45.4, lng: 9.2 });
  assert.deepEqual(merged.coords, { lat: 45.4, lng: 9.2 });
});

test('assertMagicCityFinalCity accetta dettagli plain e rifiuta dati inutilizzabili', () => {
  const city = { details: { description: 'Roma' } };
  assert.equal(assertMagicCityFinalCity(city), city);
  assert.throws(() => assertMagicCityFinalCity(null), /non è stata riletta/);
  assert.throws(() => assertMagicCityFinalCity({ details: null }), /non è stata riletta/);
  assert.throws(() => assertMagicCityFinalCity({ details: new Date() }), /non è stata riletta/);
  assert.throws(() => assertMagicCityFinalCity({ details: [] }), /non è stata riletta/);
});

test('una coordinata evento 0,0 è geografica e non è un centro città presente', () => {
  assert.equal(isGeographicCoord({ lat: 0, lng: 0 }), true);
  assert.equal(isGeographicCoord({ lat: 0, lng: 12 }), true);
  assert.equal(isGeographicCoord({ lat: 91, lng: 0 }), false);
  assert.equal(isGeographicCoord({ lat: Number.NaN, lng: 0 }), false);
  assert.equal(isGeographicCoord(null), false);
  assert.equal(isPresentCityCoords({ lat: 0, lng: 0 }), false);
});

test('un intero non rappresentabile in sicurezza non descrive l arricchimento', () => {
  assert.match(
    describePersonEnrichment({
      saved: Number.MAX_SAFE_INTEGER + 1,
      failed: 0,
      skipped: 0,
    }),
    /non descrivibile/,
  );
});

test('i contatori di arricchimento non validi non producono un esito numerico', () => {
  assert.match(describePersonEnrichment({ saved: -1, failed: 0, skipped: 0 }), /non descrivibile/);
  assert.match(describePersonEnrichment({ saved: 1.5, failed: 0, skipped: 0 }), /non descrivibile/);
  assert.match(
    describePersonEnrichment({ saved: Number.NaN, failed: 0, skipped: 0 }),
    /non descrivibile/,
  );
  assert.match(describePersonEnrichment({ saved: 2, failed: 0, skipped: 0 }), /completato/);
});

test('le chiavi canoniche complete consentono preserve anche con chiavi aggiuntive', () => {
  const incomplete = planMagicCityCoreSections({
    status: 'draft',
    details: { ratings: { ...ratings, cultura: undefined, extra: 90 } },
  });
  assert.equal(incomplete.ratings, 'generate');

  const complete = planMagicCityCoreSections({
    status: 'draft',
    details: { ratings: { ...ratings, extra: 1 } },
  });
  assert.equal(complete.ratings, 'preserve');
});

test('contatori infiniti o non oggetto non descrivono un arricchimento', () => {
  assert.match(
    describePersonEnrichment({ saved: Number.POSITIVE_INFINITY, failed: 0, skipped: 0 }),
    /non descrivibile/,
  );
  assert.match(
    describePersonEnrichment({ saved: Number.NEGATIVE_INFINITY, failed: 0, skipped: 0 }),
    /non descrivibile/,
  );
  assert.match(describePersonEnrichment(null), /non descrivibile/);
  assert.match(describePersonEnrichment({}), /non descrivibile/);
  assert.match(describePersonEnrichment({ saved: 1 }), /non descrivibile/);
  assert.match(describePersonEnrichment({ saved: 1, failed: 0 }), /non descrivibile/);
});

test('rating null, array, zero e cinquanta seguono il contratto', () => {
  assert.equal(
    planMagicCityCoreSections({ status: 'draft', details: { ratings: null } }).ratings,
    'generate',
  );
  assert.equal(
    planMagicCityCoreSections({ status: 'draft', details: { ratings: [] } }).ratings,
    'generate',
  );
  const zeros = Object.fromEntries(Object.keys(ratings).map((key) => [key, 0]));
  const fifties = Object.fromEntries(Object.keys(ratings).map((key) => [key, 50]));
  assert.equal(
    planMagicCityCoreSections({ status: 'draft', details: { ratings: zeros } }).ratings,
    'preserve',
  );
  assert.equal(
    planMagicCityCoreSections({ status: 'needs_check', details: { ratings: fifties } }).ratings,
    'preserve',
  );
});
