/**
 * Point d'entrée CLI de la correction des slugs élus (#504, lot 2 ; #553).
 *
 * Commandes (détail des combinaisons : official-slug-args.ts) :
 *   ingest:official-slugs --dry-run [--list F]              lot 2, lecture seule
 *   ingest:official-slugs --apply --journal J --expect N --expect-hash H [--list F]   lot 2, écriture
 *   ingest:official-slugs --suffixes --dry-run [--list F]   suffixes orphelins, lecture seule
 *   ingest:official-slugs --suffixes --apply --journal J --expect N --expect-hash H [--list F]
 *   ingest:official-slugs --restore J                       restauration, dry-run
 *   ingest:official-slugs --restore J --apply               restauration, écriture
 *
 * `--list` et `--journal` ne sont jamais écrasés (écriture `wx`) : leurs chemins
 * sont vérifiés absents, et hors dépôt git, avant toute lecture. Le journal est
 * écrit après les garde-fous et avant la première correction
 * (official-slug-apply.ts). Le script
 * affiche l'hôte de DATABASE_URL (sans identifiants) avant toute écriture.
 *
 * Lit DATABASE_URL depuis l'environnement uniquement : le script ne charge
 * pas le `.env` racine (qui pointe vers la prod). Hors dev, ne jamais exporter
 * une URL de prod ici sans accord explicite.
 *
 * Codes de sortie : 0 succès ; 1 argument invalide, garde-fou refusé, fichier
 * déjà présent ou dans le dépôt, erreur d'écriture (le message indique combien
 * de corrections ou de restaurations ont été validées, et la cause si elle est
 * connue) ; 2 restauration écrite partiellement (des fiches signalées n'ont pas
 * été touchées, le message indique combien restent à traiter). En dry-run, les
 * fiches signalées ne changent pas le code (0).
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  buildJournalContent,
  SlugApplyError,
  type ApplyPlan,
} from './official-slug-apply.js';
import { parseOfficialSlugArgs } from './official-slug-args.js';
import { journalHostMismatch } from './official-slug-apply.js';
import {
  assertAbsent,
  assertOutsideRepo,
  formatList,
  readJournal,
  readJournalHost,
  writeNewFile,
  writeOutputFiles,
} from './official-slug-suffix-files.js';
import { runOfficialSlugRepair } from './run-official-slug-repair.js';
import {
  RestoreError,
  runOfficialSlugRestore,
} from './run-official-slug-restore.js';
import { runOfficialSuffixRepair } from './run-official-slug-suffix.js';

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
if (mode.kind !== 'restore') {
  // Vérifié avant toute lecture ou écriture : un fichier existant n'est jamais écrasé.
  // Hors dépôt : un journal ou une liste versionnés exposeraient des slugs d'élus.
  try {
    if (mode.apply && mode.journalFile) {
      assertOutsideRepo(mode.journalFile);
      assertAbsent(mode.journalFile);
    }
    if (mode.listFile) {
      assertOutsideRepo(mode.listFile);
      assertAbsent(mode.listFile);
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

type RepairResult = ApplyPlan & {
  alreadyOk: number;
  applied: number;
  skipped?: { category: string }[];
  toDecide?: { id: string; slug: string; expected: string; reason: string }[];
  fixes: { id: string; oldSlug: string; newSlug: string }[];
};

function logSummary(
  kind: 'lot2' | 'suffix',
  result: RepairResult,
  apply: boolean,
) {
  logger.info(`Fiches déjà conformes : ${result.alreadyOk}`);
  if (kind === 'suffix') {
    const count = (category: string) =>
      (result.skipped ?? []).filter((s) => s.category === category).length;
    logger.info(`Corrigeables : ${result.fixes.length}`);
    logger.info(`Base prise (homonymes légitimes) : ${count('homonymes')}`);
    logger.info(`Déjà redirigé : ${count('dejaRedirige')}`);
    logger.info(`Ambigu (plusieurs candidats) : ${count('ambigu')}`);
    logger.info(`Non tranché (base ≠ slug attendu) : ${count('nonTranche')}`);
  } else {
    logger.info(`Corrections planifiées : ${result.fixes.length}`);
    for (const fix of result.fixes) {
      logger.info(`  ${fix.id} ${fix.oldSlug} -> ${fix.newSlug}`);
    }
    logger.info(`À trancher (non écrites) : ${(result.toDecide ?? []).length}`);
    for (const item of result.toDecide ?? []) {
      logger.info(
        `  ${item.id} ${item.slug} (attendu ${item.expected}) : ${item.reason}`,
      );
    }
  }
  logger.info(`Empreinte du plan (sha256) : ${result.hash}`);
  logger.info(
    apply
      ? `Corrections écrites : ${result.applied}`
      : 'Dry-run : aucune écriture.',
  );
}

async function main(): Promise<void> {
  if (mode.kind === 'restore') {
    const entries = readJournal(mode.restoreFile);
    logger.info(`Journal : ${entries.length} entrée(s)`);
    // Contrôle de cible : à l'écriture, refus avant toute modification ; à blanc, avertissement.
    const hostProblem = journalHostMismatch(
      readJournalHost(mode.restoreFile),
      host,
    );
    if (hostProblem) {
      if (mode.apply) {
        fail(`Restauration refusée, aucune écriture : ${hostProblem}`);
      }
      logger.warn(hostProblem);
    }
    const result = await runOfficialSlugRestore(db, {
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
    if (result.skipped.length > 0) {
      logger.warn(
        `Non touchées (${result.skipped.length}) : modifiées depuis l'application ou conflit`,
      );
      for (const item of result.skipped) {
        logger.warn(`  ${item.id} : ${item.reason}`);
      }
    }
    if (!mode.apply) {
      logger.info(
        `Dry-run : aucune écriture. ${result.skipped.length} fiche(s) resteraient non touchées.`,
      );
      return;
    }
    logger.info(`Restaurées : ${result.restored}`);
    if (result.skipped.length > 0) {
      // Code 2 : restauration partielle, distincte d'une erreur (1) et d'un succès (0).
      logger.error(
        `Restauration partielle : ${result.skipped.length} fiche(s) restent à traiter à la main (non touchées).`,
      );
      process.exitCode = 2;
    }
    return;
  }

  const { journalFile, listFile, expect, expectHash, kind, apply } = mode;
  const guards =
    apply && expect !== null && expectHash !== null
      ? { expect, expectHash }
      : undefined;
  const beforeApply = (plan: ApplyPlan) => {
    writeOutputFiles({
      journalPath: journalFile!,
      journalContent: buildJournalContent(host, kind, plan),
      listPath: listFile,
      listFixes: plan.fixes,
    });
    logger.info(`Journal écrit : ${journalFile}`);
    if (listFile) logger.info(`Liste écrite : ${listFile}`);
  };

  const result: RepairResult =
    kind === 'suffix'
      ? await runOfficialSuffixRepair(db, { apply, guards, beforeApply })
      : await runOfficialSlugRepair(db, { apply, guards, beforeApply });
  logSummary(kind, result, apply);
  if (listFile && !apply) {
    writeNewFile(listFile, formatList(result.fixes));
    logger.info(`Liste écrite : ${listFile} (${result.fixes.length} lignes)`);
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    logger.error(
      `Correction des slugs échouée : ${error instanceof Error ? error.message : String(error)}`,
    );
    if (error instanceof Error && error.cause) {
      logger.error(
        `Cause : ${error.cause instanceof Error ? error.cause.message : String(error.cause)}`,
      );
    }
    if (error instanceof SlugApplyError) {
      logger.error(`Corrections validées avant l'échec : ${error.applied}`);
    }
    if (error instanceof RestoreError) {
      logger.error(
        `Fiches restaurées avant l'échec : ${error.restored} ; restent à traiter : ${error.remaining}. Relancer la même commande --restore --apply.`,
      );
    }
    process.exit(1);
  });
