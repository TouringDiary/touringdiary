import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityCanonicalPath, type RouteSeo } from './seo';

const route = (overrides: Partial<RouteSeo> = {}): RouteSeo => ({
  continent_slug: 'europa',
  nation_slug: 'italia',
  region_slug: 'campania',
  zone_slug: 'penisola-sorrentina',
  city_slug: 'sorrento',
  ...overrides,
});

test('il canonical richiede continente, nazione e città', () => {
  assert.equal(cityCanonicalPath(null), null);
  assert.equal(cityCanonicalPath(route({ city_slug: ' ' })), null);
  assert.equal(cityCanonicalPath(route({ continent_slug: '' })), null);
  assert.equal(cityCanonicalPath(route({ nation_slug: '' })), null);
});

test('il canonical segue solo le rotte pubbliche a quattro o cinque segmenti', () => {
  assert.equal(cityCanonicalPath(route({ region_slug: '', zone_slug: '' })), null);
  assert.equal(
    cityCanonicalPath(route({ region_slug: ' ', zone_slug: 'penisola-sorrentina' })),
    null,
  );
  assert.equal(cityCanonicalPath(route({ zone_slug: '  ' })), '/europa/italia/campania/sorrento');
  assert.equal(cityCanonicalPath(route()), '/europa/italia/campania/penisola-sorrentina/sorrento');
});
