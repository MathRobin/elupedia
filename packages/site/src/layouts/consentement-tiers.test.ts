/**
 * Garde-fou (#540) exécuté en CI par `yarn test`, sans base de données ni
 * navigateur : il lit le code source du gabarit et de la fiche élu et vérifie
 * qu'aucun appel vers Bursae ni aucune connexion tierce n'est prévu avant accord.
 *
 * Ce n'est pas une mesure réseau : le test de requêtes réelles (Playwright,
 * `packages/e2e/tests/consentement-tiers.spec.ts`) exige une base et n'est pas
 * lancé en CI pour le budget Bursae (fiche de maire, sans `@cle`). Ce test
 * attrape la régression la plus probable : une iframe, un script ou un
 * preconnect ajouté hors du service « bursae » ou hors de `mountBursae`.
 *
 * Périmètre : `layouts/BaseLayout.astro` (gabarit commun, <head> et
 * tarteaucitron) et `pages/elus/[slug]/index.astro` (budget Bursae).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const siteRoot = resolve(import.meta.dirname, '..', '..');
const read = (relative: string) =>
  readFileSync(resolve(siteRoot, relative), 'utf-8');

const layout = read('src/layouts/BaseLayout.astro');
const fiche = read('src/pages/elus/[slug]/index.astro');

/** Bloc du service tarteaucitron « bursae » dans BaseLayout. */
function bursaeServiceBlock(): string {
  const start = layout.indexOf('tarteaucitron.services.bursae = {');
  expect(start, 'service bursae absent de BaseLayout').toBeGreaterThan(-1);
  const end = layout.indexOf('};', start);
  return layout.slice(start, end);
}

describe('Gabarit : aucune connexion tierce avant accord (#540)', () => {
  it('ne pose aucun preconnect ni dns-prefetch dans le <head>', () => {
    expect(layout).not.toMatch(/rel="preconnect"/);
    expect(layout).not.toMatch(/rel="dns-prefetch"/);
  });

  it('ne charge aucun script externe directement depuis le gabarit', () => {
    expect(layout).not.toMatch(/<script[^>]+src="https?:\/\//);
  });

  it("garde le bandeau en mode attente tant qu'aucun choix n'est fait", () => {
    expect(layout).toMatch(/serviceDefaultState:\s*'wait'/);
  });

  it('déclare Bursae comme service soumis à consentement', () => {
    const block = bursaeServiceBlock();
    expect(block).toMatch(/needConsent:\s*true/);
    expect(block).toMatch(/key:\s*'bursae'/);
  });

  it("n'ouvre l'iframe Bursae que par le service après accord", () => {
    expect(layout).toMatch(/tarteaucitron\.job\.push\('bursae'\)/);
    expect(bursaeServiceBlock()).toMatch(/window\.elupediaLoadBursae/);
  });
});

describe('Fiche élu : budget Bursae derrière le consentement (#540)', () => {
  it("n'écrit aucune iframe dans le HTML rendu", () => {
    expect(fiche).not.toMatch(/<iframe/);
  });

  it("ne place pas l'URL Bursae dans un attribut src du HTML rendu", () => {
    expect(fiche).not.toMatch(/(?<![\w-])src=\{bursaeEmbed/);
    expect(fiche).not.toMatch(/(?<![\w-])src="https?:\/\/[^"]*bursae/);
  });

  it("crée l'iframe uniquement dans mountBursae, appelée après accord", () => {
    const creations = fiche.match(/createElement\('iframe'\)/g) ?? [];
    expect(creations).toHaveLength(1);
    const mount = fiche.indexOf('function mountBursae');
    expect(mount).toBeGreaterThan(-1);
    expect(fiche.indexOf("createElement('iframe')")).toBeGreaterThan(mount);
    expect(fiche).toMatch(/window\.elupediaLoadBursae = \(\) =>/);
  });

  it("ne passe jamais l'adresse de la page au navigateur hors du conteneur de données", () => {
    // L'URL reste dans un data-attribut, lu seulement par mountBursae.
    expect(fiche).toMatch(/data-bursae-src=\{bursaeEmbed\.pageUrl\}/);
  });
});
