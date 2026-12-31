/**
 * Données et réglages communs des pages /deputes, /senateurs, /eurodeputes
 * (#554) : chargement, regroupement, en-tête de cache, texte d'introduction.
 * Les trois pages ne diffèrent que par ce réglage (`PARLEMENTAIRES_PAGES`).
 *
 * Erreur de lecture : la page affiche un message et répond 503 avec `no-store`
 * (un robot n'indexe pas une page d'erreur, et l'incident n'est pas figé dans le
 * cache CDN). Une liste vide n'est pas une erreur : 200.
 *
 * `reponseListe` (statut et cache) sert aussi à `/gouvernement`, qui n'est pas
 * une page de parlementaires : il ne dépend d'aucune donnée propre à ces pages.
 *
 * Appelants : pages `pages/deputes.astro`, `pages/senateurs.astro`,
 * `pages/eurodeputes.astro`, via `components/ParlementairesPage.astro` ;
 * `pages/gouvernement.astro` pour `reponseListe`.
 */
import { loadParlementaires, type ChambreType } from './parlementaires-data.js';
import {
  groupParlementaires,
  type GroupBy,
  type ParlementaireGroup,
} from './parlementaires.js';

export type ParlementairesPageConfig = {
  type: ChambreType;
  /** Chemin de la page (sans domaine). */
  path: string;
  /** Titre affiché (h1) et dans <title>. */
  title: string;
  /** Meta description. */
  description: string;
  /** Introduction affichée sous le titre. */
  intro: string;
  /** Regroupement des listes. */
  groupBy: GroupBy;
  /** Nom des élus au pluriel, pour le décompte (« 565 députés »). */
  noun: string;
};

export const PARLEMENTAIRES_PAGES: Record<
  ChambreType,
  ParlementairesPageConfig
> = {
  depute: {
    type: 'depute',
    path: '/deputes',
    title: 'Députés',
    description:
      "Liste des députés en mandat à l'Assemblée nationale, groupés par département, avec un lien vers chaque fiche élu.",
    intro:
      "Députés dont le mandat est en cours à l'Assemblée nationale, groupés par département, dans l'ordre alphabétique du nom. Chaque nom mène à la fiche de l'élu.",
    groupBy: 'department',
    noun: 'députés',
  },
  senateur: {
    type: 'senateur',
    path: '/senateurs',
    title: 'Sénateurs',
    description:
      'Liste des sénateurs en mandat, groupés par département, avec un lien vers chaque fiche élu.',
    intro:
      "Sénateurs dont le mandat est en cours, groupés par département, dans l'ordre alphabétique du nom. Chaque nom mène à la fiche de l'élu.",
    groupBy: 'department',
    noun: 'sénateurs',
  },
  eurodepute: {
    type: 'eurodepute',
    path: '/eurodeputes',
    title: 'Eurodéputés',
    description:
      'Liste des eurodéputés français en mandat au Parlement européen, groupés par groupe politique européen, avec un lien vers chaque fiche élu.',
    intro:
      "Eurodéputés français dont le mandat est en cours au Parlement européen, groupés par groupe politique, dans l'ordre alphabétique du nom. Chaque nom mène à la fiche de l'élu.",
    groupBy: 'politicalGroup',
    noun: 'eurodéputés',
  },
};

export type ParlementairesPageData = {
  groups: ParlementaireGroup[];
  total: number;
  loadError: boolean;
};

/** Charge et regroupe les élus d'une page. Échec : `loadError`, jamais d'exception. */
export async function loadParlementairesPage(
  config: ParlementairesPageConfig,
): Promise<ParlementairesPageData> {
  try {
    const rows = await loadParlementaires(config.type);
    const groups = groupParlementaires(rows, config.groupBy);
    const total = groups.reduce((n, g) => n + g.members.length, 0);
    return { groups, total, loadError: false };
  } catch (e) {
    console.error(`[${config.path}] lecture des parlementaires impossible`, e);
    return { groups: [], total: 0, loadError: true };
  }
}

/** Statut et en-tête de cache : 200 et 1 h au CDN, ou 503 et `no-store` en erreur. */
export function reponseListe(loadError: boolean): {
  status: number;
  cacheControl: string;
} {
  return loadError
    ? { status: 503, cacheControl: 'no-store' }
    : {
        status: 200,
        cacheControl: 'public, s-maxage=3600, stale-while-revalidate=86400',
      };
}
