/**
 * Tests du crédit photo (#727) : texte brut, adresses https, hôtes, auteur
 * absent. Exemples fictifs uniquement.
 */
import { describe, it, expect } from 'vitest';
import {
  stripHtmlToText,
  isHttpsUrl,
  commonsFileNameFromUrl,
  commonsCreditFromMetadata,
  photoCreditView,
  type PhotoCreditInput,
} from './photo-credit.js';

const EMPTY: PhotoCreditInput = {
  photoUrl: null,
  photoCreditAuthor: null,
  photoCreditLicense: null,
  photoCreditLicenseUrl: null,
  photoCreditSourceUrl: null,
};

describe('stripHtmlToText', () => {
  it('retire les balises et garde le texte', () => {
    expect(
      stripHtmlToText('<a href="https://example.org/u">Jean Exemple</a>'),
    ).toBe('Jean Exemple');
  });

  it('ne laisse aucune balise ni script dans le texte', () => {
    const out = stripHtmlToText(
      '<img src=x onerror=alert(1)>Ada <script>x</script>',
    );
    expect(out).toBe('Ada x');
    expect(out).not.toMatch(/[<>]/);
  });

  it('décode les entités courantes', () => {
    expect(stripHtmlToText('Marie &amp; Paul &#039;B&#039;')).toBe(
      "Marie & Paul 'B'",
    );
  });

  it('réduit les espaces', () => {
    expect(stripHtmlToText('  Léa \n  Exemple  ')).toBe('Léa Exemple');
  });

  it.each([
    '',
    '   ',
    'Unknown',
    'unknown author',
    'Inconnu',
    'No machine-readable author provided. Exemple assumed (based on copyright claims).',
  ])('renvoie null pour « %s »', (raw) => {
    expect(stripHtmlToText(raw)).toBeNull();
  });

  it('renvoie null pour une valeur absente', () => {
    expect(stripHtmlToText(null)).toBeNull();
    expect(stripHtmlToText(undefined)).toBeNull();
  });
});

describe('isHttpsUrl', () => {
  it('accepte une adresse https', () => {
    expect(isHttpsUrl('https://creativecommons.org/licenses/by-sa/4.0')).toBe(
      true,
    );
  });

  it.each([
    'http://example.org/a',
    'javascript:alert(1)',
    'https://user:secret@example.org/',
    'https://example.org/a b',
    'pas une url',
    '',
  ])('refuse « %s »', (raw) => {
    expect(isHttpsUrl(raw)).toBe(false);
  });
});

describe('commonsFileNameFromUrl', () => {
  it('lit le nom du fichier Special:FilePath, décodé, sans paramètre', () => {
    expect(
      commonsFileNameFromUrl(
        'https://commons.wikimedia.org/wiki/Special:FilePath/Portrait%20exemple.jpg?width=400',
      ),
    ).toBe('Portrait exemple.jpg');
  });

  it('accepte le domaine des miniatures', () => {
    expect(
      commonsFileNameFromUrl(
        'https://upload.wikimedia.org/a/b/Fichier_test.png',
      ),
    ).toBe('Fichier_test.png');
  });

  it('renvoie null hors Commons', () => {
    expect(
      commonsFileNameFromUrl('https://www.senat.fr/senimg/x_carre.jpg'),
    ).toBeNull();
  });
});

describe('commonsCreditFromMetadata', () => {
  it('construit le crédit avec la page du fichier', () => {
    expect(
      commonsCreditFromMetadata(
        {
          Artist: { value: '<a href="x">Auteur Fictif</a>' },
          LicenseShortName: { value: 'CC BY-SA 4.0' },
          LicenseUrl: {
            value: 'https://creativecommons.org/licenses/by-sa/4.0',
          },
        },
        'Exemple photo.jpg',
      ),
    ).toEqual({
      author: 'Auteur Fictif',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Exemple_photo.jpg',
    });
  });

  it('garde un auteur absent à null, sans nom déduit', () => {
    const credit = commonsCreditFromMetadata(
      {
        Artist: { value: 'Unknown author' },
        LicenseShortName: { value: 'CC0' },
      },
      'Sans auteur.jpg',
    );
    expect(credit.author).toBeNull();
    expect(credit.license).toBe('CC0');
    expect(credit.licenseUrl).toBeNull();
  });

  it('passe une licence Creative Commons de http à https', () => {
    const credit = commonsCreditFromMetadata(
      {
        LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/3.0' },
      },
      'x.jpg',
    );
    expect(credit.licenseUrl).toBe(
      'https://creativecommons.org/licenses/by-sa/3.0',
    );
  });

  it('refuse une adresse de licence non https', () => {
    const credit = commonsCreditFromMetadata(
      { LicenseUrl: { value: 'http://example.org/licence' } },
      'x.jpg',
    );
    expect(credit.licenseUrl).toBeNull();
  });
});

describe('photoCreditView', () => {
  it('renvoie null sans photo', () => {
    expect(photoCreditView(EMPTY)).toBeNull();
  });

  it('crédite une photo de l’Assemblée nationale au nom de l’institution', () => {
    expect(
      photoCreditView({
        ...EMPTY,
        photoUrl:
          'https://www.assemblee-nationale.fr/dyn/static/tribun/17/photos/carre/1.jpg',
      }),
    ).toEqual({
      kind: 'institution',
      institution: 'Assemblée nationale',
      url: 'https://www.assemblee-nationale.fr/dyn/static/tribun/17/photos/carre/1.jpg',
    });
  });

  it('crédite le Sénat et le Parlement européen', () => {
    expect(
      photoCreditView({
        ...EMPTY,
        photoUrl: 'https://www.senat.fr/senimg/a_b_carre.jpg',
      }),
    ).toMatchObject({ kind: 'institution', institution: 'Sénat' });
    expect(
      photoCreditView({
        ...EMPTY,
        photoUrl: 'https://www.europarl.europa.eu/x/1.jpg',
      }),
    ).toMatchObject({ kind: 'institution', institution: 'Parlement européen' });
  });

  it('affiche une photo Commons sans nom quand l’auteur manque', () => {
    expect(
      photoCreditView({
        ...EMPTY,
        photoUrl:
          'https://commons.wikimedia.org/wiki/Special:FilePath/Test.jpg?width=400',
        photoCreditLicense: 'CC0',
      }),
    ).toEqual({
      kind: 'commons',
      author: null,
      license: 'CC0',
      licenseUrl: null,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
    });
  });

  it('ne garde pas de licence ni de page non https', () => {
    const view = photoCreditView({
      ...EMPTY,
      photoUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Test.jpg',
      photoCreditAuthor: '<b>Auteur</b>',
      photoCreditLicenseUrl: 'http://example.org/l',
      photoCreditSourceUrl: 'javascript:alert(1)',
    });
    expect(view).toMatchObject({
      kind: 'commons',
      author: 'Auteur',
      licenseUrl: null,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
    });
  });

  it('ne crédite pas un hôte inconnu', () => {
    expect(
      photoCreditView({
        ...EMPTY,
        photoUrl: 'https://www.mairie-exemple.fr/photo.jpg',
      }),
    ).toBeNull();
  });

  it('ne crédite pas une photo S3 sans photo_url', () => {
    expect(photoCreditView(EMPTY)).toBeNull();
  });
});
