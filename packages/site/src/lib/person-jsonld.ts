/**
 * Générateurs JSON-LD schema.org de la fiche élu (#555) : `Person` et
 * `BreadcrumbList`. Logique pure, sans base de données.
 *
 * Appelant : pages/elus/[slug]/index.astro. La page lit les données, calcule
 * les libellés et passe un objet à plat ; ce module produit les objets, prêts
 * pour `serializeJsonLd` (lib/json-ld.ts).
 *
 * Règles :
 * - un champ absent est omis, jamais `null` ni chaîne vide, ni tableau vide
 *   (`omitEmpty`) ; un seul élément de liste est émis en objet, pas en tableau ;
 * - `sameAs` et `image` ne gardent que des URL http(s) (`isHttpUrl`), sans
 *   doublon ; la page ne passe que des liens publiés (status = published) ;
 * - pas de date de naissance, ni d'année de naissance (#563) ; la propriété de décès ne
 *   reçoit qu'une année déjà bornée par `deathYearForJsonLd` (lib/birth-year.ts) ;
 * - aucune donnée que la fiche n'affiche pas déjà : pas de lieu de naissance
 *   (#523) ;
 * - élu sans mandat public : la page passe `jobTitle` vide, rien n'est ajouté.
 *
 * Choix (ticket #555) : `affiliation` reçoit le groupe politique et les partis
 * (Organization) ; `memberOf` ne reçoit que les commissions et organes actifs.
 * `official_page` n'entre pas dans `sameAs`, pour toutes les fiches (décision du
 * chef de projet) : c'est le site de la commune ou de la structure, pas une page
 * sur la personne.
 *
 * Schema.org : `Person` (jobTitle, affiliation, memberOf, sameAs, image, url,
 * année de décès), `Organization` pour les groupes et commissions,
 * `GovernmentOrganization` pour l'employeur (Assemblée, Sénat, commune, Gouvernement),
 * `BreadcrumbList` avec `ListItem` numérotés à partir de 1 et `item` absolu.
 */
import { isHttpUrl } from './link-cards.js';

export interface PersonOccupationInput {
  roleName: string;
  startDate?: string | null;
  endDate?: string | null;
  description?: string | null;
}

export interface PersonAddressInput {
  street?: string | null;
  city?: string | null;
  postalCode?: string | null;
}

export interface PersonJsonLdInput {
  /** URL canonique de la fiche, absolue (`@id` et `url`). */
  url: string;
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  /** « Mme » ou « M. » lu dans la source ; absent sinon. */
  honorificPrefix?: string | null;
  gender?: 'Male' | 'Female' | null;
  /** Libellé du mandat principal ; vide pour un élu sans mandat public. */
  jobTitle?: string | null;
  description?: string | null;
  /** URL de la photo, si la fiche en affiche une. */
  image?: string | null;
  /** Année de décès déjà bornée (`deathYearForJsonLd`), sinon null. */
  deathYear?: string | null;
  /** Liens publiés de l'élu : fiche officielle, Wikipédia, réseaux, site personnel. */
  sameAs?: ReadonlyArray<string | null | undefined>;
  /** Employeur au sens schema.org (Assemblée, Sénat, commune, Gouvernement). */
  worksFor?: { name: string; alternateName?: string | null } | null;
  /** Groupe politique et partis ou groupes d'affiliation, dans l'ordre d'affichage. */
  affiliations?: ReadonlyArray<string | null | undefined>;
  /** Commissions et organes actifs. */
  memberOf?: ReadonlyArray<string | null | undefined>;
  hasOccupation?: ReadonlyArray<PersonOccupationInput>;
  addresses?: ReadonlyArray<PersonAddressInput>;
}

export interface BreadcrumbItemInput {
  name: string;
  url: string;
}

type JsonObject = Record<string, unknown>;

/** Un élément : objet seul ; plusieurs : tableau ; aucun : absent. */
function oneOrMany<T>(list: readonly T[]): T | T[] | undefined {
  if (list.length === 0) return undefined;
  return list.length === 1 ? list[0] : [...list];
}

/** Libellés sans vide ni doublon, espaces retirés. */
function uniqueNames(
  values: ReadonlyArray<string | null | undefined> | undefined,
): string[] {
  const out = new Set<string>();
  for (const v of values ?? []) {
    const name = v?.trim();
    if (name) out.add(name);
  }
  return [...out];
}

