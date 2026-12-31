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
 * Appelants : `packages/ingest/src/upsert/officials.ts`, `senators.ts`, `meps.ts`
 * (ingestions AN, Sénat, PE) et `packages/admin/src/app/elus/actions.ts` (saisie
 * de la photo). Le nouvel `nextPhotoUrl` doit être exactement la valeur passée à
 * `photoUrl` dans le même `.set()`.
 *
 * `mergedPhotoCredit` : fusion de deux fiches (admin, doublons) : la photo et son
 * crédit viennent de la même fiche, celle qui garde sa photo.
 *
 * Pièges : aux INSERT, inutile (la ligne est neuve, crédit vide). Le rendu SQL
 * est testé dans `photo-credit-reset.test.ts` ; l'effet réel sur la base n'est
 * vérifié qu'en dev (`--restore`/`--apply`, voir docs/INGEST.md).
 */
import { sql } from 'drizzle-orm';
import { officials } from './schema/officials.js';

export function photoCreditResetFor(nextPhotoUrl: string | null) {
  const changed = sql`${officials.photoUrl} is distinct from ${nextPhotoUrl ?? null}`;
  return {
    photoCreditAuthor: sql`case when ${changed} then null else ${officials.photoCreditAuthor} end`,
    photoCreditLicense: sql`case when ${changed} then null else ${officials.photoCreditLicense} end`,
    photoCreditLicenseUrl: sql`case when ${changed} then null else ${officials.photoCreditLicenseUrl} end`,
    photoCreditSourceUrl: sql`case when ${changed} then null else ${officials.photoCreditSourceUrl} end`,
  };
}

/** Photo et crédit d'une fiche, tels qu'ils sont lus pour une fusion. */
export interface PhotoCreditColumns {
  photoUrl: string | null;
  photoCreditAuthor: string | null;
  photoCreditLicense: string | null;
  photoCreditLicenseUrl: string | null;
  photoCreditSourceUrl: string | null;
}

/**
 * Photo et crédit après une fusion, comme `keep.photoUrl ?? remove.photoUrl` :
 * le crédit suit la photo. Si la fiche conservée a une photo, c'est son crédit
 * (même vide) ; sinon c'est le crédit de la fiche supprimée, qui fournit la photo.
 */
export function mergedPhotoCredit(
  keep: PhotoCreditColumns,
  remove: PhotoCreditColumns,
): PhotoCreditColumns {
  const source =
    keep.photoUrl !== null && keep.photoUrl !== undefined ? keep : remove;
  return {
    photoUrl: keep.photoUrl ?? remove.photoUrl,
    photoCreditAuthor: source.photoCreditAuthor,
    photoCreditLicense: source.photoCreditLicense,
    photoCreditLicenseUrl: source.photoCreditLicenseUrl,
    photoCreditSourceUrl: source.photoCreditSourceUrl,
  };
}
