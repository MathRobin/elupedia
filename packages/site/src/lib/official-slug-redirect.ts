/**
 * Repli 301 des anciens permaliens élus (#504, lot 2).
 *
 * Un slug d'élu corrigé (ex. `frannois-gernigon-1` → `francois-gernigon`)
 * reste dans `official_slug_redirects` avec l'ancien slug. Les pages
 * `elus/[slug]` (index et embed) et `api/og/official/[slug].png` répondent en
 * 301 vers le slug courant (`officials.slug`) quand le slug demandé ne
 * correspond à aucune fiche. `api/oembed` ne redirige pas : il sert la fiche
 * courante directement, puisque ses appelants attendent un 200 JSON/XML.
 *
 * Mécanisme : ces routes sont SSR (`prerender = false`, adaptateur Vercel), la
 * redirection part donc au runtime, pas au build. Le reste du site reste en
 * `output: 'static'` et n'est pas concerné.
 *
 * Boucle impossible : la cible est le slug courant d'une fiche existante, et
 * une fiche existante n'est jamais redirigée (`slugExistsNow`). Un slug présent
 * dans `officials` l'emporte donc sur un alias ancien qui pointerait ailleurs.
 *
 * Résolution groupée (#553) : `resolveCurrentOfficialSlugs` ramène une liste de
 * slugs écrits en dur (ex. `presidentielle-2027.ts`) au slug courant de leur
 * fiche, en deux requêtes au plus quel que soit le nombre de slugs (aucune si
 * la liste est vide). Un slug
 * présent dans `officials` l'emporte ; sinon, l'alias de
 * `official_slug_redirects` donne la fiche. Les liens produits pointent vers
 * le slug courant, pas vers une adresse qui redirige. Pure : `resolveSlugs`.
 *
 * Appelants : pages/elus/[slug]/index.astro, pages/elus/[slug]/embed.astro,
 * pages/api/og/official/[slug].png.ts, pages/api/oembed.ts,
 * pages/elections/presidentielle-2027.astro (via resolveCurrentOfficialSlugs).
 */
import { officials, officialSlugRedirects } from '@elupedia/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { getDb } from './db.js';

type SiteDb = ReturnType<typeof getDb>;

/** Décision pure : faut-il rediriger, et vers quel slug ? */
export function pickRenamedSlug(input: {
  requested: string;
  slugExistsNow: boolean;
  currentSlugOfRedirect: string | null;
}): string | null {
  if (input.slugExistsNow) return null;
  const target = input.currentSlugOfRedirect;
  if (!target) return null;
  if (target === input.requested) return null;
  return target;
}

/**
 * Renvoie le slug courant si `slug` est un ancien permalien, sinon `null`.
 * Cas courant (slug non aliasé) : une seule lecture indexée sur la clé primaire.
 */
export async function resolveRenamedOfficialSlug(
  db: SiteDb,
  slug: string,
): Promise<string | null> {
  const [alias] = await db
    .select({ officialId: officialSlugRedirects.officialId })
    .from(officialSlugRedirects)
    .where(eq(officialSlugRedirects.oldSlug, slug))
    .limit(1);
  if (!alias) return null;

  const [existing] = await db
    .select({ id: officials.id })
    .from(officials)
    .where(eq(officials.slug, slug))
    .limit(1);

  const [current] = await db
    .select({ slug: officials.slug })
    .from(officials)
    .where(and(eq(officials.id, alias.officialId)))
    .limit(1);

  return pickRenamedSlug({
    requested: slug,
    slugExistsNow: Boolean(existing),
    currentSlugOfRedirect: current?.slug ?? null,
  });
}

/**
 * Décision pure pour une liste de slugs demandés (#553) : un slug présent dans
 * `existingSlugs` est gardé tel quel (la fiche existante l'emporte, même si un
 * alias ancien pointe ailleurs) ; sinon le slug courant de l'alias, ou `null`
 * si le slug est inconnu ou si l'alias n'a pas de cible.
 */
export function resolveSlugs(input: {
  requested: readonly string[];
  existingSlugs: ReadonlySet<string>;
  /** Ancien slug → slug courant de la fiche aliasée (ou `null`). */
  aliasTargets: ReadonlyMap<string, string | null>;
}): Map<string, string | null> {
  const resolved = new Map<string, string | null>();
  for (const requested of input.requested) {
    if (input.existingSlugs.has(requested)) {
      resolved.set(requested, requested);
      continue;
    }
    resolved.set(
      requested,
      pickRenamedSlug({
        requested,
        slugExistsNow: false,
        currentSlugOfRedirect: input.aliasTargets.get(requested) ?? null,
      }),
    );
  }
  return resolved;
}

/**
 * Ramène chaque slug demandé à son slug courant (#553). Renvoie une carte
 * `demandé → courant`, `null` pour un slug inconnu. Requêtes : une sur
 * `officials` (slugs présents), une sur l'alias joint à `officials` (slugs
 * absents seulement). Aucune requête si la liste est vide.
 */
export async function resolveCurrentOfficialSlugs(
  db: SiteDb,
  requested: readonly string[],
): Promise<Map<string, string | null>> {
  const unique = [...new Set(requested)];
  if (unique.length === 0) return new Map();

  const presentRows = await db
    .select({ slug: officials.slug })
    .from(officials)
    .where(inArray(officials.slug, unique));
  const existingSlugs = new Set(presentRows.map((r) => r.slug));

  const missing = unique.filter((slug) => !existingSlugs.has(slug));
  const aliasRows =
    missing.length === 0
      ? []
      : await db
          .select({
            oldSlug: officialSlugRedirects.oldSlug,
            currentSlug: officials.slug,
          })
          .from(officialSlugRedirects)
          .innerJoin(
            officials,
            eq(officials.id, officialSlugRedirects.officialId),
          )
          .where(inArray(officialSlugRedirects.oldSlug, missing));

  return resolveSlugs({
    requested: unique,
    existingSlugs,
    aliasTargets: new Map(aliasRows.map((r) => [r.oldSlug, r.currentSlug])),
  });
}
