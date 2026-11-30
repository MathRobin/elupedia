// Tests de senat-commissions : fusion des fichiers ODSEN_COMS (Nom_commission)
// et ODSEN_OFFDEL (Nom_organisme), conversion des dates et des types.
import { describe, it, expect, vi } from 'vitest';
import { fetchSenatCommissions } from './senat-commissions.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function mockFetch(
  commissionsRows: Record<string, string>[],
  offdelRows: Record<string, string>[],
): typeof fetch {
  return vi.fn().mockImplementation((url: string) => {
    const isOffdel = url.includes('OFFDEL');
    return Promise.resolve({
      ok: true,
      json: () =>
        Promise.resolve({ results: isOffdel ? offdelRows : commissionsRows }),
    });
  }) as unknown as typeof fetch;
}

describe('fetchSenatCommissions', () => {
  it('parses commissions from ODSEN_COMS.json', async () => {
    const rows = [
      {
        Matricule: '11072N',
        Qualite: 'M.',
        Nom_usuel: 'Mohamed Soilihi',
        Prenom_usuel: 'Thani',
        Etat_Senateur: 'ACTUEL',
        Nom_commission: 'commission des lois',
        Type_commission: 'Commission permanente',
        Id_d_appartenance: '1234',
        Debut_d_appartenance: '2020/10/01 00:00:00',
        Fin_d_appartenance: '',
        Id_de_fonction: '5678',
        Debut_de_fonction: '2020/10/01 00:00:00',
        Fin_de_fonction: '',
        Fonction: ' ',
      },
    ];

    const result = await fetchSenatCommissions(mockFetch(rows, []));
    expect(result).toHaveLength(1);
    expect(result[0].matricule).toBe('11072N');
    expect(result[0].committees).toHaveLength(1);
    expect(result[0].committees[0]).toMatchObject({
      name: 'commission des lois',
      type: 'standing_committee',
      start_date: '2020-10-01',
    });
    expect(result[0].committees[0].end_date).toBeUndefined();
  });

  it('parses delegations from ODSEN_OFFDEL.json', async () => {
    const rows = [
      {
        Matricule: '14263U',
        Qualite: 'M.',
        Nom_usuel: 'Abate',
        Prenom_usuel: 'Patrick',
        Etat_Senateur: 'ANCIEN',
        Nom_organisme: 'Office parlementaire des choix scientifiques',
        Type_commission: 'Office parlementaire',
        Id_d_appartenance: '4808',
        Debut_d_appartenance: '2015/02/20 00:00:00',
        Fin_d_appartenance: '2017/06/17 00:00:00',
        Id_de_fonction: '9999',
        Debut_de_fonction: '2015/02/20 00:00:00',
        Fin_de_fonction: '2017/06/17 00:00:00',
        Fonction: ' ',
      },
    ];

    const result = await fetchSenatCommissions(mockFetch([], rows));
    expect(result).toHaveLength(1);
    expect(result[0].committees[0]).toMatchObject({
      name: 'Office parlementaire des choix scientifiques',
      type: 'delegation',
      start_date: '2015-02-20',
      end_date: '2017-06-17',
    });
  });

  it('merges commissions and delegations for same senator', async () => {
    const coms = [
      {
        Matricule: '11072N',
        Nom_commission: 'commission des lois',
        Type_commission: 'Commission permanente',
        Debut_d_appartenance: '2020/10/01 00:00:00',
        Fin_d_appartenance: '',
      },
    ];
    const offdel = [
      {
        Matricule: '11072N',
        Nom_organisme: 'Délégation sénatoriale',
        Type_commission: 'Délégation',
        Debut_d_appartenance: '2021/01/15 00:00:00',
        Fin_d_appartenance: '',
      },
    ];

    const result = await fetchSenatCommissions(
      mockFetch(
        coms as Record<string, string>[],
        offdel as Record<string, string>[],
      ),
    );
    expect(result).toHaveLength(1);
    expect(result[0].committees).toHaveLength(2);
  });

  it("maps missions d'information and commissions d'enquête to their own types", async () => {
    const coms = [
      {
        Matricule: '11072N',
        Nom_commission: "Commission d'enquête sur la gestion de l'eau",
        Type_commission: "Commission d'enquête",
        Debut_d_appartenance: '2024/01/10 00:00:00',
        Fin_d_appartenance: '',
      },
    ];
    const offdel = [
      {
        Matricule: '11072N',
        Nom_organisme: "Mission d'information sur l'illectronisme",
        Type_commission: "Mission d'information",
        Debut_d_appartenance: '2024/02/20 00:00:00',
        Fin_d_appartenance: '',
      },
    ];

    const result = await fetchSenatCommissions(
      mockFetch(
        coms as Record<string, string>[],
        offdel as Record<string, string>[],
      ),
    );

    const types = result[0].committees.map((c) => c.type).sort();
    expect(types).toEqual(['information_mission', 'inquiry_committee']);
  });

  it('maps the real Sénat labels, trailing space and curly apostrophe included', async () => {
    // Libellés tels qu'ils sortent réellement de l'open data : « Mission
    // commune d'information » est suffixé d'une espace dans ODSEN_COMS.
    const coms = [
      {
        Matricule: '11072N',
        Nom_commission: 'Mission commune d\u2019information "Outre-mer"',
        Type_commission: "Mission commune d'information ",
        Debut_d_appartenance: '2024/01/10 00:00:00',
        Fin_d_appartenance: '',
      },
      {
        Matricule: '11072N',
        Nom_commission: 'Mission temporaire collectivités territoriales',
        Type_commission: 'Mission commune',
        Debut_d_appartenance: '2024/01/11 00:00:00',
        Fin_d_appartenance: '',
      },
      {
        Matricule: '11072N',
        Nom_commission:
          'Commission spéciale chargée du contrôle des comptes et de l\u2019évaluation interne',
        Type_commission:
          'Commission spéciale chargée du contrôle des comptes et de l\u2019évaluation interne',
        Debut_d_appartenance: '2024/01/12 00:00:00',
        Fin_d_appartenance: '',
      },
    ];
    const offdel = [
      {
        Matricule: '11072N',
        Nom_organisme:
          'Mission d\u2019évaluation et de contrôle de la sécurité sociale',
        Type_commission:
          'Mission d\u2019évaluation et de contrôle de la sécurité sociale',
        Debut_d_appartenance: '2024/02/20 00:00:00',
        Fin_d_appartenance: '',
      },
    ];

    const result = await fetchSenatCommissions(
      mockFetch(
        coms as Record<string, string>[],
        offdel as Record<string, string>[],
      ),
    );

    expect(result[0].committees.map((c) => c.type)).toEqual([
      'information_mission',
      'information_mission',
      'special_committee',
      'information_mission',
    ]);
  });

  it('falls back to delegation on an unknown type', async () => {
    const rows = [
      {
        Matricule: '11072N',
        Nom_commission: 'URGSAN',
        Type_commission: 'Commission mixte paritaire',
        Debut_d_appartenance: '2024/01/10 00:00:00',
        Fin_d_appartenance: '',
      },
    ];

    const result = await fetchSenatCommissions(
      mockFetch(rows as Record<string, string>[], []),
    );

    expect(result[0].committees[0].type).toBe('delegation');
  });

  it('keeps the Fonction column as role, blank values dropped', async () => {
    const rows = [
      {
        Matricule: '11072N',
        Nom_commission: 'commission des lois',
        Type_commission: 'Commission permanente',
        Debut_d_appartenance: '2020/10/01 00:00:00',
        Fin_d_appartenance: '',
        Fonction: 'Président',
      },
      {
        Matricule: '11072N',
        Nom_commission: 'commission des finances',
        Type_commission: 'Commission permanente',
        Debut_d_appartenance: '2020/10/01 00:00:00',
        Fin_d_appartenance: '',
        Fonction: ' ',
      },
    ];

    const result = await fetchSenatCommissions(
      mockFetch(rows as Record<string, string>[], []),
    );

    expect(result[0].committees[0].role).toBe('Président');
    expect(result[0].committees[1].role).toBeUndefined();
  });

  it('throws on HTTP error', async () => {
    const failFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    }) as unknown as typeof fetch;

    await expect(fetchSenatCommissions(failFetch)).rejects.toThrow(
      'Sénat commissions API error',
    );
  });

  it('skips rows without start date', async () => {
    const rows = [
      {
        Matricule: '11072N',
        Nom_commission: 'commission X',
        Type_commission: 'Commission permanente',
        Debut_d_appartenance: '',
        Fin_d_appartenance: '',
      },
    ];
    const result = await fetchSenatCommissions(mockFetch(rows, []));
    expect(result).toHaveLength(0);
  });
});
