/**
 * Tests du bloc « Finances communales » (`commune-bursae.ts`, #644) :
 * fonctions pures (validation d'adresse, origine de test) et `loadCommuneBursae`
 * contre un faux serveur HTTP local (`BURSAE_ORIGIN` pointé dessus) couvrant
 * succès, 404, 503, réponse invalide, lenteur (timeout 2 s), code INSEE
 * différent et adresse de page hors Bursae. Le site réel n'est pas appelé.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearBursaeCache } from './bursae.js';
import {
  bursaeTestOrigin,
  canonicalBursaePageUrl,
  isAllowedBursaeUrl,
  loadCommuneBursae,
  safeBursaePageUrl,
} from './commune-bursae.js';

describe('adresses Bursae', () => {
  it('construit la page canonique par code INSEE', () => {
    expect(canonicalBursaePageUrl('33063')).toBe(
      'https://bursae.fr/collectivite/insee/33063',
    );
  });

  it('n accepte que https sur bursae.fr ou www.bursae.fr', () => {
    expect(isAllowedBursaeUrl('https://bursae.fr/collectivite/x')).toBe(true);
    expect(isAllowedBursaeUrl('https://www.bursae.fr/collectivite/x')).toBe(
      true,
    );
    expect(isAllowedBursaeUrl('http://bursae.fr/x')).toBe(false);
    expect(isAllowedBursaeUrl('https://bursae.fr.evil.example/x')).toBe(false);
    expect(isAllowedBursaeUrl('https://evil.example/bursae.fr')).toBe(false);
    expect(isAllowedBursaeUrl('pas une url')).toBe(false);
  });

  it('retombe sur la page canonique si l adresse reçue est douteuse', () => {
    expect(safeBursaePageUrl('https://evil.example/', '33063')).toBe(
      'https://bursae.fr/collectivite/insee/33063',
    );
    expect(safeBursaePageUrl(null, '33063')).toBe(
      'https://bursae.fr/collectivite/insee/33063',
    );
    expect(safeBursaePageUrl('https://www.bursae.fr/c/33063', '33063')).toBe(
      'https://www.bursae.fr/c/33063',
    );
  });

  it('lit BURSAE_ORIGIN à l appel, sans slash final', () => {
    const previous = process.env.BURSAE_ORIGIN;
    try {
      delete process.env.BURSAE_ORIGIN;
      expect(bursaeTestOrigin()).toBeNull();
      process.env.BURSAE_ORIGIN = 'http://127.0.0.1:9999/';
      expect(bursaeTestOrigin()).toBe('http://127.0.0.1:9999');
    } finally {
      if (previous === undefined) delete process.env.BURSAE_ORIGIN;
      else process.env.BURSAE_ORIGIN = previous;
    }
  });
});

/** Réponse oEmbed valide pour une commune donnée. */
function payloadFor(code: string, pageSrc: string, insee = code) {
  return {
    type: 'rich',
    version: '1.0',
    title: `Commune ${code} — Finances communales | Bursae`,
    provider_name: 'Bursae',
    provider_url: 'https://bursae.fr',
    html: `<iframe src="${pageSrc}" width="600" height="400" frameborder="0"></iframe>`,
    width: 600,
    height: 400,
    code_insee: insee,
  };
}

describe('loadCommuneBursae contre un faux serveur Bursae', () => {
  let server: http.Server;
  let origin: string;
  const previousOrigin = process.env.BURSAE_ORIGIN;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://fake.local');
      const target = url.searchParams.get('url') ?? '';
      const code = target.split('/').pop() ?? '';
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      };
      switch (code) {
        case '33063':
          return send(
            200,
            payloadFor(code, 'https://bursae.fr/collectivite/insee/33063'),
          );
        case '99001':
          return send(404, { error: 'hors couverture' });
        case '99002':
          return send(503, { error: 'indisponible' });
        case '99003':
          return send(200, {
            ...payloadFor(code, 'https://bursae.fr/x'),
            type: 'photo',
          });
        case '99004':
          // Lenteur : au-delà du délai de 2 s, le client abandonne.
          return setTimeout(
            () => send(200, payloadFor(code, 'https://bursae.fr/x')),
            3000,
          );
        case '99005':
          return send(200, payloadFor(code, 'https://bursae.fr/x', '99999'));
        case '99006':
          return send(200, payloadFor(code, 'https://evil.example/page'));
        case '99007':
          return send(200, {
            ...payloadFor(code, 'https://bursae.fr/x'),
            provider_url: 'javascript:alert(1)',
          });
        default:
          return send(404, {});
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (previousOrigin === undefined) delete process.env.BURSAE_ORIGIN;
    else process.env.BURSAE_ORIGIN = previousOrigin;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    clearBursaeCache();
    process.env.BURSAE_ORIGIN = origin;
  });

  it('succès : renvoie le bloc avec la page Bursae validée', async () => {
    const block = await loadCommuneBursae('33063');
    expect(block).toEqual({
      pageUrl: 'https://bursae.fr/collectivite/insee/33063',
      title: 'Commune 33063 — Finances communales | Bursae',
      width: 600,
      height: 400,
      providerName: 'Bursae',
      providerUrl: 'https://bursae.fr',
    });
  });

  it('hors couverture (404) : null, sans erreur', async () => {
    expect(await loadCommuneBursae('99001')).toBeNull();
  });

  it('indisponible (503) : null, la page reste rendue', async () => {
    expect(await loadCommuneBursae('99002')).toBeNull();
  });

  it('réponse invalide (type photo) : null', async () => {
    expect(await loadCommuneBursae('99003')).toBeNull();
  });

  it('lenteur au-delà de 2 s : null', async () => {
    const started = Date.now();
    expect(await loadCommuneBursae('99004')).toBeNull();
    expect(Date.now() - started).toBeLessThan(2900);
  }, 10000);

  it('code INSEE renvoyé différent de celui demandé : null', async () => {
    expect(await loadCommuneBursae('99005')).toBeNull();
  });

  it('adresse de page hors Bursae : remplacée par la page canonique', async () => {
    const block = await loadCommuneBursae('99006');
    expect(block?.pageUrl).toBe('https://bursae.fr/collectivite/insee/99006');
  });

  it('adresse d attribution hors Bursae (javascript:) : remplacée par bursae.fr', async () => {
    const block = await loadCommuneBursae('99007');
    expect(block?.providerUrl).toBe('https://www.bursae.fr');
  });
});
