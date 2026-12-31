import { test, expect } from '../fixtures/test.js';

// Décret de nomination et de mission sur la fiche élu (#538, lot 3) : un lien
// « Décret de nomination » ou « Décret de mission » apparaît dans « Tous les
// mandats » quand `mandates.decree_url` est renseigné (lien externe, libellé qui
// dit « (Légifrance) »). Sans décret, aucun lien. Le cas positif dépend d'un
// mandat gouvernemental renseigné en base : il est désactivé tant que la base
// de dev n'en a pas (voir le test skip ci-dessous).

test.describe('Décret de nomination : fiche sans décret (#538)', () => {
  test('une fiche sans mandat gouvernemental renseigné n’affiche aucun lien de décret', async ({
    page,
  }) => {
    await page.goto('/elus/francoise-rossignol');
    await expect(
      page.getByRole('link', { name: /Décret de (nomination|mission)/ }),
    ).toHaveCount(0);
    await expect(page.getByText(/Décret de nomination/)).toHaveCount(0);
  });
});

test.describe('Décret de nomination : lien sur la fiche (#538)', () => {
  // Désactivé : il faut un membre du Gouvernement dont `mandates.decree_url`
  // est renseigné en base (saisie admin, lot 2). À réactiver avec un slug de
  // dev qui en a un, en gardant le même contrôle.
  test.skip('lien « Décret de nomination (Légifrance) » externe et sûr', async ({
    page,
  }) => {
    await page.goto('/elus/jean-didier-berger');
    const lien = page
      .locator('#tous-mandats')
      .getByRole('link', { name: /Décret de nomination \(Légifrance\)/ });
    await expect(lien).toHaveCount(1);
    await expect(lien).toHaveAttribute('target', '_blank');
    await expect(lien).toHaveAttribute('rel', /noopener noreferrer/);
    await expect(lien).toHaveAttribute(
      'href',
      /^https:\/\/www\.legifrance\.gouv\.fr\//,
    );
  });
});
