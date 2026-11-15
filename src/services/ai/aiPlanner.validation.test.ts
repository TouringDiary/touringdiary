import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OpeningHours } from '../../types/shared/primitives';
import {
  assertModifyItineraryAiResponse,
  assertPlannerGenerationConfig,
  assertRoadbookAiResponse,
  buildPlannerPoiSourceList,
  cacheHasUsablePoiId,
  canonicalizeMatchedPoiId,
  classifyMatchedPoiId,
  classifyOptionalTextField,
  describeOpeningHours,
  extractTrustedRealPoiCopy,
  findUsableCachedPoiById,
  hasTrustedGeoCoords,
  isDomainPoiCategory,
  isUsableCandidatePoi,
  lookupUsableCachedPoiById,
  type PlannerPoiRef,
  type PlannerSessionConfig,
  parseVisitDurationMinutes,
  resolveDestinationCityIdFromManifest,
  resolveTrustedPoiCityIdFromManifest,
  selectPoisByTourismInterest,
  trustedCoordsFromUnknown,
  usablePlannerActivityName,
  usablePoiImageUrl,
  usablePoiRating,
  validatePlannerItinerary,
} from './aiPlanner';
import type { AiItineraryItem } from './types';

function poi(partial: Partial<PlannerPoiRef> & Pick<PlannerPoiRef, 'id' | 'name'>): PlannerPoiRef {
  return {
    category: 'monument',
    tourismInterest: 'high',
    ...partial,
  };
}

function stop(
  partial: Partial<AiItineraryItem> &
    Pick<AiItineraryItem, 'dayIndex' | 'time' | 'activityName' | 'matchedPoiId' | 'visitDuration'>,
): AiItineraryItem {
  return {
    category: 'monument',
    description: '',
    lat: 0,
    lng: 0,
    ...partial,
  };
}

function config(overrides: Partial<PlannerSessionConfig> = {}): PlannerSessionConfig {
  return {
    dailyLogistics: [
      {
        dayIndex: 0,
        start: 'Hotel Alpha',
        end: 'Hotel Alpha',
        startTime: '09:00',
        endTime: '19:00',
      },
    ],
    styles: ['balanced'],
    globalMaxDistance: 15,
    bufferMinutes: 15,
    startTime: '09:00',
    endTime: '19:00',
    startLocation: 'Hotel Alpha',
    endLocation: 'Hotel Alpha',
    ...overrides,
  };
}

/** Session without indicated bases (skips base→stop legs). */
function configNoBase(overrides: Partial<PlannerSessionConfig> = {}): PlannerSessionConfig {
  return config({
    startLocation: '',
    endLocation: '',
    dailyLogistics: [
      {
        dayIndex: 0,
        start: '',
        end: '',
        startTime: '09:00',
        endTime: '19:00',
      },
    ],
    ...overrides,
  });
}

const hotel = poi({
  id: 'hotel-1',
  name: 'Hotel Alpha',
  category: 'hotel',
  lat: 45.0,
  lng: 9.0,
});
const museo = poi({ id: 'museo-1', name: 'Museo', lat: 45.01, lng: 9.01 });
const torre = poi({ id: 'torre-1', name: 'Torre', lat: 45.012, lng: 9.012 });
const noGeo = poi({ id: 'nogeo-1', name: 'Senza Geo' });
/** ~15.05 km north of hotel — just over a 15 km limit (raw haversine, not rounded). */
const justOver15 = poi({ id: 'edge-1', name: 'Oltre Limite', lat: 45.1352, lng: 9.0 });

describe('canonicalizeMatchedPoiId', () => {
  it('trims and drops empty', () => {
    assert.equal(canonicalizeMatchedPoiId('  abc  '), 'abc');
    assert.equal(canonicalizeMatchedPoiId(''), undefined);
    assert.equal(canonicalizeMatchedPoiId('   '), undefined);
    assert.equal(canonicalizeMatchedPoiId(undefined), undefined);
  });
});

describe('hasTrustedGeoCoords', () => {
  it('rejects out-of-range, placeholder and non-finite values', () => {
    assert.equal(hasTrustedGeoCoords(45, 9), true);
    assert.equal(hasTrustedGeoCoords(0, 0), false);
    assert.equal(hasTrustedGeoCoords(91, 9), false);
    assert.equal(hasTrustedGeoCoords(45, 181), false);
    assert.equal(hasTrustedGeoCoords(Number.NaN, 9), false);
  });
});

describe('parseVisitDurationMinutes', () => {
  it('parses product formats and rejects unknown/empty', () => {
    assert.equal(parseVisitDurationMinutes('1h'), 60);
    assert.equal(parseVisitDurationMinutes('30 min'), 30);
    assert.equal(parseVisitDurationMinutes('1h 30min'), 90);
    assert.equal(parseVisitDurationMinutes('1h30min'), 90);
    assert.equal(parseVisitDurationMinutes(''), null);
    assert.equal(parseVisitDurationMinutes('circa'), null);
    assert.equal(parseVisitDurationMinutes('0h'), null);
    assert.equal(parseVisitDurationMinutes(`${Number.MAX_SAFE_INTEGER}h`), null);
    assert.equal(parseVisitDurationMinutes(`${'9'.repeat(20)} min`), null);
  });
});

