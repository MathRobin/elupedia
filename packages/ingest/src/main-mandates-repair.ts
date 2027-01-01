/**
 * Point d'entrée CLI de la réparation des mandats (#759 plages vides et doublons
 * sénateur, #760 mandats ouverts après décès). Voir run-mandates-repair.ts.
 *
 * Commandes :
 * - `ingest:mandats:repair --rule <plages-doublons|deces>` : dry-run, rien n'est
 *   écrit (défaut) ;
 * - `... --rule <r> --apply --backup <fichier> --expect <n> --expect-hash <sha256>` :
 *   refuse si le plan relu ne compte pas `n` opérations d'empreinte `sha256`
 *   (relus dans le dry-run) ; sinon sauvegarde hors dépôt, relecture, puis
 *   application en une transaction ;
 * - `... --restore <fichier>` : remet l'état de la sauvegarde (écrit).
 * `--list <fichier>` écrit la liste (identifiants et dates, hors dépôt).
 * DATABASE_URL doit être passée à la commande : le .env racine pointe vers la prod.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { REPAIR_RULES, type RepairRule } from './upsert/mandate-repair.js';
import {
  bilanLine,
  runMandatesRepair,
  runMandatesRestore,
} from './run-mandates-repair.js';

function valueOf(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} attend une valeur`);
  }
  return value;
}

function rulesOf(): RepairRule[] {
  const value = valueOf('--rule');
  if (!value) {
    throw new Error(`--rule est requis : ${REPAIR_RULES.join(' ou ')}`);
  }
  const rules = value.split(',').map((r) => r.trim());
  for (const r of rules) {
    if (!(REPAIR_RULES as readonly string[]).includes(r)) {
      throw new Error(`règle inconnue : ${r}`);
    }
  }
  return rules as RepairRule[];
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL absente de l'environnement : commande non lancée.",
    );
  }
  const db = createDb(databaseUrl);
  const restoreFile = valueOf('--restore');
  if (restoreFile) {
    if (
      process.argv.includes('--apply') ||
      process.argv.includes('--dry-run')
    ) {
      throw new Error('--restore ne se combine pas avec --apply ni --dry-run');
    }
    await runMandatesRestore(db, databaseUrl, restoreFile);
    return;
  }
  const expectRaw = valueOf('--expect');
  if (expectRaw !== undefined && !/^\d+$/.test(expectRaw)) {
    throw new Error(`--expect attend un entier positif, reçu : ${expectRaw}`);
  }
  const expectHash = valueOf('--expect-hash');
  if (expectHash !== undefined && !/^[0-9a-f]{64}$/.test(expectHash)) {
    throw new Error(
      '--expect-hash attend une empreinte sha256 hexadécimale (64 caractères)',
    );
  }
  const report = await runMandatesRepair(db, databaseUrl, {
    rules: rulesOf(),
    apply: process.argv.includes('--apply'),
    backupFile: valueOf('--backup'),
    listFile: valueOf('--list'),
    expect: expectRaw === undefined ? undefined : Number(expectRaw),
    expectHash,
  });
  logger.info(bilanLine(report));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Réparation des mandats failed: ${error}`);
    process.exit(1);
  });
