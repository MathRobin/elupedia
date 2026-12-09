/**
 * Classification thématique des scrutins (M23T4) : rattache chaque scrutin
 * (`ballots`) du périmètre M23 (AN, Sénat, Parlement européen) aux thèmes du
 * référentiel `THEME_REFERENTIAL` (packages/shared/src/themes.ts), par règle
 * de mots-clés sur l'intitulé. Écrit `ballot_themes` avec method = 'keyword'.
 *
 * Les rattachements `manual` (saisis à la main) ne sont jamais écrasés : seules
 * les lignes `keyword` sont recalculées à chaque run.
 *
 * Prérequis : le référentiel doit exister en base (`seedThemes`, lancé par
 * `main-ballot-themes.ts --seed`). Sans lui, le run s'arrête avant d'écrire.
 *
 * En mode dry-run (défaut de main-ballot-themes.ts avec --dry-run) : lecture
 * seule, renvoie les statistiques et un échantillon pour contrôle manuel
 * de la précision. C'est le constat chiffré demandé par M23T4 avant d'aller
 * plus loin.
 */
import {
  createDb,
  ballots,
  ballotThemes,
  themes,
  THEME_REFERENTIAL,
  matchThemes,
} from '@elupedia/shared';
import { eq, or, like } from 'drizzle-orm';
import { logger } from './logger.js';

/** Préfixes d'an_id du périmètre M23, comme dans ballot-chamber.ts. */
const M23_ID_PATTERNS = ['scrutin-%', 'senat-scrutin-%', 'europarl-vote-%'];

export interface ClassifyBallotThemesResult {
  chamberCounts: Record<string, { scanned: number; withTheme: number }>;
  perTheme: Record<string, number>;
  /** Scrutins sans aucun thème : état valide, à ne pas forcer. */
  withoutTheme: number;
  /** Échantillon (intitulé + thèmes) pour contrôle manuel de la précision. */
  sample: { chamber: string; title: string; themes: string[] }[];
  written: number;
}

function chamberOf(anId: string | null): string {
  if (!anId) return 'inconnu';
  if (anId.startsWith('senat-scrutin-')) return 'senat';
  if (anId.startsWith('europarl-vote-')) return 'parlement_europeen';
  if (anId.startsWith('scrutin-')) return 'assemblee_nationale';
  return 'inconnu';
}

export async function classifyBallotThemes(options: {
  dryRun: boolean;
  sampleSize?: number;
}): Promise<ClassifyBallotThemesResult> {
  const db = createDb();

  // Le dry-run n'écrit rien et ne lit pas la table themes : il peut mesurer
  // avant que la migration et le référentiel soient en base.
  const idBySlug = new Map<string, string>();
  if (!options.dryRun) {
    const themeRows = await db
      .select({ id: themes.id, slug: themes.slug })
      .from(themes);
    for (const r of themeRows) idBySlug.set(r.slug, r.id);
    const missing = THEME_REFERENTIAL.filter((t) => !idBySlug.has(t.slug)).map(
      (t) => t.slug,
    );
    if (missing.length > 0) {
      throw new Error(
        `Référentiel de thèmes incomplet en base (${missing.join(', ')}) : lancer main-ballot-themes.ts --seed`,
      );
    }
  }

  const rows = await db
    .select({ id: ballots.id, anId: ballots.anId, title: ballots.title })
    .from(ballots)
    .where(or(...M23_ID_PATTERNS.map((p) => like(ballots.anId, p))));

  const result: ClassifyBallotThemesResult = {
    chamberCounts: {},
    perTheme: {},
    withoutTheme: 0,
    sample: [],
    written: 0,
  };
  const toWrite: { ballotId: string; themeId: string }[] = [];
  const sampleSize = options.sampleSize ?? 40;

  for (const row of rows) {
    const chamber = chamberOf(row.anId);
    const counts = (result.chamberCounts[chamber] ??= {
      scanned: 0,
      withTheme: 0,
    });
    counts.scanned += 1;

    const slugs = matchThemes(row.title);
    if (slugs.length === 0) {
      result.withoutTheme += 1;
      continue;
    }
    counts.withTheme += 1;
    for (const slug of slugs) {
      result.perTheme[slug] = (result.perTheme[slug] ?? 0) + 1;
      if (!options.dryRun)
        toWrite.push({ ballotId: row.id, themeId: idBySlug.get(slug)! });
    }
  }

  // Échantillon déterministe : un scrutin sur N, pour relire la précision.
  const step = Math.max(1, Math.floor(rows.length / sampleSize));
  for (
    let i = 0;
    i < rows.length && result.sample.length < sampleSize;
    i += step
  ) {
    const row = rows[i]!;
    result.sample.push({
      chamber: chamberOf(row.anId),
      title: row.title.slice(0, 200),
      themes: matchThemes(row.title),
    });
  }

  if (options.dryRun) {
    const links = Object.values(result.perTheme).reduce((a, b) => a + b, 0);
    logger.info(
      `Classification (dry-run) : ${rows.length} scrutins, ${links} liens thème calculés`,
    );
    return result;
  }

  // Remplacement complet des liens calculés, sans toucher aux liens manuels.
  await db.transaction(async (tx) => {
    await tx.delete(ballotThemes).where(eq(ballotThemes.method, 'keyword'));
    for (let i = 0; i < toWrite.length; i += 1000) {
      const chunk = toWrite
        .slice(i, i + 1000)
        .map((r) => ({ ...r, method: 'keyword' }));
      await tx.insert(ballotThemes).values(chunk).onConflictDoNothing();
    }
  });
  result.written = toWrite.length;
  logger.info(
    `Classification : ${rows.length} scrutins, ${result.written} liens thème écrits`,
  );
  return result;
}

/** Insère les thèmes du référentiel (idempotent, sur le slug). */
export async function seedThemes(): Promise<number> {
  const db = createDb();
  for (const [index, theme] of THEME_REFERENTIAL.entries()) {
    await db
      .insert(themes)
      .values({
        slug: theme.slug,
        label: theme.label,
        description: theme.description,
        sortOrder: index,
      })
      .onConflictDoUpdate({
        target: themes.slug,
        set: {
          label: theme.label,
          description: theme.description,
          sortOrder: index,
          updatedAt: new Date(),
        },
      });
  }
  logger.info(
    `Référentiel de thèmes : ${THEME_REFERENTIAL.length} thèmes synchronisés`,
  );
  return THEME_REFERENTIAL.length;
}
