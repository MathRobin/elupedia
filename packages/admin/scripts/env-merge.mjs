/**
 * Chargement des variables d'environnement de l'admin (#447), partagé par
 * `scripts/next.mjs` (lanceur) et `scripts/set-password.mjs`.
 *
 * Ordre de priorité, du plus fort au plus faible :
 *   1. variable déjà présente dans l'environnement du processus ;
 *   2. `packages/admin/.env` (propre à l'admin, s'il existe) ;
 *   3. `.env` de la racine du monorepo.
 *
 * Le fichier du paquet surcharge toutes les clés qu'il définit, pas seulement
 * DATABASE_URL. Une ligne `CLE=` vide dans le fichier du paquet ne remplace pas
 * la valeur de la racine (elle est ignorée) ; une ligne vide dans le `.env` de
 * la racine se comporte comme avant (elle pose une chaîne vide).
 *
 * Fonctions pures : elles renvoient les variables à poser, sans écrire dans
 * `process.env` (c'est l'appelant qui le fait, par Object.assign).
 *
 * Syntaxe reconnue : `CLE=valeur`, `export CLE=valeur`, valeur entre guillemets
 * simples ou doubles (retirés), espaces de fin conservés (comportement d'avant
 * #447). Dans un même fichier, la première occurrence d'une clé l'emporte. Les
 * commentaires de ligne entière (`# ...`) sont ignorés ; un commentaire en fin
 * de ligne (`CLE=val # note`) n'est PAS retiré : la valeur contient alors
 * `val # note`. L'expansion `${VAR}` n'est pas gérée.
 *
 * Appelants : `scripts/next.mjs`, `scripts/set-password.mjs`,
 * `tests/admin-next-env.test.js`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/;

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
 * Fusionne les deux fichiers. Une variable déjà présente dans `env` n'est
 * jamais renvoyée.
 *
 * @param {{ rootContent?: string, packageContent?: string, env?: Record<string, string | undefined> }} input
 * @returns {Record<string, string>} variables à ajouter à l'environnement
 */
export function mergeEnvFiles({
  rootContent = '',
  packageContent = '',
  env = {},
} = {}) {
  const out = {};
  for (const [key, value] of parseEnvContent(rootContent)) {
    if (key in env) continue;
    out[key] = value;
  }
  for (const [key, value] of parseEnvContent(packageContent)) {
    // valeur vide dans le paquet : ne remplace pas la racine (#447, revue)
    if (key in env || value === '') continue;
    out[key] = value;
  }
  return out;
}

/**
 * Chemins des deux fichiers, à partir du dossier `scripts/` de l'admin.
 * @param {string} scriptsDir `packages/admin/scripts`
 * @returns {{ root: string, package: string }}
 */
export function adminEnvPaths(scriptsDir) {
  return {
    root: resolve(scriptsDir, '..', '..', '..', '.env'),
    package: resolve(scriptsDir, '..', '.env'),
  };
}

function readOptional(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // fichier absent : pas de variables venant de ce fichier
    return '';
  }
}

/**
 * Lit les deux fichiers réels et renvoie les variables à poser.
 * @param {string} scriptsDir `packages/admin/scripts`
 * @param {Record<string, string | undefined>} [env] environnement courant
 * @returns {Record<string, string>}
 */
export function loadAdminEnv(scriptsDir, env = process.env) {
  const paths = adminEnvPaths(scriptsDir);
  return mergeEnvFiles({
    rootContent: readOptional(paths.root),
    packageContent: readOptional(paths.package),
    env,
  });
}