describe('assertPlannerGenerationConfig', () => {
  it('rejects invalid daysCount, distance, buffer and session times', () => {
    assert.throws(() => assertPlannerGenerationConfig(0, config()), /tra 1 e 30/);
    assert.throws(() => assertPlannerGenerationConfig(31, config()), /tra 1 e 30/);
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ globalMaxDistance: 0 })),
      /globalMaxDistance/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ bufferMinutes: -1 })),
      /bufferMinutes/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ bufferMinutes: 1.5 })),
      /bufferMinutes/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ bufferMinutes: Number.NaN })),
      /bufferMinutes/,
    );
    assert.throws(() => {
      const cfg = config();
      Reflect.deleteProperty(cfg, 'startTime');
      assertPlannerGenerationConfig(1, cfg);
    }, /startTime/);
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ startTime: '9:30', endTime: '19:30' })),
      /HH:MM/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ startTime: '25:00', endTime: '19:00' })),
      /HH:MM/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ startTime: '19:00', endTime: '09:00' })),
      /successivo/,
    );
  });

  it('rejects duplicate dayIndex in dailyLogistics', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          2,
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '10:00',
                endTime: '18:00',
              },
            ],
          }),
        ),
      /dayIndex duplicato/,
    );
  });

  it('rejects negative dayIndex in dailyLogistics', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          2,
          config({
            dailyLogistics: [
              {
                dayIndex: -1,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /fuori intervallo/,
    );
  });

  it('rejects fractional dayIndex in dailyLogistics', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          2,
          config({
            dailyLogistics: [
              {
                dayIndex: 0.5,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /deve essere un intero/,
    );
  });

  it('rejects dayIndex equal to or greater than daysCount', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          1,
          config({
            dailyLogistics: [
              {
                dayIndex: 1,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /fuori intervallo/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          2,
          config({
            dailyLogistics: [
              {
                dayIndex: 2,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /fuori intervallo/,
    );
  });

  it('accepts the maximum of 30 days', () => {
    assert.doesNotThrow(() => assertPlannerGenerationConfig(30, config()));
  });

  it('returns trimmed validated session times', () => {
    const times = assertPlannerGenerationConfig(
      2,
      config({ startTime: ' 09:30 ', endTime: '19:30' }),
    );
    assert.equal(times.startTime, '09:30');
    assert.equal(times.endTime, '19:30');
  });
});

describe('validatePlannerItinerary', () => {
  it('rejects matchedPoiId not present in the prompt list', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Extra',
              matchedPoiId: 'other-city-poi',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /non presente nel prompt/,
    );
  });

  it('rejects non-canonical matchedPoiId with bordering spaces', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: '  museo-1  ',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /non canonico/,
    );
  });

  it('rejects consecutive stops when a POI lacks trusted coordinates', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '12:00',
              activityName: 'Senza Geo',
              matchedPoiId: 'nogeo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, noGeo],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /non verificabile/,
    );
  });

  it('rejects custom activity in a consecutive pair without verifiable distance', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '12:00',
              activityName: 'Passeggiata libera',
              matchedPoiId: '',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /attività personalizzata/,
    );
  });

  it('rejects distance just above the configured limit using unrounded km', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Hotel visit',
              matchedPoiId: 'hotel-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '12:00',
              activityName: 'Oltre',
              matchedPoiId: 'edge-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [hotel, justOver15],
          config({
            globalMaxDistance: 15,
            startLocation: 'Base ignota',
            endLocation: 'Base ignota',
          }),
        ),
      /oltre il massimo di 15 km/,
    );
  });

  it('rejects out-of-range coordinates as untrusted for consecutive stops', () => {
    const bad = poi({ id: 'bad-1', name: 'Bad', lat: 95, lng: 9 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '12:00',
              activityName: 'Bad',
              matchedPoiId: 'bad-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, bad],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /non verificabile/,
    );
  });

  it('rejects distance between end of day N and start of day N+1 over the limit', () => {
    const far = poi({ id: 'far-1', name: 'Lontano', lat: 46.0, lng: 10.0 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 1,
              time: '10:00',
              activityName: 'Lontano',
              matchedPoiId: 'far-1',
              visitDuration: '1h',
            }),
          ],
          2,
          [museo, far],
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
              {
                dayIndex: 1,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
            startLocation: '',
            endLocation: '',
          }),
        ),
      /fine giorno 0 e inizio giorno 1/,
    );
  });

  it('links occupied days across an empty missing day index without inventing stops', () => {
    const near = poi({ id: 'near-1', name: 'Vicino', lat: 45.015, lng: 9.015 });
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
          stop({
            dayIndex: 2,
            time: '10:00',
            activityName: 'Vicino',
            matchedPoiId: 'near-1',
            visitDuration: '1h',
          }),
        ],
        3,
        [museo, near],
        config({
          dailyLogistics: [
            {
              dayIndex: 0,
              start: '',
              end: '',
              startTime: '09:00',
              endTime: '19:00',
            },
            {
              dayIndex: 2,
              start: '',
              end: '',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
          startLocation: '',
          endLocation: '',
        }),
      ),
    );
  });

  it('checks start base → first stop when the base has trusted coords', () => {
    const farFromHotel = poi({ id: 'far-2', name: 'Molto Lontano', lat: 46.5, lng: 10.5 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Lontano',
              matchedPoiId: 'far-2',
              visitDuration: '1h',
            }),
          ],
          1,
          [farFromHotel],
          config(),
          [hotel, farFromHotel],
        ),
      /partenza→prima tappa/,
    );
  });

  it('checks last stop → return base when the base has trusted coords', () => {
    const farFromHotel = poi({ id: 'far-3', name: 'Molto Lontano 2', lat: 46.5, lng: 10.5 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Lontano',
              matchedPoiId: 'far-3',
              visitDuration: '1h',
            }),
          ],
          1,
          [farFromHotel],
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: 'Hotel Alpha',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
            startLocation: '',
            endLocation: 'Hotel Alpha',
          }),
          [hotel, farFromHotel],
        ),
      /ultima tappa→rientro/,
    );
  });

  it('resolves hotel base from geoLookup even when hotel is excluded from the prompt shortlist', () => {
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config(),
        [hotel, museo],
      ),
    );
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Oltre',
              matchedPoiId: 'edge-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [justOver15],
          config(),
          [hotel, justOver15],
        ),
      /oltre il massimo di 15 km/,
    );
  });

  it('does not arbitrarily pick among ambiguous duplicate base names (base leg skipped)', () => {
    const hotelTwin = poi({
      id: 'hotel-2',
      name: 'Hotel Alpha',
      category: 'hotel',
      lat: 45.02,
      lng: 9.02,
    });
    // Ambiguous base is not uniquely geolocalizable → base distance not enforced;
    // itinerary must still validate (single in-range stop).
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config(),
        [hotel, hotelTwin, museo],
      ),
    );
  });

  it('allows indicated base without trusted coordinates (base leg skipped, not failed)', () => {
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config({
          startLocation: 'Hotel Fantasma',
          endLocation: 'Hotel Fantasma',
          dailyLogistics: [
            {
              dayIndex: 0,
              start: 'Hotel Fantasma',
              end: 'Hotel Fantasma',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
        }),
        [museo],
      ),
    );
  });

  it('still requires consecutive POI distances when base is not geolocalizable', () => {
    // ~16.7 km north of museo (45.01, 9.01) — over 15 km between consecutive stops.
    const farFromMuseo = poi({ id: 'far-m', name: 'Lontano Museo', lat: 45.16, lng: 9.01 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '12:00',
              activityName: 'Lontano',
              matchedPoiId: 'far-m',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, farFromMuseo],
          config({
            startLocation: 'Hotel Fantasma',
            endLocation: 'Hotel Fantasma',
            dailyLogistics: [
              {
                dayIndex: 0,
                start: 'Hotel Fantasma',
                end: 'Hotel Fantasma',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
          }),
          [museo, farFromMuseo],
        ),
      /oltre il massimo di 15 km/,
    );
  });

  it('rejects invalid config when validatePlannerItinerary is called directly', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({ globalMaxDistance: -5 }),
        ),
      /globalMaxDistance/,
    );
  });

  it('rejects unparseable visitDuration', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: 'un quarto',
            }),
          ],
          1,
          [museo],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /Durata visita non interpretabile/,
    );
  });

  it('rejects insufficient buffer between visits', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '2h',
            }),
            stop({
              dayIndex: 0,
              time: '11:30',
              activityName: 'Torre',
              matchedPoiId: 'torre-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, torre],
          config({ startLocation: 'Base ignota', endLocation: 'Base ignota' }),
        ),
      /buffer insufficiente/,
    );
  });

  it('rejects incoherent day time windows without inventing fallbacks', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: 'Base ignota',
                end: 'Base ignota',
                startTime: '19:00',
                endTime: '09:00',
              },
            ],
            startLocation: 'Base ignota',
            endLocation: 'Base ignota',
          }),
        ),
      /incoerente/,
    );
  });

  it('accepts a coherent single-POI day when base distance is within limit', () => {
    // geoLookup must include the hotel so base→POI distance is actually checked.
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config(),
        [hotel, museo],
      ),
    );
    const farHotel = poi({
      id: 'hotel-far',
      name: 'Hotel Alpha',
      category: 'hotel',
      lat: 46.5,
      lng: 10.5,
    });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config(),
          [farHotel, museo],
        ),
      /oltre il massimo di 15 km/,
    );
  });

  it('rejects AI stops returned in reverse chronological order (no silent re-sort)', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '14:00',
              activityName: 'Torre',
              matchedPoiId: 'torre-1',
              visitDuration: '1h',
            }),
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, torre],
          configNoBase(),
        ),
      /Ordine cronologico non valido/,
    );
  });

  it('keeps caller plan order identical when validation succeeds (no reordering side effect)', () => {
    const plan = [
      stop({
        dayIndex: 0,
        time: '10:00',
        activityName: 'Museo',
        matchedPoiId: 'museo-1',
        visitDuration: '1h',
      }),
      stop({
        dayIndex: 0,
        time: '12:00',
        activityName: 'Torre',
        matchedPoiId: 'torre-1',
        visitDuration: '1h',
      }),
    ];
    const before = plan.map((p) => `${p.time}:${p.matchedPoiId}`);
    validatePlannerItinerary(plan, 1, [museo, torre], configNoBase());
    assert.deepEqual(
      plan.map((p) => `${p.time}:${p.matchedPoiId}`),
      before,
    );
    assert.equal(plan[0]?.activityName, 'Museo');
    assert.equal(plan[1]?.activityName, 'Torre');
  });

  it('resolves city-centre base via geoAnchors without a same-named POI', () => {
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config({
          startLocation: 'Centro di Milano',
          endLocation: '',
          dailyLogistics: [
            {
              dayIndex: 0,
              start: 'Centro di Milano',
              end: '',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
          geoAnchors: [{ label: 'Centro di Milano', lat: 45.0, lng: 9.0 }],
        }),
      ),
    );
    const far = poi({ id: 'far-c', name: 'Lontano Centro', lat: 46.5, lng: 10.5 });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Lontano',
              matchedPoiId: 'far-c',
              visitDuration: '1h',
            }),
          ],
          1,
          [far],
          config({
            startLocation: 'Centro di Milano',
            endLocation: '',
            dailyLogistics: [
              {
                dayIndex: 0,
                start: 'Centro di Milano',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
            ],
            geoAnchors: [{ label: 'Centro di Milano', lat: 45.0, lng: 9.0 }],
          }),
        ),
      /oltre il massimo di 15 km/,
    );
  });

  it('skips base leg when hotel namesake has no trusted coordinates', () => {
    const hotelNoGeo = poi({ id: 'hotel-ng', name: 'Hotel Cieco', category: 'hotel' });
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config({
          startLocation: 'Hotel Cieco',
          endLocation: 'Hotel Cieco',
          dailyLogistics: [
            {
              dayIndex: 0,
              start: 'Hotel Cieco',
              end: 'Hotel Cieco',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
        }),
        [hotelNoGeo, museo],
      ),
    );
  });

  it('rejects unparseable stop time', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: 'mattina',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /Orario tappa non valido/,
    );
  });

  it('rejects a stop that starts after the daily window', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '20:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /fuori dalla finestra/,
    );
  });

  it('rejects a visit that ends after the daily window', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '18:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '2h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /oltre la fine giornata/,
    );
  });

  it('rejects visit duration plus buffer that leaves no room for the next stop', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '3h',
            }),
            stop({
              dayIndex: 0,
              time: '12:30',
              activityName: 'Torre',
              matchedPoiId: 'torre-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, torre],
          configNoBase({ bufferMinutes: 30 }),
        ),
      /buffer insufficiente/,
    );
  });

  it('uses trusted geoAnchor when a same-named POI lacks coordinates', () => {
    const hotelNoGeo = poi({ id: 'hotel-ng2', name: 'Hotel Alpha', category: 'hotel' });
    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
          }),
        ],
        1,
        [museo],
        config({
          geoAnchors: [{ label: 'Hotel Alpha', lat: 45.0, lng: 9.0 }],
        }),
        [hotelNoGeo, museo],
      ),
    );
  });

  it('keeps dayIndex values without shifting when the plan starts after day zero', () => {
    const plan = [
      stop({
        dayIndex: 1,
        time: '10:00',
        activityName: 'Museo',
        matchedPoiId: 'museo-1',
        visitDuration: '1h',
      }),
    ];
    validatePlannerItinerary(
      plan,
      2,
      [museo],
      config({
        startLocation: '',
        endLocation: '',
        dailyLogistics: [
          {
            dayIndex: 0,
            start: '',
            end: '',
            startTime: '09:00',
            endTime: '19:00',
          },
          {
            dayIndex: 1,
            start: '',
            end: '',
            startTime: '09:00',
            endTime: '19:00',
          },
        ],
      }),
    );
    assert.equal(plan[0]?.dayIndex, 1);
  });

  it('rejects duplicate dayIndex via validatePlannerItinerary', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          config({
            startLocation: '',
            endLocation: '',
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '09:00',
                endTime: '19:00',
              },
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '10:00',
                endTime: '18:00',
              },
            ],
          }),
        ),
      /dayIndex duplicato/,
    );
  });
});

