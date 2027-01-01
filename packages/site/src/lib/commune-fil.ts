/**
 * Fil d'Ariane et données structurées de la page commune (#646) : Accueil >
 * Départements > département > commune. Le lien vers la page département n'existe
 * que si le code a une page (`isDepartementPageCode`) ; sinon le fil s'arrête à
 * la commune (pas de lien vers un 404, pas de crumb en texte seul).
 *
 * Fonctions pures, sans base. Le fil visible (`FilDAriane`) et le `BreadcrumbList`
 * JSON-LD sont construits ici à partir des mêmes items, pour rester identiques.
 *
 * Appelants : pages/commune/[slug].astro. Tests : lib/commune-fil.test.ts.
 * Pièges : le nom du dernier item est le nom de la commune, sans lien ; la
 * dernière entrée du JSON-LD porte l'URL canonique de la commune.
 */
import {
  buildDepartementSlug,
  DEPARTEMENT_PAGE_NAMES,
  departementHref,
  isDepartementPageCode,
} from '@elupedia/shared';

export const SITE_ORIGIN = 'https://www.elupedia.fr';

/** Champs de la commune utiles au fil. */
export interface FilCommune {
  name: string;
  departmentCode: string | null;
}

export interface FilItem {
  name: string;
  href?: string;
}

/** Lien vers la page département, ou `null` si le code n'a pas de page. */
export function communeDepartementHref(commune: FilCommune): string | null {
  const code = commune.departmentCode;
  if (!code || !isDepartementPageCode(code)) return null;
  return departementHref(buildDepartementSlug(code));
}

/** Items du fil, du premier (Accueil) au dernier (la commune, sans lien). */
export function communeFilItems(commune: FilCommune): FilItem[] {
  const items: FilItem[] = [{ name: 'Accueil', href: '/' }];
  const code = commune.departmentCode;
  const deptHref = communeDepartementHref(commune);
  if (code && deptHref) {
    items.push(
      { name: 'Départements', href: '/departements' },
      { name: DEPARTEMENT_PAGE_NAMES[code] ?? code, href: deptHref },
    );
  }
  items.push({ name: commune.name });
  return items;
}

/**
 * `BreadcrumbList` JSON-LD du fil. Chaque item non final a son URL absolue ; le
 * dernier porte `canonicalUrl`.
 */
export function communeBreadcrumbJsonLd(
  items: readonly FilItem[],
  canonicalUrl: string,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item:
        index === items.length - 1
          ? canonicalUrl
          : `${SITE_ORIGIN}${item.href ?? ''}`,
    })),
  };
}
