/**
 * Tests de lib/person-jsonld.ts (#555) : Person et BreadcrumbList de la fiche
 * élu. Fonctions pures, aucune base.
 */
import { describe, it, expect } from 'vitest';
import {
  buildBreadcrumbJsonLd,
  buildPersonJsonLd,
  omitEmpty,
  sameAsLinks,
  type PersonJsonLdInput,
} from './person-jsonld.js';

const URL_FICHE = 'https://www.elupedia.fr/elus/jean-dupont-1';

function base(overrides: Partial<PersonJsonLdInput> = {}): PersonJsonLdInput {
  return {
    url: URL_FICHE,
    name: 'Jean Dupont',
    firstName: 'Jean',
    lastName: 'Dupont',
    honorificPrefix: 'M.',
    gender: 'Male',
    jobTitle: 'Député',
    description: 'Jean Dupont, Député — circonscription (Paris)',
    image: 'https://photos.example.org/jean.jpg',
    deathYear: null,
    sameAs: [],
    worksFor: { name: 'Assemblée nationale' },
    affiliations: ['Renaissance'],
    memberOf: ['Commission des lois'],
    hasOccupation: [],
    addresses: [],
    ...overrides,
  };
}

/** Vérifie qu'aucune valeur null, undefined ni chaîne vide ne subsiste. */
function assertNoEmptyValues(value: unknown, path = '$'): void {
  if (value === null || value === undefined) {
    throw new Error(`valeur vide en ${path}`);
  }
  if (typeof value === 'string') {
    expect(value.trim(), path).not.toBe('');
    return;
  }
  if (Array.isArray(value)) {
    expect(value.length, path).toBeGreaterThan(0);
    value.forEach((v, i) => assertNoEmptyValues(v, `${path}[${i}]`));
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoEmptyValues(v, `${path}.${k}`);
    }
  }
}

