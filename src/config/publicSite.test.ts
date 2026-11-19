import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyPublicSiteOriginToHtml,
  publicSiteHost,
  publicSiteOrigin,
  publicSiteUrl,
  resolvePublicSiteOrigin,
} from './publicSite';

const CANONICAL = 'https://touringdiary-it.com';

test('il valore predefinito è il dominio canonico senza www e senza slash finale', () => {
  assert.equal(resolvePublicSiteOrigin(undefined), CANONICAL);
  assert.equal(resolvePublicSiteOrigin(''), CANONICAL);
  assert.equal(resolvePublicSiteOrigin('   '), CANONICAL);
  assert.equal(resolvePublicSiteOrigin('https://touringdiary-it.com/'), CANONICAL);
  assert.equal(resolvePublicSiteOrigin('https://touringdiary-it.com///'), CANONICAL);
});

test('un override di build viene normalizzato e rifiuta protocolli o forme non previste', () => {
  assert.equal(resolvePublicSiteOrigin('http://staging.example/'), 'http://staging.example');
  assert.throws(() => resolvePublicSiteOrigin('touringdiary-it.com'), /non valida/);
  assert.throws(() => resolvePublicSiteOrigin('javascript:alert(1)'), /non valida|protocollo/);
  assert.throws(() => resolvePublicSiteOrigin('ftp://touringdiary-it.com'), /protocollo/);
  assert.throws(
    () => resolvePublicSiteOrigin('https://user:secret@touringdiary-it.com'),
    /credenziali/,
  );
  assert.throws(() => resolvePublicSiteOrigin('https://touringdiary-it.com/percorso'), /percorso/);
  assert.throws(() => resolvePublicSiteOrigin('https://touringdiary-it.com?ref=1'), /query/);
});

test('i percorsi, i parametri e le query restano invariati', () => {
  assert.equal(publicSiteUrl('/', CANONICAL), `${CANONICAL}/`);
  assert.equal(
    publicSiteUrl('/europa/italia/campania/penisola/sorrento', CANONICAL),
    `${CANONICAL}/europa/italia/campania/penisola/sorrento`,
  );
  assert.equal(publicSiteUrl('?ref=ABC_12', CANONICAL), `${CANONICAL}?ref=ABC_12`);
  assert.equal(
    publicSiteUrl('/citta?tab=mappa&lang=it', CANONICAL),
    `${CANONICAL}/citta?tab=mappa&lang=it`,
  );
  assert.equal(publicSiteUrl('#diario', CANONICAL), `${CANONICAL}#diario`);
  assert.equal(publicSiteHost(CANONICAL), 'touringdiary-it.com');
  assert.throws(() => publicSiteUrl('https://altro.example/', CANONICAL), /percorso del sito/);
});

test('in Node il modulo non riceve la sostituzione di Vite e usa il canonico', () => {
  // Questo file gira con tsx, non con il bundler Vite.
  // Vite sostituisce import.meta.env.VITE_PUBLIC_SITE_ORIGIN solo in dev e in build.
  // Qui si verifica il comportamento Node: senza quella stringa, l'origine è il canonico.
  let raw: string | undefined;
  try {
    const value = import.meta.env.VITE_PUBLIC_SITE_ORIGIN;
    raw = typeof value === 'string' && value.trim().length > 0 ? value : undefined;
  } catch {
    raw = undefined;
  }
  if (raw !== undefined) {
    assert.equal(publicSiteOrigin(), resolvePublicSiteOrigin(raw));
    return;
  }
  assert.equal(publicSiteOrigin(), CANONICAL);
  assert.equal(publicSiteUrl('/europa/italia'), `${CANONICAL}/europa/italia`);
  assert.equal(publicSiteUrl('?ref=ABC_12'), `${CANONICAL}?ref=ABC_12`);
});

test('un origine esplicita viene validata e i percorsi anomali sono rifiutati', () => {
  assert.equal(publicSiteHost('https://touringdiary-it.com/'), 'touringdiary-it.com');
  assert.equal(publicSiteUrl('/a//b', CANONICAL), `${CANONICAL}/a//b`);
  assert.equal(publicSiteUrl('/citta#diario', `${CANONICAL}/`), `${CANONICAL}/citta#diario`);
  assert.throws(() => publicSiteHost(''), /non valida/);
  assert.throws(() => publicSiteUrl('/citta', 'ftp://touringdiary-it.com'), /protocollo/);
  assert.throws(() => publicSiteUrl('/a/../b', CANONICAL), /percorso del sito/);
  assert.throws(() => publicSiteUrl('//altro.example/a', CANONICAL), /percorso del sito/);
  assert.throws(() => publicSiteUrl('https://altro.example/a', CANONICAL), /percorso del sito/);
});

test("l'HTML di build riceve l'origine e non conserva il segnaposto", () => {
  const html = '<meta property="og:url" content="__PUBLIC_SITE_ORIGIN__/" />';
  const built = applyPublicSiteOriginToHtml(html, CANONICAL);
  assert.equal(built, `<meta property="og:url" content="${CANONICAL}/" />`);
  assert.equal(built.includes('__PUBLIC_SITE_ORIGIN__'), false);
  assert.equal(built.includes('www.touringdiary.com'), false);
  assert.throws(() =>
    applyPublicSiteOriginToHtml('<meta property="og:url" content="" />', CANONICAL),
  );
});

test('applyPublicSiteOriginToHtml normalizza le origini valide e rifiuta quelle non valide', () => {
  const html = '<meta property="og:url" content="__PUBLIC_SITE_ORIGIN__/" />';
  const withSlashes = applyPublicSiteOriginToHtml(html, 'https://preview.example///');
  assert.equal(withSlashes, '<meta property="og:url" content="https://preview.example/" />');
  assert.equal(withSlashes.includes('__PUBLIC_SITE_ORIGIN__'), false);
  assert.equal(withSlashes.includes('preview.example//'), false);

  assert.throws(() => applyPublicSiteOriginToHtml(html, 'non-è-un-url'), /non valida/);
  assert.throws(() => applyPublicSiteOriginToHtml(html, 'ftp://preview.example'), /protocollo/);
  assert.throws(
    () => applyPublicSiteOriginToHtml(html, 'https://user:secret@preview.example'),
    /credenziali/,
  );
  assert.throws(
    () => applyPublicSiteOriginToHtml(html, 'https://preview.example/admin'),
    /percorso/,
  );
  assert.throws(() => applyPublicSiteOriginToHtml(html, 'https://preview.example?ref=1'), /query/);
  assert.throws(
    () => applyPublicSiteOriginToHtml(html, 'https://preview.example#parte'),
    /fragment/,
  );
});
