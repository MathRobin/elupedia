import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf-8');

describe('Page « Présidentielle 2027 »', () => {
  const pagePath =
    'packages/site/src/pages/elections/presidentielle-2027.astro';

  it('existe et est prérendue (pas de prerender = false)', () => {
    expect(existsSync(resolve(root, pagePath))).toBe(true);
    expect(read(pagePath)).not.toContain('prerender = false');
  });

  it('rappelle que la liste n’est pas officielle et trie les candidats', () => {
    const content = read(pagePath);
    expect(content).toContain('Ce n’est pas la liste officielle.');
    expect(content).toContain('sortCandidates(DECLARED_CANDIDATES)');
  });

  it("est reliée depuis l'encart de l'accueil avec son libellé", () => {
    const home = read('packages/site/src/pages/index.astro');
    expect(home).toContain('href="/elections/presidentielle-2027"');
    expect(home).toContain('Découvrir la présidentielle 2027');
    expect(home).not.toContain('Voir les élections');
  });

  it('porte la section Sondages : texte validé et lien vers la Commission des sondages', () => {
    const content = read(pagePath);
    expect(content).toContain(
      "Un sondage mesure des intentions de vote à une date donnée, il n'annonce pas un résultat.",
    );
    expect(content).toContain(
      '<a href={COMMISSION_SONDAGES_URL} target="_blank" rel="noopener noreferrer" class={linkClass}>La Commission des sondages</a> est l\'autorité qui contrôle les sondages électoraux.',
    );
    expect(content).toContain(
      "const COMMISSION_SONDAGES_URL = 'https://www.commission-des-sondages.fr/';",
    );
  });

  it('a une entrée au journal des changements pour la section Sondages', () => {
    expect(read('packages/site/src/pages/changelog.astro')).toContain(
      "title: 'Présidentielle 2027 : lien vers la Commission des sondages'",
    );
  });

  it('figure dans le sitemap statique', () => {
    expect(read('packages/site/src/pages/sitemap-static.xml.ts')).toContain(
      "'/elections/presidentielle-2027'",
    );
  });
});
