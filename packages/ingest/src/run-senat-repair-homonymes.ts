/**
 * Réparation des rattachements sénateur ambigus sur clé nom + prénom (#617).
 *
 * Orchestration : lit les fiches, les mandats et l'état civil du Sénat (lecture),
 * planifie avec upsert/senat-homonymes-repair.ts, puis :
 * - dry-run (défaut) : compte par règle et par raison d'ignorance, n'écrit rien
 *   (la fusion est simulée par mergeDuplicateOfficials en dry-run) ;
 * - `--apply --backup <fichier>` : écrit d'abord la sauvegarde (état avant de
 *   chaque fiche et mandat touché, avec les lignes dépendantes), puis retire les
 *   mandats erronés, fusionne les doublons (merge-duplicate-officials.ts) et
 *   corrige la naissance de la fiche conservée ;
 * - `--restore <fichier>` : remet l'état de la sauvegarde (upsert par id).
 *
 * Commande : `yarn --cwd packages/ingest ingest:senat:repair-homonymes` (voir
 * main-senat-repair-homonymes.ts et docs/INGEST.md). Appelé par ce fichier seul.
 *
 * Pièges :
 * - DATABASE_URL vient de l'environnement uniquement (le .env racine pointe vers la prod).
 * - La sauvegarde et la liste contiennent des noms et des dates : fichiers neufs
 *   hors du dépôt (refus sinon). Ne jamais les committer.
 * - La restauration ne doit pas servir de rollback d'un autre run : elle rétablit
 *   les lignes de la sauvegarde, sans contrôler ce qui a changé depuis.
 * - Les écritures ne sont pas transactionnelles (driver HTTP Neon). Relançable :
 *   un run déjà appliqué ne planifie plus rien.
 */
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, officials, mandates } from '@elupedia/shared';
import { asc, gt, inArray, sql } from 'drizzle-orm';
import { logger } from './logger.js';
import {
  NATURAL_KEYS,
  mergeDuplicateOfficials,
  type DuplicatePair,
} from './merge-duplicate-officials.js';
import {
  planSenatHomonymRepair,
  type DuplicateMerge,
  type RepairMandate,
  type RepairOfficial,
  type RepairPlan,
  type RepairSenator,
} from './upsert/senat-homonymes-repair.js';
import { nameKeyOf } from './upsert/senat-mandats-2026.js';
import { fetchSenatEtatCivil } from './sources/senat-etat-civil.js';
import { assertAbsent, writeNewFile } from './official-slug-suffix-files.js';
import { findRepoRoot, resolveListFile } from './run-senat-audit-homonymes.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE_SIZE = 20_000;
const IN_CHUNK = 500;
const BACKUP_KIND = 'senat-homonymes-617';

/** Accès base, isolé pour les tests (faux magasin en mémoire). */
export interface RepairStore {
  readOfficials(): Promise<RepairOfficial[]>;
  readMandates(officialIds: string[]): Promise<RepairMandate[]>;
  readReferencedMandateIds(mandateIds: string[]): Promise<Set<string>>;
  snapshotOfficial(id: string): Promise<Record<string, unknown> | null>;
  snapshotMergeTables(
    keptId: string,
    dupId: string,
  ): Promise<Record<string, Record<string, unknown>[]>>;
  snapshotMandates(ids: string[]): Promise<Record<string, unknown>[]>;
  deleteMandates(ids: string[]): Promise<void>;
  officialExists(id: string): Promise<boolean>;
  setBirthDate(id: string, birthDate: string): Promise<void>;
  restoreRows(table: string, rows: Record<string, unknown>[]): Promise<void>;
  mergePairs(pairs: DuplicatePair[], dryRun: boolean): Promise<void>;
}

export interface SkipCounts {
  byRule: Record<string, number>;
  byReason: Record<string, number>;
}

export interface RepairBackup {
  version: 1;
  kind: typeof BACKUP_KIND;
  createdAt: string;
  deletions: { officialId: string; mandates: Record<string, unknown>[] }[];
  merges: {
    keptId: string;
    dupId: string;
    keptRow: Record<string, unknown>;
    dupRow: Record<string, unknown>;
    tables: Record<string, Record<string, unknown>[]>;
  }[];
}

export interface RepairReport {
  mode: 'dry-run' | 'apply';
  officialsRead: number;
  mandatesDeleted: number;
  merges: number;
  skipped: SkipCounts;
}

/** Paires de fusion pour merge-duplicate-officials.ts, à partir des fiches lues. */
export function pairsFor(
  merges: DuplicateMerge[],
  officialById: ReadonlyMap<string, RepairOfficial>,
): DuplicatePair[] {
  return merges.map((m) => {
    const kept = officialById.get(m.keptId)!;
    const dup = officialById.get(m.dupId)!;
    return {
      name: `doublon ${m.keptId.slice(0, 8)}`,
      birthDate: m.sourceBirthDate,
      keptId: kept.id,
      keptSlug: kept.slug,
      keptAnId: kept.anId,
      keptEuroparlId: kept.europarlId,
      dupId: dup.id,
      dupSlug: dup.slug,
      dupAnId: dup.anId,
      dupEuroparlId: dup.europarlId,
    };
  });
}

