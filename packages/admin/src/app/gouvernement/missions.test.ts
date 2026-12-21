/**
 * Tests de missions.ts (règles pures de la section « Mandats en mission ») :
 * repérage d'un mandat en mission sur la fiche AN, contrôle des saisies,
 * construction et filtrage des lignes, pagination, plafond et rapport de
 * l'action groupée, cible de « Information fausse » (#514), alignement de
 * `INFORMATION_FAUSSE_TYPES` sur `GOVERNMENT_MANDATE_TYPES`. Aucune base :
 * les fiches AN sont des JSON d'exemple.
 */
import { describe, expect, it } from 'vitest';
import { GOVERNMENT_MANDATE_TYPES } from '@elupedia/shared';
import {
  MAX_BATCH_SIZE,
  buildMissionRows,
  DecisionError,
  checkBatchIds,
  checkInformationFausseTarget,
  guard,
  INFORMATION_FAUSSE_TYPES,
  isInformationFausseType,
  isUuid,
  userMessage,
  filterMissionRows,
  isIsoDate,
  isMissionMandate,
  googleMissionSearchUrl,
  missionSearchQuery,
  missionStartYears,
  checkMissionListQuery,
  composeMissionList,
  paginateRows,
  runInformationFausseBatch,
  validateMissionInput,
  checkMissionEditFields,
  INFORMATION_FAUSSE_SOURCE_HELP,
  checkInformationFausseSource,
  type MissionCandidate,
  type MissionCorrection,
  type MissionRow,
} from './missions';

const MISSION_ENTRY = {
  typeOrgane: 'MINISTERE',
  dateDebut: '2024-01-15',
  infosQualite: { libQualite: 'Chargé de mission' },
};
const MINISTER_ENTRY = {
  typeOrgane: 'MINISTERE',
  dateDebut: '2024-01-15',
  infosQualite: { libQualite: 'Ministre délégué' },
};

describe('isMissionMandate', () => {
  it('repère une entrée MINISTERE non gouvernementale à la même date', () => {
    const mandats = [
      { typeOrgane: 'ASSEMBLEE', dateDebut: '2022-06-21' },
      MISSION_ENTRY,
    ];
    expect(isMissionMandate(mandats, '2024-01-15')).toBe(true);
  });

  it('accepte un mandat unique (objet seul, pas un tableau)', () => {
    expect(isMissionMandate({ ...MISSION_ENTRY }, '2024-01-15')).toBe(true);
  });

  it('ignore une entrée gouvernementale seule (c’est un vrai ministre)', () => {
    expect(isMissionMandate([MINISTER_ENTRY], '2024-01-15')).toBe(false);
  });

  it('écarte la mission quand une autre entrée gouvernementale partage la date', () => {
    expect(
      isMissionMandate([MISSION_ENTRY, MINISTER_ENTRY], '2024-01-15'),
    ).toBe(false);
  });

  it('ignore une entrée de mission à une autre date de début', () => {
    expect(isMissionMandate([MISSION_ENTRY], '2023-05-10')).toBe(false);
  });

  it('ignore les entrées qui ne sont pas MINISTERE', () => {
    const notMinistere = {
      typeOrgane: 'ASSEMBLEE',
      dateDebut: '2024-01-15',
      infosQualite: { libQualite: 'Chargé de mission' },
    };
    expect(isMissionMandate([notMinistere], '2024-01-15')).toBe(false);
  });

  it('renvoie faux pour une fiche sans acteur ou vide', () => {
    expect(isMissionMandate(undefined, '2024-01-15')).toBe(false);
    expect(isMissionMandate(null, '2024-01-15')).toBe(false);
    expect(isMissionMandate([], '2024-01-15')).toBe(false);
    expect(isMissionMandate([null, 'texte', 3], '2024-01-15')).toBe(false);
  });

  it('tolère une qualité absente', () => {
    expect(
      isMissionMandate(
        [{ typeOrgane: 'MINISTERE', dateDebut: '2024-01-15' }],
        '2024-01-15',
      ),
    ).toBe(true);
  });
});

