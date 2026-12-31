/**
 * Tests du remplacement du crédit photo quand une ingestion change `photo_url`
 * (#727). Le test vérifie le SQL rendu : la règle « vidé si photo_url change,
 * sinon inchangé » s'exécute dans la même instruction UPDATE. Aucune base.
 * Exemples fictifs.
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { photoCreditResetFor } from './photo-credit-reset.js';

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
