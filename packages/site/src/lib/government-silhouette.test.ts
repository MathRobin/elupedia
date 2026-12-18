/**
 * Tests de isGovernmentOfficial (#542) : choisit la silhouette plutôt que les
 * initiales pour un élu sans photo, selon ses types de mandat.
 */
import { describe, it, expect } from 'vitest';
import { isGovernmentOfficial } from './officials-directory.js';

describe('isGovernmentOfficial', () => {
  it("vrai pour un premier ministre, un ministre ou un secrétaire d'État", () => {
    expect(isGovernmentOfficial([{ mandateType: 'premier_ministre' }])).toBe(
      true,
    );
    expect(isGovernmentOfficial([{ mandateType: 'ministre' }])).toBe(true);
    expect(isGovernmentOfficial([{ mandateType: 'secretaire_etat' }])).toBe(
      true,
    );
  });

  it("vrai dès qu'un mandat gouvernemental figure parmi les mandats", () => {
    expect(
      isGovernmentOfficial([
        { mandateType: 'maire' },
        { mandateType: 'ministre' },
      ]),
    ).toBe(true);
  });

  it('faux pour un élu sans mandat gouvernemental', () => {
    expect(isGovernmentOfficial([{ mandateType: 'maire' }])).toBe(false);
    expect(isGovernmentOfficial([{ mandateType: 'depute' }])).toBe(false);
    expect(isGovernmentOfficial([{ mandateType: 'charge_de_mission' }])).toBe(
      false,
    );
  });

  it('faux sans mandat', () => {
    expect(isGovernmentOfficial([])).toBe(false);
  });
});
