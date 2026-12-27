/**
 * Tests de photo-url.ts : liste blanche d'hôtes (`isAllowedPhotoUrl`,
 * `safePhotoUrl`) et téléchargement protégé (`fetchAllowedPhoto`) avec un
 * `fetch` simulé, sans réseau. Couvre les formes classiques de SSRF (IP
 * littérale, boucle locale, métadonnées cloud, identifiants, port, http,
 * sous-domaine piège) et les redirections vers un hôte refusé.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  PHOTO_MAX_BYTES,
  fetchAllowedPhoto,
  isAllowedPhotoUrl,
  safePhotoUrl,
} from './photo-url.js';

const OK_URL =
  'https://www.assemblee-nationale.fr/dyn/static/tribun/17/photos/carre/1.jpg';

describe('isAllowedPhotoUrl', () => {
  it.each([
    OK_URL,
    'https://www.senat.fr/senimg/dupont_jean123_carre.jpg',
    'https://www.europarl.europa.eu/mepphoto/1.jpg',
    'https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg?width=300',
    'https://upload.wikimedia.org/wikipedia/commons/a/a1/X.jpg',
  ])('accepte %s', (url) => {
    expect(isAllowedPhotoUrl(url)).toBe(true);
  });

  it.each([
    null,
    undefined,
    '',
    'pas une url',
    'http://www.senat.fr/senimg/x.jpg',
    'https://127.0.0.1/x.jpg',
    'https://localhost/x.jpg',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/x.jpg',
    'https://example.com/x.jpg',
    'https://www.senat.fr.evil.example/x.jpg',
    'https://evil.example/www.senat.fr/x.jpg',
    'https://www.senat.fr@evil.example/x.jpg',
    'https://user:pass@www.senat.fr/x.jpg',
    'https://www.senat.fr:8443/x.jpg',
    'https://www.senat.fr./x.jpg',
    'https://www.sénat.fr/x.jpg',
    'file:///etc/passwd',
    'ftp://www.senat.fr/x.jpg',
  ])('refuse %s', (url) => {
    expect(isAllowedPhotoUrl(url)).toBe(false);
  });
});

describe('safePhotoUrl', () => {
  it("renvoie l'URL autorisée telle quelle et null sinon", () => {
    expect(safePhotoUrl(OK_URL)).toBe(OK_URL);
    expect(safePhotoUrl('https://127.0.0.1/x.jpg')).toBeNull();
    expect(safePhotoUrl(null)).toBeNull();
  });
});

function image(
  status = 200,
  headers: Record<string, string> = {},
  body: BodyInit | null = new Uint8Array(200),
) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'image/jpeg', ...headers },
  });
}

const OPTIONS = { userAgent: 'test' };

describe('fetchAllowedPhoto', () => {
  it('télécharge une photo autorisée, en redirection manuelle et avec un délai', async () => {
    const fetchFn = vi.fn(async () => image());
    const photo = await fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn });
    expect(photo.bytes).toHaveLength(200);
    expect(photo.contentType).toBe('image/jpeg');
    expect(fetchFn).toHaveBeenCalledWith(
      OK_URL,
      expect.objectContaining({
        redirect: 'manual',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('refuse une image SVG (script possible une fois servie depuis S3)', async () => {
    const fetchFn = vi.fn(async () =>
      image(200, { 'content-type': 'image/svg+xml' }, '<svg/>'),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('type de contenu refusé');
  });

  it('refuse une redirection de https vers http sur un hôte autorisé', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://www.senat.fr/x.jpg' },
        }),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('non autorisée');
  });

  it("n'appelle jamais fetch pour un hôte refusé", async () => {
    const fetchFn = vi.fn(async () => image());
    await expect(
      fetchAllowedPhoto('http://169.254.169.254/x.jpg', {
        ...OPTIONS,
        fetchFn,
      }),
    ).rejects.toThrow('non autorisée');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('suit une redirection vers un hôte autorisé', async () => {
    const target = 'https://upload.wikimedia.org/x.jpg';
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: target } }),
      )
      .mockResolvedValueOnce(image());
    const photo = await fetchAllowedPhoto(
      'https://commons.wikimedia.org/wiki/Special:FilePath/X.jpg',
      { ...OPTIONS, fetchFn },
    );
    expect(photo.bytes).toHaveLength(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[1][0]).toBe(target);
  });

  it('refuse une redirection vers une adresse interne, sans la télécharger', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        }),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('non autorisée');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('refuse une redirection relative qui sort de la liste', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: '//evil.test/' },
        }),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('non autorisée');
  });

  it('refuse une boucle de redirections', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(null, { status: 302, headers: { location: OK_URL } }),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('trop de redirections');
  });

  it('refuse une redirection sans en-tête Location', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 301 }));
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('sans Location');
  });

  it('refuse un statut HTTP en erreur', async () => {
    const fetchFn = vi.fn(async () => image(404));
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('HTTP 404');
  });

  it("refuse un contenu qui n'est pas une image", async () => {
    const fetchFn = vi.fn(async () =>
      image(200, { 'content-type': 'text/html; charset=utf-8' }, '<html>'),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('type de contenu refusé');
  });

  it('refuse un Content-Length au-dessus du plafond', async () => {
    const fetchFn = vi.fn(async () =>
      image(200, { 'content-length': String(PHOTO_MAX_BYTES + 1) }),
    );
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn }),
    ).rejects.toThrow('trop lourde');
  });

  it('refuse un corps qui dépasse le plafond malgré un Content-Length absent', async () => {
    const fetchFn = vi.fn(async () => image(200, {}, new Uint8Array(1500)));
    await expect(
      fetchAllowedPhoto(OK_URL, { ...OPTIONS, fetchFn, maxBytes: 1000 }),
    ).rejects.toThrow('trop lourde');
  });
});
