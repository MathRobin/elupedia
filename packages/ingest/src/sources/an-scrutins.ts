/**
 * Scrutins publics de l'Assemblée nationale et votes nominatifs des députés.
 *
 * Source : ZIP des scrutins de l'open data AN, un par législature
 * (`AN_SCRUTINS_SOURCES`). Législature en cours (17) : ingérée chaque jour
 * par run-an.ts. Législatures 14 à 16 (2012-2024), figées : ingérées une fois
 * par run-an-votes-history.ts. Deux dispositions d'archive :
 * - 15, 16, 17 : dossier `json/`, un fichier par scrutin (`{ scrutin: {...} }`) ;
 * - 14 : un seul fichier `Scrutins_XIV.json` (`{ scrutins: { scrutin: [...] } }`).
 *
 * Extrait : pour chaque scrutin, ses métadonnées (numéro, titre, date, type
 * de vote, sort) plus :
 * - `votants` : la position de chaque député (pour/contre/abstention/
 *   non-votant), son numéro de siège et le groupe sous lequel la source le
 *   ventile (son groupe au moment du vote) ;
 * - `groupPositions` : la position majoritaire et le décompte par groupe.
 *
 * Structure brute : `ventilationVotes.organe.groupes.groupe[]`, chaque groupe
 * portant `vote.decompteNominatif.{pours,contres,abstentions,nonVotants}.votant[]`
 * et `vote.decompteVoix` (totaux). Comme pour tous les JSON de l'AN, un
 * élément unique n'est pas enveloppé dans un tableau : voir toArray.
 *
 * Pièges constatés le 08/12/2026 sur les archives des législatures 14 à 16 :
 * - les clés varient : `pour`/`contre`/`abstention` au singulier (toute la 14e,
 *   quelques scrutins de la 16e) au lieu de `pours`/`contres`/`abstentions`,
 *   et `nonVotant`/`abstention` dans `decompteVoix` (14e) : voir les alias ;
 * - un bucket vide vaut parfois la chaîne "0" au lieu de null ;
 * - aucun `numPlace` avant la 17e : siège null, pas d'hémicycle ;
 * - 14e : la liste nominative ne couvre tous les votants que sur ~la moitié
 *   des scrutins (644 sur 1 354) : limite de la source, pas du parseur ;
 * - le serveur coupe parfois le transfert : une archive plus courte que son
 *   `content-length` fait lever (rejouée par withRetry) plutôt que d'ingérer
 *   un ZIP tronqué.
 *
 * Appelé par run-an.ts et run-an-votes-history.ts via upsert/an-votes.ts.
 */
import { extractZipBuffer } from '../utils/zip.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readdir, readFile, mkdir, rm } from 'node:fs/promises';
import { logger } from '../logger.js';

/** Législature en cours, seule ingérée par les passes régulières. */
export const CURRENT_LEGISLATURE = 17;

const SCRUTINS_BASE_URL =
  'https://data.assemblee-nationale.fr/static/openData/repository';

/** Archive des scrutins de chaque législature disponible en open data. */
export const AN_SCRUTINS_SOURCES: Readonly<Record<number, string>> = {
  14: `${SCRUTINS_BASE_URL}/14/loi/scrutins/Scrutins_XIV.json.zip`,
  15: `${SCRUTINS_BASE_URL}/15/loi/scrutins/Scrutins_XV.json.zip`,
  16: `${SCRUTINS_BASE_URL}/16/loi/scrutins/Scrutins.json.zip`,
  17: `${SCRUTINS_BASE_URL}/17/loi/scrutins/Scrutins.json.zip`,
};

/** Législatures passées, figées, ingérées une fois (2012-2024). */
export const HISTORICAL_LEGISLATURES = [14, 15, 16] as const;

export const SCRUTINS_URL = AN_SCRUTINS_SOURCES[CURRENT_LEGISLATURE];

export interface ScrutinVotant {
  acteurRef: string;
  position: 'pour' | 'contre' | 'abstention' | 'non-votant';
  seatNumber: number | null;
  /** Groupe (organeRef) sous lequel la source ventile le votant. */
  groupOrganeRef: string | null;
}

export interface ScrutinGroupPosition {
  organeRef: string;
  positionMajoritaire: string;
  memberCount: number;
  votesFor: number;
  votesAgainst: number;
  votesAbstain: number;
  votesAbsent: number;
}

