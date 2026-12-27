/**
 * Tests de l'attribution des slugs (#608) : un ancien slug redirigé
 * (`official_slug_redirects`) n'est jamais réattribué à une nouvelle fiche.
 *
 * Couvre : le module partagé `slug-pool.ts` (fonctions pures et lectures
 * mockées), une non-régression sur un upsert réel (`upsertOfficials`), et un
 * garde-fou qui échoue si un fichier d'upsert réintroduit une attribution
 * locale sans passer par le module partagé.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadRedirectSlugs,
  loadTakenSlugs,
  takenSlugSet,
  uniqueSlug,
  uniqueSlugInDb,
} from './slug-pool.js';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
const tableName = (table: unknown): string =>
  (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

/** Mock de `db.select().from(t)` servant des lignes par table. */
function createTableDb(rowsByTable: Record<string, unknown[]>) {
  return {
    select: () => ({
      from: (table: unknown) => {
        const rows = rowsByTable[tableName(table)] ?? [];
        return Object.assign(Promise.resolve(rows), {
          where: () => ({
            limit: () => Promise.resolve(rows),
          }),
        });
      },
    }),
  };
}

/** Mock de `select` servant une réponse par appel, dans l'ordre. */
function createQueueDb(queue: unknown[][]) {
  let i = 0;
  return {
    select: () => ({
      from: () => {
        const rows = queue[i++] ?? [];
        return Object.assign(Promise.resolve(rows), {
          where: () => ({ limit: () => Promise.resolve(rows) }),
        });
      },
    }),
  };
}

describe('uniqueSlug (fonction pure)', () => {
  it('garde le slug de base quand il est libre, et le réserve', () => {
    const taken = new Set<string>();
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont');
    expect(taken.has('marie-dupont')).toBe(true);
  });

  it('ne réattribue jamais un ancien slug redirigé : prend le suffixe libre suivant', () => {
    // « marie-dupont » est un ancien permalien redirigé vers une autre fiche.
    const taken = takenSlugSet([], ['marie-dupont']);
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont-1');
  });

  it("saute les suffixes déjà pris, qu'ils viennent des fiches ou des redirections", () => {
    const taken = takenSlugSet(['marie-dupont'], ['marie-dupont-1']);
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont-2');
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont-3');
  });

  it('un slug redirigé suffixé (base-1) est aussi réservé', () => {
    const taken = takenSlugSet([], ['marie-dupont-1']);
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont');
    expect(uniqueSlug(taken, 'marie-dupont')).toBe('marie-dupont-2');
  });
});

describe('takenSlugSet', () => {
  it('réunit les slugs des fiches et les anciens slugs redirigés, sans les vides', () => {
    const taken = takenSlugSet(['a-b', null, undefined, ''], ['c-d']);
    expect([...taken].sort()).toEqual(['a-b', 'c-d']);
  });
});

describe('loadRedirectSlugs / loadTakenSlugs', () => {
  it('lit official_slug_redirects en une seule requête et renvoie les anciens slugs', async () => {
    const db = createTableDb({
      official_slug_redirects: [
        { oldSlug: 'ancien-un', officialId: 'id-1' },
        { oldSlug: 'ancien-deux', officialId: 'id-2' },
      ],
    });
    expect(await loadRedirectSlugs(db as never)).toEqual([
      'ancien-un',
      'ancien-deux',
    ]);
  });

  it("combine les slugs déjà lus par l'upsert et les anciens slugs redirigés", async () => {
    const db = createTableDb({
      official_slug_redirects: [{ oldSlug: 'ancien-slug' }],
    });
    const taken = await loadTakenSlugs(db as never, ['slug-courant', null]);
    expect(taken.has('slug-courant')).toBe(true);
    expect(taken.has('ancien-slug')).toBe(true);
    expect(taken.size).toBe(2);
  });
});

describe('uniqueSlugInDb (création isolée)', () => {
  it('saute un candidat pris par une redirection, puis retient le premier suffixe libre', async () => {
    // Appels dans l'ordre : base sur officials (libre), base sur redirections
    // (pris), base-1 sur officials (libre), base-1 sur redirections (libre).
    const db = createQueueDb([[], [{ oldSlug: 'base' }], [], []]);
    expect(await uniqueSlugInDb(db as never, 'base')).toBe('base-1');
  });

  it("retient le slug de base quand il n'est ni une fiche ni une redirection", async () => {
    const db = createQueueDb([[], []]);
    expect(await uniqueSlugInDb(db as never, 'base')).toBe('base');
  });
});

describe('garde-fou : aucun upsert ne réintroduit une attribution locale', () => {
  const upsertDir = join(dirname(fileURLToPath(import.meta.url)));
  const srcDir = join(upsertDir, '..');
  // Périmètre : upserts, run-*.ts (orchestration) et backfill-mayor-history.ts.
  const files = [
    ...readdirSync(upsertDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => join(upsertDir, f)),
    ...readdirSync(srcDir)
      .filter((f) => /^run-.*\.ts$/.test(f) && !f.endsWith('.test.ts'))
      .map((f) => join(srcDir, f)),
    join(srcDir, 'backfill-mayor-history.ts'),
  ];
  const sources = files.map((path) => ({
    name: path.slice(srcDir.length + 1),
    text: readFileSync(path, 'utf8'),
  }));

  // Définition locale d'un allocateur : `function uniqueSlug(`, `const uniqueSlug =`
  // (fonction fléchée ou non), `let`/`var` idem.
  const LOCAL_ALLOCATOR =
    /\b(function\s+uniqueSlug(InDb)?\s*\(|(const|let|var)\s+uniqueSlug(InDb)?\b)/;
  // Ensemble local de slugs pris : toute variable dont le nom contient « slug »
  // et qui est initialisée par `new Set` (takenSlugs, usedSlugs, slugSet,
  // seenSlugs, existingSlugs, uniqueSlugs…). Le type annoté est accepté. Exclu :
  // `new Set(await loadRedirectSlugs(…))` / `loadTakenSlugs(…)`, lecture du
  // module partagé qui ne sert pas à attribuer (ex. senators.ts, repli #608).
  const LOCAL_SLUG_SET =
    /\b(const|let|var)\s+\w*slug\w*\s*(:[^=\n]+)?=\s*new Set\b(?!\(\s*await\s+load(Redirect|Taken)Slugs\()/i;

  it("aucun fichier d'upsert ni run ne redéfinit uniqueSlug ni ne construit son propre ensemble de slugs", () => {
    const offenders = sources
      .filter(({ name, text }) => {
        if (name.endsWith('slug-pool.ts')) return false;
        return LOCAL_ALLOCATOR.test(text) || LOCAL_SLUG_SET.test(text);
      })
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });

  it('tout fichier qui attribue un slug importe le module partagé et lit les redirections', () => {
    const offenders = sources
      .filter(({ name, text }) => {
        if (name.endsWith('slug-pool.ts')) return false;
        if (!/\buniqueSlug(InDb)?\(/.test(text)) return false;
        const importsPool = /from\s+'(\.\/|\.\/upsert\/)slug-pool\.js'/.test(
          text,
        );
        const readsRedirects =
          /loadTakenSlugs\(|loadRedirectSlugs\(|uniqueSlugInDb\(/.test(text);
        return !(importsPool && readsRedirects);
      })
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });
});