describe('resolveDestinationCityIdFromManifest', () => {
  it('returns the id only for a single valid name match', () => {
    const cities = [
      { id: 'city-milano', name: 'Milano' },
      { id: '   ', name: 'Vuota' },
    ];
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'milano'), 'city-milano');
    assert.equal(resolveDestinationCityIdFromManifest(cities, ' Milano '), 'city-milano');
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'Milano'), 'city-milano');
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'Roma'), null);
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'Vuota'), null);
    assert.equal(resolveDestinationCityIdFromManifest(cities, ''), null);
  });

  it('returns null when homonymous cities share the same name', () => {
    const cities = [
      { id: 'milano-it', name: 'Milano' },
      { id: 'milano-us', name: 'Milano' },
    ];
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'Milano'), null);
    assert.equal(resolveDestinationCityIdFromManifest(cities, 'milano'), null);
  });
});

describe('resolveTrustedPoiCityIdFromManifest', () => {
  it('accepts only non-empty trimmed ids present in the manifest', () => {
    const cities = [{ id: 'city-a' }, { id: 'city-b' }];
    assert.equal(resolveTrustedPoiCityIdFromManifest('city-a', cities), 'city-a');
    assert.equal(resolveTrustedPoiCityIdFromManifest('city-b', cities), 'city-b');
    assert.equal(resolveTrustedPoiCityIdFromManifest(undefined, cities), null);
    assert.equal(resolveTrustedPoiCityIdFromManifest('', cities), null);
    assert.equal(resolveTrustedPoiCityIdFromManifest('  city-a  ', cities), null);
    assert.equal(resolveTrustedPoiCityIdFromManifest('city-missing', cities), null);
  });
});

describe('unsafe visit end calculation', () => {
  it('rejects when startMin + durationMin is not a safe integer', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: `${Number.MAX_SAFE_INTEGER} min`,
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /Fine visita non calcolabile in modo sicuro/,
    );
  });
});

describe('usablePlannerActivityName', () => {
  it('rejects empty, whitespace-only and prefix-only names', () => {
    assert.equal(usablePlannerActivityName(''), null);
    assert.equal(usablePlannerActivityName('   '), null);
    assert.equal(usablePlannerActivityName('Partenza'), null);
    assert.equal(usablePlannerActivityName('Partenza da'), null);
    assert.equal(usablePlannerActivityName('Rientro a   '), null);
    assert.equal(usablePlannerActivityName('Partenza da Duomo'), 'Duomo');
    assert.equal(usablePlannerActivityName('Museo'), 'Museo');
  });
});

describe('validatePlannerItinerary activityName and category', () => {
  it('rejects empty, whitespace-only or prefix-only activityName', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: '   ',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /activityName non utilizzabile/,
    );
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Partenza da',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /activityName non utilizzabile/,
    );
  });

  it('rejects empty or non-allowed category', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
              category: '',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /category non ammessa/,
    );
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
              category: 'spaceship',
            }),
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /category non ammessa/,
    );
  });
});

describe('selectPoisByTourismInterest limits', () => {
  it('rejects negative, fractional and non-finite limits; accepts 0 and current caps', () => {
    const pool = [
      poi({ id: 'h1', name: 'A', tourismInterest: 'high' }),
      poi({ id: 'm1', name: 'B', tourismInterest: 'medium' }),
      poi({ id: 'l1', name: 'C', tourismInterest: 'low' }),
    ];
    assert.throws(() => selectPoisByTourismInterest(pool, -1), /limit/);
    assert.throws(() => selectPoisByTourismInterest(pool, 1.5), /limit/);
    assert.throws(() => selectPoisByTourismInterest(pool, Number.NaN), /limit/);
    assert.throws(() => selectPoisByTourismInterest(pool, Number.POSITIVE_INFINITY), /limit/);
    assert.deepEqual(selectPoisByTourismInterest(pool, 0), []);
    assert.equal(selectPoisByTourismInterest(pool, 80).length, 3);
    assert.equal(selectPoisByTourismInterest(pool, 40).length, 3);
    assert.equal(selectPoisByTourismInterest(pool, 2).length, 2);
  });
});

