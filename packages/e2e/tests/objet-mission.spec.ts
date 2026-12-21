import { test, expect } from '../fixtures/test.js';

// Objet de la mission (#546, lot 3) : sur la fiche d'un « Chargé de mission »
// dont la correction `mission_validee` porte un `mission_subject`, l'objet
// s'affiche en texte sous le type (« Tous les mandats » et carte du mandat en
// cours). Sans objet, rien n'est ajouté, et la ligne « lieu · groupe » ne finit
// jamais par « — » (détail vide). Le lot 2 (remplissage des décrets) n'est pas
// livré : le test de l'objet est en `fixme` jusqu'à son alimentation.

test.describe('Objet de la mission : détail sans « — » orphelin (#546)', () => {
  test('aucune ligne de mandat ne finit par « — » sur la fiche de Jérôme Guedj', async ({
    page,
  }) => {
    await page.goto('/elus/jerome-guedj-1');
    const texte = await page.locator('#tous-mandats').innerText();
    expect(texte).not.toMatch(/—\s*$/m);
  });

  // Ne vaut que tant que `mission_subject` est NULL (état actuel : lot 2 non
  // livré). Dès qu'un objet est saisi pour un élu sans mission sourcée, ce test
  // reste vrai ; si un élu de cette fiche reçoit un objet, revoir ce test.
  test('une fiche sans mission validée n’affiche aucun « Objet : »', async ({
    page,
  }) => {
    await page.goto('/elus/francoise-rossignol');
    await expect(page.locator('#tous-mandats')).not.toContainText('Objet :');
  });
});

test.describe('Objet de la mission : affichage (#546)', () => {
  // À retirer au lot 2 de #546 (alimentation des décrets) : ce fixme doit
  // disparaître quand l'objet de Jérôme Guedj est en base.
  test('objet sous le type « Chargé de mission » : Jérôme Guedj', async ({
    page,
  }) => {
    test.fixme(
      true,
      'attend le lot 2 (#546) : objet de Jérôme Guedj non encore saisi en base',
    );
    await page.goto('/elus/jerome-guedj-1');
    await expect(page.locator('#tous-mandats')).toContainText('Objet :');
    await expect(page.locator('#tous-mandats')).toContainText('laïcité');
    await expect(page.locator('#mandat')).toContainText('Objet :');
  });
});
