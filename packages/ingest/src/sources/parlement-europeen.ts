/**
 * Eurodéputés français (open data du Parlement européen) : législature en
 * cours, et législatures passées pour l'ingestion historique des votes
 * (run-europe-history.ts).
 *
 * Source : API v2 `data.europarl.europa.eu` (JSON-LD) :
 * - `/meps/show-current` : tous les eurodéputés en exercice, filtrés sur le
 *   pays de représentation FR ;
 * - `/meps?parliamentary-term={n}&country-of-representation=FR` : les
 *   eurodéputés français d'une législature passée (le filtre pays est appliqué
 *   par le serveur, la réponse ne le répète pas) ;
 * - `/meps/{id}` : détail d'un eurodéputé (date de naissance, liste de ses
 *   appartenances : Parlement, groupe, parti national…) ;
 * - `/corporate-bodies/{id}` : libellé d'une organisation (parti national).
 * Les réponses sont validées par des schémas Zod locaux.
 *
 * Extrait : `FrenchMep` (identité + groupe politique européen), `MepDetail`
 * (mandat de la législature courante, parti national actif, bureaux de
 * Bruxelles et de Strasbourg), libellés d'organisations.
 *
 * Pièges :
 * - La législature courante est figée par CURRENT_LEGISLATURE (10 =
 *   2024-2029) ; fetchMepDetail accepte une autre législature, dont le mandat
 *   est lu dans les appartenances `MEMBER_PARLIAMENT` de `org/ep-{n}`.
 * - Les clés JSON-LD portent parfois un préfixe (`api:political-group`).
 * - `bday` peut valoir "" : normalisé en null.
 * - Un élu sans contactPoint dans l'API reçoit les bureaux de MANUAL_OFFICES.
 * - Ordre des paramètres : `fetchFn` d'abord, puis l'identifiant.
 *
 * Appelé par run-europe.ts et run-europe-history.ts via upsert/meps.ts.
 */
import { z } from 'zod/v4';

const API_BASE = 'https://data.europarl.europa.eu/api/v2';

// Législature en cours (mandats 2024-2029). Élargir à `parliamentary-term`
// antérieurs est prévu par le ticket mais laissé à une itération ultérieure :
// cela suppose de résoudre l'historique des groupes/partis pour chaque
// législature, ce que l'API ne facilite pas (labels d'organisations à
// résoudre un par un, cf. fetchOrganizationLabel).
export const CURRENT_LEGISLATURE = 10;

/**
 * Bornes officielles des législatures prises en charge (début et fin des
 * mandats `MEMBER_PARLIAMENT`, relevées sur `/meps/{id}` le 08/12/2026, ex.
 * Raphaël Glucksmann 197694 : 2019-07-02 → 2024-07-15, puis 2024-07-16 ;
 * Marine Le Pen 28210 : législature 8 à partir du 2014-07-01 ; fin de la
 * législature 8 au 2019-07-01, veille de la 9).
 * Servent à ne garder que les séances plénières d'une législature : l'API ne
 * filtre les séances que par année civile.
 */
export const EUROPARL_LEGISLATURES: Readonly<
  Record<number, { start: string; end: string | null }>
> = {
  8: { start: '2014-07-01', end: '2019-07-01' },
  9: { start: '2019-07-02', end: '2024-07-15' },
  10: { start: '2024-07-16', end: null },
};

/** Législatures passées dont les votes peuvent être ingérés (run-europe-history.ts). */
export const HISTORICAL_EUROPARL_LEGISLATURES: readonly number[] = [8, 9];

/**
 * Législatures dont l'API ne publie pas les décisions (`/meetings/{id}/decisions`
 * en 404) : leurs votes sont lus dans les fichiers RCV des procès-verbaux
 * (sources/parlement-europeen-rcv.ts).
 */
export const RCV_EUROPARL_LEGISLATURES: readonly number[] = [8];

const FRANCE_AUTHORITY_URI =
  'http://publications.europa.eu/resource/authority/country/FRA';

