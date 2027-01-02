/**
 * Orchestration de la réparation des mandats existants (#759 plages vides et
 * doublons sénateur, #760 décès). Lit la base et le Sénat, planifie avec
 * `upsert/mandate-repair.ts`, puis :
 * - dry-run (défaut) : compte par règle, cas laissés intacts et empreinte du
 *   plan ; n'écrit rien ;
 * - `--apply --backup <fichier> --expect <n> --expect-hash <sha256>` : refuse si
 *   le plan relu ne correspond pas au dry-run ; écrit la sauvegarde, la relit et
 *   la vérifie, puis supprime dans une seule transaction (`db.batch`) ;
 * - `--restore <fichier>` : réinsère les lignes supprimées de la sauvegarde, dans
 *   une transaction, et vérifie qu'elles sont toutes présentes. Refusé si la base
 *   visée n'est pas celle de la sauvegarde (empreinte de l'hôte).
 *
 * Commande : `yarn --cwd packages/ingest ingest:mandats:repair` (voir
 * main-mandates-repair.ts et docs/INGEST.md).
 *
 * Pièges :
 * - DATABASE_URL vient de l'environnement uniquement (le .env racine pointe vers
 *   la prod) ; l'hôte n'est jamais affiché, seulement son empreinte ;
 * - sauvegarde et liste sont des fichiers neufs hors du dépôt ;
 * - transaction HTTP Neon (`db.batch`) : les opérations partagent une transaction,
 *   et une erreur SQL annule le lot entier. Une suppression qui touche 0 ligne
 *   (garde refusée entre le contrôle et l'écriture) ne fait pas échouer le
 *   lot : les autres suppressions sont quand même validées. Le contrôle du
 *   nombre de lignes signale alors l'écart ; la sauvegarde permet le retour
 *   arrière. Fenêtre acceptée : ingestions arrêtées, empreinte exigée ;
 * - la restauration rétablit l'état de la sauvegarde sans contrôler ce qui a
 *   changé depuis : ne pas s'en servir comme retour arrière d'un autre run.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  createDb,
  dataProvenance,
  mandateCorrections,
  mandateProposals,
  mandates,
  officials,
} from '@elupedia/shared';
import { logger } from './logger.js';
import { fetchSenateurs } from './sources/senat.js';
import {
  checkApplyGuards,
  planHash,
  planMandateRepair,
  type IntactCase,
  type RepairInput,
  type RepairMandateRow,
  type RepairOperation,
  type RepairPlan,
  type RepairRule,
  type SenatSourceTerm,
} from './upsert/mandate-repair.js';
import {
  assertAbsent,
  assertOutsideRepo,
  writeNewFile,
} from './official-slug-suffix-files.js';
import { findRepoRoot, resolveListFile } from './run-senat-audit-homonymes.js';

const BACKUP_KIND = 'mandates-repair-759-760';
const BACKUP_VERSION = 1;

export type Db = ReturnType<typeof createDb>;

/** Empreinte courte de l'hôte de la base : sert à refuser une restauration sur une autre base. */
export function hostFingerprint(databaseUrl: string): string {
  const host = new URL(databaseUrl).hostname;
  return createHash('sha256').update(host).digest('hex').slice(0, 16);
}

export interface RepairOptions {
  rules: RepairRule[];
  apply: boolean;
  backupFile?: string;
  listFile?: string;
  /** Nombre d'opérations relu dans le dry-run (obligatoire avec --apply). */
  expect?: number;
  /** Empreinte du plan relue dans le dry-run (obligatoire avec --apply). */
  expectHash?: string;
}

export interface RepairReport {
  mode: 'dry-run' | 'apply';
  rules: RepairRule[];
  plan: RepairPlan;
  /** Empreinte du plan (à relire dans le dry-run, puis passer en --expect-hash). */
  hash: string;
  applied: number;
}

