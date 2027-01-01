/**
 * Point d'entrée CLI de l'ingestion des conseillers municipaux (source RNE,
 * ~510 000 lignes).
 *
 * Commande : `yarn --cwd packages/ingest ingest:conseillers-municipaux [--dry-run] [--help]`
 *   `--dry-run` télécharge et parse le fichier, affiche les volumes, sans
 *   connexion DB ni écriture (ni rapport de changements).
 *
 * Convention du package : un `main-*.ts` est un point d'entrée CLI, et rien
 * d'autre — il parse les arguments, lance l'orchestrateur `run-*.ts` du même
 * nom, écrit le rapport de changements et fixe le code de sortie. Toute la
 * logique (lecture des sources, upserts) vit dans le `run-*.ts`, testable
 * sans processus ni process.exit().
 *
 * Le rapport JSON écrit à la racine du package et la sortie GITHUB_OUTPUT
 * (voir utils/change-detector.ts) servent à l'orchestrateur à décider s'il
 * faut reconstruire le site. Logique dans `run-conseillers-municipaux.ts`.
 */
import { logger } from './logger.js';
import { exitCodeFor } from './run-helpers.js';
import { parseCliArgs, CONSEILLERS_MUNICIPAUX_STEP_NAMES } from './cli.js';
import { runConseillersMunicipaux } from './run-conseillers-municipaux.js';
import {
  detectChanges,
  writeChangeReport,
  setGitHubOutput,
} from './utils/change-detector.js';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');

// null = --help affiché par parseCliArgs : on sort sans rien lancer.
let enabledSteps;
try {
  enabledSteps = parseCliArgs(
    argv.filter((arg) => arg !== '--dry-run'),
    CONSEILLERS_MUNICIPAUX_STEP_NAMES,
  );
} catch (error) {
  logger.error(String(error));
  process.exit(1);
}

if (!enabledSteps) {
  process.exit(0);
}

runConseillersMunicipaux(enabledSteps, { dryRun })
  .then((results) => {
    if (dryRun) {
      process.exit(exitCodeFor(results));
    }

    const report = detectChanges(results);
    writeChangeReport(report, 'ingest-report-conseillers-municipaux.json');
    setGitHubOutput(report);

    logger.info(`Rebuild needed: ${report.hasChanges ? 'YES' : 'NO'}`);

    process.exit(exitCodeFor(results));
  })
  .catch((error) => {
    logger.error(`Ingestion Conseillers municipaux failed: ${error}`);
    process.exit(1);
  });
