/**
 * Lien vers le décret JORF d'un mandat gouvernemental, sur la fiche élu (#538,
 * lot 3). Logique pure, sans lecture de base : testée par `decree-link.test.ts`.
 *
 * Source du lien, dans cet ordre :
 * - `mandates.decree_url` (saisi dans l'admin, lot 2) pour un membre du
 *   Gouvernement (« Décret de nomination ») et pour un chargé de mission
 *   (« Décret de mission ») ;
 * - à défaut, pour un chargé de mission seulement, le `source_url` d'une
 *   correction `mission_validee` (#536, `missionDecreeUrl`, déjà lu par la page).
 *   Un seul lien est renvoyé : jamais deux.
 *
 * Pièges :
 * - `decree_url` repasse par `normalizeDecreeUrl` (même règle que la saisie) :
 *   une valeur invalide ou vide ne produit aucun lien, même si la base la
 *   contient (défense en profondeur). Pas de texte de remplacement.
 * - Le lien ne dépend ni de la date de fin ni du type « en cours » : un décret
 *   reste visible quand le ministre a quitté le Gouvernement.
 * - Le libellé dit où le lien mène (« Décret de nomination (Légifrance) ») : le
 *   nom d'hôte remplace « Légifrance » quand la source n'en est pas une.
 *
 * Appelants : `pages/elus/[slug]/index.astro` (section « Tous les mandats »,
 * via `buildDecreeLinks`) et le composant `components/DecreeLink.astro`.
 */
import { normalizeDecreeUrl } from '@elupedia/shared';
import { safeHttpUrl } from './mandate-corrections.js';

/** Intitulé du lien par type de mandat ; les autres types n'en ont pas. */
const DECREE_TITLES: Readonly<Record<string, string>> = {
  premier_ministre: 'Décret de nomination',
  ministre: 'Décret de nomination',
  secretaire_etat: 'Décret de nomination',
  charge_de_mission: 'Décret de mission',
};

/** Lien affiché : adresse http(s) et libellé en français. */
export interface DecreeLink {
  href: string;
  label: string;
}

/** Mandat lu pour les liens de la page. */
export interface DecreeLinkInput {
  /** Mandat (`mandates.id`). */
  mandateId: string;
  /** Type du mandat (`mandates.type`). */
  type: string;
  /** `mandates.decree_url`, ou null. */
  decreeUrl: string | null | undefined;
  /** Source de la correction `mission_validee` (#536), http(s) ou null. */
  missionSourceUrl: string | null | undefined;
}

/** Nom affiché pour le lien : « Légifrance » ou le nom d'hôte de la source. */
export function decreeDestinationLabel(href: string): string {
  const host = new URL(href).hostname.replace(/^www\./, '');
  return host === 'legifrance.gouv.fr' || host.endsWith('.legifrance.gouv.fr')
    ? 'Légifrance'
    : host;
}

/**
 * Lien du décret d'un mandat, ou null. Aucun lien pour un type sans décret
 * (député, sénateur, etc.) ni sans adresse valable.
 */
export function decreeLinkFor(input: {
  type: string;
  decreeUrl: string | null | undefined;
  missionSourceUrl: string | null | undefined;
}): DecreeLink | null {
  const title = DECREE_TITLES[input.type];
  if (!title) return null;
  // `normalizeDecreeUrl` renvoie null pour une valeur vide ou invalide.
  const own = normalizeDecreeUrl(input.decreeUrl).value;
  const fallback =
    input.type === 'charge_de_mission'
      ? safeHttpUrl(input.missionSourceUrl)
      : null;
  const href = own ?? fallback;
  if (!href) return null;
  return { href, label: `${title} (${decreeDestinationLabel(href)})` };
}

/** Liens par id de mandat. Un mandat sans lien n'a pas d'entrée. */
export function buildDecreeLinks(
  rows: readonly DecreeLinkInput[],
): Map<string, DecreeLink> {
  const links = new Map<string, DecreeLink>();
  for (const row of rows) {
    const link = decreeLinkFor(row);
    if (link) links.set(row.mandateId, link);
  }
  return links;
}
