/**
 * Données de la page commune (#643, blocs #644) : maire, adjoints par rang,
 * conseil municipal complet, communes déléguées et associées, date de la source,
 * élections municipales (par année et tour), député(s), transparence MaDada.
 * Bursae (#644) : pas dans ce module, chargé à part (`lib/commune-bursae.ts`) et
 * passé à la page en parallèle. Pas de parrainage (pas de clé de commune fiable).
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
 * lit la base en trois temps : cinq requêtes en parallèle (conseil, subdivisions,
 * municipales, transparence, député(s)), puis deux en parallèle (mandats, exceptions).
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
import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  communeTransparency,
  communes,
  isIndexableOfficial,
  legislativeCandidates,
  legislativeElections,
  mandates,
  municipalElections,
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
  /** Élections municipales de la commune, par année ; vide si aucune donnée. */
  municipalElections: MunicipalElectionBlock[];
  /** Transparence MaDada (demandes CADA), ou null si la commune n'est pas suivie. */
  transparency: TransparencyBlock | null;
  /** Député(s) de la commune (voir `loadDeputes`) ; vide si aucune donnée. */
  deputes: DeputeLink[];
}

/** Élections municipales d'une année, avec leurs tours (un identifiant par tour). */
export interface MunicipalElectionBlock {
  /** Année du scrutin, extraite de l'identifiant ministère (`2020_…`). */
  year: string;
  rounds: MunicipalRoundBlock[];
}

export interface MunicipalRoundBlock {
  /** Identifiant ministère du tour (`YYYY…_tN`), clé du panorama `/elections/municipale/…`. */
  electionId: string;
  round: number;
  electionDate: string;
  /** Nom de commune tel que publié par le ministère (filtre du panorama), ou null. */
  communeName: string | null;
  inscrits: number;
  votants: number;
}

export interface TransparencyBlock {
  madadaUrlName: string;
  requestsCount: number;
  requestsSuccessful: number;
  requestsOverdue: number;
  requestsNotHeld: number;
  updatedAt: Date;
}

/** Député de la commune : identité et lien (null si la fiche n'est pas indexable). */
export interface DeputeLink {
  officialId: string;
  name: string;
  href: string | null;
}

/** Lien vers le panorama d'un tour municipal, filtré sur la commune. */
export function municipalPanoramaHref(
  electionId: string,
  communeName: string | null,
): string {
  if (!communeName) return `/elections/municipale/${electionId}`;
  return `/elections/municipale/${electionId}?q=${encodeURIComponent(communeName)}`;
}

/** Taux de participation en pourcentage arrondi, ou null si pas d'inscrits. */
export function participationPercent(
  inscrits: number,
  votants: number,
): number | null {
  if (inscrits <= 0) return null;
  return Math.round((votants / inscrits) * 100);
}

/** Lien de la page MaDada d'une commune. */
export function madadaHref(madadaUrlName: string): string {
  return `https://madada.fr/body/${madadaUrlName}`;
}

/**
 * Regroupe les tours municipaux par année, du plus récent au plus ancien, tour 1
 * avant tour 2. Un tour = un identifiant ministère (`YYYY…_tN`).
 */
