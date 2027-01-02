/**
 * Revue automatique des shorts `draft` (`yarn --cwd packages/shorts review
 * auto`, DAG `review-shorts`, toutes les 4 h, décalée de 30 min après la
 * publication). Un short passe en `approved` seulement si tous les contrôles
 * sont ok ; au moindre doute, il reste `draft` avec le motif dans `notes`. Ce
 * module n'écrit jamais `rejected` : le rejet reste humain.
 *
 * Contrôles, tous bloquants : faits figés et scrutin lié toujours présents
 * (`facts-drift.ts`, `script-facts.ts`), validation mécanique du script
 * (`script-validate.ts`), description construite sans erreur, vidéo et
 * miniature présentes sur disque, hémicycle conforme aux votes en base
 * (`hemicycle-trace.ts`, #799 : la trace écrite au rendu, comparée aux votes),
 * vocabulaire relu par un modèle selon `review-grid.ts`. Le modèle n'est appelé
 * que si les contrôles précédents passent. Toute erreur de modèle ou réponse
 * illisible = doute.
 *
 * Traçabilité : un bloc daté, une empreinte du contenu et un verdict par
 * contrôle, écrits à la suite de `video_shorts.notes` (format dans
 * `packages/shared/src/video-review-trace.ts`). Une empreinte identique à celle
 * d'un brouillon déjà relu n'est pas relue de nouveau (pas de dépense en
 * boucle). Un short remis en brouillon à la main n'est jamais repris.
 */

import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { and, eq, isNotNull } from 'drizzle-orm';
import {
  formatAutoReviewBlock,
  parseAutoReview,
  videoShorts,
  type AutoReviewBlock,
  type AutoReviewCheck,
} from '@elupedia/shared';
import { readFile } from 'node:fs/promises';
import { logger } from './logger.js';
import type { StoredScript } from './generate-script.js';
import { buildDescription, isSyntheticVoice } from './description.js';
import { factsDrift, formatDrift } from './facts-drift.js';
import { loadShortFacts, type ShortFacts } from './script-facts.js';
import { validateScript } from './script-validate.js';
import type { ShortScript } from './script-schema.js';
import type { StoredVoiceover } from './voiceover.js';
import {
  HEMICYCLE_TRACE_FILE,
  compareHemicycle,
  loadExpectedBallots,
  parseHemicycleTrace,
  type ExpectedBallot,
} from './hemicycle-trace.js';
import {
  REVIEW_CONTROL_CODES,
  REVIEW_SYSTEM_PROMPT,
  reviewVerdictSchema,
  type ReviewVerdict,
} from './review-grid.js';

export const REVIEW_MODEL = 'claude-opus-5-5';
export const REVIEW_MAX_OUTPUT_TOKENS = 2000;
export const DEFAULT_REVIEW_MAX = 5;

export type ReviewModelCall = (input: {
  script: ShortScript;
  description: string;
}) => Promise<ReviewVerdict | null>;

