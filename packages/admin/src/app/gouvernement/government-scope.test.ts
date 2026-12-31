/**
 * Tests de government-scope.ts (#538, lot 3) : portée, pages et bornes.
 * Données fictives.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyScopeMessage,
  filterGovernmentScope,
  GOVERNMENT_SCOPE_LABELS,
  pageCount,
  pageSlice,
} from './government-scope';

const rows = [
  { id: 'a', endDate: null },
  { id: 'b', endDate: '2025-03-01' },
  { id: 'c', endDate: null },
  { id: 'd', endDate: '2024-07-19' },
  { id: 'e', endDate: '2026-01-10' },
];

describe('filterGovernmentScope', () => {
  it('en cours : fin nulle seulement', () => {
    expect(filterGovernmentScope(rows, 'en_cours').map((r) => r.id)).toEqual([
      'a',
      'c',
    ]);
  });

  it('terminés : fin renseignée seulement', () => {
    expect(filterGovernmentScope(rows, 'termines').map((r) => r.id)).toEqual([
      'b',
      'd',
      'e',
    ]);
  });

  it('tous : aucune exclusion', () => {
    expect(filterGovernmentScope(rows, 'tous')).toHaveLength(5);
  });

  it('libellés écrits en clair pour chaque portée', () => {
    expect(GOVERNMENT_SCOPE_LABELS).toEqual({
      en_cours: 'En cours',
      termines: 'Terminés',
      tous: 'Tous',
    });
  });
});

describe('pageCount et pageSlice', () => {
  it('une page même vide', () => {
    expect(pageCount(0, 50)).toBe(1);
    expect(pageSlice([], 1, 50)).toEqual([]);
  });

  it('découpe par tranches de la taille demandée', () => {
    const list = Array.from({ length: 120 }, (_, i) => i);
    expect(pageCount(120, 50)).toBe(3);
    expect(pageSlice(list, 1, 50)[0]).toBe(0);
    expect(pageSlice(list, 2, 50)[0]).toBe(50);
    expect(pageSlice(list, 3, 50)).toHaveLength(20);
  });

  it('borne la page demandée à la dernière page existante', () => {
    const list = Array.from({ length: 60 }, (_, i) => i);
    expect(pageSlice(list, 9, 50)).toHaveLength(10);
    expect(pageSlice(list, 0, 50)[0]).toBe(0);
  });
});

describe('emptyScopeMessage', () => {
  it('aucun message quand il reste des lignes', () => {
    expect(emptyScopeMessage(3, 'tous', false)).toBeNull();
  });

  it('dit en clair quelle portée et quel filtre ne donnent rien', () => {
    expect(emptyScopeMessage(0, 'termines', false)).toBe(
      'Aucun mandat pour ce filtre (portée « Terminés »).',
    );
    expect(emptyScopeMessage(0, 'en_cours', true)).toBe(
      'Aucun mandat pour ce filtre (portée « En cours », sans décret).',
    );
  });
});