/** URL http(s) sans vide ni doublon, dans l'ordre fourni. */
function uniqueHttpUrls(
  values: ReadonlyArray<string | null | undefined> | undefined,
): string[] {
  const out = new Set<string>();
  for (const v of values ?? []) {
    const url = v?.trim();
    if (url && isHttpUrl(url)) out.add(url);
  }
  return [...out];
}

function organization(name: string): JsonObject {
  return { '@type': 'Organization', name };
}

function occupation(o: PersonOccupationInput): JsonObject {
  const description = o.description?.trim();
  return {
    '@type': 'Role',
    roleName: o.roleName,
    startDate: o.startDate,
    endDate: o.endDate,
    description,
  };
}

function postalAddress(a: PersonAddressInput): JsonObject | null {
  const city = a.city?.trim();
  if (!city) return null;
  return {
    '@type': 'PostalAddress',
    streetAddress: a.street,
    addressLocality: city,
    postalCode: a.postalCode,
    addressCountry: 'FR',
  };
}

/**
 * Retire récursivement les valeurs vides : undefined, null, chaîne vide après
 * espaces, tableau vide, objet sans clé. Un objet qui se vide disparaît.
 */
export function omitEmpty(value: unknown): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (Array.isArray(value)) {
    const items = value.map(omitEmpty).filter((v) => v !== undefined);
    return items.length === 0 ? undefined : items;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as JsonObject)
      .map(([k, v]) => [k, omitEmpty(v)] as const)
      .filter(([, v]) => v !== undefined);
    return entries.length === 0 ? undefined : Object.fromEntries(entries);
  }
  return value;
}

/** Lien publié de l'élu : plateforme et URL, tels que lus en base (status = published). */
export interface PublishedLinkInput {
  platform: string;
  url: string | null | undefined;
}

/**
 * Liste `sameAs` : fiche officielle (AN, Sénat ou PE) en tête, puis les liens
 * publiés. `official_page` est écarté. Seules les URL http(s) restent, sans
 * doublon, dans l'ordre fourni. La requête de la page ne lit que les liens
 * publiés (status = published) ; ce module ne relit pas la base.
 */
export function sameAsLinks(
  officialUrl: string | null | undefined,
  links: ReadonlyArray<PublishedLinkInput>,
): string[] {
  return uniqueHttpUrls([
    officialUrl,
    ...links.filter((l) => l.platform !== 'official_page').map((l) => l.url),
  ]);
}

/** Objet `Person` de la fiche élu, champs vides omis. */
export function buildPersonJsonLd(input: PersonJsonLdInput): JsonObject {
  const image = input.image?.trim();
  const worksForName = input.worksFor?.name?.trim();
  const person: JsonObject = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': input.url,
    name: input.name,
    givenName: input.firstName,
    familyName: input.lastName,
    honorificPrefix: input.honorificPrefix,
    gender: input.gender,
    jobTitle: input.jobTitle,
    description: input.description,
    url: input.url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': input.url },
    nationality: { '@type': 'Country', name: 'France' },
    knowsLanguage: 'fr',
    image:
      image && isHttpUrl(image)
        ? { '@type': 'ImageObject', url: image, contentUrl: image }
        : undefined,
    deathDate: input.deathYear,
    sameAs: uniqueHttpUrls(input.sameAs),
    worksFor: worksForName
      ? {
          '@type': 'GovernmentOrganization',
          name: worksForName,
          alternateName: input.worksFor?.alternateName,
        }
      : undefined,
    affiliation: oneOrMany(uniqueNames(input.affiliations).map(organization)),
    memberOf: oneOrMany(uniqueNames(input.memberOf).map(organization)),
    hasOccupation: oneOrMany((input.hasOccupation ?? []).map(occupation)),
    address: oneOrMany(
      (input.addresses ?? [])
        .map(postalAddress)
        .filter((a): a is JsonObject => a !== null),
    ),
  };
  return omitEmpty(person) as JsonObject;
}

/**
 * `BreadcrumbList` numéroté à partir de 1. Un élément sans nom ou sans URL
 * absolue http(s) est écarté ; la liste ne garde aucune position vide. Renvoie
 * null si rien ne reste (la page n'émet alors pas de bloc).
 */
export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<BreadcrumbItemInput>,
): JsonObject | null {
  const valid = items
    .map((i) => ({ name: i.name.trim(), url: i.url.trim() }))
    .filter((i) => i.name !== '' && isHttpUrl(i.url));
  if (valid.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: valid.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}
