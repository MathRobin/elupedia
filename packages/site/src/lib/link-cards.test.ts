/**
 * Tests de `link-cards.ts` (#505, #534) : contrôle d'URL des cartes de liens,
 * URL abrégée affichée, tri par libellé où la carte TikTok trouve sa place
 * parmi les autres plateformes et les institutions, et règle `official_page`
 * (carte « Site web » hors maires, carte « Mairie » pour un maire, sans doublon).
 */
import { describe, it, expect } from 'vitest';
import {
  isHttpUrl,
  mairieLink,
  selectCardLinks,
  shortUrl,
  sortByLabel,
} from './link-cards.js';

const CARD_PLATFORMS = new Set([
  'facebook',
  'twitter',
  'instagram',
  'linkedin',
  'personal_website',
  'wikipedia_fr',
  'youtube',
  'tiktok',
  'official_page',
]);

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

  it('place la carte « Site web » entre « Sénat » et « TikTok » (#534)', () => {
    const labels = [
      'Wikipédia',
      'Site web',
      'Sénat',
      'Site personnel',
      'TikTok',
      'Mairie',
    ].map((label) => ({ label }));
    expect(sortByLabel(labels).map((c) => c.label)).toEqual([
      'Mairie',
      'Sénat',
      'Site personnel',
      'Site web',
      'TikTok',
      'Wikipédia',
    ]);
  });

  it('ne modifie pas la liste reçue et accepte une liste vide (fiche sans lien)', () => {
    const input = [{ label: 'Wikipédia' }, { label: 'Facebook' }];
    sortByLabel(input);
    expect(input[0].label).toBe('Wikipédia');
    expect(sortByLabel([])).toEqual([]);
  });
});

describe('mairieLink (#534)', () => {
  const links = [
    { platform: 'official_page', url: 'https://www.mairie-exemple.fr/' },
    { platform: 'official_page', url: 'https://autre.exemple.fr' },
  ];

  it('renvoie le premier lien official_page http(s) pour un maire', () => {
    expect(mairieLink(links, true)).toEqual(links[0]);
  });

  it('ne renvoie rien hors maire, même avec un official_page valide', () => {
    expect(mairieLink(links, false)).toBeNull();
  });

  it('ignore un official_page sans URL http(s) et une liste sans official_page', () => {
    expect(
      mairieLink([{ platform: 'official_page', url: 'pas une url' }], true),
    ).toBeNull();
    expect(
      mairieLink(
        [{ platform: 'wikipedia_fr', url: 'https://fr.wikipedia.org/wiki/X' }],
        true,
      ),
    ).toBeNull();
  });
});

describe('selectCardLinks (#534)', () => {
  it('fait d’official_page une carte « Site web » hors maire', () => {
    const links = [
      { platform: 'official_page', url: 'https://www.commune-exemple.fr/' },
    ];
    expect(selectCardLinks(links, CARD_PLATFORMS, false)).toEqual(links);
  });

  it('exclut official_page pour un maire (porté par la carte « Mairie »)', () => {
    const links = [
      { platform: 'official_page', url: 'https://www.mairie-exemple.fr/' },
      { platform: 'wikipedia_fr', url: 'https://fr.wikipedia.org/wiki/Elu' },
    ];
    expect(
      selectCardLinks(links, CARD_PLATFORMS, true).map((l) => l.platform),
    ).toEqual(['wikipedia_fr']);
  });

  it('ne produit pas de carte pour une URL official_page vide ou non http(s)', () => {
    const links = [
      { platform: 'official_page', url: '' },
      { platform: 'official_page', url: 'javascript:alert(1)' },
    ];
    expect(selectCardLinks(links, CARD_PLATFORMS, false)).toEqual([]);
  });

  it('laisse de côté les plateformes absentes du jeu de cartes (madada)', () => {
    const links = [{ platform: 'madada', url: 'https://madada.fr/commune' }];
    expect(selectCardLinks(links, CARD_PLATFORMS, false)).toEqual([]);
  });
});

describe('caractères spéciaux dans une URL (#534, injection HTML)', () => {
  // Une URL de la base ne doit jamais être interprétée comme du HTML : la page
  // la rend en texte (échappé par Astro). Ces tests fixent ce que la lib renvoie.
  const hostile = [
    'https://exemple.fr/<img src=x onerror=alert(1)>',
    'https://exemple.fr/?q="x"&y=\'z\'',
    'https://exemple.fr/a&b<c>',
  ];

  it('accepte ces URL (schéma http(s)) sans les modifier', () => {
    for (const u of hostile) expect(isHttpUrl(u)).toBe(true);
  });

  it('garde les caractères < > " \' & comme texte brut dans l’URL abrégée', () => {
    expect(shortUrl(hostile[0])).toBe(
      'exemple.fr/<img src=x onerror=alert(1)>',
    );
    expect(shortUrl(hostile[1])).toBe('exemple.fr/?q="x"&y=\'z\'');
    expect(shortUrl(hostile[2])).toBe('exemple.fr/a&b<c>');
  });
});
