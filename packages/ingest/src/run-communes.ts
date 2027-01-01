/**
 * Orchestration de `ingest:communes` (#642) : lit le COG du millésime demandé,
 * calcule le plan d'écriture, l'applique (sauf `--dry-run`), puis compare les
 * maires en exercice à la table pour compter les écarts.
 *
 * Étapes : fetchCogFiles (réseau ou `--dir`) → parseCogFiles (format contrôlé)
 * → planCommuneChanges (lecture base) → applyCommunePlan (écriture) →
 * contrôle de couverture (lecture `mandates`, lecture seule).
 *
 * Écrit : `communes`, `commune_slug_redirects` (hors dry-run). Lit : `communes`,
 * `mandates` (maires en exercice, `erroneous = false`).
 *
 * Pièges :
 * - Le rattachement d'un maire sur une commune déléguée ou associée se fait par
 *   `communes.parent_code` dans le rapport ; `mandates` n'est pas modifié.
 * - Le contrôle de couverture compare au référentiel du millésime lu, pas à la
 *   base après écriture : c'est le même ensemble hors communes désactivées.
 *
 * Appelants : main-communes.ts. Pas de DAG (commande annuelle manuelle).
 */
import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import {
  communes,
  createDb,
  mandates,
  type CommuneType,
} from '@elupedia/shared';
import {
  COG_LICENCE,
  COG_SOURCE_NAME,
  cogArticleUrl,
  fetchCogFiles,
  parseCogFiles,
  type CogRawFile,
} from './sources/insee-cog.js';
import {
  applyCommunePlan,
  planCommuneChanges,
  toCommuneWrite,
  type CommunePlan,
  type CommuneWrite,
  type ExistingCommune,
} from './upsert/communes.js';
import { logger } from './logger.js';

type Db = ReturnType<typeof createDb>;

/** Source de repli pour la provenance quand l'article du millésime n'est pas connu. */
const FALLBACK_SOURCE_URL = 'https://www.insee.fr/fr/statistiques';

export interface CommunesRunOptions {
  millesime: number;
  /** Dossier local contenant les fichiers COG (sinon téléchargement). */
  dir?: string;
  dryRun: boolean;
  db?: Db;
  fetchFn?: typeof fetch;
  now?: Date;
}

export interface CommunesReport {
  millesime: number;
  dryRun: boolean;
  files: { file: string; bytes: number; sha256: string }[];
  countsByType: Record<string, number>;
  /** Lignes de v_commune_comer hors commune, par nature (non importées). */
  excludedComerByNature: Record<string, number>;
  plan: {
    inserted: number;
    updated: number;
    reactivated: number;
    unchanged: number;
    renamed: number;
    deactivated: number;
  };
  coverage: {
    /** Codes de maires en exercice distincts dans `mandates`. */
    mayorCodes: number;
    /** Codes de maires sans ligne dans le référentiel (écart). */
    mayorCodesWithoutRow: number;
    /** Codes de maires qui sont un code de commune déléguée ou associée (COMD/COMA). */
    mayorCodesOnDelegated: number;
    /** Parmi eux, codes sans commune de même code : rattachés à la commune mère (parent_code). */
    mayorCodesOnDelegatedOnly: number;
    /** Communes mères distinctes de ces derniers codes. */
    delegatedParents: number;
    /** Communes de l'ensemble `commune` sans maire en exercice. */
    communesWithoutMayor: number;
  };
}

