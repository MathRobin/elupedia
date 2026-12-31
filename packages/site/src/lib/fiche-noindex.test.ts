/**
 * Balise `noindex, follow` des fiches élus (#638, exceptions de #728) : la fiche
 * et l'embed disent la même chose que les sitemaps (#637) sur les cas de
 * référence, et sont branchés sur `isIndexableOfficial` avec toutes les lignes
 * de mandats publics et les exceptions de la fiche.
 * Les sources `.astro` sont lues en texte ; le rendu réel est couvert par
 * e2e/tests/publication-conseillers-adjoints.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIndexableOfficial } from '@elupedia/shared';
import {
  caseExceptions,
  caseMandates,
  INDEXABILITY_CASES,
} from './indexability-cases.fixture.js';
import { elusSitemapFamilyOf } from './sitemap-elus.js';

const read = (path: string) =>
  readFileSync(resolve(import.meta.dirname, '..', path), 'utf8');

const META = '{noindex && <meta name="robots" content="noindex, follow" />}';

describe('balise robots et sitemaps : même verdict (#638)', () => {
  it.each(INDEXABILITY_CASES.filter(([, rows]) => rows.length > 0))(
    '%s',
    (_name, rows, _family, exceptions) => {
      const all = caseMandates(rows);
      const facts = caseExceptions(exceptions);
      // La fiche ne lit que les mandats publics (`erroneous = false`).
      const pageRows = all.filter((mandate) => !mandate.erroneous);
      expect(isIndexableOfficial(pageRows, facts)).toBe(
        elusSitemapFamilyOf(all, facts) !== null,
      );
    },
  );
});

describe.each([
  ['pages/elus/[slug]/index.astro', 'mandateRows'],
  ['pages/elus/[slug]/embed.astro', 'officialMandateRows'],
])('%s', (path, rows) => {
  const source = read(path);
  const query = source.slice(
    source.indexOf(`const ${rows} = await db`),
    source.indexOf(';', source.indexOf(`const ${rows} = await db`)),
  );

  it('applique la règle à toutes les lignes de mandats publics, exceptions comprises', () => {
    expect(source).toContain(`!isIndexableOfficial(${rows})`);
    expect(source).toContain(
      `!isIndexableOfficial(\n    ${rows},\n    await loadIndexabilityExceptions(`,
    );
    expect(query).toContain(
      '.where(and(slugFilter, eq(mandates.erroneous, false)))',
    );
    expect(query).toContain('mandateType: mandates.type');
    expect(query).not.toContain('.limit(');
  });
});

describe('balise robots', () => {
  it('le gabarit l’ajoute seulement si `noindex` est posé', () => {
    const layout = read('layouts/BaseLayout.astro');
    expect(layout).toContain('noindex = false,');
    expect(layout).toContain(META);
  });

  it('la fiche passe la prop au gabarit, l’embed pose la balise', () => {
    expect(read('pages/elus/[slug]/index.astro')).toContain(
      'noindex={noindex}>',
    );
    expect(read('pages/elus/[slug]/embed.astro')).toContain(META);
  });

  it('robots.txt ne bloque pas les fiches', () => {
    expect(read('../public/robots.txt')).not.toMatch(/Disallow:\s*\/elus/);
  });
});
