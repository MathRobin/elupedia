/**
 * Statuts de décision des comptes de campagne (`lib/campaign-decisions.ts`) :
 * les quatre statuts sourcés ont un libellé, une ancre unique et un lien vers
 * le glossaire ; un code inconnu n'a pas de lien.
 */
import { describe, it, expect } from 'vitest';
import {
  campaignDecisions,
  campaignDecisionHref,
  CAMPAIGN_DECISION_GLOSSARY_SLUG,
} from './campaign-decisions';

describe('campaignDecisions', () => {
  it('couvre les quatre statuts sourcés A, AR, R, DD', () => {
    expect(Object.keys(campaignDecisions).sort()).toEqual([
      'A',
      'AR',
      'DD',
      'R',
    ]);
  });

  it('donne à chaque statut son libellé attendu', () => {
    expect(campaignDecisions.A.label).toBe('Approuvé');
    expect(campaignDecisions.AR.label).toBe('Approuvé après réformation');
    expect(campaignDecisions.R.label).toBe('Rejeté');
    expect(campaignDecisions.DD.label).toBe('Non déposé');
  });

  it('a des ancres uniques, en kebab-case', () => {
    const anchors = Object.values(campaignDecisions).map(
      (d) => d.glossaryAnchor,
    );
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const anchor of anchors) {
      expect(anchor).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  it('a un code cohérent avec sa clé', () => {
    for (const [key, decision] of Object.entries(campaignDecisions)) {
      expect(decision.code).toBe(key);
    }
  });
});

describe('campaignDecisionHref', () => {
  it('pointe vers la section du statut dans la fiche glossaire', () => {
    expect(campaignDecisionHref('A')).toBe(
      `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#approuve`,
    );
    expect(campaignDecisionHref('AR')).toBe(
      `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#approuve-apres-reformation`,
    );
    expect(campaignDecisionHref('R')).toBe(
      `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#rejete`,
    );
    expect(campaignDecisionHref('DD')).toBe(
      `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#non-depose`,
    );
  });

  it('ne donne pas de lien pour un code inconnu ou composite', () => {
    expect(campaignDecisionHref('ARRR')).toBeUndefined();
    expect(campaignDecisionHref('AM')).toBeUndefined();
    expect(campaignDecisionHref('')).toBeUndefined();
  });
});
