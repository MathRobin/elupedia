/**
 * Tests de `humanize` (TimelineDrawer.tsx) : les clés snake_case deviennent des
 * libellés, les libellés déjà humains gardent leur casse (noms propres, départements).
 */
import { describe, expect, it } from 'vitest';
import { humanize } from './TimelineDrawer';

describe('humanize (chronologie)', () => {
  it('transforme une clé snake_case en libellé', () => {
    expect(humanize('commission_des_lois')).toBe('Commission des lois');
  });

  it('garde la casse d’un libellé déjà humain (commune, département)', () => {
    expect(humanize('1er adjoint au maire de Lussan')).toBe(
      '1er adjoint au maire de Lussan',
    );
    expect(humanize('Gers')).toBe('Gers');
  });
});
