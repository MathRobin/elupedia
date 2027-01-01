/**
 * Lecture base de la page /departement/{code}-{nom} (#645) : communes actives
 * du département (type `commune`), élus en mandat rattachés au libellé du
 * département (député, sénateur, conseiller départemental).
 *
 * Deux requêtes, lecture seule. La table `communes` peut être absente avant
 * l'ingestion (production) : erreur PostgreSQL 42P01 → liste vide, sans erreur
 * (`disponibles: false`). Toute autre erreur remonte à la page (503).
 *
 * Libellé de mandat : `mandates.department` est comparé sans tenir compte de la
 * casse (« Pas-De-Calais » dans les mandats). Indexabilité des fiches : la
 * même règle SQL que l'annuaire (`indexableOfficialSql`, lib/indexability.ts).
 * Civilité (accord féminin des libellés) : même expression SQL que l'annuaire
 * (`CIVILITY_SQL`, lib/annuaire-elus.ts).
 *
 * Appelants : pages/departement/[slug].astro. Logique pure : lib/departement-pages.ts.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  communes,
  mandates,
  officials,
  compareCommunesFr,
} from '@elupedia/shared';
import { getDb } from './db.js';
import { indexableOfficialSql } from './indexability.js';
import { CIVILITY_SQL } from './annuaire-elus.js';
import {
  DEPARTEMENT_ELUS_TYPES,
  type EluMandatRow,
} from './departement-pages.js';

export type DepartementCommune = { name: string; slug: string };

/** Communes actives du département, en ordre alphabétique français. */
export async function loadDepartementCommunes(
  code: string,
  db: ReturnType<typeof getDb> = getDb(),
): Promise<{ rows: DepartementCommune[]; disponibles: boolean }> {
  try {
    const rows = await db
      .select({ name: communes.name, slug: communes.slug })
      .from(communes)
      .where(
        and(
          eq(communes.departmentCode, code),
          eq(communes.type, 'commune'),
          eq(communes.isActive, true),
        ),
      );
    return {
      rows: rows.sort((a, b) => compareCommunesFr(a.name, b.name)),
      disponibles: true,
    };
  } catch (e) {
    if (isUndefinedTable(e)) return { rows: [], disponibles: false };
    throw e;
  }
}

/** Élus en mandat dont le libellé de département égale `libelle` (casse ignorée). */
export async function loadDepartementElus(
  libelle: string,
  db: ReturnType<typeof getDb> = getDb(),
): Promise<EluMandatRow[]> {
  return db
    .select({
      officialId: officials.id,
      slug: officials.slug,
      firstName: officials.firstName,
      lastName: officials.lastName,
      isFemale: sql<boolean>`(${CIVILITY_SQL}) = 'Mme'`,
      type: mandates.type,
      indexable: sql<boolean>`${indexableOfficialSql(sql`${officials.id}`)}`,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .where(
      and(
        sql`lower(${mandates.department}) = lower(${libelle})`,
        inArray(mandates.type, [...DEPARTEMENT_ELUS_TYPES]),
        eq(mandates.erroneous, false),
        isNull(mandates.endDate),
      ),
    );
}

/** Vrai si l'erreur est « relation does not exist » (42P01), même enveloppée. */
export function isUndefinedTable(e: unknown): boolean {
  let courant: unknown = e;
  for (let i = 0; i < 4 && courant && typeof courant === 'object'; i++) {
    if ((courant as { code?: unknown }).code === '42P01') return true;
    courant = (courant as { cause?: unknown }).cause;
  }
  return false;
}
