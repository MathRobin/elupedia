/**
 * Photos de maires depuis Wikidata (requête SPARQL sur query.wikidata.org).
 *
 * fetchWikidataMayorPhotos : renvoie les personnes de nationalité française
 * (P27 = Q142) ayant une image (P18), une date de naissance (P569, utile pour
 * le rapprochement avec le RNE) et une position « maire » (P39 = Q382617) en
 * cours (pas de date de fin P582), rattachée à une commune via « applies to
 * jurisdiction » (P1001) ou « electoral district » (P768), commune dont on lit
 * le code INSEE (P374). Réponse en JSON SPARQL (`results.bindings`), libellés
 * en français. Une même personne peut sortir plusieurs fois (plusieurs images,
 * plusieurs qualificatifs) : dédoublonnée sur (personne, commune).
 *
 * Le crédit des images (auteur, licence) n'est plus lu ici : il vient de
 * l'API Commons par lots (`sources/commons-credits.ts`, #727).
 *
 * Appelé par run-maires.ts et upsert/mayor-photos.ts. Requête encapsulée dans
 * withRetry, avec le User-Agent générique du projet (sans contact personnel).
 */
import { logger } from '../logger.js';
import { withRetry } from '../utils/retry.js';
import { COMMONS_USER_AGENT } from './commons-credits.js';

const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';

const SPARQL_QUERY = `
SELECT DISTINCT ?person ?personLabel ?birthDate ?image ?commune ?communeLabel ?communeCode WHERE {
  ?person wdt:P18 ?image ;
          wdt:P569 ?birthDate ;
          wdt:P27 wd:Q142 .
  ?person p:P39 ?stmt .
  ?stmt ps:P39 wd:Q382617 .
  { ?stmt pq:P1001 ?commune } UNION { ?stmt pq:P768 ?commune }
  ?commune wdt:P374 ?communeCode .
  FILTER NOT EXISTS { ?stmt pq:P582 ?endDate }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "fr" . }
}
`;

export interface WikidataMayorPhoto {
  qid: string;
  name: string;
  /** « AAAA-MM-JJ » (tronqué depuis le dateTime SPARQL). */
  birthDate: string;
  /** URL Commons de l'image, forcée en https. */
  imageUrl: string;
  communeQid: string;
  communeName: string;
  /** Code INSEE de la commune (P374). */
  communeCode: string;
}

interface SparqlResults {
  results: {
    bindings: Array<{
      person: { value: string };
      personLabel: { value: string };
      birthDate: { value: string };
      image: { value: string };
      commune: { value: string };
      communeLabel: { value: string };
      communeCode: { value: string };
    }>;
  };
}

/** « http://www.wikidata.org/entity/Q42 » → « Q42 ». */
function extractQid(uri: string): string {
  return uri.split('/').pop() ?? uri;
}

/**
 * Exécute la requête SPARQL (un GET, jusqu'à 3 tentatives) et retourne une
 * entrée par couple (maire, commune). Lève une erreur si toutes les tentatives
 * échouent.
 */
export async function fetchWikidataMayorPhotos(
  fetchFn: typeof fetch = fetch,
): Promise<WikidataMayorPhoto[]> {
  const url = `${WIKIDATA_SPARQL}?query=${encodeURIComponent(SPARQL_QUERY)}`;

  const response = await withRetry(
    async () => {
      const attempt = await fetchFn(url, {
        headers: {
          Accept: 'application/sparql-results+json',
          'User-Agent': COMMONS_USER_AGENT,
        },
      });
      // Le 429 est signalé explicitement : withRetry applique alors un délai plus long.
      if (attempt.status === 429) {
        throw new Error('Rate limited by Wikidata (429)');
      }
      if (!attempt.ok) {
        throw new Error(
          `Wikidata SPARQL error: ${attempt.status} ${attempt.statusText}`,
        );
      }
      return attempt;
    },
    { source: 'wikidata-sparql', maxAttempts: 3, baseDelayMs: 5000 },
  );

  const data = (await response.json()) as SparqlResults;

  const seen = new Set<string>();
  const results: WikidataMayorPhoto[] = [];

  for (const binding of data.results.bindings) {
    const qid = extractQid(binding.person.value);
    const key = `${qid}|${extractQid(binding.commune.value)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      qid,
      name: binding.personLabel.value,
      birthDate: binding.birthDate.value.slice(0, 10),
      imageUrl: binding.image.value.replace('http://', 'https://'),
      communeQid: extractQid(binding.commune.value),
      communeName: binding.communeLabel.value,
      communeCode: binding.communeCode.value,
    });
  }

  logger.info(`Wikidata: ${results.length} mayor photos fetched`);
  return results;
}
