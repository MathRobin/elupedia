/**
 * Statuts de décision des comptes de campagne (`lib/campaign-decisions.ts`) :
 * libellés, ancres uniques, lien (href et nom accessible) par code, et absence
 * de lien pour un code sans section (DD, ARRM, ARRRM), un code inconnu ou une
 * clé héritée.
 */
import { describe, it, expect } from 'vitest';
import {
  campaignDecisions,
  campaignDecisionLink,
  getCampaignDecision,
  CAMPAIGN_DECISION_GLOSSARY_SLUG,
} from './campaign-decisions';

const BASE = `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}`;

describe('campaignDecisions', () => {
  it('couvre les codes de la légende CNCCFP, plus DD sans sens sourcé', () => {
    expect(campaignDecisions.map((d) => d.code).sort()).toEqual([
      'A',
      'AD',
      'AM',
      'AR',
      'ARM',
      'ARR',
      'ARRR',
      'DD',
      'HD',
      'R',
    ]);
  });

  it('donne à chaque code son libellé', () => {
    expect(getCampaignDecision('A')?.label).toBe('Approuvé');
    expect(getCampaignDecision('AR')?.label).toBe('Approuvé après réformation');
    expect(getCampaignDecision('R')?.label).toBe('Rejeté');
    expect(getCampaignDecision('HD')?.label).toBe('Dépôt hors délai');
    expect(getCampaignDecision('AD')?.label).toBe('Absence de dépôt');
    expect(getCampaignDecision('AM')?.label).toBe('Approuvé avec modulation');
    expect(getCampaignDecision('ARR')?.label).toBe(
      'Approuvé avec réduction du remboursement',
    );
    expect(getCampaignDecision('DD')?.label).toBe('DD (sens non précisé)');
    expect(getCampaignDecision('DD')?.tooltip).toContain(
      'sens non précisé par les sources officielles',
    );
  });

  it('a des ancres uniques, en kebab-case, pour les statuts qui en ont une', () => {
    const anchors = campaignDecisions
      .map((d) => d.glossaryAnchor)
      .filter((a): a is string => Boolean(a));
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const anchor of anchors) {
      expect(anchor).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  it('a un code cohérent avec sa clé de recherche', () => {
    for (const decision of campaignDecisions) {
      expect(getCampaignDecision(decision.code)).toBe(decision);
    }
  });
});

describe('campaignDecisionLink', () => {
  it('donne pour chaque statut avec section le lien et le nom accessible', () => {
    expect(campaignDecisionLink('A')).toEqual({
      href: `${BASE}#approuve`,
      text: 'Que signifie le statut Approuvé ?',
    });
    expect(campaignDecisionLink('AR')).toEqual({
      href: `${BASE}#approuve-apres-reformation`,
      text: 'Que signifie le statut Approuvé après réformation ?',
    });
    expect(campaignDecisionLink('R')).toEqual({
      href: `${BASE}#rejete`,
      text: 'Que signifie le statut Rejeté ?',
    });
    expect(campaignDecisionLink('AD')?.href).toBe(`${BASE}#absence-de-depot`);
    expect(campaignDecisionLink('HD')?.href).toBe(`${BASE}#depot-hors-delai`);
    expect(campaignDecisionLink('ARR')?.href).toBe(
      `${BASE}#approuve-avec-reduction-remboursement`,
    );
  });

  it('donne un lien pour chaque composite expliqué', () => {
    for (const code of ['AM', 'ARM', 'ARR', 'ARRR']) {
      expect(campaignDecisionLink(code), code).toBeDefined();
    }
  });

  it("n'en donne pas pour DD, ARRM, ARRRM, un code inconnu, vide ou une clé héritée", () => {
    for (const code of [
      'DD',
      'ARRM',
      'ARRRM',
      'ZZ',
      '',
      'constructor',
      'toString',
      '__proto__',
    ]) {
      expect(campaignDecisionLink(code), code).toBeUndefined();
    }
    for (const code of [
      'ARRM',
      'ARRRM',
      'ZZ',
      '',
      'constructor',
      'toString',
      '__proto__',
    ]) {
      expect(getCampaignDecision(code), code).toBeUndefined();
    }
    expect(getCampaignDecision('DD')?.glossaryAnchor).toBeUndefined();
  });
});
