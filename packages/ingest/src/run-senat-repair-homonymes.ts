/**
 * Réparation des rattachements sénateur ambigus sur clé nom + prénom (#617).
 *
 * Orchestration : lit les fiches, les mandats, les redirections de slug et l'état
 * civil du Sénat, planifie avec upsert/senat-homonymes-repair.ts, puis :
 * - dry-run (défaut) : compte par règle, par raison d'ignorance, redirections
 *   prévues et fiches orphelines ; n'écrit rien (la fusion est simulée par
 *   mergeDuplicateOfficials en dry-run) ;
 * - `--apply --backup <fichier>` : écrit d'abord la sauvegarde (état avant de
 *   chaque mandat et fiche touchés, avec les lignes dépendantes), puis retire les
 *   mandats erronés, fusionne les doublons (merge-duplicate-officials.ts, option
 *   `pairs`), corrige la naissance de la fiche conservée et crée les redirections
 *   de slug. Les paires que la fusion ignore (conflit, proposition bloquante) sont
 *   rapportées avec leur raison ;
 * - `--restore <fichier>` : remet l'état de la sauvegarde (redirections créées
 *   supprimées, lignes upsertées par identifiant).
 * - `bilanLine` : ligne de bilan de main-senat-repair-homonymes.ts, « à retirer »
 *   en dry-run, « retiré(s) » seulement après un `--apply`.
 *
 * Commande : `yarn --cwd packages/ingest ingest:senat:repair-homonymes`
 * (main-senat-repair-homonymes.ts, docs/INGEST.md).
 *
 * Pièges :
 * - DATABASE_URL vient de l'environnement uniquement (le .env racine pointe vers la prod).
 * - Sauvegarde et liste contiennent des noms et des dates : fichiers neufs hors
 *   du dépôt (refus sinon). Ne jamais les committer.
 * - La restauration rétablit les lignes de la sauvegarde sans contrôler ce qui a
 *   changé depuis : ne pas s'en servir comme rollback d'un autre run.
 * - Écritures non transactionnelles (driver HTTP Neon), paire par paire : fusion,
 *   puis naissance et redirections de cette paire. Reprise après interruption :
 *   - relançables sans réserve : dry-run, --list, --restore (rejouable) ;
 *   - interruption avant la première fusion : relancer --apply avec un nouveau --backup ;
 *   - interruption après une fusion : reprise NON garantie (la naissance et les
 *     redirections de la paire en cours ne sont pas détectées au relancement).
 *     Marche à suivre : --restore <sauvegarde du run interrompu>, puis --apply
 *     avec un nouveau --backup.
 *   Le dry-run simule les fusions avant le retrait des mandats erronés que
 *   l'apply fait en premier ; pas de divergence attendue (voir docs/INGEST.md). */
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
  type MergeSummary,
} from './merge-duplicate-officials.js';
import {
  planSenatHomonymRepair,
  type DuplicateMerge,
  type RepairMandate,
  type RepairOfficial,
  type RepairPlan,
  type RepairSenator,
  type SlugRedirect,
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
  /** Redirections existantes : ancien slug → id de la fiche visée. */
  readRedirectMap(): Promise<Map<string, string>>;
  snapshotOfficial(id: string): Promise<Record<string, unknown> | null>;
  snapshotMergeTables(
    keptId: string,
    dupId: string,
  ): Promise<Record<string, Record<string, unknown>[]>>;
  snapshotMandates(ids: string[]): Promise<Record<string, unknown>[]>;
  deleteMandates(ids: string[]): Promise<void>;
  officialExists(id: string): Promise<boolean>;
  setBirthDate(id: string, birthDate: string): Promise<void>;
  insertRedirects(rows: SlugRedirect[]): Promise<void>;
  deleteRedirects(rows: SlugRedirect[]): Promise<void>;
  restoreRows(table: string, rows: Record<string, unknown>[]): Promise<void>;
  mergePairs(pairs: DuplicatePair[], dryRun: boolean): Promise<MergeSummary>;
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
    /** Redirections prévues pour cette fusion (supprimées à la restauration). */
    redirects: SlugRedirect[];
  }[];
}

export interface MergeSkip {
  keptId: string;
  dupId: string;
  reason: string;
}

