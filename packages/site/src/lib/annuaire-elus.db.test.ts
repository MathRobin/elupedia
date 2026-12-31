/**
 * Tests de la pagination de l'annuaire contre une base réelle (#572).
 *
 * Ne tourne que si `ANNUAIRE_TEST_DATABASE_URL` est définie. Sans elle, la suite
 * est sautée et un avertissement est écrit sur la sortie (« sautée : pas de
 * ANNUAIRE_TEST_DATABASE_URL »). La CI ne la définit pas : ces tests se lancent
 * à la main, en local, sur la branche Neon de dev :
 * `ANNUAIRE_TEST_DATABASE_URL='<url de la branche de dev>' yarn --cwd packages/site vitest run lib/annuaire-elus.db.test.ts`.
 * Lecture seule ; ne jamais pointer sur la prod. Le test « liste par défaut »
 * (#728) vérifie qu'aucune fiche non indexable (oracle en clair) n'apparaît dans
 * les premières pages de la liste par défaut.
 *
 * Oracle indépendant : le SQL attendu est écrit ici en clair (filtre et tri),
 * puis comparé à la suite de pages obtenue par curseur (jeton encodé puis
 * décodé comme le fait l'API). Attrape doublons, sauts, mauvais ex-aequo et
 * compteurs faux.
 *
 * Parcours borné (#584, revue) : les premières pages de chaque tri, plus des
 * sauts profonds par curseur (au milieu et près de la fin de la liste des
 * conseillers municipaux). Un parcours complet dépasse le délai sur la base de dev.
 */
import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@elupedia/shared';
import { countOfficials, loadOfficialsPage } from './annuaire-elus.js';
import {
  DEFAULT_FILTERS,
  PAGE_SIZE,
  decodeCursor,
  type Filters,
} from './annuaire-filters.js';

const DB_URL = process.env.ANNUAIRE_TEST_DATABASE_URL;
if (!DB_URL) {
  console.warn(
    "[annuaire-elus.db.test] sautée : ANNUAIRE_TEST_DATABASE_URL absente (voir l'en-tête du fichier).",
  );
}

type Db = ReturnType<typeof createDb>;
const db = (DB_URL ? createDb(DB_URL) : undefined) as Db;

/** Élus attendus, oracle SQL en clair : filtre `where` sur les mandats, tri `orderBy`,
 * fenêtre `suffix` (ex. `limit 200`, `limit 30 offset 1000`). */
async function expectedIds(
  db: Db,
  where: string,
  orderBy: string,
  suffix = '',
): Promise<string[]> {
  const result = await db.execute(
    sql.raw(`
    select o.id from officials o
    where exists (select 1 from mandates m
      where m.official_id = o.id and m.erroneous = false
        ${where})
    order by ${orderBy} ${suffix}`),
  );
  // Le driver HTTP Neon renvoie `{ rows }` ; les autres drivers, un tableau.
  const list = (Array.isArray(result) ? result : result.rows) as {
    id: string;
  }[];
  return list.map((r) => r.id);
}

/**
 * Premières pages seulement (`pages` appels, curseur encodé puis décodé comme
 * l'API). Un parcours complet de la liste est trop lent sur la base de dev.
 */
async function firstPagesIds(
  db: Db,
  filters: Filters,
  pages: number,
): Promise<string[]> {
  const ids: string[] = [];
  let cursor = null as ReturnType<typeof decodeCursor>;
  for (let i = 0; i < pages; i++) {
    const page = await loadOfficialsPage(db, filters, cursor);
    ids.push(...page.officials.map((o) => o.id));
    if (!page.nextCursor) break;
    cursor = decodeCursor(page.nextCursor);
    expect(cursor, 'curseur suivant lisible').not.toBeNull();
  }
  return ids;
}

/**
 * Saut profond : le curseur est construit depuis l'élu situé juste avant
 * `offset` dans l'oracle, puis une page est lue à partir de ce curseur. La page
 * doit être exactement la tranche de l'oracle à `offset`.
 */
