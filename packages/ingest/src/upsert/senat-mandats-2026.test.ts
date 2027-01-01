/**
 * Tests de upsertSenatMandats2026 (#609) : rattachement sur clé nom + prénom
 * sans date de naissance. Base simulée en mémoire (pas de réseau, pas de
 * base) ; noms fictifs.
 */
import { describe, it, expect, vi } from 'vitest';
import type { SenatorialResultDepartement } from '../sources/senat-resultats-2026.js';
import { logger } from '../logger.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Conditions réduites à des objets inspectables par la base simulée.
vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    // Drizzle ne porte que le nom SQL (snake_case) : on le ramène au nom de
    // propriété des lignes simulées (camelCase), sinon les conditions sur
    // official_id ou end_date ne s'appliquent jamais.
    eq: (col: { name: string }, value: unknown) => ({
      kind: 'eq',
      col: toCamel(col.name),
      value,
    }),
    isNull: (col: { name: string }) => ({
      kind: 'isNull',
      col: toCamel(col.name),
    }),
    and: (...conds: unknown[]) => ({ kind: 'and', conds }),
  };
});

const toCamel = (name: string) =>
  name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

type Cond =
  | { kind: 'eq'; col: string; value: unknown }
  | { kind: 'isNull'; col: string }
  | { kind: 'and'; conds: Cond[] };

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
const tableName = (table: unknown): string =>
  (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

function matches(
  row: Record<string, unknown>,
  cond: Cond | undefined,
): boolean {
  if (!cond) return true;
  if (cond.kind === 'and') return cond.conds.every((c) => matches(row, c));
  if (cond.kind === 'eq') return row[cond.col] === cond.value;
  return row[cond.col] === null || row[cond.col] === undefined;
}

type Row = Record<string, unknown>;

/** Base simulée : lectures filtrées, insertions et mises à jour journalisées. */
function createFakeDb(fixture: { officials: Row[]; mandates: Row[] }) {
  const state = {
    officials: fixture.officials.map((r) => ({ ...r })),
    mandates: fixture.mandates.map((r) => ({ ...r })),
    insertedOfficials: [] as Row[],
    insertedMandates: [] as Row[],
    updatedMandateIds: [] as string[],
  };
  let seq = 0;

  const rowsQuery = (rows: Row[]) =>
    Object.assign(Promise.resolve(rows), {
      where: (cond?: Cond) =>
        rowsQuery(rows.filter((row) => matches(row, cond))),
      returning: () => Promise.resolve(rows),
    });
  const tableRows = (name: string) =>
    name === 'officials'
      ? state.officials
      : name === 'mandates'
        ? state.mandates
        : [];

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const name = tableName(table);
        if (name === 'official_slug_redirects') return rowsQuery([]);
        return rowsQuery(tableRows(name));
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Row) => {
        const name = tableName(table);
        const row = { id: `new-${++seq}`, ...values };
        tableRows(name).push(row);
        if (name === 'officials') state.insertedOfficials.push(row);
        if (name === 'mandates') state.insertedMandates.push(row);
        return { returning: () => Promise.resolve([row]) };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Row) => ({
        where: (cond?: Cond) => {
          const hit = tableRows(tableName(table)).filter((row) =>
            matches(row, cond),
          );
          for (const row of hit) {
            Object.assign(row, values);
            state.updatedMandateIds.push(String(row.id));
          }
          return rowsQuery(hit);
        },
      }),
    }),
    batch: (queries: Promise<unknown>[]) => Promise.all(queries),
  };
  return { db, state };
}

function dept(
  code: string,
  name: string,
  elus: { nom: string; prenom: string; sortant?: boolean }[],
): SenatorialResultDepartement {
  return {
    electionYear: '2026',
    departementCode: code,
    departementName: name,
    scrutinType: 'majoritaire',
    electionDate: '2026-09-27',
    siegesAPourvoir: elus.length,
    electeursSenatoriaux: null,
    elus: elus.map((e) => ({
      ...e,
      nuance: null,
      sortant: e.sortant ?? false,
    })),
    rounds: [],
  };
}

