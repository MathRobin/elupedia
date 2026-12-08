/**
 * Upsert des scrutins publics de l'Assemblée nationale : le scrutin lui-même,
 * le vote nominatif de chaque député français connu en base, et la position
 * majoritaire de chaque groupe. Données issues de `sources/an-scrutins.ts`,
 * appelé par `run-an.ts`.
 *
 * Tables écrites : `ballots` (clé `an_id` = "scrutin-<uid>", unique ; l'uid
 * porte la législature, ex. VTANR5L15V12, donc pas de collision entre
 * législatures), `votes` (clé logique (ballot_id, official_id), dédoublonnée
 * côté application — pas de contrainte unique en base), `ballot_group_positions`
 * (index unique (ballot_id, organe_ref)).
 * Idempotent : ballots et positions de groupe via ON CONFLICT DO UPDATE ;
 * les votes ne sont réécrits que si position ou numéro de siège a changé.
 * `votes.group_name` (groupe du votant au moment du scrutin) est écrit à la
 * création ; pour les votes existants qui ne l'ont pas, il est rattrapé par
 * des UPDATE ensemblistes (une requête par tranche, pas une par vote : la
 * première passe après l'ajout de la colonne touche ~160 000 votes de la
 * 17e législature).
 * Libellés de groupe : `groupLabels` (organes AMO30, toutes législatures)
 * puis la table statique GP_FALLBACK (17e), à défaut l'organeRef brut.
 * Les votants dont l'acteurRef n'a pas d'official (an_id) en base sont
 * ignorés. Traitement par lots de scrutins pour borner la taille des
 * requêtes ; un lot en échec fait remonter l'erreur (pas de reprise
 * partielle, le run est rejoué dans son ensemble).
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { sql, inArray, eq, type SQL } from 'drizzle-orm';
import {
  ballots,
  votes,
  officials,
  ballotGroupPositions,
} from '@elupedia/shared';
import { type Scrutin } from '../sources/an-scrutins.js';
import { GP_FALLBACK } from '../sources/assemblee-nationale.js';
import { logger } from '../logger.js';
import { normalizeBallotResult } from './ballot-result.js';

// Positions telles que libellées dans l'open data AN -> enum interne.
// Un vote individuel à position inconnue est stocké comme 'absent' ; une
// position de groupe inconnue est conservée telle quelle.
const POSITION_MAP: Record<string, 'for' | 'against' | 'abstain' | 'absent'> = {
  pour: 'for',
  contre: 'against',
  abstention: 'abstain',
  'non-votant': 'absent',
};

// Nombre de scrutins traités par itération (un scrutin = jusqu'à ~580 votes).
const SCRUTIN_BATCH_SIZE = 50;
// Taille max d'un INSERT multi-lignes (votes et positions de groupe).
const VOTE_CHUNK_SIZE = 500;
// Un log de progression toutes les N itérations de lot.
const PROGRESS_LOG_EVERY_BATCHES = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * UPDATE ensembliste de `votes.group_name` pour une tranche de votes : une
 * seule requête par tranche (VALUES joint sur l'id), au lieu d'un aller-retour
 * HTTP par vote. `updated_at` n'est pas modifié.
 */
export function groupNameBackfillQuery(
  rows: readonly { id: string; groupName: string }[],
): SQL {
  const values = sql.join(
    rows.map((row) => sql`(${row.id}::uuid, ${row.groupName}::varchar)`),
    sql`, `,
  );
  return sql`update ${votes} set "group_name" = "data"."group_name" from (values ${values}) as "data"("id", "group_name") where ${votes.id} = "data"."id"`;
}

function ballotAnId(scrutinUid: string): string {
  return `scrutin-${scrutinUid}`;
}

/**
 * Écrit scrutins, votes nominatifs et positions de groupe en base.
 * `created` additionne scrutins et votes créés ; `updated` ne compte que les
 * votes dont la position ou le siège a changé.
 */
