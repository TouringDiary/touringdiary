import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amazonProductUrl,
  buildAffiliateLink,
  buildProductAffiliateLink,
  mapDbPartnerIntegration,
} from '../../src/domain/partners/partnerAffiliate';
import {
  mergePartnerSecrets,
  redactPartnerSecrets,
  redactPartnerSecretsForAdmin,
} from '../../src/domain/partners/partnerCredentials';

const stored = {
  amazon: {
    label: 'Amazon',
    api_config: {
      enabled: true,
      credentials: {
        access_key: 'stored-access',
        secret_key: 'stored-secret',
        associate_tag: 'tag-1',
        marketplace: 'www.amazon.it',
      },
    },
  },
};

function credentials(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, 'object');
  assert.notEqual(value, null);
  const amazon = Object.entries(value as object).find(([key]) => key === 'amazon')?.[1];
  assert.equal(typeof amazon, 'object');
  assert.notEqual(amazon, null);
  const apiConfig = Object.entries(amazon as object).find(([key]) => key === 'api_config')?.[1];
  assert.equal(typeof apiConfig, 'object');
  assert.notEqual(apiConfig, null);
  const record = Object.entries(apiConfig as object).find(([key]) => key === 'credentials')?.[1];
  assert.equal(typeof record, 'object');
  assert.notEqual(record, null);
  return Object.fromEntries(Object.entries(record as object));
}

test('la risposta pubblica non contiene le credenziali partner e non muta l’input', () => {
  const redacted = redactPartnerSecrets(stored);
  const amazon = Object.entries(redacted as object).find(([key]) => key === 'amazon')?.[1];
  const apiConfig = Object.entries(amazon as object).find(([key]) => key === 'api_config')?.[1];
  assert.equal(Object.hasOwn(apiConfig as object, 'credentials'), false);
  assert.equal(JSON.stringify(redacted).includes('stored-secret'), false);
  assert.equal(JSON.stringify(redacted).includes('access_key'), false);
  assert.equal(stored.amazon.api_config.credentials.secret_key, 'stored-secret');
});

const guideStored = {
  getyourguide: {
    label: 'GetYourGuide',
    enabled: true,
    api: {
      base_url: 'https://example.invalid/guide',
      auth_type: 'header',
      credentials: { api_key: 'guide-key-fixture' },
    },
  },
};

test('la risposta pubblica esclude api_key e l’oggetto credentials', () => {
  const redacted = redactPartnerSecrets(guideStored);
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes('credentials'), false);
  assert.equal(serialized.includes('api_key'), false);
  assert.equal(serialized.includes('guide-key-fixture'), false);
  assert.equal(serialized.includes('https://example.invalid/guide'), true);
  assert.equal(serialized.includes('header'), true);
});

test('la risposta amministrativa non invia i segreti e lascia i campi pubblici', () => {
  const redacted = redactPartnerSecretsForAdmin({
    amazon: stored.amazon,
    ...guideStored,
  });
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes('stored-secret'), false);
  assert.equal(serialized.includes('stored-access'), false);
  assert.equal(serialized.includes('guide-key-fixture'), false);
  assert.equal(serialized.includes('access_key'), false);
  assert.equal(serialized.includes('secret_key'), false);
  assert.equal(serialized.includes('api_key'), false);
  assert.equal(serialized.includes('tag-1'), true);
  assert.equal(serialized.includes('https://example.invalid/guide'), true);
});

test('la risposta amministrativa redige i segreti annidati e non muta l’input', () => {
  const input = {
    credentials: {
      associate_tag: 'tag',
      marketplace: 'www.amazon.it',
      access_key: 'top-access',
      nested: { api_key: 'nested-secret', note: 'public-note' },
      items: [{ secret_key: 'array-secret', label: 'visible' }],
    },
  };
  const snapshot = structuredClone(input);
  const redacted = redactPartnerSecretsForAdmin(input);
  assert.deepEqual(input, snapshot);
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes('top-access'), false);
  assert.equal(serialized.includes('nested-secret'), false);
  assert.equal(serialized.includes('array-secret'), false);
  assert.equal(serialized.includes('access_key'), false);
  assert.equal(serialized.includes('api_key'), false);
  assert.equal(serialized.includes('secret_key'), false);
  assert.equal(serialized.includes('tag'), true);
  assert.equal(serialized.includes('www.amazon.it'), true);
  assert.equal(serialized.includes('public-note'), true);
  assert.equal(serialized.includes('visible'), true);

  const publicRedacted = redactPartnerSecrets(input);
  const publicSerialized = JSON.stringify(publicRedacted);
  assert.equal(publicSerialized.includes('credentials'), false);
  assert.equal(publicSerialized.includes('nested-secret'), false);
  assert.equal(publicSerialized.includes('top-access'), false);
  assert.deepEqual(input, snapshot);
});