export interface Scrutin {
  uid: string;
  numero: string;
  titre: string;
  date: string;
  type: string;
  sort: string;
  dossierRef: string | null;
  requestedBy: string | null;
  votants: ScrutinVotant[];
  groupPositions: ScrutinGroupPosition[];
}

/**
 * Clés du `decompteNominatif` AN pour chaque position Elupedia, dans l'ordre
 * de préférence : la forme au singulier apparaît dans les législatures 14 et
 * 16 (voir l'en-tête).
 */
const DECOMPTE_KEYS_BY_POSITION: Record<ScrutinVotant['position'], string[]> = {
  pour: ['pours', 'pour'],
  contre: ['contres', 'contre'],
  abstention: ['abstentions', 'abstention'],
  'non-votant': ['nonVotants', 'nonVotant'],
};

/** Type de vote par défaut quand `typeVote.libelleTypeVote` est absent. */
const DEFAULT_VOTE_TYPE = 'ordinaire';

/** Les JSON de l'AN n'enveloppent pas un élément unique dans un tableau. */
function toArray<T>(value: T | T[] | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

/** Votants d'un groupe pour une position donnée. */
function extractVotants(
  decompteNominatif: Record<string, unknown> | null | undefined,
  position: ScrutinVotant['position'],
  groupOrganeRef: string | null,
): ScrutinVotant[] {
  if (!decompteNominatif) return [];
  const votants: ScrutinVotant[] = [];

  for (const key of DECOMPTE_KEYS_BY_POSITION[position]) {
    // Un bucket vide vaut null, ou parfois la chaîne "0".
    const bucket = decompteNominatif[key] as { votant?: unknown } | null;
    if (!bucket || typeof bucket !== 'object' || !bucket.votant) continue;

    for (const raw of toArray(bucket.votant)) {
      const votant = raw as { acteurRef?: unknown; numPlace?: string };
      if (typeof votant?.acteurRef !== 'string') continue;
      votants.push({
        acteurRef: votant.acteurRef,
        position,
        seatNumber: votant.numPlace ? parseInt(votant.numPlace, 10) : null,
        groupOrganeRef,
      });
    }
  }

  return votants;
}

/** Premier nombre trouvé parmi des clés alternatives de `decompteVoix`. */
function countOf(
  decompteVoix: Record<string, string> | undefined,
  keys: string[],
): number {
  for (const key of keys) {
    const value = decompteVoix?.[key];
    if (value !== undefined && value !== null) return parseInt(value, 10) || 0;
  }
  return 0;
}

/**
 * Télécharge le ZIP des scrutins d'une législature (la législature en cours
 * par défaut) et renvoie un `Scrutin` par scrutin valide (uid, date et titre
 * obligatoires). Lève si la législature est inconnue, si le téléchargement
 * échoue ou s'il est tronqué.
 */
export async function fetchScrutins(
  fetchFn: typeof fetch = fetch,
  legislature: number = CURRENT_LEGISLATURE,
): Promise<Scrutin[]> {
  const url = AN_SCRUTINS_SOURCES[legislature];
  if (!url) {
    throw new Error(`AN scrutins: législature ${legislature} non disponible`);
  }
  const response = await fetchFn(url);
  if (!response.ok) {
    throw new Error(`AN scrutins ZIP error: ${response.status}`);
  }

  const extractDir = join(tmpdir(), `an-scrutins-${legislature}-${Date.now()}`);
  await mkdir(extractDir, { recursive: true });

  try {
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const expectedLength = Number(response.headers?.get('content-length'));
    if (expectedLength > 0 && buffer.length < expectedLength) {
      throw new Error(
        `AN scrutins ZIP tronqué : ${buffer.length} octets reçus sur ${expectedLength}`,
      );
    }

    await extractZipBuffer(buffer, extractDir);

    const rawScrutins = await readRawScrutins(extractDir);
    logger.info(
      `AN scrutins (législature ${legislature}): ${rawScrutins.length} scrutins to parse`,
    );

    const results: Scrutin[] = [];
    for (const raw of rawScrutins) {
      const parsed = parseScrutin(raw);
      if (parsed) results.push(parsed);
    }

    logger.info(
      `AN scrutins: ${results.length} scrutins parsed, ${results.reduce((total, scrutin) => total + scrutin.votants.length, 0)} votes`,
    );
    return results;
  } finally {
    await rm(extractDir, { recursive: true, force: true });
  }
}

/**
 * Scrutins bruts d'une archive extraite : un fichier par scrutin sous `json/`
 * (législatures 15 à 17), sinon fichier(s) agrégé(s) à la racine
 * (`{ scrutins: { scrutin: [...] } }`, législature 14). Un fichier illisible
 * est sauté.
 */
async function readRawScrutins(
  extractDir: string,
): Promise<Record<string, unknown>[]> {
  const results: Record<string, unknown>[] = [];

  let dir = join(extractDir, 'json');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    dir = extractDir;
    files = await readdir(dir);
  }

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    let parsed: {
      scrutin?: Record<string, unknown>;
      scrutins?: { scrutin?: unknown };
    };
    try {
      parsed = JSON.parse(await readFile(join(dir, file), 'utf-8'));
    } catch {
      continue;
    }
    if (parsed.scrutin) {
      results.push(parsed.scrutin);
    } else if (parsed.scrutins) {
      results.push(
        ...(toArray(parsed.scrutins.scrutin) as Record<string, unknown>[]),
      );
    }
  }

  return results;
}

