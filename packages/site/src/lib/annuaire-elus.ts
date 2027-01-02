/**
 * Requêtes serveur de l'annuaire des élus (/elus) à l'échelle de 530 000
 * élus (#572). Remplace le chargement de la liste complète au build.
 *
 * Trois requêtes bornées par page, jamais une lecture de la table entière
 * (plafond de 64 MiB par réponse du driver Neon) :
 * 1. page : au plus 31 élus (`PAGE_SIZE` + 1 pour savoir s'il y a une suite),
 *    triés par nom (ou par département), pagination keyset par curseur, sans
 *    OFFSET ;
 * 2. mandats des seuls élus de la page, avec les mêmes conditions de mandat ;
 * 3. total des élus filtrés (un seul scalaire).
 * Les compteurs par type, les groupes et les départements sont agrégés une
 * fois par heure et par instance (`FACET_TTL_MS`), pas à chaque page.
 *
 * Règles reprises de l'annuaire statique (ne pas changer sans revoir les
 * tests) :
 * - un élu est retenu si l'un de ses mandats passe tous les filtres de mandat
 *   (type, département, groupe, mandat en cours) ; la recherche `q` porte sur
 *   l'élu, pas sur le mandat (voir `matchingOfficialSql`) ;
 * - la carte liste ensuite les mandats visibles de l'élu (en cours seulement
 *   si « Mandat en cours uniquement ») ; le regroupement par type est
 *   `groupMandatesByOfficial` (lib/officials-directory.ts) ;
 * - recherche `q` (#583, décision de Mathieu) : préfixe sur le nom, « nom
 *   prénom » ou « prénom nom », sans casse ni diacritiques, avec la même
 *   normalisation et les mêmes index que la recherche d'accueil (#571,
 *   migration 0057). Ne cherche plus dans la circonscription ni dans le
 *   département (les filtres de département couvrent ce besoin). Saisie de
 *   moins de 3 caractères : filtre ignoré (`effectiveSearch`).
 *
 * Écarts assumés avec l'annuaire statique :
 * - `tri=department` : le département de la carte est le plus petit
 *   département de ses mandats visibles (SQL `min`), et non le premier mandat
 *   par priorité de type ;
 * - `page=N` n'existe plus : pagination par curseur (`apres`), suivant/précédent.
 *
 * Garde #573 retirée en #562 : aucun filtre de visibilité sur `mandates`.
 *
 * Indexabilité (#728) : la liste par défaut (aucune recherche, aucune case de
 * type décochée, pas de département, groupe ni photo : `isDefaultListing`) ne
 * montre que les fiches indexables (`indexableOfficialSql`, lib/indexability.ts).
 * Chaque élu porte `indexable` (lu en SQL, aussi sur les autres vues) : le JSON-LD
 * de la page ne liste que les fiches indexables. Une recherche par nom ou un
 * filtre renvoie toutes les fiches, `noindex` comprises, comme avant #728.
 * Le total de la liste par défaut est donc celui des fiches indexables (cache
 * CDN de la page : 5 min). Seul le total de la liste par défaut est mis en cache
 * (une heure par instance, `countListedOfficials`).
 * Presse (#728) : le total de la liste par défaut lit la presse en forme `set`
 * (liste d'élus à mention lue une fois : 3,5 s contre 13 s en `probe` sur dev).
 * Les pages restent en `probe` (sonde par fiche, condition évaluée sur les seules
 * lignes renvoyées) : le même coût ne s'y applique pas, et le total ne sert qu'une fois.
 *
 * Index : `officials_search_*_idx` (0057) pour `q` ; l'index de tri
 * `officials_name_order_idx` (0058, `officials(last_name, first_name, id)`) pour
 * le tri par défaut ; migration validée par Mathieu le 21/12/2026, appliquée en
 * production par la CI au merge (voir docs/INGEST.md).
 *
 * Appelants : `pages/elus/index.astro` (SSR), `pages/api/annuaire-elus.ts`.
 * Tests : lib/annuaire-filters.test.ts (pur) ; e2e `packages/e2e` (annuaire).
 */
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import { mandates, officialSearchKeySql, officials } from '@elupedia/shared';
import { getDb } from './db.js';
import { SEARCH_MAX_LENGTH } from './search-constants.js';
import { normalizeSearchQuery, prefixPattern } from './search-elus.js';
import { indexableOfficialSql, type PressProbe } from './indexability.js';
import {
  groupMandatesByOfficial,
  type OfficialMandateRow,
} from './officials-directory.js';
import {
  DEFAULT_FILTERS,
  PAGE_SIZE,
  TYPE_FILTER_KEY,
  decodeCursor,
  encodeCursor,
  excludedMandateTypes,
  effectiveSearch,
  isAnyMandateTypeUnchecked,
  parseAnnuaireParams,
  type AnnuaireCursor,
  type AnnuaireOfficial,
  type AnnuairePayload,
  type Filters,
  type MandateTypeFilterKey,
} from './annuaire-filters.js';

