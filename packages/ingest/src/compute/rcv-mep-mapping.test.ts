/**
 * Tests de buildRcvMepMapping : rattachement des MepId internes des RCV aux
 * identifiants publics, cas relevés sur la législature 8 (homonymes Le Pen,
 * nom composé imprimé en partie, MepId réattribués) et garde-fous.
 */
import { describe, it, expect } from 'vitest';
import {
  buildRcvMepMapping,
  type MepWindow,
  type RcvObservation,
} from './rcv-mep-mapping.js';

const L8 = { start: '2014-07-01', end: '2019-07-01' };
const MEPS: MepWindow[] = [
  {
    europarlId: '28210',
    familyName: 'Le Pen',
    givenName: 'Marine',
    start: '2014-07-01',
    end: '2017-06-18',
  },
  { europarlId: '1023', familyName: 'Le Pen', givenName: 'Jean-Marie', ...L8 },
  {
    europarlId: '96742',
    familyName: 'Mélenchon',
    givenName: 'Jean-Luc',
    start: '2014-07-01',
    end: '2017-06-18',
  },
  {
    europarlId: '188718',
    familyName: 'Letard-Lechevalier',
    givenName: 'Christelle',
    start: '2017-06-19',
    end: '2019-07-01',
  },
  { europarlId: '96884', familyName: 'Juvin', givenName: 'Philippe', ...L8 },
];

function obs(
  mepId: string,
  printedName: string,
  date: string,
  rank = 1,
): RcvObservation {
  return { mepId, printedName, date, voteKey: `${date}-${rank}` };
}

describe('buildRcvMepMapping', () => {
  it('links each MepId to the French MEP of the same name, homonyms told apart by first name', () => {
    const mapping = buildRcvMepMapping(
      [
        obs('5332', 'Le Pen Marine', '2016-01-20'),
        obs('1529', 'Le Pen Jean-Marie', '2016-01-20'),
        obs('5916', 'Mélenchon', '2016-01-20'),
        obs('5682', 'Ali', '2016-01-20'), // non français : ignoré
      ],
      MEPS,
    );
    expect(Object.fromEntries(mapping.byMepId)).toEqual({
      '5332': '28210',
      '1529': '1023',
      '5916': '96742',
    });
    expect(mapping.ambiguous).toEqual([]);
  });

  it('counts an ambiguous printed name once its MepId is linked without doubt', () => {
    // Après le départ de Marine Le Pen, Jean-Marie Le Pen est imprimé « Le Pen ».
    const mapping = buildRcvMepMapping(
      [
        obs('1529', 'Le Pen Jean-Marie', '2016-01-20'),
        obs('1529', 'Le Pen', '2018-04-18'),
      ],
      MEPS,
    );
    expect(mapping.byMepId.get('1529')).toBe('1023');
    expect(mapping.ambiguous).toEqual([]);
  });

  it('reports, and does not link, an ambiguous name on an unknown MepId', () => {
    const mapping = buildRcvMepMapping(
      [obs('9999', 'Le Pen', '2018-04-18')],
      MEPS,
    );
    expect(mapping.byMepId.has('9999')).toBe(false);
    expect(mapping.ambiguous).toEqual([
      { mepId: '9999', printedName: 'Le Pen', candidates: ['28210', '1023'] },
    ]);
  });

  it('refuses a link when the name appears outside the MEP mandate', () => {
    // Un « Mélenchon » qui vote en 2018 ne peut pas être l'élu parti en 2017.
    const mapping = buildRcvMepMapping(
      [
        obs('5916', 'Mélenchon', '2016-01-20'),
        obs('5916', 'Mélenchon', '2018-04-18'),
      ],
      MEPS,
    );
    expect(mapping.byMepId.has('5916')).toBe(false);
    expect(mapping.outOfWindow).toHaveLength(1);
  });

  it('accepts part of a compound family name only when it names one MEP, and lists it', () => {
    const mapping = buildRcvMepMapping(
      [obs('6746', 'Lechevalier', '2018-04-18')],
      MEPS,
    );
    expect(mapping.byMepId.get('6746')).toBe('188718');
    expect(mapping.partialNameLinks).toEqual([
      { mepId: '6746', printedName: 'Lechevalier', europarlId: '188718' },
    ]);
  });

  it('accepts several MepIds for one MEP when they never vote in the same ballot', () => {
    const mapping = buildRcvMepMapping(
      [
        obs('6055', 'Juvin', '2019-04-18', 1),
        obs('7016', 'Juvin', '2019-04-16', 1),
      ],
      MEPS,
    );
    expect(mapping.byMepId.get('6055')).toBe('96884');
    expect(mapping.byMepId.get('7016')).toBe('96884');
    expect(mapping.reissuedMepIds).toEqual([
      { europarlId: '96884', mepIds: ['6055', '7016'] },
    ]);
  });

  it('rejects two MepIds of one name voting in the same ballot: two people', () => {
    const mapping = buildRcvMepMapping(
      [
        obs('6055', 'Juvin', '2019-04-16', 3),
        obs('7016', 'Juvin', '2019-04-16', 3),
      ],
      MEPS,
    );
    expect(mapping.byMepId.size).toBe(0);
    expect(mapping.conflicts).toEqual([
      { mepIds: ['6055', '7016'], europarlIds: ['96884'] },
    ]);
  });

  it('rejects a MepId printed under the names of two different MEPs', () => {
    const mapping = buildRcvMepMapping(
      [obs('42', 'Juvin', '2016-01-20'), obs('42', 'Mélenchon', '2016-01-21')],
      MEPS,
    );
    expect(mapping.byMepId.size).toBe(0);
    expect(mapping.conflicts).toEqual([
      { mepIds: ['42'], europarlIds: ['96742', '96884'] },
    ]);
  });

  it('lists the French MEPs left without MepId', () => {
    const mapping = buildRcvMepMapping(
      [obs('5916', 'Mélenchon', '2016-01-20')],
      MEPS,
    );
    expect(mapping.unmatched.map((mep) => mep.europarlId)).toEqual([
      '28210',
      '1023',
      '188718',
      '96884',
    ]);
  });
});