describe('buildPlannerPoiSourceList prompt structure', () => {
  it('keeps one physical line per POI when fields contain newlines and quotes', () => {
    const list = buildPlannerPoiSourceList([
      poi({
        id: 'id\nbreak',
        name: 'Nome "X"\nEvil | CAT:',
        category: 'monument',
        subCategory: 'sub\rline',
      }),
      poi({ id: 'safe', name: 'Ok', category: 'food' }),
    ]);
    const lines = list.split('\n');
    assert.equal(lines.length, 2);
    assert.equal(lines[0]?.includes('\n'), false);
    assert.ok(lines[0]?.includes('\\"'));
    assert.ok(lines[0]?.includes('ID: "id break"'));
    assert.ok(lines[1]?.includes('ID: "safe"'));
  });

  it('neutralizes pipe separators so they cannot invent prompt fields', () => {
    const baselineSeps = (
      buildPlannerPoiSourceList([
        poi({ id: 'safe', name: 'Ok', category: 'food', subCategory: '' }),
      ]).match(/ \| /g) ?? []
    ).length;
    const list = buildPlannerPoiSourceList([
      poi({
        id: 'a|b',
        name: 'Nome | CAT: "fake"',
        category: 'monument|hotel',
        subCategory: 'x|y',
      }),
    ]);
    assert.equal(list.split('\n').length, 1);
    assert.equal(list.includes(' | CAT: "fake"'), false);
    assert.ok(list.includes('ID: "a b"'));
    assert.match(list, /NOME: "Nome\s+CAT:/);
    assert.ok(list.includes('\\"fake\\"'));
    assert.equal((list.match(/ \| /g) ?? []).length, baselineSeps);
  });

  it('neutralizes Unicode line/paragraph separators and C1 controls', () => {
    const list = buildPlannerPoiSourceList([
      poi({
        id: `id\u2028next`,
        name: `Nome\u2029Fine\u0085`,
        category: 'monument',
        subCategory: 'sub\u009f',
        openingHoursSummary: 'ore\u2028fake',
      }),
    ]);
    assert.equal(list.split('\n').length, 1);
    assert.equal(list.includes('\u2028'), false);
    assert.equal(list.includes('\u2029'), false);
    assert.equal(list.includes('\u0085'), false);
    assert.equal(list.includes('\u009f'), false);
    assert.ok(list.includes('ID: "id next"'));
    assert.ok(list.includes('Nome Fine'));
  });
});

describe('assertPlannerGenerationConfig runtime shapes', () => {
  it('accepts empty/whitespace base strings and rejects null/wrong-typed locations', () => {
    assert.doesNotThrow(() =>
      assertPlannerGenerationConfig(1, config({ startLocation: '', endLocation: '' })),
    );
    assert.doesNotThrow(() =>
      assertPlannerGenerationConfig(1, config({ startLocation: '   ', endLocation: '  ' })),
    );
    assert.doesNotThrow(() => assertPlannerGenerationConfig(1, configNoBase()));
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          startLocation: null as unknown as string,
        }),
      /startLocation deve essere una stringa/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          endLocation: 12 as unknown as string,
        }),
      /endLocation deve essere una stringa/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          dailyLogistics: [
            {
              dayIndex: 0,
              start: null as unknown as string,
              end: '',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
        }),
      /dailyLogistics.start deve essere una stringa/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          dailyLogistics: [
            {
              dayIndex: 0,
              start: '',
              end: true as unknown as string,
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
        }),
      /dailyLogistics.end deve essere una stringa/,
    );
    assert.doesNotThrow(() =>
      assertPlannerGenerationConfig(1, {
        ...config(),
        dailyLogistics: [
          {
            dayIndex: 0,
            start: '',
            end: '   ',
            startTime: '09:00',
            endTime: '19:00',
          },
        ],
      }),
    );
  });

  it('rejects null/non-object dailyLogistics entries and non-string fields', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          dailyLogistics: [null as unknown as PlannerSessionConfig['dailyLogistics'][number]],
        }),
      /non oggetto/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          dailyLogistics: [
            {
              dayIndex: 0,
              start: 12 as unknown as string,
              end: '',
              startTime: '09:00',
              endTime: '19:00',
            },
          ],
        }),
      /start deve essere una stringa/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          dailyLogistics: [
            {
              dayIndex: 0,
              start: '',
              end: '',
              startTime: 900 as unknown as string,
              endTime: '19:00',
            },
          ],
        }),
      /startTime deve essere una stringa/,
    );
  });

  it('rejects non-array or non-string styles', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          styles: 'balanced' as unknown as string[],
        }),
      /styles deve essere un array/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          styles: [1 as unknown as string],
        }),
      /solo stringhe/,
    );
  });
});

describe('assertRoadbookAiResponse / assertModifyItineraryAiResponse', () => {
  it('rejects malformed Roadbook payloads', () => {
    assert.throws(() => assertRoadbookAiResponse(null), /array/);
    assert.throws(() => assertRoadbookAiResponse({}), /array/);
    assert.throws(() => assertRoadbookAiResponse([null]), /giornata non oggetto/);
    assert.throws(
      () => assertRoadbookAiResponse([{ dayIndex: 0, segments: 'x' }]),
      /segments deve essere un array/,
    );
    assert.throws(
      () => assertRoadbookAiResponse([{ dayIndex: -1, segments: [] }]),
      /dayIndex deve essere un intero/,
    );
    assert.throws(
      () => assertRoadbookAiResponse([{ dayIndex: 0, segments: [null] }]),
      /non è un oggetto/,
    );
    assert.throws(
      () => assertRoadbookAiResponse([{ dayIndex: 0, segments: ['walk'] }]),
      /non è un oggetto/,
    );
    assert.throws(
      () =>
        assertRoadbookAiResponse([
          {
            dayIndex: 0,
            segments: [
              {
                from: 'A',
                to: 'B',
                transportMode: 'teleport',
                duration: '1h',
                instructions: 'x',
                transportCost: '0',
                ticketCost: '0',
                foodCost: '0',
              },
            ],
          },
        ]),
      /transportMode non ammesso/,
    );
    assert.throws(
      () =>
        assertRoadbookAiResponse([
          {
            dayIndex: 0,
            segments: [
              {
                from: 'A',
                to: 'B',
                transportMode: 'walk',
                duration: '1h',
                instructions: 'x',
                transportCost: '0',
                ticketCost: '0',
              },
            ],
          },
        ]),
      /foodCost/,
    );
    assert.deepEqual(assertRoadbookAiResponse([{ dayIndex: 0, segments: [] }]), [
      { dayIndex: 0, segments: [] },
    ]);
    assert.throws(
      () =>
        assertRoadbookAiResponse([
          { dayIndex: 0, segments: [] },
          { dayIndex: 0, segments: [] },
        ]),
      /dayIndex duplicato/,
    );
  });

  it('rejects malformed modify payloads and does not invent fallbacks', () => {
    assert.throws(() => assertModifyItineraryAiResponse(null), /oggetto/);
    assert.throws(() => assertModifyItineraryAiResponse([]), /oggetto/);
    assert.throws(
      () => assertModifyItineraryAiResponse({ chatReply: 'ok' }),
      /updatedPlan deve essere un array/,
    );
    assert.throws(
      () => assertModifyItineraryAiResponse({ updatedPlan: [], chatReply: 'ok' }),
      /updatedPlan non puo essere vuoto/,
    );
    assert.throws(
      () => assertModifyItineraryAiResponse({ updatedPlan: [], chatReply: 1 }),
      /updatedPlan non puo essere vuoto/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [null],
          chatReply: 'ok',
        }),
      /updatedPlan\[0\] deve essere un oggetto/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ dayIndex: 0, time: '10:00', activityName: 'X' }],
          chatReply: 'ok',
        }),
      /category non ammessa|visitDuration obbligatoria/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [
            {
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              category: 'monument',
              visitDuration: '1h',
              description: 'ok',
            },
          ],
          chatReply: '   ',
        }),
      /chatReply deve essere una stringa non vuota/,
    );
  });
});

