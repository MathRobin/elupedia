/**
 * Requalification one-shot de 10 mandats corrigés « information fausse » en
 * « mission validée » (#535), à partir des décrets JORF (article LO 144 du code
 * électoral : députés chargés d'une mission temporaire par décret).
 *
 * Contexte : avant #522, ces 10 mandats `ministre` ont été marqués
 * `information_fausse` (`mandate_corrections`, `mandates.erroneous`) alors que la
 * mission existe. La décision est remplacée par `mission_validee`, la source
 * est le décret, le mandat devient `charge_de_mission`. `previous_type` (`ministre`)
 * et `decided_by` restent ceux de la décision d'origine ; une note de traçabilité
 * est ajoutée. `mandates.start_date` n'est jamais modifiée (deux dates à vérifier
 * à part : Gernigon, Naegelen).
 *
 * Table `MISSION_VALIDEE_DECREES` : les 10 ids de correction, les élus (contrôle
 * de l'an_id et de la date de début en base) et les décrets. Saisie par Mathieu
 * (commentaire du ticket #535) ; seul le décret Guedj a été relu sur Légifrance.
 *
 * Par entrée, `classifyDecree` renvoie :
 * - `pending` : état attendu avant (`information_fausse`, `source_url` NULL,
 *   mandat `ministre` erroné) → à écrire ;
 * - `done` : état attendu après (`mission_validee`, URL du décret, mandat
 *   `charge_de_mission` non erroné) → déjà appliqué, ignoré (idempotence) ;
 * - `unexpected` : tout autre état, ou identité (an_id, début) qui ne correspond
 *   pas → le run refuse d'écrire.
 *
 * `applyMissionValideeDecree` et `restoreMissionValideeDecree` écrivent la
 * correction et le mandat dans une seule instruction SQL (CTE). Les gardes sur
 * l'état attendu sont dans les `where`. Si l'une des deux mises à jour ne touche
 * pas exactement une ligne, une division par zéro annule toute l'instruction :
 * le lot ne s'écrit jamais à moitié. `buildRestoreUpdate` rétablit l'état d'une
 * sauvegarde (`--restore`).
 *
 * R4 : la clé unique `mandates_official_type_start_idx` (élu, type, début)
 * interdirait le passage à `charge_de_mission` si l'élu en a déjà un à la même
 * date. `classifyDecree` refuse ce cas avant écriture (`collision`).
 *
 * Autres fonctions exportées : `explainPairedUpdateError` (traduit l'erreur de la
 * garde SQL, division par zéro, et de la collision, clé unique, en message clair)
 * et `countUnsourcedInformationFausse` (contrôle global, lecture seule).
 *
 * Appelé par run-mission-validee-decrees.ts. Testé dans
 * mission-validee-decrees.test.ts (pures : table, URL, classification, builders,
 * traduction d'erreur). Le contrôle global et les écritures SQL ne sont testés
 * qu'en base (dev), pas en unitaire.
 *
 * Pièges :
 * - L'URL de chaque décret suit le format
 *   `https://www.legifrance.gouv.fr/jorf/id/JORFTEXT` + 12 chiffres.
 * - Les 10 contrôles d'identité (an_id, début) échouent avant toute écriture si la
 *   base de la cible ne correspond pas à la table (autre base, autre date).
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { mandateCorrections, mandates, officials } from '@elupedia/shared';

/** Type publié par la source avant correction : seul type visé. */
export const SOURCE_MANDATE_TYPE = 'ministre';
/** Type Elupedia d'un chargé de mission. */
export const CHARGE_DE_MISSION = 'charge_de_mission';
/** Préfixe des liens de décret (Légifrance, JORF). */
export const DECREE_URL_PREFIX = 'https://www.legifrance.gouv.fr/jorf/id/';
/** Format d'un lien de décret : http(s), legifrance.gouv.fr/jorf/id/JORFTEXT + 12 chiffres. */
export const DECREE_URL_PATTERN =
  /^https?:\/\/(www\.)?legifrance\.gouv\.fr\/jorf\/id\/JORFTEXT\d{12}$/;

export interface DecreeEntry {
  /** Id de la ligne `mandate_corrections` (décision à requalifier). */
  correctionId: string;
  /** Nom de l'élu, pour les journaux. */
  name: string;
  /** Identifiant AN de l'élu (contrôle d'identité). */
  anId: string;
  /** Date de début du mandat en base (contrôle, jamais modifiée). */
  startDate: string;
  /** Identifiant JORFTEXT du décret. */
  jorfId: string;
}

