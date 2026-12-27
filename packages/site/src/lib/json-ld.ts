/**
 * Sérialisation sûre des blocs JSON-LD (`<script type="application/ld+json">`)
 * de tout le site (#555).
 *
 * `JSON.stringify` n'échappe ni `</script>` ni `<!--`. Un nom ou un libellé
 * venu de la base qui contiendrait ces séquences sortirait du bloc script. Cette
 * fonction remplace `<`, `>`, `&`, U+2028 et U+2029 par leur séquence
 * `\uXXXX` : le résultat reste du JSON valide (ces caractères n'apparaissent
 * qu'à l'intérieur de chaînes), et `JSON.parse` retrouve la valeur d'origine.
 *
 * Appelants directs : BaseLayout.astro (prop `jsonLd` et WebSite), qui sert aussi
 * gouvernement.astro (fil d'Ariane passé par la prop `jsonLd`) ; la fiche élu
 * (fil d'Ariane), elus/index, votes/index, glossaire (index et fiche),
 * scrutins/[id]. Garde-fou : tests/site-json-ld-serialization.test.js interdit
 * un `JSON.stringify` nu dans un script ld+json.
 *
 * Piège : ne pas passer le résultat à une autre fonction qui réencode le texte
 * (ex. `encodeURIComponent`), ni le couper.
 */

const UNSAFE_CHARS: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** JSON sûr à insérer tel quel dans un script `application/ld+json`. */
export function serializeJsonLd(data: unknown): string {
  const json = JSON.stringify(data) ?? 'null';
  return json.replace(/[<>&\u2028\u2029]/g, (ch) => UNSAFE_CHARS[ch] ?? ch);
}