describe('validateMissionInput', () => {
  it('accepte une mission validée sans champ supplémentaire', () => {
    expect(validateMissionInput({ decision: 'mission_validee' })).toEqual([]);
  });

  it('exige date et lien pour une fin sourcée', () => {
    const errors = validateMissionInput({ decision: 'fin_sourcee' });
    expect(errors).toHaveLength(2);
  });

  it('refuse une date de fin impossible et un lien non http', () => {
    const errors = validateMissionInput({
      decision: 'fin_sourcee',
      endDate: '2024-02-30',
      sourceUrl: 'ftp://exemple.test/a',
    });
    expect(errors.some((e) => e.includes('date de fin'))).toBe(true);
    expect(errors.some((e) => e.includes('http'))).toBe(true);
  });

  it('accepte une fin sourcée complète', () => {
    expect(
      validateMissionInput({
        decision: 'fin_sourcee',
        endDate: '2025-03-31',
        sourceUrl: 'https://www.assemblee-nationale.fr/dyn/acteurs/x',
      }),
    ).toEqual([]);
  });

  it('exige un lien http(s) pour information_fausse, sans exception (#513)', () => {
    for (const sourceUrl of [undefined, '', '   ']) {
      expect(
        validateMissionInput({ decision: 'information_fausse', sourceUrl }),
      ).toEqual([INFORMATION_FAUSSE_SOURCE_HELP]);
    }
    expect(INFORMATION_FAUSSE_SOURCE_HELP).toContain(
      'liste officielle du Gouvernement',
    );
    expect(
      validateMissionInput({
        decision: 'information_fausse',
        sourceUrl: 'ftp://exemple.test/a',
      }),
    ).toEqual(['le lien source doit commencer par http:// ou https://']);
    expect(
      validateMissionInput({
        decision: 'information_fausse',
        sourceUrl: 'https://www.info.gouv.fr/gouvernement',
      }),
    ).toEqual([]);
  });

  it('checkInformationFausseSource : lien obligatoire et http(s)', () => {
    expect(checkInformationFausseSource(undefined)).toBe(
      INFORMATION_FAUSSE_SOURCE_HELP,
    );
    expect(checkInformationFausseSource(' ')).toBe(
      INFORMATION_FAUSSE_SOURCE_HELP,
    );
    expect(checkInformationFausseSource('javascript:alert(1)')).toMatch(/http/);
    expect(checkInformationFausseSource('https://exemple.test/a')).toBeNull();
  });

  it('refuse une décision inconnue', () => {
    expect(validateMissionInput({ decision: 'supprimer' })).toEqual([
      'décision inconnue',
    ]);
  });

  it('contrôle la date de récupération quand elle est fournie', () => {
    expect(
      validateMissionInput({
        decision: 'information_fausse',
        sourceUrl: 'https://www.info.gouv.fr/gouvernement',
        datasetFetchedAt: '16/12/2026',
      }),
    ).toHaveLength(1);
  });
});