export interface RepairReport {
  mode: 'dry-run' | 'apply';
  officialsRead: number;
  mandatesDeleted: number;
  merges: number;
  redirects: number;
  orphans: number;
  skipped: SkipCounts;
  /** Paires de fusion ignorées par merge-duplicate-officials, avec leur raison. */
  skippedMerges: MergeSkip[];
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
      redirects: m.redirects,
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

export interface ApplyResult {
  mergesDone: number;
  redirectsCreated: number;
  skippedMerges: MergeSkip[];
}

/**
 * Applique le plan, paire par paire : fusion d'une paire, puis sa naissance et
 * ses redirections, avant la paire suivante. Les retraits de mandats erronés
 * passent en premier. La sauvegarde doit déjà être écrite. Une paire que la
 * fusion ignore n'est ni corrigée ni redirigée : elle est rendue dans
 * `skippedMerges`.
 */
export async function applyRepairPlan(
  plan: RepairPlan,
  officialById: ReadonlyMap<string, RepairOfficial>,
  store: RepairStore,
): Promise<ApplyResult> {
  const result: ApplyResult = {
    mergesDone: 0,
    redirectsCreated: 0,
    skippedMerges: [],
  };
  if (plan.mandateDeletions.length > 0) {
    await store.deleteMandates(
      plan.mandateDeletions.flatMap((d) => d.mandateIds),
    );
  }
  for (const m of plan.merges) {
    const [pair] = pairsFor([m], officialById);
    const summary = await store.mergePairs([pair], false);
    if (summary.skippedPairs.length > 0) {
      result.skippedMerges.push(...summary.skippedPairs);
      continue;
    }
    if (await store.officialExists(m.dupId)) continue;
    await store.setBirthDate(m.keptId, m.sourceBirthDate);
    await store.insertRedirects(m.redirects);
    result.mergesDone++;
    result.redirectsCreated += m.redirects.length;
  }
  return result;
}

/** Remet l'état de la sauvegarde : redirections créées, fiche conservée, doublon, lignes dépendantes, mandats retirés. */
export async function restoreRepairBackup(
  backup: RepairBackup,
  store: RepairStore,
): Promise<void> {
  for (const m of [...backup.merges].reverse()) {
    await store.deleteRedirects(m.redirects ?? []);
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
  const redirects = await store.readRedirectMap();
  const plan = planSenatHomonymRepair(
    candidates,
    candidateMandates,
    senators,
    referenced,
    redirects,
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

/**
 * Ligne de bilan affichée en fin de commande. En dry-run, les mandats sont
 * "à retirer" ; en apply, ils sont retirés. Les cas intacts = règles qui ont
 * laissé la fiche ou le mandat en place.
 */
export function bilanLine(
  report: Pick<RepairReport, 'mode' | 'mandatesDeleted' | 'merges' | 'skipped'>,
): string {
  const retires = report.mode === 'apply' ? 'retiré(s)' : 'à retirer';
  const intacts = Object.values(report.skipped.byRule).reduce(
    (a, b) => a + b,
    0,
  );
  return `Bilan (${report.mode}) : ${report.mandatesDeleted} mandat(s) ${retires}, ${report.merges} fusion(s), ${intacts} cas intact(s).`;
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
  const {
    plan: rawPlan,
    officialById,
    officialsRead,
  } = await planFromStore(store, options.fetchFn);

  // Prédiction exacte : la fusion simulée dit quelles paires seraient ignorées.
  // Elles sortent du plan, dans le dry-run comme dans l'apply, pour que les
  // comptes soient les mêmes des deux côtés.
  const plan: RepairPlan = {
    ...rawPlan,
    merges: [],
    skipped: [...rawPlan.skipped],
  };
  const predictedSkips: MergeSkip[] = [];
  if (rawPlan.merges.length > 0) {
    const dry = await store.mergePairs(
      pairsFor(rawPlan.merges, officialById),
      true,
    );
    predictedSkips.push(...dry.skippedPairs);
    const ignored = new Map(dry.skippedPairs.map((s) => [s.dupId, s.reason]));
    for (const m of rawPlan.merges) {
      const reason = ignored.get(m.dupId);
      if (reason === undefined) plan.merges.push(m);
      else
        plan.skipped.push({
          rule: 'doublon',
          officialId: m.keptId,
          reason: `paire ignorée par la fusion : ${reason}`,
        });
    }
  }

  const skipped = countSkips(plan);
  const deleted = plan.mandateDeletions.reduce(
    (n, d) => n + d.mandateIds.length,
    0,
  );
  const redirectCount = plan.merges.reduce((n, m) => n + m.redirects.length, 0);
  logger.info(
    `Réparation homonymes sénat : ${officialsRead} fiches lues, ` +
      `${plan.mandateDeletions.length} fiche(s) à mandat erroné (${deleted} mandat(s)), ` +
      `${plan.merges.length} doublon(s) à fusionner, ${redirectCount} redirection(s) prévue(s), ` +
      `${plan.orphans.length} fiche(s) qui resteront sans mandat (non modifiées), ` +
      `${plan.skipped.length} cas laissé(s) intact(s)`,
  );
  for (const [reason, count] of Object.entries(skipped.byReason)) {
    logger.info(`  intact : ${reason} : ${count}`);
  }

  const report: RepairReport = {
    mode: options.apply ? 'apply' : 'dry-run',
    officialsRead,
    mandatesDeleted: deleted,
    merges: plan.merges.length,
    redirects: redirectCount,
    orphans: plan.orphans.length,
    skipped,
    skippedMerges: [...predictedSkips],
  };

  if (options.apply) {
    const backup = await buildBackup(plan, store);
    writeNewFile(backupFile!, `${JSON.stringify(backup, null, 2)}\n`);
    logger.info(`Sauvegarde écrite hors dépôt : ${backupFile}`);
    const applied = await applyRepairPlan(plan, officialById, store);
    logger.info(
      `Réparation appliquée : ${applied.mergesDone} fusion(s), ${applied.redirectsCreated} redirection(s) créée(s).`,
    );
    if (
      applied.mergesDone !== plan.merges.length ||
      applied.redirectsCreated !== redirectCount ||
      applied.skippedMerges.length > 0
    ) {
      logger.warn(
        `Écart dry-run / apply : prévu ${plan.merges.length} fusion(s) et ${redirectCount} redirection(s), fait ${applied.mergesDone} et ${applied.redirectsCreated}, ${applied.skippedMerges.length} paire(s) ignorée(s) à l'apply. Relire la liste.`,
      );
    }
    report.merges = applied.mergesDone;
    report.redirects = applied.redirectsCreated;
    report.skippedMerges = [...predictedSkips, ...applied.skippedMerges];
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
          `doublon\t${m.dupId}\t${m.dupSlug ?? '-'}\tfusionner dans ${m.keptId} (${m.keptSlug ?? '-'}), slug final ${m.finalSlug ?? '-'}, naissance corrigée, ${m.redirects.length} redirection(s)`,
      ),
      ...plan.orphans.map(
        (o) =>
          `orpheline\t${o.officialId}\t${o.slug ?? '-'}\taucun mandat restant, rien modifié`,
      ),
      ...plan.skipped.map(
        (s) => `${s.rule}\t${s.officialId}\t-\tintact : ${s.reason}`,
      ),
    ];
    writeNewFile(listFile, `${lines.join('\n')}\n`);
    logger.info(`Liste écrite hors dépôt : ${listFile}`);
  }
  if (report.skippedMerges.length > 0) {
    logger.warn(
      `${report.skippedMerges.length} paire(s) de doublon ignorée(s) par la fusion (voir la liste) : à traiter à la main. Code de sortie 0.`,
    );
  }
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
  logger.info(
    `Restauration : ${backup.deletions.length} sauvegarde(s) de mandat, ${backup.merges.length} fusion(s) remises, redirections créées supprimées.`,
  );
  return backup.deletions.length + backup.merges.length;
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
    async readRedirectMap() {
      const r = await db.execute(
        sql`select old_slug, official_id from official_slug_redirects`,
      );
      return new Map(
        (r.rows as { old_slug: string; official_id: string }[]).map((x) => [
          x.old_slug,
          x.official_id,
        ]),
      );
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
    async insertRedirects(rows) {
      for (const r of rows) {
        await db.execute(sql`
          insert into official_slug_redirects (old_slug, official_id)
          values (${r.oldSlug}, ${r.officialId})
          on conflict (old_slug) do nothing`);
      }
    },
    async deleteRedirects(rows) {
      for (const r of rows) {
        await db.execute(sql`
          delete from official_slug_redirects
          where old_slug = ${r.oldSlug} and official_id = ${r.officialId}`);
      }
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
      return mergeDuplicateOfficials(db, { dryRun, pairs });
    },
  };
}
