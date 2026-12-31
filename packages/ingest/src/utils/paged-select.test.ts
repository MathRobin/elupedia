/**
 * Tests de selectAllById : pagination keyset par id, arrêt sur page courte,
 * multiple exact de la taille de page, garde-fous (curseur non croissant, id
 * absent, taille de page invalide). Aucune base : `fetchPage` est une table
 * triée en mémoire qui reproduit le SQL (`where id > after order by id limit n`).
 */
import { describe, it, expect } from 'vitest';
import { selectAllById } from './paged-select.js';

function table(n: number): Array<{ id: string; v: number }> {
  // ids lowercase, triés en ordre texte (comme un uuid en Postgres)
  return Array.from({ length: n }, (_, i) => ({
    id: `id-${String(i).padStart(6, '0')}`,
    v: i,
  }));
}

function fakeFetch(rows: Array<{ id: string }>) {
  const calls: Array<{ after: string | null; limit: number }> = [];
  const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
  // Première position dont l'id est > after (dichotomie sur le tableau trié) :
  // un filtre linéaire par page coûtait 26 × 510 000 comparaisons sur le test
  // des 510 000 lignes (~0,7 s, la cause du dépassement de délai sous charge).
  const firstAfter = (after: string): number => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid]!.id > after) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  const fetchPage = async (after: string | null, limit: number) => {
    calls.push({ after, limit });
    const start = after === null ? 0 : firstAfter(after);
    return sorted.slice(start, start + limit);
  };
  return { fetchPage, calls };
}

describe('selectAllById', () => {
  it('reads every row across pages and never asks for more than pageSize', async () => {
    const rows = table(25);
    const { fetchPage, calls } = fakeFetch(rows);
    const result = await selectAllById(fetchPage, 10);
    expect(result.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(calls.every((c) => c.limit === 10)).toBe(true);
    expect(calls.map((c) => c.after)).toEqual([null, 'id-000009', 'id-000019']);
  });

  it('stops on a short last page without an extra call', async () => {
    const { fetchPage, calls } = fakeFetch(table(12));
    const result = await selectAllById(fetchPage, 10);
    expect(result).toHaveLength(12);
    expect(calls).toHaveLength(2);
  });

  it('makes one extra empty call when the row count is an exact multiple', async () => {
    const { fetchPage, calls } = fakeFetch(table(20));
    const result = await selectAllById(fetchPage, 10);
    expect(result).toHaveLength(20);
    expect(calls).toHaveLength(3);
    expect(calls[2]!.after).toBe('id-000019');
  });

  it('returns an empty list for an empty table in one call', async () => {
    const { fetchPage, calls } = fakeFetch([]);
    expect(await selectAllById(fetchPage, 10)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('handles 510 000 rows with the default page size without loss', async () => {
    const rows = table(510_000);
    const { fetchPage, calls } = fakeFetch(rows);
    const result = await selectAllById(fetchPage);
    expect(result).toHaveLength(510_000);
    // 25 pages pleines + 1 page de 10 000 lignes : 26 appels, pas d appel de plus.
    expect(calls).toHaveLength(26);
  });

  it('refuses a page whose ids are not strictly increasing (ORDER BY missing)', async () => {
    const unsorted = async () => [{ id: 'b' }, { id: 'a' }];
    await expect(selectAllById(unsorted, 2)).rejects.toThrow('ordre des ids');
  });

  it('refuses a duplicated id inside a page', async () => {
    const dup = async () => [{ id: 'a' }, { id: 'a' }];
    await expect(selectAllById(dup, 2)).rejects.toThrow('ordre des ids');
  });

  it('refuses a page that restarts before the cursor (filter id > afterId missing)', async () => {
    const rows = table(12);
    const noFilter = async (_after: string | null, limit: number) =>
      rows.slice(0, limit);
    await expect(selectAllById(noFilter, 10)).rejects.toThrow('ordre des ids');
  });

  it('refuses a row without id', async () => {
    const noId = async () => [{ id: '' }, { id: '' }];
    await expect(selectAllById(noId, 2)).rejects.toThrow('ligne sans id');
  });

  it('refuses an invalid page size', async () => {
    await expect(selectAllById(async () => [], 0)).rejects.toThrow(
      'pageSize invalide',
    );
    await expect(selectAllById(async () => [], 1.5)).rejects.toThrow(
      'pageSize invalide',
    );
  });
});