describe('isIsoDate', () => {
  it('vérifie le format et la date calendaire', () => {
    expect(isIsoDate('2026-12-16')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-1-6')).toBe(false);
  });
});

function candidate(
  overrides: Partial<MissionCandidate> & { mandateId: string },
): MissionCandidate {
  return {
    officialId: `off-${overrides.mandateId}`,
    firstName: 'Camille',
    lastName: 'Exemple',
    slug: null,
    mandateType: 'ministre',
    district: 'Transition écologique',
    startDate: '2024-01-15',
    endDate: null,
    erroneous: false,
    mandats: [MISSION_ENTRY],
    datasetName: 'AMO30 tous acteurs',
    datasetFetchedAt: '2026-12-01',
    ...overrides,
  };
}

function correction(
  overrides: Partial<MissionCorrection> & { mandateId: string },
): MissionCorrection {
  return {
    decision: 'information_fausse',
    endDate: null,
    sourceUrl: null,
    missionSubject: null,
    note: null,
    decidedBy: 'admin@exemple.test',
    decidedAt: '2026-12-10T10:00:00.000Z',
    datasetName: 'AMO30 tous acteurs',
    datasetFetchedAt: '2026-12-01',
    ...overrides,
  };
}

describe('buildMissionRows', () => {
  it('liste les mandats en mission non décidés et exclut les autres', () => {
    const rows = buildMissionRows(
      [
        candidate({ mandateId: 'm1' }),
        candidate({ mandateId: 'm2', mandats: [MINISTER_ENTRY] }),
        candidate({ mandateId: 'm3', erroneous: true }),
      ],
      [],
    );
    expect(rows.map((r) => r.mandateId)).toEqual(['m1']);
    expect(rows[0].decision).toBeNull();
    expect(rows[0].dataset).toEqual({
      name: 'AMO30 tous acteurs',
      fetchedAt: '2026-12-01',
    });
  });

  it('garde les mandats décidés en lecture seule, avec leur décision', () => {
    const rows = buildMissionRows(
      [
        candidate({
          mandateId: 'm1',
          mandateType: 'charge_de_mission',
          mandats: [],
        }),
      ],
      [
        correction({
          mandateId: 'm1',
          decision: 'mission_validee',
          decidedAt: '2026-12-11T08:00:00.000Z',
        }),
      ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].decision?.decision).toBe('mission_validee');
    expect(rows[0].decision?.decidedBy).toBe('admin@exemple.test');
    expect(rows[0].dataset?.name).toBe('AMO30 tous acteurs');
  });

  it('garde un mandat erroné déjà décidé', () => {
    const rows = buildMissionRows(
      [candidate({ mandateId: 'm1', erroneous: true })],
      [correction({ mandateId: 'm1', decision: 'information_fausse' })],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].decision?.decision).toBe('information_fausse');
  });

  it('renvoie une ligne sans jeu de données quand la fiche AN manque', () => {
    const rows = buildMissionRows(
      [
        candidate({
          mandateId: 'm1',
          datasetName: null,
          datasetFetchedAt: null,
        }),
      ],
      [],
    );
    expect(rows[0].dataset).toBeNull();
  });

  it('trie par nom puis date de début, sans tenir compte des accents', () => {
    const rows = buildMissionRows(
      [
        candidate({ mandateId: 'b', lastName: 'Élise', firstName: 'Zoé' }),
        candidate({ mandateId: 'a', lastName: 'Dupont', firstName: 'Alice' }),
        candidate({ mandateId: 'c', lastName: 'Émile', firstName: 'Zoé' }),
      ],
      [],
    );
    expect(rows.map((r) => r.mandateId)).toEqual(['a', 'b', 'c']);
  });
});

function row(
  mandateId: string,
  name: string,
  decision: MissionRow['decision'] = null,
  startDate = '2024-01-15',
): MissionRow {
  return {
    mandateId,
    officialId: `off-${mandateId}`,
    name,
    lastName: name.split(' ').pop() ?? name,
    slug: null,
    mandateType: 'ministre',
    district: null,
    startDate,
    endDate: null,
    sourceUrl: decision?.sourceUrl ?? null,
    dataset: null,
    decision,
  };
}

describe('filterMissionRows', () => {
  const rows = [
    row('1', 'Élise Dupont'),
    row('2', 'Marc Martin', {
      decision: 'fin_sourcee',
      endDate: '2025-01-01',
      sourceUrl: 'https://exemple.test',
      missionSubject: null,
      note: null,
      decidedBy: 'a@b.test',
      decidedAt: '2026-12-10T10:00:00.000Z',
    }),
    row('3', 'Jean Élu', {
      decision: 'information_fausse',
      endDate: null,
      sourceUrl: null,
      missionSubject: null,
      note: null,
      decidedBy: 'a@b.test',
      decidedAt: '2026-12-10T10:00:00.000Z',
    }),
  ];

  it('« à traiter » ne garde que les lignes sans décision', () => {
    expect(
      filterMissionRows(rows, { decision: 'a_traiter', search: '' }).map(
        (r) => r.mandateId,
      ),
    ).toEqual(['1']);
  });

  it('filtre par décision donnée', () => {
    expect(
      filterMissionRows(rows, {
        decision: 'information_fausse',
        search: '',
      }).map((r) => r.mandateId),
    ).toEqual(['3']);
  });

  it('« toutes » garde tout', () => {
    expect(
      filterMissionRows(rows, { decision: 'toutes', search: '' }),
    ).toHaveLength(3);
  });

  it('recherche par nom, casse et accents ignorés', () => {
    expect(
      filterMissionRows(rows, { decision: 'toutes', search: 'elise' }).map(
        (r) => r.mandateId,
      ),
    ).toEqual(['1']);
    expect(
      filterMissionRows(rows, { decision: 'toutes', search: '  MARTIN ' }).map(
        (r) => r.mandateId,
      ),
    ).toEqual(['2']);
  });
});

