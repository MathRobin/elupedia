/**
 * Places des sénateurs dans l'hémicycle du Sénat (#511, lot 2a, PR 2).
 *
 * Source : `https://www.senat.fr/api-senat/senateurs.json`, un tableau de
 * 348 sénateurs. On lit `matricule` (clé de jointure avec `officials.senat_id`)
 * et `siege` (1 à 348). Licence et base légale validées par Mathieu le 2026-12-18
 * (voir docs/DATA-LICENSES.md, docs/DOMAINS.md).
 *
 * Limite : `siege` n'est pas vérifié contre un plan officiel. Il diverge
 * d'environ 40 % des `siege` portés par les JSON de scrutins
 * (sources/senat-scrutins.ts), écart relevé en 2025, non expliqué ; cause
 * probable (non établie) : place actuelle ici, place du jour du vote là-bas.
 * Ces derniers ne sont jamais lus ici. Depuis #797, la table alimentée par ce
 * fichier n'est plus lue par le site ni par les vidéos.
 *
 * Validation (fonction pure `parseSenateSeats`) :
 * - entrée sans `matricule` texte ou sans `siege` entier : rejetée ;
 * - `siege` hors 1..348 : rejeté ;
 * - deux entrées avec le même `siege` ou le même `matricule` : toutes rejetées
 *   (on ne tranche pas entre elles) ;
 * - une entrée rejetée n'a pas de place : la fiche perd la sienne si elle en
 *   avait une (jamais de place déduite).
 *
 * Appelé par run-senat-seats.ts. Lève une erreur si la réponse n'est pas un
 * tableau de taille plausible (garde-fou : une réponse vide ou tronquée ne
 * doit pas vider toute la table).
 */
import { logger } from '../logger.js';

export const SENATEURS_JSON_URL =
  'https://www.senat.fr/api-senat/senateurs.json';

/** Nombre de sièges de l'hémicycle du Sénat (ne pas le confondre avec le nombre de sénateurs : 348). */
export const SEAT_MIN = 1;
export const SEAT_MAX = 348;

/** En dessous, la réponse est considérée comme tronquée : erreur à la lecture, rien n'est écrit. */
export const MIN_VALID_ENTRIES = 300;

/** Délai maximal de la requête HTTP (ms). */
export const FETCH_TIMEOUT_MS = 30_000;

export interface SenatSeatEntry {
  matricule: string;
  seat: number;
}

export interface RejectedSenatSeat {
  matricule: string | null;
  siege: unknown;
  reason: string;
}

export interface ParsedSenatSeats {
  entries: SenatSeatEntry[];
  rejected: RejectedSenatSeat[];
  /** Nombre total d'entrées du fichier source. */
  total: number;
}

/** Valide un tableau de sénateurs brut. Pure, sans effet de bord. */
export function parseSenateSeats(payload: unknown): ParsedSenatSeats {
  if (!Array.isArray(payload)) {
    throw new Error("senateurs.json : la réponse n'est pas un tableau");
  }

  const candidates: { matricule: string; seat: number }[] = [];
  const rejected: RejectedSenatSeat[] = [];

  for (const item of payload as Record<string, unknown>[]) {
    const matricule =
      typeof item?.matricule === 'string' && item.matricule.trim() !== ''
        ? item.matricule.trim()
        : null;
    const siege = item?.siege;
    if (matricule === null) {
      rejected.push({ matricule: null, siege, reason: 'matricule absent' });
      continue;
    }
    if (typeof siege !== 'number' || !Number.isInteger(siege)) {
      rejected.push({ matricule, siege, reason: 'siège absent ou non entier' });
      continue;
    }
    if (siege < SEAT_MIN || siege > SEAT_MAX) {
      rejected.push({
        matricule,
        siege,
        reason: `siège hors ${SEAT_MIN}..${SEAT_MAX}`,
      });
      continue;
    }
    candidates.push({ matricule, seat: siege });
  }

  const countBy = (key: 'matricule' | 'seat') => {
    const counts = new Map<string | number, number>();
    for (const c of candidates) {
      counts.set(c[key], (counts.get(c[key]) ?? 0) + 1);
    }
    return counts;
  };
  const matriculeCounts = countBy('matricule');
  const seatCounts = countBy('seat');

  const entries: SenatSeatEntry[] = [];
  for (const c of candidates) {
    if ((matriculeCounts.get(c.matricule) ?? 0) > 1) {
      rejected.push({
        matricule: c.matricule,
        siege: c.seat,
        reason: 'matricule en double',
      });
    } else if ((seatCounts.get(c.seat) ?? 0) > 1) {
      rejected.push({
        matricule: c.matricule,
        siege: c.seat,
        reason: `siège ${c.seat} en double`,
      });
    } else {
      entries.push(c);
    }
  }

  return { entries, rejected, total: payload.length };
}

/**
 * Télécharge senateurs.json et le valide. Lève une erreur si HTTP non 2xx ou
 * si moins de MIN_VALID_ENTRIES entrées sont valides, ou si la requête dépasse
 * FETCH_TIMEOUT_MS. Le garde-fou sur l'effet en base est dans upsert/senat-seats.ts.
 */
export async function fetchSenateSeats(
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<ParsedSenatSeats> {
  const res = await fetchFn(SENATEURS_JSON_URL, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`senateurs.json : HTTP ${res.status}`);
  }
  const parsed = parseSenateSeats(await res.json());
  logger.info(
    `senateurs.json : ${parsed.total} entrées, ${parsed.entries.length} places valides, ${parsed.rejected.length} rejetées`,
  );
  if (parsed.entries.length < MIN_VALID_ENTRIES) {
    throw new Error(
      `senateurs.json : seulement ${parsed.entries.length} places valides (minimum ${MIN_VALID_ENTRIES}), abandon sans écriture`,
    );
  }
  return parsed;
}
