/**
 * Point d'entrée CLI de la classification thématique des scrutins (M23T4).
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ballot-themes:seed` : synchronise le référentiel
 *   de thèmes en base (idempotent). À lancer avant tout classement.
 * - `yarn --cwd packages/ingest ballot-themes --dry-run` : mesure seule (aucune
 *   écriture) ; imprime le taux de scrutins classés par chambre et un
 *   échantillon pour contrôle manuel de la précision.
 * - `yarn --cwd packages/ingest ballot-themes` : écrit ballot_themes (method
 *   = 'keyword'), en remplaçant les seuls liens calculés précédemment.
 *
 * Convention du package : ce fichier ne fait que parser les arguments et fixer
 * le code de sortie ; la logique est dans `run-ballot-themes.ts`.
 */
import { classifyBallotThemes, seedThemes } from './run-ballot-themes.js';
import { logger } from './logger.js';

const args = new Set(process.argv.slice(2));

async function main(): Promise<void> {
  if (args.has('--seed')) {
    await seedThemes();
    return;
  }
  const dryRun = args.has('--dry-run');
  const result = await classifyBallotThemes({ dryRun });
  logger.info(`Scrutins sans thème : ${result.withoutTheme}`);
  for (const [chamber, counts] of Object.entries(result.chamberCounts)) {
    const pct = counts.scanned
      ? Math.round((100 * counts.withTheme) / counts.scanned)
      : 0;
    logger.info(
      `  ${chamber} : ${counts.withTheme}/${counts.scanned} classés (${pct} %)`,
    );
  }
  logger.info(`Par thème : ${JSON.stringify(result.perTheme)}`);
  if (dryRun) {
    for (const s of result.sample) {
      logger.info(
        `  [${s.chamber}] ${s.themes.join(', ') || '—'} :: ${s.title}`,
      );
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Classification des scrutins en échec : ${error}`);
    process.exit(1);
  });