async function deepPageMatchesOracle(
  db: Db,
  filters: Filters,
  where: string,
  orderBy: string,
  withDepartment: boolean,
  offset: number,
): Promise<{ got: string[]; want: string[] }> {
  const anchorRows = (await db.execute(
    sql.raw(`
    select o.id, o.last_name as "lastName", o.first_name as "firstName",
      ${DEPARTMENT_OF_CARD} as department
    from officials o
    where exists (select 1 from mandates m
      where m.official_id = o.id and m.erroneous = false ${where})
    order by ${orderBy} limit 1 offset ${offset - 1}`),
  )) as unknown;
  const rows = (
    Array.isArray(anchorRows)
      ? anchorRows
      : (anchorRows as { rows: unknown[] }).rows
  ) as {
    id: string;
    lastName: string;
    firstName: string;
    department: string;
  }[];
  const anchor = rows[0];
  expect(anchor, `élu à la position ${offset - 1}`).toBeDefined();
  const cursor = {
    id: anchor.id,
    lastName: anchor.lastName,
    firstName: anchor.firstName,
    ...(withDepartment ? { department: anchor.department } : {}),
  };
  const page = await loadOfficialsPage(db, filters, cursor);
  const got = page.officials.map((o) => o.id);
  const want = await expectedIds(
    db,
    where,
    orderBy,
    `limit ${got.length} offset ${offset}`,
  );
  return { got, want };
}

/** Sénateurs en cours : quelques centaines d'élus. */
const SENATORS: Filters = {
  ...DEFAULT_FILTERS,
  depute: false,
  maire: false,
  eurodepute: false,
  conseillerDepartemental: false,
  conseillerRegional: false,
  conseillerArrondissement: false,
  membreAssembleeStatutParticulier: false,
  conseillerFrancaisEtranger: false,
  membreAfe: false,
  conseillerCommunautaire: false,
  adjointMaire: false,
  conseillerMunicipal: false,
  gouvernement: false,
  mandatActif: true,
};

/** Conseillers municipaux en cours (≈ 509 000 élus) : grand jeu pour les sauts profonds. */
const CONSEILLERS: Filters = {
  ...SENATORS,
  senateur: false,
  conseillerMunicipal: true,
};

const SENATOR_WHERE = `and m.type = 'senateur' and m.end_date is null`;
const CONSEILLER_WHERE = `and m.type = 'conseiller_municipal' and m.end_date is null`;
const DEPARTMENT_OF_CARD = `(select coalesce(min(m2.department), '') from mandates m2
  where m2.official_id = o.id and m2.erroneous = false
    and m2.end_date is null)`;

/** Chaque test reste sous 60 s sur la base de dev (#572, revue). */
const SLOW = 60_000;
/** Pages lues depuis le début de chaque tri. */
const PREFIX_PAGES = 5;

describe.skipIf(!DB_URL)(
  'annuaire : liste par défaut et indexabilité (#728)',
  () => {
    it(
      'liste par défaut : aucune fiche non indexable (oracle en clair)',
      async () => {
        const got = await firstPagesIds(db, DEFAULT_FILTERS, 2);
        expect(got.length).toBeGreaterThan(0);
        // Oracle : une fiche avec un mandat public, tous d'un type non indexable seul,
        // et sans HATVP, parrainage ni presse, est non indexable.
        const rows = await db.execute(
          sql.raw(`
        select o.id from officials o
        where o.id in (${got.map((id) => `'${id}'`).join(', ')})
          and exists (select 1 from mandates m where m.official_id = o.id and m.erroneous = false)
          and not exists (select 1 from mandates m where m.official_id = o.id
            and m.erroneous = false
            and m.type not in ('conseiller_municipal', 'adjoint_maire', 'conseiller_communautaire', 'conseiller_arrondissement'))
          and o.id not in (select official_id from interests)
          and o.id not in (select official_id from declaration_snapshots)
          and o.id not in (select official_id from sponsorships where official_id is not null)
          and not exists (select 1 from press_mentions p where p.official_id = o.id)`),
        );
        const list = (Array.isArray(rows) ? rows : rows.rows) as {
          id: string;
        }[];
        expect(list).toEqual([]);
      },
      SLOW,
    );
  },
);

