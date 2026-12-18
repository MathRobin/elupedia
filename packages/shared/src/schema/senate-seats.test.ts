/**
 * Tests de la table `senate_seats` (#511, lot 2a) : nom de table, clé
 * primaire, unicité du siège et contrainte 1..348 telles que déclarées dans
 * le schéma Drizzle. La contrainte réelle en base est couverte par la
 * migration 0053 (`drizzle/0053_flawless_doomsday.sql`).
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { senateSeats, SENATE_SEAT_COUNT } from './index.js';

describe('senate_seats', () => {
  const config = getTableConfig(senateSeats);

  it('se nomme senate_seats avec une place par fiche (clé = official_id)', () => {
    expect(config.name).toBe('senate_seats');
    const pk = config.columns.find((c) => c.name === 'official_id');
    expect(pk?.primary).toBe(true);
    expect(config.foreignKeys.length).toBe(1);
  });

  it('impose un siège unique et le garde-fou 1..348', () => {
    expect(SENATE_SEAT_COUNT).toBe(348);
    const unique = config.indexes.find(
      (i) => i.config.name === 'senate_seats_seat_number_idx',
    );
    expect(unique?.config.unique).toBe(true);
    const check = config.checks.find(
      (c) => c.name === 'senate_seats_seat_number_check',
    );
    expect(check).toBeDefined();
  });
});
