import { describe, it, expect, vi } from 'vitest';
import type { Senateur } from '../sources/senat.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeThenable(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  return Object.assign(promise, {
    limit: (n: number) => Promise.resolve(rows.slice(0, n)),
  });
}

/**
 * Mock minimal, dans l'ordre exact des requêtes émises par upsertSenators :
 * officials par senatId, puis pour chaque mandat un select mandates par date
 * de début exacte, puis — seulement si vide et mandat sans fin — un select du
 * mandat actif.
 */
function createMockDb(selectQueue: unknown[][]) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
    data_provenance: [],
  };
  const DRIZZLE_NAME = Symbol.for('drizzle:Name');
  const getTableName = (table: unknown): string =>
    (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

  let i = 0;
  const updates: { table: string; set: Record<string, unknown> }[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) =>
        (table as Record<symbol, string>)[Symbol.for('drizzle:Name')] ===
        'official_slug_redirects'
          ? Promise.resolve([])
          : {
              where: () => makeThenable(selectQueue[i++] ?? []),
            },
    }),
    insert: (table: unknown) => {
      const name = getTableName(table);
      return {
        values: (values: Record<string, unknown>) => {
          const row = { id: crypto.randomUUID(), ...values };
          store[name]?.push(row);
          return { returning: () => Promise.resolve([row]) };
        },
      };
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        updates.push({ table: getTableName(table), set: values });
        return { where: () => Promise.resolve() };
      },
    }),
  };

  return { db, store, updates };
}

const existingOfficial = { id: 'official-1', slug: 'anne-marie-nedelec' };

const senateur: Senateur = {
  matricule: '12345',
  nom: 'Nédélec',
  prenom: 'Anne-Marie',
  sexe: 'F',
  date_naissance: '1953-05-23',
  circonscription: 'Haute-Marne',
  slug: 'anne-marie-nedelec',
  photo_url: 'https://example.com/photo.jpg',
  full: {},
  mandats: [
    { start_date: '2023-10-02', end_date: null, department: 'Haute-Marne' },
  ],
};