/** Convertit un scrutin brut ; undefined s'il manque uid, date ou titre. */
function parseScrutin(scrutin: Record<string, unknown>): Scrutin | undefined {
  const uid = scrutin.uid as string | undefined;
  const numero = scrutin.numero as string | undefined;
  const dateScrutin = scrutin.dateScrutin as string | undefined;
  const titre = scrutin.titre as string | undefined;
  if (!uid || !dateScrutin || !titre) return undefined;

  const typeVote = scrutin.typeVote as Record<string, string> | undefined;
  const sort = scrutin.sort as Record<string, string> | undefined;
  const objet = scrutin.objet as
    { dossierLegislatif?: { dossierRef?: string } | null } | undefined;
  const demandeur = scrutin.demandeur as { texte?: string } | undefined;

  const ventilation = scrutin.ventilationVotes as
    Record<string, unknown> | undefined;
  const organe = ventilation?.organe as Record<string, unknown> | undefined;
  const groupes = organe?.groupes as Record<string, unknown> | undefined;
  const groupeList = toArray(groupes?.groupe);

  const votants: ScrutinVotant[] = [];
  const groupPositions: ScrutinGroupPosition[] = [];

  for (const rawGroupe of groupeList) {
    const groupe = rawGroupe as Record<string, unknown>;
    const vote = groupe.vote as Record<string, unknown> | undefined;
    const decompte = vote?.decompteNominatif as
      Record<string, unknown> | undefined;

    const organeRef = groupe.organeRef as string | undefined;
    votants.push(
      ...extractVotants(decompte, 'pour', organeRef ?? null),
      ...extractVotants(decompte, 'contre', organeRef ?? null),
      ...extractVotants(decompte, 'abstention', organeRef ?? null),
      ...extractVotants(decompte, 'non-votant', organeRef ?? null),
    );

    const positionMajoritaire = vote?.positionMajoritaire as string | undefined;
    if (organeRef && positionMajoritaire) {
      const decompteVoix = vote?.decompteVoix as
        Record<string, string> | undefined;
      groupPositions.push({
        organeRef,
        positionMajoritaire,
        memberCount: parseInt(
          (groupe.nombreMembresGroupe as string) ?? '0',
          10,
        ),
        votesFor: countOf(decompteVoix, ['pour']),
        votesAgainst: countOf(decompteVoix, ['contre']),
        // Singulier dans la législature 14 (voir l'en-tête).
        votesAbstain: countOf(decompteVoix, ['abstentions', 'abstention']),
        votesAbsent: countOf(decompteVoix, ['nonVotants', 'nonVotant']),
      });
    }
  }

  return {
    uid,
    // Certains scrutins n'ont pas de numéro : l'uid sert alors d'identifiant
    // affichable.
    numero: numero ?? uid,
    titre,
    date: dateScrutin,
    type: typeVote?.libelleTypeVote ?? DEFAULT_VOTE_TYPE,
    sort: sort?.code ?? '',
    dossierRef: objet?.dossierLegislatif?.dossierRef ?? null,
    requestedBy: demandeur?.texte?.trim() || null,
    votants,
    groupPositions,
  };
}