test('un campo non correlato conserva api e api_key sul server', () => {
  const merged = mergePartnerSecrets(
    { getyourguide: { label: 'GYG', enabled: false } },
    guideStored,
  );
  const partner = Object.entries(merged as object).find(([key]) => key === 'getyourguide')?.[1];
  const api = Object.entries(partner as object).find(([key]) => key === 'api')?.[1];
  assert.equal(
    Object.entries(api as object).find(([key]) => key === 'base_url')?.[1],
    'https://example.invalid/guide',
  );
  assert.equal(Object.entries(api as object).find(([key]) => key === 'auth_type')?.[1], 'header');
  const secret = Object.entries(api as object).find(([key]) => key === 'credentials')?.[1];
  assert.equal(
    Object.entries(secret as object).find(([key]) => key === 'api_key')?.[1],
    'guide-key-fixture',
  );
  assert.equal(Object.entries(partner as object).find(([key]) => key === 'label')?.[1], 'GYG');
});

test('un salvataggio con credenziali vuote o solo spazi conserva quelle già presenti', () => {
  const incoming = redactPartnerSecrets(stored);
  const merged = mergePartnerSecrets(incoming, stored);
  assert.equal(credentials(merged).access_key, 'stored-access');
  assert.equal(credentials(merged).secret_key, 'stored-secret');

  const blank = {
    amazon: {
      label: 'Amazon',
      api_config: { enabled: true, credentials: { access_key: '   ', secret_key: '' } },
    },
  };
  const kept = mergePartnerSecrets(blank, stored);
  assert.equal(credentials(kept).access_key, 'stored-access');
  assert.equal(credentials(kept).secret_key, 'stored-secret');
});

test('un salvataggio con una credenziale nuova sostituisce solo quella', () => {
  const incoming = {
    amazon: {
      label: 'Amazon IT',
      api_config: {
        enabled: true,
        credentials: { access_key: 'rotated-access', secret_key: '', associate_tag: 'tag-2' },
      },
    },
  };
  const merged = mergePartnerSecrets(incoming, stored);
  const fields = credentials(merged);
  assert.equal(fields.access_key, 'rotated-access');
  assert.equal(fields.secret_key, 'stored-secret');
  assert.equal(fields.associate_tag, 'tag-2');
});

test('strutture malformate e provider assenti non inventano credenziali', () => {
  assert.equal(mergePartnerSecrets('x', stored), 'x');
  assert.deepEqual(mergePartnerSecrets({ altro: { label: 'n' } }, stored), {
    altro: { label: 'n' },
  });
  const rows = mergePartnerSecrets(
    [{ id: 'a' }, { id: 'a', credentials: { secret_key: '' } }, 'bad'],
    [
      { id: 'a', credentials: { secret_key: 'kept' } },
      { id: 'a', credentials: { secret_key: 'second' } },
    ],
  );
  assert.equal(Array.isArray(rows), true);
  const list = rows as unknown[];
  const second = list[1];
  assert.equal(typeof second, 'object');
  assert.notEqual(second, null);
  const secret = Object.entries(second as object).find(([key]) => key === 'credentials')?.[1];
  assert.equal(typeof secret, 'object');
  assert.notEqual(secret, null);
  assert.equal(Object.entries(secret as object).find(([key]) => key === 'secret_key')?.[1], 'kept');
});

