import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf-8');

describe('Page « Parrainages pour la présidentielle 2027 » (#661)', () => {
  const pagePath =
    'packages/site/src/pages/elections/presidentielle-2027/parrainages.astro';
  const componentPath =
    'packages/site/src/components/ParrainagesCandidats.astro';

  it('existe, est prérendue et n’est pas en noindex', () => {
    expect(existsSync(resolve(root, pagePath))).toBe(true);
    const content = read(pagePath);
    expect(content).not.toContain('prerender = false');
    expect(content).not.toContain('noindex');
  });

  it('lit les parrainages 2027 de la table sponsorships et rattache les fiches indexables', () => {
    const content = read(pagePath);
    expect(content).toContain(
      "eq(sponsorships.type, 'parrainage_presidentiel')",
    );
    expect(content).toContain('eq(sponsorships.electionYear, ELECTION_YEAR)');
    expect(content).toContain('indexableOfficialSql(sql`${officials.id}`)');
    expect(content).toContain(
      'ficheSlug: r.indexable && r.slug ? r.slug : null',
    );
  });

  it('délègue la liste des candidats au composant et le calcul à la lib', () => {
    expect(read(pagePath)).toContain(
      '<ParrainagesCandidats candidats={candidats} />',
    );
    expect(existsSync(resolve(root, componentPath))).toBe(true);
    expect(read(componentPath)).toContain('data-etat-vide');
  });

  it('affiche les seuils avec la mention que seule la liste officielle fait foi', () => {
    const content = read(componentPath) + read(pagePath);
    expect(content).toContain(
      'Seule la liste officielle du Conseil constitutionnel fait foi.',
    );
    expect(content).toContain(
      'Seuil de {SEUIL_PARRAINAGES} parrainages atteint',
    );
    expect(content).toContain(
      'Seuil de {SEUIL_DEPARTEMENTS} départements atteint',
    );
    expect(content).toContain('Plus de {PLAFOND_PAR_DEPARTEMENT} parrainages');
  });

  it('ne propose aucune inscription e-mail (#662 hors périmètre)', () => {
    const content = read(pagePath) + read(componentPath);
    expect(content).not.toContain('type="email"');
    expect(content).not.toMatch(/alerte e-?mail/i);
  });

  it('est liée depuis la page présidentielle 2027', () => {
    expect(
      read('packages/site/src/pages/elections/presidentielle-2027.astro'),
    ).toContain('href="/elections/presidentielle-2027/parrainages"');
  });

  it('figure dans le sitemap statique', () => {
    expect(read('packages/site/src/pages/sitemap-static.xml.ts')).toContain(
      "'/elections/presidentielle-2027/parrainages'",
    );
  });

  it('a une entrée au journal des changements', () => {
    expect(read('packages/site/src/pages/changelog.astro')).toContain(
      "title: 'Présidentielle 2027 : page des parrainages'",
    );
  });
});
