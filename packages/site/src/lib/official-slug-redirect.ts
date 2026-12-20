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
 * Garde #573 (temporaire) : un ancien permalien vers un élu entièrement masqué
 * ne redirige pas : `resolvesToHiddenOfficial` le dit à la page fiche, qui
 * répond 404 (embed, OG et oEmbed répondent 404 faute de mandat visible).
 *
 * Appelants : pages/elus/[slug]/index.astro, pages/elus/[slug]/embed.astro,
 * pages/api/og/official/[slug].png.ts, pages/api/oembed.ts.
 */
import {
  officials,
  officialSlugRedirects,
  hiddenOfficialCondition,
  publicOfficialCondition,
} from '@elupedia/shared';
import { and, eq } from 'drizzle-orm';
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
 * Décision pure (garde #573) : l'ancien slug mène à une fiche entièrement
 * masquée. Faux si le slug est encore porté par une fiche (il l'emporte).
 */
export function pickHiddenRenamedTarget(input: {
  slugExistsNow: boolean;
  targetHidden: boolean;
}): boolean {
  return !input.slugExistsNow && input.targetHidden;
}

/**
 * Vrai si `slug` est un ancien permalien dont la fiche cible est entièrement
 * masquée par la garde #573. Une requête de plus, uniquement quand la fiche
 * demandée n'existe pas (appel depuis la page fiche, après son 404 direct).
 */
export async function resolvesToHiddenOfficial(
  db: SiteDb,
  slug: string,
): Promise<boolean> {
  const [alias] = await db
    .select({ officialId: officialSlugRedirects.officialId })
    .from(officialSlugRedirects)
    .where(eq(officialSlugRedirects.oldSlug, slug))
    .limit(1);
  if (!alias) return false;

  const [existing] = await db
    .select({ id: officials.id })
    .from(officials)
    .where(eq(officials.slug, slug))
    .limit(1);

  const [targetHidden] = await db
    .select({ id: officials.id })
    .from(officials)
    .where(and(eq(officials.id, alias.officialId), hiddenOfficialCondition()))
    .limit(1);

  return pickHiddenRenamedTarget({
    slugExistsNow: Boolean(existing),
    targetHidden: Boolean(targetHidden),
  });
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

  // Cible masquée (#573) : pas de redirection vers une fiche qui répond 404.
  const [current] = await db
    .select({ slug: officials.slug })
    .from(officials)
    .where(and(eq(officials.id, alias.officialId), publicOfficialCondition()))
    .limit(1);

  return pickRenamedSlug({
    requested: slug,
    slugExistsNow: Boolean(existing),
    currentSlugOfRedirect: current?.slug ?? null,
  });
}