/** Durée de vie des agrégats (compteurs, groupes, départements) par instance. */
export const FACET_TTL_MS = 60 * 60 * 1000;

type Db = ReturnType<typeof getDb>;

/** Expression SQL de la civilité (accord féminin des libellés), comme la page statique. */
export const CIVILITY_SQL = sql<string>`COALESCE("officials"."full"->'acteur'->'etatCivil'->'ident'->>'civ', "officials"."full"->>'Qualite')`;

/** Condition d'un mandat visible (erreurs, mandat en cours), sans filtre de recherche. */
function visibleMandateSql(mandatActif: boolean): SQL {
  const conditions: SQL[] = [eq(mandates.erroneous, false)];
  if (mandatActif) conditions.push(isNull(mandates.endDate));
  return and(...conditions) as SQL;
}

/**
 * Sous-requête du département de carte : plus petit département des mandats
 * visibles de chaque élu, calculée une fois (GROUP BY), puis jointe. Une
 * sous-requête corrélée par élu coûtait environ 4 s sur 72 000 élus (mesure
 * sur dev, docs/KNOWN-ISSUES.md) ; la jointure prend environ 0,4 s.
 */
function departmentSubquery(db: Db, mandatActif: boolean) {
  return db
    .select({
      officialId: mandates.officialId,
      department: sql<string>`min(${mandates.department})`.as('department'),
    })
    .from(mandates)
    .where(visibleMandateSql(mandatActif))
    .groupBy(mandates.officialId)
    .as('dep');
}

/**
 * Condition sur un mandat (table `mandates` non aliasée, corrélée à
 * `officials`) : tous les filtres de mandat réunis.
 */
export function mandateMatchSql(filters: Filters): SQL {
  const conditions: SQL[] = [eq(mandates.erroneous, false)];
  const excluded = excludedMandateTypes(filters);
  if (excluded.length > 0) conditions.push(notInArray(mandates.type, excluded));
  if (filters.mandatActif) conditions.push(isNull(mandates.endDate));
  if (filters.department)
    conditions.push(eq(mandates.department, filters.department));
  if (filters.group)
    conditions.push(eq(mandates.politicalGroup, filters.group));
  return and(...conditions) as SQL;
}

/**
 * Recherche `q` sur le nom de l'élu (#583) : préfixe sur « nom prénom » ou
 * « prénom nom », mêmes expressions que les index 0057 (lib/search-elus.ts).
 * Vide si la saisie est trop courte : pas de condition.
 */
export function nameSearchSql(search: string): SQL | undefined {
  const normalized = normalizeSearchQuery(
    effectiveSearch(search).slice(0, SEARCH_MAX_LENGTH),
  );
  if (!normalized) return undefined;
  const pattern = prefixPattern(normalized);
  const lastFirst = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    true,
  );
  const firstLast = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    false,
  );
  return sql`(${lastFirst} like ${pattern} or ${firstLast} like ${pattern})`;
}

/** Conditions sur l'élu (hors mandats) : photo. */
function officialConditions(filters: Filters): SQL[] {
  const out: SQL[] = [];
  const photo = sql`coalesce("officials"."s3_photo_url", "officials"."photo_url")`;
  if (filters.photoFilter === 'with') out.push(sql`${photo} is not null`);
  if (filters.photoFilter === 'without') out.push(sql`${photo} is null`);
  return out;
}

