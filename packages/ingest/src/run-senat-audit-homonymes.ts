/**
 * Audit en lecture seule des homonymes sur les mandats sénateur (#609) :
 * combien de mandats sénateur, de mandats de député clos à la même date, et
 * de fiches reposent sur une clé nom + prénom partagée par plusieurs fiches.
 * Aucune écriture. Appelé par `main-senat-audit-homonymes.ts`
 * (`ingest:senat:audit-homonymes`). Voir docs/INGEST.md.
 *
 * Lectures : `officials` (id, nom, prénom, date de naissance, matricules) et
 * `mandates` (type senateur ou depute) par pages (`utils/paged-select.ts`),
 * car une lecture sans limite sur la base de prod dépasse la limite de 64 MiB
 * du driver Neon HTTP (voir docs/KNOWN-ISSUES.md).
 *
 * Pièges :
 * - Le rapport donne des comptes. Les noms ne sortent que si `list` est
 *   demandé, à rediriger hors du dépôt : ne jamais les coller dans le ticket.
 * - Un compte « clé partagée » ne prouve pas un mauvais rattachement : il
 *   borne le risque que la relecture doit lever.
 */
import { createDb } from '@elupedia/shared';
import { officials, mandates } from '@elupedia/shared';
import { and, asc, gt, inArray } from 'drizzle-orm';
import { logger } from './logger.js';
import { selectAllById } from './utils/paged-select.js';
import { nameKeyOf } from './upsert/senat-mandats-2026.js';

/** Début des mandats issus des sénatoriales 2026 (même date que l'upsert). */
export const SENAT_2026_START = '2026-10-01';

export interface AuditOfficial {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  anId: string | null;
  senatId: string | null;
}

export interface AuditMandate {
  id: string;
  officialId: string;
  type: string;
  startDate: string;
  endDate: string | null;
}

export interface HomonymAuditReport {
  officialsTotal: number;
  /** Clés nom + prénom portées par au moins deux fiches. */
  sharedKeys: number;
  /** Fiches appartenant à une clé partagée. */
  officialsInSharedKeys: number;
  /** Clés partagées dont une fiche au moins porte un matricule Sénat ou AN. */
  sharedKeysWithSourceId: number;
  senateurActiveTotal: number;
  /** Mandats sénateur actifs dont la fiche est dans une clé partagée. */
  senateurActiveOnSharedKey: number;
  /** Mandats sénateur actifs ouverts en 2026 (élus de septembre 2026). */
  senateur2026Total: number;
  senateur2026OnSharedKey: number;
  /** Mandats de député clos à 2026-10-01 (clôture faite par l'upsert). */
  deputeClosedAtStart: number;
  deputeClosedAtStartOnSharedKey: number;
  /** Détail des cas dans une clé partagée (pour la liste hors dépôt). */
  sharedCases: {
    officialId: string;
    nameKey: string;
    birthDate: string | null;
    senateurActive: boolean;
    senateur2026: boolean;
    deputeClosedAtStart: boolean;
  }[];
}

/**
 * Calcule le rapport à partir des fiches et des mandats lus. Pur : pas de
 * base, testable.
 */
