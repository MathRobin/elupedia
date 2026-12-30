/**
 * Tests de published-links.ts : libellés des plateformes,
 * contrôle de l'URL (http/https seulement), regroupement des liens publiés par
 * élu et ordre stable à l'intérieur d'un élu.
 */
import { describe, expect, it } from 'vitest';
import {
  groupPublishedLinks,
  isHttpUrl,
  platformLabel,
  publishedOnSamePlatform,
} from './published-links';

describe('platformLabel', () => {
  it('donne le libellé des plateformes connues', () => {
    expect(platformLabel('instagram')).toBe('Instagram');
    expect(platformLabel('twitter')).toBe('X (Twitter)');
    expect(platformLabel('wikipedia_fr')).toBe('Wikipédia');
  });

  it('retombe sur la valeur brute pour une plateforme inconnue', () => {
    expect(platformLabel('mastodon')).toBe('mastodon');
  });

  it('ne prend pas une clé héritée de l’objet comme libellé', () => {
    expect(platformLabel('constructor')).toBe('constructor');
    expect(platformLabel('toString')).toBe('toString');
  });
});

describe('isHttpUrl', () => {
  it('accepte http et https seulement', () => {
    expect(isHttpUrl('https://example.test/a')).toBe(true);
    expect(isHttpUrl('http://example.test/a')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('mailto:a@example.test')).toBe(false);
    expect(isHttpUrl('pas une url')).toBe(false);
  });
});

describe('groupPublishedLinks', () => {
  it('regroupe les liens par élu, sans perdre les doublons sur un même réseau', () => {
    const grouped = groupPublishedLinks([
      {
        id: 'a',
        officialId: 'o-1',
        platform: 'instagram',
        url: 'https://i.test/2',
      },
      {
        id: 'b',
        officialId: 'o-1',
        platform: 'instagram',
        url: 'https://i.test/1',
      },
      {
        id: 'c',
        officialId: 'o-2',
        platform: 'youtube',
        url: 'https://y.test/x',
      },
    ]);

    expect(grouped.get('o-1')?.map((l) => l.id)).toEqual(['b', 'a']);
    expect(grouped.get('o-2')?.map((l) => l.id)).toEqual(['c']);
    expect(grouped.get('o-3')).toBeUndefined();
  });

  it('trie par plateforme puis URL, indépendamment de l’ordre reçu', () => {
    const grouped = groupPublishedLinks([
      {
        id: '3',
        officialId: 'o-1',
        platform: 'youtube',
        url: 'https://y.test',
      },
      {
        id: '2',
        officialId: 'o-1',
        platform: 'instagram',
        url: 'https://i.test/b',
      },
      {
        id: '1',
        officialId: 'o-1',
        platform: 'instagram',
        url: 'https://i.test/a',
      },
    ]);

    expect(grouped.get('o-1')?.map((l) => l.id)).toEqual(['1', '2', '3']);
  });

  it('renvoie une table vide pour une liste vide', () => {
    expect(groupPublishedLinks([]).size).toBe(0);
  });
});

describe('publishedOnSamePlatform', () => {
  it('ne garde que les liens publiés de la même plateforme', () => {
    const published = [
      { id: 'p-1', platform: 'instagram', url: 'https://instagram.test/a' },
      { id: 'p-2', platform: 'youtube', url: 'https://youtube.test/a' },
      { id: 'p-3', platform: 'instagram', url: 'https://instagram.test/b' },
    ];

    expect(
      publishedOnSamePlatform('instagram', published).map((l) => l.id),
    ).toEqual(['p-1', 'p-3']);
  });

  it('renvoie une liste vide sans lien de même plateforme', () => {
    const published = [
      { id: 'p-2', platform: 'youtube', url: 'https://youtube.test/a' },
    ];

    expect(publishedOnSamePlatform('instagram', published)).toEqual([]);
    expect(publishedOnSamePlatform('instagram', [])).toEqual([]);
  });
});