export function groupMunicipalElections(
  rows: readonly {
    electionId: string;
    communeName: string | null;
    round: number;
    electionDate: string;
    inscrits: number;
    votants: number;
  }[],
): MunicipalElectionBlock[] {
  const byYear = new Map<string, MunicipalElectionBlock>();
  for (const row of rows) {
    const year = row.electionId.split('_')[0] ?? '';
    let block = byYear.get(year);
    if (!block) {
      block = { year, rounds: [] };
      byYear.set(year, block);
    }
    block.rounds.push({
      electionId: row.electionId,
      round: row.round,
      electionDate: row.electionDate,
      communeName: row.communeName,
      inscrits: row.inscrits,
      votants: row.votants,
    });
  }
  const blocks = [...byYear.values()];
  for (const block of blocks) {
    block.rounds.sort((a, b) => a.round - b.round);
  }
  return blocks.sort((a, b) => b.year.localeCompare(a.year));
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

/**
 * Députés de la commune, par la même logique que `/api/commune/[code]` : les
 * candidats de la dernière élection législative tenue dans la commune, qui
 * sont aujourd'hui députés en exercice. Le lien commune ↔ circonscription
 * est ce seul lien (voir l'en-tête de api/commune/[code].ts).
 */
async function loadDeputes(db: Db, code: string): Promise<DeputeRow[]> {
  const [lastElection] = await db
    .select({ id: legislativeElections.id })
    .from(legislativeElections)
    .where(eq(legislativeElections.communeCode, code))
    .orderBy(desc(legislativeElections.electionDate))
    .limit(1);
  if (!lastElection) return [];

  const candidates = await db
    .select({ officialId: legislativeCandidates.officialId })
    .from(legislativeCandidates)
    .where(
      and(
        eq(legislativeCandidates.electionId, lastElection.id),
        isNotNull(legislativeCandidates.officialId),
      ),
    );
  const ids = [
    ...new Set(
      candidates
        .map((candidate) => candidate.officialId)
        .filter((id): id is string => id !== null),
    ),
  ];
  if (ids.length === 0) return [];

  return db
    .selectDistinctOn([officials.id], {
      officialId: officials.id,
      slug: officials.slug,
      firstName: officials.firstName,
      lastName: officials.lastName,
    })
    .from(mandates)
    .innerJoin(officials, eq(mandates.officialId, officials.id))
    .where(
      and(
        inArray(mandates.officialId, ids),
        eq(mandates.type, 'depute'),
        isNull(mandates.endDate),
        eq(mandates.erroneous, false),
      ),
    );
}

interface DeputeRow {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
}

/** Charge tout ce qui s'affiche sur la page d'une commune (trois temps). */
export async function loadCommunePage(
  db: Db,
  commune: CommuneRow,
): Promise<CommunePageData> {
  const code = commune.codeInsee;

  // Temps 1 : tout ce qui part de la commune, en parallèle.
  const [
    councilRows,
    subdivisionRows,
    electionRows,
    transparencyRows,
    deputeRows,
  ] = await Promise.all([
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
    db
      .select({
        electionId: municipalElections.electionId,
        communeName: municipalElections.communeName,
        round: municipalElections.round,
        electionDate: municipalElections.electionDate,
        inscrits: municipalElections.inscrits,
        votants: municipalElections.votants,
      })
      .from(municipalElections)
      .where(eq(municipalElections.communeCode, code))
      .orderBy(desc(municipalElections.electionDate), municipalElections.round),
    db
      .select({
        madadaUrlName: communeTransparency.madadaUrlName,
        requestsCount: communeTransparency.requestsCount,
        requestsSuccessful: communeTransparency.requestsSuccessful,
        requestsOverdue: communeTransparency.requestsOverdue,
        requestsNotHeld: communeTransparency.requestsNotHeld,
        updatedAt: communeTransparency.updatedAt,
      })
      .from(communeTransparency)
      .where(eq(communeTransparency.communeCode, code))
      .limit(1),
    loadDeputes(db, code),
  ]);

  // Temps 2 : mandats et exceptions de tous les élus affichés (conseil et
  // députés), en parallèle. La règle d'indexabilité regarde tous leurs mandats.
  const officialIds = [
    ...new Set([
      ...councilRows.map((row) => row.officialId),
      ...deputeRows.map((row) => row.officialId),
    ]),
  ];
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

  const deputes = deputeRows
    .map((row) => ({
      officialId: row.officialId,
      name: `${row.firstName} ${row.lastName}`,
      href: linkable.has(row.officialId)
        ? officialHref(row.slug, row.officialId)
        : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  const transparencyRow = transparencyRows[0];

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
    municipalElections: groupMunicipalElections(electionRows),
    transparency: transparencyRow ?? null,
    deputes,
  };
}
