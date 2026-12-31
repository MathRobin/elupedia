/**
 * Clé de rapprochement d'une personne (prénom et nom normalisés par
 * `normalizePersonName`, person-name.ts, puis date de naissance, séparés par
 * « | »). Calcul pur, aucune source de données.
 *
 * Appelants : packages/admin (app/elus/actions.ts, app/elus/doublons/actions.ts),
 * pour écrire et comparer les lignes de `official_aliases`. Les upserts RNE de
 * packages/ingest/src/upsert/ n'importent pas cette fonction.
 * Piège : sans date de naissance, la clé se termine par « | » (date vide) ; deux
 * personnes de même nom normalisé sans date ont donc la même clé.
 */
import { normalizePersonName } from './person-name.js';

/**
 * Clé de rapprochement d'une personne par nom + prénom + date de naissance,
 * au même format que `officialKey` des upserts RNE (prénom|nom|date), dont
 * chaque upsert garde une copie locale, non importée d'ici. Elle sert aussi à
 * la table `official_aliases` : un alias enregistré sous cette clé redirige
 * l'ingestion vers la fiche cible.
 */
export function officialAliasKey(
  firstName: string,
  lastName: string,
  birthDate: string | null | undefined,
): string {
  return `${normalizePersonName(firstName)}|${normalizePersonName(lastName)}|${birthDate ?? ''}`;
}
