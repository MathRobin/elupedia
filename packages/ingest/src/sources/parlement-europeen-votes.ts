/**
 * Votes nominatifs en séance plénière du Parlement européen.
 *
 * Source : API v2 `data.europarl.europa.eu` (JSON-LD) :
 * - `/meetings?year=AAAA` : les séances plénières d'une année ;
 * - `/meetings/{id}/decisions` : les décisions (votes) d'une séance, avec
 *   pour chaque vote nominatif les listes `had_voter_for / _against /
 *   _abstention` (URIs `person/{id}`).
 * Les réponses sont validées par des schémas Zod locaux.
 *
 * Extrait : les séances (`PlenarySitting`) puis, par séance, les décisions à
 * vote nominatif (`RollcallDecision`) avec la position de chaque votant.
 *
 * Pièges :
 * - Seuls les votes électroniques nominatifs ont des positions
 *   individuelles ; les autres méthodes sont filtrées.
 * - Une séance sans vote renvoie 404 sur /decisions, mais l'API renvoie aussi
 *   des 404 TRANSITOIRES sous charge (30 séances avec votes sur 400, constaté
 *   le 08/12/2026 en parcourant les législatures 9 et 10 ; toutes répondaient
 *   200 une fois réinterrogées). Un 404 est donc rendu comme `null`
 *   (« non publié pour l'instant »), jamais comme une séance vide : l'appelant
 *   ne doit pas marquer la séance comme traitée.
 * - Les absents ne figurent nulle part (pas de position « absent »).
 * - Ordre des paramètres : `fetchFn` d'abord, puis l'identifiant.
 *
 * Appelé par run-europe.ts via upsert/europe-votes.ts.
 */
import { z } from 'zod/v4';

const API_BASE = 'https://data.europarl.europa.eu/api/v2';

/** Seule méthode de vote publiant les positions individuelles. */
const ROLLCALL_METHOD = 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL';
const UNTITLED_LABEL = '(sans titre)';

/**
 * Vrai si la décision est un scrutin nominatif. `decision_method` est une
 * chaîne, ou un tableau quand l'API cite plusieurs méthodes (ex. scrutin
 * électronique nominatif + vote électronique, séance MTG-PL-2026-11-23).
 */
function isRollcallMethod(method: string | string[] | undefined): boolean {
  if (method === undefined) return false;
  const methods = Array.isArray(method) ? method : [method];
  return methods.includes(ROLLCALL_METHOD);
}

function jsonLdUrl(path: string): string {
  return `${API_BASE}${path}${path.includes('?') ? '&' : '?'}format=application%2Fld%2Bjson`;
}

// La date d'une séance est publiée sous deux formes : `activity_date`
// ("2021-01-18") pour les séances depuis 2020, `eli-dl:activity_date`
// ({ "@value": "2019-01-14T00:00:00+01:00" }) pour celles de 2019 et avant
// (relevé le 08/12/2026). Les 10 premiers caractères donnent la date locale.
const MeetingSchema = z
  .object({
    activity_id: z.string(),
    activity_date: z.string().optional(),
    'eli-dl:activity_date': z.object({ '@value': z.string() }).optional(),
  })
  .transform((meeting, ctx) => {
    const raw =
      meeting.activity_date ?? meeting['eli-dl:activity_date']?.['@value'];
    if (!raw) {
      ctx.addIssue({
        code: 'custom',
        message: `séance ${meeting.activity_id} sans date`,
      });
      return z.NEVER;
    }
    return {
      activity_id: meeting.activity_id,
      activity_date: raw.slice(0, 10),
    };
  });

const MeetingListSchema = z.object({ data: z.array(MeetingSchema) });

export interface PlenarySitting {
  id: string;
  date: string;
}

/**
 * Séances plénières pour une année donnée. L'API ne permet pas de filtrer par
 * date de début de législature : le tri par législature se fait en amont, en
 * ne demandant que les années couvertes par la législature en cours.
 * Lève sur erreur HTTP.
 */
