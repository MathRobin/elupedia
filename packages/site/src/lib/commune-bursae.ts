/**
 * Bloc « Finances communales » de la page commune (#644, Bursae rouvert pour
 * cette seule page par décision de Mathieu, 2027-01-01). Enveloppe autour du
 * client `lib/bursae.ts` (fiche maire, non modifiée) : délai, cache et
 * journalisation viennent de là.
 *
 * Ce module ajoute :
 * - la vérification du code INSEE renvoyé par Bursae (doit égaler celui demandé,
 *   sinon `null`) ;
 * - l'adresse de la page Bursae passée à l'iframe : hôte `bursae.fr` ou
 *   `www.bursae.fr` en https seulement, sinon l'adresse canonique par code INSEE ;
 * - l'adresse d'attribution (`providerUrl`, utilisée dans un href) : même
 *   contrôle, sinon `https://www.bursae.fr` ;
 * - l'override de test `BURSAE_ORIGIN` (lu à l'appel, dans `process.env`) qui
 *   redirige l'appel vers un faux serveur. Absent en production.
 *
 * Rien n'est chargé dans le navigateur ici : l'iframe ne se crée qu'au clic
 * (components/BursaeFicheCommune.astro).
 *
 * Pièges :
 * - Un `null` signifie « bloc absent » : la page ne change pas.
 * - Le délai de 2 s et le cache 24 h / 1 h (absence) sont ceux de lib/bursae.ts.
 *
 * Appelants : lib/commune-page.ts (`loadCommunePage`). Tests : commune-bursae.test.ts.
 */
import { fetchBursaeEmbed, type BursaeEmbed } from './bursae.js';

/** Origine de production de l'API Bursae (identique à lib/bursae.ts). */
export const BURSAE_PROD_ORIGIN = 'https://www.bursae.fr';

/** Hôtes acceptés pour l'iframe. */
const ALLOWED_HOSTS = ['bursae.fr', 'www.bursae.fr'];

export interface CommuneBursaeBlock {
  /** Adresse de la page Bursae, validée, pour l'iframe et le lien. */
  pageUrl: string;
  title: string;
  width: number;
  height: number;
  providerName: string;
  providerUrl: string;
}

/** Adresse canonique de la page Bursae d'une commune. */
export function canonicalBursaePageUrl(code: string): string {
  return `https://bursae.fr/collectivite/insee/${code}`;
}

/** Vrai si l'adresse est https et sur un hôte Bursae autorisé. */
export function isAllowedBursaeUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/** Adresse de page à utiliser : celle de Bursae si elle est sûre, sinon la canonique. */
export function safeBursaePageUrl(raw: string | null, code: string): string {
  return raw !== null && isAllowedBursaeUrl(raw)
    ? raw
    : canonicalBursaePageUrl(code);
}

/** Origine de test (`BURSAE_ORIGIN`), ou null en production. Lue à chaque appel. */
export function bursaeTestOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const value = env.BURSAE_ORIGIN?.trim();
  return value ? value.replace(/\/$/, '') : null;
}

/**
 * Fiche budgétaire d'une commune pour la page commune, ou null (absente,
 * indisponible, lente, réponse invalide, code INSEE différent).
 */
export async function loadCommuneBursae(
  code: string,
  fetchFn: typeof fetch = fetch,
): Promise<CommuneBursaeBlock | null> {
  const origin = bursaeTestOrigin();
  const routedFetch: typeof fetch = origin
    ? (input, init) =>
        fetchFn(String(input).replace(BURSAE_PROD_ORIGIN, origin), init)
    : fetchFn;

  const embed: BursaeEmbed | null = await fetchBursaeEmbed(code, routedFetch);
  if (!embed) return null;
  if (embed.codeInsee !== code.toUpperCase()) return null;

  return {
    pageUrl: safeBursaePageUrl(embed.pageUrl, code),
    title: embed.title,
    width: embed.width,
    height: embed.height,
    providerName: embed.providerName,
    // Le lien d'attribution est rendu dans un href : seule une adresse Bursae https passe.
    providerUrl: isAllowedBursaeUrl(embed.providerUrl)
      ? embed.providerUrl
      : BURSAE_PROD_ORIGIN,
  };
}
