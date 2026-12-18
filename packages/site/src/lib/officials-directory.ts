/**
 * Annuaire des élus (/elus) : regroupement des mandats par élu et libellés
 * des badges de mandat.
 *
 * Appelants : `pages/elus/index.astro` (build : `groupMandatesByOfficial`,
 * une entrée par `officials.id`) et `components/OfficialsList.tsx` (libellés,
 * couleurs de badge, silhouette des membres du gouvernement sans photo via
 * `isGovernmentOfficial`, #542).
 *
 * Règle de déduplication (#501) : une carte par élu. Pour chaque type de
 * mandat, tous les mandats en cours sont gardés (un par territoire), à défaut
 * le mandat le plus récemment terminé ; un maire réélu n'apparaît donc qu'une
 * fois, un élu maire ET conseiller communautaire apparaît une fois avec deux
 * mandats. Le résultat ne dépend pas de l'ordre SQL des lignes (égalités
 * départagées par date puis territoire), sauf pour l'ordre des élus (premier
 * passage de chaque élu).
 *
 * Piège : le libellé d'un type inconnu est le type brut (`mandateTypeLabel`),
 * jamais « Maire » par défaut (bug du repli qui affichait « MAIRE » pour les
 * conseillers communautaires et les membres du gouvernement). Le libellé est
 * toujours du texte : la couleur du badge n'est qu'un renfort.
 */
import {
  GOVERNMENT_MANDATE_TYPES,
  MANDATE_TYPE_PRIORITY,
  mandateTypeLabel,
} from '@elupedia/shared';

/** Un mandat tel que l'annuaire l'affiche sur la carte d'un élu. */
export type DirectoryMandate = {
  /** Clé de type de mandat (`depute`, `maire`, `conseiller_communautaire`…). */
  mandateType: string;
  /** Circonscription, commune, intercommunalité ou portefeuille ministériel. */
  district: string | null;
  department: string | null;
  politicalGroup: string | null;
  /** Mandat en cours (sans date de fin). */
  active: boolean;
};

/** Un élu de l'annuaire : une carte, tous ses mandats (un par type). */
export type DirectoryOfficial = {
  id: string;
  /** Slug de la fiche ; l'id sert de repli dans l'URL. */
  slug: string | null;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  /** Pour accorder les libellés (Députée, Sénatrice…). */
  isFemale: boolean;
  /** Mandats en cours d'abord, puis par priorité de type ; jamais vide. Un mandat par type, sauf plusieurs mandats en cours de même type. */
  mandates: DirectoryMandate[];
};

/** Ligne SQL de l'annuaire : un élu × un mandat. */
export type OfficialMandateRow = {
  id: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  isFemale: boolean;
  mandateType: string;
  district: string | null;
  department: string | null;
  politicalGroup: string | null;
  /** ISO `YYYY-MM-DD` ; `null` pour un mandat en cours. */
  startDate: string | null;
  endDate: string | null;
};

function typeRank(type: string): number {
  const index = MANDATE_TYPE_PRIORITY.indexOf(type);
  return index === -1 ? MANDATE_TYPE_PRIORITY.length : index;
}

/**
 * Ordre de préférence entre deux mandats du même type : en cours d'abord,
 * puis fin la plus récente, puis début le plus récent, puis territoire (pour
 * un résultat stable à égalité). Négatif si `a` passe avant `b`.
 */
function compareSameType(a: OfficialMandateRow, b: OfficialMandateRow): number {
  if (!a.endDate !== !b.endDate) return a.endDate ? 1 : -1;
  return (
    (b.endDate ?? '').localeCompare(a.endDate ?? '') ||
    (b.startDate ?? '').localeCompare(a.startDate ?? '') ||
    (a.district ?? '').localeCompare(b.district ?? '')
  );
}

/**
 * Mandats à afficher pour un type de mandat d'un élu : tous les mandats en
 * cours (un seul par territoire : deux lignes identiques ne comptent qu'une
 * fois), à défaut le mandat terminé le plus récent.
 */
