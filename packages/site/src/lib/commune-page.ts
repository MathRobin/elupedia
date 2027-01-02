/**
 * Données de la page commune (#643) : maire, adjoints par rang, conseil
 * municipal complet, communes déléguées et associées, date de la source.
 *
 * Source : mandats du Répertoire national des élus (`mandates.commune_code`,
 * mandats en cours, non erronés) et référentiel `communes` (Insee, COG).
 * Une commune nouvelle porte le conseil et le maire sous son code ; ses
 * communes déléguées et associées (`parent_code`) sont listées sans lien.
 *
 * Fonctions pures (testées dans commune-page.test.ts) : `buildCouncil`
 * (dédoublonnage par élu, ordre du conseil, lien seulement si indexable),
 * `officialHref`, `memberFunctionLabel`, `subdivisionTypeLabel`. Les libellés
 * de fonction sont ceux du reste du site (`mandateBadgeLabel`, `adjointTitle`),
 * accordés selon la civilité (`CIVILITY_SQL`, comme l'annuaire). `loadCommunePage`
 * lit la base en trois temps : deux requêtes en parallèle (conseil, subdivisions),
 * puis deux en parallèle (mandats des élus, exceptions).
 *
 * Pièges :
 * - Un code INSEE peut être à la fois une commune et une commune déléguée
 *   (584 codes) : les requêtes filtrent sur le code ET sur les types utiles,
 *   jamais sur le code seul dans le référentiel (`type = commune`, voir
 *   communes-queries.ts).
 * - Un élu peut cumuler maire et conseiller dans la même commune : il n'a
 *   qu'une ligne, au rôle le plus élevé.
 * - Aucune date de naissance, aucune population : ni lues ni affichées.
 * - Lien vers une fiche seulement si `isIndexableOfficial` dit oui (#728) ;
 *   sinon le nom est du texte.
 *
 * Appelants : packages/site/src/pages/commune/[slug].astro.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  communes,
  isIndexableOfficial,
  mandates,
  officials,
  type CommuneRow,
  type IndexabilityExceptions,
} from '@elupedia/shared';
import type { getDb } from './db.js';
import { loadIndexabilityExceptionsBatch } from './indexability.js';
import { CIVILITY_SQL } from './annuaire-elus.js';
import { adjointTitle } from './mandate-display.js';
import { mandateBadgeLabel } from './officials-directory.js';

type Db = ReturnType<typeof getDb>;

/** Types de mandat affichés sur la page commune. */
export type CouncilRole = 'maire' | 'adjoint_maire' | 'conseiller_municipal';

/** Ligne brute : un mandat en cours d'un élu, avec son identité. */
export interface CouncilRow {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  /** Civilité lue dans la fiche (`Mme` pour le féminin), ou null. */
  civ: string | null;
  mandateType: string;
  rank: number | null;
}

/** Membre du conseil, une fois dédoublonné, prêt pour le rendu. */
export interface CouncilMember {
  officialId: string;
  name: string;
  role: CouncilRole;
  rank: number | null;
  /** Accord du libellé de fonction (« Mairesse », « 1re adjointe »). */
  isFemale: boolean;
  /** Chemin de la fiche, ou null si la fiche n'est pas indexable (texte seul). */
  href: string | null;
}

/** Commune déléguée ou associée, listée sans lien sur la page de sa commune nouvelle. */
export interface Subdivision {
  name: string;
  type: 'commune_deleguee' | 'commune_associee';
}

export interface CommunePageData {
  commune: CommuneRow;
  /** Maires en exercice (en général un seul), dans l'ordre du conseil. */
  maires: CouncilMember[];
  adjoints: CouncilMember[];
  /** Conseil complet : maire, adjoints puis conseillers. */
  council: CouncilMember[];
  subdivisions: Subdivision[];
  /** Dernière mise à jour des mandats de la commune (`updated_at`), ou null. */
  lastUpdate: Date | null;
}

const ROLE_PRIORITY: Record<CouncilRole, number> = {
  maire: 0,
  adjoint_maire: 1,
  conseiller_municipal: 2,
};

const COUNCIL_TYPES: readonly string[] = [
  'maire',
  'adjoint_maire',
  'conseiller_municipal',
];

/** Chemin de la fiche d'un élu : slug, sinon UUID (fiches sans slug). */
export function officialHref(slug: string | null, id: string): string {
  return `/elus/${slug ?? id}`;
}

/**
 * Fonction d'un membre du conseil, en texte, accordée : « Maire » ou « Mairesse »,
 * « 2e adjoint au maire », « 1re adjointe au maire », « Conseiller municipal ».
 */
export function memberFunctionLabel(
  member: Pick<CouncilMember, 'role' | 'rank' | 'isFemale'>,
): string {
  if (member.role === 'maire')
    return mandateBadgeLabel('maire', member.isFemale);
  if (member.role === 'adjoint_maire') {
    return adjointTitle(member.rank, null, member.isFemale);
  }
  return mandateBadgeLabel('conseiller_municipal', member.isFemale);
}

/** Libellé du type de subdivision, au singulier. */
export function subdivisionTypeLabel(type: Subdivision['type']): string {
  return type === 'commune_deleguee' ? 'Commune déléguée' : 'Commune associée';
}

/**
 * Conseil d'une commune : un membre par élu (rôle le plus élevé), maire
 * d'abord, adjoints par rang (rang manquant en dernier), puis conseillers par
 * nom. `linkable` : identifiants des élus dont la fiche est indexable.
 */