/** Les 10 corrections du ticket #535 (ids et décrets fournis par Mathieu). */
export const MISSION_VALIDEE_DECREES: readonly DecreeEntry[] = [
  {
    correctionId: '14bd6fde-504a-4e77-aac0-4dfc8431c9e8',
    name: 'Jérôme Guedj',
    anId: 'PA1567',
    startDate: '2026-07-07',
    jorfId: 'JORFTEXT000054395529',
  },
  {
    correctionId: '18ac324b-7a04-4fc4-a2ed-3171b54eb940',
    name: 'Vincent Ledoux',
    anId: 'PA712014',
    startDate: '2026-09-16',
    jorfId: 'JORFTEXT000054855429',
  },
  {
    correctionId: '04ce720e-99e7-495d-8ef2-57cfa08a1477',
    name: 'Sabine Thillaye',
    anId: 'PA719822',
    startDate: '2026-12-09',
    jorfId: 'JORFTEXT000055223148',
  },
  {
    correctionId: '77adfa22-e012-4dff-8047-ec066d9371e7',
    name: 'Aurélien Pradié',
    anId: 'PA720100',
    startDate: '2026-10-27',
    jorfId: 'JORFTEXT000055020791',
  },
  {
    correctionId: '897837ae-5d57-423e-be5b-e284eabd94c4',
    name: 'Belkhir Belhaddad',
    anId: 'PA720362',
    startDate: '2026-10-01',
    jorfId: 'JORFTEXT000054938870',
  },
  {
    correctionId: '796c93ec-fcac-4c6b-b5f9-d1d36048b389',
    name: 'Frédéric Petit',
    anId: 'PA721182',
    startDate: '2026-10-02',
    jorfId: 'JORFTEXT000054945729',
  },
  {
    correctionId: '14a8d6ad-5929-4b6e-aa2d-26763c9a34e8',
    name: 'Christophe Naegelen',
    anId: 'PA721486',
    startDate: '2026-09-08',
    jorfId: 'JORFTEXT000054782615',
  },
  {
    correctionId: 'd04ac0ed-3a89-4fad-bb1a-b165f5030c1b',
    name: 'François Gernigon',
    anId: 'PA794234',
    startDate: '2026-11-05',
    jorfId: 'JORFTEXT000055058309',
  },
  {
    correctionId: '2d10dc77-e25c-4e06-badb-c9a50d2c30bc',
    name: 'Anthony Brosse',
    anId: 'PA794330',
    startDate: '2026-08-18',
    jorfId: 'JORFTEXT000054695840',
  },
  {
    correctionId: '6c72dde6-c2bf-4fc7-9899-2127f2118f21',
    name: 'Joséphine Missoffe',
    anId: 'PA795962',
    startDate: '2026-09-11',
    jorfId: 'JORFTEXT000054834011',
  },
];

/** Lien source d'une entrée : préfixe Légifrance + identifiant JORFTEXT. */
export function decreeUrl(jorfId: string): string {
  return `${DECREE_URL_PREFIX}${jorfId}`;
}

/** État d'une correction et de son mandat, tel que lu en base. */
export interface DecreeState {
  correctionId: string;
  mandateId: string;
  decision: string;
  previousType: string;
  sourceUrl: string | null;
  note: string | null;
  mandateType: string;
  mandateStartDate: string;
  mandateErroneous: boolean;
  anId: string | null;
  /** Vrai si l'élu a déjà un autre `charge_de_mission` à la même date de début. */
  collision: boolean;
}

export type DecreeVerdict = 'pending' | 'done' | 'unexpected';

export interface DecreeClassification {
  verdict: DecreeVerdict;
  /** Motifs (vides pour `pending` et `done`). */
  reasons: string[];
}

/**
 * Classe une entrée au regard de son état en base. `state` absent : la ligne
 * de correction n'existe pas dans la base visée.
 */
