/**
 * Visibilité publique des mandats (#573, retirée en #562).
 *
 * La garde d'exposition des conseillers municipaux et des adjoints (#573, #561)
 * est retirée : `HIDDEN_PUBLIC_MANDATE_TYPES` est vide, donc tous les mandats
 * sont publics et toute fiche élu est publique. Les conditions de retrait
 * (#562, #570, #571, #572) sont livrées ou en cours de merge dans #562.
 *
 * Les helpers restent exportés, avec la même signature, pour que les appelants
 * de `packages/site` (pages, API, sitemap, recherche) n'aient pas à changer en
 * même temps. Ils valent maintenant `true` / `false` : les appelants peuvent
 * être nettoyés dans un ticket ultérieur (à lister dans `docs/KNOWN-ISSUES.md`).
 *
 * Si une garde doit revenir : remplir `HIDDEN_PUBLIC_MANDATE_TYPES` et rétablir
 * les SQL d'origine (`exists` corrélés sur `mandates`, dans l'historique git
 * avant ce commit) : une fiche est masquée si elle n'a QUE des mandats masqués.
 *
 * Appelants : pages, API et helpers publics de `packages/site` (liste dans
 * `tests/public-visibility-guard.test.ts`).
 */
import { sql, type SQL } from 'drizzle-orm';

/** Types de mandat exclus de toute surface publique. Vide depuis #562. */
export const HIDDEN_PUBLIC_MANDATE_TYPES: readonly string[] = [];

/** Vrai si un mandat de ce type peut être affiché publiquement. */
export function isPublicMandateType(type: string): boolean {
  return !HIDDEN_PUBLIC_MANDATE_TYPES.includes(type);
}

/**
 * Miroir TypeScript de `publicOfficialCondition`, pour les tests sans base :
 * vraie si une fiche dont les mandats ont ces types est publique (au moins un
 * mandat visible, ou aucun mandat masqué).
 */
export function isOfficialPublic(mandateTypes: readonly string[]): boolean {
  const hasHidden = mandateTypes.some((type) => !isPublicMandateType(type));
  const hasVisible = mandateTypes.some((type) => isPublicMandateType(type));
  return !hasHidden || hasVisible;
}

/**
 * Condition sur une ligne de `mandates` : le mandat n'est pas d'un type masqué.
 * Liste vide : toujours vraie. À combiner avec les autres filtres de mandat.
 */
export function publicMandateCondition(): SQL {
  return sql`true`;
}

/**
 * Condition sur une ligne de `officials`. Liste vide : toujours vraie, donc
 * aucune sous-requête sur `mandates` (pas de coût ajouté aux lectures publiques).
 */
export function publicOfficialCondition(): SQL {
  return sql`true`;
}

/** Négation de `publicOfficialCondition` : toujours fausse, donc aucune fiche masquée. */
export function hiddenOfficialCondition(): SQL {
  return sql`false`;
}
