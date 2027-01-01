/**
 * Logique pure de la page /departement/{code}-{nom} (#645) : taille et numéro
 * des pages de communes, canonique de pagination, regroupement des élus en
 * mandat du département (parlementaires, conseillers départementaux).
 * Aucune lecture base ici : testé seul (`departement-pages.test.ts`).
 *
 * Pagination : liens `?page=N` rendus côté serveur (pas de JavaScript), page
 * de `DEPARTEMENT_PAGE_TAILLE` communes. La liste est triée en entier avant
 * découpage (ordre alphabétique français, `compareCommunesFr`), donc stable.
 * Page 1 : pas de `?page`, canonique `/departement/…` ; page N > 1 : `?page=N`.
 *
 * Élus : ordre alphabétique (nom, prénom, UUID), sans classement ni compte
 * mis en avant. Un élu en double ligne (député et conseiller départemental)
 * apparaît une fois par section, avec tous ses rôles écrits en texte.
 * Lien vers la fiche seulement si elle est indexable ; sinon, nom en texte.
 *
 * Appelants : pages/departement/[slug].astro, lib/departement-data.ts (types).
 */
import { compareParlementaires, parlementaireHref } from './parlementaires.js';

/** Communes par page de la liste d'un département. */
export const DEPARTEMENT_PAGE_TAILLE = 100;

/** Types de mandat lus pour la page (règle « en mandat » : erroné faux, sans fin). */
export const DEPARTEMENT_ELUS_TYPES = [
  'depute',
  'senateur',
  'conseiller_departemental',
] as const;

export type DepartementElusType = (typeof DEPARTEMENT_ELUS_TYPES)[number];

/** Libellé affiché pour un type de mandat (texte, jamais la couleur seule). */
export const ROLE_LIBELLES: Record<DepartementElusType, string> = {
  depute: 'Député',
  senateur: 'Sénateur',
  conseiller_departemental: 'Conseiller départemental',
};

/**
 * Numéro de page demandé. Absent : 1. Entier positif sinon : ce nombre. Tout
 * autre texte (« abc », « 0 », « -2 », « 1.5 ») : `null`.
 */
export function parsePageParam(raw: string | null): number | null {
  if (raw === null) return 1;
  if (!/^[1-9][0-9]{0,5}$/.test(raw)) return null;
  return Number(raw);
}

/** Découpage d'une liste triée en une page. `pageCount` vaut au moins 1. */
export function decoupePage<T>(
  items: readonly T[],
  page: number,
  taille: number = DEPARTEMENT_PAGE_TAILLE,
): { items: T[]; page: number; pageCount: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / taille));
  const debut = (page - 1) * taille;
  return { items: items.slice(debut, debut + taille), page, pageCount };
}

/** Chemin et query d'une page de la liste : `?page=N` seulement au-delà de la page 1. */
export function hrefPage(basePath: string, page: number): string {
  return page <= 1 ? basePath : `${basePath}?page=${page}`;
}

/** Ligne brute de la requête des élus : un mandat en cours d'un élu. */
export type EluMandatRow = {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  type: string;
  /** Vrai si la fiche est indexable (règle SQL de `indexableOfficialSql`). */
  indexable: boolean;
};

/** Élu affiché dans une section de la page. */
export type DepartementElu = {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  roles: DepartementElusType[];
  /** Chemin de la fiche, ou `null` : pas de lien si la fiche n'est pas indexable. */
  href: string | null;
};

export type DepartementElus = {
  parlementaires: DepartementElu[];
  conseillers: DepartementElu[];
};

/**
 * Regroupe les lignes de mandat par élu, puis par section : parlementaires
 * (député, sénateur) et conseillers départementaux. Sections triées.
 */
export function regroupeElus(rows: readonly EluMandatRow[]): DepartementElus {
  const parElu = new Map<
    string,
    { row: EluMandatRow; roles: Set<DepartementElusType> }
  >();
  for (const row of rows) {
    if (!isElusType(row.type)) continue;
    const entree = parElu.get(row.officialId);
    if (entree) entree.roles.add(row.type);
    else parElu.set(row.officialId, { row, roles: new Set([row.type]) });
  }

  const tous = [...parElu.values()].map(({ row, roles }) => {
    const elu: DepartementElu = {
      officialId: row.officialId,
      slug: row.slug,
      firstName: row.firstName,
      lastName: row.lastName,
      roles: DEPARTEMENT_ELUS_TYPES.filter((t) => roles.has(t)),
      href: row.indexable
        ? parlementaireHref({ slug: row.slug, officialId: row.officialId })
        : null,
    };
    return elu;
  });

  const trie = (liste: DepartementElu[]) =>
    liste.sort((a, b) =>
      compareParlementaires(
        { ...a, department: null, politicalGroup: null, district: null },
        { ...b, department: null, politicalGroup: null, district: null },
      ),
    );

  return {
    parlementaires: trie(
      tous.filter((e) => e.roles.some((r) => r !== 'conseiller_departemental')),
    ),
    conseillers: trie(
      tous.filter((e) => e.roles.includes('conseiller_departemental')),
    ),
  };
}

function isElusType(type: string): type is DepartementElusType {
  return (DEPARTEMENT_ELUS_TYPES as readonly string[]).includes(type);
}
