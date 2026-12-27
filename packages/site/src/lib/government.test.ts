/**
 * Tests de lib/government.ts (ordre, une ligne par personne et rangement par
 * premier portefeuille (#470), photo, date de mise à jour, libellés) sur un jeu
 * factice, et garde-fous
 * sur la page /gouvernement : requête limitée aux mandats en cours, photo et
 * texte alternatif, lien depuis la navigation principale. La base n'est pas
 * disponible dans ces tests : la requête SQL réelle n'est donc vérifiée que
 * par lecture du source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  NO_PORTFOLIO_LABEL,
  formatIsoDateFr,
  formatTimestampFr,
  governmentRoleLabel,
  groupGovernmentByPortfolio,
  latestUpdatedAt,
  mergeGovernmentPeople,
  officialFullName,
  officialHref,
  officialPhotoUrl,
  portfolioName,
  sortGovernmentPeople,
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
    photoUrl: null,
    s3PhotoUrl: null,
    district: null,
    startDate: '2026-05-21',
    updatedAt: new Date('2026-06-01T10:00:00Z'),
    ...overrides,
  };
}

/** Personne minimale pour tester le tri : un mandat par type donné. */
function person(
  officialId: string,
  lastName: string,
  types: string[],
  firstName = 'Prénom',
) {
  return {
    officialId,
    lastName,
    firstName,
    mandates: types.map((type) => ({
      type,
      district: null,
      startDate: '2026-05-21',
    })),
  };
}

