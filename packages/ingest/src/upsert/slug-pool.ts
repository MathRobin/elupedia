/**
 * Attribution des slugs d'élus à la création d'une fiche (#608).
 *
 * Un slug est pris s'il est porté par une fiche (`officials.slug`) OU s'il est
 * un ancien permalien redirigé (`official_slug_redirects.old_slug`, #504). Un
 * ancien slug redirigé ne doit jamais être réattribué à une autre fiche : le
 * 301 de l'ancien lien mènerait à la mauvaise personne (le site sert la fiche
 * existante avant de consulter les redirections).
 *
 * Usage : tous les upserts qui créent une fiche passent par ce module. Ne pas
 * réécrire de `uniqueSlug` local : le test `slug-pool.test.ts` échoue si un
 * fichier d'upsert en définit un.
 *
 * Coût : une lecture de `official_slug_redirects` par `loadRedirectSlugs`
 * (appelée une fois par run), jamais une requête par fiche. Les upserts qui
 * lisent déjà `officials` passent leurs slugs à `loadTakenSlugs` pour ne pas
 * relire la table.
 *
 * Pièges :
 * - `uniqueSlug` modifie le Set passé : il réserve le slug attribué, afin que
 *   deux fiches du même run n'obtiennent pas le même slug.
 * - Aucun slug existant n'est modifié ici : seule l'attribution à la création
 *   change.
 *
 * Appelants : upsert/officials.ts, senators.ts (repli sur ancien slug seul),
 * senat-mandats-2026.ts, membres-assemblee.ts,
 * membres-afe.ts, meps.ts, mayors.ts, conseillers-municipaux.ts,
 * conseillers-dep.ts, conseillers-reg.ts, conseillers-arr.ts,
 * conseillers-epci.ts, conseillers-fde.ts, backfill-mayor-history.ts.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, officialSlugRedirects } from '@elupedia/shared';
import { eq } from 'drizzle-orm';

/** Anciens slugs redirigés (`official_slug_redirects.old_slug`). Une lecture. */
export async function loadRedirectSlugs(
  db: NeonHttpDatabase,
): Promise<string[]> {
  const rows = await db
    .select({ oldSlug: officialSlugRedirects.oldSlug })
    .from(officialSlugRedirects);
  return rows.map((row) => row.oldSlug);
}

/**
 * Ensemble des slugs pris : slugs courants des fiches et anciens slugs
 * redirigés. Fonction pure, sans base.
 */
export function takenSlugSet(
  officialSlugs: Iterable<string | null | undefined>,
  redirectSlugs: Iterable<string>,
): Set<string> {
  const taken = new Set<string>();
  for (const slug of officialSlugs) if (slug) taken.add(slug);
  for (const slug of redirectSlugs) taken.add(slug);
  return taken;
}

/**
 * Ensemble des slugs pris, à partir des slugs déjà lus par l'upsert (évite de
 * relire `officials`) et d'une lecture de `official_slug_redirects`.
 */
export async function loadTakenSlugs(
  db: NeonHttpDatabase,
  officialSlugs: Iterable<string | null | undefined>,
): Promise<Set<string>> {
  return takenSlugSet(officialSlugs, await loadRedirectSlugs(db));
}

/**
 * Retourne `base` s'il est libre, sinon `base-1`, `base-2`… le premier libre.
 * Réserve le slug retourné dans `taken`.
 */
export function uniqueSlug(taken: Set<string>, base: string): string {
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  let suffix = 1;
  while (taken.has(`${base}-${suffix}`)) suffix++;
  const candidate = `${base}-${suffix}`;
  taken.add(candidate);
  return candidate;
}

/**
 * Variante sans ensemble en mémoire, pour une création isolée (eurodéputés :
 * un appel par fiche créée, quelques dizaines par run). Un candidat est pris
 * s'il est porté par une fiche ou figure dans `official_slug_redirects`.
 */
export async function uniqueSlugInDb(
  db: NeonHttpDatabase,
  base: string,
): Promise<string> {
  let candidate = base;
  let suffix = 1;
  for (;;) {
    const onOfficial = await db
      .select({ id: officials.id })
      .from(officials)
      .where(eq(officials.slug, candidate))
      .limit(1);
    if (onOfficial.length === 0) {
      const onRedirect = await db
        .select({ oldSlug: officialSlugRedirects.oldSlug })
        .from(officialSlugRedirects)
        .where(eq(officialSlugRedirects.oldSlug, candidate))
        .limit(1);
      if (onRedirect.length === 0) return candidate;
    }
    candidate = `${base}-${suffix}`;
    suffix++;
  }
}