export function buildCouncil(
  rows: readonly CouncilRow[],
  linkable: ReadonlySet<string>,
): CouncilMember[] {
  const byOfficial = new Map<string, CouncilRow>();
  for (const row of rows) {
    if (!COUNCIL_TYPES.includes(row.mandateType)) continue;
    const role = row.mandateType as CouncilRole;
    const previous = byOfficial.get(row.officialId);
    if (!previous) {
      byOfficial.set(row.officialId, row);
      continue;
    }
    const previousRole = previous.mandateType as CouncilRole;
    const keepCurrent =
      ROLE_PRIORITY[role] < ROLE_PRIORITY[previousRole] ||
      (role === previousRole &&
        role === 'adjoint_maire' &&
        (row.rank ?? Infinity) < (previous.rank ?? Infinity));
    if (keepCurrent) byOfficial.set(row.officialId, row);
  }

  const members = [...byOfficial.values()].map((row) => ({
    officialId: row.officialId,
    name: `${row.firstName} ${row.lastName}`,
    role: row.mandateType as CouncilRole,
    rank: row.mandateType === 'adjoint_maire' ? row.rank : null,
    isFemale: row.civ === 'Mme',
    href: linkable.has(row.officialId)
      ? officialHref(row.slug, row.officialId)
      : null,
  }));

  return members.sort((a, b) => {
    const byRole = ROLE_PRIORITY[a.role] - ROLE_PRIORITY[b.role];
    if (byRole !== 0) return byRole;
    if (a.role === 'adjoint_maire') {
      const byRank = (a.rank ?? Infinity) - (b.rank ?? Infinity);
      if (byRank !== 0) return byRank;
    }
    return a.name.localeCompare(b.name, 'fr');
  });
}

/**
 * Élus dont la fiche est indexable, d'après `isIndexableOfficial` et leurs
 * exceptions (HATVP, parrainage, presse). `mandateRows` : les mandats publics
 * (non erronés) de ces élus, tous types et toutes dates confondus.
 */
export function indexableOfficialIds(
  mandateRows: readonly {
    officialId: string;
    mandateType: string;
    erroneous: boolean;
  }[],
  exceptions: ReadonlyMap<string, IndexabilityExceptions>,
): Set<string> {
  const byOfficial = new Map<
    string,
    { mandateType: string; erroneous: boolean }[]
  >();
  for (const row of mandateRows) {
    const list = byOfficial.get(row.officialId) ?? [];
    list.push(row);
    byOfficial.set(row.officialId, list);
  }
  const linkable = new Set<string>();
  for (const [officialId, list] of byOfficial) {
    if (isIndexableOfficial(list, exceptions.get(officialId))) {
      linkable.add(officialId);
    }
  }
  return linkable;
}

/**
 * Vrai si l'erreur vient d'une table absente (SQLSTATE 42P01), par exemple
 * production avant l'ingestion du référentiel : la page répond alors 404,
 * jamais 500. Regarde l'erreur puis sa cause (le pilote l'enveloppe parfois).
 */
export function isUndefinedTableError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 3 && typeof current === 'object' && current !== null;
    depth += 1
  ) {
    if ((current as { code?: unknown }).code === '42P01') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Charge tout ce qui s'affiche sur la page d'une commune (quatre requêtes). */
export async function loadCommunePage(
  db: Db,
  commune: CommuneRow,
): Promise<CommunePageData> {
  const code = commune.codeInsee;

  const [councilRows, subdivisionRows] = await Promise.all([
    db
      .select({
        officialId: officials.id,
        slug: officials.slug,
        firstName: officials.firstName,
        lastName: officials.lastName,
        civ: CIVILITY_SQL,
        mandateType: mandates.type,
        rank: mandates.rank,
        updatedAt: mandates.updatedAt,
      })
      .from(mandates)
      .innerJoin(officials, eq(mandates.officialId, officials.id))
      .where(
        and(
          eq(mandates.communeCode, code),
          isNull(mandates.endDate),
          eq(mandates.erroneous, false),
          inArray(mandates.type, COUNCIL_TYPES),
        ),
      ),
    db
      .select({
        name: communes.name,
        type: communes.type,
      })
      .from(communes)
      .where(
        and(
          eq(communes.parentCode, code),
          inArray(communes.type, ['commune_deleguee', 'commune_associee']),
          eq(communes.isActive, true),
        ),
      )
      .orderBy(communes.name),
  ]);

  const officialIds = [...new Set(councilRows.map((row) => row.officialId))];

  // Tous les mandats publics de ces élus (la règle d'indexabilité les regarde
  // tous, en cours comme échus) et
  // leurs exceptions : deux requêtes indépendantes, lancées ensemble.
  const [allMandates, exceptions] = await Promise.all([
    officialIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            officialId: mandates.officialId,
            mandateType: mandates.type,
            erroneous: mandates.erroneous,
          })
          .from(mandates)
          .where(
            and(
              inArray(mandates.officialId, officialIds),
              eq(mandates.erroneous, false),
            ),
          ),
    loadIndexabilityExceptionsBatch(officialIds, db),
  ]);
  const linkable = indexableOfficialIds(allMandates, exceptions);
  const council = buildCouncil(councilRows, linkable);

  const lastUpdate = councilRows.reduce<Date | null>((latest, row) => {
    if (!row.updatedAt) return latest;
    return latest === null || row.updatedAt > latest ? row.updatedAt : latest;
  }, null);

  return {
    commune,
    maires: council.filter((member) => member.role === 'maire'),
    adjoints: council.filter((member) => member.role === 'adjoint_maire'),
    council,
    subdivisions: subdivisionRows.map((row) => ({
      name: row.name,
      type: row.type as Subdivision['type'],
    })),
    lastUpdate,
  };
}
