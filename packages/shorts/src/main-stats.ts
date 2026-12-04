import { parseArgs } from 'node:util';
import { createDb, envValue } from '@elupedia/shared';
import { logger } from './logger.js';
import { collectStats, formatStats, listStats } from './stats.js';
import { createStatsFetcher } from './youtube-stats.js';
import { refreshAccessToken } from './youtube.js';
import { writeShortsFailureReport, writeShortsReport } from './report.js';

/**
 * CLI du relevé d'audience : `stats` écrit un relevé par short publié (un par
 * jour UTC), `stats --list` relit la série et affiche score et vues côte à
 * côte. Mêmes identifiants OAuth que `publish` ; le scope déjà accordé suffit
 * (voir youtube-stats.ts). `--list` ne touche ni au réseau ni à l'écriture :
 * ni clé YouTube ni rapport de run.
 */

const { values } = parseArgs({
  options: {
    id: { type: 'string' },
    list: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(
    [
      'Usage: yarn --cwd packages/shorts stats [options]',
      '',
      'Relève sur YouTube les vues, likes et commentaires des shorts en ligne et',
      'les enregistre dans video_short_stats, un relevé par jour et par short.',
      'Nécessite YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET et',
      'YOUTUBE_REFRESH_TOKEN (les mêmes que publish, aucun scope de plus).',
      '',
      'Options:',
      '  --list       Affiche les relevés existants (score, vues, progression), sans rien relever',
      '  --id <uuid>  Un short précis',
      '  --force      Relève même si le short a déjà un relevé du jour',
      '  --dry-run    Affiche ce qui serait enregistré, sans écrire',
    ].join('\n'),
  );
  process.exit(0);
}

const db = createDb();

async function list(): Promise<void> {
  console.log(formatStats(await listStats(db)));
}

async function collect(): Promise<void> {
  const clientId = envValue('YOUTUBE_CLIENT_ID');
  const clientSecret = envValue('YOUTUBE_CLIENT_SECRET');
  const refreshToken = envValue('YOUTUBE_REFRESH_TOKEN');
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET et YOUTUBE_REFRESH_TOKEN sont requises',
    );
  }
  const accessToken = await refreshAccessToken(
    { clientId, clientSecret },
    refreshToken,
  );
  const { captured, skipped, missing } = await collectStats(
    db,
    createStatsFetcher(accessToken),
    {
      shortId: values.id,
      force: values.force,
      dryRun: values['dry-run'],
    },
  );
  logger.info(
    `${captured.length} relevé(s), ${skipped.length} ignoré(s), ${missing.length} vidéo(s) introuvable(s)${values['dry-run'] ? ' (dry-run : rien écrit)' : ''}`,
  );
  if (!values['dry-run']) {
    writeShortsReport('stats', {
      done: captured.length,
      failed: missing.length,
    });
  }
  if (missing.length > 0) process.exit(1);
}

(values.list ? list() : collect())
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Relevé échoué : ${error}`);
    if (!values.list && !values['dry-run']) writeShortsFailureReport('stats');
    process.exit(1);
  });