export async function fetchPlenarySittings(
  fetchFn: typeof fetch = fetch,
  year: number,
): Promise<PlenarySitting[]> {
  const response = await fetchFn(jsonLdUrl(`/meetings?year=${year}`));
  if (!response.ok) {
    throw new Error(
      `Parlement européen /meetings?year=${year} error: ${response.status}`,
    );
  }
  const json = await response.json();
  const parsed = MeetingListSchema.parse(json);
  return parsed.data.map((meeting) => ({
    id: meeting.activity_id,
    date: meeting.activity_date,
  }));
}

/** Libellé par code langue (fr, en, mul…). */
const LabelSchema = z.record(z.string(), z.string()).optional();

const DecisionSchema = z.object({
  activity_id: z.string(),
  activity_date: z.string(),
  activity_label: LabelSchema,
  decision_method: z.union([z.string(), z.array(z.string())]).optional(),
  // L'API publie les votes « pour » sous `had_voter_favor` (vérifié sur
  // MTG-PL-2025-03-31) ; `had_voter_for` est gardé en repli.
  had_voter_favor: z.array(z.string()).optional(),
  had_voter_for: z.array(z.string()).optional(),
  had_voter_against: z.array(z.string()).optional(),
  had_voter_abstention: z.array(z.string()).optional(),
});

const DecisionListSchema = z.object({ data: z.array(DecisionSchema) });

export type VotePosition = 'for' | 'against' | 'abstain';

export interface RollcallDecision {
  id: string;
  date: string;
  title: string;
  /** person/{id} -> position, uniquement pour les votants du scrutin nominatif (pas d'"absent" : cf. limite documentée dans le ticket M24T4). */
  votersByPersonId: Map<string, VotePosition>;
}

function personIdFromUri(uri: string): string {
  return uri.replace(/^person\//, '');
}

/** Libellé français, sinon anglais, sinon multilingue, sinon le premier. */
function pickLabel(label: Record<string, string> | undefined): string {
  if (!label) return UNTITLED_LABEL;
  return (
    label.fr ??
    label.en ??
    label.mul ??
    Object.values(label)[0] ??
    UNTITLED_LABEL
  );
}

/**
 * Ne garde que les décisions à vote nominatif (VOTE_ELECTRONIC_ROLLCALL) :
 * les autres méthodes de vote (main levée...) ne publient qu'un résultat
 * agrégé, sans position individuelle exploitable (cf. investigation M24T4).
 * Renvoie null sur 404 : séance sans vote OU 404 transitoire de l'API, les
 * deux sont indiscernables (voir l'en-tête). Lève sur les autres erreurs HTTP.
 */
export async function fetchRollcallDecisions(
  fetchFn: typeof fetch = fetch,
  sittingId: string,
): Promise<RollcallDecision[] | null> {
  const response = await fetchFn(jsonLdUrl(`/meetings/${sittingId}/decisions`));
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(
      `Parlement européen /meetings/${sittingId}/decisions error: ${response.status}`,
    );
  }
  const json = await response.json();
  const parsed = DecisionListSchema.parse(json);

  return parsed.data
    .filter((decision) => isRollcallMethod(decision.decision_method))
    .map((decision) => {
      const votersByPersonId = new Map<string, VotePosition>();
      for (const uri of [
        ...(decision.had_voter_favor ?? []),
        ...(decision.had_voter_for ?? []),
      ]) {
        votersByPersonId.set(personIdFromUri(uri), 'for');
      }
      for (const uri of decision.had_voter_against ?? []) {
        votersByPersonId.set(personIdFromUri(uri), 'against');
      }
      for (const uri of decision.had_voter_abstention ?? []) {
        votersByPersonId.set(personIdFromUri(uri), 'abstain');
      }
      return {
        id: decision.activity_id,
        date: decision.activity_date,
        title: pickLabel(decision.activity_label),
        votersByPersonId,
      };
    });
}
