/**
 * Orchestration de l'ingestion des parrainages présidentiels (testable sans
 * base ni réseau) : boucle sur les élections, appels de lecture et d'upsert
 * injectés, rapport JSON, liste CSV des non-rattachés, garde « fichier hors
 * dépôt ». Appelé par `main-parrainages.ts` (`ingest:parrainages`).
 *
 * Une élection sans adresse (2027 avant publication) lève
 * ParrainageNotPublishedError : elle est signalée, rien n'est lu ni écrit, et
 * le run sort sans erreur (`notPublished: true`, pas de changement, donc pas
 * de rebuild). Une autre erreur est comptée dans `errors` et n'empêche pas les
 * élections suivantes.
 *
 * Pièges :
 * - `--dry-run` n'écrit rien en base. Le rapport et la liste `--list` sont
 *   quand même écrits (ils servent au contrôle à blanc) ; le rapport marque
 *   `dryRun: true`, `created: 0` et porte le nombre prévu dans `wouldCreate`.
 * - Le rapport ne porte jamais de nom. La liste, elle, en porte : elle doit
 *   être hors du dépôt (`checkOutsideRepo`).
 * - `updated` reste à 0 : les lignes déjà présentes ne sont pas des mises à
 *   jour (insert-only), sinon `hasChanges` déclencherait un rebuild à vide.
 */
import path from 'node:path';
import { logger } from './logger.js';
import {
  ParrainageNotPublishedError,
  type ParrainageElection,
  type ParrainageRow,
} from './sources/parrainages.js';
import { reportFromCounts } from './utils/change-detector.js';

/** Résultat de l'upsert d'une élection (voir upsert/sponsorships.ts). */
export interface ParrainagesUpsertResult {
  created: number;
  updated: number;
  matched: number;
  unmatched: ParrainageRow[];
}

/** Dépendances injectées : lecture du fichier d'une élection, écriture en base. */
export interface ParrainagesDeps {
  fetchRows: (election: ParrainageElection) => Promise<ParrainageRow[]>;
  upsert: (
    rows: ParrainageRow[],
    year: number,
    options: { dryRun: boolean },
  ) => Promise<ParrainagesUpsertResult>;
}

export interface ParrainagesSummary {
  year: number;
  rows: number;
  matched: number;
  matchRate: number | null;
  unmatched: number;
}

export interface ParrainagesRunResult {
  created: number;
  skipped: number;
  errors: number;
  notPublished: boolean;
  summary: ParrainagesSummary | null;
  /** Non-rattachés de la dernière élection traitée avec succès ; null si aucune. */
  unmatched: ParrainageRow[] | null;
}

/** Filtre les élections configurées sur l'année demandée (toutes si null). */
export function selectElections(
  all: ParrainageElection[],
  year: number | null,
): ParrainageElection[] {
  return year === null ? all : all.filter((election) => election.year === year);
}

/**
 * Refuse un chemin relatif ou situé sous la racine du dépôt : la liste des
 * non-rattachés contient des noms. Retourne le chemin résolu.
 */
export function checkOutsideRepo(
  file: string,
  flag: string,
  repoRoot: string,
  usage: string,
): string {
  if (!path.isAbsolute(file)) {
    throw new Error(`${flag} : chemin absolu requis (${usage})`);
  }
  const resolved = path.resolve(file);
  if (resolved === repoRoot || resolved.startsWith(repoRoot + path.sep)) {
    throw new Error(`${flag} : fichier hors du dépôt requis`);
  }
  return resolved;
}

/** Contenu CSV (séparateur « ; ») des lignes non rattachées. */
export function unmatchedListCsv(rows: ParrainageRow[]): string {
  const header = 'nom;prenom;mandat;circonscription;departement;candidat;date';
  const lines = rows.map((row) =>
    [
      row.nom,
      row.prenom,
      row.mandat,
      row.circonscription,
      row.departement,
      row.candidat,
      row.datePublication,
    ]
      .map((value) => `"${value.replace(/"/g, '""')}"`)
      .join(';'),
  );
  return [header, ...lines].join('\n') + '\n';
}

/** Boucle sur les élections. Une erreur par élection est comptée, pas levée. */
export async function runParrainages(
  elections: ParrainageElection[],
  dryRun: boolean,
  deps: ParrainagesDeps,
): Promise<ParrainagesRunResult> {
  const result: ParrainagesRunResult = {
    created: 0,
    skipped: 0,
    errors: 0,
    notPublished: false,
    summary: null,
    unmatched: null,
  };

  for (const election of elections) {
    logger.info(
      `=== Parrainages ${election.year}${dryRun ? ' (dry-run)' : ''} ===`,
    );
    try {
      const rows = await deps.fetchRows(election);
      const res = await deps.upsert(rows, election.year, { dryRun });
      result.created += res.created;
      result.skipped += res.updated;
      const matchRate = rows.length > 0 ? res.matched / rows.length : null;
      logger.info(
        `[Parrainages] ${election.year} : taux de rattachement ${matchRate === null ? 'n/a' : (matchRate * 100).toFixed(1) + ' %'}, ${res.unmatched.length} non rattachées`,
      );
      result.summary = {
        year: election.year,
        rows: rows.length,
        matched: res.matched,
        matchRate,
        unmatched: res.unmatched.length,
      };
      result.unmatched = res.unmatched;
    } catch (error) {
      if (error instanceof ParrainageNotPublishedError) {
        result.notPublished = true;
        logger.warn(error.message);
        continue;
      }
      result.errors++;
      logger.error(
        `Parrainages ${election.year} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return result;
}

/**
 * Rapport JSON du run. `hasChanges` ne dépend que de `created` écrit : en
 * dry-run il est faux, et une élection non publiée ne déclenche rien.
 */
export function buildParrainagesReport(input: {
  year: number | null;
  dryRun: boolean;
  result: ParrainagesRunResult;
}) {
  const { year, dryRun, result } = input;
  const base = reportFromCounts(`parrainages-${year}`, {
    created: dryRun ? 0 : result.created,
    updated: 0,
    errors: result.errors,
  });
  return {
    ...base,
    // Pas de nom ici : le rapport peut être lu par l'admin et publié dans les journaux.
    year,
    dryRun,
    wouldCreate: dryRun ? result.created : null,
    skippedExisting: result.skipped,
    notPublished: result.notPublished,
    summary: result.summary,
  };
}