export async function readRepairInput(
  db: Db,
  rules: readonly RepairRule[],
): Promise<{ input: RepairInput; rows: Map<string, Record<string, unknown>> }> {
  const inScope = sql`${mandates.officialId} in (select official_id from mandates where type in ('maire', 'senateur')) or ${mandates.officialId} in (select id from officials where death_date is not null)`;
  const rawRows = await db.select().from(mandates).where(inScope);
  const rowsById = new Map<string, Record<string, unknown>>();
  const mandateRows: RepairMandateRow[] = [];
  for (const r of rawRows) {
    rowsById.set(r.id, r as unknown as Record<string, unknown>);
    mandateRows.push({
      id: r.id,
      officialId: r.officialId,
      type: r.type,
      startDate: r.startDate,
      endDate: r.endDate,
    });
  }
  const counts = await db
    .select({
      officialId: mandates.officialId,
      n: sql<number>`count(*)::int`,
    })
    .from(mandates)
    .where(inScope)
    .groupBy(mandates.officialId);
  const mandateCountByOfficial = new Map(
    counts.map((c) => [c.officialId, c.n]),
  );

  const corrections = await db
    .select({ mandateId: mandateCorrections.mandateId })
    .from(mandateCorrections);
  const proposals = await db
    .select({ mandateId: mandateProposals.mandateId })
    .from(mandateProposals);
  // Provenance : `source_record_id` n'a pas de clé étrangère, mais cite le mandat.
  const provenance = await db
    .select({ recordId: dataProvenance.sourceRecordId })
    .from(dataProvenance)
    .where(eq(dataProvenance.sourceTable, 'mandates'));
  const referencedMandateIds = new Set<string>([
    ...corrections.map((c) => c.mandateId),
    ...proposals.map((p) => p.mandateId),
    ...provenance.map((p) => p.recordId),
  ]);

  const officialRows = await db
    .select({
      id: officials.id,
      senatId: officials.senatId,
      deathDate: officials.deathDate,
    })
    .from(officials)
    .where(
      sql`${officials.senatId} is not null or ${officials.deathDate} is not null`,
    );

  const senatTermsByMatricule = new Map<string, SenatSourceTerm[]>();
  if (rules.includes('plages-doublons')) {
    const senateurs = await fetchSenateurs();
    for (const s of senateurs) {
      senatTermsByMatricule.set(
        s.matricule,
        s.mandats
          .filter((m) => !m.synthetic)
          .map((m) => ({ start: m.start_date, end: m.end_date })),
      );
    }
  }

  return {
    input: {
      mandates: mandateRows,
      mandateCountByOfficial,
      referencedMandateIds,
      officials: officialRows,
      senatTermsByMatricule,
    },
    rows: rowsById,
  };
}

/** Lignes de la sauvegarde : état avant chaque opération, ligne complète. */
export interface BackupEntry {
  op: 'delete' | 'update';
  mandateId: string;
  before: Record<string, unknown>;
}

export interface RepairBackup {
  version: typeof BACKUP_VERSION;
  kind: typeof BACKUP_KIND;
  createdAt: string;
  hostFingerprint: string;
  rules: RepairRule[];
  entries: BackupEntry[];
}

export function buildBackup(
  operations: readonly RepairOperation[],
  rows: Map<string, Record<string, unknown>>,
  rules: RepairRule[],
  fingerprint: string,
): RepairBackup {
  return {
    version: BACKUP_VERSION,
    kind: BACKUP_KIND,
    createdAt: new Date().toISOString(),
    hostFingerprint: fingerprint,
    rules,
    entries: operations.map((op) => {
      const before = rows.get(op.mandate.id);
      if (!before) {
        throw new Error(`ligne absente de la lecture : ${op.mandate.id}`);
      }
      return { op: op.kind, mandateId: op.mandate.id, before };
    }),
  };
}

export function parseBackup(text: string): RepairBackup {
  const parsed = JSON.parse(text) as RepairBackup;
  if (parsed.kind !== BACKUP_KIND || parsed.version !== BACKUP_VERSION) {
    throw new Error('sauvegarde inconnue (type ou version)');
  }
  if (!Array.isArray(parsed.entries)) {
    throw new Error('sauvegarde sans liste de lignes');
  }
  return parsed;
}

/**
 * Relit le fichier de sauvegarde écrit et vérifie qu'il contient exactement les
 * lignes prévues, dans l'ordre du plan, pour la base visée. Avant toute écriture.
 */