describe('validatePlannerItinerary runtime plan shape', () => {
  it('rejects non-array, empty and non-object plan entries', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(null as unknown as AiItineraryItem[], 1, [museo], configNoBase()),
      /atteso un array/,
    );
    assert.throws(() => validatePlannerItinerary([], 1, [museo], configNoBase()), /Piano AI vuoto/);
    assert.throws(
      () =>
        validatePlannerItinerary([null as unknown as AiItineraryItem], 1, [museo], configNoBase()),
      /ogni tappa deve essere un oggetto/,
    );
    assert.throws(
      () =>
        validatePlannerItinerary(['x' as unknown as AiItineraryItem], 1, [museo], configNoBase()),
      /ogni tappa deve essere un oggetto/,
    );
  });

  it('rejects incomplete or mistyped optional lat/lng; allows both absent or both finite', () => {
    const baseStop = () =>
      stop({
        dayIndex: 0,
        time: '10:00',
        activityName: 'Museo',
        matchedPoiId: 'museo-1',
        visitDuration: '1h',
      });

    const incomplete = baseStop();
    Reflect.deleteProperty(incomplete, 'lng');
    assert.throws(
      () => validatePlannerItinerary([incomplete], 1, [museo], configNoBase()),
      /Coordinate tappa incomplete/,
    );

    const nanLat = baseStop();
    Reflect.set(nanLat, 'lat', Number.NaN);
    Reflect.set(nanLat, 'lng', 9);
    assert.throws(
      () => validatePlannerItinerary([nanLat], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const infLat = baseStop();
    Reflect.set(infLat, 'lat', Number.POSITIVE_INFINITY);
    Reflect.set(infLat, 'lng', 9);
    assert.throws(
      () => validatePlannerItinerary([infLat], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const nanLng = baseStop();
    Reflect.set(nanLng, 'lat', 45);
    Reflect.set(nanLng, 'lng', Number.NaN);
    assert.throws(
      () => validatePlannerItinerary([nanLng], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const infLng = baseStop();
    Reflect.set(infLng, 'lat', 45);
    Reflect.set(infLng, 'lng', Number.POSITIVE_INFINITY);
    assert.throws(
      () => validatePlannerItinerary([infLng], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const nullLng = baseStop();
    Reflect.set(nullLng, 'lat', 45);
    Reflect.set(nullLng, 'lng', null);
    assert.throws(
      () => validatePlannerItinerary([nullLng], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const stringLng = baseStop();
    Reflect.set(stringLng, 'lat', 45);
    Reflect.set(stringLng, 'lng', '9');
    assert.throws(
      () => validatePlannerItinerary([stringLng], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const stringLat = baseStop();
    Reflect.set(stringLat, 'lat', '45');
    assert.throws(
      () => validatePlannerItinerary([stringLat], 1, [museo], configNoBase()),
      /Coordinate tappa non valide/,
    );

    const absent = baseStop();
    Reflect.deleteProperty(absent, 'lat');
    Reflect.deleteProperty(absent, 'lng');
    assert.doesNotThrow(() => validatePlannerItinerary([absent], 1, [museo], configNoBase()));

    assert.doesNotThrow(() =>
      validatePlannerItinerary(
        [
          stop({
            dayIndex: 0,
            time: '10:00',
            activityName: 'Museo',
            matchedPoiId: 'museo-1',
            visitDuration: '1h',
            lat: 45.01,
            lng: 9.01,
          }),
        ],
        1,
        [museo],
        configNoBase(),
      ),
    );
  });

  it('rejects out-of-range and non-integer stop dayIndex (plan stops, not logistics/modify)', () => {
    const validFields = {
      time: '10:00' as const,
      activityName: 'Museo',
      matchedPoiId: 'museo-1',
      visitDuration: '1h',
    };

    assert.throws(
      () =>
        validatePlannerItinerary(
          [stop({ ...validFields, dayIndex: -1 })],
          1,
          [museo],
          configNoBase(),
        ),
      /Giorno non valido nel risultato AI \(dayIndex=-1/,
    );

    assert.throws(
      () =>
        validatePlannerItinerary(
          [stop({ ...validFields, dayIndex: 0.5 })],
          1,
          [museo],
          configNoBase(),
        ),
      /Giorno non valido nel risultato AI \(dayIndex=0\.5/,
    );

    assert.throws(
      () =>
        validatePlannerItinerary(
          [stop({ ...validFields, dayIndex: 1 })],
          1,
          [museo],
          configNoBase(),
        ),
      /Giorno non valido nel risultato AI \(dayIndex=1, attesi 0\.\.0\)/,
    );

    const twoDayConfig = configNoBase({
      dailyLogistics: [
        {
          dayIndex: 0,
          start: '',
          end: '',
          startTime: '09:00',
          endTime: '19:00',
        },
        {
          dayIndex: 1,
          start: '',
          end: '',
          startTime: '09:00',
          endTime: '19:00',
        },
      ],
    });
    assert.throws(
      () =>
        validatePlannerItinerary(
          [stop({ ...validFields, dayIndex: Number.MAX_SAFE_INTEGER + 1 })],
          2,
          [museo],
          twoDayConfig,
        ),
      /Giorno non valido nel risultato AI \(dayIndex=/,
    );
  });
});

describe('assertPlannerGenerationConfig logistics times and geoAnchors', () => {
  it('rejects malformed daily times, incoherent windows and control chars as HH:MM', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          1,
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '9:00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /startTime deve essere HH:MM/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          1,
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '09:\n00',
                endTime: '19:00',
              },
            ],
          }),
        ),
      /startTime deve essere HH:MM/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(
          1,
          config({
            dailyLogistics: [
              {
                dayIndex: 0,
                start: '',
                end: '',
                startTime: '19:00',
                endTime: '09:00',
              },
            ],
          }),
        ),
      /finestra oraria incoerente/,
    );
  });

  it('rejects malformed geoAnchors and unsafe bufferMinutes', () => {
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          geoAnchors: null as unknown as PlannerSessionConfig['geoAnchors'],
        }),
      /geoAnchors deve essere un array/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          geoAnchors: [{ label: '  ', lat: 45, lng: 9 }],
        }),
      /label deve essere una stringa utilizzabile/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          geoAnchors: [{ label: 'Centro', lat: 0, lng: 0 }],
        }),
      /coordinate non attendibili/,
    );
    assert.throws(
      () =>
        assertPlannerGenerationConfig(1, {
          ...config(),
          bufferMinutes: Number.MAX_SAFE_INTEGER + 1,
        }),
      /intero sicuro/,
    );
  });
});

describe('selectPoisByTourismInterest malformed POI and interest', () => {
  it('skips POI without usable name and ignores non-domain tourismInterest in prompt lines', () => {
    const pool = [
      poi({ id: 'ok', name: 'Valido', tourismInterest: 'high' }),
      { id: 'bad', name: '   ', category: 'monument' } as PlannerPoiRef,
      null as unknown as PlannerPoiRef,
    ];
    const selected = selectPoisByTourismInterest(pool, 10);
    assert.equal(selected.length, 1);
    assert.equal(selected[0]?.id, 'ok');

    const list = buildPlannerPoiSourceList([
      poi({
        id: 't1',
        name: 'X',
        category: 'monument',
        tourismInterest: 'ultra' as unknown as 'high',
      }),
    ]);
    assert.equal(list.includes('INTEREST:'), false);
  });
});

describe('POI prompt fields cannot invent structure via pipes', () => {
  it('escapes pipe and quotes inside POI name/id fields', () => {
    const list = buildPlannerPoiSourceList([
      poi({
        id: 'base',
        name: 'Hotel | "Alpha"\nEvil',
        category: 'hotel',
      }),
    ]);
    assert.equal(list.split('\n').length, 1);
    assert.equal(list.includes('| "Alpha"'), false);
    assert.ok(list.includes('\\"Alpha\\"'));
  });
});

