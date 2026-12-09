/**
 * Tests de an-scrutins.ts : archives fabriquées en mémoire (adm-zip) aux deux
 * dispositions réelles de l'AN — un fichier par scrutin (législatures 15 à
 * 17) et un fichier agrégé (législature 14) —, avec les variantes de clés
 * relevées le 08/12/2026 dans les archives des législatures 14 et 16.
 */
import { describe, it, expect, vi } from 'vitest';
import AdmZip from 'adm-zip';
import {
  fetchScrutins,
  AN_SCRUTINS_SOURCES,
  CURRENT_LEGISLATURE,
  HISTORICAL_LEGISLATURES,
  SCRUTINS_URL,
} from './an-scrutins.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

/** Scrutin au format de la 17e : clés au pluriel, numPlace présent. */
function scrutin17(uid: string) {
  return {
    uid,
    numero: '12',
    dateScrutin: '2026-11-17',
    titre: "l'article premier du projet de loi",
    typeVote: { libelleTypeVote: 'scrutin public ordinaire' },
    sort: { code: 'adopté' },
    objet: { dossierLegislatif: { dossierRef: 'DLR5L17N1' } },
    demandeur: { texte: 'Président du groupe X' },
    ventilationVotes: {
      organe: {
        groupes: {
          groupe: [
            {
              organeRef: 'PO845401',
              nombreMembresGroupe: '123',
              vote: {
                positionMajoritaire: 'pour',
                decompteVoix: {
                  pour: '2',
                  contre: '0',
                  abstentions: '1',
                  nonVotants: '0',
                },
                decompteNominatif: {
                  pours: {
                    votant: [
                      { acteurRef: 'PA1', numPlace: '101' },
                      { acteurRef: 'PA2', numPlace: '102' },
                    ],
                  },
                  contres: null,
                  abstentions: { votant: { acteurRef: 'PA3' } },
                  nonVotants: null,
                },
              },
            },
          ],
        },
      },
    },
  };
}

/** Scrutin au format de la 14e : clés au singulier, bucket vide "0". */
function scrutin14(uid: string) {
  return {
    uid,
    numero: '1',
    dateScrutin: '2012-07-03',
    titre: 'la déclaration de politique générale',
    typeVote: { libelleTypeVote: 'scrutin à la tribune' },
    sort: { code: 'adopté' },
    ventilationVotes: {
      organe: {
        groupes: {
          groupe: {
            organeRef: 'PO656002',
            nombreMembresGroupe: '297',
            vote: {
              positionMajoritaire: 'pour',
              decompteVoix: {
                pour: '1',
                contre: '1',
                abstention: '1',
                nonVotant: '1',
              },
              decompteNominatif: {
                pour: { votant: { acteurRef: 'PA10', mandatRef: 'PM1' } },
                contre: { votant: [{ acteurRef: 'PA11', mandatRef: 'PM2' }] },
                abstentions: { votant: { acteurRef: 'PA12' } },
                nonVotants: '0',
              },
            },
          },
        },
      },
    },
  };
}

function zipResponse(zip: AdmZip, contentLength?: number): Response {
  const buffer = zip.toBuffer();
  return new Response(buffer, {
    status: 200,
    headers: {
      'content-length': String(contentLength ?? buffer.length),
    },
  });
}

describe('AN_SCRUTINS_SOURCES', () => {
  it('pointe vers l’archive de chaque législature (noms d’archive propres aux 14e et 15e)', () => {
    expect(AN_SCRUTINS_SOURCES[14]).toMatch(
      /\/14\/loi\/scrutins\/Scrutins_XIV\.json\.zip$/,
    );
    expect(AN_SCRUTINS_SOURCES[15]).toMatch(
      /\/15\/loi\/scrutins\/Scrutins_XV\.json\.zip$/,
    );
    expect(AN_SCRUTINS_SOURCES[16]).toMatch(
      /\/16\/loi\/scrutins\/Scrutins\.json\.zip$/,
    );
    expect(SCRUTINS_URL).toBe(AN_SCRUTINS_SOURCES[CURRENT_LEGISLATURE]);
    expect(HISTORICAL_LEGISLATURES).toEqual([14, 15, 16]);
  });
});

