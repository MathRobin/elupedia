/**
 * Rapprochement d'un mandat publié par une source (AN) avec les mandats déjà
 * en base pour le même élu. Fonction pure, testée sans base.
 *
 * Règles, dans l'ordre :
 * 1. Même type et même date de début → c'est ce mandat. Si la source le dit
 *    encore « en cours » alors qu'il est clos en base et qu'un autre mandat du
 *    même type est en cours, la source est en retard sur un renouvellement
 *    (ex. sénatoriales 2026 : l'AN republie le mandat 2023 comme actif alors
 *    que le Sénat l'a clos et a créé celui de 2026) : on garde la clôture.
 *    Sans cette règle, l'ancien code prenait « le mandat en cours » (celui de
 *    2026) et lui remettait la date de début de 2023 — collision sur l'index
 *    unique (official, type, start_date).
 * 1 bis (#759, sénateurs) : mandat clos, même fin, début à
 *    SENATE_START_TOLERANCE_DAYS jours près : c'est le même mandat publié par
 *    l'autre source. Rapprochement « tolerant » : l'appelant ne réécrit pas la
 *    date de début.
 * 2. Sinon, si la source dit « en cours » : le mandat en cours du même type,
 *    s'il existe (les deux sources AN et Sénat peuvent publier des dates de
 *    début légèrement différentes pour un même mandat en cours).
 * 3. Sinon : aucun, à insérer.
 *
 * Fonctions voisines : `isEmptyRange` (fin ≤ début, jamais écrit, #759),
 * `isClosureAfterStart` (clôture d'un prédécesseur, #759) et
 * `endDateAfterDeath` (mandat d'un élu décédé : pas de clôture automatique, #779).
 */

export interface ExistingMandate {
  id: string;
  type: string;
  startDate: string;
  endDate: string | null;
  department: string | null;
  /** Portefeuille (mandats gouvernementaux) ou circonscription ; facultatif, pour les propositions. */
  district?: string | null;
}

export interface SourceMandate {
  type: string;
  mandat_debut: string;
  mandat_fin?: string;
}

export interface MandateMatch {
  target: ExistingMandate | null;
  /** Date de fin à écrire (null = en cours). */
  endDate: string | null;
  /**
   * Vrai quand le rapprochement est un « même mandat à quelques jours près »
   * (règle 1 bis, sénateurs) : l'appelant ne réécrit pas la date de début,
   * pour ne pas se disputer avec l'autre source.
   */
  tolerant?: boolean;
}

/**
 * Écart maximal entre deux dates de début pour un même mandat sénatorial
 * publié par l'AN et par le Sénat (#759). Constat du 01/01/2027 : 1 à 8 jours
 * d'écart, en général 1 à 3 jours (1er octobre côté AN, date réelle côté Sénat).
 */
export const SENATE_START_TOLERANCE_DAYS = 10;

/** Nombre de jours entre deux dates ISO (AAAA-MM-JJ), signé : b - a. */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );
}

/**
 * Mandat sénatorial déjà en base, décrit par la même fin et une date de début
 * à moins de SENATE_START_TOLERANCE_DAYS jours : c'est le même mandat publié
 * par l'autre source (#759). Fonction pure.
 */
export function isSenateTermTwin(
  row: { startDate: string; endDate: string | null },
  start: string,
  end: string | null,
): boolean {
  if (end === null || row.endDate !== end) return false;
  return (
    Math.abs(daysBetween(row.startDate, start)) <= SENATE_START_TOLERANCE_DAYS
  );
}

export function matchMandate(
  existing: ExistingMandate[],
  m: SourceMandate,
): MandateMatch {
  const sameType = existing.filter((r) => r.type === m.type);
  const byStart = sameType.find((r) => r.startDate === m.mandat_debut);

  if (byStart) {
    if (m.mandat_fin) return { target: byStart, endDate: m.mandat_fin };
    const renewed =
      byStart.endDate !== null &&
      sameType.some((r) => r.id !== byStart.id && r.endDate === null);
    return { target: byStart, endDate: renewed ? byStart.endDate : null };
  }

  // Règle 1 bis (#759) : sénateur clos, même fin, début à quelques jours près.
  // Sans elle, l'AN (début le 1er octobre) et le Sénat (début réel) créent
  // chacun leur ligne pour un même mandat fini : chevauchement en base.
  if (m.type === 'senateur' && m.mandat_fin) {
    const twin = sameType.find((r) =>
      isSenateTermTwin(r, m.mandat_debut, m.mandat_fin ?? null),
    );
    if (twin) {
      return { target: twin, endDate: m.mandat_fin, tolerant: true };
    }
  }

  if (!m.mandat_fin) {
    const ongoing = sameType.find((r) => r.endDate === null);
    if (ongoing) return { target: ongoing, endDate: null };
  }

  return { target: null, endDate: m.mandat_fin ?? null };
}

/**
 * Vrai si la clôture d'un mandat à `closeAt` laisse une durée positive depuis
 * son début `start` (#759). Fonction pure.
 */
export function isClosureAfterStart(start: string, closeAt: string): boolean {
  return closeAt > start;
}

/**
 * Mandat dont la fin est à écrire sans intervalle vide : une date de fin égale
 * ou antérieure au début n'est jamais un mandat (#759). Fonction pure.
 */
export function isEmptyRange(start: string, end: string | null): boolean {
  return end !== null && end <= start;
}

/**
 * Fin à écrire pour un mandat d'un élu décédé (#760, révisé #779). Aucune
 * clôture automatique d'un mandat ouvert : un nouveau cas est signalé au
 * journal (officials.ts) et par check:coherence (règle active_mandate_after_death),
 * la fermeture passe par `ingest:mandats:repair --rule deces`. Un mandat déjà
 * clos (à la date de décès par cette réparation, ou plus tard) reste clos : la
 * source le republiant ouvert ne le rouvre pas. `matchEnd` : fin issue du rapprochement ;
 * `targetEnd` : fin actuelle en base. Fonction pure.
 */
export function endDateAfterDeath(
  matchEnd: string | null,
  targetEnd: string | null,
  deathDate: string | null | undefined,
): string | null {
  if (matchEnd !== null || targetEnd === null || !deathDate) return matchEnd;
  // Élu décédé : un mandat déjà clos n'est jamais rouvert par la source.
  return targetEnd;
}