/**
 * Élu retenu : au moins un mandat passe les filtres de mandat, et les filtres
 * d'élu (photo, recherche par nom) aussi.
 */
function matchingOfficialSql(filters: Filters): SQL {
  const name = nameSearchSql(filters.search);
  return and(
    sql`exists (select 1 from "mandates" where "mandates"."official_id" = "officials"."id" and ${mandateMatchSql(filters)})`,
    ...officialConditions(filters),
    name,
  ) as SQL;
}

/**
 * Liste par défaut (#728) : aucune recherche, aucune case de type décochée, pas
 * de département, de groupe ni de photo. Seule cette vue masque les fiches non
 * indexables ; `mandatActif` et le tri ne la changent pas.
 */
export function isDefaultListing(filters: Filters): boolean {
  return (
    nameSearchSql(filters.search) === undefined &&
    !isAnyMandateTypeUnchecked(filters) &&
    filters.department === '' &&
    filters.group === '' &&
    filters.photoFilter === ''
  );
}

/**
 * Condition de la liste par défaut : seulement les fiches indexables (#728), sinon
 * rien (recherche, filtre : aucune condition d'indexabilité, `noindex` compris).
 * `press` : forme de la condition presse (`set` pour le total, `probe` pour les pages).
 */
export function indexableOnlySql(
  filters: Filters,
  press: PressProbe = 'probe',
): SQL | undefined {
  return isDefaultListing(filters)
    ? indexableOfficialSql(sql`${officials.id}`, press)
    : undefined;
}

/** Condition keyset : élus strictement après le curseur, dans l'ordre de tri. */
function afterCursorSql(
  byDepartment: boolean,
  departmentExpr: SQL<string>,
  cursor: AnnuaireCursor,
): SQL {
  if (byDepartment) {
    return sql`(${departmentExpr}, "officials"."last_name", "officials"."first_name", "officials"."id") > (${cursor.department ?? ''}, ${cursor.lastName}, ${cursor.firstName}, ${cursor.id}::uuid)`;
  }
  return sql`("officials"."last_name", "officials"."first_name", "officials"."id") > (${cursor.lastName}, ${cursor.firstName}, ${cursor.id}::uuid)`;
}

/** Une page d'élus (au plus `PAGE_SIZE`), avec le curseur de la suite. */
export type OfficialsPage = {
  officials: AnnuaireOfficial[];
  nextCursor: string | null;
};

/**
 * Page d'élus. Les mandats des élus de la page sont lus à part, bornés par
 * les identifiants de la page.
 */
