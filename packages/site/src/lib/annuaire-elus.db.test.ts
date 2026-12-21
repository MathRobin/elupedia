/**
 * Tests de la pagination de l'annuaire contre une base réelle (#572).
 *
 * Ne tourne que si `ANNUAIRE_TEST_DATABASE_URL` est définie. Sans elle, la suite
 * est sautée et un avertissement est écrit sur la sortie (« sautée : pas de
 * ANNUAIRE_TEST_DATABASE_URL »). La CI ne la définit pas : ces tests se lancent
 * à la main, en local, sur la branche Neon de dev :
 * `ANNUAIRE_TEST_DATABASE_URL='<url de la branche de dev>' yarn --cwd packages/site vitest run lib/annuaire-elus.db.test.ts`.
 * Lecture seule ; ne jamais pointer sur la prod.
 *
 * Oracle indépendant : le SQL attendu est écrit ici en clair (filtre et tri),
 * puis comparé à la suite de pages obtenue par curseur (jeton encodé puis
 * décodé comme le fait l'API). Attrape doublons, sauts, mauvais ex-aequo et
 * compteurs faux.
 */
import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '@elupedia/shared';
import { countOfficials, loadOfficialsPage } from './annuaire-elus.js';
import {
  DEFAULT_FILTERS,
  TYPE_FILTER_KEY,
  decodeCursor,
  type Filters,
} from './annuaire-filters.js';

/**
 * Types à case : décochés, ils sont exclus. Un type sans case (charge_de_mission…)
 * passe toujours (règle de l'annuaire statique, conservée).
 */
const KEYED_TYPES = Object.keys(TYPE_FILTER_KEY)
  .map((t) => `'${t}'`)
  .join(', ');

const DB_URL = process.env.ANNUAIRE_TEST_DATABASE_URL;
if (!DB_URL) {
  console.warn(
    "[annuaire-elus.db.test] sautée : ANNUAIRE_TEST_DATABASE_URL absente (voir l'en-tête du fichier).",
  );
}

type Db = ReturnType<typeof createDb>;

/** Élus attendus, oracle SQL en clair : filtre `where` sur les mandats, tri `orderBy`. */
async function expectedIds(
  db: Db,
  where: string,
  orderBy: string,
): Promise<string[]> {
  const result = await db.execute(
    sql.raw(`
    select o.id from officials o
    where exists (select 1 from mandates m
      where m.official_id = o.id and m.erroneous = false
        and m.type not in ('conseiller_municipal', 'adjoint_maire')
        ${where})
    order by ${orderBy}`),
  );
  // Le driver HTTP Neon renvoie `{ rows }` ; les autres drivers, un tableau.
  const list = (Array.isArray(result) ? result : result.rows) as {
    id: string;
  }[];
  return list.map((r) => r.id);
}

/** Toutes les pages, en passant chaque curseur par encodage/décodage comme l'API. */
async function allPagesIds(db: Db, filters: Filters): Promise<string[]> {
  const ids: string[] = [];
  let cursor = null as ReturnType<typeof decodeCursor>;
  for (let guard = 0; guard < 5000; guard++) {
    const page = await loadOfficialsPage(db, filters, cursor);
    ids.push(...page.officials.map((o) => o.id));
    if (!page.nextCursor) break;
    cursor = decodeCursor(page.nextCursor);
    expect(cursor, 'curseur suivant lisible').not.toBeNull();
  }
  return ids;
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
  gouvernement: false,
  mandatActif: true,
};

const SENATOR_WHERE = `and (m.type = 'senateur' or m.type not in (${KEYED_TYPES})) and m.end_date is null`;
const DEPARTMENT_OF_CARD = `(select coalesce(min(m2.department), '') from mandates m2
  where m2.official_id = o.id and m2.erroneous = false
    and m2.type not in ('conseiller_municipal', 'adjoint_maire') and m2.end_date is null)`;

/** Une suite de pages complète peut prendre plusieurs secondes sur la base de dev. */
const SLOW = 180_000;

describe.skipIf(!DB_URL)('annuaire : pagination contre la base (#572)', () => {
  const db = (DB_URL ? createDb(DB_URL) : undefined) as Db;

  it(
    'tri par nom : la suite de pages égale l’oracle (ni doublon, ni saut, ex-aequo par prénom puis id)',
    async () => {
      const want = await expectedIds(
        db,
        SENATOR_WHERE,
        'o.last_name, o.first_name, o.id',
      );
      const got = await allPagesIds(db, { ...SENATORS, sort: 'name' });
      expect(new Set(got).size).toBe(got.length);
      expect(got).toEqual(want);
    },
    SLOW,
  );

  it(
    'tri par département : la suite de pages égale l’oracle (clé = département de la carte)',
    async () => {
      const want = await expectedIds(
        db,
        SENATOR_WHERE,
        `${DEPARTMENT_OF_CARD}, o.last_name, o.first_name, o.id`,
      );
      const got = await allPagesIds(db, { ...SENATORS, sort: 'department' });
      expect(new Set(got).size).toBe(got.length);
      expect(got).toEqual(want);
    },
    SLOW,
  );

  it(
    'compteur : égal au nombre d’élus de la suite de pages',
    async () => {
      const got = await allPagesIds(db, SENATORS);
      expect(await countOfficials(db, SENATORS)).toBe(got.length);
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
