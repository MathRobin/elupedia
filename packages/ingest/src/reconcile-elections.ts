/**
 * Réconciliation a posteriori des enregistrements qui citent un élu sans
 * identifiant : candidats aux élections (municipales, législatives,
 * sénatoriales) et parrainages présidentiels / signatures RIP. Chaque ligne
 * encore sans `official_id` est confrontée aux fiches `officials` par le
 * résolveur de official-resolver.ts (nom normalisé, puis département pour
 * départager les homonymes).
 *
 * Résultat par ligne :
 * - une fiche confirmée → `official_id` posé ;
 * - aucune fiche de ce nom → `resolution = 'no_match'` (sénatoriales et
 *   parrainages seulement, les tables municipales/législatives n'ont pas la
 *   colonne) : rien à rattacher, la ligne sort de la file de l'admin ;
 * - fiches candidates mais aucune confirmée → `resolution = 'ambiguous'` :
 *   à trancher dans l'admin (« Rattachements à une fiche élu »).
 * Les lignes déjà rattachées ne sont jamais retouchées ; les verdicts sont
 * recalculés à chaque run (de nouvelles fiches peuvent lever une ambiguïté).
 *
 * Seule exception à ce recalcul : `resolution = 'no_official'`, le constat
 * humain qu'aucune fiche n'existe (MANUAL_NO_OFFICIAL, posé dans l'admin).
 * Nos verdicts ne l'écrasent pas — sinon la ligne redeviendrait `ambiguous`
 * au run suivant et reviendrait dans la file sans fin. Elle reste malgré tout
 * confrontée au résolveur : si la fiche manquante est créée plus tard,
 * `official_id` est posé et le constat devient caduc. Les compteurs du run
 * comptent le verdict calculé, même quand l'UPDATE ne l'écrit pas : la file
 * de l'admin, elle, exclut bien ces lignes.
 *
 * Lancé par main-reconcile.ts (`yarn --cwd packages/ingest reconcile`),
 * typiquement après chaque ingestion d'élections ou de nouvelles fiches
 * (DAG `ingest-reconcile`). Écrit en base (UPDATE official_id / resolution).
 *
 * `--dry-run` n'écrit rien et compte ce qui changerait, détaillé par règle du
 * résolveur (`[district 103, department_alias 46, …]`) : de quoi juger l'effet
 * d'un changement de règle avant de l'appliquer à la base partagée. Le défaut
 * reste l'écriture — le DAG appelle la commande sans option.
 *
 * Lecture de `officials` (ou `mandates`) paginée par `selectAllById` (#575) :
 * une requête sans limite dépasse la limite Neon HTTP à ~500 000 lignes.
 * Voir docs/INGEST.md, « Lectures en une requête ».
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { type PgColumn } from 'drizzle-orm/pg-core';
import { and, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import {
  officials,
  mandates,
  municipalCandidates,
  legislativeCandidates,
  senatorialCandidates,
  senatorialElections,
  sponsorships,
  MANUAL_NO_OFFICIAL,
  type ReconciliationResolution,
} from '@elupedia/shared';
import { logger } from './logger.js';
import { selectAllById } from './utils/paged-select.js';
import {
  buildOfficialIndex,
  isMatch,
  resolveOfficial,
  splitUppercaseLastName,
  type MatchRule,
  type NoMatchReason,
  type OfficialIndex,
  type Resolution,
} from './official-resolver.js';

// Certaines tables (municipal_candidates) dépassent le million de lignes non
// rattachées : un unique SELECT sans pagination provoque des coupures de
// connexion intermittentes côté driver HTTP de Neon ("TypeError: terminated"
// depuis undici) une fois la réponse trop volumineuse. On pagine par
// curseur (id > dernier id vu) plutôt que par OFFSET : les lignes déjà
// mises à jour dans cette même passe sortent naturellement du filtre
// "official_id IS NULL" sans décaler les pages suivantes.
const BATCH_SIZE = 5000;

/** Taille des lots d'UPDATE … WHERE id IN (…) pour poser les verdicts. */
const RESOLUTION_CHUNK_SIZE = 500;

