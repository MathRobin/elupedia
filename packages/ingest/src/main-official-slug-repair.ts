/**
 * Point d'entrée CLI de la correction des slugs élus (#504, lot 2 ; #553).
 *
 * Commandes (détail des combinaisons : official-slug-args.ts) :
 *   ingest:official-slugs --dry-run                         lot 2, lecture seule
 *   ingest:official-slugs --apply                           lot 2, écriture
 *   ingest:official-slugs --suffixes --dry-run [--list F]   suffixes orphelins, lecture seule
 *   ingest:official-slugs --suffixes --apply --journal J --expect N --expect-hash H [--list F]
 *   ingest:official-slugs --restore J                       restauration, dry-run
 *   ingest:official-slugs --restore J --apply               restauration, écriture
 *
 * `--list` et `--journal` ne sont jamais écrasés (écriture `wx`) : leurs chemins
 * sont vérifiés absents avant toute écriture. Le journal est écrit après les
 * garde-fous et avant la première correction. Le script affiche l'hôte de
 * DATABASE_URL (sans identifiants) avant toute écriture.
 *
 * Lit DATABASE_URL depuis l'environnement uniquement : le script ne charge
 * pas le `.env` racine (qui pointe vers la prod). Hors dev, ne jamais exporter
 * une URL de prod ici sans accord explicite.
 *
 * Codes de sortie : 0 succès ; 1 argument invalide, garde-fou refusé, fichier
 * déjà présent, erreur d'écriture (le message indique combien de corrections
 * ont été validées, et la cause si elle est connue).
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { parseOfficialSlugArgs } from './official-slug-args.js';
import type { SuffixRepairPlan } from './official-slug-suffix.js';
import {
  assertAbsent,
  formatList,
  readJournal,
  writeNewFile,
  writeOutputFiles,
} from './official-slug-suffix-files.js';
import { runOfficialSlugRepair } from './run-official-slug-repair.js';
import {
  runOfficialSuffixRepair,
  runOfficialSuffixRestore,
  SuffixApplyError,
} from './run-official-slug-suffix.js';

function fail(message: string): never {
  logger.error(message);
  process.exit(1);
}

let mode: ReturnType<typeof parseOfficialSlugArgs>;
try {
  mode = parseOfficialSlugArgs(process.argv.slice(2));
} catch (error) {
  fail(
    `Arguments invalides : ${error instanceof Error ? error.message : String(error)}`,
  );
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) fail('DATABASE_URL non définie');
const host = new URL(databaseUrl).hostname;
const writes = mode.apply;
logger.info(
  `Cible : ${host} (${writes ? 'écriture' : 'lecture seule, dry-run'}) [${mode.kind}]`,
);
const db = createDb(databaseUrl);
if (mode.kind === 'suffix') {
  // Vérifié avant toute lecture ou écriture : un fichier existant n'est jamais écrasé.
  if (mode.apply && mode.journalFile) assertAbsent(mode.journalFile);
  if (mode.listFile) assertAbsent(mode.listFile);
}

function logSuffixSummary(
  result: SuffixRepairPlan & { applied: number; hash: string },
) {
  const count = (category: string) =>
    result.skipped.filter((s) => s.category === category).length;
  logger.info(`Fiches sans suffixe : ${result.alreadyOk}`);
  logger.info(`Fiches avec suffixe -N : ${result.withSuffix}`);
  logger.info(`Corrigeables : ${result.fixes.length}`);
  logger.info(`Base prise (homonymes légitimes) : ${count('homonymes')}`);
  logger.info(`Déjà redirigé : ${count('dejaRedirige')}`);
  logger.info(`Ambigu (plusieurs candidats) : ${count('ambigu')}`);
  logger.info(`Non tranché (base ≠ slug attendu) : ${count('nonTranche')}`);
  logger.info(`Empreinte du plan (sha256) : ${result.hash}`);
  logger.info(
    mode.kind === 'suffix' && mode.apply
      ? `Corrections écrites : ${result.applied}`
      : 'Dry-run : aucune écriture.',
  );
}

async function main(): Promise<void> {
  if (mode.kind === 'restore') {
    const entries = readJournal(mode.restoreFile);
    logger.info(`Journal : ${entries.length} entrée(s)`);
    const result = await runOfficialSuffixRestore(db, {
      entries,
      apply: mode.apply,
    });
    const aliasOnly = result.plan.filter((i) => i.action === 'alias').length;
    logger.info(
      `À restaurer : ${result.plan.length - aliasOnly} ; alias seul à retirer : ${aliasOnly}`,
    );
    for (const item of result.plan) {
      logger.info(
        `  ${item.id} ${item.newSlug} -> ${item.oldSlug} (${item.action})`,
      );
    }
    logger.info(
      mode.apply
        ? `Restaurées : ${result.restored}`
        : 'Dry-run : aucune écriture.',
    );
    return;
  }

  if (mode.kind === 'lot2') {
    const result = await runOfficialSlugRepair(db, { apply: mode.apply });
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
      mode.apply
        ? `Corrections écrites : ${result.applied}`
        : 'Dry-run : aucune écriture.',
    );
    return;
  }

  const { journalFile, listFile, expect, expectHash } = mode;
  const result = await runOfficialSuffixRepair(db, {
    apply: mode.apply,
    guards:
      mode.apply && expect !== null && expectHash !== null
        ? { expect, expectHash }
        : undefined,
    beforeApply: (plan) => {
      writeOutputFiles({
        journalPath: journalFile!,
        journalContent: `${JSON.stringify({ host, createdAt: new Date().toISOString(), ...plan }, null, 2)}\n`,
        listPath: listFile,
        listFixes: plan.fixes,
      });
      logger.info(`Journal écrit : ${journalFile}`);
      if (listFile) logger.info(`Liste écrite : ${listFile}`);
    },
  });
  logSuffixSummary({ ...result });
  if (listFile && !mode.apply) {
    writeNewFile(listFile, formatList(result.fixes));
    logger.info(`Liste écrite : ${listFile} (${result.fixes.length} lignes)`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(
      `Correction des slugs échouée : ${error instanceof Error ? error.message : String(error)}`,
    );
    if (error instanceof Error && error.cause) {
      logger.error(
        `Cause : ${error.cause instanceof Error ? error.cause.message : String(error.cause)}`,
      );
    }
    if (error instanceof SuffixApplyError) {
      logger.error(`Corrections validées avant l'échec : ${error.applied}`);
    }
    process.exit(1);
  });
