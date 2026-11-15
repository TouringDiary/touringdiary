import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CitySummary } from '../../types/index';
import {
  buildDestinationTypingUpdate,
  filterManifestCitiesForDestination,
  isUsableManifestDestinationCity,
  resolveUniqueManifestCityIdByName,
} from './plannerDestinationSearch';

function city(partial: Partial<CitySummary> & Pick<CitySummary, 'id' | 'name'>): CitySummary {
  return {
    slug: partial.slug ?? partial.id,
    continent: '',
    nation: '',
    adminRegion: partial.adminRegion ?? 'Campania',
    zone: partial.zone ?? '',
    description: '',
    imageUrl: '',
    rating: 0,
    visitors: 0,
    isFeatured: false,
    coords: { lat: 40.8, lng: 14.2 },
    status: 'published',
    ...partial,
  };
}

describe('isUsableManifestDestinationCity', () => {
  it('rejects null, blank name, empty id and padded id', () => {
    assert.equal(isUsableManifestDestinationCity(null), false);
    assert.equal(isUsableManifestDestinationCity(city({ id: '', name: 'X' })), false);
    assert.equal(isUsableManifestDestinationCity(city({ id: '  padded  ', name: 'X' })), false);
    assert.equal(isUsableManifestDestinationCity(city({ id: 'ok', name: '   ' })), false);
    assert.equal(isUsableManifestDestinationCity(city({ id: 'ok', name: 'Napoli' })), true);
  });
});

describe('filterManifestCitiesForDestination', () => {
  const manifest = [
    city({ id: 'n1', name: 'Napoli', adminRegion: 'Campania' }),
    city({ id: 'n2', name: 'Nocera Inferiore', adminRegion: 'Campania' }),
    city({ id: 'f1', name: 'Firenze', adminRegion: 'Toscana' }),
    city({ id: 'bad', name: '   ' }),
  ];

  it('returns empty for blank query', () => {
    assert.deepEqual(filterManifestCitiesForDestination(manifest, '  '), []);
  });

  it('filters by case-insensitive substring and sorts by name', () => {
    // "re" matches Firenze and Nocera Inferiore (not Napoli); localeCompare → Firenze first
    const results = filterManifestCitiesForDestination(manifest, 're');
    assert.deepEqual(
      results.map((c) => c.id),
      ['f1', 'n2'],
    );
  });

  it('respects limit', () => {
    const results = filterManifestCitiesForDestination(manifest, 'n', 1);
    assert.equal(results.length, 1);
  });

  it('treats negative limit as empty result', () => {
    assert.deepEqual(filterManifestCitiesForDestination(manifest, 'n', -3), []);
  });

  it('omits entries without usable id/name', () => {
    const results = filterManifestCitiesForDestination(manifest, 'napoli');
    assert.equal(results.length, 1);
    assert.equal(results[0].id, 'n1');
  });

  it('omits padded ids and blank ids without normalizing them', () => {
    const withBadIds = [
      city({ id: '  spaced  ', name: 'Spoleto' }),
      city({ id: '', name: 'Spinea' }),
      city({ id: 'ok-sp', name: 'Sorrento' }),
    ];
    const results = filterManifestCitiesForDestination(withBadIds, 'so');
    assert.deepEqual(
      results.map((c) => c.id),
      ['ok-sp'],
    );
  });

  it('collapses same id + same name to one suggestion', () => {
    const dupes = [
      city({ id: 'n1', name: 'Napoli' }),
      city({ id: 'n1', name: 'napoli' }),
      city({ id: 'n1', name: ' Napoli ' }),
    ];
    const results = filterManifestCitiesForDestination(dupes, 'napoli');
    assert.equal(results.length, 1);
    assert.equal(results[0].id, 'n1');
  });

  it('omits conflicted id when same id has different names (fail-closed)', () => {
    const conflicted = [
      city({ id: 'same', name: 'Zorro' }),
      city({ id: 'same', name: 'Alpha' }),
      city({ id: 'other', name: 'Beta' }),
    ];
    // "a" would match Alpha and Beta, but "same" is conflicted → only Beta
    const results = filterManifestCitiesForDestination(conflicted, 'a');
    assert.deepEqual(
      results.map((c) => c.id),
      ['other'],
    );
  });

  it('does not invent results from invalid rows when duplicates also match the query', () => {
    const mixed = [
      null as unknown as CitySummary,
      city({ id: 'ok', name: 'Roma' }),
      city({ id: 'ok', name: 'Roma' }),
      city({ id: '  bad  ', name: 'Rovereto' }),
      city({ id: 'x', name: '   ' }),
    ];
    const results = filterManifestCitiesForDestination(mixed, 'ro');
    assert.deepEqual(
      results.map((c) => c.id),
      ['ok'],
    );
  });

  it('stays consistent with resolve for unique exact names', () => {
    const results = filterManifestCitiesForDestination(manifest, 'napoli');
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Napoli'), results[0]?.id ?? null);
  });
});

