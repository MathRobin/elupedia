/**
 * Forme canonique des hashtags d'un short, appliquée une fois pour toutes à la
 * sortie du modèle (`generate-script.ts`) : le script stocké en base porte
 * déjà la bonne liste, et la description (`description.ts`) comme les `tags`
 * YouTube (`publish.ts`) la reprennent telle quelle.
 *
 * Pourquoi du code et pas seulement une consigne : un hashtag est une clé, pas
 * une phrase. Deux graphies du même mot-clé font deux pages YouTube distinctes
 * et divisent l'audience, et c'est exactement ce qui s'est produit — mesuré sur
 * les 42 scripts écrits entre le 12/10 et le 04/12/2026 : `#AssembleeNationale`
 * 27 fois et `#AssembléeNationale` 8 fois pour le même sujet, `#Députés` 5 fois
 * contre `#Deputes` 2, `#Scrutin` 24 contre `#ScrutinPublic` 4. Une consigne ne
 * tient pas une clé : seule une normalisation déterministe le fait.
 *
 * Deux règles, donc :
 * - **sans accent** : `#AssembléeNationale` devient `#AssembleeNationale`. La
 *   graphie sans accent n'est pas « la bonne » en français, elle est celle que
 *   nos propres vidéos alimentent déjà le plus (27 contre 8) : changer de camp
 *   coûterait l'historique de la page. Réversible, c'est une ligne ici.
 * - **#Elupedia en dernier** : il était premier dans 33 des 34 scripts qui le
 *   portent, alors que YouTube n'affiche que les trois premiers hashtags de la
 *   description au-dessus du titre. La marque occupait donc la seule place
 *   visible, pour un mot-clé que personne ne cherche ; les trois premiers
 *   doivent dire de quoi parle la vidéo.
 *
 * Le reste est laissé au modèle : les mots-clés du sujet sont son travail, et
 * SYNONYMS ne réunit que des libellés dont la mesure montre qu'ils désignent la
 * même chose. Volontairement court — une table longue reviendrait à écrire les
 * hashtags à la place du modèle.
 *
 * Pièges : la normalisation ne lève jamais et ne rejette rien (contrairement à
 * `script-validate.ts`, elle corrige au lieu de renvoyer le script au modèle,
 * qui dépenserait une tentative pour une question de forme) ; elle peut rendre
 * moins de hashtags qu'elle en reçoit, les doublons de graphie étant fusionnés,
 * et n'en invente jamais pour compenser.
 * Appelants : generate-script.ts.
 */

/** Marque de la chaîne, toujours présente et toujours en dernier. */
export const BRAND_HASHTAG = '#Elupedia';

/** Plafond, marque comprise. Aligné sur `shortScriptSchema.hashtags`. */
export const MAX_HASHTAGS = 6;

/**
 * Libellés différents qui désignent le même sujet, réduits à un seul.
 * Clé : forme normalisée (sans `#`, sans accent, minuscules).
 */
const SYNONYMS: Record<string, string> = {
  scrutinpublic: '#Scrutin',
  vote: '#Scrutin',
  assemblee: '#AssembleeNationale',
  an: '#AssembleeNationale',
};

/** Sans accent : `é` → `e`, `ç` → `c`. */
function deaccent(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

/** Clé de comparaison : ni `#`, ni accent, ni ponctuation, ni casse. */
export function hashtagKey(tag: string): string {
  return deaccent(tag)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Liste canonique : graphies sans accent, doublons fusionnés, marque en
 * dernier, plafonnée à MAX_HASHTAGS. Les mots-clés du sujet gardent l'ordre
 * donné par le modèle, du plus spécifique au plus général.
 */
export function canonicalHashtags(tags: string[]): string[] {
  const subjects: string[] = [];
  const seen = new Set<string>();

  for (const raw of tags) {
    const key = hashtagKey(raw);
    if (key === '') continue;
    const canonical =
      SYNONYMS[key] ?? `#${deaccent(raw).replace(/[^\p{L}\p{N}]/gu, '')}`;
    const canonicalKey = hashtagKey(canonical);
    if (canonicalKey === '' || seen.has(canonicalKey)) continue;
    seen.add(canonicalKey);
    if (canonicalKey === hashtagKey(BRAND_HASHTAG)) continue;
    subjects.push(canonical);
  }

  return [...subjects.slice(0, MAX_HASHTAGS - 1), BRAND_HASHTAG];
}
