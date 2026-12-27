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
 * `--list <fichier>` écrit la liste des seules fiches sur clé partagée (une
 * ligne par fiche), dans un fichier neuf hors du dépôt. Refusé si le chemin
 * est sous la racine du dépôt ou si le fichier existe déjà (écriture `wx`).
 *
 * Pièges :
 * - Le rapport donne des comptes. Les noms ne sortent que par `--list`, dans
 *   le fichier indiqué : ne jamais les coller dans le ticket.
 * - Un compte « clé partagée » ne prouve pas un mauvais rattachement : il
 *   borne le risque que la relecture doit lever.
 * - Le logger écrit sur stdout ; la liste n'y passe pas, elle va dans le fichier.
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from '@elupedia/shared';
import { officials, mandates } from '@elupedia/shared';
import { and, asc, gt, inArray } from 'drizzle-orm';
import { logger } from './logger.js';
import { DEFAULT_PAGE_SIZE, selectAllById } from './utils/paged-select.js';
import { nameKeyOf } from './upsert/senat-mandats-2026.js';
import { assertAbsent, writeNewFile } from './official-slug-suffix-files.js';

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

/** Lignes de la liste TSV : une par fiche sur clé partagée (les autres ne sont pas listées). */
export function formatAuditList(
  cases: readonly HomonymAuditReport['sharedCases'][number][],
): string {
  const lines = ['officiel_id\tcle_nom_prenom\tdate_naissance\tindicateurs'];
  for (const entry of cases) {
    const flags = [
      entry.senateurActive ? 'senateur-actif' : '',
      entry.senateur2026 ? 'senateur-2026' : '',
      entry.deputeClosedAtStart ? 'depute-clos-2026' : '',
    ]
      .filter(Boolean)
      .join(',');
    lines.push(
      `${entry.officialId}\t${entry.nameKey}\t${entry.birthDate ?? 'sans-naissance'}\t${flags}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Racine du dépôt : premier dossier parent qui contient `.git` (dossier ou fichier de worktree). */
export function findRepoRoot(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Chemin absolu du fichier `--list`. Refusé s'il est sous la racine du dépôt :
 * la liste contient des noms, elle ne va jamais dans le dépôt.
 */
export function resolveListFile(path: string, repoRoot: string | null): string {
  const absolute = resolve(path);
  if (
    repoRoot !== null &&
    (absolute === repoRoot || absolute.startsWith(repoRoot + sep))
  ) {
    throw new Error(
      `--list refusé : ${absolute} est sous la racine du dépôt. La liste contient des noms : l'écrire hors du dépôt.`,
    );
  }
  return absolute;
}

/** Source des lectures paginées (keyset par id). Injectable pour les tests. */
export interface AuditSource {
  officialsPage(
    afterId: string | null,
    limit: number,
  ): Promise<AuditOfficial[]>;
  mandatesPage(afterId: string | null, limit: number): Promise<AuditMandate[]>;
}

export interface SenatAuditOptions {
  /** Chemin du fichier `--list` (écrit hors dépôt, refusé s'il existe déjà). */
  listFile?: string;
  /** DATABASE_URL explicite ; à défaut, la variable d'environnement. */
  databaseUrl?: string;
  /** Source de lecture ; par défaut, la base (`databaseUrl`). */
  source?: AuditSource;
  /** Taille de page des lectures (tests). */
  pageSize?: number;
  /** Racine du dépôt (tests) ; par défaut, détectée depuis ce fichier. */
  repoRoot?: string;
}

function dbSource(databaseUrl: string): AuditSource {
  const db = createDb(databaseUrl);
  return {
    officialsPage: async (afterId, limit) =>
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
    mandatesPage: async (afterId, limit) =>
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
  };
}

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Lit la base en lecture seule, calcule le rapport et, avec `listFile`,
 * écrit la liste hors dépôt. Sans DATABASE_URL ni source, lève une erreur claire.
 */
export async function runSenatAuditHomonyms(
  options: SenatAuditOptions = {},
): Promise<HomonymAuditReport> {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (!options.source && !databaseUrl) {
    throw new Error(
      "DATABASE_URL absente de l'environnement : commande non lancée. Passer la base de dev explicitement (le .env racine pointe vers la prod).",
    );
  }

  const repoRoot = options.repoRoot ?? findRepoRoot(HERE);
  let listFile: string | null = null;
  if (options.listFile !== undefined) {
    listFile = resolveListFile(options.listFile, repoRoot);
    if (repoRoot === null) {
      logger.warn(
        'Racine du dépôt introuvable : contrôle du chemin de --list non effectué.',
      );
    }
    assertAbsent(listFile);
  }

  const source = options.source ?? dbSource(databaseUrl!);
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const officialRows = await selectAllById(
    (afterId, limit) => source.officialsPage(afterId, limit),
    pageSize,
  );
  const mandateRows = await selectAllById(
    (afterId, limit) => source.mandatesPage(afterId, limit),
    pageSize,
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
  if (listFile !== null) {
    writeNewFile(listFile, formatAuditList(report.sharedCases));
    logger.info(
      `Liste écrite hors dépôt : ${listFile} (${report.sharedCases.length} fiches sur clé partagée)`,
    );
  }
  return report;
}
