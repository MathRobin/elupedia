/**
 * Rattrapage du crédit des photos Wikimedia Commons déjà en base (#727).
 *
 * Table écrite : `officials`, colonnes `photo_credit_*` uniquement. La photo
 * (`photo_url`, `s3_photo_url`) n'est jamais modifiée. Sélection : toutes les
 * fiches dont `photo_url` est Commons. Une fiche dont le crédit lu sur Commons
 * est déjà en base n'est pas réécrite : relancer le script est sans effet.
 *
 * Fonctions pures (testées) : `planCreditUpdates` (ce qui changerait),
 * `parseCreditBackup` (lecture de la sauvegarde). Accès base : `selectCommonsCreditRows`,
 * `writeCredits`, `restoreCredits`. Orchestré par `run-photo-credits.ts`.
 *
 * Pièges :
 * - Écritures non transactionnelles (driver HTTP Neon), une fiche après l'autre.
 *   Une interruption laisse des fiches créditées et d'autres non : relancer
 *   l'apply reprend là où il s'est arrêté, sans toucher aux fiches déjà faites.
 * - `--restore` n'écrase pas une valeur changée depuis `--apply` (`planRestore`).
 * - La sauvegarde contient des identifiants d'élus : fichier neuf, hors du dépôt
 *   (`assertBackupOutsideRepo`).
 * - Un fichier absent de Commons ou un lot en échec n'écrit rien pour cette
 *   fiche : elle reste à rattraper au run suivant.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { asc, eq, sql } from 'drizzle-orm';
import {
  officials,
  commonsFileNameFromUrl,
  type CommonsCredit,
} from '@elupedia/shared';

/** Valeurs des colonnes de crédit d'une fiche. */
export interface CreditValues {
  photoCreditAuthor: string | null;
  photoCreditLicense: string | null;
  photoCreditLicenseUrl: string | null;
  photoCreditSourceUrl: string | null;
}

/** Fiche Commons à rattraper, avec ses valeurs actuelles. */
export interface CreditCandidate extends CreditValues {
  id: string;
  photoUrl: string;
}

export interface CreditUpdate {
  id: string;
  previous: CreditValues;
  next: CreditValues;
}

export interface CreditPlan {
  /** Fiches dont le crédit est lu et différent de l'existant. */
  updates: CreditUpdate[];
  /** Fiches Commons sans crédit lisible, par cause. */
  skipped: {
    noFileName: number;
    missingOnCommons: number;
    batchFailed: number;
  };
  /** Parmi `updates` : auteur absent (affichage « Photo : Wikimedia Commons »). */
  withoutAuthor: number;
  /** Parmi `updates` : licence absente. */
  withoutLicense: number;
}

/**
 * Fichier de sauvegarde écrit avant `--apply`, lu par `--restore`. `previous` :
 * valeurs avant écriture ; `next` : valeurs écrites par `--apply`. `--restore`
 * ne remet `previous` que si la fiche porte encore `next`.
 */
export interface CreditBackup {
  kind: 'photo-credits';
  createdAt: string;
  entries: Array<{ id: string; previous: CreditValues; next: CreditValues }>;
}

const EMPTY_VALUES: CreditValues = {
  photoCreditAuthor: null,
  photoCreditLicense: null,
  photoCreditLicenseUrl: null,
  photoCreditSourceUrl: null,
};

function valuesOf(candidate: CreditCandidate): CreditValues {
  return {
    photoCreditAuthor: candidate.photoCreditAuthor,
    photoCreditLicense: candidate.photoCreditLicense,
    photoCreditLicenseUrl: candidate.photoCreditLicenseUrl,
    photoCreditSourceUrl: candidate.photoCreditSourceUrl,
  };
}

function creditToValues(credit: CommonsCredit): CreditValues {
  return {
    photoCreditAuthor: credit.author,
    photoCreditLicense: credit.license,
    photoCreditLicenseUrl: credit.licenseUrl,
    photoCreditSourceUrl: credit.sourceUrl,
  };
}

