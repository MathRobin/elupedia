/**
 * Règles de rattachement d'un sénateur à une fiche `officials` existante
 * (#762), partagées par `upsert/senators.ts` (open data Sénat : matricule et
 * date de naissance) et `upsert/senat-mandats-2026.ts` (résultats post-scrutin :
 * nom et prénom seulement). Fonctions pures, sans base ni réseau.
 *
 * Règles :
 * - une date de naissance ne départage un rattachement que si elle est présente
 *   des deux côtés et identique (`birthVerdict` = « concordante ») ; une date
 *   divergente refuse, une date absente ne rattache pas d'office ;
 * - un sortant réélu est rattaché par son matricule Sénat : la page des
 *   résultats le marque « (sortant) » (`sourceSortant`), et c'est la fiche qui
 *   porte un matricule ET un mandat sénateur actif dans le département de
 *   l'élu, de même clé nom + prénom (`resolveSenatElu`). Un élu non marqué
 *   « sortant » n'est jamais rattaché à un sortant, même homonyme ;
 * - une clé portée par plusieurs élus de la source est ambiguë (#609), et une
 *   clé portée par plusieurs fiches sans sortant unique aussi.
 *
 * Appelé par senators.ts (`birthVerdict`, `slugFallbackRefusal`) et par
 * senat-mandats-2026.ts (`resolveSenatElu`). Pièges : la clé de rapprochement
 * (nom + prénom normalisés) est calculée par l'appelant, pas ici.
 */

/** Verdict de comparaison de deux dates de naissance (`AAAA-MM-JJ` ou absente). */
export type BirthVerdict = 'concordante' | 'divergente' | 'absente';

/**
 * Compare la naissance d'une fiche à celle de la source. Seule une date
 * présente des deux côtés et identique est « concordante ».
 */
export function birthVerdict(
  ficheBirthDate: string | null | undefined,
  sourceBirthDate: string | null | undefined,
): BirthVerdict {
  if (!ficheBirthDate || !sourceBirthDate) return 'absente';
  return ficheBirthDate === sourceBirthDate ? 'concordante' : 'divergente';
}

/** Fiche portée par le slug calculé, vue par le repli de senators.ts. */
export interface SlugFicheCandidate {
  senatId: string | null;
  birthDate: string | null;
}

/**
 * Motif de refus du repli sur slug (senators.ts), ou null si le rattachement
 * est sûr. Le matricule d'un autre sénateur l'emporte sur la naissance.
 */
export function slugFallbackRefusal(
  fiche: SlugFicheCandidate,
  matricule: string,
  sourceBirthDate: string | null,
): string | null {
  if (fiche.senatId && fiche.senatId !== matricule) {
    return 'la fiche porte le matricule Sénat d’un autre sénateur';
  }
  const verdict = birthVerdict(fiche.birthDate, sourceBirthDate);
  if (verdict === 'divergente') {
    return 'date de naissance différente de la source';
  }
  if (verdict === 'absente') {
    return 'date de naissance absente (fiche ou source), rattachement non fait d’office';
  }
  return null;
}

/** Ce qu'il faut faire d'un élu des résultats (senat-mandats-2026.ts). */
export type SenatEluResolution =
  /** Sortant réélu : fiche au matricule, mandat actif dans le département. */
  | { kind: 'sortant'; officialId: string }
  /** Aucune fiche de même clé : nouvelle fiche. */
  | { kind: 'create' }
  /** Clé partagée sans sortant unique : ni rattachement, ni création. */
  | { kind: 'ambiguous' }
  /** Une fiche de même clé, sans sortant au matricule : la source n'a pas de naissance, non rattaché d'office. */
  | { kind: 'unverified' };

/**
 * Décide du sort d'un élu à partir de la clé partagée.
 * - `sourceHomonyms` : nombre d'élus de la source portant la même clé ;
 * - `candidates` : fiches en base portant la clé ;
 * - `sortantCandidates` : fiches de la clé qui portent un matricule Sénat et un
 *   mandat sénateur actif dans le département de l'élu.
 */
export function resolveSenatElu(input: {
  sourceHomonyms: number;
  /** L'élu est marqué « (sortant) » sur la page des résultats (#762). */
  sourceSortant: boolean;
  candidates: string[];
  sortantCandidates: string[];
}): SenatEluResolution {
  if (input.sourceHomonyms > 1) return { kind: 'ambiguous' };
  if (input.candidates.length === 0) return { kind: 'create' };
  const [sortant] = input.sortantCandidates;
  if (
    input.sourceSortant &&
    input.sortantCandidates.length === 1 &&
    input.candidates.includes(sortant!)
  ) {
    return { kind: 'sortant', officialId: sortant! };
  }
  if (input.candidates.length > 1) return { kind: 'ambiguous' };
  return { kind: 'unverified' };
}
