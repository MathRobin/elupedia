import { describe, it, expect } from 'vitest';
import {
  applyMandateCorrection,
  checkMandateCorrection,
  loadCorrectionGuards,
  correctionSourceKey,
  INFORMATION_FAUSSE_SOURCE_MESSAGE,
  guardExistingMandates,
  guardSourceMandates,
  type CorrectionGuard,
  type CorrectionTarget,
  planMissionValideeEdit,
  updateMissionValideeDecision,
  type MandateCorrectionInput,
  type MissionValideeCurrent,
} from './mandate-corrections.js';

const ministre: CorrectionTarget = {
  id: 'm1',
  officialId: 'o1',
  type: 'ministre',
  startDate: '2026-10-16',
  endDate: null,
  erroneous: false,
};

const depute: CorrectionTarget = { ...ministre, id: 'm2', type: 'depute' };

function input(
  partial: Partial<MandateCorrectionInput> &
    Pick<MandateCorrectionInput, 'decision'>,
): MandateCorrectionInput {
  return { mandateId: 'm1', decidedBy: 'admin@example.org', ...partial };
}

describe('checkMandateCorrection', () => {
  it('accepte mission_validee sur un mandat gouvernemental', () => {
    expect(
      checkMandateCorrection(input({ decision: 'mission_validee' }), ministre),
    ).toEqual([]);
  });

  it('refuse mission_validee sur un mandat non gouvernemental', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'mission_validee' }),
      depute,
    );
    expect(errors.join(' ')).toMatch(/mandat gouvernemental/);
  });

  it('exige une date de fin et un lien http(s) pour fin_sourcee', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'fin_sourcee' }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/date de fin/);
    expect(errors.join(' ')).toMatch(/lien http/);
  });

  it('accepte fin_sourcee avec date de fin et lien https', () => {
    expect(
      checkMandateCorrection(
        input({
          decision: 'fin_sourcee',
          endDate: '2026-12-01',
          sourceUrl: 'https://www.legifrance.gouv.fr/x',
        }),
        ministre,
      ),
    ).toEqual([]);
  });

  it('refuse une date de fin antérieure au début du mandat', () => {
    const errors = checkMandateCorrection(
      input({
        decision: 'fin_sourcee',
        endDate: '2026-01-01',
        sourceUrl: 'https://example.org',
      }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/précède/);
  });

  it('refuse un lien qui n est pas http(s)', () => {
    const errors = checkMandateCorrection(
      input({
        decision: 'information_fausse',
        sourceUrl: 'javascript:alert(1)',
      }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/lien source invalide/);
  });

  it('refuse une décision inconnue et un auteur vide', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'supprimer' as never, decidedBy: '  ' }),
      ministre,
    );
    expect(errors).toHaveLength(2);
  });

  it('refuse information_fausse sans lien, et dit quoi fournir (#513)', () => {
    for (const sourceUrl of [undefined, null, '', '   ']) {
      const errors = checkMandateCorrection(
        input({ decision: 'information_fausse', sourceUrl }),
        depute,
      );
      expect(errors).toEqual([INFORMATION_FAUSSE_SOURCE_MESSAGE]);
    }
    expect(INFORMATION_FAUSSE_SOURCE_MESSAGE).toMatch(/http\(s\) public/);
  });

  it('accepte information_fausse avec un lien http(s)', () => {
    expect(
      checkMandateCorrection(
        input({
          decision: 'information_fausse',
          sourceUrl: 'https://www.info.gouv.fr/gouvernement',
        }),
        depute,
      ),
    ).toEqual([]);
  });
});

