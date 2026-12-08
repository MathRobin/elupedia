/**
 * Ingestion one-shot des votes des législatures européennes passées (8 :
 * 2014-2019, 9 : 2019-2024) : eurodéputés français de la législature et leur
 * mandat daté, puis scrutins par appel nominal et positions des Français,
 * comme l'étape `eurodeputes-votes` de run-europe.ts.
 *
 * Pourquoi à part : run-europe.ts (DAG hebdomadaire) ne lit que la législature
 * en cours. Une législature close ne change plus : il suffit de l'ingérer une
 * fois (à relancer si le PE republie, ou pour reprendre les séances dont l'API
 * a renvoyé 404, jamais marquées).
 *
 * Étapes, par législature, chacune isolée par runStep :
 * - `eurodeputes-l{N}` : `/meps?parliamentary-term=N` (France), puis le détail
 *   de chacun pour la date de naissance et les dates de mandat ; rattachement
 *   aux fiches existantes par `europarl_id`, sinon nom + date de naissance
 *   exacte (upsertHistoricalMep). Sans cette étape, les votes des sortants
 *   seraient ignorés : seuls les votants qui ont un `europarl_id` sont gardés.
 * - `eurodeputes-votes-l{N}` : séances plénières de la législature (l'API ne
 *   filtre que par année : les séances sont bornées par EUROPARL_LEGISLATURES),
 *   puis upsertEuropeVotes. Les séances déjà marquées sont sautées sans appel.
 *   - législature 9 : décisions de l'API (`/meetings/{id}/decisions`), comme
 *     la législature 10 ;
 *   - législature 8 (RCV_EUROPARL_LEGISLATURES) : l'API ne publie pas les
 *     décisions. Tous les fichiers RCV de la législature sont lus d'abord
 *     (sources/parlement-europeen-rcv.ts), parce que la correspondance entre
 *     leur `MepId` interne et l'identifiant public se décide sur l'ensemble des
 *     fichiers (compute/rcv-mep-mapping.ts) ; son rapport est journalisé, puis
 *     les scrutins sont écrits. Chaque run relit donc les ~230 fichiers
 *     (~115 Mo), y compris ceux des séances déjà marquées.
 *
 * Effets de bord à connaître :
 * - L'étape « votes » écrit un scrutin par décision nominative, pour tous les
 *   votants (le filtre sur les Français ne porte que sur `votes`) : environ
 *   21 000 scrutins pour la législature 9, 10 300 pour la 8. Les jours de
 *   scrutin servent au calcul de l'écart de participation, qui ne regarde que
 *   les mandats couverts par le registre de présence
 *   (EUROPARL_ATTENDANCE_START_DATE).
 * - Les séances de janvier à avril 2024 (fin de la législature 9) sont déjà
 *   en base via run-europe.ts : elles sont sautées.
 *
 * `dryRun` : n'ouvre aucune connexion à la base. Législature 9 : compte les
 * eurodéputés et les séances, sans détail ni décisions. Législature 8 : lit
 * aussi le détail des eurodéputés et tous les fichiers RCV, et journalise le
 * rapport de correspondance (~600 appels). Lancé par main-europe-history.ts.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  EUROPARL_LEGISLATURES,
  HISTORICAL_EUROPARL_LEGISLATURES,
  RCV_EUROPARL_LEGISLATURES,
  fetchFrenchMepsForTerm,
  fetchMepDetail,
} from './sources/parlement-europeen.js';
import {
  fetchPlenarySittings,
  fetchRollcallDecisions,
  type PlenarySitting,
  type RollcallDecision,
  type VotePosition,
} from './sources/parlement-europeen-votes.js';
import {
  fetchRcvXml,
  fetchRcvXmlUrl,
  parseRcvXml,
  type RcvVote,
} from './sources/parlement-europeen-rcv.js';
import {
  buildRcvMepMapping,
  type MepWindow,
  type RcvMepMapping,
  type RcvObservation,
} from './compute/rcv-mep-mapping.js';
import { normalizeName, upsertHistoricalMep } from './upsert/meps.js';
import { upsertEuropeVotes } from './upsert/europe-votes.js';

// Limite documentée de l'API : 500 requêtes / 5 min par endpoint, soit
// 600 ms en moyenne soutenue. Les décisions d'une séance pèsent jusqu'à 6 Mo.
const DEFAULT_RATE_LIMIT_DELAY_MS = 700;

// Le 08/12/2026, `/meps/{id}` a répondu 429 malgré 700 ms entre appels, à la
// suite d'autres parcours dans la même fenêtre de 5 min. Le backoff par
// défaut (10 s puis 20 s) ne suffisait pas : 5 tentatives à partir de 30 s
// (30, 60, 120, 240 s) laissent la fenêtre se vider. Une run one-shot peut
// attendre ; une fiche perdue fausserait la correspondance de la législature.
const HISTORY_RETRY = { maxAttempts: 5, rateLimitBaseDelayMs: 30_000 };

export interface EuropeHistoryOptions {
  /** Législatures à ingérer ; toutes celles de HISTORICAL_EUROPARL_LEGISLATURES par défaut. */
  legislatures?: readonly number[];
  dryRun?: boolean;
  fetchFn?: typeof fetch;
  /** Pause après chaque appel à l'API (0 dans les tests). */
  rateLimitDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  return ms > 0
    ? new Promise((resolve) => setTimeout(resolve, ms))
    : Promise.resolve();
}