describe('parseHhMm via validatePlannerItinerary non-string times', () => {
  it('rejects numeric, boolean and null time without TypeError', () => {
    for (const badTime of [10, true, null] as const) {
      assert.throws(
        () =>
          validatePlannerItinerary(
            [
              {
                ...stop({
                  dayIndex: 0,
                  time: '10:00',
                  activityName: 'Museo',
                  matchedPoiId: 'museo-1',
                  visitDuration: '1h',
                }),
                time: badTime as unknown as string,
              },
            ],
            1,
            [museo],
            configNoBase(),
          ),
        /Orario tappa non valido|time/,
      );
    }
  });
});

describe('assertPlannerGenerationConfig nullish config', () => {
  it('rejects null, non-object and array config', () => {
    assert.throws(
      () => assertPlannerGenerationConfig(1, null as unknown as PlannerSessionConfig),
      /config di generazione non valida/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, 'x' as unknown as PlannerSessionConfig),
      /config di generazione non valida/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, [] as unknown as PlannerSessionConfig),
      /config di generazione non valida/,
    );
  });
});

describe('resolveDestinationCityIdFromManifest malformed entries', () => {
  it('ignores null entries, invalid names and invalid ids; keeps unique match rule', () => {
    assert.equal(
      resolveDestinationCityIdFromManifest(
        [null as unknown as { id: string; name: string }, { id: 'ok', name: 'Milano' }],
        'Milano',
      ),
      'ok',
    );
    assert.equal(
      resolveDestinationCityIdFromManifest([{ id: 'x', name: 12 as unknown as string }], 'Milano'),
      null,
    );
    assert.equal(
      resolveDestinationCityIdFromManifest([{ id: '  padded  ', name: 'Milano' }], 'Milano'),
      null,
    );
    assert.equal(
      resolveDestinationCityIdFromManifest(
        [
          { id: 'a', name: 'Milano' },
          { id: 'b', name: 'Milano' },
        ],
        'Milano',
      ),
      null,
    );
  });
});

describe('validatePlannerItinerary geoLookupPois shape', () => {
  it('rejects non-array geoLookupPois', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo],
          configNoBase(),
          'bad' as unknown as PlannerPoiRef[],
        ),
      /geoLookupPois malformato/,
    );
  });
});

describe('assertRoadbookAiResponse strengthened fields', () => {
  it('rejects unsafe dayIndex and blank required segment strings', () => {
    assert.throws(
      () => assertRoadbookAiResponse([{ dayIndex: Number.MAX_SAFE_INTEGER + 1, segments: [] }]),
      /intero sicuro/,
    );
    assert.throws(
      () =>
        assertRoadbookAiResponse([
          {
            dayIndex: 0,
            segments: [
              {
                from: '   ',
                to: 'B',
                transportMode: 'walk',
                duration: '1h',
                instructions: 'go',
                transportCost: '0',
                ticketCost: '0',
                foodCost: '0',
              },
            ],
          },
        ]),
      /from.*stringa non vuota/,
    );
  });
});

describe('assertModifyItineraryAiResponse domain fields', () => {
  const validStop = {
    dayIndex: 0,
    time: '10:00',
    activityName: 'Museo',
    category: 'monument',
    visitDuration: '1h',
    description: 'ok',
  };

  it('rejects unsafe/negative dayIndex, bad time, blank name and bad category', () => {
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, dayIndex: -1 }],
          chatReply: 'ok',
        }),
      /dayIndex deve essere un intero sicuro/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, dayIndex: Number.MAX_SAFE_INTEGER + 1 }],
          chatReply: 'ok',
        }),
      /dayIndex deve essere un intero sicuro/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, time: '9:00' }],
          chatReply: 'ok',
        }),
      /time deve essere HH:MM/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, activityName: '   ' }],
          chatReply: 'ok',
        }),
      /activityName non utilizzabile/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, category: 'spaceship' }],
          chatReply: 'ok',
        }),
      /category non ammessa/,
    );
  });

  it('rejects missing/unparseable visitDuration and non-canonical matchedPoiId', () => {
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, visitDuration: undefined }],
          chatReply: 'ok',
        }),
      /visitDuration obbligatoria/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, visitDuration: 'circa' }],
          chatReply: 'ok',
        }),
      /visitDuration non interpretabile/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, matchedPoiId: '  id  ' }],
          chatReply: 'ok',
        }),
      /matchedPoiId non canonico/,
    );
  });

  it('rejects malformed address and invalid coordinate pairs', () => {
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, address: 12 as unknown as string }],
          chatReply: 'ok',
        }),
      /address deve essere una stringa/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: 45 }],
          chatReply: 'ok',
        }),
      /lat e lng insieme/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: Number.NaN, lng: 9 }],
          chatReply: 'ok',
        }),
      /lat\/lng devono essere numeri finiti/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: Number.POSITIVE_INFINITY, lng: 9 }],
          chatReply: 'ok',
        }),
      /lat\/lng devono essere numeri finiti/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: 91, lng: 9 }],
          chatReply: 'ok',
        }),
      /coordinate geografiche valide/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: 0, lng: 0 }],
          chatReply: 'ok',
        }),
      /coordinate geografiche valide/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [{ ...validStop, lat: '45' as unknown as number, lng: 9 }],
          chatReply: 'ok',
        }),
      /lat\/lng devono essere numeri finiti/,
    );
    const ok = assertModifyItineraryAiResponse({
      updatedPlan: [{ ...validStop, lat: 45.01, lng: 9.01 }],
      chatReply: 'ok',
    });
    assert.equal(ok.updatedPlan[0]?.lat, 45.01);
    assert.equal(ok.updatedPlan[0]?.lng, 9.01);
  });

  it('rejects empty or whitespace-only chatReply', () => {
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [validStop],
          chatReply: '',
        }),
      /chatReply deve essere una stringa non vuota/,
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse({
          updatedPlan: [validStop],
          chatReply: '   ',
        }),
      /chatReply deve essere una stringa non vuota/,
    );
  });
});

describe('resolveTrustedPoiCityIdFromManifest malformed cache/manifest', () => {
  it('returns null for non-array cities, null entries and malformed records', () => {
    assert.equal(
      resolveTrustedPoiCityIdFromManifest('city-a', null as unknown as { id: string }[]),
      null,
    );
    assert.equal(
      resolveTrustedPoiCityIdFromManifest('city-a', [
        null as unknown as { id: string },
        { id: 'city-a' },
      ]),
      'city-a',
    );
    assert.equal(
      resolveTrustedPoiCityIdFromManifest('city-a', [
        { id: 12 as unknown as string },
        [] as unknown as { id: string },
      ]),
      null,
    );
    assert.equal(resolveTrustedPoiCityIdFromManifest('  city-a  ', [{ id: 'city-a' }]), null);
  });
});

describe('validatePlannerItinerary description/address types', () => {
  it('rejects non-string description and address', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            {
              ...stop({
                dayIndex: 0,
                time: '10:00',
                activityName: 'Museo',
                matchedPoiId: 'museo-1',
                visitDuration: '1h',
              }),
              description: 12 as unknown as string,
            },
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /description non valida/,
    );
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            {
              ...stop({
                dayIndex: 0,
                time: '10:00',
                activityName: 'Museo',
                matchedPoiId: 'museo-1',
                visitDuration: '1h',
              }),
              address: true as unknown as string,
            },
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /address non valido/,
    );
  });
});

describe('selectPoisByTourismInterest unsafe limit and styles empty', () => {
  it('rejects non-safe integer limits', () => {
    assert.throws(
      () => selectPoisByTourismInterest([museo], Number.MAX_SAFE_INTEGER + 1),
      /intero sicuro/,
    );
  });

  it('rejects empty or whitespace-only styles', () => {
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ styles: [''] })),
      /stringhe vuote o solo spazi/,
    );
    assert.throws(
      () => assertPlannerGenerationConfig(1, config({ styles: ['  '] })),
      /stringhe vuote o solo spazi/,
    );
  });
});

