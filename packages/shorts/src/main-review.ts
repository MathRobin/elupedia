/**
 * CLI de la revue : `list` (défaut), `approve`, `reject`, `reopen` (approuvé
 * vers brouillon) et `auto` (revue automatique, DAG review-shorts). Appelé par
 * `yarn --cwd packages/shorts review`. Lit le .env de la racine via tsx.
 */
import { parseArgs } from 'node:util';
import { createDb, envValue } from '@elupedia/shared';
import { logger } from './logger.js';
import Anthropic from '@anthropic-ai/sdk';
import {
  formatReviewRow,
  listShorts,
  reopenShort,
  reviewShort,
} from './review.js';
import {
  createReviewModelCall,
  DEFAULT_REVIEW_MAX,
  REVIEW_MODEL,
  runAutoReview,
} from './review-auto.js';
import { DEFAULT_OUTPUT_DIR } from './voiceover.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    status: { type: 'string', default: 'draft' },
    note: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    max: { type: 'string' },
    model: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const [command, shortId] = positionals;

if (
  values.help ||
  !['list', 'approve', 'reject', 'auto', 'reopen', undefined].includes(command)
) {
  console.log(
    [
      'Usage:',
      '  yarn --cwd packages/shorts review [list] [--status draft|approved|published|rejected|candidate|all]',
      '  yarn --cwd packages/shorts review approve <id> [--note "…"]',
      '  yarn --cwd packages/shorts review reject <id> --note "…"',
      '  yarn --cwd packages/shorts review reopen <id> [--note "…"]   (approuvé → brouillon, avant publication)',
      '  yarn --cwd packages/shorts review auto [--max n] [--dry-run] [--model m]',
      '',
      'La revue est le seul gate manuel : relire le script, écouter la voix off,',
      'regarder la vidéo dans le dossier de sortie, puis approuver (publiable) ou',
      'rejeter. Pour corriger : script/voiceover/render avec --id <id> --force.',
      'review auto approuve les brouillons qui passent tous les contrôles (faits,',
      'validation, fichiers, vocabulaire relu par le modèle) ; le doute laisse en',
      'brouillon, jamais de rejet. Appelle le modèle (ANTHROPIC_API_KEY), y compris',
      'avec --dry-run, qui n’écrit rien. Voir docs/DOMAINS.md.',
    ].join('\n'),
  );
  process.exit(values.help ? 0 : 1);
}

const db = createDb();
const outputDir = envValue('SHORTS_OUTPUT_DIR') ?? DEFAULT_OUTPUT_DIR;

async function main(): Promise<void> {
  if (command === 'auto') {
    const apiKey = envValue('ANTHROPIC_API_KEY');
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY requise pour review auto');
    const max = Number(values.max ?? DEFAULT_REVIEW_MAX);
    if (!Number.isInteger(max) || max < 1) {
      throw new Error('--max attend un entier positif');
    }
    const reports = await runAutoReview(db, {
      dryRun: values['dry-run'],
      max,
      outputDir,
      today: new Date().toISOString().slice(0, 10),
      reviewText: createReviewModelCall(
        new Anthropic({ apiKey }),
        values.model ?? REVIEW_MODEL,
      ),
    });
    const count = (o: string) => reports.filter((r) => r.outcome === o).length;
    logger.info(
      `revue auto : ${count('approved')} approuvé(s), ${count('draft')} laissé(s) en brouillon, ${count('skipped')} ignoré(s)${values['dry-run'] ? ' (dry-run, rien écrit)' : ''}`,
    );
    return;
  }
  if (command === 'reopen') {
    if (!shortId) throw new Error('reopen attend l’identifiant d’un short');
    await reopenShort(
      db,
      shortId,
      new Date().toISOString().slice(0, 10),
      values.note,
    );
    logger.info(`short ${shortId} : remis en brouillon`);
    return;
  }
  if (command === undefined || command === 'list') {
    const statuses =
      values.status === 'all'
        ? ['candidate', 'draft', 'approved', 'published', 'rejected']
        : values.status.split(',');
    const rows = await listShorts(db, statuses);
    if (rows.length === 0) {
      console.log(`Aucun short au statut ${statuses.join(', ')}.`);
      return;
    }
    console.log(rows.map((r) => formatReviewRow(r, outputDir)).join('\n\n'));
    return;
  }
  if (!shortId) throw new Error(`${command} attend l'identifiant d'un short`);
  if (command === 'reject' && !values.note) {
    throw new Error('reject attend --note (motif, conservé dans notes)');
  }
  await reviewShort(db, {
    shortId,
    decision: command === 'approve' ? 'approved' : 'rejected',
    note: values.note,
  });
  logger.info(
    `short ${shortId} : ${command === 'approve' ? 'approuvé, publiable' : 'rejeté'}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(String(error));
    process.exit(1);
  });