export function classifyDecree(
  entry: DecreeEntry,
  state: DecreeState | undefined,
): DecreeClassification {
  if (!state) {
    return {
      verdict: 'unexpected',
      reasons: ['ligne de correction introuvable dans la base visée'],
    };
  }
  const reasons: string[] = [];
  if (state.anId !== entry.anId) {
    reasons.push(`an_id ${state.anId ?? 'absent'} au lieu de ${entry.anId}`);
  }
  if (state.mandateStartDate !== entry.startDate) {
    reasons.push(
      `début ${state.mandateStartDate} au lieu de ${entry.startDate}`,
    );
  }
  if (state.previousType !== SOURCE_MANDATE_TYPE) {
    reasons.push(
      `previous_type ${state.previousType} au lieu de ${SOURCE_MANDATE_TYPE}`,
    );
  }
  if (reasons.length > 0) return { verdict: 'unexpected', reasons };
  if (state.collision) {
    return {
      verdict: 'unexpected',
      reasons: [
        `collision : un autre mandat ${CHARGE_DE_MISSION} existe déjà pour cet élu à la date ${state.mandateStartDate} (clé unique mandates_official_type_start_idx)`,
      ],
    };
  }

  const isBefore =
    state.decision === 'information_fausse' &&
    state.sourceUrl === null &&
    state.mandateErroneous &&
    state.mandateType === SOURCE_MANDATE_TYPE;
  if (isBefore) return { verdict: 'pending', reasons: [] };

  const isAfter =
    state.decision === 'mission_validee' &&
    state.sourceUrl === decreeUrl(entry.jorfId) &&
    !state.mandateErroneous &&
    state.mandateType === CHARGE_DE_MISSION;
  if (isAfter) return { verdict: 'done', reasons: [] };

  return {
    verdict: 'unexpected',
    reasons: [
      `état inattendu : décision ${state.decision}, source_url ${state.sourceUrl ?? 'NULL'}, type ${state.mandateType}, erroné ${state.mandateErroneous}`,
    ],
  };
}

/** Note de traçabilité ajoutée à la note existante (une seule fois). */
export function traceNote(
  existing: string | null,
  entry: DecreeEntry,
  date: string,
): string {
  const trace = `Requalification #535 (${date}) : la mission existe, décret ${entry.jorfId} (LO 144 du code électoral) ; mandat passé de « ministre » à « charge_de_mission », previous_type conservé.`;
  if (existing?.includes(`Requalification #535`)) return existing;
  return [existing?.trim(), trace].filter(Boolean).join(' ');
}

/** Valeurs écrites par la requalification, à partir de l'état lu. */
export function buildMissionValideeUpdate(
  entry: DecreeEntry,
  state: DecreeState,
  now: Date,
): {
  correction: { decision: string; sourceUrl: string; note: string };
  mandate: { type: string; erroneous: boolean; updatedAt: Date };
} {
  return {
    correction: {
      decision: 'mission_validee',
      sourceUrl: decreeUrl(entry.jorfId),
      note: traceNote(state.note, entry, now.toISOString().slice(0, 10)),
    },
    mandate: {
      type: CHARGE_DE_MISSION,
      erroneous: false,
      updatedAt: now,
    },
  };
}

/** Valeurs à rétablir pour revenir à l'état d'une sauvegarde. */
export function buildRestoreUpdate(
  state: DecreeState,
  now: Date,
): {
  correction: {
    decision: string;
    sourceUrl: string | null;
    note: string | null;
  };
  mandate: { type: string; erroneous: boolean; updatedAt: Date };
} {
  return {
    correction: {
      decision: state.decision,
      sourceUrl: state.sourceUrl,
      note: state.note,
    },
    mandate: {
      type: state.mandateType,
      erroneous: state.mandateErroneous,
      updatedAt: now,
    },
  };
}

/** Lit l'état des corrections données (une requête, jointure mandat et élu). */
export async function loadDecreeStates(
  db: NeonHttpDatabase,
  correctionIds: string[],
): Promise<DecreeState[]> {
  return db
    .select({
      correctionId: mandateCorrections.id,
      mandateId: mandateCorrections.mandateId,
      decision: mandateCorrections.decision,
      previousType: mandateCorrections.previousType,
      sourceUrl: mandateCorrections.sourceUrl,
      note: mandateCorrections.note,
      mandateType: mandates.type,
      mandateStartDate: mandates.startDate,
      mandateErroneous: mandates.erroneous,
      anId: officials.anId,
      collision: sql<boolean>`exists (select 1 from ${mandates} as m2 where m2.official_id = ${mandates.officialId} and m2.type = ${CHARGE_DE_MISSION} and m2.start_date = ${mandates.startDate} and m2.id <> ${mandates.id})`,
    })
    .from(mandateCorrections)
    .innerJoin(mandates, eq(mandates.id, mandateCorrections.mandateId))
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .where(inArray(mandateCorrections.id, correctionIds));
}

/**
 * Écrit la requalification d'une entrée (décision et mandat, dans un même batch).
 * Les gardes de `where` ne laissent passer que l'état « pending » ; une
 * entrée qui n'est plus en cet état n'est pas écrite (l'appelant relit avant).
 */
export async function applyMissionValideeDecree(
  db: NeonHttpDatabase,
  entry: DecreeEntry,
  state: DecreeState,
  now: Date,
): Promise<void> {
  const update = buildMissionValideeUpdate(entry, state, now);
  await runPairedUpdate(db, {
    correctionId: state.correctionId,
    mandateId: state.mandateId,
    correctionSet: update.correction,
    mandateSet: update.mandate,
    correctionGuard: sql`decision = 'information_fausse' and source_url is null`,
    mandateGuard: sql`erroneous = true and type = ${SOURCE_MANDATE_TYPE}`,
    now,
  });
}