function sameValues(a: CreditValues, b: CreditValues): boolean {
  return (
    a.photoCreditAuthor === b.photoCreditAuthor &&
    a.photoCreditLicense === b.photoCreditLicense &&
    a.photoCreditLicenseUrl === b.photoCreditLicenseUrl &&
    a.photoCreditSourceUrl === b.photoCreditSourceUrl
  );
}

/**
 * Ce qui changerait : pour chaque fiche Commons, le crédit lu sur Commons
 * (`credits`, par nom de fichier) comparé aux valeurs actuelles. Les fiches
 * sans crédit lisible sont comptées par cause, jamais écrites.
 */
export function planCreditUpdates(
  candidates: CreditCandidate[],
  credits: Map<string, CommonsCredit>,
  failedFiles: string[],
): CreditPlan {
  const failed = new Set(failedFiles);
  const plan: CreditPlan = {
    updates: [],
    skipped: { noFileName: 0, missingOnCommons: 0, batchFailed: 0 },
    withoutAuthor: 0,
    withoutLicense: 0,
  };

  for (const candidate of candidates) {
    const fileName = commonsFileNameFromUrl(candidate.photoUrl);
    if (!fileName) {
      plan.skipped.noFileName++;
      continue;
    }
    const credit = credits.get(fileName);
    if (!credit) {
      if (failed.has(fileName)) plan.skipped.batchFailed++;
      else plan.skipped.missingOnCommons++;
      continue;
    }
    const next = creditToValues(credit);
    const previous = valuesOf(candidate);
    if (sameValues(previous, next)) continue;
    plan.updates.push({ id: candidate.id, previous, next });
    if (!next.photoCreditAuthor) plan.withoutAuthor++;
    if (!next.photoCreditLicense) plan.withoutLicense++;
  }

  return plan;
}

/**
 * Lit une sauvegarde de crédits. Lève une erreur si le fichier n'a pas la forme
 * attendue : une restauration ne doit jamais écrire à partir d'un fichier mal lu.
 */
export function parseCreditBackup(raw: string): CreditBackup {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Sauvegarde illisible : JSON invalide');
  }
  const backup = data as Partial<CreditBackup>;
  if (
    !backup ||
    backup.kind !== 'photo-credits' ||
    !Array.isArray(backup.entries)
  ) {
    throw new Error('Sauvegarde inattendue : kind « photo-credits » attendu');
  }
  for (const entry of backup.entries) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.previous ||
      !entry.next
    ) {
      throw new Error(
        'Sauvegarde inattendue : entrée sans id, sans valeurs avant ou sans valeurs écrites',
      );
    }
    for (const values of [entry.previous, entry.next]) {
      for (const key of Object.keys(EMPTY_VALUES) as Array<
        keyof CreditValues
      >) {
        const value = values[key];
        if (value !== null && typeof value !== 'string') {
          throw new Error(
            `Sauvegarde inattendue : ${key} n'est ni texte ni null`,
          );
        }
      }
    }
  }
  return backup as CreditBackup;
}

/** Racine du dépôt, déduite de l'emplacement de ce fichier (packages/ingest/src/upsert). */
function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
}

/** Refuse une sauvegarde dans le dépôt (elle contient des identifiants d'élus). */
export function assertBackupOutsideRepo(
  file: string,
  root: string = repoRoot(),
): void {
  const abs = resolve(file);
  const rel = relative(root, abs);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
    throw new Error(
      'La sauvegarde doit être un fichier hors du dépôt : chemin refusé.',
    );
  }
}

/** Écrit la sauvegarde dans un fichier neuf (jamais d'écrasement). */
export function writeCreditBackup(
  file: string,
  entries: CreditUpdate[],
  now: Date = new Date(),
): void {
  assertBackupOutsideRepo(file);
  const backup: CreditBackup = {
    kind: 'photo-credits',
    createdAt: now.toISOString(),
    entries: entries.map((u) => ({
      id: u.id,
      previous: u.previous,
      next: u.next,
    })),
  };
  writeFileSync(file, JSON.stringify(backup, null, 2), { flag: 'wx' });
}

