/**
 * Tests de `normalizeDecreeUrl` (#538) : saisie vide, espaces de bord, hôtes,
 * caractères hors ASCII imprimable, et accord avec la contrainte CHECK.
 */
import { describe, expect, it } from 'vitest';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { normalizeDecreeUrl } from './decree-url.js';
import { mandates } from './schema/mandates.js';

const URL_OK = 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000000000000';

const check = getTableConfig(mandates).checks.find(
  (c) => c.name === 'mandates_decree_url_check',
)!;
const constraint = new RegExp(
  /~\* '(.+)'$/.exec(new PgDialect().sqlToQuery(check.value).sql)![1],
  'i',
);

describe('normalizeDecreeUrl', () => {
  it.each(['', '   ', '\n\t', null, undefined])(
    'gives null without error for %j',
    (raw) => {
      expect(normalizeDecreeUrl(raw)).toEqual({ value: null, error: null });
    },
  );

  it('trims surrounding spaces', () => {
    expect(normalizeDecreeUrl(`  ${URL_OK}\n`)).toEqual({
      value: URL_OK,
      error: null,
    });
  });

  it.each([
    URL_OK,
    'http://legifrance.gouv.fr',
    'HTTPS://WWW.LEGIFRANCE.GOUV.FR/jorf',
    'https://legifrance.gouv.fr?a=1&b=%20#c',
  ])('accepts %s, like the constraint', (url) => {
    expect(normalizeDecreeUrl(url)).toEqual({ value: url, error: null });
    expect(constraint.test(url)).toBe(true);
  });

  it.each([
    'www.legifrance.gouv.fr/jorf',
    'ftp://legifrance.gouv.fr/x',
    'javascript:alert(1)',
    'https://example.org/jorf',
    'https://faux-legifrance.gouv.fr/',
    'https://legifrance.gouv.fr.example.org/',
    'https://legifrance.gouv.fr@example.org/',
    'https://user@legifrance.gouv.fr/',
    'https://legifrance.gouv.fr:443/',
    'https://example.org\\.legifrance.gouv.fr/',
    'https://legifrance.gouv.fr\\@example.org/',
  ])('rejects the host of %s', (url) => {
    const r = normalizeDecreeUrl(url);
    expect(r.value).toBeNull();
    expect(r.error).toContain('legifrance.gouv.fr');
  });

  it.each([
    'a b',
    'a\nb',
    'a\tb',
    'décret',
    'a\u0085b',
    'a\ufeffb',
    'a\u200bb',
    'a\u00a0b',
    'a\u0000b',
    'a\u007fb',
  ])('rejects the non printable ASCII path %j', (path) => {
    const r = normalizeDecreeUrl(`https://legifrance.gouv.fr/${path}`);
    expect(r.value).toBeNull();
    expect(r.error).toContain('ni espace');
  });
});
