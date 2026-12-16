// Câblage du repli 301 des anciens permaliens élus (#504, lot 2). Lit les sources
// des routes pour vérifier qu'elles appellent le repli, dans l'ordre voulu, et que
// le sitemap et l'oEmbed suivent officials.slug (la correction tient à la donnée).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

describe('repli 301 des anciens permaliens élus', () => {
  it('la fiche élu redirige en 301 vers le slug courant avant toute lecture de la fiche', () => {
    const src = read('packages/site/src/pages/elus/[slug]/index.astro');
    expect(src).toMatch(/resolveRenamedOfficialSlug\(db, slug!\)/);
    expect(src).toMatch(/Astro\.redirect\(`\/elus\/\$\{renamedSlug\}`, 301\)/);
  });

  it("l'embed redirige en 301 vers l'embed du slug courant", () => {
    const src = read('packages/site/src/pages/elus/[slug]/embed.astro');
    expect(src).toMatch(/resolveRenamedOfficialSlug\(db, slug!\)/);
    expect(src).toMatch(
      /Response\.redirect\(new URL\(`\/elus\/\$\{renamedSlug\}\/embed`/,
    );
  });

  it("l'image Open Graph redirige en 301 vers l'image du slug courant", () => {
    const src = read('packages/site/src/pages/api/og/official/[slug].png.ts');
    expect(src).toMatch(/resolveRenamedOfficialSlug\(db, slug!\)/);
    expect(src).toMatch(/status: 301/);
    expect(src).toMatch(/\/api\/og\/official\/\$\{renamedSlug\}\.png/);
  });

  it('oEmbed sert la fiche courante sans 301', () => {
    const src = read('packages/site/src/pages/api/oembed.ts');
    expect(src).toMatch(
      /resolveRenamedOfficialSlug\(db, parsed\.slug\)\) \?\? parsed\.slug/,
    );
  });

  it('le sitemap des élus lit officials.slug, donc les slugs corrigés y figurent sans alias', () => {
    const src = read('packages/site/src/pages/sitemap-elus.xml.ts');
    expect(src).toMatch(/slug: officials\.slug/);
    expect(src).toMatch(/\/elus\/\$\{official\.slug\}/);
  });
});
