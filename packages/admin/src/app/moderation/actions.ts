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
 *
 * `replaceLink` (bouton « Remplacer ») publie le lien en attente et rejette
 * tous les liens publiés de son élu sur la même plateforme, dans un
 * `db.batch` (transaction unique côté Neon HTTP, sans transaction
 * interactive). Aucun lien n'est supprimé physiquement.
 *
 * Chaque ligne de la file porte aussi `publishedLinks`, les liens déjà publiés
 * de son élu (lecture seule, une seconde requête pour toute la file, voir
 * ./published-links.ts). Ils ne sont jamais modifiés ici.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createDb, externalLinks, officials } from '@elupedia/shared';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { compareLinks } from './sort-links';
import { groupPublishedLinks } from './published-links';

const db = createDb();

async function requireAuthenticatedUser() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!role || (role !== 'admin' && role !== 'moderator')) {
    throw new Error('Forbidden');
  }
}

/**
 * Liens en attente, triés par prénom puis nom de l'élu (voir sort-links.ts),
 * chacun avec les liens publiés de son élu (`publishedLinks`, voir
 * ./published-links.ts).
 */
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

  const officialIds = [...new Set(rows.map((row) => row.officialId))];
  const published =
    officialIds.length === 0
      ? []
      : await db
          .select({
            id: externalLinks.id,
            officialId: externalLinks.officialId,
            platform: externalLinks.platform,
            url: externalLinks.url,
          })
          .from(externalLinks)
          .where(
            and(
              eq(externalLinks.status, 'published'),
              inArray(externalLinks.officialId, officialIds),
            ),
          );
  const publishedByOfficial = groupPublishedLinks(published);

  return rows.sort(compareLinks).map((row) => ({
    ...row,
    publishedLinks: publishedByOfficial.get(row.officialId) ?? [],
  }));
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

/**
 * Publie un lien en attente en remplaçant les liens publiés de même plateforme
 * de son élu : ceux-ci passent en `rejected`, jamais supprimés. Les deux
 * écritures partagent un `db.batch` (atomique).
 *
 * La publication n'a lieu que si le lien est encore `pending` (garde dans le
 * WHERE, la lecture préalable ne suffit pas entre deux modérateurs). Le rejet
 * des publiés n'a lieu que si cette publication vient d'être faite, dans la
 * même transaction : sinon rien n'est rejeté et l'action échoue.
 */
export async function replaceLink(linkId: string) {
  await requireAuthenticatedUser();
  const [link] = await db
    .select({
      officialId: externalLinks.officialId,
      platform: externalLinks.platform,
      status: externalLinks.status,
    })
    .from(externalLinks)
    .where(eq(externalLinks.id, linkId));
  if (!link) throw new Error('Lien introuvable');
  if (link.status !== 'pending') throw new Error('Lien déjà traité');

  // La seconde écriture voit la publication de la première (même transaction) :
  // si la première n'a publié aucune ligne, le EXISTS est faux et rien n'est rejeté.
  const [published] = await db.batch([
    db
      .update(externalLinks)
      .set({ status: 'published' })
      .where(
        and(eq(externalLinks.id, linkId), eq(externalLinks.status, 'pending')),
      )
      .returning({ id: externalLinks.id }),
    db
      .update(externalLinks)
      .set({ status: 'rejected' })
      .where(
        and(
          eq(externalLinks.officialId, link.officialId),
          eq(externalLinks.platform, link.platform),
          eq(externalLinks.status, 'published'),
          sql`exists (select 1 from ${externalLinks} where ${externalLinks.id} = ${linkId} and ${externalLinks.status} = 'published')`,
        ),
      ),
  ]);
  if (published.length === 0) throw new Error('Lien déjà traité');
  revalidatePath('/moderation');
}
