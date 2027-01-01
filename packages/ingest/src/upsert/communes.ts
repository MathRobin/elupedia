/**
 * Écriture du référentiel `communes` et des redirections de slugs (#642).
 * Appelé par `run-communes.ts`.
 *
 * Tables écrites : `communes`, `commune_slug_redirects`. Pas de `data_provenance`
 * (37 000 lignes) : la provenance est portée par les colonnes source, source_url,
 * licence et fetched_at de chaque ligne.
 *
 * Clé de rapprochement : (`code_insee`, `type`). Une commune déléguée peut
 * garder le code de sa commune nouvelle : le code seul ne suffit pas.
 * Idempotent : `planCommuneChanges` ne prévoit d'écriture que pour une ligne
 * absente, dont le contenu a changé (millésime compris) ou qui était inactive.
 * Une seconde exécution sur le même millésime ne touche donc rien.
 *
 * Règles :
 * - Changement de nom (donc de slug) d'une commune : l'ancien slug part dans
 *   `commune_slug_redirects` vers la ligne (code, type), puis la ligne reçoit
 *   le nouveau slug. Les déléguées, associées et arrondissements n'ont pas de
 *   page : pas de redirection pour eux.
 * - Ligne absente du millésime : `is_active = false`, jamais de suppression.
 * - Ordre d'écriture : les communes avant leurs démembrements.
 * - Pas de transaction (client HTTP Neon) : les redirections sont écrites avant
 *   les lignes, et un rerun reprend proprement.
 */
import { and, eq, or, sql } from 'drizzle-orm';
import {
  buildCommuneSlug,
  communes,
  communeSlugRedirects,
  type CommuneType,
  type createDb,
} from '@elupedia/shared';
import type { CogCommune } from '../sources/insee-cog.js';

type Db = ReturnType<typeof createDb>;

/** Taille des lots d'écriture (une requête HTTP Neon par lot). */
const BATCH_SIZE = 500;

const TYPE_ORDER: Record<CommuneType, number> = {
  commune: 0,
  commune_deleguee: 1,
  commune_associee: 1,
  arrondissement_municipal: 1,
};

/** Identifiant d'une ligne : (code INSEE, type). */
export interface CommuneKey {
  codeInsee: string;
  type: CommuneType;
}

/** Ligne telle qu'elle doit être en base. */
export interface CommuneWrite extends CommuneKey {
  name: string;
  slug: string;
  departmentCode: string;
  departmentName: string;
  regionCode: string | null;
  regionName: string | null;
  parentCode: string | null;
  millesime: number;
  source: string;
  sourceUrl: string;
  licence: string;
  fetchedAt: Date;
}

/** Ligne lue en base, pour la comparaison. */
export interface ExistingCommune extends CommuneKey {
  name: string;
  slug: string;
  departmentCode: string | null;
  departmentName: string | null;
  regionCode: string | null;
  regionName: string | null;
  parentCode: string | null;
  millesime: number;
  isActive: boolean;
}

export interface CommunePlan {
  /** Lignes à insérer ou à réécrire, communes d'abord. */
  upserts: CommuneWrite[];
  /** Nouveaux slugs de communes : l'ancien part en redirection vers la même ligne. */
  renames: (CommuneKey & { oldSlug: string; newSlug: string })[];
  /** Lignes actives en base et absentes du millésime. */
  deactivate: CommuneKey[];
  inserted: number;
  updated: number;
  reactivated: number;
  unchanged: number;
}

function keyOf(row: CommuneKey): string {
  return `${row.type}|${row.codeInsee}`;
}

/** Transforme une commune du COG en ligne à écrire. */
export function toCommuneWrite(
  commune: CogCommune,
  provenance: {
    millesime: number;
    source: string;
    sourceUrl: string;
    licence: string;
    fetchedAt: Date;
  },
): CommuneWrite {
  return {
    codeInsee: commune.codeInsee,
    type: commune.type,
    name: commune.name,
    slug: buildCommuneSlug(commune.codeInsee, commune.slugName),
    departmentCode: commune.departmentCode,
    departmentName: commune.departmentName,
    regionCode: commune.regionCode,
    regionName: commune.regionName,
    parentCode: commune.parentCode,
    ...provenance,
  };
}

