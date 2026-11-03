import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAN_TYPES } from '../../constants/planTypes';
import {
  dedupeById,
  distanceKm,
  hasUsableSponsorCoords,
  isPublicSponsorRowVisible,
  sponsorPinCoords,
} from './sponsorRegionalVisibility.ts';

const region = '11111111-1111-1111-1111-111111111111';
const otherRegion = '22222222-2222-2222-2222-222222222222';

test('la visibilità richiede il territorio del tipo di piano, senza confrontare una regione di destinazione', () => {
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: null,
      plan_type: PLAN_TYPES.LOCAL_ACTIVITY,
    }),
    true,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: null,
      region_id: region,
      plan_type: PLAN_TYPES.REGIONAL_ACTIVITY,
    }),
    true,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: otherRegion,
      plan_type: PLAN_TYPES.REGIONAL_ACTIVITY,
    }),
    true,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: null,
      plan_type: PLAN_TYPES.REGIONAL_ACTIVITY,
    }),
    false,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: null,
      region_id: null,
      plan_type: PLAN_TYPES.REGIONAL_ACTIVITY,
    }),
    false,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: null,
      region_id: null,
      plan_type: PLAN_TYPES.LOCAL_ACTIVITY,
    }),
    false,
  );
});

test('un piano nullo, sconosciuto o senza territorio non è visibile', () => {
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: null,
      plan_type: null,
    }),
    false,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: region,
      plan_type: 'NOT_A_PLAN',
    }),
    false,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: null,
      region_id: null,
      plan_type: PLAN_TYPES.LOCAL_ACTIVITY,
    }),
    false,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: null,
      plan_type: PLAN_TYPES.DIGITAL_SHOWCASE,
    }),
    true,
  );
  assert.equal(
    isPublicSponsorRowVisible({
      city_id: 'napoli',
      region_id: null,
      plan_type: PLAN_TYPES.REGIONAL_ACTIVITY,
    }),
    false,
  );
});

test('la deduplica conserva i dati della prima riga', () => {
  const rows = dedupeById([
    { id: 'gold', city_id: 'napoli', region_id: region, plan_type: PLAN_TYPES.REGIONAL_ACTIVITY },
    { id: 'gold', city_id: null, region_id: otherRegion, plan_type: PLAN_TYPES.REGIONAL_ACTIVITY },
    { id: 'local', city_id: 'napoli', region_id: null, plan_type: PLAN_TYPES.LOCAL_ACTIVITY },
  ]);
  assert.deepEqual(
    rows.map((row) => row.id),
    ['gold', 'local'],
  );
  assert.equal(rows[0]?.region_id, region);
  assert.equal(rows[0]?.city_id, 'napoli');
});

test('il pin Around Me resta sul POI dentro il raggio e non nasce a 0,0', () => {
  const territory = { center: { lat: 40.85, lng: 14.26 }, radiusKm: 30 };
  const inside = sponsorPinCoords({ lat: 40.84, lng: 14.25 }, territory);
  assert.equal(hasUsableSponsorCoords(inside), true);
  assert.equal(inside.lat, 40.84);

  const outside = sponsorPinCoords({ lat: 41.9, lng: 12.5 }, territory);
  assert.equal(hasUsableSponsorCoords(outside), false);

  const origin = sponsorPinCoords({ lat: 0, lng: 0 }, territory);
  assert.equal(hasUsableSponsorCoords(origin), false);

  const kept = sponsorPinCoords({ lat: 40.84, lng: 14.25 }, null);
  assert.deepEqual(kept, { lat: 40.84, lng: 14.25 });
});

test('un territorio non valido non produce un pin', () => {
  const poi = { lat: 40.84, lng: 14.25 };
  assert.equal(
    hasUsableSponsorCoords(sponsorPinCoords(poi, { center: { lat: 91, lng: 14 }, radiusKm: 10 })),
    false,
  );
  assert.equal(
    hasUsableSponsorCoords(
      sponsorPinCoords(poi, { center: { lat: 40.85, lng: 14.26 }, radiusKm: -1 }),
    ),
    false,
  );
  assert.equal(
    hasUsableSponsorCoords(
      sponsorPinCoords(poi, {
        center: { lat: 40.85, lng: 14.26 },
        radiusKm: Number.POSITIVE_INFINITY,
      }),
    ),
    false,
  );
  assert.equal(
    hasUsableSponsorCoords(
      sponsorPinCoords(poi, { center: { lat: Number.NaN, lng: 14 }, radiusKm: 10 }),
    ),
    false,
  );
  assert.equal(
    hasUsableSponsorCoords(
      sponsorPinCoords(poi, { center: { lat: 40, lng: 14 }, radiusKm: Number.NaN }),
    ),
    false,
  );
});

test('le coordinate ai limiti restano usabili e la distanza estrema è finita', () => {
  assert.equal(hasUsableSponsorCoords({ lat: 90, lng: 180 }), true);
  assert.equal(hasUsableSponsorCoords({ lat: -90, lng: -180 }), true);
  assert.equal(hasUsableSponsorCoords({ lat: 90.0001, lng: 0 }), false);
  const antipode = distanceKm(0, 0, 0, 180);
  assert.equal(Number.isFinite(antipode), true);
  assert.ok(antipode > 20000 && antipode < 20020);
  assert.equal(distanceKm(40.85, 14.26, 40.85, 14.26), 0);
  const boundary = { lat: 40.9, lng: 14.3 };
  const center = { lat: 40.85, lng: 14.26 };
  const radiusKm = distanceKm(center.lat, center.lng, boundary.lat, boundary.lng);
  assert.deepEqual(sponsorPinCoords(boundary, { center, radiusKm }), boundary);
  const pole = distanceKm(90, 0, -90, 0);
  assert.equal(Number.isFinite(pole), true);
});