describe('buildPersonJsonLd', () => {
  it('émet les champs de la liste du ticket quand la fiche les a', () => {
    const p = buildPersonJsonLd(
      base({ sameAs: ['https://www.assemblee-nationale.fr/dyn/deputes/PA1'] }),
    );
    expect(p['@type']).toBe('Person');
    expect(p['@id']).toBe(URL_FICHE);
    expect(p.url).toBe(URL_FICHE);
    expect(p.name).toBe('Jean Dupont');
    expect(p.jobTitle).toBe('Député');
    expect(p.image).toEqual({
      '@type': 'ImageObject',
      url: 'https://photos.example.org/jean.jpg',
      contentUrl: 'https://photos.example.org/jean.jpg',
    });
    expect(p.sameAs).toEqual([
      'https://www.assemblee-nationale.fr/dyn/deputes/PA1',
    ]);
    expect(p.affiliation).toEqual({
      '@type': 'Organization',
      name: 'Renaissance',
    });
    expect(p.worksFor).toEqual({
      '@type': 'GovernmentOrganization',
      name: 'Assemblée nationale',
    });
  });

  it('ne produit jamais de null, de chaîne vide ni de tableau vide', () => {
    const p = buildPersonJsonLd(
      base({
        firstName: '',
        honorificPrefix: null,
        gender: null,
        jobTitle: '',
        description: null,
        image: null,
        sameAs: [null, '', '  '],
        worksFor: null,
        affiliations: [],
        memberOf: [],
        hasOccupation: [],
        addresses: [],
      }),
    );
    assertNoEmptyValues(p);
    expect(p).not.toHaveProperty('givenName');
    expect(p).not.toHaveProperty('honorificPrefix');
    expect(p).not.toHaveProperty('gender');
    expect(p).not.toHaveProperty('jobTitle');
    expect(p).not.toHaveProperty('sameAs');
    expect(p).not.toHaveProperty('worksFor');
    expect(p).not.toHaveProperty('affiliation');
    expect(p).not.toHaveProperty('memberOf');
    expect(p).not.toHaveProperty('hasOccupation');
    expect(p).not.toHaveProperty('address');
    expect(p).not.toHaveProperty('image');
    expect(p).not.toHaveProperty('description');
  });

  it('élu sans photo : pas de image', () => {
    const p = buildPersonJsonLd(base({ image: null }));
    expect(p).not.toHaveProperty('image');
  });

  it('une photo qui n’est pas une URL http(s) n’est pas émise', () => {
    const p = buildPersonJsonLd(base({ image: '/photos/relative.jpg' }));
    expect(p).not.toHaveProperty('image');
  });

  it('élu sans groupe ni affiliation : pas de affiliation', () => {
    const p = buildPersonJsonLd(base({ affiliations: [null, ''] }));
    expect(p).not.toHaveProperty('affiliation');
  });

  it('élu sans lien publié : pas de sameAs', () => {
    const p = buildPersonJsonLd(base({ sameAs: [] }));
    expect(p).not.toHaveProperty('sameAs');
  });

  it('sameAs ne garde que les URL http(s), sans doublon', () => {
    const p = buildPersonJsonLd(
      base({
        sameAs: [
          'https://fr.wikipedia.org/wiki/Jean_Dupont',
          'javascript:alert(1)',
          'https://fr.wikipedia.org/wiki/Jean_Dupont',
          'ftp://exemple.org/x',
          'http://www.example.org/moi',
          'pas une url',
        ],
      }),
    );
    expect(p.sameAs).toEqual([
      'https://fr.wikipedia.org/wiki/Jean_Dupont',
      'http://www.example.org/moi',
    ]);
  });

  it('élu décédé : deathDate en année seule, sans date complète', () => {
    const p = buildPersonJsonLd(base({ deathYear: '2019' }));
    expect(p.deathDate).toBe('2019');
    expect(JSON.stringify(p)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('élu vivant : pas de deathDate', () => {
    const p = buildPersonJsonLd(base({ deathYear: null }));
    expect(p).not.toHaveProperty('deathDate');
  });

  it('élu sans mandat public (jobTitle vide) : rien d’ajouté', () => {
    const p = buildPersonJsonLd(
      base({
        jobTitle: '',
        worksFor: null,
        hasOccupation: [],
        affiliations: [],
        memberOf: [],
      }),
    );
    expect(p).not.toHaveProperty('jobTitle');
    expect(p).not.toHaveProperty('worksFor');
    expect(p).not.toHaveProperty('hasOccupation');
    expect(p).not.toHaveProperty('affiliation');
    expect(p).not.toHaveProperty('memberOf');
    assertNoEmptyValues(p);
  });

  it('un seul élément de liste est émis en objet, plusieurs en tableau', () => {
    const un = buildPersonJsonLd(base({ memberOf: ['Commission des lois'] }));
    expect(un.memberOf).toEqual({
      '@type': 'Organization',
      name: 'Commission des lois',
    });
    const deux = buildPersonJsonLd(
      base({ memberOf: ['Commission des lois', 'Commission des finances'] }),
    );
    expect(deux.memberOf).toEqual([
      { '@type': 'Organization', name: 'Commission des lois' },
      { '@type': 'Organization', name: 'Commission des finances' },
    ]);
  });

  it('dédoublonne les affiliations et les commissions', () => {
    const p = buildPersonJsonLd(
      base({
        affiliations: ['Renaissance', 'Renaissance', ' Renaissance '],
        memberOf: ['A', 'A'],
      }),
    );
    expect(p.affiliation).toEqual({
      '@type': 'Organization',
      name: 'Renaissance',
    });
    expect(p.memberOf).toEqual({ '@type': 'Organization', name: 'A' });
  });

  it('occupation : endDate et description omis quand absents', () => {
    const p = buildPersonJsonLd(
      base({
        hasOccupation: [
          {
            roleName: 'Député',
            startDate: '2022-06-21',
            endDate: null,
            description: 'Paris (75)',
          },
          {
            roleName: 'Maire',
            startDate: '2008-03-16',
            endDate: '2014-03-30',
            description: null,
          },
        ],
      }),
    );
    expect(p.hasOccupation).toEqual([
      {
        '@type': 'Role',
        roleName: 'Député',
        startDate: '2022-06-21',
        description: 'Paris (75)',
      },
      {
        '@type': 'Role',
        roleName: 'Maire',
        startDate: '2008-03-16',
        endDate: '2014-03-30',
      },
    ]);
  });

  it('adresses : seules celles qui ont une ville, pays France', () => {
    const p = buildPersonJsonLd(
      base({
        addresses: [
          { street: '1 rue X', city: 'Paris', postalCode: '75001' },
          { street: '2 rue Y', city: null, postalCode: '75002' },
        ],
      }),
    );
    expect(p.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: '1 rue X',
      addressLocality: 'Paris',
      postalCode: '75001',
      addressCountry: 'FR',
    });
  });

  it('ne porte aucune date de naissance ni lieu de naissance', () => {
    const p = buildPersonJsonLd(base({ deathYear: '2019' }));
    expect(p).not.toHaveProperty('birthDate');
    expect(p).not.toHaveProperty('birthPlace');
    expect(JSON.stringify(p)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('worksFor pour un maire : nom de la mairie et nom de la commune en alternateName', () => {
    const p = buildPersonJsonLd(
      base({ worksFor: { name: 'Mairie de Lyon', alternateName: 'Lyon' } }),
    );
    expect(p.worksFor).toEqual({
      '@type': 'GovernmentOrganization',
      name: 'Mairie de Lyon',
      alternateName: 'Lyon',
    });
  });
});

describe('omitEmpty', () => {
  it('retire les valeurs vides en profondeur et supprime un objet qui se vide', () => {
    expect(
      omitEmpty({ a: '', b: { c: null, d: [] }, e: 'ok', f: { g: undefined } }),
    ).toEqual({ e: 'ok' });
  });

  it('garde 0 et false', () => {
    expect(omitEmpty({ n: 0, b: false })).toEqual({ n: 0, b: false });
  });
});

describe('buildBreadcrumbJsonLd', () => {
  const items = [
    { name: 'Accueil', url: 'https://www.elupedia.fr/' },
    { name: 'Élus', url: 'https://www.elupedia.fr/elus' },
    { name: 'Jean Dupont', url: URL_FICHE },
  ];

  it('numérote les positions à partir de 1, URL absolues', () => {
    const b = buildBreadcrumbJsonLd(items);
    expect(b).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Accueil',
          item: 'https://www.elupedia.fr/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Élus',
          item: 'https://www.elupedia.fr/elus',
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: 'Jean Dupont',
          item: URL_FICHE,
        },
      ],
    });
  });

  it('écarte un élément sans nom ou sans URL absolue, sans trou dans les positions', () => {
    const b = buildBreadcrumbJsonLd([
      { name: 'Accueil', url: 'https://www.elupedia.fr/' },
      { name: '  ', url: 'https://www.elupedia.fr/elus' },
      { name: 'Relatif', url: '/relatif' },
      { name: 'Jean Dupont', url: URL_FICHE },
    ]);
    expect(b?.itemListElement).toEqual([
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Accueil',
        item: 'https://www.elupedia.fr/',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Jean Dupont',
        item: URL_FICHE,
      },
    ]);
  });

  it('renvoie null quand il ne reste aucun élément', () => {
    expect(
      buildBreadcrumbJsonLd([{ name: '', url: 'https://www.elupedia.fr/' }]),
    ).toBeNull();
  });
});

