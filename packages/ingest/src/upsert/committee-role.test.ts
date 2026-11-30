// Tests de committee-role : choix du rôle et de la date de fin quand la
// source publie plusieurs lignes pour la même appartenance.
import { describe, it, expect } from 'vitest';
import { pickRole, pickEndDate } from './committee-role.js';

describe('pickRole', () => {
  it('garde une fonction plutôt que rien', () => {
    expect(pickRole(null, 'Président')).toBe('Président');
    expect(pickRole('Président', null)).toBe('Président');
    expect(pickRole(null, null)).toBeNull();
  });

  it('garde la fonction la plus élevée', () => {
    expect(pickRole('Membre', 'Vice-Président')).toBe('Vice-Président');
    expect(pickRole('Vice-Président', 'Président')).toBe('Président');
    expect(pickRole('Premier Vice-Président', 'Président')).toBe('Président');
    expect(pickRole('Membre', 'Premier Vice-Président')).toBe(
      'Premier Vice-Président',
    );
    expect(pickRole('Rapporteur', 'Membre suppléant')).toBe('Rapporteur');
  });

  it('classe un libellé inconnu au-dessus d’une simple adhésion', () => {
    expect(pickRole('Membre du Bureau', 'Trésorier')).toBe('Trésorier');
    expect(pickRole('Trésorier', 'Vice-Président')).toBe('Vice-Président');
  });

  it('est stable quel que soit l’ordre des deux rôles', () => {
    expect(pickRole('Secrétaire', 'Président')).toBe(
      pickRole('Président', 'Secrétaire'),
    );
    expect(pickRole('Chef', 'Trésorier')).toBe(pickRole('Trésorier', 'Chef'));
  });
});

describe('pickEndDate', () => {
  it('garde une appartenance en cours', () => {
    expect(pickEndDate(null, '2025-06-30')).toBeNull();
    expect(pickEndDate('2025-06-30', null)).toBeNull();
  });

  it('garde la date la plus tardive', () => {
    expect(pickEndDate('2020-02-04', '2020-09-16')).toBe('2020-09-16');
    expect(pickEndDate('2020-09-16', '2020-02-04')).toBe('2020-09-16');
  });
});
