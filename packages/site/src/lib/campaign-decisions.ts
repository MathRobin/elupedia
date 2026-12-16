/**
 * Statuts de décision de la CNCCFP sur les comptes de campagne : source unique
 * des libellés, couleurs, info-bulles et ancres du glossaire. Lu par le
 * composant `components/CampaignAccountCard.astro` (carte de la fiche élu), par
 * `campaignDecisionLink` (lien vers le glossaire) et par les tests
 * (`campaign-decisions.test.ts`, `glossary.test.ts`). L'entrée du glossaire
 * `statuts-financement-campagne` (lib/glossary.ts) doit avoir une section pour
 * chaque `glossaryAnchor` renseigné.
 *
 * Légende des codes : rapport d'activité 2023 de la CNCCFP, p. 64 (note (*)
 * sous le tableau « élections partielles 2023 »). Les intitulés du rapport
 * 2021 (p. 21 et 34, pages imprimées ; voir les sources de lib/glossary.ts) ne donnent pas de code pour ARRM ni
 * ARRRM : ces deux codes n'ont donc pas de statut ici et s'affichent tels
 * quels, sans lien. DD n'a pas de sens sourcé : libellé « DD (sens non précisé) »,
 * pas d'ancre (ticket manuel CNCCFP à venir pour trancher).
 */

export interface CampaignDecision {
  /** Code tel que stocké dans `campaign_accounts.decision`. */
  code: string;
  /** Libellé affiché dans le badge et le lien. */
  label: string;
  /** Classes Tailwind du badge (fond et texte, clair et sombre). */
  color: string;
  /** Info-bulle du badge : une phrase par code. */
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
    tooltip: 'Le compte a été déposé après le délai prescrit',
    glossaryAnchor: 'depot-hors-delai',
  },
  {
    code: 'AD',
    label: 'Absence de dépôt',
    color: NEUTRAL,
    tooltip: "Le compte de campagne n'a pas été déposé auprès de la CNCCFP",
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
    label: 'Approuvé avec réduction du remboursement',
    color: MODULATED,
    tooltip: 'Le compte a été approuvé avec réduction du remboursement',
    glossaryAnchor: 'approuve-avec-reduction-remboursement',
  },
  {
    code: 'ARRR',
    label: 'Approuvé après réformation avec réduction du remboursement',
    color: MODULATED,
    tooltip:
      'Le compte a été réformé puis approuvé avec réduction du remboursement',
    glossaryAnchor: 'approuve-apres-reformation-reduction-remboursement',
  },
  // Pas de sens sourcé : libellé conservé, aucune affirmation dans l'info-bulle.
  {
    code: 'DD',
    label: 'DD (sens non précisé)',
    color: NEUTRAL,
    tooltip: 'Code DD : sens non précisé par les sources officielles',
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
 * statut sans section). Le texte du lien est le nom accessible : il reprend le
 * libellé du statut (critère « label dans le nom »).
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
