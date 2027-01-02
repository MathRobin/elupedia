/**
 * Export CSV de la liste d'attente des inscriptions e-mail (#664, M32T10) :
 * inscrits confirmés et non désinscrits. Réservé au rôle admin, vérifié ici
 * à chaque requête (401 sans session, 403 pour un autre rôle), en plus du
 * proxy et de la page. En-têtes `no-store`. Pas de paramètre dans l'URL.
 * Table absente (avant la migration 0064) : 503 avec un message, pas d'erreur
 * brute. Aucune adresse n'est écrite dans les journaux.
 *
 * Appelants : le lien « Exporter en CSV » de src/app/inscriptions/page.tsx.
 * Logique : src/lib/email-inscriptions.ts (construireCsvAttente, chargerInscriptions).
 */
import { createDb } from '@elupedia/shared';
import { auth } from '@/lib/auth';
// Chemin relatif : l'alias `@/` n'est pas résolu par Vitest dans cette route.
import {
  chargerInscriptions,
  construireCsvAttente,
} from '../../../../lib/email-inscriptions';

export const runtime = 'nodejs';

const ENTETES_SANS_CACHE = {
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return new Response('Unauthorized', {
      status: 401,
      headers: ENTETES_SANS_CACHE,
    });
  }
  const role = (session.user as { role?: string }).role;
  if (role !== 'admin') {
    return new Response('Forbidden', {
      status: 403,
      headers: ENTETES_SANS_CACHE,
    });
  }

  const chargement = await chargerInscriptions(createDb());
  if (chargement.status === 'table_absente') {
    return new Response(
      'Table des inscriptions absente sur cet environnement (migration 0064 non appliquée).',
      {
        status: 503,
        headers: {
          ...ENTETES_SANS_CACHE,
          'Content-Type': 'text/plain; charset=utf-8',
        },
      },
    );
  }

  const date = new Date().toISOString().slice(0, 10);
  return new Response(construireCsvAttente(chargement.attente), {
    status: 200,
    headers: {
      ...ENTETES_SANS_CACHE,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="liste-attente-${date}.csv"`,
    },
  });
}