test('i link di affiliazione reggono URL validi e non validi', () => {
  const amazon = mapDbPartnerIntegration('amazon', {
    enabled: true,
    capabilities: ['shop', 12, null],
    affiliate: {
      base_url: 'https://www.amazon.it/s',
      param_name: 'tag',
      tracking_id: 'touring-21',
      search_query_param: 'k',
    },
    api_config: {
      enabled: true,
      credentials: { access_key: 'hidden', secret_key: 'hidden', associate_tag: 'tag-1' },
    },
    ai_hints: { prompt_trigger: ['hotel', 4], preferred_for_capability: ['gear', false] },
  });
  assert.equal(amazon.capabilities.length, 1);
  assert.equal(amazon.ai_hints?.preferred_for_capability?.length, 1);
  assert.equal(amazon.api_config?.credentials?.access_key, undefined);
  assert.equal(amazon.api_config?.credentials?.associate_tag, 'tag-1');

  const search = buildAffiliateLink(amazon, { query: 'tenda' });
  assert.equal(search.includes('tag=touring-21'), true);
  assert.equal(search.includes('k=tenda'), true);

  const product = buildProductAffiliateLink(amazon, 'B00TEST');
  const parsed = new URL(product);
  assert.equal(parsed.pathname, '/dp/B00TEST');
  assert.equal(parsed.searchParams.get('tag'), 'touring-21');
  assert.equal(parsed.searchParams.get('k'), null);

  const searchPage = amazonProductUrl(
    'https://www.amazon.it/s?k=tenda',
    'B00TEST',
    'tag',
    'touring-21',
  );
  const searchParsed = new URL(searchPage);
  assert.equal(searchParsed.pathname, '/dp/B00TEST');
  assert.equal(searchParsed.searchParams.get('k'), 'tenda');
  assert.equal(searchParsed.searchParams.get('tag'), 'touring-21');

  const store = amazonProductUrl(
    'https://www.amazon.it/stores/brand?ref=page',
    'B00TEST',
    'tag',
    'touring-21',
  );
  const storeParsed = new URL(store);
  assert.equal(storeParsed.origin, 'https://www.amazon.it');
  assert.equal(storeParsed.pathname, '/dp/B00TEST');
  assert.equal(storeParsed.pathname.includes('/stores'), false);
  assert.equal(storeParsed.searchParams.get('ref'), 'page');
  assert.equal(storeParsed.searchParams.get('tag'), 'touring-21');

  const existing = amazonProductUrl(
    'https://www.amazon.it/Nome/dp/OLDID?psc=1',
    'B00TEST',
    'tag',
    'touring-21',
  );
  const existingParsed = new URL(existing);
  assert.equal(existingParsed.pathname, '/Nome/dp/B00TEST');
  assert.equal(existingParsed.searchParams.get('psc'), '1');
  assert.equal(existingParsed.searchParams.get('tag'), 'touring-21');

  assert.equal(amazonProductUrl('javascript:alert(1)', 'B00TEST', 'tag', 'touring-21'), '');
  assert.equal(amazonProductUrl('non è un url', 'B00TEST', 'tag', 'touring-21'), '');
  assert.equal(amazonProductUrl('https://www.amazon.it/s', '', 'tag', 'touring-21'), '');
  assert.equal(amazonProductUrl('https://www.amazon.it/s', '   ', 'tag', 'touring-21'), '');

  const foreign = new URL(
    amazonProductUrl(
      'https://example.invalid/stores/brand?ref=page',
      'B00TEST',
      'tag',
      'touring-21',
    ),
  );
  assert.equal(foreign.origin, 'https://example.invalid');
  assert.equal(foreign.pathname, '/dp/B00TEST');
  assert.equal(foreign.searchParams.get('ref'), 'page');
  assert.equal(foreign.searchParams.get('tag'), 'touring-21');

  const encoded = new URL(amazonProductUrl('https://www.amazon.it/s', 'a/b', 'tag', 'touring-21'));
  assert.equal(encoded.pathname, '/dp/a%2Fb');
  const withoutParam = new URL(
    amazonProductUrl('https://www.amazon.it/s', 'B00TEST', '   ', 'touring-21'),
  );
  assert.equal(withoutParam.pathname, '/dp/B00TEST');
  assert.equal(withoutParam.search, '');

  const booking = mapDbPartnerIntegration('booking', {
    enabled: true,
    affiliate: {
      base_url: 'https://www.booking.com/search',
      param_name: 'aid',
      tracking_id: '9',
      search_query_param: 'ss',
    },
  });
  const bookingLink = new URL(
    buildAffiliateLink(booking, { query: 'roma', checkin: '2026-11-01' }),
  );
  assert.equal(bookingLink.searchParams.get('aid'), '9');
  assert.equal(bookingLink.searchParams.get('ss'), 'roma');
  assert.equal(bookingLink.searchParams.get('checkin'), '2026-11-01');
  assert.equal(buildProductAffiliateLink(booking, '42').includes('/dp/'), false);

  const broken = mapDbPartnerIntegration('booking', {
    affiliate: {
      base_url: 'non è un url',
      param_name: 'aid',
      tracking_id: '1',
      search_query_param: 'ss',
    },
  });
  assert.equal(buildAffiliateLink(broken, {}), '');
  assert.equal(buildProductAffiliateLink(broken, '42'), '');
  const unsafe = mapDbPartnerIntegration('decathlon', {
    affiliate: {
      base_url: 'file:///tmp/catalog',
      param_name: 'aid',
      tracking_id: '1',
      search_query_param: 'q',
    },
  });
  assert.equal(buildAffiliateLink(unsafe, { query: 'tenda' }), '');
  assert.equal(buildProductAffiliateLink(unsafe, '42'), '');
});