function mandatesToKeep(rows: OfficialMandateRow[]): OfficialMandateRow[] {
  const sorted = [...rows].sort(compareSameType);
  if (sorted[0].endDate) return [sorted[0]];
  const seen = new Set<string>();
  return sorted.filter((row) => {
    if (row.endDate) return false;
    const key = `${row.district ?? ''}|${row.department ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Regroupe les lignes (élu × mandat) en une entrée par `officials.id`, avec
 * leurs mandats retenus. Les élus gardent l'ordre de leur première ligne.
 */
export function groupMandatesByOfficial(
  rows: readonly OfficialMandateRow[],
): DirectoryOfficial[] {
  const byOfficial = new Map<
    string,
    {
      official: Omit<DirectoryOfficial, 'mandates'>;
      byType: Map<string, OfficialMandateRow[]>;
    }
  >();
  for (const row of rows) {
    let entry = byOfficial.get(row.id);
    if (!entry) {
      entry = {
        official: {
          id: row.id,
          slug: row.slug,
          firstName: row.firstName,
          lastName: row.lastName,
          photoUrl: row.photoUrl,
          isFemale: row.isFemale,
        },
        byType: new Map(),
      };
      byOfficial.set(row.id, entry);
    }
    const sameType = entry.byType.get(row.mandateType);
    if (sameType) sameType.push(row);
    else entry.byType.set(row.mandateType, [row]);
  }

  return [...byOfficial.values()].map(({ official, byType }) => ({
    ...official,
    mandates: [...byType.values()]
      .flatMap(mandatesToKeep)
      .sort(
        (a, b) =>
          Number(!!a.endDate) - Number(!!b.endDate) ||
          typeRank(a.mandateType) - typeRank(b.mandateType),
      )
      .map((row) => ({
        mandateType: row.mandateType,
        district: row.district,
        department: row.department,
        politicalGroup: row.politicalGroup,
        active: !row.endDate,
      })),
  }));
}

/** Libellés accordés (masculin, féminin) ; le reste suit `mandateTypeLabel`. */
const GENDERED_LABELS: Record<string, [string, string]> = {
  depute: ['Député', 'Députée'],
  senateur: ['Sénateur', 'Sénatrice'],
  maire: ['Maire', 'Mairesse'],
  eurodepute: ['Député européen', 'Députée européenne'],
  conseiller_departemental: [
    'Conseiller départemental',
    'Conseillère départementale',
  ],
  conseiller_regional: ['Conseiller régional', 'Conseillère régionale'],
  conseiller_arrondissement: [
    "Conseiller d'arrondissement",
    "Conseillère d'arrondissement",
  ],
  conseiller_communautaire: [
    'Conseiller communautaire',
    'Conseillère communautaire',
  ],
  conseiller_francais_etranger: [
    "Conseiller des Français·es de l'étranger",
    "Conseillère des Français·es de l'étranger",
  ],
  premier_ministre: ['Premier ministre', 'Première ministre'],
};

/**
 * Vrai si l'élu a (ou a eu) un mandat gouvernemental (premier ministre,
 * ministre, secrétaire d'État). Sert à choisir la silhouette plutôt que les
 * initiales quand l'élu n'a pas de photo (#542). Lit les types seulement.
 */
export function isGovernmentOfficial(
  mandates: ReadonlyArray<{ mandateType: string }>,
): boolean {
  return mandates.some((m) => GOVERNMENT_MANDATE_TYPES.has(m.mandateType));
}

/** Libellé texte du badge d'un mandat (jamais le seul porteur de l'info : la couleur ne fait que renforcer). */
export function mandateBadgeLabel(type: string, isFemale: boolean): string {
  const gendered = GENDERED_LABELS[type];
  if (gendered) return gendered[isFemale ? 1 : 0];
  if (type === 'membre_assemblee_statut_particulier')
    return "Membre d'assemblée";
  if (type === 'membre_afe') return "Membre de l'AFE";
  return mandateTypeLabel(type);
}

/** Classes Tailwind du badge ; une teinte neutre pour les types sans couleur propre. */
export function mandateBadgeClass(type: string): string {
  switch (type) {
    case 'depute':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400';
    case 'senateur':
      return 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400';
    case 'eurodepute':
      return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400';
    case 'conseiller_departemental':
      return 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400';
    case 'conseiller_regional':
      return 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400';
    case 'conseiller_arrondissement':
      return 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400';
    case 'membre_assemblee_statut_particulier':
      return 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400';
    case 'conseiller_francais_etranger':
      return 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400';
    case 'membre_afe':
      return 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400';
    case 'maire':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-700/50 dark:text-slate-300';
  }
}
