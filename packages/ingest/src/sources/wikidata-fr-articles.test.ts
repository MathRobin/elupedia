/**
 * Tests du client SPARQL (sources/wikidata-fr-articles.ts), sans réseau :
 * `fetch` est remplacé par un bouchon. Couvre surtout les réponses qui ne
 * sont pas ce qu'elles prétendent être — le corps tronqué servi en HTTP 200,
 * piège constaté le 03/12/2026 sur WDQS, qui ferait passer un index partiel
 * pour un index complet.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  articleName,
  birthDecades,
  buildArticlesQuery,
  parseSparqlArticles,
  fetchArticlesForRange,
  fetchSlice,
  fetchFrenchOfficeholderArticles,
  DEFAULT_RETRY_AFTER_MS,
  MIN_BIRTH_YEAR,
} from './wikidata-fr-articles.js';
import { readRetryAfterMs } from '../utils/retry.js';

/** Pas d'attente réelle dans les tests (cf. SliceTimings). */
const FAST = { retryDelayMs: 1, pauseMs: 1 };

function row(qid: string, birth: string, article: string) {
  return {
    person: { type: 'uri', value: `http://www.wikidata.org/entity/${qid}` },
    birth: { type: 'literal', value: birth },
    article: { type: 'uri', value: article },
  };
}

function sparqlBody(rows: ReturnType<typeof row>[]): string {
  return JSON.stringify({
    head: { vars: ['person', 'birth', 'article'] },
    results: { bindings: rows },
  });
}

function textResponse(body: string, status = 200, headers = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers(headers),
    text: () => Promise.resolve(body),
  } as Response;
}

describe('articleName', () => {
  it('decodes the slug and turns underscores into spaces', () => {
    expect(
      articleName('https://fr.wikipedia.org/wiki/G%C3%A9rard_Larcher'),
    ).toBe('Gérard Larcher');
  });

  it('drops the trailing disambiguation parenthesis', () => {
    expect(
      articleName(
        'https://fr.wikipedia.org/wiki/Christian_Simon_(homme_politique)',
      ),
    ).toBe('Christian Simon');
  });

  it('keeps a parenthesis that is part of the title', () => {
    expect(
      articleName('https://fr.wikipedia.org/wiki/Jean_(Pape)_Dupont'),
    ).toBe('Jean (Pape) Dupont');
  });

  it('falls back to the raw slug on invalid percent-encoding', () => {
    expect(articleName('https://fr.wikipedia.org/wiki/100%_pur')).toBe(
      '100% pur',
    );
  });
});

describe('birthDecades', () => {
  it('dedups and sorts the decades', () => {
    expect(
      birthDecades(['1961-02-03', '1968-12-31', '1954-01-01', '1975-06-06']),
    ).toEqual([1950, 1960, 1970]);
  });

  it('ignores missing dates', () => {
    expect(birthDecades([null, '1980-01-01', null])).toEqual([1980]);
  });

  it('ignores dates outside the plausible window', () => {
    // Le RNE porte une fiche née en 1691 : sans plancher, une requête WDQS
    // entière serait dépensée pour elle.
    expect(birthDecades(['1691-05-05', '2099-01-01'], 2026)).toEqual([]);
    expect(birthDecades([`${MIN_BIRTH_YEAR}-01-01`], 2026)).toEqual([
      MIN_BIRTH_YEAR,
    ]);
  });
});