export async function upsertAnVotes(
  db: NeonHttpDatabase,
  scrutins: Scrutin[],
  options: { groupLabels?: ReadonlyMap<string, string> } = {},
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  let groupBackfilled = 0;

  // Libellé « Nom (SIGLE) » d'un groupe ; organeRef brut à défaut, plutôt
  // que de perdre l'information.
  const groupLabel = (organeRef: string): string =>
    options.groupLabels?.get(organeRef) ?? GP_FALLBACK[organeRef] ?? organeRef;

  const allOfficials = await db
    .select({ id: officials.id, anId: officials.anId })
    .from(officials);
  const officialByAnId = new Map<string, string>();
  for (const official of allOfficials) {
    if (official.anId) officialByAnId.set(official.anId, official.id);
  }

  const batches = chunk(scrutins, SCRUTIN_BATCH_SIZE);
  logger.info(
    `  ${scrutins.length} scrutins to process in ${batches.length} batches (${officialByAnId.size} officials mapped)`,
  );

  for (const [batchIndex, scrutinBatch] of batches.entries()) {
    const batchNum = batchIndex + 1;
    if (
      batchNum % PROGRESS_LOG_EVERY_BATCHES === 1 ||
      batchNum === batches.length
    ) {
      logger.info(`  Processing batch ${batchNum}/${batches.length}`);
    }

    try {
      // Lu avant l'upsert uniquement pour distinguer créations et mises à
      // jour dans le compteur : l'upsert lui-même ne fait pas la différence.
      const batchAnIds = scrutinBatch.map((scrutin) => ballotAnId(scrutin.uid));
      const preExisting = await db
        .select({ anId: ballots.anId })
        .from(ballots)
        .where(inArray(ballots.anId, batchAnIds));
      const preExistingAnIds = new Set(
        preExisting.map((ballot) => ballot.anId),
      );

      const upsertedBallots = await db
        .insert(ballots)
        .values(
          scrutinBatch.map((scrutin) => ({
            anId: ballotAnId(scrutin.uid),
            title: scrutin.titre,
            date: scrutin.date,
            type: scrutin.type,
            result: normalizeBallotResult(scrutin.sort),
            dossierRef: scrutin.dossierRef,
            requestedBy: scrutin.requestedBy,
          })),
        )
        .onConflictDoUpdate({
          target: ballots.anId,
          set: {
            title: sql`excluded.title`,
            date: sql`excluded.date`,
            type: sql`excluded.type`,
            result: sql`excluded.result`,
            dossierRef: sql`excluded.dossier_ref`,
            requestedBy: sql`excluded.requested_by`,
            updatedAt: new Date(),
          },
        })
        .returning({ id: ballots.id, anId: ballots.anId });

      const ballotIdByAnId = new Map(
        upsertedBallots.map((ballot) => [ballot.anId, ballot.id]),
      );
      const ballotIds = upsertedBallots.map((ballot) => ballot.id);
      created += upsertedBallots.filter(
        (ballot) => !preExistingAnIds.has(ballot.anId),
      ).length;

      const existingVotes = await db
        .select({
          id: votes.id,
          ballotId: votes.ballotId,
          officialId: votes.officialId,
          position: votes.position,
          seatNumber: votes.seatNumber,
          groupName: votes.groupName,
        })
        .from(votes)
        .where(inArray(votes.ballotId, ballotIds));

      const existingVoteByKey = new Map(
        existingVotes.map((vote) => [
          `${vote.ballotId}|${vote.officialId}`,
          vote,
        ]),
      );

      const newVoteRows: (typeof votes.$inferInsert)[] = [];
      const voteUpdates: {
        id: string;
        position: string;
        seatNumber: number | null;
        groupName: string | null;
      }[] = [];
      const groupNameBackfills: { id: string; groupName: string }[] = [];
      const groupPositionByKey = new Map<
        string,
        typeof ballotGroupPositions.$inferInsert
      >();

      for (const scrutin of scrutinBatch) {
        const ballotId = ballotIdByAnId.get(ballotAnId(scrutin.uid));
        if (!ballotId) continue;

        for (const votant of scrutin.votants) {
          const officialId = officialByAnId.get(votant.acteurRef);
          if (!officialId) continue;

          const position = POSITION_MAP[votant.position] ?? 'absent';
          const groupName = votant.groupOrganeRef
            ? groupLabel(votant.groupOrganeRef)
            : null;
          const existing = existingVoteByKey.get(`${ballotId}|${officialId}`);

          if (!existing) {
            newVoteRows.push({
              ballotId,
              officialId,
              position,
              seatNumber: votant.seatNumber,
              groupName,
            });
          } else if (
            existing.position !== position ||
            existing.seatNumber !== votant.seatNumber
          ) {
            voteUpdates.push({
              id: existing.id,
              position,
              seatNumber: votant.seatNumber,
              groupName: groupName ?? existing.groupName,
            });
          } else if (groupName && existing.groupName !== groupName) {
            groupNameBackfills.push({ id: existing.id, groupName });
          }
        }

        for (const groupPosition of scrutin.groupPositions) {
          const groupName = groupLabel(groupPosition.organeRef);
          const position =
            POSITION_MAP[groupPosition.positionMajoritaire] ??
            groupPosition.positionMajoritaire;

          // Certains scrutins comportent plusieurs entrées pour le même
          // organeRef (ex. "PO0" utilisé comme code générique) : on ne
          // garde que la dernière, un INSERT multi-lignes ne pouvant pas
          // cibler la même ligne deux fois via ON CONFLICT DO UPDATE.
          groupPositionByKey.set(`${ballotId}|${groupPosition.organeRef}`, {
            ballotId,
            organeRef: groupPosition.organeRef,
            groupName,
            position,
            memberCount: groupPosition.memberCount || null,
            votesFor: groupPosition.votesFor,
            votesAgainst: groupPosition.votesAgainst,
            votesAbstain: groupPosition.votesAbstain,
            votesAbsent: groupPosition.votesAbsent,
          });
        }
      }

      for (const voteChunk of chunk(newVoteRows, VOTE_CHUNK_SIZE)) {
        await db.insert(votes).values(voteChunk);
        created += voteChunk.length;
      }

      for (const voteUpdate of voteUpdates) {
        await db
          .update(votes)
          .set({
            position: voteUpdate.position,
            seatNumber: voteUpdate.seatNumber,
            groupName: voteUpdate.groupName,
            updatedAt: new Date(),
          })
          .where(eq(votes.id, voteUpdate.id));
        updated++;
      }

      // Rattrapage du groupe seul : `updated_at` n'est pas touché, la
      // position n'ayant pas changé.
      for (const backfillChunk of chunk(groupNameBackfills, VOTE_CHUNK_SIZE)) {
        await db.execute(groupNameBackfillQuery(backfillChunk));
        groupBackfilled += backfillChunk.length;
      }

      const groupPositionRows = [...groupPositionByKey.values()];
      for (const groupPositionChunk of chunk(
        groupPositionRows,
        VOTE_CHUNK_SIZE,
      )) {
        await db
          .insert(ballotGroupPositions)
          .values(groupPositionChunk)
          .onConflictDoUpdate({
            target: [
              ballotGroupPositions.ballotId,
              ballotGroupPositions.organeRef,
            ],
            set: {
              groupName: sql`excluded.group_name`,
              position: sql`excluded.position`,
              memberCount: sql`excluded.member_count`,
              votesFor: sql`excluded.votes_for`,
              votesAgainst: sql`excluded.votes_against`,
              votesAbstain: sql`excluded.votes_abstain`,
              votesAbsent: sql`excluded.votes_absent`,
              updatedAt: new Date(),
            },
          });
      }
    } catch (error) {
      logger.error(
        `  Batch ${batchNum}/${batches.length} failed (scrutins: ${scrutinBatch.map((scrutin) => scrutin.uid).join(', ')}): ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  logger.info(
    `AN votes: ${created} created, ${updated} updated, ${groupBackfilled} group names backfilled`,
  );
  return { created, updated };
}
