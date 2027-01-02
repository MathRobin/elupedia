/**
 * Logique pure de la page /departement/{code}-{nom} (#645) : taille et numéro
 * des pages de communes, canonique de pagination, regroupement des élus en
 * mandat du département (parlementaires, conseillers départementaux), libellés
 * de rôle accordés (comme l'annuaire), phrase quand le département n'a pas de
 * conseil départemental distinct. Aucune lecture base ici : testé seul
 * (`departement-pages.test.ts`).
 *
 * Pagination : liens `?page=N` rendus côté serveur (pas de JavaScript), page
 * de `DEPARTEMENT_PAGE_TAILLE` communes. La liste est triée en entier avant
 * découpage (ordre alphabétique français, `compareCommunesFr`), donc stable.
 * Page 1 : pas de `?page`, canonique `/departement/…` ; page N > 1 : `?page=N`.
 *
 * Élus : ordre alphabétique (nom, prénom, UUID), sans classement ni compte
 * mis en avant. Un élu n'apparaît qu'une fois sur la page : parlementaire s'il
 * a un mandat de député ou de sénateur (section « Parlementaires »), sinon
 * conseiller départemental (section « Conseillers »). Tous ses rôles sont
 * écrits en texte. Libellés : `mandateBadgeLabel` (accord féminin selon la
 * civilité, comme l'annuaire). Lien vers la fiche seulement si indexable ;
 * sinon, nom en texte.
 *
 * Appelants : pages/departement/[slug].astro, lib/departement-data.ts (types).
 */
import { compareParlementaires, parlementaireHref } from './parlementaires.js';
import { mandateBadgeLabel } from './officials-directory.js';

/** Communes par page de la liste d'un département. */
export const DEPARTEMENT_PAGE_TAILLE = 100;

/** Types de mandat lus pour la page (règle « en mandat » : erroné faux, sans fin). */
export const DEPARTEMENT_ELUS_TYPES = [
  'depute',
  'senateur',
  'conseiller_departemental',
] as const;

export type DepartementElusType = (typeof DEPARTEMENT_ELUS_TYPES)[number];

/** Types qui rangent un élu dans la section des parlementaires. */
const PARLEMENTAIRE_TYPES: readonly DepartementElusType[] = [
  'depute',
  'senateur',
];

/**
 * Phrase affichée à la place de la liste des conseillers quand le département
 * n'a pas de conseil départemental distinct (fait institutionnel, par code).
 * Hors de cette liste : message générique « aucun conseiller en mandat ».
 */
export const CONSEIL_DEPARTEMENTAL_ABSENT: Record<string, string> = {
  '67': "Depuis 2021, le Bas-Rhin n'a pas de conseil départemental : ses conseillers siègent à la Collectivité européenne d'Alsace, qui n'est pas listée sur cette page.",
  '68': "Depuis 2021, le Haut-Rhin n'a pas de conseil départemental : ses conseillers siègent à la Collectivité européenne d'Alsace, qui n'est pas listée sur cette page.",
  '75': "Paris n'a pas de conseil départemental distinct : le Conseil de Paris exerce les compétences départementales.",
  '2A': "Depuis 2018, la Corse-du-Sud n'a pas de conseil départemental : ses élus siègent à l'Assemblée de Corse (Collectivité de Corse), qui n'est pas listée sur cette page.",
  '2B': "Depuis 2018, la Haute-Corse n'a pas de conseil départemental : ses élus siègent à l'Assemblée de Corse (Collectivité de Corse), qui n'est pas listée sur cette page.",
  '972':
    "Depuis 2016, la Martinique n'a pas de conseil départemental : la Collectivité territoriale de Martinique exerce ses compétences, et ses élus ne sont pas listés sur cette page.",
  '973':
    "Depuis 2016, la Guyane n'a pas de conseil départemental : la Collectivité territoriale de Guyane exerce ses compétences, et ses élus ne sont pas listés sur cette page.",
};

/** Message de la section des conseillers quand la liste est vide. */
export function messageConseillersAbsents(code: string): string {
  return (
    CONSEIL_DEPARTEMENTAL_ABSENT[code] ??
    "Aucun conseiller départemental en mandat n'est enregistré pour ce département."
  );
}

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
  /** Vrai si la civilité est « Mme » (accord des libellés). */
  isFemale: boolean;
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
  isFemale: boolean;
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
 * (député, sénateur) et conseillers départementaux, sans doublon entre les
 * deux sections. Sections triées.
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
      isFemale: row.isFemale,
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
      tous.filter((e) => e.roles.some((r) => PARLEMENTAIRE_TYPES.includes(r))),
    ),
    conseillers: trie(
      tous.filter((e) =>
        e.roles.every((r) => !PARLEMENTAIRE_TYPES.includes(r)),
      ),
    ),
  };
}

/** Libellé texte des rôles d'un élu, accordés au féminin si besoin. */
export function libelleRoles(elu: DepartementElu): string {
  return elu.roles.map((r) => mandateBadgeLabel(r, elu.isFemale)).join(' · ');
}

function isElusType(type: string): type is DepartementElusType {
  return (DEPARTEMENT_ELUS_TYPES as readonly string[]).includes(type);
}
