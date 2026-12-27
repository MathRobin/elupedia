/**
 * Logique pure de la page /gouvernement : ordre d'affichage des membres du
 * Gouvernement, regroupement par portefeuille, photo ou silhouette, libellés de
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
 * - Une ligne par personne (#470) : `mergeGovernmentPeople` regroupe les mandats
 *   en cours par élu (`officialId`). La ligne liste tous ses mandats (type,
 *   portefeuille, date de début de chacun, jamais fusionnée) et tous ses
 *   portefeuilles renseignés. Deux élus homonymes restent deux lignes.
 * - Rangement d'une personne : dans le groupe de son PREMIER portefeuille, c'est-à-dire
 *   le premier de ses portefeuilles renseignés en ordre alphabétique français,
 *   tous mandats confondus. Une personne sans aucun portefeuille renseigné va
 *   dans « Portefeuille non renseigné ». Un mandat sans portefeuille ne compte
 *   pas comme portefeuille : il n'est jamais comblé à partir d'un autre mandat.
 * - Les portefeuilles sont triés en ordre alphabétique français (localeCompare
 *   « fr ») ; à l'intérieur d'un groupe, l'ordre est celui de
 *   `sortGovernmentPeople` (meilleur rang de la personne, nom, prénom, id).
 * - Exception (#519) : le groupe qui porte un mandat `premier_ministre` passe en
 *   première position, avant les ministères alphabétiques. Si le Premier ministre
 *   n'a pas de portefeuille renseigné, c'est le groupe « Portefeuille non
 *   renseigné » qui passe en tête (aucune déduction d'un portefeuille). Avec #470,
 *   la règle se lit sur la personne : son groupe (premier portefeuille) passe en
 *   tête. Une personne Premier ministre ET ministre rangée sous le portefeuille
 *   du ministère est donc en tête de ce groupe-là. Sans Premier ministre, l'ordre
 *   est inchangé.
 * - Photo : `s3PhotoUrl` d'abord, sinon `photoUrl` (même priorité que
 *   embed.astro). Une chaîne vide compte comme absente, pour ne jamais rendre une
 *   balise img sans source. Sans photo, la page affiche une silhouette neutre
 *   (#542, `PortraitSilhouette`), comme partout sur le site.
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

/** Type du mandat de Premier ministre : son groupe est affiché en premier. */
const PRIME_MINISTER_TYPE = 'premier_ministre';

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

/** Mandat en cours d'une personne, tel qu'il s'affiche sur sa ligne. */
export interface GovernmentPersonMandate {
  type: string;
  /** Portefeuille nettoyé, ou null si non renseigné. */
  district: string | null;
  /** Date de début du mandat, « AAAA-MM-JJ ». Propre à ce mandat, jamais fusionnée. */
  startDate: string;
}

/** Une personne (une ligne de la page) et tous ses mandats en cours. */
export interface GovernmentPerson {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  s3PhotoUrl: string | null;
  /** Mandats en cours, par rang (Premier ministre d'abord), puis date de début. */
  mandates: GovernmentPersonMandate[];
  /** Portefeuilles renseignés, sans doublon, en ordre alphabétique français. */
  portfolios: string[];
}

/** Meilleur (plus petit) rang d'une personne ; Infinity si aucun type connu. */
function bestRank(person: Pick<GovernmentPerson, 'mandates'>): number {
  let best = Number.POSITIVE_INFINITY;
  for (const mandate of person.mandates) {
    const rank =
      GOVERNMENT_ROLE_ORDER[mandate.type] ?? Number.POSITIVE_INFINITY;
    if (rank < best) best = rank;
  }
  return best;
}

/**
 * Regroupe les mandats en cours par élu : une personne, une ligne. Chaque mandat
 * garde son type, son portefeuille et sa date de début. Renvoie une nouvelle
 * liste, triée par `sortGovernmentPeople`.
 */
