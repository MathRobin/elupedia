/**
 * Tests du rendu des portraits dans l'annuaire (#542) : un élu avec photo
 * affiche l'image avec son nom en texte alternatif ; un élu sans photo affiche
 * la silhouette décorative (aria-hidden), jamais des initiales.
 * Rendu serveur (react-dom/server) : OfficialsList ne lit l'URL qu'après montage.
 */
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import OfficialsList from './OfficialsList.tsx';
import type { DirectoryOfficial } from '../lib/officials-directory.js';
import { DEFAULT_FILTERS } from '../lib/annuaire-filters.js';

function official(
  partial: Partial<DirectoryOfficial> &
    Pick<DirectoryOfficial, 'firstName' | 'lastName'>,
): DirectoryOfficial {
  return {
    id: `id-${partial.lastName}`,
    slug: partial.lastName.toLowerCase(),
    photoUrl: null,
    isFemale: false,
    mandates: [
      {
        mandateType: 'maire',
        district: 'Commune',
        department: '75',
        politicalGroup: null,
        startDate: '2020-01-01',
        endDate: null,
        active: true,
      } as unknown as DirectoryOfficial['mandates'][number],
    ],
    ...partial,
  } as DirectoryOfficial;
}

describe('OfficialsList : portrait sans photo (#542)', () => {
  const html = renderToStaticMarkup(
    createElement(OfficialsList, {
      initialCursor: null,
      initialFilters: DEFAULT_FILTERS,
      initial: {
        total: 3,
        counts: {
          depute: 0,
          senateur: 0,
          maire: 0,
          eurodepute: 0,
          conseillerDepartemental: 0,
          conseillerRegional: 0,
          conseillerArrondissement: 0,
          membreAssembleeStatutParticulier: 0,
          conseillerFrancaisEtranger: 0,
          membreAfe: 0,
          conseillerCommunautaire: 0,
          gouvernement: 0,
        },
        groups: [],
        departments: [],
        nextCursor: null,
        officials: [
          official({
            firstName: 'Ada',
            lastName: 'Avec',
            photoUrl: 'https://img.example/ada.jpg',
          }),
          official({ firstName: 'Ben', lastName: 'Sans' }),
          official({
            firstName: 'Cam',
            lastName: 'Ministre',
            mandates: [
              {
                mandateType: 'ministre',
                district: 'Armées',
                department: null,
                politicalGroup: null,
                startDate: '2024-01-01',
                endDate: null,
                active: true,
              } as unknown as DirectoryOfficial['mandates'][number],
            ],
          }),
        ],
      },
    }),
  );

  it('affiche la photo avec le nom en texte alternatif', () => {
    expect(html).toContain('src="https://img.example/ada.jpg"');
    expect(html).toContain('alt="Ada Avec"');
  });

  it('affiche une silhouette décorative pour chaque élu sans photo', () => {
    const silhouettes = html.match(/<svg[^>]*aria-hidden="true"/g) ?? [];
    expect(silhouettes).toHaveLength(2);
  });

  it("n'affiche pas d'initiales à la place d'une photo", () => {
    expect(html).not.toMatch(/>B<|>S<|>C<|>M</);
  });
});