export async function runCommunes(
  options: CommunesRunOptions,
): Promise<CommunesReport> {
  const now = options.now ?? new Date();
  const rawFiles = await fetchCogFiles(options.millesime, {
    dir: options.dir,
    fetchFn: options.fetchFn,
  });
  const reference = parseCogFiles(options.millesime, rawFiles);
  logger.info(
    `COG ${options.millesime} : ${reference.communes.length} lignes lues (${JSON.stringify(reference.countsByType)})`,
  );

  const sourceUrl = cogArticleUrl(options.millesime) ?? FALLBACK_SOURCE_URL;
  const incoming: CommuneWrite[] = reference.communes.map((commune) =>
    toCommuneWrite(commune, {
      millesime: options.millesime,
      source: COG_SOURCE_NAME,
      sourceUrl,
      licence: COG_LICENCE,
      fetchedAt: now,
    }),
  );

  const db = options.db ?? createDb();
  const existingRows = await db
    .select({
      codeInsee: communes.codeInsee,
      type: communes.type,
      name: communes.name,
      slug: communes.slug,
      departmentCode: communes.departmentCode,
      departmentName: communes.departmentName,
      regionCode: communes.regionCode,
      regionName: communes.regionName,
      parentCode: communes.parentCode,
      millesime: communes.millesime,
      isActive: communes.isActive,
    })
    .from(communes);
  const existing: ExistingCommune[] = existingRows.map((row) => ({
    ...row,
    type: row.type as CommuneType,
  }));
  const plan: CommunePlan = planCommuneChanges(existing, incoming);
  logger.info(
    `Plan : ${plan.inserted} insertions, ${plan.updated} mises à jour, ${plan.reactivated} réactivations, ${plan.unchanged} inchangées, ${plan.renames.length} changements de slug, ${plan.deactivate.length} désactivations`,
  );

  if (options.dryRun) {
    logger.info('Dry-run : aucune écriture');
  } else {
    await applyCommunePlan(db, plan);
    logger.info('Écriture terminée');
  }

  const coverage = await checkMayorCoverage(db, incoming);

  return {
    millesime: options.millesime,
    dryRun: options.dryRun,
    files: rawFiles.map((file) => describeFile(file)),
    countsByType: reference.countsByType,
    excludedComerByNature: reference.excludedComerByNature,
    plan: {
      inserted: plan.inserted,
      updated: plan.updated,
      reactivated: plan.reactivated,
      unchanged: plan.unchanged,
      renamed: plan.renames.length,
      deactivated: plan.deactivate.length,
    },
    coverage,
  };
}

/** Empreinte et taille d'un fichier lu, sans son contenu (le rapport ne le porte pas). */
function describeFile(file: CogRawFile): {
  file: string;
  bytes: number;
  sha256: string;
} {
  return {
    file: file.fileName,
    bytes: Buffer.byteLength(file.text, 'utf-8'),
    sha256: createHash('sha256').update(file.text, 'utf-8').digest('hex'),
  };
}

/**
 * Compte les maires en exercice (lecture seule) par rapport au référentiel
 * entrant. Les codes ne sont pas nominatifs, mais le rapport ne les liste pas.
 */
export async function checkMayorCoverage(
  db: Db,
  incoming: CommuneWrite[],
): Promise<CommunesReport['coverage']> {
  const rows = await db
    .selectDistinct({ communeCode: mandates.communeCode })
    .from(mandates)
    .where(
      and(
        eq(mandates.type, 'maire'),
        isNull(mandates.endDate),
        eq(mandates.erroneous, false),
      ),
    );
  const mayorCodes = rows
    .map((r) => r.communeCode)
    .filter((c): c is string => c !== null);
  return computeMayorCoverage(mayorCodes, incoming);
}

/**
 * Calcul pur de la couverture (testé sans base). Un code de maire est couvert
 * par la ligne de type `commune` de même code. Un code de déléguée ou associée
 * est compté à part ; s'il n'a pas de commune de même code, il est rattaché à
 * sa commune mère (`parentCode`).
 */
export function computeMayorCoverage(
  mayorCodes: string[],
  incoming: CommuneWrite[],
): CommunesReport['coverage'] {
  const mayorSet = new Set(mayorCodes);
  const communeCodes = new Set(
    incoming.filter((r) => r.type === 'commune').map((r) => r.codeInsee),
  );
  const delegatedByCode = new Map<string, CommuneWrite>();
  for (const row of incoming) {
    if (row.type === 'commune_deleguee' || row.type === 'commune_associee') {
      delegatedByCode.set(row.codeInsee, row);
    }
  }
  let withoutRow = 0;
  let onDelegated = 0;
  let onDelegatedOnly = 0;
  const parents = new Set<string>();
  for (const code of mayorSet) {
    const delegated = delegatedByCode.get(code);
    if (delegated) onDelegated += 1;
    if (communeCodes.has(code)) continue;
    if (!delegated) {
      withoutRow += 1;
      continue;
    }
    onDelegatedOnly += 1;
    if (delegated.parentCode) parents.add(delegated.parentCode);
  }
  let communesWithoutMayor = 0;
  for (const code of communeCodes) {
    if (!mayorSet.has(code)) communesWithoutMayor += 1;
  }
  return {
    mayorCodes: mayorSet.size,
    mayorCodesWithoutRow: withoutRow,
    mayorCodesOnDelegated: onDelegated,
    mayorCodesOnDelegatedOnly: onDelegatedOnly,
    delegatedParents: parents.size,
    communesWithoutMayor,
  };
}
