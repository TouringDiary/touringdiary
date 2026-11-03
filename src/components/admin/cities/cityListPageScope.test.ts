import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type CityListPageScope, localPageAfterCityListFilterChange } from './cityListPageScope';

const scope: CityListPageScope = {
  listTab: 'all',
  searchTerm: '',
  geo: { continent: '', nation: '', region: '', zone: '', city: '' },
};

test('scheda, ricerca e geo invariati non spostano la pagina', () => {
  assert.equal(
    localPageAfterCityListFilterChange(3, scope, { ...scope, geo: { ...scope.geo } }),
    3,
  );
});

test('un cambio di scheda, ricerca o geo torna alla prima pagina', () => {
  assert.equal(localPageAfterCityListFilterChange(4, scope, { ...scope, listTab: 'published' }), 1);
  assert.equal(localPageAfterCityListFilterChange(4, scope, { ...scope, searchTerm: 'roma' }), 1);
  assert.equal(
    localPageAfterCityListFilterChange(4, scope, {
      ...scope,
      geo: { ...scope.geo, region: 'Lazio' },
    }),
    1,
  );
});
