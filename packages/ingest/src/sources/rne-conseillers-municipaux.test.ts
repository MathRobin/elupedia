// Tests de rne-conseillers-municipaux : parsing ligne à ligne du CSV RNE
// (16 colonnes), saut de l'en-tête et gestion des erreurs HTTP au fetch.
import { describe, it, expect, vi } from 'vitest';
import {
  parseCsvRow,
  parseCsv,
  parseCsvDetailed,
  parseCsvRowDetailed,
  fetchRneConseillersMunicipaux,
} from './rne-conseillers-municipaux.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const HEADER =
  "Code du département;Libellé du département;Code de la collectivité à statut particulier;Libellé de la collectivité à statut particulier;Code de la commune;Libellé de la commune;Nom de l'élu;Prénom de l'élu;Code sexe;Date de naissance;Code de la catégorie socio-professionnelle;Libellé de la catégorie socio-professionnelle;Date de début du mandat;Libellé de la fonction;Date de début de la fonction;Code nationalité";

const SIMPLE =
  "01;Ain;;;01001;L'Abergement-Clémenciat;ARMANDO;Chantal;F;1972-06-02;37;Cadre administratif et commercial d'entreprise;2026-03-15;;;FR";
const ADJOINT =
  "01;Ain;;;01001;L'Abergement-Clémenciat;BOUILLOUX;Delphine;F;1977-08-02;47;Technicien;2026-03-15;2ème adjoint au Maire;2026-03-20;FR";

describe('parseCsvRow', () => {
  it('parses a conseiller without function', () => {
    expect(parseCsvRow(SIMPLE)).toEqual({
      departmentCode: '01',
      departmentName: 'Ain',
      communeCode: '01001',
      communeName: "L'Abergement-Clémenciat",
      lastName: 'ARMANDO',
      firstName: 'Chantal',
      gender: 'F',
      birthDate: '1972-06-02',
      mandateStartDate: '2026-03-15',
      functionLabel: '',
      functionStartDate: '',
    });
  });

  it('parses the function and its start date, ignoring nationality', () => {
    expect(parseCsvRow(ADJOINT)).toMatchObject({
      lastName: 'BOUILLOUX',
      mandateStartDate: '2026-03-15',
      functionLabel: '2ème adjoint au Maire',
      functionStartDate: '2026-03-20',
    });
  });

  it('strips a trailing carriage return', () => {
    expect(parseCsvRow(`${SIMPLE}\r`)).toMatchObject({
      functionStartDate: '',
      lastName: 'ARMANDO',
    });
  });

  it('keeps Corsican department codes as strings', () => {
    const line =
      '2A;Corse-du-Sud;;;2A004;Ajaccio;MARTIN;Paul;M;1960-01-01;74;Ancien cadre;2026-03-15;;;FR';
    expect(parseCsvRow(line)).toMatchObject({
      departmentCode: '2A',
      communeCode: '2A004',
    });
  });

  it('reads any non-F gender code as M', () => {
    const line = SIMPLE.replace(';F;', ';X;');
    expect(parseCsvRow(line)?.gender).toBe('M');
  });

  it('returns undefined for the 14-column maires format', () => {
    expect(
      parseCsvRow(
        '01;Ain;;;01001;Abergement;DUPONT;Jean;M;1960-01-01;74;X;2026-03-15;2026-03-20',
      ),
    ).toBeUndefined();
  });

  it('returns undefined when a key field is empty', () => {
    // nom vide
    expect(parseCsvRow(SIMPLE.replace('ARMANDO', ''))).toBeUndefined();
    // naissance vide
    expect(parseCsvRow(SIMPLE.replace('1972-06-02', ''))).toBeUndefined();
    // début de mandat vide
    expect(parseCsvRow(SIMPLE.replace('2026-03-15', ''))).toBeUndefined();
    // code commune vide
    expect(parseCsvRow(SIMPLE.replace('01001', ''))).toBeUndefined();
  });
});

describe('parseCsv', () => {
  it('skips the header, blank lines and invalid rows', () => {
    const text = [HEADER, SIMPLE, '', 'ligne;incomplete', ADJOINT, ''].join(
      '\r\n',
    );
    const rows = parseCsv(text);
    expect(rows.map((r) => r.lastName)).toEqual(['ARMANDO', 'BOUILLOUX']);
  });
});

describe('parseCsvDetailed', () => {
  it('counts rejected lines with what can be read of them', () => {
    const noBirth = SIMPLE.replace('1972-06-02', '');
    const { rows, rejected } = parseCsvDetailed(
      [HEADER, SIMPLE, noBirth, '', '01;Ain;;;01001;X;DUPONT;Jean'].join('\n'),
    );
    expect(rows).toHaveLength(1);
    expect(rejected).toEqual([
      {
        reason: 'missing_field',
        communeCode: '01001',
        lastName: 'ARMANDO',
        firstName: 'Chantal',
      },
      {
        reason: 'short',
        communeCode: '01001',
        lastName: 'DUPONT',
        firstName: 'Jean',
      },
    ]);
  });

  it('leaves empty strings for columns a short line does not have', () => {
    expect(parseCsvRowDetailed('a;b')).toEqual({
      rejected: {
        reason: 'short',
        communeCode: '',
        lastName: '',
        firstName: '',
      },
    });
  });
});

describe('fetchRneConseillersMunicipaux', () => {
  it('parses the CSV response', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve([HEADER, SIMPLE, ADJOINT, ''].join('\r\n')),
    }) as unknown as typeof fetch;

    const result = await fetchRneConseillersMunicipaux(mockFetch);
    expect(result.rows).toHaveLength(2);
    expect(result.rejected).toHaveLength(0);
    expect(result.rows[1].functionLabel).toBe('2ème adjoint au Maire');
  });

  it('returns and logs the rejected lines', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () =>
        Promise.resolve(
          [HEADER, SIMPLE, SIMPLE.replace('1972-06-02', ''), 'a;b'].join(
            '\r\n',
          ),
        ),
    }) as unknown as typeof fetch;

    const result = await fetchRneConseillersMunicipaux(mockFetch);
    expect(result.rows).toHaveLength(1);
    expect(result.rejected.map((r) => r.reason)).toEqual([
      'missing_field',
      'short',
    ]);
    const { logger } = await import('../logger.js');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('2 lignes rejetées'),
    );
  });

  it('throws on HTTP error', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    }) as unknown as typeof fetch;

    await expect(fetchRneConseillersMunicipaux(mockFetch)).rejects.toThrow(
      'RNE conseillers municipaux error',
    );
  });
});
