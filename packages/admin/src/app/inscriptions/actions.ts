'use server';

/**
 * Actions serveur de /inscriptions (#664, M32T10) : chargement des compteurs
 * et de la liste d'attente (`chargerPageInscriptions`), suppression d'une
 * adresse et de ses inscriptions (`supprimerAdresseInscription`). Réservé au
 * rôle admin : `requireAdmin` est appelé à chaque action, avant toute lecture
 * ou écriture. Le retour d'une action part jusqu'au navigateur : il ne
 * contient que ce que la page affiche (voir `chargerInscriptions`).
 *
 * La suppression passe par `deleteEmailAddress` (shared) : elle retire
 * l'adresse et toutes ses inscriptions (alerte comprise), mais pas la liste
 * d'opposition, qui reste honorée. Aucune adresse n'est écrite dans les
 * journaux : seul le nombre d'inscriptions retirées est tracé.
 *
 * Appelants : src/app/inscriptions/page.tsx. Tests : actions.test.ts.
 */
import { createDb } from '@elupedia/shared';
import { deleteEmailAddress } from '@elupedia/shared/src/email-subscriptions.js';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import {
  chargerInscriptions,
  type ChargementInscriptions,
} from '@/lib/email-inscriptions';

const db = createDb();

async function requireAdmin() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== 'admin') throw new Error('Forbidden');
}

export async function chargerPageInscriptions(): Promise<ChargementInscriptions> {
  await requireAdmin();
  return chargerInscriptions(db);
}

export type ResultatSuppression = {
  deleted: boolean;
  subscriptionsDeleted: number;
};

export async function supprimerAdresseInscription(
  email: string,
): Promise<ResultatSuppression> {
  await requireAdmin();
  const resultat = await deleteEmailAddress(db, email);
  // Trace sans adresse : seulement le nombre d'inscriptions retirées.
  console.info(
    `[admin] inscriptions e-mail : suppression d'une adresse (${resultat.subscriptionsDeleted} inscription(s) retirée(s), supprimée : ${resultat.deleted})`,
  );
  revalidatePath('/inscriptions');
  return resultat;
}