/** Compte par règle et par raison (sans nom ni identifiant). */
export function countSkips(plan: RepairPlan): SkipCounts {
  const byRule: Record<string, number> = {};
  const byReason: Record<string, number> = {};
  for (const s of plan.skipped) {
    byRule[s.rule] = (byRule[s.rule] ?? 0) + 1;
    const key = `${s.rule} : ${s.reason}`;
    byReason[key] = (byReason[key] ?? 0) + 1;
  }
  return { byRule, byReason };
}

/** Sauvegarde : état avant de chaque fiche et mandat touché, lignes dépendantes incluses. */
export async function buildBackup(
  plan: RepairPlan,
  store: RepairStore,
  now: Date = new Date(),
): Promise<RepairBackup> {
  const backup: RepairBackup = {
    version: 1,
    kind: BACKUP_KIND,
    createdAt: now.toISOString(),
    deletions: [],
    merges: [],
  };
  for (const d of plan.mandateDeletions) {
    backup.deletions.push({
      officialId: d.officialId,
      mandates: await store.snapshotMandates(d.mandateIds),
    });
  }
  for (const m of plan.merges) {
    const keptRow = await store.snapshotOfficial(m.keptId);
    const dupRow = await store.snapshotOfficial(m.dupId);
    if (!keptRow || !dupRow) {
      throw new Error(
        'fiche de la fusion introuvable avant sauvegarde : run interrompu, rien écrit',
      );
    }
    backup.merges.push({
      keptId: m.keptId,
      dupId: m.dupId,
      keptRow,
      dupRow,
      tables: await store.snapshotMergeTables(m.keptId, m.dupId),
    });
  }
  return backup;
}

/** Lit une sauvegarde ; refuse un fichier d'un autre type. */
export function parseBackup(text: string): RepairBackup {
  const parsed = JSON.parse(text) as Partial<RepairBackup>;
  if (parsed.kind !== BACKUP_KIND || parsed.version !== 1) {
    throw new Error(
      `sauvegarde refusée : type attendu « ${BACKUP_KIND} », version 1`,
    );
  }
  return parsed as RepairBackup;
}

/** Applique le plan. La sauvegarde doit déjà être écrite. */
export async function applyRepairPlan(
  plan: RepairPlan,
  officialById: ReadonlyMap<string, RepairOfficial>,
  store: RepairStore,
): Promise<void> {
  if (plan.mandateDeletions.length > 0) {
    await store.deleteMandates(
      plan.mandateDeletions.flatMap((d) => d.mandateIds),
    );
  }
  if (plan.merges.length > 0) {
    await store.mergePairs(pairsFor(plan.merges, officialById), false);
    for (const m of plan.merges) {
      // Naissance corrigée seulement si la fusion a bien supprimé le doublon.
      if (!(await store.officialExists(m.dupId))) {
        await store.setBirthDate(m.keptId, m.sourceBirthDate);
      }
    }
  }
}

/** Remet l'état de la sauvegarde : fiches conservées, doublons, lignes dépendantes, mandats retirés. */
export async function restoreRepairBackup(
  backup: RepairBackup,
  store: RepairStore,
): Promise<void> {
  for (const m of [...backup.merges].reverse()) {
    // La fiche conservée d'abord : elle reprend son slug d'origine, libérant celui du doublon.
    await store.restoreRows('officials', [m.keptRow]);
    await store.restoreRows('officials', [m.dupRow]);
    for (const [table, rows] of Object.entries(m.tables)) {
      await store.restoreRows(table, rows);
    }
  }
  for (const d of backup.deletions) {
    await store.restoreRows('mandates', d.mandates);
  }
}

/** Lecture seule de l'état civil du Sénat et des fiches de chaque clé concernée, puis planification. */
export async function planFromStore(
  store: RepairStore,
  fetchFn?: typeof fetch,
): Promise<{
  plan: RepairPlan;
  officialById: Map<string, RepairOfficial>;
  officialsRead: number;
}> {
  const etat = await fetchSenatEtatCivil(fetchFn);
  const senators: RepairSenator[] = etat.map((e) => ({
    matricule: e.matricule,
    lastName: e.lastName,
    firstName: e.firstName,
    birthDate: e.birthDate,
    active: e.etat === 'ACTIF',
  }));
  const activeKeys = new Set(
    senators
      .filter((s) => s.active)
      .map((s) => nameKeyOf(s.lastName, s.firstName)),
  );
  const all = await store.readOfficials();
  const candidates = all.filter((o) =>
    activeKeys.has(nameKeyOf(o.lastName, o.firstName)),
  );
  const candidateMandates = await store.readMandates(
    candidates.map((o) => o.id),
  );
  const referenced = await store.readReferencedMandateIds(
    candidateMandates.map((m) => m.id),
  );
  const plan = planSenatHomonymRepair(
    candidates,
    candidateMandates,
    senators,
    referenced,
  );
  return {
    plan,
    officialById: new Map(candidates.map((o) => [o.id, o])),
    officialsRead: all.length,
  };
}