export function verifyBackupFile(
  path: string,
  expectedIds: readonly string[],
  fingerprint: string,
): void {
  const backup = parseBackup(readFileSync(path, 'utf8'));
  if (backup.hostFingerprint !== fingerprint) {
    throw new Error('sauvegarde relue : empreinte de l’hôte différente');
  }
  const ids = backup.entries.map((e) => e.mandateId);
  if (ids.length !== expectedIds.length) {
    throw new Error(
      `sauvegarde relue : ${ids.length} ligne(s), ${expectedIds.length} attendue(s)`,
    );
  }
  const same = ids.every((id, i) => id === expectedIds[i]);
  if (!same) {
    throw new Error('sauvegarde relue : identifiants différents du plan');
  }
  for (const entry of backup.entries) {
    if (!['delete', 'update'].includes(entry.op) || !entry.before?.id) {
      throw new Error('sauvegarde relue : ligne incomplète');
    }
  }
}

/** Suppressions des opérations, sans les exécuter : une requête par ligne, gardes incluses. */
function deleteQuery(db: Db, op: RepairOperation) {
  return db
    .delete(mandates)
    .where(
      and(
        eq(mandates.id, op.mandate.id),
        sql`not exists (select 1 from mandate_corrections c where c.mandate_id = ${op.mandate.id})`,
        sql`not exists (select 1 from mandate_proposals p where p.mandate_id = ${op.mandate.id})`,
        sql`not exists (select 1 from data_provenance d where d.source_table = 'mandates' and d.source_record_id = ${op.mandate.id})`,
      ),
    )
    .returning({ id: mandates.id });
}

/** Clôture à la date de décès (#760) ; garde : le mandat est toujours ouvert. */
function updateQuery(db: Db, op: RepairOperation) {
  if (op.kind !== 'update') throw new Error('updateQuery : opération delete');
  return db
    .update(mandates)
    .set({ endDate: op.endDate, updatedAt: new Date() })
    .where(and(eq(mandates.id, op.mandate.id), isNull(mandates.endDate)))
    .returning({ id: mandates.id });
}

function operationQuery(db: Db, op: RepairOperation) {
  return op.kind === 'delete' ? deleteQuery(db, op) : updateQuery(db, op);
}

export async function restoreBackup(
  db: Db,
  backup: RepairBackup,
): Promise<{ restored: number; alreadyPresent: number }> {
  const entries = [...backup.entries].reverse();
  if (entries.length === 0) return { restored: 0, alreadyPresent: 0 };
  const queries = entries.map((entry) => {
    const before = entry.before as Record<string, unknown> & {
      updatedAt: string;
      endDate: string | null;
    };
    if (entry.op === 'update') {
      // Clôture annulée : la fin d'origine (null, mandat ouvert) revient.
      return db
        .update(mandates)
        .set({ endDate: before.endDate, updatedAt: new Date(before.updatedAt) })
        .where(eq(mandates.id, entry.mandateId))
        .returning({ id: mandates.id });
    }
    return db
      .insert(mandates)
      .values({
        ...(before as unknown as typeof mandates.$inferInsert),
        updatedAt: new Date(before.updatedAt),
      })
      .onConflictDoNothing()
      .returning({ id: mandates.id });
  });
  const results = await db.batch(
    queries as unknown as [
      (typeof queries)[number],
      ...(typeof queries)[number][],
    ],
  );
  const ids = entries.map((e) => e.mandateId);
  const present = await db
    .select({ id: mandates.id })
    .from(mandates)
    .where(inArray(mandates.id, ids));
  if (present.length !== ids.length) {
    throw new Error(
      `restauration incomplète : ${ids.length - present.length} ligne(s) absente(s) (conflit sur l'index unique élu, type, début ?)`,
    );
  }
  // Insertion sans effet (ligne déjà présente) : 0 ligne renvoyée ; clôture : 1.
  const restored = results.reduce((n, r) => n + r.length, 0);
  return { restored, alreadyPresent: entries.length - restored };
}