const COUNTRY_FRANCE = 'FR';
const ROLE_MEMBER_PARLIAMENT = 'def/ep-roles/MEMBER_PARLIAMENT';
const CLASSIFICATION_NATIONAL_PARTY =
  'def/ep-entities/NATIONAL_POLITICAL_GROUP';

function jsonLdUrl(path: string): string {
  return `${API_BASE}${path}${path.includes('?') ? '&' : '?'}format=application%2Fld%2Bjson`;
}

const MepListItemSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  familyName: z.string(),
  givenName: z.string(),
  'api:country-of-representation': z.string(),
  'api:political-group': z.string().optional(),
});

const MepListSchema = z.object({
  data: z.array(MepListItemSchema),
});

const TermMepListItemSchema = z.object({
  identifier: z.string(),
  familyName: z.string(),
  givenName: z.string(),
});

const TermMepListSchema = z.object({
  data: z.array(TermMepListItemSchema),
});

export interface FrenchMep {
  /** Identifiant numérique EP (`identifier`), sans le préfixe `person/`. */
  id: string;
  familyName: string;
  givenName: string;
  politicalGroup: string | null;
}

/** Eurodéputés français en exercice. Lève sur erreur HTTP. */
export async function fetchCurrentFrenchMeps(
  fetchFn: typeof fetch = fetch,
): Promise<FrenchMep[]> {
  const response = await fetchFn(jsonLdUrl('/meps/show-current'));
  if (!response.ok) {
    throw new Error(
      `Parlement européen /meps/show-current error: ${response.status}`,
    );
  }
  const json = await response.json();
  const parsed = MepListSchema.parse(json);

  return parsed.data
    .filter((mep) => mep['api:country-of-representation'] === COUNTRY_FRANCE)
    .map((mep) => ({
      id: mep.identifier,
      familyName: mep.familyName,
      givenName: mep.givenName,
      politicalGroup: mep['api:political-group'] ?? null,
    }));
}

/**
 * Eurodéputés français d'une législature (en exercice ou non). Le groupe
 * politique européen n'est pas publié par cet endpoint : `politicalGroup` vaut
 * null (aucune affiliation n'est écrite pour un mandat passé). Lève sur
 * erreur HTTP.
 */
export async function fetchFrenchMepsForTerm(
  fetchFn: typeof fetch = fetch,
  legislature: number,
): Promise<FrenchMep[]> {
  const path = `/meps?parliamentary-term=${legislature}&country-of-representation=${COUNTRY_FRANCE}&limit=1000`;
  const response = await fetchFn(jsonLdUrl(path));
  if (!response.ok) {
    throw new Error(
      `Parlement européen /meps?parliamentary-term=${legislature} error: ${response.status}`,
    );
  }
  const json = await response.json();
  const parsed = TermMepListSchema.parse(json);
  return parsed.data.map((mep) => ({
    id: mep.identifier,
    familyName: mep.familyName,
    givenName: mep.givenName,
    politicalGroup: null,
  }));
}

const PeriodSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

// Bureau rattaché à un mandat : numéro de bureau (officeAddress), site (URI
// publications.europa.eu, ASP = Bruxelles, LOW = Strasbourg), téléphone.
const ContactPointSchema = z.object({
  officeAddress: z.string().optional(),
  hasSite: z.string().optional(),
  hasTelephone: z.object({ hasValue: z.string().optional() }).optional(),
});

type ContactPoint = z.infer<typeof ContactPointSchema>;

const MembershipSchema = z.object({
  organization: z.string().optional(),
  role: z.string().optional(),
  membershipClassification: z.string().optional(),
  memberDuring: PeriodSchema.optional(),
  contactPoint: z.array(ContactPointSchema).optional(),
  represents: z.union([z.string(), z.array(z.string())]).optional(),
});

const MepDetailSchema = z.object({
  identifier: z.string(),
  bday: z.string().optional(),
  hasMembership: z.array(MembershipSchema).default([]),
});

