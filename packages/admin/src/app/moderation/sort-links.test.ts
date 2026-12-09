/**
 * Tests de sort-links.ts : ordre de la queue de modération (prénom puis nom
 * de l'élu, casse et accents ignorés, noms composés, départage par id).
 */
import { describe, expect, it } from 'vitest';
import { compareLinks, type SortableLink } from './sort-links';

function link(
  id: string,
  officialLastName: string,
  officialFirstName: string,
): SortableLink {
  return { id, officialLastName, officialFirstName };
}

describe('compareLinks', () => {
  it('range par prénom puis nom, casse et accents ignorés', () => {
    const shuffled = [
      link('01', 'Fabre', 'Jean'),
      link('02', 'Élise', 'Camille'),
      link('03', 'Dupont-Aignan', 'Alice'),
      link('04', 'dupont', 'Alice'),
      link('05', 'Dupont', 'Bernard'),
      link('06', 'Le Pen', 'Marine'),
      link('07', 'Lecornu', 'Sébastien'),
      link('08', 'Fabre', 'Anne'),
      link('09', 'Dupont', 'Alice'),
    ];

    const sorted = [...shuffled].sort(compareLinks).map((l) => l.id);

    expect(sorted).toEqual([
      '04', // Alice dupont : même prénom, même nom à la casse près, départage par id (04 < 09)
      '09', // Alice Dupont
      '03', // Alice Dupont-Aignan : « Dupont » est un préfixe, donc avant
      '08', // Anne Fabre
      '05', // Bernard Dupont
      '02', // Camille Élise
      '01', // Jean Fabre
      '06', // Marine Le Pen
      '07', // Sébastien Lecornu : É se range avec E
    ]);
  });

  it('range « Émile » avec « Emile », entre « Dupont » et « Frédéric »', () => {
    const sorted = [
      link('a', 'Fabre', 'Frédéric'),
      link('b', 'Dupont', 'Émile'),
      link('c', 'Élise', 'Lucas'),
    ]
      .sort(compareLinks)
      .map((l) => l.officialFirstName);

    expect(sorted).toEqual(['Émile', 'Frédéric', 'Lucas']);
  });

  it('départage par nom quand le prénom est identique, noms accentués compris', () => {
    const sorted = [
      link('a', 'Fabre', 'Marc'),
      link('b', 'Dupont', 'Marc'),
      link('c', 'Élise', 'Marc'),
    ]
      .sort(compareLinks)
      .map((l) => l.id);

    // Dupont < Élise (E) < Fabre (F) : É se range avec E.
    expect(sorted).toEqual(['b', 'c', 'a']);
  });

  it('renvoie 0 pour deux liens identiques en nom, prénom et id', () => {
    expect(
      compareLinks(link('x', 'Dupont', 'Alice'), link('x', 'dupont', 'alice')),
    ).toBe(0);
  });
});