/**
 * Séances plénières dont la date tombe dans les bornes de la législature.
 * Pur : sert au tri des séances renvoyées année par année.
 */
export function sittingsInLegislature(
  sittings: readonly PlenarySitting[],
  legislature: number,
): PlenarySitting[] {
  const bounds = EUROPARL_LEGISLATURES[legislature];
  if (!bounds) {
    throw new Error(`Législature européenne inconnue : ${legislature}`);
  }
  return sittings.filter(
    (sitting) =>
      sitting.date >= bounds.start &&
      (bounds.end === null || sitting.date <= bounds.end),
  );
}

/** Années civiles couvertes par une législature close. */
export function legislatureYears(legislature: number): number[] {
  const bounds = EUROPARL_LEGISLATURES[legislature];
  if (!bounds || bounds.end === null) {
    throw new Error(`Législature européenne close inconnue : ${legislature}`);
  }
  const years: number[] = [];
  const first = Number(bounds.start.slice(0, 4));
  const last = Number(bounds.end.slice(0, 4));
  for (let year = first; year <= last; year++) years.push(year);
  return years;
}

/** Clé d'un scrutin RCV (sans le préfixe `europarl-vote-` de upsertEuropeVotes). */
export function rcvDecisionId(
  legislature: number,
  date: string,
  rank: number,
): string {
  return `rcv${legislature}-${date}-${rank}`;
}

/**
 * Convertit les scrutins RCV d'une séance en décisions pour upsertEuropeVotes :
 * seuls les votants dont le MepId est rattaché à un Français sont gardés,
 * sous leur identifiant public. Pur.
 */
export function rcvVotesToDecisions(
  legislature: number,
  votes: readonly RcvVote[],
  byMepId: ReadonlyMap<string, string>,
): RollcallDecision[] {
  return votes.map((vote) => {
    const votersByPersonId = new Map<string, VotePosition>();
    for (const voter of vote.voters) {
      const person = byMepId.get(voter.mepId);
      if (person) votersByPersonId.set(person, voter.position);
    }
    return {
      id: rcvDecisionId(legislature, vote.date, vote.rank),
      date: vote.date,
      title: vote.title,
      votersByPersonId,
    };
  });
}

/** Lignes de journal du rapport de correspondance MepId → identifiant public. */
export function formatRcvMappingReport(mapping: RcvMepMapping): string[] {
  const lines = [
    `  correspondance MepId : ${mapping.byMepId.size} MepId rattachés, ${mapping.unmatched.length} eurodéputé(s) français sans MepId`,
  ];
  for (const link of mapping.partialNameLinks) {
    lines.push(
      `  nom partiel : « ${link.printedName} » (MepId ${link.mepId}) → ${link.europarlId}`,
    );
  }
  for (const reissued of mapping.reissuedMepIds) {
    lines.push(
      `  MepId réattribués : ${reissued.mepIds.join(', ')} → ${reissued.europarlId} (jamais dans un même scrutin)`,
    );
  }
  for (const entry of mapping.ambiguous) {
    lines.push(
      `  ambigu, non rattaché : « ${entry.printedName} » (MepId ${entry.mepId}), candidats ${entry.candidates.join(', ')}`,
    );
  }
  for (const entry of mapping.outOfWindow) {
    lines.push(
      `  hors mandat, non rattaché : « ${entry.printedName} » (MepId ${entry.mepId}) → ${entry.europarlId}, ${entry.firstDate} → ${entry.lastDate}`,
    );
  }
  for (const conflict of mapping.conflicts) {
    lines.push(
      `  conflit, écarté : MepId ${conflict.mepIds.join(', ')} ↔ ${conflict.europarlIds.join(', ')}`,
    );
  }
  for (const mep of mapping.unmatched) {
    lines.push(
      `  sans MepId : ${mep.givenName} ${mep.familyName} (${mep.europarlId})`,
    );
  }
  return lines;
}

