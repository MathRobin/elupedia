/**
 * Tests du refus d'accès de Léonore (03/12/2026 : tout l'hôte répondait
 * « 403 nginx »). Un 403 ou un 429 doit être distingué d'un échec portant
 * sur la fiche cherchée, sinon l'appelant déroule ses ~46 000 noms contre un
 * service qui le bloque. fetch simulé ; aucun réseau.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  SourceAccessDeniedError,
  fetchFicheDetail,
  searchDecorations,
} from './legion-honneur.js';

function statusResponse(status: number) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ total: 0, count: 0, results: [] }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('searchDecorations', () => {
  it('lève SourceAccessDeniedError sur 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(403)));

    await expect(searchDecorations('DURAND')).rejects.toBeInstanceOf(
      SourceAccessDeniedError,
    );
  });

  it('lève SourceAccessDeniedError sur 429', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(429)));

    await expect(searchDecorations('DURAND')).rejects.toBeInstanceOf(
      SourceAccessDeniedError,
    );
  });

  it('ne retente pas un refus d’accès', async () => {
    const fetchMock = vi.fn().mockResolvedValue(statusResponse(403));
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchDecorations('DURAND')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('laisse un 404 en erreur ordinaire, pas en refus d’accès', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(404)));

    const error = await searchDecorations('DURAND').catch(
      (e: unknown) => e as Error,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SourceAccessDeniedError);
    expect(error.message).toContain('404');
  });

  it('identifie le projet par un User-Agent', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ total: 0, count: 0, results: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await searchDecorations('DURAND');

    const init = fetchMock.mock.calls[0][1] as {
      headers: Record<string, string>;
    };
    expect(init.headers['User-Agent']).toContain('Elupedia');
  });
});

describe('fetchFicheDetail', () => {
  it('lève SourceAccessDeniedError sur 403 au lieu de renvoyer null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(403)));

    await expect(fetchFicheDetail('ref-1')).rejects.toBeInstanceOf(
      SourceAccessDeniedError,
    );
  });

  it('renvoie null sur 404 : la fiche est absente, pas l’accès', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(404)));

    expect(await fetchFicheDetail('ref-1')).toBeNull();
  });
});
