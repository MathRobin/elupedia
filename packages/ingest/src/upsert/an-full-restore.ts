/**
 * Réparation de `officials.full` écrasé par le JSON Sénat (#486). Appelé par
 * `run-an-full-restore.ts` (`ingest:senat:restore-an-full`).
 *
 * Avant #486, `upsert/senators.ts` remplaçait `full` par le JSON Sénat pour
 * les fiches AN+Sénat (même `an_id` et `senat_id`). Le JSON AN d'origine
 * reste dans `data_provenance` (source « Assemblée nationale - Open Data »,
 * `source_table` = `officials`, clé = `an_id`), écrit à chaque run AN avec
 * le même `full` : c'est la source de la restauration.
 *
 * Règle : pour une fiche avec `an_id` ET `senat_id`, `full` doit valoir le
 * `raw_data` AN. Fiches sans provenance AN ou sans `raw_data` : non touchées
 * et listées. Idempotent : une fiche déjà identique n'est pas réécrite.
 *
 * Pièges :
 * - la comparaison est structurelle (`isDeepStrictEqual`), pas sur la chaîne
 *   JSON : jsonb ne garde pas l'ordre des clés ;
 * - ne restaure que `full` ; le JSON Sénat reste dans `data_provenance`
 *   (`source_table` = `senateurs`) ;
 * - écrit en base : `--dry-run` d'abord, sur la branche de dev.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials } from '@elupedia/shared';
import { eq } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';

export const AN_SOURCE_NAME = 'Assemblée nationale - Open Data';

/** Une fiche AN+Sénat, avec sa provenance AN (null si absente). */
export interface DualOfficialRow {
  officialId: string;
  firstName: string;
  lastName: string;
  anId: string;
  senatId: string;
  full: unknown;
  /** `raw_data` de la provenance AN, null si la ligne n'existe pas. */
  anRaw: unknown | null;
  hasAnProvenance: boolean;
}

export interface AnFullRestore {
  officialId: string;
  label: string;
  anId: string;
  senatId: string;
  anRaw: unknown;
}

export interface AnFullRestorePlan {
  restores: AnFullRestore[];
  /** Fiches déjà identiques au JSON AN. */
  unchanged: number;
  /** Fiches sans provenance AN ou avec `raw_data` nul : non touchées. */
  skipped: { officialId: string; label: string; anId: string }[];
}

/** Décide, sans écrire, quelles fiches doivent recevoir leur JSON AN. */
export function planAnFullRestores(rows: DualOfficialRow[]): AnFullRestorePlan {
  const plan: AnFullRestorePlan = { restores: [], unchanged: 0, skipped: [] };

  for (const row of rows) {
    const label = `${row.firstName} ${row.lastName}`;
    if (!row.hasAnProvenance || row.anRaw === null || row.anRaw === undefined) {
      plan.skipped.push({ officialId: row.officialId, label, anId: row.anId });
      continue;
    }
    if (isDeepStrictEqual(row.full, row.anRaw)) {
      plan.unchanged++;
      continue;
    }
    plan.restores.push({
      officialId: row.officialId,
      label,
      anId: row.anId,
      senatId: row.senatId,
      anRaw: row.anRaw,
    });
  }

  return plan;
}

/** Écrit `full` = JSON AN pour chaque fiche du plan. Idempotent. */
export async function applyAnFullRestores(
  db: NeonHttpDatabase,
  restores: AnFullRestore[],
): Promise<number> {
  for (const restore of restores) {
    await db
      .update(officials)
      .set({ full: restore.anRaw, updatedAt: new Date() })
      .where(eq(officials.id, restore.officialId));
  }
  return restores.length;
}
