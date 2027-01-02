/**
 * Tests des fonctions de lecture des inscriptions e-mail (email-inscriptions.ts) :
 * échappement CSV contre l'injection de formules, export CSV de la liste
 * d'attente, détection de table absente, assemblage des compteurs, et
 * chargement avec une base factice (table absente, cas nominal). Adresses
 * fictives en `.invalid` uniquement.
 */
import { describe, expect, it } from 'vitest';
import {
  assemblerStatistiques,
  celluleCsv,
  chargerInscriptions,
  construireCsvAttente,
  estTableAbsente,
  type InscritAttente,
} from './email-inscriptions';

type FakeDb = Parameters<typeof chargerInscriptions>[0];

/** Base factice : chaque requête renvoie le prochain élément de `resultats` (ou lève s'il s'agit d'une erreur). */
function fakeDb(resultats: unknown[]): FakeDb {
  const file = [...resultats];
  const constructeur = () => {
    const b: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'groupBy', 'innerJoin', 'orderBy']) {
      b[m] = () => b;
    }
    b.then = (
      resolve: (v: unknown) => unknown,
      reject: (e: unknown) => unknown,
    ) => {
      const r = file.shift();
      const promesse =
        r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
      return promesse.then(resolve, reject);
    };
    return b;
  };
  return { select: constructeur } as unknown as FakeDb;
}