describe('resolveUniqueManifestCityIdByName', () => {
  it('returns id for a single exact name match', () => {
    const manifest = [city({ id: 'n1', name: 'Napoli' }), city({ id: 'f1', name: 'Firenze' })];
    assert.equal(resolveUniqueManifestCityIdByName(manifest, ' napoli '), 'n1');
  });

  it('returns null when distinct ids share the same name', () => {
    const manifest = [city({ id: 'a', name: 'Rocca' }), city({ id: 'b', name: 'Rocca' })];
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Rocca'), null);
  });

  it('does not treat duplicate rows with same id and same name as ambiguous', () => {
    const manifest = [
      city({ id: 'n1', name: 'Napoli' }),
      city({ id: 'n1', name: 'Napoli' }),
      city({ id: 'n1', name: ' napoli ' }),
    ];
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Napoli'), 'n1');
  });

  it('returns null when same id is associated with conflicting names', () => {
    const manifest = [
      city({ id: 'conflict', name: 'Milano' }),
      city({ id: 'conflict', name: 'Milan' }),
    ];
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Milano'), null);
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Milan'), null);
  });

  it('returns null when name is missing', () => {
    assert.equal(
      resolveUniqueManifestCityIdByName([city({ id: 'n1', name: 'Napoli' })], 'Roma'),
      null,
    );
  });

  it('returns null for padded or empty ids even with a unique name', () => {
    assert.equal(
      resolveUniqueManifestCityIdByName([city({ id: '  bad  ', name: 'Milano' })], 'Milano'),
      null,
    );
    assert.equal(
      resolveUniqueManifestCityIdByName([city({ id: '', name: 'Milano' })], 'Milano'),
      null,
    );
  });

  it('returns null for malformed entries without inventing matches', () => {
    const manifest = [null as unknown as CitySummary, city({ id: 'n1', name: 'Napoli' })];
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Napoli'), 'n1');
    assert.equal(resolveUniqueManifestCityIdByName(manifest, 'Roma'), null);
  });

  it('agrees with filter when both see a single usable city identity', () => {
    const manifest = [
      city({ id: 'n1', name: 'Napoli' }),
      city({ id: 'n1', name: 'Napoli' }),
      city({ id: 'bad', name: '   ' }),
    ];
    const filtered = filterManifestCitiesForDestination(manifest, 'napoli');
    const resolved = resolveUniqueManifestCityIdByName(manifest, 'Napoli');
    assert.equal(filtered.length, 1);
    assert.equal(resolved, filtered[0].id);
  });
});

describe('buildDestinationTypingUpdate', () => {
  it('keeps typed destination text and clears city id while typing', () => {
    assert.deepEqual(buildDestinationTypingUpdate('Napoli', 'Roma', 'city-roma'), {
      name: 'Napoli',
      cityId: '',
    });
    assert.deepEqual(buildDestinationTypingUpdate('Nap', '', ''), {
      name: 'Nap',
      cityId: '',
    });
  });

  it('preserves city id only when typed text still matches the committed label', () => {
    assert.deepEqual(buildDestinationTypingUpdate('Napoli', 'Napoli', 'city-napoli'), {
      name: 'Napoli',
      cityId: 'city-napoli',
    });
  });

  it('does not preserve padded or blank committed ids', () => {
    assert.deepEqual(buildDestinationTypingUpdate('Napoli', 'Napoli', '  bad  '), {
      name: 'Napoli',
      cityId: '',
    });
    assert.deepEqual(buildDestinationTypingUpdate('Napoli', 'Napoli', ''), {
      name: 'Napoli',
      cityId: '',
    });
  });
});
