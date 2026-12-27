/**
 * Regroupement et tri des pages de parlementaires en mandat (/deputes,
 * /senateurs, /eurodeputes, #554). Module pur : aucune dépendance à la base
 * ni au DOM, testé seul (`parlementaires.test.ts`).
 *
 * Entrée : une ligne par mandat en cours (`Parlementaire`), déjà filtrée par
 * `lib/parlementaires-data.ts` (type, `erroneous` false, `end_date` NULL).
 * Sortie : des groupes triés, un élu une seule fois.
 *
 * Tri : nom de famille, puis prénom, en collation française (accents, casse et
 * ponctuation ignorés : tiret et apostrophe ne comptent pas). Les particules
 * (« de », « Le »…) restent à leur place dans le nom : « de Courson » se classe
 * au « d », comme il est écrit. Les homonymes sont départagés par l'UUID, pour
 * un ordre stable d'une requête à l'autre.
 *
 * Un élu a une seule place : si sa première ligne ne porte pas la valeur de
 * regroupement, la première autre ligne qui la porte l'emporte (mandat en cours
 * sans département, par exemple).
 *
 * Groupes : par département (`department`) ou par groupe politique
 * (`politicalGroup`). Les groupes sont triés en collation française ; le groupe
 * des élus sans valeur (« Département non renseigné », « Groupe non renseigné »)
 * vient toujours en dernier.
 *
 * Appelants : `lib/parlementaires-page.ts`, puis les pages /deputes,
 * /senateurs, /eurodeputes via `components/ParlementairesPage.astro`.
 */

export type Parlementaire = {
  officialId: string;
  /** Slug de la fiche ; sinon l'UUID sert de segment d'URL. */
  slug: string | null;
  firstName: string;
  lastName: string;
  /** Département du mandat (absent pour les eurodéputés). */
  department: string | null;
  /** Groupe politique du mandat, libellé « Nom complet (SIGLE) ». */
  politicalGroup: string | null;
  /** Circonscription (« 3e circonscription »), si renseignée. */
  district: string | null;
};

export type GroupBy = 'department' | 'politicalGroup';

export type ParlementaireGroup = {
  /** Libellé affiché (département ou groupe politique). */
  label: string;
  /** Vrai pour le groupe des élus sans valeur, rangé en dernier. */
  isFallback: boolean;
  members: Parlementaire[];
};

/** Libellé du groupe des élus sans département ou sans groupe. */
export const FALLBACK_LABELS: Record<GroupBy, string> = {
  department: 'Département non renseigné',
  politicalGroup: 'Groupe non renseigné',
};

const collator = new Intl.Collator('fr', {
  sensitivity: 'base',
  ignorePunctuation: true,
  numeric: true,
});

/** Ordre d'affichage d'un élu : nom de famille, prénom, UUID (homonymes). */
export function compareParlementaires(
  a: Parlementaire,
  b: Parlementaire,
): number {
  return (
    collator.compare(a.lastName, b.lastName) ||
    collator.compare(a.firstName, b.firstName) ||
    (a.officialId < b.officialId ? -1 : a.officialId > b.officialId ? 1 : 0)
  );
}

/** Chemin de la fiche élu : slug, sinon UUID. */
export function parlementaireHref(
  p: Pick<Parlementaire, 'slug' | 'officialId'>,
): string {
  return `/elus/${p.slug || p.officialId}`;
}

/** Libellé du groupe d'un élu, ou `null` s'il n'en a pas. */
function groupLabel(p: Parlementaire, by: GroupBy): string | null {
  const value = p[by]?.trim();
  return value ? value : null;
}

/**
 * Regroupe les parlementaires : un élu, une place. Son groupe est celui de la
 * première de ses lignes qui porte une valeur pour `by` ; sans valeur sur
 * aucune ligne, il va dans le groupe de repli.
 */
export function groupParlementaires(
  rows: readonly Parlementaire[],
  by: GroupBy,
): ParlementaireGroup[] {
  const lignesParElu = new Map<string, Parlementaire[]>();
  for (const row of rows) {
    const lignes = lignesParElu.get(row.officialId);
    if (lignes) lignes.push(row);
    else lignesParElu.set(row.officialId, [row]);
  }

  const byLabel = new Map<string, Parlementaire[]>();
  const fallback: Parlementaire[] = [];

  for (const lignes of lignesParElu.values()) {
    let retenue: { row: Parlementaire; label: string } | null = null;
    for (const row of lignes) {
      const label = groupLabel(row, by);
      if (label !== null) {
        retenue = { row, label };
        break;
      }
    }
    if (retenue === null) {
      fallback.push(lignes[0]);
      continue;
    }
    const members = byLabel.get(retenue.label);
    if (members) members.push(retenue.row);
    else byLabel.set(retenue.label, [retenue.row]);
  }

  const groups: ParlementaireGroup[] = [...byLabel.entries()]
    .map(([label, members]) => ({
      label,
      isFallback: false,
      members: [...members].sort(compareParlementaires),
    }))
    .sort((a, b) => collator.compare(a.label, b.label));

  if (fallback.length > 0) {
    groups.push({
      label: FALLBACK_LABELS[by],
      isFallback: true,
      members: fallback.sort(compareParlementaires),
    });
  }
  return groups;
}
