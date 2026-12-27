/**
 * Point d'entrée CLI de la correction des slugs élus (#504, lot 2 ; #553).
 *
 * Commandes :
 *   yarn --cwd packages/ingest ingest:official-slugs --dry-run
 *   yarn --cwd packages/ingest ingest:official-slugs --apply
 *   yarn --cwd packages/ingest ingest:official-slugs --suffixes --dry-run [--list <fichier>]
 *   yarn --cwd packages/ingest ingest:official-slugs --suffixes --apply --journal <fichier> [--list <fichier>]
 *
 * Exactement un des deux flags `--dry-run` / `--apply` est requis. Sans
 * `--suffixes` : lot 2 (écarts de translittération et tirets, official-slug-repair.ts).
 * Avec `--suffixes` : suffixes orphelins `-N` (official-slug-suffix.ts). Avec
 * `--apply --suffixes`, `--journal <fichier>` est obligatoire : le plan complet
 * y est écrit avant la première écriture. `--list <fichier>` écrit la liste des
 * corrections (ancien slug, nouveau slug, type de mandat principal) en TSV,
 * hors dépôt. Le script affiche l'hôte de DATABASE_URL (sans identifiants)
 * avant toute écriture. Sortie non nulle si les flags sont absents ou incompatibles.
 *
 * Lit DATABASE_URL depuis l'environnement uniquement : le script ne charge
 * pas le `.env` racine (qui pointe vers la prod). Hors dev, ne jamais exporter
 * une URL de prod ici sans accord explicite.
 */
import { writeFileSync } from 'node:fs';
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { runOfficialSlugRepair } from './run-official-slug-repair.js';
import { runOfficialSuffixRepair } from './run-official-slug-suffix.js';
import type { SuffixRepairPlan } from './official-slug-suffix.js';

const argv = process.argv;
const dryRun = argv.includes('--dry-run');
const apply = argv.includes('--apply');
const suffixes = argv.includes('--suffixes');

function optionValue(name: string): string | null {
  const index = argv.indexOf(name);
  if (index === -1) return null;
  const value = argv[index + 1];
  return value && !value.startsWith('--') ? value : null;
}
const listFile = optionValue('--list');
const journalFile = optionValue('--journal');

if (dryRun === apply) {
  logger.error(
    'Exactement un des deux flags est requis : --dry-run ou --apply',
  );
  process.exit(1);
}
if (apply && suffixes && !journalFile) {
  logger.error('--apply --suffixes exige --journal <fichier>');
  process.exit(1);
}
if (argv.includes('--list') && !listFile) {
  logger.error('--list exige un chemin de fichier');
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  logger.error('DATABASE_URL non définie');
  process.exit(1);
}
const host = new URL(databaseUrl).hostname;
logger.info(
  `Cible : ${host} (${apply ? 'écriture' : 'lecture seule, dry-run'}) ${suffixes ? '[suffixes orphelins]' : '[lot 2]'}`,
);

const db = createDb(databaseUrl);

function writeList(
  fixes: {
    id: string;
    oldSlug: string;
    newSlug: string;
    principalType?: string | null;
  }[],
) {
  if (!listFile) return;
  const lines = ['ancien_slug\tnouveau_slug\ttype_mandat_principal'];
  for (const fix of fixes) {
    lines.push(`${fix.oldSlug}\t${fix.newSlug}\t${fix.principalType ?? ''}`);
  }
  writeFileSync(listFile, `${lines.join('\n')}\n`, { mode: 0o600 });
  logger.info(`Liste écrite : ${listFile} (${fixes.length} lignes)`);
}

function logSuffixSummary(result: SuffixRepairPlan & { applied: number }) {
  const count = (category: string) =>
    result.skipped.filter((s) => s.category === category).length;
  logger.info(`Fiches sans suffixe : ${result.alreadyOk}`);
  logger.info(`Fiches avec suffixe -N : ${result.withSuffix}`);
  logger.info(`Corrigeables : ${result.fixes.length}`);
  logger.info(`Base prise (homonymes légitimes) : ${count('homonymes')}`);
  logger.info(`Déjà redirigé : ${count('dejaRedirige')}`);
  logger.info(`Ambigu (plusieurs candidats) : ${count('ambigu')}`);
  logger.info(`Non tranché (base ≠ slug attendu) : ${count('nonTranche')}`);
  writeList(result.fixes);
  logger.info(
    apply
      ? `Corrections écrites : ${result.applied}`
      : 'Dry-run : aucune écriture.',
  );
}

const run = suffixes
  ? runOfficialSuffixRepair(db, {
      apply,
      beforeApply: (plan) => {
        writeFileSync(
          journalFile!,
          `${JSON.stringify({ host, createdAt: new Date().toISOString(), ...plan }, null, 2)}\n`,
          { mode: 0o600 },
        );
        logger.info(`Journal écrit : ${journalFile}`);
      },
    }).then((result) => {
      logSuffixSummary(result);
    })
  : runOfficialSlugRepair(db, { apply }).then((result) => {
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
    });

run
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Correction des slugs échouée : ${error}`);
    if (error?.cause)
      logger.error(`Cause: ${error.cause?.message ?? error.cause}`);
    process.exit(1);
  });
