/**
 * Fusion des fichiers d'environnement lus par le lanceur de l'admin (#447).
 *
 * Ordre de priorité, du plus fort au plus faible :
 *   1. variable déjà présente dans l'environnement du processus ;
 *   2. `packages/admin/.env` (propre à l'admin, s'il existe) ;
 *   3. `.env` de la racine du monorepo.
 *
 * Fonctions pures : elles reçoivent le contenu des fichiers et l'environnement
 * courant, et renvoient les variables à poser. Elles n'écrivent pas dans
 * `process.env` (c'est `scripts/next.mjs` qui le fait).
 *
 * Syntaxe reconnue : `CLE=valeur`, `export CLE=valeur`, valeur entre guillemets
 * simples ou doubles (retirés), espaces de fin ignorés. Dans un même fichier, la
 * première occurrence d'une clé l'emporte. Les commentaires `#` et l'expansion
 * `${VAR}` ne sont pas gérés (comme avant #447).
 *
 * Appelants : `scripts/next.mjs`, `tests/admin-next-env.test.js`.
 */

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

/**
 * Lit le contenu d'un fichier d'environnement.
 * @param {string} content
 * @returns {Map<string, string>} clé -> valeur, première occurrence gagnante
 */
export function parseEnvContent(content) {
  const vars = new Map();
  for (const line of content.split('\n')) {
    const m = line.match(LINE);
    if (!m || vars.has(m[1])) continue;
    let value = m[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars.set(m[1], value);
  }
  return vars;
}

/**
 * Calcule les variables à poser pour le lanceur de l'admin.
 * Une variable déjà présente dans `env` n'est jamais renvoyée.
 *
 * @param {{ rootContent?: string, packageContent?: string, env?: Record<string, string | undefined> }} input
 *   `rootContent` : contenu de `.env` racine (vide ou absent accepté),
 *   `packageContent` : contenu de `packages/admin/.env` (vide ou absent accepté),
 *   `env` : environnement courant (par défaut `{}`).
 * @returns {Record<string, string>} variables à ajouter à l'environnement
 */
export function mergeEnvFiles({
  rootContent = '',
  packageContent = '',
  env = {},
} = {}) {
  const root = parseEnvContent(rootContent);
  const pkg = parseEnvContent(packageContent);
  const out = {};
  for (const source of [root, pkg]) {
    // le fichier du paquet est lu après la racine : il écrase donc la racine
    for (const [key, value] of source) {
      if (key in env) continue;
      out[key] = value;
    }
  }
  return out;
}
