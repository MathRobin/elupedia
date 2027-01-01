/**
 * Lecture commune des deux CSV « Données des élections agrégées » (data.gouv.fr,
 * jeu 6481e741d4cf002ec0efec9d, Licence Ouverte 2.0) utilisés par les
 * législatives (sources/legislative-elections.ts) et les municipales
 * (sources/municipal-elections.ts) :
 * - general_results.csv : participation par bureau de vote ;
 * - candidats_results.csv : voix par candidat et par bureau de vote.
 *
 * Les URL sont celles des ressources data.gouv.fr (api/1/datasets/r/<id>),
 * qui redirigent (302) vers le fichier publié par data.gouv.fr. Le jeu est
 * produit par data.gouv.fr à partir des résultats publiés par le ministère
 * de l'Intérieur. Schéma de référence : schema-general-results.json et
 * schema-candidats-results.json (versions du 04/02/2026, la structure a changé
 * en janvier 2026).
 *
 * Extrait : streamCsv lit le fichier en flux, vérifie l'en-tête contre les
 * positions attendues (assertColumns) puis appelle onLine pour chaque ligne
 * contenant le filtre. Appelé par legislative-elections.ts et
 * municipal-elections.ts.
 *
 * Pièges :
 * - Les colonnes sont lues par position : un en-tête qui ne correspond plus
 *   aux positions attendues fait échouer le run (au lieu d'une lecture
 *   silencieusement décalée).
 * - Pas de gestion des champs entre guillemets contenant « ; ».
 * - Les URL data.gouv.fr redirigent (302) vers un stockage S3 : `fetch` suit
 *   la redirection (redirect: 'follow') ; un échec HTTP après redirection lève
 *   « HTTP <code> ».
 * - Un fichier tronqué fait lever `fetch` (« terminated ») pendant la lecture
 *   du flux. Les lignes lues avant la coupure ont été passées à onLine, mais
 *   l'erreur interrompt l'étape : rien n'est écrit (voir plus bas).
 * - Un échec ici est capturé par runStep (run-helpers.ts) : l'étape est en
 *   ERROR dans le résumé, mais le processus sort en 0 (comme pour toute
 *   autre étape en erreur). Aucune écriture n'a lieu avant la fin des deux
 *   lectures.
 */

export const GENERAL_RESULTS_URL =
  'https://www.data.gouv.fr/api/1/datasets/r/b8703c69-a18f-46ab-9e7f-3a8368dcb891';
export const CANDIDATES_RESULTS_URL =
  'https://www.data.gouv.fr/api/1/datasets/r/52a11762-45b4-414f-b6a2-eaa290217dc6';

export const CSV_SEPARATOR = ';';

/**
 * Colonnes lues dans general_results.csv : index → nom attendu dans l'en-tête.
 * Vérifié le 31/12/2026 sur le fichier publié le 07/07/2026.
 */
export const GENERAL_EXPECTED_COLUMNS: Readonly<Record<number, string>> = {
  0: 'id_election',
  2: 'code_departement',
  6: 'code_commune',
  7: 'libelle_commune',
  11: 'inscrits',
  12: 'abstentions',
  13: 'votants',
  14: 'blancs',
  15: 'nuls',
  16: 'exprimes',
};

/**
 * Colonnes lues dans candidats_results.csv. Vérifié le 31/12/2026 sur le
 * fichier publié le 07/07/2026 (la colonne de nuance s'appelle `nuance` dans
 * le fichier, `Nuance` dans le schéma).
 */
export const CANDIDATES_EXPECTED_COLUMNS: Readonly<Record<number, string>> = {
  0: 'id_election',
  3: 'code_commune',
  5: 'no_panneau',
  6: 'voix',
  9: 'nuance',
  10: 'sexe',
  11: 'nom',
  12: 'prenom',
};

/**
 * Rend visibles les caractères invisibles (BOM, espace insécable, zéro-largeur)
 * d'une valeur d'en-tête, pour que l'erreur ne paraisse pas identique à l'attendu.
 */
function visible(value: string): string {
  return [...value]
    .map((c) => {
      const code = c.charCodeAt(0);
      const hidden =
        code < 0x20 ||
        (code >= 0x7f && code <= 0x9f) ||
        (code >= 0x200b && code <= 0x200f) ||
        [0xa0, 0xad, 0x2028, 0x2029, 0xfeff].includes(code);
      return hidden ? `\\u${code.toString(16).padStart(4, '0')}` : c;
    })
    .join('');
}

/**
 * Vérifie que les colonnes attendues sont aux positions attendues (casse et
 * BOM compris). Lève une erreur listant chaque écart. Effets : aucun.
 */
export function assertColumns(
  header: string[],
  expected: Readonly<Record<number, string>>,
  source: string,
): void {
  const mismatches: string[] = [];
  for (const [index, name] of Object.entries(expected)) {
    const found = header[Number(index)];
    if (found !== name) {
      mismatches.push(
        `colonne ${index} : attendu « ${name} », lu « ${visible(found ?? '')} »`,
      );
    }
  }
  if (mismatches.length > 0) {
    throw new Error(
      `En-tête de ${source} modifié en amont (${mismatches.join(' ; ')}). ` +
        'Vérifier le schéma data.gouv.fr avant de relancer.',
    );
  }
}

/**
 * Lit un CSV en flux. Vérifie l'en-tête contre `expected` (première ligne),
 * puis appelle `onLine` avec les champs de chaque ligne (hors en-tête)
 * contenant `filter`. Lève une erreur si le fichier est vide, si l'en-tête
 * ne correspond pas ou si la réponse HTTP n'est pas OK.
 */
export async function streamCsv(
  url: string,
  filter: string,
  expected: Readonly<Record<number, string>>,
  onLine: (fields: string[]) => void,
): Promise<void> {
  const response = await fetch(url, {
    headers: { 'Accept-Encoding': 'gzip, deflate' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url}`);
  if (!response.body) throw new Error(`No body in response from ${url}`);

  const decoder = new TextDecoder();
  // Fin de ligne incomplète reportée sur le chunk suivant.
  let remainder = '';
  let headerChecked = false;

  const handle = (line: string): void => {
    if (!headerChecked) {
      headerChecked = true;
      assertColumns(line.split(CSV_SEPARATOR), expected, url);
      return;
    }
    if (!line.includes(filter)) return;
    onLine(line.split(CSV_SEPARATOR));
  };

  for await (const chunk of response.body) {
    const text = remainder + decoder.decode(chunk, { stream: true });
    const lines = text.split('\n');
    remainder = lines.pop()!;
    for (const line of lines) handle(line);
  }

  // Dernière ligne sans retour chariot final.
  if (remainder) handle(remainder);
  if (!headerChecked) throw new Error(`Fichier vide : ${url}`);
}
