/**
 * Tests de an-activite.ts : les deux ZIP AN sont fabriqués en mémoire
 * (adm-zip) et servis par un fetch simulé indexé par URL.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fetchActivities,
  fetchActivitiesForLegislature,
  QUESTIONS_ECRITES_URL,
  QUESTIONS_GOUVERNEMENT_URL,
  QUESTIONS_HISTORY_SOURCES,
  streamBundleQuestions,
} from './an-activite.js';
import AdmZip from 'adm-zip';

function makeQuestionJson(
  uid: string,
  acteurRef: string,
  opts: {
    type?: 'QE' | 'QG';
    rubrique?: string;
    analyse?: string;
    dateJO?: string;
    useFallbackDate?: boolean;
    responseText?: string;
    responseDateJO?: string;
    ministry?: string;
  } = {},
): unknown {
  const {
    type = 'QE',
    rubrique = 'logement',
    analyse = 'Réforme du logement social',
    dateJO = '2025-03-15',
    useFallbackDate = false,
    responseText,
    responseDateJO,
    ministry,
  } = opts;

  return {
    question: {
      uid,
      type,
      indexationAN: {
        rubrique,
        analyses: { analyse },
      },
      auteur: {
        identite: { acteurRef, mandatRef: 'PM000001' },
        groupe: { organeRef: 'PO845407', abrege: 'EPR' },
      },
      minInt: ministry
        ? { organeRef: 'PO847661', abrege: 'Min', developpe: ministry }
        : undefined,
      textesQuestion: useFallbackDate
        ? null
        : {
            texteQuestion: {
              infoJO: { typeJO: 'JO_QUESTION', dateJO },
              texte: 'Question text...',
            },
          },
      textesReponse: responseText
        ? {
            texteReponse: {
              infoJO: { typeJO: 'JO_QUESTION', dateJO: responseDateJO },
              texte: responseText,
            },
          }
        : undefined,
      minAttribs: {
        minAttrib: {
          infoJO: { typeJO: 'JO_DEBAT', dateJO },
        },
      },
    },
  };
}

function buildZipBuffer(questions: { uid: string; data: unknown }[]): Buffer {
  const zip = new AdmZip();
  for (const question of questions) {
    zip.addFile(
      `json/${question.uid}.json`,
      Buffer.from(JSON.stringify(question.data)),
    );
  }
  return zip.toBuffer();
}

function mockFetch(urlMap: Map<string, Buffer>, status = 200): typeof fetch {
  return vi.fn().mockImplementation((url: string) => {
    const buffer = urlMap.get(url) ?? buildZipBuffer([]);
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Internal Server Error',
      arrayBuffer: () =>
        Promise.resolve(
          buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteOffset + buffer.byteLength,
          ),
        ),
    });
  }) as unknown as typeof fetch;
}

function defaultUrlMap(
  qeQuestions: { uid: string; data: unknown }[] = [],
  qgQuestions: { uid: string; data: unknown }[] = [],
): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  map.set(QUESTIONS_ECRITES_URL, buildZipBuffer(qeQuestions));
  map.set(QUESTIONS_GOUVERNEMENT_URL, buildZipBuffer(qgQuestions));
  return map;
}

describe('AN activité client', () => {
  it('parses written questions and groups by deputy', async () => {
    const q1 = makeQuestionJson('QE001', 'PA100001', {
      rubrique: 'logement',
      analyse: 'Réforme du logement social',
      dateJO: '2025-03-15',
    });
    const q2 = makeQuestionJson('QE002', 'PA100001', {
      rubrique: 'santé',
      analyse: 'Accès aux soins',
      dateJO: '2025-04-10',
    });
    const q3 = makeQuestionJson('QE003', 'PA100002', {
      rubrique: 'éducation',
      analyse: 'Carte scolaire',
      dateJO: '2025-05-01',
    });

    const urlMap = defaultUrlMap(
      [
        { uid: 'QE001', data: q1 },
        { uid: 'QE002', data: q2 },
        { uid: 'QE003', data: q3 },
      ],
      [],
    );

    const result = await fetchActivities(mockFetch(urlMap));

    expect(result).toHaveLength(2);

    const dep1 = result.find((d) => d.id_an === 'PA100001');
    expect(dep1).toBeDefined();
    expect(dep1!.activities).toHaveLength(2);
    expect(dep1!.activities[0].type).toBe('written_question');
    expect(dep1!.activities[0].title).toBe('Réforme du logement social');

    const dep2 = result.find((d) => d.id_an === 'PA100002');
    expect(dep2!.activities).toHaveLength(1);
    expect(dep2!.activities[0].date).toBe('2025-05-01');
  });

  it('parses oral questions (questions au gouvernement)', async () => {
    const qg = makeQuestionJson('QG001', 'PA100001', {
      type: 'QG',
      rubrique: 'outre-mer',
      analyse: 'Continuité territoriale',
      dateJO: '2025-02-12',
      useFallbackDate: true,
    });

    const urlMap = defaultUrlMap([], [{ uid: 'QG001', data: qg }]);
    const result = await fetchActivities(mockFetch(urlMap));

    expect(result).toHaveLength(1);
    expect(result[0].activities[0].type).toBe('oral_question');
    expect(result[0].activities[0].title).toBe('Continuité territoriale');
    expect(result[0].activities[0].date).toBe('2025-02-12');
  });

  it('merges activities from both question types', async () => {
    const qe = makeQuestionJson('QE010', 'PA100001', {
      analyse: 'Question écrite',
      dateJO: '2025-01-01',
    });
    const qg = makeQuestionJson('QG010', 'PA100001', {
      type: 'QG',
      analyse: 'Question orale',
      dateJO: '2025-02-01',
    });

    const urlMap = defaultUrlMap(
      [{ uid: 'QE010', data: qe }],
      [{ uid: 'QG010', data: qg }],
    );
    const result = await fetchActivities(mockFetch(urlMap));

    expect(result).toHaveLength(1);
    expect(result[0].activities).toHaveLength(2);
    const types = result[0].activities.map((a) => a.type).sort();
    expect(types).toEqual(['oral_question', 'written_question']);
  });

  it('throws on HTTP error', async () => {
    const urlMap = new Map<string, Buffer>();
    await expect(fetchActivities(mockFetch(urlMap, 500))).rejects.toThrow(
      'AN activité API error: 500',
    );
  });

  it('uses rubrique as fallback title when analyse is missing', async () => {
    const question = makeQuestionJson('QE020', 'PA100001', {
      rubrique: 'agriculture',
      analyse: '',
      dateJO: '2025-06-01',
    });

    const urlMap = defaultUrlMap([{ uid: 'QE020', data: question }], []);
    const result = await fetchActivities(mockFetch(urlMap));

    expect(result[0].activities[0].title).toBe('agriculture');
  });

  it('skips questions without acteurRef', async () => {
    const badQuestion = {
      question: {
        uid: 'QE030',
        type: 'QE',
        indexationAN: { rubrique: 'test', analyses: { analyse: 'Test' } },
        auteur: { identite: {} },
        textesQuestion: {
          texteQuestion: {
            infoJO: { dateJO: '2025-01-01' },
          },
        },
      },
    };

    const urlMap = defaultUrlMap([{ uid: 'QE030', data: badQuestion }], []);
    const result = await fetchActivities(mockFetch(urlMap));

    expect(result).toHaveLength(0);
  });

  it('skips questions without extractable date', async () => {
    const noDateQuestion = {
      question: {
        uid: 'QE040',
        type: 'QE',
        indexationAN: { rubrique: 'test', analyses: { analyse: 'Test' } },
        auteur: { identite: { acteurRef: 'PA100001' } },
        textesQuestion: null,
        minAttribs: null,
      },
    };

    const urlMap = defaultUrlMap([{ uid: 'QE040', data: noDateQuestion }], []);
    const result = await fetchActivities(mockFetch(urlMap));

    expect(result).toHaveLength(0);
  });

  it('extracts question text, response text, response date and ministry', async () => {
    const question = makeQuestionJson('QE050', 'PA100001', {
      analyse: 'Test enrichi',
      dateJO: '2025-06-01',
      responseText: 'Réponse du gouvernement.',
      responseDateJO: '2025-07-15',
      ministry: "Ministère de l'intérieur",
    });

    const urlMap = defaultUrlMap([{ uid: 'QE050', data: question }], []);
    const result = await fetchActivities(mockFetch(urlMap));

    const activity = result[0].activities[0];
    expect(activity.questionText).toBe('Question text...');
    expect(activity.responseText).toBe('Réponse du gouvernement.');
    expect(activity.responseDate).toBe('2025-07-15');
    expect(activity.ministry).toBe("Ministère de l'intérieur");
  });

  it('handles questions without response', async () => {
    const question = makeQuestionJson('QE060', 'PA100001', {
      analyse: 'Sans réponse',
      dateJO: '2025-06-01',
    });

    const urlMap = defaultUrlMap([{ uid: 'QE060', data: question }], []);
    const result = await fetchActivities(mockFetch(urlMap));

    const activity = result[0].activities[0];
    expect(activity.questionText).toBe('Question text...');
    expect(activity.responseText).toBeUndefined();
    expect(activity.responseDate).toBeUndefined();
    expect(activity.ministry).toBeUndefined();
  });

  it('returns empty for empty ZIPs', async () => {
    const urlMap = defaultUrlMap([], []);
    const result = await fetchActivities(mockFetch(urlMap));
    expect(result).toHaveLength(0);
  });

  it.each([15, 16])(
    'non-régression : archives de la législature %i au format json/',
    async (legislature) => {
      const sources = QUESTIONS_HISTORY_SOURCES[legislature];
      const urlMap = new Map<string, Buffer>([
        [
          sources.ecrites,
          buildZipBuffer([
            {
              uid: 'QE1',
              data: makeQuestionJson('QE1', 'PA100001', {}),
            },
          ]),
        ],
        [
          sources.gouvernement,
          buildZipBuffer([
            {
              uid: 'QG1',
              data: makeQuestionJson('QG1', 'PA100002', {
                type: 'QG',
                useFallbackDate: true,
              }),
            },
          ]),
        ],
      ]);

      const result = await fetchActivitiesForLegislature(
        legislature,
        mockFetch(urlMap),
      );

      expect(result.map((d) => d.id_an).sort()).toEqual([
        'PA100001',
        'PA100002',
      ]);
    },
  );
});

/** Bundle façon législature 14 : un tableau `question` par clé de premier niveau. */
function makeBundle(): string {
  const q = (uid: string, acteurRef: string, analyse: string) =>
    (makeQuestionJson(uid, acteurRef, { analyse }) as { question: unknown })
      .question;
  return JSON.stringify({
    questionsEcrites: {
      question: [
        q('QE1', 'PA100001', 'Texte "guillemets", { accolades } ] et é'),
        q('QE2', 'PA100002', 'Ligne\navec retour \\ antislash'),
      ],
    },
    autreCle: {
      question: [q('QE3', 'PA100001', 'Troisième')],
    },
    sansQuestion: { question: null, numero: 3.5e2, actif: true },
    tableauVide: { question: [] },
  });
}