export function mergeGovernmentPeople(
  rows: readonly Pick<
    GovernmentMandateRow,
    | 'officialId'
    | 'slug'
    | 'firstName'
    | 'lastName'
    | 'photoUrl'
    | 's3PhotoUrl'
    | 'type'
    | 'district'
    | 'startDate'
  >[],
): GovernmentPerson[] {
  const byId = new Map<string, GovernmentPerson>();
  for (const row of rows) {
    let person = byId.get(row.officialId);
    if (!person) {
      person = {
        officialId: row.officialId,
        slug: row.slug,
        firstName: row.firstName,
        lastName: row.lastName,
        photoUrl: row.photoUrl,
        s3PhotoUrl: row.s3PhotoUrl,
        mandates: [],
        portfolios: [],
      };
      byId.set(row.officialId, person);
    }
    person.mandates.push({
      type: row.type,
      district: portfolioName(row.district),
      startDate: row.startDate,
    });
  }

  const people = [...byId.values()].map((person) => {
    const mandates = [...person.mandates].sort((a, b) => {
      const ra = GOVERNMENT_ROLE_ORDER[a.type] ?? Number.POSITIVE_INFINITY;
      const rb = GOVERNMENT_ROLE_ORDER[b.type] ?? Number.POSITIVE_INFINITY;
      if (ra !== rb) return ra < rb ? -1 : 1;
      return a.startDate.localeCompare(b.startDate);
    });
    const portfolios = [
      ...new Set(
        mandates.map((m) => m.district).filter((d): d is string => d !== null),
      ),
    ].sort((a, b) => a.localeCompare(b, 'fr'));
    return { ...person, mandates, portfolios };
  });
  return sortGovernmentPeople(people);
}

/**
 * Trie les personnes : meilleur rang de leurs mandats (Premier ministre d'abord),
 * puis nom, prénom, identifiant. Renvoie une nouvelle liste.
 */
export function sortGovernmentPeople<
  T extends Pick<
    GovernmentPerson,
    'mandates' | 'lastName' | 'firstName' | 'officialId'
  >,
>(people: readonly T[]): T[] {
  return [...people].sort((a, b) => {
    const ra = bestRank(a);
    const rb = bestRank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    const byLastName = a.lastName.localeCompare(b.lastName, 'fr');
    if (byLastName !== 0) return byLastName;
    const byFirstName = a.firstName.localeCompare(b.firstName, 'fr');
    if (byFirstName !== 0) return byFirstName;
    return a.officialId < b.officialId
      ? -1
      : a.officialId > b.officialId
        ? 1
        : 0;
  });
}

/**
 * Regroupe les mandats en cours par personne (`mergeGovernmentPeople`), puis
 * range chaque personne dans le groupe de son premier portefeuille (voir
 * l'en-tête). Le groupe qui porte un Premier ministre passe en tête (#519) ; les
 * autres portefeuilles sont triés en ordre alphabétique français ; le groupe
 * « non renseigné » vient en dernier, et seulement s'il n'est pas vide (sauf s'il
 * porte le Premier ministre). Renvoie une nouvelle liste de groupes.
 */
export function groupGovernmentByPortfolio(
  rows: readonly Pick<
    GovernmentMandateRow,
    | 'officialId'
    | 'slug'
    | 'firstName'
    | 'lastName'
    | 'photoUrl'
    | 's3PhotoUrl'
    | 'type'
    | 'district'
    | 'startDate'
  >[],
): PortfolioGroup<GovernmentPerson>[] {
  const byPortfolio = new Map<string, GovernmentPerson[]>();
  const withoutPortfolio: GovernmentPerson[] = [];
  // Personnes déjà triées : chaque groupe reçoit donc ses membres dans l'ordre.
  for (const person of mergeGovernmentPeople(rows)) {
    const name = person.portfolios[0] ?? null;
    if (name === null) {
      withoutPortfolio.push(person);
      continue;
    }
    const bucket = byPortfolio.get(name);
    if (bucket) bucket.push(person);
    else byPortfolio.set(name, [person]);
  }

  const hasPrimeMinister = (members: readonly GovernmentPerson[]) =>
    members.some((m) => m.mandates.some((x) => x.type === PRIME_MINISTER_TYPE));
  const toGroup = (name: string): PortfolioGroup<GovernmentPerson> => ({
    portfolio: name,
    label: name,
    members: byPortfolio.get(name) ?? [],
  });

  const names = [...byPortfolio.keys()].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  );
  const primeMinisterNames = names.filter((n) =>
    hasPrimeMinister(byPortfolio.get(n) ?? []),
  );
  const groups: PortfolioGroup<GovernmentPerson>[] = [
    ...primeMinisterNames,
    ...names.filter((n) => !primeMinisterNames.includes(n)),
  ].map(toGroup);

  if (withoutPortfolio.length > 0) {
    const noPortfolio: PortfolioGroup<GovernmentPerson> = {
      portfolio: null,
      label: NO_PORTFOLIO_LABEL,
      members: withoutPortfolio,
    };
    // Le Premier ministre sans portefeuille : son groupe reste en tête.
    if (hasPrimeMinister(withoutPortfolio)) {
      groups.splice(primeMinisterNames.length, 0, noPortfolio);
    } else {
      groups.push(noPortfolio);
    }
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
