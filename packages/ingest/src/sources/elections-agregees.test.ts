// Tests des lecteurs des CSV « Données des élections agrégées » (data.gouv.fr) :
// en-têtes réels (schéma du 04/02/2026, fichier du 07/07/2026), fichiers
// fictifs construits en mémoire (communes et candidats inventés).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertColumns,
  CANDIDATES_EXPECTED_COLUMNS,
  CANDIDATES_RESULTS_URL,
  GENERAL_EXPECTED_COLUMNS,
  GENERAL_RESULTS_URL,
  streamCsv,
} from './elections-agregees.js';
import { fetchLegislativeElections } from './legislative-elections.js';
import { fetchMunicipalElections } from './municipal-elections.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const GENERAL_HEADER =
  'id_election;id_brut_miom;code_departement;libelle_departement;code_canton;libelle_canton;' +
  'code_commune;libelle_commune;code_circonscription;libelle_circonscription;code_bv;inscrits;' +
  'abstentions;votants;blancs;nuls;exprimes;ratio_abstentions_inscrits;ratio_votants_inscrits;' +
  'ratio_blancs_inscrits;ratio_blancs_votants;ratio_nuls_inscrits;ratio_nuls_votants;' +
  'ratio_exprimes_inscrits;ratio_exprimes_votants';

const CANDIDATES_HEADER =
  'id_election;id_brut_miom;code_departement;code_commune;code_bv;no_panneau;voix;' +
  'ratio_voix_inscrits;ratio_voix_exprimes;nuance;sexe;nom;prenom;liste;libelle_abrege_liste;' +
  'libelle_etendu_liste;nom_tete_liste;binome';

/** Ligne générale fictive (25 champs, ratios laissés vides). */
function generalRow(p: {
  electionId: string;
  commune: string;
  communeName: string;
  bv: string;
  inscrits: number;
  abstentions: number;
  votants: number;
  blancs: number;
  nuls: number;
  exprimes: number;
}): string {
  return [
    p.electionId,
    `99_${p.commune}_${p.bv}`,
    '99',
    'Département fictif',
    '',
    '',
    p.commune,
    p.communeName,
    '',
    '',
    p.bv,
    p.inscrits,
    p.abstentions,
    p.votants,
    p.blancs,
    p.nuls,
    p.exprimes,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ].join(';');
}

/** Ligne candidat fictive (18 champs). */
function candidateRow(p: {
  electionId: string;
  commune: string;
  bv: string;
  panneau: number;
  voix: number;
  nuance: string;
  nom: string;
  prenom: string;
}): string {
  return [
    p.electionId,
    `99_${p.commune}_${p.bv}`,
    '99',
    p.commune,
    p.bv,
    p.panneau,
    p.voix,
    '',
    '',
    p.nuance,
    'F',
    p.nom,
    p.prenom,
    `Liste ${p.nom}`,
    `Liste ${p.nom} court`,
    `Liste ${p.nom} étendu`,
    p.nom,
    '',
  ].join(';');
}

/** Flux HTTP simulé : le corps est servi en morceaux de taille arbitraire. */
function fakeResponse(text: string, chunkSize = 97): Response {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        controller.enqueue(bytes.slice(i, i + chunkSize));
      }
      controller.close();
    },
  });
  return { ok: true, status: 200, body } as unknown as Response;
}

