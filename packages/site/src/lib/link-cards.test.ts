/**
 * Tests de `link-cards.ts` (#505) : contrôle d'URL des cartes de liens,
 * URL abrégée affichée, et tri par libellé où la carte TikTok trouve sa place
 * parmi les autres plateformes et les institutions.
 */
import { describe, it, expect } from 'vitest';
import { isHttpUrl, shortUrl, sortByLabel } from './link-cards.js';

describe('isHttpUrl', () => {
  it('accepte http et https', () => {
    expect(isHttpUrl('https://www.tiktok.com/@elu')).toBe(true);
    expect(isHttpUrl('http://example.org')).toBe(true);
  });

  it('refuse une URL vide, absente, sans schéma ou à schéma non web', () => {
    expect(isHttpUrl('')).toBe(false);
    expect(isHttpUrl('   ')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
    expect(isHttpUrl('tiktok.com/@elu')).toBe(false);
    expect(isHttpUrl('pas une url')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('mailto:a@b.fr')).toBe(false);
  });
});

describe('shortUrl', () => {
  it('retire le schéma, « www. » et les barres finales', () => {
    expect(shortUrl('https://www.tiktok.com/@elu/')).toBe('tiktok.com/@elu');
    expect(shortUrl('http://example.org///')).toBe('example.org');
    expect(shortUrl('https://fr.wikipedia.org/wiki/Elu')).toBe(
      'fr.wikipedia.org/wiki/Elu',
    );
  });
});

describe('sortByLabel', () => {
  it('place TikTok parmi les autres cartes en ordre français', () => {
    const labels = [
      'Wikipédia',
      'X (Twitter)',
      'TikTok',
      'Sénat',
      'Facebook',
      'Assemblée nationale',
      'Instagram',
    ].map((label) => ({ label }));
    expect(sortByLabel(labels).map((c) => c.label)).toEqual([
      'Assemblée nationale',
      'Facebook',
      'Instagram',
      'Sénat',
      'TikTok',
      'Wikipédia',
      'X (Twitter)',
    ]);
  });

  it('ne modifie pas la liste reçue et accepte une liste vide (fiche sans lien)', () => {
    const input = [{ label: 'Wikipédia' }, { label: 'Facebook' }];
    sortByLabel(input);
    expect(input[0].label).toBe('Wikipédia');
    expect(sortByLabel([])).toEqual([]);
  });
});
