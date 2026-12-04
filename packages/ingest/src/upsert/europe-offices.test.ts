/**
 * Tests de la planification des bureaux européens (upsert/europe-offices.ts) :
 * fonction pure, sans base.
 */
import { describe, it, expect } from 'vitest';
import {
  officeValues,
  planOfficeWrites,
  type ExistingOfficeRow,
} from './europe-offices.js';

const brussels = {
  type: 'eu_spinelli_office' as const,
  room: '09E217',
  phone: '+3222845446',
};

describe('officeValues', () => {
  it('met le numéro de bureau dans la rue, avec le bâtiment et le code postal', () => {
    expect(officeValues(brussels)).toEqual({
      street:
        'Bât. Altiero Spinelli, bureau 09E217, 60, rue Wiertz / Wiertzstraat 60',
      postalCode: 'B-1047',
      city: 'Bruxelles',
      phone: '+3222845446',
    });
  });

  it('utilise le bâtiment Louise Weiss pour Strasbourg', () => {
    const values = officeValues({
      type: 'eu_louise_weiss_office',
      room: 'T09028',
      phone: null,
    });
    expect(values.street).toBe(
      'Bât. Louise Weiss, bureau T09028, 1, avenue du Président Robert Schuman, CS 91024',
    );
    expect(values.city).toBe('Strasbourg Cedex');
    expect(values.phone).toBeNull();
  });
});

describe('planOfficeWrites', () => {
  const values = officeValues(brussels);

  it('insère un bureau absent', () => {
    const plan = planOfficeWrites(
      [],
      [{ officialId: 'a', offices: [brussels] }],
    );
    expect(plan.inserts).toEqual([
      { officialId: 'a', type: 'eu_spinelli_office', values },
    ]);
    expect(plan.updates).toEqual([]);
    expect(plan.deletes).toEqual([]);
  });

  it('ne touche pas une ligne identique', () => {
    const existing: ExistingOfficeRow[] = [
      { id: 'r1', officialId: 'a', type: 'eu_spinelli_office', ...values },
    ];
    const plan = planOfficeWrites(existing, [
      { officialId: 'a', offices: [brussels] },
    ]);
    expect(plan).toEqual({ inserts: [], updates: [], deletes: [] });
  });

  it('met à jour une ligne dont le téléphone a changé', () => {
    const existing: ExistingOfficeRow[] = [
      {
        id: 'r1',
        officialId: 'a',
        type: 'eu_spinelli_office',
        ...values,
        phone: null,
      },
    ];
    const plan = planOfficeWrites(existing, [
      { officialId: 'a', offices: [brussels] },
    ]);
    expect(plan.updates).toEqual([{ id: 'r1', values }]);
    expect(plan.inserts).toEqual([]);
  });

  it("supprime un bureau qui n'est plus publié pour un élu du run", () => {
    const existing: ExistingOfficeRow[] = [
      { id: 'r1', officialId: 'a', type: 'eu_spinelli_office', ...values },
      {
        id: 'r2',
        officialId: 'a',
        type: 'eu_louise_weiss_office',
        ...officeValues({
          type: 'eu_louise_weiss_office',
          room: 'T09028',
          phone: null,
        }),
      },
    ];
    const plan = planOfficeWrites(existing, [
      { officialId: 'a', offices: [brussels] },
    ]);
    expect(plan.deletes).toEqual(['r2']);
  });

  it('ne touche pas aux élus absents du run', () => {
    const existing: ExistingOfficeRow[] = [
      { id: 'r9', officialId: 'autre', type: 'eu_spinelli_office', ...values },
    ];
    const plan = planOfficeWrites(existing, [{ officialId: 'a', offices: [] }]);
    expect(plan.deletes).toEqual([]);
  });
});
