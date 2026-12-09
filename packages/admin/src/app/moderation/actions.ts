'use server';

/**
 * Actions serveur de /moderation : file des liens externes (réseaux sociaux
 * détectés par l'ingestion, `external_links.status = 'pending'`) et décision.
 * `moderateLink` écrit `external_links.status` (published, rejected ou
 * deleted : le lien n'est jamais supprimé physiquement) puis revalide
 * /moderation. Ouvert aux rôles admin et moderator
 * (`requireAuthenticatedUser`, vérifié à chaque appel).
 *
 * `officialSlug` est renvoyé pour que la page construise le lien vers la fiche
 * publique (`/elus/{slug}`) : il est nullable, la page retombe alors sur
 * l'UUID, que le site accepte aussi. Ne pas reconstruire cette URL depuis
 * prénom-nom : fausse pour les noms accentués ou composés.
 *
 * `listPendingLinks` trie la file par prénom puis nom de l'élu (collation
 * française, voir ./sort-links.ts). Le tri est fait ici, côté serveur, après
 * la requête. Les boutons de la page ne changent pas cet ordre : après une
 * décision, la page recharge la liste.
 */
import { eq } from 'drizzle-orm';
import { createDb, externalLinks, officials } from '@elupedia/shared';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { compareLinks } from './sort-links';

const db = createDb();

async function requireAuthenticatedUser() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!role || (role !== 'admin' && role !== 'moderator')) {
    throw new Error('Forbidden');
  }
}

/** Liens en attente, triés par prénom puis nom de l'élu (voir sort-links.ts). */
export async function listPendingLinks() {
  await requireAuthenticatedUser();
  const rows = await db
    .select({
      id: externalLinks.id,
      officialId: externalLinks.officialId,
      officialSlug: officials.slug,
      platform: externalLinks.platform,
      url: externalLinks.url,
      source: externalLinks.source,
      capturedAt: externalLinks.capturedAt,
      officialFirstName: officials.firstName,
      officialLastName: officials.lastName,
    })
    .from(externalLinks)
    .innerJoin(officials, eq(externalLinks.officialId, officials.id))
    .where(eq(externalLinks.status, 'pending'));
  return rows.sort(compareLinks);
}

export async function moderateLink(
  linkId: string,
  action: 'published' | 'rejected' | 'deleted',
) {
  await requireAuthenticatedUser();
  await db
    .update(externalLinks)
    .set({ status: action })
    .where(eq(externalLinks.id, linkId));
  revalidatePath('/moderation');
}