/**
 * Lit les fichiers RCV de toutes les séances, puis calcule la correspondance
 * des MepId. Ne garde en mémoire que les votants dont le nom peut être celui
 * d'un Français (~80 par scrutin au lieu de ~750). `null` pour une séance sans
 * document RCV (404).
 */
async function loadRcvLegislature(
  fetchFn: typeof fetch,
  legislature: number,
  sittings: readonly PlenarySitting[],
  windows: readonly MepWindow[],
  delayMs: number,
): Promise<{
  votesBySitting: Map<string, RcvVote[] | null>;
  mapping: RcvMepMapping;
}> {
  const frenchNames = new Set<string>();
  for (const mep of windows) {
    frenchNames.add(normalizeName(mep.familyName));
    frenchNames.add(normalizeName(`${mep.familyName} ${mep.givenName}`));
    for (const part of mep.familyName.split(/[-\s]+/)) {
      if (part) frenchNames.add(normalizeName(part));
    }
  }

  const votesBySitting = new Map<string, RcvVote[] | null>();
  const observations: RcvObservation[] = [];
  for (let i = 0; i < sittings.length; i++) {
    const sitting = sittings[i]!;
    if (i % 20 === 0) {
      logger.info(`  [${i + 1}/${sittings.length}] fichiers RCV...`);
    }
    const url = await withRetry(
      () => fetchRcvXmlUrl(fetchFn, legislature, sitting.date),
      {
        ...HISTORY_RETRY,
        source: `parlement-europeen-rcv-doc-${sitting.date}`,
      },
    );
    await sleep(delayMs);
    if (url === null) {
      votesBySitting.set(sitting.id, null);
      continue;
    }
    const xml = await withRetry(() => fetchRcvXml(fetchFn, url), {
      ...HISTORY_RETRY,
      source: `parlement-europeen-rcv-${sitting.date}`,
    });
    await sleep(delayMs);
    const votes = parseRcvXml(xml, sitting.date).map((vote) => ({
      ...vote,
      voters: vote.voters.filter((voter) =>
        frenchNames.has(normalizeName(voter.printedName)),
      ),
    }));
    for (const vote of votes) {
      for (const voter of vote.voters) {
        observations.push({
          mepId: voter.mepId,
          printedName: voter.printedName,
          date: vote.date,
          voteKey: `${vote.date}-${vote.rank}`,
        });
      }
    }
    votesBySitting.set(sitting.id, votes);
  }

  return {
    votesBySitting,
    mapping: buildRcvMepMapping(observations, windows),
  };
}