export async function loadOfficialsPage(
  db: Db,
  filters: Filters,
  cursor: AnnuaireCursor | null,
): Promise<OfficialsPage> {
  const byDepartment = filters.sort === 'department';
  const dep = byDepartment ? departmentSubquery(db, filters.mandatActif) : null;
  const departmentExpr = sql<string>`coalesce(${dep?.department ?? sql`''`}, '')`;
  const where = and(
    matchingOfficialSql(filters),
    indexableOnlySql(filters),
    cursor ? afterCursorSql(byDepartment, departmentExpr, cursor) : undefined,
  );
  const base = db
    .select({
      id: officials.id,
      slug: officials.slug,
      firstName: officials.firstName,
      lastName: officials.lastName,
      photoUrl: officials.photoUrl,
      s3PhotoUrl: officials.s3PhotoUrl,
      civ: CIVILITY_SQL,
      indexable: sql<boolean>`${indexableOfficialSql(sql`${officials.id}`)}`.as(
        'indexable',
      ),
      ...(dep ? { department: departmentExpr.as('department') } : {}),
    })
    .from(officials);
  const joined = dep
    ? base.leftJoin(dep, eq(dep.officialId, officials.id))
    : base;
  const ordered = byDepartment
    ? joined
        .where(where)
        .orderBy(
          asc(departmentExpr),
          asc(officials.lastName),
          asc(officials.firstName),
          asc(officials.id),
        )
    : joined
        .where(where)
        .orderBy(
          asc(officials.lastName),
          asc(officials.firstName),
          asc(officials.id),
        );
  const rows = await ordered.limit(PAGE_SIZE + 1);

  const hasMore = rows.length > PAGE_SIZE;
  const pageRows = rows.slice(0, PAGE_SIZE);
  if (pageRows.length === 0) return { officials: [], nextCursor: null };

  const ids = pageRows.map((r) => r.id);
  const mandateConditions: SQL[] = [
    inArray(mandates.officialId, ids),
    eq(mandates.erroneous, false),
  ];
  if (filters.mandatActif) mandateConditions.push(isNull(mandates.endDate));
  const mandateRows = await db
    .select({
      id: officials.id,
      slug: officials.slug,
      firstName: officials.firstName,
      lastName: officials.lastName,
      photoUrl: officials.photoUrl,
      s3PhotoUrl: officials.s3PhotoUrl,
      civ: CIVILITY_SQL,
      mandateType: mandates.type,
      district: mandates.district,
      department: mandates.department,
      politicalGroup: mandates.politicalGroup,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .where(and(...mandateConditions));

  const rowsForGrouping: OfficialMandateRow[] = mandateRows.map((r) => ({
    id: r.id,
    slug: r.slug,
    firstName: r.firstName,
    lastName: r.lastName,
    photoUrl: r.s3PhotoUrl ?? r.photoUrl,
    isFemale: r.civ === 'Mme',
    mandateType: r.mandateType,
    district: r.district,
    department: r.department,
    politicalGroup: r.politicalGroup,
    startDate: r.startDate ? String(r.startDate) : null,
    endDate: r.endDate ? String(r.endDate) : null,
  }));
  const grouped = new Map(
    groupMandatesByOfficial(rowsForGrouping).map((o) => [o.id, o]),
  );
  // L'ordre de la page (tri SQL) fixe l'ordre des cartes.
  const pageOfficials = pageRows.flatMap((r) => {
    const found = grouped.get(r.id);
    return found ? [{ ...found, indexable: Boolean(r.indexable) }] : [];
  });

  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor({
          ...(byDepartment ? { department: last.department ?? '' } : {}),
          lastName: last.lastName,
          firstName: last.firstName,
          id: last.id,
        })
      : null;
  return { officials: pageOfficials, nextCursor };
}

/** Clause du total : filtres, plus l'indexabilité de la liste par défaut (presse en `set`). */
export function countWhereSql(filters: Filters): SQL | undefined {
  return and(matchingOfficialSql(filters), indexableOnlySql(filters, 'set'));
}

/**
 * Nombre d'élus qui passent les filtres (toutes pages). Un scalaire. Liste par
 * défaut : presse en forme `set` (3,5 s contre 13 s en `probe` sur dev, #728).
 * Les pages ne changent pas (`indexableOnlySql`, forme `probe`).
 */
export async function countOfficials(
  db: Db,
  filters: Filters,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(officials)
    .where(countWhereSql(filters));
  return row?.n ?? 0;
}

type Facets = {
  counts: Record<MandateTypeFilterKey, number>;
  groups: string[];
  departments: string[];
};

const facetCache = new Map<string, { at: number; value: Facets }>();

/**
 * Total de la liste par défaut (#728), mis en cache par instance pendant
 * `FACET_TTL_MS` : le compte des fiches indexables relit tous les élus avec
 * leurs exceptions (environ 5 s sur la base de dev, contre 1 s sans). Une
 * fiche qui entre ou sort de l'indexable apparaît donc dans le total au plus
 * une heure plus tard ; la liste, elle, est lue à chaque requête.
 */
const defaultTotalCache = new Map<string, { at: number; value: number }>();

/** Total des élus de la liste, avec le cache de la liste par défaut (#728). */
export async function countListedOfficials(
  db: Db,
  filters: Filters,
): Promise<number> {
  if (!isDefaultListing(filters)) return countOfficials(db, filters);
  const key = filters.mandatActif ? 'actif' : 'tous';
  const cached = defaultTotalCache.get(key);
  if (cached && Date.now() - cached.at < FACET_TTL_MS) return cached.value;
  const value = await countOfficials(db, filters);
  defaultTotalCache.set(key, { at: Date.now(), value });
  return value;
}

/** Agrégats partagés, mis en cache par instance (`FACET_TTL_MS`). */
export async function loadFacets(
  db: Db,
  mandatActif: boolean,
): Promise<Facets> {
  const key = mandatActif ? 'actif' : 'tous';
  const cached = facetCache.get(key);
  if (cached && Date.now() - cached.at < FACET_TTL_MS) return cached.value;

  const activeOnly = mandatActif ? isNull(mandates.endDate) : undefined;
  const base = and(eq(mandates.erroneous, false), activeOnly);
  // Un élu compte une fois par case : count(distinct officialId) filtré par type.
  const selection: Record<string, SQL<number>> = {};
  for (const key of FILTER_KEYS) {
    const types = typesOfKey(key);
    selection[key] =
      sql<number>`count(distinct ${mandates.officialId}) filter (where ${mandates.type} in (${sql.join(
        types.map((t) => sql`${t}`),
        sql`, `,
      )}))::int`;
  }
  const [countRow] = await db.select(selection).from(mandates).where(base);

  const groupRows = await db
    .selectDistinct({ value: mandates.politicalGroup })
    .from(mandates)
    .where(and(base, isNotNull(mandates.politicalGroup)));
  const departmentRows = await db
    .selectDistinct({ value: mandates.department })
    .from(mandates)
    .where(and(base, isNotNull(mandates.department)));

  const counts = zeroCounts();
  for (const key of FILTER_KEYS) {
    counts[key] = Number(
      (countRow as Record<string, number> | undefined)?.[key] ?? 0,
    );
  }
  const value: Facets = {
    counts,
    groups: groupRows
      .map((r) => r.value)
      .filter((v): v is string => !!v)
      .sort((a, b) => a.localeCompare(b, 'fr')),
    departments: departmentRows
      .map((r) => r.value)
      .filter((v): v is string => !!v)
      .sort((a, b) => a.localeCompare(b, 'fr')),
  };
  facetCache.set(key, { at: Date.now(), value });
  return value;
}

/** Toutes les clés de case, dans l'ordre de `MandateTypeFilterKey`. */
const FILTER_KEYS: MandateTypeFilterKey[] = [
  'depute',
  'senateur',
  'maire',
  'eurodepute',
  'conseillerDepartemental',
  'conseillerRegional',
  'conseillerArrondissement',
  'membreAssembleeStatutParticulier',
  'conseillerFrancaisEtranger',
  'membreAfe',
  'conseillerCommunautaire',
  'adjointMaire',
  'conseillerMunicipal',
  'gouvernement',
];

/** Types de mandat commandés par une case. */
function typesOfKey(key: MandateTypeFilterKey): string[] {
  return Object.keys(TYPE_FILTER_KEY).filter((t) => TYPE_FILTER_KEY[t] === key);
}

function zeroCounts(): Record<MandateTypeFilterKey, number> {
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, 0])) as Record<
    MandateTypeFilterKey,
    number
  >;
}

/**
 * Charge la réponse complète de l'annuaire pour une query string. Le curseur
 * n'est accepté que s'il correspond au tri demandé.
 */
export async function loadAnnuairePayload(
  params: URLSearchParams,
  db: Db = getDb(),
): Promise<AnnuairePayload> {
  const filters: Filters = {
    ...DEFAULT_FILTERS,
    ...parseAnnuaireParams(params),
  };
  const cursor = decodeCursor(params.get('apres'));
  const usable =
    cursor &&
    (filters.sort === 'department') === (cursor.department !== undefined)
      ? cursor
      : null;
  const [page, total, facets] = await Promise.all([
    loadOfficialsPage(db, filters, usable),
    countListedOfficials(db, filters),
    loadFacets(db, filters.mandatActif),
  ]);
  return {
    officials: page.officials,
    total,
    counts: facets.counts,
    groups: facets.groups,
    departments: facets.departments,
    nextCursor: page.nextCursor,
  };
}