describe('upsertSenators — déduplication des mandats en cours', () => {
  it('updates the existing active mandate instead of inserting a duplicate when the start date changes', async () => {
    // Reproduit le bug réel : un mandat sénateur actif existe déjà en base
    // avec une date provisoire (fallback '2023-10-01' de fetchSenateurs), et
    // l'open data publie ensuite la vraie date ('2023-10-02'). L'ancien code
    // dédupliquait par égalité stricte de startDate et créait donc un second
    // mandat actif au lieu de corriger le premier.
    const { db, store, updates } = createMockDb([
      [existingOfficial], // officials by senatId
      [], // mandates par date de début exacte : aucun
      [{ id: 'mandate-1', endDate: null }], // mandates: mandat actif existant (peu importe sa startDate)
    ]);
    const { upsertSenators } = await import('./senators.js');

    const summary = await upsertSenators(db as never, [senateur]);

    expect(summary.mandates).toBe(0);
    expect(store.mandates).toHaveLength(0);
    expect(updates).toHaveLength(2); // update officials + update mandates
    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).toMatchObject({
      startDate: '2023-10-02',
      endDate: null,
    });
  });

  // Cas réel (sénatoriales 2026) : senat-mandats-2026 a ouvert le mandat au
  // 2026-10-01, puis fetchSenateurs, sans ligne ELUSEN pour ce nouvel élu,
  // fournit un mandat synthétique. Sa date provisoire écrasait la bonne.
  it('does not overwrite the start date of the active mandate with a synthetic one', async () => {
    const { db, store, updates } = createMockDb([
      [existingOfficial], // officials by senatId
      [], // mandates par date de début exacte : aucun
      [{ id: 'mandate-2026', endDate: null }], // mandat actif ouvert par senat-mandats-2026
    ]);
    const { upsertSenators } = await import('./senators.js');

    await upsertSenators(db as never, [
      {
        ...senateur,
        mandats: [
          {
            start_date: '2023-10-01',
            end_date: null,
            department: 'Haute-Marne',
            synthetic: true,
          },
        ],
      },
    ]);

    expect(store.mandates).toHaveLength(0);
    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).not.toHaveProperty('startDate');
    expect(mandateUpdate?.set).toMatchObject({ department: 'Haute-Marne' });
  });

  // Cas réel (Gérard Larcher) : le mandat 2023 → 2026 a été clos par les
  // résultats des sénatoriales, mais ELUSEN le publie encore sans fin.
  it('updates the closed mandate matching the start date and keeps its end date', async () => {
    const { db, store, updates } = createMockDb([
      [existingOfficial], // officials by senatId
      [{ id: 'mandate-2023', endDate: '2026-10-01' }], // mandates par date de début : mandat clos
    ]);
    const { upsertSenators } = await import('./senators.js');

    await upsertSenators(db as never, [senateur]);

    expect(store.mandates).toHaveLength(0);
    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).toMatchObject({
      startDate: '2023-10-02',
      endDate: '2026-10-01',
    });
  });

  it('inserts a new mandate when no active mandate exists yet', async () => {
    const { db, store } = createMockDb([
      [existingOfficial], // officials by senatId
      [], // mandates par date de début exacte
      [], // mandates: aucun mandat actif existant
    ]);
    const { upsertSenators } = await import('./senators.js');

    const summary = await upsertSenators(db as never, [senateur]);

    expect(summary.mandates).toBe(1);
    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({
      type: 'senateur',
      startDate: '2023-10-02',
    });
  });
});

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function getTableName(table: unknown): string {
  return (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
}

/**
 * Mock DB pour tester la résilience (retry + arrêt propre après échecs
 * consécutifs) plutôt que la logique métier : le premier select
 * (officials par senatId) échoue `failOfficialsSelects` fois avant de
 * laisser passer, comme dans senat-parliamentary-activity.test.ts.
 * `date_naissance: null` sur les sénateurs de test évite le select
 * supplémentaire de rapprochement AN, pour un comptage prévisible.
 */
function createResilienceMockDb(
  failOfficialsSelects = 0,
  redirectRows: { oldSlug: string }[] = [],
) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
  };
  let remainingFailures = failOfficialsSelects;
  let officialsSelectCount = 0;

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const name = getTableName(table);
        if (name === 'officials') {
          officialsSelectCount++;
          if (remainingFailures > 0) {
            remainingFailures--;
            return {
              where: () => ({
                limit: () =>
                  Promise.reject(new Error('fetch failed (blip réseau)')),
              }),
            };
          }
        }
        if (name === 'official_slug_redirects')
          return Object.assign(Promise.resolve(redirectRows), {
            where: (cond: unknown) => ({
              limit: () =>
                Promise.resolve(
                  redirectRows.filter((r) => containsString(cond, r.oldSlug)),
                ),
            }),
          });
        return { where: () => ({ limit: () => Promise.resolve([]) }) };
      },
    }),
    insert: (table: unknown) => {
      const name = getTableName(table);
      return {
        values: (values: Record<string, unknown>) => {
          const row = { id: crypto.randomUUID(), ...values };
          store[name]?.push(row);
          return { returning: () => Promise.resolve([row]) };
        },
      };
    },
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  };

  return { db, store, getOfficialsSelectCount: () => officialsSelectCount };
}

/** Vrai si la valeur `needle` apparaît dans la condition Drizzle `cond` (profondeur bornée). */
function containsString(node: unknown, needle: string, depth = 0): boolean {
  if (depth > 6 || node === null || typeof node !== 'object') {
    return node === needle;
  }
  return Object.values(node).some((child) =>
    containsString(child, needle, depth + 1),
  );
}

function makeSenateur(matricule: string): Senateur {
  return {
    matricule,
    nom: `Nom${matricule}`,
    prenom: `Prenom${matricule}`,
    sexe: 'F',
    date_naissance: null,
    circonscription: 'Haute-Marne',
    slug: `prenom${matricule}-nom${matricule}`,
    photo_url: 'https://example.com/photo.jpg',
    full: {},
    mandats: [],
  };
}

