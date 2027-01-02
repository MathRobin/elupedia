/**
 * Tests de rendu de `HemicycleChart` en rendu serveur :
 * - Sénat (#511, règle commune depuis #797) : les 348 sièges sont dessinés
 *   (pleins pour les votes placés, en creux sinon), un vote sans place connue,
 *   hors plan ou sur un siège en double n'est pas posé mais compté à part ;
 * - Assemblée (#798) : même règle, sur le plan de l'Assemblée ;
 * - sans aucun siège posé, rien n'est rendu (la page écrit la phrase à la place).
 */
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import HemicycleChart from './HemicycleChart';
import seatPositions from '@elupedia/shared/src/hemicycle-seats.json';

const seat = (
  id: string,
  position: 'for' | 'against' | 'abstain' | 'absent',
  seatNumber: number | null,
) => ({
  officialId: id,
  firstName: 'Prénom',
  lastName: id,
  position,
  politicalGroup: null,
  slug: id,
  seatNumber,
});

const html = (seats: ReturnType<typeof seat>[], chamber: 'senat' | 'other') =>
  renderToStaticMarkup(createElement(HemicycleChart, { seats, chamber }));

/**
 * Nombre de marques de cette couleur dans le graphique (le SVG du graphique,
 * pas la légende, plus petite et sans `cursor-pointer`).
 */
const filled = (markup: string, color: string) =>
  (
    markup.match(
      new RegExp(
        `<(?:circle|rect)[^>]*(?:fill|stroke)="${color}"[^>]*cursor-pointer`,
        'g',
      ),
    ) ?? []
  ).length;

describe('HemicycleChart, Sénat', () => {
  it('dit que chaque vote est à la place du sénateur, dessin simplifié', () => {
    const out = html([seat('a', 'for', 1)], 'senat');
    expect(out).toContain(
      'Chaque vote est dessiné à la place du sénateur le jour du scrutin, selon la numérotation du Sénat. Le dessin de la salle est une représentation simplifiée.',
    );
    expect(html([seat('a', 'for', 1)], 'other')).not.toContain(
      'représentation simplifiée',
    );
  });

  it('dessine 348 sièges : les votes placés pleins, les autres en creux', () => {
    const out = html(
      [
        seat('a', 'for', 1),
        seat('b', 'against', 200),
        seat('c', 'abstain', 348),
      ],
      'senat',
    );
    expect(filled(out, '#10b981')).toBe(1);
    expect(filled(out, '#ef4444')).toBe(1);
    expect(filled(out, '#f59e0b')).toBe(1);
    // 345 sièges sans vote posé, dessinés en creux (fill="none").
    expect(
      (out.match(/<circle[^>]*fill="none"[^>]*stroke="#e2e8f0"/g) ?? []).length,
    ).toBe(345);
    expect(out).not.toContain('non placé');
  });

  it('ne pose pas un vote sans place connue : il est compté à part', () => {
    const out = html(
      [seat('a', 'for', 5), seat('b', 'for', null), seat('c', 'against', null)],
      'senat',
    );
    expect(filled(out, '#10b981')).toBe(1);
    expect(filled(out, '#ef4444')).toBe(0);
    expect(out).toContain('2 votes non placés');
  });

  it('aucun siège posé : rien n’est dessiné, pas de plan vide', () => {
    expect(html([seat('a', 'for', null)], 'senat')).toBe('');
    expect(html([seat('a', 'for', 999)], 'senat')).toBe('');
  });

  it('un siège en double : les deux votes sont non placés, comme à l’Assemblée', () => {
    const out = html(
      [seat('a', 'for', 5), seat('b', 'against', 5), seat('c', 'abstain', 7)],
      'senat',
    );
    expect(filled(out, '#10b981')).toBe(0);
    expect(filled(out, '#ef4444')).toBe(0);
    expect(filled(out, '#f59e0b')).toBe(1);
    expect(out).toContain('2 votes non placés');
  });

  it('place chaque vote à des coordonnées différentes selon son siège, pas selon son sens', () => {
    const x = (markup: string) =>
      Number(/<circle cx="([-\d.]+)"[^>]*fill="#10b981"/.exec(markup)?.[1]);
    const y = (markup: string) =>
      Number(
        /<circle cx="[-\d.]+" cy="([-\d.]+)"[^>]*fill="#10b981"/.exec(
          markup,
        )?.[1],
      );
    const left = html([seat('a', 'for', 20)], 'senat');
    const right = html([seat('a', 'for', 320)], 'senat');
    expect(x(left)).toBeLessThan(0);
    expect(x(right)).toBeGreaterThan(0);
    // Arche tribune en bas : les sièges sont au-dessus de la ligne y = 0 (y SVG négatif).
    expect(y(left)).toBeLessThanOrEqual(0);
    expect(y(right)).toBeLessThanOrEqual(0);
  });

  it('distingue les positions par la forme, pas seulement par la couleur', () => {
    const out = html(
      [
        seat('a', 'for', 1),
        seat('b', 'against', 2),
        seat('c', 'abstain', 3),
        seat('d', 'absent', 4),
      ],
      'senat',
    );
    // Contre : anneau (fill none, trait rouge) ; abstention : carré.
    expect(out).toMatch(/<circle[^>]*fill="none"[^>]*stroke="#ef4444"/);
    expect(out).toMatch(/<rect[^>]*fill="#f59e0b"/);
    expect(out).toMatch(/<circle[^>]*fill="#10b981"/);
  });
});

