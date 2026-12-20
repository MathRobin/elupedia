/**
 * Choisit un élu réel servant d'exemple dans la documentation publique
 * (`/integrer`, `/docs/oembed`, `/docs/og-images`).
 * Mandats (#487) : un mandat `erroneous` n'est jamais retenu comme exemple.
 *
 * Les slugs d'élus ne sont pas stables : ils changent avec les corrections
 * d'état civil et la résolution des homonymies. Les citer en dur a fini par
 * afficher une iframe et une image en 404 sur `/integrer` (#268). L'exemple est
 * donc choisi dans la base au moment du rendu : le premier député en exercice
 * par ordre alphabétique qui a un slug et une photo. Résultat mémorisé pour la
 * durée de vie de l'instance serveur.
 *
 * `mandateLine` est le libellé de mandat construit comme `api/oembed.ts`
 * (« Député », puis circonscription et département quand ils existent) : les
 * pages de doc ne doivent citer aucun nom d'élu en dur (#523).
 *
 * Garde #573 (temporaire) : les élus dont tous les mandats sont masqués
 * (conseiller municipal) ne sont pas affichés ici (`publicOfficialCondition`).
 */
import { officials, mandates, publicMandateCondition } from '@elupedia/shared';
import { eq, and, isNull, isNotNull } from 'drizzle-orm';
import { getDb } from './db.js';

export interface DocExample {
  slug: string;
  fullName: string;
  /** « Député — 4e circonscription — Département » : mandat, circonscription, département. */
  mandateLine: string;
}

/** Utilisé si la base est injoignable ou vide : la doc reste lisible, l'exemple est juste fictif. */
const FALLBACK: DocExample = {
  slug: 'exemple',
  fullName: 'Nom de l’élu',
  mandateLine: 'Député',
};

/** Libellé de mandat de l'exemple : « Député », puis circonscription et département s'ils existent. */
export function buildMandateLine(
  district: string | null,
  department: string | null,
): string {
  const location = [district, department].filter(Boolean).join(' — ');
  return location ? `Député — ${location}` : 'Député';
}

let cached: DocExample | null = null;

/** Renvoie l'élu d'exemple (lecture DB au premier appel, puis cache mémoire). Ne lève jamais. */
export async function getDocExample(): Promise<DocExample> {
  if (cached) return cached;

  try {
    const [row] = await getDb()
      .select({
        slug: officials.slug,
        firstName: officials.firstName,
        lastName: officials.lastName,
        district: mandates.district,
        department: mandates.department,
      })
      .from(officials)
      .innerJoin(mandates, eq(mandates.officialId, officials.id))
      .where(
        and(
          eq(mandates.type, 'depute'),
          isNull(mandates.endDate),
          eq(mandates.erroneous, false),
          publicMandateCondition(),
          isNotNull(officials.slug),
          // Une photo existe : la carte oEmbed et l'image Open Graph montrées
          // en exemple sont alors représentatives du rendu réel.
          isNotNull(officials.photoUrl),
        ),
      )
      .orderBy(officials.lastName, officials.firstName)
      .limit(1);

    if (!row?.slug) return FALLBACK;

    cached = {
      slug: row.slug,
      fullName: `${row.firstName} ${row.lastName}`,
      mandateLine: buildMandateLine(row.district, row.department),
    };
    return cached;
  } catch {
    // La documentation doit se rendre même sans base accessible.
    return FALLBACK;
  }
}