describe('candidate POI cache usability helpers', () => {
  it('ignores null/malformed cache entries and finds valid matches', () => {
    const cache = [
      null,
      { id: 'bad' },
      { id: 'museo-1', name: 'Museo', category: 'monument', cityId: 'city-a' },
      'x',
    ];
    assert.equal(isUsableCandidatePoi(null), false);
    assert.equal(isUsableCandidatePoi({ id: '  x  ', name: 'A', category: 'monument' }), false);
    assert.equal(cacheHasUsablePoiId(cache, 'museo-1'), true);
    assert.equal(cacheHasUsablePoiId(cache, 'missing'), false);
    const found = findUsableCachedPoiById<{ id: string; name: string; category: string }>(
      cache,
      'museo-1',
    );
    assert.equal(found?.id, 'museo-1');
    assert.equal(found?.name, 'Museo');
    assert.equal(findUsableCachedPoiById(cache, 'bad'), undefined);
  });

  it('rejects ambiguous duplicate usable ids instead of picking one', () => {
    const cache = [
      { id: 'museo-1', name: 'Museo A', category: 'monument' },
      null,
      { id: 'museo-1', name: 'Museo B', category: 'monument' },
    ];
    const lookup = lookupUsableCachedPoiById(cache, 'museo-1');
    assert.equal(lookup.kind, 'ambiguous');
    if (lookup.kind === 'ambiguous') assert.equal(lookup.count, 2);
    assert.equal(cacheHasUsablePoiId(cache, 'museo-1'), false);
    assert.equal(findUsableCachedPoiById(cache, 'museo-1'), undefined);
  });
});

describe('optional text fields and trusted POI copy', () => {
  it('classifies absent, blank, invalid type and usable strings', () => {
    assert.deepEqual(classifyOptionalTextField(undefined), { status: 'absent' });
    assert.deepEqual(classifyOptionalTextField(''), { status: 'blank' });
    assert.deepEqual(classifyOptionalTextField('   '), { status: 'blank' });
    assert.deepEqual(classifyOptionalTextField(12), { status: 'invalid_type' });
    assert.deepEqual(classifyOptionalTextField('Via Roma 1'), {
      status: 'ok',
      value: 'Via Roma 1',
    });
  });

  it('omits malformed optional POI fields from trusted copy', () => {
    const trusted = extractTrustedRealPoiCopy({
      id: 'museo-1',
      name: 'Museo',
      category: 'monument',
      description: 99 as unknown as string,
      imageUrl: '   ',
      rating: Number.NaN,
      votes: -1,
      coords: { lat: '45' as unknown as number, lng: 9 },
      address: true as unknown as string,
      visitDuration: 'circa',
    });
    assert.equal(trusted.description, '');
    assert.equal('imageUrl' in trusted, false);
    assert.equal('rating' in trusted, false);
    assert.equal('votes' in trusted, false);
    assert.equal('coords' in trusted, false);
    assert.equal('address' in trusted, false);
    assert.equal('visitDuration' in trusted, false);

    const ok = extractTrustedRealPoiCopy({
      id: 'museo-1',
      name: 'Museo',
      category: 'monument',
      description: 'Sala principale',
      imageUrl: 'https://example.com/a.jpg',
      rating: 4.5,
      votes: 12,
      coords: { lat: 45.01, lng: 9.01 },
      address: 'Via Roma 1',
      visitDuration: '1h',
    });
    assert.equal(ok.description, 'Sala principale');
    assert.equal(ok.imageUrl, 'https://example.com/a.jpg');
    assert.equal(ok.rating, 4.5);
    assert.equal(ok.votes, 12);
    assert.deepEqual(ok.coords, { lat: 45.01, lng: 9.01 });
    assert.equal(ok.address, 'Via Roma 1');
    assert.equal(ok.visitDuration, '1h');
  });

  it('rejects untrusted coords objects', () => {
    assert.equal(trustedCoordsFromUnknown(null), undefined);
    assert.deepEqual(trustedCoordsFromUnknown({ lat: 45.01, lng: 9.01 }), {
      lat: 45.01,
      lng: 9.01,
    });
    assert.equal(trustedCoordsFromUnknown({ lat: 0, lng: 0 }), undefined);
    assert.equal(trustedCoordsFromUnknown({ lat: 91, lng: 9 }), undefined);
    assert.equal(trustedCoordsFromUnknown({ lat: '45', lng: 9 }), undefined);
  });
});

describe('prompt optional fields and geoLookup vs shortlist', () => {
  it('omits malformed optional PlannerPoiRef fields from prompt lines', () => {
    const list = buildPlannerPoiSourceList([
      poi({
        id: 'p1',
        name: 'A',
        tourismInterest: 'HIGH' as unknown as PlannerPoiRef['tourismInterest'],
        rating: 99,
        lat: '45' as unknown as number,
        lng: 9,
        openingHoursSummary: '  ',
        openingHoursIsEstimated: true,
      }),
      poi({
        id: 'p2',
        name: 'B',
        tourismInterest: 'high',
        rating: 4.5,
        lat: 45.01,
        lng: 9.01,
        openingHoursSummary: 'lun-ven',
        openingHoursIsEstimated: 'yes' as unknown as boolean,
      }),
      poi({
        id: 'p3',
        name: 'C',
        openingHoursSummary: 'sab-dom',
        openingHoursIsEstimated: true,
        subCategory: '  ' as unknown as string,
      }),
    ]);
    assert.equal(list.includes('INTEREST:'), true);
    assert.equal(list.includes('INTEREST:HIGH'), false);
    assert.equal(list.includes('RATING:4.5'), true);
    assert.equal(list.includes('RATING:99'), false);
    // p2 trusted coords included; p1 malformed lat string omitted (no invented LAT:45.0000).
    assert.equal(list.includes('LAT:45.0100'), true);
    assert.equal(list.includes('LNG:9.0100'), true);
    assert.equal(list.includes('LAT:45.0000'), false);
    assert.equal(list.includes('LAT:"45"'), false);
    assert.equal(list.includes('HOURS_'), true);
    assert.equal(list.includes('HOURS_ESTIMATED:sab-dom'), true);
    assert.equal(list.includes('HOURS_ESTIMATED:lun-ven'), false);
    assert.equal(list.includes('HOURS_UNVERIFIED:lun-ven'), false);
  });

  it('rejects matchedPoiId that exists only in geoLookup, not in prompt shortlist', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Hotel',
              matchedPoiId: 'hotel-1',
              visitDuration: '1h',
              category: 'hotel',
            }),
          ],
          1,
          [museo],
          configNoBase(),
          [hotel, museo],
        ),
      /non presente nel prompt/,
    );
  });

  it('rejects duplicate ids in the prompt shortlist', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            stop({
              dayIndex: 0,
              time: '10:00',
              activityName: 'Museo',
              matchedPoiId: 'museo-1',
              visitDuration: '1h',
            }),
          ],
          1,
          [museo, { ...museo, name: 'Museo Twin' }],
          configNoBase(),
        ),
      /id duplicato/,
    );
  });
});

