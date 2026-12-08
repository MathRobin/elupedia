import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = readFileSync(
  resolve(root, 'packages/site/src/pages/elus/[slug]/index.astro'),
  'utf-8',
);
const lines = source.split('\n');

/** Les lignes d'une des deux balises <nav> du sommaire, `id` exclu du résultat. */
function navLines(navId) {
  const start = lines.findIndex((l) => l.includes(`id="${navId}"`));
  expect(start, `<nav id="${navId}"> introuvable`).toBeGreaterThan(-1);
  const end = lines.findIndex((l, i) => i > start && l.includes('</nav>'));
  expect(end, `</nav> de ${navId} introuvable`).toBeGreaterThan(start);
  return lines.slice(start, end + 1);
}

/** Les ancres d'un sommaire, dans l'ordre où elles y figurent. */
function anchors(navId) {
  return navLines(navId).flatMap((l) =>
    [...l.matchAll(/href="#([a-z-]+)"/g)].map((m) => m[1]),
  );
}

/**
 * La condition d'affichage portée par une ligne JSX, ou null : le texte entre
 * l'accolade ouvrante et le `&&`, par exemple `transparencyRow` ou
 * `officialDecorations.length > 0`.
 */
function guardOf(line) {
  const m = line.match(/^\s*\{(.+?) && /);
  return m ? m[1] : null;
}

/** Les sections de la page, dans l'ordre du document, avec leur condition. */
const sections = lines.flatMap((line, i) => {
  const m = line.match(/<section id="([a-z-]+)"/);
  if (!m) return [];
  // La condition est soit sur la ligne de la section, soit juste au-dessus
  // (`{garde && (` suivi de la section sur la ligne suivante).
  const guard = guardOf(line) ?? guardOf(lines[i - 1] ?? '');
  return [{ id: m[1], guard }];
});

describe('Sommaire de la fiche élu', () => {
  it('la page a bien les sections et les deux sommaires attendus', () => {
    // Garde-fou : si ce décompte change, les tests ci-dessous doivent être
    // relus plutôt que corrigés mécaniquement.
    expect(sections.length).toBeGreaterThanOrEqual(20);
    expect(anchors('toc-inline').length).toBe(sections.length);
    expect(anchors('toc-sticky').length).toBe(sections.length);
  });

  // Une section absente du sommaire est inatteignable autrement qu'en
  // faisant défiler toute la page : c'était le cas des parrainages et de la
  // vérification des faits.
  for (const navId of ['toc-inline', 'toc-sticky']) {
    it(`${navId} liste toutes les sections, dans l'ordre du document`, () => {
      expect(anchors(navId)).toEqual(sections.map((s) => s.id));
    });
  }

  it('les deux sommaires listent les mêmes ancres', () => {
    expect(anchors('toc-sticky')).toEqual(anchors('toc-inline'));
  });

  // Une entrée affichée alors que sa section ne l'est pas renvoie vers une
  // ancre absente : le clic ne fait rien.
  for (const navId of ['toc-inline', 'toc-sticky']) {
    it(`${navId} reprend la condition d'affichage de chaque section`, () => {
      const nav = navLines(navId);
      for (const { id, guard } of sections) {
        const entry = nav.find((l) => l.includes(`href="#${id}"`));
        expect(entry, `${id} absent de ${navId}`).toBeDefined();
        expect(guardOf(entry), `condition de ${id} dans ${navId}`).toBe(guard);
      }
    });
  }

  // Les parrainages et la vérification des faits manquaient aux deux
  // sommaires : les nommer garde la trace du défaut corrigé.
  it('les parrainages et la vérification des faits sont au sommaire', () => {
    for (const navId of ['toc-inline', 'toc-sticky']) {
      expect(anchors(navId)).toContain('parrainages');
      expect(anchors(navId)).toContain('factchecks');
    }
  });

  // Le surlignage de la section courante avait sa propre liste codée en dur,
  // qui en oubliait sept. Il lit désormais les ancres du sommaire.
  it('le surlignage lit ses sections dans le sommaire, sans liste à part', () => {
    expect(source).toContain(
      "const sectionIds = Array.from(tocInline.querySelectorAll('a'))",
    );
    expect(source).not.toMatch(/const sectionIds = \[\s*'/);
  });

  // Le surlignage reposait sur un IntersectionObserver observant une bande de
  // 10 % de la hauteur de fenêtre, qui ne rapporte que les entrées : une
  // section plus courte que la bande était sautée par un défilement rapide.
  // La section courante se calcule désormais depuis les positions réelles.
  it('la section courante est calculée depuis les positions, pas observée', () => {
    expect(source).toContain('function activeId()');
    expect(source).toContain('el.getBoundingClientRect().top <= line');
    // La bande d'observation ne doit pas revenir.
    expect(source).not.toContain("rootMargin: '-10% 0px -80% 0px'");
    expect(source).not.toContain('spyObserver');
  });

  // Les dernières sections n'atteignent jamais la ligne de référence : la page
  // cesse de défiler avant. Mesuré sur la fiche de Franck Raynal en fenêtre de
  // 768 px, « Liens extérieurs » la passerait à 4311 px pour un défilement
  // maximal de 4170. Sans ce cas, cliquer une des dernières entrées du
  // sommaire en surligne une autre.
  it('le bas de page est traité à part, et honore l’ancre visée', () => {
    expect(source).toContain('const atBottom =');
    expect(source).toContain('scrollable > 0');
    expect(source).toContain('const hash = location.hash.slice(1);');
  });

  // Le recalcul doit rester étranglé par requestAnimationFrame : un calcul par
  // événement de défilement en ferait des centaines par seconde.
  it('le recalcul est étranglé à une fois par frame', () => {
    expect(source).toContain('frame = requestAnimationFrame(update)');
    expect(source).toMatch(
      /addEventListener\('scroll', schedule, \{ passive: true \}\)/,
    );
  });

  // L'utilisateur est daltonien : la section courante ne doit jamais se
  // signaler par la seule couleur.
  it('la section courante se signale par la couleur et la graisse', () => {
    expect(source).toContain(
      "link.classList.add('text-indigo-600', 'font-semibold')",
    );
    expect(source).toContain(
      "link.classList.remove('text-indigo-600', 'font-semibold')",
    );
  });
});
