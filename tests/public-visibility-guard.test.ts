/**
 * Garde-fou #573 : toute surface publique du site qui lit `mandates` ou
 * `officials` passe par le helper de garde (`packages/shared/src/public-visibility.ts`),
 * qui exclut les mandats `conseiller_municipal` et les fiches dont tous les
 * mandats sont de ce type. Test de source : pas de base requise.
 *
 * Règle : un fichier de `packages/site/src` (hors tests) qui contient une
 * lecture de table (`from(officials)`, `innerJoin(mandates, …)`, SQL brut
 * `from "mandates"`…) doit appeler un helper de garde, ou figurer dans
 * `ALLOWLIST` avec sa raison. Une entrée de l'allowlist qui n'existe plus, ou
 * qui n'a plus de lecture de table, fait échouer le test (liste à jour).
 *
 * Limite : la règle se vérifie par fichier, pas par requête. Un fichier qui
 * garde une requête et en lit une autre sans garde passe. La revue (agent
 * `revue`) et le test e2e restent nécessaires pour les nouvelles pages.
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
  /\b(publicMandateCondition|publicOfficialCondition|hiddenOfficialCondition|isPublicMandateType)\(/;

/** Lecture d'une table `officials` ou `mandates` (builder Drizzle ou SQL brut). */
const TABLE_READ =
  /\b(?:from|innerJoin|leftJoin|join)\(\s*(?:officials|mandates)\s*[,)]|\b(?:from|innerJoin|leftJoin)\(\s*(?:officials|mandates)\b|\$\{\s*(?:officials|mandates)\s*\}|\b(?:from|join)\s+"?(?:officials|mandates)"?\b/;

/**
 * Fichiers qui lisent une table sans appeler la garde, avec la raison.
 * Vide : toute lecture publique passe par la garde. Ajouter une entrée exige
 * une raison écrite et une revue.
 */
const ALLOWLIST: Record<string, string> = {};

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

const files = listSourceFiles(SITE);
const relativePath = (full: string) =>
  relative(SITE, full).split(sep).join('/');
const readerFiles = files
  .filter((full) => TABLE_READ.test(readFileSync(full, 'utf8')))
  .map(relativePath)
  .sort();

describe("garde d'exposition des conseillers municipaux (#573)", () => {
  it('la garde masque au moins un type de mandat', () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toContain('conseiller_municipal');
  });

  it('tout fichier du site qui lit officials ou mandates appelle la garde', () => {
    const unguarded = readerFiles.filter((file) => {
      if (ALLOWLIST[file]) return false;
      const text = readFileSync(join(SITE, file), 'utf8');
      return !GUARD_CALL.test(text);
    });
    expect(unguarded).toEqual([]);
  });

  it("l'allowlist ne contient que des fichiers qui lisent encore une table", () => {
    const stale = Object.keys(ALLOWLIST).filter(
      (file) => !readerFiles.includes(file),
    );
    expect(stale).toEqual([]);
  });

  it("l'allowlist est commentée (raison non vide)", () => {
    for (const reason of Object.values(ALLOWLIST)) {
      expect(reason.trim().length).toBeGreaterThan(10);
    }
  });

  it('les pages et API publiques connues sont dans le périmètre de la garde', () => {
    for (const file of [
      'pages/index.astro',
      'pages/elus/index.astro',
      'pages/elus/[slug]/index.astro',
      'pages/elus/[slug]/embed.astro',
      'pages/sitemap-elus.xml.ts',
      'pages/api/oembed.ts',
      'pages/api/og/official/[slug].png.ts',
      'pages/api/commune/[code].ts',
      'lib/official-slug-redirect.ts',
    ]) {
      expect(readerFiles).toContain(file);
    }
  });
});