export async function runMandatesRepair(
  db: Db,
  databaseUrl: string,
  options: RepairOptions,
): Promise<RepairReport> {
  const { input, rows } = await readRepairInput(db, options.rules);
  const plan = planMandateRepair(input, options.rules);
  const fingerprint = hostFingerprint(databaseUrl);
  const hash = planHash(plan.operations);

  if (options.listFile) {
    const repoRoot = findRepoRoot(process.cwd());
    const path = resolveListFile(options.listFile, repoRoot);
    assertAbsent(path);
    writeNewFile(path, JSON.stringify(listOf(plan), null, 2) + '\n');
    logger.info(`Liste écrite hors dépôt : ${path}`);
  }

  if (!options.apply) {
    return { mode: 'dry-run', rules: options.rules, plan, hash, applied: 0 };
  }

  if (!options.backupFile) {
    throw new Error('--apply exige --backup <fichier hors dépôt>');
  }
  if (options.expect === undefined || !options.expectHash) {
    throw new Error(
      '--apply exige --expect <n> et --expect-hash <sha256> (relus dans le dry-run)',
    );
  }
  assertOutsideRepo(options.backupFile);
  assertAbsent(options.backupFile);
  // Refus avant toute écriture si le plan a changé depuis le dry-run.
  checkApplyGuards(plan, {
    expect: options.expect,
    expectHash: options.expectHash,
  });

  const backup = buildBackup(plan.operations, rows, options.rules, fingerprint);
  writeNewFile(options.backupFile, JSON.stringify(backup, null, 2) + '\n');
  verifyBackupFile(
    options.backupFile,
    plan.operations.map((op) => op.mandate.id),
    fingerprint,
  );
  logger.info(`Sauvegarde écrite et relue hors dépôt : ${options.backupFile}`);

  if (plan.operations.length === 0) {
    return { mode: 'apply', rules: options.rules, plan, hash, applied: 0 };
  }

  const queries = plan.operations.map((op) => operationQuery(db, op));
  const results = await db.batch(
    queries as unknown as [
      (typeof queries)[number],
      ...(typeof queries)[number][],
    ],
  );
  const applied = results.reduce((n, r) => n + r.length, 0);
  if (applied !== plan.operations.length) {
    throw new Error(
      `${plan.operations.length - applied} suppression(s) sans effet (garde refusée depuis le dry-run) ; les autres sont validées. Retour arrière : --restore ${options.backupFile}`,
    );
  }
  return { mode: 'apply', rules: options.rules, plan, hash, applied };
}

/** Liste hors dépôt : identifiants et dates seulement, pas de nom. */
export function listOf(plan: RepairPlan): {
  operations: {
    kind: string;
    rule: string;
    mandateId: string;
    officialId: string;
    type: string;
    startDate: string;
    endDate: string | null;
    newEndDate?: string;
  }[];
  intact: {
    rule: string;
    mandateId: string;
    officialId: string;
    reason: string;
  }[];
} {
  const toIntact = (c: IntactCase) => ({
    rule: c.rule,
    mandateId: c.mandate.id,
    officialId: c.mandate.officialId,
    reason: c.reason,
  });
  return {
    operations: plan.operations.map((op) => ({
      kind: op.kind,
      rule: op.rule,
      mandateId: op.mandate.id,
      officialId: op.mandate.officialId,
      type: op.mandate.type,
      startDate: op.mandate.startDate,
      endDate: op.mandate.endDate,
      ...(op.kind === 'update' ? { newEndDate: op.endDate } : {}),
    })),
    intact: plan.intact.map(toIntact),
  };
}

export async function runMandatesRestore(
  db: Db,
  databaseUrl: string,
  restoreFile: string,
): Promise<{ restored: number; alreadyPresent: number }> {
  const backup = parseBackup(readFileSync(restoreFile, 'utf8'));
  if (backup.hostFingerprint !== hostFingerprint(databaseUrl)) {
    throw new Error(
      'restauration refusée : la sauvegarde ne vient pas de la base visée par DATABASE_URL',
    );
  }
  const counts = await restoreBackup(db, backup);
  logger.info(
    `Restauration terminée : ${counts.restored} ligne(s) rétablie(s), ${counts.alreadyPresent} déjà présente(s).`,
  );
  return counts;
}

export function bilanLine(report: RepairReport): string {
  const byRule = (rule: string) => ({
    ops: report.plan.operations.filter((o) => o.rule === rule).length,
    intact: report.plan.intact.filter((c) => c.rule === rule).length,
  });
  const parts = [
    'plage-vide',
    'doublon-senat',
    'chevauchement-senat',
    'deces',
  ].map((r) => {
    const c = byRule(r);
    return `${r} : ${c.ops} ${report.mode === 'apply' ? 'traité(s)' : 'à traiter'}, ${c.intact} intact(s)`;
  });
  const fingerprint =
    report.mode === 'dry-run'
      ? ` ; à passer en --expect ${report.plan.operations.length} --expect-hash ${report.hash}`
      : '';
  return `Réparation mandats (${report.mode}) — ${parts.join(' ; ')}${fingerprint}`;
}