/** Lit une sauvegarde depuis le disque (texte validé par parseCreditBackup). */
export function readCreditBackup(file: string): CreditBackup {
  return parseCreditBackup(readFileSync(file, 'utf8'));
}

/**
 * Toutes les fiches dont la photo est Commons, par id croissant (`limit` null :
 * toutes). Pas seulement celles sans licence : une valeur déjà posée mais
 * fausse (auteur supposé par Commons, par exemple) doit aussi être corrigée.
 * Une fiche déjà à jour n'est pas réécrite (voir planCreditUpdates).
 */
export async function selectCommonsCreditRows(
  db: NeonHttpDatabase,
  limit: number | null,
): Promise<CreditCandidate[]> {
  const rows = await db
    .select({
      id: officials.id,
      photoUrl: officials.photoUrl,
      photoCreditAuthor: officials.photoCreditAuthor,
      photoCreditLicense: officials.photoCreditLicense,
      photoCreditLicenseUrl: officials.photoCreditLicenseUrl,
      photoCreditSourceUrl: officials.photoCreditSourceUrl,
    })
    .from(officials)
    .where(
      sql`${officials.photoUrl} ~ '^https?://(commons|upload)\\.wikimedia\\.org/'`,
    )
    .orderBy(asc(officials.id))
    .limit(limit ?? 1_000_000);

  return rows.filter((r): r is CreditCandidate => r.photoUrl !== null);
}

/** Pose le crédit d'une fiche (une écriture, sans toucher à la photo). */
export async function writeCredit(
  db: NeonHttpDatabase,
  id: string,
  values: CreditValues,
): Promise<void> {
  await db
    .update(officials)
    .set({
      photoCreditAuthor: values.photoCreditAuthor,
      photoCreditLicense: values.photoCreditLicense,
      photoCreditLicenseUrl: values.photoCreditLicenseUrl,
      photoCreditSourceUrl: values.photoCreditSourceUrl,
    })
    .where(eq(officials.id, id));
}

/** Valeurs de crédit actuelles d'une fiche, ou null si la fiche n'existe plus. */
export async function readCredit(
  db: NeonHttpDatabase,
  id: string,
): Promise<CreditValues | null> {
  const [row] = await db
    .select({
      photoCreditAuthor: officials.photoCreditAuthor,
      photoCreditLicense: officials.photoCreditLicense,
      photoCreditLicenseUrl: officials.photoCreditLicenseUrl,
      photoCreditSourceUrl: officials.photoCreditSourceUrl,
    })
    .from(officials)
    .where(eq(officials.id, id))
    .limit(1);
  return row ?? null;
}

export interface RestorePlan {
  /** Fiches à remettre dans leur état d'avant `--apply`. */
  writes: Array<{ id: string; values: CreditValues }>;
  /** Fiches laissées telles quelles : valeur changée depuis `--apply`, ou fiche absente. */
  changedSince: number;
}

/**
 * Ce que `--restore` écrit. Une fiche n'est remise à `previous` que si son crédit
 * actuel est encore celui écrit par `--apply` (`next`) : une valeur modifiée
 * depuis n'est jamais écrasée.
 */
export function planRestore(
  backup: CreditBackup,
  current: Map<string, CreditValues | null>,
): RestorePlan {
  const plan: RestorePlan = { writes: [], changedSince: 0 };
  for (const entry of backup.entries) {
    const now = current.get(entry.id);
    if (!now || !sameValues(now, entry.next)) {
      plan.changedSince++;
      continue;
    }
    plan.writes.push({ id: entry.id, values: entry.previous });
  }
  return plan;
}

/** Remet les valeurs d'une sauvegarde, sauf celles changées depuis `--apply`. */
export async function restoreCredits(
  db: NeonHttpDatabase,
  backup: CreditBackup,
): Promise<{ restored: number; changedSince: number }> {
  const current = new Map<string, CreditValues | null>();
  for (const entry of backup.entries) {
    current.set(entry.id, await readCredit(db, entry.id));
  }
  const plan = planRestore(backup, current);
  for (const write of plan.writes) {
    await writeCredit(db, write.id, write.values);
  }
  return { restored: plan.writes.length, changedSince: plan.changedSince };
}
