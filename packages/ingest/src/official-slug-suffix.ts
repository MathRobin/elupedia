/**
 * Correction des slugs élus à suffixe orphelin (#553, lot de #504).
 *
 * Une fiche porte un slug `base-N` (`-1`, `-2`…) alors que le slug de base
 * `base` n'est porté par aucune fiche : le suffixe a survécu à son homonyme
 * (fiche fusionnée, supprimée ou renommée). Le suffixe est retiré quand la
 * base est libre, pour que `/elus/<base>` mène à la fiche et que
 * `/elus/<base>-N` réponde en 301 (`official_slug_redirects`).
 *
 * Règles (une fiche n'est corrigée que si toutes sont vraies) :
 * 1. le slug est `base-N` ;
 * 2. `base` n'est porté par aucune fiche (`officials.slug`) ;
 * 3. `base` ne figure pas dans `official_slug_redirects` (un ancien slug déjà
 *    redirigé ne doit pas être réattribué : un vieux lien irait à la mauvaise
 *    fiche) ; `base-N` non plus (clé primaire de la table d'alias) ;
 * 4. `base` est exactement `officialSlug(prénom, nom)` : un suffixe numérique
 *    n'est pas forcément un suffixe d'homonymie (ex. partie du nom) ;
 * 5. un seul candidat pour cette base : deux fiches `x-1` et `x-2` sont des
 *    homonymes, aucune ne reçoit arbitrairement le slug nu (catégorie
 *    « ambigu », rien n'est écrit).
 *
 * Catégories écartées (listées, jamais écrites) : `homonymes` (base prise,
 * suffixe légitime), `dejaRedirige`, `ambigu`, `nonTranche` (base ≠ slug
 * attendu : écart de nom ou de translittération, relève du lot #504).
 *
 * Écriture : `applySlugFix` de official-slug-repair.ts (un batch par fiche :
 * alias de l'ancien slug puis mise à jour de `officials.slug`). Idempotent : une
 * fiche corrigée ne porte plus de suffixe.
 *
 * Risque connu, non traité ici : les upserts (`upsert/officials.ts`,
 * `meps.ts`, `mayors.ts`…) ne tiennent pas compte de `official_slug_redirects`
 * pour allouer un slug. Une future homonyme de `base` recevra `base-1`, libre
 * après correction, et l'ancien lien `base-1` mènera à elle. Voir docs/INGEST.md.
 *
 * Appelants : run-official-slug-suffix.ts (CLI `ingest:official-slugs --suffixes`).
 */
import { createHash } from 'node:crypto';
import { officialSlug, type OfficialSlugRow } from './official-slug-repair.js';

const SUFFIX_RE = /^(.+)-(\d+)$/;

export type SuffixSkipCategory =
  'homonymes' | 'dejaRedirige' | 'ambigu' | 'nonTranche';

export interface SuffixFix {
  id: string;
  oldSlug: string;
  newSlug: string;
  /** Type de mandat principal, renseigné par le run (null si aucun mandat). */
  principalType?: string | null;
}

export interface SuffixSkipped {
  id: string;
  slug: string;
  category: SuffixSkipCategory;
  reason: string;
}

export interface SuffixRepairPlan {
  fixes: SuffixFix[];
  skipped: SuffixSkipped[];
  /** Fiches sans suffixe numérique (rien à faire ici). */
  alreadyOk: number;
  /** Fiches dont le slug se termine par `-N`. */
  withSuffix: number;
}

/**
 * Calcule les corrections sans rien écrire. `rows` contient toutes les fiches
 * (pour détecter les bases prises) ; `redirectOldSlugs` tous les `old_slug` de
 * `official_slug_redirects`.
 */
export function planSuffixRepairs(
  rows: readonly OfficialSlugRow[],
  redirectOldSlugs: ReadonlySet<string>,
): SuffixRepairPlan {
  const slugOwner = new Map<string, string>();
  for (const row of rows) {
    if (row.slug) slugOwner.set(row.slug, row.id);
  }

  const fixes: SuffixFix[] = [];
  const skipped: SuffixSkipped[] = [];
  const groups = new Map<string, OfficialSlugRow[]>();
  let alreadyOk = 0;
  let withSuffix = 0;

  for (const row of rows) {
    if (!row.slug) continue;
    const match = SUFFIX_RE.exec(row.slug);
    if (!match) {
      alreadyOk++;
      continue;
    }
    withSuffix++;
    const base = match[1];
    const skip = (category: SuffixSkipCategory, reason: string) =>
      skipped.push({ id: row.id, slug: row.slug!, category, reason });

    if (redirectOldSlugs.has(row.slug)) {
      skip(
        'dejaRedirige',
        'ancien slug déjà présent dans official_slug_redirects',
      );
      continue;
    }
    const owner = slugOwner.get(base);
    if (owner) {
      skip('homonymes', `base portée par la fiche ${owner}`);
      continue;
    }
    if (redirectOldSlugs.has(base)) {
      skip('dejaRedirige', 'base déjà utilisée comme ancien slug');
      continue;
    }
    const group = groups.get(base) ?? [];
    group.push(row);
    groups.set(base, group);
  }

  for (const [base, members] of groups) {
    if (members.length > 1) {
      for (const row of members) {
        skipped.push({
          id: row.id,
          slug: row.slug!,
          category: 'ambigu',
          reason: `${members.length} fiches suffixées sur la base ${base}`,
        });
      }
      continue;
    }
    const row = members[0];
    const expected = officialSlug(row.firstName, row.lastName);
    if (!expected || expected !== base) {
      skipped.push({
        id: row.id,
        slug: row.slug!,
        category: 'nonTranche',
        reason: `base ${base} différente du slug attendu ${expected || '(vide)'}`,
      });
      continue;
    }
    fixes.push({ id: row.id, oldSlug: row.slug!, newSlug: base });
  }

  fixes.sort((a, b) =>
    a.oldSlug < b.oldSlug ? -1 : a.oldSlug > b.oldSlug ? 1 : 0,
  );
  skipped.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return { fixes, skipped, alreadyOk, withSuffix };
}

export interface MandateSummary {
  type: string;
  startDate: string;
  endDate: string | null;
}

/**
 * Type de mandat principal : le mandat en cours le plus récent, sinon le plus
 * récent. Sert à la liste relue par Mathieu, pas à la décision d'écriture.
 */
export function pickPrincipalType(
  mandates: readonly MandateSummary[],
): string | null {
  if (mandates.length === 0) return null;
  const sorted = [...mandates].sort((a, b) => {
    const aOpen = a.endDate === null ? 1 : 0;
    const bOpen = b.endDate === null ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;
    return b.startDate.localeCompare(a.startDate);
  });
  return sorted[0].type;
}

/** Tri par points de code (indépendant de la locale et de l'environnement). */
function byCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Empreinte d'un plan : sha256 de la liste triée « ancien TAB nouveau ». Le
 * dry-run l'affiche ; `--apply --expect-hash` exige qu'elle soit identique au
 * plan recalculé, donc que la liste appliquée soit celle relue.
 */
export function planHash(
  fixes: readonly { oldSlug: string; newSlug: string }[],
): string {
  const lines = fixes
    .map((f) => `${f.oldSlug}\t${f.newSlug}`)
    .sort(byCodePoint);
  return createHash('sha256')
    .update(lines.join('\n') + '\n')
    .digest('hex');
}