describe('classifyMatchedPoiId apply boundary', () => {
  it('treats absent/empty as custom and rejects non-string as invalid_type (not custom)', () => {
    assert.deepEqual(classifyMatchedPoiId(undefined), { status: 'custom' });
    assert.deepEqual(classifyMatchedPoiId(''), { status: 'custom' });
    assert.deepEqual(classifyMatchedPoiId('   '), { status: 'custom' });
    assert.deepEqual(classifyMatchedPoiId('museo-1'), { status: 'matched', id: 'museo-1' });
    assert.deepEqual(classifyMatchedPoiId(12), { status: 'invalid_type' });
    assert.deepEqual(classifyMatchedPoiId(null), { status: 'invalid_type' });
    assert.deepEqual(classifyMatchedPoiId(true), { status: 'invalid_type' });
    assert.deepEqual(classifyMatchedPoiId({ id: 'x' }), { status: 'invalid_type' });
    // Soft canonicalize still collapses non-strings to undefined — apply must use classify.
    assert.equal(canonicalizeMatchedPoiId(12 as unknown as string), undefined);
  });

  it('rejects non-string matchedPoiId in validatePlannerItinerary (not as custom)', () => {
    assert.throws(
      () =>
        validatePlannerItinerary(
          [
            {
              ...stop({
                dayIndex: 0,
                time: '10:00',
                activityName: 'Museo',
                matchedPoiId: 'museo-1',
                visitDuration: '1h',
              }),
              matchedPoiId: 42 as unknown as string,
            },
          ],
          1,
          [museo],
          configNoBase(),
        ),
      /matchedPoiId non valido/,
    );
  });
});

describe('describeOpeningHours malformed structure', () => {
  it('returns undefined for non-object hours, non-string days and bad slots', () => {
    assert.equal(describeOpeningHours(null), undefined);
    assert.equal(describeOpeningHours(undefined), undefined);
    assert.equal(describeOpeningHours('lun-ven' as unknown as OpeningHours), undefined);
    assert.equal(
      describeOpeningHours({
        days: [1, 'lun'] as unknown as string[],
        morning: '9-12',
        afternoon: null,
        isEstimated: false,
      }),
      undefined,
    );
    assert.equal(
      describeOpeningHours({
        days: ['lun'],
        morning: 9 as unknown as string,
        afternoon: null,
        isEstimated: false,
      }),
      undefined,
    );
    assert.equal(
      describeOpeningHours({
        days: ['lun'],
        morning: '9-12',
        afternoon: null,
        isEstimated: 'yes' as unknown as boolean,
      }),
      undefined,
    );
    const ok = describeOpeningHours({
      days: ['lun', '  ', 'mar'],
      morning: '9-12',
      afternoon: null,
      evening: '  ',
      isEstimated: true,
    });
    assert.equal(ok?.isEstimated, true);
    assert.equal(ok?.summary.includes('giorni:[lun,mar]'), true);
    assert.equal(ok?.summary.includes('9-12'), true);
    assert.equal(ok?.summary.includes('stima'), true);
  });
});

describe('usablePoiImageUrl and usablePoiRating contracts', () => {
  it('accepts http(s) and scheme-less paths; rejects blank and foreign schemes', () => {
    assert.equal(usablePoiImageUrl(undefined), undefined);
    assert.equal(usablePoiImageUrl(''), undefined);
    assert.equal(usablePoiImageUrl('   '), undefined);
    assert.equal(usablePoiImageUrl('javascript:alert(1)'), undefined);
    assert.equal(usablePoiImageUrl('ftp://files.example/a.jpg'), undefined);
    assert.equal(usablePoiImageUrl('not a url'), undefined);
    assert.equal(usablePoiImageUrl('https://cdn.example/a.jpg'), 'https://cdn.example/a.jpg');
    assert.equal(usablePoiImageUrl('admin_uploads/poi/a.jpg'), 'admin_uploads/poi/a.jpg');
    assert.equal(
      extractTrustedRealPoiCopy({
        id: 'x',
        name: 'X',
        category: 'monument',
        imageUrl: 'javascript:alert(1)',
      }).imageUrl,
      undefined,
    );
  });

  it('accepts only finite ratings in the project 0–5 contract', () => {
    assert.equal(usablePoiRating(undefined), undefined);
    assert.equal(usablePoiRating(Number.NaN), undefined);
    assert.equal(usablePoiRating(-0.1), undefined);
    assert.equal(usablePoiRating(5.1), undefined);
    assert.equal(usablePoiRating(0), 0);
    assert.equal(usablePoiRating(5), 5);
    assert.equal(usablePoiRating(4.5), 4.5);
    assert.equal(
      'rating' in
        extractTrustedRealPoiCopy({
          id: 'x',
          name: 'X',
          category: 'monument',
          rating: 9,
        }),
      false,
    );
  });
});

describe('real POI category at apply boundary (isolable)', () => {
  it('rejects non-domain categories for cached real POIs; accepts domain values', () => {
    assert.equal(isDomainPoiCategory('monument'), true);
    assert.equal(isDomainPoiCategory('hotel'), true);
    assert.equal(isDomainPoiCategory('spaceship'), false);
    assert.equal(isDomainPoiCategory(12), false);
    assert.equal(isDomainPoiCategory(null), false);
    assert.equal(isDomainPoiCategory(''), false);

    const usable = {
      id: 'museo-1',
      name: 'Museo',
      category: 'monument',
      cityId: 'city-a',
    };
    const badCategory = {
      id: 'bad-1',
      name: 'Bad',
      category: 'spaceship',
      cityId: 'city-a',
    };
    assert.equal(lookupUsableCachedPoiById([usable], 'museo-1').kind, 'unique');
    assert.equal(isDomainPoiCategory(usable.category), true);
    // Cache usability (id/name/category non-empty) is not enough for apply: category must be domain.
    assert.equal(lookupUsableCachedPoiById([badCategory], 'bad-1').kind, 'unique');
    assert.equal(isDomainPoiCategory(badCategory.category), false);
  });
});

describe('modify matchedPoiId against prompt shortlist', () => {
  const validStop = {
    dayIndex: 0,
    time: '10:00',
    activityName: 'Museo',
    category: 'monument',
    description: 'ok',
    visitDuration: '1h',
    matchedPoiId: 'museo-1',
  };

  it('allows custom empty id and rejects ids not in the provided shortlist', () => {
    assert.doesNotThrow(() =>
      assertModifyItineraryAiResponse(
        {
          updatedPlan: [{ ...validStop, matchedPoiId: '' }],
          chatReply: 'ok',
        },
        [museo],
      ),
    );
    assert.doesNotThrow(() =>
      assertModifyItineraryAiResponse(
        {
          updatedPlan: [validStop],
          chatReply: 'ok',
        },
        [museo],
      ),
    );
    assert.throws(
      () =>
        assertModifyItineraryAiResponse(
          {
            updatedPlan: [{ ...validStop, matchedPoiId: 'unknown-poi' }],
            chatReply: 'ok',
          },
          [museo],
        ),
      /non presente tra i POI forniti/,
    );
  });

  it('rejects duplicate usable ids in the allowed shortlist (no silent Set collapse)', () => {
    const dup = poi({ id: 'museo-1', name: 'Museo dup' });
    assert.throws(
      () =>
        assertModifyItineraryAiResponse(
          {
            updatedPlan: [validStop],
            chatReply: 'ok',
          },
          [museo, dup],
        ),
      /id duplicato/,
    );
  });
});

/*
 * Coverage limit (apply boundary / hook):
 * This suite does not execute `useAiGeneration` / `applyPlanToItinerary` (node:test only;
 * no renderHook / RTL). Isolable helpers used on the apply path are covered
 * (classifyMatchedPoiId, isDomainPoiCategory, lookupUsableCachedPoiById, lat/lng pair,
 * validatePlannerItinerary). Not verified here as hook side effects:
 * - that apply refuses to materialize a non-domain category as a real POI end-to-end;
 * - that a non-string matchedPoiId is not treated as a custom activity end-to-end;
 * - clearItinerary / setItinerary sequencing.
 *
 * Coverage limit (modifyItinerary shortlist uniqueness):
 * Duplicate usable ids are rejected by assertModifyItineraryAiResponse when an allowed
 * shortlist is provided (same buildPromptPoiByIdMap gate). The async modifyItinerary()
 * entry point is not exercised here: it awaits loadPlannerDeps() before the uniqueness
 * check, and that dynamic import chain fails under this node:test runner without mock
 * infrastructure (path-alias resolution into settings/domain). No mocks/refactoring
 * added solely for that coverage — the pre-prompt uniqueness path inside modifyItinerary
 * therefore remains unverified end-to-end in this file.
 */
