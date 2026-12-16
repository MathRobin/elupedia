/**
 * Statuts de décision de la CNCCFP sur les comptes de campagne : source unique
 * des libellés, des couleurs, des info-bulles et des ancres du glossaire. Lu
 * par la carte « Financement de campagne » de la fiche élu
 * (`pages/elus/[slug]/index.astro`) et par le test `campaign-decisions.test.ts`
 * ; l'entrée du glossaire `statuts-financement-campagne` (lib/glossary.ts)
 * doit avoir une section par `glossaryAnchor`, vérifié par `glossary.test.ts`.
 *
 * Codes réels : `campaign_accounts.decision` (packages/shared). Mesure en
 * lecture seule sur la base de dev (décembre 2026) : A, AR, R, DD sont les
 * quatre statuts sourcés ici. Douze codes existent en base ; les codes
 * composites (AD, AM, ARM, ARR, ARRM, ARRR, ARRRM, HD) n'ont pas de source
 * officielle retrouvée : ils ne sont pas dans cette table, ils s'affichent
 * donc tels quels sans lien (voir `campaignDecisionHref`).
 *
 * Piège : `DD` est rapproché de « absence de dépôt » (libellé CNCCFP), mais la
 * correspondance code → décision reste à confirmer ; voir la PR du ticket #491.
 */

export interface CampaignDecision {
  /** Code tel que stocké dans `campaign_accounts.decision`. */
  code: string;
  /** Libellé affiché dans le badge de la carte. */
  label: string;
  /** Classes Tailwind du badge (fond et texte, clair et sombre). */
  color: string;
  /** Info-bulle du badge. */
  tooltip: string;
  /** Ancre de la section correspondante dans `/glossaire/statuts-financement-campagne`. */
  glossaryAnchor: string;
}

/** Slug de l'entrée du glossaire qui explique les statuts. */
export const CAMPAIGN_DECISION_GLOSSARY_SLUG = 'statuts-financement-campagne';

export const campaignDecisions: Record<string, CampaignDecision> = {
  A: {
    code: 'A',
    label: 'Approuvé',
    color:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200',
    tooltip: 'Le compte de campagne a été validé par la CNCCFP',
    glossaryAnchor: 'approuve',
  },
  AR: {
    code: 'AR',
    label: 'Approuvé après réformation',
    color: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200',
    tooltip: 'Le compte a été corrigé par la CNCCFP puis validé',
    glossaryAnchor: 'approuve-apres-reformation',
  },
  R: {
    code: 'R',
    label: 'Rejeté',
    color: 'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200',
    tooltip: 'Le compte de campagne a été rejeté par la CNCCFP',
    glossaryAnchor: 'rejete',
  },
  DD: {
    code: 'DD',
    label: 'Non déposé',
    color: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
    tooltip: "Aucun compte de campagne n'a été déposé auprès de la CNCCFP",
    glossaryAnchor: 'non-depose',
  },
};

/**
 * Lien vers la section du glossaire pour un code de décision, ou `undefined`
 * pour un code inconnu (pas de lien cassé : le code reste affiché seul).
 */
export function campaignDecisionHref(code: string): string | undefined {
  const decision = campaignDecisions[code];
  if (!decision) return undefined;
  return `/glossaire/${CAMPAIGN_DECISION_GLOSSARY_SLUG}#${decision.glossaryAnchor}`;
}
