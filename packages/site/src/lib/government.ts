/**
 * Logique pure de la page /gouvernement : ordre d'affichage des membres du
 * Gouvernement, regroupement par portefeuille, photo ou initiales, libellés de
 * dates et date de dernière mise à jour.
 *
 * Aucune lecture de base ici : la page `pages/gouvernement.astro` lit
 * `mandates` (end_date IS NULL, types GOVERNMENT_MANDATE_TYPES) jointe à
 * `officials`, puis passe les lignes à ces fonctions. Testé par
 * `lib/government.test.ts`.
 *
 * Pièges :
 * - Aucune déduction : pas de remplaçant, pas de date inférée. Un portefeuille
 *   absent (`district` null ou vide) n'est pas comblé : il forme le groupe
 *   « Portefeuille non renseigné », placé en fin de page.
 * - Les portefeuilles sont triés en ordre alphabétique français (localeCompare
 *   « fr ») ; à l'intérieur d'un portefeuille, l'ordre est celui de
 *   `sortGovernmentMandates` (rang, nom, prénom, date de début).
 * - Photo : `s3PhotoUrl` d'abord, sinon `photoUrl` (même priorité que
 *   embed.astro). Une chaîne vide compte comme absente, pour ne jamais rendre une
 *   balise img sans source. Sans photo, la page affiche les initiales.
 * - `startDate` est une colonne `date` : Drizzle la renvoie en chaîne
 *   « AAAA-MM-JJ ». `formatIsoDateFr` la formate en UTC pour éviter le décalage
 *   d'un jour selon le fuseau du serveur.
 * - L'ordre (Premier ministre, ministres, secrétaires d'État, puis nom) vient
 *   de GOVERNMENT_ROLE_ORDER. Un type hors de cette liste passe en fin de liste.
 */
import { MANDATE_TYPE_LABELS } from '@elupedia/shared';

/** Ligne lue en base pour la page : un mandat en cours et son élu. */
export interface GovernmentMandateRow {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  /** URL d'origine de la photo (AN, Sénat...), ou null. */
  photoUrl: string | null;
  /** Copie S3 de la photo, préférée à `photoUrl` quand elle existe. */
  s3PhotoUrl: string | null;
  type: string;
  district: string | null;
  /** Date de début, au format « AAAA-MM-JJ ». */
  startDate: string;
  updatedAt: Date;
}

/** Libellé du groupe des mandats sans portefeuille renseigné. */
export const NO_PORTFOLIO_LABEL = 'Portefeuille non renseigné';

/** Un portefeuille et ses membres, dans l'ordre d'affichage. */
export interface PortfolioGroup<T> {
  /** Nom du portefeuille tel qu'enregistré (sans espaces en bord), ou null pour le groupe non renseigné. */
  portfolio: string | null;
  /** Libellé affiché : le nom du portefeuille, ou NO_PORTFOLIO_LABEL. */
  label: string;
  members: T[];
}

/** Rang d'affichage des types gouvernementaux (plus petit = plus haut). */
export const GOVERNMENT_ROLE_ORDER: Readonly<Record<string, number>> = {
  premier_ministre: 0,
  ministre: 1,
  secretaire_etat: 2,
};

/** Libellé d'un type de mandat gouvernemental (Premier ministre, Ministre, Secrétaire d'État). */
export function governmentRoleLabel(type: string): string {
  return MANDATE_TYPE_LABELS[type] ?? type;
}

/** Lien vers la fiche élu : slug, ou UUID si le slug est vide (même règle que /elus/[slug]). */
export function officialHref(
  row: Pick<GovernmentMandateRow, 'slug' | 'officialId'>,
): string {
  return `/elus/${row.slug || row.officialId}`;
}

/** Nom complet affiché et utilisé comme texte alternatif de la photo. */
export function officialFullName(
  row: Pick<GovernmentMandateRow, 'firstName' | 'lastName'>,
): string {
  return `${row.firstName} ${row.lastName}`.trim();
}

/**
 * URL de la photo à afficher : copie S3 d'abord, puis URL d'origine. Une
 * chaîne vide compte comme absente. Renvoie null sans photo utilisable.
 */
