/**
 * Cohérence du contenu du glossaire (`lib/glossary.ts`) : slugs uniques, liens
 * « voir aussi » valides, exemples chiffrés pour les termes électoraux, et pour
 * les organes parlementaires des sections obligatoires et des sources
 * officielles. Vérifie aussi que chaque type d'organe de `committeeTypeEnum`
 * (packages/shared) a une fiche glossaire, sinon le lien depuis les fiches élus
 * et commissions serait absent. Vérifie enfin que la fiche des statuts de
 * financement de campagne a une section par statut (ancre reprise par la carte
 * de la fiche élu).
 */
import { describe, it, expect } from 'vitest';
import { committeeTypeEnum } from '@elupedia/shared';
import {
  glossaryEntries,
  getGlossaryEntry,
  committeeTypeGlossarySlug,
} from './glossary';
import {
  campaignDecisions,
  CAMPAIGN_DECISION_GLOSSARY_SLUG,
} from './campaign-decisions';

const ORGANE_CATEGORY = 'Organes parlementaires';
const CAMPAIGN_CATEGORY = 'Financement de campagne';
const REQUIRED_ORGANE_HEADINGS = [
  'Rôle',
  'Qui peut en être membre',
  'Durée',
  'Où trouver ses membres sur Élupedia',
];

const organeEntries = glossaryEntries.filter(
  (e) => e.category === ORGANE_CATEGORY,
);
const campaignEntries = glossaryEntries.filter(
  (e) => e.category === CAMPAIGN_CATEGORY,
);
const electoralEntries = glossaryEntries.filter(
  (e) => e.category !== ORGANE_CATEGORY && e.category !== CAMPAIGN_CATEGORY,
);

describe('glossaryEntries : structure', () => {
  it('a des slugs uniques', () => {
    const slugs = glossaryEntries.map((e) => e.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('ne référence que des entrées existantes dans « voir aussi »', () => {
    for (const entry of glossaryEntries) {
      for (const related of entry.related ?? []) {
        expect(
          getGlossaryEntry(related),
          `${entry.slug} → ${related}`,
        ).toBeDefined();
      }
    }
  });

  it('donne deux exemples aux termes électoraux', () => {
    for (const entry of electoralEntries) {
      expect(entry.examples, entry.slug).toHaveLength(2);
    }
  });
});

describe('glossaryEntries : organes parlementaires', () => {
  it('compte une fiche par type de la catégorie', () => {
    expect(organeEntries.length).toBe(committeeTypeEnum.length);
  });

  for (const entry of organeEntries) {
    it(`${entry.slug} : pas d'exemples chiffrés, sections obligatoires, sources officielles`, () => {
      expect(entry.examples).toBeUndefined();
      const headings = entry.sections.map((s) => s.heading);
      for (const heading of REQUIRED_ORGANE_HEADINGS) {
        expect(headings, heading).toContain(heading);
      }
      expect(entry.sources?.length ?? 0).toBeGreaterThan(0);
      for (const source of entry.sources ?? []) {
        expect(source.url).toMatch(/^https:\/\//);
      }
    });
  }
});

describe('committeeTypeGlossarySlug', () => {
  it('couvre chaque type de committeeTypeEnum avec une fiche existante', () => {
    for (const type of committeeTypeEnum) {
      const slug = committeeTypeGlossarySlug[type];
      expect(slug, type).toBeDefined();
      expect(getGlossaryEntry(slug), `${type} → ${slug}`).toBeDefined();
    }
  });

  it('ne mappe que des types connus de committeeTypeEnum', () => {
    const known = new Set<string>(committeeTypeEnum);
    for (const type of Object.keys(committeeTypeGlossarySlug)) {
      expect(known.has(type), type).toBe(true);
    }
  });
});

describe('glossaryEntries : statuts de financement de campagne', () => {
  it("a une seule fiche, à l'adresse attendue par la carte", () => {
    expect(campaignEntries.map((e) => e.slug)).toEqual([
      CAMPAIGN_DECISION_GLOSSARY_SLUG,
    ]);
  });

  it("n'a pas d'exemples chiffrés et cite des sources officielles en https", () => {
    const [entry] = campaignEntries;
    expect(entry.examples).toBeUndefined();
    expect(entry.sources?.length ?? 0).toBeGreaterThan(0);
    for (const source of entry.sources ?? []) {
      expect(source.url).toMatch(/^https:\/\//);
    }
  });

  it('a une section ancrée par code expliqué, sourcée', () => {
    const [entry] = campaignEntries;
    const anchors = entry.sections.map((s) => s.id);
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const decision of campaignDecisions) {
      if (!decision.glossaryAnchor) continue;
      const section = entry.sections.find(
        (s) => s.id === decision.glossaryAnchor,
      );
      expect(section, decision.code).toBeDefined();
      expect(section?.sources?.length ?? 0, decision.code).toBeGreaterThan(0);
    }
  });

  it("n'a pas de section pour DD, ni ARRM ni ARRRM (sens non sourcé)", () => {
    const [entry] = campaignEntries;
    const headings = entry.sections.map((s) => s.heading).join(' ');
    expect(headings).not.toMatch(/\(DD\)|\(ARRM\)|\(ARRRM\)/);
    expect(entry.sections.every((s) => s.id)).toBe(true);
  });

  it('cite L. 52-12 dans le corps', () => {
    const [entry] = campaignEntries;
    expect(entry.intro).toContain('L. 52-12');
  });
});
