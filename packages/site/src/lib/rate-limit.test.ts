/**
 * Tests de lib/rate-limit.ts (#583) : fenêtre fixe par IP, délai Retry-After,
 * éviction, clé d'IP, réponse 429 et messages texte. Sans horloge réelle.
 */
import { describe, it, expect } from 'vitest';
import {
  clientKey,
  createRateLimiter,
  isDevBypass,
  parseRetryAfter,
  rateLimitMessage,
  tooManyRequestsResponse,
} from './rate-limit.js';

function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('createRateLimiter, plafond de clés', () => {
  it('évince la fenêtre la plus ancienne quand la limite de clés est atteinte', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      maxKeys: 2,
      now: c.now,
    });
    limiter.check('a');
    c.advance(1);
    limiter.check('b');
    c.advance(1);
    // « c » évince « a » (la plus ancienne) : « b » garde sa fenêtre et reste refusée.
    expect(limiter.check('c').allowed).toBe(true);
    expect(limiter.check('b').allowed).toBe(false);
    // « a » a été évincée : elle repart d’une fenêtre neuve.
    expect(limiter.check('a').allowed).toBe(true);
  });

  it('une clé déjà suivie ne provoque pas d’éviction', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      maxKeys: 2,
      now: c.now,
    });
    limiter.check('a');
    limiter.check('b');
    expect(limiter.check('a').allowed).toBe(false);
    expect(limiter.check('b').allowed).toBe(false);
  });
});

describe('createRateLimiter', () => {
  it('autorise jusqu’à la limite puis refuse avec le délai restant', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 3,
      windowMs: 60_000,
      now: c.now,
    });
    expect(limiter.check('a')).toEqual({ allowed: true });
    expect(limiter.check('a')).toEqual({ allowed: true });
    expect(limiter.check('a')).toEqual({ allowed: true });
    expect(limiter.check('a')).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it('décompte le délai restant dans la fenêtre, arrondi à la seconde supérieure', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: c.now,
    });
    limiter.check('a');
    c.advance(20_500);
    expect(limiter.check('a')).toEqual({
      allowed: false,
      retryAfterSeconds: 40,
    });
  });

  it('réouvre une nouvelle fenêtre à l’expiration', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: c.now,
    });
    limiter.check('a');
    expect(limiter.check('a').allowed).toBe(false);
    c.advance(60_000);
    expect(limiter.check('a')).toEqual({ allowed: true });
  });

  it('compte chaque IP séparément', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: c.now,
    });
    expect(limiter.check('a').allowed).toBe(true);
    expect(limiter.check('b').allowed).toBe(true);
    expect(limiter.check('a').allowed).toBe(false);
  });

  it('évince les fenêtres les plus anciennes quand le nombre de clés atteint le maximum', () => {
    const c = clock();
    const limiter = createRateLimiter({
      limit: 1,
      windowMs: 60_000,
      maxKeys: 2,
      now: c.now,
    });
    limiter.check('a');
    limiter.check('b');
    c.advance(60_000);
    // « a » et « b » sont expirées : la nouvelle clé ne doit pas être refusée.
    expect(limiter.check('c')).toEqual({ allowed: true });
    expect(limiter.check('a')).toEqual({ allowed: true });
  });
});

describe('clientKey', () => {
  const noAddress = () => undefined;

  it('prend x-vercel-forwarded-for en premier (réécrit par Vercel)', () => {
    const request = new Request('https://site.test/', {
      headers: {
        'x-vercel-forwarded-for': '203.0.113.7',
        'x-forwarded-for': '198.51.100.9',
      },
    });
    expect(clientKey(request, () => '192.0.2.1')).toBe('203.0.113.7');
  });

  it('se rabat sur x-forwarded-for (premier élément), puis clientAddress', () => {
    const forwarded = new Request('https://site.test/', {
      headers: { 'x-forwarded-for': '203.0.113.8, 10.0.0.1' },
    });
    expect(clientKey(forwarded, () => '192.0.2.1')).toBe('203.0.113.8');
    const plain = new Request('https://site.test/');
    expect(clientKey(plain, () => '198.51.100.2')).toBe('198.51.100.2');
  });

  it('lit clientAddress dans un try/catch : adresse indisponible → « inconnue », sans erreur', () => {
    const request = new Request('https://site.test/');
    const throwing = () => {
      throw new Error('clientAddress is not available in this adapter');
    };
    expect(clientKey(request, throwing)).toBe('inconnue');
    expect(clientKey(request, noAddress)).toBe('inconnue');
  });
});

describe('isDevBypass', () => {
  const bypass = { 'x-e2e-no-rate-limit': '1' };

  it('exclut la requête de la limite seulement en développement', () => {
    const request = new Request('https://site.test/', { headers: bypass });
    expect(isDevBypass(request, true)).toBe(true);
    expect(isDevBypass(request, false)).toBe(false);
  });

  it('ignore l’en-tête sans la valeur exacte', () => {
    const request = new Request('https://site.test/', {
      headers: { 'x-e2e-no-rate-limit': '0' },
    });
    expect(isDevBypass(request, true)).toBe(false);
  });
});

describe('parseRetryAfter', () => {
  it('lit les secondes, sinon la valeur de repli', () => {
    expect(parseRetryAfter('12')).toBe(12);
    expect(parseRetryAfter('3.2')).toBe(4);
    expect(parseRetryAfter(null)).toBe(60);
    expect(parseRetryAfter('abc')).toBe(60);
    expect(parseRetryAfter('0')).toBe(60);
    expect(parseRetryAfter(null, 5)).toBe(5);
  });
});

describe('rateLimitMessage', () => {
  it('donne un texte avec le délai, au singulier et au pluriel', () => {
    expect(rateLimitMessage(1)).toBe(
      'Trop de recherches en peu de temps. Réessayez dans 1 seconde.',
    );
    expect(rateLimitMessage(42)).toBe(
      'Trop de recherches en peu de temps. Réessayez dans 42 secondes.',
    );
  });
});

describe('tooManyRequestsResponse', () => {
  it('renvoie 429, Retry-After, pas de cache', async () => {
    const response = tooManyRequestsResponse(17);
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('17');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: 'rate_limited',
      retryAfter: 17,
    });
  });
});
