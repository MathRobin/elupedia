/**
 * Upsert des commissions et délégations des sénateurs (open data Sénat,
 * `sources/senat-commissions.ts`), appelé par `run-senat.ts` (`ingest:senat`).
 *
 * Table écrite : `committees`.
 * Clé de rapprochement : official (via `senat_id` = matricule, trimé car la
 * source a des espaces parasites) + nom + date de début. Le type est
 * volontairement hors clé : les libellés `Type_commission` du Sénat sont
 * instables et leur projection a déjà été corrigée (voir TYPE_MAP dans
 * sources/senat-commissions.ts), donc une ligne connue doit être réétiquetée
 * plutôt que dupliquée sous un nouveau type.
 *
 * Idempotent : seules `end_date`, `type` et `role` sont réécrites sur une
 * ligne connue, et `role` n'est jamais effacé par une source qui ne le
 * fournit plus. Les sénateurs sans fiche `officials` sont comptés en
 * `skipped`.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, committees } from '@elupedia/shared';
import { eq } from 'drizzle-orm';
import type { SenateurCommittees } from '../sources/senat-commissions.js';
import { logger } from '../logger.js';

/** Taille des INSERT groupés (limite de paramètres Postgres). */
const INSERT_CHUNK_SIZE = 500;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Upsert des commissions sénatoriales. Écrit dans `committees`. Retourne le
 * nombre de lignes créées, mises à jour et ignorées.
 */
export async function upsertSenatCommittees(
  db: NeonHttpDatabase,
  senateurCommittees: SenateurCommittees[],
) {
  const summary = { created: 0, updated: 0, skipped: 0 };

  const officialRows = await db
    .select({ id: officials.id, senatId: officials.senatId })
    .from(officials);

  const officialByMatricule = new Map<string, string>();
  for (const row of officialRows) {
    if (row.senatId) {
      officialByMatricule.set(row.senatId.trim(), row.id);
    }
  }

  logger.info(
    `  Officials cache: ${officialByMatricule.size} sénateurs mappés`,
  );

  const allCommittees = await db.select().from(committees);
  const existingByKey = new Map<string, typeof committees.$inferSelect>();
  for (const committee of allCommittees) {
    existingByKey.set(
      `${committee.officialId}|${committee.name}|${committee.startDate}`,
      committee,
    );
  }

  const newRows: (typeof committees.$inferInsert)[] = [];

  for (const senateur of senateurCommittees) {
    const officialId = officialByMatricule.get(senateur.matricule.trim());
    if (!officialId) {
      summary.skipped += senateur.committees.length;
      continue;
    }

    for (const item of senateur.committees) {
      const key = `${officialId}|${item.name}|${item.start_date}`;
      const existing = existingByKey.get(key);

      if (!existing) {
        newRows.push({
          officialId,
          name: item.name,
          type: item.type,
          role: item.role ?? null,
          startDate: item.start_date,
          endDate: item.end_date ?? null,
        });
        summary.created++;
      } else if (
        existing.endDate !== (item.end_date ?? null) ||
        existing.type !== item.type ||
        (item.role && existing.role !== item.role)
      ) {
        await db
          .update(committees)
          .set({
            endDate: item.end_date ?? null,
            type: item.type,
            role: item.role ?? existing.role,
            updatedAt: new Date(),
          })
          .where(eq(committees.id, existing.id));
        summary.updated++;
      }
    }
  }

  for (const rowChunk of chunk(newRows, INSERT_CHUNK_SIZE)) {
    await db.insert(committees).values(rowChunk);
  }

  logger.info(
    `Sénat committees: ${summary.created} created, ${summary.updated} updated, ${summary.skipped} skipped`,
  );
  return summary;
}
