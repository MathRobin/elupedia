/**
 * Colonnes de crédit photo à ajouter au `.set()` d'un UPDATE qui écrit
 * `photo_url` (#727). Les ingestions AN, Sénat et Parlement européen
 * remplacent parfois la photo ; le crédit Commons de l'ancienne photo ne doit
 * alors pas rester sur la nouvelle.
 *
 * Règle, dans la même instruction UPDATE : si `photo_url` change (SET lit
 * l'ancienne valeur de la ligne), les quatre `photo_credit_*` sont vidés ; sinon
 * ils gardent leur valeur. Une seule écriture, donc pas de fenêtre où la photo
 * et son crédit ne correspondent pas.
 *
 * Appelants : `upsert/officials.ts`, `upsert/senators.ts`, `upsert/meps.ts`.
 * Le nouvel `nextPhotoUrl` doit être exactement la valeur passée à `photoUrl`
 * dans le même `.set()`.
 *
 * Pièges : aux INSERT, inutile (la ligne est neuve, crédit vide). Le rendu SQL
 * est testé dans `photo-credit-reset.test.ts` ; l'effet réel sur la base n'est
 * vérifié qu'en dev (`--restore`/`--apply`, voir docs/INGEST.md).
 */
import { sql } from 'drizzle-orm';
import { officials } from '@elupedia/shared';

export function photoCreditResetFor(nextPhotoUrl: string | null) {
  const changed = sql`${officials.photoUrl} is distinct from ${nextPhotoUrl ?? null}`;
  return {
    photoCreditAuthor: sql`case when ${changed} then null else ${officials.photoCreditAuthor} end`,
    photoCreditLicense: sql`case when ${changed} then null else ${officials.photoCreditLicense} end`,
    photoCreditLicenseUrl: sql`case when ${changed} then null else ${officials.photoCreditLicenseUrl} end`,
    photoCreditSourceUrl: sql`case when ${changed} then null else ${officials.photoCreditSourceUrl} end`,
  };
}
