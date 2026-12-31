/**
 * Tests du remplacement du crédit photo quand une ingestion change `photo_url`
 * (#727). Le test vérifie le SQL rendu : la règle « vidé si photo_url change,
 * sinon inchangé » s'exécute dans la même instruction UPDATE. Aucune base.
 * Exemples fictifs.
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  photoCreditResetFor,
  mergedPhotoCredit,
} from './photo-credit-reset.js';

const dialect = new PgDialect();

function render(expr: unknown): { sql: string; params: unknown[] } {
  return dialect.sqlToQuery(expr as never);
}

describe('photoCreditResetFor', () => {
  const reset = photoCreditResetFor(
    'https://www.senat.fr/senimg/exemple_carre.jpg',
  );

  it('couvre les quatre colonnes de crédit', () => {
    expect(Object.keys(reset).sort()).toEqual([
      'photoCreditAuthor',
      'photoCreditLicense',
      'photoCreditLicenseUrl',
      'photoCreditSourceUrl',
    ]);
  });

  it('compare l’ancienne valeur de la ligne à la nouvelle, dans le même SET', () => {
    const q = render(reset.photoCreditAuthor);
    expect(q.sql).toMatch(/"officials"\."photo_url" is distinct from \$1/);
    expect(q.sql).toMatch(
      /case when .* then null else "officials"\."photo_credit_author" end/,
    );
    expect(q.params).toEqual(['https://www.senat.fr/senimg/exemple_carre.jpg']);
  });

  it('vide chaque colonne quand la photo change', () => {
    for (const expr of Object.values(reset)) {
      expect(render(expr).sql).toMatch(/then null/);
    }
  });

  it('une photo supprimée (null) compte aussi comme un changement', () => {
    const q = render(photoCreditResetFor(null).photoCreditLicense);
    expect(q.params).toEqual([null]);
    expect(q.sql).toMatch(/is distinct from \$1/);
  });
});

describe('mergedPhotoCredit (fusion de deux fiches)', () => {
  const CREDIT = {
    photoCreditAuthor: 'Auteur Fictif',
    photoCreditLicense: 'CC BY-SA 4.0',
    photoCreditLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    photoCreditSourceUrl:
      'https://commons.wikimedia.org/wiki/File:Test_fictif.jpg',
  };
  const NO_CREDIT = {
    photoCreditAuthor: null,
    photoCreditLicense: null,
    photoCreditLicenseUrl: null,
    photoCreditSourceUrl: null,
  };

  it('garde la photo et le crédit de la fiche conservée quand elle a une photo', () => {
    const keep = { photoUrl: 'https://keep.example/a.jpg', ...NO_CREDIT };
    const remove = {
      photoUrl: 'https://commons.wikimedia.org/x.jpg',
      ...CREDIT,
    };
    const merged = mergedPhotoCredit(keep, remove);
    expect(merged.photoUrl).toBe('https://keep.example/a.jpg');
    expect(merged).toMatchObject(NO_CREDIT);
  });

  it('reprend la photo et le crédit de la fiche supprimée quand la conservée n’a pas de photo', () => {
    const keep = { photoUrl: null, ...NO_CREDIT };
    const remove = {
      photoUrl: 'https://commons.wikimedia.org/x.jpg',
      ...CREDIT,
    };
    expect(mergedPhotoCredit(keep, remove)).toEqual({
      photoUrl: 'https://commons.wikimedia.org/x.jpg',
      ...CREDIT,
    });
  });

  it('ne fabrique aucun crédit quand aucune des deux fiches n’a de photo', () => {
    const merged = mergedPhotoCredit(
      { photoUrl: null, ...NO_CREDIT },
      { photoUrl: null, ...NO_CREDIT },
    );
    expect(merged).toEqual({ photoUrl: null, ...NO_CREDIT });
  });
});