export interface RepairOptions {
  apply: boolean;
  backupFile?: string;
  listFile?: string;
  repoRoot?: string | null;
  store?: RepairStore;
  fetchFn?: typeof fetch;
}

/** Dry-run par défaut ; avec `apply`, sauvegarde puis application. */
export async function runSenatRepairHomonymes(
  options: RepairOptions,
): Promise<RepairReport> {
  const repoRoot = options.repoRoot ?? findRepoRoot(HERE);
  if (options.apply && !options.backupFile) {
    throw new Error('--apply exige --backup <fichier> (hors du dépôt)');
  }
  const backupFile = options.backupFile
    ? resolveListFile(options.backupFile, repoRoot)
    : null;
  const listFile = options.listFile
    ? resolveListFile(options.listFile, repoRoot)
    : null;
  if (backupFile && options.apply) assertAbsent(backupFile);
  if (listFile) assertAbsent(listFile);

  const store = options.store ?? createRepairStore();
  const { plan, officialById, officialsRead } = await planFromStore(
    store,
    options.fetchFn,
  );
  const skipped = countSkips(plan);
  logger.info(
    `Réparation homonymes sénat : ${officialsRead} fiches lues, ` +
      `${plan.mandateDeletions.length} fiche(s) à mandat erroné (${plan.mandateDeletions.reduce((n, d) => n + d.mandateIds.length, 0)} mandat(s)), ` +
      `${plan.merges.length} doublon(s) à fusionner, ${plan.skipped.length} cas laissé(s) intact(s)`,
  );
  for (const [reason, count] of Object.entries(skipped.byReason)) {
    logger.info(`  ignoré : ${reason} : ${count}`);
  }

  if (listFile) {
    const lines = [
      'regle\tofficiel_id\tslug\taction',
      ...plan.mandateDeletions.map(
        (d) =>
          `mandat-erroné\t${d.officialId}\t${d.officialSlug ?? '-'}\tretirer ${d.mandateIds.length} mandat(s)`,
      ),
      ...plan.merges.map(
        (m) =>
          `doublon\t${m.dupId}\t${m.dupSlug ?? '-'}\tfusionner dans ${m.keptId} (${m.keptSlug ?? '-'}), naissance corrigée`,
      ),
      ...plan.skipped.map(
        (s) => `${s.rule}\t${s.officialId}\t-\tintact : ${s.reason}`,
      ),
    ];
    writeNewFile(listFile, `${lines.join('\n')}\n`);
    logger.info(`Liste écrite hors dépôt : ${listFile}`);
  }

  const report: RepairReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    officialsRead,
    mandatesDeleted: plan.mandateDeletions.reduce(
      (n, d) => n + d.mandateIds.length,
      0,
    ),
    merges: plan.merges.length,
    skipped,
  };
  if (!options.apply) {
    if (plan.merges.length > 0) {
      await store.mergePairs(pairsFor(plan.merges, officialById), true);
    }
    return report;
  }

  const backup = await buildBackup(plan, store);
  writeNewFile(backupFile!, `${JSON.stringify(backup, null, 2)}\n`);
  logger.info(`Sauvegarde écrite hors dépôt : ${backupFile}`);
  await applyRepairPlan(plan, officialById, store);
  logger.info('Réparation appliquée.');
  return report;
}

/** Restauration depuis une sauvegarde. */
export async function runSenatRepairRestore(
  restoreFile: string,
  options: { store?: RepairStore; read?: (path: string) => string } = {},
): Promise<number> {
  const backup = parseBackup(
    (options.read ?? ((p) => readFileSync(p, 'utf8')))(restoreFile),
  );
  await restoreRepairBackup(backup, options.store ?? createRepairStore());
  const count = backup.deletions.length + backup.merges.length;
  logger.info(
    `Restauration : ${backup.deletions.length} sauvegarde(s) de mandat, ${backup.merges.length} fusion(s) remises.`,
  );
  return count;
}

