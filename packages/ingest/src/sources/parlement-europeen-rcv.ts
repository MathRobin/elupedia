/**
 * Votes par appel nominal de la législature européenne 8 (2014-2019), lus
 * dans les fichiers « Résultats des votes par appel nominal » (RCV) des
 * procès-verbaux : l'API `/meetings/{id}/decisions` ne publie rien pour cette
 * législature (404 sur toutes les séances 2014-2019, relevé le 08/12/2026).
 *
 * Source (open data du PE, CC BY 4.0) :
 * - `/plenary-session-documents/PV-8-{AAAA-MM-JJ}-RCV` (JSON-LD) : les
 *   manifestations du document, dont le XML français
 *   `distribution/reds_iPlPv_Rcv/…/PV-8-…-RCV-FNL_fr.xml` ;
 * - ce lien `data.europarl.europa.eu/distribution/…` redirige (302) vers
 *   `redmapl3.europarl.europa.eu` et sert le XML (200), à condition de ne pas
 *   envoyer `Accept-Language: *` (500, voir fetchRcvXml). Le site `doceo`
 *   répond 202 sans corps aux clients non navigateurs : il n'est pas utilisé.
 *
 * Format, deux variantes dans la même législature (relevées sur les 230
 * fichiers 2014-2019) :
 * - jusqu'au 31/05/2017 : `<RollCallVote.Result Identifier="63115" Date="…">`
 *   et `<PoliticalGroup.Member.Name MepId="5916">Mélenchon</…>` ;
 * - à partir du 01/06/2017 : `<RollCallVote.Result Number="1." Date="…">` et
 *   `<Member.Name MepId="5916">Mélenchon</Member.Name>`.
 * Les deux sont lues. La clé d'un scrutin est la date de la séance et son rang
 * dans le fichier (1, 2, …), identique pour les deux variantes.
 *
 * Pièges :
 * - `MepId` est un identifiant INTERNE au PE, différent de l'identifiant
 *   public `person/{id}` (Mélenchon : 5916 contre 96742). Le texte ne donne
 *   que le nom de famille, suivi du prénom quand deux élus du Parlement
 *   portent le même nom (« Le Pen Marine », « Le Pen Jean-Marie »). La
 *   correspondance avec les fiches se fait dans `compute/rcv-mep-mapping.ts`.
 * - Les absents ne figurent nulle part, comme dans l'API.
 * - Une séance sans scrutin nominatif n'a pas de document RCV (404) : rendu
 *   comme `null`, jamais comme une séance vide (même règle que les décisions).
 *
 * Appelé par run-europe-history.ts.
 */
import { load } from 'cheerio';
import { z } from 'zod/v4';
import type { VotePosition } from './parlement-europeen-votes.js';

const API_BASE = 'https://data.europarl.europa.eu/api/v2';
const DISTRIBUTION_BASE = 'https://data.europarl.europa.eu/';
const UNTITLED_LABEL = '(sans titre)';

const ManifestationSchema = z.object({
  is_exemplified_by: z.string(),
});

const ExpressionSchema = z.object({
  is_embodied_by: z.array(ManifestationSchema).default([]),
});

const RcvDocumentSchema = z.object({
  data: z
    .array(z.object({ is_realized_by: z.array(ExpressionSchema).default([]) }))
    .min(1),
});

/** Identifiant du document RCV d'une séance (ex. PV-8-2016-01-20-RCV). */
export function rcvDocumentId(
  legislature: number,
  sittingDate: string,
): string {
  return `PV-${legislature}-${sittingDate}-RCV`;
}

/**
 * URL du XML français du RCV d'une séance, ou null si la séance n'a pas de
 * document RCV (404 : pas de scrutin nominatif ce jour-là, ou erreur
 * transitoire). Lève sur les autres erreurs HTTP, ou si le document n'a pas
 * de manifestation XML française.
 */
