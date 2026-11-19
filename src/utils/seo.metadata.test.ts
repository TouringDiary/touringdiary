import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CityDetails } from '../types/models/City';
import { cityCanonicalPath, type RouteSeo } from './seo';

class FakeNode {
  parent: FakeNode | null = null;
  readonly children: FakeNode[] = [];
  private readonly attrs = new Map<string, string>();

  constructor(readonly selector: string) {}

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  appendChild(child: FakeNode): FakeNode {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    const parent = this.parent;
    if (!parent) return;
    const index = parent.children.indexOf(this);
    if (index >= 0) parent.children.splice(index, 1);
    this.parent = null;
  }
}

class FakeMeta extends FakeNode {}
class FakeLink extends FakeNode {}

type SeoApi = {
  updateCityMetadata: typeof import('./seo').updateCityMetadata;
  clearCityMetadata: typeof import('./seo').clearCityMetadata;
};

const shellDescription =
  'Pianifica il tuo viaggio, scopri luoghi unici, ottieni sconti esclusivi e unisciti alla community di viaggiatori in Campania.';

function cityOf(
  name: string,
  details: { seo_title?: string; seo_description?: string },
  description = '   ',
): CityDetails {
  return { name, description, details } as unknown as CityDetails;
}

function installDocument(options: { ogUrl?: boolean } = {}): { value: string } {
  const title = { value: 'Touring Diary - Scopri la Campania' };
  const head = new FakeNode('head');
  const description = new FakeMeta('meta[name="description"]');
  description.setAttribute('content', shellDescription);
  head.appendChild(description);
  if (options.ogUrl !== false) {
    const ogUrl = new FakeMeta('meta[property="og:url"]');
    ogUrl.setAttribute('content', 'https://touringdiary-it.com/');
    head.appendChild(ogUrl);
  }
  const foreignCanonical = new FakeLink('link[rel="canonical"]');
  foreignCanonical.setAttribute('href', 'https://example.test/shell');
  head.appendChild(foreignCanonical);

  const documentFake = {
    get title() {
      return title.value;
    },
    set title(value: string) {
      title.value = value;
    },
    head: {
      appendChild(child: FakeNode) {
        return head.appendChild(child);
      },
    },
    querySelector(selector: string): FakeNode | null {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    querySelectorAll(selector: string): FakeNode[] {
      return head.children.filter((child) => {
        if (selector === 'meta[name="description"]') return child.selector === selector;
        if (selector === 'meta[property="og:url"]') return child.selector === selector;
        if (selector === 'link[rel="canonical"]') return child.selector === selector;
        if (selector === 'link[rel="canonical"][data-td-city-canonical]') {
          return (
            child.selector === 'link[rel="canonical"]' &&
            child.hasAttribute('data-td-city-canonical')
          );
        }
        return false;
      });
    },
    createElement(tag: string): FakeNode {
      if (tag === 'meta') return new FakeMeta('meta[name="description"]');
      return new FakeLink('link[rel="canonical"]');
    },
  };

  const target = globalThis as unknown as Record<string, unknown>;
  target.HTMLMetaElement = FakeMeta;
  target.HTMLLinkElement = FakeLink;
  target.document = documentFake;
  return title;
}

let isolate = 0;

async function withSeo(
  run: (seo: SeoApi, title: { value: string }) => Promise<void> | void,
  options: { ogUrl?: boolean } = {},
): Promise<void> {
  const target = globalThis as unknown as Record<string, unknown>;
  const previous = {
    document: target.document,
    HTMLMetaElement: target.HTMLMetaElement,
    HTMLLinkElement: target.HTMLLinkElement,
  };
  const title = installDocument(options);
  try {
    isolate += 1;
    const seo = (await import(`./seo.ts?isolate=${isolate}`)) as SeoApi;
    await run(seo, title);
  } finally {
    target.document = previous.document;
    target.HTMLMetaElement = previous.HTMLMetaElement;
    target.HTMLLinkElement = previous.HTMLLinkElement;
  }
}

const route: RouteSeo = {
  continent_slug: 'europa',
  nation_slug: 'italia',
  region_slug: 'campania',
  zone_slug: '',
  city_slug: 'sorrento',
};

const naplesRoute: RouteSeo = { ...route, city_slug: 'napoli' };

test('senza città si ripristinano titolo e descrizione solo se sono ancora quelli della città', async () => {
  await withSeo(async ({ updateCityMetadata, clearCityMetadata }, title) => {
    const canonical = updateCityMetadata(
      cityOf('Sorrento', { seo_title: '  ', seo_description: '  ' }),
      route,
    );
    assert.equal(canonical, 'https://touringdiary-it.com/europa/italia/campania/sorrento');
    assert.equal(title.value, 'Sorrento cosa vedere | Touring Diary');
    assert.equal(
      document.querySelector('meta[name="description"]')?.getAttribute('content'),
      'Scopri cosa vedere a Sorrento, esperienze autentiche e consigli locali.',
    );
    assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 2);
    assert.ok(document.querySelector('link[rel="canonical"][data-td-city-canonical]'));

    title.value = 'Admin Panel - Touring Diary';
    clearCityMetadata();
    assert.equal(title.value, 'Admin Panel - Touring Diary');
    assert.equal(
      document.querySelector('meta[name="description"]')?.getAttribute('content'),
      shellDescription,
    );
    assert.equal(
      document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
      'https://touringdiary-it.com/',
    );
    assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1);
    assert.equal(
      document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
      'https://example.test/shell',
    );
  });
});