describe('HemicycleChart, Assemblée (#798)', () => {
  // Un numéro de siège réel du plan de l'AN, et un autre différent.
  const planNumbers = Object.keys(seatPositions).map(Number);
  const known = planNumbers[0];
  const other = planNumbers[1];
  const planSize = planNumbers.length;

  const an = (seats: ReturnType<typeof seat>[]) => html(seats, 'other');
  const seatCoords = (n: number) =>
    (seatPositions as Record<string, [number, number]>)[String(n)];
  /** Centres [x, y] des marques de cette couleur (cercles du graphique). */
  const centersOf = (markup: string, color: string) =>
    [
      ...markup.matchAll(
        new RegExp(
          `<circle cx="([-\\d.]+)" cy="([-\\d.]+)"[^>]*(?:fill|stroke)="${color}"[^>]*cursor-pointer`,
          'g',
        ),
      ),
    ].map((m) => [Number(m[1]), Number(m[2])]);

  it('pose chaque vote sur le siège de son votant', () => {
    const out = an([seat('a', 'for', known), seat('b', 'against', other)]);
    expect(filled(out, '#10b981')).toBe(1);
    expect(filled(out, '#ef4444')).toBe(1);
    // Position exacte : chaque vote sur les coordonnées de son siège.
    expect(centersOf(out, '#10b981')).toEqual([seatCoords(known)]);
    expect(centersOf(out, '#ef4444')).toEqual([seatCoords(other)]);
    expect(out).not.toContain('non placé');
    // Les sièges sans vote sont dessinés en creux.
    expect(
      (out.match(/<circle[^>]*fill="none"[^>]*stroke="#e2e8f0"/g) ?? []).length,
    ).toBe(planSize - 2);
  });

  it('ne pose jamais un vote sans siège connu sur un siège libre', () => {
    const out = an([seat('a', 'for', known), seat('b', 'against', null)]);
    expect(filled(out, '#10b981')).toBe(1);
    expect(filled(out, '#ef4444')).toBe(0);
    expect(out).toContain('1 vote non placé (siège inconnu)');
    expect(out).toContain('listé plus bas');
  });

  it('pluriel : « N votes non placés » quand ils sont plusieurs', () => {
    const out = an([
      seat('a', 'for', known),
      seat('b', 'against', null),
      seat('c', 'abstain', null),
    ]);
    expect(out).toContain('2 votes non placés (siège inconnu)');
    expect(out).toContain('listés plus bas');
  });

  it("un siège absent du plan n'est pas posé : vote non placé", () => {
    const out = an([seat('a', 'for', known), seat('b', 'for', 99999)]);
    expect(filled(out, '#10b981')).toBe(1);
    expect(out).toContain('1 vote non placé');
  });

  it("un siège en double dans le scrutin : aucun des deux votes n'est posé", () => {
    const out = an([
      seat('a', 'for', known),
      seat('b', 'against', known),
      seat('c', 'abstain', other),
    ]);
    expect(filled(out, '#10b981')).toBe(0);
    expect(filled(out, '#ef4444')).toBe(0);
    expect(filled(out, '#f59e0b')).toBe(1);
    expect(out).toContain('2 votes non placés');
  });

  it('scrutin dont tous les sièges sont connus : aucune mention de non-placé', () => {
    const out = an([seat('a', 'for', known), seat('b', 'against', other)]);
    expect(out).not.toContain('non placé');
    expect(out).not.toContain('Disposition indicative');
  });

  it('scrutin sans aucun siège connu (AN 14 à 16) : rien n’est dessiné', () => {
    expect(an([seat('a', 'for', null), seat('b', 'against', null)])).toBe('');
  });
});