export function auditSenatHomonyms(
  officialRows: AuditOfficial[],
  mandateRows: AuditMandate[],
): HomonymAuditReport {
  const keyById = new Map<string, string>();
  const officialById = new Map<string, AuditOfficial>();
  const byKey = new Map<string, AuditOfficial[]>();
  for (const official of officialRows) {
    const key = nameKeyOf(official.lastName, official.firstName);
    keyById.set(official.id, key);
    officialById.set(official.id, official);
    byKey.set(key, [...(byKey.get(key) ?? []), official]);
  }
  const sharedKeySet = new Set(
    [...byKey.entries()].filter(([, list]) => list.length > 1).map(([k]) => k),
  );
  const sharedKeysWithSourceId = [...sharedKeySet].filter((key) =>
    byKey.get(key)!.some((o) => o.senatId !== null || o.anId !== null),
  ).length;

  const isShared = (officialId: string) =>
    sharedKeySet.has(keyById.get(officialId) ?? '');

  const report: HomonymAuditReport = {
    officialsTotal: officialRows.length,
    sharedKeys: sharedKeySet.size,
    officialsInSharedKeys: officialRows.filter((o) =>
      sharedKeySet.has(keyById.get(o.id) ?? ''),
    ).length,
    sharedKeysWithSourceId,
    senateurActiveTotal: 0,
    senateurActiveOnSharedKey: 0,
    senateur2026Total: 0,
    senateur2026OnSharedKey: 0,
    deputeClosedAtStart: 0,
    deputeClosedAtStartOnSharedKey: 0,
    sharedCases: [],
  };

  const caseByOfficial = new Map<
    string,
    HomonymAuditReport['sharedCases'][number]
  >();
  const caseFor = (officialId: string) => {
    let entry = caseByOfficial.get(officialId);
    if (!entry) {
      const official = officialById.get(officialId);
      entry = {
        officialId,
        nameKey: keyById.get(officialId) ?? '',
        birthDate: official?.birthDate ?? null,
        senateurActive: false,
        senateur2026: false,
        deputeClosedAtStart: false,
      };
      caseByOfficial.set(officialId, entry);
    }
    return entry;
  };

  for (const mandate of mandateRows) {
    if (mandate.type === 'senateur' && mandate.endDate === null) {
      report.senateurActiveTotal++;
      const shared = isShared(mandate.officialId);
      if (shared) {
        report.senateurActiveOnSharedKey++;
        caseFor(mandate.officialId).senateurActive = true;
      }
      if (mandate.startDate >= SENAT_2026_START) {
        report.senateur2026Total++;
        if (shared) {
          report.senateur2026OnSharedKey++;
          caseFor(mandate.officialId).senateur2026 = true;
        }
      }
    } else if (
      mandate.type === 'depute' &&
      mandate.endDate === SENAT_2026_START
    ) {
      report.deputeClosedAtStart++;
      if (isShared(mandate.officialId)) {
        report.deputeClosedAtStartOnSharedKey++;
        caseFor(mandate.officialId).deputeClosedAtStart = true;
      }
    }
  }

  report.sharedCases = [...caseByOfficial.values()].sort((a, b) =>
    a.nameKey.localeCompare(b.nameKey),
  );
  return report;
}

/** Lit la base en lecture seule, puis affiche le rapport. */
export async function runSenatAuditHomonyms(options: {
  databaseUrl?: string;
  list: boolean;
}): Promise<HomonymAuditReport> {
  const db = createDb(options.databaseUrl);

  const officialRows = await selectAllById(async (afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
        birthDate: officials.birthDate,
        anId: officials.anId,
        senatId: officials.senatId,
      })
      .from(officials)
      .where(afterId ? gt(officials.id, afterId) : undefined)
      .orderBy(asc(officials.id))
      .limit(limit),
  );

  const mandateRows = await selectAllById(async (afterId, limit) =>
    db
      .select({
        id: mandates.id,
        officialId: mandates.officialId,
        type: mandates.type,
        startDate: mandates.startDate,
        endDate: mandates.endDate,
      })
      .from(mandates)
      .where(
        and(
          inArray(mandates.type, ['senateur', 'depute']),
          afterId ? gt(mandates.id, afterId) : undefined,
        ),
      )
      .orderBy(asc(mandates.id))
      .limit(limit),
  );

  const report = auditSenatHomonyms(officialRows, mandateRows);
  logger.info(
    `Audit homonymes sénat (lecture seule) : ${report.officialsTotal} fiches, ` +
      `${report.sharedKeys} clés nom+prénom partagées (${report.officialsInSharedKeys} fiches, ` +
      `${report.sharedKeysWithSourceId} avec matricule source)`,
  );
  logger.info(
    `  Sénateurs actifs : ${report.senateurActiveTotal}, dont ${report.senateurActiveOnSharedKey} sur une clé partagée`,
  );
  logger.info(
    `  Sénateurs ouverts en 2026 : ${report.senateur2026Total}, dont ${report.senateur2026OnSharedKey} sur une clé partagée`,
  );
  logger.info(
    `  Mandats de député clos au ${SENAT_2026_START} : ${report.deputeClosedAtStart}, ` +
      `dont ${report.deputeClosedAtStartOnSharedKey} sur une clé partagée`,
  );
  if (options.list) {
    for (const entry of report.sharedCases) {
      const flags = [
        entry.senateurActive ? 'senateur-actif' : '',
        entry.senateur2026 ? 'senateur-2026' : '',
        entry.deputeClosedAtStart ? 'depute-clos-2026' : '',
      ]
        .filter(Boolean)
        .join(',');
      // Sortie volontaire sur stdout (la commande l'écrit hors dépôt).
      console.log(
        `${entry.officialId}\t${entry.nameKey}\t${entry.birthDate ?? 'sans-naissance'}\t${flags}`,
      );
    }
  }
  return report;
}