test('param_name vuoto o solo spazi usa tag, senza duplicare il parametro', () => {
  const amazon = mapDbPartnerIntegration('amazon', {
    affiliate: {
      base_url: 'https://www.amazon.it/s?k=tenda&tag=vecchio',
      tracking_id: 'touring-21',
      search_query_param: 'k',
    },
  });
  const generic = new URL(buildAffiliateLink(amazon, { query: 'zaino' }));
  assert.equal(generic.searchParams.get('tag'), 'touring-21');
  assert.equal(generic.searchParams.getAll('tag').length, 1);
  assert.equal(generic.searchParams.get('k'), 'zaino');

  const product = new URL(buildProductAffiliateLink(amazon, 'B00TEST'));
  assert.equal(product.pathname, '/dp/B00TEST');
  assert.equal(product.searchParams.get('tag'), 'touring-21');
  assert.equal(product.searchParams.getAll('tag').length, 1);

  const spacedName = mapDbPartnerIntegration('booking', {
    affiliate: {
      base_url: 'https://www.booking.com/search?aid=vecchio',
      param_name: '  aid  ',
      tracking_id: '9',
      search_query_param: '  ss  ',
    },
  });
  const spaced = new URL(buildAffiliateLink(spacedName, { query: 'roma' }));
  assert.equal(spaced.searchParams.get('aid'), '9');
  assert.equal(spaced.searchParams.getAll('aid').length, 1);
  assert.equal(spaced.searchParams.get('ss'), 'roma');
  assert.equal(spaced.searchParams.get('  ss  '), null);

  const blankSearch = mapDbPartnerIntegration('booking', {
    affiliate: {
      base_url: 'https://www.booking.com/search',
      param_name: 'aid',
      tracking_id: '9',
      search_query_param: '   ',
    },
  });
  const noSearch = new URL(buildAffiliateLink(blankSearch, { query: 'roma' }));
  assert.equal(noSearch.searchParams.get('aid'), '9');
  assert.equal(noSearch.searchParams.has('ss'), false);
});

test('un identificativo prodotto vuoto o di soli spazi non produce un link', () => {
  const decathlon = mapDbPartnerIntegration('decathlon', {
    affiliate: {
      base_url: 'https://www.decathlon.it/search?q=tenda',
      param_name: '',
      tracking_id: 'td',
      search_query_param: 'q',
    },
  });
  assert.equal(buildProductAffiliateLink(decathlon, ''), '');
  assert.equal(buildProductAffiliateLink(decathlon, '   '), '');
  const encoded = new URL(buildProductAffiliateLink(decathlon, ' a/b '));
  assert.equal(encoded.searchParams.get('product_id'), 'a/b');
  assert.equal(encoded.pathname.includes('/dp/'), false);
  assert.equal(encoded.searchParams.get('tag'), 'td');
  assert.equal(encoded.searchParams.get('q'), 'tenda');
});

test('Booking aggiunge checkin e checkout solo quando sono presenti', () => {
  const booking = mapDbPartnerIntegration('booking', {
    affiliate: {
      base_url: 'https://www.booking.com/search',
      param_name: 'aid',
      tracking_id: '9',
      search_query_param: 'ss',
    },
  });
  const both = new URL(
    buildAffiliateLink(booking, {
      query: 'roma',
      checkin: '2026-11-01',
      checkout: '2026-11-03',
    }),
  );
  assert.equal(both.searchParams.get('checkin'), '2026-11-01');
  assert.equal(both.searchParams.get('checkout'), '2026-11-03');
  assert.equal(both.searchParams.get('ss'), 'roma');

  const checkinOnly = new URL(buildAffiliateLink(booking, { checkin: '2026-11-01' }));
  assert.equal(checkinOnly.searchParams.get('checkin'), '2026-11-01');
  assert.equal(checkinOnly.searchParams.has('checkout'), false);

  const checkoutOnly = new URL(buildAffiliateLink(booking, { checkout: '2026-11-03' }));
  assert.equal(checkoutOnly.searchParams.get('checkout'), '2026-11-03');
  assert.equal(checkoutOnly.searchParams.has('checkin'), false);

  const neither = new URL(buildAffiliateLink(booking, { query: 'roma' }));
  assert.equal(neither.searchParams.has('checkin'), false);
  assert.equal(neither.searchParams.has('checkout'), false);
});