describe('buildArticlesQuery', () => {
  it('bounds the slice on both sides', () => {
    const query = buildArticlesQuery(1960, 10);
    expect(query).toContain('"1960-01-01T00:00:00Z"^^xsd:dateTime');
    expect(query).toContain('"1970-01-01T00:00:00Z"^^xsd:dateTime');
    expect(query).toContain('wdt:P27 wd:Q142');
    expect(query).toContain('schema:isPartOf <https://fr.wikipedia.org/>');
  });

  it('bounds a one-year slice too', () => {
    const query = buildArticlesQuery(1937, 1);
    expect(query).toContain('"1937-01-01T00:00:00Z"^^xsd:dateTime');
    expect(query).toContain('"1938-01-01T00:00:00Z"^^xsd:dateTime');
  });

  it('refuses a slice it cannot interpolate safely', () => {
    expect(() => buildArticlesQuery(1899, 10)).toThrow(/Invalid slice start/);
    expect(() => buildArticlesQuery(1960.5, 10)).toThrow(/Invalid slice start/);
    expect(() => buildArticlesQuery(1960, 0)).toThrow(/Invalid slice width/);
  });
});

describe('parseSparqlArticles', () => {
  it('reads qid, name and short birth date', () => {
    const body = sparqlBody([
      row(
        'Q329',
        '1955-01-28T00:00:00Z',
        'https://fr.wikipedia.org/wiki/Nicolas_Sarkozy',
      ),
    ]);
    expect(parseSparqlArticles(body, '1950s')).toEqual([
      {
        qid: 'Q329',
        name: 'Nicolas Sarkozy',
        birthDate: '1955-01-28',
        articleUrl: 'https://fr.wikipedia.org/wiki/Nicolas_Sarkozy',
      },
    ]);
  });

  it('reads an empty result set', () => {
    expect(parseSparqlArticles(sparqlBody([]), '1900s')).toEqual([]);
  });

  it('rejects a truncated body instead of returning a partial index', () => {
    const full = sparqlBody([
      row('Q1', '1960-01-01T00:00:00Z', 'https://fr.wikipedia.org/wiki/A'),
      row('Q2', '1961-01-01T00:00:00Z', 'https://fr.wikipedia.org/wiki/B'),
    ]);
    const truncated = full.slice(0, Math.floor(full.length / 2));
    const error = parseSparqlArticles.bind(null, truncated, '1960s');
    expect(error).toThrow(/unreadable body \(truncated\?\)/);
    expect(error).toThrow(new RegExp(`${truncated.length} bytes`));
  });

  it('names an unexpected payload', () => {
    expect(() => parseSparqlArticles('{"boom":true}', '1960s')).toThrow(
      /unexpected payload/,
    );
  });

  it('rejects a row missing a column', () => {
    const body = JSON.stringify({
      results: { bindings: [{ person: { value: 'Q1' } }] },
    });
    expect(() => parseSparqlArticles(body, '1960s')).toThrow(/incomplete row/);
  });
});

describe('fetchArticlesForRange', () => {
  it('queries WDQS once and parses the rows', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        textResponse(
          sparqlBody([
            row(
              'Q7747',
              '1952-10-07T00:00:00Z',
              'https://fr.wikipedia.org/wiki/Anne_Hidalgo',
            ),
          ]),
        ),
      );

    await expect(fetchArticlesForRange(1950, 10, fetchFn)).resolves.toEqual([
      {
        qid: 'Q7747',
        name: 'Anne Hidalgo',
        birthDate: '1952-10-07',
        articleUrl: 'https://fr.wikipedia.org/wiki/Anne_Hidalgo',
      },
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url] = fetchFn.mock.calls[0] as [string];
    expect(url).toContain('https://query.wikidata.org/sparql?query=');
  });

  it('relays the Retry-After of a 429 to withRetry', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(textResponse('', 429, { 'retry-after': '11' }));

    const error = await fetchArticlesForRange(1960, 10, fetchFn).catch(
      (caught: unknown) => caught,
    );
    expect(readRetryAfterMs(error)).toBe(11_000);
    expect((error as Error).message).toContain('Wikidata SPARQL');
  });

  it('falls back to a default delay on a 429 without the header', async () => {
    const fetchFn = vi.fn().mockResolvedValue(textResponse('', 429));
    const error = await fetchArticlesForRange(1960, 10, fetchFn).catch(
      (caught: unknown) => caught,
    );
    expect(readRetryAfterMs(error)).toBe(DEFAULT_RETRY_AFTER_MS);
  });

  it('names the status of any other HTTP failure', async () => {
    const fetchFn = vi.fn().mockResolvedValue(textResponse('', 504));
    await expect(fetchArticlesForRange(1960, 10, fetchFn)).rejects.toThrow(
      /1960-1969 failed: 504/,
    );
  });
});

