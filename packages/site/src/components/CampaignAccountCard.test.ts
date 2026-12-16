/**
 * Rendu de la carte « Financement de campagne » (`CampaignAccountCard.astro`) :
 * pour chaque statut expliqué, un lien texte dont le nom accessible reprend le
 * libellé et pointe vers son ancre ; pas de lien pour un code inconnu, DD,
 * ARRM ou ARRRM ; pas de montants pour AD.
 */
import { describe, it, expect } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import CampaignAccountCard from './CampaignAccountCard.astro';

const BASE = '/glossaire/statuts-financement-campagne';

const account = (decision: string) => ({
  electionType: 'legislatives_2024',
  decision,
  expensesDeclared: 1000,
  expensesRetained: null,
  revenueDeclared: 2000,
  donationsDeclared: 300,
  personalContributionDeclared: 400,
  partyContributionsDeclared: null,
  reimbursement: null,
  politicalLabel: null,
});

async function render(decision: string): Promise<string> {
  const container = await AstroContainer.create();
  return container.renderToString(CampaignAccountCard, {
    props: { account: account(decision) },
  });
}

function linkOf(html: string): { href: string; name: string } | undefined {
  const match = html.match(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/);
  return match ? { href: match[1], name: match[2] } : undefined;
}

describe('CampaignAccountCard : lien vers le glossaire', () => {
  const cases: Array<[string, string, string]> = [
    ['A', 'Approuvé', `${BASE}#approuve`],
    ['AR', 'Approuvé après réformation', `${BASE}#approuve-apres-reformation`],
    ['R', 'Rejeté', `${BASE}#rejete`],
    ['HD', 'Dépôt hors délai', `${BASE}#depot-hors-delai`],
    ['AD', 'Absence de dépôt', `${BASE}#absence-de-depot`],
    ['AM', 'Approuvé avec modulation', `${BASE}#approuve-avec-modulation`],
    [
      'ARM',
      'Approuvé après réformation avec modulation',
      `${BASE}#approuve-apres-reformation-avec-modulation`,
    ],
    [
      'ARR',
      'Approuvé avec réduction du remboursement',
      `${BASE}#approuve-avec-reduction-remboursement`,
    ],
    [
      'ARRR',
      'Approuvé après réformation avec réduction du remboursement',
      `${BASE}#approuve-apres-reformation-reduction-remboursement`,
    ],
  ];

  for (const [code, label, href] of cases) {
    it(`${code} : lien « Que signifie le statut ${label} ? » vers ${href}`, async () => {
      const html = await render(code);
      expect(html).toContain(`data-decision="${code}"`);
      expect(linkOf(html)).toEqual({
        href,
        name: `Que signifie le statut ${label} ?`,
      });
    });
  }

  for (const code of ['DD', 'ARRM', 'ARRRM', 'ZZ']) {
    it(`${code} : pas de lien`, async () => {
      const html = await render(code);
      expect(html).not.toContain('Que signifie');
      expect(html).not.toContain('<a href');
    });
  }

  it('AD : pas de montants, « Aucun compte de campagne déposé. »', async () => {
    const html = await render('AD');
    expect(html).toContain('Aucun compte de campagne déposé.');
    expect(html).not.toContain('<dl');
  });

  it('DD : affiche les montants et le libellé « DD (sens non précisé) », sans affirmation de sens', async () => {
    const html = await render('DD');
    expect(html).toContain('DD (sens non précisé)');
    expect(html).not.toContain('Non déposé');
    expect(html).toContain('<dl');
    expect(html).not.toContain('Aucun compte de campagne déposé.');
  });
});