/** Découpe un texte en morceaux de `size` caractères (frontières d'octets). */
async function* inChunks(text: string, size: number): AsyncGenerator<string> {
  for (let i = 0; i < text.length; i += size) {
    yield text.slice(i, i + size);
  }
}

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of source) out.push(item);
  return out;
}

describe('streamBundleQuestions (législature 14)', () => {
  it('yields every question of every wrapper, in order, whatever the chunking', async () => {
    const bundle = makeBundle();
    const expected = Object.values(
      JSON.parse(bundle) as Record<string, { question?: unknown[] | null }>,
    ).flatMap((w) => (Array.isArray(w?.question) ? w.question : []));

    for (const size of [1, 7, 64, bundle.length]) {
      const streamed: unknown[] = [];
      for await (const question of streamBundleQuestions(
        inChunks(bundle, size),
      )) {
        streamed.push(question);
      }
      expect(streamed).toEqual(expected);
    }
    expect(expected).toHaveLength(3);
  });

  it('throws on a truncated bundle instead of yielding partial data silently', async () => {
    const bundle = makeBundle();
    const truncated = bundle.slice(0, Math.floor(bundle.length * 0.6));
    await expect(
      collect(streamBundleQuestions(inChunks(truncated, 50))),
    ).rejects.toThrow(/tronqué|mal formé/);
  });

  it('throws on an empty bundle', async () => {
    await expect(
      collect(streamBundleQuestions(inChunks('', 10))),
    ).rejects.toThrow(/vide/);
  });

  it('reads the legislature 14 bundle archive end to end', async () => {
    const zip = new AdmZip();
    zip.addFile('Questions_ecrites_XIV.json', Buffer.from(makeBundle()));
    const sources = QUESTIONS_HISTORY_SOURCES[14];
    const urlMap = new Map<string, Buffer>([[sources.ecrites, zip.toBuffer()]]);

    const result = await fetchActivitiesForLegislature(14, mockFetch(urlMap));

    const dep1 = result.find((d) => d.id_an === 'PA100001');
    expect(dep1!.activities.map((a) => a.title)).toEqual([
      'Texte "guillemets", { accolades } ] et é',
      'Troisième',
    ]);
    expect(dep1!.activities[0].type).toBe('written_question');
    const dep2 = result.find((d) => d.id_an === 'PA100002');
    expect(dep2!.activities[0].title).toBe('Ligne\navec retour \\ antislash');
    expect(result).toHaveLength(2);
  });
});