export function officialPhotoUrl(
  row: Pick<GovernmentMandateRow, 'photoUrl' | 's3PhotoUrl'>,
): string | null {
  return row.s3PhotoUrl || row.photoUrl || null;
}

/**
 * Initiales affichées à la place de la photo : première lettre du prénom et du
 * nom, en majuscules. « ? » si les deux sont vides.
 */
export function officialInitials(
  row: Pick<GovernmentMandateRow, 'firstName' | 'lastName'>,
): string {
  const first = Array.from(row.firstName.trim())[0] ?? '';
  const last = Array.from(row.lastName.trim())[0] ?? '';
  const initials = `${first}${last}`.toLocaleUpperCase('fr-FR');
  return initials || '?';
}

/**
 * Trie les mandats : Premier ministre, puis ministres, puis secrétaires d'État,
 * puis nom (français), prénom, date de début. Renvoie une nouvelle liste.
 */
export function sortGovernmentMandates<
  T extends Pick<
    GovernmentMandateRow,
    'type' | 'lastName' | 'firstName' | 'startDate'
  >,
>(rows: readonly T[]): T[] {
  const rank = (type: string) =>
    GOVERNMENT_ROLE_ORDER[type] ?? Number.POSITIVE_INFINITY;
  return [...rows].sort((a, b) => {
    // Pas de soustraction : Infinity - Infinity donnerait NaN pour deux types hors liste.
    const ra = rank(a.type);
    const rb = rank(b.type);
    if (ra !== rb) return ra < rb ? -1 : 1;
    const byLastName = a.lastName.localeCompare(b.lastName, 'fr');
    if (byLastName !== 0) return byLastName;
    const byFirstName = a.firstName.localeCompare(b.firstName, 'fr');
    if (byFirstName !== 0) return byFirstName;
    return a.startDate.localeCompare(b.startDate);
  });
}

/** Nom de portefeuille nettoyé, ou null si vide ou absent. */
export function portfolioName(district: string | null): string | null {
  const name = district?.trim();
  return name ? name : null;
}

/**
 * Regroupe les membres par portefeuille (`district`). Portefeuilles triés en
 * ordre alphabétique français ; le groupe « non renseigné » vient en dernier,
 * et seulement s'il n'est pas vide. Chaque groupe garde l'ordre de
 * `sortGovernmentMandates`. Renvoie une nouvelle liste.
 */
export function groupGovernmentByPortfolio<
  T extends Pick<
    GovernmentMandateRow,
    'district' | 'type' | 'lastName' | 'firstName' | 'startDate'
  >,
>(rows: readonly T[]): PortfolioGroup<T>[] {
  const byPortfolio = new Map<string, T[]>();
  const withoutPortfolio: T[] = [];
  for (const row of rows) {
    const name = portfolioName(row.district);
    if (name === null) {
      withoutPortfolio.push(row);
      continue;
    }
    const bucket = byPortfolio.get(name);
    if (bucket) bucket.push(row);
    else byPortfolio.set(name, [row]);
  }

  const groups: PortfolioGroup<T>[] = [...byPortfolio.keys()]
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((name) => ({
      portfolio: name,
      label: name,
      members: sortGovernmentMandates(byPortfolio.get(name) ?? []),
    }));

  if (withoutPortfolio.length > 0) {
    groups.push({
      portfolio: null,
      label: NO_PORTFOLIO_LABEL,
      members: sortGovernmentMandates(withoutPortfolio),
    });
  }
  return groups;
}

/**
 * Plus récente valeur de `updated_at` parmi les lignes affichées, ou null si
 * la liste est vide. C'est la date de mise à jour affichée en tête de page.
 */
export function latestUpdatedAt(
  rows: readonly Pick<GovernmentMandateRow, 'updatedAt'>[],
): Date | null {
  let latest: Date | null = null;
  for (const row of rows) {
    if (latest === null || row.updatedAt.getTime() > latest.getTime()) {
      latest = row.updatedAt;
    }
  }
  return latest;
}

/** « 3 avril 2026 » à partir d'une date « AAAA-MM-JJ ». Valeur invalide : renvoyée telle quelle. */
export function formatIsoDateFr(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** « 3 avril 2026 » pour un horodatage, fuseau de Paris. */
export function formatTimestampFr(date: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Paris',
  }).format(date);
}
