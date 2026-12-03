/**
 * Règles de rapprochement entre une fiche `officials` et un article de la
 * Wikipédia francophone issu de Wikidata, fonctions pures appelées par
 * run-wikipedia.ts.
 *
 * Pourquoi la date de naissance est obligatoire : jusqu'au 03/12/2026 le
 * rapprochement se faisait sur le nom seul, et l'en-tête de l'ancien client
 * l'admettait (« un homonyme français ayant une page peut donc être retourné
 * à tort »). Mesure sur la tranche 1950-1969, 43 500 élus sans lien : le nom
 * seul retenait 15 articles, dont 12 portaient une autre date de naissance
 * que l'élu — un footballeur, un musicologue, un illustrateur, un rugbyman,
 * un homme d'affaires. Quatre liens sur cinq étaient faux. Avec la date :
 * 3 correspondances, toutes plausibles.
 *
 * Les élus sans date de naissance ne sont donc jamais rapprochés (1 sur
 * 79 289 au 03/12/2026). Un même nom portant deux articles pour la même date
 * est écarté plutôt que tranché au hasard.
 *
 * Dates : chaînes ISO, comparées sur les dix premiers caractères
 * (« AAAA-MM-JJ »), les deux côtés pouvant porter une heure.
 */
import { normalizePersonName } from '@elupedia/shared';

/** Ce que le rapprochement lit d'une fiche d'élu. */
export interface MatchableOfficial {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
}

/** Ce que le rapprochement lit d'un article (cf. WikidataArticle). */
export interface MatchableArticle {
  name: string;
  birthDate: string;
  articleUrl: string;
}

export interface OfficialArticleMatch {
  officialId: string;
  /** Nom de l'élu tel qu'en base, pour les logs. */
  officialName: string;
  articleUrl: string;
}

export interface MatchReport {
  matches: OfficialArticleMatch[];
  /** Élus écartés parce que leur nom + date mène à plusieurs articles. */
  ambiguous: number;
  /** Élus écartés faute de date de naissance. */
  withoutBirthDate: number;
}

/** Clé de rapprochement : nom normalisé + date de naissance ISO courte. */
export function matchKey(name: string, birthDate: string): string {
  return `${normalizePersonName(name)}|${birthDate.slice(0, 10)}`;
}

/**
 * Index clé → URLs d'article. Plusieurs URLs pour une clé = homonymes de même
 * date de naissance, cas écarté par matchOfficials.
 */
export function buildArticleIndex(
  articles: Iterable<MatchableArticle>,
): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const article of articles) {
    if (!article.name || !article.birthDate) continue;
    const key = matchKey(article.name, article.birthDate);
    const urls = index.get(key) ?? new Set<string>();
    urls.add(article.articleUrl);
    index.set(key, urls);
  }
  return index;
}

/** Rapproche des élus d'un index d'articles (buildArticleIndex). */
export function matchOfficials(
  officials: Iterable<MatchableOfficial>,
  index: Map<string, Set<string>>,
): MatchReport {
  const matches: OfficialArticleMatch[] = [];
  let ambiguous = 0;
  let withoutBirthDate = 0;

  for (const official of officials) {
    if (!official.birthDate) {
      withoutBirthDate++;
      continue;
    }

    const key = matchKey(
      `${official.firstName} ${official.lastName}`,
      official.birthDate,
    );
    const urls = index.get(key);
    if (!urls || urls.size === 0) continue;
    if (urls.size > 1) {
      ambiguous++;
      continue;
    }

    matches.push({
      officialId: official.id,
      officialName: `${official.firstName} ${official.lastName}`,
      articleUrl: [...urls][0],
    });
  }

  return { matches, ambiguous, withoutBirthDate };
}
