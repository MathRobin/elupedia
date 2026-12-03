/**
 * Tests du client Wikidata (sources/wikipedia.ts), sans réseau : `fetch` est
 * bouchonné. Couvre ce qui a été durci le 03/12/2026 — lecture de Retry-After
 * sur un 429, refus explicite d'une réponse 200 mal formée — et le plancher
 * de débit, testé par sa fonction pure (waitBeforeRequestMs) pour ne pas
 * attendre réellement.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  DEFAULT_RETRY_AFTER_MS,
  MIN_REQUEST_INTERVAL_MS,
  WikidataRateLimitError,
  apiErrorMessage,
  findWikipediaUrl,
  parseRetryAfterMs,
  waitBeforeRequestMs,
} from './wikipedia.js';
import { readRetryAfterMs } from '../utils/retry.js';

/** Réponse bouchonnée minimale, de la forme attendue par le client. */
function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function rateLimitResponse(retryAfter: string | null): Response {
  return {
    ok: false,
    status: 429,
    headers: new Headers(retryAfter ? { 'retry-after': retryAfter } : {}),
    text: async () => 'You are making too many requests to the API.',
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseRetryAfterMs', () => {
  it('reads a delay in seconds', () => {
    expect(parseRetryAfterMs('11')).toBe(11_000);
  });

  it('reads an HTTP date', () => {
    const now = Date.parse('2026-12-03T15:00:00Z');
    expect(parseRetryAfterMs('Thu, 03 Dec 2026 15:00:30 GMT', 1, now)).toBe(
      30_000,
    );
  });

  it('falls back when the header is absent or unreadable', () => {
    expect(parseRetryAfterMs(null)).toBe(DEFAULT_RETRY_AFTER_MS);
    expect(parseRetryAfterMs('soon')).toBe(DEFAULT_RETRY_AFTER_MS);
    expect(parseRetryAfterMs('   ')).toBe(DEFAULT_RETRY_AFTER_MS);
  });

  it('never returns a negative delay for a past date', () => {
    const now = Date.parse('2026-12-03T15:00:00Z');
    expect(parseRetryAfterMs('Thu, 03 Dec 2026 14:00:00 GMT', 1, now)).toBe(0);
  });
});

describe('waitBeforeRequestMs', () => {
  it('does not wait before the first request', () => {
    expect(waitBeforeRequestMs(0, 1_000)).toBe(0);
  });

  it('waits the remainder of the interval', () => {
    expect(waitBeforeRequestMs(1_000, 1_100)).toBe(
      MIN_REQUEST_INTERVAL_MS - 100,
    );
  });

  it('does not wait once the interval has elapsed', () => {
    expect(waitBeforeRequestMs(1_000, 1_000 + MIN_REQUEST_INTERVAL_MS)).toBe(0);
    expect(waitBeforeRequestMs(1_000, 9_999)).toBe(0);
  });
});

describe('apiErrorMessage', () => {
  it('describes an API error payload', () => {
    expect(
      apiErrorMessage({ error: { code: 'ratelimited', info: 'Slow down' } }),
    ).toBe('ratelimited: Slow down');
  });

  it('falls back to the code alone', () => {
    expect(apiErrorMessage({ error: { code: 'readonly' } })).toBe('readonly');
  });

  it('returns null on a normal payload', () => {
    expect(apiErrorMessage({ search: [] })).toBeNull();
    expect(apiErrorMessage(null)).toBeNull();
  });
});

describe('findWikipediaUrl', () => {
  it('relays the Retry-After delay of a 429', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rateLimitResponse('11')));

    const error = await findWikipediaUrl('Jean-Paul', 'BLOT').catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(WikidataRateLimitError);
    // C'est ce que withRetry lit pour attendre le délai demandé.
    expect(readRetryAfterMs(error)).toBe(11_000);
  });

  it('falls back to a default delay when the 429 carries no header', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rateLimitResponse(null)));

    const error = await findWikipediaUrl('Jean-Paul', 'BLOT').catch(
      (caught: unknown) => caught,
    );

    expect(readRetryAfterMs(error)).toBe(DEFAULT_RETRY_AFTER_MS);
  });

  it('names the API error behind a 200 without a search array', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: 'readonly', info: 'Maintenance' } }),
        ),
    );

    await expect(findWikipediaUrl('Auriane', 'RINKEL')).rejects.toThrow(
      /refused the query — readonly: Maintenance/,
    );
  });

  it('reports an unexpected payload instead of crashing on undefined', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ unexpected: true })),
    );

    const error = await findWikipediaUrl('Auriane', 'RINKEL').catch(
      (caught: unknown) => caught,
    );

    expect(String(error)).toContain('unexpected payload');
    // Le symptôme d'avant le 03/12/2026, qui ne disait rien de la cause.
    expect(String(error)).not.toContain("reading 'length'");
  });

  it('rejects a body that is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => '<html>502 Bad Gateway</html>',
      } as unknown as Response),
    );

    await expect(findWikipediaUrl('Auriane', 'RINKEL')).rejects.toThrow(
      /non-JSON body/,
    );
  });

  it('returns null when the search has no result', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ search: [] })),
    );

    await expect(findWikipediaUrl('Auriane', 'RINKEL')).resolves.toBeNull();
  });

  it('returns the frwiki URL of a French human', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ search: [{ id: 'Q2851133' }] }))
      .mockResolvedValueOnce(
        jsonResponse({
          entities: {
            Q2851133: {
              sitelinks: { frwiki: { title: 'Anne Hidalgo' } },
              claims: {
                P31: [{ mainsnak: { datavalue: { value: { id: 'Q5' } } } }],
                P27: [{ mainsnak: { datavalue: { value: { id: 'Q142' } } } }],
              },
            },
          },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(findWikipediaUrl('Anne', 'HIDALGO')).resolves.toBe(
      'https://fr.wikipedia.org/wiki/Anne_Hidalgo',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('skips an entity that is not a French human', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ search: [{ id: 'Q42' }] }))
        .mockResolvedValueOnce(
          jsonResponse({
            entities: {
              Q42: {
                sitelinks: { frwiki: { title: 'Douglas Adams' } },
                claims: {
                  P31: [{ mainsnak: { datavalue: { value: { id: 'Q5' } } } }],
                },
              },
            },
          }),
        ),
    );

    await expect(findWikipediaUrl('Douglas', 'ADAMS')).resolves.toBeNull();
  });

  it('names the API error behind a 200 without an entities object', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ search: [{ id: 'Q1' }] }))
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: 'badvalue', info: 'Bad ids' } }),
        ),
    );

    await expect(findWikipediaUrl('Jean', 'DUPONT')).rejects.toThrow(
      /entities refused the query — badvalue: Bad ids/,
    );
  });
});