test('una rotta senza regione non pubblica un canonical e non cancella il canonical di un altro sistema', async () => {
  await withSeo(async ({ updateCityMetadata }) => {
    const incomplete = { ...route, region_slug: ' ' };
    assert.equal(cityCanonicalPath(incomplete), null);
    assert.equal(
      updateCityMetadata(
        cityOf('Sorrento', { seo_description: 'Guida di Sorrento' }, 'Centro storico'),
        incomplete,
      ),
      null,
    );
    assert.equal(document.querySelectorAll('link[rel="canonical"]').length, 1);
    assert.equal(
      document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
      'https://example.test/shell',
    );
    assert.equal(document.title, 'Sorrento cosa vedere | Touring Diary');
    assert.equal(
      document.querySelector('meta[name="description"]')?.getAttribute('content'),
      'Guida di Sorrento',
    );
    assert.equal(
      document.querySelector('meta[property="og:url"]')?.getAttribute('content'),
      'https://touringdiary-it.com/',
    );
  });
});

test('og:url della città viene pubblicato e ripristinato in uscita', async () => {
  await withSeo(async ({ updateCityMetadata, clearCityMetadata }) => {
    const canonical = updateCityMetadata(cityOf('Sorrento', { seo_description: 'Guida' }), route);
    const og = document.querySelector('meta[property="og:url"]');
    assert.equal(og?.getAttribute('content'), canonical);
    assert.equal(og?.getAttribute('data-td-og-url'), 'https://touringdiary-it.com/');
    clearCityMetadata();
    assert.equal(og?.getAttribute('content'), 'https://touringdiary-it.com/');
    assert.equal(og?.hasAttribute('data-td-og-url'), false);
  });
});

test('il passaggio da una città all’altra aggiorna og:url e conserva l’originale', async () => {
  await withSeo(async ({ updateCityMetadata, clearCityMetadata }) => {
    updateCityMetadata(cityOf('Sorrento', {}), route);
    const second = updateCityMetadata(cityOf('Napoli', {}), naplesRoute);
    const og = document.querySelector('meta[property="og:url"]');
    assert.equal(og?.getAttribute('content'), second);
    assert.equal(og?.getAttribute('data-td-og-url'), 'https://touringdiary-it.com/');
    clearCityMetadata();
    assert.equal(og?.getAttribute('content'), 'https://touringdiary-it.com/');
  });
});

test('un og:url cambiato da un’altra pagina non viene sovrascritto dal cleanup', async () => {
  await withSeo(async ({ updateCityMetadata, clearCityMetadata }) => {
    updateCityMetadata(cityOf('Sorrento', {}), route);
    const og = document.querySelector('meta[property="og:url"]');
    og?.setAttribute('content', 'https://example.test/altra-pagina');
    clearCityMetadata();
    assert.equal(og?.getAttribute('content'), 'https://example.test/altra-pagina');
    assert.equal(og?.hasAttribute('data-td-og-url'), false);
  });
});

test('l’assenza del tag og:url non interrompe i metadati della città', async () => {
  await withSeo(
    async ({ updateCityMetadata, clearCityMetadata }, title) => {
      const canonical = updateCityMetadata(cityOf('Sorrento', {}), route);
      assert.equal(canonical, 'https://touringdiary-it.com/europa/italia/campania/sorrento');
      assert.equal(document.querySelector('meta[property="og:url"]'), null);
      assert.equal(title.value, 'Sorrento cosa vedere | Touring Diary');
      clearCityMetadata();
      assert.equal(document.querySelector('meta[property="og:url"]'), null);
      assert.equal(title.value, 'Touring Diary - Scopri la Campania');
    },
    { ogUrl: false },
  );
});