/** Magasin réel (Neon, DATABASE_URL de l'environnement). */
export function createRepairStore(): RepairStore {
  const db = createDb();
  const lit = (ids: string[]) =>
    sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
  const chunks = <T>(list: T[]): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < list.length; i += IN_CHUNK)
      out.push(list.slice(i, i + IN_CHUNK));
    return out;
  };
  return {
    async readOfficials() {
      const out: RepairOfficial[] = [];
      let after: string | null = null;
      for (;;) {
        const rows = await db
          .select({
            id: officials.id,
            firstName: officials.firstName,
            lastName: officials.lastName,
            birthDate: officials.birthDate,
            anId: officials.anId,
            europarlId: officials.europarlId,
            senatId: officials.senatId,
            slug: officials.slug,
          })
          .from(officials)
          .where(after ? gt(officials.id, after) : undefined)
          .orderBy(asc(officials.id))
          .limit(PAGE_SIZE);
        if (rows.length === 0) break;
        out.push(
          ...rows.map((r) => ({ ...r, birthDate: r.birthDate ?? null })),
        );
        after = rows[rows.length - 1].id;
      }
      return out;
    },
    async readMandates(officialIds) {
      const out: RepairMandate[] = [];
      for (const ids of chunks(officialIds)) {
        out.push(
          ...(await db
            .select({
              id: mandates.id,
              officialId: mandates.officialId,
              type: mandates.type,
              startDate: mandates.startDate,
              endDate: mandates.endDate,
            })
            .from(mandates)
            .where(inArray(mandates.officialId, ids))),
        );
      }
      return out;
    },
    async readReferencedMandateIds(mandateIds) {
      const found = new Set<string>();
      const fks = await db.execute(sql`
        select c.conrelid::regclass::text as tbl, a.attname as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f' and c.confrelid = 'mandates'::regclass`);
      for (const fk of fks.rows as { tbl: string; col: string }[]) {
        for (const ids of chunks(mandateIds)) {
          const r = await db.execute(sql`
            select distinct ${sql.identifier(fk.col)} as v
            from ${sql.raw(fk.tbl)}
            where ${sql.identifier(fk.col)} in (${lit(ids)})`);
          for (const row of r.rows as { v: string }[]) found.add(row.v);
        }
      }
      return found;
    },
    async snapshotOfficial(id) {
      const r = await db.execute(
        sql`select row_to_json(o) as r from officials o where o.id = ${id}`,
      );
      return (
        (r.rows[0] as { r: Record<string, unknown> } | undefined)?.r ?? null
      );
    },
    async snapshotMergeTables(keptId, dupId) {
      const out: Record<string, Record<string, unknown>[]> = {};
      for (const table of Object.keys(NATURAL_KEYS)) {
        const r = await db.execute(sql`
          select row_to_json(t) as r from ${sql.identifier(table)} t
          where t.official_id in (${lit([keptId, dupId])})`);
        out[table] = (r.rows as { r: Record<string, unknown> }[]).map(
          (x) => x.r,
        );
      }
      return out;
    },
    async snapshotMandates(ids) {
      const out: Record<string, unknown>[] = [];
      for (const chunk of chunks(ids)) {
        const r = await db.execute(
          sql`select row_to_json(m) as r from mandates m where m.id in (${lit(chunk)})`,
        );
        out.push(
          ...(r.rows as { r: Record<string, unknown> }[]).map((x) => x.r),
        );
      }
      return out;
    },
    async deleteMandates(ids) {
      for (const chunk of chunks(ids)) {
        await db.execute(sql`delete from mandates where id in (${lit(chunk)})`);
      }
    },
    async officialExists(id) {
      const r = await db.execute(
        sql`select count(*)::int as n from officials where id = ${id}`,
      );
      return (r.rows[0] as { n: number }).n > 0;
    },
    async setBirthDate(id, birthDate) {
      await db.execute(
        sql`update officials set birth_date = ${birthDate}, updated_at = now() where id = ${id}`,
      );
    },
    async restoreRows(table, rows) {
      if (rows.length === 0) return;
      const pkRes = await db.execute(sql`
        select a.attname as col from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = ${table}::regclass and i.indisprimary`);
      const pk = (pkRes.rows as { col: string }[]).map((r) => r.col);
      if (pk.length === 0)
        throw new Error(`restauration : ${table} sans clé primaire`);
      const cols = Object.keys(rows[0]).filter((c) => !pk.includes(c));
      const q = (c: string) => `"${c.replace(/"/g, '""')}"`;
      const action =
        cols.length > 0
          ? `UPDATE SET ${cols.map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(', ')}`
          : 'NOTHING';
      await db.execute(sql`
        insert into ${sql.identifier(table)}
        select * from json_populate_recordset(null::${sql.identifier(table)}, ${JSON.stringify(rows)}::json)
        on conflict (${sql.raw(pk.map(q).join(', '))}) do ${sql.raw(action)}`);
    },
    async mergePairs(pairs, dryRun) {
      await mergeDuplicateOfficials(db, { dryRun, pairs });
    },
  };
}
