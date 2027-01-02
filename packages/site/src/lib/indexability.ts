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
 * PostgreSQL les calcule une fois par requête (sous-plan haché).
 *
 * `press_mentions` a les index `press_mentions_official_idx` (official_id seul, #728)
 * et `press_mentions_official_source_idx` (official_id en tête, le composite
 * sert aux autres requêtes). Deux formes, même résultat :
 * - `probe` (défaut) : `exists` corrélé, une sonde d'index par fiche. Suffit pour
 *   une fiche, une page de quelques lignes (annuaire, fiche) ou une page keyset.
 * - `set` : liste des élus ayant une mention, lue par saut d'index (loose index
 *   scan, `pressOfficialIdsSql`) une seule fois par requête, puis `in`. Utile
 *   quand la condition porte sur beaucoup de fiches : bornes des sitemaps et
 *   total de la liste par défaut de `/elus` (#728, mesures dans docs/DOMAINS.md).
 *   Les pages keyset des sitemaps restent en `probe`, plus rapides par page.
 *
 * Les expressions prennent l'expression SQL de l'id de l'élu en paramètre :
 * `officials.id` dans l'annuaire, `o.id` dans la latérale des sitemaps, un
 * paramètre dans la fiche et l'embed.
 *
 * Appelants : lib/annuaire-elus.ts (liste par défaut, indicateur `indexable`),
 * lib/sitemap-elus.ts (fiches listées), pages/elus/[slug]/index.astro et
 * embed.astro (balise robots, via `loadIndexabilityExceptions`), lib/commune-page.ts
 * (lien des noms du conseil, via `loadIndexabilityExceptionsBatch`).
 * Tests : lib/indexability.test.ts (SQL rendu, sans connexion) et lib/fiche-noindex.test.ts.
 */
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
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

/** Forme de la condition presse (voir l'en-tête : `probe` ou `set`). */
export type PressProbe = 'probe' | 'set';

/**
 * Élus ayant au moins une mention de presse, en sous-requête non corrélée.
 * Saut d'index : chaque itération lit le plus petit `official_id` supérieur au
 * précédent sur `press_mentions_official_idx` (migration 0060, #728), sans parcourir la table
 * (2,78 M de lignes sur dev). Sans changement de résultat : la
 * liste est la même que `select official_id from press_mentions`.
 */
export function pressOfficialIdsSql(): SQL {
  return sql`(with recursive press_ids(pid) as (select (select p.official_id from press_mentions p where p.official_id is not null order by p.official_id limit 1) union all select (select p.official_id from press_mentions p where p.official_id > s.pid order by p.official_id limit 1) from press_ids s where s.pid is not null) select pid from press_ids where pid is not null)`;
}

/**
 * Vrai si la fiche a une exception : HATVP, parrainage ou presse. Alias `h*`
 * pour ne pas entrer en collision avec les tables de la requête englobante.
 * `press` choisit la forme de la condition presse (défaut `probe`).
 */
export function indexabilityExceptionSql(
  officialId: SQL,
  press: PressProbe = 'probe',
): SQL {
  const pressCondition =
    press === 'set'
      ? sql`${officialId} in ${pressOfficialIdsSql()}`
      : sql`exists (select 1 from press_mentions hp where hp.official_id = ${officialId})`;
  return sql`(${officialId} in (select hi.official_id from interests hi) or ${officialId} in (select hd.official_id from declaration_snapshots hd) or ${officialId} in (select hs.official_id from sponsorships hs where hs.official_id is not null) or ${pressCondition})`;
}

/**
 * Vrai si la fiche est indexable, en SQL : pas de mandat public, ou un mandat
 * public hors `NON_INDEXABLE_ONLY_TYPES`, ou une exception. Même énoncé que
 * `isIndexableOfficial`.
 */
export function indexableOfficialSql(
  officialId: SQL,
  press: PressProbe = 'probe',
): SQL {
  return sql`(not exists (select 1 from mandates im where im.official_id = ${officialId} and im.erroneous = false) or exists (select 1 from mandates io where io.official_id = ${officialId} and io.erroneous = false and io.type not in (${nonIndexableTypesSql()})) or ${indexabilityExceptionSql(officialId, press)})`;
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

/**
 * Exceptions de plusieurs fiches en une requête (#643 : conseil d'une commune).
 * Même calcul que `loadIndexabilityExceptions`, sans la boucle par élu. Un id
 * absent de la base n'apparaît pas dans la table rendue.
 */
export async function loadIndexabilityExceptionsBatch(
  officialIds: readonly string[],
  db: ReturnType<typeof getDb> = getDb(),
): Promise<Map<string, IndexabilityExceptions>> {
  const result = new Map<string, IndexabilityExceptions>();
  if (officialIds.length === 0) return result;
  const rows = await db
    .select({
      id: officials.id,
      hatvp: sql<boolean>`(${officials.id} in (select hi.official_id from interests hi) or ${officials.id} in (select hd.official_id from declaration_snapshots hd))`,
      sponsorship: sql<boolean>`(${officials.id} in (select hs.official_id from sponsorships hs where hs.official_id is not null))`,
      press: sql<boolean>`exists (select 1 from ${pressMentions} hp where hp.official_id = ${officials.id})`,
    })
    .from(officials)
    .where(inArray(officials.id, [...officialIds]));
  for (const row of rows) {
    result.set(row.id, {
      hatvp: Boolean(row.hatvp),
      sponsorship: Boolean(row.sponsorship),
      press: Boolean(row.press),
    });
  }
  return result;
}
