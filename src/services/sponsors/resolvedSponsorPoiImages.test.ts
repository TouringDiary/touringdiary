import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { PointOfInterest } from '../../types';
import type { ResolvedSponsor } from '../../types/models/Sponsor';

const seen: PointOfInterest[][] = [];
let failImages = false;

mock.module('../poi/poiImageReadService.ts', {
  namedExports: {
    applyPoiD22PublicDisplayImages: async (pois: PointOfInterest[]) => {
      seen.push(pois);
      if (failImages) throw new Error('assignment illeggibili');
      return pois.map((poi) => ({ ...poi, imageUrl: `https://media.example/${poi.id}.jpg` }));
    },
  },
});

const { applyResolvedSponsorPoiDisplayImages } = await import('./sponsorResolvers.ts');

function sponsor(
  partial: Pick<ResolvedSponsor, 'poiId' | 'shopId' | 'resolvedData'>,
): ResolvedSponsor {
  return {
    id: 'sponsor-1',
    cityId: 'city-1',
    contactName: 'Ada',
    companyName: 'Bottega',
    vatNumber: '1',
    email: 'ada@example.com',
    phone: '1',
    status: 'approved',
    tier: 'standard',
    type: 'LOCAL_ACTIVITY',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    ...partial,
  };
}

test('un POI con image_url assente riceve l URL della cascata D-22', async () => {
  failImages = false;
  seen.length = 0;
  const [resolved] = await applyResolvedSponsorPoiDisplayImages([
    sponsor({
      poiId: 'poi_real',
      resolvedData: {
        name: 'Duomo',
        description: '',
        imageUrl: '',
        coords: { lat: 1, lng: 2 },
        category: 'monument',
      },
    }),
  ]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.[0]?.id, 'poi_real');
  assert.equal(seen[0]?.[0]?.cityId, 'city-1');
  assert.equal(resolved?.resolvedData?.imageUrl, 'https://media.example/poi_real.jpg');
});

test('negozi e guide non passano dalla cascata POI', async () => {
  failImages = false;
  seen.length = 0;
  const [resolved] = await applyResolvedSponsorPoiDisplayImages([
    sponsor({
      shopId: 'shop-1',
      resolvedData: {
        name: 'Bottega',
        description: '',
        imageUrl: 'https://shop.example/a.jpg',
        coords: { lat: 0, lng: 0 },
      },
    }),
  ]);
  assert.equal(seen.length, 0);
  assert.equal(resolved?.resolvedData?.imageUrl, 'https://shop.example/a.jpg');
});

test('se la cascata fallisce resta l URL già mappato', async () => {
  failImages = true;
  seen.length = 0;
  const [resolved] = await applyResolvedSponsorPoiDisplayImages([
    sponsor({
      poiId: 'poi_real',
      resolvedData: {
        name: 'Duomo',
        description: '',
        imageUrl: '',
        coords: { lat: 1, lng: 2 },
        category: 'monument',
      },
    }),
  ]);
  assert.equal(resolved?.resolvedData?.imageUrl, '');
});
