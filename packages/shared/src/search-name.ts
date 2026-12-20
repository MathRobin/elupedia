/**
 * Normalisation des noms pour la recherche d'élus (#571).
 *
 * Une seule définition, utilisée à deux endroits qui doivent rester identiques :
 * - en SQL, dans l'index d'expression de `officials` (schema/officials.ts) et
 *   dans la requête de recherche (packages/site/src/lib/search-elus.ts). Un
 *   index n'est utilisé que si l'expression de la requête est la même ;
 * - en TypeScript (`normalizeSearchText`), pour normaliser la saisie et
 *   tester la logique sans base.
 *
 * Règle : minuscules, « œ » remplacé par « oe », lettres accentuées ramenées à
 * leur lettre de base, apostrophes et tirets remplacés par un espace. `translate`
 * est immutable : l'expression peut servir à un index, sans extension
 * (`unaccent`, `pg_trgm`).
 *
 * Les deux chaînes `SEARCH_FROM` et `SEARCH_TO` ont la même longueur (30
 * caractères) : `translate` ne doit jamais supprimer de caractère. Un test
 * unitaire le vérifie.
 *
 * Appelants : schema/officials.ts (index), lib/search-elus.ts (site),
 * tests/search-name.test.ts (racine, équivalence SQL / TypeScript n'a pas de
 * base : seul le SQL rendu est comparé).
 */
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/** Caractères à remplacer (accents, apostrophes, tirets). */
export const SEARCH_FROM = "àâäáãåçéèêëíìîïñóòôöõúùûüýÿ'’-";
/** Caractères de remplacement, un pour un avec `SEARCH_FROM`. */
export const SEARCH_TO = 'aaaaaaceeeeiiiinooooouuuuyy   ';

/** Normalisation TypeScript, miroir exact de `normalizedNameSql`. */
export function normalizeSearchText(text: string): string {
  const out = text.toLowerCase().split('œ').join('oe');
  let result = '';
  for (const char of out) {
    const index = SEARCH_FROM.indexOf(char);
    result += index === -1 ? char : SEARCH_TO[index];
  }
  return result;
}

/** Littéral SQL entre apostrophes, apostrophes simples doublées. */
function sqlLiteral(value: string): SQL {
  return sql.raw(`'${value.replace(/'/g, "''")}'`);
}

/**
 * Expression SQL normalisée d'une colonne texte. `column` est une colonne
 * Drizzle (ou une expression SQL). Miroir de `normalizeSearchText`.
 */
export function normalizedNameSql(column: SQLWrapper): SQL {
  return sql`translate(replace(lower(${column}), ${sqlLiteral('œ')}, ${sqlLiteral('oe')}), ${sqlLiteral(SEARCH_FROM)}, ${sqlLiteral(SEARCH_TO)})`;
}

/**
 * Clé de recherche d'un élu : « nom prénom » normalisé, entre parenthèses (la
 * parenthèse est requise par PostgreSQL pour porter un opclass d'index).
 * `lastFirst` = true : « nom prénom » ; false : « prénom nom ». Les deux ordres
 * ont un index chacun (schema/officials.ts).
 */
export function officialSearchKeySql(
  firstName: SQLWrapper,
  lastName: SQLWrapper,
  lastFirst: boolean,
): SQL {
  const first = normalizedNameSql(firstName);
  const last = normalizedNameSql(lastName);
  return lastFirst
    ? sql`(${last} || ' ' || ${first})`
    : sql`(${first} || ' ' || ${last})`;
}
