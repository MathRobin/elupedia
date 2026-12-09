/**
 * Tests de sort-links.ts : ordre de la queue de modération (nom puis prénom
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
  it('range par nom puis prénom, casse et accents ignorés', () => {
    const shuffled = [
      link('01', 'Fabre', 'Jean'),
      link('02', 'Élise', 'Camille'),
      link('03', 'Dupont-Aignan', 'Nicolas'),
      link('04', 'dupont', 'Alice'),
      link('05', 'Dupont', 'Bernard'),
      link('06', 'Le Pen', 'Marine'),
      link('07', 'Lecornu', 'Sébastien'),
      link('08', 'Fabre', 'Anne'),
      link('09', 'Dupont', 'Alice'),
    ];

    const sorted = [...shuffled].sort(compareLinks).map((l) => l.id);

    expect(sorted).toEqual([
      '04', // dupont Alice : même nom à la casse près, départage par id (04 < 09)
      '09', // Dupont Alice
      '05', // Dupont Bernard
      '03', // Dupont-Aignan : « Dupont » est un préfixe, donc avant
      '02', // Élise : É se range avec E, donc avant F
      '08', // Fabre Anne
      '01', // Fabre Jean
      '06', // Le Pen : l'espace se range avant les lettres
      '07', // Lecornu
    ]);
  });

  it('met « Élise » entre « Dupont » et « Fabre »', () => {
    const sorted = [
      link('a', 'Fabre', 'Anne'),
      link('b', 'Élise', 'Léa'),
      link('c', 'Dupont', 'Zoé'),
    ]
      .sort(compareLinks)
      .map((l) => l.officialLastName);

    expect(sorted).toEqual(['Dupont', 'Élise', 'Fabre']);
  });

  it('départage par prénom quand le nom est identique, prénoms accentués compris', () => {
    const sorted = [
      link('a', 'Dupont', 'Éric'),
      link('b', 'Dupont', 'Élodie'),
      link('c', 'Dupont', 'Eric'),
    ]
      .sort(compareLinks)
      .map((l) => l.id);

    // Éric et Eric sont égaux à la collation : départage par id ; Élodie
    // vient avant Éric car « l » précède « r ».
    expect(sorted).toEqual(['b', 'a', 'c']);
  });

  it('renvoie 0 pour deux liens identiques en nom, prénom et id', () => {
    expect(
      compareLinks(link('x', 'Dupont', 'Alice'), link('x', 'dupont', 'alice')),
    ).toBe(0);
  });
});
