/**
 * Résultats des élections européennes du 9 juin 2024 : score national de
 * chaque liste, rattaché à sa tête de liste dans `electoral_results`
 * (`sources/europeennes-2024.ts`).
 *
 * Modèle : une ligne par tête de liste rattachée à une fiche `officials`,
 * `election_type = 'européennes'`, tour 1, `score_percent` = voix de la liste
 * / total national des exprimés, `opponent_count` = nombre des autres listes.
 * Les autres candidats de la liste ne reçoivent aucune ligne.
 *
 * Rapprochement tête de liste → fiche : nom et prénom (resolveOfficial, sans
 * département : une seule fiche de même nom et prénom suffit). Une tête sans
 * fiche, ou à homonymes, est comptée en `unresolved` et ignorée.
 *
 * Idempotent : clé (official, election_type, election_date, round) ; une ligne
 * existante est réécrite (score, adversaires) sans comparaison préalable.
 *
 * Tables écrites : `electoral_results`, `data_provenance`.
 * Appelé par run-europe.ts (étape `europeennes-resultats`).
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, electoralResults } from '@elupedia/shared';
import { and, eq } from 'drizzle-orm';
import {
  ELECTION_DATE,
  ELECTION_TYPE,
  type NationalResults,
  type TeteDeListe,
} from '../sources/europeennes-2024.js';
import {
  buildOfficialIndex,
  resolveOfficial,
  splitUppercaseLastName,
  type OfficialIndex,
} from '../official-resolver.js';
import { writeProvenance } from './provenance.js';

const SOURCE_TABLE = 'europe_electoral_results';
const SOURCE_NAME =
  "Ministère de l'Intérieur - Résultats des élections européennes du 9 juin 2024 (data.gouv.fr)";
const SOURCE_URL =
  'https://www.data.gouv.fr/datasets/666b1337471f4fe2f19f2573/';
const LEGAL_BASIS =
  'Résultats électoraux publiés (art. L311-1 CRPA, données publiques)';

export interface EuropeanResultRow {
  officialId: string;
  panneau: number;
  listName: string;
  teteDeListe: string;
  voix: number;
  scorePercent: number;
  opponentCount: number;
}

export interface EuropeanResultPlan {
  rows: EuropeanResultRow[];
  /** Têtes de liste non rattachées (absentes, homonymes, nom illisible). */
  unresolved: { panneau: number; teteDeListe: string; reason: string }[];
}

/**
 * Têtes de liste à homonymes, désignées à la main (validé par le
 * mainteneur) : panneau → id de la fiche. Le nom ne départage pas ces fiches.
 * Une désignation court-circuite le rapprochement par nom.
 */
export const OFFICIAL_OVERRIDES: Readonly<Record<number, string>> = {
  // LASSALLE Jean : deux fiches « Jean Lassalle » / « LASSALLE » (homonymes).
  29: '6b0eb7a2-8b1c-431a-967d-c5093467c5f0',
  // LACROIX Guillaume : deux fiches « LACROIX » (homonymes, même région).
  31: '6af520a2-c19c-49f2-a669-6ac8db6561cf',
};

/**
 * Associe chaque tête de liste à sa fiche et calcule le score de sa liste.
 * Fonction pure : l'index des fiches est fourni par l'appelant.
 */
export function planEuropeanResults(
  national: NationalResults,
  tetes: TeteDeListe[],
  index: OfficialIndex,
): EuropeanResultPlan {
  const votesByPanneau = new Map(
    national.lists.map((l) => [l.panneau, l.voix]),
  );
  const opponentCount = Math.max(national.lists.length - 1, 0);
  const plan: EuropeanResultPlan = { rows: [], unresolved: [] };

  for (const tete of tetes) {
    const voix = votesByPanneau.get(tete.panneau);
    if (voix === undefined) {
      plan.unresolved.push({
        panneau: tete.panneau,
        teteDeListe: tete.teteDeListe,
        reason: 'panneau absent du CSV',
      });
      continue;
    }

    const overriddenId: string | undefined = OFFICIAL_OVERRIDES[tete.panneau];
    if (overriddenId !== undefined) {
      plan.rows.push({
        officialId: overriddenId,
        panneau: tete.panneau,
        listName: tete.nomOfficiel,
        teteDeListe: tete.teteDeListe,
        voix,
        scorePercent: (voix / national.exprimes) * 100,
        opponentCount,
      });
      continue;
    }

    const name = splitUppercaseLastName(tete.teteDeListe);
    if (!name) {
      plan.unresolved.push({
        panneau: tete.panneau,
        teteDeListe: tete.teteDeListe,
        reason: 'nom non découpable (convention NOM Prénom)',
      });
      continue;
    }

    const resolution = resolveOfficial(
      index,
      name.lastName,
      name.firstName,
      null,
    );
    if (resolution === 'no_match' || resolution === 'ambiguous') {
      plan.unresolved.push({
        panneau: tete.panneau,
        teteDeListe: tete.teteDeListe,
        reason: resolution === 'no_match' ? 'aucune fiche' : 'homonymes',
      });
      continue;
    }

    plan.rows.push({
      officialId: resolution.officialId,
      panneau: tete.panneau,
      listName: tete.nomOfficiel,
      teteDeListe: tete.teteDeListe,
      voix,
      scorePercent: (voix / national.exprimes) * 100,
      opponentCount,
    });
  }
  return plan;
}

/** Index des fiches (nom, prénom) pour le rapprochement des têtes de liste. */
export async function loadOfficialIndexForLists(
  db: NeonHttpDatabase,
): Promise<OfficialIndex> {
  const rows = await db
    .select({
      id: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
    })
    .from(officials);
  return buildOfficialIndex(rows, []);
}

/**
 * Écrit les lignes planifiées dans `electoral_results` et leur provenance.
 * Retourne les compteurs created / updated.
 */
export async function upsertEuropeanResults(
  db: NeonHttpDatabase,
  rows: EuropeanResultRow[],
): Promise<{ created: number; updated: number }> {
  const summary = { created: 0, updated: 0 };

  for (const row of rows) {
    const existing = await db
      .select({ id: electoralResults.id })
      .from(electoralResults)
      .where(
        and(
          eq(electoralResults.officialId, row.officialId),
          eq(electoralResults.electionType, ELECTION_TYPE),
          eq(electoralResults.electionDate, ELECTION_DATE),
          eq(electoralResults.round, 1),
        ),
      )
      .limit(1);

    if (existing.length === 0) {
      await db.insert(electoralResults).values({
        officialId: row.officialId,
        electionType: ELECTION_TYPE,
        electionDate: ELECTION_DATE,
        round: 1,
        scorePercent: row.scorePercent,
        opponentCount: row.opponentCount,
      });
      summary.created++;
    } else {
      await db
        .update(electoralResults)
        .set({
          scorePercent: row.scorePercent,
          opponentCount: row.opponentCount,
          updatedAt: new Date(),
        })
        .where(eq(electoralResults.id, existing[0].id));
      summary.updated++;
    }

    await writeProvenance(db, {
      sourceTable: SOURCE_TABLE,
      sourceRecordId: `${ELECTION_DATE}:${row.panneau}`,
      sourceName: SOURCE_NAME,
      sourceUrl: SOURCE_URL,
      legalBasis: LEGAL_BASIS,
      rawData: {
        panneau: row.panneau,
        liste: row.listName,
        tete_de_liste: row.teteDeListe,
        voix: row.voix,
        score_percent: row.scorePercent,
        opponent_count: row.opponentCount,
      },
    });
  }
  return summary;
}