const MepDetailResponseSchema = z.object({
  data: z.array(MepDetailSchema).min(1),
});

/** Type d'un bureau : un type par bâtiment du PE (contactPoint de l'API). */
export type EuOfficeType =
  | 'eu_spinelli_office'
  | 'eu_spaak_office'
  | 'eu_willy_brandt_office'
  | 'eu_louise_weiss_office'
  | 'eu_madariaga_office'
  | 'eu_havel_office'
  | 'eu_churchill_office'
  | 'eu_sophie_scholl_office';

/** Bureau d'un eurodéputé à Bruxelles ou à Strasbourg (contactPoint de l'API). */
export interface EuOffice {
  type: EuOfficeType;
  /** Numéro de bureau tel que publié par le PE (ex. 09E217, T09028). */
  room: string;
  /** Téléphone au format international (ex. +3222845446), null si absent. */
  phone: string | null;
}

export interface MepDetail {
  id: string;
  birthDate: string | null;
  /** Mandat parlementaire pour la législature demandée (la courante par défaut), s'il existe. */
  currentParliamentaryMandate: {
    startDate: string;
    endDate: string | null;
  } | null;
  /** Organisation du parti national actuellement actif (membershipClassification NATIONAL_POLITICAL_GROUP), à résoudre via fetchOrganizationLabel. */
  currentNationalPartyOrgId: string | null;
  currentNationalPartyStartDate: string | null;
  /** Bureaux de Bruxelles et de Strasbourg du mandat en cours (vide si absents). */
  offices: EuOffice[];
}

const SITE_PREFIX = 'http://publications.europa.eu/resource/authority/site/';

/**
 * Bâtiments reconnus dans `contactPoint.hasSite`. Un site non listé est ignoré.
 */
const OFFICE_SITE_TYPES: Readonly<Record<string, EuOfficeType>> = {
  [`${SITE_PREFIX}ASP`]: 'eu_spinelli_office',
  [`${SITE_PREFIX}PHS`]: 'eu_spaak_office',
  [`${SITE_PREFIX}WIB`]: 'eu_willy_brandt_office',
  [`${SITE_PREFIX}LOW`]: 'eu_louise_weiss_office',
  [`${SITE_PREFIX}SDM`]: 'eu_madariaga_office',
  [`${SITE_PREFIX}HAV`]: 'eu_havel_office',
  [`${SITE_PREFIX}WIC`]: 'eu_churchill_office',
  [`${SITE_PREFIX}WIE`]: 'eu_sophie_scholl_office',
};

/**
 * Bureaux saisis à la main pour les eurodéputés dont l'API ne publie aucun
 * contactPoint (Rima Hassan, 256912). Source : fiche officielle
 * https://www.europarl.europa.eu/meps/fr/256912/RIMA_HASSAN/home, consultée le
 * 2026-12-04 (pas de téléphone publié sur cette fiche). Complète l'API par
 * type de bâtiment : un bureau publié par l'API l'emporte sur la saisie.
 */
const MANUAL_OFFICES: Readonly<Record<string, readonly EuOffice[]>> = {
  '256912': [
    { type: 'eu_spinelli_office', room: '07H246', phone: null },
    { type: 'eu_madariaga_office', room: 'G01047', phone: null },
  ],
};

function withManualOffices(id: string, offices: EuOffice[]): EuOffice[] {
  const apiTypes = new Set(offices.map((office) => office.type));
  const manual = (MANUAL_OFFICES[id] ?? []).filter(
    (office) => !apiTypes.has(office.type),
  );
  return [...offices, ...manual];
}

/**
 * Bureaux du mandat : un par bâtiment. Ignore les sites inconnus, les points
 * sans numéro de bureau et les doublons (même bâtiment).
 */