/** Remplace fetch : une réponse par URL, selon le fichier demandé. */
function stubFiles(files: Record<string, string>): ReturnType<typeof vi.fn> {
  const mock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const text = files[url];
    if (text === undefined)
      return { ok: false, status: 404, body: null } as unknown as Response;
    return fakeResponse(text);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('assertColumns', () => {
  it('accepte les en-têtes réels aux positions attendues', () => {
    expect(() =>
      assertColumns(
        GENERAL_HEADER.split(';'),
        GENERAL_EXPECTED_COLUMNS,
        'general',
      ),
    ).not.toThrow();
    expect(() =>
      assertColumns(
        CANDIDATES_HEADER.split(';'),
        CANDIDATES_EXPECTED_COLUMNS,
        'candidats',
      ),
    ).not.toThrow();
  });

  it('échoue et nomme la colonne décalée si le format amont change', () => {
    // Une colonne ajoutée en tête décale toutes les positions lues.
    const shifted = ['nouvelle_colonne', ...GENERAL_HEADER.split(';')];
    expect(() =>
      assertColumns(shifted, GENERAL_EXPECTED_COLUMNS, 'general_results.csv'),
    ).toThrow(
      /general_results\.csv.*colonne 0 : attendu « id_election », lu « nouvelle_colonne »/,
    );
  });
});

describe('assertColumns (variantes d’en-tête)', () => {
  const headerFields = CANDIDATES_HEADER.split(';');

  it('échoue sur un en-tête réordonné, en nommant la colonne', () => {
    const swapped = [...headerFields];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    expect(() =>
      assertColumns(swapped, CANDIDATES_EXPECTED_COLUMNS, 'candidats'),
    ).toThrow(/colonne 0 : attendu « id_election », lu « id_brut_miom »/);
  });

  it('échoue sur une colonne manquante, en nommant le premier écart', () => {
    const missing = headerFields.filter((name) => name !== 'code_commune');
    expect(() =>
      assertColumns(missing, CANDIDATES_EXPECTED_COLUMNS, 'candidats'),
    ).toThrow(/colonne 3 : attendu « code_commune », lu « code_bv »/);
  });

  it('échoue sur une différence de casse', () => {
    const cased = [...headerFields];
    cased[0] = 'Id_election';
    expect(() =>
      assertColumns(cased, CANDIDATES_EXPECTED_COLUMNS, 'candidats'),
    ).toThrow(/attendu « id_election », lu « Id_election »/);
  });

  it('échoue sur un BOM en tête, rendu visible dans le message', () => {
    const bom = ['\ufeffid_election', ...headerFields.slice(1)];
    expect(() =>
      assertColumns(bom, CANDIDATES_EXPECTED_COLUMNS, 'candidats'),
    ).toThrow(/attendu « id_election », lu « \\ufeffid_election »/);
  });
});

/** Serveur HTTP local (127.0.0.1) : une route par chemin, sans réseau externe. */
async function localServer(
  handler: Parameters<typeof createServer>[1],
): Promise<{ url: (path: string) => string; close: () => void }> {
  const server: Server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (path) => `http://127.0.0.1:${port}${path}`,
    close: () => server.close(),
  };
}

