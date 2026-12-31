/**
 * Détection des espaces perdus entre du texte et une balise en ligne dans les
 * fichiers `.astro`.
 *
 * Problème : Astro compresse le HTML (`compressHTML`, vrai par défaut) et retire
 * un blanc qui contient un saut de ligne. Une phrase écrite sur deux lignes
 * (« … (page ↵ <a>Gouvernement</a>) ») devient « (page<a>… » au rendu.
 *
 * Règle : un saut de ligne entre un texte et une balise en ligne, dans un sens
 * ou dans l'autre, doit être remplacé par un espace explicite `{' '}` en fin de
 * ligne. Sont signalés :
 *   - une ligne finissant par du texte (lettre, chiffre, ponctuation de phrase,
 *     `:`, `)`, `»`, `}` d'une expression de texte ; pas `)}`, qui ferme un bloc
 *     conditionnel) suivie d'une ligne commençant par une balise en ligne ;
 *   - une ligne finissant par une balise en ligne fermante suivie d'une ligne
 *     commençant par du texte (lettre, chiffre, parenthèse, guillemet ou tiret
 *     cadratin « — », qui se sépare par une espace en français).
 *
 * Ne sont pas signalés : la ponctuation après une balise (`</a>.`), le texte
 * collé dans un mot, les lignes finissant par `>` (balises de bloc), `(` ou `&&`
 * (fin d'expression JSX), une fin déjà espacée (`{' '}`, `{' · '}`), deux balises
 * en ligne voisines sans texte (fil d'Ariane, cartes en `flex`), une expression
 * `{…}` après une balise fermante, une balise ouvrante à marge horizontale
 * (`<span class="ml-2">` : la marge tient lieu d'espace, un `{' '}` doublerait
 * le blanc), le contenu de `<script>` et de `<style>`, et le frontmatter. Une
 * balise ouvrante seule sur sa ligne (attributs à la ligne suivante) est bien
 * signalée. Les icônes `<i>` sont exclues : elles sont posées
 * dans des conteneurs `flex` avec `gap`, où un blanc ne se voit pas.
 *
 * Appelants : `astro-inline-spaces.test.ts` (contrôle de toutes les pages et
 * composants de `src/`, exécuté par `yarn test`). Le test lit le source, pas le
 * HTML : il ne demande pas de build.
 * Pièges : la liste de balises doit suivre les balises en ligne du HTML. Le
 * détecteur ne lit pas le CSS : un texte puis une balise posée en `flex` avec
 * `gap` est signalé quand même. Les cas de ce genre se règlent à la main, avec
 * un `{' '}` si le blanc se voit et une classe CSS sinon ; une expression après
 * une balise fermante n'est pas couverte.
 */

/** Balises en ligne dont un blanc voisin compte au rendu. `i` (icônes) exclue. */
export const INLINE_TAGS = [
  'a',
  'abbr',
  'b',
  'bdi',
  'cite',
  'code',
  'del',
  'dfn',
  'em',
  'ins',
  'kbd',
  'label',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
];

const TAG_ALT = INLINE_TAGS.join('|');
/** Balise ouvrante en ligne, seule sur sa ligne ou suivie d'attributs ou de texte. */
const OPEN_TAG_START = new RegExp(`^<(?:${TAG_ALT})(?=[\\s>/]|$)`);
/** Balise ouvrante en ligne dont la classe porte une marge gauche ou horizontale. */
const MARGIN_OPEN_TAG = new RegExp(
  `^<(?:${TAG_ALT})\\b[^>]*class="[^"]*\\b(?:ml|mx|ms)-`,
);
const CLOSE_TAG_END = new RegExp(`</(?:${TAG_ALT})>$`);
/** Fin de ligne qui est du texte (ou une expression) : lettre, chiffre, ponctuation de phrase. */
const TEXT_END = /[\p{L}\p{N}:.,;!?)}»]$/u;
/** Fin par `)}` : bloc conditionnel JSX (liste, paragraphe), pas du texte. */
const BLOCK_EXPR_END = /\)\}$/;
/** Début de ligne qui est du texte, pas une ponctuation ni une expression JSX. */
const TEXT_START = /^[\p{L}\p{N}(«“—]/u;
/** Espace explicite déjà présent en fin de ligne : `{' '}`, ou une chaîne finissant par un blanc (`{' · '}`). */
const EXPLICIT_SPACE_END = /(\{\s*['"]\s*['"]\s*\}|\s['"]\})$/;

export interface InlineSpaceDefect {
  /** Numéro de ligne, à partir de 1, dans le fichier source. */
  line: number;
  /** Ligne fautive, sans fin de ligne. */
  text: string;
  /** Ligne suivante, pour le diagnostic. */
  next: string;
  /** Nature du défaut. */
  kind: 'texte-puis-balise' | 'balise-puis-texte';
}

/**
 * Renvoie les sauts de ligne qui font perdre un espace au rendu dans un fichier
 * `.astro`. Une liste vide signifie qu'aucun défaut n'est détecté.
 */
export function findInlineSpaceDefects(source: string): InlineSpaceDefect[] {
  const lines = source.split('\n');
  const skipped = skippedLines(lines);
  const defects: InlineSpaceDefect[] = [];

  for (let i = 0; i + 1 < lines.length; i++) {
    if (skipped[i] || skipped[i + 1]) continue;
    const current = lines[i].trimEnd();
    const next = lines[i + 1].trim();
    if (!current || !next || EXPLICIT_SPACE_END.test(current)) continue;

    if (
      TEXT_END.test(current) &&
      !BLOCK_EXPR_END.test(current) &&
      OPEN_TAG_START.test(next) &&
      !MARGIN_OPEN_TAG.test(next)
    ) {
      defects.push({
        line: i + 1,
        text: current,
        next,
        kind: 'texte-puis-balise',
      });
      continue;
    }
    if (CLOSE_TAG_END.test(current) && TEXT_START.test(next)) {
      defects.push({
        line: i + 1,
        text: current,
        next,
        kind: 'balise-puis-texte',
      });
    }
  }
  return defects;
}

/**
 * Ajoute `{' '}` en fin de chaque ligne fautive. Sert à corriger les fichiers ;
 * le test ne l'utilise pas.
 */
export function fixInlineSpaces(source: string): string {
  const lines = source.split('\n');
  for (const defect of findInlineSpaceDefects(source)) {
    lines[defect.line - 1] = `${lines[defect.line - 1].trimEnd()}{' '}`;
  }
  return lines.join('\n');
}

/**
 * Marque les lignes à ignorer : frontmatter (entre les deux `---` initiaux),
 * contenu de `<script>` et de `<style>`.
 */
function skippedLines(lines: string[]): boolean[] {
  const skipped = new Array<boolean>(lines.length).fill(false);
  let index = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
    if (end > 0) {
      for (let i = 0; i <= end; i++) skipped[i] = true;
      index = end + 1;
    }
  }
  let inBlock = false;
  for (; index < lines.length; index++) {
    const line = lines[index];
    if (!inBlock && /<(script|style)\b/.test(line)) inBlock = true;
    if (inBlock) skipped[index] = true;
    if (inBlock && /<\/(script|style)>/.test(line)) inBlock = false;
  }
  return skipped;
}
