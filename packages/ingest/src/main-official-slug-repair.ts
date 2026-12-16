/**
 * Point d'entrée CLI de la correction des slugs élus (#504, lot 2).
 *
 * Commande : `yarn --cwd packages/ingest ingest:official-slugs --dry-run`
 *            `yarn --cwd packages/ingest ingest:official-slugs --apply`
 *
 * Exactement un des deux flags est requis. `--dry-run` liste le plan sans rien
 * écrire. `--apply` écrit les corrections (table official_slug_redirects +
 * officials.slug, une transaction par fiche). Le script affiche l'hôte de
 * DATABASE_URL (sans identifiants) avant toute écriture. Sortie non nulle si
 * les flags sont absents ou incompatibles.
 *
 * Lit DATABASE_URL depuis l'environnement uniquement : le script ne charge
 * pas le `.env` racine (qui pointe vers la prod). Hors dev, ne jamais exporter
 * une URL de prod ici sans accord explicite.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { runOfficialSlugRepair } from './run-official-slug-repair.js';

const dryRun = process.argv.includes('--dry-run');
const apply = process.argv.includes('--apply');

if (dryRun === apply) {
  logger.error(
    'Exactement un des deux flags est requis : --dry-run ou --apply',
  );
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  logger.error('DATABASE_URL non définie');
  process.exit(1);
}
const host = new URL(databaseUrl).hostname;
logger.info(
  `Cible : ${host} (${apply ? 'écriture' : 'lecture seule, dry-run'})`,
);

runOfficialSlugRepair(createDb(databaseUrl), { apply })
  .then((result) => {
    logger.info(`Fiches déjà conformes : ${result.alreadyOk}`);
    logger.info(`Corrections planifiées : ${result.fixes.length}`);
    for (const fix of result.fixes) {
      logger.info(`  ${fix.id} ${fix.oldSlug} -> ${fix.newSlug}`);
    }
    logger.info(`À trancher (non écrites) : ${result.toDecide.length}`);
    for (const item of result.toDecide) {
      logger.info(
        `  ${item.id} ${item.slug} (attendu ${item.expected}) : ${item.reason}`,
      );
    }
    logger.info(
      apply
        ? `Corrections écrites : ${result.applied}`
        : 'Dry-run : aucune écriture.',
    );
    process.exit(0);
  })
  .catch((error) => {
    logger.error(`Correction des slugs échouée : ${error}`);
    if (error?.cause)
      logger.error(`Cause: ${error.cause?.message ?? error.cause}`);
    process.exit(1);
  });