/**
 * Condition qui protège le verdict humain `no_official` (voir
 * MANUAL_NO_OFFICIAL dans schema/sponsorships.ts) : un modérateur a constaté
 * qu'aucune fiche n'existe, et nos propres verdicts, recalculés à chaque run,
 * ne doivent pas le remplacer par `ambiguous` — la ligne reviendrait sans
 * cesse dans la file de l'admin.
 *
 * `isNull` d'abord parce que `resolution <> 'no_official'` vaut NULL, donc
 * faux, sur une ligne jamais examinée : sans ce membre, les lignes neuves
 * (le cas courant) n'auraient jamais reçu leur verdict.
 *
 * Ne s'applique qu'aux verdicts. Poser `official_id` reste libre : si une
 * fiche est créée après le constat, le rattachement l'emporte.
 */
export function keepsManualDismissal(column: PgColumn) {
  return or(isNull(column), ne(column, MANUAL_NO_OFFICIAL));
}

type CandidateTable =
  | typeof municipalCandidates
  | typeof legislativeCandidates
  | typeof senatorialCandidates;

export interface ReconcileCounts {
  /** Lignes rattachées pendant ce run (ou qui l'auraient été, en dry-run). */
  updated: number;
  /** Lignes sans official_id parcourues. */
  total: number;
  /** Verdicts posés (0 pour les tables sans colonne `resolution`). */
  noMatch: number;
  ambiguous: number;
  /** Rattachements par règle du résolveur, pour juger d'un run avant de l'appliquer. */
  byRule: Record<MatchRule, number>;
  /** Verdicts `no_match` par motif. */
  byReason: Record<NoMatchReason, number>;
}

function emptyCounts(): ReconcileCounts {
  return {
    updated: 0,
    total: 0,
    noMatch: 0,
    ambiguous: 0,
    byRule: {
      district: 0,
      department: 0,
      department_alias: 0,
      sole_candidate: 0,
    },
    byReason: { unknown_name: 0, district_mismatch: 0 },
  };
}

