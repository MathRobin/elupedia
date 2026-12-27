'use server';

/**
 * Contrôles de cohérence métier (packages/ingest/src/check-coherence.ts :
 * mandats qui se recoupent, parrainages sans mandat couvrant, etc.), lancés
 * à la demande depuis l'admin. Lecture seule sur la base ; quelques requêtes
 * ensemblistes, de l'ordre de la dizaine de secondes.
 *
 * La mise en forme du rapport est dans view.ts (fonctions pures testées).
 */
import { createDb } from '@elupedia/shared';
import { checkCoherence } from '@elupedia/ingest/src/check-coherence.js';
import { auth } from '@/lib/auth';
import { toCoherenceView, type CoherenceView } from './view';

export type { CoherenceView } from './view';

export async function runCoherence(): Promise<CoherenceView> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!role || (role !== 'admin' && role !== 'moderator'))
    throw new Error('Forbidden');
  const started = Date.now();
  const report = await checkCoherence(createDb());
  return toCoherenceView(
    report,
    new Date().toISOString(),
    Date.now() - started,
  );
}