describe('sortGovernmentPeople', () => {
  it("place le Premier ministre, puis les ministres, puis les secrétaires d'État, puis le nom", () => {
    const sorted = sortGovernmentPeople([
      person('a', 'Ardent', ['secretaire_etat']),
      person('z', 'Zola', ['ministre']),
      person('b', 'Albert', ['ministre']),
      person('m', 'Martin', ['premier_ministre']),
      person('c', 'Bernard', ['secretaire_etat']),
    ]);

    expect(sorted.map((p) => `${p.mandates[0].type}:${p.lastName}`)).toEqual([
      'premier_ministre:Martin',
      'ministre:Albert',
      'ministre:Zola',
      'secretaire_etat:Ardent',
      'secretaire_etat:Bernard',
    ]);
  });

  it("classe une personne selon son meilleur rang (Premier ministre d'abord), même avec un second mandat", () => {
    const sorted = sortGovernmentPeople([
      person('a', 'Albert', ['secretaire_etat', 'ministre']),
      person('b', 'Zola', ['premier_ministre', 'ministre']),
      person('c', 'Bernard', ['ministre']),
    ]);
    expect(sorted.map((p) => p.lastName)).toEqual([
      'Zola',
      'Albert',
      'Bernard',
    ]);
  });

  it("trie les noms en français (accents) et ne modifie pas la liste d'origine", () => {
    const input = [
      person('1', 'Éloi', ['ministre']),
      person('2', 'Dupont', ['ministre']),
      person('3', 'Émile', ['ministre']),
    ];
    const sorted = sortGovernmentPeople(input);

    expect(sorted.map((p) => p.lastName)).toEqual(['Dupont', 'Éloi', 'Émile']);
    expect(input.map((p) => p.lastName)).toEqual(['Éloi', 'Dupont', 'Émile']);
  });

  it('renvoie une liste vide pour une liste vide', () => {
    expect(sortGovernmentPeople([])).toEqual([]);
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

describe('groupGovernmentByPortfolio', () => {
  it('regroupe par portefeuille, portefeuilles en ordre alphabétique français', () => {
    const groups = groupGovernmentByPortfolio([
      row({
        type: 'ministre',
        lastName: 'Z',
        district: 'Transition écologique',
      }),
      row({ type: 'ministre', lastName: 'A', district: 'Économie' }),
      row({ type: 'ministre', lastName: 'B', district: 'Armées' }),
      row({ type: 'ministre', lastName: 'C', district: 'Éducation' }),
    ]);

    // Ordre français : « Économie » avant « Éducation » (c avant d), accents ignorés au premier niveau.
    expect(groups.map((g) => g.label)).toEqual([
      'Armées',
      'Économie',
      'Éducation',
      'Transition écologique',
    ]);
    expect(groups.map((g) => g.portfolio)).toEqual([
      'Armées',
      'Économie',
      'Éducation',
      'Transition écologique',
    ]);
  });

  it('trie les membres de chaque portefeuille par rang puis par nom', () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'secretaire_etat', lastName: 'Bernard', district: 'Santé' }),
      row({ type: 'ministre', lastName: 'Zola', district: 'Santé' }),
      row({ type: 'premier_ministre', lastName: 'Martin', district: 'Santé' }),
      row({ type: 'ministre', lastName: 'Albert', district: 'Santé' }),
    ]);

    expect(groups).toHaveLength(1);
    expect(
      groups[0].members.map((m) => `${m.mandates[0].type}:${m.lastName}`),
    ).toEqual([
      'premier_ministre:Martin',
      'ministre:Albert',
      'ministre:Zola',
      'secretaire_etat:Bernard',
    ]);
  });

  it(`place les membres sans portefeuille (null ou vide) dans « ${NO_PORTFOLIO_LABEL} » en fin de liste`, () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'Sans', district: null }),
      row({ type: 'ministre', lastName: 'Vide', district: '   ' }),
      row({ type: 'ministre', lastName: 'Armes', district: 'Armées' }),
    ]);

    expect(groups.map((g) => g.label)).toEqual(['Armées', NO_PORTFOLIO_LABEL]);
    expect(groups[1].portfolio).toBeNull();
    expect(groups[1].members.map((m) => m.lastName)).toEqual(['Sans', 'Vide']);
  });

  it("n'ajoute pas de groupe « non renseigné » quand tout a un portefeuille", () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: 'Santé' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Santé']);
  });

  it('fusionne les portefeuilles qui ne diffèrent que par les espaces en bord', () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: ' Santé ' }),
      row({ type: 'ministre', lastName: 'B', district: 'Santé' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('Santé');
    expect(groups[0].members).toHaveLength(2);
  });

  it('place le groupe du Premier ministre en premier, les autres restent alphabétiques (#519)', () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: 'Armées' }),
      row({ type: 'ministre', lastName: 'B', district: 'Économie' }),
      row({
        type: 'premier_ministre',
        lastName: 'Martin',
        district: 'Premier ministre',
      }),
      row({ type: 'ministre', lastName: 'C', district: 'Agriculture' }),
      row({ type: 'ministre', lastName: 'D', district: null }),
    ]);

    expect(groups.map((g) => g.label)).toEqual([
      'Premier ministre',
      'Agriculture',
      'Armées',
      'Économie',
      NO_PORTFOLIO_LABEL,
    ]);
  });

  it("sans Premier ministre, l'ordre alphabétique est inchangé (#519)", () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: 'Santé' }),
      row({ type: 'secretaire_etat', lastName: 'B', district: 'Agriculture' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Agriculture', 'Santé']);
  });

  it('le Premier ministre sans portefeuille garde son groupe en tête, avant les ministères (#519)', () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: 'Armées' }),
      row({ type: 'premier_ministre', lastName: 'Martin', district: null }),
    ]);
    expect(groups.map((g) => g.label)).toEqual([NO_PORTFOLIO_LABEL, 'Armées']);
    expect(groups[0].members[0].mandates[0].type).toBe('premier_ministre');
  });

  it('un Premier ministre qui partage un portefeuille avec un ministre place ce groupe en tête (#519)', () => {
    const groups = groupGovernmentByPortfolio([
      row({ type: 'ministre', lastName: 'A', district: 'Agriculture' }),
      row({
        type: 'premier_ministre',
        lastName: 'Martin',
        district: 'Zoologie',
      }),
      row({ type: 'ministre', lastName: 'B', district: 'Zoologie' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Zoologie', 'Agriculture']);
    expect(groups[0].members.map((m) => m.mandates[0].type)).toEqual([
      'premier_ministre',
      'ministre',
    ]);
  });

  it('renvoie une liste vide pour une liste vide', () => {
    expect(groupGovernmentByPortfolio([])).toEqual([]);
  });
});

/** Ligne de mandat pour une même personne (même officialId). */
function mandateOf(
  officialId: string,
  overrides: Partial<GovernmentMandateRow> & Pick<GovernmentMandateRow, 'type'>,
): GovernmentMandateRow {
  return row({
    lastName: 'Dupont',
    firstName: 'Jean',
    ...overrides,
    officialId,
    slug: 'jean-dupont',
  });
}

describe('une ligne par personne (#470)', () => {
  it('une personne à deux mandats en cours n’apparaît qu’une fois', () => {
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: 'Armées',
        startDate: '2026-06-01',
      }),
    ]);
    const members = groups.flatMap((g) => g.members);
    expect(members).toHaveLength(1);
    expect(members[0].officialId).toBe('jd');
  });

  it('la ligne liste tous les types de mandat et tous les portefeuilles, chacun avec sa date', () => {
    const [group] = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: 'Armées',
        startDate: '2026-06-01',
      }),
    ]);
    const person = group.members[0];
    expect(person.portfolios).toEqual(['Armées', 'Économie']);
    expect(person.mandates).toEqual([
      { type: 'ministre', district: 'Économie', startDate: '2026-05-21' },
      { type: 'secretaire_etat', district: 'Armées', startDate: '2026-06-01' },
    ]);
    expect(person.mandates.map((m) => governmentRoleLabel(m.type))).toEqual([
      'Ministre',
      "Secrétaire d'État",
    ]);
  });

  it('la personne est rangée dans le groupe de son premier portefeuille en ordre alphabétique français', () => {
    // « Armées » avant « Économie » : la personne est dans le groupe « Armées »,
    // et pas dans « Économie », même si son mandat à Économie vient en premier.
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: 'Armées',
        startDate: '2026-06-01',
      }),
      row({ type: 'ministre', lastName: 'Autre', district: 'Économie' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Armées', 'Économie']);
    expect(groups[0].members.map((m) => m.lastName)).toEqual(['Dupont']);
    expect(groups[1].members.map((m) => m.lastName)).toEqual(['Autre']);
  });

  it('un mandat sans portefeuille ne compte pas : la personne est rangée sous celui qui est renseigné', () => {
    // Pas de déduction : le mandat sans portefeuille reste sans portefeuille.
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: null,
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-06-01',
      }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Économie']);
    const person = groups[0].members[0];
    expect(person.portfolios).toEqual(['Économie']);
    // Mandats dans l'ordre de rang : le ministre (Économie) avant le secrétaire d'État (sans portefeuille).
    expect(person.mandates.map((m) => m.district)).toEqual(['Économie', null]);
  });

  it('une personne sans aucun portefeuille renseigné va dans « non renseigné », en fin de page', () => {
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'ministre',
        district: null,
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: '  ',
        startDate: '2026-06-01',
      }),
      row({ type: 'ministre', lastName: 'Armes', district: 'Armées' }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Armées', NO_PORTFOLIO_LABEL]);
    expect(groups[1].members[0].portfolios).toEqual([]);
  });

  it('un Premier ministre et un ministre : son groupe (premier portefeuille) passe en tête (#519)', () => {
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'premier_ministre',
        district: null,
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-06-01',
      }),
      row({ type: 'ministre', lastName: 'Armes', district: 'Armées' }),
    ]);
    // Le groupe porté par le Premier ministre (Économie) passe en tête, puis Armées.
    expect(groups.map((g) => g.label)).toEqual(['Économie', 'Armées']);
    expect(groups[0].members[0].mandates[0].type).toBe('premier_ministre');
  });

  it('chaque mandat garde sa date : deux dates, aucune fusion ni invention', () => {
    const people = mergeGovernmentPeople([
      mandateOf('jd', {
        type: 'ministre',
        district: 'Économie',
        startDate: '2026-05-21',
      }),
      mandateOf('jd', {
        type: 'secretaire_etat',
        district: 'Armées',
        startDate: '2026-06-01',
      }),
    ]);
    expect(people).toHaveLength(1);
    expect(people[0].mandates.map((m) => m.startDate)).toEqual([
      '2026-05-21',
      '2026-06-01',
    ]);
  });

  it('deux mandats de même type et même portefeuille à deux dates : une ligne, deux blocs, aucune fusion', () => {
    // Possible en base : l'index unique porte sur (official_id, type, start_date).
    const groups = groupGovernmentByPortfolio([
      mandateOf('jd', {
        type: 'ministre',
        district: 'Santé',
        startDate: '2025-05-21',
      }),
      mandateOf('jd', {
        type: 'ministre',
        district: 'Santé',
        startDate: '2026-06-01',
      }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Santé']);
    const person = groups[0].members[0];
    expect(groups[0].members).toHaveLength(1);
    expect(person.portfolios).toEqual(['Santé']);
    expect(person.mandates).toEqual([
      { type: 'ministre', district: 'Santé', startDate: '2025-05-21' },
      { type: 'ministre', district: 'Santé', startDate: '2026-06-01' },
    ]);
  });

  it('deux élus homonymes restent deux lignes', () => {
    const people = mergeGovernmentPeople([
      mandateOf('jd-1', { type: 'ministre', district: 'Santé' }),
      mandateOf('jd-2', { type: 'ministre', district: 'Santé' }),
    ]);
    expect(people.map((p) => p.officialId)).toEqual(['jd-1', 'jd-2']);
  });
});

describe('portfolioName', () => {
  it('renvoie null pour null, vide ou espaces seuls', () => {
    expect(portfolioName(null)).toBeNull();
    expect(portfolioName('')).toBeNull();
    expect(portfolioName('  ')).toBeNull();
  });

  it('renvoie le nom sans espaces en bord', () => {
    expect(portfolioName('  Armées ')).toBe('Armées');
  });
});

describe('photo et initiales', () => {
  it('préfère la copie S3 à la photo d’origine', () => {
    expect(
      officialPhotoUrl({
        s3PhotoUrl: 'https://cdn.example/s3.jpg',
        photoUrl: 'https://source.example/origine.jpg',
      }),
    ).toBe('https://cdn.example/s3.jpg');
  });

  it("retombe sur la photo d'origine sans copie S3", () => {
    expect(
      officialPhotoUrl({
        s3PhotoUrl: null,
        photoUrl: 'https://source.example/origine.jpg',
      }),
    ).toBe('https://source.example/origine.jpg');
  });

  it('traite une chaîne vide comme une absence de photo', () => {
    expect(officialPhotoUrl({ s3PhotoUrl: '', photoUrl: '' })).toBeNull();
    expect(
      officialPhotoUrl({
        s3PhotoUrl: '',
        photoUrl: 'https://source.example/a.jpg',
      }),
    ).toBe('https://source.example/a.jpg');
  });

  it('renvoie null sans aucune photo', () => {
    expect(officialPhotoUrl({ s3PhotoUrl: null, photoUrl: null })).toBeNull();
  });

  it('forme le nom complet utilisé comme texte alternatif', () => {
    expect(officialFullName({ firstName: 'Jean', lastName: 'Dupont' })).toBe(
      'Jean Dupont',
    );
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
    expect(officialHref({ slug: '', officialId: 'uuid-1' })).toBe(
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

  it('lit les mandats gouvernementaux et n’affiche que ceux sans fin', () => {
    expect(pageSource).toMatch(/endDate: mandates\.endDate/);
    expect(pageSource).toMatch(/r\.endDate === null/);
    expect(pageSource).toMatch(/latestUpdatedAt\(allRows\)/);
    expect(pageSource).toMatch(
      /inArray\(\s*mandates\.type,\s*\[\s*\.\.\.GOVERNMENT_MANDATE_TYPES\s*\]\s*\)/,
    );
  });

  it('ne fait aucun appel externe', () => {
    expect(pageSource).not.toMatch(/\bfetch\(/);
  });

  it('sélectionne les deux colonnes photo et passe par officialPhotoUrl', () => {
    expect(pageSource).toMatch(/photoUrl: officials\.photoUrl/);
    expect(pageSource).toMatch(/s3PhotoUrl: officials\.s3PhotoUrl/);
    expect(pageSource).toMatch(/officialPhotoUrl\(m\)/);
    expect(pageSource).toMatch(/groupGovernmentByPortfolio\(rows\)/);
  });

  it('donne à chaque photo le nom de l’élu comme texte alternatif, sans img sans alt', () => {
    expect(pageSource).toMatch(/alt=\{nom\}/);
    expect(pageSource).not.toMatch(/<img(?![^>]*\balt=)[^>]*>/);
  });

  it('affiche une silhouette neutre quand il n’y a pas de photo (#542), décorative', () => {
    expect(pageSource).toMatch(/<PortraitSilhouette/);
    expect(pageSource).not.toMatch(/Initials/);
    expect(pageSource).toMatch(/aria-hidden="true"/);
  });

  it('propose le lien Gouvernement dans la navigation et dans le pied de page', () => {
    expect(layoutSource).toMatch(/href="\/gouvernement"/);
    expect(layoutSource).toMatch(/aria-label="Navigation principale"/);
    expect(layoutSource).toMatch(/<details[^>]*sm:hidden/);
  });
});

describe('date de mise à jour sans mandat en cours', () => {
  // Règle A : la page passe à latestUpdatedAt tous les mandats gouvernementaux,
  // fins incluses. Une liste d'affichage vide ne retire donc pas la date.
  it('renvoie la date du mandat clos le plus récent quand aucun mandat n’est en cours', () => {
    const closed = [
      { updatedAt: new Date('2026-04-02T09:00:00Z') },
      { updatedAt: new Date('2026-05-10T09:00:00Z') },
    ];
    expect(latestUpdatedAt(closed)?.toISOString()).toBe(
      '2026-05-10T09:00:00.000Z',
    );
  });

  it("renvoie null quand il n'y a aucune ligne du tout", () => {
    expect(latestUpdatedAt([])).toBeNull();
  });
});
