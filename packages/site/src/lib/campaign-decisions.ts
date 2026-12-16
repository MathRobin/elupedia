/**
 * Statuts de décision de la CNCCFP sur les comptes de campagne : source unique
 * des libellés, couleurs, info-bulles et ancres du glossaire. Lu par la carte
 * « Financement de campagne » de la fiche élu (`pages/elus/[slug]/index.astro`),
 * par `campaignDecisionLink` (lien vers le glossaire) et par les tests
 * (`campaign-decisions.test.ts`, `glossary.test.ts`). L'entrée du glossaire
 * `statuts-financement-campagne` (lib/glossary.ts) doit avoir une section par
 * `glossaryAnchor` renseignée.
 *
 * Légende des codes : rapport d'activité 2023 de la CNCCFP, p. 64, note (*)
 * sous le tableau « élections partielles 2023 » ; intitulés complets dans le
 * rapport d'activité 2021, p. 21 et 36 (sources citées dans le glossaire).
 *
 * Codes présents dans `campaign_accounts.decision` (schéma packages/shared) :
 * voir la liste dans le commentaire du schéma. Les codes sans entrée ici
 * (ARRRM, faute de définition retrouvée, et les codes inconnus) s'affichent
 * tels quels, sans lien. DD n'a pas d'entrée glossaire : sens à confirmer.
 */

export interface CampaignDecision {
  /** Code tel que stocké dans `campaign_accounts.decision`. */
  code: string;
  /** Libellé affiché dans le badge et le lien. */
  label: string;
  /** Classes Tailwind du badge (fond et texte, clair et sombre). */
  color: string;
  /** Info-bulle du badge. */
  tooltip: string;
  /** Ancre de la section dans `/glossaire/statuts-financement-campagne` ; absente si pas de section. */
  glossaryAnchor?: string;
}

/** Slug de l'entrée du glossaire qui explique les statuts. */
export const CAMPAIGN_DECISION_GLOSSARY_SLUG = 'statuts-financement-campagne';

const APPROVED =
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200';
const REFORMED =
  'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200';
const REJECTED =
  'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200';
const MODULATED = 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200';
const NEUTRAL =
  'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';

const DECISIONS: CampaignDecision[] = [
  {
    code: 'A',
    label: 'Approuvé',
    color: APPROVED,
    tooltip: 'Le compte de campagne a été approuvé par la CNCCFP',
    glossaryAnchor: 'approuve',
  },
  {
    code: 'AR',
    label: 'Approuvé après réformation',
    color: REFORMED,
    tooltip: 'Le compte a été réformé par la CNCCFP puis approuvé',
    glossaryAnchor: 'approuve-apres-reformation',
  },
  {
    code: 'R',
    label: 'Rejeté',
    color: REJECTED,
    tooltip: 'Le compte de campagne a été rejeté par la CNCCFP',
    glossaryAnchor: 'rejete',
  },
  {
    code: 'HD',
    label: 'Dépôt hors délai',
    color: NEUTRAL,
    tooltip: 'Le compte a été déposé après le délai légal',
    glossaryAnchor: 'depot-hors-delai',
  },
  {
    code: 'AD',
    label: 'Absence de dépôt',
    color: NEUTRAL,
    tooltip: "Aucun compte de campagne n'a été déposé auprès de la CNCCFP",
    glossaryAnchor: 'absence-de-depot',
  },
  {
    code: 'AM',
    label: 'Approuvé avec modulation',
    color: MODULATED,
    tooltip: 'Le compte a été approuvé avec modulation du remboursement',
    glossaryAnchor: 'approuve-avec-modulation',
  },
  {
    code: 'ARM',
    label: 'Approuvé après réformation avec modulation',
    color: MODULATED,
    tooltip:
      'Le compte a été réformé puis approuvé avec modulation du remboursement',
    glossaryAnchor: 'approuve-apres-reformation-avec-modulation',
  },
  {
    code: 'ARR',
    label: 'Approuvé après réduction du remboursement',
    color: MODULATED,
    tooltip: 'Le compte a été approuvé avec réduction du remboursement',
    glossaryAnchor: 'approuve-apres-reduction-remboursement',
  },
  {
    code: 'ARRR',
    label: 'Approuvé après réformation et réduction du remboursement',
    color: MODULATED,
    tooltip:
      'Le compte a été réformé puis approuvé avec réduction du remboursement',
    glossaryAnchor: 'approuve-apres-reformation-reduction-remboursement',
  },
  {
    code: 'ARRM',
    label:
      'Approuvé après réformation, réduction du remboursement et modulation',
    color: MODULATED,
    tooltip: 'Le compte a été réformé, le remboursement réduit et modulé',
    glossaryAnchor: 'approuve-apres-reformation-reduction-modulation',
  },
  // Sens officiel de DD non confirmé : pas d'ancre ni de section pour l'instant.
  {
    code: 'DD',
    label: 'Non déposé',
    color: NEUTRAL,
    tooltip: "Aucun compte de campagne n'a été déposé auprès de la CNCCFP",
  },
];

/** Table code → statut ; `Map` évite de lire les propriétés héritées (`constructor`…). */
const decisionsByCode = new Map<string, CampaignDecision>(
  DECISIONS.map((decision) => [decision.code, decision]),
);

/** Statut pour un code de `campaign_accounts.decision`, `undefined` si inconnu. */
export function getCampaignDecision(
  code: string,
): CampaignDecision | undefined {
  return decisionsByCode.get(code);
}

/** Tous les statuts, dans l'ordre de la légende. */
export const campaignDecisions: readonly CampaignDecision[] = DECISIONS;

/**
 * Lien vers la section du glossaire d'un code, ou `undefined` (code inconnu, ou
 * statut sans section). Le texte du lien reprend le libellé du statut.
 */
export function campaignDecisionLink(
  code: string,
): { href: string; text: string } | undefined {
  const decision = getCampaignDecision(code);
  if (!decision?.glossaryAnchor) return undefined;
  return {
    href: `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#${decision.glossaryAnchor}`,
    text: `Que signifie le statut ${decision.label} ?`,
  };
}
