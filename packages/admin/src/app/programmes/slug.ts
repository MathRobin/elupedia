/**
 * Slug d'URL d'une candidature, généré depuis le prénom et le nom dans le
 * formulaire de /programmes. Module sans import serveur : il est utilisé par
 * la page client, qui ne doit pas embarquer @elupedia/shared.
 */
/** Slug d'URL : minuscules, chiffres et tirets, sans tiret au bord. */
export function slugifyCandidateName(
  firstName: string,
  lastName: string,
): string {
  return `${firstName} ${lastName}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
