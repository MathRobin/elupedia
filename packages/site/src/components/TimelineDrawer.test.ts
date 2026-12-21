/**
 * Tests de `humanize` (TimelineDrawer.tsx) : identifiants snake_case rendus en
 * libellés ; casse uniforme (tout minuscule ou tout majuscule) normalisée ;
 * casse mixte (noms propres, sigles, groupes) conservée telle quelle.
 */
import { describe, expect, it } from 'vitest';
import { humanize } from './TimelineDrawer';

describe('humanize (chronologie)', () => {
  it('transforme un identifiant snake_case en libellé', () => {
    expect(humanize('commission_des_lois')).toBe('Commission des lois');
  });

  it('normalise une casse uniforme (minuscules, majuscules)', () => {
    expect(humanize('lussan')).toBe('Lussan');
    expect(humanize('LUSSAN')).toBe('Lussan');
    expect(humanize('gers')).toBe('Gers');
  });

  it('garde une casse mixte telle quelle (noms propres, sigles, groupes)', () => {
    expect(humanize('1er adjoint au maire de Lussan')).toBe(
      '1er adjoint au maire de Lussan',
    );
    expect(humanize('Gers')).toBe('Gers');
    expect(humanize('MoDem')).toBe('MoDem');
    expect(humanize('Saint-Étienne')).toBe('Saint-Étienne');
    expect(humanize('Jérôme LOUBET')).toBe('Jérôme LOUBET');
    expect(humanize('Union Centriste (UC)')).toBe('Union Centriste (UC)');
    expect(humanize('Mer, pêche et souveraineté maritime')).toBe(
      'Mer, pêche et souveraineté maritime',
    );
  });
});