describe('streamCsv (réseau réel, serveur local)', () => {
  const candidateLine = candidateRow({
    electionId: '2022_legi_t1',
    commune: '99001',
    bv: '0001',
    panneau: 1,
    voix: 4,
    nuance: 'DIV',
    nom: 'Redirige',
    prenom: 'Epsilon',
  });
  const body = `${CANDIDATES_HEADER}\n${candidateLine}\n`;

  it('suit une redirection 302 vers le fichier', async () => {
    const server = await localServer((req, res) => {
      if (req.url === '/ressource') {
        res.writeHead(302, { Location: '/stockage/fichier.csv' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Length': String(Buffer.byteLength(body)) });
      res.end(body);
    });
    try {
      const lines: string[][] = [];
      await streamCsv(
        server.url('/ressource'),
        '_legi_',
        CANDIDATES_EXPECTED_COLUMNS,
        (f) => lines.push(f),
      );
      expect(lines).toHaveLength(1);
      expect(lines[0][11]).toBe('Redirige');
    } finally {
      server.close();
    }
  });

  it('lève une erreur si la réponse est tronquée en cours de flux', async () => {
    const server = await localServer((_req, res) => {
      res.writeHead(200, {
        'Content-Length': String(Buffer.byteLength(body)),
      });
      res.write(body.slice(0, 120));
      setTimeout(() => res.destroy(), 50);
    });
    try {
      const lines: string[][] = [];
      await expect(
        streamCsv(
          server.url('/tronque'),
          '_legi_',
          CANDIDATES_EXPECTED_COLUMNS,
          (f) => lines.push(f),
        ),
      ).rejects.toThrow();
    } finally {
      server.close();
    }
  });
});

describe('streamCsv', () => {
  it('ne retient que les lignes contenant le filtre, quel que soit le découpage en morceaux', async () => {
    const text = [
      CANDIDATES_HEADER,
      candidateRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        bv: '0001',
        panneau: 1,
        voix: 10,
        nuance: 'DIV',
        nom: 'Fictif',
        prenom: 'Alpha',
      }),
      candidateRow({
        electionId: '2022_pres_t1',
        commune: '99001',
        bv: '0001',
        panneau: 1,
        voix: 5,
        nuance: 'DIV',
        nom: 'Autre',
        prenom: 'Beta',
      }),
      candidateRow({
        electionId: '2022_legi_t2',
        commune: '99002',
        bv: '0002',
        panneau: 2,
        voix: 7,
        nuance: 'DIV',
        nom: 'Test',
        prenom: 'Gamma',
      }),
    ].join('\n');
    stubFiles({ [CANDIDATES_RESULTS_URL]: text + '\n' });

    const lines: string[][] = [];
    await streamCsv(
      CANDIDATES_RESULTS_URL,
      '_legi_',
      CANDIDATES_EXPECTED_COLUMNS,
      (f) => lines.push(f),
    );

    expect(lines.map((f) => f[0])).toEqual(['2022_legi_t1', '2022_legi_t2']);
    expect(lines[1][6]).toBe('7');
  });

  it('lit une dernière ligne sans retour chariot final', async () => {
    const row = candidateRow({
      electionId: '2022_legi_t1',
      commune: '99001',
      bv: '0001',
      panneau: 1,
      voix: 3,
      nuance: 'DIV',
      nom: 'Fin',
      prenom: 'Delta',
    });
    stubFiles({ [CANDIDATES_RESULTS_URL]: `${CANDIDATES_HEADER}\n${row}` });

    const lines: string[][] = [];
    await streamCsv(
      CANDIDATES_RESULTS_URL,
      '_legi_',
      CANDIDATES_EXPECTED_COLUMNS,
      (f) => lines.push(f),
    );
    expect(lines).toHaveLength(1);
  });

  it('rejette un fichier vide', async () => {
    stubFiles({ [CANDIDATES_RESULTS_URL]: '' });
    await expect(
      streamCsv(
        CANDIDATES_RESULTS_URL,
        '_legi_',
        CANDIDATES_EXPECTED_COLUMNS,
        () => {},
      ),
    ).rejects.toThrow(/Fichier vide/);
  });

  it('rejette une réponse HTTP en erreur', async () => {
    stubFiles({});
    await expect(
      streamCsv(
        CANDIDATES_RESULTS_URL,
        '_legi_',
        CANDIDATES_EXPECTED_COLUMNS,
        () => {},
      ),
    ).rejects.toThrow(/HTTP 404/);
  });
});

describe('fetchLegislativeElections', () => {
  it('lit les deux fichiers aux URL data.gouv.fr, additionne les bureaux et calcule les ratios', async () => {
    const general = [
      GENERAL_HEADER,
      generalRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        communeName: 'Commune Fictive',
        bv: '0001',
        inscrits: 100,
        abstentions: 40,
        votants: 60,
        blancs: 2,
        nuls: 3,
        exprimes: 55,
      }),
      generalRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        communeName: 'Commune Fictive',
        bv: '0002',
        inscrits: 200,
        abstentions: 80,
        votants: 120,
        blancs: 4,
        nuls: 6,
        exprimes: 110,
      }),
      generalRow({
        electionId: '2022_muni_t1',
        commune: '99001',
        communeName: 'Commune Fictive',
        bv: '0001',
        inscrits: 999,
        abstentions: 0,
        votants: 999,
        blancs: 0,
        nuls: 0,
        exprimes: 999,
      }),
    ].join('\n');
    const candidates = [
      CANDIDATES_HEADER,
      candidateRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        bv: '0001',
        panneau: 1,
        voix: 30,
        nuance: 'ENS',
        nom: 'Premier',
        prenom: 'Un',
      }),
      candidateRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        bv: '0002',
        panneau: 1,
        voix: 50,
        nuance: 'ENS',
        nom: 'Premier',
        prenom: 'Un',
      }),
      candidateRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        bv: '0002',
        panneau: 2,
        voix: 30,
        nuance: 'DVG',
        nom: 'Second',
        prenom: 'Deux',
      }),
    ].join('\n');
    const mock = stubFiles({
      [GENERAL_RESULTS_URL]: general + '\n',
      [CANDIDATES_RESULTS_URL]: candidates + '\n',
    });

    const results = await fetchLegislativeElections();

    expect(mock.mock.calls.map((c) => String(c[0]))).toEqual([
      GENERAL_RESULTS_URL,
      CANDIDATES_RESULTS_URL,
    ]);
    expect(results).toHaveLength(1);
    const [r] = results;
    expect(r).toMatchObject({
      electionId: '2022_legi_t1',
      round: 1,
      electionDate: '2022-06-12',
      communeCode: '99001',
      inscrits: 300,
      votants: 180,
      exprimes: 165,
    });
    // Premier : 80 voix sur 300 inscrits (26.67 %) et 165 exprimés (48.48 %) ; second classé derrière.
    expect(r.candidates.map((c) => [c.nom, c.voix])).toEqual([
      ['Premier', 80],
      ['Second', 30],
    ]);
    expect(r.candidates[0].ratioInscrits).toBe(26.67);
    expect(r.candidates[0].ratioExprimes).toBe(48.48);
  });

  it('échoue si l’en-tête du fichier général a changé', async () => {
    const general = [
      'colonne_inattendue;' + GENERAL_HEADER,
      generalRow({
        electionId: '2022_legi_t1',
        commune: '99001',
        communeName: 'Commune Fictive',
        bv: '0001',
        inscrits: 1,
        abstentions: 0,
        votants: 1,
        blancs: 0,
        nuls: 0,
        exprimes: 1,
      }),
    ].join('\n');
    stubFiles({
      [GENERAL_RESULTS_URL]: general,
      [CANDIDATES_RESULTS_URL]: CANDIDATES_HEADER + '\n',
    });

    await expect(fetchLegislativeElections()).rejects.toThrow(
      /En-tête de .*modifié en amont/,
    );
  });
});

