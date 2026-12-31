/**
 * Rendu du crédit photo de fiche (`PhotoCredit.astro`, #727) : texte d'auteur
 * échappé, « Photo : Wikimedia Commons » sans nom, liens seulement en https,
 * crédit d'institution vers la photo d'origine, texte de 12 px au moins.
 * Exemples fictifs.
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import PhotoCredit from './PhotoCredit.astro';
import type { PhotoCreditView } from '@elupedia/shared';

async function render(credit: PhotoCreditView): Promise<string> {
  const container = await AstroContainer.create();
  return container.renderToString(PhotoCredit, { props: { credit } });
}

describe('PhotoCredit', () => {
  it('affiche l’auteur, la licence et les deux liens d’une photo Commons', async () => {
    const html = await render({
      kind: 'commons',
      author: 'Auteur Fictif',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Exemple.jpg',
    });
    expect(html).toContain('Photo de Auteur Fictif');
    expect(html).toContain(
      'href="https://creativecommons.org/licenses/by-sa/4.0"',
    );
    expect(html).toContain(
      'href="https://commons.wikimedia.org/wiki/File:Exemple.jpg"',
    );
    expect(html).toContain('text-xs');
  });

  it('n’invente pas de nom quand l’auteur manque', async () => {
    const html = await render({
      kind: 'commons',
      author: null,
      license: null,
      licenseUrl: null,
      sourceUrl: null,
    });
    expect(html).toContain('Photo : Wikimedia Commons');
    expect(html).not.toContain('Photo de');
    expect(html).not.toContain('<a ');
  });

  it('échappe un auteur qui contient du HTML', async () => {
    const html = await render({
      kind: 'commons',
      author: '<img src=x onerror="alert(1)">',
      license: null,
      licenseUrl: null,
      sourceUrl: null,
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
  });

  it('n’écrit pas une licence non https en lien', async () => {
    const html = await render({
      kind: 'commons',
      author: null,
      license: 'CC0',
      licenseUrl: null,
      sourceUrl: null,
    });
    expect(html).toContain('CC0');
    expect(html).not.toContain('<a ');
  });

  it('crédite une institution avec un lien vers la photo d’origine', async () => {
    const html = await render({
      kind: 'institution',
      institution: 'Sénat',
      url: 'https://www.senat.fr/senimg/exemple_carre.jpg',
    });
    expect(html).toContain('Photo : Sénat');
    expect(html).toContain(
      'href="https://www.senat.fr/senimg/exemple_carre.jpg"',
    );
    expect(html).toContain("Voir la photo d'origine");
  });
});