function parseOffices(points: ContactPoint[] | undefined): EuOffice[] {
  const offices: EuOffice[] = [];
  for (const point of points ?? []) {
    const type = point.hasSite ? OFFICE_SITE_TYPES[point.hasSite] : undefined;
    if (!type || !point.officeAddress) continue;
    if (offices.some((office) => office.type === type)) continue;
    const tel = point.hasTelephone?.hasValue ?? '';
    offices.push({
      type,
      room: point.officeAddress,
      phone: tel.startsWith('tel:') ? tel.slice('tel:'.length) : null,
    });
  }
  return offices;
}

/** Vrai si l'appartenance représente la France (ou ne précise aucun pays). */
function representsFrance(
  membership: z.infer<typeof MembershipSchema>,
): boolean {
  if (membership.represents === undefined) return true;
  const countries = Array.isArray(membership.represents)
    ? membership.represents
    : [membership.represents];
  return countries.includes(FRANCE_AUTHORITY_URI);
}

/**
 * Détail d'un eurodéputé : date de naissance, mandat de la législature
 * demandée (la courante par défaut) et parti national sans date de fin. Lève
 * sur erreur HTTP ou réponse vide.
 *
 * Quand la fiche porte plusieurs mandats pour la même législature, celui qui
 * représente la France est préféré.
 */
export async function fetchMepDetail(
  fetchFn: typeof fetch = fetch,
  id: string,
  legislature: number = CURRENT_LEGISLATURE,
): Promise<MepDetail> {
  const response = await fetchFn(jsonLdUrl(`/meps/${id}`));
  if (!response.ok) {
    throw new Error(`Parlement européen /meps/${id} error: ${response.status}`);
  }
  const json = await response.json();
  const parsed = MepDetailResponseSchema.parse(json);
  const mep = parsed.data[0]!;

  const legislatureOrg = `org/ep-${legislature}`;
  const legislatureMandates = mep.hasMembership.filter(
    (membership) =>
      membership.role === ROLE_MEMBER_PARLIAMENT &&
      membership.organization === legislatureOrg,
  );
  const parliamentaryMandate =
    legislatureMandates.find(representsFrance) ?? legislatureMandates[0];

  const nationalParty = mep.hasMembership.find(
    (membership) =>
      membership.membershipClassification === CLASSIFICATION_NATIONAL_PARTY &&
      !membership.memberDuring?.endDate,
  );

  return {
    offices: withManualOffices(
      id,
      parseOffices(parliamentaryMandate?.contactPoint),
    ),
    id: mep.identifier,
    // L'API renvoie parfois "" plutôt que d'omettre le champ : normalisé en
    // null dès la source pour ne jamais insérer une chaîne vide dans une
    // colonne `date` (échec en base sinon).
    birthDate: mep.bday || null,
    currentParliamentaryMandate: parliamentaryMandate?.memberDuring?.startDate
      ? {
          startDate: parliamentaryMandate.memberDuring.startDate,
          endDate: parliamentaryMandate.memberDuring.endDate ?? null,
        }
      : null,
    currentNationalPartyOrgId: nationalParty?.organization ?? null,
    currentNationalPartyStartDate:
      nationalParty?.memberDuring?.startDate ?? null,
  };
}

const OrganizationSchema = z.object({
  id: z.string(),
  label: z.string(),
});

const OrganizationResponseSchema = z.object({
  data: z.array(OrganizationSchema).min(1),
});

/**
 * Résout le libellé d'une organisation (ex. parti national) à partir de son
 * id numérique ("org/6727" -> "6727"). Renvoie null sur erreur HTTP ou
 * réponse inattendue (ne lève pas). Mise en cache côté appelant recommandée :
 * plusieurs élus partagent le même parti.
 */
export async function fetchOrganizationLabel(
  fetchFn: typeof fetch = fetch,
  orgId: string,
): Promise<string | null> {
  const numericId = orgId.replace(/^org\//, '');
  const response = await fetchFn(jsonLdUrl(`/corporate-bodies/${numericId}`));
  if (!response.ok) return null;
  const json = await response.json();
  const parsed = OrganizationResponseSchema.safeParse(json);
  return parsed.success ? parsed.data.data[0]!.label : null;
}
