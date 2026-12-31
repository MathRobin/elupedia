/**
 * Indexabilité d'une fiche élu côté site (#728) : traduction SQL de la règle
 * `isIndexableOfficial` de @elupedia/shared (énoncé en tête de `mandate-labels.ts`)
 * et lecture des exceptions d'une fiche (HATVP, parrainage, presse).
 *
 * Rien n'est stocké : la règle est relue à chaque requête, donc une nouvelle
 * déclaration ou un premier article de presse change l'état sans intervention.
 *
 * Forme des sous-requêtes : les tables `interests`, `declaration_snapshots` et
 * `sponsorships` n'ont pas d'index sur `official_id` (sans migration, décision
 * de #728). Elles sont donc lues en `in (select official_id …)`, non corrélées :
 * PostgreSQL les calcule une fois par requête (sous-plan haché). `press_mentions`
 * a l'index `press_mentions_official_source_idx` (official_id en tête) : elle est
 * lue en `exists` corrélé, une sonde d'index par fiche.
 *
 * Les expressions prennent l'expression SQL de l'id de l'élu en paramètre :
 * `officials.id` dans l'annuaire, `o.id` dans la latérale des sitemaps, un
 * paramètre dans la fiche et l'embed.
 *
 * Appelants : lib/annuaire-elus.ts (liste par défaut, indicateur `indexable`),
 * lib/sitemap-elus.ts (fiches listées), pages/elus/[slug]/index.astro et
 * embed.astro (balise robots, via `loadIndexabilityExceptions`).
 * Tests : lib/indexability.test.ts (SQL rendu, sans connexion) et lib/fiche-noindex.test.ts.
 */
import { eq, sql, type SQL } from 'drizzle-orm';
import {
  NON_INDEXABLE_ONLY_TYPES,
  NO_INDEXABILITY_EXCEPTIONS,
  officials,
  pressMentions,
  type IndexabilityExceptions,
} from '@elupedia/shared';
import { getDb } from './db.js';

/** Liste des types non indexables seuls, en paramètres SQL (dérivée de la constante). */
export function nonIndexableTypesSql(): SQL {
  return sql.join(
    NON_INDEXABLE_ONLY_TYPES.map((type) => sql`${type}`),
    sql`, `,
  );
}

/**
 * Vrai si la fiche a une exception : HATVP, parrainage ou presse. Alias `h*`
 * pour ne pas entrer en collision avec les tables de la requête englobante.
 */
export function indexabilityExceptionSql(officialId: SQL): SQL {
  return sql`(${officialId} in (select hi.official_id from interests hi) or ${officialId} in (select hd.official_id from declaration_snapshots hd) or ${officialId} in (select hs.official_id from sponsorships hs where hs.official_id is not null) or exists (select 1 from press_mentions hp where hp.official_id = ${officialId}))`;
}

/**
 * Vrai si la fiche est indexable, en SQL : pas de mandat public, ou un mandat
 * public hors `NON_INDEXABLE_ONLY_TYPES`, ou une exception. Même énoncé que
 * `isIndexableOfficial`.
 */
export function indexableOfficialSql(officialId: SQL): SQL {
  return sql`(not exists (select 1 from mandates im where im.official_id = ${officialId} and im.erroneous = false) or exists (select 1 from mandates io where io.official_id = ${officialId} and io.erroneous = false and io.type not in (${nonIndexableTypesSql()})) or ${indexabilityExceptionSql(officialId)})`;
}

/**
 * Exceptions d'une fiche, lues en une requête. Un élu inconnu (ou sans
 * exception) donne toutes les exceptions à faux.
 */
export async function loadIndexabilityExceptions(
  officialId: string,
  db: ReturnType<typeof getDb> = getDb(),
): Promise<IndexabilityExceptions> {
  const id = sql`${officialId}::uuid`;
  const [row] = await db
    .select({
      hatvp: sql<boolean>`(${id} in (select hi.official_id from interests hi) or ${id} in (select hd.official_id from declaration_snapshots hd))`,
      sponsorship: sql<boolean>`(${id} in (select hs.official_id from sponsorships hs where hs.official_id is not null))`,
      press: sql<boolean>`exists (select 1 from ${pressMentions} hp where hp.official_id = ${id})`,
    })
    .from(officials)
    .where(eq(officials.id, officialId))
    .limit(1);
  if (!row) return NO_INDEXABILITY_EXCEPTIONS;
  return {
    hatvp: Boolean(row.hatvp),
    sponsorship: Boolean(row.sponsorship),
    press: Boolean(row.press),
  };
}
