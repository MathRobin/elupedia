/**
 * Tests de la lecture des crédits Commons par lots (#727) : découpage,
 * dédoublonnage, titres normalisés, fichiers absents, lot en échec.
 * Réponses fictives, aucun appel réseau.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fetchCommonsCredits,
  chunkList,
  COMMONS_USER_AGENT,
} from './commons-credits.js';

function okResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Réponse MediaWiki pour les titres demandés (un fichier sur deux absent). */
function fakeApi(titles: string[]) {
  const pages = titles.map((title, i) =>
    i % 2 === 0
      ? {
          title,
          imageinfo: [
            {
              extmetadata: {
                Artist: { value: `<a href="x">Auteur ${i}</a>` },
                LicenseShortName: { value: 'CC BY 4.0' },
                LicenseUrl: {
                  value: 'https://creativecommons.org/licenses/by/4.0',
                },
              },
            },
          ],
        }
      : { title, missing: true },
  );
  return okResponse({ query: { pages } });
}

describe('chunkList', () => {
  it('découpe en lots de taille fixe, le dernier plus court', () => {
    expect(chunkList([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkList([], 50)).toEqual([]);
  });
});

describe('fetchCommonsCredits', () => {
  it('envoie 50 titres au plus par requête, avec le User-Agent générique', async () => {
    const names = Array.from({ length: 120 }, (_, i) => `Fichier ${i}.jpg`);
    const calls: Array<{ url: string; headers: HeadersInit | undefined }> = [];
    const fetchFn = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, headers: init?.headers });
        const titles = new URL(url).searchParams.get('titles')!.split('|');
        return fakeApi(titles);
      },
    ) as unknown as typeof fetch;

    const result = await fetchCommonsCredits(names, { fetchFn, delayMs: 0 });

    expect(calls).toHaveLength(3);
    for (const call of calls) {
      const titles = new URL(call.url).searchParams.get('titles')!.split('|');
      expect(titles.length).toBeLessThanOrEqual(50);
      expect(call.headers).toEqual({ 'User-Agent': COMMONS_USER_AGENT });
    }
    expect(COMMONS_USER_AGENT).not.toMatch(/@/);
    expect(result.failedFiles).toEqual([]);
    expect(result.credits.size + result.missing.length).toBe(120);
  });

  it('ne demande qu’une fois un fichier répété', async () => {
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const titles = new URL(String(input)).searchParams
        .get('titles')!
        .split('|');
      return fakeApi(titles);
    }) as unknown as typeof fetch;

    await fetchCommonsCredits(['A.jpg', 'A.jpg', 'B.jpg'], {
      fetchFn,
      delayMs: 0,
    });

    const titles = new URL(
      String((fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]),
    ).searchParams.get('titles');
    expect(titles).toBe('File:A.jpg|File:B.jpg');
  });

  it('suit les titres normalisés par Commons (espaces devenus underscores)', async () => {
    const fetchFn = vi.fn(async () =>
      okResponse({
        query: {
          normalized: [
            {
              from: 'File:Portrait exemple.jpg',
              to: 'File:Portrait_exemple.jpg',
            },
          ],
          pages: [
            {
              title: 'File:Portrait_exemple.jpg',
              imageinfo: [
                {
                  extmetadata: {
                    Artist: { value: 'Auteur Fictif' },
                    LicenseShortName: { value: 'CC0' },
                  },
                },
              ],
            },
          ],
        },
      }),
    ) as unknown as typeof fetch;

    const result = await fetchCommonsCredits(['Portrait exemple.jpg'], {
      fetchFn,
      delayMs: 0,
    });

    expect(result.credits.get('Portrait exemple.jpg')).toEqual({
      author: 'Auteur Fictif',
      license: 'CC0',
      licenseUrl: null,
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Portrait_exemple.jpg',
    });
  });

  it('classe un fichier absent dans missing, sans crédit', async () => {
    const fetchFn = vi.fn(async () =>
      okResponse({
        query: { pages: [{ title: 'File:Absent.jpg', missing: true }] },
      }),
    ) as unknown as typeof fetch;

    const result = await fetchCommonsCredits(['Absent.jpg'], {
      fetchFn,
      delayMs: 0,
    });

    expect(result.missing).toEqual(['Absent.jpg']);
    expect(result.credits.size).toBe(0);
  });

  it('range en failedFiles un lot en échec, sans bloquer les suivants', async () => {
    const names = Array.from({ length: 60 }, (_, i) => `F${i}.jpg`);
    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const titles = new URL(String(input)).searchParams
        .get('titles')!
        .split('|');
      if (titles[0] === 'File:F0.jpg') throw new TypeError('fetch failed');
      return okResponse({
        query: { pages: titles.map((t) => ({ title: t, missing: true })) },
      });
    }) as unknown as typeof fetch;

    const result = await fetchCommonsCredits(names, {
      fetchFn,
      delayMs: 0,
      batchSize: 50,
      retryBaseDelayMs: 0,
    });

    expect(result.failedFiles).toHaveLength(50);
    expect(result.failedFiles).toContain('F0.jpg');
    expect(result.missing).toEqual([
      'F50.jpg',
      'F51.jpg',
      'F52.jpg',
      'F53.jpg',
      'F54.jpg',
      'F55.jpg',
      'F56.jpg',
      'F57.jpg',
      'F58.jpg',
      'F59.jpg',
    ]);
  }, 20_000);
});
