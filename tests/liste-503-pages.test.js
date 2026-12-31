import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pages de liste en erreur de lecture (correctif site 503) : /gouvernement et
 * /elus répondent 503 avec `no-store`, comme /deputes, /senateurs et
 * /eurodeputes, au lieu de 200 avec un message. Test de source : le rendu Astro
 * n'est pas exécuté ici ; le comportement réel est vérifié à part (serveur dev
 * avec une adresse de base injoignable).
 */
const root = resolve(import.meta.dirname, '..');
const page = (name) =>
  readFileSync(resolve(root, 'packages/site/src/pages', name), 'utf-8');

const PAGES_PARLEMENTAIRES = [
  'deputes.astro',
  'senateurs.astro',
  'eurodeputes.astro',
];

describe('Pages de liste en erreur de lecture (503)', () => {
  it.each(PAGES_PARLEMENTAIRES)(
    '%s pose le statut et le cache via parlementairesResponse',
    (name) => {
      const content = page(name);
      expect(content).toContain('Astro.response.status = reponse.status;');
      expect(content).toContain(
        "Astro.response.headers.set('Cache-Control', reponse.cacheControl);",
      );
    },
  );

  it('/gouvernement reutilise parlementairesResponse pour le statut et le cache', () => {
    const content = page('gouvernement.astro');
    expect(content).toContain(
      "import { parlementairesResponse } from '../lib/parlementaires-page.js';",
    );
    expect(content).toContain(
      'const reponse = parlementairesResponse(loadError);',
    );
    expect(content).toContain('Astro.response.status = reponse.status;');
    expect(content).toContain(
      "Astro.response.headers.set('Cache-Control', reponse.cacheControl);",
    );
  });

  it('/elus répond 503 en erreur de base et 200 sinon, sans cache en erreur', () => {
    const content = page('elus/index.astro');
    expect(content).toContain('Astro.response.status = error ? 503 : 200;');
    expect(content).toContain(
      "error ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=600'",
    );
  });

  it('parlementairesResponse renvoie 503 et no-store en erreur, 200 sinon', () => {
    const helper = readFileSync(
      resolve(root, 'packages/site/src/lib/parlementaires-page.ts'),
      'utf-8',
    );
    expect(helper).toContain("{ status: 503, cacheControl: 'no-store' }");
    expect(helper).toContain('status: 200,');
  });
});