export function createReviewModelCall(
  client: Anthropic,
  model: string = REVIEW_MODEL,
): ReviewModelCall {
  return async ({ script, description }) => {
    const response = await client.beta.messages.parse({
      model,
      max_tokens: REVIEW_MAX_OUTPUT_TOKENS,
      output_config: { format: zodOutputFormat(reviewVerdictSchema) },
      system: [
        {
          type: 'text',
          text: REVIEW_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [
        {
          role: 'user',
          content: [
            `Titre : ${script.title}`,
            `Texte lu, scène par scène (JSON) : ${JSON.stringify(script.scenes)}`,
            `Description : ${description}`,
            `Prononciations envoyées à la voix (JSON) : ${JSON.stringify(script.pronunciations ?? [])}`,
          ].join('\n\n'),
        },
      ],
    });
    return response.parsed_output ?? null;
  };
}

/** Empreinte du contenu relu : tout changement de script, de voix ou de rendu la modifie. */
export function reviewFingerprint(input: {
  script: unknown;
  voiceover: unknown;
  videoKey: string | null;
  thumbnailKey: string | null;
  /** Trace de l'hémicycle relue du disque : un rendu refait la change (#799). */
  trace: unknown;
}): string {
  return createHash('sha256')
    .update(JSON.stringify(input))
    .digest('hex')
    .slice(0, 12);
}

/**
 * Lit la grille renvoyée par le modèle. Vrai seulement si chaque code de la
 * grille apparaît une fois, et que tous sont ok ; sinon les motifs des écarts.
 */
export function evaluateVerdict(verdict: ReviewVerdict): {
  ok: boolean;
  motifs: string[];
} {
  const seen = new Map<string, number>();
  const motifs: string[] = [];
  for (const c of verdict.controls) {
    seen.set(c.code, (seen.get(c.code) ?? 0) + 1);
    if (!c.ok)
      motifs.push(`${c.code} : ${c.motif.trim() || 'écart sans motif'}`);
  }
  for (const code of REVIEW_CONTROL_CODES) {
    const n = seen.get(code) ?? 0;
    if (n === 0) motifs.push(`${code} : contrôle absent de la réponse`);
    if (n > 1) motifs.push(`${code} : contrôle répété dans la réponse`);
  }
  return { ok: motifs.length === 0, motifs };
}

export interface AutoReviewRow {
  id: string;
  status: string;
  script: unknown;
  voiceover: unknown;
  videoKey: string | null;
  thumbnailKey: string | null;
  notes: string | null;
}

export interface AutoReviewDeps {
  currentFacts: (id: string) => Promise<ShortFacts>;
  fileExists: (relativePath: string) => Promise<boolean>;
  /** Trace du rendu relue du disque (JSON brut), null si absente. */
  readTrace: (relativePath: string) => Promise<unknown | null>;
  /** Votes des scrutins, relus en base. */
  expectedBallots: (
    refs: { ballotId: string; chamber: string; date: string }[],
  ) => Promise<ExpectedBallot[]>;
  reviewText: ReviewModelCall;
  today: string;
}

export type AutoReviewOutcome =
  | { kind: 'skip'; reason: string }
  | { kind: 'decided'; approve: boolean; block: AutoReviewBlock };

const CHECK_BLOCKED = 'non vérifié : contrôle précédent en doute';
const TECHNICAL_DOUBT = [
  'contrôle indisponible',
  'réponse du modèle illisible',
  CHECK_BLOCKED,
];

/** Vrai si le motif est un verdict de fond du modèle (pas une panne ni un contrôle bloqué). */
function isVerdictDoubt(motif: string | null): boolean {
  return motif !== null && !TECHNICAL_DOUBT.some((t) => motif.startsWith(t));
}

/** Décide d'un short draft. `skip` : rien à écrire (non candidat ou déjà relu à l'identique). */
export async function decideAutoReview(
  row: AutoReviewRow,
  deps: AutoReviewDeps,
): Promise<AutoReviewOutcome> {
  if (row.status !== 'draft') {
    return { kind: 'skip', reason: `statut ${row.status}` };
  }
  const stored = row.script as StoredScript | null;
  const voiceover = row.voiceover as StoredVoiceover | null;
  if (!stored?.script || !voiceover || !row.videoKey) {
    return { kind: 'skip', reason: 'script, voix ou vidéo manquants' };
  }
  const trace = parseAutoReview(row.notes);
  if (trace.reopened) {
    return { kind: 'skip', reason: 'remis en brouillon à la main' };
  }
  // La trace de l'hémicycle vit à côté de la vidéo (même dossier que `videoKey`).
  const hemicycleRel = path.posix.join(
    path.posix.dirname(row.videoKey),
    HEMICYCLE_TRACE_FILE,
  );
  const rawTrace = await deps.readTrace(hemicycleRel);
  const fingerprint = reviewFingerprint({
    script: stored.script,
    voiceover,
    videoKey: row.videoKey,
    thumbnailKey: row.thumbnailKey,
    trace: rawTrace,
  });
  // Seul un verdict de fond du modèle est mis en cache par empreinte. Un doute
  // technique (modèle indisponible, réponse illisible) ou mécanique (faits,
  // fichiers) est relu : il peut venir d'une panne ou d'une correction en base.
  if (
    trace.block &&
    !trace.block.approved &&
    trace.block.fingerprint === fingerprint &&
    trace.block.checks.every(
      (c) => c.ok || (c.label === 'vocabulaire' && isVerdictDoubt(c.motif)),
    )
  ) {
    return { kind: 'skip', reason: 'déjà relu à l’identique' };
  }

  const checks: AutoReviewCheck[] = [];
  const check = (label: string, motif: string | null) =>
    checks.push({ label, ok: motif === null, motif });

  // 1. Faits figés et scrutin lié toujours présents.
  if (stored.facts.ballots.length === 0) {
    check('faits figés et scrutin lié', 'aucun scrutin figé dans le script');
  } else {
    const drift = factsDrift(stored.facts, await deps.currentFacts(row.id));
    check(
      'faits figés et scrutin lié',
      drift.length > 0 ? `écart avec la base : ${formatDrift(drift)}` : null,
    );
  }

  // 2. Validation mécanique du script.
  const issues = validateScript(stored.script, stored.facts);
  check(
    'validation du script',
    issues.length > 0 ? issues.map((i) => i.message).join(' ; ') : null,
  );

  // 3. Description construite sans erreur.
  let description = '';
  let descriptionError: string | null = null;
  try {
    description = buildDescription(stored.facts, stored.script, {
      syntheticVoice: isSyntheticVoice(voiceover),
    });
  } catch (error) {
    descriptionError = String(error);
  }
  check(
    'description',
    descriptionError ?? (description.trim() ? null : 'description vide'),
  );

  // 4. Fichiers vidéo et miniature présents sur disque.
  const missing: string[] = [];
  if (!row.thumbnailKey) missing.push('miniature non rendue');
  for (const [label, key] of [
    ['vidéo', row.videoKey],
    ['miniature', row.thumbnailKey],
  ] as const) {
    if (key && !(await deps.fileExists(key))) missing.push(`${label} absente`);
  }
  check('fichiers', missing.length > 0 ? missing.join(' ; ') : null);

  // 5. Hémicycle : chaque siège dessiné porte le vote enregistré, aucun écart.
  // Avant le modèle, comme les autres contrôles mécaniques : pas de dépense pour
  // une vidéo dont le plan est faux.
  checks.push(await checkHemicycle(stored, rawTrace, deps, row.id));

  // 6. Vocabulaire, relu par le modèle seulement si tout le reste passe.
  const earlierDoubt = checks.some((c) => !c.ok);
  if (earlierDoubt) {
    check('vocabulaire', CHECK_BLOCKED);
  } else {
    let vocabMotif: string | null;
    try {
      const verdict = await deps.reviewText({
        script: stored.script,
        description,
      });
      if (verdict === null) {
        vocabMotif = 'réponse du modèle illisible';
      } else {
        const evaluated = evaluateVerdict(verdict);
        vocabMotif = evaluated.ok ? null : evaluated.motifs.join(' ; ');
      }
    } catch (error) {
      vocabMotif = `contrôle indisponible : ${String(error)}`;
    }
    check('vocabulaire', vocabMotif);
  }

  const approve = checks.every((c) => c.ok);
  return {
    kind: 'decided',
    approve,
    block: {
      date: deps.today,
      approved: approve,
      fingerprint,
      checks,
    },
  };
}

/**
 * Contrôle de l'hémicycle (#799). Une trace absente (rendu d'avant #799) ou
 * illisible reste en doute : il faut refaire le rendu. Un scrutin sans aucun
 * siège est « chiffres seuls » : permis, la mention est écrite dans les notes.
 */
async function checkHemicycle(
  stored: StoredScript,
  raw: unknown | null,
  deps: AutoReviewDeps,
  shortId: string,
): Promise<AutoReviewCheck> {
  const label = 'hémicycle';
  const redo = `refaire le rendu : yarn --cwd packages/shorts render --id ${shortId}`;
  if (raw === null) {
    return {
      label,
      ok: false,
      motif: `trace absente (rendu antérieur à #799 ou interrompu), ${redo}`,
    };
  }
  const trace = parseHemicycleTrace(raw);
  if (!trace) {
    return { label, ok: false, motif: `trace illisible, ${redo}` };
  }
  try {
    const expected = await deps.expectedBallots(
      stored.facts.ballots.map((b) => ({
        ballotId: b.ballotId,
        chamber: b.chamber,
        date: b.date,
      })),
    );
    const verdict = compareHemicycle(trace, expected);
    if (!verdict.ok) {
      return { label, ok: false, motif: verdict.motifs.join(' ; ') };
    }
    return {
      label,
      ok: true,
      motif: verdict.chiffresSeuls ? 'chiffres seuls' : null,
    };
  } catch (error) {
    return {
      label,
      ok: false,
      motif: `contrôle indisponible : ${String(error)}`,
    };
  }
}

export interface AutoReviewReport {
  id: string;
  outcome: 'approved' | 'draft' | 'skipped';
  detail: string;
}

export interface AutoReviewOptions {
  dryRun: boolean;
  max: number;
  outputDir: string;
  today: string;
  reviewText: ReviewModelCall;
}

/** Revue automatique de tous les drafts candidats (au plus `max` relus par exécution). */
export async function runAutoReview(
  db: NeonHttpDatabase,
  options: AutoReviewOptions,
): Promise<AutoReviewReport[]> {
  const rows = await db
    .select({
      id: videoShorts.id,
      status: videoShorts.status,
      script: videoShorts.script,
      voiceover: videoShorts.voiceover,
      videoKey: videoShorts.videoKey,
      thumbnailKey: videoShorts.thumbnailKey,
      notes: videoShorts.notes,
    })
    .from(videoShorts)
    .where(
      and(
        eq(videoShorts.status, 'draft'),
        isNotNull(videoShorts.videoKey),
        isNotNull(videoShorts.voiceover),
      ),
    );

  const deps: AutoReviewDeps = {
    currentFacts: (id) => loadShortFacts(db, id),
    fileExists: async (rel) => {
      try {
        const info = await stat(path.join(options.outputDir, rel));
        return info.isFile() && info.size > 0;
      } catch {
        return false;
      }
    },
    readTrace: async (rel) => {
      try {
        return JSON.parse(
          await readFile(path.join(options.outputDir, rel), 'utf8'),
        ) as unknown;
      } catch {
        return null;
      }
    },
    expectedBallots: (refs) => loadExpectedBallots(db, refs),
    reviewText: options.reviewText,
    today: options.today,
  };

  const reports: AutoReviewReport[] = [];
  let reviewed = 0;
  for (const row of rows) {
    if (reviewed >= options.max) break;
    let outcome: AutoReviewOutcome;
    try {
      outcome = await decideAutoReview(row, deps);
    } catch (error) {
      // Un short mal formé ne bloque pas le lot : il reste draft, motif dans les logs.
      logger.error(
        `short ${row.id} : revue automatique interrompue — ${String(error)}`,
      );
      reports.push({ id: row.id, outcome: 'skipped', detail: String(error) });
      continue;
    }
    if (outcome.kind === 'skip') {
      reports.push({ id: row.id, outcome: 'skipped', detail: outcome.reason });
      continue;
    }
    reviewed++;
    const block = formatAutoReviewBlock(outcome.block);
    const verdict = outcome.approve ? 'approved' : 'draft';
    const detail = outcome.block.checks
      .filter((c) => !c.ok)
      .map((c) => `${c.label} : ${c.motif}`)
      .join(' ; ');
    if (!options.dryRun) {
      await db
        .update(videoShorts)
        .set({
          ...(outcome.approve ? { status: 'approved' } : {}),
          notes: row.notes ? `${row.notes}\n${block}` : block,
          updatedAt: new Date(),
        })
        .where(
          and(eq(videoShorts.id, row.id), eq(videoShorts.status, 'draft')),
        );
    }
    logger.info(
      `short ${row.id} : ${verdict === 'approved' ? 'approuvé automatiquement' : `laissé en brouillon — ${detail}`}${options.dryRun ? ' (dry-run)' : ''}`,
    );
    reports.push({ id: row.id, outcome: verdict, detail });
  }
  return reports;
}