test('un partner senza parametro di ricerca non interrompe il link e non inventa la query', () => {
  const partner = mapDbPartnerIntegration('amazon', {
    label: 'Amazon',
    enabled: true,
    capabilities: ['shop'],
    affiliate: {
      base_url: 'https://www.amazon.it/s',
      param_name: 'tag',
      tracking_id: 'touring-21',
    },
  });
  const link = new URL(buildAffiliateLink(partner, { query: 'tenda' }));
  assert.equal(link.origin, 'https://www.amazon.it');
  assert.equal(link.searchParams.get('tag'), 'touring-21');
  assert.equal(link.searchParams.has('k'), false);
  assert.equal(link.searchParams.has('q'), false);

  const blank = mapDbPartnerIntegration('amazon', {
    label: 'Amazon',
    enabled: true,
    capabilities: ['shop'],
    affiliate: {
      base_url: 'https://www.amazon.it/s',
      param_name: 'tag',
      tracking_id: 'touring-21',
      search_query_param: '   ',
    },
  });
  const blankLink = new URL(buildAffiliateLink(blank, { query: 'tenda' }));
  assert.equal(blankLink.searchParams.get('tag'), 'touring-21');
  assert.equal(blankLink.searchParams.has('k'), false);

  const notText = mapDbPartnerIntegration('amazon', {
    label: 'Amazon',
    enabled: true,
    capabilities: ['shop'],
    affiliate: {
      base_url: 'https://www.amazon.it/s',
      param_name: 'tag',
      tracking_id: 'touring-21',
      search_query_param: 12,
    },
  });
  const ignored = new URL(buildAffiliateLink(notText, { query: 'tenda' }));
  assert.equal(ignored.searchParams.get('tag'), 'touring-21');
  assert.equal(ignored.searchParams.has('12'), false);
});

test('param_name assente usa tag e una configurazione senza tracciamento non produce un URL', () => {
  const unnamed = mapDbPartnerIntegration('amazon', {
    label: 'Amazon',
    enabled: true,
    capabilities: [],
    affiliate: {
      base_url: 'https://www.amazon.it/s?k=tenda',
      tracking_id: 'touring-21',
      search_query_param: 'k',
    },
  });
  const link = new URL(buildAffiliateLink(unnamed, { query: 'zaino' }));
  assert.equal(link.searchParams.get('tag'), 'touring-21');
  assert.equal(link.searchParams.get('k'), 'zaino');

  assert.equal(
    buildAffiliateLink(
      mapDbPartnerIntegration('amazon', {
        label: 'Amazon',
        enabled: true,
        capabilities: [],
        affiliate: { base_url: 'https://www.amazon.it/s', param_name: 'tag' },
      }),
      { query: 'zaino' },
    ),
    '',
  );
  assert.equal(
    buildAffiliateLink(
      mapDbPartnerIntegration('amazon', {
        label: 'Amazon',
        enabled: true,
        capabilities: [],
      }),
      { query: 'zaino' },
    ),
    '',
  );
});

test('un elemento senza id non assorbe i segreti di un altro elemento senza id', () => {
  const incoming = [{ label: 'nuovo', credentials: { api_key: '' } }];
  const previous = [{ label: 'vecchio', credentials: { api_key: 'segreto-senza-id' } }];
  const merged = mergePartnerSecrets(incoming, previous);
  assert.equal(JSON.stringify(merged).includes('segreto-senza-id'), false);
  assert.equal(previous[0]?.credentials.api_key, 'segreto-senza-id');
});

test('un segreto di tipo inatteso non sostituisce la stringa salvata', () => {
  const incoming = {
    amazon: {
      api_config: {
        credentials: { access_key: 12, secret_key: '', associate_tag: 'tag-2' },
      },
    },
  };
  const merged = mergePartnerSecrets(incoming, stored);
  const record = credentials(merged);
  assert.equal(record.access_key, 'stored-access');
  assert.equal(record.secret_key, 'stored-secret');
  assert.equal(record.associate_tag, 'tag-2');
  assert.equal(stored.amazon.api_config.credentials.access_key, 'stored-access');
});

test('credentials non oggetto conserva i segreti già salvati', () => {
  const merged = mergePartnerSecrets({ amazon: { api_config: { credentials: null } } }, stored);
  const record = credentials(merged);
  assert.equal(record.access_key, 'stored-access');
  assert.equal(record.secret_key, 'stored-secret');
});
