/**
 * Tests de lib/government.ts (ordre, date de mise à jour, libellés) sur un jeu
 * factice, et garde-fous sur la page /gouvernement : requête limitée aux
 * mandats en cours, lien depuis la navigation principale. La base n'est pas
 * disponible dans ces tests : la requête SQL réelle n'est donc vérifiée que
 * par lecture du source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  formatIsoDateFr,
  formatTimestampFr,
  governmentRoleLabel,
  latestUpdatedAt,
  officialHref,
  sortGovernmentMandates,
  type GovernmentMandateRow,
} from './government';

function row(
  overrides: Partial<GovernmentMandateRow> &
    Pick<GovernmentMandateRow, 'type' | 'lastName'>,
): GovernmentMandateRow {
  return {
    officialId: `id-${overrides.lastName}`,
    slug: overrides.lastName.toLowerCase(),
    firstName: 'Prénom',
    district: null,
    startDate: '2026-05-21',
    updatedAt: new Date('2026-06-01T10:00:00Z'),
    ...overrides,
  };
}

describe('sortGovernmentMandates', () => {
  it("place le Premier ministre, puis les ministres, puis les secrétaires d'État, puis le nom", () => {
    const sorted = sortGovernmentMandates([
      row({ type: 'secretaire_etat', lastName: 'Ardent' }),
      row({ type: 'ministre', lastName: 'Zola' }),
      row({ type: 'ministre', lastName: 'Albert' }),
      row({ type: 'premier_ministre', lastName: 'Martin' }),
      row({ type: 'secretaire_etat', lastName: 'Bernard' }),
    ]);

    expect(sorted.map((r) => `${r.type}:${r.lastName}`)).toEqual([
      'premier_ministre:Martin',
      'ministre:Albert',
      'ministre:Zola',
      'secretaire_etat:Ardent',
      'secretaire_etat:Bernard',
    ]);
  });

  it("trie les noms en français (accents) et ne modifie pas la liste d'origine", () => {
    const input = [
      row({ type: 'ministre', lastName: 'Éloi' }),
      row({ type: 'ministre', lastName: 'Dupont' }),
      row({ type: 'ministre', lastName: 'Émile' }),
    ];
    const sorted = sortGovernmentMandates(input);

    expect(sorted.map((r) => r.lastName)).toEqual(['Dupont', 'Éloi', 'Émile']);
    expect(input.map((r) => r.lastName)).toEqual(['Éloi', 'Dupont', 'Émile']);
  });

  it('renvoie une liste vide pour une liste vide', () => {
    expect(sortGovernmentMandates([])).toEqual([]);
  });
});

describe('latestUpdatedAt', () => {
  it('renvoie le updatedAt le plus récent des lignes', () => {
    const latest = latestUpdatedAt([
      row({
        type: 'ministre',
        lastName: 'A',
        updatedAt: new Date('2026-05-30T08:00:00Z'),
      }),
      row({
        type: 'ministre',
        lastName: 'B',
        updatedAt: new Date('2026-06-02T08:00:00Z'),
      }),
      row({
        type: 'ministre',
        lastName: 'C',
        updatedAt: new Date('2026-06-01T08:00:00Z'),
      }),
    ]);

    expect(latest?.toISOString()).toBe('2026-06-02T08:00:00.000Z');
  });

  it("renvoie null sans ligne, pour que la page n'affiche pas de date", () => {
    expect(latestUpdatedAt([])).toBeNull();
  });
});

describe('officialHref', () => {
  it("pointe vers le slug de l'élu", () => {
    expect(officialHref({ slug: 'jean-dupont', officialId: 'uuid-1' })).toBe(
      '/elus/jean-dupont',
    );
  });

  it("retombe sur l'UUID quand le slug est vide", () => {
    expect(officialHref({ slug: null, officialId: 'uuid-1' })).toBe(
      '/elus/uuid-1',
    );
  });
});

describe('libellés', () => {
  it('donne les libellés français des types gouvernementaux', () => {
    expect(governmentRoleLabel('premier_ministre')).toBe('Premier ministre');
    expect(governmentRoleLabel('ministre')).toBe('Ministre');
    expect(governmentRoleLabel('secretaire_etat')).toBe("Secrétaire d'État");
  });

  it('formate une date AAAA-MM-JJ en français sans décalage de fuseau', () => {
    expect(formatIsoDateFr('2026-05-21')).toBe('21 mai 2026');
    expect(formatIsoDateFr('2026-01-01')).toBe('1 janvier 2026');
  });

  it('renvoie une date mal formée telle quelle', () => {
    expect(formatIsoDateFr('21/05/2026')).toBe('21/05/2026');
  });

  it("formate l'horodatage de mise à jour dans le fuseau de Paris", () => {
    // 23:30 UTC le 31 mai = 1er juin à Paris (UTC+2 en été).
    expect(formatTimestampFr(new Date('2026-05-31T23:30:00Z'))).toBe(
      '1 juin 2026',
    );
  });
});

describe('contrat de la page /gouvernement et de la navigation', () => {
  const pageSource = readFileSync(
    new URL('../pages/gouvernement.astro', import.meta.url),
    'utf-8',
  );
  const layoutSource = readFileSync(
    new URL('../layouts/BaseLayout.astro', import.meta.url),
    'utf-8',
  );

  it('ne lit que les mandats en cours des types gouvernementaux', () => {
    expect(pageSource).toMatch(/isNull\(mandates\.endDate\)/);
    expect(pageSource).toMatch(
      /inArray\(\s*mandates\.type,\s*\[\s*\.\.\.GOVERNMENT_MANDATE_TYPES\s*\]\s*\)/,
    );
  });

  it('ne fait aucun appel externe', () => {
    expect(pageSource).not.toMatch(/\bfetch\(/);
  });

  it('propose le lien Gouvernement dans la navigation et dans le pied de page', () => {
    expect(layoutSource).toMatch(/href="\/gouvernement"/);
    expect(layoutSource).toMatch(/aria-label="Navigation principale"/);
    expect(layoutSource).toMatch(/<details[^>]*sm:hidden/);
  });
});

describe('date de mise à jour sans ligne affichée', () => {
  // Décision en attente (règle de date : max des mandats affichés ou fins de
  // mandat incluses). Tant qu'elle n'est pas tranchée, une liste vide n'a pas
  // de date à afficher.
  it("renvoie null quand aucun mandat n'est affiché", () => {
    expect(latestUpdatedAt([])).toBeNull();
  });
});
