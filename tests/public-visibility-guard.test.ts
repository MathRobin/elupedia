/**
 * Garde-fou #573 : toute surface publique du site qui lit `mandates` ou
 * `officials` passe par le helper de garde (`packages/shared/src/public-visibility.ts`),
 * qui exclut les mandats `conseiller_municipal` et les fiches dont tous les
 * mandats sont de ce type. Test de source : pas de base requise.
 *
 * Règle, par fichier de `packages/site/src` (hors tests) :
 * - `reads` = nombre de lectures de `officials` ou `mandates` (`from`,
 *   `innerJoin`, `leftJoin`, SQL brut) ;
 * - `guards` = nombre d'appels aux helpers de garde ;
 * - `reads` doit égaler `guards` plus `READS_WITHOUT_OWN_GUARD[file]`. Cette
 *   dernière valeur liste, avec sa raison, les lectures qui n'ont pas leur
 *   propre appel de garde : jointure dont la ligne `mandates` est déjà
 *   filtrée, existence d'un slug, lecture par identifiant après contrôle.
 *   Une lecture ajoutée sans garde fait échouer le test ; une entrée devenue
 *   inexacte aussi (liste à jour).
 *
 * Limite : c'est un comptage, pas une preuve par requête. Un fichier qui
 * garde une requête et en lit une autre sans garde, avec la même
 * comptabilité que la liste, passe. La revue (agent `revue`) et le test e2e
 * restent nécessaires pour les nouvelles pages.
 *
 * Retrait : quand la garde est retirée (#570, #571, #572 livrés), ce test
 * peut être supprimé avec `HIDDEN_PUBLIC_MANDATE_TYPES`.
 *
 * Appelants : `yarn vitest run` à la racine. Pas de base requise.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { HIDDEN_PUBLIC_MANDATE_TYPES } from '../packages/shared/src/public-visibility.ts';

const SITE = join(__dirname, '..', 'packages', 'site', 'src');

/** Helpers qui portent la garde (exportés par `@elupedia/shared`). */
const GUARD_CALL =
  /\b(publicMandateCondition|publicOfficialCondition|hiddenOfficialCondition|isPublicMandateType)\(/g;

/** Lecture d'une table `officials` ou `mandates` (builder Drizzle ou SQL brut). */
const TABLE_READ =
  /\b(?:from|innerJoin|leftJoin|join)\(\s*(?:officials|mandates)\s*[,)]|\b(?:from|innerJoin|leftJoin)\(\s*(?:officials|mandates)\b|\$\{\s*(?:officials|mandates)\s*\}|\b(?:from|join)\s+"?(?:officials|mandates)"?\b/g;

/**
 * Lectures sans appel de garde propre, par fichier, avec la raison. Le total
 * doit égaler lectures − appels de garde. Vide pour un fichier absent.
 */
const READS_WITHOUT_OWN_GUARD: Record<
  string,
  { count: number; reason: string }
> = {
  'lib/doc-examples.ts': {
    count: 1,
    reason:
      'from(officials) jointe à mandates, filtrée par publicMandateCondition.',
  },
  'lib/official-slug-redirect.ts': {
    count: 2,
    reason:
      "Existence du slug demandé (décision de redirection, rien n'est affiché).",
  },
  'pages/api/commune/[code].ts': {
    count: 2,
    reason: 'innerJoin(officials) des deux requêtes, lignes mandates filtrées.',
  },
  'pages/api/oembed.ts': {
    count: 1,
    reason:
      'from(officials) jointe à mandates, filtrée par publicMandateCondition.',
  },
  'pages/api/og/official/[slug].png.ts': {
    count: 1,
    reason:
      'from(officials) jointe à mandates, filtrée par publicMandateCondition.',
  },
  'pages/elus/[slug]/embed.astro': {
    count: 1,
    reason:
      'from(officials) jointe à mandates, filtrée par publicMandateCondition.',
  },
  'lib/annuaire-elus.ts': {
    count: 5,
    reason:
      'Annuaire #572 : la page et les facettes lisent officials ou mandates ; la garde est portée par mandateMatchSql ou publicMandateCondition dans chaque requête, et les lignes mandates de la page sont filtrées par publicMandateCondition.',
  },
  'pages/index.astro': {
    count: 1,
    reason:
      'from(officials) du compteur d’élus, jointe à mandates filtrée par publicMandateCondition. La recherche passe par /api/recherche-elus (#571).',
  },
  'pages/elus/[slug]/index.astro': {
    count: 3,
    reason:
      'from(officials) de la requête principale (jointe à mandates filtrée) ; ' +
      'mandates en sous-requête exists (correlée à officials, filtrée en tête) ; ' +
      'officials.full lu par identifiant après contrôle de la fiche.',
  },
};

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listSourceFiles(full, out);
    else if (
      /\.(astro|ts|tsx)$/.test(entry.name) &&
      !/\.test\./.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

const count = (re: RegExp, text: string) => (text.match(re) ?? []).length;
const relativePath = (full: string) =>
  relative(SITE, full).split(sep).join('/');

const readers = listSourceFiles(SITE)
  .map((full) => {
    const text = readFileSync(full, 'utf8');
    return {
      file: relativePath(full),
      reads: count(TABLE_READ, text),
      guards: count(GUARD_CALL, text),
    };
  })
  .filter((entry) => entry.reads > 0)
  .sort((a, b) => a.file.localeCompare(b.file));

describe("garde d'exposition des conseillers municipaux (#573)", () => {
  it('la garde masque au moins un type de mandat', () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toContain('conseiller_municipal');
  });

  it("la garde masque les fonctions d'adjoint (#561) tant que #562 n'est pas livré", () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toContain('adjoint_maire');
  });

  it('chaque lecture de officials ou mandates a son appel de garde ou une raison listée', () => {
    const mismatches = readers
      .filter(({ file, reads, guards }) => {
        const allowed = READS_WITHOUT_OWN_GUARD[file]?.count ?? 0;
        return reads !== guards + allowed;
      })
      .map(
        ({ file, reads, guards }) =>
          `${file}: ${reads} lectures, ${guards} gardes, ${READS_WITHOUT_OWN_GUARD[file]?.count ?? 0} listées`,
      );
    expect(mismatches).toEqual([]);
  });

  it('un fichier qui lit une table appelle au moins la garde ou liste une raison', () => {
    const unguarded = readers.filter(
      ({ file, guards }) => guards === 0 && !READS_WITHOUT_OWN_GUARD[file],
    );
    expect(unguarded.map((r) => r.file)).toEqual([]);
  });

  it('la liste ne contient que des fichiers qui lisent encore une table, avec une raison', () => {
    const known = new Set(readers.map((r) => r.file));
    for (const [file, entry] of Object.entries(READS_WITHOUT_OWN_GUARD)) {
      expect(known.has(file), `${file} ne lit plus de table`).toBe(true);
      expect(entry.reason.trim().length, `${file} sans raison`).toBeGreaterThan(
        10,
      );
    }
  });

  it('les pages et API publiques connues sont dans le périmètre de la garde', () => {
    const known = new Set(readers.map((r) => r.file));
    for (const file of [
      'pages/index.astro',
      'lib/annuaire-elus.ts',
      'pages/elus/[slug]/index.astro',
      'pages/elus/[slug]/embed.astro',
      'lib/sitemap-elus.ts',
      'lib/search-elus.ts',
      'pages/api/oembed.ts',
      'pages/api/og/official/[slug].png.ts',
      'pages/api/commune/[code].ts',
      'lib/official-slug-redirect.ts',
    ]) {
      expect(known).toContain(file);
    }
  });
});
