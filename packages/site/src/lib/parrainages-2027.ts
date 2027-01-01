/**
 * Mise en forme des parrainages 2027 pour la page
 * `pages/elections/presidentielle-2027/parrainages.astro` (#661).
 *
 * Source des lignes : table `sponsorships` (type `parrainage_presidentiel`,
 * année 2027), alimentée par `ingest:parrainages 2027` à partir des publications
 * du Conseil constitutionnel. Rien n'est publié à la date de ce commit : la
 * page rend alors l'état vide (`resumeCandidats([])`).
 *
 * Ce module est pur (pas d'accès base) : la page lit les lignes, décide du
 * lien vers la fiche (`ficheSlug` déjà filtré : fiche rattachée ET indexable,
 * cf. `indexableOfficialSql`), puis passe les lignes ici. Testé par
 * `parrainages-2027.test.ts` avec des données fictives.
 *
 * Règles légales affichées (500 parrainages, 30 départements, 50 au plus par
 * département pour un candidat). Elles ne sont signalées que lorsqu'elles sont
 * atteintes ou dépassées, toujours avec la mention que seule la liste officielle
 * du Conseil constitutionnel fait foi. Le calcul par département se fait par
 * candidat, sur le nom de département tel que publié (sans accents ni casse).
 * Le seuil de 500 porte sur les parrainages comptés : au-delà de 50 venant d'un
 * même département, l'excédent n'est pas compté (`parrainagesComptes`). Les
 * regroupements légaux (Français établis hors de France, parlementaires
 * européens) ne sont pas recalculés ici.
 *
 * Neutralité : candidats triés par nom (`localeCompare` français, sur le nom
 * publié), aucun classement, aucun score, aucune mise en avant.
 */
import { formatFrDate } from './presidentielle-2027.js';

/** Nombre de parrainages requis pour être candidat. */
export const SEUIL_PARRAINAGES = 500;
/** Nombre de départements ou collectivités d'outre-mer requis. */
export const SEUIL_DEPARTEMENTS = 30;
/** Plafond de parrainages venant d'un même département pour un candidat. */
export const PLAFOND_PAR_DEPARTEMENT = 50;

/** Une ligne de `sponsorships`, avec le lien vers la fiche déjà décidé par la page. */
export interface ParrainageLigne {
  /** Candidat parrainé, tel que publié. */
  candidat: string;
  /** Nom de l'élu, tel que publié (« NOM Prénom »). */
  elu: string;
  /** Mandat de l'élu, tel que publié (ex. « maire »). */
  fonction: string;
  circonscription: string | null;
  departement: string | null;
  /** Date de publication, ISO (AAAA-MM-JJ), ou null. */
  datePublication: string | null;
  /** Slug de la fiche, seulement si elle est rattachée et indexable ; sinon null. */
  ficheSlug: string | null;
}

/** Bilan d'un candidat : chiffres et signalements de seuils. */
export interface CandidatParrainages {
  nom: string;
  /** Parrainages publiés, sans écrêtage. */
  total: number;
  /**
   * Parrainages comptés pour le seuil de 500 : au plus 50 par département
   * (les excédents ne comptent pas), plus les lignes sans département.
   */
  parrainagesComptes: number;
  departements: number;
  /** Plus grand nombre de parrains venant d'un même département. */
  plusDeParDepartement: number;
  seuilParrainagesAtteint: boolean;
  seuilDepartementsAtteint: boolean;
  plafondDepasse: boolean;
  /** Parrains, triés par nom d'élu. */
  parrains: ParrainageLigne[];
}

/** Clé de regroupement d'un département : sans accents, sans casse, espaces réduits. */
export function cleDepartement(brut: string | null): string | null {
  if (brut === null) return null;
  const cle = brut
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  return cle === '' ? null : cle;
}

/** Nombre de parrains par département (clé de `cleDepartement`), sans les lignes sans département. */
export function compterParDepartement(
  lignes: readonly ParrainageLigne[],
): Map<string, number> {
  const compte = new Map<string, number>();
  for (const ligne of lignes) {
    const cle = cleDepartement(ligne.departement);
    if (cle === null) continue;
    compte.set(cle, (compte.get(cle) ?? 0) + 1);
  }
  return compte;
}

/** Bilan d'un candidat à partir de ses seules lignes. */
export function bilanCandidat(
  nom: string,
  lignes: readonly ParrainageLigne[],
): CandidatParrainages {
  const parDepartement = compterParDepartement(lignes);
  const plusDeParDepartement = Math.max(0, ...parDepartement.values());
  const departements = parDepartement.size;
  const sansDepartement = lignes.filter(
    (ligne) => cleDepartement(ligne.departement) === null,
  ).length;
  const parrainagesComptes =
    sansDepartement +
    [...parDepartement.values()].reduce(
      (somme, n) => somme + Math.min(n, PLAFOND_PAR_DEPARTEMENT),
      0,
    );
  return {
    nom,
    total: lignes.length,
    parrainagesComptes,
    departements,
    plusDeParDepartement,
    seuilParrainagesAtteint: parrainagesComptes >= SEUIL_PARRAINAGES,
    seuilDepartementsAtteint: departements >= SEUIL_DEPARTEMENTS,
    plafondDepasse: plusDeParDepartement > PLAFOND_PAR_DEPARTEMENT,
    parrains: [...lignes].sort((a, b) =>
      a.elu.localeCompare(b.elu, 'fr', { sensitivity: 'base' }),
    ),
  };
}

/**
 * Regroupe les lignes par candidat et renvoie un bilan par candidat, par ordre
 * alphabétique du nom publié. Liste vide si aucune ligne.
 */
export function resumeCandidats(
  lignes: readonly ParrainageLigne[],
): CandidatParrainages[] {
  const parCandidat = new Map<string, ParrainageLigne[]>();
  for (const ligne of lignes) {
    const liste = parCandidat.get(ligne.candidat);
    if (liste) liste.push(ligne);
    else parCandidat.set(ligne.candidat, [ligne]);
  }
  return [...parCandidat.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
    .map(([nom, liste]) => bilanCandidat(nom, liste));
}

/** Date de la dernière publication (la plus récente des dates de ligne), ISO, ou null. */
export function derniereDatePublication(
  lignes: readonly ParrainageLigne[],
): string | null {
  let derniere: string | null = null;
  for (const ligne of lignes) {
    const date = ligne.datePublication;
    if (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (derniere === null || date > derniere) derniere = date;
  }
  return derniere;
}

/** Date de publication en français (JJ/MM/AAAA), ou null. */
export function formaterDatePublication(iso: string | null): string | null {
  return iso === null ? null : formatFrDate(iso);
}
