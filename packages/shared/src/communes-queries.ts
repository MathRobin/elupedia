/**
 * Requêtes de lecture sur le référentiel des communes (#642) : résolution
 * d'un slug de page commune, avec suivi des redirections d'anciens slugs.
 *
 * Lecture seule. Le référentiel est écrit par `ingest:communes`.
 *
 * Pièges :
 * - Un slug ancien ne renvoie pas la commune elle-même mais `kind: 'redirect'`
 *   avec le slug courant : la page répond 301 vers `communeHref(slug)`.
 * - Une commune `is_active = false` (absente du dernier millésime) est
 *   renvoyée telle quelle ; c'est à la page de décider de son affichage.
 *
 * Appelants : pages commune du site (à venir, #642 lot 2 et #643).
 */
import { eq } from 'drizzle-orm';
import type { createDb } from './db.js';
import { communes } from './schema/communes.js';
import { communeSlugRedirects } from './schema/commune-slug-redirects.js';
import { parseCommuneSlug } from './communes.js';

export type CommuneRow = typeof communes.$inferSelect;

export type CommuneSlugResolution =
  | { kind: 'current'; commune: CommuneRow }
  | { kind: 'redirect'; slug: string; commune: CommuneRow }
  | { kind: 'missing' };

type Db = ReturnType<typeof createDb>;

/**
 * Résout un slug de page commune : slug courant, ancien slug redirigé, ou
 * rien. Un slug mal formé ne touche pas la base.
 */
export async function resolveCommuneSlug(
  db: Db,
  slug: string,
): Promise<CommuneSlugResolution> {
  if (parseCommuneSlug(slug) === null) {
    return { kind: 'missing' };
  }

  const [direct] = await db
    .select()
    .from(communes)
    .where(eq(communes.slug, slug))
    .limit(1);
  if (direct) {
    return { kind: 'current', commune: direct };
  }

  const [redirect] = await db
    .select({ communeCode: communeSlugRedirects.communeCode })
    .from(communeSlugRedirects)
    .where(eq(communeSlugRedirects.oldSlug, slug))
    .limit(1);
  if (!redirect) {
    return { kind: 'missing' };
  }

  const [target] = await db
    .select()
    .from(communes)
    .where(eq(communes.codeInsee, redirect.communeCode))
    .limit(1);
  if (!target) {
    return { kind: 'missing' };
  }
  return { kind: 'redirect', slug: target.slug, commune: target };
}