describe('fetchMunicipalElections', () => {
  it('retient les lignes municipales et lit le nom de liste en colonne 15 puis 14', async () => {
    const general = [
      GENERAL_HEADER,
      generalRow({
        electionId: '2020_muni_t1',
        commune: '99003',
        communeName: 'Commune Muni',
        bv: '0001',
        inscrits: 50,
        abstentions: 20,
        votants: 30,
        blancs: 1,
        nuls: 1,
        exprimes: 28,
      }),
    ].join('\n');
    const candidates = [
      CANDIDATES_HEADER,
      candidateRow({
        electionId: '2020_muni_t1',
        commune: '99003',
        bv: '0001',
        panneau: 1,
        voix: 14,
        nuance: 'DIV',
        nom: 'Maire',
        prenom: 'Fictif',
      }),
    ].join('\n');
    stubFiles({
      [GENERAL_RESULTS_URL]: general + '\n',
      [CANDIDATES_RESULTS_URL]: candidates + '\n',
    });

    const results = await fetchMunicipalElections();

    expect(results).toHaveLength(1);
    expect(results[0].round).toBe(1);
    expect(results[0].candidates[0]).toMatchObject({
      nom: 'Maire',
      voix: 14,
      liste: 'Liste Maire étendu',
    });
  });
});

describe('fetchMunicipalElections', () => {
  it('échoue si la colonne de repli du nom de liste (15) manque dans candidats_results.csv', async () => {
    const candidatesWithoutEtendu = CANDIDATES_HEADER.split(';')
      .filter((name) => name !== 'libelle_etendu_liste')
      .join(';');
    stubFiles({
      [GENERAL_RESULTS_URL]: GENERAL_HEADER + '\n',
      [CANDIDATES_RESULTS_URL]: candidatesWithoutEtendu + '\n',
    });

    await expect(fetchMunicipalElections()).rejects.toThrow(
      /colonne 15 : attendu « libelle_etendu_liste »/,
    );
  });
});
