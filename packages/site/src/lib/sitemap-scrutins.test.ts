/**
 * Tests des parties du sitemap des scrutins (#640) : nombre de parties, adresses,
 * index, et marge de taille sous la limite de 10 Mo du CDN Vercel. Identifiants fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  SCRUTINS_SITEMAP_PART_SIZE,
  scrutinUrlEntry,
  scrutinsIndexXml,
  scrutinsPartCount,
  scrutinsPartLoc,
  scrutinsPartLocs,
  scrutinsPartXml,
} from './sitemap-scrutins.js';

// Limite du CDN Vercel pour une réponse mise en cache : 10 Mo (doc « Limits »).
const LIMITE_CDN_OCTETS = 10_000_000;
// Marge exigée : une partie reste au quart de la limite au plus.
const MARGE_OCTETS = LIMITE_CDN_OCTETS / 4;
// Nombre d'adresses par partie : la limite du protocole est 50 000 ; on reste à 10 000.
const PLAFOND_ADRESSES = 10_000;

/** Identifiant de forme uuid, fictif. */
const uuidFictif = (i: number) =>
  `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;

describe('scrutinsPartCount', () => {
  it('compte les parties de 10 000 adresses, une au moins', () => {
    expect(SCRUTINS_SITEMAP_PART_SIZE).toBe(10_000);
    expect(scrutinsPartCount(0)).toBe(1);
    expect(scrutinsPartCount(10_000)).toBe(1);
    expect(scrutinsPartCount(10_001)).toBe(2);
    expect(scrutinsPartCount(59_571)).toBe(6);
  });
});

describe('adresses des parties', () => {
  it('numérote à partir de 1 sous le nom sitemap-scrutins-N.xml', () => {
    expect(scrutinsPartLoc(1)).toBe(
      'https://www.elupedia.fr/sitemap-scrutins-1.xml',
    );
    expect(scrutinsPartLocs(20_001)).toEqual([
      'https://www.elupedia.fr/sitemap-scrutins-1.xml',
      'https://www.elupedia.fr/sitemap-scrutins-2.xml',
      'https://www.elupedia.fr/sitemap-scrutins-3.xml',
    ]);
  });

  it("l'index liste chaque partie et aucun sitemap de second niveau", () => {
    const xml = scrutinsIndexXml(15_000);
    expect(xml).toContain('<sitemapindex');
    expect(xml.match(/<sitemap>/g)).toHaveLength(2);
    expect(xml).toContain('sitemap-scrutins-2.xml');
    // Un index ne doit jamais référencer un autre index : pas d'ancienne adresse.
    expect(xml).not.toContain('/sitemap-scrutins.xml<');
  });
});

describe('taille des parties', () => {
  it('une partie pleine tient sous le quart de la limite du CDN', () => {
    const ids = Array.from({ length: SCRUTINS_SITEMAP_PART_SIZE }, (_, i) =>
      uuidFictif(i),
    );
    const octets = Buffer.byteLength(scrutinsPartXml(ids), 'utf8');
    expect(octets).toBeLessThan(MARGE_OCTETS);
  });

  it('une entrée de scrutin reste courte (borne de la marge)', () => {
    expect(
      Buffer.byteLength(scrutinUrlEntry(uuidFictif(1)), 'utf8'),
    ).toBeLessThan(200);
  });

  it('pas plus de 10 000 adresses par partie', () => {
    expect(SCRUTINS_SITEMAP_PART_SIZE).toBeLessThanOrEqual(PLAFOND_ADRESSES);
  });
});