export async function runEuropeHistory(
  options: EuropeHistoryOptions = {},
): Promise<StepResult[]> {
  const legislatures = options.legislatures ?? HISTORICAL_EUROPARL_LEGISLATURES;
  const fetchFn = options.fetchFn ?? fetch;
  const delayMs = options.rateLimitDelayMs ?? DEFAULT_RATE_LIMIT_DELAY_MS;
  const invalid = legislatures.filter(
    (legislature) => !HISTORICAL_EUROPARL_LEGISLATURES.includes(legislature),
  );
  if (invalid.length > 0) {
    throw new Error(
      `Législature(s) européenne(s) non prise(s) en charge : ${invalid.join(', ')} (disponibles : ${HISTORICAL_EUROPARL_LEGISLATURES.join(', ')} ; la législature en cours passe par ingest:europe)`,
    );
  }

  const db = options.dryRun ? null : createDb();
  const results: StepResult[] = [];

  for (const legislature of legislatures) {
    logger.info(`=== Parlement européen, législature ${legislature} ===`);
    const usesRcv = RCV_EUROPARL_LEGISLATURES.includes(legislature);
    // Mandats des eurodéputés de la législature, pour la correspondance RCV.
    const state: { windows: MepWindow[] | null } = { windows: null };

    const mepsSource = `eurodeputes-l${legislature}`;
    results.push(
      await runStep(mepsSource, async () => {
        const meps = await withRetry(
          () => fetchFrenchMepsForTerm(fetchFn, legislature),
          {
            ...HISTORY_RETRY,
            source: `parlement-europeen-meps-l${legislature}`,
          },
        );
        await sleep(delayMs);
        logger.info(`  ${meps.length} eurodéputés français`);
        if (!db && !usesRcv) {
          return { source: mepsSource, created: 0, updated: 0, durationMs: 0 };
        }

        const loaded: MepWindow[] = [];
        let created = 0;
        let linked = 0;
        let withoutMandate = 0;
        let errors = 0;
        for (const mep of meps) {
          try {
            const detail = await withRetry(
              () => fetchMepDetail(fetchFn, mep.id, legislature),
              { ...HISTORY_RETRY, source: `parlement-europeen-mep-${mep.id}` },
            );
            await sleep(delayMs);
            const mandate = detail.currentParliamentaryMandate;
            if (!mandate) {
              withoutMandate++;
              continue;
            }
            loaded.push({
              europarlId: mep.id,
              familyName: mep.familyName,
              givenName: mep.givenName,
              start: mandate.startDate,
              end: mandate.endDate,
            });
            if (!db) continue;
            const result = await upsertHistoricalMep(db, {
              mep,
              detail,
              legislature,
            });
            if (result.created) created++;
            else linked++;
          } catch (error) {
            errors++;
            logger.error(
              `  MEP ${mep.id} (${mep.givenName} ${mep.familyName}) : ${error}`,
            );
          }
        }
        if (withoutMandate > 0) {
          logger.warn(
            `  ${withoutMandate} eurodéputé(s) sans mandat publié pour la législature ${legislature} : ignoré(s)`,
          );
        }
        // Correspondance RCV : seulement sur une liste complète.
        if (errors === 0) state.windows = loaded;
        // created = fiches créées, updated = fiches existantes rattachées.
        return {
          source: mepsSource,
          created,
          updated: linked,
          durationMs: 0,
          error: errors > 0 ? `${errors} erreur(s)` : undefined,
        };
      }),
    );

    const votesSource = `eurodeputes-votes-l${legislature}`;
    results.push(
      await runStep(votesSource, async () => {
        const all: PlenarySitting[] = [];
        for (const year of legislatureYears(legislature)) {
          const yearSittings = await withRetry(
            () => fetchPlenarySittings(fetchFn, year),
            { ...HISTORY_RETRY, source: `parlement-europeen-meetings-${year}` },
          );
          all.push(...yearSittings);
          await sleep(delayMs);
        }
        const sittings = sittingsInLegislature(all, legislature);
        logger.info(
          `  ${sittings.length} séances plénières (${sittings[0]?.date ?? '—'} → ${sittings[sittings.length - 1]?.date ?? '—'})`,
        );

        let fetchDecisions: (id: string) => Promise<RollcallDecision[] | null>;
        if (usesRcv) {
          const windows = state.windows;
          if (!windows) {
            throw new Error(
              `eurodéputés de la législature ${legislature} non chargés en entier : correspondance RCV impossible`,
            );
          }
          const { votesBySitting, mapping } = await loadRcvLegislature(
            fetchFn,
            legislature,
            sittings,
            windows,
            delayMs,
          );
          const withRcv = [...votesBySitting.values()].filter(Boolean).length;
          logger.info(
            `  ${withRcv} séances avec fichier RCV, ${[...votesBySitting.values()].reduce((n, votes) => n + (votes?.length ?? 0), 0)} scrutins nominatifs`,
          );
          for (const line of formatRcvMappingReport(mapping)) logger.info(line);
          fetchDecisions = async (id) => {
            const votes = votesBySitting.get(id);
            return votes
              ? rcvVotesToDecisions(legislature, votes, mapping.byMepId)
              : null;
          };
        } else {
          fetchDecisions = async (id) => {
            const decisions = await withRetry(
              () => fetchRollcallDecisions(fetchFn, id),
              {
                ...HISTORY_RETRY,
                source: `parlement-europeen-decisions-${id}`,
              },
            );
            await sleep(delayMs);
            return decisions;
          };
        }

        if (!db) {
          return { source: votesSource, created: 0, updated: 0, durationMs: 0 };
        }
        const upsert = await upsertEuropeVotes(db, sittings, fetchDecisions);
        if (upsert.sittingsNotPublished > 0) {
          logger.warn(
            `  ${upsert.sittingsNotPublished} séance(s) sans décisions publiées (404) : non marquées, redemandées au prochain run`,
          );
        }
        // created = scrutins, updated = votes individuels.
        return {
          source: votesSource,
          created: upsert.ballots,
          updated: upsert.votes,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary(
    options.dryRun
      ? 'Votes PE historiques (dry-run, rien écrit)'
      : 'Votes PE historiques',
    results,
    logger,
  );
  return results;
}