describe('garde-fou de l ingestion', () => {
  const guard: CorrectionGuard = {
    excludedMandateIds: new Set(['m1']),
    sourceKeys: new Set([correctionSourceKey('ministre', '2026-10-16')]),
  };

  it('retire les mandats corrigés de la base', () => {
    const existing = [
      {
        id: 'm1',
        type: 'charge_de_mission',
        startDate: '2026-10-16',
        endDate: null,
        department: null,
        district: null,
      },
      {
        id: 'm3',
        type: 'depute',
        startDate: '2024-07-01',
        endDate: null,
        department: null,
        district: null,
      },
    ];
    expect(guardExistingMandates(existing, guard).map((r) => r.id)).toEqual([
      'm3',
    ]);
  });

  it('sans garde, renvoie la liste telle quelle', () => {
    const existing = [
      {
        id: 'm1',
        type: 'ministre',
        startDate: '2026-10-16',
        endDate: null,
        department: null,
        district: null,
      },
    ];
    expect(guardExistingMandates(existing, undefined)).toBe(existing);
  });

  it('écarte la ligne source corrigée (type publié et date de début)', () => {
    const source = [
      { type: 'ministre', mandat_debut: '2026-10-16', mandat_fin: null },
      { type: 'depute', mandat_debut: '2026-10-16', mandat_fin: null },
      { type: 'ministre', mandat_debut: '2020-01-01', mandat_fin: null },
    ] as never[];
    const kept = guardSourceMandates(source, guard) as unknown as {
      type: string;
      mandat_debut: string;
    }[];
    expect(kept.map((m) => `${m.type}|${m.mandat_debut}`)).toEqual([
      'depute|2026-10-16',
      'ministre|2020-01-01',
    ]);
  });
});

/**
 * Faux client pour `applyMandateCorrection` et `loadCorrectionGuards` : chaque
 * select consomme la prochaine entrée de `queue` ; `batch` enregistre les
 * opérations écrites ensemble.
 */
