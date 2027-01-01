/**
 * Tests des sitemaps commune et département (#647) : découpage en parties,
 * lastmod (présent seulement si une date est connue), entrées XML et
 * échappement. Exemples fictifs ou codes publics du COG.
 */
import { describe, it, expect } from 'vitest';
import {
  COMMUNES_SITEMAP_PART_SIZE,
  communeLastmod,
  communeUrlEntry,
  communesPartCount,
  communesPartLocs,
  communesPartXml,
  departementsSitemapXml,
  departementUrlEntry,
} from './sitemap-communes.js';
import { DEPARTEMENT_PAGE_CODES } from '@elupedia/shared';

describe('découpage en parties', () => {
  it('compte une partie par tranche de 50 000 communes, aucune si le total est nul', () => {
    expect(COMMUNES_SITEMAP_PART_SIZE).toBe(50_000);
    expect(communesPartCount(0)).toBe(0);
    expect(communesPartCount(34_960)).toBe(1);
    expect(communesPartCount(50_000)).toBe(1);
    expect(communesPartCount(50_001)).toBe(2);
  });

  it('liste les adresses des parties à partir de 1, sans partie si vide', () => {
    expect(communesPartLocs(0)).toEqual([]);
    expect(communesPartLocs(60_000)).toEqual([
      'https://www.elupedia.fr/sitemap-communes-1.xml',
      'https://www.elupedia.fr/sitemap-communes-2.xml',
    ]);
  });
});

describe('lastmod', () => {
  it('prend la plus récente des dates connues', () => {
    const a = new Date('2026-12-01T10:00:00Z');
    const b = new Date('2026-12-20T08:00:00Z');
    expect(communeLastmod(a, b)).toEqual(b);
    expect(communeLastmod(b, null)).toEqual(b);
  });

  it('ne fabrique pas de date : null si aucune date', () => {
    expect(communeLastmod(null, null)).toBeNull();
  });
});

describe('entrées XML', () => {
  it('sans lastmod quand la date est inconnue', () => {
    const entry = communeUrlEntry('32221-lussan', null);
    expect(entry).toContain(
      '<loc>https://www.elupedia.fr/commune/32221-lussan</loc>',
    );
    expect(entry).not.toContain('<lastmod>');
  });

  it('avec lastmod W3C quand la date est connue', () => {
    const entry = communeUrlEntry(
      '32221-lussan',
      new Date('2026-12-20T08:00:00.000Z'),
    );
    expect(entry).toContain('<lastmod>2026-12-20T08:00:00.000Z</lastmod>');
  });

  it('échappe le XML dans le slug', () => {
    const entry = communeUrlEntry('32221-a&b', null);
    expect(entry).toContain('/commune/32221-a&amp;b');
  });

  it('une partie contient la tranche demandée et un urlset valide', () => {
    const rows = [
      { slug: '01001-a', lastmod: null },
      { slug: '01002-b', lastmod: null },
    ];
    const xml = communesPartXml(rows, 1);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    );
    expect((xml.match(/<url>/g) ?? []).length).toBe(2);
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true);
  });

  it('une partie vide donne un urlset sans URL, sans erreur', () => {
    const xml = communesPartXml([], 1);
    expect(xml).toContain('<urlset');
    expect(xml).not.toContain('<url>');
  });
});

describe('départements', () => {
  it('une URL par code de page, à l’adresse canonique, sans lastmod', () => {
    const xml = departementsSitemapXml();
    expect((xml.match(/<url>/g) ?? []).length).toBe(
      DEPARTEMENT_PAGE_CODES.length,
    );
    expect(xml).not.toContain('<lastmod>');
    expect(departementUrlEntry('33')).toContain(
      'https://www.elupedia.fr/departement/33-',
    );
  });
});
