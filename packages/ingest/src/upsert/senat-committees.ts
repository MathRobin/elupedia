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
 * Les lignes de la source sont d'abord consolidées par clé (`committee-role.ts`),
 * puis comparées une seule fois à la base : la source publie une ligne par
 * fonction, et sans cette étape une même appartenance produisait plusieurs
 * INSERT, ou plusieurs UPDATE successifs sur la même ligne au rôle arbitraire.
 *
 * Idempotent : seules `end_date`, `type` et `role` sont réécrites sur une
 * ligne connue, et `role` n'est jamais effacé par une source qui ne le
 * fournit plus. Les sénateurs sans fiche `officials` sont comptés en
 * `skipped`.
 *
 * Pièges :
 * - Les doublons déjà en base (même clé, deux lignes) ne sont pas résorbés
 *   ici : la map ne retient qu'une ligne par clé, l'autre n'est jamais revue.
 *   Ils ont été supprimés une fois à la main, voir docs/KNOWN-ISSUES.md.
 * - Aucune clé n'a deux types différents dans la source (vérifié au
 *   30/11/2026), d'où le premier type rencontré conservé à la consolidation.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, committees } from '@elupedia/shared';
import { eq } from 'drizzle-orm';
import type { SenateurCommittees } from '../sources/senat-commissions.js';
import { pickRole, pickEndDate } from './committee-role.js';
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

/** Appartenance consolidée : une par (élu, organe, date de début). */
interface DesiredCommittee {
  officialId: string;
  name: string;
  type: string;
  role: string | null;
  startDate: string;
  endDate: string | null;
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

  // Consolidation de la source : une appartenance par clé, rôle le plus élevé.
  const desiredByKey = new Map<string, DesiredCommittee>();

  for (const senateur of senateurCommittees) {
    const officialId = officialByMatricule.get(senateur.matricule.trim());
    if (!officialId) {
      summary.skipped += senateur.committees.length;
      continue;
    }

    for (const item of senateur.committees) {
      const key = `${officialId}|${item.name}|${item.start_date}`;
      const current = desiredByKey.get(key);

      if (!current) {
        desiredByKey.set(key, {
          officialId,
          name: item.name,
          type: item.type,
          role: item.role ?? null,
          startDate: item.start_date,
          endDate: item.end_date ?? null,
        });
        continue;
      }

      current.role = pickRole(current.role, item.role ?? null);
      current.endDate = pickEndDate(current.endDate, item.end_date ?? null);
    }
  }

  const allCommittees = await db.select().from(committees);
  const existingByKey = new Map<string, typeof committees.$inferSelect>();
  for (const committee of allCommittees) {
    existingByKey.set(
      `${committee.officialId}|${committee.name}|${committee.startDate}`,
      committee,
    );
  }

  const newRows: (typeof committees.$inferInsert)[] = [];

  for (const [key, desired] of desiredByKey) {
    const existing = existingByKey.get(key);

    if (!existing) {
      newRows.push({
        officialId: desired.officialId,
        name: desired.name,
        type: desired.type,
        role: desired.role,
        startDate: desired.startDate,
        endDate: desired.endDate,
      });
      summary.created++;
    } else if (
      existing.endDate !== desired.endDate ||
      existing.type !== desired.type ||
      (desired.role && existing.role !== desired.role)
    ) {
      await db
        .update(committees)
        .set({
          endDate: desired.endDate,
          type: desired.type,
          role: desired.role ?? existing.role,
          updatedAt: new Date(),
        })
        .where(eq(committees.id, existing.id));
      summary.updated++;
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