const official = (
  id: string,
  prenom: string,
  nom: string,
  extra: Row = {},
): Row => ({
  id,
  firstName: prenom,
  lastName: nom,
  slug: `${prenom}-${nom}-${id}`.toLowerCase(),
  anId: null,
  senatId: null,
  ...extra,
});

const senateurMandate = (
  id: string,
  officialId: string,
  department: string,
  startDate: string,
): Row => ({
  id,
  officialId,
  type: 'senateur',
  department,
  startDate,
  endDate: null,
});

async function run(
  fixture: { officials: Row[]; mandates: Row[] },
  departements: SenatorialResultDepartement[],
) {
  const { upsertSenatMandats2026 } = await import('./senat-mandats-2026.js');
  const fake = createFakeDb(fixture);
  const summary = await upsertSenatMandats2026(
    fake.db as unknown as Parameters<typeof upsertSenatMandats2026>[0],
    departements,
  );
  return { summary, state: fake.state };
}

describe('upsertSenatMandats2026 : rattachement sans date de naissance (#609)', () => {
  it("ne rattache pas un élu à l'unique fiche de même nom et prénom : la source n'a pas de date de naissance (#762)", async () => {
    const { summary, state } = await run(
      { officials: [official('o1', 'Jean', 'Exemple')], mandates: [] },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(summary.unverified).toBe(1);
    expect(summary.officialsCreated).toBe(0);
    expect(state.insertedMandates).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('date de naissance'),
    );
  });

  it('refuse le rattachement quand deux fiches portent la même clé, même avec matricule Sénat', async () => {
    const { summary, state } = await run(
      {
        officials: [
          official('o1', 'Jean', 'Exemple'),
          official('o2', 'Jean', 'Exemple', { senatId: 'S-42' }),
        ],
        mandates: [],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(state.insertedMandates).toHaveLength(0);
    expect(state.insertedOfficials).toHaveLength(0);
    expect(summary.ambiguous).toBe(1);
    expect(summary.ambiguousElus).toEqual([
      { nom: 'EXEMPLE', prenom: 'Jean', departement: 'Ain' },
    ]);
  });

  it('ne crée ni ne rattache deux élus homonymes absents de la base', async () => {
    const { summary, state } = await run({ officials: [], mandates: [] }, [
      dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }]),
      dept('02', 'Aisne', [{ nom: 'EXEMPLE', prenom: 'Jean' }]),
    ]);
    expect(state.insertedOfficials).toHaveLength(0);
    expect(state.insertedMandates).toHaveLength(0);
    expect(summary.ambiguous).toBe(2);
  });

  it('crée la fiche et ouvre le mandat pour un élu sans homonyme', async () => {
    const { summary, state } = await run({ officials: [], mandates: [] }, [
      dept('01', 'Ain', [{ nom: 'NOUVEAU', prenom: 'Marie' }]),
    ]);
    expect(summary.officialsCreated).toBe(1);
    expect(state.insertedOfficials[0]!.lastName).toBe('Nouveau');
    expect(state.insertedMandates).toHaveLength(1);
  });

  it("ne clôt pas le mandat sortant d'un titulaire homonyme d'un élu ambigu", async () => {
    // Sortant : fiche o1 (Jean Exemple), mandat actif depuis 2023 dans l'Ain.
    // Une seconde fiche o2 porte la même clé : l'élu de l'Ain est ambigu, donc
    // le sortant ne peut être écarté comme « non réélu ».
    const { summary, state } = await run(
      {
        officials: [
          official('o1', 'Jean', 'Exemple'),
          official('o2', 'Jean', 'Exemple'),
        ],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(summary.outgoingHeld).toBe(1);
    expect(summary.mandatesClosed).toBe(0);
    expect(state.updatedMandateIds).not.toContain('m1');
  });

  it("clôt le mandat d'un sortant non réélu dont le nom n'est pas ambigu", async () => {
    const { summary, state } = await run(
      {
        officials: [official('o1', 'Marie', 'Autre')],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'NOUVEAU', prenom: 'Jean' }])],
    );
    expect(summary.mandatesClosed).toBe(1);
    expect(summary.outgoingHeld).toBe(0);
    expect(state.updatedMandateIds).toContain('m1');
  });
});