describe('fetchScrutins', () => {
  it('lit un fichier par scrutin sous json/ et garde le groupe de chaque votant', async () => {
    const zip = new AdmZip();
    zip.addFile(
      'json/VTANR5L17V12.json',
      Buffer.from(JSON.stringify({ scrutin: scrutin17('VTANR5L17V12') })),
    );
    const fetchFn = vi.fn().mockResolvedValue(zipResponse(zip));

    const [result] = await fetchScrutins(fetchFn);

    expect(fetchFn).toHaveBeenCalledWith(SCRUTINS_URL);
    expect(result.uid).toBe('VTANR5L17V12');
    expect(result.dossierRef).toBe('DLR5L17N1');
    expect(result.votants).toEqual([
      {
        acteurRef: 'PA1',
        position: 'pour',
        seatNumber: 101,
        groupOrganeRef: 'PO845401',
      },
      {
        acteurRef: 'PA2',
        position: 'pour',
        seatNumber: 102,
        groupOrganeRef: 'PO845401',
      },
      {
        acteurRef: 'PA3',
        position: 'abstention',
        seatNumber: null,
        groupOrganeRef: 'PO845401',
      },
    ]);
    expect(result.groupPositions[0]).toMatchObject({
      organeRef: 'PO845401',
      memberCount: 123,
      votesFor: 2,
      votesAbstain: 1,
    });
  });

  it('lit l’archive agrégée de la 14e et ses clés au singulier', async () => {
    const zip = new AdmZip();
    zip.addFile(
      'Scrutins_XIV.json',
      Buffer.from(
        JSON.stringify({
          scrutins: {
            scrutin: [scrutin14('VTANR5L14V1'), scrutin14('VTANR5L14V2')],
          },
        }),
      ),
    );
    const fetchFn = vi.fn().mockResolvedValue(zipResponse(zip));

    const results = await fetchScrutins(fetchFn, 14);

    expect(fetchFn).toHaveBeenCalledWith(AN_SCRUTINS_SOURCES[14]);
    expect(results.map((s) => s.uid)).toEqual(['VTANR5L14V1', 'VTANR5L14V2']);
    expect(results[0].votants).toEqual([
      {
        acteurRef: 'PA10',
        position: 'pour',
        seatNumber: null,
        groupOrganeRef: 'PO656002',
      },
      {
        acteurRef: 'PA11',
        position: 'contre',
        seatNumber: null,
        groupOrganeRef: 'PO656002',
      },
      {
        acteurRef: 'PA12',
        position: 'abstention',
        seatNumber: null,
        groupOrganeRef: 'PO656002',
      },
    ]);
    expect(results[0].groupPositions[0]).toMatchObject({
      votesFor: 1,
      votesAgainst: 1,
      votesAbstain: 1,
      votesAbsent: 1,
    });
  });

  // Garde le passage de `unzipper.Extract` à `Open.buffer` (utils/zip.ts) :
  // la lecture en flux des en-têtes locaux n'extrayait que 2 121 à 2 186
  // scrutins sur 4 417, sans erreur et sans deux fois le même nombre. Les
  // 3 000 entrées sont calibrées sur cette échelle réelle : ne pas les
  // baisser, le défaut ne se montrait qu'au volume.
  //
  // D'où un test lourd — 3 000 fichiers vraiment écrits puis relus : 2,3 s
  // seul, et il dépassait le délai par défaut de 5 s dès que les workers
  // Vitest se disputaient le processeur (échecs intermittents sur `main`,
  // 5 154 et 5 219 ms). Alléger la charge utile ne sert à rien, le coût est
  // l'extraction : à charge minimale, les 3 000 entrées prennent toujours
  // 3,5 s. D'où un délai propre à ce test, large pour tenir sous charge.
  it('lit tous les scrutins d’une grosse archive (extraction par répertoire central)', async () => {
    const zip = new AdmZip();
    const count = 3000;
    for (let i = 1; i <= count; i++) {
      zip.addFile(
        `json/VTANR5L15V${i}.json`,
        Buffer.from(JSON.stringify({ scrutin: scrutin17(`VTANR5L15V${i}`) })),
      );
    }
    const fetchFn = vi.fn().mockResolvedValue(zipResponse(zip));

    const results = await fetchScrutins(fetchFn, 15);

    expect(results).toHaveLength(count);
  }, 30_000);

  it('lève sur une archive tronquée plutôt que d’ingérer une partie des scrutins', async () => {
    const zip = new AdmZip();
    zip.addFile(
      'json/VTANR5L16V1.json',
      Buffer.from(JSON.stringify({ scrutin: scrutin17('VTANR5L16V1') })),
    );
    const fetchFn = vi
      .fn()
      .mockResolvedValue(zipResponse(zip, zip.toBuffer().length + 1000));

    await expect(fetchScrutins(fetchFn, 16)).rejects.toThrow(/tronqué/);
  });

  it('refuse une législature sans archive connue', async () => {
    const fetchFn = vi.fn();
    await expect(fetchScrutins(fetchFn, 13)).rejects.toThrow(/13/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
