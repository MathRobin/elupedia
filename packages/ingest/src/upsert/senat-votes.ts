/**
 * Insertion des scrutins publics du Sénat et des votes individuels
 * (`sources/senat-scrutins.ts`), appelé par `run-senat.ts` (`ingest:senat`).
 *
 * Tables écrites : `ballots`, `votes`.
 * Clés de rapprochement :
 * - scrutin : `ballots.an_id` (colonne partagée avec l'AN) porte ici la clé
 *   synthétique `senat-scrutin-<session>-<numéro>` ;
 * - vote : (ballot, official via `senat_id` = matricule).
 *
 * Insert-only pour les scrutins et les positions : un scrutin ou un vote déjà
 * connu ne voit jamais sa position réécrite. Seule exception : le numéro de
 * siège (`seat_number`, place le jour du vote) d'un vote existant est complété
 * ou corrigé, par une mise à jour groupée par scrutin qui ne touche que ce
 * champ. Un siège source absent ou invalide n'écrase jamais un siège connu.
 * Une seconde passe n'écrit donc rien. Les votes de sénateurs sans fiche sont
 * ignorés silencieusement.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, ballots, votes } from '@elupedia/shared';
import { eq, isNotNull, sql } from 'drizzle-orm';
import type { SenatScrutinWithVotes } from '../sources/senat-scrutins.js';
import { mapSenatVotePosition } from '../sources/senat-scrutins.js';
import { logger } from '../logger.js';
import { normalizeBallotResult } from './ballot-result.js';

/** Taille des INSERT et UPDATE groupés de votes (limite de paramètres Postgres). */
const VOTE_CHUNK_SIZE = 500;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Insère les scrutins et votes inconnus, complète les sièges manquants des
 * votes existants. Retourne le nombre de scrutins créés, de scrutins mis à
 * jour, de votes créés et de sièges complétés (`seats`).
 */
export async function upsertSenatVotes(
  db: NeonHttpDatabase,
  scrutins: SenatScrutinWithVotes[],
) {
  const summary = { ballots: 0, updated: 0, votes: 0, seats: 0 };

  const senators = await db
    .select({ id: officials.id, senatId: officials.senatId })
    .from(officials)
    .where(isNotNull(officials.senatId));
  const senatorByMatricule = new Map(
    senators.map((senator) => [senator.senatId as string, senator.id]),
  );

  for (const scrutin of scrutins) {
    const ballotAnId = `senat-scrutin-${scrutin.session}-${scrutin.number}`;
    const result = normalizeBallotResult(scrutin.result);

    const existingBallot = await db
      .select()
      .from(ballots)
      .where(eq(ballots.anId, ballotAnId))
      .limit(1);

    let ballotId: string;

    if (existingBallot.length > 0) {
      ballotId = existingBallot[0].id;
      // Rattrape les scrutins ingérés avant l'ajout de la colonne `result` et
      // ceux dont l'intitulé avait été tronqué (ancien parseur ligne à ligne).
      const patch: Partial<typeof ballots.$inferInsert> = {};
      if (result && existingBallot[0].result !== result) patch.result = result;
      if (existingBallot[0].title !== scrutin.title)
        patch.title = scrutin.title;
      // Les dates de séance aussi : l'ancien parseur prenait parfois une date
      // citée dans l'intitulé (« loi du 6 mars 2017 ») pour la date de séance.
      if (existingBallot[0].date !== scrutin.date) patch.date = scrutin.date;
      if (Object.keys(patch).length > 0) {
        await db
          .update(ballots)
          .set({ ...patch, updatedAt: new Date() })
          .where(eq(ballots.id, ballotId));
        summary.updated++;
      }
    } else {
      const [inserted] = await db
        .insert(ballots)
        .values({
          anId: ballotAnId,
          title: scrutin.title,
          date: scrutin.date,
          type: 'ordinaire',
          result,
        })
        .returning();
      ballotId = inserted!.id;
      summary.ballots++;
    }

    const existingVotes = await db
      .select({
        id: votes.id,
        officialId: votes.officialId,
        seatNumber: votes.seatNumber,
      })
      .from(votes)
      .where(eq(votes.ballotId, ballotId));
    const existingByOfficialId = new Map(
      existingVotes.map((vote) => [vote.officialId, vote]),
    );

    const newVoteRows: (typeof votes.$inferInsert)[] = [];
    const seatFills: { id: string; seatNumber: number }[] = [];
    const seenOfficialIds = new Set<string>();
    for (const vote of scrutin.votes) {
      const officialId = senatorByMatricule.get(vote.matricule);
      if (!officialId || seenOfficialIds.has(officialId)) continue;
      // Un même sénateur peut apparaître deux fois dans un scrutin source
      // (ex. vote par délégation) : on ne garde que la première position.
      seenOfficialIds.add(officialId);

      const existing = existingByOfficialId.get(officialId);
      if (!existing) {
        newVoteRows.push({
          ballotId,
          officialId,
          position: mapSenatVotePosition(vote.position),
          seatNumber: vote.seat,
        });
      } else if (vote.seat !== null && existing.seatNumber !== vote.seat) {
        seatFills.push({ id: existing.id, seatNumber: vote.seat });
      }
    }

    for (const voteChunk of chunk(newVoteRows, VOTE_CHUNK_SIZE)) {
      await db.insert(votes).values(voteChunk);
      summary.votes += voteChunk.length;
    }

    // Une mise à jour groupée par tranche : seul seat_number change.
    for (const fillChunk of chunk(seatFills, VOTE_CHUNK_SIZE)) {
      await db.execute(sql`
        UPDATE votes AS v
        SET seat_number = f.seat_number
        FROM (VALUES ${sql.join(
          fillChunk.map(
            (fill) => sql`(${fill.id}::uuid, ${fill.seatNumber}::integer)`,
          ),
          sql`, `,
        )}) AS f(id, seat_number)
        WHERE v.id = f.id
      `);
      summary.seats += fillChunk.length;
    }
  }

  logger.info(
    `Senate votes: ${summary.ballots} new ballots, ${summary.updated} updated, ${summary.votes} new votes, ${summary.seats} seats filled`,
  );
  return summary;
}
