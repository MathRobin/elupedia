/**
 * Lecture des parlementaires en mandat pour /deputes, /senateurs, /eurodeputes
 * (#554). Une seule requête légère par page : la table `mandates` jointe à
 * `officials`, filtrée sur le type de mandat, `erroneous` false et
 * `end_date` NULL (règle « en mandat » partagée avec l'annuaire et
 * /gouvernement). Aucune requête par élu.
 *
 * Appelants : `lib/parlementaires-page.ts`. Regroupement et tri dans
 * `lib/parlementaires.ts`.
 *
 * Pièges :
 * - Un élu peut avoir plusieurs lignes de mandat du même type (dates
 *   différentes) : la dédoublonnage se fait dans `groupParlementaires`.
 * - Les sièges vacants ne sont pas des lignes en mandat ici : le comptage
 *   attendu (577 députés) est un plancher documenté dans le test e2e.
 */
import { getDb } from './db.js';
import { officials, mandates } from '@elupedia/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Parlementaire } from './parlementaires.js';

/** Types de mandat des trois pages. */
export type ChambreType = 'depute' | 'senateur' | 'eurodepute';

export async function loadParlementaires(
  type: ChambreType,
): Promise<Parlementaire[]> {
  return getDb()
    .select({
      officialId: officials.id,
      slug: officials.slug,
      firstName: officials.firstName,
      lastName: officials.lastName,
      department: mandates.department,
      politicalGroup: mandates.politicalGroup,
      district: mandates.district,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .where(
      and(
        eq(mandates.type, type),
        eq(mandates.erroneous, false),
        isNull(mandates.endDate),
      ),
    );
}