/**
 * Mock DB pour tester le repli sur conflit de slug : même ordre de select
 * que createMockDb (officials par senatId, rapprochement AN), mais l'insert
 * échoue sur la contrainte unique `officials_slug_unique` — simulant un
 * official déjà existant sous ce slug sans que le rapprochement AN l'ait
 * trouvé (ex. date de naissance enregistrée différemment selon la source).
 */
function createSlugConflictMockDb(selectQueue: unknown[][]) {
  const updates: { table: string; set: Record<string, unknown> }[] = [];
  let i = 0;
  const db = {
    select: () => ({
      from: (table: unknown) =>
        (table as Record<symbol, string>)[Symbol.for('drizzle:Name')] ===
        'official_slug_redirects'
          ? Promise.resolve([])
          : {
              where: () => makeThenable(selectQueue[i++] ?? []),
            },
    }),
    insert: () => ({
      values: () => ({
        returning: () => {
          const err = new Error(
            'Failed query: insert into "officials" ... duplicate key value violates unique constraint "officials_slug_unique"',
          );
          Object.assign(err, {
            code: '23505',
            constraint: 'officials_slug_unique',
          });
          return Promise.reject(err);
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        updates.push({ table: getTableName(table), set: values });
        return { where: () => Promise.resolve() };
      },
    }),
  };
  return { db, updates };
}

const senateurSansMandat: Senateur = {
  matricule: '21686H',
  nom: 'Alexandre',
  prenom: 'Rodolphe',
  sexe: 'M',
  date_naissance: '1953-09-25',
  circonscription: 'Guyane',
  slug: 'rodolphe-alexandre',
  photo_url: 'https://example.com/photo.jpg',
  full: {},
  mandats: [],
};

describe('upsertSenators — repli sur conflit de slug (incident du 04/10/2026)', () => {
  it('merges with the existing official holding the conflicting slug instead of failing, when AN matching misses it', async () => {
    const { db, updates } = createSlugConflictMockDb([
      [], // officials by senatId : aucun
      [], // rapprochement AN (nom+prénom+date de naissance) : aucun
      [
        {
          id: 'official-existing',
          photoUrl: null,
          anId: null,
          senatId: null,
          birthDate: '1953-09-25',
        },
      ], // select by slug : le trouve, même naissance
    ]);
    const { upsertSenators } = await import('./senators.js');

    const summary = await upsertSenators(db as never, [senateurSansMandat]);

    expect(summary.officials).toBe(0);
    expect(summary.merged).toBe(1);
    const officialsUpdate = updates.find((u) => u.table === 'officials');
    expect(officialsUpdate?.set).toMatchObject({ senatId: '21686H' });
  });

  it('still throws when no official holds that exact slug (unrelated cause, not a recoverable conflict)', async () => {
    const { db } = createSlugConflictMockDb([
      [], // officials by senatId : aucun
      [], // rapprochement AN : aucun
      [], // select by slug : rien non plus — vraiment introuvable
    ]);
    const { upsertSenators } = await import('./senators.js');

    // upsertSenators lui-même n'échoue pas (le compteur d'échecs consécutifs
    // l'absorbe), mais aucun official/mandat n'est créé pour ce sénateur.
    const summary = await upsertSenators(db as never, [senateurSansMandat]);

    expect(summary.officials).toBe(0);
    expect(summary.merged).toBe(0);
  });
});

describe('upsertSenators — résilience aux blips réseau (incident du 01/10/2026)', () => {
  it('never gives a new senator a slug redirected to another official (#608)', async () => {
    // makeSenateur('1A') porte le slug prenom1a-nom1a, ancien permalien redirigé.
    const { db, store } = createResilienceMockDb(0, [
      { oldSlug: 'prenom1a-nom1a' },
    ]);

    const { upsertSenators } = await import('./senators.js');
    await upsertSenators(db as never, [makeSenateur('1A')]);

    expect(store.officials).toHaveLength(1);
    expect(store.officials[0].slug).toBe('prenom1a-nom1a-1');
  });

  it('retries an isolated transient failure and still processes the sénateur', async () => {
    const { db, store } = createResilienceMockDb(1); // échoue une seule fois : absorbé par le retry

    const { upsertSenators } = await import('./senators.js');
    const summary = await upsertSenators(db as never, [makeSenateur('1A')]);

    expect(summary.officials).toBe(1);
    expect(store.officials).toHaveLength(1);
  });

  it('stops cleanly (without throwing) after too many consecutive failures, keeping progress already made', async () => {
    // Échoue en continu : chaque tentative (les 2 essais du retry compris)
    // échoue, jamais absorbée — simule une panne systémique plutôt qu'un
    // blip isolé.
    const { db, store, getOfficialsSelectCount } =
      createResilienceMockDb(Infinity);

    const { upsertSenators } = await import('./senators.js');
    const senateurs = Array.from({ length: 7 }, (_, i) =>
      makeSenateur(`${i}A`),
    );

    // Ne doit jamais lever : run-senat.ts rejoue toute la fonction sur une
    // exception (withRetry de run-helpers.ts), ce qui repartirait du
    // premier sénateur au lieu de s'arrêter proprement.
    const summary = await upsertSenators(db as never, senateurs);

    expect(summary.officials).toBe(0);
    expect(store.officials).toHaveLength(0);
    // 5 sénateurs tentés (seuil MAX_CONSECUTIVE_FAILURES) × 2 essais chacun
    // (withRetry) = 10, jamais les 7 × 2 = 14 qu'un parcours complet ferait.
    expect(getOfficialsSelectCount()).toBeLessThanOrEqual(10);
  });
});

// #486 : une fiche AN+Sénat garde le JSON AN dans `full`, le JSON Sénat part
// dans data_provenance (source_table `senateurs`, clé matricule).
describe('upsertSenators — fiche AN+Sénat (#486)', () => {
  it('ne remplace pas officials.full quand la fiche porte un an_id', async () => {
    const { db, updates } = createMockDb([
      [{ id: 'official-1', slug: 'anne-marie-nedelec', anId: 'PA720001' }],
    ]);
    const { upsertSenators } = await import('./senators.js');

    await upsertSenators(db as never, [
      { ...senateur, full: { Matricule: '12345', Etat: 'Actif' } },
    ]);

    const officialUpdate = updates.find((u) => u.table === 'officials');
    expect(officialUpdate?.set).not.toHaveProperty('full');
    expect(officialUpdate?.set).toMatchObject({ lastName: 'Nédélec' });
  });

  it('ne remplace pas officials.full quand le rapprochement AN trouve une fiche AN', async () => {
    const { db, updates } = createMockDb([
      [], // officials par senatId : aucune
      [{ id: 'official-an', photoUrl: null, anId: 'PA720001' }], // rapprochement AN
    ]);
    const { upsertSenators } = await import('./senators.js');

    await upsertSenators(db as never, [
      { ...senateur, full: { Matricule: '12345' } },
    ]);

    const officialUpdate = updates.find((u) => u.table === 'officials');
    expect(officialUpdate?.set).toMatchObject({ senatId: '12345' });
    expect(officialUpdate?.set).not.toHaveProperty('full');
  });

  it('écrit officials.full pour une fiche sans an_id (sénateur seul)', async () => {
    const { db, updates } = createMockDb([
      [{ id: 'official-1', slug: 'anne-marie-nedelec', anId: null }],
    ]);
    const { upsertSenators } = await import('./senators.js');

    await upsertSenators(db as never, [
      { ...senateur, full: { Matricule: '12345' } },
    ]);

    const officialUpdate = updates.find((u) => u.table === 'officials');
    expect(officialUpdate?.set).toMatchObject({ full: { Matricule: '12345' } });
  });

  it('archive le JSON Sénat dans data_provenance, clé matricule', async () => {
    const { db, store } = createMockDb([
      [{ id: 'official-1', slug: 'anne-marie-nedelec', anId: 'PA720001' }],
    ]);
    const { upsertSenators } = await import('./senators.js');
    const raw = { Matricule: '12345', Etat: 'Actif' };

    await upsertSenators(db as never, [{ ...senateur, full: raw }]);

    expect(store.data_provenance).toHaveLength(1);
    expect(store.data_provenance[0]).toMatchObject({
      sourceTable: 'senateurs',
      sourceRecordId: '12345',
      sourceName: 'Sénat - Open Data',
      rawData: raw,
    });
  });
});

describe('upsertSenators — repli sur slug : contrôle de la naissance et du matricule (#762)', () => {
  // Fiche portée par le slug calculé, renvoyée par le repli bySlug.
  const fiche = (extra: Record<string, unknown>) => ({
    id: 'official-existing',
    photoUrl: null,
    anId: null,
    senatId: null,
    birthDate: '1953-09-25',
    ...extra,
  });

  async function runSlugFallback(
    existing: Record<string, unknown>,
    sender: Senateur = senateurSansMandat,
  ) {
    const { logger } = await import('../logger.js');
    vi.mocked(logger.warn).mockClear();
    const { db, updates } = createSlugConflictMockDb([
      [], // officials by senatId : aucun
      ...(sender.date_naissance ? [[]] : []), // rapprochement AN : aucun (absent sans date)
      [existing], // select by slug : la fiche qui porte le slug
    ]);
    const { upsertSenators } = await import('./senators.js');
    const summary = await upsertSenators(db as never, [sender]);
    return { summary, updates, warnings: vi.mocked(logger.warn).mock.calls };
  }

  it('ne rattache pas quand la date de naissance de la fiche diverge de la source', async () => {
    const { summary, updates, warnings } = await runSlugFallback(
      fiche({ birthDate: '1961-02-14' }),
    );
    expect(summary.merged).toBe(0);
    expect(summary.refused).toBe(1);
    expect(updates.find((u) => u.table === 'officials')).toBeUndefined();
    expect(warnings.some((c) => String(c[0]).includes('non rattaché'))).toBe(
      true,
    );
  });

  it('ne rattache pas quand la fiche porte une date de naissance absente', async () => {
    const { summary, updates, warnings } = await runSlugFallback(
      fiche({ birthDate: null }),
    );
    expect(summary.merged).toBe(0);
    expect(summary.refused).toBe(1);
    expect(updates.find((u) => u.table === 'officials')).toBeUndefined();
    expect(warnings.some((c) => String(c[0]).includes('naissance'))).toBe(true);
  });

  it("ne rattache pas quand la source n'a pas de date de naissance", async () => {
    const { summary, updates, warnings } = await runSlugFallback(fiche({}), {
      ...senateurSansMandat,
      date_naissance: null,
    });
    expect(summary.merged).toBe(0);
    expect(summary.refused).toBe(1);
    expect(updates.find((u) => u.table === 'officials')).toBeUndefined();
    expect(warnings.some((c) => String(c[0]).includes('naissance'))).toBe(true);
  });

  it('ne rattache pas une fiche qui porte déjà le matricule d un autre sénateur', async () => {
    const { summary, updates } = await runSlugFallback(
      fiche({ senatId: '99999Z' }),
    );
    expect(summary.merged).toBe(0);
    expect(summary.refused).toBe(1);
    expect(updates.find((u) => u.table === 'officials')).toBeUndefined();
  });

  it('rattache quand la naissance concorde et qu aucun autre matricule ne figure sur la fiche', async () => {
    const { summary, updates } = await runSlugFallback(fiche({}));
    expect(summary.merged).toBe(1);
    expect(summary.refused).toBe(0);
    expect(updates.find((u) => u.table === 'officials')?.set).toMatchObject({
      senatId: '21686H',
    });
  });
});
