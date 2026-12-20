/**
 * Upsert des appartenances des députés aux commissions et organes de
 * l'Assemblée (table `committees`) à partir de `sources/an-commissions.ts`.
 * Appelé par `run-an.ts`.
 *
 * Clé de rapprochement : (official_id, name, type, start_date) — un même
 * député peut siéger plusieurs fois dans la même commission à des périodes
 * différentes, d'où la date de début dans la clé. L'official est retrouvé
 * par `officials.an_id`.
 *
 * Les mandats de la source sont d'abord consolidés par clé
 * (`committee-role.ts`), puis comparés une seule fois à la base : un député
 * peut avoir deux mandats dans le même organe aux mêmes dates (une
 * présidence et une simple appartenance, par exemple), et sans cette étape
 * la même appartenance produisait deux INSERT.
 *
 * Idempotent : une ligne existante n'est mise à jour que si `end_date`,
 * `role` ou `an_uid` a changé. Un `an_uid` ou un `role` déjà en base n'est
 * jamais effacé par une source qui ne le fournit plus.
 * Les anciens libellés doublonnés (« nom » / « nom (abrégé) ») sont traités
 * à part par `dedupe:committees`, pas ici.
 *
 * Piège : les doublons déjà en base (même clé, deux lignes) ne sont pas
 * résorbés ici, la map ne retenant qu'une ligne par clé. Ils ont été
 * supprimés une fois à la main, voir docs/KNOWN-ISSUES.md.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, committees } from '@elupedia/shared';
import { eq, gt } from 'drizzle-orm';
import type { DeputeCommittees } from '../sources/an-commissions.js';
import { pickRole, pickEndDate } from './committee-role.js';
import { logger } from '../logger.js';
import { putIfAbsent, selectAllById } from '../utils/paged-select.js';

// Taille max d'un INSERT multi-lignes.
const INSERT_CHUNK_SIZE = 500;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function committeeKey(
  officialId: string,
  name: string,
  type: string,
  startDate: string,
): string {
  return `${officialId}|${name}|${type}|${startDate}`;
}

/** Appartenance consolidée : une par (élu, organe, type, date de début). */
interface DesiredCommittee {
  officialId: string;
  name: string;
  type: string;
  role: string | null;
  anUid: string | null;
  startDate: string;
  endDate: string | null;
}

/**
 * Insère les nouvelles appartenances et met à jour date de fin / rôle /
 * an_uid des existantes (écriture DB). Retourne les compteurs
 * created / updated.
 */
export async function upsertCommittees(
  db: NeonHttpDatabase,
  deputeCommittees: DeputeCommittees[],
) {
  const summary = { created: 0, updated: 0 };

  // Lecture paginée (#575) ; clé en double : la fiche d'id le plus petit gagne.
  const allOfficials = await selectAllById((afterId, limit) =>
    db
      .select({ id: officials.id, anId: officials.anId })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );
  const officialByAnId = new Map<string, string>();
  for (const official of allOfficials) {
    if (official.anId) putIfAbsent(officialByAnId, official.anId, official.id);
  }

  logger.info(`  ${deputeCommittees.length} deputes to process`);

  // Consolidation de la source : une appartenance par clé, rôle le plus élevé.
  const desiredByKey = new Map<string, DesiredCommittee>();

  for (const depute of deputeCommittees) {
    const officialId = officialByAnId.get(depute.id_an);
    if (!officialId) continue;

    for (const item of depute.committees) {
      const key = committeeKey(
        officialId,
        item.name,
        item.type,
        item.start_date,
      );
      const current = desiredByKey.get(key);

      if (!current) {
        desiredByKey.set(key, {
          officialId,
          name: item.name,
          type: item.type,
          role: item.role ?? null,
          anUid: item.an_uid ?? null,
          startDate: item.start_date,
          endDate: item.end_date ?? null,
        });
        continue;
      }

      current.role = pickRole(current.role, item.role ?? null);
      current.endDate = pickEndDate(current.endDate, item.end_date ?? null);
      current.anUid = current.anUid ?? item.an_uid ?? null;
    }
  }

  const allCommittees = await db.select().from(committees);
  const existingByKey = new Map<string, typeof committees.$inferSelect>();
  for (const committee of allCommittees) {
    existingByKey.set(
      committeeKey(
        committee.officialId,
        committee.name,
        committee.type,
        committee.startDate,
      ),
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
        anUid: desired.anUid,
        startDate: desired.startDate,
        endDate: desired.endDate,
      });
      summary.created++;
      continue;
    }

    if (
      existing.endDate === desired.endDate &&
      !(desired.anUid && existing.anUid !== desired.anUid) &&
      !(desired.role && existing.role !== desired.role)
    ) {
      continue;
    }

    try {
      await db
        .update(committees)
        .set({
          endDate: desired.endDate,
          role: desired.role ?? existing.role,
          anUid: desired.anUid ?? existing.anUid,
          updatedAt: new Date(),
        })
        .where(eq(committees.id, existing.id));
      summary.updated++;
    } catch (error) {
      logger.error(
        `  Failed updating committee ${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  for (const rowChunk of chunk(newRows, INSERT_CHUNK_SIZE)) {
    await db.insert(committees).values(rowChunk);
  }

  logger.info(
    `Committees: ${summary.created} created, ${summary.updated} updated`,
  );
  return summary;
}
