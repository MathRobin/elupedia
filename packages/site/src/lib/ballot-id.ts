/**
 * Validation de l'identifiant d'un scrutin reçu dans une URL.
 *
 * `ballots.id` est une colonne `uuid` : comparer cette colonne à une valeur
 * qui n'a pas la forme d'un UUID (« null », « abc », « -1 », « 1.5 »…) fait
 * lever Postgres (`invalid input syntax for type uuid`) au lieu de renvoyer
 * zéro ligne. Les appelants testent donc l'id avant toute requête et
 * répondent 404 s'il est invalide.
 *
 * Appelants : `pages/scrutins/[id].astro`, `pages/api/og/scrutin/[id].png.ts`,
 * `pages/api/oembed.ts` (branche scrutin).
 *
 * Piège : Postgres accepte les UUID en majuscules, d'où le drapeau `i`.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Vrai si `id` a la forme d'un UUID, donc peut être comparé à `ballots.id`. */
export function isBallotId(id: string | undefined | null): id is string {
  return typeof id === 'string' && UUID_PATTERN.test(id);
}
