import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { PointOfInterest } from '../types';

const seen: PointOfInterest[][] = [];
let failD22 = false;
let legacyImageUrl: string | null = null;

function query() {
  const rows = [
    {
      id: 'poi_1',
      city_id: 'city_1',
      name: 'Duomo',
      description: '',
      category: 'monument',
      image_url: legacyImageUrl,
      cities: {
        name: 'Roma',
        zone: null,
        admin_region: null,
        nation: null,
        continent: null,
      },
    },
  ];
  const api = {
    select: () => api,
    eq: () => api,
    order: () => api,
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  return api;
}

mock.module('./supabaseClient.ts', {
  namedExports: {
    supabase: {
      from(table: string) {
        assert.equal(table, 'pois');
        return query();
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    },
  },
});

mock.module('./poi/poiImageReadService.ts', {
  namedExports: {
    applyPoiD22PublicDisplayImages: async <T extends PointOfInterest>(pois: T[]) => {
      seen.push(pois);
      if (failD22) throw new Error('D-22 non disponibile');
      return pois.map((poi) => ({ ...poi, imageUrl: `https://media.example/${poi.id}.jpg` }));
    },
  },
});

const { getTopCommunityPois } = await import('./rankingService.ts');

test('la classifica community risolve l immagine con D-22 anche se image_url è null', async () => {
  failD22 = false;
  legacyImageUrl = null;
  seen.length = 0;
  const ranked = await getTopCommunityPois(10);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]?.id, 'poi_1');
  assert.equal(ranked[0]?.cityId, 'city_1');
  assert.equal(ranked[0]?.imageUrl, 'https://media.example/poi_1.jpg');
  assert.equal(ranked[0]?.originalRank, 1);
  assert.equal(seen[0]?.[0]?.id, 'poi_1');
  assert.equal(seen[0]?.[0]?.cityId, 'city_1');
  assert.equal(seen[0]?.[0]?.imageUrl, '');
});

test('se D-22 fallisce la classifica non espone l immagine originale', async () => {
  failD22 = true;
  legacyImageUrl = 'https://unverified.example/a.jpg';
  try {
    const ranked = await getTopCommunityPois(10);
    assert.equal(ranked.length, 1);
    assert.equal(ranked[0]?.id, 'poi_1');
    assert.equal(ranked[0]?.name, 'Duomo');
    assert.equal(ranked[0]?.cityId, 'city_1');
    assert.notEqual(ranked[0]?.imageUrl, 'https://unverified.example/a.jpg');
    assert.equal(ranked[0]?.imageUrl, undefined);
    assert.equal(ranked[0]?.originalRank, 1);
  } finally {
    failD22 = false;
    legacyImageUrl = null;
  }
});
