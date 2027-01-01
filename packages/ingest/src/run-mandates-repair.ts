/**
 * Orchestration de la réparation des mandats existants (#759 plages vides et
 * doublons sénateur, #760 mandats ouverts après décès). Lit la base et le
 * Sénat, planifie avec `upsert/mandate-repair.ts`, puis :
 * - dry-run (défaut) : compte par règle et par cas laissé intact, n'écrit rien ;
 * - `--apply --backup <fichier>` : écrit d'abord la sauvegarde (état avant de
 *   chaque ligne touchée, ligne complète), puis supprime ou clôture ;
 * - `--restore <fichier>` : remet l'état de la sauvegarde (lignes supprimées
 *   réinsérées, fins rétablies). Refusé si la base visée n'est pas celle de la
 *   sauvegarde (empreinte de l'hôte).
 *
 * Commande : `yarn --cwd packages/ingest ingest:mandats:repair` (voir
 * main-mandates-repair.ts et docs/INGEST.md).
 *
 * Pièges :
 * - DATABASE_URL vient de l'environnement uniquement (le .env racine pointe vers
 *   la prod) ; le hôte n'est jamais affiché, seulement son empreinte ;
 * - sauvegarde et liste sont des fichiers neufs hors du dépôt ;
 * - écritures non transactionnelles (driver HTTP Neon) : une opération après
 *   l'autre. Un échec arrête le run ; la sauvegarde permet alors le retour arrière ;
 * - la restauration rétablit l'état de la sauvegarde sans contrôler ce qui a
 *   changé depuis : ne pas s'en servir comme retour arrière d'un autre run.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  createDb,
  mandateCorrections,
  mandateProposals,
  mandates,
  officials,
} from '@elupedia/shared';
import { logger } from './logger.js';
import { fetchSenateurs } from './sources/senat.js';
import {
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
}

export interface RepairReport {
  mode: 'dry-run' | 'apply';
  rules: RepairRule[];
  plan: RepairPlan;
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
  const referencedMandateIds = new Set<string>([
    ...corrections.map((c) => c.mandateId),
    ...proposals.map((p) => p.mandateId),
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
    entries: operations.map((op) => ({
      op: op.kind,
      mandateId: op.mandate.id,
      before: rows.get(op.mandate.id)!,
    })),
  };
}

export function parseBackup(text: string): RepairBackup {
  const parsed = JSON.parse(text) as RepairBackup;
  if (parsed.kind !== BACKUP_KIND || parsed.version !== BACKUP_VERSION) {
    throw new Error('sauvegarde inconnue (type ou version)');
  }
  return parsed;
}

/** Suppression ou clôture, une ligne à la fois ; une ligne non touchée arrête le run. */
async function applyOperation(db: Db, op: RepairOperation): Promise<void> {
  if (op.kind === 'delete') {
    const deleted = await db
      .delete(mandates)
      .where(
        and(
          eq(mandates.id, op.mandate.id),
          sql`not exists (select 1 from mandate_corrections c where c.mandate_id = ${op.mandate.id})`,
          sql`not exists (select 1 from mandate_proposals p where p.mandate_id = ${op.mandate.id})`,
        ),
      )
      .returning({ id: mandates.id });
    if (deleted.length !== 1) {
      throw new Error(
        `suppression refusée ou sans effet pour un mandat (${op.rule})`,
      );
    }
    return;
  }
  const updated = await db
    .update(mandates)
    .set({ endDate: op.endDate, updatedAt: new Date() })
    .where(and(eq(mandates.id, op.mandate.id), isNull(mandates.endDate)))
    .returning({ id: mandates.id });
  if (updated.length !== 1) {
    throw new Error('clôture sans effet pour un mandat (deces)');
  }
}

export async function restoreBackup(
  db: Db,
  backup: RepairBackup,
): Promise<number> {
  let count = 0;
  for (const entry of [...backup.entries].reverse()) {
    const before = entry.before as Record<string, unknown> & {
      updatedAt: string;
      endDate: string | null;
    };
    if (entry.op === 'delete') {
      await db
        .insert(mandates)
        .values({
          ...(before as unknown as typeof mandates.$inferInsert),
          updatedAt: new Date(before.updatedAt),
        })
        .onConflictDoNothing();
    } else {
      await db
        .update(mandates)
        .set({
          endDate: before.endDate,
          updatedAt: new Date(before.updatedAt),
        })
        .where(eq(mandates.id, entry.mandateId));
    }
    count++;
  }
  return count;
}

export async function runMandatesRepair(
  db: Db,
  databaseUrl: string,
  options: RepairOptions,
): Promise<RepairReport> {
  const { input, rows } = await readRepairInput(db, options.rules);
  const plan = planMandateRepair(input, options.rules);
  const fingerprint = hostFingerprint(databaseUrl);

  if (options.listFile) {
    const repoRoot = findRepoRoot(process.cwd());
    const path = resolveListFile(options.listFile, repoRoot);
    assertAbsent(path);
    writeNewFile(path, JSON.stringify(listOf(plan), null, 2) + '\n');
    logger.info(`Liste écrite hors dépôt : ${path}`);
  }

  if (!options.apply) {
    return { mode: 'dry-run', rules: options.rules, plan, applied: 0 };
  }

  if (!options.backupFile) {
    throw new Error('--apply exige --backup <fichier hors dépôt>');
  }
  assertOutsideRepo(options.backupFile);
  assertAbsent(options.backupFile);
  const backup = buildBackup(plan.operations, rows, options.rules, fingerprint);
  writeNewFile(options.backupFile, JSON.stringify(backup, null, 2) + '\n');
  logger.info(`Sauvegarde écrite hors dépôt : ${options.backupFile}`);

  let applied = 0;
  for (const op of plan.operations) {
    await applyOperation(db, op);
    applied++;
  }
  return { mode: 'apply', rules: options.rules, plan, applied };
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
): Promise<number> {
  const backup = parseBackup(readFileSync(restoreFile, 'utf8'));
  if (backup.hostFingerprint !== hostFingerprint(databaseUrl)) {
    throw new Error(
      'restauration refusée : la sauvegarde ne vient pas de la base visée par DATABASE_URL',
    );
  }
  const count = await restoreBackup(db, backup);
  logger.info(`Restauration terminée : ${count} ligne(s).`);
  return count;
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
  return `Réparation mandats (${report.mode}) — ${parts.join(' ; ')}`;
}
