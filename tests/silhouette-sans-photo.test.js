/**
 * Règle « sans photo » (#542) : toute surface qui affiche la photo d'un élu
 * rend la silhouette décorative `PortraitSilhouette` quand il n'y a pas de
 * photo, et plus jamais des initiales. Vérifié sur les sources : fiche, image
 * OG, embed, page gouvernement, commissions, scrutins, annuaire.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = (p) =>
  readFileSync(resolve(root, 'packages/site/src', p), 'utf-8');

const SURFACES = {
  'fiche élu': 'pages/elus/[slug]/index.astro',
  'image OG': 'pages/api/og/official/[slug].png.ts',
  embed: 'pages/elus/[slug]/embed.astro',
  'page gouvernement': 'pages/gouvernement.astro',
  commissions: 'pages/commissions/[slug].astro',
  scrutins: 'pages/scrutins/[id].astro',
  annuaire: 'components/OfficialsList.tsx',
};

describe('silhouette sans photo (#542)', () => {
  for (const [nom, chemin] of Object.entries(SURFACES)) {
    it(`${nom} : silhouette décorative quand il n'y a pas de photo`, () => {
      const source = site(chemin);
      if (chemin.endsWith('.png.ts')) {
        // Satori ne rend pas les composants React : même forme, SVG en ligne.
        expect(source).toMatch(/h\(\s*'svg'/);
        expect(source).toContain(
          "d: 'M3.5 21.5c0-4.7 3.8-8.5 8.5-8.5s8.5 3.8 8.5 8.5z'",
        );
      } else {
        expect(source).toMatch(/PortraitSilhouette/);
      }
    });

    it(`${nom} : plus d'initiales à la place de la photo`, () => {
      const source = site(chemin);
      expect(source).not.toMatch(/firstName\[0\]/);
      expect(source).not.toMatch(/officialInitials/);
    });
  }

  it('la fiche, l embed et la page gouvernement gardent le texte alternatif de la photo', () => {
    expect(site('pages/elus/[slug]/index.astro')).toMatch(/alt=\{fullName\}/);
    expect(site('pages/gouvernement.astro')).toMatch(/alt=\{nom\}/);
    expect(site('pages/elus/[slug]/embed.astro')).toMatch(/alt=\{fullName\}/);
  });
});
