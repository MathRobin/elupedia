/**
 * Fixture de test commune à toutes les specs sauf visual.spec.ts (#583).
 *
 * Elle ajoute l'en-tête de bypass de la limite de débit (`x-e2e-no-rate-limit`,
 * ignoré par le serveur hors développement) uniquement aux requêtes vers
 * l'origine du site, pour `/api/*` dans le navigateur, et pour le contexte
 * `request`. Elle ne passe pas par `extraHTTPHeaders` de la config : cette
 * option s'applique aussi aux requêtes cross-origin (polices Google Fonts,
 * cdnjs). L'en-tête y déclenche un préflight CORS refusé, les polices ne
 * chargent plus et les captures visuelles divergent sans changement de texte.
 *
 * Les specs qui testent la limite elle-même passent leur propre valeur dans
 * `headers` (`0` pour la limite active, `1` pour l'exclusion) : elles gardent
 * la priorité sur ce réglage.
 */
import { test as base, expect } from '@playwright/test';

export type { APIRequestContext, Page } from '@playwright/test';
export { expect };

const BYPASS_HEADER = 'x-e2e-no-rate-limit';

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
    // Choix de consentement déjà posé (refus de la mesure d'audience, #540) :
    // le bandeau tarteaucitron, en mode centré, ne couvre plus la page et
    // n'intercepte plus les clics des tests de contenu. Les tests du
    // consentement lui-même (consentement-tiers.spec.ts) n'utilisent pas cette
    // fixture et partent d'un contexte vierge.
    await context.addCookies([
      {
        name: 'tarteaucitron',
        value: '!vercelanalytics=false',
        url: siteOrigin,
      },
    ]);
    await context.route(
      (url) => url.origin === siteOrigin && url.pathname.startsWith('/api/'),
      (route) =>
        route.continue({
          headers: {
            ...route.request().headers(),
            [BYPASS_HEADER]: '1',
          },
        }),
    );
    await use(context);
  },
  request: async ({ playwright, baseURL }, use) => {
    const api = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { [BYPASS_HEADER]: '1' },
    });
    await use(api);
    await api.dispose();
  },
});
