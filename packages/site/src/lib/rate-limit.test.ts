/**
 * Tests de lib/rate-limit.ts (#583) : fenêtre fixe par IP, délai Retry-After,
 * purge, clé d'IP, réponse 429 et messages texte. Sans horloge réelle.
 */
import { describe, it, expect } from 'vitest';
import {
  clientKey,
  createRateLimiter,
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

  it('purge les fenêtres expirées quand le nombre de clés atteint le maximum', () => {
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
  it('prend le premier élément de x-forwarded-for', () => {
    const request = new Request('https://site.test/', {
      headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
    });
    expect(clientKey(request, '198.51.100.2')).toBe('203.0.113.7');
  });

  it('se rabat sur clientAddress, puis sur une clé commune', () => {
    const request = new Request('https://site.test/');
    expect(clientKey(request, '198.51.100.2')).toBe('198.51.100.2');
    expect(clientKey(request, undefined)).toBe('inconnue');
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