function fakeDb(queue: unknown[][], returningQueue: unknown[][] = []) {
  const DRIZZLE_NAME = Symbol.for('drizzle:Name');
  let u = 0;
  const updates: { table: string; op: string; set: Record<string, unknown> }[] =
    [];
  const tableName = (t: unknown) =>
    (t as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
  let i = 0;
  const batches: {
    table: string;
    op: string;
    values?: Record<string, unknown>;
    set?: Record<string, unknown>;
  }[][] = [];
  const db = {
    select: () => ({
      from: () => {
        const rows = queue[i++] ?? [];
        return Object.assign(Promise.resolve(rows), {
          where: () =>
            Object.assign(Promise.resolve(rows), {
              limit: () => Promise.resolve(rows),
            }),
          limit: () => Promise.resolve(rows),
        });
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => ({
        table: tableName(table),
        op: 'insert',
        values,
      }),
    }),
    update: (table: unknown) => ({
      set: (set: Record<string, unknown>) => ({
        where: () => {
          const op = { table: tableName(table), op: 'update', set };
          updates.push(op);
          return {
            ...op,
            returning: () =>
              Promise.resolve(returningQueue[u++] ?? [{ id: 'c1' }]),
          };
        },
      }),
    }),
    batch: async (ops: never[]) => {
      batches.push(ops);
      return [];
    },
  };
  return { db, batches, updates };
}

const SOURCE = 'https://www.info.gouv.fr/gouvernement';

const mandateRow = {
  id: 'm1',
  officialId: 'o1',
  type: 'ministre',
  startDate: '2026-10-16',
  endDate: null,
  erroneous: false,
};
const provenanceRow = {
  sourceName: 'Assemblée nationale - Open Data',
  fetchedAt: new Date('2026-12-14T03:00:00Z'),
};

describe('applyMandateCorrection', () => {
  it('écrit la décision et le type charge_de_mission dans un même batch', async () => {
    const { db, batches } = fakeDb([
      [mandateRow], // mandat
      [], // décision existante
      [{ anId: 'PA1' }], // officiel
      [provenanceRow], // data_provenance
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'mission_validee',
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      table: string;
      op: string;
      values?: Record<string, unknown>;
      set?: Record<string, unknown>;
    }[][];
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({
      table: 'mandate_corrections',
      op: 'insert',
    });
    expect(ops[0].values).toMatchObject({
      mandateId: 'm1',
      decision: 'mission_validee',
      previousType: 'ministre',
      datasetName: 'Assemblée nationale - Open Data',
      datasetFetchedAt: '2026-12-14',
      endDate: null,
    });
    expect(ops[1]).toMatchObject({ table: 'mandates', op: 'update' });
    expect(ops[1].set).toMatchObject({ type: 'charge_de_mission' });
  });

  it('fin_sourcee écrit end_date dans la décision et dans le mandat', async () => {
    const { db, batches } = fakeDb([
      [mandateRow],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'fin_sourcee',
      endDate: '2026-12-01',
      sourceUrl: 'https://www.legifrance.gouv.fr/x',
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      table: string;
      values?: Record<string, unknown>;
      set?: Record<string, unknown>;
    }[][];
    expect(ops[0].values).toMatchObject({
      endDate: '2026-12-01',
      sourceUrl: 'https://www.legifrance.gouv.fr/x',
    });
    expect(ops[1].set).toMatchObject({ endDate: '2026-12-01' });
  });

  it('information_fausse marque le mandat erroné sans le supprimer', async () => {
    const { db, batches } = fakeDb([
      [mandateRow],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'information_fausse',
      sourceUrl: SOURCE,
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      table: string;
      op: string;
      set?: Record<string, unknown>;
    }[][];
    expect(ops[1].set).toMatchObject({ erroneous: true });
    expect(ops.some((o) => o.op === 'delete')).toBe(false);
  });

  it('refuse information_fausse sans lien : aucune écriture (#513)', async () => {
    const { db, batches } = fakeDb([[mandateRow], []]);
    await expect(
      applyMandateCorrection(db as never, {
        mandateId: 'm1',
        decision: 'information_fausse',
        decidedBy: 'admin@example.org',
      }),
    ).rejects.toThrow(/information_fausse exige un lien http\(s\) public/);
    expect(batches).toHaveLength(0);
  });

  it('écrit le lien de information_fausse dans la décision', async () => {
    const { db, batches } = fakeDb([
      [mandateRow],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'information_fausse',
      sourceUrl: ` ${SOURCE} `,
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(ops[0].values).toMatchObject({ sourceUrl: SOURCE });
  });

  it('utilise la saisie quand data_provenance ne contient pas la fiche', async () => {
    const { db, batches } = fakeDb([[mandateRow], [], [{ anId: null }], []]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'information_fausse',
      sourceUrl: SOURCE,
      decidedBy: 'admin@example.org',
      datasetName: 'Saisie manuelle',
      datasetFetchedAt: '2026-12-10',
    });
    const [ops] = batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(ops[0].values).toMatchObject({
      datasetName: 'Saisie manuelle',
      datasetFetchedAt: '2026-12-10',
    });
  });

  it('refuse sans provenance ni saisie, sans rien écrire', async () => {
    const { db, batches } = fakeDb([[mandateRow], [], [{ anId: null }], []]);
    await expect(
      applyMandateCorrection(db as never, {
        mandateId: 'm1',
        decision: 'information_fausse',
        sourceUrl: SOURCE,
        decidedBy: 'admin@example.org',
      }),
    ).rejects.toThrow(/provenance absente/);
    expect(batches).toHaveLength(0);
  });

  it('refuse un mandat qui a déjà une décision', async () => {
    const { db, batches } = fakeDb([[mandateRow], [{ id: 'c1' }]]);
    await expect(
      applyMandateCorrection(db as never, {
        mandateId: 'm1',
        decision: 'information_fausse',
        sourceUrl: SOURCE,
        decidedBy: 'admin@example.org',
      }),
    ).rejects.toThrow(/déjà corrigé/);
    expect(batches).toHaveLength(0);
  });
});

describe('loadCorrectionGuards', () => {
  it('renvoie une map vide sans décision', async () => {
    const { db } = fakeDb([[]]);
    const guards = await loadCorrectionGuards(db as never);
    expect(guards.size).toBe(0);
  });

  it('regroupe par élu : mandats exclus et clés source (type antérieur)', async () => {
    const { db } = fakeDb([
      [{ mandateId: 'm1', previousType: 'ministre' }],
      [{ id: 'm1', officialId: 'o1', startDate: '2026-10-16' }],
    ]);
    const guards = await loadCorrectionGuards(db as never);
    const guard = guards.get('o1')!;
    expect([...guard.excludedMandateIds]).toEqual(['m1']);
    expect([...guard.sourceKeys]).toEqual(['ministre|2026-10-16']);
  });
});

describe('fin existante sur fin_sourcee', () => {
  const closedMandate = { ...mandateRow, endDate: '2026-11-01' };
  const input = {
    mandateId: 'm1',
    decision: 'fin_sourcee' as const,
    endDate: '2026-12-01',
    sourceUrl: 'https://www.legifrance.gouv.fr/x',
    decidedBy: 'admin@example.org',
  };

  it('refuse de remplacer une fin existante sans overwriteEndDate', async () => {
    const { db, batches } = fakeDb([
      [closedMandate],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await expect(applyMandateCorrection(db as never, input)).rejects.toThrow(
      /déjà une fin/,
    );
    expect(batches).toHaveLength(0);
  });

  it('remplace avec overwriteEndDate et consigne la fin précédente dans la note', async () => {
    const { db, batches } = fakeDb([
      [closedMandate],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      ...input,
      overwriteEndDate: true,
      note: 'Vérifié',
    });
    const [ops] = batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(ops[0].values).toMatchObject({
      note: 'Fin précédente : 2026-11-01. Vérifié',
    });
  });
});

describe('objet de la mission (#546)', () => {
  it('accepte un objet sur mission_validee', () => {
    expect(
      checkMandateCorrection(
        input({
          decision: 'mission_validee',
          missionSubject: '  la laïcité  ',
        }),
        ministre,
      ),
    ).toEqual([]);
  });

  it('refuse un objet sur une autre décision, vide accepté', () => {
    const errors = checkMandateCorrection(
      input({
        decision: 'information_fausse',
        sourceUrl: 'https://example.org/liste',
        missionSubject: 'la laïcité',
      }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(
      /ne s'applique qu'à une décision mission_validee/,
    );
    expect(
      checkMandateCorrection(
        input({
          decision: 'information_fausse',
          sourceUrl: 'https://example.org/liste',
          missionSubject: '   ',
        }),
        ministre,
      ),
    ).toEqual([]);
  });

  it('refuse un objet de plus de 500 caractères ou contenant des chevrons', () => {
    expect(
      checkMandateCorrection(
        input({ decision: 'mission_validee', missionSubject: 'a'.repeat(501) }),
        ministre,
      )[0],
    ).toMatch(/500 caractères/);
    expect(
      checkMandateCorrection(
        input({ decision: 'mission_validee', missionSubject: '<b>x</b>' }),
        ministre,
      )[0],
    ).toMatch(/chevrons/);
  });
});

describe('planMissionValideeEdit (#546)', () => {
  const current: MissionValideeCurrent = {
    decision: 'mission_validee',
    missionSubject: null,
    sourceUrl: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000001',
    note: null,
  };
  const day = new Date('2026-12-18T10:00:00Z');

  it('ajoute l’objet, garde le lien, trace auteur et date dans la note', () => {
    const plan = planMissionValideeEdit(current, {
      mandateId: 'm1',
      missionSubject: 'la défense de la laïcité',
      sourceUrl: current.sourceUrl,
      updatedBy: 'Admin@Example.org',
      updatedAt: day,
    });
    expect(plan.errors).toEqual([]);
    expect(plan.set?.missionSubject).toBe('la défense de la laïcité');
    expect(plan.set?.sourceUrl).toBe(current.sourceUrl);
    expect(plan.set?.note).toBe(
      'Modifié le 2026-12-18 par Admin@Example.org (objet : vide remplacé par « la défense de la laïcité »).',
    );
  });

  it('conserve la note existante et ne réécrit que ce qui change', () => {
    const plan = planMissionValideeEdit(
      { ...current, missionSubject: 'ancien', note: 'Contexte.' },
      {
        mandateId: 'm1',
        missionSubject: 'ancien',
        sourceUrl: 'https://example.org/decret',
        updatedBy: 'admin@example.org',
        updatedAt: day,
      },
    );
    expect(plan.set?.missionSubject).toBe('ancien');
    expect(plan.set?.sourceUrl).toBe('https://example.org/decret');
    expect(plan.set?.note).toMatch(
      /^Contexte\. Modifié le 2026-12-18 par admin@example\.org \(lien source : /,
    );
    expect(plan.set?.note).not.toMatch(/objet :/);
  });

  it('ne fait rien quand rien ne change', () => {
    const plan = planMissionValideeEdit(
      { ...current, missionSubject: 'la laïcité' },
      {
        mandateId: 'm1',
        missionSubject: 'la laïcité',
        sourceUrl: current.sourceUrl,
        updatedBy: 'admin@example.org',
      },
    );
    expect(plan).toEqual({ errors: [], set: null });
  });

  it('refuse une décision autre que mission_validee', () => {
    const plan = planMissionValideeEdit(
      { ...current, decision: 'fin_sourcee' },
      {
        mandateId: 'm1',
        missionSubject: 'x',
        sourceUrl: null,
        updatedBy: 'admin@example.org',
      },
    );
    expect(plan.set).toBeNull();
    expect(plan.errors[0]).toMatch(/mission_validee/);
  });

  it('refuse un lien non http(s), un objet trop long et un auteur vide', () => {
    const plan = planMissionValideeEdit(current, {
      mandateId: 'm1',
      missionSubject: 'a'.repeat(501),
      sourceUrl: 'javascript:alert(1)',
      updatedBy: ' ',
    });
    expect(plan.set).toBeNull();
    expect(plan.errors).toHaveLength(3);
  });
});

describe('objet de la mission dans l’insert (#546)', () => {
  it('écrit l’objet recopié pour mission_validee, null si vide', async () => {
    const { db, batches } = fakeDb([
      [mandateRow],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'mission_validee',
      missionSubject: '  la défense de la laïcité  ',
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(ops[0].values?.missionSubject).toBe('la défense de la laïcité');

    const vide = fakeDb([[mandateRow], [], [{ anId: 'PA1' }], [provenanceRow]]);
    await applyMandateCorrection(vide.db as never, {
      mandateId: 'm1',
      decision: 'mission_validee',
      missionSubject: '   ',
      decidedBy: 'admin@example.org',
    });
    const [vOps] = vide.batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(vOps[0].values?.missionSubject).toBeNull();
  });

  it('écrit null pour une autre décision', async () => {
    const { db, batches } = fakeDb([
      [mandateRow],
      [],
      [{ anId: 'PA1' }],
      [provenanceRow],
    ]);
    await applyMandateCorrection(db as never, {
      mandateId: 'm1',
      decision: 'information_fausse',
      sourceUrl: SOURCE,
      decidedBy: 'admin@example.org',
    });
    const [ops] = batches as unknown as {
      values?: Record<string, unknown>;
    }[][];
    expect(ops[0].values?.missionSubject).toBeNull();
  });
});

describe('updateMissionValideeDecision (#546)', () => {
  const current = {
    id: 'c1',
    decision: 'mission_validee',
    missionSubject: null,
    sourceUrl: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000001',
    note: null,
  };
  const at = new Date('2026-12-18T10:00:00Z');

  it('écrit objet et note tracée, sans toucher à decided_by ni decided_at', async () => {
    const { db, updates } = fakeDb([[current]]);
    await updateMissionValideeDecision(db as never, {
      mandateId: 'm1',
      missionSubject: 'la laïcité',
      sourceUrl: current.sourceUrl,
      updatedBy: 'admin@example.org',
      updatedAt: at,
    });
    expect(updates).toHaveLength(1);
    expect(updates[0].set.missionSubject).toBe('la laïcité');
    expect(updates[0].set.note).toMatch(
      /^Modifié le 2026-12-18 par admin@example\.org/,
    );
    expect(Object.keys(updates[0].set).sort()).toEqual([
      'missionSubject',
      'note',
      'sourceUrl',
    ]);
  });

  it('refuse proprement si aucune ligne n’est mise à jour (note changée entre-temps)', async () => {
    const { db } = fakeDb([[{ ...current, note: 'Trace A.' }]], [[]]);
    await expect(
      updateMissionValideeDecision(db as never, {
        mandateId: 'm1',
        missionSubject: 'la laïcité',
        sourceUrl: current.sourceUrl,
        updatedBy: 'admin@example.org',
        updatedAt: at,
      }),
    ).rejects.toThrow(/note relue différente/);
  });

  it('enchaîne deux modifications : les deux traces restent dans la note', async () => {
    const first = fakeDb([[current]]);
    await updateMissionValideeDecision(first.db as never, {
      mandateId: 'm1',
      missionSubject: 'la laïcité',
      sourceUrl: current.sourceUrl,
      updatedBy: 'a@example.org',
      updatedAt: at,
    });
    const note1 = first.updates[0].set.note as string;
    const second = fakeDb([
      [{ ...current, missionSubject: 'la laïcité', note: note1 }],
    ]);
    await updateMissionValideeDecision(second.db as never, {
      mandateId: 'm1',
      missionSubject: 'la laïcité',
      sourceUrl: 'https://example.org/decret',
      updatedBy: 'b@example.org',
      updatedAt: new Date('2026-12-19T09:00:00Z'),
    });
    const note2 = second.updates[0].set.note as string;
    expect(note2.startsWith(note1)).toBe(true);
    expect(note2).toMatch(/Modifié le 2026-12-19 par b@example\.org/);
    expect(second.updates[0].set).not.toHaveProperty('decidedBy');
    expect(second.updates[0].set).not.toHaveProperty('decidedAt');
  });
});
