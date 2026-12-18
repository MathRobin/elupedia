/**
 * Validation de senateurs.json (#511, PR 2) : parseSenateSeats est pure, testée
 * sans réseau. Cas : entrée valide, siège hors bornes, siège non entier,
 * matricule absent, matricule ou siège en double, réponse non tableau.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  FETCH_TIMEOUT_MS,
  MIN_VALID_ENTRIES,
  fetchSenateSeats,
  parseSenateSeats,
  SEAT_MAX,
  SEAT_MIN,
} from './senat-seats.js';

describe('parseSenateSeats', () => {
  it('garde les entrées valides et leur place', () => {
    const parsed = parseSenateSeats([
      { matricule: '19591F', siege: 1 },
      { matricule: '21071F', siege: 138 },
    ]);
    expect(parsed.entries).toEqual([
      { matricule: '19591F', seat: 1 },
      { matricule: '21071F', seat: 138 },
    ]);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.total).toBe(2);
  });

  it('rejette un siège hors 1..348', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 0 },
      { matricule: 'B', siege: SEAT_MAX + 1 },
      { matricule: 'C', siege: SEAT_MIN },
    ]);
    expect(parsed.entries.map((e) => e.matricule)).toEqual(['C']);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      `siège hors ${SEAT_MIN}..${SEAT_MAX}`,
      `siège hors ${SEAT_MIN}..${SEAT_MAX}`,
    ]);
  });

  it('rejette un siège non entier ou absent', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 3.5 },
      { matricule: 'B', siege: '12' },
      { matricule: 'C' },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected).toHaveLength(3);
  });

  it('rejette une entrée sans matricule', () => {
    const parsed = parseSenateSeats([
      { siege: 4 },
      { matricule: '  ', siege: 5 },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected.every((r) => r.matricule === null)).toBe(true);
  });

  it('rejette toutes les entrées qui partagent un même siège', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 7 },
      { matricule: 'B', siege: 7 },
      { matricule: 'C', siege: 8 },
    ]);
    expect(parsed.entries).toEqual([{ matricule: 'C', seat: 8 }]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'siège 7 en double',
      'siège 7 en double',
    ]);
  });

  it("rejette toutes les entrées d'un même matricule", () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 7 },
      { matricule: 'A', siege: 9 },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'matricule en double',
      'matricule en double',
    ]);
  });

  it("refuse une réponse qui n'est pas un tableau", () => {
    expect(() => parseSenateSeats({ senateurs: [] })).toThrow(/tableau/);
  });
});

describe('fetchSenateSeats', () => {
  const fixture = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      matricule: `M${i + 1}`,
      siege: i + 1,
    }));
  const fakeFetch = (body: string | unknown[], status = 200) =>
    vi.fn(async () =>
      typeof body === 'string'
        ? new Response(body, { status })
        : new Response(JSON.stringify(body), { status }),
    ) as unknown as typeof fetch;

  it('renvoie les places valides et passe un délai à la requête', async () => {
    const fetchFn = fakeFetch(fixture(348));
    const parsed = await fetchSenateSeats(fetchFn);
    expect(parsed.entries).toHaveLength(348);
    const init = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as RequestInit;
    expect(init.signal).toBeDefined();
    expect(FETCH_TIMEOUT_MS).toBe(30_000);
  });

  it('annule la requête au délai et lève une erreur', async () => {
    // Faux fetch qui n'répond jamais et rejette à l'annulation du signal.
    const hangingFetch = vi.fn(
      (_url: unknown, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
        }),
    ) as unknown as typeof fetch;
    await expect(fetchSenateSeats(hangingFetch, 20)).rejects.toMatchObject({
      name: 'TimeoutError',
    });
  });

  it('lève une erreur sur HTTP non 2xx', async () => {
    await expect(fetchSenateSeats(fakeFetch([], 503))).rejects.toThrow(
      /HTTP 503/,
    );
  });

  it('refuse une réponse vide', async () => {
    await expect(fetchSenateSeats(fakeFetch([]))).rejects.toThrow(
      /places valides/,
    );
  });

  it('refuse une réponse tronquée (JSON invalide)', async () => {
    await expect(
      fetchSenateSeats(fakeFetch('[{"matricule":"M1","siege":1},')),
    ).rejects.toThrow();
  });

  it(`refuse sous le seuil de ${MIN_VALID_ENTRIES} places valides`, async () => {
    await expect(
      fetchSenateSeats(fakeFetch(fixture(MIN_VALID_ENTRIES - 1))),
    ).rejects.toThrow(/places valides/);
  });
});
