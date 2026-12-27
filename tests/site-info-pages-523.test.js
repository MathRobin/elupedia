import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pages d'information du site revues au ticket #523 (PR 2) : les textes ne
 * doivent plus afficher ce qui a été retiré ou corrigé (nom d'élu en dur,
 * « 400 » de l'API Commune, licence uniforme, feuille de route périmée).
 */
const root = resolve(import.meta.dirname, '..');
const page = (name) =>
  readFileSync(resolve(root, 'packages/site/src/pages', name), 'utf-8');

describe('Changelog (#523)', () => {
  const content = page('changelog.astro');

  it('couvre les évolutions visibles depuis le 7 septembre', () => {
    for (const title of [
      'Hémicycle du Sénat, place par place',
      'Gouvernement : Premier ministre en tête, mandats corrigés listés',
      'Annuaire : une carte par élu',
      'Notes correctives sur les données corrigées à la main',
      'Dates de naissance masquées',
      'Vidéos : revue automatique et publication toutes les 4 heures',
      'Liens TikTok, YouTube et Instagram en cartes',
      'Page Gouvernement',
      'Glossaire des organes parlementaires',
      'Présidentielle 2027 : propositions et votes par thème',
      "Votes de l'Assemblée nationale depuis 2012",
      'Votes du Parlement européen, législatures 8 et 9',
      'Lieu de naissance retiré des données structurées',
    ]) {
      expect(content).toContain(title);
    }
  });

  it('dit que la revue éditoriale des pages par thème est inachevée', () => {
    expect(content).toContain(
      "La revue éditoriale de ces pages n'est pas terminée",
    );
  });

  it('a une entrée datée du jour de la dernière évolution', () => {
    expect(content).toContain("date: '2026-12-18'");
  });

  it('précise que la disposition du Sénat est indicative et non officielle', () => {
    expect(content).toContain(
      "La disposition est indicative : elle n'est pas officielle",
    );
  });

  it("ne cite aucun nom d'élu dans les entrées ajoutées", () => {
    expect(content).not.toContain('Bompard');
  });
});

describe('À propos (#523)', () => {
  const content = page('a-propos.astro');

  it('feuille de route : état réel, plus de promesse sur ce qui est en ligne', () => {
    expect(content).not.toContain("vocation à s'étendre");
    expect(content).toContain('eurodéputés français');
    expect(content).toContain('/elections/presidentielle-2027');
    expect(content).toContain("Rien n'est annoncé ici qui ne soit");
  });

  it('dit que les corrections de mandats sont décidées à la main', () => {
    expect(content).toContain('Exception encadrée');
    expect(content).toContain('note corrective');
  });

  it('signale la disposition non officielle du Sénat et les vidéos par IA', () => {
    expect(content).toContain('indicative et non officielle');
    expect(content).toContain('Vidéos courtes');
    expect(content).toContain('voix est synthétique');
  });
});

describe('Données personnelles (#523)', () => {
  const content = page('donnees-personnelles.astro');

  it('indique la base légale de la place des sénateurs (6.1.e)', () => {
    expect(content).toContain('article 6.1.e');
    expect(content).toContain("mission d'intérêt public");
  });

  it('ne dit plus « exclusivement » de sources officielles', () => {
    expect(content).not.toContain('issues exclusivement de');
    expect(content).toContain('sources non institutionnelles');
  });

  it("dit que seule l'année de naissance est publiée (#563)", () => {
    expect(content).toContain("Seule l'année de naissance est publiée");
    expect(content).toContain('La date complète de');
  });

  it('ne liste plus le lieu de naissance parmi les données émises', () => {
    expect(content).not.toContain('Lieu de naissance, dans les données');
    const fiche = readFileSync(
      resolve(root, 'packages/site/src/pages/elus/[slug]/index.astro'),
      'utf-8',
    );
    expect(fiche).not.toContain('birthPlace');
    expect(fiche).not.toContain('infoNaissance');
  });

  it("décrit l'hébergement des données chez Neon", () => {
    expect(content).toContain('Hébergement des données');
    expect(content).toContain('Neon, LLC');
  });

  it("nomme chaque tiers chargé et la règle qui s'applique à lui (#540)", () => {
    // Texte aplati : les retours à la ligne du source Astro ne comptent pas.
    const flat = content.replace(/\s+/g, ' ');
    // Photos et illustrations : sources nommées, chargées sans accord (exception assumée).
    for (const host of [
      'assemblee-nationale.fr',
      'senat.fr',
      'europarl.europa.eu',
      'upload.wikimedia.org',
      'Wikimedia Commons',
      'Amazon Web Services',
    ]) {
      expect(flat, `tiers manquant : ${host}`).toContain(host);
    }
    expect(flat).toContain("sans demande d'accord");
    expect(flat).toContain('choix assumé');
    // Bursae : après accord, et seulement après accord.
    expect(flat).toContain('bursae.fr, site tiers');
    expect(flat).toContain("ne se charge qu'après votre accord");
    expect(flat).toContain('Afficher le budget');
    // Vercel Analytics : après accord.
    expect(flat).toContain(
      "La mesure d'audience (Vercel Analytics) n'est chargée qu'avec l'accord du visiteur",
    );
  });

  it("n'affirme pas que le budget Bursae se charge sans accord (#540)", () => {
    const flat = content.replace(/\s+/g, ' ');
    expect(flat).not.toMatch(/Elle se charge à l'ouverture/);
    expect(flat).not.toMatch(/sans demande d'accord préalable/);
  });

  it("n'affirme plus que les polices et icônes viennent de Google ou de cdnjs (#540)", () => {
    expect(content).not.toContain('Google Fonts');
    expect(content).not.toContain('cdnjs');
    expect(content).toContain('Inter');
    expect(content).toContain('Font Awesome');
  });
});

describe('Accessibilité (#523)', () => {
  const content = page('accessibilite.astro');

  it("n'affirme pas qu'un audit a été réalisé et donne le contact", () => {
    expect(content).not.toContain('Un audit interne a été réalisé');
    expect(content).toContain("Aucun audit d'accessibilité n'a été réalisé");
    expect(content).toContain('mailto:contact@elupedia.fr');
  });

  it('décrit les formes en plus de la couleur sur les hémicycles', () => {
    expect(content).toContain('disque plein');
    expect(content).toContain('anneau');
    expect(content).toContain('en plus de la couleur');
  });

  it('déclare les limites de la carte des départements et du survol', () => {
    expect(content).toContain('La carte des départements');
    expect(content).toContain('au survol de la');
  });

  it('est datée de décembre 2026', () => {
    expect(content).toContain('décembre 2026');
    expect(content).not.toContain('septembre 2026');
  });
});

describe('Mentions légales (#523)', () => {
  const content = page('mentions-legales.astro');

  it("nomme l'éditeur, le directeur de la publication et le contact", () => {
    expect(content).toContain(
      'Le site est édité par Mathieu KIM ROBIN, rue du Transvaal, 33600 Pessac.',
    );
    expect(content).toContain(
      'Directeur de la publication : Mathieu KIM ROBIN',
    );
    expect(content).toContain('mailto:contact@elupedia.fr');
  });

  it("cite Neon et l'hébergement de l'admin sans adresse ni région non confirmées", () => {
    expect(content).toContain('<strong>Neon, LLC</strong>');
    expect(content).toContain('filiale de Databricks, Inc.');
    expect(content).toContain(
      "L'interface d'administration (admin.elupedia.fr)",
    );
    expect(content).not.toContain('Sansome');
    expect(content).not.toContain('eu-central');
  });

  it("donne l'adresse de Vercel relevée sur vercel.com/legal", () => {
    expect(content).toContain('440 N Barranca Avenue #4133, Covina, CA 91723');
    expect(content).not.toContain('Walnut');
  });

  it('ne prétend plus que toutes les sources sont en Licence Ouverte 2.0', () => {
    expect(content).not.toContain('Toutes les sources sont publiées');
    expect(content).toContain('La plupart des jeux');
  });

  it('ne marque plus HATVP et data.gouv.fr comme prévues', () => {
    expect(content).not.toContain('(prévue)');
    expect(content).not.toContain('<td>Prévue</td>');
  });

  it('liste le Parlement européen (CC BY 4.0) et le Conseil constitutionnel', () => {
    expect(content).toContain('Parlement européen');
    expect(content).toContain('CC BY 4.0');
    expect(content).toContain('Domaine public');
  });

  it('signale les sources dont la licence est en cours de vérification', () => {
    expect(content).toContain('En cours de vérification');
  });
});

describe('Intégrer et docs du site (#523)', () => {
  const pages = [
    'integrer.astro',
    'docs/oembed.astro',
    'docs/og-images.astro',
    'docs/commune-api.astro',
  ];

  it("n'écrit aucun nom d'élu en dur", () => {
    for (const name of pages) {
      expect(page(name), name).not.toContain('Bompard');
    }
  });

  it("le nom de l'exemple vient de getDocExample", () => {
    expect(page('integrer.astro')).toContain('example.fullName');
    expect(page('integrer.astro')).toContain('example.mandateLine');
    expect(page('docs/oembed.astro')).toContain('${example.fullName}');
    const lib = readFileSync(
      resolve(root, 'packages/site/src/lib/doc-examples.ts'),
      'utf-8',
    );
    expect(lib).toContain('mandateLine');
  });

  it('API Commune : 302 annoncé (pas 400), pas de CORS ouvert', () => {
    const content = page('docs/commune-api.astro');
    expect(content).toContain('<code>302</code>');
    expect(content).not.toContain('<code>400</code>');
    expect(content).not.toContain('sans restriction');
    expect(content).toContain('aucun en-tête');
    expect(content).toContain('conseiller_municipal');
    expect(content).not.toContain('adjoint au maire');
  });

  it("l'API Commune ne pose bien aucun en-tête CORS (la doc le dit)", () => {
    const api = readFileSync(
      resolve(root, 'packages/site/src/pages/api/commune/[code].ts'),
      'utf-8',
    );
    expect(api).not.toContain('Access-Control');
    expect(api).toContain('Response.redirect');
  });

  it("l'intégration ne dit plus que toutes les données sont en Licence Ouverte", () => {
    const content = page('integrer.astro');
    expect(content).not.toContain(
      'et publiées sous <strong>Licence Ouverte 2.0</strong>',
    );
    expect(content).toContain('/mentions-legales');
  });
});

describe("Libellé de mandat de l'élu d'exemple (#523)", () => {
  it('construit « Député — circonscription — département », avec repli', async () => {
    const { buildMandateLine } =
      await import('../packages/site/src/lib/doc-examples.ts');
    expect(buildMandateLine('4e circonscription', 'Hérault')).toBe(
      'Député — 4e circonscription — Hérault',
    );
    expect(buildMandateLine('4e circonscription', null)).toBe(
      'Député — 4e circonscription',
    );
    expect(buildMandateLine(null, null)).toBe('Député');
  });

  it('la page mentions légales cite la licence MIT de la disposition du Sénat', () => {
    expect(page('mentions-legales.astro')).toContain('Kurea/visu_senat');
    expect(page('mentions-legales.astro')).toContain('MIT');
  });
});
