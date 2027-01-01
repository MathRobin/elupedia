/**
 * Correction one-shot des `officials.slug` mal formés (#504, lot 2).
 *
 * Le backfill SQL initial (migration 0015, « Slugs populated in DB via SQL »)
 * a translittéré « ç » en « nn » (126 fiches), « ñ » en « y » et « À » en « n »
 * (2 fiches), et laissé quelques tirets finaux (parenthèses dans un nom). Le
 * générateur actuel (`slugify` des upserts AN et Sénat) produit le bon slug ;
 * ces slugs publiés ne sont jamais réécrits par l'ingestion (`existing.slug ??
 * computed`), d'où ce script.
 *
 * Périmètre : une fiche est corrigée si son slug de base (sans suffixe `-N`)
 * diffère de `officialSlug(prénom, nom)`, que la cible est libre, et qu'elle
 * ne figure pas dans CASES_A_TRANCHER. Les autres écarts sont listés « à
 * trancher » et ne sont jamais écrits. Les suffixes orphelins (`-N` sans
 * porteur du slug de base) relèvent de official-slug-suffix.ts (#553, mode
 * `--suffixes`) et ne sont pas traités ici.
 *
 * Cible libre = ni porté par une fiche (`officials.slug`), ni ancien slug
 * redirigé (`official_slug_redirects.old_slug`, #608). Une cible redirigée n'est
 * jamais attribuée à une autre fiche : le 301 de l'ancien lien mènerait à la
 * mauvaise personne. Elle est donc listée « à trancher », même si aucune fiche
 * ne la porte aujourd'hui. Le runner (run-official-slug-repair.ts) lit les
 * redirections et les passe à `planSlugRepairs`.
 *
 * Garde-fous, journal et boucle d'écriture : official-slug-apply.ts (#553, les
 * mêmes pour les deux périmètres). Écriture : pour chaque fiche, un `batch` Neon (transaction HTTP) insère
 * l'ancien slug dans `official_slug_redirects` puis met à jour `officials.slug`.
 * Si la fiche a changé entre la lecture et l'écriture, le `where` ne touche
 * aucune ligne mais l'insertion de l'alias reste validée : un alias orphelin est
 * alors possible (sans effet sur le repli, qui exige une fiche existante). La
 * relance est sans effet : une fiche corrigée n'est plus un écart.
 *
 * Garde (#608) : une fiche dont le slug courant figure déjà dans
 * `official_slug_redirects` n'est pas corrigée (l'insertion de l'alias
 * violerait la clé primaire et arrêterait le run). Elle est listée « à
 * trancher » avec ce motif.
 *
 * Pièges :
 * - `officialSlug` est une copie de la fonction privée `slugify` de
 *   `sources/assemblee-nationale.ts` et de `sources/senat.ts`. Les deux doivent
 *   rester identiques : le test `official-slug-repair.test.ts` le vérifie sur des
 *   cas représentatifs, mais pas sur les sources elles-mêmes.
 * - Le suffixe `-N` est retiré du nouveau slug quand la base est libre (règle
 *   des upserts : suffixe seulement en cas de collision).
 *
 * Appelants : main-official-slug-repair.ts (CLI `ingest:official-slugs`).
 */
import { and, eq } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, officialSlugRedirects } from '@elupedia/shared';

/**
 * Fiches exclues de l'écriture, avec le motif. Ces cas attendent une décision
 * de Mathieu (ticket #504) : ancien nom dans le slug, ou parenthèse dans
 * `last_name`. Les 12 conflits (cible déjà occupée) sont détectés
 * automatiquement, pas listés ici.
 */
export const CASES_A_TRANCHER: Readonly<Record<string, string>> = {
  '04622e3d-2013-4e26-9d12-1306b4f6b9b4':
    'slug contient un nom de famille absent du nom en base (à confirmer)',
  '26727dee-adb1-4e01-a8a2-30805da99aa8':
    'slug contient un nom de famille absent du nom en base (à confirmer)',
  '2848f0cc-10ad-4c00-bbd3-e431707733eb':
    'parenthèse dans last_name (le nom contient le département)',
  '133acf0f-d100-4b1f-86a9-34c6919583c5':
    'parenthèse dans last_name (le nom contient le département)',
};

