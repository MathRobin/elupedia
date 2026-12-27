/**
 * Garde-fou (#540) exécuté en CI par `yarn test`, sans base de données ni
 * navigateur : il lit le code source du gabarit et de la fiche élu et vérifie
 * qu'aucun appel vers Bursae ni aucune connexion tierce n'est prévu avant accord.
 *
 * Ce n'est pas une mesure réseau : le test de requêtes réelles (Playwright,
 * `packages/e2e/tests/consentement-tiers.spec.ts`) exige une base et n'est pas
 * lancé en CI pour le budget Bursae (fiche de maire, sans `@cle`). Ce test
 * attrape la régression la plus probable : une iframe, un script ou un
 * preconnect ajouté hors du service « bursae » ou hors de `mountBursae`.
 *
 * Détection : les commentaires sont retirés du source avant analyse, pour que
 * une mention de « preconnect » dans une note ne déclenche pas le test, et que
 * l'assertion `no-referrer` ne soit pas satisfaite par un commentaire. Les
 * formes testées sont `rel="…"`, `rel='…'` et `rel={…}` (valeur JSX).
 *
 * Périmètre : `layouts/BaseLayout.astro` (gabarit commun, <head> et
 * tarteaucitron) et `pages/elus/[slug]/index.astro` (budget Bursae).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const siteRoot = resolve(import.meta.dirname, '..', '..');
const read = (relative: string) =>
  readFileSync(resolve(siteRoot, relative), 'utf-8');

const layout = read('src/layouts/BaseLayout.astro');
const fiche = read('src/pages/elus/[slug]/index.astro');

/** Retire les commentaires (bloc, HTML, lignes `//`) avant analyse. */
function sansCommentaires(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

/** Connexions anticipées (preconnect, dns-prefetch) posées dans le source. */
function connexionsAnticipees(source: string): string[] {
  const code = sansCommentaires(source);
  const trouves: string[] = [];
  // rel="…", rel='…' et rel={…} : la valeur est examinée, quel que soit le guillemet.
  for (const m of code.matchAll(
    /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/gi,
  )) {
    const valeur = m[1] ?? m[2] ?? m[3] ?? '';
    if (/preconnect|dns-prefetch/i.test(valeur)) trouves.push(m[0]);
  }
  // Filet de sécurité : la chaîne nue, hors de tout attribut rel (ex. un tableau d'attributs).
  for (const m of code.matchAll(/preconnect|dns-prefetch/gi))
    trouves.push(m[0]);
  return trouves;
}

/** Scripts dont la source est externe (URL absolue, protocole relatif ou expression JSX). */
function scriptsExternes(source: string): string[] {
  const code = sansCommentaires(source);
  return [
    ...code.matchAll(
      /<script\b[^>]*\bsrc\s*=\s*(?:"(https?:\/\/|\/\/)[^"]*"|'(https?:\/\/|\/\/)[^']*'|\{)/gi,
    ),
  ].map((m) => m[0]);
}

/** Bloc du service tarteaucitron « bursae » dans BaseLayout. */
function bursaeServiceBlock(): string {
  const start = layout.indexOf('tarteaucitron.services.bursae = {');
  expect(start, 'service bursae absent de BaseLayout').toBeGreaterThan(-1);
  const end = layout.indexOf('};', start);
  return layout.slice(start, end);
}

describe('Détecteur de connexions anticipées (#540)', () => {
  it.each([
    `<link rel="preconnect" href="https://bursae.fr" />`,
    `<link rel='preconnect' href='https://bursae.fr' />`,
    `<link rel = 'dns-prefetch' href='//bursae.fr' />`,
    `<link rel={'preconnect'} href="https://bursae.fr" />`,
    `<link rel={"dns-prefetch"} href="https://bursae.fr" />`,
  ])('repère %s', (snippet) => {
    expect(connexionsAnticipees(snippet).length).toBeGreaterThan(0);
  });

  it('ignore une simple mention dans un commentaire', () => {
    const source = `/* Aucun preconnect ni dns-prefetch vers un tiers. */\n<!-- preconnect -->\n// preconnect ici\n<p>ok</p>`;
    expect(connexionsAnticipees(source)).toEqual([]);
  });

  it('repère un script externe, absolu ou relatif au protocole', () => {
    expect(
      scriptsExternes(`<script src="https://bursae.fr/x.js"></script>`),
    ).toHaveLength(1);
    expect(
      scriptsExternes(`<script defer src='//cdn.example/x.js'></script>`),
    ).toHaveLength(1);
  });

  it('ignore un script local', () => {
    expect(
      scriptsExternes(
        `<script is:inline defer src="/tarteaucitron/tarteaucitron.min.js"></script>`,
      ),
    ).toEqual([]);
  });
});

describe('Gabarit : aucune connexion tierce avant accord (#540)', () => {
  it('ne pose aucun preconnect ni dns-prefetch dans le <head>', () => {
    expect(connexionsAnticipees(layout)).toEqual([]);
  });

  it('ne charge aucun script externe directement depuis le gabarit', () => {
    expect(scriptsExternes(layout)).toEqual([]);
  });

  it("garde le bandeau en mode attente tant qu'aucun choix n'est fait", () => {
    expect(layout).toMatch(/serviceDefaultState:\s*'wait'/);
  });

  it('déclare Bursae comme service soumis à consentement', () => {
    const block = bursaeServiceBlock();
    expect(block).toMatch(/needConsent:\s*true/);
    expect(block).toMatch(/key:\s*'bursae'/);
  });

  it("n'ouvre l'iframe Bursae que par le service après accord", () => {
    expect(layout).toMatch(/tarteaucitron\.job\.push\('bursae'\)/);
    expect(bursaeServiceBlock()).toMatch(/window\.elupediaLoadBursae/);
  });
});

describe('Fiche élu : budget Bursae derrière le consentement (#540)', () => {
  it("n'écrit aucune iframe dans le HTML rendu", () => {
    expect(sansCommentaires(fiche)).not.toMatch(/<iframe/);
  });

  it('ne pose aucun script externe ni aucun preconnect dans le gabarit de la fiche', () => {
    expect(scriptsExternes(fiche)).toEqual([]);
    expect(connexionsAnticipees(fiche)).toEqual([]);
  });

  it("ne place pas l'URL Bursae dans un attribut src du HTML rendu", () => {
    expect(fiche).not.toMatch(/(?<![\w-])src=\{bursaeEmbed/);
    expect(fiche).not.toMatch(/(?<![\w-])src="https?:\/\/[^"]*bursae/);
  });

  it("crée l'iframe uniquement dans mountBursae, appelée après accord", () => {
    const creations = fiche.match(/createElement\('iframe'\)/g) ?? [];
    expect(creations).toHaveLength(1);
    const mount = fiche.indexOf('function mountBursae');
    expect(mount).toBeGreaterThan(-1);
    expect(fiche.indexOf("createElement('iframe')")).toBeGreaterThan(mount);
    expect(fiche).toMatch(/window\.elupediaLoadBursae = \(\) =>/);
  });

  it("n'envoie pas l'URL de la fiche en Referer à bursae.fr (#540)", () => {
    const code = sansCommentaires(fiche);
    expect(code).toMatch(/iframe\.referrerPolicy = 'no-referrer';/);
    expect(code).not.toMatch(/no-referrer-when-downgrade/);
  });

  it('ouvre le lien vers la fiche Bursae en noopener noreferrer', () => {
    expect(fiche).toMatch(
      /href=\{bursaeEmbed\.pageUrl\}\s+target="_blank"\s+rel="noopener noreferrer"/,
    );
  });

  it("ne passe jamais l'adresse de la page au navigateur hors du conteneur de données", () => {
    // L'URL reste dans un data-attribut, lu seulement par mountBursae.
    expect(fiche).toMatch(/data-bursae-src=\{bursaeEmbed\.pageUrl\}/);
  });
});