describe('celluleCsv', () => {
  it.each(['=HYPERLINK("x")', '+33', '-1', '@SUM(A1)', '\tx', '\rx'])(
    'neutralise la formule %j par une apostrophe',
    (valeur) => {
      // Entre guillemets si la valeur en contient aussi : l'apostrophe vient juste après.
      expect(celluleCsv(valeur)).toMatch(/^"?'/);
    },
  );

  it('protège une adresse commençant par un tiret ou un plus', () => {
    expect(celluleCsv('-ajout@exemple.invalid')).toBe(
      "'-ajout@exemple.invalid",
    );
    expect(celluleCsv('+ajout@exemple.invalid')).toBe(
      "'+ajout@exemple.invalid",
    );
  });

  it('cite une valeur contenant un point-virgule, un guillemet ou un saut de ligne', () => {
    expect(celluleCsv('a;b')).toBe('"a;b"');
    expect(celluleCsv('il dit "oui"')).toBe('"il dit ""oui"""');
    expect(celluleCsv('ligne\nsuite')).toBe('"ligne\nsuite"');
  });

  it('laisse une valeur ordinaire telle quelle et rend vide le null', () => {
    expect(celluleCsv('eleve@exemple.invalid')).toBe('eleve@exemple.invalid');
    expect(celluleCsv(null)).toBe('');
    expect(celluleCsv(undefined)).toBe('');
  });
});

describe('construireCsvAttente', () => {
  const inscrits: InscritAttente[] = [
    {
      email: 'dupont@exemple.invalid',
      confirmeeLe: '2027-01-03T09:00:00.000Z',
      formule: 'essentiel',
      libelleFormule: 'Essentiel',
      pageOrigine: '/parrainages',
    },
    {
      email: '=cmd@exemple.invalid',
      confirmeeLe: '2027-01-04T09:00:00.000Z',
      formule: null,
      libelleFormule: 'Non renseignée',
      pageOrigine: null,
    },
  ];

  it('commence par un BOM, utilise des point-virgules et des fins de ligne CRLF', () => {
    const csv = construireCsvAttente(inscrits);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lignes = csv.slice(1).split('\r\n');
    expect(lignes[0]).toBe(
      'adresse;confirmee_le;formule_envisagee;page_origine',
    );
    expect(lignes[1]).toBe(
      'dupont@exemple.invalid;2027-01-03T09:00:00.000Z;Essentiel;/parrainages',
    );
    expect(lignes[2]).toBe(
      "'=cmd@exemple.invalid;2027-01-04T09:00:00.000Z;Non renseignée;",
    );
  });

  it('ne rend que l’en-tête pour une liste vide', () => {
    const lignes = construireCsvAttente([]).slice(1).split('\r\n');
    expect(lignes[0]).toBe(
      'adresse;confirmee_le;formule_envisagee;page_origine',
    );
    expect(lignes[1]).toBe('');
  });
});

describe('estTableAbsente', () => {
  it('reconnaît l’erreur 42P01, directe ou enveloppée', () => {
    expect(estTableAbsente({ code: '42P01' })).toBe(true);
    expect(estTableAbsente({ message: 'x', cause: { code: '42P01' } })).toBe(
      true,
    );
  });

  it('ignore les autres erreurs et les valeurs inattendues', () => {
    expect(estTableAbsente({ code: '23505' })).toBe(false);
    expect(estTableAbsente(new Error('réseau'))).toBe(false);
    expect(estTableAbsente(null)).toBe(false);
    expect(estTableAbsente('42P01')).toBe(false);
  });
});

describe('assemblerStatistiques', () => {
  it('compte par type, par semaine (croissant) et par formule, sans valeur vide', () => {
    const stats = assemblerStatistiques({
      parType: [
        { kind: 'alerte_parrainages', nombre: 5 },
        { kind: 'liste_attente', nombre: 3 },
        { kind: 'inconnu', nombre: 99 },
      ],
      parSemaine: [
        { semaine: '2027-01-11', kind: 'liste_attente', nombre: 1 },
        { semaine: '2027-01-04', kind: 'alerte_parrainages', nombre: 4 },
        { semaine: '2027-01-04', kind: 'liste_attente', nombre: 2 },
        { semaine: '2027-01-04', kind: 'alerte_parrainages', nombre: 1 },
      ],
      parFormule: [
        { formule: 'suivi', nombre: 2 },
        { formule: null, nombre: 1 },
        { formule: 'essentiel', nombre: 1 },
      ],
    });
    expect(stats.parType).toEqual({ alerte: 5, attente: 3 });
    expect(stats.parSemaine).toEqual([
      { semaine: '2027-01-04', alerte: 5, attente: 2 },
      { semaine: '2027-01-11', alerte: 0, attente: 1 },
    ]);
    expect(stats.parFormule).toEqual([
      { formule: 'essentiel', libelle: 'Essentiel', nombre: 1 },
      { formule: 'suivi', libelle: 'Suivi', nombre: 2 },
      { formule: '', libelle: 'Non renseignée', nombre: 1 },
    ]);
  });

  it('rend des zéros et des listes vides sans inscription', () => {
    const stats = assemblerStatistiques({
      parType: [],
      parSemaine: [],
      parFormule: [],
    });
    expect(stats).toEqual({
      parType: { alerte: 0, attente: 0 },
      parSemaine: [],
      parFormule: [],
    });
  });
});

describe('chargerInscriptions', () => {
  it('rend table_absente quand la première requête lève une erreur 42P01', async () => {
    const db = fakeDb([
      Object.assign(new Error('relation absente'), { code: '42P01' }),
    ]);
    await expect(chargerInscriptions(db)).resolves.toEqual({
      status: 'table_absente',
    });
  });

  it('relève les autres erreurs', async () => {
    const db = fakeDb([new Error('panne')]);
    await expect(chargerInscriptions(db)).rejects.toThrow('panne');
  });

  it('rend les compteurs et la liste d’attente (cas nominal, base vide)', async () => {
    const db = fakeDb([[], [], [], []]);
    const resultat = await chargerInscriptions(db);
    expect(resultat).toEqual({
      status: 'ok',
      statistiques: {
        parType: { alerte: 0, attente: 0 },
        parSemaine: [],
        parFormule: [],
      },
      attente: [],
    });
  });

  it('transforme les lignes de la liste d’attente (formule inconnue ignorée, date en ISO)', async () => {
    const db = fakeDb([
      [{ kind: 'liste_attente', nombre: 1 }],
      [],
      [{ formule: 'suivi', nombre: 1 }],
      [
        {
          email: 'attente@exemple.invalid',
          confirmedAt: new Date('2027-01-05T10:00:00Z'),
          plannedFormula: 'suivi',
          sourcePath: '/parrainages',
        },
        {
          email: 'autre@exemple.invalid',
          confirmedAt: new Date('2027-01-06T10:00:00Z'),
          plannedFormula: 'formule_inconnue',
          sourcePath: null,
        },
      ],
    ]);
    const resultat = await chargerInscriptions(db);
    expect(resultat.status).toBe('ok');
    if (resultat.status !== 'ok') return;
    expect(resultat.attente).toEqual([
      {
        email: 'attente@exemple.invalid',
        confirmeeLe: '2027-01-05T10:00:00.000Z',
        formule: 'suivi',
        libelleFormule: 'Suivi',
        pageOrigine: '/parrainages',
      },
      {
        email: 'autre@exemple.invalid',
        confirmeeLe: '2027-01-06T10:00:00.000Z',
        formule: null,
        libelleFormule: 'Non renseignée',
        pageOrigine: null,
      },
    ]);
    expect(resultat.statistiques.parType.attente).toBe(1);
  });
});