/** Compare les champs de contenu (hors provenance et dates) d'une ligne. */
function sameContent(
  existing: ExistingCommune,
  incoming: CommuneWrite,
): boolean {
  return (
    existing.name === incoming.name &&
    existing.slug === incoming.slug &&
    existing.departmentCode === incoming.departmentCode &&
    existing.departmentName === incoming.departmentName &&
    existing.regionCode === incoming.regionCode &&
    existing.regionName === incoming.regionName &&
    existing.parentCode === incoming.parentCode &&
    existing.millesime === incoming.millesime
  );
}

/**
 * Calcule ce qu'il faut écrire sans rien toucher. Pure : testée sans base.
 * Lève une erreur si deux lignes entrantes partagent (code, type).
 */
export function planCommuneChanges(
  existing: ExistingCommune[],
  incoming: CommuneWrite[],
): CommunePlan {
  const byKey = new Map(existing.map((row) => [keyOf(row), row]));
  const incomingKeys = new Set<string>();
  const plan: CommunePlan = {
    upserts: [],
    renames: [],
    deactivate: [],
    inserted: 0,
    updated: 0,
    reactivated: 0,
    unchanged: 0,
  };

  for (const row of incoming) {
    const key = keyOf(row);
    if (incomingKeys.has(key)) {
      throw new Error(
        `Ligne ${row.type} ${row.codeInsee} en double dans le millésime`,
      );
    }
    incomingKeys.add(key);
    const before = byKey.get(key);
    if (!before) {
      plan.upserts.push(row);
      plan.inserted += 1;
      continue;
    }
    if (sameContent(before, row) && before.isActive) {
      plan.unchanged += 1;
      continue;
    }
    plan.upserts.push(row);
    if (!before.isActive) {
      plan.reactivated += 1;
    } else {
      plan.updated += 1;
    }
    if (before.slug !== row.slug && row.type === 'commune') {
      plan.renames.push({
        oldSlug: before.slug,
        codeInsee: row.codeInsee,
        type: row.type,
        newSlug: row.slug,
      });
    }
  }

  for (const row of existing) {
    if (row.isActive && !incomingKeys.has(keyOf(row))) {
      plan.deactivate.push({ codeInsee: row.codeInsee, type: row.type });
    }
  }

  plan.upserts.sort(
    (a, b) =>
      TYPE_ORDER[a.type] - TYPE_ORDER[b.type] ||
      a.codeInsee.localeCompare(b.codeInsee),
  );
  plan.deactivate.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return plan;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Applique le plan : redirections, puis insertions et mises à jour, puis
 * désactivations. Sans effet si le plan est vide.
 */
export async function applyCommunePlan(
  db: Db,
  plan: CommunePlan,
): Promise<void> {
  for (const batch of chunks(plan.renames, BATCH_SIZE)) {
    await db
      .insert(communeSlugRedirects)
      .values(
        batch.map((r) => ({
          oldSlug: r.oldSlug,
          communeCode: r.codeInsee,
          communeType: r.type,
        })),
      )
      .onConflictDoNothing();
  }

  for (const batch of chunks(plan.upserts, BATCH_SIZE)) {
    await db
      .insert(communes)
      .values(
        batch.map((row) => ({
          codeInsee: row.codeInsee,
          type: row.type,
          name: row.name,
          slug: row.slug,
          departmentCode: row.departmentCode,
          departmentName: row.departmentName,
          regionCode: row.regionCode,
          regionName: row.regionName,
          parentCode: row.parentCode,
          isActive: true,
          millesime: row.millesime,
          source: row.source,
          sourceUrl: row.sourceUrl,
          licence: row.licence,
          fetchedAt: row.fetchedAt,
        })),
      )
      .onConflictDoUpdate({
        target: [communes.codeInsee, communes.type],
        set: {
          name: sql`excluded.name`,
          slug: sql`excluded.slug`,
          departmentCode: sql`excluded.department_code`,
          departmentName: sql`excluded.department_name`,
          regionCode: sql`excluded.region_code`,
          regionName: sql`excluded.region_name`,
          parentCode: sql`excluded.parent_code`,
          isActive: sql`excluded.is_active`,
          millesime: sql`excluded.millesime`,
          source: sql`excluded.source`,
          sourceUrl: sql`excluded.source_url`,
          licence: sql`excluded.licence`,
          fetchedAt: sql`excluded.fetched_at`,
          updatedAt: sql`now()`,
        },
      });
  }

  for (const batch of chunks(plan.deactivate, BATCH_SIZE)) {
    await db
      .update(communes)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        or(
          ...batch.map((k) =>
            and(eq(communes.codeInsee, k.codeInsee), eq(communes.type, k.type)),
          ),
        ),
      );
  }
}