describe('sameAsLinks', () => {
  const AN = 'https://www.assemblee-nationale.fr/dyn/deputes/PA793214';
  const WIKI = 'https://fr.wikipedia.org/wiki/Jean_Dupont';

  it('place la fiche officielle en tête, puis les liens publiés', () => {
    expect(
      sameAsLinks(AN, [
        { platform: 'wikipedia_fr', url: WIKI },
        { platform: 'twitter', url: 'https://x.com/jean' },
      ]),
    ).toEqual([AN, WIKI, 'https://x.com/jean']);
  });

  it('exclut official_page, quelle que soit la fiche', () => {
    expect(
      sameAsLinks(AN, [
        { platform: 'official_page', url: 'https://www.mairie-exemple.fr/' },
        { platform: 'personal_website', url: 'https://jean.example.org/' },
      ]),
    ).toEqual([AN, 'https://jean.example.org/']);
  });

  it('ne garde que les URL http(s), sans doublon', () => {
    expect(
      sameAsLinks(AN, [
        { platform: 'wikipedia_fr', url: 'javascript:alert(1)' },
        { platform: 'wikipedia_fr', url: WIKI },
        { platform: 'twitter', url: WIKI },
        { platform: 'youtube', url: '  ' },
        { platform: 'tiktok', url: null },
        { platform: 'facebook', url: 'pas une url' },
      ]),
    ).toEqual([AN, WIKI]);
  });

  it('sans fiche officielle (maire) : seulement les liens publiés', () => {
    expect(
      sameAsLinks(null, [{ platform: 'wikipedia_fr', url: WIKI }]),
    ).toEqual([WIKI]);
  });

  it('aucun lien et aucune fiche : liste vide', () => {
    expect(sameAsLinks(undefined, [])).toEqual([]);
  });

  it('la fiche officielle n’est pas répétée si un lien publié la reprend', () => {
    expect(
      sameAsLinks(AN, [{ platform: 'personal_website', url: AN }]),
    ).toEqual([AN]);
  });
});
