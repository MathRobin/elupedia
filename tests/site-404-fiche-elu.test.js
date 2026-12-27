// Vraies 404 sur les fiches élu inconnues (#551). Lit les sources pour vérifier
// que la fiche ne redirige plus vers /elus (soft 404) mais réécrit vers la page
// 404, que cette page pose le statut 404 et un cache court, et que le repli 301
// des anciens slugs (#504) passe toujours avant. Le comportement HTTP réel est
// couvert par packages/e2e/tests/fiche-404.spec.ts.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

describe('fiche élu inconnue : 404 et non redirection (#551)', () => {
  it("la fiche réécrit vers /404 quand il n'y a aucun mandat public", () => {
    const src = read('packages/site/src/pages/elus/[slug]/index.astro');
    expect(src).toMatch(
      /if \(!primaryMandateRow\) \{\s*return Astro\.rewrite\('\/404'\);/,
    );
    expect(src).not.toMatch(/Astro\.redirect\('\/elus'\)/);
  });

  it('le repli 301 des anciens slugs reste avant toute lecture de la fiche', () => {
    const src = read('packages/site/src/pages/elus/[slug]/index.astro');
    const redirect301 = src.indexOf(
      'Astro.redirect(`/elus/${renamedSlug}`, 301)',
    );
    const firstMandateQuery = src.indexOf('const mandateRows = await db');
    expect(redirect301).toBeGreaterThan(-1);
    expect(redirect301).toBeLessThan(firstMandateQuery);
  });

  it("la page 404 pose le statut 404 et un cache court, et n'est pas prérendue", () => {
    const src = read('packages/site/src/pages/404.astro');
    expect(src).toMatch(/export const prerender = false;/);
    expect(src).toMatch(/Astro\.response\.status = 404;/);
    expect(src).toMatch(/Cache-Control', 'public, max-age=0, s-maxage=300'/);
    expect(src).toMatch(/<h1[^>]*>\s*Page introuvable\s*<\/h1>/);
  });

  it("la page 404 propose la recherche vers l'annuaire et un lien texte vers /elus", () => {
    const src = read('packages/site/src/pages/404.astro');
    expect(src).toMatch(/action="\/elus" method="get"/);
    expect(src).toMatch(/name="q"/);
    expect(src).toMatch(/href="\/elus"/);
  });
});
