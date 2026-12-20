/**
 * Garde d'exposition publique des conseillers municipaux (#573, temporaire).
 *
 * Les 509 000 mandats `conseiller_municipal` (RNE, #566) et leurs ~437 000
 * fiches ne doivent pas apparaître sur le site avant que le sitemap (#570),
 * la recherche de l'accueil (#571) et l'annuaire à l'échelle (#572) soient
 * livrés. Les mandats `adjoint_maire` (#561, ~116 000 lignes RNE) sont masqués
 * de la même façon : ce sont des conseillers municipaux qui ont une fonction,
 * sans fiche propre. Ils ne deviennent publics qu'avec #562 (affichage).
 * Cette garde est la source unique de la règle : toute requête
 * publique de `packages/site` qui lit `mandates` ou `officials` passe par
 * ces helpers. Le test racine `tests/public-visibility-guard.test.ts` échoue
 * si un fichier du site lit ces tables sans les importer.
 *
 * Règle :
 * - un mandat dont le type est dans `HIDDEN_PUBLIC_MANDATE_TYPES` n'est pas
 *   public ;
 * - une fiche élu est masquée si elle n'a QUE des mandats masqués (au moins
 *   un mandat masqué et aucun mandat visible). Un élu sans aucun mandat
 *   reste visible, comme avant la garde. Un maire qui est aussi conseiller
 *   municipal reste visible, avec son mandat de conseiller masqué.
 *
 * Retrait (une ligne) : vider `HIDDEN_PUBLIC_MANDATE_TYPES` quand #562, #570,
 * #571 et #572 sont livrés (condition notée dans `docs/KNOWN-ISSUES.md`).
 *
 * Performance : la condition sur la fiche est un `exists` corrélé sur
 * `mandates(official_id, type, start_date)`, index unique existant (préfixe
 * `official_id`, puis `type`). Aucun index ni migration ajouté.
 *
 * Appelants : pages, API et helpers publics de `packages/site` (liste dans
 * `tests/public-visibility-guard.test.ts`).
 */
import { notInArray, not, or, sql, type SQL } from 'drizzle-orm';
import { mandates } from './schema/mandates.js';

/** Types de mandat exclus de toute surface publique (garde temporaire #573). */
export const HIDDEN_PUBLIC_MANDATE_TYPES: readonly string[] = [
  'conseiller_municipal',
  'adjoint_maire',
];

/** Vrai si un mandat de ce type peut être affiché publiquement. */
export function isPublicMandateType(type: string): boolean {
  return !HIDDEN_PUBLIC_MANDATE_TYPES.includes(type);
}

/**
 * Miroir TypeScript de `publicOfficialCondition`, pour les tests sans base :
 * vraie si une fiche dont les mandats ont ces types est publique (au moins un
 * mandat visible, ou aucun mandat masqué). À garder identique à la condition SQL.
 */
export function isOfficialPublic(mandateTypes: readonly string[]): boolean {
  const hasHidden = mandateTypes.some((type) => !isPublicMandateType(type));
  const hasVisible = mandateTypes.some((type) => isPublicMandateType(type));
  return !hasHidden || hasVisible;
}

/**
 * Condition sur une ligne de `mandates` : le mandat n'est pas d'un type masqué.
 * À combiner avec les autres filtres de mandat (ex. `erroneous`).
 */
export function publicMandateCondition(): SQL {
  return notInArray(mandates.type, [...HIDDEN_PUBLIC_MANDATE_TYPES]);
}

/** Liste SQL des types masqués, pour les `exists` écrits en SQL brut. */
function hiddenTypesSql(): SQL {
  return sql.join(
    HIDDEN_PUBLIC_MANDATE_TYPES.map((type) => sql`${type}`),
    sql`, `,
  );
}

/**
 * Condition sur une ligne de `officials`. La table doit être `officials`,
 * sans alias, dans la requête englobante. Vraie si l'élu a au moins un mandat
 * visible, ou aucun mandat masqué (donc vraie pour un élu sans mandat).
 */
export function publicOfficialCondition(): SQL {
  const hiddenMandate = sql`exists (select 1 from "mandates" as "hm" where "hm"."official_id" = "officials"."id" and "hm"."type" in (${hiddenTypesSql()}))`;
  const visibleMandate = sql`exists (select 1 from "mandates" as "vm" where "vm"."official_id" = "officials"."id" and "vm"."type" not in (${hiddenTypesSql()}))`;
  return or(not(hiddenMandate), visibleMandate) as SQL;
}

/** Négation de `publicOfficialCondition` : fiche dont tous les mandats sont masqués. */
export function hiddenOfficialCondition(): SQL {
  return sql`not (${publicOfficialCondition()})`;
}