describe.skipIf(!DB_URL)('annuaire : pagination contre la base (#572)', () => {
  const NAME_ORDER = 'o.last_name, o.first_name, o.id';
  const DEPARTMENT_ORDER = `${DEPARTMENT_OF_CARD}, o.last_name, o.first_name, o.id`;

  it(
    'tri par nom : les premières pages égalent l’oracle (sans doublon)',
    async () => {
      const got = await firstPagesIds(
        db,
        { ...SENATORS, sort: 'name' },
        PREFIX_PAGES,
      );
      const want = await expectedIds(
        db,
        SENATOR_WHERE,
        NAME_ORDER,
        `limit ${got.length}`,
      );
      expect(got.length).toBe(
        Math.min(await countOfficials(db, SENATORS), PAGE_SIZE * PREFIX_PAGES),
      );
      expect(new Set(got).size).toBe(got.length);
      expect(got).toEqual(want);
    },
    SLOW,
  );

  it(
    'tri par département : les premières pages égalent l’oracle (sans doublon)',
    async () => {
      const got = await firstPagesIds(
        db,
        { ...SENATORS, sort: 'department' },
        PREFIX_PAGES,
      );
      const want = await expectedIds(
        db,
        SENATOR_WHERE,
        DEPARTMENT_ORDER,
        `limit ${got.length}`,
      );
      expect(got.length).toBe(
        Math.min(await countOfficials(db, SENATORS), PAGE_SIZE * PREFIX_PAGES),
      );
      expect(new Set(got).size).toBe(got.length);
      expect(got).toEqual(want);
    },
    SLOW,
  );

  it(
    'saut profond par curseur (tri par nom) : la page égale la tranche de l’oracle',
    async () => {
      const total = await countOfficials(db, CONSEILLERS);
      for (const offset of [Math.floor(total / 2), total - 40]) {
        const { got, want } = await deepPageMatchesOracle(
          db,
          { ...CONSEILLERS, sort: 'name' },
          CONSEILLER_WHERE,
          NAME_ORDER,
          false,
          offset,
        );
        expect(got.length).toBe(Math.min(PAGE_SIZE, total - offset));
        expect(got).toEqual(want);
      }
    },
    SLOW,
  );

  it(
    'saut profond par curseur (tri par département) : la page égale la tranche de l’oracle',
    async () => {
      const total = await countOfficials(db, CONSEILLERS);
      const offset = Math.floor(total / 2);
      const { got, want } = await deepPageMatchesOracle(
        db,
        { ...CONSEILLERS, sort: 'department' },
        CONSEILLER_WHERE,
        DEPARTMENT_ORDER,
        true,
        offset,
      );
      expect(got.length).toBe(Math.min(PAGE_SIZE, total - offset));
      expect(got).toEqual(want);
    },
    SLOW,
  );

  it(
    'compteur : égal à l’oracle (sénateurs en cours)',
    async () => {
      const want = await expectedIds(db, SENATOR_WHERE, NAME_ORDER);
      expect(await countOfficials(db, SENATORS)).toBe(want.length);
    },
    SLOW,
  );

  it(
    'recherche par préfixe du nom (#583) : égale à l’oracle (sénateurs en cours)',
    async () => {
      // Oracle en clair, sans les expressions normalisées : ASCII uniquement
      // (« mar » ne contient ni accent ni tiret).
      const result = await db.execute(
        sql.raw(`
        select o.id from officials o
        where exists (select 1 from mandates m
          where m.official_id = o.id and m.erroneous = false
            ${SENATOR_WHERE})
          and (lower(o.last_name || ' ' || o.first_name) like 'mar%'
            or lower(o.first_name || ' ' || o.last_name) like 'mar%')`),
      );
      const list = (Array.isArray(result) ? result : result.rows) as unknown[];
      expect(await countOfficials(db, { ...SENATORS, search: 'mar' })).toBe(
        list.length,
      );
    },
    SLOW,
  );

  it(
    'recherche : moins de 3 caractères ignorée, 3 et plus filtre',
    async () => {
      const full = await countOfficials(db, SENATORS);
      expect(await countOfficials(db, { ...SENATORS, search: 'ab' })).toBe(
        full,
      );
      expect(await countOfficials(db, { ...SENATORS, search: 'zzzqqq' })).toBe(
        0,
      );
    },
    SLOW,
  );

  it(
    'un échec de base remonte à l’appelant (l’API répond alors 500)',
    async () => {
      const broken = createDb('postgresql://invalid:invalid@127.0.0.1:1/none');
      await expect(countOfficials(broken, SENATORS)).rejects.toThrow();
    },
    SLOW,
  );
});
