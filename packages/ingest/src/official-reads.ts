/**
 * Lectures paginées de `officials` et de `mandates` (#575) utilisées par les
 * scripts de décorations et d'historique des maires. Extraites des mains CLI
 * pour être testées (les mains exécutent `main()` à l'import).
 *
 * Appelants : main-decorations.ts, main-reconcile-decorations.ts,
 * backfill-mayor-history.ts. Chaque lecture passe par `selectAllById`
 * (keyset sur `id`, pages de 20 000) : une requête sans limite dépasse la
 * limite de réponse Neon HTTP (64 MiB) à ~500 000 lignes.
 *
 * Pièges :
 * - Les lectures de fiches sont en ordre d'id croissant : en cas de clé en
 *   double, c'est la fiche d'id le plus petit qui gagne (`putIfAbsent`, règle
 *   dans docs/INGEST.md). Les appelants doivent garder cet ordre.
 * - `readActiveMandateOfficialIds` combine le curseur et `end_date IS NULL`
 *   (`and()`) à partir de la deuxième page.
 */
import { mandates, officials } from '@elupedia/shared';
import { and, gt, isNull } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { selectAllById } from './utils/paged-select.js';

/** Fiches pour la recherche Léonore des décorations : nom, prénom, naissance. */
export function readOfficialsForLookup(db: NeonHttpDatabase) {
  return selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
        birthDate: officials.birthDate,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );
}

/** Fiches pour le rapprochement des maires historiques : nom, prénom, naissance, slug. */
export function readOfficialsForMayorHistory(db: NeonHttpDatabase) {
  return selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
        birthDate: officials.birthDate,
        slug: officials.slug,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );
}

/** Identifiants des fiches ayant au moins un mandat actif (fin non renseignée). */
export async function readActiveMandateOfficialIds(
  db: NeonHttpDatabase,
): Promise<Set<string>> {
  const rows = await selectAllById((afterId, limit) =>
    db
      .select({ id: mandates.id, officialId: mandates.officialId })
      .from(mandates)
      .where(
        afterId === null
          ? isNull(mandates.endDate)
          : and(isNull(mandates.endDate), gt(mandates.id, afterId)),
      )
      .orderBy(mandates.id)
      .limit(limit),
  );
  return new Set(rows.map((r) => r.officialId));
}

/**
 * Fiches pour le rapprochement des candidats municipaux par nom et prénom :
 * id, prénom, nom (pas de naissance dans la source). Appelant :
 * upsert/municipal-elections.ts.
 */
export function readOfficialsForNameMatch(db: NeonHttpDatabase) {
  return selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );
}