describe('fetchFrenchOfficeholderArticles', () => {
  it('queries one decade per entry and dedups on person + birth date', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse(
          sparqlBody([
            row(
              'Q1',
              '1951-01-01T00:00:00Z',
              'https://fr.wikipedia.org/wiki/A',
            ),
            // Même personne, même date : une seule entrée attendue.
            row(
              'Q1',
              '1951-01-01T00:00:00Z',
              'https://fr.wikipedia.org/wiki/A',
            ),
          ]),
        ),
      )
      .mockResolvedValueOnce(
        textResponse(
          sparqlBody([
            row(
              'Q2',
              '1962-02-02T00:00:00Z',
              'https://fr.wikipedia.org/wiki/B',
            ),
          ]),
        ),
      );

    const articles = await fetchFrenchOfficeholderArticles(
      [1950, 1960],
      fetchFn,
      FAST,
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(articles.map((article) => article.qid)).toEqual(['Q1', 'Q2']);
  });

  it('keeps both dates when Wikidata carries two for one person', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        textResponse(
          sparqlBody([
            row(
              'Q1',
              '1951-01-01T00:00:00Z',
              'https://fr.wikipedia.org/wiki/A',
            ),
            row(
              'Q1',
              '1951-06-30T00:00:00Z',
              'https://fr.wikipedia.org/wiki/A',
            ),
          ]),
        ),
      );

    const articles = await fetchFrenchOfficeholderArticles(
      [1950],
      fetchFn,
      FAST,
    );
    expect(articles.map((article) => article.birthDate)).toEqual([
      '1951-01-01',
      '1951-06-30',
    ]);
  });

  it('queries nothing when no decade is asked for', async () => {
    const fetchFn = vi.fn();
    await expect(
      fetchFrenchOfficeholderArticles([], fetchFn, FAST),
    ).resolves.toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('fetchSlice', () => {
  it('splits a slice that keeps failing, down to the year', async () => {
    // WDQS coupe la tranche 1930-1939 au même octet à chaque essai (constaté
    // le 03/12/2026) : rejouer ne sert à rien, réduire le volume si.
    const fetchFn = vi.fn((url: string) => {
      // Seule la décennie entière échoue ; ses moitiés passent.
      const wholeDecade =
        url.includes(encodeURIComponent('"1930-01-01')) &&
        url.includes(encodeURIComponent('"1940-01-01'));
      if (wholeDecade) return Promise.resolve(textResponse('{"truncated'));
      return Promise.resolve(
        textResponse(
          sparqlBody([
            row(
              'Q1',
              '1931-01-01T00:00:00Z',
              'https://fr.wikipedia.org/wiki/A',
            ),
          ]),
        ),
      );
    }) as unknown as typeof fetch;

    const articles = await fetchSlice(1930, 10, fetchFn, FAST);
    // Deux tentatives sur la décennie, puis deux moitiés qui passent.
    expect(articles).toHaveLength(2);
    expect(
      (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls.length,
    ).toBe(4);
  });

  it('gives up on a one-year slice instead of splitting forever', async () => {
    const fetchFn = vi.fn().mockResolvedValue(textResponse('{"truncated'));
    await expect(fetchSlice(1937, 1, fetchFn, FAST)).rejects.toThrow(
      /unreadable body/,
    );
    // Deux tentatives, pas de découpage en dessous de l'année.
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not split a slice that succeeds', async () => {
    const fetchFn = vi.fn().mockResolvedValue(textResponse(sparqlBody([])));
    await expect(fetchSlice(1950, 10, fetchFn, FAST)).resolves.toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
