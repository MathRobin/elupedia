/**
 * CLI `script` de packages/shorts : génère le script (scènes, voix off, textes)
 * des shorts au statut candidate via l'API Claude (generate-script.ts), puis
 * écrit le rapport `script` (report.ts). Options : --id, --force, --model,
 * --dry-run ; `--help` affiche l'aide. Nécessite ANTHROPIC_API_KEY (sans elle,
 * sortie 1 avant tout appel).
 *
 * Appelants : `yarn --cwd packages/shorts script`, lancé par les DAG
 * dagu-dags/shorts-votes.yaml et dagu-dags/ingest-votes.yaml.
 * Connexion : `createDb()` (DATABASE_URL).
 * Piège : un script d'un scrutin ancien non retenu (`archiveFailed`) ne stoppe
 * pas le lot, il n'émet qu'un avertissement ; le code de sortie vient de
 * `scriptBatchExitCode`.
 */
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { createDb, envValue } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  DEFAULT_MODEL,
  createModelCall,
  generateScriptsForShorts,
  scriptBatchExitCode,
} from './generate-script.js';
import { writeShortsFailureReport, writeShortsReport } from './report.js';

const { values } = parseArgs({
  options: {
    id: { type: 'string' },
    model: { type: 'string', default: DEFAULT_MODEL },
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(
    [
      'Usage: yarn --cwd packages/shorts script [options]',
      '',
      'Génère le script (scènes, voix off, textes) des shorts au statut',
      'candidate via l’API Claude, le valide, puis passe le short en draft.',
      'Nécessite ANTHROPIC_API_KEY.',
      '',
      'Options:',
      '  --id <uuid>      Un short précis (sinon tous les candidate sans script)',
      '  --force          Regénère même si un script existe déjà',
      `  --model <id>     Modèle (défaut : ${DEFAULT_MODEL})`,
      '  --dry-run        Affiche le script sans rien écrire',
    ].join('\n'),
  );
  process.exit(0);
}

if (!envValue('ANTHROPIC_API_KEY')) {
  logger.error('ANTHROPIC_API_KEY manquante');
  if (!values['dry-run']) writeShortsFailureReport('script');
  process.exit(1);
}

generateScriptsForShorts(createDb(), createModelCall(new Anthropic()), {
  shortId: values.id,
  force: values.force,
  dryRun: values['dry-run'],
  model: values.model,
})
  .then((result) => {
    const { generated, failed, archiveFailed } = result;
    logger.info(
      `${generated.length} script(s) généré(s), ${failed.length} échec(s)${values['dry-run'] ? ' (dry-run : rien écrit)' : ''}`,
    );
    for (const { id, reason } of archiveFailed) {
      logger.warn(
        `avertissement : script du scrutin ancien ${id} non retenu (${reason}) ; les étapes suivantes continuent`,
      );
    }
    if (!values['dry-run'])
      writeShortsReport('script', {
        done: generated.length,
        failed: failed.length,
      });
    process.exit(scriptBatchExitCode(result));
  })
  .catch((error) => {
    logger.error(`Génération des scripts échouée : ${error}`);
    if (!values['dry-run']) writeShortsFailureReport('script');
    process.exit(1);
  });
