/**
 * Requêtes de lecture sur le référentiel des communes (#642, #643) : résolution
 * d'un slug de page commune, avec suivi des redirections d'anciens slugs.
 *
 * Lecture seule. Le référentiel est écrit par `ingest:communes`.
 *
 * Ordre de résolution (`resolveCommuneSlug`) :
 * 1. slug courant d'une commune (`type = commune`) : `current` ;
 * 2. ancien slug de `commune_slug_redirects` vers une commune : `redirect` ;
 * 3. code INSEE valide d'une commune (`type = commune`) avec un nom qui ne
 *    correspond pas (nom mal écrit, ancien nom sans redirection) : `redirect`
 *    vers le slug courant ;
 * 4. sinon `missing`.
 *
 * Pièges :
 * - Un slug ancien ne renvoie pas la commune elle-même mais `kind: 'redirect'`
 *   avec le slug courant : la page répond 301 vers `communeHref(slug)`.
 * - Le filtre `type = commune` est obligatoire : 584 codes sont à la fois une
 *   commune et une commune déléguée ou associée. Une déléguée n'a pas de page
 *   propre : elle ne doit jamais être résolue ici.
 * - Une commune `is_active = false` (absente du dernier millésime) est
 *   renvoyée telle quelle ; c'est à la page de décider de son affichage.
 * - Seul le code en tête de slug compte pour les étapes 3 et 4 : un nom mal
 *   écrit, en majuscules ou avec accents derrière un code valide donne 301
 *   (`2a004-ajaccio` donne `2A004`). Sans code valide : `missing`.
 *
 * Appelants : packages/site/src/pages/commune/[slug].astro (#643).
 * Tests : communes-queries.test.ts (base factice).
 */
import { and, eq } from 'drizzle-orm';
import type { createDb } from './db.js';
import { communes } from './schema/communes.js';
import { communeSlugRedirects } from './schema/commune-slug-redirects.js';

export type CommuneRow = typeof communes.$inferSelect;

export type CommuneSlugResolution =
  | { kind: 'current'; commune: CommuneRow }
  | { kind: 'redirect'; slug: string; commune: CommuneRow }
  | { kind: 'missing' };

type Db = ReturnType<typeof createDb>;

/** Commune (type `commune`) de ce code INSEE, ou null. */
async function findCommuneByCode(
  db: Db,
  code: string,
): Promise<CommuneRow | null> {
  const [row] = await db
    .select()
    .from(communes)
    .where(and(eq(communes.codeInsee, code), eq(communes.type, 'commune')))
    .limit(1);
  return row ?? null;
}

/**
 * Code INSEE en tête de slug (casse libre, nom non examiné), ou null. Le nom
 * est vérifié ensuite, par la base : un nom mal écrit ne doit pas donner 404.
 */
function leadingCommuneCode(slug: string): string | null {
  const match = /^(?:\d{2}|2[AB])\d{3}(?=-|$)/i.exec(slug);
  return match ? match[0].toUpperCase() : null;
}

/**
 * Résout un slug de page commune : slug courant, ancien slug redirigé, code
 * valide avec nom différent, ou rien. Un slug sans code valide ne touche pas la base.
 */
export async function resolveCommuneSlug(
  db: Db,
  slug: string,
): Promise<CommuneSlugResolution> {
  const code = leadingCommuneCode(slug);
  if (code === null) {
    return { kind: 'missing' };
  }

  const [direct] = await db
    .select()
    .from(communes)
    .where(and(eq(communes.slug, slug), eq(communes.type, 'commune')))
    .limit(1);
  if (direct) {
    return { kind: 'current', commune: direct };
  }

  const [redirect] = await db
    .select({
      communeCode: communeSlugRedirects.communeCode,
      communeType: communeSlugRedirects.communeType,
    })
    .from(communeSlugRedirects)
    .where(eq(communeSlugRedirects.oldSlug, slug))
    .limit(1);
  if (redirect && redirect.communeType === 'commune') {
    const target = await findCommuneByCode(db, redirect.communeCode);
    if (target) {
      return { kind: 'redirect', slug: target.slug, commune: target };
    }
  }

  const byCode = await findCommuneByCode(db, code);
  if (byCode) {
    return { kind: 'redirect', slug: byCode.slug, commune: byCode };
  }

  return { kind: 'missing' };
}