export interface OfficialSlugRow {
  id: string;
  firstName: string;
  lastName: string;
  slug: string | null;
}

export interface SlugFix {
  id: string;
  oldSlug: string;
  newSlug: string;
}

export interface SlugToDecide {
  id: string;
  slug: string;
  expected: string;
  reason: string;
}

export interface SlugRepairPlan {
  fixes: SlugFix[];
  toDecide: SlugToDecide[];
  /** Fiches dont le slug de base est déjà conforme. */
  alreadyOk: number;
}

/** Même règle que `slugify` des sources AN et Sénat : prénom-nom, ASCII, tirets. */
export function officialSlug(firstName: string, lastName: string): string {
  return `${firstName}-${lastName}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Retire le suffixe de collision `-N` d'un slug. */
export function baseSlug(slug: string): string {
  return slug.replace(/-\d+$/, '');
}

/**
 * Calcule les corrections et les cas à trancher, sans rien écrire.
 * `rows` doit contenir toutes les fiches (pour détecter les cibles occupées).
 */
export function planSlugRepairs(
  rows: readonly OfficialSlugRow[],
  redirectOldSlugs: ReadonlySet<string>,
): SlugRepairPlan {
  const slugOwner = new Map<string, string>();
  for (const row of rows) {
    if (row.slug) slugOwner.set(row.slug, row.id);
  }

  const fixes: SlugFix[] = [];
  const toDecide: SlugToDecide[] = [];
  const claimedTargets = new Map<string, string>();
  let alreadyOk = 0;

  for (const row of rows) {
    if (!row.slug) continue;
    const expected = officialSlug(row.firstName, row.lastName);
    if (baseSlug(row.slug) === expected) {
      alreadyOk++;
      continue;
    }
    const decide = (reason: string) =>
      toDecide.push({ id: row.id, slug: row.slug!, expected, reason });

    // #608 (garde) : le slug courant figure déjà parmi les anciens slugs. La
    // correction insérerait cet ancien slug une seconde fois (clé primaire de
    // `official_slug_redirects`) et le run s'arrêterait. Rien n'est planifié.
    if (redirectOldSlugs.has(row.slug)) {
      decide(
        'slug courant déjà présent dans official_slug_redirects (ancien slug redirigé) : la correction violerait la clé primaire',
      );
      continue;
    }
    if (!expected) {
      decide('nom vide après normalisation');
      continue;
    }
    if (CASES_A_TRANCHER[row.id]) {
      decide(CASES_A_TRANCHER[row.id]);
      continue;
    }
    const owner = slugOwner.get(expected);
    if (owner && owner !== row.id) {
      decide(`cible déjà portée par la fiche ${owner}`);
      continue;
    }
    if (redirectOldSlugs.has(expected)) {
      decide('cible déjà utilisée comme ancien slug (official_slug_redirects)');
      continue;
    }
    const claimed = claimedTargets.get(expected);
    if (claimed) {
      decide(`cible réclamée aussi par la fiche ${claimed}`);
      continue;
    }
    claimedTargets.set(expected, row.id);
    fixes.push({ id: row.id, oldSlug: row.slug, newSlug: expected });
  }

  fixes.sort((a, b) => a.oldSlug.localeCompare(b.oldSlug));
  toDecide.sort((a, b) => a.slug.localeCompare(b.slug));
  return { fixes, toDecide, alreadyOk };
}

/**
 * Pour une correction : insère l'ancien slug dans la table d'alias puis met à
 * jour la fiche, dans un seul `batch` (transaction HTTP Neon). Le `where` sur
 * l'ancien slug protège contre une modification concurrente de la fiche.
 */
export async function applySlugFix(
  db: NeonHttpDatabase,
  fix: SlugFix,
): Promise<void> {
  await db.batch([
    db.insert(officialSlugRedirects).values({
      oldSlug: fix.oldSlug,
      officialId: fix.id,
    }),
    db
      .update(officials)
      .set({ slug: fix.newSlug, updatedAt: new Date() })
      .where(and(eq(officials.id, fix.id), eq(officials.slug, fix.oldSlug))),
  ]);
}