export async function fetchRcvXmlUrl(
  fetchFn: typeof fetch,
  legislature: number,
  sittingDate: string,
): Promise<string | null> {
  const id = rcvDocumentId(legislature, sittingDate);
  const response = await fetchFn(
    `${API_BASE}/plenary-session-documents/${id}?format=application%2Fld%2Bjson`,
  );
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(
      `Parlement européen /plenary-session-documents/${id} error: ${response.status}`,
    );
  }
  const parsed = RcvDocumentSchema.parse(await response.json());
  for (const expression of parsed.data[0]!.is_realized_by) {
    for (const manifestation of expression.is_embodied_by) {
      if (manifestation.is_exemplified_by.endsWith('_fr.xml')) {
        return `${DISTRIBUTION_BASE}${manifestation.is_exemplified_by}`;
      }
    }
  }
  throw new Error(`${id} : pas de manifestation XML française`);
}

/**
 * Télécharge un XML RCV (redirection suivie). Lève sur erreur HTTP.
 *
 * `Accept-Language` est fixé : le `fetch` de Node envoie par défaut
 * `Accept-Language: *`, auquel `data.europarl.europa.eu/distribution` répond
 * 500 au lieu de rediriger (constaté le 08/12/2026, reproduit avec curl).
 */
export async function fetchRcvXml(
  fetchFn: typeof fetch,
  url: string,
): Promise<string> {
  const response = await fetchFn(url, { headers: { 'Accept-Language': 'fr' } });
  if (!response.ok) {
    throw new Error(`RCV ${url} error: ${response.status}`);
  }
  return response.text();
}

export interface RcvVoter {
  /** Identifiant interne du PE (attribut `MepId`), pas `person/{id}`. */
  mepId: string;
  /** Nom tel qu'imprimé : nom de famille, suivi du prénom en cas d'homonymie. */
  printedName: string;
  position: VotePosition;
}

export interface RcvVote {
  /** Rang du scrutin dans le fichier, à partir de 1. */
  rank: number;
  date: string;
  title: string;
  voters: RcvVoter[];
}

const POSITION_TAGS: ReadonlyArray<[string, VotePosition]> = [
  ['Result.For', 'for'],
  ['Result.Against', 'against'],
  ['Result.Abstention', 'abstain'],
];

/** Échappe les points d'un nom de balise pour un sélecteur CSS. */
function tag(name: string): string {
  return name.replace(/\./g, '\\.');
}

/**
 * Intitulé lisible : texte de la description sans balises ni horodatage
 * final (« … - vote unique 18/04/2018 12:03:35.000 »).
 */
function cleanTitle(raw: string): string {
  const text = raw
    .replace(/\s+/g, ' ')
    .replace(/\s*\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}(\.\d+)?\s*$/, '')
    .trim();
  return text || UNTITLED_LABEL;
}

/**
 * Parse un XML RCV : un `RcvVote` par `RollCallVote.Result`, dans l'ordre du
 * fichier, avec la position de chaque votant. Pur, sans I/O. Lit les deux
 * variantes de balise des votants. Un votant sans `MepId` est ignoré.
 */
export function parseRcvXml(xml: string, sittingDate: string): RcvVote[] {
  const $ = load(xml, { xml: true });
  const votes: RcvVote[] = [];
  $(tag('RollCallVote.Result')).each((index, element) => {
    const result = $(element);
    const voters: RcvVoter[] = [];
    for (const [positionTag, position] of POSITION_TAGS) {
      result
        .children(tag(positionTag))
        .find(`${tag('PoliticalGroup.Member.Name')}, ${tag('Member.Name')}`)
        .each((_, member) => {
          const mepId = $(member).attr('MepId');
          if (!mepId) return;
          voters.push({
            mepId,
            printedName: $(member).text().replace(/\s+/g, ' ').trim(),
            position,
          });
        });
    }
    votes.push({
      rank: index + 1,
      date: sittingDate,
      title: cleanTitle(
        result.children(tag('RollCallVote.Description.Text')).text(),
      ),
      voters,
    });
  });
  return votes;
}