/** Détail des règles, pour les lignes de log de fin de run. */
function formatRules(counts: ReconcileCounts): string {
  const parts = [
    ...Object.entries(counts.byRule),
    ...Object.entries(counts.byReason),
  ].filter(([, n]) => n > 0);
  return parts.length === 0
    ? ''
    : ` [${parts.map(([k, n]) => `${k} ${n}`).join(', ')}]`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

/**
 * Rattache les candidats sans official_id d'une table. `departmentOf` donne
 * le département de l'élection d'un candidat (sénatoriales), pour départager
 * les homonymes ; `withResolution` indique si la table porte la colonne
 * `resolution` à alimenter.
 */
async function reconcileTable(
  db: NeonHttpDatabase,
  table: CandidateTable,
  label: string,
  index: OfficialIndex,
  options: {
    departmentOf?: (electionId: string) => string | null;
    withResolution?: boolean;
    dryRun?: boolean;
  } = {},
): Promise<ReconcileCounts> {
  const counts = emptyCounts();
  const verdicts: Record<ReconciliationResolution, string[]> = {
    no_match: [],
    ambiguous: [],
  };
  let cursor: string | null = null;

  while (true) {
    const page = await db
      .select({
        id: table.id,
        nom: table.nom,
        prenom: table.prenom,
        electionId: table.electionId,
      })
      .from(table)
      .where(
        cursor
          ? and(isNull(table.officialId), gt(table.id, cursor))
          : isNull(table.officialId),
      )
      .orderBy(table.id)
      .limit(BATCH_SIZE);

    if (page.length === 0) break;

    for (const candidate of page) {
      counts.total++;
      const resolution = resolveOfficial(
        index,
        candidate.nom,
        candidate.prenom,
        options.departmentOf?.(candidate.electionId) ?? null,
      );
      if (!isMatch(resolution)) {
        verdicts[resolution.verdict].push(candidate.id);
        if (resolution.verdict === 'no_match')
          counts.byReason[resolution.reason]++;
        continue;
      }
      counts.byRule[resolution.rule]++;
      if (!options.dryRun) {
        await db
          .update(table)
          .set({ officialId: resolution.officialId, updatedAt: new Date() })
          .where(eq(table.id, candidate.id));
      }
      counts.updated++;
    }

    cursor = page[page.length - 1].id;
  }

  if (options.withResolution && table === senatorialCandidates) {
    counts.noMatch = verdicts.no_match.length;
    counts.ambiguous = verdicts.ambiguous.length;
    if (!options.dryRun) {
      for (const [resolution, ids] of Object.entries(verdicts)) {
        for (const ids500 of chunk(ids, RESOLUTION_CHUNK_SIZE)) {
          await db
            .update(senatorialCandidates)
            .set({ resolution, updatedAt: new Date() })
            .where(
              and(
                inArray(senatorialCandidates.id, ids500),
                keepsManualDismissal(senatorialCandidates.resolution),
              ),
            );
        }
      }
    }
  }

  logger.info(
    `  ${label}: ${counts.updated} linked / ${counts.total} unlinked` +
      (options.withResolution
        ? ` (${counts.noMatch} no_match, ${counts.ambiguous} ambiguous)`
        : '') +
      formatRules(counts),
  );
  return counts;
}

/**
 * Rattache les parrainages et signatures RIP sans official_id. Le nom
 * source est « NOM Prénom » (capitales puis prénoms) ; le département de la
 * source (`raw_department`) départage les homonymes. Un nom indécoupable
 * est compté en `ambiguous` : un humain le lira.
 */
async function reconcileSponsorships(
  db: NeonHttpDatabase,
  index: OfficialIndex,
  options: { dryRun?: boolean } = {},
): Promise<ReconcileCounts> {
  const counts = emptyCounts();
  const verdicts: Record<ReconciliationResolution, string[]> = {
    no_match: [],
    ambiguous: [],
  };
  let cursor: string | null = null;

  while (true) {
    const page = await db
      .select({
        id: sponsorships.id,
        rawElectedName: sponsorships.rawElectedName,
        rawDepartment: sponsorships.rawDepartment,
        rawCircumscription: sponsorships.rawCircumscription,
      })
      .from(sponsorships)
      .where(
        cursor
          ? and(isNull(sponsorships.officialId), gt(sponsorships.id, cursor))
          : isNull(sponsorships.officialId),
      )
      .orderBy(sponsorships.id)
      .limit(BATCH_SIZE);

    if (page.length === 0) break;

    for (const row of page) {
      counts.total++;
      const name = splitUppercaseLastName(row.rawElectedName);
      // `raw_circumscription` porte la commune du maire, la région du
      // conseiller régional, le poste du président de conseil consulaire :
      // le territoire le plus précis que donne la source.
      const resolution: Resolution = name
        ? resolveOfficial(
            index,
            name.lastName,
            name.firstName,
            row.rawDepartment,
            row.rawCircumscription,
          )
        : { verdict: 'ambiguous' };
      if (!isMatch(resolution)) {
        verdicts[resolution.verdict].push(row.id);
        if (resolution.verdict === 'no_match')
          counts.byReason[resolution.reason]++;
        continue;
      }
      counts.byRule[resolution.rule]++;
      if (!options.dryRun) {
        await db
          .update(sponsorships)
          .set({
            officialId: resolution.officialId,
            matched: true,
            resolution: null,
            updatedAt: new Date(),
          })
          .where(eq(sponsorships.id, row.id));
      }
      counts.updated++;
    }

    cursor = page[page.length - 1].id;
  }

  counts.noMatch = verdicts.no_match.length;
  counts.ambiguous = verdicts.ambiguous.length;
  if (!options.dryRun) {
    for (const [resolution, ids] of Object.entries(verdicts)) {
      for (const ids500 of chunk(ids, RESOLUTION_CHUNK_SIZE)) {
        await db
          .update(sponsorships)
          .set({ resolution, updatedAt: new Date() })
          .where(
            and(
              inArray(sponsorships.id, ids500),
              keepsManualDismissal(sponsorships.resolution),
            ),
          );
      }
    }
  }

  logger.info(
    `  Sponsorships: ${counts.updated} linked / ${counts.total} unlinked (${counts.noMatch} no_match, ${counts.ambiguous} ambiguous)` +
      formatRules(counts),
  );
  return counts;
}

/**
 * Rattache les candidats des trois tables et les parrainages, puis affiche
 * le taux de couverture final. Renvoie les compteurs par table (`muni`,
 * `legi`, `sena`, `sponsorships` ; noms figés, utilisés par les tests).
 */
export async function reconcileElections(
  db: NeonHttpDatabase,
  options: { dryRun?: boolean } = {},
) {
  const { dryRun = false } = options;
  logger.info('=== Election candidate reconciliation ===');
  if (dryRun) {
    logger.info('DRY RUN: nothing is written, counts are what would change.');
  }
  logger.info('');

  const allOfficials = await selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );

  // Territoires des mandats, pour départager les homonymes : le département,
  // et la circonscription (commune, région, poste consulaire) qui tranche là
  // où le département ne suffit pas. Pas de filtre SQL sur la nullité —
  // buildOfficialIndex écarte lui-même les valeurs vides, et un mandat peut
  // n'avoir que l'une des deux.
  // Lecture paginée : `mandates` (~661 000 lignes après #566) dépasse la
  // limite de réponse Neon HTTP (64 MiB) en une seule requête (#575).
  const mandateTerritories = await selectAllById((afterId, limit) =>
    db
      .select({
        id: mandates.id,
        officialId: mandates.officialId,
        department: mandates.department,
        district: mandates.district,
      })
      .from(mandates)
      .where(afterId === null ? undefined : gt(mandates.id, afterId))
      .orderBy(mandates.id)
      .limit(limit),
  );

  const index = buildOfficialIndex(allOfficials, mandateTerritories);
  logger.info(`${allOfficials.length} officials loaded for matching\n`);

  // Département de chaque scrutin sénatorial, par id d'élection.
  const senatorialDepartments = new Map(
    (
      await db
        .select({
          id: senatorialElections.id,
          departementName: senatorialElections.departementName,
        })
        .from(senatorialElections)
    ).map((election) => [election.id, election.departementName]),
  );

  const muni = await reconcileTable(
    db,
    municipalCandidates,
    'Municipal',
    index,
    { dryRun },
  );
  const legi = await reconcileTable(
    db,
    legislativeCandidates,
    'Legislative',
    index,
    { dryRun },
  );
  const sena = await reconcileTable(
    db,
    senatorialCandidates,
    'Senatorial',
    index,
    {
      departmentOf: (electionId) =>
        senatorialDepartments.get(electionId) ?? null,
      withResolution: true,
      dryRun,
    },
  );
  const sponsorshipCounts = await reconcileSponsorships(db, index, { dryRun });

  const totalUpdated =
    muni.updated + legi.updated + sena.updated + sponsorshipCounts.updated;

  // Couverture globale après passage (pas seulement ce run).
  const counts = await db.execute(sql`
    SELECT
      (SELECT COUNT(*) FROM municipal_candidates WHERE official_id IS NOT NULL) as muni_linked,
      (SELECT COUNT(*) FROM municipal_candidates) as muni_total,
      (SELECT COUNT(*) FROM legislative_candidates WHERE official_id IS NOT NULL) as legi_linked,
      (SELECT COUNT(*) FROM legislative_candidates) as legi_total,
      (SELECT COUNT(*) FROM senatorial_candidates WHERE official_id IS NOT NULL) as sena_linked,
      (SELECT COUNT(*) FROM senatorial_candidates) as sena_total,
      (SELECT COUNT(*) FROM sponsorships WHERE official_id IS NOT NULL) as spons_linked,
      (SELECT COUNT(*) FROM sponsorships) as spons_total
  `);

  const row = counts.rows[0];
  const percent = (linked: unknown, total: unknown) =>
    Number(total) === 0
      ? '0.0'
      : ((Number(linked) / Number(total)) * 100).toFixed(1);
  logger.info(`\n=== Summary ===`);
  logger.info(
    dryRun
      ? `Would link: ${totalUpdated} (coverage below is the CURRENT state, unchanged)`
      : `Newly linked: ${totalUpdated}`,
  );
  logger.info(
    `Municipal:    ${row.muni_linked}/${row.muni_total} linked (${percent(row.muni_linked, row.muni_total)}%)`,
  );
  logger.info(
    `Legislative:  ${row.legi_linked}/${row.legi_total} linked (${percent(row.legi_linked, row.legi_total)}%)`,
  );
  logger.info(
    `Senatorial:   ${row.sena_linked}/${row.sena_total} linked (${percent(row.sena_linked, row.sena_total)}%)`,
  );
  logger.info(
    `Sponsorships: ${row.spons_linked}/${row.spons_total} linked (${percent(row.spons_linked, row.spons_total)}%)`,
  );

  return { totalUpdated, muni, legi, sena, sponsorships: sponsorshipCounts };
}