/**
 * Met à jour une correction et son mandat dans une seule instruction SQL.
 * Chaque `update` doit toucher exactement une ligne ; sinon `1 / 0` fait échouer
 * l'instruction entière, qui est annulée (rien n'est écrit). Sans cela, un
 * écart de garde sur l'une des deux tables laisserait l'autre écrite.
 */
async function runPairedUpdate(
  db: NeonHttpDatabase,
  args: {
    correctionId: string;
    mandateId: string;
    correctionSet: {
      decision: string;
      sourceUrl: string | null;
      note: string | null;
    };
    mandateSet: { type: string; erroneous: boolean; updatedAt: Date };
    correctionGuard: ReturnType<typeof sql>;
    mandateGuard: ReturnType<typeof sql>;
    now: Date;
  },
): Promise<void> {
  try {
    await db.execute(sql`
      with c as (
        update mandate_corrections
        set decision = ${args.correctionSet.decision},
            source_url = ${args.correctionSet.sourceUrl},
            note = ${args.correctionSet.note}
        where id = ${args.correctionId} and ${args.correctionGuard}
        returning mandate_id
      ), m as (
        update mandates
        set type = ${args.mandateSet.type},
            erroneous = ${args.mandateSet.erroneous},
            updated_at = ${args.mandateSet.updatedAt.toISOString()}
        where id = ${args.mandateId}
          and id in (select mandate_id from c)
          and ${args.mandateGuard}
        returning id
      )
      select 1 / (case when (select count(*) from c) = 1 and (select count(*) from m) = 1 then 1 else 0 end) as ok
    `);
  } catch (error) {
    throw explainPairedUpdateError(error, args.correctionId, args.mandateId);
  }
}

/** Texte d'une erreur, causes incluses (drizzle enveloppe l'erreur Postgres). */
function errorText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = (current as { cause?: unknown }).cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.join(' | ');
}

/**
 * Traduit l'erreur d'une écriture de requalification en message clair. La
 * division par zéro vient de la garde de `runPairedUpdate` (ligne absente ou
 * changée depuis la lecture) ; la clé unique vient d'une collision de mandat.
 * Toute autre erreur est renvoyée telle quelle. L'instruction est annulée dans
 * tous les cas.
 */
export function explainPairedUpdateError(
  error: unknown,
  correctionId: string,
  mandateId: string,
): Error {
  const text = errorText(error);
  if (/division by zero/i.test(text)) {
    return new Error(
      `garde : la correction ${correctionId} ou le mandat ${mandateId} ne correspond plus à l'état attendu (ligne absente, modifiée depuis la lecture, ou plusieurs lignes). Instruction annulée, rien n'est écrit pour cette entrée.`,
    );
  }
  if (/mandates_official_type_start_idx|duplicate key/i.test(text)) {
    return new Error(
      `collision : un mandat ${CHARGE_DE_MISSION} existe déjà pour cet élu à la même date (mandat ${mandateId}). Instruction annulée, rien n'est écrit pour cette entrée.`,
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Contrôle global : nombre de lignes `information_fausse` sans `source_url` sur
 * toute la table (pas seulement les 10 de #535). Attendu : 0 après `apply`.
 * Équivalent SQL : select count(*) from mandate_corrections where decision =
 * 'information_fausse' and source_url is null;
 */
export async function countUnsourcedInformationFausse(
  db: NeonHttpDatabase,
): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mandateCorrections)
    .where(
      and(
        eq(mandateCorrections.decision, 'information_fausse'),
        isNull(mandateCorrections.sourceUrl),
      ),
    );
  return rows[0]?.n ?? 0;
}

/**
 * Rétablit l'état d'une sauvegarde pour une entrée requalifiée (`done`).
 * Gardes sur l'état « done » : rien n'est écrit si la ligne a changé entre-temps.
 */
export async function restoreMissionValideeDecree(
  db: NeonHttpDatabase,
  entry: DecreeEntry,
  before: DecreeState,
  now: Date,
): Promise<void> {
  const update = buildRestoreUpdate(before, now);
  await runPairedUpdate(db, {
    correctionId: before.correctionId,
    mandateId: before.mandateId,
    correctionSet: update.correction,
    mandateSet: update.mandate,
    correctionGuard: sql`decision = 'mission_validee' and source_url = ${decreeUrl(entry.jorfId)}`,
    mandateGuard: sql`type = ${CHARGE_DE_MISSION} and erroneous = false`,
    now,
  });
}