describe('paginateRows', () => {
  const items = Array.from({ length: 60 }, (_, i) => i);

  it('découpe par page et compte les pages', () => {
    const p = paginateRows(items, 2, 25);
    expect(p.rows).toHaveLength(25);
    expect(p.rows[0]).toBe(25);
    expect(p.total).toBe(60);
    expect(p.pageCount).toBe(3);
    expect(p.page).toBe(2);
  });

  it('borne le numéro de page à la plage existante', () => {
    expect(paginateRows(items, 99, 50).page).toBe(2);
    expect(paginateRows(items, 0, 50).page).toBe(1);
  });

  it('une liste vide donne une page et zéro ligne', () => {
    const p = paginateRows([], 3, 25);
    expect(p).toEqual({ rows: [], total: 0, page: 1, pageCount: 1 });
  });
});

const UUID_A = '11111111-2222-4333-8444-555555555555';
const UUID_B = '66666666-7777-4888-8999-aaaaaaaaaaaa';

describe('checkBatchIds', () => {
  it('refuse une sélection vide', () => {
    expect(checkBatchIds([])).not.toBeNull();
  });

  it('refuse au-delà de 100 ids distincts', () => {
    expect(MAX_BATCH_SIZE).toBe(100);
    const many = Array.from(
      { length: 101 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    expect(checkBatchIds(many)).toContain('100');
  });

  it('accepte 100 ids distincts (doublons non comptés)', () => {
    const hundred = Array.from(
      { length: 100 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    expect(checkBatchIds([...hundred, hundred[0]])).toBeNull();
  });

  it('refuse un identifiant qui n’est pas un UUID, même parmi des valides', () => {
    expect(checkBatchIds([UUID_A, 'pas-un-uuid'])).toContain('invalide');
  });

  it('accepte des UUID', () => {
    expect(checkBatchIds([UUID_A, UUID_B])).toBeNull();
  });
});

describe('isUuid', () => {
  it('reconnaît un UUID et rejette le reste', () => {
    expect(isUuid(UUID_A)).toBe(true);
    expect(isUuid('11111111-2222-4333-8444-55555555555')).toBe(false);
    expect(isUuid(42)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe('userMessage et guard', () => {
  it('garde le message métier de nos erreurs, sans email ni UUID', () => {
    const msg = userMessage(
      new DecisionError(
        `accès réservé au rôle admin pour ${UUID_A} admin@exemple.test`,
      ),
    );
    expect(msg).toContain('accès réservé');
    expect(msg).not.toContain('admin@exemple.test');
    expect(msg).not.toContain(UUID_A);
  });

  it('garde un message métier levé par l’ingestion', () => {
    expect(userMessage(new Error(`mandat déjà corrigé : ${UUID_A}`))).toBe(
      'mandat déjà corrigé : [identifiant]',
    );
  });

  it('remplace une erreur technique (Postgres, réseau) par un message générique', () => {
    const generic = userMessage(
      new Error(
        'duplicate key value violates unique constraint "mandates_official_type_start_idx"',
      ),
    );
    expect(generic).toContain('Erreur technique');
    expect(generic).not.toContain('constraint');
    expect(userMessage('brut')).toContain('Erreur technique');
  });

  it('guard renvoie les données, ou un refus propre sans lever', async () => {
    expect(await guard(async () => 3)).toEqual({ ok: true, data: 3 });
    const refused = await guard(async () => {
      throw new DecisionError('accès réservé au rôle admin');
    });
    expect(refused).toEqual({
      ok: false,
      message: 'accès réservé au rôle admin',
    });
    const broken = await guard(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.1:5432');
    });
    expect(broken.ok).toBe(false);
    expect(JSON.stringify(broken)).not.toContain('10.0.0.1');
  });
});

describe('runInformationFausseBatch', () => {
  it('continue après un échec et rapporte chaque ligne en échec', async () => {
    const applied: string[] = [];
    const report = await runInformationFausseBatch(
      ['a', 'b', 'c'],
      async (id) => {
        if (id === 'b')
          throw new Error('provenance absente : renseigner datasetName');
        applied.push(id);
      },
    );
    expect(applied).toEqual(['a', 'c']);
    expect(report.total).toBe(3);
    expect(report.succeeded).toBe(2);
    expect(report.failures).toEqual([
      {
        mandateId: 'b',
        message: 'provenance absente : renseigner datasetName',
      },
    ]);
  });

  it('ignore les doublons et traite chaque id une fois', async () => {
    const calls: string[] = [];
    const report = await runInformationFausseBatch(['a', 'a'], async (id) => {
      calls.push(id);
    });
    expect(calls).toEqual(['a']);
    expect(report.total).toBe(1);
    expect(report.succeeded).toBe(1);
  });

  it('transforme une erreur non Error en message générique', async () => {
    const report = await runInformationFausseBatch(['a'], async () => {
      throw 'brut';
    });
    expect(report.failures[0].message).toContain('Erreur technique');
  });
});

describe('isInformationFausseType (#514)', () => {
  it('reste aligné sur GOVERNMENT_MANDATE_TYPES de @elupedia/shared', () => {
    expect([...INFORMATION_FAUSSE_TYPES].sort()).toEqual(
      [...GOVERNMENT_MANDATE_TYPES].sort(),
    );
  });

  it('accepte les trois types gouvernementaux', () => {
    for (const t of ['premier_ministre', 'ministre', 'secretaire_etat']) {
      expect(isInformationFausseType(t)).toBe(true);
    }
  });

  it('refuse les autres types, dont charge_de_mission', () => {
    for (const t of ['depute', 'maire', 'charge_de_mission', '']) {
      expect(isInformationFausseType(t)).toBe(false);
    }
  });
});

describe('checkInformationFausseTarget (#514)', () => {
  it('accepte un mandat gouvernemental en cours non erroné', () => {
    expect(
      checkInformationFausseTarget({
        type: 'ministre',
        endDate: null,
        erroneous: false,
      }),
    ).toBeNull();
  });

  it('refuse un mandat déjà erroné', () => {
    expect(
      checkInformationFausseTarget({
        type: 'ministre',
        endDate: null,
        erroneous: true,
      }),
    ).toContain('déjà');
  });

  it('refuse un mandat qui n’est pas gouvernemental', () => {
    expect(
      checkInformationFausseTarget({
        type: 'depute',
        endDate: null,
        erroneous: false,
      }),
    ).toContain('mandat gouvernemental');
  });

  it('refuse un mandat qui a une fin', () => {
    expect(
      checkInformationFausseTarget({
        type: 'secretaire_etat',
        endDate: '2024-09-21',
        erroneous: false,
      }),
    ).toContain('en cours');
  });

  it('ses messages passent tels quels par userMessage une fois portés par DecisionError', () => {
    const message = checkInformationFausseTarget({
      type: 'depute',
      endDate: null,
      erroneous: false,
    })!;
    expect(userMessage(new DecisionError(message))).toContain(
      'Premier ministre',
    );
  });
});

describe('objet de la mission (#546)', () => {
  it('valide l’objet seulement pour « Mission validée », 500 caractères au plus', () => {
    expect(
      validateMissionInput({
        decision: 'mission_validee',
        missionSubject: 'la défense de la laïcité',
      }),
    ).toEqual([]);
    expect(
      validateMissionInput({ decision: 'mission_validee', missionSubject: '' }),
    ).toEqual([]);
    const tooLong = validateMissionInput({
      decision: 'mission_validee',
      missionSubject: 'a'.repeat(501),
    });
    expect(tooLong.join(' ')).toMatch(/500 caractères/);
    const other = validateMissionInput({
      decision: 'fin_sourcee',
      endDate: '2026-12-31',
      sourceUrl: 'https://exemple.test',
      missionSubject: 'x',
    });
    expect(other.join(' ')).toMatch(/Mission validée/);
  });

  it('refuse les chevrons dans l’objet', () => {
    expect(
      validateMissionInput({
        decision: 'mission_validee',
        missionSubject: '<script>x</script>',
      }).join(' '),
    ).toMatch(/chevrons/);
  });

  it('transporte l’objet jusqu’à la ligne décidée, null sinon', () => {
    const candidates = [
      candidate({ mandateId: '1' }),
      candidate({ mandateId: '2' }),
    ];
    const rows = buildMissionRows(candidates, [
      correction({
        mandateId: '1',
        decision: 'mission_validee',
        missionSubject: 'la laïcité',
        sourceUrl: 'https://exemple.test/decret',
      }),
      correction({
        mandateId: '2',
        decision: 'mission_validee',
        missionSubject: null,
      }),
    ]);
    const byId = Object.fromEntries(rows.map((r) => [r.mandateId, r.decision]));
    expect(byId['1']?.missionSubject).toBe('la laïcité');
    expect(byId['2']?.missionSubject).toBeNull();
  });
});

describe('erreurs de la modale d’édition, par champ (#546)', () => {
  it('range l’objet et le lien dans leur champ, sans routage par mot-clé', () => {
    expect(
      checkMissionEditFields({
        missionSubject: 'a'.repeat(501),
        sourceUrl: 'javascript:x',
      }),
    ).toEqual({
      subject: expect.stringContaining('500 caractères'),
      url: expect.stringContaining('http'),
    });
    expect(
      checkMissionEditFields({ missionSubject: 'la laïcité', sourceUrl: '' }),
    ).toEqual({ subject: null, url: null });
  });
});

describe('filtres année de début et sans lien (#590)', () => {
  const linked = row(
    '1',
    'Élise Dupont',
    {
      decision: 'fin_sourcee',
      endDate: '2025-01-01',
      sourceUrl: 'https://exemple.test/decret',
      missionSubject: null,
      note: null,
      decidedBy: 'a@b.test',
      decidedAt: '2026-12-10T10:00:00.000Z',
    },
    '2019-07-01',
  );
  const undecided2024 = row('2', 'Marc Martin', null, '2024-01-15');
  const undecided2019 = row('3', 'Jean Élu', null, '2019-03-02');
  const decidedNoLink = row(
    '4',
    'Ana Lys',
    {
      decision: 'information_fausse',
      endDate: null,
      sourceUrl: null,
      missionSubject: null,
      note: null,
      decidedBy: 'a@b.test',
      decidedAt: '2026-12-10T10:00:00.000Z',
    },
    '2019-11-20',
  );
  const rows = [linked, undecided2024, undecided2019, decidedNoLink];

  function ids(filter: Partial<Parameters<typeof filterMissionRows>[1]>) {
    return filterMissionRows(rows, {
      decision: 'toutes',
      search: '',
      ...filter,
    }).map((r) => r.mandateId);
  }

  it('filtre sur l’année de début (AAAA) seulement', () => {
    expect(ids({ year: '2019' })).toEqual(['1', '3', '4']);
    expect(ids({ year: '2024' })).toEqual(['2']);
    expect(ids({ year: '2030' })).toEqual([]);
  });

  it('« Sans lien » garde les mandats sans sourceUrl, décidés ou non', () => {
    expect(ids({ withoutLink: true })).toEqual(['2', '3', '4']);
    expect(ids({ withoutLink: false })).toEqual(['1', '2', '3', '4']);
  });

  it('une URL faite d’espaces compte comme pas de lien', () => {
    const blank = { ...linked, sourceUrl: '   ' };
    expect(
      filterMissionRows([blank], {
        decision: 'toutes',
        search: '',
        withoutLink: true,
      }),
    ).toHaveLength(1);
  });

  it('se combine avec la décision, la recherche et l’année', () => {
    expect(
      ids({ decision: 'a_traiter', year: '2019', withoutLink: true }),
    ).toEqual(['3']);
    expect(ids({ search: 'élise', year: '2019' })).toEqual(['1']);
    expect(ids({ decision: 'information_fausse', withoutLink: true })).toEqual([
      '4',
    ]);
    expect(ids({ search: 'martin', year: '2019' })).toEqual([]);
  });

  it('missionStartYears donne les années distinctes, la plus récente d’abord', () => {
    expect(missionStartYears(rows)).toEqual(['2024', '2019']);
    expect(missionStartYears([])).toEqual([]);
  });
});

describe('lignes : nom de famille et lien du décret (#590)', () => {
  it('buildMissionRows porte le nom de famille et le lien de la décision', () => {
    const rows = buildMissionRows(
      [candidate({ mandateId: 'm1' }), candidate({ mandateId: 'm2' })],
      [
        correction({
          mandateId: 'm2',
          decision: 'fin_sourcee',
          endDate: '2025-01-01',
          sourceUrl: 'https://exemple.test/decret',
        }),
      ],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.mandateId, r]));
    expect(byId.m1.lastName).toBe('Exemple');
    expect(byId.m1.sourceUrl).toBeNull();
    expect(byId.m2.sourceUrl).toBe('https://exemple.test/decret');
  });
});

describe('recherche Google d’un mandat en mission (#590)', () => {
  it('reprend le schéma exact, année de début et nom de famille', () => {
    expect(
      missionSearchQuery({ lastName: 'Dupont', startDate: '2019-07-01' }),
    ).toBe(
      'site:https://www.legifrance.gouv.fr/jorf "chargé d\'une mission temporaire" 2019 Dupont',
    );
  });

  it('encode la requête dans l’URL Google, sans perte', () => {
    const lastName = "Le Maire-Dupré d'Ormesson";
    const url = googleMissionSearchUrl({
      lastName,
      startDate: '2024-01-15',
    });
    expect(url.startsWith('https://www.google.com/search?q=')).toBe(true);
    expect(new URL(url).searchParams.get('q')).toBe(
      missionSearchQuery({ lastName, startDate: '2024-01-15' }),
    );
    expect(url).not.toContain(' ');
    expect(url).not.toContain('"');
  });

  it('garde accents, apostrophes et guillemets du nom dans la requête', () => {
    const q = missionSearchQuery({
      lastName: 'Gémé "junior" O\'Brien',
      startDate: '2020-02-02',
    });
    expect(q.endsWith(' 2020 Gémé "junior" O\'Brien')).toBe(true);
    const url = googleMissionSearchUrl({
      lastName: 'Gémé "junior" O\'Brien',
      startDate: '2020-02-02',
    });
    expect(new URL(url).searchParams.get('q')).toBe(q);
  });

  it('retire seulement les espaces en bordure du nom', () => {
    expect(
      missionSearchQuery({ lastName: '  Martin ', startDate: '2024-01-15' }),
    ).toMatch(/ 2024 Martin$/);
  });
});

describe('contrôle et composition de la liste « en mission » (#590)', () => {
  it('accepte une année AAAA plausible, vide ou absente', () => {
    expect(checkMissionListQuery({ year: '2019' })).toBeNull();
    expect(checkMissionListQuery({ year: '' })).toBeNull();
    expect(checkMissionListQuery({ year: null })).toBeNull();
    expect(checkMissionListQuery({})).toBeNull();
  });

  it('refuse une année mal formée ou hors plage', () => {
    for (const year of [
      '19',
      '2019a',
      '20190',
      ' 2019',
      2019,
      '1899',
      '2101',
    ]) {
      expect(checkMissionListQuery({ year })).not.toBeNull();
    }
  });

  it('refuse « Sans lien » qui n’est pas un booléen', () => {
    expect(checkMissionListQuery({ withoutLink: 'oui' })).not.toBeNull();
    expect(checkMissionListQuery({ withoutLink: true })).toBeNull();
    expect(checkMissionListQuery({ withoutLink: undefined })).toBeNull();
  });

  const rows = [
    row('1', 'Élise Dupont', null, '2019-07-01'),
    row('2', 'Marc Martin', null, '2024-01-15'),
    row('3', 'Jean Élu', null, '2019-03-02'),
    row(
      '4',
      'Ana Lys',
      {
        decision: 'information_fausse',
        endDate: null,
        sourceUrl: null,
        missionSubject: null,
        note: null,
        decidedBy: 'a@b.test',
        decidedAt: '2026-12-10T10:00:00.000Z',
      },
      '2019-11-20',
    ),
  ];

  it('filtre sans que les années proposées dépendent de l’année choisie', () => {
    const page = composeMissionList(rows, {
      decision: 'toutes',
      search: '',
      page: 1,
      pageSize: 25,
      year: '2019',
    });
    expect(page.rows.map((r) => r.mandateId)).toEqual(['1', '3', '4']);
    expect(page.total).toBe(3);
    expect(page.startYears).toEqual(['2024', '2019']);
  });

  it('« Sans lien » et décision se combinent, années issues de la décision', () => {
    const page = composeMissionList(rows, {
      decision: 'a_traiter',
      search: '',
      page: 1,
      pageSize: 25,
      withoutLink: true,
    });
    expect(page.rows.map((r) => r.mandateId)).toEqual(['1', '2', '3']);
    expect(page.startYears).toEqual(['2024', '2019']);
  });

  it('pagine et borne la page, taille 25 ou 50 seulement', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      row(String(i), `Nom${String(i).padStart(2, '0')} Test`),
    );
    const p = composeMissionList(many, {
      decision: 'toutes',
      search: '',
      page: 9,
      pageSize: 999,
    });
    expect(p.pageCount).toBe(2);
    expect(p.page).toBe(2);
    expect(p.rows).toHaveLength(5);
  });
});