describe('upsertSenatMandats2026 : sortant réélu et mandat de député (#762)', () => {
  it("ne clôt pas le mandat de député d'une fiche rattachée sans date de naissance (#762)", async () => {
    const { state } = await run(
      {
        officials: [official('o1', 'Jean', 'Exemple')],
        mandates: [
          {
            id: 'dep1',
            officialId: 'o1',
            type: 'depute',
            department: 'Ain',
            startDate: '2022-06-21',
            endDate: null,
          },
        ],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(state.updatedMandateIds).not.toContain('dep1');
  });

  it('rattache le sortant réélu par son matricule Sénat, même si son nom est partagé (#762)', async () => {
    const { summary, state } = await run(
      {
        officials: [
          official('o1', 'Jean', 'Exemple', { senatId: 'S-1' }),
          official('o2', 'Jean', 'Exemple'),
        ],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean', sortant: true }])],
    );
    expect(summary.ambiguous).toBe(0);
    expect(summary.reelected).toBe(1);
    expect(summary.outgoingHeld).toBe(0);
    expect(state.insertedMandates).toHaveLength(1);
    expect(state.insertedMandates[0]!.officialId).toBe('o1');
    expect(state.updatedMandateIds).toContain('m1');
  });

  it('rattache le sortant réélu par son matricule quand son nom est unique (#762)', async () => {
    const { summary, state } = await run(
      {
        officials: [official('o1', 'Jean', 'Exemple', { senatId: 'S-1' })],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean', sortant: true }])],
    );
    expect(summary.reelected).toBe(1);
    expect(state.insertedMandates[0]!.officialId).toBe('o1');
  });

  it('garde refusé le sortant au nom partagé sans matricule Sénat, et laisse son mandat ouvert (#762)', async () => {
    const { summary, state } = await run(
      {
        officials: [
          official('o1', 'Jean', 'Exemple'),
          official('o2', 'Jean', 'Exemple'),
        ],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(summary.ambiguous).toBe(1);
    expect(state.insertedMandates).toHaveLength(0);
    expect(summary.outgoingHeld).toBe(1);
    expect(state.updatedMandateIds).not.toContain('m1');
  });

  it('ne rattache pas à un sortant un nouvel élu homonyme non marqué « (sortant) » (#762)', async () => {
    const { summary, state } = await run(
      {
        officials: [official('o1', 'Jean', 'Exemple', { senatId: 'S-1' })],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(summary.reelected).toBe(0);
    expect(summary.unverified).toBe(1);
    expect(state.insertedMandates).toHaveLength(0);
    expect(state.updatedMandateIds).not.toContain('m1');
    expect(summary.outgoingHeld).toBe(1);
  });

  it("laisse ouvert le mandat du sortant homonyme d'un élu non rattaché faute de date (#762)", async () => {
    const { summary, state } = await run(
      {
        officials: [official('o1', 'Jean', 'Exemple')],
        mandates: [senateurMandate('m1', 'o1', 'Ain', '2023-10-01')],
      },
      [dept('01', 'Ain', [{ nom: 'EXEMPLE', prenom: 'Jean' }])],
    );
    expect(summary.unverified).toBe(1);
    expect(summary.outgoingHeld).toBe(1);
    expect(summary.mandatesClosed).toBe(0);
    expect(state.updatedMandateIds).not.toContain('m1');
  });
});
