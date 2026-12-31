/**
 * Équivalence des listes de sitemap sur la vraie base (#728, correctif des
 * sitemaps à froid) : la forme `set` de la presse (sous-requête de saut d'index)
 * doit lister exactement les mêmes fiches que la forme `probe` (`exists` par
 * fiche). Sautée sans `ELUS_EQUIV_DATABASE_URL` (branche Neon de dev, lecture
 * seule : deux `select` et des `except`, aucune écriture).
 *
 * Ne sort que des compteurs : aucun identifiant ni nom d'élu n'est affiché.
 * Durée : environ 40 s sur dev (une passe, mesure de la forme finale) ; délai 10 min.
 * Appelants : aucun (test). Source : lib/sitemap-elus.ts (`primaryFromSql`).
 */
import { describe, it, expect } from 'vitest';
import { sql as sqlTag } from 'drizzle-orm';
import { createDb } from '@elupedia/shared';
import { primaryFromSql } from './sitemap-elus.js';

const equivUrl = process.env.ELUS_EQUIV_DATABASE_URL;

describe.skipIf(!equivUrl)(
  'sitemap : presse en set = presse en probe (dev, #728)',
  () => {
    it("liste les mêmes fiches, à l'écart près de zéro", async () => {
      const probe = sqlTag`select id, family from ${primaryFromSql('probe')}`;
      const set = sqlTag`select id, family from ${primaryFromSql('set')}`;
      const result = await createDb(equivUrl!).execute(sqlTag`
        select
          (select count(*)::int from (${probe}) a) as n_probe,
          (select count(*)::int from (${set}) b) as n_set,
          (select count(*)::int from ((${probe}) except (${set})) x) as only_probe,
          (select count(*)::int from ((${set}) except (${probe})) y) as only_set`);
      const row = result.rows[0] as Record<string, number | string>;
      expect(Number(row.only_probe)).toBe(0);
      expect(Number(row.only_set)).toBe(0);
      expect(Number(row.n_set)).toBe(Number(row.n_probe));
    }, 600_000);
  },
);
