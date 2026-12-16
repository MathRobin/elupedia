/**
 * Dry-run des propositions gouvernementales (#475) : télécharge le jeu AN, lit la
 * base, journalise ce que le prochain `ingest:an --only deputes` écrirait dans
 * `mandate_proposals` (fermetures et réouvertures). N'écrit rien.
 *
 * Appelé par `main-an-gov-proposals.ts` (`ingest:an:gov-proposals --dry-run`).
 * Le calcul est `planGovernmentProposals` (upsert/officials.ts), le même que
 * celui de l'écriture. Source : `fetchDeputes` (sources/assemblee-nationale.ts).
 */
import { createDb } from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { fetchDeputes } from './sources/assemblee-nationale.js';
import {
  planGovernmentProposals,
  type PlannedGovernmentProposal,
} from './upsert/officials.js';

/**
 * Renvoie et journalise les propositions prévues. Lève si le téléchargement AN
 * ou la lecture de la base échoue.
 */
export async function runAnGovernmentProposalsDryRun(
  runDate?: string,
): Promise<PlannedGovernmentProposal[]> {
  const deputes = await withRetry(() => fetchDeputes(), {
    source: 'assemblee-nationale',
  });
  logger.info(`[dry-run] ${deputes.length} acteurs dans le jeu AN`);

  const db = createDb();
  const plan = await planGovernmentProposals(db, deputes, runDate);

  for (const p of plan) {
    const verb = p.kind === 'closure' ? 'fermerait' : 'rouvrirait';
    const done = p.alreadyProposed ? ' (déjà proposé : non réécrit)' : '';
    logger.info(
      `[dry-run] ${verb} ${p.mandateType} débuté le ${p.startDate} (${p.anId}, mandat ${p.mandateId})${p.proposedDate ? ` au ${p.proposedDate}` : ''}${done}`,
    );
  }
  const toWrite = plan.filter((p) => !p.alreadyProposed).length;
  logger.info(
    `[dry-run] ${plan.length} proposition(s) gouvernementale(s), dont ${toWrite} à écrire ; aucune écriture`,
  );
  return plan;
}
